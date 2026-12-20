/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useMemo, useRef } from "react";
import { LoeschlaufNachweise } from "../komponenten/einsatz-auswertung.jsx";
import { vorschau as loeschVorschau, FRIST_GRENZEN, PLANDATEN_MINDEST, LOHNUNTERLAGEN_RECHTSSTATUS } from "../aufbewahrung.js";
import { heute, fDatum } from "../lib/datum.js";
import { Field, Inp, Card, CardHead, Lab, Pill, Btn, Sel } from "../ui/bausteine.jsx";

import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { Hinweisband } from "../gestalt/ansichten.jsx";
import { Icon } from "../gestalt/icons.jsx";
import { FristReihe, FristKachel, LoeschlaufRing } from "../komponenten/uebersichten-2.jsx";
import { ModulBerichtigung } from "../komponenten/modul-berichtigung.jsx";
import { LoeschKategorien, LoeschProtokoll, PlanhistorieVerwaltung, WAHL_KATEGORIEN } from "../komponenten/datenschutz-zusatz.jsx";
import { auswertungAn } from "../lib/auswertung-schalter.js";

/* Kachel je Frist (Designreferenz 41): große Zahl, darunter der Knopf „Frist ändern“; er öffnet das Feld — derselbe
   Aufruf wie bisher. Außerhalb der Ansicht definiert, damit der offene Zustand ein Neuzeichnen übersteht. */
function FristFeldKachel({ schluessel, label, hint, wert, akt }) {
  const [offen, setOffen] = useState(false);
  return (
    <FristKachel label={label} wert={wert} hint={hint}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 10 }}>
        <Btn size="sm" kind="quiet" className="frist-knopf" aria-expanded={offen} onClick={() => setOffen(!offen)}>
          {offen ? "Fertig" : "Frist ändern"}</Btn>
        {offen && (
          <Field label={`Neue Frist in Monaten (${FRIST_GRENZEN.min} bis ${FRIST_GRENZEN.max})`}>
            <Inp type="number" min={FRIST_GRENZEN.min} max={FRIST_GRENZEN.max} step="1" value={wert} autoFocus
              aria-label={`${label}: Frist ändern`}
              onChange={(e) => akt.setzeAufbewahrung(schluessel, Number(e.target.value))} />
          </Field>)}
      </div>
    </FristKachel>);
}

/* Lohnunterlagen (W9-Lohn 1): eigene Aufbewahrungsklasse mit Frist je Betrieb, ohne Vorgabe. Solange die Frist rechtlich
   nicht bestätigt ist, löscht kein Lauf daraus etwas — die Frist steht hier, wirkt aber noch nicht. Leeres Feld: nicht
   festgelegt. Eigener Knopf („Frist festlegen“), damit die drei Fristkacheln oben unverändert bleiben. */
function LohnFrist({ wert, zurueck, akt }) {
  const [offen, setOffen] = useState(false);
  return (
    <div className="karte-still" role="group" aria-label="Lohnunterlagen" style={{ display: "grid", gap: 8,
      padding: "12px 14px", borderRadius: "var(--r)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <b style={{ fontSize: 14 }}>Lohnunterlagen</b>
        <span style={{ fontSize: 13, color: C.dim, flex: "1 1 180px", minWidth: 0, ...NUM }}>
          Frist des Betriebs: {wert ? `${wert} Monate` : "nicht festgelegt"}</span>
        <Pill size="sm" tone="warn">{LOHNUNTERLAGEN_RECHTSSTATUS}</Pill>
        <Btn size="sm" kind="quiet" aria-expanded={offen} onClick={() => setOffen(!offen)}>
          {offen ? "Fertig" : "Frist festlegen"}</Btn>
      </div>
      {offen && (
        <Field label={`Frist in Monaten (${FRIST_GRENZEN.min} bis ${FRIST_GRENZEN.max}; leer: nicht festgelegt)`}>
          <Inp type="number" min={FRIST_GRENZEN.min} max={FRIST_GRENZEN.max} step="1" value={wert ?? ""} autoFocus
            aria-label="Lohnunterlagen: Frist festlegen"
            onChange={(e) => akt.setzeAufbewahrung("lohnunterlagenMonate", e.target.value === "" ? null : Number(e.target.value))} />
        </Field>)}
      <small style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.5 }}>
        Lohnzeilen, exportierte Revisionen, Korrekturfassungen und das eingefrorene Ist exportierter Monate. Bis die Frist
        rechtlich bestätigt ist, löscht kein Lauf daraus etwas. Die Anwendung gibt keine Frist vor.
        {zurueck > 0 && ` ${zurueck === 1 ? "1 Eintrag" : `${zurueck} Einträge`} jenseits der Plandatenfrist zurückgehalten.`}</small>
    </div>);
}

/* ========================== DATENSCHUTZBETRIEB ========================== */
export function Datenschutz({ sitz, akt }) {
  const m = sitz.mandant;
  const [pid, setPid] = useState("");
  const [sichert, setSichert] = useState(false);
  const sichertRef = useRef(false);
  /* F23: Löschlauf je Kategorie (nur, wenn der Server es anbietet); Vorgabe: alle. */
  const [wahl, setWahl] = useState([...WAHL_KATEGORIEN]);
  const kategorien = auswertungAn("loeschlaufKategorien");
  /* Vorschau und Ausführung rechnen mit demselben Code. Was hier steht, ist
     genau das, was der Knopf tut — keine zweite Zählung, die abweichen kann. */
  const v = useMemo(() => loeschVorschau(m, heute()), [m]);
  const f = v.stichtage.fristen;

  const Posten = ({ zahl, was, ab }) => (
    <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", padding: "7px 0",
      borderBottom: `1px solid ${C.lineSoft}` }}>
      <span style={{ fontSize: 15, fontWeight: 640, minWidth: 44, textAlign: "right",
        color: zahl ? C.text : C.dim, ...NUM }}>{zahl}</span>
      <span style={{ fontSize: 13.5, flex: "1 1 160px", minWidth: 0, overflowWrap: "anywhere" }}>{was}</span>
      <span style={{ fontSize: 12, color: C.dimmer, ...NUM }}>vor {fDatum(ab)}</span>
    </div>);

  /* Designreferenz 41 (W4-Abgleich): oben die drei Fristen als eigene Kacheln über die volle Breite, darunter zwei
     gleich breite Karten — Löschlauf und Auskunft nach Artikel 15 — mit Symbolfeld und Unterzeile im Kopf. Inhalt und
     Aufrufe unverändert; der Erklärtext zu Artikel 17 steht als leise Zeile unten (W70). */
  return (
    <div className="ds-raster">
      <FristReihe>
        <FristFeldKachel akt={akt} schluessel="plandatenMonate" wert={f.plandatenMonate}
          label="Plandaten"
          hint={`§ 16 Abs. 2 ArbZG verlangt mindestens ${PLANDATEN_MINDEST} Monate.`} />
        <FristFeldKachel akt={akt} schluessel="stammdatenMonate" wert={f.stammdatenMonate}
          label="Stammdaten nach Austritt"
          hint="Danach anonymisiert, nicht gelöscht." />
        <FristFeldKachel akt={akt} schluessel="gruendeMonate" wert={f.gruendeMonate}
          label="Abwesenheitsgründe"
          hint="Gesundheitsangaben nach Artikel 9 DSGVO." />
      </FristReihe>
      {v.warnung && <Hinweisband ton="danger" style={{ boxShadow: "none", marginBottom: 0 }}>{v.warnung}</Hinweisband>}

      <div className="ds-zwei">
      <Card>
        <CardHead right={v.gesamt ? <Pill size="sm" tone="warn">{`${v.gesamt} fällig`}</Pill> : null}>
          <span className="kartenkopf"><span className={`symbolfeld klein ${v.gesamt ? "warn" : "a2"}`}><Icon n={v.gesamt ? "warnung" : "haken"} size={17} /></span>
            <span>Löschlauf<small>von Hand ausgelöst · die Vorschau rechnet wie der Lauf</small></span></span></CardHead>
        <div style={{ padding: "var(--pad-y) var(--pad-x) calc(var(--pad-y) + 8px)", display: "grid", gap: 18 }}>
          <LoeschlaufRing gesamt={v.gesamt} zuletzt={f.zuletztGeraeumt ? fDatum(f.zuletztGeraeumt) : null} />
          <LoeschlaufNachweise sitz={sitz} stand={m} />
          <div>
            {v.gesamt === 0
              ? <div role="status" style={{ fontSize: 13, color: C.dim }}>
                  Nichts über der Frist. Alle Aufbewahrungsfristen sind eingehalten.</div>
              : (<div>
                {v.personen.length > 0 && <Posten zahl={v.personen.length} ab={v.stichtage.stamm}
                  was={`${v.personen.length === 1 ? "Person wird" : "Personen werden"} anonymisiert — Name, Kontakt und Schutzangaben`} />}
                {v.planSumme > 0 && <Posten zahl={v.planSumme} ab={v.stichtage.plan}
                  was="Plan-, Zeit- und Stempeleinträge werden gelöscht" />}
                {v.aenderungen > 0 && <Posten zahl={v.aenderungen} ab={v.stichtage.plan}
                  was="Änderungsvermerke werden gelöscht" />}
                {v.gruende > 0 && <Posten zahl={v.gruende} ab={v.stichtage.grund}
                  was="Abwesenheitsgründe werden entfernt — Art und Zeitraum bleiben" />}
                <LoeschKategorien v={v} wahl={wahl} setWahl={setWahl} />
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 14 }}>
                  <Btn kind="danger" disabled={kategorien && wahl.length === 0}
                    onClick={() => akt.loeschlauf(kategorien ? wahl : undefined)}>Löschlauf ausführen</Btn>
                  <Btn kind="quiet" disabled={sichert} aria-busy={sichert ? "true" : undefined} onClick={async () => {
                    if (sichertRef.current) return;
                    sichertRef.current = true;
                    setSichert(true);
                    try { await akt.sicherungAnlegen(); }
                    catch { /* Fehler meldet akt.sicherungAnlegen über Toast/Banner */ }
                    finally { sichertRef.current = false; setSichert(false); }
                  }}>{sichert ? "Wird gesichert …" : "Vorher sichern"}</Btn>
                </div>
              </div>)}
          </div>

          {v.personen.length > 0 && (
            <div>
              <Lab style={{ marginBottom: 8 }}>Einzeln anonymisieren</Lab>
              {v.personen.map((p) => (
                <div key={p.id} className="karte-still" style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap",
                  padding: "10px 13px", marginBottom: 7, borderRadius: "var(--r)" }}>
                  <span style={{ fontSize: 13.5, flex: "1 1 160px", minWidth: 0, overflowWrap: "anywhere" }}>{p.nachname}, {p.vorname}</span>
                  <span style={{ fontSize: 12, color: C.dim, ...NUM }}>ausgetreten {fDatum(p.austritt)}</span>
                  <Btn size="sm" kind="danger" onClick={() => akt.anonymisiere(p.id)}>Anonymisieren</Btn>
                </div>))}
            </div>)}
        </div>
      </Card>

      <Card>
        <CardHead><span className="kartenkopf"><span className="symbolfeld klein a1"><Icon n="person" size={17} /></span>
          <span>Datenauskunft nach Artikel 15<small>vollständige Aufstellung als Datei</small></span></span></CardHead>
        <div style={{ padding: "var(--pad-y) var(--pad-x) calc(var(--pad-y) + 8px)", display: "grid", gap: 12 }}>
          <Field label="Person">
            <Sel value={pid} onChange={(e) => setPid(e.target.value)} aria-label="Person für die Datenauskunft" style={{ width: "100%", maxWidth: "100%" }}>
              <option value="">— Person wählen —</option>
              {m.personen.map((p) => <option key={p.id} value={p.id}>{p.nachname}, {p.vorname}</option>)}</Sel>
          </Field>
          <Btn type="button" kind="primary" disabled={!pid} onClick={() => akt.datenauskunft(pid)}><Icon n="export" size={16} />Auskunft erzeugen</Btn>
          <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.5 }}>
            Vollständige Aufstellung aller zu einer Person gespeicherten Daten, als Datei zur Aushändigung.</div>
        </div>
      </Card>
      </div>
      {/* W36 (Referenz 41): Löschlauf und Auskunft stehen wie in der Referenz direkt unter den Fristen; die Lohnunterlagen
          (eigene Aufbewahrungsklasse, in der Referenz nicht gezeigt) folgen darunter. Inhalt und Aufruf unverändert. */}
      <LohnFrist wert={f.lohnunterlagenMonate} zurueck={v.lohnunterlagenZurueckgehalten} akt={akt} />
      <PlanhistorieVerwaltung m={m} akt={akt} />
      <LoeschProtokoll m={m} />
      {/* W81 F9 (CENTRIC_BERICHTIGUNG_NACHTRAG): Berichtigung nach Art. 16 als Nachtrag — nur, wenn der Server den Weg anbietet. */}
      <ModulBerichtigung m={m} akt={akt} />
      {/* W70 (Referenz 41): Erklärungen, die vorher im Untertitel und in den Fristkacheln standen, als leise Zeilen unten —
          die Kacheln tragen wie die Referenz nur eine kurze Zeile; kein Inhalt entfällt. */}
      <p className="ds-notiz">
        Plandaten sind Schichten, Zeiten und Stempelungen. Nach der Stammdatenfrist wird eine Person anonymisiert, nicht
        gelöscht — sonst zerfallen alte Pläne. Freitexte zu Abwesenheiten sind Gesundheitsangaben und werden am kürzesten
        aufbewahrt.
      </p>
      <p className="ds-notiz">
        Artikel 17 DSGVO verlangt, dass personenbezogene Daten gelöscht werden,
        sobald der Zweck entfällt. Drei Fristen, drei verschiedene Eingriffe —
        und alle drei sind hier nachrechenbar, bevor etwas geschieht. Was hier steht, ist nachgerechnet — die Vorschau
        benutzt denselben Code wie die Ausführung.
      </p>
    </div>);
}
