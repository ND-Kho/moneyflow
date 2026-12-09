import { supabase } from "./supabase";
import { buildReceiptCriteria, findReceiptDuplicates, hashReceipt } from "../utils/receiptDuplicates";

const receiptQueryFields = "id,title,amount,transaction_date,receipt_sha256";

export async function checkReceiptDuplicates({ transaction, ocr, userId, editingId, signal }) {
  const criteria = buildReceiptCriteria(transaction, ocr);
  const fingerprint = await hashReceipt(transaction.receiptFile);
  if (signal.aborted) throw new DOMException("Đã đổi phiên đăng nhập.", "AbortError");
  const query = () => supabase.from("transactions").select(receiptQueryFields)
    .eq("user_id", userId).abortSignal(signal);

  const dates = new Map(criteria.map(({ date, amount }) => [date + ":" + amount, { date, amount }]));
  const requests = Array.from(dates.values(), ({ date, amount }) =>
    query().eq("transaction_date", date).eq("amount", amount));
  if (fingerprint) requests.push(query().eq("receipt_sha256", fingerprint));

  const results = await Promise.all(requests);
  const rows = results.flatMap(({ data, error }) => {
    if (error) throw error;
    return data ?? [];
  });

  return { fingerprint, duplicates: findReceiptDuplicates(rows, { criteria, editingId, fingerprint }) };
}
