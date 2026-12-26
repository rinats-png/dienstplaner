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

/* ==========================================================================
   TAGESWÜNSCHE DER BESCHÄFTIGTEN IM PLANER (m.wuensche: „möchte arbeiten“ / „lieber nicht“ je Person und Tag)

   Bis hierher las der Planer nur Vorgaben der Regelart `wunschregel`; die Tageswünsche, die Beschäftigte selbst eintragen
   (Ansicht Wunschdienste, Feld `wuensche`: { personId, datum, art }), wertete nur die Anzeige aus. Hier werden sie für den Planer
   aufbereitet — als WEICHES Ziel der Rangstufe „Wunsch“ (unter Gesetz, Besetzung, Muss, Soll, Verteilung):
   - Der Planer wählt mit ihnen nur UNTER ZULÄSSIGEN Personen (Reihenfolge der Kandidaten, planer.mjs); keine Prüfung wird gelockert,
     keine Stelle bleibt wegen eines Wunsches offen. Abwesenheit geht vor: An einem Abwesenheitstag ist ein Wunsch nicht bewertbar
     (wie bei der Wunschregel: Abwesenheit ist nie ein erfüllter Freiwunsch).
   - Erfüllt: „möchte“ ⇔ die Person hat an dem Tag einen Dienst; „lieber nicht“ ⇔ sie hat keinen (wie die Anzeige wunschErfuellung).
   - Wer zählt: Personen im Schichtdienst, nicht gesperrt, am Tag beschäftigt (wie die Wunschregel). Mehrere Einträge derselben Person
     am selben Tag: der erste gilt (wie wunschAm der Anzeige).
   - Fairness: Jeder Wunsch wiegt 1. Sind Wünsche der Person in den TAGESWUNSCH_GRENZE.rueckMonate Monaten davor im Plan nicht erfüllt
     worden (soweit Wünsche und Plan dieser Monate vorliegen), wiegt ihr Wunsch je nicht erfülltem Wunsch 1 mehr, höchstens
     1 + TAGESWUNSCH_GRENZE.vorrang. Ohne Daten der Vormonate: gleiches Gewicht für alle; bei Gleichstand entscheidet die Reihenfolge
     der Ersatzsuche (Stundenkonto), nie die Person als solche. Das Gewicht hängt nur an den EIGENEN, nicht erfüllten Wünschen der
     Person — keine Bewertung von Leistung oder Verhalten; es verlässt den Rechenkern nicht.
   - Ergebnis: nur Summen über den Betrieb (erfüllt / nicht erfüllt / nicht bewertbar, je Wunschart), keine Kennung einer Person,
     kein Tag, kein Gewicht.
   Ohne Tageswunsch im Monat: null — der Planer rechnet dann genau wie vorher (kein Aufwand, kein Feld im Ergebnis).
   Rein: keine Uhr, keine Ablage.
   ========================================================================== */
/** Wunscharten der Beschäftigten (Feld `art`, wie WUNSCH_ARTEN der Oberfläche). */
export const TAGESWUNSCH_ARTEN = Object.freeze(["moechte", "lieber_nicht"]);
/** Grenzen: Einträge je Aufruf (Monat bzw. Vormonate), Rückblick der Fairness in Monaten, höchster Zuschlag auf das Gewicht. */
export const TAGESWUNSCH_GRENZE = Object.freeze({ eintraege: 20000, rueckMonate: 3, vorrang: 3 });

const TAG_FORM = /^\d{4}-\d{2}-\d{2}$/;
const istTag = (s) => {
  if (typeof s !== "string" || !TAG_FORM.test(s)) return false;
  const ms = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === s;
};
/** Lesbare Einträge planbarer Personen (im Schichtdienst, nicht gesperrt, am Tag beschäftigt) im Monat und in den Monaten des Rückblicks;
    null ohne solchen Eintrag im Monat. */
function tageswunschEintraege(m, tage) {
  const l = m && Array.isArray(m.wuensche) ? m.wuensche : null;
  if (!l || !l.length || !tage.length || !Array.isArray(m.personen)) return null;
  const pVon = new Map();
  for (const q of m.personen) if (istObjekt(q) && q.status !== "gesperrt" && q.imSchichtdienst !== false) pVon.set(String(q.id), q);
  const t0 = tage[0], tL = tage[tage.length - 1];
  const n = Number(t0.slice(0, 4)) * 12 + Number(t0.slice(5, 7)) - 1 - TAGESWUNSCH_GRENZE.rueckMonate;
  const ab = `${String(Math.floor(n / 12)).padStart(4, "0")}-${String((n % 12) + 1).padStart(2, "0")}-01`;
  const monat = [], vorher = [];
  for (const w of l) {
    if (!istObjekt(w) || !istTag(w.datum) || !TAGESWUNSCH_ARTEN.includes(w.art) || w.personId === null || w.personId === undefined) continue;
    if (w.datum < ab || w.datum > tL) continue;
    const q = pVon.get(String(w.personId));
    if (!q || !imDienst(q, w.datum)) continue;
    if (w.datum >= t0) monat.push(w); else vorher.push(w);
  }
  return monat.length ? { monat, vorher, pVon } : null;
}

/** Aufwand der Vorbereitung (Einträge des Monats und des Rückblicks, vorab angemeldet). 0 = kein Tageswunsch im Monat. @param {any} m @param {string[]} tage */
export function tageswunschAufwand(m, tage) {
  const e = tageswunschEintraege(m, tage);
  return e ? e.monat.length + e.vorher.length : 0;
}

/** Nicht erfüllt: „möchte“ und frei, „lieber nicht“ und Dienst. Ohne Klasse (Abwesenheit): nicht bewertbar, nie erfüllt oder verletzt. */
const tageswunschOffen = (art, klasse) => klasse !== undefined && (art === "moechte") === (klasse === "frei");

/**
 * Vorbereitung je Aufruf (hängt nicht an den Einteilungen des Planers). null: kein Tageswunsch einer planbaren Person im Monat.
 * `erlaubt === false` (Aufwand reicht nicht) oder mehr als TAGESWUNSCH_GRENZE.eintraege Einträge im Monat: „nicht bewertet“ — die Wünsche
 * wirken dann nicht und stehen so im Ergebnis, nie still weggelassen.
 * @param {any} m Bestand (vor dem Planer; daraus auch der Plan der Vormonate) @param {string[]} tage Tage des Kalendermonats @param {boolean} [erlaubt]
 * @returns {null | { status: string | null, grund: string | null, je: Map<string, { person: any, tage: Map<string, string>, gewicht: number }>, tageMit: Set<string> }}
 */
export function tageswunschVorbereiten(m, tage, erlaubt = true) {
  const e = tageswunschEintraege(m, tage);
  if (!e) return null;
  const pVon = e.pVon;
  /** @type {Map<string, { person: any, tage: Map<string, string>, gewicht: number }>} */
  const je = new Map();
  const tageMit = new Set();
  const zuViele = e.monat.length > TAGESWUNSCH_GRENZE.eintraege;
  for (const w of zuViele ? [] : e.monat) {
    const pid = String(w.personId), q = pVon.get(pid);
    let x = je.get(pid);
    if (!x) { x = { person: q, tage: new Map(), gewicht: 1 }; je.set(pid, x); }
    if (!x.tage.has(w.datum)) { x.tage.set(w.datum, w.art); tageMit.add(w.datum); }
  }
  if (erlaubt === false || zuViele) return { status: "nicht_bewertet", grund: zuViele ? "zu_viele_wuensche" : "aufwand", je: new Map(), tageMit: new Set() };
  /* Fairness: nicht erfüllte Wünsche der Vormonate auf dem Plan des Bestands (m). Zu viele Einträge: gleiches Gewicht für alle. */
  if (e.vorher.length <= TAGESWUNSCH_GRENZE.eintraege) {
    const offen = new Map(), gesehen = new Set();
    for (const w of e.vorher) {
      const pid = String(w.personId), x = je.get(pid), k = `${pid}|${w.datum}`;
      if (!x || gesehen.has(k)) continue;
      gesehen.add(k);
      if (tageswunschOffen(w.art, klasseAn(m, x.person, w.datum))) offen.set(pid, (offen.get(pid) || 0) + 1);
    }
    for (const [pid, n] of offen) /** @type {any} */ (je.get(pid)).gewicht = 1 + Math.min(n, TAGESWUNSCH_GRENZE.vorrang);
  }
  return { status: null, grund: null, je, tageMit };
}

/** Wunsch einer Person an einem Tag: { art, gewicht } oder null. @param {any} tw @param {any} pid @param {string} d */
export function tageswunschAn(tw, pid, d) {
  if (!tw || !tw.tageMit.has(d)) return null;
  const x = tw.je.get(String(pid)), art = x && x.tage.get(d);
  return art ? { art, gewicht: x.gewicht } : null;
}

/**
 * Reihenfolge einer Kandidatenliste nach den Tageswünschen des Tags: „möchte“ zuerst, „lieber nicht“ zuletzt, je nach Gewicht (Fairness); bei
 * Gleichstand bleibt die Reihenfolge der Liste (stabil). Nur die Reihenfolge unter schon zulässigen Personen, nie die Zulässigkeit. Dieselbe
 * Reihung für den Planer (planer.mjs), „Plan verbessern“ (planer-verbessern.mjs) und den Planungsassistenten (planeMonat). Ohne Tageswunsch
 * am Tag: dieselbe Liste (kein neues Objekt).
 * @template T @param {any} tw wirkende Tageswünsche oder null @param {string} d @param {T[]} liste @param {(x: T) => any} [pidVon] Personenkennung eines Eintrags
 * @returns {T[]}
 */
export function tageswunschReihung(tw, d, liste, pidVon = (/** @type {any} */ x) => x.person.id) {
  if (!tw || liste.length < 2 || !tw.tageMit.has(d)) return liste;
  const mit = liste.map((x, i) => { const w = tageswunschAn(tw, pidVon(x), d); return { x, i, k: !w ? 0 : w.art === "moechte" ? -w.gewicht : w.gewicht }; });
  if (!mit.some((e) => e.k !== 0)) return liste;
  return mit.sort((a, b) => (a.k - b.k) || (a.i - b.i)).map((e) => e.x);
}

const TW_LEER = Object.freeze({ summe: 0, tage: Object.freeze(new Set()) });
/**
 * Wert einer Person (Summe der Gewichte ihrer nicht erfüllten, bewertbaren Tageswünsche) und die Tage dazu. `ueber`: abweichende Klassen
 * einzelner Tage (Tag → Dienstkennung oder null = frei), um einen Zug zu bewerten, ohne den Stand zu ändern.
 * @param {any} tw @param {any} stand @param {string} pid @param {Map<string, any>} [ueber] @returns {{ summe: number, tage: Set<string> }}
 */
export function tageswunschPerson(tw, stand, pid, ueber) {
  const x = tw.je.get(pid);
  if (!x) return /** @type {any} */ (TW_LEER);
  let summe = 0;
  const tage = new Set();
  for (const [d, art] of x.tage) {
    const c = ueber && ueber.has(d) ? tagesklasse(ueber.get(d), false) : klasseAn(stand, x.person, d);
    if (tageswunschOffen(art, c)) { summe += x.gewicht; tage.add(d); }
  }
  return { summe, tage };
}

/**
 * Bewertung aller Tageswünsche auf einem Stand: nur Summen über den Betrieb (keine Person, kein Tag, kein Gewicht je Person).
 * `summe` ist der gewichtete Wert der nicht erfüllten Wünsche (kleiner ist besser), `personen` die Zahl der Personen mit Wunsch.
 * @param {NonNullable<ReturnType<typeof tageswunschVorbereiten>>} tw @param {any} stand
 */
export function tageswunschBewerten(tw, stand) {
  if (tw.status) return { bewertet: false, summe: null, vollstaendig: false, status: tw.status, grund: tw.grund };
  const art = () => ({ erfuellt: 0, nichtErfuellt: 0, unbekannt: 0 });
  const je = { moechte: art(), lieber_nicht: art() };
  let summe = 0;
  for (const x of tw.je.values()) {
    for (const [d, a] of x.tage) {
      const c = klasseAn(stand, x.person, d);
      if (c === undefined) je[a].unbekannt++;
      else if (tageswunschOffen(a, c)) { je[a].nichtErfuellt++; summe += x.gewicht; }
      else je[a].erfuellt++;
    }
  }
  const sum = (f) => je.moechte[f] + je.lieber_nicht[f];
  const bewertet = sum("erfuellt") + sum("nichtErfuellt") > 0;
  return { bewertet, summe: bewertet ? summe : null, vollstaendig: bewertet && sum("unbekannt") === 0, personen: tw.je.size,
    erfuellt: sum("erfuellt"), nichtErfuellt: sum("nichtErfuellt"), unbekannt: sum("unbekannt"), moechte: je.moechte, lieberNicht: je.lieber_nicht };
}

const TW_KENNUNG = /^[A-Za-z0-9_.-]{1,64}$/;
const twZahl = (x) => typeof x === "number" && Number.isInteger(x) && x >= 0;
/**
 * Zählwerte der Tageswünsche für Bericht und Rückmeldung (Erfüllungsbericht, „Plan verbessern“, Planungsassistent): nur Summen über den Betrieb
 * (erfüllt, nicht erfüllt, nicht bewertbar; je Wunschart) — keine Person, kein Tag, kein Gewicht, kein gewichteter Wert. Haben weniger Personen
 * als die Mindestgruppe `mindest` (kleingruppe.mjs kleingruppeK) einen Wunsch im Monat, stehen statt der Zahlen null und `kleineGruppe: true`
 * (sie deuteten auf einzelne Personen). Ein nicht erfüllter Wunsch heißt „verletzt“ wie bei den Wunschvorgaben; nicht Bewertetes nie „erfüllt“.
 * @param {NonNullable<ReturnType<typeof tageswunschVorbereiten>>} tw @param {any} stand @param {number} mindest
 */
export function tageswunschZaehlwerte(tw, stand, mindest) {
  const b = /** @type {any} */ (tageswunschBewerten(tw, stand));
  if (tw.status) return { status: "nicht-bewertbar", ...(typeof b.grund === "string" && TW_KENNUNG.test(b.grund) ? { grund: b.grund } : {}), personen: 0 };
  const klein = b.personen < mindest;
  const zahl = (x) => (klein ? null : twZahl(x) ? x : 0);
  const art = (a) => ({ erfuellt: zahl(a.erfuellt), nichtErfuellt: zahl(a.nichtErfuellt), unbekannt: zahl(a.unbekannt) });
  return { status: b.bewertet && b.nichtErfuellt > 0 ? "verletzt" : b.bewertet && !b.unbekannt ? "erfuellt" : "nicht-bewertbar",
    personen: b.personen, ...(klein ? { kleineGruppe: true } : {}), erfuellt: zahl(b.erfuellt), nichtErfuellt: zahl(b.nichtErfuellt), unbekannt: zahl(b.unbekannt),
    moechte: art(b.moechte), lieberNicht: art(b.lieberNicht) };
}
