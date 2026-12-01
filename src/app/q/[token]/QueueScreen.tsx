"use client";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { mediaUrl } from "@/modules/media/media";
import { playSound, unlockAudio } from "@/modules/kitchen/sounds";
import type { QueueDisplay } from "@/modules/queue/data";
import { newlyReady, QUEUE_POLL_MS, type QueueBoard } from "@/modules/queue/queue";

/** Big, dark, readable from across the room. Rings once for each newly ready number. */
export function QueueScreen({ token, display, initial, others }: { token: string; display: QueueDisplay; initial: QueueBoard; others: { preparing: string; ready: string }[] }) {
  const t = useTranslations("queue");
  const [board, setBoard] = useState(initial);
  const [gone, setGone] = useState(false);
  const [sound, setSound] = useState(false);
  const [fresh, setFresh] = useState<string[]>([]);
  const last = useRef(initial.ready);

  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const r = await fetch(`/q/${encodeURIComponent(token)}/feed`, { cache: "no-store" });
        if (r.status === 404) return setGone(true);
        if (r.ok) {
          const b = (await r.json()) as QueueBoard;
          const add = newlyReady(last.current, b.ready);
          last.current = b.ready;
          setBoard(b);
          if (add.length) {
            setFresh(add);
            if (sound) {
              try {
                playSound("chime");
              } catch {}
            }
            setTimeout(() => !stop && setFresh([]), 12_000);
          }
        }
      } catch {}
    };
    const id = setInterval(tick, QUEUE_POLL_MS);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [token, sound]);

  const logo = mediaUrl(display.logoPath);
  if (gone) return <main className="grid min-h-screen place-items-center bg-[#16130f] p-6 text-center text-xl text-[#f3eee9]">{t("removed")}</main>;

  return (
    <main
      data-theme="dark"
      style={{ "--brand": display.brandColor } as CSSProperties}
      className="flex min-h-screen flex-col gap-4 bg-[#16130f] p-[2vw] text-[#f3eee9]"
      onClick={() => {
        if (!sound) {
          unlockAudio();
          setSound(true);
        }
      }}
    >
      <header className="flex items-center gap-3">
        <div
          className="grid size-[clamp(40px,5vw,72px)] flex-none place-items-center rounded-2xl bg-[var(--brand)] bg-cover bg-center text-[clamp(20px,2.5vw,36px)] font-extrabold text-white"
          style={logo ? { backgroundImage: `url("${logo}")` } : undefined}
        >
          {logo ? "" : display.businessName.slice(0, 1)}
        </div>
        <div className="min-w-0 grow">
          <b className="block truncate text-[clamp(20px,2.4vw,40px)] leading-tight">{display.businessName}</b>
          <span className="text-[clamp(13px,1.2vw,20px)] text-white/60">{display.outletName}</span>
        </div>
        {!sound ? <span className="rounded-full bg-white/10 px-3 py-1.5 text-[clamp(12px,1vw,16px)]">🔈 {t("tapForSound")}</span> : null}
      </header>
      <div className="grid grow gap-[2vw] md:grid-cols-[1fr_1.6fr]">
        <section className="flex flex-col gap-3 rounded-3xl bg-white/5 p-[2vw]" data-testid="queue-preparing">
          <h2 className="text-[clamp(22px,2.6vw,44px)] font-extrabold text-white/80">
            ⏳ {t("preparing")}
            {others.map((o, i) => (
              <span key={i} className="block text-[0.5em] font-semibold text-white/50">
                {o.preparing}
              </span>
            ))}
          </h2>
          <div className="flex flex-wrap content-start gap-[1vw]">
            {board.preparing.map((n) => (
              <span key={n} className="rounded-2xl bg-white/10 px-[1.4vw] py-[0.6vw] text-[clamp(28px,4vw,72px)] font-extrabold tabular-nums text-white/80">
                {n}
              </span>
            ))}
          </div>
        </section>
        <section className="flex flex-col gap-3 rounded-3xl bg-[color-mix(in_srgb,#1f9d55_22%,transparent)] p-[2vw]" data-testid="queue-ready">
          <h2 className="text-[clamp(26px,3.2vw,56px)] font-extrabold text-[#7ee2a8]">
            ✅ {t("ready")}
            {others.map((o, i) => (
              <span key={i} className="block text-[0.45em] font-semibold text-[#7ee2a8]/70">
                {o.ready}
              </span>
            ))}
          </h2>
          <div className="flex flex-wrap content-start gap-[1.2vw]">
            {board.ready.map((n) => (
              <span
                key={n}
                className={`rounded-3xl bg-[#1f9d55] px-[1.8vw] py-[0.8vw] text-[clamp(40px,6.5vw,120px)] font-extrabold text-white tabular-nums shadow-lg ${fresh.includes(n) ? "animate-pulse ring-8 ring-[#7ee2a8]" : ""}`}
              >
                {n}
              </span>
            ))}
          </div>
        </section>
      </div>
      <footer className="text-center text-[clamp(13px,1.2vw,20px)] text-white/50">{t("footer")}</footer>
    </main>
  );
}
