import { useMemo } from "react";
import { formatMonthLabel, getTodayKey } from "../utils/dates";
import { formatCurrency } from "../utils/finance";
import { buildMonthlyReview } from "../utils/planning";

function difference(value) {
  if (value === 0) return "Không đổi";
  return `${value > 0 ? "+" : "−"}${formatCurrency(Math.abs(value))}`;
}

const metrics = [
  { label: "Thu nhập", key: "income" },
  { label: "Chi tiêu", key: "expense" },
  { label: "Số dư", key: "balance" },
];

export default function MonthlyReview({ transactions, months, month, onMonthChange, isLoading, onViewCategory }) {
  const today = getTodayKey();
  const review = useMemo(() => buildMonthlyReview(transactions, month, today), [transactions, month, today]);

  return (
    <section className="panel plan-panel" aria-labelledby="month-review-title" aria-busy={isLoading}>
      <div className="plan-row-heading">
        <div className="plan-heading">
          <h2 id="month-review-title" tabIndex={-1}>Tổng kết tháng</h2>
          <p>So với {formatMonthLabel(review.previousMonth)}
            {review.dayLimit && ` · Tính đến ngày ${review.dayLimit} của mỗi tháng`}</p>
        </div>
        <label className="plan-month-field">Tháng tổng kết
          <select value={month} onChange={(event) => onMonthChange(event.target.value)}>
            {months.map((value) => <option key={value} value={value}>{formatMonthLabel(value)}</option>)}
          </select>
        </label>
      </div>

      {isLoading ? <p role="status">Đang tổng hợp giao dịch…</p> : review.hasData ? (
        <>
          <dl className="plan-metrics">
            {metrics.map(({ key, label }) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>{formatCurrency(review.current[key])}</dd>
                <dd className="plan-metric-change">Tháng trước {formatCurrency(review.previous[key])}</dd>
                <dd className="plan-metric-change">{difference(review.current[key] - review.previous[key])}</dd>
              </div>
            ))}
          </dl>
          {review.categoryChanges.length > 0 ? (
            <div className="plan-category-changes">
              <h3>Danh mục chi thay đổi nhiều nhất</h3>
              <ul>
                {review.categoryChanges.slice(0, 3).map(({ name, change, countChange }) => (
                  <li key={name}>
                    <span>{name} · {change > 0 ? "Tăng" : "Giảm"} {formatCurrency(Math.abs(change))}</span>
                    {onViewCategory && (
                      <div className="plan-actions">
                        <button type="button" className="journal-link"
                          aria-label={`Xem ${name} · ${formatMonthLabel(month)}`}
                          onClick={() => onViewCategory(name, review.currentRange)}>Xem {formatMonthLabel(month)}</button>
                        <button type="button" className="journal-link"
                          aria-label={`Xem ${name} · ${formatMonthLabel(review.previousMonth)}`}
                          onClick={() => onViewCategory(name, review.previousRange)}>Xem {formatMonthLabel(review.previousMonth)}</button>
                      </div>
                    )}
                    {countChange !== 0 && <small>{countChange > 0 ? "Nhiều hơn" : "Ít hơn"} {Math.abs(countChange)} giao dịch</small>}
                  </li>
                ))}
              </ul>
            </div>
          ) : <p>Chi tiêu theo danh mục giữ nguyên trong kỳ so sánh.</p>}
        </>
      ) : <p>Chưa có giao dịch trong hai kỳ so sánh.</p>}
    </section>
  );
}
