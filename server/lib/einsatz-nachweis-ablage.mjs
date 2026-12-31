/* ==========================================================================
   EINSATZNACHWEIS, ABLAGE — die Wege, die neben dem Bestand mitgehen müssen (Aufbewahrung, Anonymisierung, Löschbuch,
   Auskunft, Betriebssicherung, Wiederherstellung). Die Regeln stehen rein in einsatz-nachweis.mjs; hier nur Lesen und
   Schreiben des Schlüssels je Raum und Betrieb, immer unter der Raumsperre.
   ========================================================================== */
import { nachweisSchluessel, nachweiseRaeumen, nachweiseErgaenzen } from "./einsatz-nachweis.mjs";
import { stichtage, aufbewahrungFehler, raeumen } from "./aufbewahrung.mjs";
import { LOESCHREGELN, gesperrteArten } from "./loeschregeln.mjs";
import { REGELREGISTER_WIRKSAM, wirksameRegeln } from "./regelregister.mjs";
import { anonymeKennungen } from "./plan-nachtrag-daten.mjs";
import { unterRaumsperre } from "./raumsperre.mjs";

/** @param {any} store @param {string} raum @param {string} mandantId @returns {Promise<any[]>} */
export async function nachweiseLesen(store, raum, mandantId) {
  const o = await store.get(nachweisSchluessel(raum, mandantId), { type: "json" });
  return o && Array.isArray(o.eintraege) ? o.eintraege : [];
}

/**
 * Wie nachweiseLesen, aber für Ausgaben (Vollausgabe, Auskunft, Betriebssicherung): Ist die Ablage da und hat nicht die
 * erwartete Form, wird NICHT mit `[]` weitergemacht — sonst fehlten die Nachweise still in der Datei. Der Fehler trägt
 * BESTAND_UNLESBAR (→ 503, nichts ausgegeben). Fehlt die Ablage ganz, gibt es keine Nachweise.
 * @param {any} store @param {string} raum @param {string} mandantId @returns {Promise<any[]>}
 */
export async function nachweiseLesenStreng(store, raum, mandantId) {
  const o = await store.get(nachweisSchluessel(raum, mandantId), { type: "json" });
  if (o === null || o === undefined) return [];
  if (!Array.isArray(o.eintraege)) throw Object.assign(new Error("Einsatznachweise: Ablage unlesbar"), { code: "BESTAND_UNLESBAR" });
  return o.eintraege;
}

async function ablegen(store, raum, mandantId, eintraege) {
  const schluessel = nachweisSchluessel(raum, mandantId);
  if (eintraege.length) await store.setJSON(schluessel, { v: 1, mandantId, eintraege });
  else await store.delete(schluessel);
}

/* Stichtag der Plandaten am Tag `heute`; null ohne Fristlauf und bei ungültigen Fristen (nie mit Ersatzwert löschen). */
const planStichtag = (m, heute) => (heute && !aufbewahrungFehler(m.aufbewahrung) ? stichtage(m, heute).plan : null);

/**
 * Nach Anonymisierung oder Löschlauf nachziehen. `fristTag`: Tag des Löschlaufs, sonst null (nur Anonymisierung).
 * `zaehlen`: Vorschau, nichts ändern. `sichern`: bekommt den Stand VOR dem Löschen; wirft es, wird nichts gelöscht.
 * @param {any} store @param {string} raum @param {any} m Betrieb
 * @param {{fristTag?: string|null, zaehlen?: boolean, sichern?: (liste: any[]) => Promise<any>}} [o]
 */
export function nachweiseNachfuehren(store, raum, m, { fristTag = null, zaehlen = false, sichern = undefined } = {}) {
  return unterRaumsperre(raum, async () => {
    const liste = await nachweiseLesen(store, raum, m.id);
    if (!liste.length) return { entfernt: 0, geleert: 0 };
    const r = nachweiseRaeumen(liste, { stichtag: planStichtag(m, fristTag), anonym: anonymeKennungen(m.personen) });
    if (!zaehlen && (r.entfernt || r.geleert)) {
      if (sichern) await sichern(liste);
      await ablegen(store, raum, m.id, r.liste);
    }
    return { entfernt: r.entfernt, geleert: r.geleert };
  });
}

/**
 * Vorschau der Leitung: was ein Löschlauf von `heute` an den Nachweisen entfernte und leerte — gezählt am Stand NACH
 * `raeumen`, also wie die Ausführung samt dabei Anonymisierten. Ändert nichts.
 * @param {any} store @param {string} raum @param {any} m Betrieb @param {string} heute
 * @param {{ register?: any, anker?: any }} [o]
 */
export async function nachweiseFaellig(store, raum, m, heute, { register = null, anker = null } = {}) {
  if (aufbewahrungFehler(m.aufbewahrung)) return { entfernt: 0, geleert: 0 };
  const aktiveRegeln = wirksameRegeln(LOESCHREGELN, register, heute, { wirksam: REGELREGISTER_WIRKSAM, anker });
  return nachweiseNachfuehren(store, raum, raeumen(m, heute).mandant,
    { fristTag: gesperrteArten(aktiveRegeln, heute).has("plan") ? null : heute, zaehlen: true });
}

/**
 * Wiederherstellung aus einer Betriebssicherung. `jetzt`/`neu`: derselbe Betrieb vor und nach dem Zurückspielen —
 * anonymisiert gilt, was in einem der beiden anonymisiert ist.
 * @param {any} store @param {string} raum @param {{jetzt: any, neu: any, gesichert: any, fristTag: string|null}} o
 */
export function nachweiseWiederherstellen(store, raum, { jetzt, neu, gesichert, fristTag }) {
  return unterRaumsperre(raum, async () => {
    if (!Array.isArray(gesichert) || !gesichert.length) return 0;
    const r = nachweiseErgaenzen(await nachweiseLesen(store, raum, neu.id), gesichert, {
      stichtag: planStichtag(neu, fristTag),
      anonym: new Set([...anonymeKennungen(jetzt && jetzt.personen), ...anonymeKennungen(neu.personen)]),
      personen: new Set((neu.personen || []).map((p) => String(p && p.id))),
    });
    if (r.ergaenzt) await ablegen(store, raum, neu.id, r.liste);
    return r.ergaenzt;
  });
}
