import { expect, it } from "vitest";
import { findReceiptFrame, getSquareCameraCrop, isSteadyReceipt } from "./receiptFrame";

function frame({ left = 30, right = 70, top = 15, bottom = 86, paper = 228, text = true } = {}) {
  const width = 100;
  const height = 100;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const onPaper = x >= left && x < right && y >= top && y < bottom;
      const ink = text && y > top + 10 && y < bottom - 9 && y % 5 === 0 && x >= left + Math.min(7, Math.floor((right - left) / 5)) && x < right - Math.min(7, Math.floor((right - left) / 5));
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

it("matches a square view for portrait and landscape camera sources", () => {
  expect(getSquareCameraCrop(1920, 1080)).toEqual({ x: 420, y: 0, size: 1080 });
  expect(getSquareCameraCrop(1080, 1920)).toEqual({ x: 0, y: 420, size: 1080 });
  expect(getSquareCameraCrop(720, 720)).toEqual({ x: 0, y: 0, size: 720 });
});

it("recognizes a long, narrow receipt within the square guide", () => {
  expect(findReceiptFrame(frame({ left: 43, right: 57, top: 13, bottom: 85 }))).not.toBeNull();
});
