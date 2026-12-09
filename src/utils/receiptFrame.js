export const RECEIPT_GUIDE_INSET = 0.09;

export function getSquareCameraCrop(width, height) {
  const size = Math.min(width, height);
  return { x: (width - size) / 2, y: (height - size) / 2, size };
}

function getPaperBox(origin, luminance, visited, queue, width, height, threshold) {
  queue[0] = origin;
  visited[origin] = 1;
  let points = 1;
  let left = width;
  let right = 0;
  let top = height;
  let bottom = 0;

  function add(index) {
    if (!visited[index] && luminance[index] >= threshold) {
      visited[index] = 1;
      queue[points++] = index;
    }
  }

  for (let head = 0; head < points; head += 1) {
    const index = queue[head];
    const x = index % width;
    const y = Math.floor(index / width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    if (x > 0) add(index - 1);
    if (x + 1 < width) add(index + 1);
    if (y > 0) add(index - width);
    if (y + 1 < height) add(index + width);
  }

  return { left, right, top, bottom, points };
}

function readPrint(box, luminance, width, threshold) {
  const boxWidth = box.right - box.left + 1;
  const boxHeight = box.bottom - box.top + 1;
  const marginX = Math.ceil(boxWidth * 0.15);
  const marginY = Math.ceil(boxHeight * 0.12);
  let dark = 0;
  let interior = 0;
  let sharpRows = 0;

  // Distinct, sharp strokes help separate printed text from shadows and blur.
  for (let y = box.top + marginY; y <= box.bottom - marginY; y += 1) {
    let strokes = 0;
    for (let x = box.left + marginX; x <= box.right - marginX; x += 1) {
      const index = y * width + x;
      const value = luminance[index];
      interior += 1;
      if (value < threshold - 8) {
        dark += 1;
        if (Math.max(luminance[index - width], luminance[index + width]) - value >= 24) {
          strokes += 1;
        }
      }
    }
    if (strokes >= Math.max(2, boxWidth * 0.06)) sharpRows += 1;
  }
  return dark >= interior * 0.012 && sharpRows >= 3;
}

export function inspectReceiptFrame({ data, width, height }) {
  const size = width * height;
  const luminance = new Uint8Array(size);
  const histogram = new Uint32Array(256);
  for (let i = 0; i < size; i += 1) {
    const offset = i * 4;
    luminance[i] = (data[offset] * 3 + data[offset + 1] * 6 + data[offset + 2]) / 10;
    histogram[luminance[i]] += 1;
  }

  let samples = 0;
  let background;
  let paper = 0;
  for (let level = 0; level < histogram.length; level += 1) {
    samples += histogram[level];
    if (samples >= size * 0.20 && background === undefined) background = level;
    if (samples >= size * 0.96) {
      paper = level;
      break;
    }
  }
  if (paper < 100) return { hint: "dark" };
  if (paper - background < 14) return { hint: "aim" };

  const visited = new Uint8Array(size);
  const queue = new Int32Array(size);
  let hint = "aim";

  // Include dimmer paper first. Try a brighter mask if it blends into the background.
  for (const contrast of [0.57, 0.82]) {
    const threshold = Math.round(background + (paper - background) * contrast);
    visited.fill(0);
    let best;
    for (let origin = 0; origin < size; origin += 1) {
      if (visited[origin] || luminance[origin] < threshold) continue;
      const box = getPaperBox(origin, luminance, visited, queue, width, height, threshold);
      const { left, right, top, bottom, points } = box;
      const boxWidth = right - left + 1;
      const boxHeight = bottom - top + 1;
      if (points < size * 0.05 || points < boxWidth * boxHeight * 0.60 ||
          Math.min(boxWidth / width, boxHeight / height) < 0.10 ||
          Math.max(boxWidth / width, boxHeight / height) < 0.33) continue;

      const outsideGuide = left < RECEIPT_GUIDE_INSET * width - 1 ||
        right + 1 > (1 - RECEIPT_GUIDE_INSET) * width + 1 ||
        top < RECEIPT_GUIDE_INSET * height - 1 ||
        bottom + 1 > (1 - RECEIPT_GUIDE_INSET) * height + 1;

      if (!readPrint(box, luminance, width, threshold)) {
        if (!outsideGuide && hint === "aim") hint = "detail";
        continue;
      }
      if (outsideGuide) {
        hint = "inside";
      } else if (!best || points > best.points) {
        best = box;
      }
    }
    if (best) {
      const { left, right, top, bottom } = best;
      return {
        hint: "steady",
        frame: { left: left / width, right: (right + 1) / width, top: top / height, bottom: (bottom + 1) / height },
      };
    }
    if (hint === "inside") break;
  }

  return { hint };
}

export function isSteadyReceipt(previous, current) {
  return Boolean(previous && current && ["left", "right", "top", "bottom"]
    .every((edge) => Math.abs(previous[edge] - current[edge]) < 0.032));
}
