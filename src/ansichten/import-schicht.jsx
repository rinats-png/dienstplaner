/* ==========================================================================
   A2 — Schichtmodelle aus Datei importieren (Art `schichtzyklus`)

   Datei hochladen → Strukturvorschau und Prüfzeitraum → arbeitszeitrechtlich geprüfte Vorschau mit Wahl je Modell und je
   Zeile → ausdrückliche Bestätigung → Übernahme. Die Logik steht in src/lib/import-schicht-ablauf.js, der Transport in
   src/lib/import-schnittstelle.js; maßgeblich ist der Server (server/lib/import/schichtuebernahme.mjs). Diese Datei zeigt
   nur an.

   Keine Personendaten: Modelle erscheinen nur als „Modell #n“, Zuordnungen nur als Zeilennummer der Zuordnungstabelle
   (so liefert sie der Server). Ohne Inline-Stile und ohne Farbliterale (V4: nur Bausteine und Klassen).
   Barrierefrei: Zustände als Text, Fehler als role=alert, Ergebnis als role=status, jede Wahl mit Namen.
   ========================================================================== */
import { useEffect, useMemo, useState } from "react";
import { Card, CardHead, Btn, Sel, Inp, Field, Pill, Kpi, KpiRow } from "../ui/bausteine.jsx";
import { Sheet } from "../ui/leisten.jsx";
import { IMPORT_ACCEPT, ImportFuss } from "./import-datei.jsx";
import { erzeugeSchichtAblauf, SCHICHT_AKTION_TEXT, konfliktText, befundeText, zeitraumFehler } from "../lib/import-schicht-ablauf.js";

function Meldung({ z }) {
  return z.fehler ? <p role="alert">{z.fehler}</p> : null;
}

function Wahl({ z, a }) {
  return (
    <section aria-label="Datei wählen">
      <Meldung z={z} />
      <p>Excel-Datei (.xlsx, .xls) oder CSV/TSV-Datei mit einer Modelltabelle (Modell, Tag, Dienst; eine Zeile je Zyklustag, „-“ für frei)
        und optional einem zweiten Blatt mit Zuordnungen (Personalnummer, Modell, Beginn, Versatz). Die Datei wird nur zum Lesen an den Server
        gesendet und nicht gespeichert. Nichts wird übernommen, bevor du die geprüfte Vorschau ausdrücklich bestätigt hast.</p>
      <Field label="Datei mit Schichtmodellen">
        <input type="file" accept={IMPORT_ACCEPT} disabled={z.laeuft}
          onChange={(e) => { const d = e.target.files && e.target.files[0]; if (d) a.hochladen(d); }} />
      </Field>
      {z.laeuft && <p role="status">Datei wird gelesen …</p>}
    </section>);
}

function Struktur({ an }) {
  const zy = (an && an.zyklen) || [];
  const zu = an && an.zuordnungen;
  return (
    <Card role="region" aria-label="Erkannte Schichtmodelle">
      <CardHead right={<Pill tone={zy.some((x) => !x.pruefbar) ? "warn" : "ok"}>{an ? an.zyklenGesamt : 0} Modelle</Pill>}>Erkannte Schichtmodelle</CardHead>
      {(an && an.fehlendePflicht && an.fehlendePflicht.length > 0) && <p role="alert">Es fehlen Spalten der Modelltabelle: {an.fehlendePflicht.join(", ")}.</p>}
      <ul>{zy.map((m) => (
        <li key={m.nr}>Modell #{m.nr}: {m.laenge} Tage, {m.dienste} Dienste{m.pruefbar ? "" : " — fehlerhaft, wird nicht übernommen"}</li>))}</ul>
      {zu ? <p>Zuordnungstabelle: {zu.gesamt} Zeilen, davon {zu.uebernehmbar ?? 0} ohne Fehler und Konflikt, {zu.personen ?? 0} Personen.</p>
        : <p>Keine Zuordnungstabelle: Es werden nur Modelle angelegt.</p>}
      {an && an.unbekannteBezeichnungen && an.unbekannteBezeichnungen.length > 0
        && <p>Unbekannte Dienstbezeichnungen: {an.unbekannteBezeichnungen.length} (Zeilen {an.unbekannteBezeichnungen.flatMap((u) => u.zeilen).slice(0, 20).join(", ")}).</p>}
    </Card>);
}

function Zeitraum({ z, a }) {
  const f = zeitraumFehler(z.von, z.bis);
  return (
    <section aria-label="Prüfzeitraum">
      <Meldung z={z} />
      <Struktur an={z.analyse} />
      <p>Die Modelle und Zuordnungen werden für den Prüfzeitraum mit den Regeln des Betriebs geprüft (Ruhezeit, Dienste und Nachtdienste
        in Folge, Pause, Tagesgrenze, Ersatzruhetag, freie Sonntage, Schutzvorschriften). Ein Beginn außerhalb des Zeitraums wird nicht übernommen.</p>
      <Field label="Prüfzeitraum von">
        <Inp type="date" value={z.von} disabled={z.laeuft} onChange={(e) => a.zeitraumSetzen(e.target.value, z.bis)} />
      </Field>
      <Field label="Prüfzeitraum bis">
        <Inp type="date" value={z.bis} disabled={z.laeuft} onChange={(e) => a.zeitraumSetzen(z.von, e.target.value)} />
      </Field>
      {f && <p role="alert">{f}</p>}
      <p><Btn kind="primary" disabled={z.laeuft || !!f} onClick={() => a.pruefen()}>Prüfen und Vorschau erstellen</Btn></p>
      {z.laeuft && <p role="status">Prüfung läuft …</p>}
    </section>);
}

function WahlFeld({ label, eintrag, z, onWahl }) {
  return (
    <Sel aria-label={label} value={eintrag.wahl} disabled={z.laeuft || eintrag.erlaubt.length < 2} onChange={(e) => onWahl(e.target.value)}>
      {eintrag.erlaubt.map((x) => <option key={x} value={x}>{SCHICHT_AKTION_TEXT[x] || x}</option>)}
    </Sel>);
}

function Vorschau({ z, a }) {
  const d = z.vorschau || {};
  const p = (d.vorschau && d.vorschau.pruefung) || { modelle: [], zuordnungen: [] };
  const zl = d.zaehler || {};
  return (
    <section aria-label="Geprüfte Vorschau">
      <Meldung z={z} />
      <p>Geprüft für {d.vorschau && d.vorschau.zeitraum ? `${d.vorschau.zeitraum.von} bis ${d.vorschau.zeitraum.bis}` : "—"}. {d.hinweis}</p>
      <KpiRow min={150}>
        <Kpi label="Modelle neu" value={zl.modelleNeu ?? 0} tone="ok" />
        <Kpi label="Modelle vorhanden" value={zl.modelleVorhanden ?? 0} />
        <Kpi label="Zuordnungen neu" value={zl.zuordnungenNeu ?? 0} tone="ok" />
        <Kpi label="Noch klären" value={zl.zuordnungenKlaeren ?? 0} tone={zl.zuordnungenKlaeren ? "warn" : "ok"} />
      </KpiRow>
      <Card role="region" aria-label="Schichtmodelle">
        <CardHead>Schichtmodelle</CardHead>
        <ul>{p.modelle.map((m) => (
          <li key={m.nr}>
            <strong>Modell #{m.nr}</strong> ({m.laenge} Tage{m.vorhanden ? ", im Betrieb schon vorhanden" : ""}) — Befunde: {befundeText(m.befunde, m.befundeGesamt)}
            {m.konflikte.length > 0 && <> — {m.konflikte.map(konfliktText).join(", ")}</>}{" "}
            <WahlFeld label={`Wahl für Modell ${m.nr}`} eintrag={m} z={z} onWahl={(w) => a.modellWaehlen(m.nr, w)} />
          </li>))}</ul>
      </Card>
      {p.zuordnungen.length > 0 && (
        <Card role="region" aria-label="Zuordnungen">
          <CardHead>Zuordnungen (Zeilen der Zuordnungstabelle)</CardHead>
          <ul>{p.zuordnungen.map((r) => (
            <li key={r.datensatz}>
              <strong>Zeile {r.datensatz}</strong>{r.modellNr ? ` → Modell #${r.modellNr}` : ""} — Befunde: {befundeText(r.befunde, r.befundeGesamt)}
              {r.fehler.length > 0 && <> — Fehler: {r.fehler.join(", ")}</>}
              {r.konflikte.length > 0 && <> — {r.konflikte.map(konfliktText).join(", ")}</>}{" "}
              <WahlFeld label={`Wahl für Zeile ${r.datensatz}`} eintrag={r} z={z} onWahl={(w) => a.zeileWaehlen(r.datensatz, w)} />
            </li>))}</ul>
        </Card>)}
      <p>
        <label>
          <input type="checkbox" checked={z.bestaetigt} disabled={z.laeuft || !d.bereit} onChange={(e) => a.bestaetigtSetzen(e.target.checked)} />{" "}
          Ich habe die geprüfte Vorschau gesehen und möchte genau diese Schichtmodelle und Zuordnungen jetzt übernehmen.
        </label>
      </p>
      {!d.bereit && <p role="status">Es gibt nichts zu übernehmen. Bitte Wahlen oder Prüfzeitraum ändern.</p>}
      <p>
        <Btn kind="quiet" disabled={z.laeuft} onClick={() => a.zurueck()}>Zeitraum ändern</Btn>{" "}
        <Btn kind="primary" disabled={z.laeuft || !d.bereit || !z.bestaetigt} onClick={() => a.uebernehmen()}>Jetzt übernehmen</Btn>
      </p>
      {z.laeuft && <p role="status">Wird berechnet …</p>}
    </section>);
}

function Fertig({ z, nachUebernahme, onClose }) {
  const e = z.ergebnis || {};
  return (
    <section aria-label="Ergebnis">
      <p role="status">Übernommen: {e.modelleNeu || 0} Schichtmodelle neu, {e.zuordnungenNeu || 0} Zuordnungen für {e.personen || 0} Personen;
        {" "}{e.zuordnungenKlaeren || 0} Zeilen noch zu klären, {e.zuordnungenUebersprungen || 0} übersprungen.{e.planFristNichtUebernommen ? ` ${e.planFristNichtUebernommen} Einträge vor dem Beginn der Aufbewahrungsfrist wurden wegen der Plandatenfrist nicht übernommen.` : ""}</p>
      <p><Btn kind="primary" onClick={() => { if (nachUebernahme) nachUebernahme(e); onClose(); }}>Fertig</Btn></p>
    </section>);
}

/** Reine Anzeige zu einem Zustand des Ablaufs (auch ohne React-Zustand renderbar). */
export function ImportSchichtAnsicht({ z, a, onClose, nachUebernahme }) {
  return (<>
    {z.schritt === "wahl" && <Wahl z={z} a={a} />}
    {z.schritt === "zeitraum" && <Zeitraum z={z} a={a} />}
    {z.schritt === "vorschau" && <Vorschau z={z} a={a} />}
    {z.schritt === "fertig" && <Fertig z={z} nachUebernahme={nachUebernahme} onClose={onClose} />}
  </>);
}

/** Blatt mit Ablauf. `schnittstelle` kommt aus erzeugeImportSchnittstelle() (im Test: Testdouble). */
export function ImportSchicht({ schnittstelle, onClose, nachUebernahme }) {
  const a = useMemo(() => erzeugeSchichtAblauf(schnittstelle), [schnittstelle]);
  const [z, setZ] = useState(a.zustand());
  useEffect(() => a.abonnieren(setZ), [a]);
  const schliessen = () => { const r = a.beenden(); if (!r.zu) return; onClose(); if (r.neuLaden && nachUebernahme) nachUebernahme(); };
  return (
    <Sheet open onClose={schliessen} titel="Schichtmodelle aus Datei importieren" width={900} erledigt={z.schritt === "fertig"}>
      <ImportSchichtAnsicht z={z} a={a} onClose={onClose} nachUebernahme={nachUebernahme} />
      <ImportFuss z={z} onSchliessen={schliessen} />
    </Sheet>);
}
