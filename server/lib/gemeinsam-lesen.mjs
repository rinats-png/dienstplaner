/* ==========================================================================
   EIN LESEVORGANG FÜR VIELE (je Prozess)

   Stempeln viele Menschen eines Betriebs im selben Augenblick, prüfte bisher
   jede Anfrage ihre Sitzung mit einem eigenen Lesen desselben Kerns. Jede
   belegte dafür einen Platz in der Lesegrenze (lib/lesegrenze.mjs); deren
   Reihe je Betrieb ist begrenzt, und ein Teil der Stempel wurde abgewiesen,
   obwohl alle dasselbe lesen wollten.

   Hier teilen sich gleichzeitige Anfragen einen Lesevorgang. Es gilt:
   - Jede Anfrage bekommt nur, was NACH ihrem Eintreffen gelesen wurde. Wer
     dazukommt, während schon gelesen wird, wartet auf den NÄCHSTEN Durchgang
     — nie auf den laufenden. Eine Sperre oder ein Rollenwechsel vor dem
     Eintreffen ist damit immer sichtbar.
   - Nichts wird aufgehoben: Nach dem Durchgang ist das Gelesene vergessen.
   - Das Ergebnis ist tief eingefroren; wer es verändern wollte, scheitert laut.
   - Gelesen wird im Ablauf einer wartenden Anfrage, nie in dem der vorigen.
   - Jede Anfrage hat ihre EIGENE Frist ab ihrem Eintreffen (beide Wartezeiten
     zusammen). Ist sie um, geht nur sie; die anderen warten weiter.
   - Ein Fehler des Lesens trifft alle desselben Durchgangs. Er darf deshalb
     nicht an der einzelnen Anfrage hängen: Der Aufrufer liest unter einer
     Kennung, die keiner Sitzung gehört (daten.mjs).
   - Die Zahl der Wartenden je Schlüssel ist begrenzt; darüber hinaus gilt die
     Absage der Lesegrenze (503, nichts gelesen, nichts gespeichert).
   - Ein Anteil (Konto) hält davon höchstens JE_ANTEIL: Eines allein füllt die
     Reihe nicht, die allen anderen des Raums gehört.
   ========================================================================== */
import { AsyncResource } from "node:async_hooks";
import { LESEN_BELEGT } from "./lesegrenze.mjs";

export const WARTEND_JE_SCHLUESSEL = 300;
/** Zugleich offene Anfragen eines Anteils, laufend und wartend — wie die wartenden je Sitzung der Lesegrenze. */
export const JE_ANTEIL = 24;
/** Längste Wartezeit einer Anfrage (ms) — unter der Zeitgrenze, nach der die Oberfläche einen Stempel abbricht (20 s). */
export const FRIST_MS = 18_000;

/** @typedef {{ ok: (w: any) => void, nein: (e: any) => void, lesen: () => Promise<any> }} Wartender */
/** schluessel → { naechste: Set<Wartender> } — vorhanden, solange ein Durchgang läuft. */
const laufend = new Map();
/** anteil → zugleich offene Anfragen */
const jeAnteil = new Map();
const anteilZaehlen = (anteil, n) => {
  const jetzt = (jeAnteil.get(anteil) || 0) + n;
  if (jetzt > 0) jeAnteil.set(anteil, jetzt); else jeAnteil.delete(anteil);
};

/** Tief einfrieren (gelesenes JSON: keine Zyklen). */
function einfrieren(x) {
  if (!x || typeof x !== "object" || Object.isFrozen(x)) return x;
  Object.freeze(x);
  for (const k of Object.keys(x)) einfrieren(x[k]);
  return x;
}

const belegt = () => Object.assign(new Error("Lesezugriffe ausgelastet"), { code: LESEN_BELEGT, wartet: 3 });

/** Ein Durchgang: lesen und an alle verteilen, die VOR seinem Beginn da waren. Danach der nächste. */
async function durchgang(schluessel, gruppe) {
  try {
    /* Gelesen wird im Ablauf der ersten, die noch wartet. */
    const erste = gruppe.values().next().value;
    if (!erste) return;
    const wert = einfrieren(await erste.lesen());
    for (const x of gruppe) x.ok(wert);
  } catch (e) {
    for (const x of gruppe) x.nein(e);
  } finally {
    const tor = laufend.get(schluessel);
    const naechste = tor.naechste;
    if (naechste.size) { tor.naechste = new Set(); void durchgang(schluessel, naechste); }
    else laufend.delete(schluessel);
  }
}

/**
 * @template T
 * @param {string} schluessel  wer dasselbe lesen will, nennt denselben Schlüssel
 * @param {() => Promise<T>} lesen
 * @param {{ fristMs?: number, anteil?: string }} [o]  `anteil`: wessen Anfrage das ist
 * @returns {Promise<T>}
 */
export function gemeinsamLesen(schluessel, lesen, { fristMs = FRIST_MS, anteil = "" } = {}) {
  let tor = laufend.get(schluessel);
  if (anteil && (jeAnteil.get(anteil) || 0) >= JE_ANTEIL) return Promise.reject(belegt());
  if (tor && tor.naechste.size >= WARTEND_JE_SCHLUESSEL) return Promise.reject(belegt());
  if (anteil) anteilZaehlen(anteil, 1);
  const warten = new Promise((erfuellt, verworfen) => {
    /** @type {Set<Wartender> | null} */
    let gruppe = null;
    const wartender = {
      lesen: AsyncResource.bind(lesen),
      ok: (w) => { clearTimeout(uhr); erfuellt(w); },
      nein: (e) => { clearTimeout(uhr); verworfen(e); },
    };
    const uhr = setTimeout(() => { gruppe?.delete(wartender); verworfen(belegt()); }, fristMs);
    uhr.unref?.();
    if (tor) {
      gruppe = tor.naechste;
      gruppe.add(wartender);
    } else {
      gruppe = new Set([wartender]);
      laufend.set(schluessel, { naechste: new Set() });
      void durchgang(schluessel, gruppe);
    }
  });
  return anteil ? warten.finally(() => anteilZaehlen(anteil, -1)) : warten;
}
