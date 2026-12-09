import { useState } from "react";
import { categoryKey, cleanCategory, expenseCategories } from "../utils/categories";
import { formatMonthLabel } from "../utils/dates";
import { formatCurrency, formatCurrencyInput, parseCurrencyInput, sanitizeCurrencyInput } from "../utils/finance";
import { buildCategoryTotals } from "../utils/statistics";

export default function CategoryBudgets({ month, transactions, budgets, rows, transactionsLoading }) {
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const options = new Map([
    ...expenseCategories,
    ...buildCategoryTotals(transactions, "expense").map(({ name }) => name),
    ...rows.map((row) => row.category),
  ].map((name) => [categoryKey(name), name]));

  async function submit(event) {
    event.preventDefault();
    if (busy || budgets.loading || budgets.failed) return;
    const key = categoryKey(category);
    const name = options.get(key) ?? cleanCategory(category);
    const limit = parseCurrencyInput(amount);
    if (!key || key.length > 60 || !Number.isSafeInteger(limit) || limit <= 0) {
      setMessage({ error: true, text: "Nhập danh mục tối đa 60 ký tự và ngân sách là số tiền dương hợp lệ." });
      return;
    }

    setBusy(true);
    try {
      await budgets.save({ category: name, category_key: key, amount: limit });
      setCategory("");
      setAmount("");
      setMessage({ text: "Đã lưu ngân sách danh mục." });
    } catch {
      setMessage({ error: true, text: "Không thể lưu ngân sách danh mục." });
    } finally {
      setBusy(false);
    }
  }

  async function remove(row) {
    setBusy(true);
    try {
      await budgets.remove(row.category_key);
      if (categoryKey(category) === row.category_key) {
        setCategory("");
        setAmount("");
      }
      setMessage({ text: "Đã xóa giới hạn của danh mục." });
    } catch {
      setMessage({ error: true, text: "Không thể xóa giới hạn của danh mục." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel plan-panel" aria-labelledby="category-budgets-title">
      <div className="plan-heading">
        <h2 id="category-budgets-title" tabIndex={-1}>Ngân sách theo danh mục</h2>
        <p>{formatMonthLabel(month)} · Cảnh báo từ 80% giới hạn.</p>
      </div>

      {budgets.loading ? <p role="status">Đang tải giới hạn danh mục…</p> : budgets.failed ? (
        <div className="plan-actions">
          <p role="alert">Không thể tải giới hạn danh mục.</p>
          <button type="button" className="secondary-button" onClick={budgets.retry}>Thử lại</button>
        </div>
      ) : <>
        <form className="plan-form" onSubmit={submit}>
          <label>Danh mục chi
            <input list="budget-category-options" value={category} onChange={(event) => setCategory(event.target.value)}
              maxLength={60} required placeholder="Chọn hoặc nhập tên" disabled={busy} />
            <datalist id="budget-category-options">
              {[...options.values()].map((name) => <option value={name} key={name} />)}
            </datalist>
          </label>
          <label>Giới hạn chi
            <input inputMode="numeric" value={formatCurrencyInput(amount)} disabled={busy} required
              onChange={(event) => setAmount(sanitizeCurrencyInput(event.target.value))} placeholder="Ví dụ 2.000.000" />
          </label>
          <button type="submit" className="primary-button" disabled={busy}>Lưu giới hạn</button>
        </form>
        {message && <p role={message.error ? "alert" : "status"} className={message.error ? "field-error" : undefined}>{message.text}</p>}
        {!rows.length && <p>Chưa có giới hạn cho danh mục nào trong tháng này.</p>}
        <div className="plan-list">
          {rows.map((row) => (
            <article className="plan-list-row" key={row.category_key}>
              <div className="plan-row-heading">
                <h3>{row.category}</h3>
                <div className="plan-actions">
                  <button type="button" className="journal-link" disabled={busy} aria-label={`Sửa giới hạn ${row.category}`}
                    onClick={() => { setCategory(row.category); setAmount(String(row.limit)); }}>Sửa</button>
                  <button type="button" className="journal-link" disabled={busy} aria-label={`Xóa giới hạn ${row.category}`}
                    onClick={() => remove(row)}>Xóa</button>
                </div>
              </div>
              {transactionsLoading ? <p>Đang tải chi tiêu…</p> : (
                <>
                  <p>Đã chi {formatCurrency(row.used)} / {formatCurrency(row.limit)}</p>
                  <progress className={row.status} value={Math.min(100, row.percent)} max="100"
                    aria-label={`Mức dùng ngân sách ${row.category}`} />
                  <p className={`plan-${row.status}`}>
                    {row.remaining < 0 ? `Vượt ${formatCurrency(-row.remaining)}`
                      : row.remaining === 0 ? "Đã chạm giới hạn"
                      : `Còn ${formatCurrency(row.remaining)}`} · {row.percent}% đã dùng
                  </p>
                </>
              )}
            </article>
          ))}
        </div>
      </>}
    </section>
  );
}
