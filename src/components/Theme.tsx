"use client";
import { useEffect } from "react";
import { useSettings } from "@/lib/store";
import type { Settings } from "@/lib/types";

type ThemeChoice = Settings["theme"];

const DARK_QUERY = "(prefers-color-scheme: dark)";

function applyTheme(choice: ThemeChoice) {
  const dark = choice === "dark" || (choice === "system" && window.matchMedia(DARK_QUERY).matches);
  document.documentElement.classList.toggle("dark", dark);
}

/** Keeps the page's theme in sync with the setting (and with Windows when set to System). */
export function ThemeSync() {
  const [settings] = useSettings();
  const choice = settings.theme;
  useEffect(() => {
    applyTheme(choice);
    if (choice !== "system") return;
    const mq = window.matchMedia(DARK_QUERY);
    const onChange = () => applyTheme("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [choice]);
  return null;
}

const NEXT: Record<ThemeChoice, ThemeChoice> = { light: "dark", dark: "system", system: "light" };
export const THEME_LABEL: Record<ThemeChoice, string> = { light: "Light", dark: "Dark", system: "System" };
export const THEME_ICON: Record<ThemeChoice, string> = { light: "☀️", dark: "🌙", system: "💻" };

/** Nav bar button: cycles Light → Dark → System. */
export function ThemeButton() {
  const [settings, update] = useSettings();
  const t = settings.theme;
  return (
    <button
      onClick={() => update({ theme: NEXT[t] })}
      title={`Theme: ${THEME_LABEL[t]} (click for ${THEME_LABEL[NEXT[t]]})`}
      aria-label={`Theme: ${THEME_LABEL[t]}. Switch to ${THEME_LABEL[NEXT[t]]}`}
      className="ml-auto rounded-lg px-2.5 py-1.5 text-sm text-zinc-600 hover:bg-zinc-100"
    >
      {THEME_ICON[t]} <span className="hidden sm:inline">{THEME_LABEL[t]}</span>
    </button>
  );
}
