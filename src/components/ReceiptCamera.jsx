import { useEffect, useRef, useState } from "react";
import { findReceiptFrame, isSteadyReceipt } from "../utils/receiptFrame";

const MAX_CAPTURE_DIMENSION = 2400;

function cameraError(error) {
  if (error?.name === "NotAllowedError" || error?.name === "SecurityError") {
    return "Hãy cấp quyền camera trong trình duyệt hoặc chọn ảnh có sẵn.";
  }
  if (error?.name === "NotFoundError") {
    return "Thiết bị không có camera. Cậu có thể chọn ảnh có sẵn.";
  }
  return "Không thể mở camera. Hãy thử lại hoặc chọn ảnh có sẵn.";
}

function captureFrame(video, frame) {
  const left = Math.max(0, frame.left - 0.04);
  const top = Math.max(0, frame.top - 0.04);
  const width = (Math.min(1, frame.right + 0.04) - left) * video.videoWidth;
  const height = (Math.min(1, frame.bottom + 0.04) - top) * video.videoHeight;
  const scale = Math.min(1, MAX_CAPTURE_DIMENSION / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Không thể chụp ảnh trên thiết bị này.");
  context.drawImage(video, left * video.videoWidth, top * video.videoHeight, width, height, 0, 0, canvas.width, canvas.height);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) reject(new Error("Không thể chụp ảnh. Vui lòng thử lại."));
      else resolve(new File([blob], "hoa-don.jpg", { type: blob.type }));
    }, "image/jpeg", 0.86);
  });
}

export default function ReceiptCamera({ accept, fileError, onSelect }) {
  const videoRef = useRef(null);
  const fileRef = useRef(null);
  const onSelectRef = useRef(onSelect);
  const [hasReceipt, setHasReceipt] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState("opening");
  const [error, setError] = useState("");
  const [isCapturing, setIsCapturing] = useState(false);

  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    let active = true;
    let stream;
    let timer;
    let previousFrame;
    let lastAttemptedFrame;
    let steadyFrames = 0;
    let capturing = false;
    const video = videoRef.current;

    function closeStream() {
      if (timer) window.clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
      if (video.srcObject === stream) video.srcObject = null;
    }

    function watchFrames() {
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) {
        setError("Không thể tự quét trên thiết bị này. Hãy chọn ảnh có sẵn.");
        return;
      }

      timer = window.setInterval(async () => {
        if (!active || capturing || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
        const scale = 144 / Math.max(video.videoWidth, video.videoHeight);
        const width = Math.max(1, Math.round(video.videoWidth * scale));
        const height = Math.max(1, Math.round(video.videoHeight * scale));
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        context.drawImage(video, 0, 0, width, height);
        const frame = findReceiptFrame(context.getImageData(0, 0, width, height));
        steadyFrames = frame ? (isSteadyReceipt(previousFrame, frame) ? steadyFrames + 1 : 1) : 0;
        previousFrame = frame;
        setHasReceipt(Boolean(frame));
        if (!frame) lastAttemptedFrame = null;
        if (steadyFrames < 5 || isSteadyReceipt(lastAttemptedFrame, frame)) return;
        lastAttemptedFrame = frame;

        capturing = true;
        setIsCapturing(true);
        setError("");
        try {
          const file = await captureFrame(video, frame);
          if (active) onSelectRef.current(file);
        } catch (error) {
          if (active) setError(error.message);
        } finally {
          if (active) setIsCapturing(false);
          steadyFrames = 0;
          capturing = false;
        }
      }, 180);
    }

    async function openCamera() {
      // React may run the effect twice on mount in development.
      await Promise.resolve();
      if (!active) return;

      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("Camera unavailable");
        }
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
        });
        if (!active) {
          closeStream();
          return;
        }

        video.srcObject = stream;
        stream.getVideoTracks()[0]?.addEventListener("ended", () => {
          if (!active) return;
          closeStream();
          setError("Camera đã ngắt. Hãy thử lại hoặc chọn ảnh có sẵn.");
          setStatus("unavailable");
        }, { once: true });
        await video.play();
        if (active) {
          setStatus("ready");
          watchFrames();
        }
      } catch (error) {
        closeStream();
        if (active) {
          setError(cameraError(error));
          setStatus("unavailable");
        }
      }
    }

    openCamera();
    return () => {
      active = false;
      closeStream();
    };
  }, [attempt]);

  return (
    <div className="receipt-camera">
      <div className={status === "ready" ? "receipt-camera-view is-ready" : "receipt-camera-view"}>
        <div className="receipt-camera-frame">
          <video ref={videoRef} autoPlay muted playsInline aria-label="Hình ảnh trực tiếp từ camera" />
          {status === "ready" && <div className={hasReceipt ? "receipt-camera-guide is-detected" : "receipt-camera-guide"} aria-hidden="true" />}
        </div>
        {status === "opening" && <p role="status">Đang mở camera…</p>}
        {status === "unavailable" && <p>Camera không khả dụng</p>}
      </div>
      {status === "ready" && (
        <p className="receipt-camera-hint" role="status">
          {isCapturing ? "Đang quét hóa đơn…" : hasReceipt ? "Giữ yên hóa đơn…" : "Đưa trọn hóa đơn vào khung để tự quét."}
        </p>
      )}
      {(fileError || error) && <p className="field-error" role="alert">{fileError || error}</p>}
      <div className="receipt-camera-actions">
        <input ref={fileRef} type="file" accept={accept} hidden
          onChange={(event) => {
            const [file] = event.currentTarget.files;
            event.currentTarget.value = "";
            if (file) onSelect(file);
          }} />
        {status === "unavailable" && (
          <button className="secondary-button" type="button" onClick={() => {
            setError("");
            setStatus("opening");
            setAttempt((value) => value + 1);
          }}>Mở lại camera</button>
        )}
        <button className="secondary-button" type="button" disabled={isCapturing}
          onClick={() => fileRef.current?.click()}>Chọn ảnh có sẵn</button>
      </div>
    </div>
  );
}
