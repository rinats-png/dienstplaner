/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { zahl } from "./format.js";

/* ------------------------------- Rollenwerk ------------------------------- */
export const ROLLEN = [
  { id: "betreiber", label: "Betreiber", kurz: "BE", farbe: "#1B1E23", berechnet: false, extern: true,
    text: "Verwaltet Mandanten, Tarife und Rechnungen. Sieht ausschließlich Zahlen, niemals Namen." },
  { id: "leitung", label: "Organisationsleitung", kurz: "OL", farbe: "#2B3440", berechnet: true,
    text: "Richtet Betrieb, Einheiten, Dienstarten und Zugänge ein. Sieht alles im eigenen Betrieb." },
  { id: "planer", label: "Planer", kurz: "PL", farbe: "#35506B", berechnet: true,
    text: "Plant, ändert Schichtfolgen und Dienstarten, genehmigt Anträge." },
  { id: "subplaner", label: "Sub-Planer", kurz: "SP", farbe: "#4C4668", berechnet: true,
    text: "Ändert Einsätze nur in der eigenen Einheit und genehmigt dort Anträge." },
  { id: "mitarbeiter", label: "Mitarbeiter", kurz: "MA", farbe: "#3C5A48", berechnet: true,
    text: "Sieht den eigenen Plan, stellt Urlaubsanträge und Tauschanfragen." },
  { id: "betriebsrat", label: "Betriebsrat", kurz: "BR", farbe: "#6B4E23", berechnet: false,
    text: "Rein lesender Prüfzugang auf Pläne und Protokoll. Kostenfrei." },
];
export const rolle = (id) => ROLLEN.find((r) => r.id === id) || ROLLEN[4];

/** Browser-sichere Spiegelung von ZWEIFAKTOR_ROLLEN (server/lib/betreiber-zweifaktor.mjs). */
export const ZWEIFAKTOR_ROLLEN = Object.freeze(["leitung", "planer", "subplaner", "kunde"]);
/** @param {unknown} rollenId */
export const zweifaktorRolle = (rollenId) => typeof rollenId === "string" && ZWEIFAKTOR_ROLLEN.includes(rollenId);

/**
 * Mehrzahl der Einheitsbezeichnung.
 *
 * Vorher stand an elf Stellen `${mehrzahl(m.einheitLabel)}`. Für „Schichtgruppe"
 * ergibt das „Schichtgruppen" und stimmt — für „Wohnbereich" kommt
 * „Wohnbereichn" heraus, und für „Station" „Stationn". Die deutsche
 * Mehrzahl hängt am Wortende, nicht an einem angehängten n.
 */
/**
 * Ein- oder Mehrzahl, je nach Anzahl. Seit die Ansichten nach Standort
 * gefiltert werden, steht häufig eine Eins davor — und „1 Wohnbereiche"
 * liest sich wie ein Fehler, weil es einer ist.
 */
export const anzahlWort = (n, wort) => `${zahl(n)} ${n === 1 ? wort : mehrzahl(wort)}`;

export function mehrzahl(wort) {
  const w = String(wort || "").trim();
  if (!w) return "";
  if (/e$/.test(w)) return `${w}n`;        // Schichtgruppe → Schichtgruppen
  if (/(ich|eich|bereich)$/.test(w)) return `${w}e`;  // Wohnbereich → Wohnbereiche
  if (/(ion|tion)$/.test(w)) return `${w}en`;         // Station → Stationen
  if (/(er|el|en)$/.test(w)) return w;     // Revier → Revier (unverändert häufig)
  if (/team$/i.test(w)) return `${w}s`;      // Team → Teams
  if (/einheit$/i.test(w)) return `${w}en`;  // Einheit → Einheiten
  return `${w}e`;                          // Trupp → Truppe … zumindest lesbar
}

/* Für den Namen der ersten Person eines frisch angelegten Betriebs. Kein
   erfundener Name — eine Funktionsbezeichnung, die man überschreibt. */
export const ROLLENBEZEICHNUNG = {
  leitung: "Organisationsleitung", planer: "Planung",
  subplaner: "Schichtverantwortung", mitarbeiter: "Beschäftigte",
  betriebsrat: "Betriebsrat",
};

/* Die Vorgabenamen, wie sie in der Rollenliste stehen — Grundlage für die
   eigenen Bezeichnungen eines Betriebs. */
export const ROLLEN_VORGABE = Object.fromEntries(ROLLEN.filter((r) => !r.extern)
  .map((r) => [r.id, r.label]));

/**
 * Wie heißt diese Rolle in diesem Betrieb?
 *
 * „Sub-Planer" heißt in der Klinik Stationsleitung, im Wachdienst
 * Objektleiter, in der Pflege Wohnbereichsleitung. Die Rolle bleibt
 * dieselbe, ihr Name nicht — und ein Haus, das seine eigenen Begriffe
 * nicht wiederfindet, misstraut der Rechteverteilung, die daran hängt.
 *
 * Umbenannt wird ausschließlich die Anzeige. Die Kennung `subplaner` und
 * alles, was daran hängt — Rechtematrix, Vergaberang, Preisberechnung —
 * rührt sich nicht.
 */
export function rollenName(m, id) {
  const eigen = ((m && m.rollennamen) || {})[id];
  const s = String(eigen || "").trim();
  return s || (id === "betriebsrat" && vertretungsBezeichnung(m)) || ROLLEN_VORGABE[id] || rolle(id).label;
}

/* W203 (Entscheidung 03.12.2026 A-6: „Betriebsrat, Personalrat und MAV unterscheiden“): Die Art der Vertretung steht im
   Mitbestimmungsnachweis des Betriebs (server/lib/entwurfsmodell-aktivierung.mjs, VERTRETUNGEN). Ohne eigenen Namen heißt
   die lesende Vertretungsrolle danach — nur die Anzeige; Kennung „betriebsrat“, Rechte und Preis bleiben. */
const VERTRETUNG_BEZEICHNUNG = Object.freeze({ betriebsrat: "Betriebsrat", personalrat: "Personalrat", mav: "Mitarbeitervertretung" });
/* W214 (N-09): Wo keine Art der Vertretung feststeht (Schalter CENTRIC_VERTRETUNG_ART an, Kennzeichen sichtVertretungArt), heißt sie neutral. */
export const VERTRETUNG_NEUTRAL = "Arbeitnehmer-/Mitarbeitervertretung";
/* W203 (Koordinator 05.12.): Feste Texte, in denen „Betriebsrat“ nur der Rollenname ist, folgen rollenName — ersetzt werden
   allein die Rollenformen (Klammer, Genitiv, mit Artikel); Sätze über alle drei Arten („einen Betriebsrat, Personalrat …“)
   bleiben unberührt. Ein eigener Name des Betriebs steht als „Vertretung „Name““, weil sein Geschlecht unbekannt ist. */
const FORMEN = Object.freeze({
  Betriebsrat: { gen: "des Betriebsrats", nom: "der Betriebsrat" },
  Personalrat: { gen: "des Personalrats", nom: "der Personalrat" },
  Mitarbeitervertretung: { gen: "der Mitarbeitervertretung", nom: "die Mitarbeitervertretung" },
  [VERTRETUNG_NEUTRAL]: { gen: `der ${VERTRETUNG_NEUTRAL}`, nom: `die ${VERTRETUNG_NEUTRAL}` },
});
/** Text mit dem Rollennamen der Vertretung dieses Betriebs. @param {string} text @param {any} m @returns {string} */
export function vertretungText(text, m) {
  const name = rollenName(m, "betriebsrat");
  if (typeof text !== "string" || name === "Betriebsrat") return text;
  const f = Object.hasOwn(FORMEN, name) ? FORMEN[name] : { gen: `der Vertretung „${name}“`, nom: `die Vertretung „${name}“` };
  const gross = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  /* Ersetzungsfunktionen, keine Ersetzungstexte: ein eigener Name mit $&, $' oder $$ bleibt wörtlich (Opus W203). */
  return text.replaceAll("(Betriebsrat)", () => `(${name})`).replaceAll("des Betriebsrats", () => f.gen)
    .replaceAll("Der Betriebsrat", () => gross(f.nom)).replaceAll("der Betriebsrat", () => f.nom);
}
/** Bezeichnung der erfassten Vertretung des Betriebs, sonst null (kein Nachweis, „keine“, unbekannt). */
export function vertretungsBezeichnung(m) {
  /* W214: Mit Kennzeichen (Schalter an) geht die Einstellung „Art der Vertretung“ vor, dann der Nachweis, sonst neutral. Ohne Kennzeichen
     (Schalter aus) bleibt alles wie vor W214 — auch eine gespeicherte Einstellung wirkt dann nicht. */
  if (m && m.sichtVertretungArt === true) {
    const art = m.einstellungen && typeof m.einstellungen === "object" && m.einstellungen.vertretungArt && typeof m.einstellungen.vertretungArt === "object"
      ? m.einstellungen.vertretungArt.art : null;
    if (typeof art === "string" && Object.hasOwn(VERTRETUNG_BEZEICHNUNG, art)) return VERTRETUNG_BEZEICHNUNG[art];
    return nachweisBezeichnung(m) || VERTRETUNG_NEUTRAL;
  }
  return nachweisBezeichnung(m);
}
function nachweisBezeichnung(m) {
  const e = m && m.einstellungen && typeof m.einstellungen === "object" ? m.einstellungen.mitbestimmungsnachweis : null;
  const v = e && typeof e === "object" ? e.vertretung : null;
  return typeof v === "string" && Object.hasOwn(VERTRETUNG_BEZEICHNUNG, v) ? VERTRETUNG_BEZEICHNUNG[v] : null;
}

export const RECHTE_GRUPPEN = [
  ["Planung", [["plan.view.own","Eigenen Plan sehen"],["plan.view.unit","Plan der eigenen Einheit sehen"],
    ["plan.view.all","Pläne aller Einheiten sehen"],["plan.edit.unit","Einsätze der eigenen Einheit ändern"],
    ["plan.edit.all","Einsätze aller Einheiten ändern"],["pattern.edit","Schichtfolge bearbeiten"],
    ["shift.edit","Dienstarten anlegen und ändern"],["plan.publish","Dienstplan verbindlich freigeben"]]],
  ["Anträge", [["req.create","Anträge und Tauschanfragen stellen"],["req.approve.unit","Anträge der eigenen Einheit entscheiden"],
    ["req.approve.all","Anträge aller Einheiten entscheiden"]]],
  ["Personal", [["staff.view","Personalliste sehen"],["staff.edit","Personal anlegen und bearbeiten"],
    ["account.view.own","Eigene Konten sehen"],["account.view.all","Konten aller Personen sehen"]]],
  ["Betrieb", [["org.edit","Einheiten und Betriebsdaten verwalten"],["roles.assign","Zugänge und Rollen vergeben"],
    ["billing.view","Kosten des Betriebs sehen"],["audit.view","Protokoll einsehen"],["export.data","Daten exportieren"]]],
];
export const ALLE_RECHTE = RECHTE_GRUPPEN.flatMap(([, i]) => i.map((x) => x[0]));
/* RB-1 (Betreiberentscheidung 2026-11-11): Rechte, die die betriebseigene Tabelle (m.matrix) weder
   geben noch nehmen kann. Für sie zählt allein MATRIX_STD — wie auf dem Server, der m.matrix nie liest.
   Sonst bliebe „Plan freigeben" in jedem Betrieb mit gespeicherter Tabelle unsichtbar, und eine
   angekreuzte Zelle böte es Rollen an, denen der Server es verweigert. */
export const FESTE_RECHTE = Object.freeze(["plan.publish"]);
/* W13B: Rechte, die eine gespeicherte Betriebsmatrix (m.matrix) niemals an Rollen ohne Standardrecht
   eskalieren darf. Entzug für die Leitung bleibt in der Anzeige möglich (p0b-dienstmodelle.test.js),
   FESTE_RECHTE bleibt exakt ["plan.publish"] (rb1-plan-publish.test.js). */
export const NICHT_ESKALIERBARE_RECHTE = Object.freeze(["org.edit", "roles.assign", "billing.view"]);
/* Die Matrix darf nur Rechte umschalten, die beim nächsten Lesen auch wirken.
   Ein gespeicherter Entzug bei der Leitung bleibt unverändert sichtbar. */
export function matrixRechtFest(rolleId, recht) {
  return rolleId === "leitung" || !Object.hasOwn(MATRIX_STD, rolleId) || !ALLE_RECHTE.includes(recht)
    || FESTE_RECHTE.includes(recht)
    || (NICHT_ESKALIERBARE_RECHTE.includes(recht) && !MATRIX_STD[rolleId].includes(recht));
}
/** Die Rechte einer Rolle, wie sie wirken: betriebseigene Tabelle ohne Eskalation, feste Rechte aus MATRIX_STD (RB-1). */
export function rechteDerRolle(matrix, rolleId) {
  const std = MATRIX_STD[rolleId] || [];
  const eigen = ((matrix || MATRIX_STD)[rolleId] || [])
    .filter((r) => !FESTE_RECHTE.includes(r))
    .filter((r) => !NICHT_ESKALIERBARE_RECHTE.includes(r) || std.includes(r));
  return [...eigen, ...std.filter((r) => FESTE_RECHTE.includes(r))];
}
export const MATRIX_STD = {
  leitung: [...ALLE_RECHTE],
  planer: ALLE_RECHTE.filter((r) => !["org.edit", "roles.assign", "billing.view"].includes(r)),
  subplaner: ["plan.view.own","plan.view.unit","plan.edit.unit","req.create","req.approve.unit","staff.view","account.view.own","account.view.all"],
  mitarbeiter: ["plan.view.own","plan.view.unit","req.create","account.view.own"],
  betriebsrat: ["plan.view.own","plan.view.unit","plan.view.all","staff.view","audit.view","export.data"],
};
