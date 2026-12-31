/* ==========================================================================
   RUHEZEIT AUS DEN ERFASSTEN ZEITEN — nur ein Hinweis für die Leitung (12.12.2026)

   Die Planprüfung rechnet mit dem Plan, der Hinweis beim Ausstempeln nur mit bestätigten Nachbartagen. Hier werden die
   tatsächlich erfassten Zeiten verglichen, auch unbestätigte (dann „vorläufig“, auch ein laufender Stempel mit seinem Beginn).
   Nichts wird gesperrt, gezählt oder verändert. Rechnung wie überall: ruhezeitStunden (ab dem letzten Abschnitt, mit
   Zeitumstellung), Rufbereitschaft ausgenommen, § 5 Abs. 2 ArbZG über abs2Lage. Sichtbar nur, was als Ist-Zeit sichtbar ist.
   ========================================================================== */
import { addDays, ruhezeitLageFuer, ruhezeitStunden, ruhezeitAusgenommen } from "../../server/lib/regelwerk.mjs";
import { abs2Lage, abs2PersonAusgeschlossen, abs2Heute, istAbs2Verkuerzung } from "../../server/lib/ruhezeit-ausnahme.mjs";
import { istVerfuegbar } from "../istdaten.js";
import { giltAlsIst } from "../../server/lib/pruefstand.mjs";
import { personTag } from "./fachlogik.js";

const UHR = /^([01]\d|2[0-3]):[0-5]\d$/;
const uhr = (x) => (UHR.test(String(x)) ? String(x) : null);

/**
 * Die erfassten Zeiten eines Tages: die Ist-Zeit, sonst der Stempel. `ende` null: läuft noch oder fehlt.
 * @returns {null | {start: string, ende: (string|null), zweiterAbschnitt?: {start: string, ende: string}, sicher: boolean}}
 */
function erfasst(m, p, datum) {
  if (!istVerfuegbar(m, p, datum)) return null;
  const k = `${p.id}|${datum}`;
  const ist = (m.erfassung || {})[k], st = (m.einstempeln || {})[k];
  const id = personTag(m, p, datum).dienstId;
  const plan = id ? (m.dienstarten || []).find((x) => x.id === id) : null;
  if (ruhezeitAusgenommen(plan)) return null;
  const sicher = giltAlsIst(ist);
  let q = null;
  if (ist && uhr(ist.start) && uhr(ist.ende)) q = ist;
  else if (sicher && !ist.start && !ist.ende) q = plan;                      // „wie geplant“ bestätigt
  else if (st && uhr(st.start)) q = { start: st.start, ende: st.ende, zweiterAbschnitt: st.abschnitt2 };
  if (!q || !uhr(q.start)) return null;
  const z = q.zweiterAbschnitt;
  /* Ein offener zweiter Abschnitt: Das Arbeitsende des Tages steht noch nicht fest. Gleiche Uhrzeiten unbestätigt: Dauer unklar. */
  const offen = !!z && !uhr(z.ende);
  const ende = offen || (!sicher && q.start === q.ende) ? null : uhr(q.ende);
  return { start: q.start, ende, ...(z && uhr(z.start) && uhr(z.ende) ? { zweiterAbschnitt: { start: z.start, ende: z.ende } } : {}), sicher };
}

/**
 * Unterschreitungen der gesetzlichen Ruhezeit, deren späterer Dienst im Monat `ym` beginnt.
 * @returns {{personId: string, vorTag: string, tag: string, bis: string, ab: string, stunden: number, vorlaeufig: boolean, abs2: (string|null)}[]}
 */
export function ruheHinweiseIst(m, ym, heute = abs2Heute()) {
  const tage = new Set([...Object.keys((m && m.erfassung) || {}), ...Object.keys((m && m.einstempeln) || {})]);
  const aus = [];
  for (const k of tage) {
    const [pid, tag] = k.split("|");
    if (!tag || !tag.startsWith(ym)) continue;
    const p = (m.personen || []).find((x) => String(x.id) === pid);
    const nach = p && erfasst(m, p, tag);
    if (!nach) continue;
    for (const abstand of [1, 2]) {
      const vorTag = addDays(tag, -abstand);
      const vor = erfasst(m, p, vorTag);
      if (!vor) continue;
      if (!vor.ende) break;
      const stunden = ruhezeitStunden(vorTag, vor, nach, abstand);
      const pLage = ruhezeitLageFuer(m.einstellungen && m.einstellungen.ruhezeit, p, vorTag);
      if (!(stunden < pLage.gesetzlich)) break;
      let abs2 = null;
      if (!pLage.jugendlich && istAbs2Verkuerzung(stunden) && !(abs2PersonAusgeschlossen(p, vorTag) || abs2PersonAusgeschlossen(p, tag))) {
        /* Ausgleich: erfasste Zeiten, wo es sie gibt, sonst der Plan. */
        const zeiten = new Map();
        const lage = abs2Lage(m.einstellungen, (d) => {
          const e = erfasst(m, p, d), plan = personTag(m, p, d).dienstId;
          if (!e) return plan;
          const da = plan ? (m.dienstarten || []).find((x) => x.id === plan) : null;
          zeiten.set(`ist|${d}`, { ...e, ende: e.ende || (da && da.ende) || e.start });
          return `ist|${d}`;
        }, (id) => zeiten.get(id) || (m.dienstarten || []).find((x) => x.id === id), tag, heute);
        if (lage && lage.erfuellt) break;                                     // die Ausnahme trägt
        if (lage) abs2 = lage.grund;
      }
      aus.push({ personId: pid, vorTag, tag, bis: (vor.zweiterAbschnitt || vor).ende, ab: nach.start,
        stunden: Math.max(0, stunden), vorlaeufig: !vor.sicher || !nach.sicher, abs2 });
      break;
    }
  }
  return aus.sort((a, b) => b.tag.localeCompare(a.tag) || a.personId.localeCompare(b.personId));
}
