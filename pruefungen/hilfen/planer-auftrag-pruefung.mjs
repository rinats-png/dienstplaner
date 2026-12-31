// Prüfhilfen für den asynchronen Planer (B-4 Schritt 2): nur in Prüfungen, nie im Produktionscode.
//
// 1. nachAuftrag(anfrage, erste, token): auf eine 202-Antwort { auftragId } von /api/planer-vorschlag bzw. /api/planer-verbessern hin den
//    Auftrag über GET /api/planer-auftrag/<id> abfragen, bis er beendet ist, und die Antwort in der FRÜHEREN Form liefern (Status + Datensatz),
//    damit die Prüfungen der Aktionen ihren Datensatz weiter so prüfen. `auftrag` trägt den letzten Abruf, `start` den Status des Starts (202).
// 2. rechenpoolImFaden(einst): ein Ersatz des Rechenpools für die Prüfungen der Aktionen (über vi.mock von planer-rechenpool.mjs), der im
//    Prüfprozess selbst rechnet — mit derselben Funktion wie der Faden (planer-rechenworker.mjs `rechnen`), also mit den dort per vi.mock
//    ersetzten Engine-Funktionen (Zähler der Planerläufe, untergeschobene Ergebnisse). Asynchron (setImmediate) wie der echte Pool, gleiche
//    Schnittstelle (einreihen, auftrag, warten, abbrechen, status, schliessen). Den echten Faden prüft intelligence-planer-auftrag.test.js.
import { rechnen } from "../../server/lib/planer-rechenworker.mjs";
import { vorschlagBasis } from "../../server/lib/engine/planer-uebernahme.mjs";

/** `auftrag` (letzter Abruf) und `start` (202) nicht aufzählbar: Prüfungen der Schlüssel des Datensatzes sehen die frühere Form. */
const mit = (x, a) => Object.defineProperties(x, { auftrag: { value: a, enumerable: false }, start: { value: 202, enumerable: false } });
const ENDE = new Set(["fertig", "fehlgeschlagen", "abgebrochen", "veraltet"]);

/**
 * @param {(pfad: string, o: any) => Promise<any>} anfrage  Prüfanfrage, liefert { status, ...daten }
 * @param {any} erste Antwort des Starts @param {string} token
 */
export async function nachAuftrag(anfrage, erste, token, { hoechstMs = 120000 } = {}) {
  if (!erste || erste.status !== 202 || typeof erste.auftragId !== "string") return erste;
  const bis = Date.now() + hoechstMs;   // Date kann gefälscht sein: zusätzlich eine Zahl an Runden
  for (let i = 0; i < 100000; i++) {
    const a = await anfrage(`/api/planer-auftrag/${erste.auftragId}`, { token });
    if (a.status !== 200) return mit({ ...a }, a);
    if (ENDE.has(a.zustand)) {
      if (a.ergebnis && typeof a.ergebnis === "object") return mit({ status: a.ergebnisStatus, ...a.ergebnis, ...(typeof a.roh === "string" ? { roh: JSON.stringify(a.ergebnis) } : {}) }, a);
      return mit({ status: a.zustand === "veraltet" ? 409 : 500, ok: false, code: a.code, fehler: a.code }, a);
    }
    await new Promise((res) => setTimeout(res, i < 20 ? 5 : 25));
    if (Date.now() > bis && i > 2000) break;
  }
  throw new Error("Planer-Auftrag endet nicht");
}

/** Ersatz des Rechenpools im Prüfprozess (siehe oben). */
export function rechenpoolImFaden(einst = {}) {
  const G = Object.freeze({ ...(einst.grenzen || {}) });   // ohne Import von planer-rechenpool.mjs (das ist hier ersetzt)
  const auftraege = new Map();
  let nr = 0, geschlossen = false;
  const zaehler = { angenommen: 0, fertig: 0, abgebrochen: 0 };
  const key = (b) => `${b.raum}\u0000${b.mandantId}\u0000${b.wer}`;
  const bild = (a) => ({ auftragId: a.id, art: a.art, ym: a.ym, zustand: a.zustand, code: a.code, basis: a.basis, position: a.zustand === "wartet" ? 1 : null,
    startNr: null, fortschritt: null, ergebnis: a.zustand === "fertig" ? a.ergebnis : null });
  const beenden = (a, zustand, code, ergebnis = null) => {
    if (a.ende) return;
    a.ende = true; a.zustand = zustand; a.code = code; a.ergebnis = ergebnis;
    if (zustand === "fertig") zaehler.fertig++; else if (zustand === "abgebrochen") zaehler.abgebrochen++;
    const w = a.wartende; a.wartende = [];
    for (const f of w) f(bild(a));
  };
  return Object.freeze({
    grenzen: G,
    einreihen(e) {
      if (geschlossen) return { ok: false, code: "planer-geschlossen" };
      const kopie = structuredClone(e.bestand);
      const basis = vorschlagBasis(kopie, e.ym);
      if (!basis) return { ok: false, code: "planer-auftrag-ungueltig", grund: "basis" };
      let eingabeKopie;
      if (e.eingabe !== undefined) {
        try { eingabeKopie = structuredClone(e.eingabe); } catch { return { ok: false, code: "planer-auftrag-ungueltig", grund: "eingabe" }; }
      }
      const a = { id: `pa-${String(++nr).padStart(32, "0")}`, art: e.art, ym: e.ym, besitz: key(e.besitz), basis, zustand: "wartet", code: null, ergebnis: null,
        ende: false, wartende: [] };
      auftraege.set(a.id, a);
      zaehler.angenommen++;
      setImmediate(() => {
        if (a.ende) return;
        a.zustand = "laeuft";
        const r = /** @type {any} */ (rechnen({
          art: e.art,
          bestand: kopie,
          ym: e.ym,
          heute: e.heute,
          optionen: e.optionen || {},
          ...(eingabeKopie !== undefined ? { eingabe: eingabeKopie } : {}),
          ...(e.wirkung !== undefined ? { wirkung: e.wirkung } : {}),
        }));
        if (r.ok) beenden(a, "fertig", null, r.ergebnis); else beenden(a, "fehler", r.code);
      });
      return { ok: true, auftragId: a.id, basis, wiederverwendet: null };
    },
    auftrag(id, b) { const a = auftraege.get(id); return a && a.besitz === key(b) ? bild(a) : null; },
    warten(id, b) {
      const a = auftraege.get(id);
      if (!a || a.besitz !== key(b)) return Promise.resolve(null);
      return a.ende ? Promise.resolve(bild(a)) : new Promise((res) => a.wartende.push(res));
    },
    abbrechen(id, b) {
      const a = auftraege.get(id);
      if (!a || a.besitz !== key(b)) return { ok: false, code: "auftrag-unbekannt" };
      if (a.ende) return { ok: false, code: "auftrag-beendet", zustand: a.zustand };
      beenden(a, "abgebrochen", "planer-abgebrochen");
      return { ok: true, zustand: "abgebrochen" };
    },
    status() { return { geschlossen, grenzen: G, zaehler: { ...zaehler } }; },
    async schliessen() { geschlossen = true; for (const a of auftraege.values()) beenden(a, "fehler", "planer-geschlossen"); },
  });
}
