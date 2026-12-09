import { useEffect, useRef, useState } from "react";
import { getSquareCameraCrop, inspectReceiptFrame, isSteadyReceipt, RECEIPT_GUIDE_INSET } from "../utils/receiptFrame";

const MAX_CAPTURE_DIMENSION = 2400;
const SAMPLE_SIZE = 192;
const FRAME_INTERVAL_MS = 180;
const STEADY_TIME_MS = 700;
const MAX_FRAME_GAP_MS = 500;
const CAMERA_STALL_MS = 6000;

const FRAME_HINTS = {
  aim: "Đưa trọn hóa đơn vào khung để tự quét.",
  dark: "Thiếu sáng. Hãy đưa hóa đơn đến chỗ sáng hơn.",
  inside: "Đưa cả bốn mép hóa đơn vào trong khung.",
  detail: "Chữ chưa rõ. Đưa hóa đơn lại gần hoặc đổi góc để tránh lóa.",
  steady: "Giữ yên hóa đơn…",
};

function cameraError(error) {
  if (error?.name === "NotAllowedError" || error?.name === "SecurityError") {
    return "Hãy cấp quyền camera trong trình duyệt hoặc chọn ảnh có sẵn.";
  }
  if (error?.name === "NotFoundError" || error?.name === "DevicesNotFoundError") {
    return "Thiết bị không có camera. Cậu có thể chọn ảnh có sẵn.";
  }
  if (error?.name === "NotReadableError" || error?.name === "AbortError") {
    return "Camera đang bận hoặc bị gián đoạn. Hãy mở lại hoặc chọn ảnh có sẵn.";
  }
  return "Không thể mở camera. Hãy thử lại hoặc chọn ảnh có sẵn.";
}

function captureFrame(video, crop, frame) {
  const left = Math.max(0, frame.left - 0.04);
  const top = Math.max(0, frame.top - 0.04);
  const width = (Math.min(1, frame.right + 0.04) - left) * crop.size;
  const height = (Math.min(1, frame.bottom + 0.04) - top) * crop.size;
  const scale = Math.min(1, MAX_CAPTURE_DIMENSION / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Không thể chụp ảnh trên thiết bị này.");
  context.drawImage(
    video, crop.x + left * crop.size, crop.y + top * crop.size, width, height,
    0, 0, canvas.width, canvas.height,
  );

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
  const choosingFileRef = useRef(false);
  const [hint, setHint] = useState("aim");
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
    let cameraTrack;
    let anchorFrame;
    let lastAttemptedFrame;
    let lastMediaTime;
    let videoSize;
    let lastFreshTime;
    let steadySince;
    let steadyFrames = 0;
    let capturing = false;
    let captureVersion = 0;
    const video = videoRef.current;
    const fileInput = fileRef.current;

    function resetStability() {
      anchorFrame = null;
      steadyFrames = 0;
    }

    function closeStream() {
      captureVersion += 1;
      window.clearInterval(timer);
      cameraTrack?.removeEventListener("ended", handleTrackEnded);
      if (stream) {
        if (video.srcObject === stream) video.srcObject = null;
        stream.getTracks().forEach((track) => track.stop());
        stream = null;
      }
    }

    function failCamera(message) {
      closeStream();
      setIsCapturing(false);
      setError(message);
      setStatus("unavailable");
    }

    function handleTrackEnded() {
      failCamera("Camera đã ngắt. Hãy mở lại hoặc chọn ảnh có sẵn.");
    }

    function handleVisibilityChange() {
      captureVersion += 1;
      resetStability();
      lastAttemptedFrame = null;
      lastFreshTime = performance.now();
      setHint("aim");
      if (stream && !document.hidden && video.paused) {
        video.play().catch(() => {
          if (active && stream && !document.hidden) handleTrackEnded();
        });
      }
    }

    function resumeAfterFilePicker() {
      choosingFileRef.current = false;
      resetStability();
      lastFreshTime = performance.now();
    }

    function watchFrames() {
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) {
        failCamera("Thiết bị không thể tự quét. Hãy chọn ảnh có sẵn.");
        return;
      }
      canvas.width = SAMPLE_SIZE;
      canvas.height = SAMPLE_SIZE;
      lastFreshTime = performance.now();

      timer = window.setInterval(async () => {
        if (!active || !stream || capturing) return;
        const now = performance.now();
        if (document.hidden || choosingFileRef.current) {
          resetStability();
          lastFreshTime = now;
          return;
        }
        if (cameraTrack?.muted || video.readyState < 2 || !video.videoWidth ||
            !video.videoHeight || video.currentTime === lastMediaTime) {
          if (now - lastFreshTime > CAMERA_STALL_MS) {
            failCamera("Camera không gửi hình ảnh. Hãy mở lại hoặc chọn ảnh có sẵn.");
          }
          return;
        }

        const nextVideoSize = `${video.videoWidth}x${video.videoHeight}`;
        if (now - lastFreshTime > MAX_FRAME_GAP_MS || nextVideoSize !== videoSize) {
          resetStability();
          lastAttemptedFrame = null;
          videoSize = nextVideoSize;
        }
        lastFreshTime = now;
        lastMediaTime = video.currentTime;

        const crop = getSquareCameraCrop(video.videoWidth, video.videoHeight);
        let inspection;
        try {
          context.drawImage(video, crop.x, crop.y, crop.size, crop.size, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
          inspection = inspectReceiptFrame(context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE));
        } catch {
          failCamera("Không thể đọc hình ảnh từ camera. Hãy mở lại hoặc chọn ảnh có sẵn.");
          return;
        }
        setStatus("ready");
        setHint(inspection.hint);
        const { frame } = inspection;
        if (!frame) {
          resetStability();
          lastAttemptedFrame = null;
          return;
        }
        if (!isSteadyReceipt(anchorFrame, frame)) {
          anchorFrame = frame;
          steadySince = now;
          steadyFrames = 0;
        }
        steadyFrames += 1;
        if (steadyFrames < 5 || now - steadySince < STEADY_TIME_MS ||
            isSteadyReceipt(lastAttemptedFrame, frame)) return;

        const version = captureVersion;
        capturing = true;
        setIsCapturing(true);
        setError("");
        try {
          const file = await captureFrame(video, crop, frame);
          if (active && version === captureVersion && !document.hidden) {
            lastAttemptedFrame = frame;
            if (onSelectRef.current(file) !== false) closeStream();
          }
        } catch (error) {
          if (active && version === captureVersion) failCamera(error.message);
        } finally {
          if (active) setIsCapturing(false);
          resetStability();
          capturing = false;
        }
      }, FRAME_INTERVAL_MS);
    }

    async function openCamera() {
      // React may run the effect twice on mount in development.
      await Promise.resolve();
      if (!active) return;

      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera unavailable");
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

        cameraTrack = stream.getVideoTracks()[0];
        cameraTrack?.addEventListener("ended", handleTrackEnded, { once: true });
        video.srcObject = stream;
        watchFrames();
        if (stream) await video.play();
      } catch (error) {
        if (active && (stream || !cameraTrack)) failCamera(cameraError(error));
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    fileInput.addEventListener("cancel", resumeAfterFilePicker);
    fileInput.addEventListener("change", resumeAfterFilePicker);
    openCamera();
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      fileInput.removeEventListener("cancel", resumeAfterFilePicker);
      fileInput.removeEventListener("change", resumeAfterFilePicker);
      closeStream();
    };
  }, [attempt]);

  return (
    <div className="receipt-camera">
      <div className={status === "ready" ? "receipt-camera-view is-ready" : "receipt-camera-view"}>
        <div className="receipt-camera-frame">
          <video ref={videoRef} autoPlay muted playsInline aria-label="Hình ảnh trực tiếp từ camera" />
          {status === "ready" && <div className={hint === "steady" ? "receipt-camera-guide is-detected" : "receipt-camera-guide"}
            style={{ inset: `${RECEIPT_GUIDE_INSET * 100}%` }} aria-hidden="true" />}
        </div>
        {status === "opening" && <p role="status">Đang mở camera…</p>}
        {status === "unavailable" && <p>Camera không khả dụng</p>}
      </div>
      {status === "ready" && (
        <p className="receipt-camera-hint" role="status">
          {isCapturing ? "Đang quét hóa đơn…" : FRAME_HINTS[hint]}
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
            setHint("aim");
            setStatus("opening");
            setAttempt((value) => value + 1);
          }}>Mở lại camera</button>
        )}
        <button className="secondary-button" type="button" disabled={isCapturing}
          onClick={() => {
            choosingFileRef.current = true;
            fileRef.current.click();
          }}>Chọn ảnh có sẵn</button>
      </div>
    </div>
  );
}
