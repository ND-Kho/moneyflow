export const RECEIPT_GUIDE_INSET = 0.09;

export function getSquareCameraCrop(width, height) {
  const size = Math.min(width, height);
  return { x: (width - size) / 2, y: (height - size) / 2, size };
}

// Work on a small grayscale frame so detection can run locally on mobile.
export function findReceiptFrame({ data, width, height }) {
  const size = width * height;
  const luminance = new Uint8Array(size);
  const histogram = new Uint32Array(256);
  for (let i = 0; i < size; i += 1) {
    const offset = i * 4;
    const value = (data[offset] * 3 + data[offset + 1] * 6 + data[offset + 2]) / 10;
    luminance[i] = value;
    histogram[luminance[i]] += 1;
  }

  let samples = 0;
  let background = 0;
  let paper = 0;
  for (let level = 0; level < histogram.length; level += 1) {
    samples += histogram[level];
    if (samples >= size * 0.20 && !background) background = level || 1;
    if (samples >= size * 0.94) {
      paper = level;
      break;
    }
  }
  if (paper < 100 || paper - background < 28) return null;

  const threshold = Math.round(background + (paper - background) * 0.60);
  const visited = new Uint8Array(size);
  const queue = new Int32Array(size);
  let largest = null;

  for (let origin = 0; origin < size; origin += 1) {
    if (visited[origin] || luminance[origin] < threshold) continue;
    visited[origin] = 1;
    queue[0] = origin;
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

    if (!largest || points > largest.points) largest = { left, right, top, bottom, points };
  }

  if (!largest) return null;
  const { left, right, top, bottom, points } = largest;
  const boxWidth = right - left + 1;
  const boxHeight = bottom - top + 1;
  if (left < (RECEIPT_GUIDE_INSET - 0.03) * width || right >= (1 - RECEIPT_GUIDE_INSET + 0.03) * width ||
      top < (RECEIPT_GUIDE_INSET - 0.03) * height || bottom >= (1 - RECEIPT_GUIDE_INSET + 0.03) * height ||
      left > width * 0.48 || right < width * 0.52 || top > height * 0.48 || bottom < height * 0.52 ||
      points < size * 0.065 || points < boxWidth * boxHeight * 0.70) return null;

  // Interior dark pixels distinguish printed content from a blank bright surface.
  let dark = 0;
  let interior = 0;
  const marginX = Math.ceil(boxWidth * 0.12);
  const marginY = Math.ceil(boxHeight * 0.12);
  for (let y = top + marginY; y <= bottom - marginY; y += 1) {
    for (let x = left + marginX; x <= right - marginX; x += 1) {
      interior += 1;
      if (luminance[y * width + x] < threshold - 9) dark += 1;
    }
  }
  if (!interior || dark / interior < 0.018) return null;

  return {
    left: left / width, right: (right + 1) / width,
    top: top / height, bottom: (bottom + 1) / height,
  };
}

export function isSteadyReceipt(previous, current) {
  return Boolean(previous && current && ["left", "right", "top", "bottom"]
    .every((edge) => Math.abs(previous[edge] - current[edge]) < 0.032));
}
