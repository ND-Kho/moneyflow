import { describe, expect, it } from "vitest";
import { categoryKey } from "./categories";
import { buildCategoryBudgetRows, buildMonthlyReview, isReminderDue } from "./planning";

function entry(date, category, amount, type = "expense") {
  return { date, category, amount, type };
}

describe("month planning", () => {
  it("counts expenses across category spelling variants and warns at exact boundaries", () => {
    const budgets = ["Ăn uống", "Điện nước", "Nhà ở", "Giải trí"].map((category) => ({
      category, category_key: categoryKey(category), amount: "100000",
    }));
    const rows = buildCategoryBudgetRows(budgets, [
      entry("2026-12-02", " ĂN  UỐNG ", 79_999),
      entry("2026-12-12", "Điện nước", 80_000),
      entry("2026-12-12", "Điện nước", 90_000, "income"),
      entry("2026-12-12", "Nhà ở", 102_000),
    ]);
    expect(rows.map(({ category, remaining, percent, status }) => [category, remaining, percent, status])).toEqual([
      ["Nhà ở", -2000, 102, "danger"],
      ["Điện nước", 20_000, 80, "warning"],
      ["Ăn uống", 20_001, 79, "safe"],
      ["Giải trí", 100_000, 0, "safe"],
    ]);
    expect(categoryKey(null)).toBe("");
  });

  it("compares the current month through today with the matching period last month", () => {
    const report = buildMonthlyReview([
      entry("2026-12-02", "Mua sắm", 30),
      entry("2026-12-08", "Ăn uống", 90),
      entry("2026-12-09", "Ăn uống", 50),
      entry("2026-12-09", "Lương", 500, "income"),
      entry("2026-12-10", "X", 99),
      entry("2026-11-03", "ĂN UỐNG", 80),
      entry("2026-11-06", "Mua sắm", 40),
      entry("2026-11-06", "Di chuyển", 20),
      entry("2026-11-10", "Ăn uống", 99),
    ], "2026-12", "2026-12-09");
    expect(report).toMatchObject({
      previousMonth: "2026-11", dayLimit: 9, hasData: true,
      current: { expense: 170, income: 500, balance: 330 },
      previous: { expense: 140, income: 0, balance: -140 },
      categoryChanges: [
        { name: "Ăn uống", change: 60, countChange: 1 },
        { name: "Di chuyển", change: -20, countChange: -1 },
        { name: "Mua sắm", change: -10, countChange: 0 },
      ],
    });
  });

  it("compares past full months across the year and handles months without transactions", () => {
    const items = [entry("2025-12-31", "Hóa đơn", 80), entry("2026-01-29", "Hóa đơn", 80)];
    expect(buildMonthlyReview(items, "2026-01", "2026-03-01")).toMatchObject({
      previousMonth: "2025-12", dayLimit: null, hasData: true, categoryChanges: [],
    });
    expect(buildMonthlyReview([], "2026-01")).toMatchObject({ hasData: false, categoryChanges: [] });
  });

  it("uses a real end date for a shorter comparison month", () => {
    const review = buildMonthlyReview([], "2024-03", "2024-03-31");
    expect(review.currentRange.end).toBe("2024-03-31");
    expect(review.previousRange.end).toBe("2024-02-29");
  });

  it("uses the postponed reminder date without changing the original due date", () => {
    expect(isReminderDue({ next_due_on: "2026-12-08" }, "2026-12-09")).toBe(true);
    expect(isReminderDue({ next_due_on: "2026-12-08", remind_on: "2026-12-11" }, "2026-12-09")).toBe(false);
    expect(isReminderDue({ next_due_on: "2026-12-08", remind_on: "2026-12-11" }, "2026-12-11")).toBe(true);
  });
});
