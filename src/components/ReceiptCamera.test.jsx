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
