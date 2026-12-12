"use client";

import { useEffect } from "react";

// Shown only if the root layout itself fails, so no translations or styles are
// available: plain inline styles and a short message in the main languages.
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", display: "flex", minHeight: "100vh", alignItems: "center", justifyContent: "center", margin: 0, background: "#faf7f2", color: "#1c1917" }}>
        <div style={{ textAlign: "center", padding: 24, maxWidth: 420 }}>
          <div style={{ fontSize: 48 }}>⚠️</div>
          <h1 style={{ fontSize: 22 }}>Something went wrong · Ada masalah · 出了点问题</h1>
          <p style={{ fontSize: 14, color: "#78716c" }}>Nothing was lost. Please try again.</p>
          <button type="button" onClick={() => retry()} style={{ marginTop: 16, padding: "12px 24px", borderRadius: 12, border: 0, background: "#e2582b", color: "#fff", fontWeight: 700, fontSize: 16 }}>
            Try again · Cuba lagi · 重试
          </button>
        </div>
      </body>
    </html>
  );
}
