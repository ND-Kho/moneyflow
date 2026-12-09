import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import TransactionForm from "./TransactionForm";
import { buildTransactionCategories } from "../utils/categories";

vi.mock("../lib/supabase", () => ({ supabase: {} }));

it("offers previously used names for the correct transaction type and reuses the saved spelling", async () => {
  const onSubmit = vi.fn().mockResolvedValue(true);
  const categoriesByType = buildTransactionCategories([
    { type: "expense", category: "Đi chợ" },
    { type: "expense", category: "  ĐI  CHỢ " },
    { type: "income", category: "Bán đồ cũ" },
  ]);
  render(<TransactionForm categoriesByType={categoriesByType} onSubmit={onSubmit} onClose={vi.fn()} />);

  expect(screen.getAllByRole("option", { name: /^Đi chợ$/i })).toHaveLength(1);
  expect(screen.queryByRole("option", { name: "Bán đồ cũ" })).toBeNull();
  fireEvent.change(screen.getByRole("combobox", { name: "Danh mục" }), { target: { value: "Khác" } });
  fireEvent.change(screen.getByRole("textbox", { name: /Tên danh mục cụ thể/ }), { target: { value: "ĐI CHỢ" } });
  fireEvent.change(screen.getByRole("textbox", { name: /Nội dung giao dịch/ }), { target: { value: "Mua rau" } });
  fireEvent.change(screen.getByRole("textbox", { name: /Số tiền/ }), { target: { value: "350000" } });
  fireEvent.click(screen.getByRole("button", { name: "Lưu giao dịch" }));

  await waitFor(() => expect(onSubmit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    type: "expense",
    category: "Đi chợ",
    amount: 350_000,
  })));
});
