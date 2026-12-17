/** A start that never finished (the window froze) makes the next start careful, before anything reads the settings. */
/*
 * The first time the reading mode is set back to Split, the second time the open files are also left closed (their list is put aside, not
 * deleted). A start counts as finished when the window answers a moment after the startup screen: a frozen window never gets there.
 */
const KEY = "typenova.startsUnfinished";
const ASIDE = "typenova.openSession.v1.aside";

let careful = 0;

try {
  careful = Number(localStorage.getItem(KEY) ?? "0") || 0;
  localStorage.setItem(KEY, String(careful + 1));
  if (careful >= 1) {
    if (localStorage.getItem("typenova.viewMode") === "read") localStorage.setItem("typenova.viewMode", "split");
    localStorage.setItem("typenova.reading.layout", "page");
  }
  if (careful >= 2) {
    const open = localStorage.getItem("typenova.openSession.v1");
    if (open) { localStorage.setItem(ASIDE, open); localStorage.removeItem("typenova.openSession.v1"); }
  }
} catch { /* no storage: nothing to guard */ }

// A page that goes away (closed, or loaded again while it started) did not freeze: a frozen one never gets here. A start cut short by a
// new load leaves the count as it was before it.
window.addEventListener("pagehide", () => {
  try {
    if (!document.body.classList.contains("booting") || careful === 0) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, String(careful));
  } catch { /* nothing to clear */ }
});

/** Called once the window is up: after a few usable seconds the start counts as finished. Says what a careful start changed. */
export function startFinished(tell: (message: string) => void, words: (pl: string, en: string) => string): void {
  window.setTimeout(() => {
    try { localStorage.removeItem(KEY); } catch { /* nothing to clear */ }
    if (careful >= 2) tell(words("Poprzednie uruchomienia się nie skończyły, więc TypeNova otworzyła się bez ostatnich plików i w trybie Podział.", "The earlier starts did not finish, so TypeNova opened without the last files and in the Split mode."));
    else if (careful >= 1) tell(words("Poprzednie uruchomienie się nie skończyło, więc podgląd wrócił do trybu Podział.", "The earlier start did not finish, so the view went back to the Split mode."));
  }, 1500);
}
