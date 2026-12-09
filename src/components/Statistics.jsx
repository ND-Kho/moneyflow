import { useMemo, useState } from "react";
import { CashflowBarChart, CategoryPieChart } from "./FinanceCharts";
import SummaryCard from "./SummaryCard";
import MonthlyReview from "./MonthlyReview";
import { formatMonthLabel, getTodayKey } from "../utils/dates";
import { formatCurrency } from "../utils/finance";
import { buildCategoryTotals, buildReport, formatReportDay, statisticPeriods } from "../utils/statistics";

export default function Statistics({ transactions, months, month, onMonthChange, isLoading, onViewCategory }) {
  const [period, setPeriod] = useState("recent-days");
  const [categoryType, setCategoryType] = useState("expense");
  const today = getTodayKey();
  const report = useMemo(() => buildReport(transactions, period, month, today), [transactions, period, month, today]);
  const categories = useMemo(() => buildCategoryTotals(report.transactions, categoryType), [report, categoryType]);
  const periodLabel = `${formatReportDay(report.start, true)} – ${formatReportDay(report.end, true)}`;
  const selectedCategoryTotal = categoryType === "income" ? report.totals.income : report.totals.expense;

  return (
    <section className="statistics-report" aria-label="Thống kê giao dịch" aria-busy={isLoading}>
      <MonthlyReview transactions={transactions} months={months} month={month}
        onMonthChange={onMonthChange} isLoading={isLoading} onViewCategory={onViewCategory} />
      <div className="statistics-toolbar">
        <label>
          Kỳ thống kê
          <select value={period} onChange={(event) => setPeriod(event.target.value)}>
            {statisticPeriods.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        {(period === "month-weeks" || period === "recent-months") && (
          <label>
            {period === "recent-months" ? "Tháng kết thúc" : "Chọn tháng"}
            <select value={month} onChange={(event) => onMonthChange(event.target.value)}>
              {months.map((item) => <option key={item} value={item}>{formatMonthLabel(item)}</option>)}
            </select>
          </label>
        )}
        <p>{periodLabel}</p>
      </div>

      <section className="summary-grid" aria-label="Tổng hợp thu chi trong kỳ">
        <SummaryCard title="Tổng thu nhập" value={isLoading ? "…" : formatCurrency(report.totals.income)} type="income" />
        <SummaryCard title="Tổng chi tiêu" value={isLoading ? "…" : formatCurrency(report.totals.expense)} type="expense" />
        <SummaryCard title="Số dư trong kỳ" value={isLoading ? "…" : formatCurrency(report.totals.balance)} type="balance" />
      </section>

      <CashflowBarChart data={report.rows} isLoading={isLoading} />
      {!isLoading && (
        <>
          <article className="panel statistics-table-panel">
            <h2>Chi tiết thu chi</h2>
            <div className="statistics-table-wrapper">
              <table className="statistics-table">
                <thead><tr><th scope="col">Thời gian</th><th scope="col">Thu nhập</th><th scope="col">Chi tiêu</th><th scope="col">Số dư</th></tr></thead>
                <tbody>
                  {report.rows.map((row) => (
                    <tr key={row.start}>
                      <th scope="row">{row.label}</th><td>{formatCurrency(row.income)}</td>
                      <td>{formatCurrency(row.expense)}</td><td>{formatCurrency(row.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>

          <label className="statistics-category-filter">
            Cơ cấu theo danh mục
            <select value={categoryType} onChange={(event) => setCategoryType(event.target.value)}>
              <option value="expense">Chi tiêu</option>
              <option value="income">Thu nhập</option>
            </select>
          </label>
          <CategoryPieChart data={categories} type={categoryType} />
          {categories.length > 0 && (
            <article className="panel statistics-table-panel">
              <h2>Chi tiết theo danh mục</h2>
              <div className="statistics-table-wrapper">
                <table className="statistics-table">
                  <thead><tr><th scope="col">Danh mục</th><th scope="col">Giao dịch</th><th scope="col">Tổng tiền</th><th scope="col">Tỷ lệ</th></tr></thead>
                  <tbody>
                    {categories.map((row) => (
                      <tr key={row.name}>
                        <th scope="row">{row.name}</th><td>{row.count}</td>
                        <td>{formatCurrency(row.value)}</td><td>{selectedCategoryTotal > 0 ? Math.round(row.value / selectedCategoryTotal * 100) : 0}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>
          )}
        </>
      )}
    </section>
  );
}
