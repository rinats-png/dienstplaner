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

/* Beschädigt ist, was sich lesen lässt, aber nicht zu verstehen ist. Ein Lesefehler der Platte (mit Fehlercode) ist
   kein Schaden: Er wird weitergereicht. */
const beschaedigt = (e) => !(e && /** @type {any} */ (e).code);

/** Die Marke „alles erfasst“. Eine beschädigte zählt als fehlend. */
async function markeDa(store) {
  try { return !!(await store.get(MARKE, { type: "json" })); }
  catch (e) { if (beschaedigt(e)) return false; throw e; }
}

/**
 * Das Verzeichnis eines Raums, nur innerhalb seiner Sperre aufrufen. Ein beschädigtes wird verworfen und mit ihm die
 * Marke: Es entsteht aus den vorhandenen Zugängen neu, statt den Raum dauerhaft aufzuhalten.
 */
async function verzeichnis(store, raum) {
  let v = null, kaputt = false;
  try { v = await store.get(schluessel(raum), { type: "json" }); }
  catch (e) { if (!beschaedigt(e)) throw e; kaputt = true; }
  if (v && !Array.isArray(v.kennungen)) kaputt = true;
  if (!kaputt) return new Set(v ? v.kennungen : []);
  await store.delete(MARKE);
  await store.delete(schluessel(raum));
  return new Set();
}
const gesperrt = (raum, arbeit) => unterRaumsperre(`@kennungen:${raum}`, arbeit);

/** @param {any} store @param {string} raum @param {{mandantId?: string, personId: string}[]} personen */
export async function kennungenMerken(store, raum, personen) {
  await gesperrt(raum, async () => {
    const vorher = await verzeichnis(store, raum);
    const zusammen = new Set([...vorher, ...personen.map((x) => eintrag(x.mandantId, x.personId))]);
    if (zusammen.size !== vorher.size) await store.setJSON(schluessel(raum), { v: 1, kennungen: [...zusammen].sort() });
  });
}

/**
 * Alle Kennungen aufnehmen, an denen ein Zugang hängt (nur Zuwachs). Ein unlesbarer Eintrag wird übergangen und
 * gezählt, damit er nicht die übrigen Räume aufhält; dann gilt die Erfassung als unvollständig und die Marke fehlt.
 * Lässt sich eine Ablage gar nicht auflisten, scheitert der Lauf.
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
  for (const [raum, personen] of jeRaum) {
    try { await kennungenMerken(store, raum, personen); } catch { unlesbar += 1; }
  }
  if (unlesbar) await store.delete(MARKE);
  else if (!(await markeDa(store))) await store.setJSON(MARKE, { v: 1 });
  return { raeume: jeRaum.size, unlesbar };
}

/**
 * Welche dieser Kennungen waren schon einmal vergeben? Ist die Erfassung unvollständig, im Zweifel alle: Sie laufen dann
 * wie Rückkehrer durch die Beendigung, die jeden Zugang streng liest. Ein Lesefehler wird weitergereicht.
 * @template {{mandantId: string, personId: string}} P
 * @param {any} store @param {string} raum @param {P[]} personen @returns {Promise<P[]>}
 */
export async function frueherVerwendet(store, raum, personen) {
  /* Zuerst lesen: Ein beschädigtes Verzeichnis nimmt dabei die Marke mit. */
  await gesperrt(raum, () => verzeichnis(store, raum));
  if (!(await markeDa(store)) && (await fruehereKennungenErfassen(store)).unlesbar) return personen;
  const da = await gesperrt(raum, () => verzeichnis(store, raum));
  /* Zugänge ohne Betriebskennung (Altcodes) gelten für jeden Betrieb des Raums. */
  return personen.filter((x) => da.has(eintrag(x.mandantId, x.personId)) || da.has(eintrag("", x.personId)));
}
