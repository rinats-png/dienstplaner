/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useEffect } from "react";
import { darf } from "../lib/berechtigung.js";
import { istUngeplant } from "../istdaten.js";
import { personTag } from "../lib/fachlogik.js";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { fKurz, uhrzeitText } from "../lib/datum.js";
import { Pill, Btn } from "../ui/bausteine.jsx";
import { MARKIERUNG_TEXT, endeFehlt } from "../stempelvorgang.js";
import { zweitesPaarFehltPruefer, konfliktUngeklaert } from "../../server/lib/modul-stempelabschnitt.mjs";
import { ZeitFormular, monatGesperrt } from "./korrekturen.jsx";
import { zweiterAbschnittLage } from "../../server/lib/schutzpruefung.mjs";
import { pauseZuLang } from "../../server/lib/zeitregeln.mjs";
import { istZweiterAbschnittFehler } from "../../server/lib/zeiterfassung.mjs";
import * as SP from "../speicher.js";
import { ruheHinweiseIst } from "../lib/ruhe-ist.js";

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
  const fehlend = [], laufend = [], altbestand = [];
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
    /* Wer gerade eingestempelt ist, braucht keine Korrektur: laufender Abschnitt ohne weiteren Befund (dieselbe 20-Stunden-Grenze
       wie „Ende fehlt“). Er steht für sich, „Korrigieren“ bleibt erreichbar. */
    const abschnitt = e.ende ? a2 : e;
    const laeuft = !!e.start && !!abschnitt && !!abschnitt.start && !abschnitt.ende && !endeFehlt(datum, abschnitt) && !fehlt2
      && !marken.includes("KONFLIKT") && !marken.includes("START_VERALTET") && !marken.includes("START_FEHLT")
      && !(ist && String(ist.grund || "").startsWith("GETEILT_PRUEFEN"));
    if (offenerFall && !(ist && ist.bestaetigt === true && ist.korrigiert === true && !konfliktUngeklaert(e))) (laeuft ? laufend : fehlend).push({ pid, datum, e, ist, fehlt2 });
    const person = m.personen.find((q) => String(q.id) === String(pid));
    /* WP-14b (M3): auch eine früher korrigierte Ist-Zeit ohne Marke — sie zählte nie (DAUER_NULL-Tag ohne Plan). */
    if (marken.includes("UNGEPLANTER_DIENST") && ist && ist.bestaetigt === true && !istUngeplant(ist)
        && person && !personTag(m, person, datum).dienstId) altbestand.push({ pid, datum, e, ist });
  }
  fehlend.sort((a, b) => b.datum.localeCompare(a.datum));
  laufend.sort((a, b) => b.datum.localeCompare(a.datum));
  altbestand.sort((a, b) => b.datum.localeCompare(a.datum));
  if (!fehlend.length && !laufend.length && !altbestand.length) return null;
  const zeile = ({ pid, datum, e, ist, fehlt2 }, art) => {
    const kennung = `${art}|${pid}|${datum}`;
    const zu = monatGesperrt(m, datum);
    const eigen = !!sitz.person && String(sitz.person.id) === String(pid);
    return (
      <div key={kennung} style={{ padding: "6px 0", borderTop: `1px solid ${C.lineSoft}` }}>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
          <span style={{ minWidth: 200, ...NUM }}>{name(pid)} · {fKurz(datum)}</span>
          <span style={{ ...NUM }}>Stempel {uhrzeitText(e.start)}–{uhrzeitText(e.ende)}{e.abschnitt2 ? ` · ${uhrzeitText(e.abschnitt2.start)}–${uhrzeitText(e.abschnitt2.ende)}` : ""}</span>
          {ist && ist.bestaetigt !== true && String(ist.grund || "").startsWith("GETEILT_PRUEFEN") && <Pill size="sm" tone="warn">{MARKIERUNG_TEXT.GETEILT_PRUEFEN}</Pill>}
          {fehlt2 && <Pill size="sm" tone="warn">zweites Stempelpaar fehlt</Pill>}
          {ist && ist.bestaetigt && <span style={{ color: C.dim, ...NUM }}>gilt {uhrzeitText(ist.start)}–{uhrzeitText(ist.ende)}</span>}
          {(e.markierungen || []).map((x) => <Pill key={x} size="sm" tone="warn">{MARKIERUNG_TEXT[x] || x}</Pill>)}
          {art === "altbestand" && <Pill size="sm" tone="warn">früher ohne Prüfung bestätigt — zählt nicht</Pill>}
          {darfKorrigieren && akt && (zu
            ? <Pill size="sm" tone="neutral">Monat abgeschlossen — Korrektur nur nach Wiederöffnen durch die Leitung</Pill>
            : eigen
              ? <Pill size="sm" tone="neutral">Eigene Zeit — korrigiert eine andere Person</Pill>
              : offen !== kennung && <Btn size="sm" onClick={() => setOffen(kennung)}>{art === "altbestand" ? "Prüfen und bestätigen" : "Korrigieren"}</Btn>)}
        </div>
        {offen === kennung && !zu && !eigen && fehlt2 && <div style={{ fontSize: 12.5, color: C.dim, margin: "6px 0", lineHeight: 1.45 }}>{ZWEITES_FEHLT_HINWEIS}</div>}
        {offen === kennung && !zu && !eigen && (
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
      {laufend.length > 0 && (<>
        <div style={{ fontSize: 13.5, fontWeight: 600, margin: "12px 0 6px" }}>
          {laufend.length === 1 ? "1 Stempel läuft noch" : `${laufend.length} Stempel laufen noch`}</div>
        <div style={{ fontSize: 12.5, color: C.dim, marginBottom: 6, lineHeight: 1.45 }}>
          Noch nicht ausgestempelt. Korrigieren nur, wenn die Person das Ende nicht mehr selbst stempelt.</div>
        {laufend.map((z) => zeile(z, "offen"))}</>)}
      {altbestand.length > 0 && (<>
        <div style={{ fontSize: 13.5, fontWeight: 600, margin: "12px 0 6px" }}>
          {altbestand.length === 1 ? "1 ungeplanter Dienst ohne Prüfung (Altbestand)" : `${altbestand.length} ungeplante Dienste ohne Prüfung (Altbestand)`}</div>
        <div style={{ fontSize: 12.5, color: C.dim, marginBottom: 6, lineHeight: 1.45 }}>
          Diese Tage wurden früher ohne Prüfung als bestätigt angelegt und zählen nicht im Stundenkonto. Mit der Prüfung — Pause und
          Grund — zählt der Dienst mit der gestempelten Dauer.</div>
        {altbestand.map((z) => zeile(z, "altbestand"))}</>)}
    </div>);
}

/**
 * Prüfung vor der Korrektur eines Falls aus dem Altbestand: null oder der Fehlertext. Ohne Stempel geht die Zeit über das
 * allgemeine Speichern — dann vorab dieselbe Prüfung wie der Server, auch über Mitternacht: Eine erst beim Speichern
 * abgewiesene Zeit bliebe im Bestand stehen und hielte jedes weitere Speichern auf. Mit Stempel prüft die Stempelkorrektur
 * selbst und antwortet sofort; dort genügt die Lage.
 */
export function nachholFehler(datum, v, { m, personId } = {}) {
  const z = v.zweiterAbschnitt;
  if (z) {
    const ist = { start: v.start, ende: v.ende, zweiterAbschnitt: z };
    if (m && !(m.einstempeln || {})[`${personId}|${datum}`]) {
      const grund = istZweiterAbschnittFehler(m, personId, datum, ist);
      if (grund) return grund;
    } else if (!zweiterAbschnittLage(ist))
      return "Der zweite Abschnitt muss hinter dem ersten liegen, ohne Überschneidung, höchstens 24 Stunden insgesamt.";
  }
  if (v.pause !== "" && v.pause !== undefined) {
    const p = Number(v.pause);
    if (!(Number.isInteger(p) && p >= 0 && p <= 180) || pauseZuLang(v.start, v.ende, p, datum, z))
      return "Die Pause in Minuten angeben (0 bis 180), kürzer als die Anwesenheit.";
  }
  return null;
}

/**
 * GD2-Altbestand für Leitung und Planung: freigegebene „abweichend“-Angaben, denen der zweite Abschnitt fehlt. Die Fälle
 * erkennt der Server (nur lesend, alle Monate); korrigiert wird über `bestaetigeZeit` (mit Stempel: Stempelkorrektur).
 * Ohne Fälle erscheint nichts.
 */
export function ZweiterAbschnittOffen({ sitz, akt, start = [] }) {
  const m = sitz.mandant;
  const [faelle, setFaelle] = useState(start);      // start: nur für die Prüfung der Liste
  const [offen, setOffen] = useState(null);
  const darfKorrigieren = darf(sitz, "staff.edit") && !!akt && !!akt.bestaetigeZeit;
  useEffect(() => {
    if (!darfKorrigieren) return undefined;
    let da = true;
    SP.zweiterAbschnittOffen()
      .then((f) => { if (da) setFaelle(Array.isArray(f) ? f.filter((x) => x && typeof x === "object") : []); })
      .catch(() => { if (da) setFaelle([]); });
    return () => { da = false; };
  }, [darfKorrigieren, m.id]);
  /* Was inzwischen hier korrigiert wurde, fällt sofort weg (der Stand des Servers folgt mit dem Speichern). */
  const zeigen = !darfKorrigieren || !Array.isArray(faelle) ? [] : faelle.filter((f) => {
    if (!f || typeof f !== "object") return false;
    const e = (m.erfassung || {})[`${f.personId}|${f.datum}`];
    return !!e && e.korrigiert !== true && !e.zweiterAbschnitt;
  });
  if (!zeigen.length) return null;
  return (
    <div className="zeilenkacheln">
      <b>{zeigen.length === 1 ? "1 freigegebene Zeit ohne zweiten Abschnitt" : `${zeigen.length} freigegebene Zeiten ohne zweiten Abschnitt`}</b>
      <div className="plaus-hinweis">Geteilter Dienst: Diese abweichenden Angaben wurden mit nur einem Abschnitt freigegeben, die Ist-Stunden
        sind womöglich zu niedrig. Beim Korrigieren den zweiten Abschnitt eintragen — beide Felder leer lassen, wenn er nicht gearbeitet wurde.</div>
      {zeigen.map((f) => {
        const person = m.personen.find((q) => String(q.id) === f.personId);
        const kennung = `${f.personId}|${f.datum}`;
        const zu = monatGesperrt(m, f.datum);
        const eigen = !!sitz.person && String(sitz.person.id) === f.personId;
        return (
          <div key={kennung}>
            <div className="zeilenkachel">
              <span>{person ? `${person.vorname} ${person.nachname}` : f.personId} · {fKurz(f.datum)} · erfasst {uhrzeitText(f.start)}–{uhrzeitText(f.ende)}
                {" "}· zweiter Abschnitt laut Plan {uhrzeitText(f.plan.start)}–{uhrzeitText(f.plan.ende)}</span>
              {zu ? <Pill size="sm" tone="neutral">Monat abgeschlossen — Korrektur nur nach Wiederöffnen durch die Leitung</Pill>
                : eigen ? <Pill size="sm" tone="neutral">Eigene Zeit — korrigiert eine andere Person</Pill>
                  : offen !== kennung && <Btn size="sm" onClick={() => setOffen(kennung)}>Korrigieren</Btn>}
            </div>
            {offen === kennung && !zu && !eigen && (
              <ZeitFormular start={f.start} ende={f.ende} pause={f.pause === undefined ? "" : f.pause} zweiter={{ start: "", ende: "" }}
                knopf="Korrektur speichern" onAbbrechen={() => setOffen(null)}
                onSenden={async (v) => {
                  const fehler = nachholFehler(f.datum, v, { m, personId: f.personId });
                  if (fehler) return { fehler };
                  if (await akt.bestaetigeZeit(person ? person.id : f.personId, f.datum, v.start, v.ende, v.grund, v.zweiterAbschnitt, v.pause) !== false)
                    setOffen(null);
                  return undefined;
                }} />)}
          </div>);
      })}
    </div>);
}

/* Ruhezeit aus den erfassten Zeiten (src/lib/ruhe-ist.js): reiner Hinweis in den Stempelbefunden, ohne Knopf und ohne Sperre. */
const dauerText = (stunden) => { const min = Math.round(stunden * 60); return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")} min`; };

export function RuheHinweise({ sitz, ym }) {
  const m = sitz.mandant;
  const liste = ruheHinweiseIst(m, ym);
  if (!liste.length) return null;
  const name = (pid) => { const x = m.personen.find((q) => String(q.id) === String(pid)); return x ? `${x.vorname} ${x.nachname}` : pid; };
  return (
    <div style={{ padding: "14px 18px", borderBottom: `1px solid ${C.lineSoft}` }}>
      <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 6 }}>
        {liste.length === 1 ? "1 Hinweis zur Ruhezeit" : `${liste.length} Hinweise zur Ruhezeit`}</div>
      <div style={{ fontSize: 12.5, color: C.dim, marginBottom: 6, lineHeight: 1.45 }}>
        Zwischen den erfassten Zeiten liegen weniger als 11 Stunden (§ 5 ArbZG). Nur ein Hinweis: Nichts wird gesperrt oder
        geändert. „vorläufig“: Mindestens eine der Zeiten gilt noch nicht als Ist-Zeit. Auch ohne diesen Vermerk kann eine Zeit ungeprüft sein.</div>
      {liste.map((h) => (
        <div key={`${h.personId}|${h.tag}`} style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", padding: "5px 0", borderTop: `1px solid ${C.lineSoft}` }}>
          <span style={{ minWidth: 200, ...NUM }}>{name(h.personId)}</span>
          <span style={{ ...NUM }}>{fKurz(h.vorTag)} bis {h.bis} · {fKurz(h.tag)} ab {h.ab} · {dauerText(h.stunden)} Ruhe</span>
          {h.vorlaeufig && <Pill size="sm" tone="warn">vorläufig</Pill>}
          {h.abs2 && <span style={{ fontSize: 12.5, color: C.dim }}>{h.abs2}</span>}
        </div>))}
    </div>);
}
