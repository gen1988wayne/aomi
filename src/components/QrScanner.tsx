"use client";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

type Detector = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type DetectorCtor = new (opts: { formats: string[] }) => Detector;

/**
 * Can this browser read QR codes from the camera? Any browser with a camera:
 * the built-in BarcodeDetector where it exists (Chrome on Android), otherwise
 * the jsQR library (iPhone, iPad, Firefox).
 */
export function qrScanSupported(): boolean {
  return typeof window !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
}

type Reader = (v: HTMLVideoElement) => Promise<string | null>;

async function makeReader(): Promise<Reader> {
  if ("BarcodeDetector" in window) {
    const Ctor = (window as unknown as { BarcodeDetector: DetectorCtor }).BarcodeDetector;
    const detector = new Ctor({ formats: ["qr_code"] });
    return async (v) => (await detector.detect(v))[0]?.rawValue || null;
  }
  const jsQR = (await import("jsqr")).default;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  return async (v) => {
    if (!v.videoWidth) return null;
    // A smaller frame is plenty for a QR held near the camera and keeps phones cool.
    const scale = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
    canvas.width = Math.round(v.videoWidth * scale);
    canvas.height = Math.round(v.videoHeight * scale);
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" })?.data || null;
  };
}

/** Live camera view that calls onCode with the first QR code it reads. */
export function QrScanner({ onCode, onClose }: { onCode: (text: string) => void; onClose: () => void }) {
  const t = useTranslations("scanner");
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer = 0;
    let stopped = false;
    (async () => {
      try {
        const read = await makeReader();
        // Back camera where there is one; otherwise any camera (laptops, some tablets).
        stream = await navigator.mediaDevices
          .getUserMedia({ video: { facingMode: "environment" }, audio: false })
          .catch(() => navigator.mediaDevices.getUserMedia({ video: true, audio: false }));
        if (stopped || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const tick = async () => {
          if (stopped || !video.current) return;
          try {
            const code = await read(video.current);
            if (code) {
              stopped = true;
              onCode(code);
              return;
            }
          } catch {}
          timer = window.setTimeout(tick, 250);
        };
        void tick();
      } catch (e) {
        console.warn("QR scanner:", e);
        setError(t("noCamera"));
      }
    })();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [onCode, t]);

  return (
    <div className="flex flex-col gap-2">
      {error ? (
        <p role="alert" className="m-0 font-semibold text-bad">
          {error}
        </p>
      ) : (
        <div className="relative overflow-hidden rounded-xl bg-black">
          <video ref={video} className="aspect-video w-full object-cover" muted playsInline />
          <div className="pointer-events-none absolute inset-[18%] rounded-xl border-4 border-white/80" />
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm text-muted">{t("hint")}</span>
        <button className="btn btn-sec min-h-9 px-3 py-1 text-sm" onClick={onClose}>
          {t("stop")}
        </button>
      </div>
    </div>
  );
}
