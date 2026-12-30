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
import { createElement as h, useCallback, useEffect, useId, useState } from "react";
import { BRANCHENMODULE, modulVon, modulGebucht, modulEinstellung, modulZustand } from "../../server/lib/branchenmodule.mjs";
import { REGELN_BRANCHEN } from "../../server/lib/branchenkatalog.mjs";
import {
  WORKFLOW_GEGENSTAENDE,
  WORKFLOW_UEBERGAENGE,
  mitbestimmungWorkflowAktiv,
  fristStatusPruefen,
  geltungsbereichPruefen,
  istVertretungsAkteur,
  istVorlageBerechtigt,
  pruefeWorkflowVerlauf,
} from "../../server/lib/mitbestimmung-workflow.mjs";
import { mitbestimmungLesen, mitbestimmungAktion } from "../speicher.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";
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
const FELD_GRUPPE = { display: "grid", gap: 4 };
const AKTION_ZEILE = { display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8, alignItems: "center" };
const SNAPSHOT_MAX_ZEICHEN = 8000;
const GEGENSTAND_LABEL = {
  monatsplan: "Monatsplan",
  regelwerk: "Regelwerk",
  tarifvorlage: "Tarifvorlage",
  branchenmodul: "Branchenmodul",
  vereinbarung: "Vereinbarung",
};
const ZIEL_LABEL = {
  vorgelegt: "Vorlegen",
  stellungnahme: "Stellungnahme beginnen",
  zugestimmt: "Zustimmen",
  mit_auflagen: "Mit Auflagen",
  abgelehnt: "Ablehnen",
  wirksam: "Wirksam setzen",
  widerrufen: "Widerrufen",
};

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
 * Erlaubte UI-Schreibaktionen für einen Vorgang und die aktuelle Sitzung (spiegelt server/lib/mitbestimmung-weg.mjs).
 * Maßgeblich bleibt stets der Server; Demo-Sitzungen, Planung und unbekannte Rollen bleiben rein lesend (fail-closed).
 * @param {any} vorgang @param {any} sitz
 * @returns {{ anlegen: boolean, uebergaenge: string[], auflagenErfuellen: boolean }}
 */
export function erlaubteWorkflowAktionen(vorgang, sitz) {
  if (!istObjekt(sitz) || sitz.rolle === "betreiber" || sitz.demo === true) {
    return { anlegen: false, uebergaenge: [], auflagenErfuellen: false };
  }
  const rolle = sitzungsRolle(sitz);
  if (rolle !== "leitung" && rolle !== "betriebsrat") {
    return { anlegen: false, uebergaenge: [], auflagenErfuellen: false };
  }
  const m = istObjekt(sitz.mandant) ? sitz.mandant : null;
  const sg = m && istObjekt(m.sichtGeltung) ? m.sichtGeltung : null;
  const rohEinheit = sg ? sg.einheit : sitz.einheit;
  if (rolle === "betriebsrat" && (typeof rohEinheit !== "string" || !rohEinheit.trim())) {
    return { anlegen: false, uebergaenge: [], auflagenErfuellen: false };
  }
  const einheit = rolle === "leitung" ? "ALLE" : rohEinheit.trim();
  const akteur = { rolle, einheit };
  const istLeitung = istVorlageBerechtigt(akteur);
  const istVertretung = istVertretungsAkteur(akteur);
  if (!istObjekt(vorgang)) {
    return { anlegen: istLeitung, uebergaenge: [], auflagenErfuellen: false };
  }
  if (rolle === "betriebsrat" && !geltungsbereichPruefen(vorgang, akteur).ok) {
    return { anlegen: false, uebergaenge: [], auflagenErfuellen: false };
  }
  if (!pruefeWorkflowVerlauf(vorgang).ok) {
    return { anlegen: istLeitung, uebergaenge: [], auflagenErfuellen: false };
  }
  const moeglich = Object.hasOwn(WORKFLOW_UEBERGAENGE, vorgang.status) ? WORKFLOW_UEBERGAENGE[vorgang.status] : [];
  const uebergaenge = moeglich.filter((ziel) => (ziel === "vorgelegt" ? istLeitung : istVertretung));
  const auflagenErfuellen = istLeitung && vorgang.status === "mit_auflagen"
    && Array.isArray(vorgang.auflagen) && vorgang.auflagen.some((a) => istObjekt(a) && a.erfuellt !== true);
  return { anlegen: istLeitung, uebergaenge, auflagenErfuellen };
}

function snapshotAusEingabe(roh, meta) {
  const getrimmt = String(roh || "").trim();
  if (getrimmt) {
    try {
      const geparst = JSON.parse(getrimmt);
      if (geparst !== null && typeof geparst === "object") return geparst;
    } catch { /* normaler Beschreibungstext */ }
    return { beschreibung: getrimmt, titel: meta.titel, gegenstand: meta.gegenstand, geltungsbereich: meta.geltungsbereich };
  }
  return { titel: meta.titel, gegenstand: meta.gegenstand, geltungsbereich: meta.geltungsbereich, ...(meta.fristBis ? { fristBis: meta.fristBis } : {}) };
}

/**
 * Formular zum Anlegen eines neuen Entwurfs (nur Leitung, nur bei aktivem Server-Weg).
 * @param {{ m: any, laeuft: boolean, onSenden: (rumpf: Record<string, any>) => Promise<boolean> }} props
 */
function VorgangAnlegenForm({ m, laeuft, onSenden }) {
  const prefix = useId();
  const [titel, setTitel] = useState("");
  const [gegenstand, setGegenstand] = useState(WORKFLOW_GEGENSTAENDE[0]);
  const [geltungsbereich, setGeltungsbereich] = useState("ALLE");
  const [fristBis, setFristBis] = useState("");
  const [begruendung, setBegruendung] = useState("");
  const [inhalt, setInhalt] = useState("");
  const [hinweis, setHinweis] = useState("");
  const einheiten = istObjekt(m) && Array.isArray(m.einheiten)
    ? m.einheiten.filter((e) => {
      if (!istObjekt(e) || (typeof e.id !== "string" && typeof e.id !== "number")) return false;
      const id = String(e.id).trim();
      return !!id && id !== "ALLE" && !id.includes(":");
    })
    : [];

  const senden = async (ev) => {
    ev.preventDefault();
    const sauberTitel = titel.trim();
    if (!sauberTitel) { setHinweis("Bitte gib einen Titel an."); return; }
    const snapshot = snapshotAusEingabe(inhalt, { titel: sauberTitel, gegenstand, geltungsbereich, fristBis: fristBis || null });
    let groesse = Infinity;
    try { groesse = JSON.stringify(snapshot).length; } catch { /* nicht serialisierbar */ }
    if (groesse > SNAPSHOT_MAX_ZEICHEN) { setHinweis(`Der Stand darf höchstens ${SNAPSHOT_MAX_ZEICHEN} Zeichen umfassen.`); return; }
    setHinweis("");
    const ok = await onSenden({
      aktion: "anlegen",
      gegenstand,
      titel: sauberTitel,
      geltungsbereich,
      snapshot,
      ...(fristBis ? { fristBis } : {}),
      ...(begruendung.trim() ? { begruendung: begruendung.trim() } : {}),
    });
    if (ok) { setTitel(""); setFristBis(""); setBegruendung(""); setInhalt(""); }
  };

  return h("form", { onSubmit: senden, style: { ...RAHMEN, display: "grid", gap: 8, marginTop: 8 }, "aria-label": "Neuen Freigabevorgang anlegen" },
    h("h3", { style: { margin: 0, fontSize: 14 } }, "Neuen Entwurf anlegen"),
    h("div", { style: FELD_GRUPPE },
      h("label", { htmlFor: `${prefix}-titel` }, "Titel"),
      h("input", { id: `${prefix}-titel`, type: "text", required: true, maxLength: 200, value: titel, disabled: laeuft, onChange: (e) => setTitel(e.target.value) })),
    h("div", { style: { display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" } },
      h("div", { style: FELD_GRUPPE },
        h("label", { htmlFor: `${prefix}-gegenstand` }, "Gegenstand"),
        h("select", { id: `${prefix}-gegenstand`, value: gegenstand, disabled: laeuft, onChange: (e) => setGegenstand(e.target.value) },
          WORKFLOW_GEGENSTAENDE.map((g) => h("option", { key: g, value: g }, Object.hasOwn(GEGENSTAND_LABEL, g) ? GEGENSTAND_LABEL[g] : g)))),
      h("div", { style: FELD_GRUPPE },
        h("label", { htmlFor: `${prefix}-geltung` }, "Geltungsbereich"),
        h("select", { id: `${prefix}-geltung`, value: geltungsbereich, disabled: laeuft, onChange: (e) => setGeltungsbereich(e.target.value) },
          h("option", { value: "ALLE" }, "Gesamter Betrieb (ALLE)"),
          einheiten.map((e) => {
            const id = String(e.id).trim();
            return h("option", { key: id, value: `einheit:${id}` }, String(e.name || e.kurz || id));
          }))),
      h("div", { style: FELD_GRUPPE },
        h("label", { htmlFor: `${prefix}-frist` }, "Frist bis (optional)"),
        h("input", { id: `${prefix}-frist`, type: "date", value: fristBis, disabled: laeuft, onChange: (e) => setFristBis(e.target.value) }))),
    h("div", { style: FELD_GRUPPE },
      h("label", { htmlFor: `${prefix}-inhalt` }, "Stand / Inhalt (Text oder JSON, optional)"),
      h("textarea", { id: `${prefix}-inhalt`, rows: 2, value: inhalt, disabled: laeuft, onChange: (e) => setInhalt(e.target.value) })),
    h("div", { style: FELD_GRUPPE },
      h("label", { htmlFor: `${prefix}-grund` }, "Begründung (optional)"),
      h("input", { id: `${prefix}-grund`, type: "text", maxLength: 500, value: begruendung, disabled: laeuft, onChange: (e) => setBegruendung(e.target.value) })),
    hinweis && h("p", { role: "alert", style: { margin: 0, color: "var(--v4-danger)" } }, hinweis),
    h("div", { style: AKTION_ZEILE }, h("button", { type: "submit", disabled: laeuft }, "Entwurf anlegen")));
}

function VorgangAktionen({ v, erlaubt, laeuft, onSenden }) {
  const prefix = useId();
  const [begruendung, setBegruendung] = useState("");
  const [auflageText, setAuflageText] = useState("");
  const [nachweise, setNachweise] = useState(/** @type {Record<string, string>} */ ({}));
  const [hinweis, setHinweis] = useState("");
  const auflagen = Array.isArray(v.auflagen) ? v.auflagen.filter(istObjekt) : [];
  const offeneAuflagen = auflagen.filter((a) => a.erfuellt !== true);
  const hatUebergaenge = erlaubt.uebergaenge.length > 0;
  if (!hatUebergaenge && !erlaubt.auflagenErfuellen) return null;

  const uebergang = async (zielStatus) => {
    const rumpf = {
      aktion: "uebergang",
      id: v.id,
      zielStatus,
      ...(v.status !== "entwurf" ? { aktuellerSnapshotHash: v.snapshotHash } : {}),
      ...(begruendung.trim() ? { begruendung: begruendung.trim() } : {}),
    };
    if (zielStatus === "mit_auflagen") {
      if (!auflageText.trim()) { setHinweis("Bitte gib mindestens eine Auflage an."); return; }
      rumpf.auflagen = [{ id: `A${auflagen.length + 1}`, text: auflageText.trim() }];
    }
    setHinweis("");
    const ok = await onSenden(rumpf);
    if (ok) { setBegruendung(""); setAuflageText(""); }
  };

  const auflageDokumentieren = async (auflageId) => {
    const nachweis = String(nachweise[auflageId] || "").trim();
    if (!nachweis) { setHinweis(`Bitte gib einen Nachweis für Auflage ${auflageId} an.`); return; }
    setHinweis("");
    const ok = await onSenden({
      aktion: "auflage",
      id: v.id,
      auflageId,
      nachweis,
      aktuellerSnapshotHash: v.snapshotHash,
    });
    if (ok) setNachweise((alt) => ({ ...alt, [auflageId]: "" }));
  };

  const brauchtBegruendung = erlaubt.uebergaenge.some((z) => z !== "vorgelegt");
  const brauchtAuflage = erlaubt.uebergaenge.includes("mit_auflagen");

  return h("div", { style: { display: "grid", gap: 8, marginTop: 8 }, "aria-label": `Aktionen für ${String(v.titel || v.id)}` },
    brauchtBegruendung && h("div", { style: FELD_GRUPPE },
      h("label", { htmlFor: `${prefix}-grund` }, "Begründung (optional)"),
      h("input", { id: `${prefix}-grund`, type: "text", maxLength: 500, value: begruendung, disabled: laeuft, onChange: (e) => setBegruendung(e.target.value) })),
    brauchtAuflage && h("div", { style: FELD_GRUPPE },
      h("label", { htmlFor: `${prefix}-auflage` }, "Auflage für „mit Auflagen“"),
      h("input", { id: `${prefix}-auflage`, type: "text", maxLength: 500, value: auflageText, disabled: laeuft, onChange: (e) => setAuflageText(e.target.value) })),
    hatUebergaenge && h("div", { style: AKTION_ZEILE },
      erlaubt.uebergaenge.map((ziel) => {
        const blockiert = ziel === "wirksam" && v.status === "mit_auflagen" && offeneAuflagen.length > 0;
        return h("button", {
          key: ziel,
          type: "button",
          disabled: laeuft || blockiert,
          "aria-disabled": laeuft || blockiert ? "true" : undefined,
          title: blockiert ? "Erst nach erfüllten Auflagen möglich." : undefined,
          onClick: () => uebergang(ziel),
        }, Object.hasOwn(ZIEL_LABEL, ziel) ? ZIEL_LABEL[ziel] : ziel);
      })),
    erlaubt.auflagenErfuellen && offeneAuflagen.map((a) => h("div", { key: String(a.id), style: AKTION_ZEILE },
      h("label", { htmlFor: `${prefix}-nw-${String(a.id)}` }, `Nachweis (${String(a.id)})`),
      h("input", {
        id: `${prefix}-nw-${String(a.id)}`,
        type: "text",
        maxLength: 450,
        value: nachweise[String(a.id)] || "",
        disabled: laeuft,
        onChange: (e) => setNachweise((alt) => ({ ...alt, [String(a.id)]: e.target.value })),
      }),
      h("button", { type: "button", disabled: laeuft, onClick: () => auflageDokumentieren(String(a.id)) }, "Auflage erfüllen"))),
    hinweis && h("p", { role: "alert", style: { margin: 0, color: "var(--v4-danger)" } }, hinweis));
}

/**
 * Ansicht für formale Freigabevorgänge der Vertretung (BR/PR/MAV).
 * Respektiert den dunklen Schalter CENTRIC_MITBESTIMMUNG_WORKFLOW (Vorgabe: false → gibt null zurück).
 * Im Browser lädt sie aus GET /api/mitbestimmung nur bei gemeldetem GET /api/bestand-Schalter (`mitbestimmungWorkflow`), statt beim Mounten 404 zu proben;
 * ohne `sitz` oder ohne aktiven Server-Weg bleibt sie rein lesend auf m.mitbestimmungsVorgaenge.
 * @param {{ m: any, sitz?: any, heute?: string, aktiviert?: boolean }} props
 */
export function MitbestimmungsWorkflowSicht({ m, sitz, heute, aktiviert }) {
  const basisAktiv = aktiviert !== undefined
    ? aktiviert === true
    : ((m && m.sichtMitbestimmungWorkflow === true) || auswertungAn("mitbestimmungWorkflow") || mitbestimmungWorkflowAktiv());
  const [serverStand, setServerStand] = useState(/** @type {"unbekannt"|"aktiv"|"aus"|"fehler"} */ ("unbekannt"));
  const [serverVorgaenge, setServerVorgaenge] = useState(/** @type {any[]} */ ([]));
  const [geladenFuer, setGeladenFuer] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState("");
  const [meldung, setMeldung] = useState("");

  const sitzMandant = istObjekt(sitz) && istObjekt(sitz.mandant) ? sitz.mandant : null;
  const sgMandant = sitzMandant && istObjekt(sitzMandant.sichtGeltung)
    ? sitzMandant.sichtGeltung
    : (istObjekt(m) && istObjekt(m.sichtGeltung) ? m.sichtGeltung : null);
  const einheitRoh = sgMandant ? sgMandant.einheit : (istObjekt(sitz) ? sitz.einheit : undefined);
  const einheitSchluessel = typeof einheitRoh === "string" ? einheitRoh.trim() : "";
  const sitzSchluessel = istObjekt(sitz)
    ? JSON.stringify([
      sitzungsRolle(sitz) || "",
      sitzMandant && sitzMandant.id ? String(sitzMandant.id) : "",
      sitz.person && sitz.person.id ? String(sitz.person.id) : "",
      sitz.demo === true ? "demo" : "",
      einheitSchluessel,
    ])
    : "";

  const ladeServer = useCallback(async () => {
    const r = await mitbestimmungLesen();
    if (!r || r.aktiv === false) {
      setServerStand("aus");
      setServerVorgaenge([]);
      setGeladenFuer("");
      return false;
    }
    setServerVorgaenge(Array.isArray(r.vorgaenge) ? r.vorgaenge.filter(istObjekt) : []);
    setGeladenFuer(sitzSchluessel);
    setServerStand("aktiv");
    setFehler("");
    return true;
  }, [sitzSchluessel]);

  useEffect(() => {
    setServerStand(!basisAktiv ? "aus" : "unbekannt");
    setServerVorgaenge([]);
    setGeladenFuer("");
    setFehler("");
    setMeldung("");
    if (!basisAktiv || !sitzSchluessel) return;
    let lebend = true;
    (async () => {
      try {
        const r = await mitbestimmungLesen();
        if (!lebend) return;
        if (!r || r.aktiv === false) {
          setServerStand("aus");
          setServerVorgaenge([]);
          setGeladenFuer("");
          return;
        }
        setServerVorgaenge(Array.isArray(r.vorgaenge) ? r.vorgaenge.filter(istObjekt) : []);
        setGeladenFuer(sitzSchluessel);
        setServerStand("aktiv");
        setFehler("");
      } catch (e) {
        if (!lebend) return;
        setServerStand("fehler");
        setServerVorgaenge([]);
        setGeladenFuer("");
        if (basisAktiv && e && e.status !== 404 && e.status !== 403) {
          setFehler(e.message || "Die Freigabevorgänge konnten nicht geladen werden.");
        }
      }
    })();
    return () => { lebend = false; };
  }, [aktiviert, basisAktiv, sitzSchluessel]);

  const ausfuehren = useCallback(async (rumpf) => {
    setLaeuft(true);
    setFehler("");
    setMeldung("");
    try {
      const r = await mitbestimmungAktion(rumpf);
      let aktivNachher = true;
      try {
        aktivNachher = await ladeServer();
      } catch {
        if (r && istObjekt(r.vorgang)) {
          setServerVorgaenge((alt) => {
            const basis = Array.isArray(alt) ? alt : [];
            const idx = basis.findIndex((x) => istObjekt(x) && x.id === r.vorgang.id);
            if (idx < 0) return [...basis, r.vorgang];
            const neu = basis.slice();
            neu[idx] = r.vorgang;
            return neu;
          });
        }
      }
      if (aktivNachher) {
        setMeldung("Änderung gespeichert.");
      }
      return aktivNachher;
    } catch (e) {
      setFehler((e && e.message) || "Die Aktion konnte nicht gespeichert werden.");
      return false;
    } finally {
      setLaeuft(false);
    }
  }, [ladeServer]);

  const serverAktiv = aktiviert !== false && !!sitzSchluessel && serverStand === "aktiv" && geladenFuer === sitzSchluessel;
  const aktiv = serverAktiv || basisAktiv;
  if (!aktiv) return null;
  const kannSchreiben = serverAktiv && !!sitz;
  const vorgaenge = serverAktiv
    ? serverVorgaenge
    : (istObjekt(m) && Array.isArray(m.mitbestimmungsVorgaenge)
      ? m.mitbestimmungsVorgaenge.filter(istObjekt)
      : []);
  const bezeichnung = vertretungsBezeichnung(m) || "Arbeitnehmer-/Mitarbeitervertretung";
  const darfAnlegen = kannSchreiben && erlaubteWorkflowAktionen(null, sitz).anlegen;

  return h("section", { style: RAHMEN, "aria-label": `Freigabevorgänge (${bezeichnung})` },
    h("h2", { style: { margin: 0, fontSize: 15 } }, `Freigabevorgänge · ${bezeichnung}`),
    fehler && h("p", { role: "alert", style: { ...ZEILE, color: "var(--v4-danger)" } }, fehler),
    meldung && h("p", { role: "status", "aria-live": "polite", style: { ...ZEILE, color: "var(--v4-ok)" } }, meldung),
    darfAnlegen && h(VorgangAnlegenForm, { m, laeuft, onSenden: ausfuehren }),
    vorgaenge.length === 0
      ? h("p", { style: ZEILE }, "Noch keine formalen Freigabevorgänge hinterlegt.")
      : h("div", { style: { display: "grid", gap: 8, marginTop: 8 } },
        vorgaenge.map((v, i) => {
          const frist = istObjekt(v.frist) ? v.frist : fristStatusPruefen(v, { heute });
          const kette = pruefeWorkflowVerlauf(v);
          const auflagen = Array.isArray(v.auflagen) ? v.auflagen.filter(istObjekt) : [];
          const erlaubt = kannSchreiben ? erlaubteWorkflowAktionen(v, sitz) : { anlegen: false, uebergaenge: [], auflagenErfuellen: false };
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
              : `Verlauf nicht unversehrt: ${kette.grund}`),
            kannSchreiben && h(VorgangAktionen, { v, erlaubt, laeuft, onSenden: ausfuehren }));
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
    h(MitbestimmungsWorkflowSicht, { m, sitz, heute, aktiviert: workflowAktiv }),
    h("section", { style: RAHMEN, "aria-label": "Modulprotokoll" },
      h("h2", { style: { margin: 0, fontSize: 15 } }, "Modulprotokoll"),
      zeilen.length
        ? h("ul", { style: { margin: "8px 0 0", paddingLeft: 18, display: "grid", gap: 4 } },
          zeilen.map((z, i) => h("li", { key: `${z.am}-${i}` }, z.text)))
        : h("p", { style: ZEILE }, "Noch keine Einträge im Modulprotokoll."),
      gesamt > zeilen.length && h("p", { style: ZEILE }, `Gezeigt werden die neuesten ${zeilen.length} von ${gesamt} Einträgen.`)));
}
