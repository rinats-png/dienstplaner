/* Gemeinsamer deterministischer Helfer zum Schließen der geführten Tour in E2E-Tests.
   tourSchliessen() schreibt über mUpd / SP.schreib entprellt mit WARTE = 1200 ms
   (src/speicher.js): networkidle (500 ms) kehrt vor dem PUT/POST zurück, sodass der
   Schreibvorgang in nachfolgende waitForResponse-Listeners oder API-Snapshots läuft. */

/** Trifft die Bestands-Schreibwege von SP.schreib (Voll-PUT oder Teilspeicherung). */
export function istBestandSchreiben(req) {
  try {
    const p = new URL(req.url()).pathname;
    return (req.method() === "PUT" && p === "/api/bestand")
      || (req.method() === "POST" && p === "/api/bestand/teile");
  } catch {
    return false;
  }
}

/**
 * Klickt `locator` (z. B. „Tour schließen“ / „Später fortsetzen“) und wartet bei
 * bestehender Sitzung auf die zugehörige PUT /api/bestand- bzw. POST /api/bestand/teile-
 * Antwort (oder deren requestfailed-Abbruch in route.abort()-Lese-Specs).
 */
export async function tourKnopfMitSchreibenKlicken(page, locator, { timeout = 10_000 } = {}) {
  if (!(await locator.isVisible().catch(() => false))) return false;
  const hatSitzung = await page.evaluate(() => {
    try { return !!(sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token")); } catch { return false; }
  }).catch(() => false);
  const speicherAntwort = hatSitzung
    ? Promise.race([
        page.waitForResponse((r) => istBestandSchreiben(r.request()), { timeout }),
        page.waitForEvent("requestfailed", { predicate: istBestandSchreiben, timeout }),
      ]).catch(() => null)
    : null;
  if (!(await locator.click().then(() => true, () => false))) return false;
  if (speicherAntwort) await speicherAntwort;
  return true;
}

/** Schließt eine sichtbare .tourleiste deterministisch inkl. Abwarten des entprellten Schreibens. */
export async function tourLeisteSchliessen(page) {
  let geklickt = false;
  for (const zu of ['[aria-label="Tour schließen"]', 'button:has-text("Später")', 'button:has-text("Tour überspringen")']) {
    if (await tourKnopfMitSchreibenKlicken(page, page.locator(zu).first())) {
      geklickt = true;
      break;
    }
  }
  if (geklickt) {
    await page.locator(".tourleiste").waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
    await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  }
  return geklickt;
}
