/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState } from "react";
import { darf } from "../lib/berechtigung.js";
import { H1, Btn, Card, Leer, Pill, Field, Inp, Schalter } from "../ui/bausteine.jsx";
import { Abschnittskopf } from "../gestalt/ansichten.jsx";
import { heute, fDatum } from "../lib/datum.js";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { Sheet } from "../ui/leisten.jsx";
import { useEntwurf } from "../ui/dialogfokus.js";
import { Icon } from "../gestalt/icons.jsx";
import { addDays } from "../regelwerk.js";

/* ============================ SCHWARZES BRETT ========================== */
export function SchwarzesBrett({ sitz, akt }) {
  const m = sitz.mandant;
  const [neu, setNeu] = useState(false);
  const [f, setF, leeren] = useEntwurf({ titel: "", text: "", wichtig: false, bis: "" });
  const darfSchreiben = darf(sitz, "staff.edit") || darf(sitz, "org.edit");
  const eintraege = (m.aushang || []).slice().sort((a, b) => (a.wichtig === b.wichtig ? 0 : a.wichtig ? -1 : 1));

  return (
    <div>
      <H1 rubrik="Betrieb" sub="Aushänge für alle im Betrieb. Für Nachrichten an einzelne Personen gibt es die Mitteilungen."
        right={darfSchreiben && <Btn kind="primary" className="mit-plus" onClick={() => setNeu(true)}>Aushang verfassen</Btn>}>
        Schwarzes Brett</H1>

      {eintraege.length === 0
        ? <Card><Leer titel="Nichts angeschlagen" text="Hier stehen Mitteilungen, die alle im Betrieb betreffen — Termine, Änderungen, Hinweise." /></Card>
        : <>
          <Abschnittskopf titel="Angeschlagen"
            sub={`${eintraege.filter((x) => !(x.bis && x.bis < heute())).length} gelten · ${eintraege.filter((x) => x.wichtig).length} wichtig · ${eintraege.filter((x) => x.bis && x.bis < heute()).length} abgelaufen`}
            rechts="Wichtige zuerst, danach nach Eingang" />
          {/* Referenz 20: Kartenraster; Kopf mit Statuspille (wichtig, läuft ab, abgelaufen, Info) und „Abnehmen“, Fuß mit Verfasser und Frist. */}
          <div className="kartenraster aushangraster">
            {eintraege.map((x) => {
              const abgelaufen = x.bis && x.bis < heute();
              const laeuftAb = !abgelaufen && x.bis && x.bis <= addDays(heute(), 3);
              return (
                <div key={x.id} className={`karte kachel-karte aushang${x.wichtig ? " wichtig" : ""}`} style={{ opacity: abgelaufen ? .6 : 1 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                    {x.wichtig ? <Pill size="sm" tone="danger">wichtig</Pill>
                      : abgelaufen ? <Pill size="sm">abgelaufen</Pill>
                      : laeuftAb ? <Pill size="sm" tone="warn">läuft ab</Pill>
                      : <Pill size="sm">Info</Pill>}
                    {darfSchreiben && <Btn size="sm" kind="plain" aria-label={`Aushang „${x.titel}“ abnehmen`} onClick={() => akt.loescheAushang(x.id)}>Abnehmen</Btn>}
                  </div>
                  <h2 style={{ fontSize: 18, fontWeight: 660, letterSpacing: "-.015em", margin: 0 }}>{x.titel}</h2>
                  <div style={{ fontSize: 14, lineHeight: 1.6, whiteSpace: "pre-wrap", flex: 1 }}>{x.text}</div>
                  <div style={{ fontSize: 12, color: C.dim, ...NUM }}>
                    {x.von} · {x.zeit}{x.bis ? ` · bis ${fDatum(x.bis)}` : ""}</div>
                </div>);
            })}
            {darfSchreiben && (
              <button type="button" className="kachel-karte aushang-neu" onClick={() => setNeu(true)}>
                <span className="symbolfeld a1" aria-hidden="true"><Icon n="nadel" size={18} /></span>
                <span style={{ fontSize: 15, fontWeight: 660 }}>Neuer Aushang</span>
                <span style={{ fontSize: 13, color: C.dim }}>Erscheint bei allen im Betrieb.</span>
              </button>)}
          </div></>}

      <Sheet open={neu} onClose={() => setNeu(false)} titel="Aushang verfassen" width={580}
        onVerwerfen={() => { leeren(); setNeu(false); }}>
        <div style={{ display: "grid", gap: 16 }}>
          <Field label="Überschrift"><Inp value={f.titel} onChange={(e) => setF({ ...f, titel: e.target.value })} /></Field>
          <Field label="Text"><textarea className="inp" rows={6} value={f.text}
            onChange={(e) => setF({ ...f, text: e.target.value })} /></Field>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 13, alignItems: "end" }}>
            <Field label="Aushängen bis" hint="Leer bedeutet unbefristet.">
              <Inp type="date" value={f.bis} onChange={(e) => setF({ ...f, bis: e.target.value })} /></Field>
            <label style={{ display: "flex", alignItems: "center", gap: 11, cursor: "pointer", paddingBottom: 10 }}>
              <Schalter an={f.wichtig} onChange={() => setF({ ...f, wichtig: !f.wichtig })} />
              <span style={{ fontSize: 14 }}>Als wichtig hervorheben</span>
            </label>
          </div>
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
            <Btn kind="quiet" onClick={() => setNeu(false)}>Abbrechen</Btn>
            <Btn kind="primary" disabled={!f.titel.trim()} onClick={() => {
              akt.neuerAushang(f); setF({ titel: "", text: "", wichtig: false, bis: "" }); setNeu(false); }}>
              Anschlagen</Btn>
          </div>
        </div>
      </Sheet>
    </div>);
}
