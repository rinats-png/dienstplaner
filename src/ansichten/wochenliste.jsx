/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { zweiterZeiten } from "../lib/format.js";
import { addDays, montag, isoKw, pISO, dow } from "../regelwerk.js";
import { heute, DOW_LANG, fDatum } from "../lib/datum.js";
import { useState, useEffect } from "react";
import { Btn, Card, klickbar, Pill } from "../ui/bausteine.jsx";
import { Icon } from "../gestalt/icons.jsx";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { feiertag } from "../../server/lib/feiertage.mjs";
import { landFuerEinheit } from "../../server/lib/fachpruefung.mjs";
import { standortBundesland } from "../../server/lib/geo.mjs";
import { PlanGlas, WochenGlas, SchichtChip } from "../crystal15/PlanGlas.jsx";
import { sollAnzeige, BEDARF_OFFEN_TEXT } from "../lib/fachlogik.js";
import { dienstartAnzeige } from "../lib/dienstart-archiv.js";

const ISO_TAG_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_MONAT_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** ISO-Montag für einen Monat: enthält der Monat `bezug`, dessen Woche, sonst die Woche des 1. Tags. */
export function wochenAnkerFuerMonat(ym, bezug = heute()) {
  if (typeof ym !== "string" || !ISO_MONAT_RE.test(ym)) return null;
  if (typeof bezug === "string" && ISO_TAG_RE.test(bezug) && bezug.slice(0, 7) === ym) {
    return montag(bezug);
  }
  return montag(`${ym}-01`);
}

/** Sieben ISO-Tage ab dem Montag des Wochenankers (Mo–So). */
export function wochenTage(anker) {
  if (typeof anker !== "string" || !ISO_TAG_RE.test(anker)) return [];
  const start = montag(anker);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** Sichtbarer Datumsbereich einer Woche (z. B. „28.12.2026 – 03.01.2027“). */
export function wochenBereichText(tage) {
  if (!Array.isArray(tage) || !tage.length) return "";
  return `${fDatum(tage[0])} – ${fDatum(tage[tage.length - 1])}`;
}

/* --------------------------------------------------------------------------
   WOCHENLISTE — der Monatsplan auf dem Telefon

   Das Raster hat eine Mindestbreite von 1040 Pixeln. Auf 390 Pixeln bleibt
   davon ein Ausschnitt von drei Tagen, und mit einunddreißig Spalten lässt
   sich daran nichts retten — es braucht eine andere Form, keine kleinere.

   Deshalb eine Liste: sieben Tage untereinander, je Tag die Dienste mit
   ihrem Besetzungsstand. Dieselben Zahlen wie im Raster, dieselbe Prüfung,
   nur senkrecht statt waagerecht. Antippen öffnet den Tag.
   -------------------------------------------------------------------------- */
export function Wochenliste({
  sitz,
  ym,
  oeffneTag,
  bes,
  lage,
  stufe = false,
  wochenAnker: wochenAnkerProp,
  onWochenAnkerChange,
  onHeute,
  heuteSignal = 0,
  standortId = null,
}) {
  const m = sitz.mandant;
  const dienstarten = Array.isArray(m.dienstarten) ? m.dienstarten : [];
  const d0 = heute();
  const istKontrolliert = typeof wochenAnkerProp === "string" && ISO_TAG_RE.test(wochenAnkerProp);

  /* Die Woche, die den heutigen Tag enthält — sonst die erste Woche des Monats. */
  const [ankerLokal, setAnkerLokal] = useState(() => wochenAnkerFuerMonat(ym, d0));
  useEffect(() => {
    if (!istKontrolliert) setAnkerLokal(wochenAnkerFuerMonat(ym, d0));
  }, [ym, d0, istKontrolliert]);
  useEffect(() => {
    if (!istKontrolliert && heuteSignal > 0 && typeof ym === "string" && ISO_MONAT_RE.test(ym)) {
      setAnkerLokal(montag(d0));
    }
  }, [heuteSignal, ym, d0, istKontrolliert]);

  const rohAnker = istKontrolliert ? wochenAnkerProp : ankerLokal;
  const aktiverAnker = rohAnker ? montag(rohAnker) : null;
  const tage = aktiverAnker ? wochenTage(aktiverAnker) : [];
  if (!tage.length) return null;
  const bereichText = wochenBereichText(tage);
  const kw = isoKw(tage[0]);
  const heuteInWoche = tage.includes(d0);

  const schiebeWoche = (delta) => {
    const ziel = addDays(aktiverAnker, delta * 7);
    if (!istKontrolliert) setAnkerLokal(ziel);
    if (onWochenAnkerChange) onWochenAnkerChange(ziel);
  };

  const springeHeute = () => {
    const ziel = montag(d0);
    if (!istKontrolliert) setAnkerLokal(ziel);
    if (onHeute) onHeute(ziel);
    else if (onWochenAnkerChange) onWochenAnkerChange(ziel);
  };

  const wechsel = (
    <div className={stufe ? "c15-wnav" : undefined} style={stufe ? undefined : { display: "flex", alignItems: "center", justifyContent: "space-between",
      flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
      <Btn size="sm" data-nav="davor" aria-label="Vorige Woche" onClick={() => schiebeWoche(-1)}><Icon n="chevron-links" size={14} /> Vorige Woche</Btn>
      <span aria-live="polite" style={{ fontSize: 13, color: C.dim, ...NUM }}>
        KW {kw} · {bereichText}</span>
      <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
        <Btn size="sm" kind={heuteInWoche ? "quiet" : "plain"} aria-current={heuteInWoche ? "date" : undefined} onClick={springeHeute}>Heute</Btn>
        <Btn size="sm" data-nav="danach" aria-label="Nächste Woche" onClick={() => schiebeWoche(1)}>Nächste Woche <Icon n="chevron-rechts" size={14} /></Btn>
      </div>
    </div>);
  /* Crystal 1.5 (Absatz am Wochenplan): am Rechner sitzt die Wochenwahl in derselben Stufe wie die Filterleiste des Monatsplans
     (PlanGlas, eine Form); auf dem Telefon bleibt die schlichte Zeile. */

  const wochenLand = (() => {
    if (standortId && standortId !== "ALLE" && Array.isArray(m.standorte)) {
      const st = m.standorte.find((x) => x && x.id === standortId);
      const bl = standortBundesland(st);
      if (bl) return bl;
    }
    const bereich = sitz && sitz.person && sitz.person.bereich;
    if (bereich && bereich !== "ALLE") return landFuerEinheit(m, bereich);
    if (Array.isArray(m.einheiten) && m.einheiten.length === 1 && m.einheiten[0]) return landFuerEinheit(m, m.einheiten[0].id);
    return landFuerEinheit(m, undefined);
  })();
  const glas = (
      <WochenGlas>
        {tage.map((d) => {
          const fei = feiertag(d, wochenLand);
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
                aria-current={istHeute ? "date" : undefined}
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
