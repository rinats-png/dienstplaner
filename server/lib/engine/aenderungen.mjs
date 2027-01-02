/* ==========================================================================
   ÄNDERUNGSÜBERSICHT — VERGLEICH ZWEIER PLANSTÄNDE (WP-I24, F15)

   „Was hat sich im Plan zwischen zwei Ständen geändert?" — je Person und Tag:
   neu (vorher frei, jetzt ein Dienst), entfernt (vorher ein Dienst, jetzt frei),
   geaendert (anderer Dienst oder geänderte Dienstzeiten). Rein: keine Ablage, keine
   Uhr (das Tagesdatum kommt vom Aufrufer), kein Zufall, kein Sprachmodell, kein Netz.
   Die Eingaben werden nie verändert.

   Der „Stand" eines Tages ist der WIRKSAME PLAN (Schichtfolge plus Abweichungen, wie
   personTag ihn rechnet) — OHNE Abwesenheiten: Abwesenheiten (und damit Krankmeldungen)
   werden für den Vergleich ausgeblendet, damit eine Abwesenheit nie als Planänderung
   erscheint und nichts über ihre Ursache verrät. Ausgegeben werden nur Kennungen,
   Art der Änderung, Tag und die Dienstzeiten (Beginn/Ende) der Dienstarten.

   Eingabe  vorher, nachher   Betrieb in Rollensicht (wie das Faktenpaket sie bekommt)
            optionen { von, bis, heute }   Zeitraum (höchstens 62 Tage) und Tagesdatum
   Ausgabe  { version, zeitraum, ereignisse[], zaehler, ohneVergleich }
            ereignis { personId, datum, art, von, nach, zeiten? }
              von/nach  Dienstart-Kennung oder null (frei)
              zeiten    nur bei gleicher Dienstart mit geänderten Zeiten:
                        { vorher: {beginn, ende, zweiter?}, nachher: {beginn, ende, zweiter?} }
                        (zweiter: {beginn, ende} nur beim geteilten Dienst)

   Nur Personen, die in BEIDEN Ständen stehen, werden verglichen (neu eingetretene oder
   entfernte Personen sind kein Planereignis; sie zählen in ohneVergleich).
   Reihenfolge: Tag, dann Personenkennung (stabil, ohne Zufall). Grenzen: Zeitraum
   <= 62 Tage, <= 3000 Personen je Stand, <= 5000 Ereignisse (darüber: gekappt, gekuerzt: true).
   ========================================================================== */
import { personTag } from "./plan.mjs";
import { mitTagesdatum } from "./zeit.mjs";
import { zweiterAbschnittLage } from "../schutzpruefung.mjs";

export const AENDERUNGEN_VERSION = "aenderungen-0.1";
export const AENDERUNGEN_GRENZEN = Object.freeze({ tage: 62, personen: 3000, ereignisse: 5000 });

const TAG = /^\d{4}-\d{2}-\d{2}$/;
const istTag = (s) => typeof s === "string" && TAG.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const istObj = (w) => !!w && typeof w === "object" && !Array.isArray(w);
const liste = (w) => (Array.isArray(w) ? w : []);
const tageZwischen = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const tagePlus = (s, n) => new Date(Date.parse(`${s}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const zeitOderNull = (x) => (typeof x === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(x) ? x : null);

export class AenderungenEingabeFehler extends Error {
  constructor(meldung) { super(meldung); this.name = "AenderungenEingabeFehler"; this.code = "AENDERUNGEN_EINGABE"; }
}

function optionenPruefen(o) {
  if (!istObj(o) || !istTag(o.von) || !istTag(o.bis) || o.bis < o.von) throw new AenderungenEingabeFehler("Zeitraum fehlt oder ist ungültig.");
  if (tageZwischen(o.von, o.bis) + 1 > AENDERUNGEN_GRENZEN.tage) throw new AenderungenEingabeFehler("Zeitraum zu lang.");
  if (!istTag(o.heute)) throw new AenderungenEingabeFehler("Tagesdatum (heute) fehlt oder ist ungültig.");
  return { von: o.von, bis: o.bis, heute: o.heute };
}

/** Arbeitskopie eines Stands: ohne Abwesenheiten, ohne Entwurfsfilter-Hinweis (die Planungsrollen sehen alles). */
function stand(sicht) {
  if (!istObj(sicht)) throw new AenderungenEingabeFehler("Planstand fehlt.");
  const personen = liste(sicht.personen).filter((p) => istObj(p) && p.id !== undefined && p.id !== null);
  if (personen.length > AENDERUNGEN_GRENZEN.personen) throw new AenderungenEingabeFehler("Zu viele Personen.");
  const m = Object.create(sicht, {
    personen: { value: personen, enumerable: true },
    dienstarten: { value: liste(sicht.dienstarten), enumerable: true },
    einheiten: { value: liste(sicht.einheiten), enumerable: true },
    qualifikationen: { value: liste(sicht.qualifikationen), enumerable: true },
    abweichungen: { value: istObj(sicht.abweichungen) ? sicht.abweichungen : {}, enumerable: true },
    abwesenheiten: { value: [], enumerable: true },
    sichtEntwuerfe: { value: undefined, enumerable: true },
  });
  return m;
}

function dienstZeiten(m, id) {
  const d = id === null ? null : m.dienstarten.find((x) => istObj(x) && String(x.id) === id);
  if (!d) return null;
  /* Geteilter Dienst: nur ein gültiger zweiter Abschnitt; ohne ihn fehlt das Feld (Form wie bisher). */
  const z = zweiterAbschnittLage(d) ? { zweiter: { beginn: d.zweiterAbschnitt.start, ende: d.zweiterAbschnitt.ende } } : {};
  return { beginn: zeitOderNull(d.start), ende: zeitOderNull(d.ende), ...z };
}

/* Ältere Schnappschüsse kennen `zweiter` nicht: fehlt es im früheren Stand, wird es nicht verglichen (sonst meldete jeder
   alte Eintrag eine Änderung). Ein geänderter oder entfallener zweiter Abschnitt zählt. */
const zweiterAnders = (a, b) => !!a.zweiter && (a.zweiter.beginn !== b.zweiter?.beginn || a.zweiter.ende !== b.zweiter?.ende);
const zeitenVon = (d) => ({ beginn: d.beginn, ende: d.ende, ...(d.zweiter ? { zweiter: d.zweiter } : {}) });

const tageListe = (von, bis) => { const l = []; for (let d = von; d <= bis; d = tagePlus(d, 1)) l.push(d); return l; };
const kurzVon = (d) => (typeof d.kurz === "string" ? d.kurz : (typeof d.name === "string" ? d.name : String(d.id)));

/**
 * Die ZELLEN eines Stands (Schnappschuss): je Person und Tag der wirksame Dienst (Kennung oder ""), dazu die Dienstarten mit
 * Kurzname und Zeiten. Ohne Abwesenheiten (siehe oben). Das ist die einzige Form, in der ein Stand abgelegt wird
 * (server/lib/aenderungsstand.mjs): keine Namen, keine Personendaten außer der Kennung, nichts über Gründe.
 * @param {object} sicht  Betrieb in Rollensicht
 * @param {{ von: string, bis: string, heute: string }} optionen
 * @returns {{ version: string, von: string, bis: string, personen: string[], zellen: Record<string, string[]>, dienste: Record<string, { kurz: string, beginn: string|null, ende: string|null }> }}
 */
export function planZellen(sicht, optionen) {
  const o = optionenPruefen(optionen);
  const a = stand(sicht);
  const tage = tageListe(o.von, o.bis);
  const ids = [...new Set(a.personen.map((p) => String(p.id)))].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  const nachId = new Map(a.personen.map((p) => [String(p.id), p]));
  const zellen = Object.create(null);
  mitTagesdatum(o.heute, () => {
    for (const id of ids) {
      const p = nachId.get(id);
      zellen[id] = tage.map((d) => {
        const w = personTag(a, p, d).dienstId;
        return w === null || w === undefined || w === "" ? "" : String(w);
      });
    }
  });
  const dienste = Object.create(null);
  for (const d of a.dienstarten) {
    if (!istObj(d) || d.id === undefined || d.id === null) continue;
    const z = dienstZeiten(a, String(d.id));
    dienste[String(d.id)] = { kurz: kurzVon(d), ...(z || { beginn: null, ende: null }) };
  }
  return { version: AENDERUNGEN_VERSION, von: o.von, bis: o.bis, personen: ids, zellen: { ...zellen }, dienste: { ...dienste } };
}

/** Gültige Zellenform? (Schnappschüsse kommen aus der Ablage und werden nie ungeprüft verwendet.) */
export function zellenGueltig(z) {
  if (!istObj(z) || z.version !== AENDERUNGEN_VERSION || !istTag(z.von) || !istTag(z.bis) || z.bis < z.von) return false;
  const n = tageZwischen(z.von, z.bis) + 1;
  if (n > AENDERUNGEN_GRENZEN.tage || !Array.isArray(z.personen) || z.personen.length > AENDERUNGEN_GRENZEN.personen) return false;
  if (!istObj(z.zellen) || !istObj(z.dienste)) return false;
  if (!z.personen.every((id) => typeof id === "string" && id.length > 0 && id.length <= 64 && Array.isArray(z.zellen[id]) && z.zellen[id].length === n
    && z.zellen[id].every((x) => typeof x === "string" && x.length <= 64))) return false;
  if (Object.keys(z.zellen).length !== z.personen.length) return false;
  return Object.values(z.dienste).every((d) => istObj(d) && typeof d.kurz === "string" && d.kurz.length <= 64
    && (d.beginn === null || zeitOderNull(d.beginn) !== null) && (d.ende === null || zeitOderNull(d.ende) !== null)
    && (d.zweiter === undefined || (istObj(d.zweiter) && zeitOderNull(d.zweiter.beginn) !== null && zeitOderNull(d.zweiter.ende) !== null)));
}

/**
 * Vergleich zweier Zellenstände über [von, bis] (beide müssen den Zeitraum abdecken). Das ist der Kern von planAenderungen.
 * @returns {{ version: string, zeitraum: {von: string, bis: string}, ereignisse: object[], zaehler: object, ohneVergleich: number, gekuerzt: boolean }}
 */
export function zellenVergleichen(vorher, nachher, optionen) {
  if (!zellenGueltig(vorher) || !zellenGueltig(nachher)) throw new AenderungenEingabeFehler("Planstand fehlt oder ist ungültig.");
  const von = optionen && optionen.von, bis = optionen && optionen.bis;
  if (!istTag(von) || !istTag(bis) || bis < von) throw new AenderungenEingabeFehler("Zeitraum fehlt oder ist ungültig.");
  if (tageZwischen(von, bis) + 1 > AENDERUNGEN_GRENZEN.tage) throw new AenderungenEingabeFehler("Zeitraum zu lang.");
  for (const z of [vorher, nachher]) if (von < z.von || bis > z.bis) throw new AenderungenEingabeFehler("Planstand deckt den Zeitraum nicht ab.");
  const idsA = new Set(vorher.personen);
  const gemeinsam = nachher.personen.filter((id) => idsA.has(id));
  const ohneVergleich = (vorher.personen.length + nachher.personen.length) - 2 * gemeinsam.length;
  const ereignisse = [];
  let gekuerzt = false;
  const tageA = tageListe(vorher.von, vorher.bis), tageB = tageListe(nachher.von, nachher.bis);
  for (let d = von; d <= bis && !gekuerzt; d = tagePlus(d, 1)) {
    const iA = tageA.indexOf(d), iB = tageB.indexOf(d);
    for (const id of gemeinsam) {
      const von0 = vorher.zellen[id][iA] === "" ? null : vorher.zellen[id][iA];
      const nach0 = nachher.zellen[id][iB] === "" ? null : nachher.zellen[id][iB];
      let ev = null;
      if (von0 === null && nach0 !== null) ev = { personId: id, datum: d, art: "neu", von: von0, nach: nach0 };
      else if (von0 !== null && nach0 === null) ev = { personId: id, datum: d, art: "entfernt", von: von0, nach: nach0 };
      else if (von0 !== null && nach0 !== null) {
        if (von0 !== nach0) ev = { personId: id, datum: d, art: "geaendert", von: von0, nach: nach0 };
        else {
          const zA = vorher.dienste[von0], zB = nachher.dienste[nach0];
          if (zA && zB && (zA.beginn !== zB.beginn || zA.ende !== zB.ende || zweiterAnders(zA, zB)))
            ev = { personId: id, datum: d, art: "geaendert", von: von0, nach: nach0, zeiten: { vorher: zeitenVon(zA), nachher: zeitenVon(zB) } };
        }
      }
      if (ev) {
        if (ereignisse.length >= AENDERUNGEN_GRENZEN.ereignisse) { gekuerzt = true; break; }
        ereignisse.push(ev);
      }
    }
  }
  ereignisse.sort((x, y) => (x.datum < y.datum ? -1 : x.datum > y.datum ? 1 : x.personId < y.personId ? -1 : x.personId > y.personId ? 1 : 0));
  const zaehler = { neu: 0, geaendert: 0, entfernt: 0 };
  for (const e of ereignisse) zaehler[e.art]++;
  return { version: AENDERUNGEN_VERSION, zeitraum: { von, bis }, ereignisse, zaehler, ohneVergleich, gekuerzt };
}

/**
 * @param {object} vorher  Betrieb in Rollensicht, älterer Stand
 * @param {object} nachher Betrieb in Rollensicht, neuerer Stand
 * @param {{ von: string, bis: string, heute: string }} optionen
 */
export function planAenderungen(vorher, nachher, optionen) {
  const o = optionenPruefen(optionen);
  return zellenVergleichen(planZellen(vorher, o), planZellen(nachher, o), o);
}
