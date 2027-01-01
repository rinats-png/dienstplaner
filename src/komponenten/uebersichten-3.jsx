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
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { fKurz, DOW } from "../lib/datum.js";
import { zweiterZeiten, zeitText } from "../lib/format.js";
import { abwArt } from "../lib/fachlogik.js";
import { addDays, dow, pad } from "../regelwerk.js";
import { lesbar } from "../ui/thema.js";
import { FEST_EINGEPLANT_TEXT } from "../ansichten/anheftungen.jsx";
import { UebersichtStil, Kopf } from "./uebersichten.jsx";
import { handbuchStand, kuerzelVon, welleText, telefonDienstort } from "./uebersichten-daten.js";
import { RECHTSTEXTE_ANGEZEIGT } from "../rechtstexte-anzeige.js";

/* -------------------------------- 03 Hilfe ------------------------------ */
const RECHT_KURZ = { impressum: "Impressum", datenschutz: "Datenschutz", agb: "AGB", avv: "AVV", vvz: "VVZ" };
const HILFE_WEGE = [
  { ziel: "handbuch", icon: "buch", ton: "blau", titel: "Handbuch", text: "Jede Ansicht, jeder Begriff, jede Regel" },
  { ziel: "ablauf", icon: "pruefliste", ton: "", titel: "Ablauf", text: "Was noch fehlt, in der richtigen Reihenfolge" },
  { ziel: "rechtliches", icon: "schild", ton: "violett", titel: "Rechtliches",
    text: RECHTSTEXTE_ANGEZEIGT.map((id) => RECHT_KURZ[id]).filter(Boolean).join(", ") || "Rechtliche Angaben" },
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

/* W3-Abgleich (Referenz 03): dunkle Karte „Häufig gefragt“ rechts neben „Uns fragen“. Keine neue Funktion: jede Frage
   nennt, wo die Antwort steht, und öffnet das Handbuch (für jede Rolle erreichbar, durchsuchbar). */
const HILFE_HAEUFIG = [
  { frage: "Wer sieht meinen Plan?", wo: "Rollen und Rechte · Handbuch" },
  { frage: "Was prüft CENTRIC?", wo: "Ruhezeit, Höchstarbeitszeit, Besetzung · Prüfung" },
  { frage: "Wie melde ich mich krank?", wo: "Meine Schichten → Krank melden" },
  { frage: "Wie tausche ich einen Dienst?", wo: "Tauschbörse · Handbuch" },
];
export function HilfeHaeufig({ gehZu }) {
  return (
    <div className="uv-k dunkel uv-liste">
      <UebersichtStil />
      <div className="uv-kopf">
        <span className="uv-chip" aria-hidden="true"><Icon n="info" size={18} /></span>
        <h2>Häufig gefragt</h2>
      </div>
      {HILFE_HAEUFIG.map((f) => (
        <button key={f.frage} type="button" className="uv-eintrag dunkel" onClick={() => gehZu("handbuch")}>
          <span><b>{f.frage}</b><small>{f.wo}</small></span>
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
      <Scrollbereich label="Zeitachse der Woche, Dienstbänder über 24 Stunden">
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
              <div className="spur" style={{ height: (z.lagen + (z.ohne ? 1 : 0)) * LAGE_H }}>
                {z.teile.map((t) => (
                  <button key={t.key} type="button"
                    className={`uv-za-band${t.ton ? ` ${t.ton}` : ""}${t.fortsetzung ? " weiter" : ""}`}
                    style={{ left: pct(t.von), width: pct(t.bis - t.von), top: t.lage * LAGE_H, "--f": t.da.farbe }}
                    aria-label={`${t.text ? `${t.text} · ` : ""}${t.da.name} ${t.da.start}–${t.da.ende}${zweiterZeiten(t.da)}${t.fortsetzung ? " (vom Vortag)" : ""} · ${fKurz(z.datum)} öffnen`}
                    title={`${t.da.name} ${t.da.start}–${t.da.ende}${zweiterZeiten(t.da)}`}
                    onClick={() => oeffneTag(z.datum)}>{t.text || (t.fortsetzung ? (t.da.kurz ? `${t.da.kurz} (Forts.)` : "Forts.") : "")}</button>))}
                {z.ohne && <div className="uv-za-ohne">
                  {z.ohne.map((t) => (
                    <button key={t.key} type="button" className={`uv-za-band${t.ton ? ` ${t.ton}` : ""}`}
                      style={{ "--f": t.da.farbe }}
                      aria-label={`${t.da.name} · ${zeitText(t.da)} · ${t.text} · ${fKurz(z.datum)} öffnen`}
                      onClick={() => oeffneTag(z.datum)}>{t.da.name} · {zeitText(t.da)} · {t.text}</button>))}
                </div>}
                {heute && zeigtJetzt && <span className="uv-za-jetzt" style={{ left: pct(jetztMin) }} />}
              </div>
            </div>);
        })}
        <div className="uv-legende">
          {zeigtJetzt && <span>Rote Linie: jetzt, {uhr(jetztMin)} Uhr</span>}
          <span>Dienste über Mitternacht laufen am Folgetag ab 0 Uhr weiter (blass).</span>
        </div>
      </div>
      </Scrollbereich>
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
        const ort = telefonDienstort(m, woche.personId, x.datum, da);
        return (
          <button key={x.datum} type="button" className={`uv-k uv-pw-tag${x.datum === heuteD ? " heute" : ""}`}
            onClick={() => waehle(x.datum, x.t)}>
            <span className="datum"><small>{DOW[dow(x.datum)]}</small><b>{Number(x.datum.slice(8))}</b></span>
            {da ? (<>
              <span className="uv-pw-dienst" style={{ "--f": da.farbe, color: lesbar(da.farbe, 5.2) }}>{da.name}</span>
              <span className="uv-leise">{zeitText(da)}{ort ? ` · ${ort}` : ""}</span>
            </>) : <span className="uv-leise">{x.abwesenheit ? abwArt(x.abwesenheit.art).label
              : x.t && x.t.quelle === "entwurf" ? "noch nicht veröffentlicht" : "frei"}</span>}
            {da && fest(x.datum) && <span className="uv-pill fest" data-fest-eingeplant="">{FEST_EINGEPLANT_TEXT}</span>}
          </button>);
      })}
    </div>);
}

/* ------------------------------ 31 Lenkzeiten --------------------------- */
/** Die Grenzen aus fahrzeit.js (GRENZEN) als Regeln mit Fundstelle — derselbe Inhalt wie der bisherige Textkasten. */
export const LENKZEIT_REGELN = [
  { titel: "Täglich 9 h, zweimal 10 h", text: "je Woche · Art. 6 Abs. 1" },
  { titel: "56 h je Woche, 90 h in zwei Wochen", text: "Art. 6 Abs. 2, 3" },
  { titel: "Nach 4,5 h: 45 Min. Pause", text: "teilbar in 15 + 30, nicht umgekehrt · Art. 7" },
  { titel: "11 h tägliche Ruhe", text: "dreimal 9 h erlaubt zwischen zwei Wochenruhezeiten · Art. 8" },
];
/** Seitenkarte mit Regelzeilen (Referenz 31 „Wonach gerechnet wird“). */
export function RegelKarte({ titel, regeln, fuss }) {
  return (
    <section className="uv uv-k uv-regeln" aria-label={titel}>
      <UebersichtStil />
      <Kopf icon="info" ton="warn" titel={titel} />
      {regeln.map((r) => (
        <div key={r.titel} className="uv-regel"><b>{r.titel}</b><small>{r.text}</small></div>))}
      {fuss && <p className="uv-fuss">{fuss}</p>}
    </section>);
}

/* ---------------------------- 33 Belastbarkeit -------------------------- */
/** Rotes Band über der Seite: erste Woche ohne Reserve; „Im Plan ansehen“ öffnet den schwächsten Tag. */
export function ReserveBand({ band, oeffneTag }) {
  if (!band) return null;
  return (
    <div className="uv uv-band rot" role="status">
      <UebersichtStil />
      <span className="uv-chip rot"><Icon n="warnung" size={18} /></span>
      <div className="text"><b>{band.titel}</b><small>{band.text}</small></div>
      <button type="button" className="uv-knopf voll" onClick={() => oeffneTag(band.tag)}>Im Plan ansehen</button>
    </div>);
}

/** Krankheitswelle als dunkle Karte: eine Durchrechnung groß, Auswahl der vier Anteile; Zahlen aus ausfallSzenario. */
export function WelleKarte({ szenarien, wahl, setWahl }) {
  const s = szenarien.find((x) => x.anteil === wahl) || szenarien[0];
  if (!s) return null;
  const t = welleText(s);
  return (
    <section className="uv uv-k dunkel uv-welle" aria-label="Krankheitswelle">
      <UebersichtStil />
      <Kopf icon="krank" titel="Krankheitswelle" sub={t.titel} />
      <div className="uv-welle-wahl" role="group" aria-label="Anteil, der ausfällt">
        {szenarien.map((x) => (
          <button key={x.anteil} type="button" aria-pressed={x === s} className={x === s ? "an" : ""}
            onClick={() => setWahl(x.anteil)}>{Math.round(x.anteil * 100)} %</button>))}
      </div>
      <div className="uv-zahl gross">{t.gross}</div>
      <p className="uv-welle-satz">{t.text}</p>
      <div className="uv-welle-fakten">
        <span><small>Ergebnis</small><b>{s.haltbar ? "hält" : "reißt"}</b></span>
        <span><small>Unterbesetzte Dienste</small><b>{s.unter}</b></span>
        <span><small>Ganz ohne Besetzung</small><b>{s.leer}</b></span>
      </div>
    </section>);
}
