/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useMemo } from "react";
import { Card, CardHead, Lab, Leer, Avatar, Pill } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { Kennzahlen, Leitraster, Seitenkarte } from "../gestalt/ansichten.jsx";
import { UebersichtStil, Saeulen } from "../komponenten/uebersichten.jsx";
import { NUM } from "../ui/thema.js";
import { fKurz } from "../lib/datum.js";
import { Icon } from "../gestalt/icons.jsx";
import { Erklaerkasten } from "../gestalt/bausteine.jsx";
import { planVergleich } from "../lib/fachlogik.js";
import { freigabeStand } from "../lib/fachlogik.js";

/* ========================== PLANSTAND-VERGLEICH ========================= */
export function Planstand({ sitz, ym, akt }) {
  const m = sitz.mandant;
  const v = useMemo(() => planVergleich(m, ym), [m, ym]);
  const fg = freigabeStand(m, ym);

  if (!v.hatStand) return (
    <Card style={{ padding: 26 }}>
      <div style={{ fontSize: 15, fontWeight: 620, marginBottom: 8 }}>Kein Vergleichsstand vorhanden</div>
      <div style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.55 }}>
        Sobald der Monat freigegeben wird, hält CENTRIC den damaligen Stand fest. Jede spätere Änderung
        erscheint dann hier — mit Vorlauf und Betroffenen. Das beantwortet die häufigste Frage im
        Schichtbetrieb: „Ich hatte doch Frühdienst?"
      </div>
    </Card>);

  const kurz = v.zeilen.filter((z) => z.vorlauf < 14).length;
  return (
    <div className="ps-kompakt">
      <Kennzahlen min={165} kacheln={[
        { label: "Änderungen seit Freigabe", wert: v.zeilen.length, ton: v.zeilen.length > 20 ? "warn" : "accent",
          sub: fg ? `Stand ${fg.stand} · ${v.zeit}` : "" },
        { label: "Zusätzlich", wert: v.zusatz, ton: v.zusatz ? "warn" : "ok" },
        { label: "Entfallen", wert: v.entfall },
        { label: "Getauscht", wert: v.wechsel, ton: "accent" },
        { label: "Kurzfristig", wert: kurz, ton: kurz ? "danger" : "ok", hervor: kurz ? "danger" : undefined,
          sub: "unter 14 Tagen Vorlauf" }]} />

      <Leitraster seiteBreite={340}
        haupt={
          <Card>
            <CardHead right={<Lab>nach Datum</Lab>}>Was sich geändert hat</CardHead>
            {v.zeilen.length === 0
              ? <Leer titel="Unverändert" text="Seit der Freigabe wurde nichts am Plan geändert." />
              /* Referenz 34: je Änderung eine Zeilenkachel (Kürzel, Name, Datum · vorher → nachher, Art bzw. Vorlauf rechts). */
              : <div className="zeilenkacheln">{v.zeilen.slice(0, 80).map((z, i) => (
                <div key={i} className="zeilenkachel">
                  <Avatar person={z.person} size="sm" />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 620 }}>{z.person.vorname} {z.person.nachname}</div>
                    <div style={{ fontSize: 12.5, color: C.dim, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", ...NUM }}>
                      {fKurz(z.datum)} · {z.von}<Icon n="pfeil-rechts" size={13} /><span className="nurLeser"> nach </span>
                      <b style={{ color: C.text, fontWeight: 600 }}>{z.nach}</b></div>
                  </div>
                  {z.vorlauf < 14 && z.vorlauf >= 0
                    ? <Pill size="sm" tone="warn">kurzfristig · {z.vorlauf} Tage</Pill>
                    : <Pill size="sm">{z.richtung === "zusatz" ? "zusätzlich" : z.richtung === "entfall" ? "entfallen" : "getauscht"}</Pill>}
                </div>))}</div>}
          </Card>}
        seite={<>
          {/* Referenz 34: Stand der Freigabe als dunkle Karte, „Nach Art“ als Säulen (Bausteine aus komponenten/uebersichten.jsx). */}
          <UebersichtStil />
          {fg && (
            <div className="uv-k dunkel" style={{ marginBottom: 16 }}>
              <div className="uv-kopf">
                <span className="uv-chip" aria-hidden="true"><Icon n="haken" size={18} /></span>
                <div><h2>Stand der Freigabe</h2><small>festgehalten</small></div>
              </div>
              <div className="uv-zahl gross" style={NUM}>{fg.stand}</div>
              <div className="uv-leise" style={{ fontSize: 13 }}>veröffentlicht {fg.zeit} durch {fg.durch}</div>
            </div>)}
          <Seitenkarte titel="Nach Art der Änderung">
            <div className="uv saeulen-fest">
            <Saeulen hoehe={120} beschriftung={`Getauscht ${v.wechsel}, zusätzlich ${v.zusatz}, entfallen ${v.entfall}`}
              werte={[{ key: "w", label: "getauscht", wert: v.wechsel, text: String(v.wechsel) },
                { key: "z", label: "zusätzlich", wert: v.zusatz, text: String(v.zusatz) },
                { key: "e", label: "entfallen", wert: v.entfall, text: String(v.entfall) }]} /></div>
            <Erklaerkasten style={{ marginTop: 12 }}>
              Kurzfristig heißt: weniger als 14 Tage zwischen der Änderung und dem betroffenen Diensttag.
            </Erklaerkasten>
          </Seitenkarte>
        </>} />
    </div>);
}
