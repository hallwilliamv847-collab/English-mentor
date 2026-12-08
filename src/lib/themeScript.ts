// Runs in <head> before the page paints, so dark mode never flashes white on load.
// It has to read the saved setting directly from localStorage: the Store (and React) haven't
// loaded yet at that point. This is the one deliberate exception to "all storage goes through
// the Store interface"; it only reads the theme and never writes.
import { SETTINGS_KEY } from "./config";

export const THEME_SCRIPT = `(function(){try{
var t=(JSON.parse(localStorage.getItem(${JSON.stringify(SETTINGS_KEY)})||"{}").theme)||"system";
var d=t==="dark"||(t==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);
document.documentElement.classList.toggle("dark",d);
}catch(e){}})();`;
