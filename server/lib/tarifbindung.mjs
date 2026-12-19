/* ==========================================================================
   TARIFBINDUNG DES BETRIEBS (W206, A-7 R-6) — nur Datenfeld mit Beleg, OHNE Wirkung

   `einstellungen.tarifbindung` hält fest, ob der Betrieb tarifgebunden ist, und wenn ja, womit das belegt ist:
     { gebunden: false }
     { gebunden: true, art: "verbandstarif" | "haustarif", bezeichnung, fundstelle, gueltigVon, gueltigBis? }
   Ohne Beleg (Bezeichnung, Fundstelle, gültig ab) keine Angabe „gebunden“. Kein Eintrag: unbekannt (Vorgabe).

   KEINE Wirkung: Keine Prüfung, keine Grenze und keine Übernahme nach § 7 Abs. 3 ArbZG liest das Feld. Sperre und
   Übernahme bleiben die offene Frage R-6 (docs/acc45/A7-R-FAELLE.md). Der Schreibweg (PUT /api/bestand, Voll- und
   Teilweg) weist nur eine NEUE oder GEÄNDERTE ungültige Angabe ab; ein unveränderter gespeicherter Stand blockiert nie.
   Rein: keine Ablage, keine Uhr.
   ========================================================================== */
export const TARIFBINDUNG_UNGUELTIG_CODE = "TARIFBINDUNG_UNGUELTIG";
export const TARIFBINDUNG_ARTEN = Object.freeze({ verbandstarif: "Verbandstarif", haustarif: "Haustarif" });
export const TARIFBINDUNG_TEXT_MAX = 200;
const FELDER_GEBUNDEN = ["gebunden", "art", "bezeichnung", "fundstelle", "gueltigVon", "gueltigBis"];
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const tagOk = (t) => typeof t === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t)
  && !Number.isNaN(Date.parse(`${t}T00:00:00Z`)) && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;

/** Prüft eine Angabe zur Tarifbindung. Liefert den Grund, sonst null. @param {unknown} t */
export function tarifbindungFehler(t) {
  if (!objekt(t)) return "Tarifbindung: Angabe fehlt oder ist kein Objekt.";
  const o = /** @type {Record<string, any>} */ (t);
  if (typeof o.gebunden !== "boolean") return "Tarifbindung: „gebunden“ ist ja oder nein.";
  const fremd = Object.keys(o).find((k) => !(o.gebunden ? FELDER_GEBUNDEN : ["gebunden"]).includes(k));
  if (fremd) return `Tarifbindung: Feld „${String(fremd).slice(0, 40)}“ ist ${o.gebunden ? "unbekannt" : "ohne Bindung nicht vorgesehen"}.`;
  if (!o.gebunden) return null;
  if (!hat(TARIFBINDUNG_ARTEN, o.art)) return "Tarifbindung: Art fehlt — Verbandstarif oder Haustarif.";
  for (const [k, name] of [["bezeichnung", "Bezeichnung"], ["fundstelle", "Fundstelle (Beleg)"]]) {
    if (typeof o[k] !== "string" || o[k].trim().length < 3) return `Tarifbindung: ${name} fehlt (mindestens 3 Zeichen).`;
    if (o[k].length > TARIFBINDUNG_TEXT_MAX) return `Tarifbindung: ${name} höchstens ${TARIFBINDUNG_TEXT_MAX} Zeichen.`;
  }
  if (!tagOk(o.gueltigVon)) return "Tarifbindung: „Gültig ab“ fehlt oder ist kein gültiger Tag (JJJJ-MM-TT).";
  if (!(o.gueltigBis === undefined || o.gueltigBis === null || o.gueltigBis === "")) {
    if (!tagOk(o.gueltigBis)) return "Tarifbindung: „Gültig bis“ ist kein gültiger Tag (JJJJ-MM-TT).";
    if (o.gueltigBis < o.gueltigVon) return "Tarifbindung: „Gültig bis“ liegt vor „Gültig ab“.";
  }
  return null;
}

/** Der erste Betrieb mit NEUER oder GEÄNDERTER ungültiger Angabe; unverändert blockiert nie. Entfernen ist erlaubt.
 *  @param {any} altBestand @param {any} neuBestand @returns {{grund: string, feld: string}|null} */
export function bestandTarifbindungFehler(altBestand, neuBestand) {
  const alt = new Map((altBestand && Array.isArray(altBestand.mandanten) ? altBestand.mandanten : [])
    .filter(objekt).map((m) => [String(m.id), m]));
  const neu = neuBestand && Array.isArray(neuBestand.mandanten) ? neuBestand.mandanten : [];
  for (let i = 0; i < neu.length; i++) {
    const m = neu[i];
    if (!objekt(m) || !objekt(m.einstellungen) || !hat(m.einstellungen, "tarifbindung")) continue;
    const t = m.einstellungen.tarifbindung;
    const v = alt.get(String(m.id));
    const tV = v && objekt(v.einstellungen) ? v.einstellungen.tarifbindung : undefined;
    if (v && JSON.stringify(t) === JSON.stringify(tV)) continue;
    const f = tarifbindungFehler(t);
    if (f) return { grund: f, feld: `mandanten[${i}].einstellungen.tarifbindung` };
  }
  return null;
}
