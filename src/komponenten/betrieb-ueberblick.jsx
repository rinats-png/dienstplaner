/* ==========================================================================
   BETRIEB — Kopf der Verwaltungsseite nach der Designreferenz (Ansicht 37)

   Links die dunkle Betriebskarte (Name, Branche · Bundesland; Personen, Zahl der Einheiten, Wochenarbeitszeit aus dem
   Regelwerk, Höchstarbeitszeit nach § 3 Satz 2 ArbZG) und darunter die Einheiten mit ihrer Personenzahl; rechts eine
   kompakte Tarifwerk-Zusammenfassung mit Sprunglink. Der vollständige Tarifwerk-Editor (src/ansichten/tarifwerk.jsx)
   steht in voller Breite darunter, damit keine leere Spalte entsteht. Nur vorhandene Daten, keine neue Funktion.
   Aussehen in src/app/start-stil.js (nur Tokens).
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
  const einst = m.einstellungen || {};
  const woche = Number(einst.sollWochenstunden);
  const urlaub = Number(einst.urlaubsanspruch);
  const nachtVon = typeof einst.nachtVon === "string" && einst.nachtVon ? einst.nachtVon : null;
  const nachtBis = typeof einst.nachtBis === "string" && einst.nachtBis ? einst.nachtBis : null;
  const tw = m.tarifwerk && typeof m.tarifwerk === "object" ? m.tarifwerk : null;
  return {
    personen: leute.length,
    einheiten,
    branche,
    land,
    woche: Number.isFinite(woche) && woche > 0 ? woche : null,
    hoechst: HOECHST_TAG,
    urlaub: Number.isFinite(urlaub) && urlaub > 0 ? urlaub : null,
    nachtfenster: nachtVon && nachtBis ? `${nachtVon}–${nachtBis}` : null,
    tarifName: tw && typeof tw.name === "string" && tw.name ? tw.name : null,
    tarifStand: tw && typeof tw.stand === "string" && tw.stand ? tw.stand : null,
  };
}

export function BetriebUeberblick({ m, tarifwerk }) {
  const k = betriebKennzahlen(m);
  const gruppen = mehrzahl(m.einheitLabel || "Einheit");
  return (
    <>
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
        <div className="bt-rechts">
          <section className="st-k bt-tarif-kurz" aria-label="Tarifwerk-Zusammenfassung">
            <div className="st-kk">
              <span className="st-chip violett" aria-hidden="true"><Icon n="tarif" size={18} /></span>
              <span style={{ minWidth: 0 }}>
                <b>Tarifwerk</b>
                <small>{k.tarifName ? `${k.tarifName}${k.tarifStand ? ` · Stand ${k.tarifStand}` : ""}` : "Kein Tarifwerk hinterlegt"}</small>
              </span>
            </div>
            <div className="bt-werte">
              <div className="st-wert"><small>Nachtfenster</small><b>{k.nachtfenster || "–"}</b></div>
              <div className="st-wert"><small>Urlaubsanspruch</small><b>{k.urlaub === null ? "–" : `${k.urlaub} Tage`}</b></div>
            </div>
            <div className="bt-tarif-aktionen">
              <a className="btn btn-sm btn-plain bt-tarif-link" href="#betrieb-tarifwerk">Tarifwerk &amp; Vorlagen öffnen</a>
            </div>
          </section>
        </div>
      </div>
      {tarifwerk && <div id="betrieb-tarifwerk" className="bt-tarifwerk">{tarifwerk}</div>}
    </>);
}
