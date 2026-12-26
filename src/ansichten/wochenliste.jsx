/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { zweiterZeiten } from "../lib/format.js";
import { dim_, pISO, pad, dow } from "../regelwerk.js";
import { heute, MON, DOW_LANG } from "../lib/datum.js";
import { useState, useEffect } from "react";
import { Btn, Card, klickbar, Pill } from "../ui/bausteine.jsx";
import { Icon } from "../gestalt/icons.jsx";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { feiertag } from "../../server/lib/feiertage.mjs";
import { PlanGlas, WochenGlas, SchichtChip } from "../crystal15/PlanGlas.jsx";
import { sollAnzeige, BEDARF_OFFEN_TEXT } from "../lib/fachlogik.js";
import { dienstartAnzeige } from "../lib/dienstart-archiv.js";

/* --------------------------------------------------------------------------
   WOCHENLISTE — der Monatsplan auf dem Telefon

   Das Raster hat eine Mindestbreite von 1040 Pixeln. Auf 390 Pixeln bleibt
   davon ein Ausschnitt von drei Tagen, und mit einunddreißig Spalten lässt
   sich daran nichts retten — es braucht eine andere Form, keine kleinere.

   Deshalb eine Liste: sieben Tage untereinander, je Tag die Dienste mit
   ihrem Besetzungsstand. Dieselben Zahlen wie im Raster, dieselbe Prüfung,
   nur senkrecht statt waagerecht. Antippen öffnet den Tag.
   -------------------------------------------------------------------------- */
export function Wochenliste({ sitz, ym, oeffneTag, bes, lage, stufe = false }) {
  const m = sitz.mandant;
  const [y, mo] = ym.split("-").map(Number);
  const n = dim_(y, mo - 1);
  const dienstarten = Array.isArray(m.dienstarten) ? m.dienstarten : [];
  const d0 = heute();

  /* Die Woche, die den heutigen Tag enthält — sonst die erste des Monats. */
  const startTag = d0.slice(0, 7) === ym ? Math.max(1, pISO(d0).getDate() - 3) : 1;
  const [ab, setAb] = useState(startTag);
  useEffect(() => { setAb(d0.slice(0, 7) === ym ? Math.max(1, pISO(d0).getDate() - 3) : 1); }, [ym]);

  const tage = [];
  for (let i = ab; i < ab + 7 && i <= n; i++) tage.push(`${ym}-${pad(i)}`);
  if (!tage.length) return null;

  const wechsel = (
    <div className={stufe ? "c15-wnav" : undefined} style={stufe ? undefined : { display: "flex", alignItems: "center", justifyContent: "space-between",
      gap: 10, marginBottom: 12 }}>
      <Btn size="sm" onClick={() => setAb(Math.max(1, ab - 7))} disabled={ab <= 1}><Icon n="chevron-links" size={14} /> davor</Btn>
      <span style={{ fontSize: 13, color: C.dim, ...NUM }}>
        {pISO(tage[0]).getDate()}. – {pISO(tage[tage.length - 1]).getDate()}. {MON[mo - 1]}</span>
      <Btn size="sm" onClick={() => setAb(Math.min(n - 6 > 0 ? n - 6 : 1, ab + 7))}
        disabled={ab + 7 > n}>danach <Icon n="chevron-rechts" size={14} /></Btn>
    </div>);
  /* Crystal 1.5 (Absatz am Wochenplan): am Rechner sitzt die Wochenwahl in derselben Stufe wie die Filterleiste des Monatsplans
     (PlanGlas, eine Form); auf dem Telefon bleibt die schlichte Zeile. */

  const glas = (
      <WochenGlas>
        {tage.map((d) => {
          const fei = feiertag(d, m.bundesland);
          const we = dow(d) >= 5;
          const t = lage.tage.find((x) => x.datum === d);
          const istHeute = d === d0;
          return (
            /* WP-40 (WCAG 2.5.3 Label in Name): Die Maus öffnet den Tag weiter über die ganze Karte. Bedienelement für
               Tastatur und Vorlesesoftware ist die Kopfzeile; ihr Name ist genau ihr sichtbarer Text in derselben
               Reihenfolge (Tag, Wochentag, Feiertag, heute, Hinweis). Ihr Klick steigt zur Karte auf, daher kein
               eigenes onClick (sonst öffnete ein Klick den Tag zweimal). */
            <Card key={d} onClick={() => oeffneTag(d)}
              style={{ padding: 0, overflow: "hidden", cursor: "pointer",
                borderLeft: `3px solid ${t ? (t.stufe === 2 ? C.danger : C.warn) : istHeute ? C.accent : "transparent"}` }}>
              <div {...klickbar(() => oeffneTag(d),
                `${pISO(d).getDate()}. ${DOW_LANG[dow(d)]}${fei ? `, ${fei}` : ""}${istHeute ? ", heute" : ""}${t ? `, ${t.text}` : ""}`)}
                onClick={undefined}
                className="c15-wtag-kopf"
                /* WCAG 2.4.7: Die Karte schneidet mit overflow:hidden ab; der Fokusrahmen liegt deshalb innen
                   (wie .utab), sonst wäre er oben, links und rechts weg. */
                style={{ outlineOffset: -3, display: "flex", alignItems: "baseline", gap: 9, padding: "11px 14px 8px",
                background: istHeute ? C.accentLight : (fei || we) ? C.flaecheStill : "transparent" }}>
                <span style={{ fontSize: 19, fontWeight: 700, ...NUM,
                  color: istHeute ? C.accent : C.text }}>{pISO(d).getDate()}.</span>
                {/* Leerzeichen zwischen den Teilen (im Flex-Layout unsichtbar): Der Text lautet „10. Dienstag heute“,
                    nicht „10.Dienstagheute“, und steht so wortgleich im Namen (WP-40, WCAG 2.5.3). */}
                {" "}<span style={{ fontSize: 13.5, color: C.dim }}>{DOW_LANG[dow(d)]}</span>
                {fei && <>{" "}<Pill size="sm" tone="warn">{fei}</Pill></>}
                {istHeute && <>{" "}<Pill size="sm" tone="accent">heute</Pill></>}
                <span style={{ flex: 1 }} />
                {t && " "}{t && <span style={{ fontSize: 12, fontWeight: 700,
                  color: t.stufe === 2 ? C.danger : C.warn }}>{t.text}</span>}
              </div>
              <div style={{ display: "flex", flexDirection: "column" }}>
                {dienstarten.map((da) => {
                  const b = (bes[d] || {})[da.id];
                  if (!b) return null;
                  const anteil = b.bedarfOffen === true ? 0 : Math.min(100, Math.round((b.anzahl / Math.max(1, b.soll)) * 100));
                  const col = b.status === "ok" || b.status === "offen" ? C.dim : b.status === "warn" ? C.warn : C.danger;   // W79 F7: „offen“ grau
                  return (
                    <div key={da.id} style={{ display: "flex", alignItems: "center", gap: 11,
                      padding: "9px 14px", borderTop: `1px solid ${C.lineSoft}`, minHeight: 44 }}>
                      <SchichtChip da={da} size={26} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 13.5 }}>{dienstartAnzeige(da)}</div>
                        <div style={{ fontSize: 11.5, color: C.dimmer, ...NUM }}>{da.start}–{da.ende}{zweiterZeiten(da)}</div>
                      </div>
                      <div style={{ textAlign: "right", flexShrink: 0, minWidth: 62 }}>
                        <div style={{ fontSize: 14, ...NUM }}>
                          <span style={{ color: col, fontWeight: b.status === "ok" ? 500 : 700 }}>{b.anzahl}</span>
                          <span style={{ color: C.dimmer, fontSize: 11.5 }}>/{sollAnzeige(b)}</span></div>
                        {b.bedarfOffen && <div style={{ fontSize: 11, color: C.dim }}>{BEDARF_OFFEN_TEXT}</div>}
                        <div style={{ width: 58, height: 3, borderRadius: "var(--v4-r-pille)", background: C.lineSoft,
                          overflow: "hidden", marginLeft: "auto", marginTop: 3 }}>
                          <div style={{ width: `${anteil}%`, height: "100%",
                            background: b.status === "offen" ? C.dim : b.status === "ok" ? C.ok : b.status === "warn" ? C.warn : C.danger }} /></div>
                      </div>
                      {b.qualFehlt && <span title="Fachkraftquote nicht erfüllt"
                        style={{ width: 7, height: 7, borderRadius: "var(--v4-r-pille)", background: C.danger, flexShrink: 0 }} />}
                    </div>);
                })}
              </div>
            </Card>);
        })}
      </WochenGlas>);
  return <div className="wl-kompakt">{stufe ? <PlanGlas filter={wechsel} label="Woche wählen">{glas}</PlanGlas> : <>{wechsel}{glas}</>}</div>;
}
