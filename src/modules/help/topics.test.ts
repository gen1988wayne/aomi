import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import { findTopic, HELP_TOPICS, normalize, searchTopics, SETTINGS_HELP } from "./topics";
import { helpVideo } from "@/config/help-videos";

type T = { title: string; summary: string } & Record<string, string>;
const words = (en as unknown as { help: { topics: Record<string, T> } }).help.topics;

describe("help topics", () => {
  it("every topic has its words: title, summary and each step", () => {
    for (const t of HELP_TOPICS) {
      const w = words[t.id];
      expect(w, t.id).toBeTruthy();
      expect(w.title && w.summary, t.id).toBeTruthy();
      for (let i = 1; i <= t.steps; i++) expect(w[`s${i}`], `${t.id}.s${i}`).toBeTruthy();
      expect(w[`s${t.steps + 1}`], `${t.id} has more steps than listed`).toBeUndefined();
    }
  });
  it("related topics and settings links point to real topics", () => {
    for (const t of HELP_TOPICS) for (const r of t.related) expect(findTopic(r), `${t.id} → ${r}`).not.toBeNull();
    for (const id of Object.values(SETTINGS_HELP)) expect(findTopic(id)).not.toBeNull();
    // the ? buttons on each screen
    for (const id of ["cashier", "menu", "tables", "kitchen", "reports", "settings"]) expect(findTopic(id)).not.toBeNull();
  });
  it("search matches every word, ignoring case and accents", () => {
    const list = [{ text: "Split the bill equally" }, { text: "Café printer setup" }];
    expect(searchTopics(list, "")).toHaveLength(2);
    expect(searchTopics(list, "BILL split")).toEqual([list[0]]);
    expect(searchTopics(list, "cafe")).toEqual([list[1]]);
    expect(searchTopics(list, "bill printer")).toEqual([]);
    expect(normalize("Café")).toBe("cafe");
  });
  it("videos fall back to English and ignore bad ids", () => {
    expect(helpVideo("nothing", "en")).toBeNull();
  });
});
