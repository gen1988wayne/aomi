"use client";
import { useTranslations } from "next-intl";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { askAomiAi, askAomiTeam, runAiAction, type RunResult } from "@/app/ai/actions";
import type { AiAction } from "@/modules/ai/assistant";
import { findAiTarget } from "@/modules/ai/targets";

type Turn = {
  id: string;
  role: "user" | "assistant";
  text: string;
  links?: string[];
  action?: AiAction | null;
  actionState?: "done" | "skipped" | Extract<RunResult, { ok: false }>["error"];
  handoff?: boolean;
  questionId?: string;
  question?: string;
  teamSent?: boolean;
};

const ICON = { tab: "🧭", settings: "⚙️", portal: "🔐", help: "📖" } as const;

/** Which screen the owner is on, e.g. "cashier" or "settings?s=taxes". */
function screenOf(pathname: string): string {
  const rest = pathname.replace(/^\/(app|portal)\/o\/[^/]+\/?/, "").replace(/^\/(app|portal)\/?/, "");
  const s = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("s") : null;
  return `${rest || "home"}${s ? `?s=${s}` : ""}`.slice(0, 120);
}

const SUGGEST: Record<string, string[]> = {
  cashier: ["shift", "split", "void"],
  menu: ["soldOut", "options", "bulk"],
  tables: ["qr", "printQr"],
  kitchen: ["kitchen", "kiosk"],
  reports: ["daily", "export"],
  settings: ["printer", "dark"],
};

/**
 * AOMI AI: the ✨ button in the bottom-right corner of the café screen and the
 * Backend Portal. Answers how-to questions, opens the right screen, and can
 * prepare a change that the owner confirms with one tap.
 */
export function AomiAi({ outletId, area }: { outletId: string; area: "cafe" | "portal" }) {
  const t = useTranslations("ai");
  const tAll = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const key = `aomi-ai:${outletId}`;
  const [open, setOpen] = useState(false);
  // The conversation is kept while moving between screens (this browser tab only).
  // The panel only renders after a tap, so reading storage here doesn't affect the server HTML.
  const [turns, setTurns] = useState<Turn[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      return JSON.parse(sessionStorage.getItem(key) ?? "[]") as Turn[];
    } catch {
      return [];
    }
  });
  const [input, setInput] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(key, JSON.stringify(turns.slice(-30)));
    } catch {}
    endRef.current?.scrollIntoView({ block: "end" });
  }, [turns, key, pending]);

  const screen = screenOf(pathname);
  const tab = screen.split(/[/?]/)[0];
  const suggestions = [...(SUGGEST[tab] ?? []), "next", "staff", "sst"].slice(0, 4);

  function ask(q: string) {
    const question = q.trim();
    if (!question || pending) return;
    setErr(null);
    setInput("");
    const history = turns.map((x) => ({ role: x.role, text: x.text })).filter((x) => x.text);
    setTurns((ts) => [...ts, { id: crypto.randomUUID(), role: "user", text: question }]);
    start(async () => {
      const r = await askAomiAi(outletId, { question, screen, area, history });
      if (!r.ok) {
        setErr(t(`errors.${r.error}`));
        return;
      }
      setLeft(r.left);
      setTurns((ts) => [
        ...ts,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          text: r.reply.reply || t("refused"),
          links: r.reply.links,
          action: r.reply.action,
          handoff: r.reply.handoff,
          questionId: r.questionId,
          question,
        },
      ]);
    });
  }

  async function run(turn: Turn) {
    if (!turn.action) return;
    setBusy(turn.id);
    const r = await runAiAction(outletId, turn.action);
    setBusy(null);
    setTurns((ts) => ts.map((x) => (x.id === turn.id ? { ...x, actionState: r.ok ? "done" : r.error } : x)));
    if (r.ok) router.refresh();
  }

  async function team(turn: Turn) {
    setBusy(turn.id);
    const r = await askAomiTeam(outletId, turn.questionId ?? null, turn.question ?? turn.text);
    setBusy(null);
    if (r.ok) setTurns((ts) => ts.map((x) => (x.id === turn.id ? { ...x, teamSent: true } : x)));
  }

  const label = (id: string) => {
    const tg = findAiTarget(id);
    if (!tg) return id;
    const k = `${tg.label.ns}.${tg.label.key}`;
    return tAll.has(k) ? tAll(k) : id;
  };

  return (
    <div className="print:hidden">
      {open ? (
        <section
          role="dialog"
          aria-label={t("title")}
          className="fixed right-3 bottom-20 z-[70] flex h-[min(640px,calc(100dvh-110px))] w-[min(410px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-line bg-card text-ink shadow-2xl"
          data-testid="ai-panel"
        >
          <header className="flex items-center gap-2 border-b border-line bg-[color-mix(in_srgb,var(--brand)_10%,transparent)] px-4 py-3">
            <span className="text-2xl" aria-hidden>
              ✨
            </span>
            <div className="min-w-0 grow">
              <b className="block leading-tight">{t("title")}</b>
              <span className="text-xs text-muted">{t("subtitle")}</span>
            </div>
            {turns.length ? (
              <button className="rounded-lg px-2 py-1 text-xs font-bold text-muted hover:bg-soft" onClick={() => setTurns([])}>
                {t("clear")}
              </button>
            ) : null}
            <button className="grid size-9 place-items-center rounded-full bg-soft text-lg" aria-label={t("close")} onClick={() => setOpen(false)}>
              ×
            </button>
          </header>

          <div className="flex grow flex-col gap-3 overflow-y-auto px-4 py-3" aria-live="polite">
            {!turns.length ? (
              <div className="flex flex-col gap-3">
                <p className="m-0 rounded-2xl rounded-tl-sm bg-soft p-3 text-[15px]">{t("hello")}</p>
                <div className="flex flex-wrap gap-1.5">
                  {suggestions.map((s) => (
                    <button key={s} className="rounded-full border border-line px-3 py-1.5 text-left text-sm hover:border-brand" onClick={() => ask(t(`suggest.${s}`))} data-testid="ai-suggest">
                      {t(`suggest.${s}`)}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {turns.map((x) =>
              x.role === "user" ? (
                <p key={x.id} className="m-0 max-w-[85%] self-end rounded-2xl rounded-tr-sm bg-brand px-3 py-2 text-[15px] whitespace-pre-line text-white">
                  {x.text}
                </p>
              ) : (
                <div key={x.id} className="flex max-w-[95%] flex-col gap-2" data-testid="ai-answer">
                  <p className="m-0 rounded-2xl rounded-tl-sm bg-soft p-3 text-[15px] whitespace-pre-line">{x.text}</p>
                  {x.links?.length ? (
                    <div className="flex flex-wrap gap-1.5">
                      {x.links.map((id) => {
                        const tg = findAiTarget(id);
                        if (!tg) return null;
                        return (
                          <button
                            key={id}
                            className="btn btn-sec min-h-9 px-3 py-1 text-sm"
                            onClick={() => {
                              const href = tg.href(outletId);
                              if (tg.kind === "help") window.open(href, "_blank");
                              else {
                                router.push(href);
                                if (window.innerWidth < 640) setOpen(false);
                              }
                            }}
                            data-testid="ai-link"
                          >
                            {ICON[tg.kind]} {label(id)}
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                  {x.action ? (
                    <div className="rounded-xl border-2 border-brand p-3 text-sm" data-testid="ai-action">
                      <b className="mb-2 block">⚡ {x.action.summary}</b>
                      {!x.actionState ? (
                        <div className="flex gap-2">
                          <button className="btn min-h-10 px-4 text-sm" disabled={busy === x.id} onClick={() => run(x)} data-testid="ai-action-yes">
                            ✓ {t("doIt")}
                          </button>
                          <button
                            className="btn btn-sec min-h-10 px-4 text-sm"
                            disabled={busy === x.id}
                            onClick={() => setTurns((ts) => ts.map((y) => (y.id === x.id ? { ...y, actionState: "skipped" } : y)))}
                          >
                            {t("notNow")}
                          </button>
                        </div>
                      ) : x.actionState === "done" ? (
                        <span className="font-bold text-ok" data-testid="ai-action-done">
                          ✓ {t("done")}
                        </span>
                      ) : x.actionState === "skipped" ? (
                        <span className="text-muted">{t("skipped")}</span>
                      ) : (
                        <span className="font-semibold text-bad" role="alert">
                          {t(`run.${x.actionState}`)}{" "}
                          {x.actionState === "portal" ? (
                            <a className="font-bold text-brand underline" href={`/portal/unlock?next=${encodeURIComponent(`/portal/o/${outletId}/settings`)}`}>
                              {t("openPortal")}
                            </a>
                          ) : null}
                        </span>
                      )}
                    </div>
                  ) : null}
                  {x.handoff ? (
                    x.teamSent ? (
                      <span className="text-sm font-semibold text-ok">✓ {t("teamSent")}</span>
                    ) : (
                      <button className="self-start text-sm font-bold text-brand underline" disabled={busy === x.id} onClick={() => team(x)} data-testid="ai-team">
                        🙋 {t("askTeam")}
                      </button>
                    )
                  ) : null}
                </div>
              ),
            )}
            {pending ? (
              <p className="m-0 self-start rounded-2xl bg-soft px-3 py-2 text-sm text-muted" data-testid="ai-thinking">
                <span className="inline-block animate-pulse">✨ {t("thinking")}</span>
              </p>
            ) : null}
            {err ? (
              <p role="alert" className="m-0 rounded-xl bg-soft p-3 text-sm font-semibold text-bad">
                {err}
              </p>
            ) : null}
            <div ref={endRef} />
          </div>

          <form
            className="flex items-end gap-2 border-t border-line p-3"
            onSubmit={(e) => {
              e.preventDefault();
              ask(input);
            }}
          >
            <textarea
              className="inp max-h-28 min-h-11 grow resize-none py-2.5 text-[15px]"
              rows={1}
              value={input}
              maxLength={600}
              placeholder={t("placeholder")}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  ask(input);
                }
              }}
              data-testid="ai-input"
            />
            <button className="btn min-h-11 px-4" disabled={pending || !input.trim()} aria-label={t("send")} data-testid="ai-send">
              ➤
            </button>
          </form>
          <p className="m-0 px-3 pb-2 text-center text-[11px] text-muted">
            {t("disclaimer")}
            {left !== null && left <= 10 ? ` · ${t("left", { n: left })}` : ""}
          </p>
        </section>
      ) : null}
      <button
        className="fixed right-3 bottom-3 z-[70] flex min-h-14 items-center gap-2 rounded-full bg-brand px-4 text-base font-extrabold text-white shadow-xl hover:brightness-110"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        data-testid="ai-button"
      >
        <span className="text-xl" aria-hidden>
          {open ? "×" : "✨"}
        </span>
        <span className="hidden sm:inline">{t("button")}</span>
      </button>
    </div>
  );
}
