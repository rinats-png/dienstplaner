/* ==========================================================================
   FRÜHER VERWENDETE PERSONENKENNUNGEN (Stabilisierung S1)

   Eine Person, die der gespeicherte Stand nicht kennt, ist nur dann eine Rückkehr, wenn ihre Kennung schon einmal
   vergeben war — sonst hat sie keine Zugänge, die enden müssten. Dieses Verzeichnis je Raum beantwortet das, ohne beim
   Anlegen einer Person Zugänge (auch fremder Räume) zu lesen. Zwei Quellen:
     - jede Kennung, die ein Schreibvorgang aus der Personalliste entfernt (bestand.mjs);
     - jede Kennung, an der ein Zugangscode, eine Konto-Mitgliedschaft oder eine Einladung hängt (Erfassen beim
       Serverstart, sonst beim ersten Bedarf) — das deckt den Altbestand, also früher entfernte Personen.
   Gelöscht wird es mit dem Raum (raumloeschung.mjs). Es enthält nur Kennungen.
   ========================================================================== */
import { unterRaumsperre } from "./raumsperre.mjs";

const schluessel = (raum) => `fruehere-kennungen:${encodeURIComponent(raum)}:liste`;
const MARKE = "fruehere-kennungen-erfasst";
const eintrag = (mandantId, personId) => `${mandantId || ""}\u0000${personId}`;

/** @param {any} store @param {string} raum @param {{mandantId?: string, personId: string}[]} personen */
export async function kennungenMerken(store, raum, personen) {
  await unterRaumsperre(`@kennungen:${raum}`, async () => {
    const alt = await store.get(schluessel(raum), { type: "json" });
    const vorher = new Set(alt && Array.isArray(alt.kennungen) ? alt.kennungen : []);
    const zusammen = new Set([...vorher, ...personen.map((x) => eintrag(x.mandantId, x.personId))]);
    if (zusammen.size !== vorher.size) await store.setJSON(schluessel(raum), { v: 1, kennungen: [...zusammen].sort() });
  });
}

/**
 * Alle Kennungen aufnehmen, an denen ein Zugang hängt (nur Zuwachs). Ein einzelner unlesbarer Eintrag wird übergangen
 * und gezählt, damit er nicht alle Räume aufhält; lässt sich eine Ablage gar nicht auflisten, scheitert der Lauf.
 * @param {any} store @returns {Promise<{raeume: number, unlesbar: number}>}
 */
export async function fruehereKennungenErfassen(store) {
  /** @type {Map<string, {mandantId?: string, personId: string}[]>} */ const jeRaum = new Map();
  let unlesbar = 0;
  const aufnehmen = (raum, x) => {
    if (typeof raum !== "string" || !raum || !x || x.person === null || x.person === undefined || x.person === "") return;
    const liste = jeRaum.get(raum) || [];
    liste.push({ mandantId: x.mandantId, personId: String(x.person) });
    jeRaum.set(raum, liste);
  };
  const lesen = async (key) => {
    try { return await store.get(key, { type: "json" }); } catch { unlesbar += 1; return null; }
  };
  for (const k of Object.values((await lesen("konten")) || {})) if (k && k.rolle !== "betreiber") aufnehmen(k.bestand, k);
  for (const praefix of ["konto:", "mitglied:", "einladung:"]) {
    const { blobs } = await store.list({ prefix: praefix });
    for (const b of blobs) {
      const x = await lesen(b.key);
      if (x && x.rolle !== "betreiber") aufnehmen(praefix === "konto:" ? x.bestand : x.raum, x);
    }
  }
  for (const [raum, personen] of jeRaum) await kennungenMerken(store, raum, personen);
  if (!(await store.get(MARKE, { type: "json" }))) await store.setJSON(MARKE, { v: 1 });
  return { raeume: jeRaum.size, unlesbar };
}

/**
 * Welche dieser Kennungen waren schon einmal vergeben? Ein Lesefehler wird weitergereicht.
 * @template {{mandantId: string, personId: string}} P
 * @param {any} store @param {string} raum @param {P[]} personen @returns {Promise<P[]>}
 */
export async function frueherVerwendet(store, raum, personen) {
  if (!(await store.get(MARKE, { type: "json" }))) await fruehereKennungenErfassen(store);
  const v = await store.get(schluessel(raum), { type: "json" });
  const da = new Set(v && Array.isArray(v.kennungen) ? v.kennungen : []);
  /* Zugänge ohne Betriebskennung (Altcodes) gelten für jeden Betrieb des Raums. */
  return personen.filter((x) => da.has(eintrag(x.mandantId, x.personId)) || da.has(eintrag("", x.personId)));
}
