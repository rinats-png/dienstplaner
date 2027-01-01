/* ==========================================================================
   RECHENKERN — KENNZAHLEN (WP-I12)

   Verteilung und Plankennzahlen, aus src/lib/fachlogik.js unverändert herausgelöst.
   ========================================================================== */
import { imDienst, nachtAnteil, nachtschwelle } from "../fachpruefung.mjs";
import { addDays, dow, dauer } from "../regelwerk.mjs";
import { feiertag } from "../feiertage.mjs";
import { feiertagFuer } from "../isteinfrieren.mjs";
import { standortBundesland } from "../geo.mjs";
import { memo, personTag, besetzung, daByIdFuer } from "./plan.mjs";
import { HERKUNFT_TAUSCH } from "../aenderungsherkunft.mjs";
import { pruefen } from "./befunde.mjs";

/* --------------------------- Verteilungsgerechtigkeit -------------------- */
/**
 * Belastungsverteilung über einen Zeitraum: Wochenendnächte, Feiertagsdienste,
 * Nachtdienste, kurzfristige Änderungen. Grundlage für Streitfreiheit.
 */
export function verteilung(m, von, bis) {
  return memo(m, `vert|${von}|${bis}`, () => {
    const kurz = Object.create(null);
    const aenderungen = m.aenderungen;
    if (aenderungen) {
      for (let i = 0; i < aenderungen.length; i += 1) {
        const a = aenderungen[i];
        if (a.datum >= von && a.datum <= bis && a.vorlauf < 14 && a.quelle !== HERKUNFT_TAUSCH)
          kurz[a.personId] = (kurz[a.personId] || 0) + 1;
      }
    }
    const daById = daByIdFuer(m);
    const schwelle = nachtschwelle(m.einstellungen);
    const nachtIds = new Set();
    for (const [did, da] of daById) {
      if (nachtAnteil(da, m.einstellungen) >= schwelle) nachtIds.add(did);
    }
    const tage = [];
    const einLand = (() => {
      const l0 = m && m.bundesland;
      if (!Array.isArray(m && m.standorte) || m.standorte.length === 0) return l0;
      for (const s of m.standorte) { const bl = standortBundesland(s); if (bl && bl !== l0) return null; }
      return l0;
    })();
    for (let d = von; d <= bis; d = addDays(d, 1)) {
      const w = dow(d);
      tage.push({ d, istWeNacht: w === 4 || w === 5, istWe: w >= 5, istFeier: einLand ? !!feiertag(d, einLand) : false });
    }
    const tageLen = tage.length;
    const personen = m.personen;
    const zeilen = [];
    let sumWeNacht = 0, sumFeier = 0, sumNaechte = 0, sumWochenenden = 0, sumKurz = 0;
    for (let pi = 0; pi < personen.length; pi += 1) {
      const p = personen[pi];
      if (!imDienst(p, bis)) continue;
      let weNacht = 0, feier = 0, naechte = 0, wochenenden = 0, dienste = 0;
      for (let ti = 0; ti < tageLen; ti += 1) {
        const tg = tage[ti];
        const t = personTag(m, p, tg.d);
        if (!t.dienstId) continue;
        if (!daById.has(t.dienstId)) continue;
        dienste++;
        if (nachtIds.has(t.dienstId)) {
          naechte++;
          if (tg.istWeNacht) weNacht++;
        }
        if (tg.istWe) wochenenden++;
        if (einLand ? tg.istFeier : !!feiertagFuer(m, tg.d, p)) feier++;
      }
      const kurzfristig = kurz[p.id] || 0;
      sumWeNacht += weNacht;
      sumFeier += feier;
      sumNaechte += naechte;
      sumWochenenden += wochenenden;
      sumKurz += kurzfristig;
      zeilen.push({ person: p, weNacht, feier, naechte, wochenenden, dienste, kurzfristig });
    }
    const felder = ["weNacht", "feier", "naechte", "wochenenden", "kurzfristig"];
    const n = zeilen.length;
    const mittel = {
      weNacht: n ? sumWeNacht / n : 0,
      feier: n ? sumFeier / n : 0,
      naechte: n ? sumNaechte / n : 0,
      wochenenden: n ? sumWochenenden / n : 0,
      kurzfristig: n ? sumKurz / n : 0,
    };
    for (let i = 0; i < n; i += 1) {
      const z = zeilen[i];
      z.abw = {
        weNacht: z.weNacht - mittel.weNacht,
        feier: z.feier - mittel.feier,
        naechte: z.naechte - mittel.naechte,
        wochenenden: z.wochenenden - mittel.wochenenden,
        kurzfristig: z.kurzfristig - mittel.kurzfristig,
      };
    }
    zeilen.sort((a, b) => (b.weNacht + b.feier) - (a.weNacht + a.feier));
    return { zeilen, mittel, felder };
  });
}
/* ==========================================================================
   SZENARIENVERGLEICH
   Zwei Planvarianten nebeneinander, mit denselben Kennzahlen gemessen.
   ========================================================================== */
export function planKennzahlen(m, von, bis) {
  const bef = pruefen(m, von, bis);
  let schwer = 0;
  for (let i = 0; i < bef.length; i += 1) if (bef[i].schwere === "danger") schwer++;
  let unterbesetzt = 0, ueberbesetzt = 0, dienste = 0, stunden = 0, ohneBedarf = 0;
  for (let d = von; d <= bis; d = addDays(d, 1)) {
    const bes = besetzung(m, d);
    for (const k in bes) {
      if (!Object.prototype.hasOwnProperty.call(bes, k)) continue;
      const e = bes[k];
      /* W79 F7: ohne festgelegten Bedarf weder unter- noch überbesetzt — eigene Zahl, nie als erfüllt gezählt. */
      if (e.bedarfOffen) { ohneBedarf++; dienste += e.anzahl; if (e.da) stunden += e.anzahl * dauer(e.da); continue; }
      if (e.soll === 0) continue;
      dienste += e.anzahl;
      if (e.diff < 0) unterbesetzt++;
      if (e.diff > 1) ueberbesetzt++;
      if (e.da) stunden += e.anzahl * dauer(e.da);
    }
  }
  /* WP-I12c: Verteilung über genau von..bis. spanne = Spannweite (größte minus kleinste Last je Person) der
     Belastung „Wochenendnächte + Feiertagsdienste“ (Sortierschlüssel und Streitfreiheitsmaß von verteilung);
     wochenenden = Summe der Wochenendtage mit Dienst (Sa/So) über alle Personen. Immer endliche Zahlen. */
  const v = verteilung(m, von, bis);
  const zeilen = v.zeilen;
  let minLast = Infinity, maxLast = -Infinity, wochenenden = 0;
  for (let i = 0; i < zeilen.length; i += 1) {
    const z = zeilen[i];
    const l = z.weNacht + z.feier;
    if (l < minLast) minLast = l;
    if (l > maxLast) maxLast = l;
    wochenenden += z.wochenenden;
  }
  return { befunde: bef.length, schwer, unterbesetzt, ueberbesetzt, ohneBedarf, dienste,
    stunden: Math.round(stunden),
    spanne: zeilen.length ? maxLast - minLast : 0,
    wochenenden };
}
