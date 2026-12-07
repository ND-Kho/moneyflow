import { Fragment } from "react";
import { getTodayKey } from "../utils/dates";
import { formatCurrency } from "../utils/finance";
import Icon from "./Icon";

function dayLabel(date) {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (date === getTodayKey()) return "Hôm nay";
  if (date === getTodayKey(yesterday)) return "Hôm qua";
  return new Date(date + "T00:00:00").toLocaleDateString("vi-VN");
}

export default function JournalOverview({
  transactions, expense, income, balance, limit, percent, loading, budgetLoading,
  onBudget, onScan, onManual, onRepeat, onShowAll,
}) {
  const recent = [...transactions].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
  return (
    <section className="journal-overview">
      <div className="journal-summary">
        <h2>Đã chi trong tháng</h2>
        <p className="journal-total">{loading ? "…" : formatCurrency(expense)}</p>
        {limit > 0 && !budgetLoading && !loading && (
          <div className="journal-meter">
            <progress value={Math.min(percent, 100)} max="100" aria-label="Ngân sách đã dùng" />
            <span>{percent}%</span>
          </div>
        )}
        <button type="button" className="journal-budget" onClick={onBudget}>
          {budgetLoading || loading ? "Đang tải ngân sách…" : limit <= 0 ? "Đặt ngân sách tháng"
            : expense > limit ? "Vượt ngân sách " + formatCurrency(expense - limit)
            : "Còn " + formatCurrency(limit - expense) + " trong ngân sách"} ›
        </button>
        <dl className="journal-balances">
          <div><dt>Thu nhập</dt><dd>{loading ? "…" : formatCurrency(income)}</dd></div>
          <div><dt>Số dư tháng</dt><dd>{loading ? "…" : formatCurrency(balance)}</dd></div>
        </dl>
        <div className="journal-actions">
          <button type="button" onClick={onScan}><Icon name="scan" />Quét hóa đơn</button>
          <button type="button" onClick={onManual}><Icon name="pencil" />Nhập tay</button>
        </div>
      </div>
      <section className="journal-activity" aria-labelledby="journal-activity-title">
        <div className="journal-list-heading">
          <h2 id="journal-activity-title">Giao dịch gần đây</h2>
          {recent.length > 0 && <button type="button" className="journal-link" onClick={onShowAll}>Xem tất cả →</button>}
        </div>
        {loading ? <p role="status">Đang tải giao dịch…</p> : !recent.length ? (
          <div className="journal-empty">
            <span><Icon name="receipt" size={24} /></span>
            <p>Tháng này chưa có giao dịch.</p>
          </div>
        ) :
        recent.map((item, index) => (
          <Fragment key={item.id}>
            {recent[index - 1]?.date !== item.date && <h3>{dayLabel(item.date)}</h3>}
            <details className="journal-row">
              <summary>
                <span className="journal-category-icon" aria-hidden="true">{item.icon || "₫"}</span>
                <span className="journal-item-name"><strong>{item.title}</strong><small>{item.category}</small></span>
                <strong className="journal-amount">{item.type === "income" ? "+" : "−"}{formatCurrency(item.amount)}</strong>
              </summary>
              <button type="button" className="journal-link" onClick={() => onRepeat(item)}>Ghi lại hôm nay</button>
            </details>
          </Fragment>
        ))}
      </section>
    </section>
  );
}
