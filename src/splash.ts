/** Long enough to see the tiffin come together, so a fast start does not just flicker */
const SHOW_MS = 900;
/** The same as the fade in index.css */
const FADE_MS = 250;

/** Takes away the loading animation of index.html, once the app has something to show. */
export function hideSplash(): void {
  const splash = document.getElementById('splash');
  if (!splash) return;
  // Counted from when the page began to open, so a slow start waits no longer
  window.setTimeout(
    () => {
      splash.classList.add('splash-done');
      window.setTimeout(() => splash.remove(), FADE_MS);
    },
    Math.max(0, SHOW_MS - performance.now())
  );
}
