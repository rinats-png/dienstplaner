/* ==========================================================================
   ZEIT-D, Hinweise des Geräts beim Stempeln (ZEIT-BETRIEBSTAG-VERTRAG.md 4.3, 7.2; Betreiberentscheidung E5)

   Zwei Werte, nur für die technische Plausibilität der Gerätezeit:
     letzterKontaktAm  Zeit aus dem Antwortkopf `Date` der letzten erfolgreichen Serverantwort (Serverzeit, nicht Geräteuhr)
     monotonMs         Dauer seit dieser Antwort nach der monotonen Uhr (performance.now), nur in dieser Seitensitzung
   Keine Gerätekennung, keine Zeitzone, kein Standort. Nichts davon wird dauerhaft abgelegt, solange der Server die Prüfung
   nicht meldet (GET /api/bestand, `zeitPlausibilitaet`, nur bei eingeschalteten Schaltern): Der Anker liegt nur im
   Arbeitsspeicher. Stand: null = noch keine frische Antwort, false = Server meldet die Prüfung nicht, true = an.
   ========================================================================== */
let stand = /** @type {boolean|null} */ (null);
let anker = /** @type {{am: string, mono: number}|null} */ (null);

const monoJetzt = () => {
  const p = globalThis.performance;
  return p && typeof p.now === "function" ? p.now() : null;
};

/** Nur aus src/speicher.js (frische Antwort des Servers) und aus Prüfungen. */
export function zeitPlausibilitaetSetzen(wert) { stand = wert === true; }
export const zeitPlausibilitaetGemeldet = () => stand === true;
/** Der Server hat die Prüfung ausdrücklich nicht (mehr) gemeldet — dann gehen auch liegende Hinweise nicht hinaus. */
export const zeitPlausibilitaetAbgemeldet = () => stand === false;
export function zeitHinweiseZuruecksetzen() { stand = null; anker = null; }

/** Jede frische, erfolgreiche Antwort des Servers ist ein Kontakt. Antworten aus dem Dienstarbeiter zählen nicht. */
export function kontaktMerken(antwort, mono = monoJetzt()) {
  const kopf = antwort && antwort.ok && antwort.headers;
  if (!kopf || mono === null || kopf.get("x-centric-offline") === "ja") return;
  const t = Date.parse(kopf.get("date") || "");
  if (Number.isFinite(t)) anker = { am: new Date(t).toISOString(), mono };
}

/** Die Hinweise für ein Stempeln jetzt — oder null (Prüfung nicht gemeldet, noch kein Kontakt in dieser Sitzung). */
export function kontaktHinweise(mono = monoJetzt()) {
  if (stand !== true || !anker || mono === null) return null;
  const ms = Math.round(mono - anker.mono);
  return ms >= 0 ? { letzterKontaktAm: anker.am, monotonMs: ms } : null;
}
