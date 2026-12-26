/* ==========================================================================
   HISTORISCHE DIENSTPLÄNE, ABLAGE (IMP-7; Betreiberentscheidung 13.12.2026, 1B)

   Getrennt vom Bestand: ein eigener Schlüssel je Raum und Betrieb, `planhistorie:<raum>:<mandantId>`. Nichts daraus steht im
   Betrieb, keine Rechnung liest ihn — damit ändert er weder Soll noch Ist, Konten, Urlaub oder Abschlüsse. Einträge werden
   nur angelegt (server/funktionen/planhistorie.mjs, aus einem geprüften Importvorgang), gelesen und gelöscht, nie geändert.

   Freigabe als Code-Konstante, nicht als Schalter (eine Umgebungsvariable bräuchte die Härtungsliste unter deploy/). Seit dem
   Betreiberauftrag vom 18.12.2026 EIN (Produktion hat nur Demobetriebe): Gespeichert wird weiterhin nur, wenn zusätzlich
   CENTRIC_IMPORT_AKTIV und CENTRIC_IMPORT_PLANMUSTER an sind (server/funktionen/planhistorie.mjs); Ansicht, Export, Auskunft
   und Löschen gibt es immer. Aus (Konstante false): nichts wird gespeichert und die Oberfläche zeigt nichts; Lesen, Auskunft
   und Löschen eines vorhandenen Bestands bleiben möglich.

   Aufbewahrung ab dem letzten Plantag: VORLÄUFIG, nur gekennzeichnet (Prüftermin), nichts wird deshalb gelöscht. Die Annahme
   sind 24 Monate; der Betrieb kann sie ändern (Betriebseinstellung aufbewahrung.planhistorieMonate, Verwaltung > Datenschutz).
   Gelöscht wird durch die Leitung, mit dem Raum (raumloeschung.mjs) und mit der Anonymisierung einer Person
   (planhistorieNachfuehren; beim Lesen zusätzlich ausgeblendet). Die Betriebssicherung der Anwendung enthält den Schlüssel
   nicht und eine Wiederherstellung daraus ändert ihn nicht; die Vollausgabe und die Serversicherung enthalten ihn.
   ========================================================================== */
import { anonymeKennungen } from "./plan-nachtrag-daten.mjs";
import { unterRaumsperre } from "./raumsperre.mjs";
import { fristen } from "./aufbewahrung.mjs";

export const PLANHISTORIE_FREIGEGEBEN = true;
export const PLANHISTORIE_AUFBEWAHRUNG = Object.freeze({ monate: 24, pruefstatus: "vorlaeufig", automatischeLoeschung: false });
/** Die Prüffrist dieses Betriebs in Monaten: seine Einstellung, sonst die vorläufige Annahme. */
export const planhistorieMonate = (/** @type {any} */ m) => fristen(m).planhistorieMonate ?? PLANHISTORIE_AUFBEWAHRUNG.monate;
/** Technische Grenzen je Betrieb (Ressourcen, keine Geschäftsregeln). */
export const PLANHISTORIE_GRENZEN = Object.freeze({ eintraege: 50, tage: 200000 });

export const planhistorieSchluessel = (raum, mandantId) => `planhistorie:${raum}:${mandantId}`;

const liste = (w) => (Array.isArray(w) ? w : []);
export const tageZahl = (eintraege) => liste(eintraege).reduce((a, e) => a + liste(e.personen).reduce((b, p) => b + liste(p.tage).length, 0), 0);

/** Prüftermin: letzter Plantag plus die vorläufige Frist (Monatsende wird nicht überlaufen). */
export function pruefTermin(bis, /** @type {number} */ monate = PLANHISTORIE_AUFBEWAHRUNG.monate) {
  const [j, m, t] = String(bis).split("-").map(Number);
  const letzter = new Date(Date.UTC(j, m - 1 + monate + 1, 0)).getUTCDate();
  return new Date(Date.UTC(j, m - 1 + monate, Math.min(t, letzter))).toISOString().slice(0, 10);
}

/** Ohne die Tage der Personen, für die `behalten` nicht gilt; leere Einträge entfallen. */
function nurPersonen(eintraege, behalten) {
  return liste(eintraege).map((e) => ({ ...e, personen: liste(e.personen).filter((p) => behalten(String(p.personId))) }))
    .filter((e) => e.personen.length);
}

/** Was angezeigt und ausgegeben wird: nur Personen, die es im Betrieb gibt und die nicht anonymisiert sind. */
export function planhistorieSicht(eintraege, personen) {
  const da = new Set(liste(personen).filter((p) => p && p.anonym !== true).map((p) => String(p.id)));
  return nurPersonen(eintraege, (id) => da.has(id));
}

/** Löschen: ein Eintrag (`id`), eine Person (`personId`, in allen Einträgen) oder eine Person in einem Eintrag. */
export function planhistorieOhne(eintraege, { id = null, personId = null }) {
  if (id === null && personId === null) return liste(eintraege);
  if (personId === null) return liste(eintraege).filter((e) => e.id !== id);
  return liste(eintraege).map((e) => (id === null || e.id === id ? { ...e, personen: liste(e.personen).filter((p) => String(p.personId) !== String(personId)) } : e))
    .filter((e) => e.personen.length);
}

/** Art. 15: die eigenen Tage je Eintrag. */
export function planhistorieFuerPerson(eintraege, personId, /** @type {number} */ monate = PLANHISTORIE_AUFBEWAHRUNG.monate) {
  return nurPersonen(eintraege, (id) => id === String(personId)).map((e) => {
    const namen = new Map(liste(e.dienste));
    return { von: e.von, bis: e.bis, importiertAm: e.angelegtAm, pruefterminAufbewahrung: pruefTermin(e.bis, monate),
      tage: e.personen.flatMap((p) => p.tage).map(([datum, dienst]) => ({ datum, dienst, ...(namen.has(dienst) ? { dienstName: namen.get(dienst) } : {}) })) };
  });
}

/** Ein unlesbarer Stand wirft (nie still als leer behandeln und überschreiben). @returns {Promise<any[]>} */
export async function planhistorieLesen(store, raum, mandantId) {
  const o = await store.get(planhistorieSchluessel(raum, mandantId), { type: "json" });
  if (o === null || o === undefined) return [];
  if (!Array.isArray(o.eintraege)) throw Object.assign(new Error("Planhistorie: Ablage unlesbar"), { code: "BESTAND_UNLESBAR" });
  return o.eintraege;
}

/** Lesen, ändern, schreiben unter der Raumsperre. `aendern` gibt die neue Liste oder null (nichts schreiben). */
export function planhistorieAendern(store, raum, mandantId, aendern) {
  return unterRaumsperre(raum, async () => {
    const vorher = await planhistorieLesen(store, raum, mandantId);
    const neu = aendern(vorher);
    if (neu === null) return false;
    const schluessel = planhistorieSchluessel(raum, mandantId);
    if (neu.length) await store.setJSON(schluessel, { v: 1, mandantId, eintraege: neu });
    else await store.delete(schluessel);
    return true;
  });
}

/** Nach einer Anonymisierung (Speichern, Datenschutzlauf, Löschbuch): deren Tage physisch entfernen. */
export function planhistorieNachfuehren(store, raum, m) {
  const anonym = anonymeKennungen(m.personen);
  if (!anonym.size) return Promise.resolve(false);
  return planhistorieAendern(store, raum, m.id, (vorher) => {
    if (!vorher.some((e) => liste(e.personen).some((p) => anonym.has(String(p.personId))))) return null;
    return nurPersonen(vorher, (id) => !anonym.has(id));
  });
}
