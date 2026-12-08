// Keyboard shortcut helpers for the phrase explainer (Windows).

/** Combos reserved by Windows or Chrome/Edge — users can't pick these. */
export const RESERVED = new Set([
  "Ctrl+W", "Ctrl+T", "Ctrl+N", "Ctrl+Shift+N", "Ctrl+Shift+T", "Ctrl+Shift+W", "Ctrl+Tab", "Ctrl+Shift+Tab",
  "Ctrl+L", "Ctrl+R", "Ctrl+Shift+R", "Ctrl+P", "Ctrl+F", "Ctrl+H", "Ctrl+J", "Ctrl+D", "Ctrl+S", "Ctrl+O",
  "Ctrl+U", "Ctrl+G", "Ctrl+K", "Ctrl+E", "Ctrl+C", "Ctrl+V", "Ctrl+X", "Ctrl+A", "Ctrl+Z", "Ctrl+Y",
  "Ctrl+Shift+I", "Ctrl+Shift+J", "Ctrl+Shift+C", "Ctrl+Shift+Delete", "Ctrl+Shift+B", "Ctrl+Shift+O",
  "Ctrl+1", "Ctrl+2", "Ctrl+3", "Ctrl+4", "Ctrl+5", "Ctrl+6", "Ctrl+7", "Ctrl+8", "Ctrl+9",
  "Ctrl+Plus", "Ctrl+Minus", "Ctrl+0", "Ctrl+=",
  "Alt+F4", "Alt+Tab", "Alt+D", "Alt+E", "Alt+F", "Alt+Home", "Alt+Left", "Alt+Right", "Alt+Space",
  "Alt+Shift+I",
  "F1", "F3", "F5", "F6", "F7", "F10", "F11", "F12",
]);

const MOD_KEYS = new Set(["Control", "Alt", "Shift", "Meta", "AltGraph"]);

/** Build a canonical combo string like "Ctrl+Shift+K" from a keyboard event, or null for modifier-only presses. */
export function comboFromEvent(e: KeyboardEvent | React.KeyboardEvent): string | null {
  if (MOD_KEYS.has(e.key)) return null;
  let key = e.code.startsWith("Key") ? e.code.slice(3) : e.code.startsWith("Digit") ? e.code.slice(5) : e.key;
  if (key === " ") key = "Space";
  if (key === "+") key = "Plus";
  if (key === "-") key = "Minus";
  if (key.length === 1) key = key.toUpperCase();
  if (key === "ArrowLeft") key = "Left";
  if (key === "ArrowRight") key = "Right";
  const parts: string[] = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  parts.push(key);
  return parts.join("+");
}

/** Returns an error message, or null if the combo is allowed for "explain selection". */
export function validateCombo(combo: string): string | null {
  if (!/(^|\+)(Ctrl|Alt)\+/.test(combo)) return "Include Ctrl or Alt so it doesn't fire while you type.";
  if (RESERVED.has(combo)) return `${combo} is used by Windows or the browser. Pick another one.`;
  return null;
}

export function matchesCombo(e: KeyboardEvent, combo: string) {
  return comboFromEvent(e) === combo;
}

export function isTypingTarget(el: EventTarget | null) {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT";
}
