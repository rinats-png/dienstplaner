/* ==========================================================================
   MONATSPLAN — Kennzahlen über dem Plan nach der Designreferenz, Ansicht 08 (design/referenz/)

   Vier Kacheln wie in der Referenz, jede nur aus vorhandenen Werten; fehlt die Grundlage oder das Recht, fehlt die
   Kachel bzw. steht der Grund:
     Tage voll besetzt   besetzung je Tag (Tage mit festgelegtem Bedarf; offene Plätze je Dienst)
     Auslastung          teamAuslastung (wie bisher die Leiste „Team-Auslastung“; ohne Ist-Daten der Grund)
     Änderungen im Monat planungssicherheit (davon kurzfristig, Vorlauf unter 14 Tagen)
     Prüfung             pruefen über den Monat — nur mit plan.view.all (wie die Ansicht „Prüfung“)
   Die Referenz nennt „Änderungen seit Freigabe“. Das Änderungsprotokoll trägt keinen vergleichbaren Zeitpunkt zur Freigabe,
   darum die ehrliche Zahl: alle Änderungen im Monat. Aussehen: src/app/start-stil.js (Klassen mk-…, nur Tokens).
   ========================================================================== */
import { pruefen, planungssicherheit } from "../lib/fachlogik.js";
import { ansichtErlaubt } from "../app/navigation.js";
import { vorgabenPruefstandMonat } from "../../server/lib/engine/einsatz.mjs";

const Kachel = ({ label, ton, wert, klein, unten }) => (
  <div className="mk-k" role="group" aria-label={label}>
    <span className="mk-l">{ton && <i className={`mk-punkt ${ton}`} aria-hidden="true" />}{label}</span>
    <span className="mk-w">{wert}{klein && <small>{klein}</small>}</span>
    {unten && <span className="mk-u">{unten}</span>}
  </div>);

/** Tage mit Bedarf, davon voll besetzt; offene Plätze je Dienst (nur aus besetzung). */
export function monatsBesetzung(m, tage, bes) {
  let mitBedarf = 0, voll = 0;
  const offen = {};
  for (const d of tage) {
    const je = Object.values(bes[d] || {}).filter((b) => b.soll > 0);
    if (!je.length) continue;
    mitBedarf++;
    if (je.every((b) => b.diff >= 0 && !b.qualFehlt)) voll++;
    for (const b of je) if (b.diff < 0) offen[b.da.name] = (offen[b.da.name] || 0) + Math.abs(b.diff);
  }
  const liste = Object.entries(offen).sort((a, b) => b[1] - a[1]);
  return { mitBedarf, voll, luecken: liste.reduce((a, [, n]) => a + n, 0), liste };
}

export function Monatskennzahlen({ sitz, ym, tage, bes, ta }) {
  const m = sitz.mandant;
  const mb = monatsBesetzung(m, tage, bes);
  const sicher = planungssicherheit(m, ym);
  const mitPruefung = ansichtErlaubt(sitz, "plan.view.all");
  const befunde = mitPruefung ? pruefen(m, tage[0], tage[tage.length - 1]) : [];
  const verstoesse = befunde.filter((x) => x.schwere === "danger").length;
  const hinweise = befunde.filter((x) => x.schwere === "warn" || x.schwere === "info").length;
  /* W192 = F8: nie „keine Verstöße“ ohne Zusatz, wenn die internen Vorgaben im Monat nicht vollständig bewertet sind — über der
     Wirkgrenze (mehr als 50 wirksame) oder weil das Rechenbudget vorher aufgebraucht ist (auch unter 50). */
  const vps = mitPruefung ? vorgabenPruefstandMonat(m, tage) : null;
  const vorgabenOffen = !!vps && !vps.vollstaendig;
  const zusatz = !vorgabenOffen ? "" : ` · interne Vorgaben nicht vollständig geprüft (${[vps.nichtBewertet > 0 && `${vps.nichtBewertet} über der Grenze von 50`,
    vps.budgetAus && "Rechenbudget aufgebraucht"].filter(Boolean).join(", ")})`;
  const kacheln = [
    mb.mitBedarf > 0
      ? <Kachel key="voll" label="Tage voll besetzt" ton={mb.voll === mb.mitBedarf ? "ok" : "warn"} wert={mb.voll} klein={`/ ${mb.mitBedarf}`}
        unten={mb.luecken ? `${mb.luecken} ${mb.luecken === 1 ? "offener Platz" : "offene Plätze"}${mb.liste.length ? `, am meisten im ${mb.liste[0][0]}` : ""}` : "keine Lücken"} />
      : <Kachel key="voll" label="Tage voll besetzt" wert="–" unten="Für diesen Monat ist kein Bedarf festgelegt." />,
    ta.personen > 0 && (ta.nichtVerfuegbar
      ? <Kachel key="ausl" label="Auslastung" wert="–" unten="Ist-Daten für diese Rolle nicht verfügbar" />
      : <Kachel key="ausl" label="Auslastung" wert={ta.pct} klein="%"
        unten={[ta.ueber && `${ta.ueber} überplant`, ta.unter && `${ta.unter} unterausgelastet`].filter(Boolean).join(" · ") || `${ta.personen} Personen im Schichtdienst`} />),
    <Kachel key="aend" label="Änderungen im Monat" wert={sicher.gesamt}
      unten={sicher.gesamt ? `${sicher.kurzfristig} kurzfristig (unter ${sicher.grenze} Tagen Vorlauf)` : "keine"} />,
    mitPruefung && <Kachel key="pruef" label="Prüfung" ton={verstoesse ? "krit" : hinweise || vorgabenOffen ? "warn" : "ok"} wert={verstoesse || hinweise}
      klein={verstoesse ? (verstoesse === 1 ? "Verstoß" : "Verstöße") : (hinweise === 1 ? "Hinweis" : "Hinweise")}
      unten={(verstoesse ? `dazu ${hinweise} ${hinweise === 1 ? "Hinweis" : "Hinweise"}` : "keine Verstöße") + zusatz} />,
  ].filter(Boolean);
  return <section className="mk-kacheln noprint" aria-label="Kennzahlen des Monats">{kacheln}</section>;
}
