/* ==========================================================================
   PLAN-PROBELAUF EINER INTERNEN VORGABE (WP-I4, Betreiberentscheidung 25.11., 1.5 C)

   Was würde diese eine Vorgabe (auch ein Entwurf) im Plan eines Monats melden? Gerechnet mit derselben Wirkung wie im Plan
   (vorgabenBefunde), auf dem Stand, wie er ist. Rein und deterministisch: kein Netz, keine Uhr, kein Schreiben, kein Modell.
   Ergebnis nur Zählwerte und Tage — keine Personen, keine Namen. Andere Vorgaben zählen nicht mit.
   ========================================================================== */
import { pruefeVorgabe } from "./vorgaben.mjs";
import { vorgabenBefunde, vorgabePlanwirkung, neuesVorgabenBudget } from "./vorgabenwirkung.mjs";
import { personTag, abwesenheitAm } from "./engine/plan.mjs";
import { einheitAm, imDienst } from "./fachpruefung.mjs";
import { addDays } from "./regelwerk.mjs";

/** Obergrenze je Anfrage (Personen × Tage des Monats), damit ein Lauf die Ereignisschleife nicht lange hält. */
export const PROBELAUF_GRENZE = Object.freeze({ personenTage: 12000, ms: 2000 });

const nein = (grund) => ({ ok: false, grund });

/**
 * @param {any} m Betrieb @param {string} vorgabeId @param {string} ym JJJJ-MM @param {{ uhr?: () => number }} [opt]
 */
export function vorgabeProbelauf(m, vorgabeId, ym, opt = {}) {
  if (typeof ym !== "string" || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(ym)) return nein("monat-ungueltig");
  if (!m || !Array.isArray(m.personen) || !Array.isArray(m.dienstarten) || !m.einstellungen) return nein("betrieb-ungueltig");
  const v = (Array.isArray(m.vorgaben) ? m.vorgaben : []).find((x) => x && x.id === vorgabeId);
  if (!v) return nein("vorgabe-unbekannt");
  if (pruefeVorgabe(v)) return nein("vorgabe-ungueltig");
  const kopf = { ok: true, ym, vorgabeId: String(v.id) };
  if (v.staerke === "wunsch" || !vorgabePlanwirkung(v).wirkt) return { ...kopf, wirktImPlan: false, geprueft: 0 };
  const tage = [];
  for (let d = `${ym}-01`; d.slice(0, 7) === ym; d = addDays(d, 1)) tage.push(d);
  if (m.personen.length * tage.length > PROBELAUF_GRENZE.personenTage) return nein("aufwand");
  /* Nur diese Vorgabe, als wäre sie aktiv (eigenes Objekt; der Bestand bleibt unberührt). */
  const probe = { ...m, vorgaben: [{ ...v, status: "aktiv" }] };
  const budget = neuesVorgabenBudget();
  const k = { dienstAm: (p, t) => personTag(probe, p, t).dienstId || null, einheitAm, budget,
    abwesendAm: (p, t) => { const a = abwesenheitAm(probe, p.id, t); return a ? a.art : null; } };
  const dienste = new Map(probe.dienstarten.map((d) => [d.id, d]));
  const uhr = opt.uhr || (() => performance.now());
  const start = uhr();
  let geprueft = 0, mitBefund = 0, offen = 0;
  const betroffen = new Set();
  for (const p of probe.personen) {
    if (uhr() - start > PROBELAUF_GRENZE.ms) return nein("aufwand");
    for (const d of tage) {
      if (!imDienst(p, d)) continue;
      const da = dienste.get(personTag(probe, p, d).dienstId);
      if (!da) continue;
      geprueft++;
      const befunde = vorgabenBefunde(probe, p, d, da, k);
      if (befunde.some((b) => b.regel !== "vorgabeOffen")) { mitBefund++; betroffen.add(d); }
      if (befunde.some((b) => b.regel === "vorgabeOffen")) offen++;
    }
  }
  return { ...kopf, wirktImPlan: true, geprueft, mitBefund, offen, vollstaendig: offen === 0, tage: [...betroffen].sort() };
}
