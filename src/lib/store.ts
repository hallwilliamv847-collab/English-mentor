"use client";
// All persistence goes through the Store interface so a server-backed store can replace it later.
import { useSyncExternalStore } from "react";
import type { HistoryItem, Settings } from "./types";
import { SETTINGS_KEY } from "./config";

export const DEFAULT_SETTINGS: Settings = {
  whisperModel: "fast",
  readAloud: false,
  speechRate: 1,
  defaultLevel: "intermediate",
  lastTopic: "Small talk",
  explainerEnabled: true,
  shortcuts: { explainWordModifier: "alt", explainSelection: "Alt+X" },
  chatMode: "type",
  theme: "system",
};

export interface HistoryFilter {
  kind?: HistoryItem["kind"];
  topic?: string;
}

export interface Store {
  getSettings(): Settings;
  saveSettings(s: Settings): void;
  subscribeSettings(cb: () => void): () => void;
  addHistory(item: HistoryItem): void;
  updateHistory(item: HistoryItem): void;
  listHistory(filter?: HistoryFilter): HistoryItem[];
  clearHistory(): void;
}

const HISTORY_KEY = "em.history.v1";
const MAX_HISTORY = 300;

class LocalStore implements Store {
  private listeners = new Set<() => void>();
  private cached: Settings | null = null;

  getSettings(): Settings {
    if (this.cached) return this.cached;
    if (typeof window === "undefined") return DEFAULT_SETTINGS;
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      const parsed = raw ? (JSON.parse(raw) as Partial<Settings>) : {};
      this.cached = {
        ...DEFAULT_SETTINGS,
        ...parsed,
        shortcuts: { ...DEFAULT_SETTINGS.shortcuts, ...(parsed.shortcuts ?? {}) },
      };
    } catch {
      this.cached = DEFAULT_SETTINGS;
    }
    return this.cached;
  }

  saveSettings(s: Settings) {
    this.cached = s;
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
    this.listeners.forEach((l) => l());
  }

  subscribeSettings(cb: () => void) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private readHistory(): HistoryItem[] {
    try {
      return JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "[]") as HistoryItem[];
    } catch {
      return [];
    }
  }

  private writeHistory(items: HistoryItem[]) {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, MAX_HISTORY)));
  }

  addHistory(item: HistoryItem) {
    this.writeHistory([item, ...this.readHistory()]);
  }

  updateHistory(item: HistoryItem) {
    const items = this.readHistory();
    const i = items.findIndex((x) => x.id === item.id);
    if (i >= 0) items[i] = item;
    else items.unshift(item);
    this.writeHistory(items);
  }

  listHistory(filter?: HistoryFilter) {
    return this.readHistory().filter(
      (x) => (!filter?.kind || x.kind === filter.kind) && (!filter?.topic || x.topic === filter.topic),
    );
  }

  clearHistory() {
    localStorage.removeItem(HISTORY_KEY);
  }
}

export const store: Store = new LocalStore();

/** React hook: current settings + updater. Server render uses defaults. */
export function useSettings(): [Settings, (patch: Partial<Settings>) => void] {
  const settings = useSyncExternalStore(
    (cb) => store.subscribeSettings(cb),
    () => store.getSettings(),
    () => DEFAULT_SETTINGS,
  );
  const update = (patch: Partial<Settings>) => store.saveSettings({ ...store.getSettings(), ...patch });
  return [settings, update];
}

export function newId() {
  return crypto.randomUUID();
}
