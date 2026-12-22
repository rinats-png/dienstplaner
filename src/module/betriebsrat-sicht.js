/* ==========================================================================
   BRANCHENMODULE FÜR DEN BETRIEBSRAT — NUR LESEN (W7-3, 2026-12-03)

   Der Betriebsrat prüft Einführung und Anwendung technischer Einrichtungen
   (§ 87 Abs. 1 Nr. 6 BetrVG). Der Server liefert ihm dafür seit WP-19 den
   Aktivierungsstand, die Mitbestimmungsbestätigung (Zeitpunkt, Person,
   Grundlage) und das Modulprotokoll nach Positivkatalog
   (moduleinstellungenSicht, server/lib/branchenmodule.mjs): ohne Grund und
   Aktenzeichen des Ausnahmewegs, ohne Bereichszuordnungen, ohne interne
   Vorgaben bei geschlossenem Schalter. Bisher zeigte ihm keine Ansicht diese
   Angaben.

   Diese Ansicht zeigt genau das, was der Server liefert. Es gibt keine
   Schalter, keine Eingaben und keine Moduldaten. Welche Module erscheinen:
   die der gebuchten Pakete und jedes mit gespeichertem Stand. Einhängen:
   Navigation und App.jsx (W3) mit betriebsratModuleSichtbar als Bedingung.

   Kein JSX (createElement, wie arbeitsplatz.js). Form nur über das Token
   var(--v4-r-klein), die Stilschicht stil.js gestaltet die Region
   „Branchenmodule“. Keine Farb- oder Formliteralwerte.
   ========================================================================== */
import { createElement as h } from "react";
import { BRANCHENMODULE, modulVon, modulGebucht, modulEinstellung, modulZustand } from "../../server/lib/branchenmodule.mjs";
import { REGELN_BRANCHEN } from "../../server/lib/branchenkatalog.mjs";
import {
  mitbestimmungWorkflowAktiv,
  fristStatusPruefen,
  pruefeWorkflowVerlauf,
} from "../../server/lib/mitbestimmung-workflow.mjs";
import { vertretungsBezeichnung } from "../lib/rollen.js";
import { sitzungsRolle } from "./zugriff.js";

/** Höchstzahl der angezeigten Protokollzeilen (die neuesten). */
export const PROTOKOLL_HOECHSTENS = 200;

const ZUSTAND = {
  "in-vorbereitung": "in Vorbereitung — noch nicht einschaltbar",
  "nicht-gebucht": "Paket nicht gebucht",
  aus: "aus",
  an: "an",
  "mitbestimmung-offen": "eingeschaltet, aber ohne Bestätigung der Mitbestimmung — wirkt nicht",
  "abhaengigkeit-fehlt": "eingeschaltet, wirkt aber nicht: ein benötigtes Modul ist aus",
  unbekannt: "unbekannt",
};
const ART = {
  eingeschaltet: "eingeschaltet",
  ausgeschaltet: "ausgeschaltet",
  mitbestimmung: "Mitbestimmung bestätigt",
  parameter: "Einstellungen geändert",
  regelwert: "Regelwert gesetzt",
  "regelwert-entfernt": "Regelwert entfernt",
  "moduldaten-loeschung": "Datenschutz-Ausnahmeweg: Löschung",
  "moduldaten-berichtigung": "Datenschutz-Ausnahmeweg: Berichtigung",
  "vorgabe-angelegt": "Interne Vorgabe angelegt",
  "vorgabe-geaendert": "Interne Vorgabe geändert",
  "vorgabe-aktiviert": "Interne Vorgabe aktiviert",
  "vorgabe-deaktiviert": "Interne Vorgabe deaktiviert",
  "vorgabe-geloescht": "Interne Vorgabe gelöscht",
};
const STUFE = { hinweis: "Hinweis", achtung: "Achtung" };
const PRUEFSTATUS = { vorlaeufig: "ungeprüft", geprueft: "Quelle geprüft", zurueckgezogen: "zurückgezogen" };
const WORKFLOW_STATUS_LABEL = {
  entwurf: "Entwurf",
  vorgelegt: "vorgelegt",
  stellungnahme: "Stellungnahme",
  zugestimmt: "zugestimmt",
  mit_auflagen: "mit Auflagen",
  abgelehnt: "abgelehnt",
  wirksam: "wirksam",
  widerrufen: "widerrufen",
};

const RAHMEN = { border: "1px solid var(--v4-line-soft)", background: "var(--v4-flaeche-still)", borderRadius: "var(--v4-r-klein)", padding: 12, overflowWrap: "anywhere", maxWidth: "100%" };
const ZEILE = { margin: "4px 0 0" };

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const datum = (iso) => (typeof iso === "string" && iso.length >= 10 ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "");
const uhrzeit = (iso) => (typeof iso === "string" && iso.length >= 16 && iso[10] === "T" ? iso.slice(11, 16) : "");

function nameVon(m, id) {
  if (id === undefined || id === null) return "";
  const p = (Array.isArray(m && m.personen) ? m.personen : []).find((x) => x && String(x.id) === String(id));
  return p ? `${p.vorname || ""} ${p.nachname || ""}`.trim() : "";
}

/** Module, die der Betriebsrat sieht: gebuchte Pakete und jedes mit gespeichertem Stand. */
function moduleFuer(m, liste) {
  const bm = istObjekt(m.einstellungen) && istObjekt(m.einstellungen.branchenmodule) ? m.einstellungen.branchenmodule : {};
  return liste.filter((mod) => modulGebucht(m, mod.id, liste) || istObjekt(bm[mod.id]));
}

/**
 * Einhängebedingung für Navigation und App.jsx: nur der Betriebsrat (Rolle der Sitzung, wie der Server),
 * nur mit Betrieb und Person, und nur, wenn es etwas zu zeigen gibt. Alles andere: false (fail-closed).
 * @param {any} sitz @param {readonly any[]} [liste]
 */
export function betriebsratModuleSichtbar(sitz, liste = BRANCHENMODULE) {
  if (!istObjekt(sitz) || sitz.rolle === "betreiber" || !istObjekt(sitz.mandant) || !istObjekt(sitz.person)) return false;
  if (sitzungsRolle(sitz) !== "betriebsrat") return false;
  const m = sitz.mandant;
  const protokoll = istObjekt(m.einstellungen) && Array.isArray(m.einstellungen.modulprotokoll) ? m.einstellungen.modulprotokoll : [];
  return moduleFuer(m, liste).length > 0 || protokoll.length > 0;
}

/**
 * Das Modulprotokoll als lesbare Zeilen, neueste zuerst, höchstens PROTOKOLL_HOECHSTENS.
 * Nur Felder, die der Server dem Betriebsrat liefert; Unbekanntes bleibt als Art sichtbar.
 * @param {any} m @param {readonly any[]} [liste]
 * @returns {{ am: string, text: string }[]}
 */
export function protokollZeilen(m, liste = BRANCHENMODULE) {
  const roh = istObjekt(m) && istObjekt(m.einstellungen) && Array.isArray(m.einstellungen.modulprotokoll) ? m.einstellungen.modulprotokoll : [];
  return roh.filter(istObjekt)
    .map((x) => {
      const am = typeof x.am === "string" ? x.am : "";
      const mod = typeof x.modul === "string" ? modulVon(x.modul, liste) : null;
      const regel = typeof x.regelId === "string" ? REGELN_BRANCHEN.find((r) => r.id === x.regelId) : null;
      const teile = [];
      if (am) teile.push(`${datum(am)}${uhrzeit(am) ? `, ${uhrzeit(am)}` : ""}`);
      if (mod) teile.push(mod.name);
      else if (x.modul === "vorgaben") teile.push("Interne Vorgaben");
      else if (typeof x.modul === "string" && x.modul) teile.push(x.modul);
      let was = typeof x.art === "string" && x.art ? (ART[x.art] || x.art) : "Eintrag";
      if ((x.art === "moduldaten-loeschung" || x.art === "moduldaten-berichtigung") && Number.isInteger(x.anzahl))
        was += ` (${x.anzahl} ${x.anzahl === 1 ? "Datensatz" : "Datensätze"})`;
      if (regel) was += ` „${regel.bezeichnung}“`;
      else if (typeof x.regelId === "string" && x.regelId) was += ` (${x.regelId})`;
      const zusatz = [STUFE[x.stufe] ? `Stufe ${STUFE[x.stufe]}` : "", PRUEFSTATUS[x.pruefstatus] || ""].filter(Boolean).join(", ");
      if (zusatz) was += ` (${zusatz})`;
      teile.push(was);
      let text = teile.join(" · ");
      const wer = nameVon(m, x.von);
      if (wer) text += ` von ${wer}`;
      if (typeof x.grundlage === "string" && x.grundlage) text += ` · Grundlage: ${x.grundlage}`;
      return { am, text };
    })
    .sort((a, b) => (a.am < b.am ? 1 : a.am > b.am ? -1 : 0))
    .slice(0, PROTOKOLL_HOECHSTENS);
}

function ModulKarte({ m, mod, liste }) {
  const e = modulEinstellung(m, mod.id);
  const b = e && istObjekt(e.mitbestimmung) ? e.mitbestimmung : null;
  const geschaltetVon = e ? nameVon(m, e.geaendertVon) : "";
  const bestaetigtVon = b ? nameVon(m, b.bestaetigtVon) : "";
  return h("article", { style: RAHMEN, "aria-label": mod.name },
    h("h2", { style: { margin: 0, fontSize: 15 } }, mod.name),
    h("p", { style: ZEILE }, "Stand: ", h("strong", null, ZUSTAND[modulZustand(m, mod.id, liste)]),
      mod.mitbestimmung ? " · mitbestimmungsrelevant (§ 87 Abs. 1 Nr. 6 BetrVG)" : ""),
    mod.beschreibung && h("p", { style: ZEILE }, mod.beschreibung),
    e && e.geaendertAm && h("p", { style: ZEILE },
      `Zuletzt geschaltet am ${datum(e.geaendertAm)}${geschaltetVon ? ` von ${geschaltetVon}` : ""}.`),
    b && b.bestaetigtAm && h("p", { style: ZEILE },
      `Mitbestimmung bestätigt am ${datum(b.bestaetigtAm)}${bestaetigtVon ? ` von ${bestaetigtVon}` : ""}`
        + `${typeof b.grundlage === "string" && b.grundlage ? ` · Grundlage: ${b.grundlage}` : ""}.`),
    mod.mitbestimmung && e && e.an === true && !(b && b.bestaetigtAm) && h("p", { style: ZEILE },
      "Keine Bestätigung der Mitbestimmung gespeichert — das Modul wirkt nicht."));
}

/**
 * Vorbereitete, rein lesende Ansicht für formale Freigabevorgänge der Vertretung (BR/PR/MAV).
 * Respektiert den dunklen Schalter CENTRIC_MITBESTIMMUNG_WORKFLOW (Vorgabe: false → gibt null zurück).
 * @param {{ m: any, heute?: string, aktiviert?: boolean }} props
 */
export function MitbestimmungsWorkflowSicht({ m, heute, aktiviert }) {
  const aktiv = aktiviert !== undefined
    ? aktiviert === true
    : ((m && m.sichtMitbestimmungWorkflow === true) || mitbestimmungWorkflowAktiv());
  if (!aktiv) return null;
  const vorgaenge = istObjekt(m) && Array.isArray(m.mitbestimmungsVorgaenge)
    ? m.mitbestimmungsVorgaenge.filter(istObjekt)
    : [];
  const bezeichnung = vertretungsBezeichnung(m) || "Arbeitnehmer-/Mitarbeitervertretung";
  return h("section", { style: RAHMEN, "aria-label": `Freigabevorgänge (${bezeichnung})` },
    h("h2", { style: { margin: 0, fontSize: 15 } }, `Freigabevorgänge · ${bezeichnung}`),
    vorgaenge.length === 0
      ? h("p", { style: ZEILE }, "Noch keine formalen Freigabevorgänge hinterlegt.")
      : h("div", { style: { display: "grid", gap: 8, marginTop: 8 } },
        vorgaenge.map((v, i) => {
          const frist = fristStatusPruefen(v, { heute });
          const kette = pruefeWorkflowVerlauf(v);
          const auflagen = Array.isArray(v.auflagen) ? v.auflagen.filter(istObjekt) : [];
          return h("article", { key: v.id || i, style: RAHMEN, "aria-label": String(v.titel || v.id || "Vorgang") },
            h("p", { style: { margin: 0 } }, h("strong", null, String(v.titel || v.id || "Vorgang")),
              ` · ${Object.hasOwn(WORKFLOW_STATUS_LABEL, v.status) ? WORKFLOW_STATUS_LABEL[v.status] : String(v.status || "unbekannt")}`),
            h("p", { style: ZEILE },
              `Gegenstand: ${String(v.gegenstand || "—")} · Geltungsbereich: ${String(v.geltungsbereich || "unklar")}`
              + (typeof v.snapshotHash === "string" ? ` · Prüfsumme: ${v.snapshotHash.slice(0, 12)}…` : "")),
            frist.fristUeberschritten && h("p", { style: ZEILE }, frist.hinweis),
            auflagen.length > 0 && h("ul", { style: { margin: "6px 0 0", paddingLeft: 18 } },
              auflagen.map((a, idx) => h("li", { key: a.id || idx },
                `${String(a.text || a.id)} — ${a.erfuellt === true ? "erfüllt" : "offen"}`))),
            h("p", { style: ZEILE }, kette.ok
              ? `Verlauf: ${Array.isArray(v.verlauf) ? v.verlauf.length : 0} Einträge (Hash-Kette geprüft).`
              : `Verlauf nicht unversehrt: ${kette.grund}`));
        })));
}

/**
 * Branchenmodule für den Betriebsrat: Aktivierungsstand, Mitbestimmungsbestätigung und Modulprotokoll, nur lesen.
 * @param {{ sitz: any, liste?: readonly any[], heute?: string, workflowAktiv?: boolean }} props
 */
export function BetriebsratModule({ sitz, liste = BRANCHENMODULE, heute, workflowAktiv }) {
  if (!betriebsratModuleSichtbar(sitz, liste)) return null;
  const m = sitz.mandant;
  const module = moduleFuer(m, liste);
  const zeilen = protokollZeilen(m, liste);
  const gesamt = istObjekt(m.einstellungen) && Array.isArray(m.einstellungen.modulprotokoll)
    ? m.einstellungen.modulprotokoll.filter(istObjekt).length : 0;
  return h("section", { "aria-label": "Branchenmodule", style: { display: "grid", gap: 12, maxWidth: "100%" } },
    h("h1", { style: { margin: 0, fontSize: 18 } }, "Branchenmodule"),
    h("p", { style: { margin: 0 } }, "Welche Branchenmodule eingeschaltet sind, wer die Mitbestimmung bestätigt hat und was im "
      + "Modulprotokoll steht (§ 87 Abs. 1 Nr. 6 BetrVG). Nur lesen: Ein- und Ausschalten ist Sache der Leitung. Grund und "
      + "Aktenzeichen eines Datenschutz-Ausnahmewegs stehen hier nicht."),
    h("div", { style: { display: "grid", gap: 10 } }, module.map((mod) => h(ModulKarte, { key: mod.id, m, mod, liste }))),
    h(MitbestimmungsWorkflowSicht, { m, heute, aktiviert: workflowAktiv }),
    h("section", { style: RAHMEN, "aria-label": "Modulprotokoll" },
      h("h2", { style: { margin: 0, fontSize: 15 } }, "Modulprotokoll"),
      zeilen.length
        ? h("ul", { style: { margin: "8px 0 0", paddingLeft: 18, display: "grid", gap: 4 } },
          zeilen.map((z, i) => h("li", { key: `${z.am}-${i}` }, z.text)))
        : h("p", { style: ZEILE }, "Noch keine Einträge im Modulprotokoll."),
      gesamt > zeilen.length && h("p", { style: ZEILE }, `Gezeigt werden die neuesten ${zeilen.length} von ${gesamt} Einträgen.`)));
}
