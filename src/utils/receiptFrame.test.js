import { expect, it } from "vitest";
import { findReceiptFrame, isSteadyReceipt } from "./receiptFrame";

function frame({ left = 30, right = 70, top = 15, bottom = 86, paper = 228, text = true } = {}) {
  const width = 100;
  const height = 100;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const onPaper = x >= left && x < right && y >= top && y < bottom;
      const ink = text && y > top + 10 && y < bottom - 9 && y % 5 === 0 && x >= left + 7 && x < right - 7;
      const gray = onPaper ? ink ? 40 : paper : 51;
      data.set([gray, gray, gray, 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

it("detects a printed receipt and checks movement relative to the previous frame", () => {
  const detected = findReceiptFrame(frame());
  expect(detected).toEqual({ left: 0.30, right: 0.70, top: 0.15, bottom: 0.86 });
  expect(isSteadyReceipt(detected, findReceiptFrame(frame({ left: 32, right: 72 })))).toBe(true);
  expect(isSteadyReceipt(detected, findReceiptFrame(frame({ left: 36, right: 76 })))).toBe(false);
  expect(isSteadyReceipt(null, detected)).toBe(false);
});

it("waits on blank surfaces, clipped or distant receipts and insufficient contrast", () => {
  expect(findReceiptFrame(frame({ text: false }))).toBeNull();
  expect(findReceiptFrame(frame({ left: 4, right: 45 }))).toBeNull();
  expect(findReceiptFrame(frame({ left: 48, right: 52, top: 48, bottom: 52 }))).toBeNull();
  expect(findReceiptFrame(frame({ paper: 75 }))).toBeNull();
});
