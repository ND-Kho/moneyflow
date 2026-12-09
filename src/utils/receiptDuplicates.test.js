import { webcrypto } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { buildReceiptCriteria, findReceiptDuplicates, hashReceipt } from "./receiptDuplicates";

afterEach(vi.unstubAllGlobals);

it("collects verified user fields and independent OCR fields", () => {
  expect(buildReceiptCriteria({ title: "Quán-Ăn Á", date: "2026-12-08", amount: "95000" }, {
    merchant: "Quán Ăn B", transaction_date: "2026-12-09", amount: 94_999.99,
  })).toEqual([
    { merchant: "quanana", date: "2026-12-08", amount: 95_000 },
    { merchant: "quananb", date: "2026-12-09", amount: 95_000 },
  ]);
  expect(buildReceiptCriteria({ title: "", date: "2026-12-09", amount: 10 }, { merchant: "A", amount: 0 })).toEqual([]);
  expect(buildReceiptCriteria({ date: "2026-02-30", amount: 10, title: "A" })).toEqual([]);
});

it("matches exact images or the same merchant, date and amount and excludes the edited transaction", () => {
  const fingerprint = "a".repeat(64);
  const base = { title: "Quán Ăn B", transaction_date: "2026-12-09", amount: "95000" };
  const matches = findReceiptDuplicates([
    { ...base, id: 1 },
    { ...base, id: 2, title: "Quan An B" },
    { ...base, id: 2, title: "Quan An B" },
    { ...base, id: 3, amount: 10 },
    { ...base, id: 4, receipt_sha256: fingerprint, title: "Đã đổi tên", transaction_date: "2026-12-01" },
    { ...base, id: 5, transaction_date: "2026-12-08" },
    { ...base, id: 6, title: "Quán Ăn A" },
  ], { criteria: [{ merchant: "quananb", date: "2026-12-09", amount: 95_000 }], fingerprint, editingId: 1 });
  expect(matches.map(({ id, sameImage }) => [id, sameImage])).toEqual([[4, true], [2, false]]);
  expect(findReceiptDuplicates([{ ...base, id: 1 }], { criteria: [] })).toEqual([]);
});

it("hashes file bytes consistently and uses field matching if Web Crypto is unavailable", async () => {
  vi.stubGlobal("crypto", webcrypto);
  const receipt = { arrayBuffer: async () => new TextEncoder().encode("abc").buffer };
  expect(await hashReceipt(receipt)).toEqual("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  vi.stubGlobal("crypto", {});
  expect(await hashReceipt(receipt)).toBeNull();
});
