/* ==========================================================================
   MODULOBERFLÄCHEN — die eine Liste der Einhängepunkte (WP-19.0)

   Jede Oberfläche eines Branchenmoduls steht hier genau einmal: Modul, Ort,
   Titel und eine Funktion, die aus dem Kontext des Orts das Element baut.
   App.jsx liest die Liste an genau einer Stelle (Komponente BranchenModule
   aus ./kern.jsx); ein neues Modul trägt sich hier ein und ändert App.jsx
   nicht mehr.

   Orte und was der Kontext dort enthält (kern.jsx baut ihn):
     betrieb    { m, heute, darf }
     tag        dazu { datum, dienstId, einheitId, personenImDienst: Person[] }
     (alle Orte: akt, postenSchreiben und bereichSchreiben — Posten-Pflege und -Einteilung nur für Leitung und Planung, posten-pflege.js; Bereichs-Zuordnung auch für die Schichtverantwortung in der eigenen Einheit, bereichsplan-pflege.js)
     dienstart  dazu { da } — je Dienstart des Betriebs

   Gezeigt wird eine Oberfläche nur, wenn ihr Modul im Betrieb wirkt
   (modulAktiv: gebucht, nicht „geplant", eingeschaltet, ggf. bestätigt) —
   oder, nach dem Abschalten (G3), nur lesend für Rollen mit export.data,
   solange Daten des Moduls vorhanden sind. Rechte prüft der Server; diese
   Liste entscheidet nur, was angezeigt wird.

   Kein JSX in dieser Datei (createElement), damit sie überall lesbar ist.
   ========================================================================== */
import { createElement as h, Fragment } from "react";
import { BRANCHENMODULE, modulVon, modulAktiv, modulNurLesen } from "../../server/lib/branchenmodule.mjs";
import { kompetenzStand } from "../../server/lib/regelwerk.mjs";
import { PostenUebersicht } from "./posten.jsx";
import { PostenErgaenzung } from "./posten-pflege.js";
import { WachbuchTages } from "./wachbuch.jsx";
import { WachbuchEintrag } from "./wachbuch-eintrag.js";
import { ObjektberichtVorschau } from "./objektbericht.jsx";
import { BereitschaftsUebersicht } from "./bereitschaftsdienst.jsx";
import { FunktionsUebersicht } from "./funktionsdienst.jsx";
import { RotationUebersicht } from "./rotation.jsx";
import { PflegeVerteilung } from "./pflegequal.jsx";
import { BereichsUebersicht } from "./bereichsplan.jsx";
import { BereichsErgaenzung } from "./bereichsplan-pflege.js";
import { AbschnittsAnzeige } from "./geteilterdienst.jsx";
import { AnlagenUebersicht } from "./anlagen.jsx";
import { QualifikationsMatrix } from "./maschinenqual.jsx";
import { mitVollstaendigenNachweisen } from "../../server/lib/modul-maschinenqual.mjs";
import { KontiErgaenzung } from "./kontimodelle-uebernehmen.js";

export const EINHAENGEORTE = Object.freeze(["betrieb", "tag", "dienstart"]);

/**
 * @typedef {{ modul: string, ort: "betrieb" | "tag" | "dienstart", titel: string, ansicht: (k: any) => any }} ModulOberflaeche
 */

const dienstzeiten = (m) => Object.fromEntries((Array.isArray(m && m.dienstarten) ? m.dienstarten : [])
  .filter((d) => d && d.id && d.start && d.ende).map((d) => [d.id, { start: d.start, ende: d.ende }]));

/** @type {readonly ModulOberflaeche[]} */
export const MODUL_OBERFLAECHEN = Object.freeze([
  /* Eine Oberfläche je Modul (Vertrag der Liste): die Übersicht am Tag, darunter Alleinarbeit, Einteilung und Pflege (posten-pflege.js). */
  { modul: "posten", ort: "tag", titel: "Posten je Objekt",
    ansicht: (k) => h(Fragment, null,
      h(PostenUebersicht, { m: k.m, datum: k.datum, dienstId: k.dienstId, personenImDienst: k.personenImDienst }),
      h(PostenErgaenzung, { k })) },
  /* Darunter das Eintragen über den eigenen Schreibweg (WB-1, wachbuch-eintrag.js) — nur für berechtigte, eingeteilte Personen. */
  { modul: "wachbuch", ort: "tag", titel: "Wachbuch",
    ansicht: (k) => h(Fragment, null,
      h(WachbuchTages, { m: k.m, datum: k.datum, zugriff: k.wachbuchZugriff || "keiner", person: k.person || null, eigeneEinheit: k.eigeneEinheit || null }),
      h(WachbuchEintrag, { k })) },
  { modul: "objektbericht", ort: "betrieb", titel: "Objektbericht (Vorschau)",
    ansicht: (k) => h(ObjektberichtVorschau, { m: k.m, von: k.heute, bis: k.heute, zugriff: k.berichtZugriff || "keiner", dienstzeit: k.dienstzeit }) },
  { modul: "bereitschaftsdienst", ort: "tag", titel: "Bereitschaft",
    ansicht: (k) => h(BereitschaftsUebersicht, { m: k.m, datum: k.datum, personen: Object.fromEntries((k.personenImDienst || []).map((p) => [p.id, `${p.vorname || ""} ${p.nachname || ""}`.trim()])) }) },
  { modul: "funktionsdienst", ort: "tag", titel: "Funktionsbereiche",
    ansicht: (k) => h(FunktionsUebersicht, { m: k.m, datum: k.datum, dienstId: k.dienstId, personenImDienst: k.personenImDienst || null }) },
  { modul: "rotation", ort: "betrieb", titel: "Rotation",
    ansicht: (k) => h(RotationUebersicht, { m: k.m, datum: k.heute, heute: k.heute, personen: Object.fromEntries((k.personen || []).map((x) => [x.id, `${x.vorname || ""} ${x.nachname || ""}`.trim()])) }) },
  { modul: "pflegequal", ort: "tag", titel: "Pflegeniveaus im Dienst",
    ansicht: (k) => h(PflegeVerteilung, { m: k.m, personenImDienst: k.personenImDienst || [], qualGueltig: k.qualGueltig, heute: k.heute }) },
  { modul: "bereichsplan", ort: "tag", titel: "Bereiche",
    ansicht: (k) => h(Fragment, null,
      h(BereichsUebersicht, { m: k.m, einheitId: k.einheitId, datum: k.datum, dienstId: k.dienstId, personenImDienst: k.personenImDienst }),
      h(BereichsErgaenzung, { k })) },
  { modul: "anlagen", ort: "tag", titel: "Anlagen",
    ansicht: (k) => h(AnlagenUebersicht, { m: k.m, datum: k.datum }) },
  { modul: "geteilterdienst", ort: "dienstart", titel: "Abschnitte des geteilten Dienstes",
    ansicht: (k) => h(AbschnittsAnzeige, { da: k.da }) },
  { modul: "maschinenqual", ort: "betrieb", titel: "Qualifikationen je Anlage",
    /* M-MQ-1: bei vollständiger Sicht heißt ein fehlendes Feld „keine Nachweise“ (fehlt), sonst „nicht bewertbar“. */
    ansicht: (k) => h(QualifikationsMatrix, { m: mitVollstaendigenNachweisen(k.m, k.nachweiseVollstaendig === true), datum: k.heute, stand: kompetenzStand }) },
  /* Assistent; „Übernehmen“ nur bei Recht und angebotener Schichtmodell-Pflege (kontimodelle-uebernehmen.js). */
  { modul: "kontimodelle", ort: "betrieb", titel: "Kontischicht-Assistent",
    ansicht: (k) => {
      /* WP-19.12: „Übernehmen“ legt ein neues Schichtmodell an (kontimodelle-uebernehmen.js) — nie rückwirkend, keine Zuordnung. */
      return h(KontiErgaenzung, { k, dienstarten: dienstzeiten(k.m) });
    } },
]);

/**
 * Vertrag der Liste. Leere Liste heißt: stimmig.
 * @param {readonly any[]} [liste]
 * @param {readonly any[]} [module]
 * @returns {string[]}
 */
export function pruefeOberflaechen(liste = MODUL_OBERFLAECHEN, module = BRANCHENMODULE) {
  const m = [];
  const gesehen = new Set();
  for (const x of liste) {
    const wo = x && x.modul ? x.modul : "(ohne Modul)";
    if (!x || !modulVon(x.modul, module)) { m.push(`${wo}: Modul unbekannt`); continue; }
    if (!EINHAENGEORTE.includes(x.ort)) m.push(`${wo}: Ort „${x.ort}" unbekannt`);
    if (typeof x.titel !== "string" || !x.titel) m.push(`${wo}: Titel fehlt`);
    if (typeof x.ansicht !== "function") m.push(`${wo}: ansicht fehlt`);
    const k = `${x.modul}|${x.ort}`;
    if (gesehen.has(k)) m.push(`${wo}: doppelt am Ort ${x.ort}`);
    gesehen.add(k);
  }
  return m;
}

const leer = (w) => w === undefined || w === null || (Array.isArray(w) ? !w.length : typeof w === "object" ? !Object.keys(w).length : false);

/** Hat der Betrieb Daten in den Datenfeldern des Moduls? */
export function hatModuldaten(m, id, liste = BRANCHENMODULE) {
  const mod = modulVon(id, liste);
  return !!mod && !!m && mod.datenfelder.some((f) => !leer(m[f]));
}

/**
 * Die Oberflächen an einem Ort für diesen Betrieb, mit Modus "aktiv" oder
 * "nurLesen" (G3: ausgeschaltet, Daten vorhanden, Recht export.data).
 * @param {any} m
 * @param {string} ort
 * @param {{ darf?: (recht: string) => boolean, liste?: readonly any[], oberflaechen?: readonly ModulOberflaeche[] }} [o]
 * @returns {{ eintrag: ModulOberflaeche, modus: "aktiv" | "nurLesen" }[]}
 */
export function oberflaechenFuer(m, ort, { darf = () => false, liste = BRANCHENMODULE, oberflaechen = MODUL_OBERFLAECHEN } = {}) {
  /** @type {{ eintrag: ModulOberflaeche, modus: "aktiv" | "nurLesen" }[]} */
  const aus = [];
  for (const e of oberflaechen) {
    if (e.ort !== ort) continue;
    if (modulAktiv(m, e.modul, liste)) aus.push({ eintrag: e, modus: "aktiv" });
    else if (modulNurLesen(m, e.modul, liste) && darf("export.data") && hatModuldaten(m, e.modul, liste))
      aus.push({ eintrag: e, modus: "nurLesen" });
  }
  return aus;
}

/**
 * Export der Moduldaten (G3: Einsicht und Export bleiben nach dem Abschalten):
 * genau die Datenfelder des Moduls aus dem, was die Rolle ohnehin hat.
 * @param {any} m
 * @param {string} id
 * @param {readonly any[]} [liste]
 */
export function moduldatenExport(m, id, liste = BRANCHENMODULE) {
  const mod = modulVon(id, liste);
  if (!mod || !m) return null;
  return { format: "centric-moduldaten", modul: mod.id, name: mod.name, betrieb: m.id,
    daten: Object.fromEntries(mod.datenfelder.filter((f) => !leer(m[f])).map((f) => [f, m[f]])) };
}
