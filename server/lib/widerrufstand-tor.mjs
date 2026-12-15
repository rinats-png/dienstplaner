/* ==========================================================================
   TOR DES WIDERRUFSTANDS (Stabilisierung S1): Ließ sich der Widerrufstand beim Serverstart nicht anwenden, weiß der
   Prozess nicht, wer ruht oder ausgeschieden ist. Bis zum nächsten Start gilt dann kein alter Zugang (Konto,
   Zugangscode, Sitzung, Kalenderfeed; 503) — auch wenn das Buch inzwischen wieder lesbar ist, denn angewandt wird es
   nur beim Start. Ausgenommen ist der Betreiberzugang: Er hängt an keiner Person eines Betriebs.

   JE RAUM: Ist der gemeinsame Bestand (Buch, Raumliste) prüfbar und nur der Abgleich EINZELNER Räume nicht gelungen
   (unlesbar, Schreibfehler), sind nur diese zu — bis zum nächsten Start, auch wenn sie vorher wieder lesbar werden.
   Die Prüfstellen nennen den Raum; fehlt die Angabe, während ein Raum gesperrt ist, gilt die Antwort „zu“. Nichts wird
   widerrufen oder entfernt: Die Prüfung steht vor jedem Zweig, der das täte.

   RÜCKSPRUNG (P0, Betreiberentscheidung 3 vom 15.12.2026): Wird erkannt, dass ein Widerrufbuch einen ÄLTEREN Stand
   trägt als schon gesehen (oder ist nach einer Wiederherstellung nicht belegt, dass es der jüngste ist), ist der
   gemeinsame Vertrauenszustand nicht feststellbar: Das ganze Tor schließt, wie oben (Betreiber ausgenommen, nichts
   wird widerrufen). Anders als oben hebt ein Neustart diese Sperre NICHT auf: Sie steht zusätzlich im
   Zustandsverzeichnis (widerrufstand.mjs) und endet nur mit `ablage-sicherung.mjs widerrufstand-freigeben`.
   Wer alarmieren will, meldet sich mit widerrufstandBeiRuecksprung an.

   Nur server.mjs schließt und sperrt; Werkzeuge laufen in eigenen Prozessen.
   ========================================================================== */
let zu = false;
const gesperrt = new Set();
export const widerrufstandTorSchliessen = () => { zu = true; };
/** Das gemeinsame Tor. Wer einen Raum öffnet, fragt widerrufstandZuFuer. */
export const widerrufstandTorZu = () => zu;
/** @param {string[]} raeume */
export const widerrufstandRaeumeSperren = (raeume) => { for (const r of raeume) gesperrt.add(r); };
export const widerrufstandRaeumeZahl = () => gesperrt.size;
/** @param {unknown} raum */
export const widerrufstandZuFuer = (raum) =>
  zu || (gesperrt.size > 0 && (typeof raum !== "string" || !raum || gesperrt.has(raum)));

const START_GRUND = "Widerrufstand beim Start nicht angewandt";
export const RUECKSPRUNG_GRUND = "Rücksprung des Widerrufstands erkannt oder nicht ausgeschlossen (Sperre bleibt auch über "
  + "Neustarts, Freigabe nur mit ablage-sicherung.mjs widerrufstand-freigeben)";
/** Grund für Fehlermeldungen und /gesund. Live-Bindung: wechselt bei einem Rücksprung auf RUECKSPRUNG_GRUND. */
export let TOR_GRUND = START_GRUND;

/**
 * @typedef {{quelle: string, buecher: string[], fehlend: number, seit: string, referenz?: Record<string, any>}} Ruecksprung
 */
/** @type {Ruecksprung|null} */
let ruecksprung = null;
/** @type {Set<(r: Ruecksprung) => unknown>} */
const hoerer = new Set();

/**
 * Rücksprung melden: Tor global zu (bis zur Freigabe), Grund umstellen, Hörer benachrichtigen (Alarmierung, Festhalten
 * im Zustandsverzeichnis). Wiederholte Meldungen zählen die Bücher dazu, benachrichtigen aber nur bei Neuem.
 * @param {{quelle: string, buecher?: string[], fehlend?: number, referenz?: Record<string, any>}} befund
 * @returns {boolean} true, wenn diese Meldung neu war
 */
export function widerrufstandRuecksprungSperren(befund) {
  zu = true;
  TOR_GRUND = RUECKSPRUNG_GRUND;
  const buecher = [...new Set((befund.buecher || []).map(String))];
  const fehlend = Number.isInteger(befund.fehlend) && /** @type {number} */ (befund.fehlend) > 0 ? /** @type {number} */ (befund.fehlend) : 0;
  const neu = !ruecksprung || buecher.some((b) => !ruecksprung?.buecher.includes(b)) || fehlend > ruecksprung.fehlend;
  if (!neu) return false;
  ruecksprung = { quelle: String(befund.quelle || "unbekannt").slice(0, 40), seit: ruecksprung?.seit || new Date().toISOString(),
    buecher: [...new Set([...(ruecksprung?.buecher || []), ...buecher])], fehlend: Math.max(fehlend, ruecksprung?.fehlend || 0),
    ...(befund.referenz ? { referenz: befund.referenz } : {}) };
  for (const h of hoerer) {
    try { Promise.resolve(h(ruecksprung)).catch(() => {}); } catch { /* ein Hörer hält die Sperre nicht auf */ }
  }
  return true;
}
/** Der gemeldete Rücksprung (null: keiner). Ohne Referenzbücher. */
export const widerrufstandRuecksprung = () => (ruecksprung ? { quelle: ruecksprung.quelle, seit: ruecksprung.seit,
  buecher: [...ruecksprung.buecher], fehlend: ruecksprung.fehlend } : null);
/**
 * Hörer für einen Rücksprung anmelden (Alarmierung). Bekommt nur Quelle, Bücher (Dateinamen), Anzahl, Zeitpunkt und
 * die Referenzbücher (nur für das Festhalten; nie nach außen geben).
 * @param {(r: Ruecksprung) => unknown} fn @returns {() => void} abmelden
 */
export function widerrufstandBeiRuecksprung(fn) { hoerer.add(fn); return () => { hoerer.delete(fn); }; }

/** Nur Prüfungen (NODE_ENV=test): Tor, Raumsperren und Rücksprung zurücksetzen. */
export function widerrufstandTorZuruecksetzen() {
  if (process.env.NODE_ENV !== "test") return;
  zu = false; gesperrt.clear(); ruecksprung = null; hoerer.clear(); TOR_GRUND = START_GRUND;
}
