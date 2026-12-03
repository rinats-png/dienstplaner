/* ==========================================================================
   ÜBERSICHTEN NACH DER DESIGNREFERENZ (W8, dritter Auftrag) — Oberfläche

     03 Hilfe         HilfeWege: drei Kopfkarten Handbuch, Ablauf, Rechtliches
     02 Handbuch      HandbuchKacheln: Kapitel als Kachelraster (Nummer, Titel, Dauer, erledigt x/y)
     07 Zeitachse     ZeitachseWoche: je Tag eine Zeile, Stundenachse 0–24 oben, Dienste als Bänder, Linie „jetzt“
     44 Telefon Plan  PlanWoche: Kalenderwoche mit Blättern, sieben Tageskarten

   Nur bestehende Daten und Handlungen (handbuchKapitel, tagesband, personTag; waehle/oeffneTag reichen die Ansichten
   herein). Zahlen: uebersichten-daten.js. Aussehen: uebersichten-stil.js (nur Tokens; Dienstfarbe als Variable --f aus
   den Daten). Test: pruefungen/w8-uebersichten-3.test.js.
   ========================================================================== */
import { Icon } from "../gestalt/icons.jsx";
import { Seg } from "../ui/bausteine.jsx";
import { fKurz, DOW } from "../lib/datum.js";
import { abwArt } from "../lib/fachlogik.js";
import { addDays, dow, pad } from "../regelwerk.js";
import { lesbar } from "../ui/thema.js";
import { FEST_EINGEPLANT_TEXT } from "../ansichten/anheftungen.jsx";
import { UebersichtStil } from "./uebersichten.jsx";
import { handbuchStand, kuerzelVon } from "./uebersichten-daten.js";

/* -------------------------------- 03 Hilfe ------------------------------ */
const HILFE_WEGE = [
  { ziel: "handbuch", icon: "buch", ton: "blau", titel: "Handbuch", text: "Jede Ansicht, jeder Begriff, jede Regel" },
  { ziel: "ablauf", icon: "pruefliste", ton: "", titel: "Ablauf", text: "Was noch fehlt, in der richtigen Reihenfolge" },
  { ziel: "rechtliches", icon: "schild", ton: "violett", titel: "Rechtliches", text: "Impressum, Datenschutz, AVV" },
];
/** Drei Kopfkarten; gehZu wie die bisherigen Wege „Öffnen“. */
export function HilfeWege({ gehZu }) {
  return (
    <div className="uv uv-3">
      <UebersichtStil />
      {HILFE_WEGE.map((w) => (
        <button key={w.ziel} type="button" className="uv-k uv-weg" onClick={() => gehZu(w.ziel)}>
          <span className="uv-zeile-k">
            <span className={`uv-chip${w.ton ? ` ${w.ton}` : ""}`}><Icon n={w.icon} size={18} /></span>
            <span className="uv-pfeil klein" aria-hidden="true"><Icon n="pfeil-rechts" size={16} /></span>
          </span>
          <span><b className="titel">{w.titel}</b><small className="uv-leise">{w.text}</small></span>
        </button>))}
    </div>);
}

/* ------------------------------ 02 Handbuch ----------------------------- */
export function HandbuchKacheln({ kapitel, offenId, gelesen, waehle }) {
  return (
    <div className="uv uv-hb">
      <UebersichtStil />
      {handbuchStand(kapitel, gelesen).map((k) => (
        <button key={k.id} type="button" className={`uv-k uv-hb-kachel${k.id === offenId ? " an" : ""}`}
          aria-current={k.id === offenId ? "true" : undefined} onClick={() => waehle(k.id)}>
          <span className="uv-zeile-k">
            <span className={`uv-chip ${k.fertig ? "ok" : "blau"}`}><Icon n={k.fertig ? "haken" : "buch"} size={16} /></span>
            <small className="uv-leise">{k.dauer}</small>
          </span>
          <b className="titel">{k.nr}. {k.titel}</b>
          <small className="uv-leise">{k.erledigt} von {k.gesamt} erledigt</small>
        </button>))}
    </div>);
}

/** Umschalter Kacheln | Liste (die bisherige Kapitelliste bleibt wählbar). */
export function HandbuchForm({ wert, setze }) {
  return <Seg value={wert} onChange={setze} options={[{ id: "kacheln", label: "Kacheln" }, { id: "liste", label: "Liste" }]} />;
}

/* ------------------------- 07 Zeitachse (Woche) ------------------------- */
const LAGE_H = 44;
const pct = (min) => `${(min / 1440) * 100}%`;
const uhr = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

/** zeilen aus wochenBand; aus(datum) blendet Tage ab (nur knappe Tage); jetztMin = Minuten seit Mitternacht. */
export function ZeitachseWoche({ zeilen, heuteD, jetztMin, oeffneTag, aus }) {
  const zeigtJetzt = jetztMin !== null && jetztMin !== undefined && zeilen.some((z) => z.datum === heuteD);
  return (
    <div className="uv">
      <UebersichtStil />
      <div className="uv-k uv-za">
        <div className="uv-za-achse" aria-hidden="true">
          <span />
          <div className="skala">
            {[0, 3, 6, 9, 12, 15, 18, 21, 24].map((hh) => <span key={hh} style={{ left: pct(hh * 60) }}>{pad(hh)}</span>)}
          </div>
        </div>
        {zeilen.map((z) => {
          const heute = z.datum === heuteD;
          return (
            <div key={z.datum} className={`uv-za-tag${heute ? " heute" : ""}${aus && aus(z.datum) ? " aus" : ""}`}>
              <div className="datum"><small>{DOW[dow(z.datum)]}</small><b>{Number(z.datum.slice(8))}</b></div>
              <div className="spur" style={{ height: z.lagen * LAGE_H }}>
                {z.teile.map((t) => (
                  <button key={t.key} type="button"
                    className={`uv-za-band${t.ton ? ` ${t.ton}` : ""}${t.fortsetzung ? " weiter" : ""}`}
                    style={{ left: pct(t.von), width: pct(t.bis - t.von), top: t.lage * LAGE_H, "--f": t.da.farbe,
                      color: lesbar(t.da.farbe) }}
                    aria-label={`${t.text ? `${t.text} · ` : ""}${t.da.name} ${t.da.start}–${t.da.ende}${t.fortsetzung ? " (vom Vortag)" : ""} · ${fKurz(z.datum)} öffnen`}
                    title={`${t.da.name} ${t.da.start}–${t.da.ende}`}
                    onClick={() => oeffneTag(z.datum)}>{t.text}</button>))}
                {heute && zeigtJetzt && <span className="uv-za-jetzt" style={{ left: pct(jetztMin) }} />}
              </div>
            </div>);
        })}
        <div className="uv-legende">
          {zeigtJetzt && <span>Rote Linie: jetzt, {uhr(jetztMin)} Uhr</span>}
          <span>Dienste über Mitternacht laufen am Folgetag ab 0 Uhr weiter (blass).</span>
        </div>
      </div>
    </div>);
}

/* ------------------------------ 04 Übergabe ----------------------------- */
/** b aus besetzung(m, datum)[dienstId]: je Person eine getönte Zeile mit Kürzel, Name und Funktion. */
export function UebergabeBesetzung({ b }) {
  const leute = (b && b.personen) || [];
  const fehlt = b ? Math.max(0, (b.soll || 0) - (b.anzahl || 0)) : 0;
  return (
    <div className="uv">
      <UebersichtStil />
      <div className="uv-k uv-ueb-besetzung">
        <div className="uv-zeile-k">
          <span className="uv-chip ok" aria-hidden="true"><Icon n="personen" size={18} /></span>
          <div style={{ flex: 1 }}>
            <b className="titel">Besetzung dieser Schicht</b>
            {leute.length > 0 && <small className="uv-leise">
              {leute.length} {leute.length === 1 ? "Person" : "Personen"} · {fehlt ? `${fehlt} ${fehlt === 1 ? "fehlt" : "fehlen"}` : "vollständig"}
            </small>}
          </div>
        </div>
        {leute.length ? leute.map((p) => (
          <div key={p.id} className="uv-ueb-person">
            <span className="uv-ava" aria-hidden="true">{kuerzelVon(p)}</span>
            <b>{p.vorname} {p.nachname}</b>
            <small className="uv-leise">{p.funktion}</small>
          </div>)) : <small className="uv-leise">Niemand eingeteilt</small>}
      </div>
    </div>);
}

/* ------------------------- 44 Telefon Mein Plan ------------------------- */
/** woche aus planWoche; blaettern(±1) wechselt die Woche; waehle(datum, t) öffnet das Tagblatt wie die Liste. */
export function PlanWoche({ m, woche, heuteD, blaettern, waehle, fest }) {
  const map = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));
  return (
    <div className="uv uv-pw">
      <UebersichtStil />
      <div className="uv-pw-kopf">
        <div><small className="uv-leise">{fKurz(woche.ab)} – {fKurz(addDays(woche.ab, 6))}</small><b>KW {woche.kw}</b></div>
        <button type="button" className="uv-pfeil" aria-label="Vorige Woche" onClick={() => blaettern(-1)}>
          <Icon n="chevron-links" size={18} /></button>
        <button type="button" className="uv-pfeil" aria-label="Nächste Woche" onClick={() => blaettern(1)}>
          <Icon n="chevron-rechts" size={18} /></button>
      </div>
      {woche.tage.map((x) => {
        const da = x.dienstId && map[x.dienstId];
        return (
          <button key={x.datum} type="button" className={`uv-k uv-pw-tag${x.datum === heuteD ? " heute" : ""}`}
            onClick={() => waehle(x.datum, x.t)}>
            <span className="datum"><small>{DOW[dow(x.datum)]}</small><b>{Number(x.datum.slice(8))}</b></span>
            {da ? (<>
              <span className="uv-pw-dienst" style={{ "--f": da.farbe, color: lesbar(da.farbe) }}>{da.name}</span>
              <span className="uv-leise">{da.start}–{da.ende}</span>
            </>) : <span className="uv-leise">{x.abwesenheit ? abwArt(x.abwesenheit.art).label : "frei"}</span>}
            {da && fest(x.datum) && <span className="uv-pill still">{FEST_EINGEPLANT_TEXT}</span>}
          </button>);
      })}
    </div>);
}
