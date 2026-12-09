import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import TransactionForm from "./TransactionForm";
import { getTodayKey } from "../utils/dates";

vi.mock("../lib/supabase", () => ({ supabase: {} }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("requires explicit confirmation after showing a possible duplicate receipt", async () => {
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test-receipt");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  const onSubmit = vi.fn().mockResolvedValue(true);
  const fingerprint = "a".repeat(64);
  const row = { id: 1, title: "Quán đã lưu", amount: 90_000, transaction_date: getTodayKey(), sameImage: true };
  const onReceiptCheck = vi.fn().mockResolvedValue({ fingerprint, duplicates: [row] });
  const { container } = render(<TransactionForm onSubmit={onSubmit} onReceiptCheck={onReceiptCheck} onClose={vi.fn()} />);

  fireEvent.change(screen.getByRole("textbox", { name: /Nội dung giao dịch/ }), { target: { value: "Quán ăn" } });
  fireEvent.change(screen.getByRole("textbox", { name: /Số tiền/ }), { target: { value: "90000" } });
  const receiptFile = new File(["test image"], "hoa-don.jpg", { type: "image/jpeg" });
  fireEvent.change(container.querySelector("#receipt-file"), { target: { files: [receiptFile] } });

  fireEvent.click(screen.getByRole("button", { name: "Lưu giao dịch" }));
  expect(await screen.findByRole("alert", { name: "Hóa đơn có thể bị trùng" })).toHaveTextContent("Quán đã lưu");
  expect(onSubmit).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole("textbox", { name: /Số tiền/ }), { target: { value: "95000" } });
  expect(screen.queryByRole("alert", { name: "Hóa đơn có thể bị trùng" })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Lưu giao dịch" }));
  await screen.findByRole("alert", { name: "Hóa đơn có thể bị trùng" });
  expect(onSubmit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Vẫn lưu giao dịch" }));
  await screen.findByRole("button", { name: "Vẫn lưu giao dịch" });
  expect(onSubmit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    receiptFile, receiptFingerprint: fingerprint, amount: 95_000,
  }));
});
