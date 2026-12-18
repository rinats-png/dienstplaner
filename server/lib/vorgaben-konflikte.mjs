/* ==========================================================================
   REGEL-KONFLIKTE ERKLÄREN (F17, E-19) — Vorgabe gegen Vorgabe

   Die Ursachen einzelner Besetzungslücken nennt engine/luckenursache.mjs. Hier
   steht, welche AKTIVEN Vorgaben nie zugleich erfüllbar sind, als kleinste
   Menge, und welche nachgeben müsste. Gerechnet, ohne Sprachmodell. Gemeldet
   wird nur, was sicher unerfüllbar ist (bei Monaten: auch mit 31 Tagen):

     1. Zählregeln: „mindestens a“ gegen „höchstens b“ desselben Ereignisses, a > b.
     2. Zählregel „mindestens a“ gegen Musterregel „höchstens n in Folge“.
     3. Mindestzahlen verschiedener Ereignisse, zusammen mehr als der Zeitraum Tage hat.

   Die Liste ist deshalb nicht vollständig. Keine Personen im Ergebnis.
   Rein: keine Ablage, keine Uhr, kein Zufall, keine Mutation.
   ========================================================================== */
import { klassenAbbildung } from "./vorgabenwirkung.mjs";

const klein = (s) => String(s ?? "").trim().toLowerCase();
const GRUNDLAGE_RANG = { hausregel: 0, betriebsvereinbarung: 1, tarif: 2 };
const STAERKE_RANG = { wunsch: 0, soll: 1, muss: 2 };

/** Größte Tageszahl des Zeitraums; null, wenn nicht beschrieben. */
function fensterTage(f) {
  if (!f || typeof f !== "object") return null;
  if (f.art === "kalendermonat") return 31;
  if (f.art === "kalenderjahr") return 366;
  const n = Number(f.laenge);
  if (f.art !== "rollierend" || !Number.isInteger(n) || n < 1) return null;
  return f.einheit === "tage" ? n : f.einheit === "wochen" ? 7 * n : f.einheit === "monate" ? 31 * n : null;
}
const fensterSchluessel = (f) => (f.art === "rollierend" ? `rollierend:${f.laenge}:${f.einheit}` : f.art);

/** Gibt es sicher einen Tag und jemanden, für die alle gelten? Im Zweifel nein (keine behaupteten Konflikte). */
function gleichzeitig(liste) {
  const ab = liste.map((v) => v.gueltigAb || "0000-00-00").sort().pop();
  const bis = liste.map((v) => v.gueltigBis || "9999-99-99").sort()[0];
  if (ab > bis) return false;
  const eng = liste.filter((v) => v.geltung && v.geltung.art !== "betrieb");
  if (!eng.length) return true;
  const art = eng[0].geltung.art, feld = { einheit: "einheiten", gruppe: "gruppen", personen: "personen" }[art];
  if (!feld || eng.some((v) => v.geltung.art !== art)) return false;
  return (eng[0].geltung[feld] || []).some((x) => eng.every((v) => (v.geltung[feld] || []).map(String).includes(String(x))));
}

/** Welche Vorgabe nachgibt: niedrigere Grundlage, dann schwächere Stärke, dann größere Prioritätszahl. Gleichrang: null. */
export function nachgebend(liste) {
  const rang = (v) => [GRUNDLAGE_RANG[v.grundlage && v.grundlage.art] ?? 0, STAERKE_RANG[v.staerke] ?? 0, -(Number(v.prioritaet) || 0)];
  const vergleich = (a, b) => { const x = rang(a), y = rang(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };
  const s = [...liste].sort(vergleich);
  return s.length > 1 && vergleich(s[0], s[1]) < 0 ? s[0] : null;
}

/** Höchstzahl gemeldeter Widersprüche und betrachteter Vorgaben. */
export const KONFLIKTE_MAX = 20;
const VORGABEN_BETRACHTET = 200;

/**
 * @param {any} m Betrieb (vorgaben, dienstarten)
 * @returns {Array<{ ids: string[], namen: string[], ursache: string, nachgeben: string | null, weg: string }>}
 */
export function vorgabenKonflikte(m) {
  const aktiv = (Array.isArray(m && m.vorgaben) ? m.vorgaben : []).filter((v) => v && v.status === "aktiv" && v.parameter).slice(0, VORGABEN_BETRACHTET);
  const kl = klassenAbbildung(m || {});
  const klasse = (s) => klein(kl(s));
  const zaehl = aktiv.filter((v) => v.regelart === "zaehlregel" && fensterTage(v.parameter.fenster) !== null && Number.isInteger(v.parameter.grenze))
    .map((v) => ({ v, e: klasse(v.parameter.ereignis), f: fensterSchluessel(v.parameter.fenster), tage: fensterTage(v.parameter.fenster),
      min: v.parameter.richtung === "mindestens", g: v.parameter.grenze }));
  const muster = aktiv.filter((v) => v.regelart === "musterregel" && v.parameter.art === "hoechstensFolge" && Array.isArray(v.parameter.klassen)
    && Number.isInteger(v.parameter.max) && v.parameter.max >= 1);

  const aus = [];
  const melde = (liste, ursache) => {
    if (aus.length >= KONFLIKTE_MAX || !gleichzeitig(liste)) return;
    const n = nachgebend(liste);
    aus.push({ ids: liste.map((v) => String(v.id)), namen: liste.map((v) => String(v.name)), ursache, nachgeben: n ? String(n.id) : null,
      weg: n ? `Nachgeben müsste „${n.name}“ (nach Grundlage, Stärke und Priorität): deaktivieren oder die Grenze ändern.`
        : "Beide Seiten sind gleichrangig. Die Leitung entscheidet, welche Vorgabe geändert oder deaktiviert wird." });
  };

  for (const a of zaehl) {
    if (!a.min) continue;
    for (const b of zaehl) if (!b.min && a.e === b.e && a.f === b.f && a.g > b.g)
      melde([a.v, b.v], `Verlangt werden mindestens ${a.g}, erlaubt sind höchstens ${b.g} im selben Zeitraum.`);
    for (const x of muster) {
      if (!x.parameter.klassen.map(klasse).includes(a.e)) continue;
      const n = x.parameter.max, block = n + Math.max(1, Number(x.parameter.danachFrei) || 0);
      const moeglich = Math.floor(a.tage / block) * n + Math.min(a.tage % block, n);
      if (a.g > moeglich) melde([a.v, x], `Verlangt werden mindestens ${a.g} in ${a.tage} Tagen; die Folgenregel lässt höchstens ${moeglich} zu.`);
    }
  }
  /* 3: je Zeitraum die höchste Mindestzahl jedes Ereignisses; die größten zuerst, bis die Tage nicht reichen (kleinste Menge). */
  for (const f of new Set(zaehl.map((z) => z.f))) {
    const je = new Map();
    for (const z of zaehl) if (z.min && z.f === f && z.g <= z.tage && (!je.has(z.e) || je.get(z.e).g < z.g)) je.set(z.e, z);
    const menge = [];
    let summe = 0;
    for (const z of [...je.values()].sort((a, b) => b.g - a.g)) {
      menge.push(z); summe += z.g;
      if (summe > z.tage) { melde(menge.map((x) => x.v), `Zusammen werden mindestens ${summe} Tage verlangt; der Zeitraum hat höchstens ${z.tage}.`); break; }
    }
  }
  return aus;
}
