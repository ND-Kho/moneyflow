import { expect, it } from "vitest";
import { buildCategoryTotals, buildReport, formatReportDay } from "./statistics";

const expense = (date, amount) => ({ date, amount, type: "expense", category: "Sức khỏe" });

it("counts Monday and the previous six dates, including dates from the prior month", () => {
  const report = buildReport([
    expense("2026-11-30", 10), expense("2026-12-01", 20), expense("2026-12-07", 30),
    expense("2026-12-08", 40), expense("invalid", 100),
  ], "recent-days", "2026-12", "2026-12-07");

  expect([report.start, report.end, report.rows.length]).toEqual(["2026-12-01", "2026-12-07", 7]);
  expect(report.rows[0]).toMatchObject({ label: "T3 01/12", expense: 20 });
  expect(report.rows[6]).toMatchObject({ label: "T2 07/12", expense: 30 });
  expect(report.totals.expense).toBe(50);
  expect(formatReportDay(report.start, true)).toBe("01/12/2026");
  expect(buildReport([], "recent-days", "2026-01", "2026-01-03").start).toBe("2025-12-28");
});

it("uses Monday through Sunday for the current week", () => {
  const report = buildReport([expense("2026-12-06", 50), expense("2026-12-07", 20)], "current-week", "2026-12", "2026-12-09");
  expect([report.start, report.end, report.totals.expense]).toEqual(["2026-12-07", "2026-12-13", 20]);
});

it("clips the first and last calendar weeks at the selected month's boundaries", () => {
  const report = buildReport([expense("2026-12-01", 500), expense("2026-12-31", 700), expense("2027-01-01", 30)], "month-weeks", "2026-12", "2027-01-05");
  expect(report.rows.map(({ label }) => label)).toEqual(["01/12–06/12", "07/12–13/12", "14/12–20/12", "21/12–27/12", "28/12–31/12"]);
  expect(report.totals.expense).toBe(1200);
});

it("supports four rolling weeks and six calendar months", () => {
  const rows = [expense("2026-11-09", 10), expense("2026-11-10", 20), expense("2026-12-07", 30)];
  const weeks = buildReport(rows, "recent-weeks", "2026-12", "2026-12-07");
  expect([weeks.start, weeks.end, weeks.totals.expense]).toEqual(["2026-11-10", "2026-12-07", 50]);
  const months = buildReport(rows, "recent-months", "2026-11", "2026-12-07");
  expect([months.start, months.end, months.totals.expense]).toEqual(["2026-06-01", "2026-11-30", 30]);
});

it("groups custom labels case-insensitively and keeps legacy Other data", () => {
  const transactions = [
    expense("2026-12-07", 10),
    { ...expense("2026-12-07", 30), category: " sức khỏe " },
    { ...expense("2026-12-07", 4), category: "Khác" },
    { ...expense("2026-12-07", 8), category: "", type: "income" },
  ];
  expect(buildCategoryTotals(transactions, "expense")).toEqual([
    { name: "Sức khỏe", value: 40, count: 2 },
    { name: "Khác", value: 4, count: 1 },
  ]);
  expect(buildCategoryTotals(transactions, "income")).toEqual([{ name: "Khác", value: 8, count: 1 }]);
});
