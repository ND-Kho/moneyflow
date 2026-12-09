import { isValidDate } from "./dates";
import { normalizeText } from "./transactions";

function merchantKey(name) {
  return normalizeText(name ?? "").replace(/[^\p{L}\p{N}]/gu, "");
}

export function buildReceiptCriteria(transaction, ocr) {
  const candidates = [{ title: transaction.title, amount: transaction.amount, date: transaction.date }];
  if (ocr) candidates.push({
    title: ocr.merchant, amount: Math.round(Number(ocr.amount)), date: ocr.transaction_date,
  });
  return candidates.map(({ title, amount, date }) => ({
    merchant: merchantKey(title), amount: Number(amount), date,
  })).filter(({ merchant, amount, date }) =>
    merchant && Number.isSafeInteger(amount) && amount > 0 && isValidDate(date));
}

export function findReceiptDuplicates(rows, { criteria, editingId, fingerprint }) {
  const matches = new Map();
  for (const row of rows) {
    if (row.id === editingId) continue;
    const sameImage = Boolean(fingerprint && row.receipt_sha256 === fingerprint);
    const sameDetails = criteria.some(({ merchant, amount, date }) =>
      merchant === merchantKey(row.title) && amount === Number(row.amount) && date === row.transaction_date);
    if (sameImage || sameDetails) matches.set(row.id, { ...row, sameImage });
  }

  return [...matches.values()]
    .sort((a, b) => Number(b.sameImage) - Number(a.sameImage) || b.transaction_date.localeCompare(a.transaction_date));
}

export async function hashReceipt(file) {
  if (!globalThis.crypto?.subtle) return null;
  const data = await file.arrayBuffer();
  const hash = await globalThis.crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
