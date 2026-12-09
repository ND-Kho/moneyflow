import { useState } from "react";
import { categoryKey, cleanCategory, expenseCategories, incomeCategories } from "../utils/categories";
import { getTodayKey, isValidDate } from "../utils/dates";
import { formatCurrency, formatCurrencyInput, parseCurrencyInput, sanitizeCurrencyInput } from "../utils/finance";
import { isReminderDue } from "../utils/planning";
import { formatReportDay } from "../utils/statistics";

function RuleEditor({ rule, onSave, onCancel }) {
  const today = getTodayKey();
  const [form, setForm] = useState({
    title: rule?.title ?? "",
    type: rule?.type ?? "expense",
    category: rule?.category ?? "",
    amount: String(rule?.amount ?? ""),
    due: rule?.next_due_on ?? today,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const minDay = rule ? [today, rule.next_due_on.slice(0, 7) + "-01"].sort()[1] : today;
  const categories = form.type === "income" ? incomeCategories : expenseCategories;

  function change(field) {
    return (event) => {
      const value = field === "amount" ? sanitizeCurrencyInput(event.target.value) : event.target.value;
      setForm((current) => ({ ...current, [field]: value, ...(field === "type" ? { category: "" } : {}) }));
    };
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const title = form.title.trim();
    const key = categoryKey(form.category);
    const category = categories.find((name) => categoryKey(name) === key) ?? cleanCategory(form.category);
    const amount = form.amount === "" ? null : parseCurrencyInput(form.amount);
    const dateChanged = form.due !== rule?.next_due_on;
    if (!title || title.length > 100 || !key || key === "khác" || category.length > 60 ||
        (amount !== null && (!Number.isSafeInteger(amount) || amount <= 0)) ||
        !isValidDate(form.due) || (dateChanged && form.due < minDay)) {
      setError("Kiểm tra tên khoản định kỳ, danh mục, số tiền và ngày đến hạn.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      await onSave({
        title, type: form.type, category, amount,
        ...(dateChanged ? { next_due_on: form.due, day_of_month: Number(form.due.slice(8)), remind_on: null } : {}),
      }, rule);
      onCancel();
    } catch {
      setError("Không thể lưu lịch. Hãy kiểm tra lại ngày đến hạn rồi thử lại.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="plan-form recurring-editor" onSubmit={submit}>
      <label>Tên khoản định kỳ
        <input value={form.title} onChange={change("title")} maxLength={100} required disabled={busy} />
      </label>
      <label>Loại giao dịch
        <select value={form.type} onChange={change("type")} disabled={busy}>
          <option value="expense">Khoản chi</option>
          <option value="income">Khoản thu</option>
        </select>
      </label>
      <label>Danh mục
        <input list="recurring-category-options" value={form.category} onChange={change("category")}
          maxLength={60} placeholder="Chọn hoặc nhập tên" required disabled={busy} />
        <datalist id="recurring-category-options">
          {categories.filter((name) => name !== "Khác").map((name) => <option key={name} value={name} />)}
        </datalist>
      </label>
      <label>Số tiền dự kiến
        <input inputMode="numeric" value={formatCurrencyInput(form.amount)} onChange={change("amount")}
          placeholder="Để trống nếu thay đổi mỗi kỳ" disabled={busy} />
      </label>
      <label>{rule ? "Ngày đến hạn kỳ kế tiếp" : "Ngày đến hạn đầu tiên"}
        <input type="date" min={rule?.next_due_on < minDay ? rule.next_due_on : minDay}
          value={form.due} onChange={change("due")} required disabled={busy} />
      </label>
      <div className="plan-actions">
        <button type="submit" className="primary-button" disabled={busy}>Lưu lịch định kỳ</button>
        <button type="button" className="secondary-button" disabled={busy} onClick={onCancel}>Hủy</button>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
    </form>
  );
}

export default function RecurringManager({ recurring, transactions, onRecord, onResolve }) {
  const [editor, setEditor] = useState(null);
  const [action, setAction] = useState(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const today = getTodayKey();

  function startAction(rule, kind) {
    setEditor(null);
    setAction({ id: rule.id, kind });
    setValue("");
    setError("");
  }

  async function submitAction(event, rule) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (action.kind === "snooze") {
        if (!isValidDate(value) || value <= today) {
          setError("Chọn ngày nhắc mới sau hôm nay.");
          return;
        }
        await recurring.save({ remind_on: value }, rule);
      } else if (action.kind === "archive") {
        await recurring.save({ archived: true }, rule);
      } else {
        await onResolve(rule, action.kind, value);
      }
      setAction(null);
    } catch {
      setError("Không thể cập nhật khoản định kỳ. Lịch hoặc giao dịch có thể đã thay đổi trên tab khác.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel plan-panel" aria-labelledby="recurring-title">
      <div className="plan-row-heading">
        <div className="plan-heading">
          <h2 id="recurring-title" tabIndex={-1}>Lịch hằng tháng</h2>
          <p>Đến hạn, MoneyFlow nhắc cậu kiểm tra và ghi nhận khoản thu hoặc chi.</p>
        </div>
        {!recurring.failed && !recurring.loading && !editor && (
          <button type="button" className="primary-button" onClick={() => { setAction(null); setEditor({ rule: null }); }}>
            Thêm lịch
          </button>
        )}
      </div>
      {recurring.loading && <p role="status">Đang tải lịch định kỳ…</p>}
      {recurring.failed && <div className="plan-actions">
        <p role="alert">Không thể tải lịch định kỳ.</p>
        <button type="button" className="secondary-button" onClick={recurring.retry}>Thử lại</button>
      </div>}
      {editor && <RuleEditor key={editor.rule?.id ?? "new"} rule={editor.rule}
        onSave={recurring.save} onCancel={() => setEditor(null)} />}
      {!recurring.loading && !recurring.failed && recurring.rules.length === 0 && !editor && <p>Chưa có lịch định kỳ.</p>}
      <div className="plan-list">
        {recurring.rules.map((rule) => {
          const due = isReminderDue(rule, today);
          const options = action?.id === rule.id && action.kind === "link"
            ? transactions.filter((transaction) => transaction.type === rule.type && !transaction.recurring_rule_id)
              .sort((a, b) => b.date.localeCompare(a.date))
            : [];
          return (
            <article key={rule.id} className="plan-list-row">
              <div className="plan-row-heading">
                <h3>{rule.title}</h3>
                {due && <strong className="plan-warning">{rule.next_due_on < today ? "Quá hạn" : "Đến hạn hôm nay"}</strong>}
              </div>
              <p>{rule.type === "income" ? "Khoản thu" : "Khoản chi"} · {rule.category} · {rule.amount == null ? "Số tiền thay đổi" : formatCurrency(rule.amount)}</p>
              <p>Hạn {formatReportDay(rule.next_due_on, true)}
                {rule.remind_on && ` · Nhắc lại ${formatReportDay(rule.remind_on, true)}`}</p>
              {!editor && !action && (
                <div className="plan-actions">
                  {due && <>
                    <button type="button" className="primary-button" onClick={() => onRecord(rule)}>Ghi nhận {rule.type === "income" ? "đã thu" : "đã trả"}</button>
                    <button type="button" className="secondary-button" onClick={() => startAction(rule, "link")}>Chọn giao dịch đã có</button>
                    <button type="button" className="journal-link" onClick={() => startAction(rule, "snooze")}>Dời ngày nhắc</button>
                    <button type="button" className="journal-link" onClick={() => startAction(rule, "skip")}>Bỏ qua kỳ này</button>
                  </>}
                  <button type="button" className="journal-link" onClick={() => setEditor({ rule })}>Sửa lịch</button>
                  <button type="button" className="journal-link" onClick={() => startAction(rule, "archive")}>Dừng lịch</button>
                </div>
              )}
              {action?.id === rule.id && (
                <form className="plan-actions" onSubmit={(event) => submitAction(event, rule)}>
                  {action.kind === "link" && (
                    <label>Giao dịch đã lưu
                      <select value={value} onChange={(event) => setValue(event.target.value)} required disabled={busy}>
                        <option value="">Chọn giao dịch</option>
                        {options.map((transaction) => <option value={transaction.id} key={transaction.id}>
                          {formatReportDay(transaction.date, true)} · {transaction.title} · {formatCurrency(transaction.amount)}
                        </option>)}
                      </select>
                    </label>
                  )}
                  {action.kind === "snooze" && (
                    <label>Ngày nhắc mới
                      <input type="date" value={value} onChange={(event) => setValue(event.target.value)}
                        required disabled={busy} />
                    </label>
                  )}
                  {action.kind === "archive" && <p>Dừng nhắc từ kỳ này. Giao dịch đã ghi nhận vẫn được lưu.</p>}
                  {action.kind === "skip" && <p>Chuyển lịch sang kỳ tiếp theo?</p>}
                  <button type="submit" className="primary-button" disabled={busy || (action.kind === "link" && !value)}>Xác nhận</button>
                  <button type="button" className="secondary-button" disabled={busy} onClick={() => setAction(null)}>Hủy</button>
                  {error && <p role="alert" className="field-error">{error}</p>}
                </form>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
