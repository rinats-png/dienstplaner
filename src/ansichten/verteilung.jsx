/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useMemo } from "react";
import { heute } from "../lib/datum.js";
import { addDays } from "../regelwerk.js";
import { verteilung, planungssicherheit } from "../lib/fachlogik.js";
import { H1, Seg, Card, Lab, CardHead } from "../ui/bausteine.jsx";
import { Kennzahlen, Hinweisband, Leitraster } from "../gestalt/ansichten.jsx";
import { n1 } from "../lib/format.js";
import { C } from "../farben.js";
import { lesbar, NUM } from "../ui/thema.js";
import { AbweichungsDiagramm } from "../ui/diagramme.jsx";
import { einheitAm } from "../../server/lib/fachpruefung.mjs";
import { Icon } from "../gestalt/icons.jsx";

/* ======================= VERTEILUNGSGERECHTIGKEIT ======================== */
/* Schichtverantwortung (Betreiberentscheidung 2026-11-29, P1-A): nur Personen des EIGENEN Bereichs (und sie selbst) —
   der Server kennzeichnet sie (sichtbereich "eigen"/"bereich", server/lib/sicht.mjs), fremde und Pool-Personen trägt
   ihr Bestand nur gekürzt; ohne Kennzeichnung (lokaler Stand) die Einheit am Stichtag. Nur Belastungszähler, nach Namen
   sortiert: keine Rangfolge, keine Abweichung vom Mittel je Person, keine Ausreißer-Diagramme („überdurchschnittlich
   belastet“). Leitung und Planung unverändert; Betriebsrat und Kundenzugang erreichen die Ansicht nicht (navigation.js). */
export const verteilungNurBereich = (sitz) => !!sitz && !!sitz.person && sitz.person.rolle === "subplaner";
export function verteilungPersonen(sitz, stichtag) {
  const ich = sitz.person;
  return (sitz.mandant.personen || []).filter((p) => p && (p.id === ich.id || (p.sichtbereich
    ? p.sichtbereich === "eigen" || p.sichtbereich === "bereich"
    : ich.bereich !== "ALLE" && einheitAm(p, stichtag) === ich.bereich)));
}
export function Verteilung({ sitz, ym }) {
  const sv = verteilungNurBereich(sitz);
  const [zeitraum, setZeitraum] = useState("90");
  /* Referenz 27: Umschalter Diagramm/Tabelle, Diagramm zuerst wie in der Referenz — nur Leitung und Planung; die Schichtverantwortung bekommt keine Abweichungsdiagramme (P1-A). */
  const [darstellung, setDarstellung] = useState("diagramm");
  const bis = heute(), von = addDays(bis, -Number(zeitraum));
  const m = useMemo(() => (sv ? { ...sitz.mandant, personen: verteilungPersonen(sitz, bis) } : sitz.mandant), [sv, sitz, bis]);
  const v = useMemo(() => {
    const r = verteilung(m, von, bis);
    return sv ? { ...r, zeilen: [...r.zeilen].sort((a, b) => `${a.person.nachname}, ${a.person.vorname}`.localeCompare(`${b.person.nachname}, ${b.person.vorname}`, "de")) } : r;
  }, [m, von, bis, sv]);
  const sicher = planungssicherheit(m, ym);
  const spalten = [["weNacht", "Wochenendnächte"], ["feier", "Feiertagsdienste"], ["naechte", "Nachtdienste"],
    ["wochenenden", "Wochenenddienste"], ["kurzfristig", "kurzfristige Änderungen"]];
  const spanne = (f) => { const w = v.zeilen.map((z) => z[f]); return Math.max(...w, 0) - Math.min(...w, 0); };

  return (
    <div>
      <H1 sub="Gestritten wird nicht über den Plan, sondern über die Verteilung. Solange niemand mitschreibt, gewinnt, wer am lautesten reklamiert."
        right={<div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {!sv && <Seg value={darstellung} onChange={setDarstellung}
            options={[{ id: "diagramm", label: "Diagramm" }, { id: "tabelle", label: "Tabelle" }]} />}
          <Seg value={zeitraum} onChange={setZeitraum}
            options={[{ id: "90", label: "90 Tage" }, { id: "180", label: "6 Monate" }, { id: "365", label: "12 Monate" }]} /></div>}>
        Verteilung</H1>

      <Kennzahlen kacheln={[
        { label: "Planungssicherheit", wert: `${100 - sicher.anteil} %`,
          ton: sicher.anteil > 30 ? "danger" : sicher.anteil > 15 ? "warn" : "ok",
          hervor: sicher.anteil > 15 ? (sicher.anteil > 30 ? "danger" : "warn") : undefined,
          sub: `${sicher.kurzfristig} von ${sicher.gesamt} Änderungen unter ${sicher.grenze} Tagen Vorlauf` },
        /* Schichtverantwortung (P1-A): Spannweite und Mittel als neutrale Zahlen — ohne Warnfarbe und ohne Bewertung,
           denn eine Warnfarbe an der Spannweite ist eine Ausreißer-Wertung. */
        ...spalten.slice(0, 3).map(([fe, l]) => ({ label: `Spannweite ${l}`, wert: spanne(fe),
          ...(sv ? {} : { ton: spanne(fe) > 4 ? "warn" : "ok", hervor: spanne(fe) > 4 ? "warn" : undefined }),
          sub: `Mittel ${n1(v.mittel[fe])}` }))]} />

      {!sv && spanne("weNacht") <= 1 && spanne("feier") <= 1 && (
        <Hinweisband ton="ok">
          Die Belastung ist annähernd gleich verteilt. Das ist die Eigenschaft eines sauberen Rotationsmodells —
          Ungleichheit entsteht erst durch Abweichungen, Einsprünge und kurzfristige Änderungen. Genau die zeigt
          diese Ansicht, sobald sie auftreten.
        </Hinweisband>)}

      <Leitraster seiteBreite={380}
        haupt={!sv && darstellung === "diagramm" ? (
      <Card>
        <CardHead right={<Lab>Abweichung vom Mittel</Lab>}>Wochenenddienste je Person</CardHead>
        <div style={{ padding: "22px 24px 18px" }}>
          <AbweichungsDiagramm wert="abw" name={(z) => z.nm}
            zeilen={[...v.zeilen].sort((a, b) => b.abw.wochenenden - a.abw.wochenenden).slice(0, 30).map((z) => ({
              nm: `${z.person.vorname} ${z.person.nachname}`, abw: z.abw.wochenenden }))} />
        </div>
      </Card>) : <>
      <Card role="region" aria-label="Verteilung je Person, blätterbar" tabIndex={0} style={{ overflowX: "auto" }}>
        <table className="raster-stapel" style={{ borderCollapse: "collapse", width: "100%", minWidth: 880 }}>
          <thead><tr>
              <th scope="col" style={{ textAlign: "left", padding: "14px 20px", borderBottom: `1px solid ${C.lineSoft}`, minWidth: 200 }}>
              <Lab>Person</Lab></th>
            {spalten.map(([f, l]) => (
              <th scope="col" key={f} style={{ textAlign: "right", padding: "14px 16px", borderBottom: `1px solid ${C.lineSoft}` }}>
                <Lab>{l}</Lab></th>))}
            <th scope="col" style={{ textAlign: "right", padding: "14px 20px", borderBottom: `1px solid ${C.lineSoft}` }}><Lab>Dienste</Lab></th>
          </tr></thead>
          <tbody>{v.zeilen.map((z) => {
            const e = m.einheiten.find((x) => x.id === einheitAm(z.person, bis));
            return (<tr key={z.person.id} className="row">
              <td style={{ padding: "12px 20px", borderBottom: `1px solid ${C.lineSoft}` }}>
                <div style={{ fontSize: 13.5 }}>{z.person.nachname}, {z.person.vorname}</div>
                <div style={{ fontSize: 11.5, color: e ? lesbar(e.farbe) : C.dimmer }}>{e ? e.name : "—"}</div></td>
              {spalten.map(([f]) => {
                const a = z.abw[f];
                const auf = !sv && Math.abs(a) >= 2;                       // Schichtverantwortung: keine Ausreißer-Hervorhebung
                return (<td key={f} data-label={spalten.find(([g]) => g === f)[1]} style={{ padding: "12px 16px", borderBottom: `1px solid ${C.lineSoft}`, textAlign: "right" }}>
                  <div style={{ fontSize: 14, fontWeight: auf ? 650 : 400,
                    color: !auf ? C.text : a > 0 ? C.warn : C.ok, ...NUM }}>{z[f]}</div>
                  {!sv && <div style={{ fontSize: 11, color: C.dimmer, ...NUM }}>{a >= 0 ? "+" : "−"}{n1(Math.abs(a))}</div>}
                </td>); })}
              <td data-label="Dienste" style={{ padding: "12px 20px", borderBottom: `1px solid ${C.lineSoft}`, textAlign: "right", fontSize: 13.5, color: C.dim, ...NUM }}>
                {z.dienste}</td>
            </tr>); })}</tbody>
        </table>
      </Card>
      <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.55, maxWidth: 760 }}>
        {sv ? "Personen deines Bereichs, nach Namen sortiert: Anzahl der Dienste je Art im Zeitraum. Rangfolge, Abweichung vom Mittel und Ausreißer sehen Leitung und Planung."
          : "Die kleine Zahl unter jedem Wert ist die Abweichung vom Mittel der Belegschaft. Hervorgehoben wird ab zwei Diensten Unterschied — darunter ist es Zufall, darüber wird es zur Frage."}
      </div>
          </>}
        seite={sv ? null : <>
      {(() => {
        /* Referenz 27, Karte „Ausgleich“: nur aus verteilung() — wer am meisten über, wer am meisten unter dem Mittel liegt
           (Wochenenddienste). Ein Vorschlag in Worten; eingeteilt wird weiter im Plan. Nicht für die Schichtverantwortung (P1-A). */
        const sortiert = [...v.zeilen].sort((a, b) => b.abw.wochenenden - a.abw.wochenenden);
        const oben = sortiert[0], unten = sortiert.filter((z) => z.abw.wochenenden < 0).slice(-2).reverse();
        const name = (z) => `${z.person.vorname} ${z.person.nachname}`;
        const text = !oben || oben.abw.wochenenden < 1 || !unten.length
          ? "Die Wochenenddienste liegen für alle nahe am Mittel. Ein Ausgleich ist zurzeit nicht nötig."
          : `${name(oben)} hatte ${n1(oben.abw.wochenenden)} Wochenenddienste mehr als der Schnitt. `
            + `Am wenigsten hatte${unten.length > 1 ? "n" : ""} ${unten.map(name).join(" und ")} (${unten.map((z) => n1(z.abw.wochenenden)).join(" / ")}). `
            + "Die nächsten Wochenenden an sie zu geben, gleicht das aus.";
        return (
          <div className="karte kachel-karte" style={{ marginBottom: 16 }}>
            <div className="kachel-karte-kopf">
              <span className="symbolfeld a1" aria-hidden="true"><Icon n="regler" size={18} /></span>
              <div style={{ minWidth: 0 }}>
                <h2 style={{ fontSize: 16, fontWeight: 660, margin: 0 }}>Ausgleich</h2>
                <div style={{ fontSize: 12.5, color: C.dim }}>Vorschlag aus den letzten {zeitraum === "90" ? "90 Tagen" : zeitraum === "180" ? "6 Monaten" : "12 Monaten"}</div>
              </div>
            </div>
            <div style={{ fontSize: 14, lineHeight: 1.55 }}>{text}</div>
          </div>);
      })()}
      <Card>
        <CardHead right={<Lab>Abweichung vom Mittel</Lab>}>Wochenendnächte je Person</CardHead>
        <div role="region" aria-label="Wochenendnächte je Person, blätterbar" tabIndex={0} style={{ padding: "22px 24px 18px", maxHeight: 420, overflowY: "auto" }}>
          <AbweichungsDiagramm zeilen={v.zeilen.slice(0, 24).map((z) => ({ ...z, abwWeNacht: z.abw.weNacht }))}
            wert="abwWeNacht" name={(z) => `${z.person.nachname}, ${z.person.vorname}`} />
        </div>
      </Card>

        </>} />
      {!sv && <div style={{ marginTop: 16 }}>
      <Card style={{ padding: 24 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(280px,100%),1fr))", gap: 28 }}>
          {spalten.slice(0, 4).map(([f, l]) => (
            <div key={f}>
              <Lab style={{ marginBottom: 10 }}>{l}</Lab>
              <AbweichungsDiagramm wert="abw" name={(z) => z.nm}
                zeilen={v.zeilen.slice(0, 14).map((z) => ({
                  nm: `${z.person.nachname}, ${z.person.vorname}`, abw: z.abw[f] }))} />
            </div>))}
        </div>
        <div style={{ fontSize: 12.5, color: C.dim, marginTop: 18, lineHeight: 1.55 }}>
          Jeder Punkt ist eine Person. Farbig hervorgehoben sind die Ausreißer — gelb bedeutet
          überdurchschnittlich belastet, grün unterdurchschnittlich. Häufen sich die Punkte um die
          Mittellinie, ist die Verteilung in Ordnung.
        </div>
      </Card>

      </div>}
    </div>);
}
