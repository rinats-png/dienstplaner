/* ==========================================================================
   LEISTUNGSZEILEN DER TARIFE — nur bewerben, was nachgewiesen ist

   Koordinator 03.12.2026 (zu W8, docs/acc45/TARIFZUORDNUNG-VORSCHLAG.md Regel 6): Eine Leistung ist werbefähig, wenn
   sie in docs/kennzahlen/funktionen.json entwickelt = ja, live = ja und keinen Blocker hat. Sonst bleibt sie dem Tarif
   zugeordnet, wird aber als „in Vorbereitung“ gekennzeichnet — in der App, im Rechner und in der Ableitung für die
   Website (websitePreise).

   Die Werbefähigkeit steht hier als feste Tabelle (die Funktionsliste gehört nicht in das ausgelieferte Bündel);
   pruefungen/leistungen-werbung.test.js gleicht sie mit funktionen.json ab. Wird ein Blocker dort aufgehoben, ist
   der Test rot, bis die Tabelle nachgezogen ist — eine Leistung wird also nie still beworben.
   ========================================================================== */

/** Leistungszeile → Funktionsnummer in docs/kennzahlen/funktionen.json. */
export const LEISTUNG_FUNKTION = Object.freeze({
  "Kalender-Feed und Weckzeiten": "P20",
  "Mobile Ansicht": "D11",
  /* Beschluss 11.12.2026 Nr. 55 (Preisversion 2026-12-11): Tarifzuordnung T6 ab Business, R7 und R8 in allen Tarifen. */
  "Betriebsmittelverwaltung": "T6",
  "Zeiterfassung (Ein- und Ausstempeln, Puffer, Offline-Erfassung, Standortprüfung)": "R7",
  "Stempelkorrekturen, Korrekturanträge und Zeitbestätigung": "R8",
});

/** Stand 03.12.2026: P20 Blocker WP-24b (Altfeeds), D11 Blocker WP-21 und externe Abnahmen E-2/E-3/E-5; T6 belegt;
 *  R7 Blocker externe Abnahmen E-4/E-6; R8 Blocker WP-14c, WP-07b REVIEW. Die Tarifzuordnung ist eine Tarifentscheidung,
 *  keine Freigabe: nicht werbefähige Zeilen tragen „– in Vorbereitung“. */
export const WERBEFAEHIG = Object.freeze({ P20: false, D11: false, T6: true, R7: false, R8: false });

export const IN_VORBEREITUNG = " – in Vorbereitung";

/** Ist die Zeile werbefähig? Zeilen ohne Funktionsnummer gelten als belegt (Tarifzuordnung W8). */
export const leistungWerbefaehig = (text, tabelle = WERBEFAEHIG) => {
  const nr = LEISTUNG_FUNKTION[text];
  return !nr || tabelle[nr] === true;
};

/** Anzeige einer Leistungszeile: nicht werbefähige mit „– in Vorbereitung“. Schon gekennzeichnete bleiben, wie sie sind. */
export const leistungsZeile = (text, tabelle = WERBEFAEHIG) =>
  typeof text === "string" && !text.endsWith(IN_VORBEREITUNG) && !leistungWerbefaehig(text, tabelle) ? text + IN_VORBEREITUNG : text;

/** Für die Website: Zeile mit Kennzeichen statt Textzusatz (die Gestaltung entscheidet W4). */
export const leistungFuerWebsite = (text, tabelle = WERBEFAEHIG) => {
  const roh = typeof text === "string" && text.endsWith(IN_VORBEREITUNG) ? text.slice(0, -IN_VORBEREITUNG.length) : text;
  return { text: roh, inVorbereitung: !leistungWerbefaehig(roh, tabelle) };
};

/* Enterprise-Zeile zu den Branchenpaketen (G9, Review F2): „inklusive“ nur, solange ein Paket buchbar ist.
   n = Zahl der Inklusivpakete der Preisversion (2026-12-03: eins; ältere Verträge: zwei). */
const ZAHLWORT = ["Kein", "Ein", "Zwei", "Drei", "Vier"];
export const paketZeilen = (n) => {
  const kopf = n === 1 ? "Ein Branchenpaket nach Wahl" : `${ZAHLWORT[n] || n} Branchenpakete nach Wahl`;
  return { enthalten: `${kopf} inklusive`, bald: `${kopf} inklusive – sobald buchbar` };
};

/* Leistungstexte (Betreiberwortlaut P-2/P-3, Tarifzuordnung W8, Koordinator 03.12.): Arbeitszeit- und
   Ruhezeitgrundprüfung und Auftragsverarbeitungsvertrag in jedem Tarif. Rohtexte — gekennzeichnet wird über leistungsZeile.
   Keine Zusagen vor der Markteinführung (Website-Regel CP-717-C2, W4): „Export in offenen Formaten“ statt „Datenmitnahme
   jederzeit“, „Supportleistungen nach Vereinbarung“ statt „Bevorzugter Rückruf“. */
const ROH = {
  basis: () => ["Dienstplanung mit Rotationsmodellen", "Anträge und Tauschbörse", "Arbeitszeit- und Ruhezeitgrundprüfung",
    "Kalender-Feed und Weckzeiten", "Mobile Ansicht", "Export in offenen Formaten", "Auftragsverarbeitungsvertrag nach Art. 28 DSGVO"],
  pro: () => ["Alles aus Basis", "Qualifikationen mit Ablauf", "Belastbarkeitsanalyse", "Lohnexport als CSV für die Lohnvorbereitung"],
  enterprise: (n, buchbar) => ["Alles aus Business", buchbar ? paketZeilen(n).enthalten : paketZeilen(n).bald,
    "Leistungsnachweis für Auftraggeber", "Supportleistungen nach Vereinbarung"],
  corporate: (n, buchbar) => ["Alles aus Enterprise", buchbar ? paketZeilen(n).enthalten : paketZeilen(n).bald,
    "Zentrale Mehrstandortverwaltung", "Konsolidierte Unternehmensauswertungen"],
};

/** Zeilen der Funktionen, deren Mindesttarif die Preisversion festlegt (preise.mjs `funktionen`), je Funktionsnummer. */
const FUNKTIONSZEILE = Object.freeze({
  T6: "Betriebsmittelverwaltung",
  R7: "Zeiterfassung (Ein- und Ausstempeln, Puffer, Offline-Erfassung, Standortprüfung)",
  R8: "Stempelkorrekturen, Korrekturanträge und Zeitbestätigung",
});

/** Leistungszeilen eines Tarifs, nicht werbefähige gekennzeichnet. @param {string} id @param {number} n Inklusivpakete
 *  @param {boolean} paketBuchbar mindestens ein Branchenpaket buchbar
 *  @param {Record<string, string>} [funktionen] Mindesttarif je Funktion der Preisversion (T6, R7, R8); ohne Angabe keine
 *  Funktionszeilen (Versionen vor 2026-12-11). Eine Funktion steht in dem Tarif, ab dem sie gilt; höhere Tarife erben sie
 *  über „Alles aus …“. */
export const tarifLeistungen = (id, n, paketBuchbar, tabelle = WERBEFAEHIG, funktionen = undefined) => {
  const roh = ROH[id] ? ROH[id](n, paketBuchbar) : [];
  const eigene = funktionen ? Object.entries(funktionen).filter(([, ab]) => ab === id).map(([nr]) => FUNKTIONSZEILE[nr]).filter(Boolean) : [];
  return [...roh, ...eigene].map((z) => leistungsZeile(z, tabelle));
};
