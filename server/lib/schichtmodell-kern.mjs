/* ==========================================================================
   IMP-6 — KERN DER SCHICHTMODELLE JE PERSON (rein, ohne jeden Import)

   Welches Schichtmodell gilt für eine Person an einem Tag, und welcher
   Zyklustag ist es? Ausgelagert aus schichtzuordnung.mjs (dort weiter
   re-exportiert, Schnittstelle unverändert), damit die Planrechnung
   (fachpruefung.mjs, Planwirkung hinter CENTRIC_SCHICHTMODELL_WIRKUNG)
   ihn lesen kann, ohne über schichtzuordnung.mjs → monatsabschluss.mjs →
   isteinfrieren.mjs einen Importkreis zu bilden. Diese Datei importiert
   nichts; auf oberster Ebene steht nur der leere Zwischenspeicher des
   Modellverzeichnisses (WeakMap), kein Aufruf mit Wirkung.

   Datenmodell und Regeln: docs/acc45/IMP-6-MEHRFACHMODELLE.md.
   ========================================================================== */

/** Kennung des bisherigen Betriebsmodells (m.zyklus); reserviert, nie Kennung eines eigenen Modells. */
export const BETRIEB_MODELL = "betrieb";
export const ZUORDNUNG_FELD = "schichtmodellZuordnungen";
export const MODELLE_FELD = "schichtmodelle";
/** Felder, die bei eingeschalteter Planwirkung die Planrechnung bestimmen (Auslöser der Schutzrechnung). */
export const WIRKUNG_FELDER = Object.freeze({ betrieb: Object.freeze([MODELLE_FELD, "schichtmodellFassungen"]), person: Object.freeze([ZUORDNUNG_FELD]) });

const TAG = /^(\d{4})-(\d{2})-(\d{2})$/;
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Ein wirkliches Kalenderdatum JJJJ-MM-TT? */
export function gueltigesDatum(s) {
  const t = typeof s === "string" ? TAG.exec(s) : null;
  if (!t) return false;
  const d = new Date(Date.UTC(Number(t[1]), Number(t[2]) - 1, Number(t[3])));
  return d.toISOString().slice(0, 10) === s;
}
const tagMs = (s) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
/** Tage zwischen zwei Daten, ohne Zeitzone (Zeitumstellung spielt für Kalendertage keine Rolle). */
export const zwischen = (a, b) => Math.round((tagMs(b) - tagMs(a)) / 86400000);
/** Datum + n Tage, ohne Zeitzone. */
export const plusTage = (s, n) => new Date(tagMs(s) + n * 86400000).toISOString().slice(0, 10);
const mod = (a, n) => ((a % n) + n) % n;

/** Die Modelle des Betriebs als Verzeichnis (nur wohlgeformte Einträge). Jeder Aufruf liefert eine neue Karte. */
export function modellVerzeichnis(m) {
  const aus = new Map();
  for (const x of (m && Array.isArray(m[MODELLE_FELD]) ? m[MODELLE_FELD] : []))
    if (istObjekt(x) && typeof x.id === "string" && x.id !== BETRIEB_MODELL && Array.isArray(x.tage) && x.tage.length) aus.set(x.id, x);
  return aus;
}

/* Zwischenspeicher (Review #429 Hinweis 2): Die Planrechnung fragt das Verzeichnis je Person und Tag bis zu dreimal ab.
   Gemerkt wird je Liste der Modelle (WeakMap, kein Halten fremder Bestände) mit einem Abbild jedes Eintrags (Objekt,
   Kennung, Folge, Länge der Folge). Jede Änderung — neue Liste, Eintrag ersetzt, Kennung, Folge oder Länge an Ort und
   Stelle geändert — ergibt ein neues Verzeichnis; der Inhalt einer unveränderten Folge wird nicht kopiert, die Karte
   zeigt auf die Einträge selbst. Nur für Leser dieses Moduls und der Planrechnung; die Karte nie verändern. */
const GEMERKT = new WeakMap();
const abbildGleich = (abbild, liste) => abbild.length === liste.length * 4
  && liste.every((x, i) => abbild[4 * i] === x && (!istObjekt(x)
    || (abbild[4 * i + 1] === x.id && abbild[4 * i + 2] === x.tage && abbild[4 * i + 3] === (Array.isArray(x.tage) ? x.tage.length : -1))));
/** Das Verzeichnis wie modellVerzeichnis, gemerkt je Liste der Modelle. Die gelieferte Karte nicht verändern. */
export function modellVerzeichnisGemerkt(m) {
  const liste = m && Array.isArray(m[MODELLE_FELD]) ? m[MODELLE_FELD] : null;
  if (!liste) return modellVerzeichnis(m);
  const z = GEMERKT.get(liste);
  if (z && abbildGleich(z.abbild, liste)) return z.karte;
  const karte = modellVerzeichnis(m);
  const abbild = [];
  for (const x of liste) abbild.push(x, istObjekt(x) ? x.id : undefined, istObjekt(x) ? x.tage : undefined,
    istObjekt(x) && Array.isArray(x.tage) ? x.tage.length : -1);
  GEMERKT.set(liste, { abbild, karte });
  return karte;
}

/** Die implizite Zuordnung des Altbestands: das Betriebsmodell, unbefristet. */
export const IMPLIZIT = Object.freeze({ id: null, modellId: BETRIEB_MODELL, gueltigAb: null, gueltigBis: null });

/** Die Zuordnungen einer Person — ohne Feld oder mit leerer Liste die implizite. */
export function zuordnungenVon(p) {
  const l = p && Array.isArray(p[ZUORDNUNG_FELD]) ? p[ZUORDNUNG_FELD] : null;
  return l && l.length ? l : [IMPLIZIT];
}

const deckt = (z, d) => (z.gueltigAb === null || z.gueltigAb === undefined || z.gueltigAb <= d)
  && (z.gueltigBis === null || z.gueltigBis === undefined || d <= z.gueltigBis);

/**
 * Das an einem Tag anzuwendende Schichtmodell einer Person. Genau ein Ergebnis:
 * - { art: "modell", modellId, zuordnungId, versatz, anker, quelle: "zuordnung" | "betrieb" }
 * - { art: "keine" }                       — kein Modell gilt an diesem Tag; zulässiger Zustand (Betreiberentscheidung
 *                                            2026-11-14 Frage 5), nie still das Betriebsmodell oder ein Nachbarmodell
 * - { art: "mehrdeutig", zuordnungIds }    — mehrere gelten (Klärung nötig, nie still entschieden)
 * - { art: "ungueltig", grund }            — Datum oder gespeicherte Zuordnung fehlerhaft (Klärung nötig)
 * @param {any} m Betrieb
 * @param {any} p Person
 * @param {string} datum JJJJ-MM-TT
 * @returns {{ art: string } & Record<string, any>}
 */
export function anzuwendendesModell(m, p, datum) {
  if (!gueltigesDatum(datum)) return { art: "ungueltig", grund: "datum" };
  const treffer = [];
  for (const z of zuordnungenVon(p)) {
    if (!istObjekt(z)) return { art: "ungueltig", grund: "zuordnung" };
    for (const f of ["gueltigAb", "gueltigBis"])
      if (z[f] !== null && z[f] !== undefined && !gueltigesDatum(z[f])) return { art: "ungueltig", grund: "zuordnung" };
    if (deckt(z, datum)) treffer.push(z);
  }
  if (!treffer.length) return { art: "keine" };
  if (treffer.length > 1) return { art: "mehrdeutig", zuordnungIds: treffer.map((z) => (z.id === undefined ? null : z.id)) };
  const z = treffer[0];
  if (z.modellId === BETRIEB_MODELL)
    return { art: "modell", modellId: BETRIEB_MODELL, zuordnungId: z.id ?? null, versatz: null, anker: null, quelle: "betrieb" };
  const modell = modellVerzeichnisGemerkt(m).get(z.modellId);
  if (!modell) return { art: "ungueltig", grund: "modell-unbekannt" };
  if (!z.gueltigAb) return { art: "ungueltig", grund: "anker" };
  /* Versatz: fehlt er (oder ist leer), gilt Zyklustag 1 wie im Datenmodell. Ein gespeicherter Wert außerhalb 0 … n−1 oder
     keine ganze Zahl ist ungültig — nie still 0 oder Modulo. Entsteht über eine alte Sicherung (P2-4 Punkt 8); das
     Verkürzen eines Modells unter einen gespeicherten Versatz weist der Server ab (MODELL_VERKUERZT_VERSATZ). */
  const v = z.versatz;
  if (v !== undefined && v !== null && !(Number.isInteger(v) && v >= 0 && v < modell.tage.length)) return { art: "ungueltig", grund: "versatz" };
  return { art: "modell", modellId: z.modellId, zuordnungId: z.id ?? null, versatz: Number.isInteger(v) ? v : 0,
    anker: z.gueltigAb, quelle: "zuordnung" };
}

/**
 * Lage im eigenen Modell an einem Tag (nur für r.quelle === "zuordnung"): fortlaufende Nummer des Zyklustags seit dem
 * Beginn der Zuordnung (mit Versatz), Index im Zyklus, Zyklustage. Kalendertage, unabhängig von der Zeitumstellung.
 * @param {any} m Betrieb
 * @param {{ modellId: string, anker: string, versatz: number }} r Ergebnis von anzuwendendesModell
 * @param {string} datum JJJJ-MM-TT
 * @returns {{ nummer: number, index: number, tage: string[], ungueltig?: boolean, fassungAb?: string }} (W83: Tage der geltenden Fassung)
 */
export function modellLage(m, r, datum) {
  const f = modellTageAm(m, r.modellId, datum);
  const tage = f.tage || /** @type {any} */ (modellVerzeichnisGemerkt(m).get(r.modellId)).tage;
  const nummer = zwischen(r.anker, datum) + r.versatz;
  return { nummer, index: mod(nummer, tage.length), tage, ...(f.ungueltig ? { ungueltig: true } : {}), ...(f.gueltigAb ? { fassungAb: f.gueltigAb } : {}) };
}

/* --------------------------------------------------------------------------
   W83 P6 (4): VERSIONIERTE FASSUNGEN MIT GÜLTIGKEITSBEGINN
   m.schichtmodellFassungen = { [modellId]: [{ gueltigAb: "JJJJ-MM-01", tage, geaendertAm, geaendertVon, version }] }
   Auf Betriebsebene, nicht am Modell: der Live-Stand 5a1dca7b weist ein unbekanntes Feld am Modell ab, ein unbekanntes
   Betriebsfeld behält er unverändert (pruefungen/w83-p6-fassungen-alt.test.js). Die Folge `tage` am Modell bleibt die
   Grundfassung (seit jeher); an einem Tag gilt die letzte Fassung mit gueltigAb ≤ Tag. Eine Fassung ändert die Dienste je
   Zyklustag, nicht die Zykluslänge (Anker und Versatz der Zuordnungen bleiben gültig). Gelesen wird fail-closed: eine
   Fassung, die nicht (mehr) passt — andere Länge als die Grundfassung (etwa nach einer Änderung im Live-Stand) oder eine
   Dienstart, die es nicht mehr gibt —, macht ihre Tage „ungültig“ (Klärung), nie still die Grundfassung. Einträge ohne
   gültigen Monatsersten lassen sich keinem Tag zuordnen und zählen nicht. Ohne Feld: nur die Grundfassung (Altbestand).
   -------------------------------------------------------------------------- */
export const FASSUNGEN_FELD = "schichtmodellFassungen";
export const MONATSERSTER = /^\d{4}-(0[1-9]|1[0-2])-01$/;
const BEKANNT = new WeakMap();
const dienstartenSet = (m) => {
  const da = m && Array.isArray(m.dienstarten) ? m.dienstarten : null;
  if (!da) return new Set();
  let s = BEKANNT.get(da);
  if (!s) { s = new Set(da.filter(istObjekt).map((d) => String(d.id))); BEKANNT.set(da, s); }
  return s;
};
/** Die gespeicherten Fassungen eines Modells mit datierbarem Beginn, aufsteigend (roh; Gültigkeit prüft modellTageAm). */
export function fassungenVon(m, modellId) {
  const alle = m && istObjekt(m[FASSUNGEN_FELD]) && Object.prototype.hasOwnProperty.call(m[FASSUNGEN_FELD], modellId) ? m[FASSUNGEN_FELD][modellId] : null;
  if (!Array.isArray(alle)) return [];
  /* Opus-Review P6 (4): nur Fassungen des jetzigen Modells — ohne Modell keine; mit `modellStand` nur, wenn das Modell
     seitdem dasselbe blieb oder nur weiterentwickelt wurde (Version höher). Ein gelöschtes und neu angelegtes Modell beginnt
     wieder bei Version 1 und erbt so keine alte Fassung. Ohne `modellStand` (vor dem Review gestempelt): wie bisher. */
  const modell = modellVerzeichnisGemerkt(m).get(modellId);
  if (!modell) return [];
  const mv = Number.isInteger(modell.version) ? modell.version : 0;
  const passt = (/** @type {any} */ f) => {
    if (!istObjekt(f.modellStand)) return true;
    const sv = Number.isInteger(f.modellStand.version) ? f.modellStand.version : 0;
    return mv > sv || (mv === sv && (typeof modell.geaendertAm === "string" ? modell.geaendertAm : null) === (f.modellStand.geaendertAm ?? null));
  };
  return alle.filter((f) => istObjekt(f) && passt(f) && typeof f.gueltigAb === "string" && MONATSERSTER.test(f.gueltigAb) && gueltigesDatum(f.gueltigAb))
    .sort((a, b) => (a.gueltigAb < b.gueltigAb ? -1 : a.gueltigAb > b.gueltigAb ? 1 : 0));
}
/**
 * W209 (N-10): Die GÜLTIGEN Fassungen eines Modells, die in einem der Zeiträume galten (für die Auskunft der Person).
 * Eine Fassung gilt von ihrem `gueltigAb` bis vor dem `gueltigAb` der nächsten (auch einer ungültigen: sie löst sie ab).
 * Gültig wie in modellTageAm (fail-closed): Länge wie die Grundfassung, nur bekannte Dienstarten, nicht zwei Fassungen mit
 * demselben Beginn. Ohne Modell: keine. Nur { gueltigAb, tage } — weder Zeit noch Kennung der ändernden Person.
 * @param {any} m @param {string} modellId @param {Array<{ ab: (string|null), bis: (string|null) }>} zeitraeume null = offen
 * @returns {Array<{ gueltigAb: string, tage: string[] }>}
 */
export function fassungenImZeitraum(m, modellId, zeitraeume) {
  const liste = fassungenVon(m, modellId);
  const basis = modellVerzeichnisGemerkt(m).get(modellId);
  if (!liste.length || !basis) return [];
  const bekannt = dienstartenSet(m);
  const aus = [];
  liste.forEach((f, i) => {
    const gleicheAb = liste.filter((x) => x.gueltigAb === f.gueltigAb).length;
    if (gleicheAb > 1 || !Array.isArray(f.tage) || f.tage.length !== basis.tage.length
        || f.tage.some((t) => typeof t !== "string" || (t !== "-" && !bekannt.has(t)))) return;
    const bisAb = liste[i + 1] ? liste[i + 1].gueltigAb : null;   // gilt bis vor diesem Tag
    const beruehrt = (zeitraeume || []).some((z) => (z.bis == null || f.gueltigAb <= z.bis) && (bisAb == null || z.ab == null || bisAb > z.ab));
    if (beruehrt) aus.push({ gueltigAb: f.gueltigAb, tage: [...f.tage] });
  });
  return aus;
}

/**
 * Die Zyklustage eines eigenen Modells an einem Tag: { tage } der geltenden Fassung (gueltigAb), { ungueltig: true } bei einer
 * unpassenden Fassung, sonst {} (Grundfassung). @param {any} m @param {string} modellId @param {string} datum
 * @returns {{ tage?: string[], gueltigAb?: string, ungueltig?: boolean }}
 */
export function modellTageAm(m, modellId, datum) {
  const liste = fassungenVon(m, modellId);
  if (!liste.length) return {};
  let f = null;
  for (const x of liste) if (x.gueltigAb <= datum) f = x;
  if (!f) return {};
  const basis = modellVerzeichnisGemerkt(m).get(modellId);
  const bekannt = dienstartenSet(m);
  const gleicheAb = liste.filter((x) => x.gueltigAb === f.gueltigAb).length;
  if (!basis || gleicheAb > 1 || !Array.isArray(f.tage) || f.tage.length !== basis.tage.length
      || f.tage.some((t) => typeof t !== "string" || (t !== "-" && !bekannt.has(t)))) return { ungueltig: true, gueltigAb: f.gueltigAb };
  return { tage: f.tage, gueltigAb: f.gueltigAb };
}
