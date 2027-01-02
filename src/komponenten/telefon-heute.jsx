/* ==========================================================================
   TELEFON „HEUTE“ — Bausteine nach der Designreferenz, Ansicht 43 (design/referenz/)

   Kopf mit Datum, Gruß und Kürzel; Wochenleiste mit den eigenen Diensten; zwei Kacheln (Stunden im Monat, Tausch).
   Eingehängt in MHeute (src/ansichten/mobil.jsx); Dienstkarte, Stempeln, Korrekturen, Aushänge und Aufgaben bleiben dort.

   Keine erfundene Zahl: Dienste aus personTag (ohne unveröffentlichte Entwürfe), Stunden aus istStunden/sollStunden
   (ohne Ist-Daten steht nur das Soll, wie in „Meine Schichten“), Tauschanfragen aus m.anfragen. Aussehen:
   src/app/start-stil.js (nur Tokens).
   ========================================================================== */
import { addDays, dow, toMin, dauer } from "../regelwerk.js";
import { einheitAm } from "../../server/lib/fachpruefung.mjs";
import { einsatzortAnzeige } from "../stempelvorgang.js";
import { Icon } from "../gestalt/icons.jsx";
import { DOW, fLang } from "../lib/datum.js";
import { n1 } from "../lib/format.js";
import { personTag, istStunden, sollStunden } from "../lib/fachlogik.js";
import { gruss, kuerzel } from "./startkacheln.jsx";
import { offeneGesuche } from "../lib/tauschgesuche.js";

export function TelefonKopf({ p, d0 }) {
  const vorname = (p.vorname || "").trim();
  return (
    <div className="th-kopf">
      <div style={{ minWidth: 0 }}>
        <small>{fLang(d0)}</small>
        {/* Referenz 43: „Hallo, Lukas“ — kurz und ohne Tageszeit; ohne Vornamen der Gruß nach der Uhrzeit. */}
        <h1>{vorname ? <>Hallo, {vorname}</> : <>{gruss()}</>}</h1>
      </div>
      <span className="th-ava" aria-hidden="true">{kuerzel(p)}</span>
    </div>);
}

/** Zeile unter der Uhrzeit der Dienstkarte (Referenz 43: „Wohnbereich 2 · in 2 Std. 40 Min.“): Bereich der Person an dem Tag,
 *  wirksamer Ort, dann die Zeit bis Dienstbeginn — ab Beginn die Dauer des Dienstes. */
export function heldOrt(m, p, d, da, jetzt = new Date()) {
  const e = (m.einheiten || []).find((x) => x.id === einheitAm(p, d));
  const ort = einsatzortAnzeige(m, p, d, da);
  /* Tageszuordnungen haben Vorrang. Bei einem ungültigen Einsatzort keinen anderen Ort suggerieren. */
  const ortText = ort.ungueltig ? "Einsatzort nicht nutzbar"
    : ort.art === "standort" && ort.quelle === "dienstart" ? da.ort : ort.label;
  const rest = toMin(da.start) - (jetzt.getHours() * 60 + jetzt.getMinutes());
  const std = Math.floor(rest / 60), min = rest % 60;
  const zeit = rest > 0 ? `in ${[std ? `${std} Std.` : "", min ? `${min} Min.` : ""].filter(Boolean).join(" ")}` : `${n1(dauer(da))} h`;
  return [e ? e.name : null, ortText, zeit].filter(Boolean).join(" · ");
}

/** Abgezogene Pause der Dienstart, sonst leer — erklärt den Unterschied zwischen Uhrzeiten und Stunden. */
export const pauseText = (da) => (da.pause > 0 ? `${da.pause} min Pause` : "");
export const dauerText = (da) => [`${n1(dauer(da))} h`, pauseText(da)].filter(Boolean).join(" · ");

/** Nächster eigener, veröffentlichter Dienst nach heute (bis 14 Tage), für die dunkle Karte ohne Dienst heute (Referenz 43).
 *  Entwurfstage zählen nicht (personTag liefert dort quelle „entwurf“ ohne Dienst), wie in der Wochenleiste. */
export function naechsterDienst(m, p, d0, tage = 14) {
  const map = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));
  for (let i = 1; i <= tage; i++) {
    const d = addDays(d0, i), t = personTag(m, p, d);
    if (t.quelle !== "entwurf" && t.dienstId && map[t.dienstId]) return { d, da: map[t.dienstId] };
  }
  return null;
}

/** Montag bis Sonntag dieser Woche; ein Punkt in Dienstfarbe an Tagen mit eigenem (veröffentlichtem) Dienst. */
export function TelefonWoche({ m, p, d0, onPlan }) {
  const mo = addDays(d0, -dow(d0));
  const map = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));
  const tage = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(mo, i);
    const t = personTag(m, p, d);
    const da = t.quelle !== "entwurf" && t.dienstId ? map[t.dienstId] : null;
    return { d, i, da };
  });
  return (
    <nav className="th-woche" aria-label="Diese Woche">
      {tage.map(({ d, i, da }) => (
        <button key={d} type="button" className={`th-tag${d === d0 ? " heute" : ""}`} onClick={onPlan}
          aria-current={d === d0 ? "date" : undefined}>
          {/* WCAG 2.5.3: Name aus dem Inhalt („Mo 9. – Frühdienst“), nicht aus einem aria-label, das vom sichtbaren „Mo“ „9“
              abwich (axe label-content-name-mismatch). Das Leerzeichen trennt die Wörter; im Flex-Stapel bleibt es unsichtbar. */}
          <small>{DOW[i]}</small>{" "}<b>{Number(d.slice(8))}</b><span className="nurLeser">. – {da ? da.name : "kein Dienst"}</span>
          <i className="th-punkt" style={da ? { background: da.farbe } : undefined} aria-hidden="true" />
        </button>))}
    </nav>);
}

function Ring({ anteil, oben, unten }) {
  const r = 40, u = 2 * Math.PI * r;
  return (
    <div className="th-ring">
      <svg width="96" height="96" viewBox="0 0 96 96" aria-hidden="true">
        <circle className="spur" cx="48" cy="48" r={r} fill="none" strokeWidth="9" />
        <circle className="wert" cx="48" cy="48" r={r} fill="none" strokeWidth="9" strokeLinecap="round"
          strokeDasharray={`${u * Math.max(0, Math.min(1, anteil))} ${u}`} />
      </svg>
      <div><b>{oben}</b>{" "}<small>{unten}</small></div>
    </div>);
}

/** Stunden im Monat (führt zum Stundenkonto) sowie eigene offene Anträge und Tauschbörse. */
export function TelefonKacheln({ m, p, d0, setTab, zeigeKonto = () => setTab("anliegen") }) {
  const ym = d0.slice(0, 7);
  const ist = istStunden(m, p, ym), soll = sollStunden(m, p, ym);
  const mitIst = !ist.nichtVerfuegbar && soll > 0;
  const tausch = offeneGesuche(m.anfragen, d0).filter((a) => a.personId !== p.id).length;
  /* Einsatzanfragen sind Angebote der Planung, keine eigenen Anträge (sie stehen unter „Das wartet auf dich“). */
  const eigene = (m.anfragen || []).filter((a) => a.personId === p.id && a.status === "offen" && a.typ !== "einsatz").length;
  const eigenText = eigene === 1 ? "1 eigener Antrag offen" : `${eigene} eigene Anträge offen`;
  const tauschText = tausch === 1 ? "1 Kollegin oder Kollege sucht Tausch" : `${tausch} suchen Tausch`;
  return (
    <div className="th-paar">
      {/* WCAG 2.5.3: Name aus dem sichtbaren Inhalt („151,5 von 160 Stunden im Monat“) statt eines aria-labels in anderer
          Reihenfolge (axe label-content-name-mismatch). Nur der Kreis selbst ist Schmuck. */}
      <button type="button" className="th-k mitte" onClick={zeigeKonto}>
        {mitIst
          ? <Ring anteil={ist.gesamt / soll} oben={n1(ist.gesamt)} unten={`von ${n1(soll)}`} />
          : <b style={{ fontSize: 22 }}>{n1(soll)}</b>}
        {" "}<small>{mitIst ? "Stunden im Monat" : "Soll-Stunden im Monat"}</small>
      </button>
      <button type="button" className="th-k" onClick={() => setTab("anliegen")}>
        <span className="th-chip" aria-hidden="true"><Icon n="tausch" size={18} /></span>
        <b>{eigene ? eigenText : tausch ? tauschText : "Keine offenen Anfragen"}</b>
        {eigene > 0 && tausch > 0 && <small>{tauschText}</small>}
        <small>Anliegen öffnen</small>
      </button>
    </div>);
}
