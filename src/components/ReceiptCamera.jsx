import { useEffect, useRef, useState } from "react";
import Icon from "./Icon";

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

function captureFrame(video) {
  const scale = Math.min(1, MAX_CAPTURE_DIMENSION / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Không thể chụp ảnh trên thiết bị này.");
  context.drawImage(video, 0, 0, canvas.width, canvas.height);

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
  const captureInProgress = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState("opening");
  const [error, setError] = useState("");
  const [isCapturing, setIsCapturing] = useState(false);

  useEffect(() => {
    let active = true;
    let stream;
    const video = videoRef.current;

    function closeStream() {
      stream?.getTracks().forEach((track) => track.stop());
      if (video.srcObject === stream) video.srcObject = null;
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
        if (active) setStatus("ready");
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

  async function handleCapture() {
    const video = videoRef.current;
    if (captureInProgress.current || status !== "ready" || !video?.videoWidth || !video.videoHeight) return;
    captureInProgress.current = true;
    setIsCapturing(true);
    setError("");
    try {
      const file = await captureFrame(video);
      if (videoRef.current === video) onSelect(file);
    } catch (error) {
      if (videoRef.current === video) setError(error.message);
    } finally {
      captureInProgress.current = false;
      if (videoRef.current === video) setIsCapturing(false);
    }
  }

  return (
    <div className="receipt-camera">
      <div className={status === "ready" ? "receipt-camera-view is-ready" : "receipt-camera-view"}>
        <div className="receipt-camera-frame">
          <video ref={videoRef} autoPlay muted playsInline aria-label="Hình ảnh trực tiếp từ camera" />
          {status === "ready" && <div className="receipt-camera-guide" aria-hidden="true" />}
        </div>
        {status === "opening" && <p role="status">Đang mở camera…</p>}
        {status === "unavailable" && <p>Camera không khả dụng</p>}
      </div>
      {status === "ready" && <p className="receipt-camera-hint">Canh trọn hóa đơn trong khung rồi bấm chụp.</p>}
      {(fileError || error) && <p className="field-error" role="alert">{fileError || error}</p>}
      <div className="receipt-camera-actions">
        <input ref={fileRef} type="file" accept={accept} hidden
          onChange={(event) => {
            const [file] = event.currentTarget.files;
            event.currentTarget.value = "";
            if (file) onSelect(file);
          }} />
        {status === "unavailable" ? (
          <button className="secondary-button" type="button" onClick={() => {
            setError("");
            setStatus("opening");
            setAttempt((value) => value + 1);
          }}>Mở lại camera</button>
        ) : (
          <button className="primary-button" type="button" onClick={handleCapture}
            disabled={status !== "ready" || isCapturing}>
            <Icon name="scan" size={18} />
            {isCapturing ? "Đang chụp…" : "Chụp hóa đơn"}
          </button>
        )}
        <button className="secondary-button" type="button" disabled={isCapturing}
          onClick={() => fileRef.current?.click()}>Chọn ảnh có sẵn</button>
      </div>
    </div>
  );
}
