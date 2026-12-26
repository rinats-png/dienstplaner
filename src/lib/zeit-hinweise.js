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

/* ZEIT-D, E5: Informationstext für Beschäftigte, sichtbar beim Stempeln, sobald der Server die Prüfung meldet. */
export const PLAUS_INFO_TITEL = "Uhrprüfung beim Stempeln";
export const PLAUS_INFO_TEXT = Object.freeze([
  "CENTRIC prüft technisch, ob die Uhr deines Geräts zur Serveruhr passt. Der Zweck ist nur die Richtigkeit der Zeit.",
  "Gespeichert wird am Stempel die Uhrzeit deines Geräts. Fällt etwas auf, kommen Grund und Abweichung dazu; die Leitung sieht sie und bestätigt die Zeit, wenn nötig.",
  "Der letzte Kontakt zum Server und die Dauer seitdem werden nur geprüft, nicht am Stempel gespeichert.",
  "Keine Bewertung von Verhalten oder Leistung, keine Auswertung, wie oft es bei jemandem vorkommt. Aufbewahrt wird so lange wie der Stempel.",
]);

/* ZEIT-D, Anzeige für die Leitung (ZEIT-BETRIEBSTAG-VERTRAG.md 7.2, 7.6): Grund und gemessene Abweichung aus dem
   Original des Stempels. Je Stempel, nie je Person gezählt oder ausgewertet (E5). */
export const PLAUS_GRUND_TEXT = Object.freeze({
  UNLESBAR: "Uhrzeit des Geräts nicht lesbar",
  ZUKUNFT: "Zeit des Geräts liegt nach dem Eingang beim Server",
  VERSATZ: "Uhr des Geräts wich beim Senden von der Serveruhr ab",
  SEHR_ALT: "lange nach der Erfassung eingegangen",
  SPAET: "ohne Netz erfasst und später eingegangen",
  VOR_KONTAKT: "Zeit liegt vor dem letzten Serverkontakt des Geräts",
  UHRSPRUNG: "Uhr des Geräts passt nicht zur Dauer seit dem letzten Serverkontakt",
  REIHENFOLGE: "Zeit liegt vor dem vorherigen Stempel",
});

/** Betrag der gemessenen Abweichung als Text; "" ohne Messwert. */
export function abweichungText(deltaMs) {
  if (typeof deltaMs !== "number" || !Number.isFinite(deltaMs)) return "";
  const s = Math.round(Math.abs(deltaMs) / 1000);
  if (s < 60) return `${s} s`;
  const min = Math.round(s / 60);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")} h`;
}

/** Die Zeilen eines Stempels (beide Paare eines geteilten Dienstes): [{ phase, text }]. Unbekannte Gründe werden nicht gezeigt. */
export function plausZeilen(e) {
  const a2 = e && e.abschnitt2;
  return [["Beginn", e && e.zeitStart], ["Ende", e && e.zeitEnde],
    ["Beginn (2. Abschnitt)", a2 && a2.zeitStart], ["Ende (2. Abschnitt)", a2 && a2.zeitEnde]].flatMap(([phase, z]) => {
    const p = z && z.plaus;
    const gruende = p && Array.isArray(p.gruende) ? p.gruende : [];
    /* deltaMs gehört zum ersten Grund (Vertrag 7.2). */
    const teile = gruende.map((g, i) => {
      if (!Object.hasOwn(PLAUS_GRUND_TEXT, g)) return "";
      const d = i === 0 ? abweichungText(p.deltaMs) : "";
      return `${PLAUS_GRUND_TEXT[g]} (${g}${d ? `, Abweichung ${d}` : ""})`;
    }).filter(Boolean);
    return teile.length ? [{ phase, text: teile.join("; ") }] : [];
  });
}
