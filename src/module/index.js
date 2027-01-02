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
import { PostenUebersicht } from "./posten.jsx";
import { PostenErgaenzung } from "./posten-pflege.js";
import { WachbuchTagesVoll } from "./wachbuch-ansicht.js";
import { WachbuchEintrag } from "./wachbuch-eintrag.js";
import { ObjektberichtVorschau } from "./objektbericht.jsx";
import { ObjektberichtAusgabe } from "./objektbericht-ausgabe.js";
import { BereitschaftErgaenzung } from "./bereitschaft-pflege.js";
import { FunktionsErgaenzung } from "./funktionsdienst-pflege.js";
import { RotationErgaenzung } from "./rotation-pflege.js";
import { PflegeQualErgaenzung } from "./pflegequal-pflege.js";
import { BereichsUebersicht } from "./bereichsplan.jsx";
import { BereichsErgaenzung } from "./bereichsplan-pflege.js";
import { GeteilterDienstErgaenzung } from "./geteilterdienst-pflege.js";
import { AnlagenErgaenzung } from "./anlagen-pflege.js";
import { MaschinenQualErgaenzung } from "./maschinenqual-pflege.js";
import { KontiErgaenzung } from "./kontimodelle-uebernehmen.js";
import { ModulParameterPflege } from "./parameter-pflege.js";
import { TourenplanAnsicht } from "./TourenplanAnsicht.jsx";
import { LagerwellenAnsicht } from "./LagerwellenAnsicht.jsx";
import { RevierkontrolleAnsicht } from "./RevierkontrolleAnsicht.jsx";
import { WechselschichtAnsicht } from "./WechselschichtAnsicht.jsx";
import { tourenplanBefunde } from "../../server/lib/modul-tourenplan.mjs";
import { sitzungsKopf } from "../speicher.js";
import { modulStilEinhaengen } from "./stil.js";

/* W7-2: V4-Gestalt der Moduloberflächen (nur Region „Branchenmodule“, nur Tokens), einmal beim Laden. */
modulStilEinhaengen(typeof document === "undefined" ? undefined : document);

export const EINHAENGEORTE = Object.freeze(["betrieb", "tag", "dienstart"]);

/**
 * @typedef {{ modul: string, ort: "betrieb" | "tag" | "dienstart", titel: string, ansicht: (k: any) => any }} ModulOberflaeche
 */

const dienstzeiten = (m) => Object.fromEntries((Array.isArray(m && m.dienstarten) ? m.dienstarten : [])
  .filter((d) => d && d.id && d.start && d.ende).map((d) => [d.id, { start: d.start, ende: d.ende }]));

async function modulJsonSpeichern(pfad, koerper, fehlertext, k) {
  if (typeof fetch !== "function") {
    throw new Error("Speicherweg ist derzeit nicht verfügbar.");
  }
  const res = await fetch(pfad, {
    method: "POST",
    headers: sitzungsKopf(),
    body: JSON.stringify(koerper),
  });
  const daten = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error((daten && typeof daten.fehler === "string" && daten.fehler) || fehlertext);
  }
  if (k && k.akt && typeof k.akt.modulStandNachladen === "function") {
    await k.akt.modulStandNachladen(null).catch(() => {});
  }
  return daten;
}

/** @type {readonly ModulOberflaeche[]} */
export const MODUL_OBERFLAECHEN = Object.freeze([
  /* Eine Oberfläche je Modul (Vertrag der Liste): die Übersicht am Tag, darunter Alleinarbeit, Einteilung und Pflege (posten-pflege.js). */
  { modul: "posten", ort: "tag", titel: "Posten je Objekt",
    ansicht: (k) => h(Fragment, null,
      h(PostenUebersicht, { m: k.m, datum: k.datum, dienstId: k.dienstId, personenImDienst: k.personenImDienst }),
      h(PostenErgaenzung, { k })) },
  /* Darunter das Eintragen über den eigenen Schreibweg (WB-1, wachbuch-eintrag.js) — nur für berechtigte, eingeteilte Personen.
     W56 W5-b (Review Nr. 4): darunter die Moduleinstellungen (Kontrollintervall; parameter-pflege.js, ändern nur org.edit). */
  { modul: "wachbuch", ort: "tag", titel: "Wachbuch",
    ansicht: (k) => h(Fragment, null,
      h(WachbuchTagesVoll, { m: k.m, datum: k.datum, zugriff: k.wachbuchZugriff || "keiner", person: k.person || null, eigeneEinheit: k.eigeneEinheit || null }),
      h(WachbuchEintrag, { k }),
      h(ModulParameterPflege, { k, modul: "wachbuch" })) },
  /* Darunter die Ausgabe als CSV für Objekt und Zeitraum (objektbericht-ausgabe.js, O4 b) — nur Planung und Leitung, nur bei wirkendem Modul. */
  { modul: "objektbericht", ort: "betrieb", titel: "Objektbericht (Vorschau)",
    ansicht: (k) => h(Fragment, null,
      h(ObjektberichtVorschau, { m: k.m, von: k.heute, bis: k.heute, zugriff: k.berichtZugriff || "keiner", dienstzeit: k.dienstzeit }),
      h(ObjektberichtAusgabe, { k })) },
  { modul: "bereitschaftsdienst", ort: "tag", titel: "Bereitschaft",
    /* Übersicht (bereitschaftsdienst.jsx), Eintragen und Stufen (bereitschaft-pflege.js, M-UI-4).
       W32-SK-Z5: darunter die Moduleinstellungen für ruhezeitNachEinsatzStunden (parameter-pflege.js; E-3-Grenzen bleiben in kern.jsx). */
    ansicht: (k) => h(Fragment, null,
      h(BereitschaftErgaenzung, { k }),
      h(ModulParameterPflege, { k, modul: "bereitschaftsdienst" })) },
  { modul: "funktionsdienst", ort: "tag", titel: "Funktionsbereiche",
    /* Übersicht (funktionsdienst.jsx), Einteilung und Bereiche (funktionsdienst-pflege.js, M-UI-4). */
    ansicht: (k) => h(FunktionsErgaenzung, { k }) },
  { modul: "rotation", ort: "betrieb", titel: "Rotation",
    /* Übersicht (rotation.jsx) und Eintragen (rotation-pflege.js, M-UI-4; nur Leitung). */
    ansicht: (k) => h(RotationErgaenzung, { k }) },
  { modul: "pflegequal", ort: "tag", titel: "Pflegeniveaus im Dienst",
    /* Verteilung (pflegequal.jsx) und Pflege der Niveaus (pflegequal-pflege.js, M-UI-4; nur Leitung). */
    ansicht: (k) => h(PflegeQualErgaenzung, { k }) },
  { modul: "bereichsplan", ort: "tag", titel: "Bereiche",
    ansicht: (k) => h(Fragment, null,
      h(BereichsUebersicht, { m: k.m, einheitId: k.einheitId, datum: k.datum, dienstId: k.dienstId, personenImDienst: k.personenImDienst }),
      h(BereichsErgaenzung, { k })) },
  { modul: "anlagen", ort: "tag", titel: "Anlagen",
    /* Übersicht (anlagen.jsx) und Pflege der Anlagen (anlagen-pflege.js, M-UI-4: die Betriebsmittelansicht kennt die Art „anlage“ nicht). */
    ansicht: (k) => h(AnlagenErgaenzung, { k }) },
  { modul: "geteilterdienst", ort: "dienstart", titel: "Abschnitte des geteilten Dienstes",
    /* Anzeige (geteilterdienst.jsx) und Pflege des zweiten Abschnitts (geteilterdienst-pflege.js, M-UI-4: der Dienstarten-Editor hat kein Feld). */
    ansicht: (k) => h(GeteilterDienstErgaenzung, { k }) },
  { modul: "maschinenqual", ort: "betrieb", titel: "Qualifikationen je Anlage",
    /* Matrix (maschinenqual.jsx) und Anlegen der Qualifikationen je Anlage (maschinenqual-pflege.js, M-UI-4). */
    ansicht: (k) => h(MaschinenQualErgaenzung, { k }) },
  /* Assistent; „Übernehmen“ nur bei Recht und angebotener Schichtmodell-Pflege (kontimodelle-uebernehmen.js). */
  { modul: "kontimodelle", ort: "betrieb", titel: "Kontischicht-Assistent",
    ansicht: (k) => {
      /* WP-19.12: „Übernehmen“ legt ein neues Schichtmodell an (kontimodelle-uebernehmen.js) — nie rückwirkend, keine Zuordnung.
         E6-3: darüber die Moduleinstellungen (parameter-pflege.js; ändern nur org.edit, Schreibweg branchenmoduleZusammen). */
      return h(Fragment, null,
        h(ModulParameterPflege, { k, modul: "kontimodelle" }),
        h(KontiErgaenzung, { k, dienstarten: dienstzeiten(k.m) }));
    } },
  { modul: "tourenplan", ort: "tag", titel: "Tourenplan (Ambulante Pflege)",
    ansicht: (k) => {
      const offen = modulAktiv(k.m, "tourenplan", BRANCHENMODULE);
      const darfOrgEdit = offen && typeof k.darf === "function" && k.darf("org.edit");
      const darfPlanEdit = offen && typeof k.darf === "function" && (darfOrgEdit || k.darf("plan.edit.all"));
      return h(TourenplanAnsicht, {
        tag: k.datum,
        touren: Array.isArray(k.m && k.m.touren) ? k.m.touren : [],
        tourenPlan: (k.m && k.m.tourenPlan && typeof k.m.tourenPlan === "object") ? k.m.tourenPlan : {},
        befunde: tourenplanBefunde(k.m, k.datum, { module: BRANCHENMODULE }),
        schreibrecht: { touren: darfOrgEdit, tourenPlan: darfPlanEdit },
        onSpeichernTouren: darfOrgEdit
          ? (neuTouren) => modulJsonSpeichern("/api/tourenplan", { touren: neuTouren, tag: k.datum }, "Die Tour konnte nicht gespeichert werden.", k)
          : undefined,
        onSpeichernPlan: darfPlanEdit
          ? (neuPlan) => modulJsonSpeichern("/api/tourenplan", { tourenPlan: neuPlan, tag: k.datum }, "Die Einteilung konnte nicht gespeichert werden.", k)
          : undefined,
      });
    } },
  { modul: "lagerwellen", ort: "tag", titel: "Lager- und Verladewellen",
    ansicht: (k) => {
      const offen = modulAktiv(k.m, "lagerwellen", BRANCHENMODULE);
      const darfOrgEdit = offen && typeof k.darf === "function" && k.darf("org.edit");
      const darfPlanEdit = offen && typeof k.darf === "function" && (darfOrgEdit || k.darf("plan.edit.all"));
      return h(LagerwellenAnsicht, {
        m: k.m,
        tag: k.datum,
        darfBereiche: darfOrgEdit,
        darfPlan: darfPlanEdit,
        onSpeichern: (darfOrgEdit || darfPlanEdit)
          ? (delta) => modulJsonSpeichern("/api/lagerwellen", { tag: k.datum, ...delta }, "Lagerwellen konnten nicht gespeichert werden.", k)
          : undefined,
      });
    } },
  { modul: "revierkontrolle", ort: "tag", titel: "Revierkontrolle & Werkschutz",
    ansicht: (k) => {
      const offen = modulAktiv(k.m, "revierkontrolle", BRANCHENMODULE);
      const darfOrgEdit = offen && typeof k.darf === "function" && k.darf("org.edit");
      const darfPlanEdit = offen && typeof k.darf === "function" && (darfOrgEdit || k.darf("plan.edit.all"));
      return h(RevierkontrolleAnsicht, {
        m: k.m,
        datum: k.datum,
        module: BRANCHENMODULE,
        kannSchreiben: darfOrgEdit,
        kannPlanSchreiben: darfPlanEdit,
        aufSpeichern: darfOrgEdit
          ? (reviere) => modulJsonSpeichern("/api/revierkontrolle", { reviere, tag: k.datum }, "Das Revier konnte nicht gespeichert werden.", k)
          : null,
        aufSpeichernPlan: darfPlanEdit
          ? (revierPlan) => modulJsonSpeichern("/api/revierkontrolle", { revierPlan, tag: k.datum }, "Die Revier-Zuordnung konnte nicht gespeichert werden.", k)
          : null,
        zugriff: typeof k.darf === "function" && (k.darf("org.edit") || k.darf("plan.edit.all")) ? "voll" : "eigen",
      });
    } },
  { modul: "wechselschicht", ort: "tag", titel: "Komplexe Wechselschichtmodelle",
    ansicht: (k) => {
      const offen = modulAktiv(k.m, "wechselschicht", BRANCHENMODULE);
      const darfOrgEdit = offen && typeof k.darf === "function" && k.darf("org.edit");
      const kannSchreiben = offen && typeof k.darf === "function" && (darfOrgEdit || k.darf("plan.edit.all"));
      return h(WechselschichtAnsicht, {
        m: k.m,
        tag: k.datum,
        darfGruppen: darfOrgEdit,
        kannSchreiben,
        onSpeichern: kannSchreiben
          ? (daten) => modulJsonSpeichern("/api/wechselschicht", { ...daten, tag: k.datum }, "Die Wechselgruppe konnte nicht gespeichert werden.", k)
          : undefined,
      });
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
