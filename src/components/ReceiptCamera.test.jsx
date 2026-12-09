import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ReceiptCamera from "./ReceiptCamera";

const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");

function mockCamera(getUserMedia) {
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia },
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  if (originalMediaDevices) {
    Object.defineProperty(navigator, "mediaDevices", originalMediaDevices);
  } else {
    Reflect.deleteProperty(navigator, "mediaDevices");
  }
});

it("stops a camera stream if permission resolves after the scanner closes", async () => {
  let grantCamera;
  const getUserMedia = vi.fn(() => new Promise((resolve) => { grantCamera = resolve; }));
  mockCamera(getUserMedia);
  const { unmount } = render(<ReceiptCamera accept="image/jpeg" onSelect={vi.fn()} />);
  await waitFor(() => expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: false })));
  unmount();

  const stop = vi.fn();
  await act(async () => grantCamera({ getTracks: () => [{ stop }] }));
  expect(stop).toHaveBeenCalledOnce();
});

it("allows an existing image after camera permission is denied", async () => {
  mockCamera(vi.fn().mockRejectedValue(new DOMException("Permission denied", "NotAllowedError")));
  const onSelect = vi.fn();
  const { container } = render(<ReceiptCamera accept="image/jpeg" onSelect={onSelect} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Hãy cấp quyền camera");
  expect(screen.getByRole("button", { name: "Chọn ảnh có sẵn" })).toBeEnabled();
  const file = new File(["image fixture"], "hoa-don.jpg", { type: "image/jpeg" });
  fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [file] } });
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(file);
});

function cameraImage(offset = 0) {
  const width = 192;
  const height = 192;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const onPaper = x >= 50 + offset && x < 110 + offset && y >= 24 && y < 165;
      const ink = onPaper && x >= 60 + offset && x < 100 + offset && y % 7 === 0;
      const value = ink ? 46 : onPaper ? 229 : 85;
      data.set([value, value, value, 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

async function startVideo() {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
  const track = Object.assign(new EventTarget(), { stop: vi.fn() });
  mockCamera(vi.fn().mockResolvedValue({
    getVideoTracks: () => [track],
    getTracks: () => [track],
  }));
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  let nextImage = cameraImage();
  let mediaTime = 0;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
    getImageData: () => nextImage,
  });
  const onSelect = vi.fn();
  const { container } = render(<ReceiptCamera accept="image/jpeg" onSelect={onSelect} />);
  const video = container.querySelector("video");
  Object.defineProperties(video, {
    readyState: { value: 4 },
    videoWidth: { value: 720 },
    videoHeight: { value: 1280 },
    currentTime: { get: () => mediaTime },
  });
  await act(async () => {});
  return {
    onSelect,
    track,
    async tick({ fresh = true, offset = 0 } = {}) {
      if (fresh) {
        mediaTime += 0.18;
        nextImage = cameraImage(offset);
      }
      await act(async () => vi.advanceTimersByTimeAsync(180));
    },
  };
}

it("uses fresh, steady frames and rejects drift across otherwise similar frames", async () => {
  const saveImage = vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => {
    callback(new Blob(["jpeg fixture"], { type: "image/jpeg" }));
  });
  const { onSelect, track, tick } = await startVideo();
  await tick();
  for (let step = 0; step < 5; step += 1) await tick({ fresh: false });
  expect(saveImage).not.toHaveBeenCalled();

  for (let step = 0; step < 8; step += 1) await tick({ offset: step * 4 });
  expect(saveImage).not.toHaveBeenCalled();

  for (let step = 0; step < 5; step += 1) await tick({ offset: 28 });
  expect(saveImage).toHaveBeenCalledOnce();
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: "image/jpeg" }));
  expect(track.stop).toHaveBeenCalledOnce();
});

it("discards a pending capture when the camera disconnects", async () => {
  let finishEncoding;
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => {
    finishEncoding = callback;
  });
  const { onSelect, track, tick } = await startVideo();
  for (let step = 0; step < 5; step += 1) await tick();
  expect(finishEncoding).toBeTypeOf("function");

  act(() => track.dispatchEvent(new Event("ended")));
  await act(async () => finishEncoding(new Blob(["jpeg fixture"], { type: "image/jpeg" })));
  expect(onSelect).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Mở lại camera" })).toBeEnabled();
  expect(track.stop).toHaveBeenCalledOnce();
});
