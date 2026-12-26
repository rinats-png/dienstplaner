/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useMemo } from "react";
import { pad, dim_ } from "../regelwerk.js";
import { C } from "../farben.js";
import { Leer, Card, CardHead, Lab, Inp, Sel, Field, Seg, H1, Pill } from "../ui/bausteine.jsx";
import { NUM } from "../ui/thema.js";
import { MON, fKurz, heute } from "../lib/datum.js";
import { BEREICHE as PPUGV_BEREICHE, bereichVon as ppugvBereich } from "../ppugv.js";
import { darf } from "../lib/berechtigung.js";
import { ppugvZeilen, ppugvBrancheAktiv } from "../lib/planhilfen.js";
import { brancheVon } from "../../server/lib/branchen.mjs";
import { Therapieminuten } from "./therapieminuten.jsx";
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { UntergrenzenUebersicht } from "../komponenten/uebersichten.jsx";


export function Untergrenzen({ sitz, akt, ym }) {
  const m = sitz.mandant;
  const branche = brancheVon(m.branche);
  const anwendbar = ppugvBrancheAktiv(m.branche);
  const darfPflegen = darf(sitz, "plan.edit.all");
  const einheiten = (m.einheiten || []).filter((e) => !e.pool);
  const [einheitId, setEinheitId] = useState((einheiten[0] || {}).id || "");
  const einheit = einheiten.find((e) => e.id === einheitId) || null;
  /* Zwei Vorgaben, eine Ansicht: die PpUGV rechnet je Schicht, die PPP-RL je
     Woche. Welche gilt, hängt am Bereich der Einheit — beide anzubieten ist
     ehrlicher, als eine zu verstecken. */
  const [reiter, setReiter] = useState("ppugv");
  const tage = useMemo(() => {
    const [y, mo] = ym.split("-").map(Number);
    return Array.from({ length: dim_(y, mo - 1) }, (_, i) => `${ym}-${pad(i + 1)}`);
  }, [ym]);

  const zeilen = useMemo(() => (anwendbar ? ppugvZeilen(m, einheit, tage) : []), [anwendbar, m, einheit, tage]);
  const bereich = anwendbar && einheit && einheit.ppugvBereich ? ppugvBereich(einheit.ppugvBereich) : null;

  const hatAltBereich = !anwendbar && einheiten.some((e) => e.ppugvBereich || e.pppBereich);

  return (
    <div className="plan-kompakt ug-kompakt">
      <H1 rubrik="Auswertung"
        sub={anwendbar
          ? "Die Pflegepersonaluntergrenzen gelten je Schicht, nicht im Monatsmittel. Geprüft wird gegen die Ist-Belegung — ohne sie steht „nicht bewertbar“, nie „eingehalten“."
          : "Pflegepersonaluntergrenzen gelten ausschließlich für Pflege- und Klinikbetriebe und sind für diese Branche nicht anwendbar."}
        right={anwendbar ? <Seg value={reiter} onChange={setReiter}
          options={[{ id: "ppugv", label: "PpUGV" }, { id: "ppprl", label: "PPP-RL" }]} /> : undefined}>
        Untergrenzen · {MON[Number(ym.slice(5)) - 1]} {ym.slice(0, 4)}</H1>

      {!anwendbar ? (
        <Card><Leer titel="Für diese Branche nicht anwendbar"
          text={`Gesetzliche Pflegepersonaluntergrenzen gelten ausschließlich für Pflege- und Klinikbetriebe — nicht für ${branche.name}. Für die allgemeine Besetzungs- und Arbeitszeitprüfung nutze die Ansicht „Prüfung“.${hatAltBereich ? " Hinweis: An mindestens einer Einheit ist noch ein alter Bereichswert hinterlegt — er wird außerhalb von Pflege und Klinik nicht angewendet." : ""}`} /></Card>
      ) : (<>
      <Card style={{ marginBottom: 16 }}>
        <div style={{ padding: "20px var(--pad-x)", display: "grid",
          gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 16 }}>
          <Field label={m.einheitLabel || "Einheit"}>
            <Sel value={einheitId} onChange={(e) => setEinheitId(e.target.value)}>
              {einheiten.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</Sel></Field>
          <Field label="Pflegesensitiver Bereich"
            hint="Ohne Bereich gilt keine Untergrenze — und es lässt sich keine prüfen.">
            <Sel value={(einheit || {}).ppugvBereich || ""} disabled={!einheit || !darf(sitz, "org.edit")}
              onChange={(e) => akt.setzeEinheitBereich(einheit.id, e.target.value || null)}>
              <option value="">— kein pflegesensitiver Bereich —</option>
              {PPUGV_BEREICHE.map((b) => (
                <option key={b.id} value={b.id}>{b.name} · {b.paragraf}</option>))}</Sel></Field>
        </div>
      </Card>

      {reiter === "ppprl" && (einheit
        ? <Therapieminuten sitz={sitz} akt={akt} einheit={einheit} />
        : <Card><Leer titel="Keine Einheit gewählt" text="Wähle oben eine Einheit." /></Card>)}

      {reiter === "ppugv" && (!bereich ? (
        <Card><Leer titel="Kein pflegesensitiver Bereich hinterlegt"
          text="Die PpUGV gilt für bestimmte Krankenhausbereiche — Intensivmedizin, Geriatrie, Kardiologie und weitere. Wähle oben den Bereich dieser Einheit, dann wird geprüft." /></Card>
      ) : (<>
        {/* Übersicht nach der Designreferenz (Ansicht 30): Verhältnis je Schicht, Wochenraster, „Was gilt“ —
            dieselben Zeilen wie die Tabelle darunter (ppugvZeilen), keine eigene Rechnung. */}
        <UntergrenzenUebersicht zeilen={zeilen} bereich={bereich}
          woche={heute().slice(0, 7) === ym ? heute() : `${ym}-01`} />

        <Card>
          <CardHead right={<Lab>Belegung eintragen, auch nachträglich</Lab>}>
            {MON[Number(ym.slice(5)) - 1]} {ym.slice(0, 4)}</CardHead>
          <Scrollbereich label="Pflegepersonaluntergrenzen, Tabelle je Tag und Schicht">
            <table className="raster" style={{ minWidth: 640 }}>
              <thead><tr>
                {["Tag", "Schicht", "Patienten", "Fachkräfte", "Hilfskräfte", "Nötig", "Urteil"].map((h) => (
                  <th key={h} scope="col" style={{ whiteSpace: "nowrap" }}>{h}</th>))}
              </tr></thead>
              <tbody>
                {zeilen.map((z) => (
                  <tr key={`${z.datum}|${z.schicht}`}
                    style={z.urteil === "rot" ? { background: C.dangerLight } : undefined}>
                    <td style={{ whiteSpace: "nowrap", ...NUM }}>{fKurz(z.datum)}</td>
                    <td>{z.schicht === "nacht" ? "Nacht" : "Tag"}</td>
                    <td>
                      <Inp type="number" min="0" style={{ width: 82, padding: "6px 8px", minHeight: 34 }}
                        disabled={!darfPflegen}
                        value={(m.belegung || {})[`${einheit.id}|${z.datum}|${z.schicht}`]?.patienten ?? ""}
                        onChange={(e) => akt.setzeBelegung(einheit.id, z.datum, z.schicht, e.target.value)}
                        aria-label={`Patienten am ${z.datum}, ${z.schicht === "nacht" ? "Nacht" : "Tag"}`} />
                    </td>
                    <td style={NUM}>{z.fachkraefte ?? "—"}</td>
                    <td style={NUM}>
                      {z.hilfskraefte ?? "—"}
                      {z.hilfskraefteNichtAngerechnet > 0 && (
                        <span style={{ color: C.warn, fontSize: 11.5 }}>
                          {" "}(−{z.hilfskraefteNichtAngerechnet})</span>)}
                    </td>
                    <td style={NUM}>{z.noetig ?? "—"}</td>
                    <td>
                      {/* Nicht bewertbar ist ein eigener Zustand: grau, kein Verstoß und keine Einhaltung. */}
                      <span title={z.text} style={{ display: "inline-flex" }}>
                        <Pill size="sm" ton={z.urteil === "rot" ? "danger" : z.urteil === "grau" ? "neutral" : "ok"}>
                          {z.urteil === "rot" ? `unterschritten um ${z.fehlend}`
                            : z.urteil === "grau" ? "nicht bewertbar" : "eingehalten"}</Pill></span>
                    </td>
                  </tr>))}
              </tbody>
            </table>
          </Scrollbereich>
        </Card>
      </>))}
      </>)}
    </div>);
}
