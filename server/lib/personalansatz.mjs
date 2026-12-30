/* ==========================================================================
   PERSONALANSATZ (F10) UND WAS WÄRE, WENN (F14) — reine Rechnung, ohne Modell

   Bedarf gegen Besetzung und Kapazität je Einheit, und dieselben Kennzahlen für eine gedachte Änderung. Rein: keine Ablage,
   kein Netz, kein Schreiben; die Eingabe wird nie verändert (eine Variante ist eine Kopie mit eigenem Zwischenspeicher).
   Ergebnis nur Summen — keine Person, keine Kennung von Personen, keine Abwesenheitsart. Stunden je Einheit und gesamt werden
   unterdrückt, wo sie über wenige Personen Auskunft gäben (KLEINGRUPPE_K). Keine Kosten, keine Personalempfehlung.
   Die Rechnung gilt auf der Sicht der aufrufenden Rolle; die Auswahl dessen, was sie sieht, trifft der Server (sicht.mjs).
   ========================================================================== */
import { addDays, toMin, dauerAm } from "./regelwerk.mjs";
import { kalendertagEcht } from "./betriebszeit.mjs";
import { ohneZeiten, zweiterAbschnittLage, dauer } from "./schutzpruefung.mjs";
import { imDienst } from "./fachpruefung.mjs";
import { KLEINGRUPPE_K } from "./kleingruppe.mjs";
import { heute } from "./engine/zeit.mjs";
import { besetzung, abwesenheitAm, aktive } from "./engine/plan.mjs";
import { pruefen } from "./engine/befunde.mjs";
import { bereichsEinheiten, besetzungEinheit, einsatzEinheitAm, einheitHatBedarf } from "./engine/bereich.mjs";

/** Die Kennzahlen, in dieser Reihenfolge für Basis und Variante gleich. */
export const PERSONALANSATZ_KENNZAHLEN = Object.freeze([
  { id: "deckungsgrad", name: "Deckungsgrad", einheit: "%" },
  { id: "unterbesetzt", name: "Unterbesetzte Dienste", einheit: "" },
  { id: "bedarfStunden", name: "Bedarf", einheit: "h" },
  { id: "kapazitaetStunden", name: "Kapazität (Vertragsstunden ohne Abwesenheiten)", einheit: "h" },
  { id: "kapazitaetsgrad", name: "Kapazität im Verhältnis zum Bedarf", einheit: "%" },
  { id: "qualOhneReserve", name: "Dienste ohne Qualifikationsreserve", einheit: "" },
]);
/** Zusätzlich im Vergleich: Befunde der vollständigen Planprüfung. */
export const SZENARIO_KENNZAHLEN = Object.freeze([...PERSONALANSATZ_KENNZAHLEN,
  { id: "befundeSchwer", name: "Schwere Befunde im Plan", einheit: "" },
  { id: "befundeRuhezeit", name: "Ruhezeitbefunde", einheit: "" },
]);

/** Die geprüfte Liste der Parameter; alles andere wird abgelehnt. Mehr und weniger sind gleich weit möglich. */
export const SZENARIO_GRENZEN = Object.freeze({
  personalansatz: Object.freeze({ min: -3, max: 3 }),
  mindestbesetzung: Object.freeze({ min: -3, max: 3 }),
  abwesenheitsquote: Object.freeze({ min: 0, max: 30 }),
  schichtbeginn: Object.freeze({ min: -120, max: 120 }),
  schichtlaenge: Object.freeze({ min: -120, max: 120 }),
});
export const TAGE_GRENZEN = Object.freeze({ min: 1, max: 56, vorgabe: 28 });

const liste = (w) => (Array.isArray(w) ? w : []);
const runden = (x) => Math.round(x * 10) / 10;
const prozent = (teil, ganz) => (ganz > 0 ? Math.round((teil / ganz) * 1000) / 10 : null);

const leer = () => ({ soll: 0, gedeckt: 0, unterbesetzt: 0, bedarfStunden: 0, kapazitaet: 0, qualOhneReserve: 0, personen: new Set() });

function abschluss(z, unterdrueckt) {
  const kap = unterdrueckt ? null : runden(z.kapazitaet);
  const bedarf = z.soll > 0 ? runden(z.bedarfStunden) : null;
  return {
    deckungsgrad: prozent(z.gedeckt, z.soll),
    unterbesetzt: z.soll > 0 ? z.unterbesetzt : null,
    bedarfStunden: bedarf,
    kapazitaetStunden: kap,
    kapazitaetsgrad: kap === null || bedarf === null ? null : prozent(kap, bedarf),
    qualOhneReserve: z.qualOhneReserve,
  };
}

/** Ein Dienst an einem Tag gegen den Bedarf; Posten und nicht festgelegter Bedarf zählen nicht. */
function zaehlen(z, e, d) {
  if (e.da.posten || e.bedarfOffen || !(e.soll > 0)) return;
  z.soll += e.soll;
  z.gedeckt += Math.min(e.anzahl, e.soll);
  if (e.anzahl < e.soll) z.unterbesetzt += 1;
  z.bedarfStunden += e.soll * dauerAm(d, e.da);
}

function rechnen(m, von, tage) {
  const betrieb = leer();
  const einheiten = bereichsEinheiten(m).map((e) => ({ id: e.id, name: e.name, hatBedarf: einheitHatBedarf(m, e.id), z: leer() }));
  const jeId = new Map(einheiten.map((e) => [e.id, e]));
  const rest = new Set();
  for (let i = 0; i < tage; i++) {
    const d = addDays(von, i);
    for (const e of Object.values(besetzung(m, d))) {
      zaehlen(betrieb, e, d);
      for (const q of e.qual) if (q.ist <= q.noetig) betrieb.qualOhneReserve += 1;
    }
    for (const u of einheiten) if (u.hatBedarf) for (const e of Object.values(besetzungEinheit(m, u.id, d))) zaehlen(u.z, e, d);
    for (const p of aktive(m, d)) {
      if (p.imSchichtdienst === false) continue;
      const u = jeId.get(einsatzEinheitAm(m, p, d));
      const stunden = abwesenheitAm(m, p.id, d) ? 0 : (Number(p.wochenstunden) || 0) / 7;
      betrieb.personen.add(p.id);
      betrieb.kapazitaet += stunden;
      if (u) { u.z.personen.add(p.id); u.z.kapazitaet += stunden; } else rest.add(p.id);
    }
  }
  const klein = (n) => n > 0 && n < KLEINGRUPPE_K;
  /* Die Summe bleibt nur stehen, wenn sich keine kleine Gruppe aus ihr zurückrechnen lässt: Reicht der verdeckte Rest
     (ohne Einheit, kleine Einheiten) nicht an die Mindestgruppe heran, wird auch die jeweils kleinste gezeigte Einheit verdeckt. */
  const verdeckt = new Set(einheiten.filter((u) => klein(u.z.personen.size)));
  const offen = einheiten.filter((u) => u.z.personen.size >= KLEINGRUPPE_K).sort((a, b) => a.z.personen.size - b.z.personen.size);
  let restZahl = rest.size + [...verdeckt].reduce((n, u) => n + u.z.personen.size, 0);
  while (klein(restZahl) && offen.length) {
    const u = offen.shift();
    verdeckt.add(u);
    restZahl += u.z.personen.size;
  }
  return {
    gesamt: abschluss(betrieb, klein(betrieb.personen.size)),
    einheiten: einheiten.map((u) => ({ id: u.id, name: u.name, bedarfHinterlegt: u.hatBedarf,
      stundenVerdeckt: verdeckt.has(u), ...abschluss(u.z, verdeckt.has(u)) })),
  };
}

const zeitraum = (opt) => {
  const von = opt.von || heute();
  const tage = opt.tage ?? TAGE_GRENZEN.vorgabe;
  if (!kalendertagEcht(von) || !Number.isInteger(tage) || tage < TAGE_GRENZEN.min || tage > TAGE_GRENZEN.max) return null;
  return { von, tage, bis: addDays(von, tage - 1) };
};
const betriebOk = (m) => !!m && Array.isArray(m.personen) && Array.isArray(m.dienstarten) && !!m.einstellungen;

/** F10: Kennzahlen je Einheit und für den Betrieb. @param {any} m @param {{ von?: string, tage?: number }} [opt] */
export function personalansatz(m, opt = {}) {
  const z = zeitraum(opt);
  if (!betriebOk(m) || !z) return { ok: false, grund: "eingabe" };
  const r = rechnen(m, z.von, z.tage);
  return { ok: true, ...z, gesamt: r.gesamt, einheiten: r.einheiten };
}

/** Parameter prüfen: nur bekannte, ganze Zahlen in den Grenzen; Nullwerte fallen weg. null = abgelehnt. */
export function szenarioParameter(roh) {
  if (!roh || typeof roh !== "object" || Array.isArray(roh)) return null;
  const aus = {};
  for (const [k, v] of Object.entries(roh)) {
    if (k === "dienstartId") { if (v !== null && v !== "") aus.dienstartId = String(v); continue; }
    if (!Object.hasOwn(SZENARIO_GRENZEN, k)) return null;
    const g = SZENARIO_GRENZEN[k];
    if (!Number.isInteger(v) || v < g.min || v > g.max) return null;
    if (v !== 0) aus[k] = v;
  }
  return aus;
}

const uhr = (min) => {
  const x = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
};
/** Verschiebbar sind nur Dienste mit beiden Uhrzeiten, ohne zweiten Abschnitt, Posten oder Rufbereitschaft. */
export const zeitAenderbar = (da) => !ohneZeiten(da) && !!da.start && !!da.ende && !da.posten && da.form !== "ruf" && !da.rufbereitschaft && !zweiterAbschnittLage(da);

const plus = (v, delta) => (Number.isInteger(v) && v >= 0 ? Math.max(0, v + delta) : v);
const bedarfPlus = (md, delta) => (md && typeof md === "object"
  ? { ...md, mo_do: plus(md.mo_do, delta), fr: plus(md.fr, delta), sa: plus(md.sa, delta), so: plus(md.so, delta) } : md);

/** Die gedachte Variante als Kopie. Der übergebene Bestand bleibt unberührt. null = mit diesen Werten nicht bildbar. */
function varianteBilden(m, p, von, tage) {
  const v = { ...m };
  const trifft = (id) => !p.dienstartId || String(id) === p.dienstartId;
  if (p.dienstartId && !m.dienstarten.some((d) => String(d.id) === p.dienstartId)) return null;
  const beginn = p.schichtbeginn || 0, laenge = p.schichtlaenge || 0, mind = p.mindestbesetzung || 0;
  if (beginn || laenge || mind) {
    let unbildbar = false;
    v.dienstarten = m.dienstarten.map((da) => {
      if (!trifft(da.id) || da.posten) return da;
      const neu = { ...da };
      if (mind) neu.mindest = bedarfPlus(da.mindest, mind);
      if ((beginn || laenge) && zeitAenderbar(da)) {
        const bisher = (toMin(da.ende) - toMin(da.start) + 1440) % 1440 || 1440;
        if (bisher + laenge <= 0 || bisher + laenge >= 1440) unbildbar = true;
        neu.start = uhr(toMin(da.start) + beginn);
        neu.ende = uhr(toMin(da.start) + beginn + bisher + laenge);
        if (dauer(neu) <= 0) unbildbar = true;
      }
      return neu;
    });
    if (unbildbar) return null;
  }
  if (mind) v.einheiten = liste(m.einheiten).map((e) => (e && e.bedarf && typeof e.bedarf === "object"
    ? { ...e, bedarf: Object.fromEntries(Object.entries(e.bedarf).map(([id, md]) => [id, trifft(id) ? bedarfPlus(md, mind) : md])) } : e));
  if (p.abwesenheitsquote) {
    /* Gleichmäßig über die Belegschaft wie ausfallSzenario, ohne Zufall und ohne Abwesenheitsgrund. */
    const alle = m.personen.filter((x) => imDienst(x, von) && x.imSchichtdienst !== false).sort((a, b) => (a.id < b.id ? -1 : 1));
    const n = Math.round((alle.length * p.abwesenheitsquote) / 100);
    v.abwesenheiten = [...liste(m.abwesenheiten)];
    for (let i = 0; i < n; i++) {
      const x = alle[Math.floor(i * (alle.length / n))];
      v.abwesenheiten.push({ id: `sz_${x.id}`, personId: x.id, art: "abwesend", von, bis: addDays(von, tage - 1), notiz: "" });
    }
  }
  return v;
}

function befunde(m, von, bis) {
  const alle = pruefen(m, von, bis);
  return { befundeSchwer: alle.filter((x) => x.schwere === "danger").length, befundeRuhezeit: alle.filter((x) => x.art === "ruhezeit").length };
}

/**
 * F14: dieselben Kennzahlen für den Stand, wie er ist, und für eine gedachte Änderung; Differenzen rechnet der Kern.
 * `personalansatz` ändert nur die Kapazität (in Personen mit dem Mittel der Vertragsstunden); der Plan bleibt, wie er ist.
 * @param {any} m @param {any} parameter @param {{ von?: string, tage?: number }} [opt]
 */
export function szenarioVergleich(m, parameter, opt = {}) {
  const z = zeitraum(opt);
  const p = szenarioParameter(parameter);
  if (!betriebOk(m) || !z || !p) return { ok: false, grund: "eingabe" };
  const v = varianteBilden(m, p, z.von, z.tage);
  if (!v) return { ok: false, grund: "nicht-bildbar" };
  const basisR = rechnen(m, z.von, z.tage);
  const varR = rechnen(v, z.von, z.tage);
  const basis = { ...basisR.gesamt, ...befunde(m, z.von, z.bis) };
  const variante = { ...varR.gesamt, ...befunde(v, z.von, z.bis) };
  if (p.personalansatz && variante.kapazitaetStunden !== null) {
    const im = m.personen.filter((x) => imDienst(x, z.von) && x.imSchichtdienst !== false);
    const mittel = im.length ? im.reduce((a, x) => a + (Number(x.wochenstunden) || 0), 0) / im.length : 0;
    variante.kapazitaetStunden = runden(Math.max(0, variante.kapazitaetStunden + p.personalansatz * mittel * (z.tage / 7)));
    variante.kapazitaetsgrad = variante.bedarfStunden === null ? null : prozent(variante.kapazitaetStunden, variante.bedarfStunden);
  }
  const unterschiede = SZENARIO_KENNZAHLEN.map((k) => ({ kennzahl: k.id, basis: basis[k.id], variante: variante[k.id],
    differenz: basis[k.id] === null || variante[k.id] === null ? null : runden(variante[k.id] - basis[k.id]) }));
  return { ok: true, ...z, parameter: p, basis, variante, unterschiede };
}
