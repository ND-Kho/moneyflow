import { expect, it } from "vitest";
import { getSquareCameraCrop, inspectReceiptFrame, isSteadyReceipt } from "./receiptFrame";

function frame({
  left = 30, right = 70, top = 15, bottom = 86, paper = 228, text = true,
  background = () => 51, inkTone = () => 40,
} = {}) {
  const width = 100;
  const height = 100;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const onPaper = x >= left && x < right && y >= top && y < bottom;
      const ink = text && y > top + 10 && y < bottom - 9 && y % 5 === 0 && x >= left + Math.min(7, Math.floor((right - left) / 5)) && x < right - Math.min(7, Math.floor((right - left) / 5));
      const gray = onPaper ? (ink ? inkTone(y) : paper) : background(x, y);
      data.set([gray, gray, gray, 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

it("detects a printed receipt and checks movement relative to the previous frame", () => {
  const { frame: detected } = inspectReceiptFrame(frame());
  expect(detected).toEqual({ left: 0.30, right: 0.70, top: 0.15, bottom: 0.86 });
  expect(isSteadyReceipt(detected, inspectReceiptFrame(frame({ left: 32, right: 72 })).frame)).toBe(true);
  expect(isSteadyReceipt(detected, inspectReceiptFrame(frame({ left: 36, right: 76 })).frame)).toBe(false);
  expect(isSteadyReceipt(null, detected)).toBe(false);
});

it("waits on blank surfaces, clipped or distant receipts and insufficient contrast", () => {
  expect(inspectReceiptFrame(frame({ text: false }))).toEqual({ hint: "detail" });
  expect(inspectReceiptFrame(frame({ left: 4, right: 45 }))).toEqual({ hint: "inside" });
  expect(inspectReceiptFrame(frame({ left: 48, right: 52, top: 48, bottom: 52, background: () => 120 }))).toEqual({ hint: "aim" });
  expect(inspectReceiptFrame(frame({ paper: 75 }))).toEqual({ hint: "dark" });
  expect(inspectReceiptFrame(frame({ inkTone: () => 211 }))).toEqual({ hint: "detail" });
});

it("matches a square view for portrait and landscape camera sources", () => {
  expect(getSquareCameraCrop(1920, 1080)).toEqual({ x: 420, y: 0, size: 1080 });
  expect(getSquareCameraCrop(1080, 1920)).toEqual({ x: 0, y: 420, size: 1080 });
  expect(getSquareCameraCrop(720, 720)).toEqual({ x: 0, y: 0, size: 720 });
});

it("recognizes an off-center narrow receipt on a light desk", () => {
  const inspection = inspectReceiptFrame(frame({ left: 16, right: 30, background: () => 207 }));
  expect(inspection.frame).toEqual({ left: 0.16, right: 0.30, top: 0.15, bottom: 0.86 });
});

it("finds the receipt when a larger bright surface is also visible", () => {
  const inspection = inspectReceiptFrame(frame({
    left: 18, right: 32,
    background: (x, y) => (x > 55 && y > 8 && y < 92 ? 250 : 51),
  }));
  expect(inspection.frame).toEqual({ left: 0.18, right: 0.32, top: 0.15, bottom: 0.86 });
});
