import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import CategoryBudgets from "./CategoryBudgets";
import MonthlyReview from "./MonthlyReview";
import RecurringManager from "./RecurringManager";
import { getTodayKey } from "../utils/dates";

afterEach(cleanup);

it("uses the selected month for a custom expense limit and shows a category warning", async () => {
  const budgets = { save: vi.fn().mockResolvedValue(), remove: vi.fn() };
  const row = { category: "Khám sức khỏe", category_key: "khám sức khỏe", used: 80_000, limit: 100_000, percent: 80, remaining: 20_000, status: "warning" };
  render(<CategoryBudgets month="2026-12" transactions={[]} budgets={budgets} rows={[row]} />);
  expect(screen.getByText(/80% đã dùng/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Sửa giới hạn Khám sức khỏe" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Giới hạn chi" }), { target: { value: "200000" } });
  fireEvent.click(screen.getByRole("button", { name: "Lưu giới hạn" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Đã lưu ngân sách danh mục.");
  expect(budgets.save).toHaveBeenCalledExactlyOnceWith({ category: row.category, category_key: row.category_key, amount: 200_000 });
});

it("shows monthly cash flow and explains what category changed", () => {
  const transactions = [
    { date: "2025-12-10", category: "Ăn uống", type: "expense", amount: 200_000 },
    { date: "2025-11-10", category: "Ăn uống", type: "expense", amount: 100_000 },
  ];
  render(<MonthlyReview transactions={transactions} month="2025-12" months={["2025-12", "2025-11"]}
    onMonthChange={vi.fn()} />);
  expect(screen.getByText(/Ăn uống · Tăng 100\.000\s₫/)).toBeVisible();
  expect(screen.getByText("So với Tháng 11 / 2025")).toBeVisible();
});

it("prepares recording only on demand and links a saved transaction without starting a new record", async () => {
  const rule = { id: "rent", title: "Tiền trọ", type: "expense", category: "Nhà ở", amount: 3_000_000, next_due_on: getTodayKey() };
  const onRecord = vi.fn();
  const onResolve = vi.fn().mockResolvedValue();
  render(<RecurringManager recurring={{ rules: [rule] }}
    transactions={[{ id: 5, date: getTodayKey(), title: "Đã quét tiền trọ", amount: 3_000_000, type: "expense" }]}
    onRecord={onRecord} onResolve={onResolve} />);
  expect(onRecord).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Chọn giao dịch đã có" }));
  fireEvent.change(screen.getByRole("combobox", { name: "Giao dịch đã lưu" }), { target: { value: "5" } });
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));
  expect(onResolve).toHaveBeenCalledExactlyOnceWith(rule, "link", "5");
  expect(onRecord).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.getByRole("button", { name: "Ghi nhận đã trả" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Ghi nhận đã trả" }));
  expect(onRecord).toHaveBeenCalledExactlyOnceWith(rule);
});
