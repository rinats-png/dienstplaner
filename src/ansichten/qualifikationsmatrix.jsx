/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useMemo } from "react";
import { qualMatrix, nachweisVerlauf } from "../lib/fachlogik.js";
import { H1, Card, CardHead, Pill, Leer } from "../ui/bausteine.jsx";
import { Icon } from "../gestalt/icons.jsx";
import { Kennzahlen } from "../gestalt/ansichten.jsx";

import { lesbar, NUM } from "../ui/thema.js";
import { C } from "../farben.js";
import { AnteilBalken, BalkenDiagramm } from "../ui/diagramme.jsx";



export function Qualifikationsmatrix({ sitz, akt }) {
  const m = sitz.mandant;
  const qm = useMemo(() => qualMatrix(m), [m]);
  const einheiten = useMemo(() => m.einheiten.filter((e) => !e.pool), [m.einheiten]);
  const verlauf = useMemo(() => nachweisVerlauf(m, 12), [m]);

  return (
    <div>
      <H1 rubrik="Personal"
        sub="Wer kann was — und wo hängt eine Qualifikation an zu wenigen Personen. Der Engpass zeigt sich sonst erst bei der Krankmeldung."
        >Qualifikationen</H1>

      <Kennzahlen min={180} kacheln={[
        { label: "Qualifikationen", wert: qm.spalten.length },
        { label: "Engpässe", wert: qm.engpaesse, ton: qm.engpaesse ? "warn" : "ok", sub: "knapp über dem Bedarf" },
        { label: "Kritisch", wert: qm.kritische, ton: qm.kritische ? "danger" : "ok",
          hervor: qm.kritische ? "danger" : undefined, sub: "unter dem Bedarf in einer Einheit" },
        { label: "Im Schichtdienst", wert: qm.personen.length }]} />

      {/* W3-Abgleich (Referenz 23): Abdeckung je Qualifikation als eigene Karte im Zweierraster (schmal einspaltig);
          Kopf mit Symbol, Zahl der Personen, Bedarf und Stand (gedeckt / Engpass / kritisch), darunter die Einheiten. */}
      <div className="qa-kopf"><b>Abdeckung</b><small>gültige Nachweise je {m.einheitLabel} · Vergleich gegen betriebsweites Maximum je Dienst</small></div>
      {qm.spalten.length === 0 ? (
        <Card><Leer titel="Noch keine Qualifikationen hinterlegt"
          text="Qualifikationen werden unter Verwaltung → Betrieb angelegt und den Personen in der Personalakte zugeordnet." /></Card>
      ) : (
      <div className="qa-raster">
          {qm.spalten.map((s) => (
            <section key={s.qual.id} className="karte qa-karte" aria-label={s.qual.name}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <span className="qa-chip" aria-hidden="true"><Icon n="stern" size={16} /></span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14.5, fontWeight: 620, display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ width: 9, height: 9, borderRadius: "var(--v4-r-pille)", background: lesbar(s.qual.farbe, 3), flex: "none" }} />
                    {s.qual.name}</div>
                  <div style={{ fontSize: 12.5, color: C.dimmer, ...NUM }}>
                    {s.anzahl} {s.anzahl === 1 ? "Person" : "Personen"}{s.bedarf > 0 ? ` · Max. Bedarf je Dienst (betriebsweit) ${s.bedarf}` : ""}</div>
                </div>
                {s.kritisch ? <Pill size="sm" tone="danger">
                  {s.schwaechsteEinheit ? `${s.schwaechsteEinheit.name} hat nur ${s.schwaechsteAnzahl}` : "kritisch"}</Pill>
                  : s.engpass ? <Pill size="sm" tone="warn">Engpass{s.schwaechsteEinheit ? ` ${s.schwaechsteEinheit.name}` : ""}</Pill>
                    : s.bedarf > 0 ? <Pill size="sm" tone="ok">gedeckt</Pill> : null}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,96px),1fr))", gap: 9 }}>
                {einheiten.map((e) => {
                  const n = s.jeEinheit[e.id] || 0;
                  const kritisch = s.bedarf > 0 && n < s.bedarf;
                  const knapp = s.bedarf > 0 && n === s.bedarf;
                  return (
                    <div key={e.id} className="karte-still" style={{ padding: "11px 13px", borderRadius: "var(--r)",
                      background: kritisch ? C.dangerLight : knapp ? C.warnLight : C.flaecheStill }}>
                      <div style={{ fontSize: 11.5, color: lesbar(e.farbe), fontWeight: 600, overflow: "hidden",
                        textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.name}</div>
                      <div style={{ fontSize: 19, fontWeight: 650, marginTop: 3, ...NUM,
                        color: kritisch ? C.danger : knapp ? C.warn : C.text }}>{n}</div>
                      {s.bedarf > 0 && <div style={{ marginTop: 6 }}>
                        <AnteilBalken wert={n} max={Math.max(s.bedarf * 2, n)} hoehe={4}
                          farbe={kritisch ? C.danger : knapp ? C.warn : C.ok} /></div>}
                    </div>);
                })}
              </div>
            </section>))}
      </div>)}

      <Card style={{ marginTop: 16 }}>
        <CardHead>Wann laufen Nachweise ab</CardHead>
        <div style={{ padding: "22px 24px 18px" }}>
          <BalkenDiagramm daten={verlauf} wert="anzahl" label="label" hoehe={130}
            farbeVon={(d) => d.anzahl > 6 ? C.danger : d.anzahl > 2 ? C.warn : C.accent} />
          <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 14, lineHeight: 1.5 }}>
            Hohe Balken kündigen eine Welle an: In diesem Monat müssen mehrere Nachweise gleichzeitig
            erneuert werden. Wer das früh sieht, kann Schulungen bündeln.
          </div>
        </div>
      </Card>
    </div>);
}
