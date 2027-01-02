/* ==========================================================================
   ZEITNACHWEIS — Oberfläche: die Ist-Zeiten einer Person im Monat, Tag für Tag (Meine Schichten, Telefon, Personalakte)

   Rechnung und Rechte: src/lib/zeitnachweis.js (dieselbe Engine wie Monatssumme und Lohnausgabe). Hier wird nur angezeigt und
   die Ausgabe angestoßen (akt.exportZeitnachweis prüft den Sichtumfang erneut und meldet zurück, auch bei Ablehnung).
   Zugeklappt nur ein Knopf; aufgeklappt eine gestapelte Tabelle (raster-stapel, data-label), kein Querscrollen bei 390 px.
   `start`: Vorgabe nur für die Prüfung (aufgeklappt).
   ========================================================================== */
import { useEffect, useMemo, useState } from "react";
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { Btn, Pill } from "../ui/bausteine.jsx";
import { zeitnachweisZeilen, zeitnachweisSumme, zeitnachweisSichtbar, nachweisMonatText, TAGES_GRENZE_STUNDEN } from "../lib/zeitnachweis.js";
import { monatVersetzt } from "./monatsknopf.jsx";
import { Icon } from "../gestalt/icons.jsx";
import { fKurz } from "../lib/datum.js";
import { n2, sgn } from "../lib/format.js";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";

const zelle = (v, f) => (v === null || v === undefined ? "–" : f(v));
const rechts = { textAlign: "right", ...NUM };
const STATUS_TON = { "bestätigt": "ok", "zur Prüfung": "warn", "geplant, nicht bestätigt": "neutral", "nicht verfügbar": "neutral" };

/**
 * Zeitnachweis einer Person für einen Monat mit Wahl des Monats und Ausgabe als CSV. Ohne Sichtrecht erscheint nichts.
 */
export function ZeitnachweisKarte({ sitz, m, p, ym, akt, start = false }) {
  const [offen, setOffen] = useState(start === true);
  const [monat, setMonat] = useState(ym);
  const pid = p ? p.id : null;
  useEffect(() => { setMonat(ym); }, [ym, pid]);
  const sichtbar = zeitnachweisSichtbar(sitz, p);
  const { zeilen, ruhe } = useMemo(() => (sichtbar && offen ? zeitnachweisZeilen(m, p, monat) : { zeilen: [], ruhe: [] }), [sichtbar, offen, m, p, monat]);
  const summe = useMemo(() => (sichtbar && offen ? zeitnachweisSumme(m, p, monat) : null), [sichtbar, offen, m, p, monat]);
  if (!sichtbar) return null;
  const kannAusgeben = !!(akt && typeof akt.exportZeitnachweis === "function");
  return (
    <div data-zeitnachweis style={{ marginTop: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
        <Btn size="sm" aria-expanded={offen} onClick={() => setOffen(!offen)}>{offen ? "Zeitnachweis ausblenden" : "Zeitnachweis des Monats"}</Btn>
        {kannAusgeben && <Btn size="sm" onClick={() => akt.exportZeitnachweis(p.id, monat)}>Zeitnachweis als CSV ausgeben</Btn>}
      </div>
      {offen && (<>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", marginTop: 12 }}>
          <Btn size="sm" kind="quiet" onClick={() => setMonat(monatVersetzt(monat, -1))}><Icon n="chevron-links" size={14} />Vormonat</Btn>
          <b style={{ fontSize: 14 }} aria-live="polite">{nachweisMonatText(monat)}</b>
          <Btn size="sm" kind="quiet" onClick={() => setMonat(monatVersetzt(monat, 1))}>Folgemonat<Icon n="chevron-rechts" size={14} /></Btn>
        </div>
        {zeilen.length === 0
          ? <div style={{ fontSize: 13.5, color: C.dim, marginTop: 12, lineHeight: 1.5 }}>Für diesen Monat gibt es keine Dienste und keine Abwesenheiten.</div>
          : (<Scrollbereich label={`Zeitnachweis ${nachweisMonatText(monat)}`}>
            <table className="raster raster-stapel" aria-label="Zeitnachweis des Monats">
              <thead><tr><th scope="col">Tag</th><th scope="col">Dienst</th><th scope="col">Zeit</th><th scope="col" style={{ textAlign: "right" }}>Pause</th>
                <th scope="col" style={{ textAlign: "right" }}>Dauer</th><th scope="col" style={{ textAlign: "right" }}>Zählt</th><th scope="col">Status</th></tr></thead>
              <tbody>{zeilen.map((z) => (
                <tr key={z.art === "sondereinsatz" ? `se:${z.id || z.datum}` : z.datum} data-tag={z.datum}>
                  <td style={{ fontWeight: 600, ...NUM }}>{z.tag}
                    {z.hinweis && <div style={{ fontSize: 12, fontWeight: 400, color: z.lang ? C.warn : C.dim, marginTop: 3 }}>{z.hinweis}</div>}</td>
                  <td data-label="Dienst">{z.bezeichnung}</td>
                  <td data-label="Zeit" style={NUM}>{z.zeit || "–"}</td>
                  <td data-label="Pause" style={rechts}>{z.pause === null ? "–" : `${z.pause} min`}</td>
                  <td data-label="Dauer" style={rechts}>{zelle(z.dauer, n2)}{z.dauer === null ? "" : " h"}</td>
                  <td data-label="Zählt" style={{ ...rechts, fontWeight: 600 }}>{zelle(z.zaehlt, n2)}{z.zaehlt === null ? "" : " h"}</td>
                  <td data-label="Status">{z.art === "abwesenheit" ? <Pill tone="neutral">{z.status}</Pill> : <Pill tone={STATUS_TON[z.status] || "neutral"}>{z.status}</Pill>}</td>
                </tr>))}</tbody>
            </table>
          </Scrollbereich>)}
        {summe && (
          <div data-nachweis-summe style={{ fontSize: 13.5, marginTop: 12, lineHeight: 1.6, ...NUM }}>
            Soll {zelle(summe.soll, n2)} h · Ist {zelle(summe.ist, n2)} h · Ist − Soll {zelle(summe.differenz, sgn)} h · Stundenkonto {zelle(summe.konto, sgn)} h
          </div>)}
        {ruhe.length > 0 && (
          <div role="status" data-nachweis-ruhe style={{ fontSize: 13, color: C.warn, marginTop: 10, lineHeight: 1.55 }}>
            {ruhe.map((r) => `Zwischen ${fKurz(r.vorTag)} und ${fKurz(r.tag)} lagen nur ${n2(r.stunden)} Stunden Ruhezeit (gesetzlich 11, § 5 ArbZG)${r.vorlaeufig ? ", vorläufig" : ""}.`).join(" ")}
            {" "}Das ist ein Hinweis aus den erfassten Zeiten; die Leitung entscheidet.
          </div>)}
        <div style={{ fontSize: 12.5, color: C.dim, marginTop: 8, lineHeight: 1.5 }}>
          „Zählt“ ist die Zeit, die im Stundenkonto und in der Lohnausgabe steht (nach Pause, bei Bereitschaft mit Anrechnung, bei bezahlter
          Abwesenheit als Gutschrift). Ist ein Dienst noch nicht bestätigt, steht dort die Planzeit. Mehr als {TAGES_GRENZE_STUNDEN} Stunden an einem Tag
          sind gekennzeichnet. Entgelte werden nicht berechnet.
        </div>
      </>)}
    </div>);
}
