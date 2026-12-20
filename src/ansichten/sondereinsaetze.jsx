/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useMemo } from "react";
import { addDays } from "../regelwerk.js";
import { C } from "../farben.js";
import { Leer, Card, CardHead, Lab, Btn, Inp, Field, H1, Pill } from "../ui/bausteine.jsx";
import { NUM } from "../ui/thema.js";
import { heute, fLang, fDatum } from "../lib/datum.js";
import { n1, zahl } from "../lib/format.js";
import { SonderKennzahlen, SonderVorlagen, sonderKennzahlen, vorlageFormular } from "../komponenten/sondereinsaetze-uebersicht.jsx";
import { Sheet } from "../ui/leisten.jsx";
import { darf } from "../lib/berechtigung.js";
import { sondereinsaetze, sondereinsatzLoeschbar } from "../lib/belastung.js";


/* ==========================================================================
   SONDEREINSÄTZE
   Außerhalb des Regelplans, mit eigener Kostenstelle.
   ========================================================================== */

/** Befund 7 (W1-Livelauf 2026-12-03): Rückfrage vor dem Löschen — Einsatz, Tag und entfallende Zuteilungen. */
export function SonderLoeschenFrage({ s, onLoeschen, onAbbrechen }) {
  const n = (s.zugeteilt || []).length;
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <p style={{ margin: 0, fontSize: 15 }}>„{s.bezeichnung}“ am {fDatum(s.datum)} löschen?</p>
      {n > 0 && <p style={{ margin: 0, fontSize: 13.5, color: C.dim }}>
        Die Zuteilung von {n} {n === 1 ? "Person" : "Personen"} entfällt.</p>}
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
        <Btn kind="quiet" onClick={onAbbrechen}>Abbrechen</Btn>
        <Btn kind="danger" onClick={() => onLoeschen(s.id)}>Löschen</Btn>
      </div>
    </div>);
}

export function Sondereinsaetze({ sitz, akt }) {
  const m = sitz.mandant;
  /* Wie Server und RECHTEMATRIX: sondereinsaetze schreiben nur Planung und Leitung (plan.edit.all); die Schichtverantwortung
     (plan.edit.unit) weist der Server ab („der Leitung vorbehalten“) — Freigabe Koordinator 2026-12-03. */
  const darfAendern = darf(sitz, "plan.edit.all");
  const [von, setVon] = useState(addDays(heute(), -30));
  const [bis, setBis] = useState(addDays(heute(), 60));
  const [neu, setNeu] = useState(false);
  const [loeschen, setLoeschen] = useState(null);
  const heuteD = heute();
  const liste = useMemo(() => sondereinsaetze(m, von, bis), [m, von, bis]);

  /* neu: false | true (leer) | Vorlage (SONDER_VORLAGEN) — die Vorlage füllt nur das Formular vor. */
  const vor = vorlageFormular(neu && neu !== true ? neu : null, heute());

  return (
    <div className="plan-kompakt se-kompakt">
      <H1 rubrik="Planung"
        sub="Einsätze außerhalb des Regelplans: Veranstaltungen, zusätzlicher Objektschutz, Begleitungen. Mit eigener Kostenstelle, weil sie gesondert berechnet werden."
        right={darfAendern && <Btn kind="primary" className="mit-plus" onClick={() => setNeu(true)}>
          Einsatz anlegen</Btn>}>
        Sondereinsätze</H1>

      {/* W5 (D14, Referenz 13): Kennzahlreihe; der Zeitraum bleibt wählbar. */}
      <SonderKennzahlen k={sonderKennzahlen(liste, von, bis)}>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 6 }}>
          <Field label="Von"><Inp type="date" value={von}
            onChange={(e) => setVon(e.target.value)} /></Field>
          <Field label="Bis"><Inp type="date" value={bis}
            onChange={(e) => setBis(e.target.value)} /></Field>
        </div>
      </SonderKennzahlen>

      <div className={darfAendern ? "uv uv-2-1" : ""}>
      <div>
      {liste.length === 0 ? (
        <Card><Leer titel="Noch keine Sondereinsätze" symbol="stern"
          text="Zum Beispiel ein Sommerfest, eine Begleitung zum Facharzt oder eine Zusatzwache. Die Stunden erscheinen getrennt im Nachweis."
          aktion={darfAendern && <Btn kind="primary" onClick={() => setNeu(true)}>Ersten Einsatz anlegen</Btn>} /></Card>
      ) : (
        <Card>
          <CardHead right={<Lab>{zahl(liste.length)}</Lab>}>Einsätze</CardHead>
          {liste.map((s, i) => (
            <div key={s.id} style={{ padding: "16px var(--pad-x)",
              borderBottom: i < liste.length - 1 ? `1px solid ${C.lineSoft}` : "none" }}>
              <div style={{ display: "flex", alignItems: "flex-start", gap: 14 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 620 }}>{s.bezeichnung}</div>
                  <div style={{ fontSize: 13, color: C.dim, marginTop: 4 }}>
                    {fLang(s.datum)} · {s.start}–{s.ende}
                    {s.ort ? ` · ${s.ort}` : ""}</div>
                  {s.kostenstelle && (
                    <div style={{ fontSize: 12.5, color: C.dim, marginTop: 4 }}>
                      Kostenstelle {s.kostenstelle}
                      {s.auftraggeber ? ` · ${s.auftraggeber}` : ""}</div>)}
                  <div style={{ display: "flex", gap: 7, marginTop: 10, flexWrap: "wrap" }}>
                    {(s.zugeteilt || []).map((pid) => {
                      const p = m.personen.find((x) => x.id === pid);
                      return p ? (
                        <Pill key={pid} size="sm">{p.nachname}, {p.vorname.slice(0, 1)}.</Pill>) : null;
                    })}
                    {!(s.zugeteilt || []).length && (
                      <Pill size="sm" tone="warn">niemand zugeteilt</Pill>)}
                  </div>
                </div>
                <div style={{ textAlign: "right", minWidth: 90 }}>
                  <div style={{ fontSize: 18, fontWeight: 600, ...NUM }}>
                    {n1(s.stunden ? s.stunden.gesamt : 0)} h</div>
                  <div style={{ fontSize: 12, color: C.dim, marginTop: 3 }}>
                    {zahl(s.stunden ? s.stunden.personen : 0)} × {n1(s.stunden ? s.stunden.jePerson : 0)} h</div>
                  {darfAendern && (() => { const l = sondereinsatzLoeschbar(s, heuteD);
                    return l.ok
                      ? <div style={{ marginTop: 8 }}><Btn size="sm" kind="quiet" onClick={() => setLoeschen(s)}
                        aria-label={`Sondereinsatz „${s.bezeichnung}“ am ${fDatum(s.datum)} löschen`}>Löschen</Btn></div>
                      : <div style={{ fontSize: 12, color: C.dim, marginTop: 8, maxWidth: 200 }}>{l.grund}</div>; })()}
                </div>
              </div>
            </div>))}
        </Card>)}
      </div>
      {darfAendern && <SonderVorlagen onUebernehmen={(v) => setNeu(v)} />}
      </div>

      {loeschen && (
        <Sheet open onClose={() => setLoeschen(null)} titel="Sondereinsatz löschen" width={460}>
          <SonderLoeschenFrage s={loeschen} onAbbrechen={() => setLoeschen(null)}
            onLoeschen={(id) => { akt.sondereinsatzLoeschen(id); setLoeschen(null); }} />
        </Sheet>)}

      {neu && (
        <Sheet open onClose={() => setNeu(false)} titel="Sondereinsatz anlegen" width={520}>
          <div style={{ display: "grid", gap: 16 }}>
            <Field label="Bezeichnung"><Inp id="se-bez" autoFocus
              defaultValue={vor.bezeichnung} placeholder="z. B. Stadtfest Absicherung" /></Field>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
              <Field label="Datum"><Inp id="se-datum" type="date" defaultValue={vor.datum} /></Field>
              <Field label="Von"><Inp id="se-start" type="time" defaultValue={vor.start} /></Field>
              <Field label="Bis"><Inp id="se-ende" type="time" defaultValue={vor.ende} /></Field>
            </div>
            <Field label="Ort"><Inp id="se-ort" placeholder="Einsatzort" /></Field>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <Field label="Kostenstelle"
                hint="Für die getrennte Abrechnung.">
                <Inp id="se-ks" placeholder="z. B. SE-2026-014" /></Field>
              <Field label="Auftraggeber"><Inp id="se-ag" placeholder="Name" /></Field>
            </div>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <Btn kind="quiet" onClick={() => setNeu(false)}>Abbrechen</Btn>
              <Btn kind="primary" onClick={() => {
                const g = (id) => (document.getElementById(id) || {}).value || "";
                if (!g("se-bez").trim()) return;
                akt.sondereinsatzAnlegen({
                  bezeichnung: g("se-bez").trim(), datum: g("se-datum"),
                  start: g("se-start"), ende: g("se-ende"), ort: g("se-ort"),
                  kostenstelle: g("se-ks"), auftraggeber: g("se-ag") });
                setNeu(false);
              }}>Anlegen</Btn>
            </div>
          </div>
        </Sheet>)}
    </div>);
}
