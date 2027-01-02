/* ==========================================================================
   13 SONDEREINSÄTZE NACH DER DESIGNREFERENZ (W5, D14) — Kennzahlreihe und Vorlagen

   Referenz: design/referenz/ansichten/hell/13_Sondereinsätze_1440x1024.png.
   Kennzahlen kommen aus der bestehenden Fachlogik (sondereinsaetze in lib/belastung.js); Vorlagen füllen nur das
   Formular der Ansicht vor (nichts wird ohne „Anlegen“ gespeichert). Aussehen über die Übersichtsbausteine (W8,
   uebersichten-stil.js, nur Tokens). Test: pruefungen/w5-sondereinsaetze-13.test.js.
   ========================================================================== */
import { Icon } from "../gestalt/icons.jsx";
import { addDays } from "../regelwerk.js";
import { n1, zahl } from "../lib/format.js";
import { UebersichtStil, Kopf } from "./uebersichten.jsx";

const tm = (d) => `${Number(d.slice(8, 10))}.${Number(d.slice(5, 7))}.`;

/** Zeitraum, Anzahl und Stundensumme der Einsätze im Zeitraum (liste = sondereinsaetze(m, von, bis)). */
export function sonderKennzahlen(liste, von, bis) {
  const stunden = Math.round(liste.reduce((s, x) => s + (x.stunden ? x.stunden.gesamt : 0), 0) * 10) / 10;
  return { zeitraum: `${tm(von)}–${tm(bis)}`, anzahl: liste.length, stunden };
}

/** Typische Sondereinsätze zum Übernehmen (Referenz 13). wochentag: 0 = Montag … 6 = Sonntag (nächster ab heute). */
export const SONDER_VORLAGEN = Object.freeze([
  Object.freeze({ id: "sommerfest", titel: "Sommerfest", unten: "Sa, 6 Stunden, 3 Personen", icon: "stern", ton: "violett",
    start: "14:00", ende: "20:00", wochentag: 5 }),
  Object.freeze({ id: "facharzt", titel: "Begleitung Facharzt", unten: "2–4 Stunden, 1 Person", icon: "fahrzeug", ton: "blau",
    start: "09:00", ende: "12:00" }),
  Object.freeze({ id: "sitzwache", titel: "Sitzwache", unten: "Nacht, 1 Person", icon: "uhr", ton: "warn",
    start: "22:00", ende: "06:00" }),
]);

/** Vorbelegung des Formulars „Sondereinsatz anlegen“ aus einer Vorlage (ohne Vorlage: die bisherigen Vorgaben). */
export function vorlageFormular(v, heute) {
  if (!v) return { bezeichnung: "", datum: heute, start: "18:00", ende: "23:00" };
  let datum = heute;
  if (typeof v.wochentag === "number") {
    const wt = (new Date(`${heute}T12:00:00Z`).getUTCDay() + 6) % 7;
    datum = addDays(heute, (v.wochentag - wt + 7) % 7);
  }
  return { bezeichnung: v.titel, datum, start: v.start, ende: v.ende };
}

/** Drei Kacheln: Zeitraum, Sondereinsätze im Zeitraum, Stunden gesondert im Nachweis. */
export function SonderKennzahlen({ k, children }) {
  return (
    <div className="uv uv-3 uv-innen" style={{ marginBottom: 16 }}>
      <UebersichtStil />
      <div className="uv-k uv-kz">
        <span className="l">Zeitraum</span>
        <span className="uv-zahl">{k.zeitraum}</span>
        {children}
      </div>
      <div className="uv-k uv-kz">
        <span className="l">Sondereinsätze</span>
        <span className="uv-zahl">{zahl(k.anzahl)}</span>
        <span className="u">im Zeitraum</span>
      </div>
      <div className="uv-k uv-kz">
        <span className="l">Stunden</span>
        <span className="uv-zahl">{n1(k.stunden)}<small>h</small></span>
        <span className="u">gesondert im Nachweis</span>
      </div>
    </div>);
}

/** Karte „Typische Sondereinsätze — zum Übernehmen“; onUebernehmen(vorlage) öffnet das vorbelegte Formular. */
export function SonderVorlagen({ onUebernehmen }) {
  return (
    <div className="uv-k">
      <UebersichtStil />
      <Kopf icon="info" ton="ok" titel="Typische Sondereinsätze" sub="zum Übernehmen" />
      <div className="uv-liste" style={{ marginTop: 14 }}>
        {SONDER_VORLAGEN.map((v) => (
          <div key={v.id} className="uv-wert uv-zeile-k" style={{ alignItems: "center" }}>
            <span className={`uv-chip ${v.ton}`}><Icon n={v.icon} size={16} /></span>
            <span style={{ flex: 1, minWidth: 0 }}><b>{v.titel}</b>
              <small className="uv-leise" style={{ display: "block" }}>{v.unten}</small></span>
            <button type="button" className="uv-knopf klein" aria-label={`${v.titel} übernehmen`}
              onClick={() => onUebernehmen(v)}>Übernehmen</button>
          </div>))}
      </div>
    </div>);
}
