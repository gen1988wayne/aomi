"use client";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

type Detector = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type DetectorCtor = new (opts: { formats: string[] }) => Detector;

/** Can this browser read QR codes from the camera? (Chrome on Android and desktop: yes.) */
export function qrScanSupported(): boolean {
  return typeof window !== "undefined" && "BarcodeDetector" in window && !!navigator.mediaDevices?.getUserMedia;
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
        const Ctor = (window as unknown as { BarcodeDetector: DetectorCtor }).BarcodeDetector;
        const detector = new Ctor({ formats: ["qr_code"] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (stopped || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const tick = async () => {
          if (stopped || !video.current) return;
          try {
            const found = await detector.detect(video.current);
            if (found[0]?.rawValue) {
              stopped = true;
              onCode(found[0].rawValue);
              return;
            }
          } catch {}
          timer = window.setTimeout(tick, 250);
        };
        void tick();
      } catch {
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
