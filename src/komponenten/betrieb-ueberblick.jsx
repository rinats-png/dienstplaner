/* ==========================================================================
   BETRIEB — Kopf der Verwaltungsseite nach der Designreferenz (Ansicht 37)

   Links die dunkle Betriebskarte (Name, Branche · Bundesland; Personen, Zahl der Einheiten, Wochenarbeitszeit aus dem
   Regelwerk, Höchstarbeitszeit nach § 3 Satz 2 ArbZG) und darunter die Einheiten mit ihrer Personenzahl; rechts das
   Tarifwerk (die vorhandene Karte aus src/ansichten/tarifwerk.jsx, unverändert). Nur vorhandene Daten, keine neue
   Funktion: Bearbeitet wird alles weiter in den Abschnitten darunter. Aussehen in src/app/start-stil.js (nur Tokens).
   ========================================================================== */
import { aktive, BRANCHEN, LAENDER } from "../lib/fachlogik.js";
import { einheitAm } from "../../server/lib/fachpruefung.mjs";
import { HOECHST_TAG } from "../../server/lib/regelwerk.mjs";
import { mehrzahl } from "../lib/rollen.js";
import { heute } from "../lib/datum.js";
import { n1 } from "../lib/format.js";
import { Icon } from "../gestalt/icons.jsx";

const TOENE = ["gruen", "blau", "violett"];

/** Kennzahlen des Betriebs aus dem Bestand; rein. @param {any} m @param {string} [tag] */
export function betriebKennzahlen(m, tag = heute()) {
  const leute = aktive(m, tag);
  const einheiten = (m.einheiten || []).map((e) => ({
    id: e.id, name: e.name, pool: !!e.pool, personen: leute.filter((p) => einheitAm(p, tag) === e.id).length }));
  const branche = (BRANCHEN.find(([id]) => id === m.branche) || [])[1] || "";
  const land = (LAENDER.find(([id]) => id === m.bundesland) || [])[1] || "";
  const woche = Number((m.einstellungen || {}).sollWochenstunden);
  return { personen: leute.length, einheiten, branche, land, woche: Number.isFinite(woche) && woche > 0 ? woche : null, hoechst: HOECHST_TAG };
}

export function BetriebUeberblick({ m, tarifwerk }) {
  const k = betriebKennzahlen(m);
  const gruppen = mehrzahl(m.einheitLabel || "Einheit");
  return (
    <div className="bt-raster">
      <div className="bt-links">
        <section className="st-k st-held bt-held" aria-label={`Betrieb ${m.name}`}>
          <div className="st-kk">
            <span className="st-chip" aria-hidden="true"><Icon n="haus" size={20} /></span>
            <span style={{ minWidth: 0 }}><b>{m.name}</b><small>{[k.branche, k.land].filter(Boolean).join(" · ")}</small></span>
          </div>
          <div className="bt-werte">
            <div className="st-wert"><small>Personen</small><b>{k.personen}</b></div>
            <div className="st-wert"><small>{gruppen}</small><b>{k.einheiten.length}</b></div>
            <div className="st-wert"><small>Wochenarbeitszeit</small><b>{k.woche === null ? "–" : `${n1(k.woche)} h`}</b></div>
            <div className="st-wert"><small>Höchstarbeitszeit</small><b>{k.hoechst} h</b></div>
          </div>
        </section>
        <h2 className="bt-rubrik">{gruppen}</h2>
        <ul className="bt-liste">
          {k.einheiten.map((e, i) => (
            <li key={e.id} className="bt-einheit">
              <span className={`st-chip ${TOENE[i % TOENE.length]}`} aria-hidden="true"><Icon n="haus" size={18} /></span>
              <span style={{ minWidth: 0 }}><b>{e.name}</b>
                <small>{e.personen === 1 ? "1 Person" : `${e.personen} Personen`}{e.pool ? " · Springerpool" : ""}</small></span>
            </li>))}
        </ul>
      </div>
      <div className="bt-rechts">{tarifwerk}</div>
    </div>);
}
