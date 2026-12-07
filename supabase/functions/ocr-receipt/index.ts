import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_REQUEST_BYTES = Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 1024;
const AZURE_TIMEOUT_MS = 25_000;
const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];
const AZURE_API_VERSION = "2024-11-30";
const MAX_POLL_ATTEMPTS = 20;
const MAX_NOTE_LENGTH = 500;

type AzureField = {
  content?: string;
  confidence?: number;
  valueString?: string;
  valueDate?: string;
  valueNumber?: number;
  valueInteger?: number;
  valueCurrency?: { amount?: number; currencyCode?: string };
  valueArray?: AzureField[];
  valueObject?: Record<string, AzureField>;
};

type ReceiptItem = {
  description: string;
  quantity: number | null;
  unit_price: number | null;
  total_price: number | null;
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function readImageRequest(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new SyntaxError("Missing request body");

  let bytes = 0;
  const decoder = new TextDecoder();
  const parts: string[] = [];
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_REQUEST_BYTES) {
        await reader.cancel();
        throw new RangeError("Request body exceeds limit");
      }
      parts.push(decoder.decode(value, { stream: true }));
    }
    parts.push(decoder.decode());
    return JSON.parse(parts.join(""));
  } finally {
    reader.releaseLock();
  }
}

function normalizeEndpoint(endpoint: string) {
  return endpoint.trim().replace(/\/+$/, "");
}

function decodeBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

function hasValidImageSignature(bytes: Uint8Array, mimeType: string) {
  if (mimeType === "image/jpeg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }

  if (mimeType === "image/png") {
    const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    return pngSignature.every((value, index) => bytes[index] === value);
  }

  if (mimeType === "image/webp") {
    return (
      String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
    );
  }

  return false;
}

function isTrustedOperationLocation(operationLocation: string, endpoint: string) {
  try {
    const operationUrl = new URL(operationLocation);
    const endpointUrl = new URL(endpoint);

    return (
      operationUrl.protocol === "https:" &&
      operationUrl.origin === endpointUrl.origin
    );
  } catch {
    return false;
  }
}

function wait(milliseconds: number) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function fieldText(field?: AzureField) {
  const value = field?.valueString || field?.content;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function fieldNumber(field?: AzureField) {
  const value = field?.valueNumber ?? field?.valueInteger ?? field?.valueCurrency?.amount;

  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  const content = field?.content?.replace(/[^0-9,.-]/g, "").replace(/,/g, "");
  const parsed = content ? Number(content) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function extractItems(field?: AzureField): ReceiptItem[] {
  if (!Array.isArray(field?.valueArray)) {
    return [];
  }

  return field.valueArray.flatMap((item) => {
    const values = item.valueObject;
    const description = fieldText(values?.Description);

    if (!description) {
      return [];
    }

    return [{
      description,
      quantity: fieldNumber(values?.Quantity),
      unit_price: fieldNumber(values?.Price),
      total_price: fieldNumber(values?.TotalPrice),
    }];
  });
}

function formatItemAmount(value: number, currency?: string | null) {
  const suffix = currency?.toUpperCase() === "VND" || !currency ? "đ" : ` ${currency}`;
  return `${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(value)}${suffix}`;
}

function buildItemsNote(items: ReceiptItem[], merchant: string | null, currency: string | null) {
  if (items.length === 0) {
    return merchant ? `Hóa đơn từ ${merchant}` : "Dữ liệu được đọc từ hóa đơn";
  }

  const lines = items.map((item) => {
    const quantity = item.quantity && item.quantity !== 1 ? ` × ${item.quantity}` : "";
    const price = item.total_price ?? item.unit_price;
    return `• ${item.description}${quantity}${price !== null ? `: ${formatItemAmount(price, currency)}` : ""}`;
  });
  const prefix = `Chi tiết ${items.length} món:\n`;
  let note = prefix;

  for (const line of lines) {
    const separator = note === prefix ? "" : "\n";

    if (`${note}${separator}${line}`.length <= MAX_NOTE_LENGTH) {
      note += `${separator}${line}`;
      continue;
    }

    const remaining = MAX_NOTE_LENGTH - note.length;
    if (remaining > 2) {
      note = `${note.slice(0, MAX_NOTE_LENGTH - 1).trimEnd()}…`;
    }
    break;
  }

  return note;
}

function inferCategory(text: string) {
  const normalized = text.toLocaleLowerCase("vi");
  const rules: Array<[string, string[]]> = [
    ["Ăn uống", ["restaurant", "coffee", "cafe", "cà phê", "trà sữa", "food", "mart", "siêu thị", "quán", "phở", "cơm", "bánh"]],
    ["Di chuyển", ["grab", "be ", "taxi", "xăng", "petrol", "parking", "vé xe", "vietnam airlines", "vietjet"]],
    ["Học tập", ["school", "university", "trường", "học phí", "nhà sách", "book"]],
    ["Giải trí", ["cinema", "movie", "cgv", "lotte cinema", "game", "karaoke"]],
    ["Mua sắm", ["shop", "store", "fashion", "clothing", "shopee", "lazada", "tiki"]],
    ["Hóa đơn", ["electric", "water", "internet", "điện lực", "tiền điện", "tiền nước", "viễn thông"]],
  ];

  return rules.find(([, keywords]) => keywords.some((keyword) => normalized.includes(keyword)))?.[0] || "Khác";
}

function azureErrorMessage(status: number) {
  if (status === 401 || status === 403) {
    return "Azure OCR từ chối xác thực. Hãy kiểm tra endpoint và API key.";
  }

  if (status === 429) {
    return "Đã hết hạn mức OCR miễn phí hoặc gửi quá nhiều yêu cầu. Vui lòng thử lại sau hoặc nhập thủ công.";
  }

  if (status === 400 || status === 413) {
    return "Azure OCR không thể đọc ảnh này. Hãy thử ảnh rõ hơn hoặc dung lượng nhỏ hơn.";
  }

  return "Dịch vụ Azure OCR đang gặp lỗi. Vui lòng thử lại.";
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const authorization = request.headers.get("Authorization");

  if (!authorization?.startsWith("Bearer ")) {
    return jsonResponse({ error: "Bạn cần đăng nhập để sử dụng OCR." }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const azureEndpoint = Deno.env.get("AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT");
  const azureApiKey = Deno.env.get("AZURE_DOCUMENT_INTELLIGENCE_KEY");

  if (!supabaseUrl || !supabaseAnonKey || !azureEndpoint || !azureApiKey) {
    return jsonResponse({ error: "Edge Function chưa được cấu hình đầy đủ Azure OCR." }, 500);
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return jsonResponse({ error: "Phiên đăng nhập không hợp lệ." }, 401);
  }

  if (Number(request.headers.get("content-length")) > MAX_REQUEST_BYTES) {
    return jsonResponse({ error: "Yêu cầu quét hóa đơn vượt quá dung lượng cho phép." }, 413);
  }

  let body: unknown;
  try {
    body = await readImageRequest(request);
  } catch (error) {
    if (error instanceof RangeError) {
      return jsonResponse({ error: "Yêu cầu quét hóa đơn vượt quá dung lượng cho phép." }, 413);
    }
    return jsonResponse({ error: "Dữ liệu gửi lên không hợp lệ." }, 400);
  }

  if (typeof body !== "object" || body === null ||
      !("image_data_url" in body) || typeof body.image_data_url !== "string") {
    return jsonResponse({ error: "Thiếu ảnh hóa đơn." }, 400);
  }

  const imageMatch = body.image_data_url.match(
    /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/
  );

  if (!imageMatch || !ALLOWED_MIME_TYPES.includes(imageMatch[1])) {
    return jsonResponse({ error: "Chỉ chấp nhận ảnh JPG, PNG hoặc WebP." }, 400);
  }

  const base64 = imageMatch[2];
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  const estimatedBytes = Math.floor((base64.length - padding) * 3 / 4);

  if (estimatedBytes <= 0 || estimatedBytes > MAX_IMAGE_BYTES) {
    return jsonResponse({ error: "Ảnh dùng OCR không được vượt quá 4 MB trên gói Azure F0." }, 400);
  }

  let imageBytes: Uint8Array<ArrayBuffer>;

  try {
    imageBytes = decodeBase64(base64);
  } catch {
    return jsonResponse({ error: "Dữ liệu ảnh không phải Base64 hợp lệ." }, 400);
  }

  if (!hasValidImageSignature(imageBytes, imageMatch[1])) {
    return jsonResponse({ error: "Nội dung ảnh không khớp với định dạng đã khai báo." }, 400);
  }

  const normalizedAzureEndpoint = normalizeEndpoint(azureEndpoint);
  const analyzeUrl = `${normalizedAzureEndpoint}/documentintelligence/documentModels/prebuilt-receipt:analyze?api-version=${AZURE_API_VERSION}`;
  let analyzeResult: Record<string, unknown> | null = null;
  const azureSignal = AbortSignal.timeout(AZURE_TIMEOUT_MS);
  try {
    const analyzeResponse = await fetch(analyzeUrl, {
      method: "POST",
      redirect: "error",
      signal: azureSignal,
      headers: {
        "Ocp-Apim-Subscription-Key": azureApiKey,
        "Content-Type": imageMatch[1],
      },
      body: imageBytes,
    });

    if (!analyzeResponse.ok) {
      console.error("Azure OCR analyze error:", analyzeResponse.status, analyzeResponse.statusText);
      return jsonResponse({ error: azureErrorMessage(analyzeResponse.status) }, 502);
    }

    const operationLocation = analyzeResponse.headers.get("operation-location");

    if (
      !operationLocation ||
      !isTrustedOperationLocation(operationLocation, normalizedAzureEndpoint)
    ) {
      return jsonResponse({ error: "Azure OCR không trả về mã theo dõi kết quả." }, 502);
    }

    for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt += 1) {
      await wait(attempt < 4 ? 500 : 1000);
      const resultResponse = await fetch(operationLocation, {
        headers: { "Ocp-Apim-Subscription-Key": azureApiKey },
        redirect: "error",
        signal: azureSignal,
      });

      if (!resultResponse.ok) {
        console.error("Azure OCR result error:", resultResponse.status, resultResponse.statusText);
        return jsonResponse({ error: azureErrorMessage(resultResponse.status) }, 502);
      }

      const result = await resultResponse.json();

      if (result.status === "succeeded") {
        analyzeResult = result;
        break;
      }

      if (result.status === "failed") {
        console.error("Azure OCR processing failed.");
        return jsonResponse({ error: "Azure OCR không thể xử lý hóa đơn này." }, 502);
      }
    }

  } catch {
    const status = azureSignal.aborted ? 504 : 502;
    return jsonResponse({ error: status === 504
      ? "Azure OCR xử lý quá lâu. Vui lòng thử lại."
      : "Không thể kết nối dịch vụ OCR. Vui lòng thử lại." }, status);
  }

  if (!analyzeResult) {
    return jsonResponse({ error: "Azure OCR xử lý quá lâu. Vui lòng thử lại." }, 504);
  }

  const azureAnalysis = (analyzeResult as {
    analyzeResult?: {
      content?: string;
      documents?: Array<{ fields?: Record<string, AzureField> }>;
    };
  }).analyzeResult;
  const document = azureAnalysis?.documents?.[0];
  const fields = document?.fields || {};
  const merchant = fieldText(fields.MerchantName);
  const date = fields.TransactionDate?.valueDate || fieldText(fields.TransactionDate);
  const amount = fields.Total?.valueCurrency?.amount ?? null;
  const currency = fields.Total?.valueCurrency?.currencyCode || fieldText(fields.TotalCurrencyCode);
  const items = extractItems(fields.Items);
  const confidenceValues = [fields.MerchantName, fields.TransactionDate, fields.Total]
    .map((field) => field?.confidence)
    .filter((value): value is number => typeof value === "number");
  const confidence = confidenceValues.length
    ? confidenceValues.reduce((sum, value) => sum + value, 0) / confidenceValues.length
    : 0;
  const searchableText = [merchant, azureAnalysis?.content, fieldText(fields.MerchantAddress)]
    .filter(Boolean)
    .join(" ");

  return jsonResponse({
    receipt: {
      merchant,
      transaction_date: date,
      amount,
      currency,
      items,
      suggested_type: "expense",
      suggested_category: inferCategory(searchableText),
      note: buildItemsNote(items, merchant, currency),
      confidence: Math.round(confidence * 1000) / 1000,
    },
  });
});
