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
import { dauerhaftUnlesbar } from "./konten.mjs";

const schluessel = (raum) => `fruehere-kennungen:${encodeURIComponent(raum)}:liste`;
const MARKE = "fruehere-kennungen-erfasst";
const eintrag = (mandantId, personId) => `${mandantId || ""}\u0000${personId}`;
/* Zugangseinträge, die während einer Rückkehr oder Neuanlage nicht lesbar waren: Ablageschlüssel → betroffene
   [Raum, Betrieb, Kennung]. Wird der Eintrag wieder lesbar und gehört zu einer davon, endet er. */
const VORBEHALT = "zugang-vorbehalt";
let beschaedigtZahl = 0;

/** Für /gesund?detail=1 (gesund.mjs): nur die Anzahl. Die Stufe bleibt „ok“ — das Auslieferungstor verlangt „ok“, und
    ein einzelner Eintrag stört den Dienst nicht. Sichtbar außerdem im Startprotokoll (server.mjs). */
export function zugangseintraegeLage() {
  return beschaedigtZahl
    ? { stufe: /** @type {const} */ ("ok"), nichtLesbar: beschaedigtZahl,
      text: "Zugangseintrag dauerhaft nicht lesbar (BETRIEBSHANDBUCH.md)" }
    : { stufe: /** @type {const} */ ("ok"), nichtLesbar: 0 };
}

/* Beschädigt ist, was sich lesen lässt, aber nicht zu verstehen ist. Ein Lesefehler der Platte (mit Fehlercode) ist
   kein Schaden: Er wird weitergereicht. */
const beschaedigt = (e) => !(e && /** @type {any} */ (e).code);

/** Die Marke „alles erfasst“ (mit den dauerhaft beschädigten Einträgen). Eine beschädigte zählt als fehlend. */
async function markeLesen(store) {
  try { return (await store.get(MARKE, { type: "json" })) || null; }
  catch (e) { if (beschaedigt(e)) return null; throw e; }
}

/** @returns {Promise<Record<string, string[]>>} */
async function vorbehaltLesen(store) {
  try { return (await store.get(VORBEHALT, { type: "json" }))?.eintraege || {}; }
  catch (e) {
    if (!beschaedigt(e)) throw e;
    console.warn("WARNUNG Zugangsvorbehalt beschädigt, neu begonnen: wieder lesbare Zugangseinträge von Hand prüfen (BETRIEBSHANDBUCH.md)");
    return {};
  }
}
const vorbehaltAendern = (store, aendern) => unterRaumsperre("@zugang-vorbehalt", async () => {
  const v = await vorbehaltLesen(store);
  aendern(v);
  await store.setJSON(VORBEHALT, { v: 1, eintraege: v });
});

/**
 * Vormerken, für wen diese unlesbaren Einträge enden müssen, falls sie zu ihm gehören.
 * @param {any} store @param {string} raum @param {Iterable<string>} schluessel
 * @param {{mandantId?: string, personId: string}[]} personen
 * @param {string} [durch] abweichender Beendigungsgrund (wiedereintritt-zugaenge.mjs, BETRIEB_ENTFERNT)
 */
export async function vorbehaltMerken(store, raum, schluessel, personen, durch) {
  const liste = [...schluessel];
  if (!liste.length || !personen.length) return;
  const neu = personen.map((x) => JSON.stringify([raum, x.mandantId || "", String(x.personId), ...(durch ? [durch] : [])]));
  await vorbehaltAendern(store, (v) => { for (const k of liste) v[k] = [...new Set([...(v[k] || []), ...neu])]; });
}

/** Die Vormerkungen, zu denen der wieder lesbare Eintrag gehört. Einträge ohne Betrieb gelten für jeden. */
function vorgemerkt(key, x, liste) {
  if (!x || x.rolle === "betreiber" || x.person === null || x.person === undefined) return [];
  const raum = key.startsWith("konto:") ? x.bestand : x.raum;
  return liste.map((t) => JSON.parse(t)).filter(([r, m, p]) =>
    r === raum && p === String(x.person) && (!x.mandantId || !m || m === x.mandantId));
}

/**
 * Wieder lesbare vorgemerkte Einträge: zugehörige beenden, fremde freigeben. Nur beim Serverstart (server.mjs), vor den
 * ersten Anfragen und ohne Raumsperre. Scheitert ein Eintrag, bleibt er vorgemerkt.
 * @param {any} store @returns {Promise<{beendet: number, offen: number}>}
 */
export async function vorbehaltAnwenden(store) {
  let beendet = 0, offen = 0;
  for (const [key, liste] of Object.entries(await vorbehaltLesen(store))) {
    try {
      const x = await store.get(key, { type: "json" });
      if (!x) { offen += 1; continue; }
      const treffer = vorgemerkt(key, x, liste);
      if (treffer.length) {
        const { vorbehaltenenZugangBeenden } = await import("./wiedereintritt-zugaenge.mjs");
        /* Ein abweichender Grund (entfernter Betrieb) geht vor. */
        await vorbehaltenenZugangBeenden(store, key, x, treffer.map((t) => t[3]).find(Boolean));
        beendet += 1;
      }
      await vorbehaltAendern(store, (v) => { delete v[key]; });
    } catch { offen += 1; }
  }
  return { beendet, offen };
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
 * Alle Kennungen aufnehmen, an denen ein Zugang hängt (nur Zuwachs). Vorübergehend unlesbar: gezählt, die Erfassung gilt als unvollständig und die Marke fehlt. Dauerhaft unlesbar (ein
 * einzelner Eintrag, gleich welchen Raums): in der Marke genannt statt alle Räume aufzuhalten (vorbehaltMerken). Der
 * Sammelblob „konten“ zählt immer als unlesbar. Lässt sich eine Ablage gar nicht auflisten, scheitert der Lauf.
 * @param {any} store @returns {Promise<{raeume: number, unlesbar: number, beschaedigt: string[]}>}
 */
export async function fruehereKennungenErfassen(store) {
  /** @type {Map<string, {mandantId?: string, personId: string}[]>} */ const jeRaum = new Map();
  let unlesbar = 0;
  /** @type {string[]} */ const beschaedigte = [];
  const aufnehmen = (raum, x) => {
    if (typeof raum !== "string" || !raum || !x || x.person === null || x.person === undefined || x.person === "") return;
    const liste = jeRaum.get(raum) || [];
    liste.push({ mandantId: x.mandantId, personId: String(x.person) });
    jeRaum.set(raum, liste);
  };
  const lesen = async (key) => {
    try { return await store.get(key, { type: "json" }); }
    catch (e) {
      if (key !== "konten" && dauerhaftUnlesbar(e)) beschaedigte.push(key); else unlesbar += 1;
      return null;
    }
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
  beschaedigtZahl = beschaedigte.length;
  if (unlesbar) await store.delete(MARKE);
  else await store.setJSON(MARKE, { v: 1, beschaedigt: beschaedigte.sort() });
  return { raeume: jeRaum.size, unlesbar, beschaedigt: beschaedigte };
}

/**
 * Welche dieser Kennungen waren schon einmal vergeben? Ist die Erfassung unvollständig, im Zweifel alle: Sie laufen dann
 * wie Rückkehrer durch die Beendigung, die jeden Zugang streng liest. Dauerhaft beschädigte Einträge halten niemanden
 * auf; die Kennungen werden für sie vorgemerkt. Ein Lesefehler wird weitergereicht.
 * @template {{mandantId: string, personId: string}} P
 * @param {any} store @param {string} raum @param {P[]} personen @returns {Promise<P[]>}
 */
export async function frueherVerwendet(store, raum, personen) {
  /* Zuerst lesen: Ein beschädigtes Verzeichnis nimmt dabei die Marke mit. */
  await gesperrt(raum, () => verzeichnis(store, raum));
  let marke = await markeLesen(store);
  if (!marke) {
    if ((await fruehereKennungenErfassen(store)).unlesbar) return personen;
    marke = await markeLesen(store);
  }
  await vorbehaltMerken(store, raum, marke?.beschaedigt || [], personen);
  const da = await gesperrt(raum, () => verzeichnis(store, raum));
  /* Zugänge ohne Betriebskennung (Altcodes) gelten für jeden Betrieb des Raums. */
  return personen.filter((x) => da.has(eintrag(x.mandantId, x.personId)) || da.has(eintrag("", x.personId)));
}
