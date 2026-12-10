/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState } from "react";
import { darf } from "../lib/berechtigung.js";
import { istUngeplant } from "../istdaten.js";
import { personTag } from "../lib/fachlogik.js";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { fKurz } from "../lib/datum.js";
import { Pill, Btn } from "../ui/bausteine.jsx";
import { MARKIERUNG_TEXT } from "../stempelvorgang.js";
import { zweitesPaarFehltPruefer } from "../../server/lib/modul-stempelabschnitt.mjs";
import { ZeitFormular } from "./korrekturen.jsx";

/** Hinweis im Formular beim fehlenden zweiten Paar (GD-B2): was die Leitung tun kann. */
export const ZWEITES_FEHLT_HINWEIS = "Das zweite Stempelpaar fehlt. Beginn und Ende des zweiten Abschnitts eintragen — oder beide Felder leer lassen, wenn bewusst nur ein Paar gewollt war: "
  + "das hebt den Prüffall auf (Beginn und Ende des ersten Paars bleiben, der Grund wird festgehalten).";

/**
 * Vorbelegung des zweiten Abschnitts im Korrekturformular: der der Ist-Zeit, sonst der des Stempels; fehlt das zweite Paar eines
 * geteilten Dienstes ganz (GD-B2), die leeren Felder — nachtragen, oder beide leer lassen („nur ein Paar gewollt“, hebt den
 * Prüffall auf: `zweiterAbschnitt: null`). Sonst undefined (keine Felder).
 */
export function zweiterVorgabe(e, ist, fehlt2) {
  if (ist && ist.zweiterAbschnitt) return ist.zweiterAbschnitt;
  if (e && e.abschnitt2) return { start: e.abschnitt2.start || "", ende: e.abschnitt2.ende || "" };
  return fehlt2 ? { start: "", ende: "" } : undefined;
}

/**
 * Für die Leitung (WP-14, B3 und C5): Stempel, die sich nur mit einer Korrektur auflösen lassen
 * — Beginn oder Ende fehlt, veralteter Beginn, Konflikt — und Altbestand: ungeplante Dienste, die
 * früher ohne Prüfung als bestätigt galten (sie zählen nicht, bis die Leitung sie prüft).
 */
export function KorrekturOffene({ sitz, ym, akt, offenStart = null }) {
  const m = sitz.mandant;
  const [offen, setOffen] = useState(offenStart);    // offenStart: nur für die Prüfung der geöffneten Maske
  const darfKorrigieren = darf(sitz, "staff.edit");
  const name = (pid) => { const x = m.personen.find((q) => String(q.id) === String(pid)); return x ? `${x.vorname} ${x.nachname}` : pid; };
  const fehlend = [], altbestand = [];
  /* GD-B2: dieselbe Regel wie der Monatsabschluss — erstes Paar gestempelt, zweites Paar eines geplanten geteilten Dienstes fehlt ganz. */
  const zweitesFehlt = zweitesPaarFehltPruefer(m);
  for (const [k, e] of Object.entries(m.einstempeln || {})) {
    const [pid, datum] = k.split("|");
    if (!datum || !datum.startsWith(ym) || !e) continue;
    const ist = (m.erfassung || {})[k];
    const marken = e.markierungen || [];
    /* W56 D-2: auch ein zweites Stempelpaar am geteilten Dienst, offen oder zur Prüfung (GETEILT_PRUEFEN). */
    const a2 = e.abschnitt2 && typeof e.abschnitt2 === "object" ? e.abschnitt2 : null;
    const fehlt2 = zweitesFehlt !== null && !e.abschnitt2 && zweitesFehlt(k, e) === true;
    const geteiltFall = (!!a2 && !!a2.start && !a2.ende) || fehlt2 || (!!ist && ist.bestaetigt !== true && String(ist.grund || "").startsWith("GETEILT_PRUEFEN"));
    const offenerFall = !e.start || !e.ende || geteiltFall || marken.includes("KONFLIKT") || marken.includes("START_VERALTET") || marken.includes("START_FEHLT");
    if (offenerFall && !(ist && ist.bestaetigt === true && ist.korrigiert === true)) fehlend.push({ pid, datum, e, ist, fehlt2 });
    const person = m.personen.find((q) => String(q.id) === String(pid));
    /* WP-14b (M3): auch eine früher korrigierte Ist-Zeit ohne Marke — sie zählte nie (DAUER_NULL-Tag ohne Plan). */
    if (marken.includes("UNGEPLANTER_DIENST") && ist && ist.bestaetigt === true && !istUngeplant(ist)
        && person && !personTag(m, person, datum).dienstId) altbestand.push({ pid, datum, e, ist });
  }
  fehlend.sort((a, b) => b.datum.localeCompare(a.datum));
  altbestand.sort((a, b) => b.datum.localeCompare(a.datum));
  if (!fehlend.length && !altbestand.length) return null;
  const zeile = ({ pid, datum, e, ist, fehlt2 }, art) => {
    const kennung = `${art}|${pid}|${datum}`;
    return (
      <div key={kennung} style={{ padding: "6px 0", borderTop: `1px solid ${C.lineSoft}` }}>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
          <span style={{ minWidth: 200, ...NUM }}>{name(pid)} · {fKurz(datum)}</span>
          <span style={{ ...NUM }}>Stempel {e.start || "–"}–{e.ende || "–"}{e.abschnitt2 ? ` · ${e.abschnitt2.start || "–"}–${e.abschnitt2.ende || "–"}` : ""}</span>
          {ist && ist.bestaetigt !== true && String(ist.grund || "").startsWith("GETEILT_PRUEFEN") && <Pill size="sm" tone="warn">{MARKIERUNG_TEXT.GETEILT_PRUEFEN}</Pill>}
          {fehlt2 && <Pill size="sm" tone="warn">zweites Stempelpaar fehlt</Pill>}
          {ist && ist.bestaetigt && <span style={{ color: C.dim, ...NUM }}>gilt {ist.start}–{ist.ende}</span>}
          {(e.markierungen || []).map((x) => <Pill key={x} size="sm" tone="warn">{MARKIERUNG_TEXT[x] || x}</Pill>)}
          {art === "altbestand" && <Pill size="sm" tone="warn">früher ohne Prüfung bestätigt — zählt nicht</Pill>}
          {darfKorrigieren && akt && offen !== kennung &&
            <Btn size="sm" onClick={() => setOffen(kennung)}>{art === "altbestand" ? "Prüfen und bestätigen" : "Korrigieren"}</Btn>}
        </div>
        {offen === kennung && fehlt2 && <div style={{ fontSize: 12.5, color: C.dim, margin: "6px 0", lineHeight: 1.45 }}>{ZWEITES_FEHLT_HINWEIS}</div>}
        {offen === kennung && (
          <ZeitFormular start={(ist && ist.start) || e.start || ""} ende={(ist && ist.ende) || e.ende || ""} pause={ist && ist.pause !== undefined ? ist.pause : ""}
            zweiter={zweiterVorgabe(e, ist, fehlt2)}
            knopf={art === "altbestand" ? "Als geprüft bestätigen" : "Korrektur speichern"} onAbbrechen={() => setOffen(null)}
            onSenden={async (v) => { if (await akt.stempelKorrigieren(pid, datum, v.start, v.ende, v.grund, v.pause, v.zweiterAbschnitt)) setOffen(null); }} />)}
      </div>);
  };
  return (
    <div style={{ padding: "14px 18px", borderBottom: `1px solid ${C.lineSoft}` }}>
      {fehlend.length > 0 && (<>
        <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 6 }}>
          {fehlend.length === 1 ? "1 Stempel braucht eine Korrektur" : `${fehlend.length} Stempel brauchen eine Korrektur`}</div>
        <div style={{ fontSize: 12.5, color: C.dim, marginBottom: 6, lineHeight: 1.45 }}>
          Beginn oder Ende fehlt, der Beginn ist veraltet oder es gab einen Konflikt. Die Korrektur steht als Ereignis am Stempel
          (vorher, nachher, wer, wann, Grund); der Stempel bleibt unverändert.</div>
        {fehlend.map((z) => zeile(z, "offen"))}</>)}
      {altbestand.length > 0 && (<>
        <div style={{ fontSize: 13.5, fontWeight: 600, margin: "12px 0 6px" }}>
          {altbestand.length === 1 ? "1 ungeplanter Dienst ohne Prüfung (Altbestand)" : `${altbestand.length} ungeplante Dienste ohne Prüfung (Altbestand)`}</div>
        <div style={{ fontSize: 12.5, color: C.dim, marginBottom: 6, lineHeight: 1.45 }}>
          Diese Tage wurden früher ohne Prüfung als bestätigt angelegt und zählen nicht im Stundenkonto. Mit der Prüfung — Pause und
          Grund — zählt der Dienst mit der gestempelten Dauer.</div>
        {altbestand.map((z) => zeile(z, "altbestand"))}</>)}
    </div>);
}
