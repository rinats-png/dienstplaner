/* ==========================================================================
   EINSATZ-SCHATTEN — Vergleich der zeitabschnittsbezogenen Auswertung mit der heutigen Monatsrechnung (N08C)

   Rechenkette im Schattenmodus (N08C-LANGE-EINSAETZE.md Abschnitt 13): rechnet für eine Person und einen Monat die
   Zuschlagsanteile (Nacht, Sonntag, Feiertag, Samstag) einmal wie heute (zuschlagTagAddieren, Zuordnung zum Schichttag des
   Einsatzes) und einmal je Zeitabschnitt (einsatz.mjs, Zuordnung zum Kalendertag/Monat der Abschnitte) und zeigt die
   Abweichung. Schreibt nichts, fliesst nirgends ein: Konto, Abschluss und Lohnexport bleiben unverändert. Abgeschlossene
   Monate werden NICHT neu gerechnet (sie rechnen aus ihrem Freeze); der Vergleich dient der Entscheidung über die
   Zuordnung (Beginntag oder Tageswechsel/Monat) und der Prüfung vor jeder Aktivierung.
   Ausgelassen (gezählt, nicht still): Ist-Zeiten mit zweitem Abschnitt (geteilter Dienst).
   ========================================================================== */
import { zuschlagTagAddieren, feiertagFuer } from "./isteinfrieren.mjs";
import { RECHEN_STAND } from "./lohnrechnung.mjs";
import { addDays } from "./schutzpruefung.mjs";
import { kalendertagEcht } from "./betriebszeit.mjs";
import { einsatzAuswerten, einsatzAusErfassung } from "./einsatz.mjs";

const ARTEN = ["nacht", "sonntag", "feiertag", "samstag"];
const rund = (x) => Math.round(x * 100) / 100;
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * @param {any} m Betrieb @param {any} p Person @param {string} ym „JJJJ-MM”
 * @param {{pausenAbzug?: "unbezahlte"|"alle"|"keine"}} [opt]
 * @returns {{monat: string, alt: Record<string, number>, neu: Record<string, number>, abweichung: Record<string, number>,
 *   monatsuebergreifend: string[], einsaetze: number, ausgelassen: number, befunde: string[]}}
 */
export function schattenMonat(m, p, ym, opt = {}) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(ym))) throw new RangeError("Monat „JJJJ-MM” erwartet.");
  const er = objekt(m && m.erfassung) ? m.erfassung : {};
  const alt = { nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 };
  const neu = { nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 };
  const uebergreifend = new Set(), befunde = new Set();
  let einsaetze = 0, ausgelassen = 0;
  /* Einsätze des Vormonats können in den Monat hineinreichen: zwei Tage davor reichen (Einsatz höchstens 24 h am Schichttag). */
  const ab = addDays(`${ym}-01`, -2);
  const praefix = `${p.id}|`;
  for (const k of Object.keys(er)) {
    if (!k.startsWith(praefix)) continue;
    const tag = k.slice(praefix.length);
    if (!kalendertagEcht(tag) || tag < ab || tag.slice(0, 7) > ym) continue;
    const e = er[k];
    if (!objekt(e) || e.bestaetigt !== true) continue;
    if (objekt(e.zweiterAbschnitt)) { ausgelassen++; continue; }
    const ein = einsatzAusErfassung(e, tag);
    if (!ein) continue;
    const a = einsatzAuswerten(ein, { feiertag: (t) => { const f = feiertagFuer(m, t, p); return f ? String(f) : null; }, pausenAbzug: opt.pausenAbzug });
    if ("fehler" in a) { befunde.add(a.fehler); continue; }
    einsaetze++;
    const jm = a.jeMonat[ym];
    if (jm) for (const art of ARTEN) neu[art] += jm.zuschlag.anwesenheit[art] / 60;
    if (a.monate.length > 1 && (tag.slice(0, 7) === ym || jm)) uebergreifend.add(tag);
    if (tag.slice(0, 7) === ym) zuschlagTagAddieren(m, p, tag, e, alt, RECHEN_STAND, null);
  }
  for (const art of ARTEN) { alt[art] = rund(alt[art]); neu[art] = rund(neu[art]); }
  return { monat: ym, alt, neu, abweichung: Object.fromEntries(ARTEN.map((art) => [art, rund(neu[art] - alt[art])])),
    monatsuebergreifend: [...uebergreifend].sort(), einsaetze, ausgelassen, befunde: [...befunde].sort() };
}
