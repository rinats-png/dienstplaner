/* ==========================================================================
   F36 (W188, Betreiberentscheidung 2026-12-05 11:00; Befund B-W177-1): Plandaten jenseits der Plandatenfrist kommen nicht
   wieder in die Ablage — weder aus einer alten Kopie noch über einen gewöhnlichen Schreibweg.

   Aufgerufen für JEDEN Schreibweg in bestand.mjs (bestandSchreiben: Voll-PUT, Teilweg, Import, Stapel, Gestalt, Serverwege),
   außer dem Wiederherstellen (neue Epoche) — das ist der dokumentierte Datenrettungsweg; was er zurückbringt, räumt das
   Nachspielen des Löschbuchs wieder ab (loeschbuch.mjs, bestandBereinigen).

   Regel je Betrieb, der schon gespeichert ist (Frist aus dem GESPEICHERTEN Betrieb, dieselbe Rechnung wie der Löschlauf,
   stempelintegritaet.mjs loeschStichtag; ungültige Fristangabe: kein Stichtag, nichts verworfen):
   - Ein Eintrag vor dem Stichtag, der gespeichert NICHT (mehr) vorhanden ist, wird nicht übernommen (gezählt in
     `verworfen`). Wirksam Gelöschtes kommt so nicht zurück, Neues jenseits der Frist entsteht nicht.
   - Ein gespeicherter Eintrag vor dem Stichtag (der Löschlauf lief noch nicht, oder eine Aufbewahrungssperre hält ihn)
     bleibt, wie die Übermittlung ihn bringt — gelöscht, unverändert oder geändert. Nichts Gespeichertes geht verloren.
   Felder: Einteilungen und Entwurfszellen je Person und Tag (Monatsscherben), Tageszuordnung zum Einsatzbereich und
   Anheftungen (Kern), Monatsfelder des Entwurfsmodells (ganzer Monat vor dem Stichtag), Änderungsverlauf (`datum`).
   Ist-Zeiten und Stempel haben ihren eigenen Schutz (stempelSichern, B1). Ein neu angelegter Betrieb hat keinen
   gespeicherten Stand und bleibt unberührt.
   ========================================================================== */
import { loeschStichtag } from "./stempelintegritaet.mjs";
import { scherbenSchluessel, monatVon } from "./scherben.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { TAKT, haeppchenUhr } from "./nachgeben.mjs";

/** Tagesfelder in Monatsscherben. */
export const FRIST_SCHERBENFELDER = Object.freeze(["abweichungen", "entwurfAbweichungen"]);
/** Tagesfelder im Kern. */
export const FRIST_KERNFELDER = Object.freeze(["einsatzbereiche", "angeheftet", "einsatzortAm"]);
/** Monatsfelder (Schlüssel JJJJ-MM) im Kern. */
export const FRIST_MONATSFELDER = Object.freeze(["veroeffentlichung", "entwuerfe"]);

const MASKE = TAKT - 1;
const objekt = (/** @type {any} */ x) => !!x && typeof x === "object" && !Array.isArray(x);
const tagVon = (/** @type {string} */ k) => { const m = monatVon(k); return m ? String(k).slice(String(k).indexOf("|") + 1, String(k).indexOf("|") + 11) : null; };
const monatsEnde = (/** @type {string} */ k) => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(k))) return null;
  const [j, mo] = String(k).split("-").map(Number);
  return new Date(Date.UTC(j, mo, 0)).toISOString().slice(0, 10);
};

/**
 * In Häppchen (W131, haeppchenUhr alle TAKT Schlüssel). Liest Monatsscherben nur für Monate mit Kandidaten.
 * @param {(schluessel: string) => Promise<any>} scherbeLesen gespeicherte Scherbe ({ felder }) oder null
 * @param {string} raum @param {any} altKern gespeicherter Kern @param {any} neu zu schreibender Bestand
 * @param {string} [heute] Berliner Tag (Vorgabe: jetzt)
 * @returns {Promise<{ bestand: any, verworfen: number }>}
 */
/** Schlüsselgeordnete Darstellung (Objekte rekursiv nach Schlüsseln sortiert, Arrays in ihrer Reihenfolge). @param {any} v @returns {string} */
const geordnet = (v) => {
  if (Array.isArray(v)) return `[${v.map(geordnet).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${geordnet(v[k])}`).join(",")}}`;
  return JSON.stringify(v) ?? "null";
};
/** Kennung eines Eintrags im Änderungsverlauf: `id`, sonst der schlüsselgeordnete Inhalt. @param {any} x */
const verlaufKennung = (x) => (typeof x.id === "string" && x.id ? `id:${x.id}` : `inhalt:${geordnet(x)}`);

export async function plandatenFristSichern(scherbeLesen, raum, altKern, neu, heute = betriebstag()) {
  if (!neu || !Array.isArray(neu.mandanten) || !altKern || !Array.isArray(altKern.mandanten)) return { bestand: neu, verworfen: 0 };
  const alt = new Map(altKern.mandanten.filter((m) => objekt(m) && m.id !== undefined).map((m) => [String(m.id), m]));
  let verworfen = 0, z = 0;
  const weiter = haeppchenUhr();
  const mandanten = [];
  for (const m of neu.mandanten) {
    const a = objekt(m) ? alt.get(String(m.id)) : undefined;
    const stich = a ? loeschStichtag(a, heute) : null;
    if (!a || !stich) { mandanten.push(m); continue; }
    /** @type {any} */ let aus = m;
    const setze = (/** @type {string} */ feld, /** @type {any} */ wert) => { if (aus === m) aus = { ...m }; aus[feld] = wert; };
    /* Monatsscherben: Kandidaten je Monat sammeln, je Monat einmal lesen. */
    for (const feld of FRIST_SCHERBENFELDER) {
      const w = m[feld];
      if (!objekt(w)) continue;
      /** @type {Map<string, string[]>} */ const jeMonat = new Map();
      for (const k of Object.keys(w)) {
        if ((++z & MASKE) === 0) await weiter();
        const t = tagVon(k);
        if (t && t < stich) {
          const mon = t.slice(0, 7);
          let liste = jeMonat.get(mon);
          if (!liste) { liste = []; jeMonat.set(mon, liste); }
          liste.push(k);
        }
      }
      if (!jeMonat.size) continue;
      let neuW = null;
      for (const [mon, ks] of jeMonat) {
        const s = await scherbeLesen(scherbenSchluessel(raum, m.id, mon));
        const gespeichert = objekt(s) && objekt(s.felder) && objekt(s.felder[feld]) ? s.felder[feld] : {};
        for (const k of ks) {
          if (!Object.prototype.hasOwnProperty.call(gespeichert, k)) {
            if (!neuW) neuW = { ...w };
            delete neuW[k];
            verworfen++;
          }
        }
      }
      if (neuW) setze(feld, neuW);
    }
    /* Kern: Tagesfelder. */
    for (const feld of FRIST_KERNFELDER) {
      const w = m[feld];
      if (!objekt(w)) continue;
      const g = objekt(a[feld]) ? a[feld] : {};
      let neuW = null;
      for (const k of Object.keys(w)) {
        if ((++z & MASKE) === 0) await weiter();
        const t = tagVon(k);
        if (!t || t >= stich || Object.prototype.hasOwnProperty.call(g, k)) continue;
        if (!neuW) neuW = { ...w };
        delete neuW[k]; verworfen++;
      }
      if (neuW) setze(feld, neuW);
    }
    /* Kern: Monatsfelder — nur ein ganzer Monat vor dem Stichtag (wie der Löschlauf). */
    for (const feld of FRIST_MONATSFELDER) {
      const w = m[feld];
      if (!objekt(w)) continue;
      const g = objekt(a[feld]) ? a[feld] : {};
      let neuW = null;
      for (const k of Object.keys(w)) {
        const e = monatsEnde(k);
        if (!e || e >= stich || Object.prototype.hasOwnProperty.call(g, k)) continue;
        if (!neuW) neuW = { ...w };
        delete neuW[k]; verworfen++;
      }
      if (neuW) setze(feld, neuW);
    }
    /* Änderungsverlauf: Einträge mit `datum` vor dem Stichtag nur, wenn gespeichert — erkannt an der Kennung (`id`, dann auch mit
       geändertem Inhalt), ohne Kennung am schlüsselgeordneten Inhalt (X3: nicht über JSON.stringify, dessen Reihenfolge schwankt). */
    if (Array.isArray(m.aenderungen)) {
      const vorStich = (/** @type {any} */ x) => !!x && typeof x === "object" && typeof x.datum === "string" && x.datum.slice(0, 10) < stich;
      const kandidaten = m.aenderungen.filter(vorStich);
      if (kandidaten.length) {
        const gespeichert = new Set((Array.isArray(a.aenderungen) ? a.aenderungen : []).filter(vorStich).map(verlaufKennung));
        const liste = m.aenderungen.filter((x) => !vorStich(x) || gespeichert.has(verlaufKennung(x)));
        if (liste.length !== m.aenderungen.length) { verworfen += m.aenderungen.length - liste.length; setze("aenderungen", liste); }
      }
    }
    mandanten.push(aus);
  }
  return verworfen ? { bestand: { ...neu, mandanten }, verworfen } : { bestand: neu, verworfen: 0 };
}

/**
 * X2 (Opus-Prüfung W188): Zähler eines Import-Ergebnisses um die Anzahl ergänzen, die bestandSchreiben wegen der
 * Plandatenfrist nicht übernommen hat (`erg.planVerworfen`). Ohne Verworfenes derselbe Zähler.
 * @template {Record<string, any>} Z
 * @param {Z} zaehler @param {{ planVerworfen?: number } | null | undefined} erg
 * @returns {Z | (Z & { planFristNichtUebernommen: number })}
 */
export function planFristZaehler(zaehler, erg) {
  const n = erg && typeof erg.planVerworfen === "number" && erg.planVerworfen > 0 ? erg.planVerworfen : 0;
  return n ? { ...zaehler, planFristNichtUebernommen: n } : zaehler;
}
