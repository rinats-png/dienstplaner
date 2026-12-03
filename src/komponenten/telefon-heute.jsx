/* ==========================================================================
   TELEFON „HEUTE“ — Bausteine nach der Designreferenz, Ansicht 43 (design/referenz/)

   Kopf mit Datum, Gruß und Kürzel; Wochenleiste mit den eigenen Diensten; zwei Kacheln (Stunden im Monat, Tausch).
   Eingehängt in MHeute (src/ansichten/mobil.jsx); Dienstkarte, Stempeln, Korrekturen, Aushänge und Aufgaben bleiben dort.

   Keine erfundene Zahl: Dienste aus personTag (ohne unveröffentlichte Entwürfe), Stunden aus istStunden/sollStunden
   (ohne Ist-Daten steht nur das Soll, wie in „Meine Schichten“), Tauschanfragen aus m.anfragen. Aussehen:
   src/app/start-stil.js (nur Tokens).
   ========================================================================== */
import { addDays, dow } from "../regelwerk.js";
import { DOW, fLang } from "../lib/datum.js";
import { n1 } from "../lib/format.js";
import { personTag, istStunden, sollStunden } from "../lib/fachlogik.js";
import { gruss, kuerzel } from "./startkacheln.jsx";

export function TelefonKopf({ p, d0 }) {
  const vorname = (p.vorname || "").trim();
  return (
    <div className="th-kopf">
      <div style={{ minWidth: 0 }}>
        <small>{fLang(d0)}</small>
        <h1>{vorname ? <>{gruss()}, {vorname}</> : <>{gruss()}</>}</h1>
      </div>
      <span className="th-ava" aria-hidden="true">{kuerzel(p)}</span>
    </div>);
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
          aria-label={`${DOW[i]} ${Number(d.slice(8))}.: ${da ? da.name : "kein Dienst"}`}
          aria-current={d === d0 ? "date" : undefined}>
          <small>{DOW[i]}</small><b>{Number(d.slice(8))}</b>
          <i className="th-punkt" style={da ? { background: da.farbe } : { visibility: "hidden" }} aria-hidden="true" />
        </button>))}
    </nav>);
}

function Ring({ anteil, oben, unten }) {
  const r = 40, u = 2 * Math.PI * r;
  return (
    <div className="th-ring" aria-hidden="true">
      <svg width="96" height="96" viewBox="0 0 96 96">
        <circle className="spur" cx="48" cy="48" r={r} fill="none" strokeWidth="9" />
        <circle className="wert" cx="48" cy="48" r={r} fill="none" strokeWidth="9" strokeLinecap="round"
          strokeDasharray={`${u * Math.max(0, Math.min(1, anteil))} ${u}`} />
      </svg>
      <div><b>{oben}</b><small>{unten}</small></div>
    </div>);
}

/** Stunden im Monat und Tauschbörse. */
export function TelefonKacheln({ m, p, d0, setTab }) {
  const ym = d0.slice(0, 7);
  const ist = istStunden(m, p, ym), soll = sollStunden(m, p, ym);
  const mitIst = !ist.nichtVerfuegbar && soll > 0;
  const tausch = (m.anfragen || []).filter((a) => a.typ === "tausch" && a.status === "offen" && !a.partnerId && a.personId !== p.id).length;
  return (
    <div className="th-paar">
      <button type="button" className="th-k mitte" onClick={() => setTab("plan")}
        aria-label={mitIst ? `Stunden im Monat: ${n1(ist.gesamt)} von ${n1(soll)}` : `Stunden im Monat: Soll ${n1(soll)}`}>
        {mitIst
          ? <Ring anteil={ist.gesamt / soll} oben={n1(ist.gesamt)} unten={`von ${n1(soll)}`} />
          : <b style={{ fontSize: 22 }}>{n1(soll)}</b>}
        <small>{mitIst ? "Stunden im Monat" : "Soll-Stunden im Monat"}</small>
      </button>
      <button type="button" className="th-k" onClick={() => setTab("anliegen")}>
        <small>Tausch</small>
        <b>{tausch === 0 ? "Keine offenen Anfragen" : tausch === 1 ? "1 Kollegin oder Kollege sucht Tausch" : `${tausch} suchen Tausch`}</b>
        <small>Anliegen öffnen</small>
      </button>
    </div>);
}
