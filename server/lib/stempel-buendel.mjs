/* ==========================================================================
   STEMPEL BÜNDELN — gleichzeitige Stempel eines Betriebs in einem Schreibvorgang

   Stempelte ein ganzer Schichtwechsel zugleich, las und schrieb bisher jede
   Anfrage den Bestand für sich, eine nach der anderen. In großen Betrieben
   kam ein Teil davon nicht mehr an die Reihe und wurde mit „bitte noch
   einmal versuchen“ abgewiesen.

   Hier steht ein Tor je Schlüssel (Raum, Betrieb, gelesenes Fenster): Wer
   kommt, während niemand stempelt, geht seinen gewohnten Weg allein. Wer
   dazukommt, solange einer arbeitet, wartet am Tor; danach führt der erste
   Wartende alle zusammen aus — EIN Lesen, EIN Schreiben unter der
   Raumsperre, jeder Stempel einzeln geprüft wie sonst (daten.mjs). Die
   Raumsperre selbst bleibt, wie sie ist.

   Geführt wird immer im Ablauf einer wartenden Anfrage, nie in dem der
   vorigen: Schreibkontext und Sperrkennzeichen wandern nicht mit.
   ========================================================================== */

import { SPERRE_ZEITGRENZE, SPERRE_ZEITGRENZE_MS } from "./raumsperre.mjs";
import { eigenSetzen, TAKT } from "./nachgeben.mjs";

const MASKE = TAKT - 1;

/** Höchstzahl der Stempel in einem Schreibvorgang. */
export const BUENDEL_MAX = 100;
/** Höchstzahl der Wartenden je Tor; wer darüber hinaus kommt, bekommt sofort die Absage der Raumsperre. */
export const WARTEND_MAX = 200;

/** Antwort eines gemeinsamen Laufs: Dieser Stempel muss seinen eigenen Weg gehen. Nichts von ihm ist gespeichert. */
export const EINZELN = Symbol("stempel-einzeln");

/**
 * Der Betrieb mit den neuen Einträgen eines Stempels. `betrieb` und seine Tafeln bleiben unverändert — außer Tafeln in
 * `eigene`: Die hat derselbe gemeinsame Lauf selbst kopiert und ergänzt sie, statt sie je Stempel erneut zu kopieren.
 * @param {any} betrieb
 * @param {Record<string, Record<string, any>>} eintraege  je Tafel (einstempeln, erfassung): Schlüssel → Eintrag
 * @param {WeakSet<object> | null} [eigene]
 */
export function mitStempelEintraegen(betrieb, eintraege, eigene = null) {
  let aus = betrieb;
  for (const [feld, neu] of Object.entries(eintraege)) {
    const tafel = betrieb[feld];
    if (eigene && tafel && eigene.has(tafel)) { Object.assign(tafel, neu); continue; }
    const kopie = { ...(tafel || {}), ...neu };
    if (eigene) eigene.add(kopie);
    if (aus === betrieb) aus = { ...betrieb };
    aus[feld] = kopie;
  }
  return aus;
}

/**
 * Dieselbe Ergänzung in Schritten (W16B-3): für inHaeppchen (lib/nachgeben.mjs), damit große Tafeln die
 * Ereignisschleife nicht blockieren. Schreibt „__proto__" als eigenes Datenfeld (eigenSetzen).
 * @param {any} betrieb
 * @param {Record<string, Record<string, any>>} eintraege
 * @param {WeakSet<object> | null} [eigene]
 * @returns {Generator<void, any, void>}
 */
export function* mitStempelEintraegenSchritte(betrieb, eintraege, eigene = null) {
  let aus = betrieb;
  const felder = Object.keys(eintraege);
  for (let f = 0; f < felder.length; f++) {
    const feld = felder[f];
    const neu = eintraege[feld];
    const tafel = betrieb[feld];
    if (eigene && tafel && eigene.has(tafel)) {
      if (neu && typeof neu === "object") {
        const neuKs = Object.keys(neu);
        for (let i = 0; i < neuKs.length; i++) {
          if ((i & MASKE) === MASKE) yield;
          const k = neuKs[i];
          eigenSetzen(tafel, k, neu[k]);
        }
      }
      continue;
    }
    const kopie = {};
    if (tafel && typeof tafel === "object") {
      const altKs = Object.keys(tafel);
      for (let i = 0; i < altKs.length; i++) {
        if ((i & MASKE) === MASKE) yield;
        const k = altKs[i];
        eigenSetzen(kopie, k, tafel[k]);
      }
    }
    if (neu && typeof neu === "object") {
      const neuKs = Object.keys(neu);
      for (let i = 0; i < neuKs.length; i++) {
        if ((i & MASKE) === MASKE) yield;
        const k = neuKs[i];
        eigenSetzen(kopie, k, neu[k]);
      }
    }
    if (eigene) eigene.add(kopie);
    if (aus === betrieb) aus = { ...betrieb };
    aus[feld] = kopie;
  }
  return aus;
}

/** schluessel → { wartend: Eintrag[] } — vorhanden, solange jemand unter diesem Schlüssel arbeitet. */
const tore = new Map();

function weiter(schluessel) {
  const tor = tore.get(schluessel);
  if (!tor) return;
  if (!tor.wartend.length) { tore.delete(schluessel); return; }
  const los = tor.wartend.splice(0, BUENDEL_MAX);
  for (const e of los) clearTimeout(e.uhr);
  los[0].ok({ fuehren: los });
}

/**
 * @template A, R
 * @param {string} schluessel
 * @param {A} auftrag  was der Führende für diesen Stempel braucht
 * @param {{ einzeln: () => Promise<R>, gemeinsam: (auftraege: A[]) => Promise<any[]>, zeitgrenzeMs?: number, wartendMax?: number }} wege
 *   gemeinsam liefert je Auftrag { wert } oder { fehler } oder EINZELN, in derselben Reihenfolge
 * @returns {Promise<R>}
 */
export async function stempelBuendeln(schluessel, auftrag, { einzeln, gemeinsam, zeitgrenzeMs = SPERRE_ZEITGRENZE_MS, wartendMax = WARTEND_MAX }) {
  const tor = tore.get(schluessel);
  if (!tor) {
    tore.set(schluessel, { wartend: [] });
    try { return await einzeln(); } finally { weiter(schluessel); }
  }
  if (tor.wartend.length >= wartendMax)
    throw Object.assign(new Error("Stempel: Warteschlange am Tor voll"), { code: SPERRE_ZEITGRENZE });
  const zug = await new Promise((ok, nein) => {
    const eintrag = { auftrag, ok, nein, uhr: /** @type {any} */ (null) };
    /* Wie an der Raumsperre: Wer zu lange wartet, bekommt eine klare Absage — gespeichert ist dann nichts. */
    eintrag.uhr = setTimeout(() => {
      const i = tor.wartend.indexOf(eintrag);
      if (i < 0) return;
      tor.wartend.splice(i, 1);
      nein(Object.assign(new Error("Stempel: Wartezeit am Tor überschritten"), { code: SPERRE_ZEITGRENZE }));
    }, zeitgrenzeMs);
    tor.wartend.push(eintrag);
  });
  if (!zug.fuehren) return zug === EINZELN ? einzeln() : zug.wert;

  const los = zug.fuehren;
  /** @type {any} */
  let eigenes;
  try {
    /* Ein einzelner Wartender hat nichts zu bündeln: gewohnter Weg. */
    if (los.length === 1) return await einzeln();
    let ergebnisse;
    try { ergebnisse = await gemeinsam(los.map((e) => e.auftrag)); }
    catch (e) {
      for (const x of los.slice(1)) x.nein(e);
      throw e;
    }
    los.forEach((e, i) => {
      const r = ergebnisse[i];
      if (i === 0) eigenes = r;
      else if (r === EINZELN) e.ok(EINZELN);
      else if ("fehler" in r) e.nein(r.fehler);
      else e.ok({ wert: r.wert });
    });
  } finally { weiter(schluessel); }
  if (eigenes === EINZELN) return einzeln();
  if ("fehler" in eigenes) throw eigenes.fehler;
  return eigenes.wert;
}
