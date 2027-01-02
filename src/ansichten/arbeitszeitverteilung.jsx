/* ==========================================================================
   ARBEITSZEITVERTEILUNG IN DER PERSONALAKTE (Betreiberentscheidung 2026-12-12 Nr. 1)

   Der Konfigurationsweg für Beschäftigte ohne feste Schichtfolge: Arbeitstage,
   optional Stunden je Tag, gültig ab einem Tag. Daraus rechnet das Stundenkonto
   die Gutschrift bei Urlaub und Krankheit (server/lib/arbeitszeitverteilung.mjs).
   Ohne Eintrag bleibt der Fall ungeklärt und wird gezeigt — nie still 0 h und
   nie ein unterstelltes Fünftel. Gespeichert wird nur auf ausdrücklichen Klick.
   ========================================================================== */
import { useState } from "react";
import { heute, fKurz, DOW } from "../lib/datum.js";
import { AZV_FELD, azvEintraege, azvEintragFehler, azvAm, azvStunden, azvWochensumme, anspruchVorschlag, urlaubsReferenz, gutschriftGrundlage, nurFreieFolge } from "../../server/lib/arbeitszeitverteilung.mjs";
import { ohneSchichtfolge } from "../../server/lib/fachpruefung.mjs";
import { entgeltStatus } from "../../server/lib/engine/abwesenheitsarten.mjs";
import { abwArt } from "../lib/fachlogik.js";
import { darf } from "../lib/berechtigung.js";
import { Lab, Field, Inp, Btn } from "../ui/bausteine.jsx";
import { Hinweisband } from "../gestalt/ansichten.jsx";
import { Icon } from "../gestalt/icons.jsx";
import { n1 } from "../lib/format.js";
import { C } from "../farben.js";

/** Kurztext eines Eintrags: „Mo, Mi, Fr · je 8 h“ bzw. „Mo 8 h, Di 4 h“. */
export function azvText(e, wochenstunden) {
  const tage = [...e.tage].sort((a, b) => a - b);
  if (e.stunden) return tage.map((t) => `${DOW[t]} ${n1(e.stunden[String(t)])} h`).join(", ");
  const h = azvStunden(e, wochenstunden, tage[0]);
  return `${tage.map((t) => DOW[t]).join(", ")} · ${h === null ? "Stunden offen (Wochenstunden fehlen)" : `je ${n1(h)} h (${n1(wochenstunden)} h / ${tage.length} Tage)`}`;
}

export const HINWEIS_OHNE_VERTEILUNG = "Ohne Arbeitszeitverteilung wird nichts gutgeschrieben. Bitte in der Personalakte unter „Arbeitszeitverteilung“ die Arbeitstage hinterlegen.";
export const HINWEIS_NUR_FREI = "Die Schichtfolge enthält nur freie Tage: Ohne Arbeitszeitverteilung werden bei Urlaub und Krankheit keine Stunden gutgeschrieben und keine Urlaubstage gezählt. Bitte in der Personalakte unter „Arbeitszeitverteilung“ die Arbeitstage hinterlegen.";

/** Warum eine bezahlte Abwesenheit ab diesem Tag nichts gutschreibt (oder null). Nur Anzeige, keine Rechenregel. */
export function gutschriftHinweis(m, p, d) {
  if (gutschriftGrundlage(m, p, d).offen) return HINWEIS_OHNE_VERTEILUNG;
  return !ohneSchichtfolge(m, p, d) && nurFreieFolge(m, p, d) && !azvAm(p, d) ? HINWEIS_NUR_FREI : null;
}

/** Nur für Rollen mit staff.edit: Sie bekommen die Arbeitszeitverteilung; anderen fehlt das Feld und der Hinweis wäre falsch. */
export function OhneGutschriftHinweis({ sitz, m, p, art, von }) {
  if (!p || !von || !darf(sitz, "staff.edit") || (art && entgeltStatus(abwArt(art)) !== "bezahlt")) return null;
  const text = gutschriftHinweis(m, p, von);
  return text ? <Hinweisband ton="warn" titel="Keine Gutschrift" style={{ flexBasis: "100%", margin: "10px 0" }}>{text}</Hinweisband> : null;
}

export function ArbeitszeitverteilungKarte({ m, p, akt, jahr = Number(heute().slice(0, 4)) }) {
  const [ab, setAb] = useState(heute());
  const [tage, setTage] = useState(/** @type {number[]} */ ([]));
  const [jeTag, setJeTag] = useState(false);
  const [stunden, setStunden] = useState(/** @type {Record<string, string>} */ ({}));
  const [fehler, setFehler] = useState(/** @type {string | null} */ (null));
  const liste = azvEintraege(p);
  const jetzt = azvAm(p, heute());
  const ohneFolge = ohneSchichtfolge(m, p, heute()) || nurFreieFolge(m, p, heute());
  const summe = jetzt ? azvWochensumme(jetzt, p.wochenstunden) : null;

  const umschalten = (i) => { setFehler(null); setTage(tage.includes(i) ? tage.filter((x) => x !== i) : [...tage, i].sort((a, b) => a - b)); };
  const hinterlegen = () => {
    const e = { ab, tage, ...(jeTag ? { stunden: Object.fromEntries(tage.map((t) => [String(t), Number(String(stunden[String(t)] ?? "").replace(",", "."))])) } : {}) };
    const f = azvEintragFehler(e);
    if (f) return setFehler(f);
    if (liste.some((x) => x.ab === ab)) return setFehler("Ab diesem Tag gilt schon ein Eintrag. Bitte zuerst entfernen.");
    akt.setzePerson(p.id, AZV_FELD, [...liste, e].sort((a, b) => (a.ab < b.ab ? -1 : 1)));
    setTage([]); setStunden({}); setJeTag(false); setFehler(null);
  };
  const entfernen = (x) => {
    const rest = liste.filter((e) => e !== x);
    akt.setzePerson(p.id, AZV_FELD, rest.length ? rest : null);
  };

  return (
    <div data-azv="" className="azv-kompakt">
      <Lab style={{ marginBottom: 8 }}>Arbeitszeitverteilung</Lab>
      {ohneFolge && !jetzt && (
        <Hinweisband ton="warn" titel="Arbeitszeitverteilung nicht hinterlegt" style={{ marginBottom: 10 }}>
          {gutschriftHinweis(m, p, heute()) === HINWEIS_NUR_FREI ? HINWEIS_NUR_FREI : "Diese Person folgt keiner Schichtfolge. Ohne hinterlegte Arbeitstage ist offen, ob an einem Urlaubs- oder Krankheitstag Arbeitspflicht bestand — das Stundenkonto schreibt dafür nichts gut und meldet den Fall in der Prüfung."}
        </Hinweisband>)}
      <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.5, marginBottom: 10 }}>
        {ohneFolge
          ? "Gilt für Urlaub und Krankheit: An hinterlegten Arbeitstagen werden die Stunden des Tages gutgeschrieben (weicht die Summe der hinterlegten Stunden von den Wochenstunden ab: im Verhältnis der Wochenstunden), an anderen Tagen und an Feiertagen nichts. Ein Fünftel der Wochenstunden je Tag nur bei hinterlegten fünf Tagen."
          : "Diese Person folgt derzeit einer Schichtfolge; die Gutschrift richtet sich nach ihr (Wochenstunden geteilt durch die Arbeitstage der Folge je Woche). Hinterlegte Arbeitstage begrenzen die Urlaubstage auf Tage mit Arbeitspflicht (zum Beispiel Teilzeit Montag bis Mittwoch) und gelten an Tagen ohne Schichtfolge auch für die Gutschrift."}
      </div>
      {liste.length > 0 && (
        <ul style={{ listStyle: "none", padding: 0, margin: "0 0 12px", display: "grid", gap: 6 }}>
          {liste.map((x) => (
            <li key={x.ab} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 13.5 }}>
              <span style={{ flex: 1, minWidth: "min(220px, 100%)" }}>ab {fKurz(x.ab)}: {azvText(x, p.wochenstunden)}{x === jetzt ? " (gilt heute)" : ""}</span>
              <Btn size="sm" kind="quiet" onClick={() => entfernen(x)}>Entfernen</Btn>
            </li>))}
        </ul>)}
      {jetzt && summe !== null && Number.isFinite(Number(p.wochenstunden)) && Math.abs(summe - Number(p.wochenstunden)) > 0.01 && (
        <div role="status" style={{ fontSize: 12.5, color: C.warn, marginBottom: 10 }}>
          Die Tagesstunden ergeben {n1(summe)} h je Woche, vertraglich sind {n1(p.wochenstunden)} h hinterlegt. Bitte prüfen.
        </div>)}
      {(() => {
        /* Entscheidung 2026-12-12 Nr. 2: Vorbelegung nach Arbeitstagen nur als Vorschlag; übernommen wird nur auf Klick. */
        const vs = anspruchVorschlag(m, p, jahr);
        if (!vs || vs.anspruch === null) return null;
        const gleich = typeof p.urlaubsanspruch === "number" && Math.abs(p.urlaubsanspruch - vs.anspruch) < 0.005;
        return (
          <div role="status" style={{ fontSize: 12.5, color: gleich ? C.dim : C.warn, lineHeight: 1.5, marginBottom: 10, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ flex: 1, minWidth: "min(220px, 100%)" }}>
              Urlaubsanspruch {jahr} nach Arbeitstagen: {n1(vs.anspruch)} Tage ({vs.tage} Tage je Woche; Referenz {n1(urlaubsReferenz(m))} Tage bei fünf Tagen).
              {" "}Hinterlegt: {typeof p.urlaubsanspruch === "number" ? `${n1(p.urlaubsanspruch)} Tage` : "nichts"}.
              {!Number.isInteger(vs.anspruch) && " Bruchteil: eine Rundungsregel ist nicht festgelegt — bitte selbst entscheiden."}
              {vs.wechsel && " Die Arbeitstage ändern sich im Jahr: eine anteilige Rechnung macht CENTRIC nicht, bitte Anspruch prüfen."}
              {typeof p.urlaubsanspruchJahr?.[jahr] === "number" && ` Für ${jahr} gilt der übernommene Anspruch von ${n1(p.urlaubsanspruchJahr[jahr])} Tagen.`}
            </span>
            {!gleich && <Btn size="sm" onClick={() => akt.setzePerson(p.id, "urlaubsanspruch", vs.anspruch)}>Anspruch übernehmen</Btn>}
          </div>);
      })()}
      <div style={{ display: "grid", gap: 10 }}>
        <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }} role="group" aria-label="Arbeitstage für neuen Eintrag">
          {DOW.map((wt, i) => {
            const an = tage.includes(i);
            return <button key={i} type="button" onClick={() => umschalten(i)} className="btn btn-sm" aria-pressed={an}
              style={{ background: an ? C.lineSoft : C.bg, color: an ? C.text : C.dimmer, fontWeight: 600, minWidth: 44 }}>
              {an && <Icon n="haken" size={13} strokeWidth={2.4} />}{wt}</button>; })}
        </div>
        <label style={{ display: "flex", gap: 9, alignItems: "center", fontSize: 13.5, cursor: "pointer" }}>
          <input type="checkbox" checked={jeTag} onChange={(e) => setJeTag(e.target.checked)} />
          Unterschiedliche Stunden je Tag</label>
        {jeTag && tage.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(90px, 1fr))", gap: 8 }}>
            {tage.map((t) => (
              <Field key={t} label={`${DOW[t]} (h)`}>
                <Inp type="number" step="0.25" min="0" value={stunden[String(t)] ?? ""}
                  onChange={(e) => { setFehler(null); setStunden({ ...stunden, [String(t)]: e.target.value }); }} /></Field>))}
          </div>)}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 160px), 1fr))", gap: 12, alignItems: "end" }}>
          <Field label="Gilt ab" hint="Ein späterer Eintrag löst den früheren ab. Abgeschlossene Monate bleiben unverändert.">
            <Inp type="date" value={ab} onChange={(e) => { setFehler(null); setAb(e.target.value); }} /></Field>
          <Btn onClick={hinterlegen} disabled={!tage.length}>Hinterlegen</Btn>
        </div>
        {fehler && <div role="alert" style={{ color: C.danger, fontSize: 13, fontWeight: 600 }}>{fehler}</div>}
      </div>
    </div>
  );
}
