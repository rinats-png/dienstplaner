/* ==========================================================================
   PERSONENVERKNÜPFUNG ÜBER DIE PERSONALNUMMER — serverseitig festgehalten
   (Entscheidung 12.12.2026 19:00 Nr. 6, Nachtrag Variante A: „Entfernen oder Ändern einer Personalnummer hebt weder eine
   bestehende Identitätszuordnung noch die Zustimmungspflicht automatisch auf.“)

   Zwei Einträge eines Betriebs mit derselben Personalnummer gelten für die zweite Leitungsfreigabe (einladungen.mjs) als
   dieselbe Person. Diese Verknüpfung wird hier festgehalten, sobald der Server sie sieht, und nie wieder gelöst:
     - bei JEDEM Schreiben des Bestands (bestand.mjs, bestandSchreiben — PUT, Import, Rücksicherung, alle Serverwege), und
       zwar aus dem gespeicherten Stand VOR dem Schreiben und aus dem neuen; wer die Nummer entfernt oder ändert, hat die
       alte Verknüpfung damit schon hinterlassen;
     - bei jeder Prüfung der zweiten Leitung aus dem aktuellen Stand (für Räume, die seit der Auslieferung nicht
       geschrieben wurden).
   Grenze: Was vor der Auslieferung schon entfernt war, ist nirgends mehr zu sehen und wird nicht erfunden.
   Abgelegt nur Kennungspaare (keine Nummern, keine Namen), Schlüssel an Raum und Betrieb gebunden; nicht im Bestand, also
   nicht über einen Rumpf, eine Kopie oder eine Rücksicherung des Bestands zu löschen. Wirft bei Lesefehler.
   ========================================================================== */

import { createHash } from "node:crypto";
import { unterRaumsperre } from "./raumsperre.mjs";

const PRAEFIX = "personenverknuepfung:";
const schluessel = (raum, mandantId) => PRAEFIX + createHash("sha256")
  .update(JSON.stringify(["verknuepfung", String(raum), String(mandantId)])).digest("hex");
/* Offensichtliche Platzhalter (leer, nur Nullen, Striche, Leerraum) verknüpfen nichts: Sie bezeichnen keine Person, sondern
   „keine Nummer“ — mehrere Einträge damit wären sonst auf Dauer eine Person (Aussperrung der zweiten Leitung). */
const PLATZHALTER = /^[\s0\-\u2010-\u2015_]*$/u;
/** Wirksame Personalnummer oder "" (Platzhalter). */
export const personalnummerWirksam = (p) => {
  const n = String(p?.personalnummer ?? "").trim();
  return PLATZHALTER.test(n) ? "" : n;
};
const nummer = personalnummerWirksam;

/** Kanten (sortierte Kennungspaare „a\u0000b“) aus gleicher Personalnummer, je Betrieb. */
function kantenAus(bestand) {
  const aus = new Map();
  for (const m of bestand && Array.isArray(bestand.mandanten) ? bestand.mandanten : []) {
    if (!m || typeof m !== "object" || typeof m.id !== "string") continue;
    const je = new Map();
    for (const p of Array.isArray(m.personen) ? m.personen : []) {
      if (!p || p.id === null || p.id === undefined || !nummer(p)) continue;
      if (!je.has(nummer(p))) je.set(nummer(p), new Set());
      je.get(nummer(p)).add(String(p.id));
    }
    for (const ids of je.values()) {
      const l = [...ids].sort();
      for (let i = 1; i < l.length; i += 1) {
        if (!aus.has(m.id)) aus.set(m.id, new Set());
        aus.get(m.id).add(`${l[0]}\u0000${l[i]}`);
      }
    }
  }
  return aus;
}

/** Hält die Verknüpfungen aller übergebenen Bestände fest (nur Zuwachs). */
export async function verknuepfungenMerken(store, raum, ...bestaende) {
  const neu = new Map();
  for (const b of bestaende) {
    for (const [mid, k] of kantenAus(b)) {
      if (!neu.has(mid)) neu.set(mid, new Set());
      for (const x of k) neu.get(mid).add(x);
    }
  }
  if (!neu.size) return;
  await unterRaumsperre(`@verknuepfung:${raum}`, async () => {
    for (const [mid, k] of neu) {
      const s = schluessel(raum, mid);
      const alt = await store.get(s, { type: "json" });
      const vorher = new Set(alt && Array.isArray(alt.kanten) ? alt.kanten : []);
      const zusammen = new Set([...vorher, ...k]);
      if (zusammen.size !== vorher.size) await store.setJSON(s, { v: 1, raum, mandantId: mid, kanten: [...zusammen].sort() });
    }
  });
}

/** Alle Kennungen, die mit einer der übergebenen festgehalten verknüpft sind (einschließlich dieser). */
export async function verknuepfte(store, raum, mandantId, ids) {
  const v = await store.get(schluessel(raum, mandantId), { type: "json" });
  const kanten = v && v.raum === raum && v.mandantId === mandantId && Array.isArray(v.kanten) ? v.kanten : [];
  const aus = new Set([...ids].map(String));
  for (let neu = true; neu;) {
    neu = false;
    for (const k of kanten) {
      const [a, b] = String(k).split("\u0000");
      if (aus.has(a) !== aus.has(b)) { aus.add(a); aus.add(b); neu = true; }
    }
  }
  return aus;
}

/** Mit `person` verknüpfte Kennungen im Betrieb `m`: festgehalten oder heute gleiche (wirksame) Nummer, einschließlich `person`. */
export async function verknuepfteImBetrieb(store, raum, m, person) {
  const p = (Array.isArray(m?.personen) ? m.personen : []).find((x) => x && String(x.id) === String(person));
  const n = nummer(p);
  return verknuepfte(store, raum, m.id, [String(person), ...(n
    ? m.personen.filter((x) => x && nummer(x) === n).map((x) => String(x.id)) : [])]);
}
