/* ==========================================================================
   WUNSCH IM PLANER (WP-I7, Rest: Rang „Wunsch“)

   Bisher stand die Rangstufe „Wunsch“ im Planer immer auf „nicht bewertet“ (null). Hier wird sie für die vorhandene Vorgabe
   `wunschregel` (Regelbaukasten, regelbaukasten-erweitert.mjs) bewertet; die Entscheidung „erfüllt / nicht erfüllt / offen“ je
   Wunschtag trifft der Baukasten, hier wird nicht nachgebaut.

   Definition (aus der vorhandenen Fachlogik; Annahmen im Nachweis WP-I7 „Rest“):
   - Welche Vorgaben: aktive Vorgaben der Regelart `wunschregel` (die Regel selbst sagt „nur berücksichtigt, wenn möglich“; eine
     Verletzung ist im Baukasten immer nur ein Hinweis, gleich welche Stärke eingetragen ist). Aktive Vorgaben mit Stärke „wunsch“
     in einer anderen Regelart (außer der Verteilungsregel, die verteilung.mjs führt) wirken im Plan nicht und stehen als
     „nicht bewertet“ mit Grund `wunsch_regelart` im Ergebnis. Mehr als VORGABEN_WIRKUNG_GRENZE.aktive Vorgaben: Rest „nicht
     bewertet“ (`zu_viele_vorgaben`).
   - Wunschtag einer Person: Tag im Kalendermonat, der zu `wochentage` oder `daten` der Vorgabe passt, an dem die Person beschäftigt ist
     und die Vorgabe für sie gilt (Geltung, Gültigkeit, Ausnahmen: vorgabeGeltung, dieselbe Stelle wie die Wirkung je Einteilung).
     Ist die Geltung an einem Wunschtag nicht zu entscheiden („offen“), zählt der Tag als nicht bewertbar, nie als erfüllt.
     Personen außerhalb des Schichtdienstes (imSchichtdienst === false) und gesperrte Personen gehören nicht dazu.
   - Klasse des Tages: Kennung des Dienstes, „frei“ ohne Dienst; an einem Abwesenheitstag ohne Klasse (undefined): Abwesenheit gilt nie als
     erfüllter Freiwunsch (tagesklasse, wie bei den Mustern) — der Tag ist nicht bewertbar. Schreibweisen von Dienstarten in `klassen`
     (Kürzel, Name, Kennung) werden zur Kennung (klassenAbbildung, wie bei den Mustern).
   - Wert (eine Einheit, ohne Personenbewertung): Summe über alle nicht erfüllten, bewertbaren Wunschtage von (6 − Priorität des
     Wunsches), Priorität 1 (wichtigster) bis 5, Vorgabe 3: also 5 bis 1 je Tag. Kleiner ist besser.
   - Bewertet ist der Rang, wenn mindestens ein Wunschtag bewertbar ist. Nicht bewertbare Tage (Abwesenheit, Geltung offen) und
     nicht bewertete Vorgaben stehen im Ergebnis (`unbekannt`, `vollstaendig: false`) und lassen „wunsch“ in `nichtBewertet` stehen;
     sie sind in jedem Plan desselben Betriebs gleich (Abwesenheit und Geltung hängen nicht von den Einteilungen des Planers ab), der
     Vergleich zweier Pläne ist daher zulässig.
   Rein: keine Uhr, keine Ablage. Ergebnis nur mit Kennungen und Zahlen je Vorgabe (keine Personenliste, keine Namen).
   ========================================================================== */
import { imDienst, einheitAm } from "../fachpruefung.mjs";
import { aktiveVorgaben, vorgabeAlsRegel, vorgabeRegelId, VORGABEN_WIRKUNG_GRENZE } from "../vorgaben.mjs";
import { pruefeRegel } from "../regelbaukasten-erweitert.mjs";
import { vorgabeGeltung, tagesklasse, klassenAbbildung } from "../vorgabenwirkung.mjs";
import { dow } from "../regelwerk.mjs";
import { personTag } from "./plan.mjs";

/** Gewicht eines nicht erfüllten Wunschtags: 6 − Priorität (1 = wichtigster Wunsch = 5, 5 = 1). */
export const wunschGewicht = (prio) => 6 - prio;

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const vergleichId = (a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0);

/** Aktive Wunschvorgaben: Regelart wunschregel oder Stärke „wunsch“ (die Verteilungsregel führt verteilung.mjs). */
const wunschVorgaben = (m) => aktiveVorgaben(m && m.vorgaben).filter((v) => v.regelart === "wunschregel" || (v.staerke === "wunsch" && v.regelart !== "verteilungsregel"));

/**
 * Aufwand der Vorbereitung und der Bewertungen (Personentage, vorab angemeldet): je Vorgabe, Person und Tag für die Vorbereitung und
 * die Bewertungen des Aufrufs (Faktor 4: Aufbau, Verbessern, Ausgleichen, Tauschen). 0 = keine Wunschvorgabe.
 * @param {any} m @param {string[]} tage
 */
export function wunschAufwand(m, tage) {
  const n = wunschVorgaben(m).length;
  if (!n) return 0;
  return 4 * tage.length * Math.max(1, m.personen.length) * (Math.min(n, VORGABEN_WIRKUNG_GRENZE.aktive) + 2);
}

/**
 * Vorbereitung je Aufruf (hängt nicht an den Einteilungen des Planers). null: keine Wunschvorgabe.
 * `erlaubt === false`: Aufwand nicht verfügbar ⇒ jede Vorgabe „nicht bewertet“ (Grund „aufwand“).
 * @param {any} m @param {string[]} tage Tage des Kalendermonats @param {boolean} [erlaubt]
 */
export function wunschVorbereiten(m, tage, erlaubt = true) {
  const liste = wunschVorgaben(m);
  if (!liste.length) return null;
  const sortiert = [...liste].sort((a, b) => (a.prioritaet - b.prioritaet) || vergleichId(a, b));
  const kopf = (v) => ({ vorgabeId: String(v.id), regelId: vorgabeRegelId(v), staerke: v.staerke });
  const nicht = (v, grund) => ({ ...kopf(v), status: "nicht_bewertet", grund, prioritaet: null, personen: new Map() });
  if (erlaubt === false) return { tage, regeln: sortiert.map((v) => nicht(v, "aufwand")), rechnungen: 0 };
  const t0 = tage[0], tL = tage[tage.length - 1];
  const kl = klassenAbbildung(m);
  const gilt = vorgabeGeltung(m);
  const regeln = sortiert.map((v, i) => {
    if (i >= VORGABEN_WIRKUNG_GRENZE.aktive) return nicht(v, "zu_viele_vorgaben");
    if (v.regelart !== "wunschregel") return nicht(v, "wunsch_regelart");
    const p = JSON.parse(JSON.stringify(v.parameter || {}));
    if (Array.isArray(p.klassen)) p.klassen = p.klassen.map(kl);
    /* Der Baukasten ist der Prüfer der Parameter (wirft bei unvollständigen Parametern oder einem Personenmerkmal). */
    let regel;
    try { regel = vorgabeAlsRegel({ ...v, parameter: p, gueltigAb: null, gueltigBis: null }, { wirkend: true }); pruefeRegel(regel, { tage: {}, von: t0, bis: tL, stichtag: tL }); }
    catch { return nicht(v, "nicht_auswertbar"); }
    const prio = p.prioritaet === undefined ? 3 : Number(p.prioritaet);
    const wt = p.wochentage, daten = p.daten;
    const hatWt = Array.isArray(wt) && wt.length > 0, hatDaten = Array.isArray(daten) && daten.length > 0;
    const wunschtage = tage.filter((d) => (hatWt && wt.includes(dow(d))) || (hatDaten && daten.includes(d)));
    const { wochentage: _w, daten: _d, ...basis } = p; // eslint-disable-line no-unused-vars
    const personen = new Map();
    for (const q of m.personen) {
      if (!istObjekt(q) || q.status === "gesperrt" || q.imSchichtdienst === false) continue;
      const tageP = [];
      let geltungOffen = 0;
      for (const d of wunschtage) {
        if (!imDienst(q, d)) continue;
        let g;
        try { g = gilt(v, q, d, einheitAm); } catch { g = "offen"; }
        if (g === "ja") tageP.push(d); else if (g !== "nein") geltungOffen++;
      }
      if (tageP.length || geltungOffen) personen.set(String(q.id), { person: q, tage: tageP, geltungOffen, zwischen: new Map() });
    }
    return { ...kopf(v), status: null, grund: null, prioritaet: prio, regel: { ...regel }, basis, personen };
  });
  return { tage, regeln, rechnungen: 0 };
}

/**
 * Wunschtage einer Person: erfüllt / nicht erfüllt / nicht bewertbar, über den Baukasten. `ueber`: abweichende Klassen einzelner Tage
 * (Tag → Dienstkennung oder null = frei), um einen Zug zu bewerten, ohne den Stand zu ändern.
 * @returns {{ erfuellt: number, nicht: string[], unbekannt: number }}
 */
const ZEICHEN_GRENZE = 64;   // Einträge des Zwischenspeichers je Person und Vorgabe
/** Klasse (Dienstkennung, „frei“ oder undefined bei Abwesenheit) einer Person an einem Tag auf einem Stand; je Stand einmal gerechnet (die Stände sind unveränderlich). */
const KLASSEN = new WeakMap();   // Unveränderlichkeit der Stände ist Voraussetzung (WP-I7 H2): Änderungen am Stand legen einen neuen Stand an, der Eintrag eines alten wird nie fortgeschrieben.
function klasseAn(stand, person, d) {
  let m = KLASSEN.get(stand);
  if (!m) { m = new Map(); KLASSEN.set(stand, m); }
  const k = `${person.id}|${d}`;
  if (m.has(k)) return m.get(k);
  const t = personTag(stand, person, d);
  const c = tagesklasse(t.dienstId, !!t.abwesenheit);
  m.set(k, c);
  return c;
}

function personBewerten(r, e, stand, ueber, vw) {
  if (!e.tage.length) return { erfuellt: 0, nicht: [], unbekannt: 0 };
  const klassen = {};
  const klassenListe = [];
  for (const d of e.tage) {
    const c = ueber && ueber.has(d) ? tagesklasse(ueber.get(d), false) : klasseAn(stand, e.person, d);
    klassen[d] = c;
    klassenListe.push(c === undefined ? null : c);   // null (keine Klasse) ist von jedem Text unterscheidbar; JSON trennt eindeutig
  }
  const schluessel = JSON.stringify(klassenListe);
  /* Gleiche Klassen der Wunschtage ⇒ gleiches Ergebnis des Baukastens (die Regel hängt nur davon ab): Zwischenspeicher je Person und Vorgabe. */
  if (e.zwischen.has(schluessel)) return e.zwischen.get(schluessel);
  const regel = { ...r.regel, parameter: { ...r.basis, daten: e.tage } };
  if (vw) vw.rechnungen++;
  const x = pruefeRegel(regel, { tage: klassen, von: e.tage[0], bis: e.tage[e.tage.length - 1], stichtag: e.tage[e.tage.length - 1] });
  const f = x && x.fakten;
  const erg = !f || !Number.isInteger(f.wunschtage) || !Array.isArray(f.nichtErfuellt) || !Number.isInteger(f.unbekannt)
    ? { erfuellt: 0, nicht: [], unbekannt: e.tage.length } : { erfuellt: f.erfuellt, nicht: f.nichtErfuellt, unbekannt: f.unbekannt };
  if (e.zwischen.size >= ZEICHEN_GRENZE) e.zwischen.clear();
  e.zwischen.set(schluessel, erg);
  return erg;
}

/**
 * Wert einer Person (Summe der gewichteten nicht erfüllten Wunschtage über alle bewertbaren Vorgaben) und die Tage, an denen ein Wunsch
 * nicht erfüllt ist. `ueber`: abweichende Klassen einzelner Tage (Tag → Dienstkennung oder null = frei), um einen Zug zu bewerten, ohne den
 * Stand zu ändern. Mit `basis` (das Ergebnis derselben Person auf dem unveränderten Stand) werden nur die Vorgaben neu gerechnet, deren
 * Wunschtage für die Person von `ueber` berührt sind (A1: Zug nur für die betroffenen Tage bewerten); `je` hält den Wert je Vorgabe.
 * @param {NonNullable<ReturnType<typeof wunschVorbereiten>>} vw @param {any} stand @param {string} pid @param {Map<string, any>} [ueber]
 * @param {{ je: ({ w: number, nicht: string[] } | null)[] }} [basis]
 * @returns {{ summe: number, tage: Set<string>, je: ({ w: number, nicht: string[] } | null)[] }}
 */
export function wunschPerson(vw, stand, pid, ueber, basis) {
  let summe = 0;
  const tage = new Set();
  const je = vw.regeln.map((/** @type {any} */ r, i) => {
    if (r.status) return null;
    const e = r.personen.get(pid);
    if (!e) return null;
    const alt = basis && ueber ? basis.je[i] : null;
    if (alt && !e.tage.some((d) => ueber.has(d))) {
      summe += alt.w;
      for (const d of alt.nicht) tage.add(d);
      return alt;
    }
    const b = personBewerten(r, e, stand, ueber, vw);
    const w = b.nicht.length * wunschGewicht(r.prioritaet);
    summe += w;
    for (const d of b.nicht) tage.add(d);
    return { w, nicht: b.nicht };
  });
  return { summe, tage, je };
}

/**
 * Bewertung aller Wunschvorgaben auf einem Stand.
 * @param {NonNullable<ReturnType<typeof wunschVorbereiten>>} vw @param {any} stand
 * @returns {{ bewertet: boolean, summe: number | null, vollstaendig: boolean, regeln: any[] }}
 */
export function wunschBewerten(vw, stand) {
  let summe = 0, bewertbar = 0, vollstaendig = true;
  const regeln = vw.regeln.map((/** @type {any} */ r) => {
    const aus = { vorgabeId: r.vorgabeId, regelId: r.regelId, staerke: r.staerke };
    if (r.status) { vollstaendig = false; return { ...aus, status: r.status, grund: r.grund }; }
    let erf = 0, nicht = 0, unbekannt = 0, wert = 0;
    for (const e of r.personen.values()) {
      const b = personBewerten(r, e, stand, undefined, vw);
      erf += b.erfuellt; nicht += b.nicht.length; unbekannt += b.unbekannt + e.geltungOffen; wert += b.nicht.length * wunschGewicht(r.prioritaet);
    }
    if (unbekannt) vollstaendig = false;
    bewertbar += erf + nicht;
    summe += wert;
    return { ...aus, status: erf + nicht > 0 ? "bewertet" : "nicht_bewertet", ...(erf + nicht > 0 ? {} : { grund: "kein_bewertbarer_wunschtag" }), prioritaet: r.prioritaet,
      erfuellt: erf, nichtErfuellt: nicht, unbekannt, wert, personen: r.personen.size };
  });
  if (regeln.some((x) => x.status === "nicht_bewertet")) vollstaendig = false;
  const bewertet = bewertbar > 0;
  return { bewertet, summe: bewertet ? summe : null, vollstaendig: bewertet && vollstaendig, regeln };
}
