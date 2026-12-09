import { useEffect, useRef, useState } from "react";
import ReceiptCamera from "./ReceiptCamera";
import { supabase } from "../lib/supabase";
import {
  formatCurrency,
  formatCurrencyInput,
  getOcrConfidenceStatus,
  parseCurrencyInput,
  sanitizeCurrencyInput,
} from "../utils/finance";
import { getTodayKey, isValidDate } from "../utils/dates";
import { categoryKey, cleanCategory, expenseCategories, incomeCategories, MAX_CATEGORY_LENGTH } from "../utils/categories";
import { formatReportDay } from "../utils/statistics";

const MAX_TITLE_LENGTH = 100;
const MAX_NOTE_LENGTH = 500;
const MAX_RECEIPT_SIZE = 5 * 1024 * 1024;
const MAX_OCR_RECEIPT_SIZE = 4 * 1024 * 1024;
const OCR_TIMEOUT_MS = 35_000;
const ALLOWED_RECEIPT_TYPES = ["image/jpeg", "image/png", "image/webp"];

const categoryIcons = {
  "Ăn uống": "🍜",
  "Di chuyển": "⛽",
  "Học tập": "📘",
  "Giải trí": "🎬",
  "Mua sắm": "🛍️",
  "Hóa đơn": "🧾",
  Lương: "💼",
  "Làm thêm": "💻",
  Thưởng: "🎁",
  "Quà tặng": "🎉",
  Khác: "💳",
};

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Không thể đọc ảnh hóa đơn."));
    reader.readAsDataURL(file);
  });
}

const defaultCategoriesByType = { income: incomeCategories, expense: expenseCategories };

function categoryFields(categories, category) {
  const name = categories.find((option) => categoryKey(option) === categoryKey(category));
  return name
    ? { category: name, otherCategory: "" }
    : { category: "Khác", otherCategory: category || "" };
}

function TransactionForm({
  mode = "manual",
  draft,
  initialTransaction,
  categoriesByType = defaultCategoriesByType,
  onClose,
  onSubmit,
  onReceiptCheck,
}) {
  const isEditing = Boolean(initialTransaction);
  const isRecurring = mode === "recurring";

  const [form, setForm] = useState(
    initialTransaction
      ? {
          ...initialTransaction,
          ...categoryFields(categoriesByType[initialTransaction.type] ?? categoriesByType.expense, initialTransaction.category),
          title: initialTransaction.title || "",
          amount: String(initialTransaction.amount ?? ""),
          date: initialTransaction.date || getTodayKey(),
          note: initialTransaction.note || "",
        }
      : {
      type: "expense",
      title: "",
      amount: "",
      category: "Ăn uống",
      date: getTodayKey(),
      note: "",
      ...draft,
      ...categoryFields(categoriesByType[draft?.type] ?? categoriesByType.expense, draft?.category ?? "Ăn uống"),
        }
  );
  const [errors, setErrors] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [duplicateWarning, setDuplicateWarning] = useState(null);
  const savingRef = useRef(false);
  const [receiptFile, setReceiptFile] = useState(null);
  const [isCameraOpen, setIsCameraOpen] = useState(mode === "scan");
  const [removeReceipt, setRemoveReceipt] = useState(false);
  const [isOcrLoading, setIsOcrLoading] = useState(false);
  const [ocrResult, setOcrResult] = useState(null);
  const [ocrConfidence, setOcrConfidence] = useState(
    initialTransaction?.receipt_ocr_confidence ?? null
  );
  const [ocrProcessedAt, setOcrProcessedAt] = useState(
    initialTransaction?.receipt_ocr_processed_at ?? null
  );
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState("");
  const receiptInputRef = useRef(null);
  const closeButtonRef = useRef(null);
  const ocrRequestRef = useRef(null);
  const amountInputRef = useRef(null);
  const modalRef = useRef(null);
  const titleInputRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const isBusyRef = useRef(false);

  const categories = categoriesByType[form.type] ?? categoriesByType.expense;
  const ocrStatus = getOcrConfidenceStatus(ocrConfidence);
  const visibleWarning = duplicateWarning?.form === form && duplicateWarning?.file === receiptFile
    ? duplicateWarning : null;

  useEffect(() => () => ocrRequestRef.current?.abort(), []);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    isBusyRef.current = isSubmitting || (isOcrLoading && mode !== "scan");
  }, [isSubmitting, isOcrLoading, mode]);

  useEffect(() => {
    const previouslyFocusedElement = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (mode === "scan") closeButtonRef.current?.focus();
    else if (mode === "repeat" || mode === "recurring") amountInputRef.current?.focus();
    else titleInputRef.current?.focus();

    function handleKeyDown(event) {
      if (event.key === "Escape" && !isBusyRef.current) {
        onCloseRef.current();
        return;
      }

      if (event.key !== "Tab" || !modalRef.current) {
        return;
      }

      const focusableElements = modalRef.current.querySelectorAll(
        'button:not([disabled]), input:not([disabled]):not([hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];

      if (event.shiftKey && document.activeElement === firstElement) {
        event.preventDefault();
        lastElement?.focus();
      } else if (!event.shiftKey && document.activeElement === lastElement) {
        event.preventDefault();
        firstElement?.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocusedElement?.focus?.();
    };
  }, [mode]);

  useEffect(() => {
    if (!receiptFile) {
      setReceiptPreviewUrl("");
      return undefined;
    }

    const previewUrl = URL.createObjectURL(receiptFile);
    setReceiptPreviewUrl(previewUrl);

    return () => URL.revokeObjectURL(previewUrl);
  }, [receiptFile]);

  useEffect(() => {
    if (mode !== "scan" || isCameraOpen || isOcrLoading || !ocrResult) return;
    const amount = Math.round(Number(ocrResult.amount));
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      amountInputRef.current?.focus();
    } else if (typeof ocrResult.merchant !== "string" || !ocrResult.merchant.trim()) {
      titleInputRef.current?.focus();
    }
  }, [isCameraOpen, isOcrLoading, mode, ocrResult]);

  function handleTypeChange(type) {
    const defaultCategory =
      type === "income" ? incomeCategories[0] : expenseCategories[0];

    setForm({
      ...form,
      type,
      category: defaultCategory,
      otherCategory: "",
    });
    setErrors((currentErrors) => ({
      ...currentErrors,
      type: "",
      category: "",
    }));
  }

  function handleChange(event) {
    const { name, value } = event.target;
    const nextValue = name === "amount" ? sanitizeCurrencyInput(value) : value;

    setForm({
      ...form,
      [name]: nextValue,
      ...(name === "category" && value !== "Khác" ? { otherCategory: "" } : {}),
    });

    if (errors[name]) {
      setErrors((currentErrors) => ({
        ...currentErrors,
        [name]: "",
      }));
    }
  }

  function handleReceiptChange(event) {
    const [file] = event.currentTarget.files;
    if (file && !selectReceipt(file)) event.currentTarget.value = "";
  }

  function selectReceipt(file) {
    if (!ALLOWED_RECEIPT_TYPES.includes(file.type)) {
      setErrors((currentErrors) => ({
        ...currentErrors,
        receipt: "Chỉ chấp nhận ảnh JPG, PNG hoặc WebP.",
      }));
      return false;
    }

    if (!file.size || file.size > (mode === "scan" ? MAX_OCR_RECEIPT_SIZE : MAX_RECEIPT_SIZE)) {
      setErrors((currentErrors) => ({
        ...currentErrors,
        receipt: mode === "scan" ? "Vui lòng chọn ảnh hợp lệ, tối đa 4 MB để quét." : "Vui lòng chọn ảnh hợp lệ, tối đa 5 MB.",
      }));
      return false;
    }

    setReceiptFile(file);
    setRemoveReceipt(false);
    setOcrResult(null);
    setOcrConfidence(null);
    setOcrProcessedAt(null);
    setErrors((currentErrors) => ({
      ...currentErrors,
      receipt: "",
    }));
    if (mode === "scan") {
      setIsCameraOpen(false);
      closeButtonRef.current?.focus();
      setForm({ type: "expense", title: "", amount: "", category: "Ăn uống", otherCategory: "", date: getTodayKey(), note: "" });
      void handleOcrReceipt(file);
    }
    return true;
  }

  function clearSelectedReceipt() {
    setReceiptFile(null);
    setOcrResult(null);
    setOcrConfidence(null);
    setOcrProcessedAt(null);

    if (receiptInputRef.current) {
      receiptInputRef.current.value = "";
    }
  }

  async function handleOcrReceipt(file) {
    if (!file || ocrRequestRef.current) {
      return;
    }

    const controller = new AbortController();
    ocrRequestRef.current = controller;
    setIsOcrLoading(true);
    setErrors((currentErrors) => ({
      ...currentErrors,
      receipt: "",
      ocr: "",
    }));

    try {
      const imageDataUrl = await readFileAsDataUrl(file);
      if (controller.signal.aborted) return;
      const { data, error } = await supabase.functions.invoke("ocr-receipt", {
        body: { image_data_url: imageDataUrl },
        signal: controller.signal,
        timeout: OCR_TIMEOUT_MS,
      });

      if (controller.signal.aborted) return;
      if (error) {
        let errorMessage = error.message;

        if (error.name === "AbortError" || error.context?.name === "AbortError") {
          errorMessage = "Đọc hóa đơn quá lâu. Hãy thử đọc lại, quét ảnh khác hoặc nhập thông tin.";
        } else if (error.context instanceof Response) {
          try {
            const errorBody = await error.context.clone().json();
            errorMessage = errorBody.error || errorMessage;
          } catch {
            // Keep the original Supabase Functions error message.
          }
        }

        throw new Error(errorMessage);
      }

      const receipt = data?.receipt;

      if (!receipt || typeof receipt !== "object") {
        throw new Error("OCR không trả về dữ liệu hợp lệ.");
      }

      const nextType = receipt.suggested_type === "income" ? "income" : "expense";
      const validCategories =
        nextType === "income" ? incomeCategories : expenseCategories;
      const nextCategory = validCategories.includes(receipt.suggested_category)
        ? receipt.suggested_category
        : "Khác";
      const nextAmount = Math.round(Number(receipt.amount));
      const hasValidAmount = Number.isSafeInteger(nextAmount) && nextAmount > 0;

      setForm((currentForm) => ({
        ...currentForm,
        type: nextType,
        category: nextCategory,
        otherCategory: "",
        title:
          typeof receipt.merchant === "string" && receipt.merchant.trim()
            ? receipt.merchant.trim().slice(0, MAX_TITLE_LENGTH)
            : mode === "scan" ? "" : currentForm.title,
        amount:
          hasValidAmount
            ? String(nextAmount)
            : mode === "scan" ? "" : currentForm.amount,
        date: isValidDate(receipt.transaction_date)
          ? receipt.transaction_date
          : mode === "scan" ? getTodayKey() : currentForm.date,
        note:
          (mode === "scan" || !currentForm.note) && typeof receipt.note === "string"
            ? receipt.note.slice(0, MAX_NOTE_LENGTH)
            : currentForm.note,
      }));
      setOcrResult(receipt);
      setOcrConfidence(
        receipt.confidence != null && Number.isFinite(Number(receipt.confidence))
          ? Math.min(Math.max(Number(receipt.confidence), 0), 1)
          : null
      );
      setOcrProcessedAt(new Date().toISOString());
    } catch (error) {
      if (controller.signal.aborted) return;
      console.error("Lỗi OCR hóa đơn:", error);
      setErrors((currentErrors) => ({
        ...currentErrors,
        ocr:
          error.message || "Không thể đọc hóa đơn. Vui lòng thử lại.",
      }));
    } finally {
      ocrRequestRef.current = null;
      if (!controller.signal.aborted) setIsOcrLoading(false);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (savingRef.current || isOcrLoading) return;

    const amount = parseCurrencyInput(form.amount);
    const nextErrors = {};

    if (!form.title.trim()) {
      nextErrors.title = "Vui lòng nhập nội dung giao dịch.";
    } else if (form.title.trim().length > MAX_TITLE_LENGTH) {
      nextErrors.title = `Nội dung không được vượt quá ${MAX_TITLE_LENGTH} ký tự.`;
    }

    if (!Number.isSafeInteger(amount) || amount <= 0) {
      nextErrors.amount = "Số tiền phải là số nguyên dương hợp lệ.";
    }

    if (!isValidDate(form.date)) {
      nextErrors.date = "Vui lòng chọn ngày giao dịch hợp lệ.";
    } else if (form.date > getTodayKey()) {
      nextErrors.date = "Ngày giao dịch không được ở trong tương lai.";
    }

    const otherCategory = cleanCategory(form.otherCategory);
    const isOther = form.category === "Khác";
    const isLegacyOther = initialTransaction?.category === "Khác" && initialTransaction.type === form.type;
    if (isOther && !otherCategory && !isLegacyOther) {
      nextErrors.otherCategory = "Nhập tên danh mục cụ thể.";
    } else if (isOther && otherCategory.length > MAX_CATEGORY_LENGTH) {
      nextErrors.otherCategory = `Tên danh mục tối đa ${MAX_CATEGORY_LENGTH} ký tự.`;
    } else if (isOther && categoryKey(otherCategory) === "khác") {
      nextErrors.otherCategory = "Nhập tên cụ thể cho khoản thu hoặc chi này.";
    }

    if (!categories.includes(form.category)) {
      nextErrors.category = "Danh mục không phù hợp với loại giao dịch.";
    }

    if (form.note.trim().length > MAX_NOTE_LENGTH) {
      nextErrors.note = `Ghi chú không được vượt quá ${MAX_NOTE_LENGTH} ký tự.`;
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      window.requestAnimationFrame(() => {
        modalRef.current
          ?.querySelector('[aria-invalid="true"]')
          ?.focus();
      });
      return;
    }

    setErrors({});
    savingRef.current = true;
    setIsSubmitting(true);

    try {
      const standardName = categories.find((name) => categoryKey(name) === categoryKey(otherCategory));
      const category = isOther ? standardName ?? (otherCategory || "Khác") : form.category;
      const transaction = {
        ...form,
        category,
        title: form.title.trim(),
        note: form.note.trim(),
        amount,
        icon: Object.hasOwn(categoryIcons, category) ? categoryIcons[category] : categoryIcons["Khác"],
        receiptFile,
        removeReceipt,
        receiptOcrConfidence: removeReceipt ? null : ocrConfidence,
        receiptOcrProcessedAt: removeReceipt ? null : ocrProcessedAt,
      };

      if (receiptFile && onReceiptCheck) {
        let check;
        try {
          check = await onReceiptCheck(transaction, ocrResult);
        } catch {
          setErrors({ submit: "Không thể đối chiếu hóa đơn lúc này. Hãy thử lưu lại." });
          return;
        }
        transaction.receiptFingerprint = check.fingerprint;
        const ids = check.duplicates.map(({ id }) => id).sort().join(",");
        if (ids && (event.nativeEvent.submitter?.value !== "allow-duplicate" || visibleWarning?.ids !== ids)) {
          setDuplicateWarning({ ids, form, file: receiptFile, rows: check.duplicates });
          return;
        }
      }

      const wasSaved = await onSubmit(transaction);
      if (!wasSaved) setErrors({ submit: "Không thể lưu giao dịch. Vui lòng kiểm tra và thử lại." });
    } catch {
      setErrors({ submit: "Đã xảy ra lỗi khi lưu giao dịch. Vui lòng thử lại." });
    } finally {
      savingRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <div
      className={isCameraOpen ? "modal-backdrop receipt-camera-backdrop" : "modal-backdrop"}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isBusyRef.current) {
          onClose();
        }
      }}
    >
      <section
        className={isCameraOpen ? "transaction-modal receipt-camera-modal" : "transaction-modal"}
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="transaction-modal-title"
      >
        <div className="modal-header">
          <div>
            {mode !== "scan" && (
              <p className="page-label">{isEditing ? "CHỈNH SỬA GIAO DỊCH" : "GIAO DỊCH MỚI"}</p>
            )}

            <h2 id="transaction-modal-title">
              {isEditing
                ? "Cập nhật thông tin giao dịch"
                : mode === "scan" ? (isCameraOpen ? "Quét hóa đơn" : "Kiểm tra hóa đơn")
                : isRecurring ? "Ghi nhận khoản định kỳ"
                : mode === "repeat" ? "Ghi lại hôm nay" : "Thêm khoản thu hoặc chi"}
            </h2>
          </div>

          <button
            className="close-button"
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            disabled={isSubmitting || (isOcrLoading && mode !== "scan")}
            aria-label="Đóng form"
          >
            ×
          </button>
        </div>

        {isCameraOpen ? (
          <ReceiptCamera accept={ALLOWED_RECEIPT_TYPES.join(",")} fileError={errors.receipt} onSelect={selectReceipt} />
        ) : mode === "scan" && isOcrLoading ? (
          <div className="receipt-reading" role="status">
            {receiptPreviewUrl && <img src={receiptPreviewUrl} alt="Ảnh hóa đơn đang đọc" />}
            <p>Đang đọc hóa đơn…</p>
          </div>
        ) : <form className={mode === "scan" ? `transaction-form scan-review${ocrResult ? "" : " scan-first"}` : "transaction-form"} onSubmit={handleSubmit}>
          <div className="type-switch">
            <button
              className={form.type === "expense" ? "selected expense" : ""}
              type="button"
              onClick={() => handleTypeChange("expense")}
            >
              Khoản chi
            </button>

            <button
              className={form.type === "income" ? "selected income" : ""}
              type="button"
              onClick={() => handleTypeChange("income")}
            >
              Khoản thu
            </button>
          </div>

          <label>
            Nội dung giao dịch
            <input
              name="title"
              type="text"
              ref={titleInputRef}
              value={form.title}
              onChange={handleChange}
              maxLength={MAX_TITLE_LENGTH}
              required
              aria-invalid={Boolean(errors.title)}
              aria-describedby={errors.title ? "title-error" : undefined}
              placeholder="Ví dụ: Ăn trưa, đổ xăng, lương làm thêm..."
            />
            {errors.title && <span className="field-error" id="title-error">{errors.title}</span>}
          </label>

          <label>
            Số tiền
            <input
              ref={amountInputRef}
              name="amount"
              type="text"
              inputMode="numeric"
              value={formatCurrencyInput(form.amount)}
              onChange={handleChange}
              required
              aria-invalid={Boolean(errors.amount)}
              aria-describedby={errors.amount ? "amount-error" : "amount-hint"}
              placeholder="Ví dụ: 45.000"
            />
            <span className="field-hint input-hint" id="amount-hint">
              Số tiền Việt Nam đồng (₫)
            </span>
            {errors.amount && <span className="field-error" id="amount-error">{errors.amount}</span>}
          </label>

          <div className="form-grid">
            <label>
              Danh mục
              <select
                name="category"
                value={form.category}
                onChange={handleChange}
                aria-invalid={Boolean(errors.category)}
                aria-describedby={errors.category ? "category-error" : undefined}
              >
                {categories.map((category) => (
                  <option value={category} key={category}>
                    {category}
                  </option>
                ))}
              </select>
              {errors.category && (
                <span className="field-error" id="category-error">{errors.category}</span>
              )}
            </label>

            <label>
              Ngày giao dịch
              <input
                name="date"
                type="date"
                max={getTodayKey()}
                value={form.date}
                onChange={handleChange}
                required
                aria-invalid={Boolean(errors.date)}
                aria-describedby={errors.date ? "date-error" : undefined}
              />
              {errors.date && <span className="field-error" id="date-error">{errors.date}</span>}
            </label>
          </div>

          {form.category === "Khác" && (
            <label>
              Tên danh mục cụ thể
              <input
                name="otherCategory"
                type="text"
                value={form.otherCategory}
                onChange={handleChange}
                maxLength={MAX_CATEGORY_LENGTH}
                placeholder={form.type === "income" ? "Ví dụ: Bán đồ cũ" : "Ví dụ: Khám sức khỏe"}
                aria-invalid={Boolean(errors.otherCategory)}
                aria-describedby={errors.otherCategory ? "other-category-error" : undefined}
              />
              {errors.otherCategory && <span className="field-error" id="other-category-error">{errors.otherCategory}</span>}
            </label>
          )}

          <label>
            Ghi chú
            <textarea
              name="note"
              rows="3"
              value={form.note}
              onChange={handleChange}
              maxLength={MAX_NOTE_LENGTH}
              aria-invalid={Boolean(errors.note)}
              aria-describedby={errors.note ? "note-error" : "note-hint"}
              placeholder="Có thể bỏ trống"
            />
            <span className="field-hint" id="note-hint">
              {form.note.length}/{MAX_NOTE_LENGTH} ký tự
            </span>
            {errors.note && <span className="field-error" id="note-error">{errors.note}</span>}
          </label>

          {!isRecurring && <div className="receipt-upload">
            <label htmlFor="receipt-file">Ảnh hóa đơn</label>
            <input
              id="receipt-file"
              type="file"
              ref={receiptInputRef}
              accept="image/jpeg,image/png,image/webp"
              disabled={isSubmitting || isOcrLoading}
              onChange={handleReceiptChange}
              aria-describedby="receipt-hint"
            />
            {mode === "scan" && (
              <button className="secondary-button" type="button" disabled={isSubmitting || isOcrLoading}
                onClick={() => {
                  setErrors((currentErrors) => ({ ...currentErrors, receipt: "" }));
                  setIsCameraOpen(true);
                  closeButtonRef.current?.focus();
                }}>{receiptFile ? "Quét lại bằng camera" : "Mở camera"}</button>
            )}
            <span className="field-hint receipt-hint" id="receipt-hint">
              {mode === "scan" ? "Chọn ảnh để đọc tự động • Tối đa 4 MB" : "Không bắt buộc • JPG, PNG hoặc WebP • Tối đa 5 MB"}
            </span>
            {receiptFile && (
              <div className="receipt-preview-card">
                {receiptPreviewUrl && (
                  <img
                    src={receiptPreviewUrl}
                    alt="Xem trước ảnh hóa đơn đã chọn"
                  />
                )}
                <div className="receipt-selection">
                  <span title={receiptFile.name}>{receiptFile.name}</span>
                  <button
                    type="button"
                    onClick={clearSelectedReceipt}
                    disabled={isSubmitting || isOcrLoading}
                  >
                    Bỏ chọn
                  </button>
                </div>
              </div>
            )}
            {receiptFile && (
              <button
                className="ocr-button"
                type="button"
                onClick={() => handleOcrReceipt(receiptFile)}
                disabled={isSubmitting || isOcrLoading}
              >
                {isOcrLoading
                  ? "Đang đọc hóa đơn..."
                  : mode === "scan" ? "Đọc lại hóa đơn" : "Đọc hóa đơn bằng OCR"}
              </button>
            )}
            {ocrResult && (
              <div className={`ocr-result ${ocrStatus.className}`} role="status">
                <strong>
                  {mode === "scan" ? "Kiểm tra thông tin trước khi lưu" : `OCR đã điền dữ liệu • ${ocrStatus.label}`}
                  {ocrConfidence !== null
                    ? ` • Tin cậy ${Math.round(ocrConfidence * 100)}%`
                    : ""}
                </strong>
                <p>
                  {ocrStatus.message}
                  {Array.isArray(ocrResult.items) && ocrResult.items.length > 0
                    ? ` Đã nhận diện ${ocrResult.items.length} món.`
                    : ""}
                </p>
              </div>
            )}
            {initialTransaction?.receipt_path && !receiptFile && (
              <div className="receipt-selection existing-receipt">
                <span>
                  {removeReceipt
                    ? "Hóa đơn hiện tại sẽ bị xóa"
                    : "Giao dịch đang có ảnh hóa đơn"}
                </span>
                <button
                  type="button"
                  onClick={() => setRemoveReceipt((currentValue) => !currentValue)}
                  disabled={isSubmitting || isOcrLoading}
                >
                  {removeReceipt ? "Giữ lại" : "Xóa hóa đơn"}
                </button>
              </div>
            )}
            {errors.receipt && (
              <span className="field-error">{errors.receipt}</span>
            )}
            {errors.ocr && <span className="field-error" role="alert">{errors.ocr}</span>}
          </div>}

          {visibleWarning && (
            <section className="receipt-duplicate-warning" role="alert" aria-label="Hóa đơn có thể bị trùng">
              <strong>Hóa đơn có thể bị trùng</strong>
              <ul>
                {visibleWarning.rows.slice(0, 4).map((row) => (
                  <li key={row.id}>
                    {row.title} · {formatReportDay(row.transaction_date, true)} · {formatCurrency(row.amount)}
                    {row.sameImage && " · Trùng ảnh hóa đơn"}
                  </li>
                ))}
              </ul>
              {visibleWarning.rows.length > 4 && <p>Và {visibleWarning.rows.length - 4} giao dịch tương tự.</p>}
            </section>
          )}

          {errors.submit && (
            <p className="form-submit-error" role="alert">
              {errors.submit}
            </p>
          )}

          <div className="form-actions">
            <button
              className="secondary-button"
              type="button"
              onClick={onClose}
              disabled={isSubmitting || isOcrLoading}
            >
              Hủy
            </button>

            <button
              className="primary-button"
              type="submit"
              value={visibleWarning ? "allow-duplicate" : "save"}
              disabled={isSubmitting || isOcrLoading}
            >
              {isSubmitting
                ? "Đang lưu..."
                : visibleWarning
                ? "Vẫn lưu giao dịch"
                : isEditing
                ? "Lưu thay đổi"
                : mode === "scan" || isRecurring ? "Xác nhận và lưu" : "Lưu giao dịch"}
            </button>
          </div>
        </form>}
      </section>
    </div>
  );
}

export default TransactionForm;
