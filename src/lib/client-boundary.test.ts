/**
 * Guards a mistake that only shows up at runtime: a server file importing a
 * constant or function (not a component or type) from a "use client" file
 * receives a client reference instead of the value.
 */
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = resolve(__dirname, "..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) && !/\.test\.ts$/.test(f) ? [p] : [];
  });
}

const isClient = (src: string) => /^\s*["']use client["']/.test(src);

function resolveImport(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? join(SRC, spec.slice(2)) : spec.startsWith(".") ? resolve(dirname(from), spec) : null;
  if (!base) return null;
  for (const c of [base + ".ts", base + ".tsx", join(base, "index.ts"), join(base, "index.tsx")]) if (existsSync(c)) return c;
  return null;
}

describe("server/client boundary", () => {
  it("server files only import components and types from client files", () => {
    const problems: string[] = [];
    for (const f of files(SRC)) {
      const src = readFileSync(f, "utf8");
      if (isClient(src)) continue;
      for (const m of src.matchAll(/import\s+(type\s+)?\{([^}]+)\}\s+from\s+["']([^"']+)["']/g)) {
        if (m[1]) continue;
        const target = resolveImport(f, m[3]);
        if (!target || !isClient(readFileSync(target, "utf8"))) continue;
        const names = m[2].split(",").map((n) => n.trim()).filter((n) => n && !n.startsWith("type "));
        // Components (PascalCase) are fine to render from the server; anything else is not.
        const bad = names.map((n) => n.split(/\s+as\s+/)[0]).filter((n) => !/^[A-Z][a-z0-9]+[A-Za-z0-9]*$/.test(n));
        if (bad.length) problems.push(`${f.slice(SRC.length + 1)} imports ${bad.join(", ")} from client file ${target.slice(SRC.length + 1)}`);
      }
    }
    expect(problems).toEqual([]);
  });
});
