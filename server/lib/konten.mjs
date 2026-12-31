/* ==========================================================================
   KONTENSPEICHER

   Alle Zugänge lagen in einem Blob namens "konten". Drei Stellen lasen ihn,
   hängten an und schrieben zurück: einrichten, starten und zugaenge. Zwei
   gleichzeitige Selbststarts — und ein ausgelieferter Code funktionierte
   nie. Der Interessent sah einen Code auf dem Bildschirm, der ins Leere
   zeigte, und niemand konnte es nachvollziehen.

   Ein Schlüssel je Konto löst das ohne jede Sperre: Zwei Schreibvorgänge
   auf verschiedene Schlüssel stören einander nicht. Zugegriffen wird
   ohnehin nur über den Hash des Codes.

   Der alte Sammelblob wird weiter gelesen, solange er existiert — kein
   Bestandskunde verliert seinen Zugang. Wer sich anmeldet, wandert dabei
   still auf den Einzelschlüssel.
   ========================================================================== */

import { unterRaumsperre, KONTEN_SPERRE } from "./raumsperre.mjs";

const PRAEFIX = "konto:";
const SAMMEL = "konten";

/** Ein einzelnes Konto lesen. Erst einzeln, dann aus dem Sammelblob. */
export async function kontoLesen(store, schluessel) {
  if (!schluessel) return null;
  try {
    const einzeln = await store.get(PRAEFIX + schluessel, { type: "json" });
    if (einzeln) return einzeln;
  } catch { /* weiter zum Sammelblob */ }
  try {
    const sammel = (await store.get(SAMMEL, { type: "json" })) || {};
    return sammel[schluessel] || null;
  } catch { return null; }
}

/**
 * Wie kontoLesen, aber ein Lesefehler wird weitergereicht statt als „gibt es nicht" oder als Rückfall auf
 * den Sammelblob gewertet. Für Prüfungen, die bei Zweifel Nein sagen müssen (SI-P1): Ein Zugang, der einzeln
 * gesperrt wurde, aber noch ungesperrt im Sammelblob steht, darf bei einem Lesefehler nicht wieder gelten.
 * @throws wenn die Ablage nicht lesbar ist
 */
export async function kontoLesenStreng(store, schluessel) {
  if (!schluessel) return null;
  const einzeln = await store.get(PRAEFIX + schluessel, { type: "json" });
  if (einzeln) return einzeln;
  const sammel = (await store.get(SAMMEL, { type: "json" })) || {};
  return sammel[schluessel] || null;
}

/** Ein Konto schreiben — immer einzeln. */
export async function kontoSchreiben(store, schluessel, konto) {
  await store.setJSON(PRAEFIX + schluessel, konto);
}

/** Sperre je Konto (kontoAendern). Reihenfolge, wo beide nötig sind: erst der Raum, dann das Konto — nie umgekehrt. */
export const kontoSperre = (schluessel) => `@konto:${schluessel}`;

/**
 * Ein Konto ändern, ohne eine ältere Kopie zurückzuschreiben (A-3, Review 227f633e Punkt 4; Betreibervorgabe
 * 2026-11-13): Lesen, Ändern und Schreiben unter der Sperre DIESES Kontos, frisch und streng gelesen. Wer ein Feld
 * setzt (Sperre, zweiter Faktor, Bindung, Erstanmeldung), behält alle übrigen — auch die, die ein gleichzeitiger
 * Vorgang eben geschrieben hat. Bis 2026-11 schrieben mehrere Wege eine früher gelesene Kopie zurück; eine
 * gleichzeitige Sperre (`gesperrt`) oder Bindung konnte so verloren gehen.
 * @param {any} store
 * @param {string} schluessel
 * @param {(alt: any) => any} aendern  bekommt den frischen Stand (null, wenn es keinen gibt); gibt den neuen zurück —
 *   `undefined` oder denselben Gegenstand: nichts schreiben
 * @returns {Promise<any>} der danach gültige Stand
 */
export function kontoAendern(store, schluessel, aendern) {
  return unterRaumsperre(kontoSperre(schluessel), async () => {
    const alt = await kontoLesenStreng(store, schluessel);
    const neu = await aendern(alt);
    if (neu === undefined || neu === alt) return alt;
    await kontoSchreiben(store, schluessel, neu);
    return neu;
  });
}

const KONTEN_LESEN_GLEICHZEITIG = 6;

/** Begrenzte Parallelität (analog bestand.mjs SCHERBEN_LESEN): wirft bei Fehler den kleinsten Index,
    startet danach keine neuen Lesungen und wartet laufende ab (keine offenen Handles/Ablehnungen). */
async function begrenztGleichzeitig(liste, arbeit) {
  const ergebnisse = new Array(liste.length);
  let naechster = 0;
  let fehlerIndex = -1;
  let fehler = null;
  const arbeiter = async () => {
    while (fehlerIndex < 0 && naechster < liste.length) {
      const i = naechster++;
      try { ergebnisse[i] = await arbeit(liste[i]); }
      catch (e) {
        if (fehlerIndex < 0 || i < fehlerIndex) { fehlerIndex = i; fehler = e; }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(KONTEN_LESEN_GLEICHZEITIG, liste.length) }, arbeiter));
  if (fehlerIndex >= 0) throw fehler;
  return ergebnisse;
}

/**
 * Alle Konten. Braucht nur, wer suchen muss: die Demoliste und das Sperren
 * eines ganzen Betriebs. Der Anmeldeweg kommt ohne aus.
 */
export async function alleKonten(store) {
  const aus = {};
  try {
    const sammel = (await store.get(SAMMEL, { type: "json" })) || {};
    Object.assign(aus, sammel);
  } catch { /* kein Sammelblob mehr */ }
  try {
    const { blobs } = await store.list({ prefix: PRAEFIX });
    const ergebnisse = await begrenztGleichzeitig(blobs, (b) => store.get(b.key, { type: "json" }));
    for (let i = 0; i < blobs.length; i++) {
      const k = blobs[i].key.slice(PRAEFIX.length);
      const konto = ergebnisse[i];
      /* Einzelne schlagen den Sammelblob — sie sind der neuere Stand. */
      if (konto) aus[k] = konto;
    }
  } catch { /* egal */ }
  return aus;
}

/**
 * Wie alleKonten, aber ein Lesefehler wird weitergereicht statt als „keine Konten" gewertet (WP-18, Review-Auflage
 * M2). Für Prüfungen, die bei Zweifel Nein sagen müssen: „Hat diese Person schon einen Zugang?" darf bei einer
 * unlesbaren Ablage nicht „nein" heißen — sonst entstünde ein zweiter Code für dieselbe Person.
 * Ein fehlender Sammelblob ist kein Fehler (die Ablage liefert dann null).
 * `beschaedigt`: Wer weitermachen darf, obwohl ein einzelner Eintrag dauerhaft nicht lesbar ist (Rückkehr einer
 * Person, S1), übergibt eine Menge; deren Ablageschlüssel landen darin und MÜSSEN weiterbehandelt werden.
 * @param {any} store @param {{beschaedigt?: Set<string>|null}} [wahl]
 * @throws wenn die Ablage nicht lesbar ist
 */
export async function alleKontenStreng(store, { beschaedigt = null } = {}) {
  const aus = {};
  Object.assign(aus, (await store.get(SAMMEL, { type: "json" })) || {});
  const { blobs } = await store.list({ prefix: PRAEFIX });
  const ergebnisse = await begrenztGleichzeitig(blobs, async (b) => {
    try { return { konto: await store.get(b.key, { type: "json" }), defekt: false }; }
    catch (e) {
      if (!beschaedigt || !dauerhaftUnlesbar(e)) throw e;
      return { konto: null, defekt: true };
    }
  });
  for (let i = 0; i < blobs.length; i++) {
    if (ergebnisse[i].defekt) { beschaedigt.add(blobs[i].key); continue; }
    if (ergebnisse[i].konto) aus[blobs[i].key.slice(PRAEFIX.length)] = ergebnisse[i].konto;
  }
  return aus;
}

/* Beschädigt (lesbar, aber nicht zu verstehen: kein Fehlercode) oder ohne Leserecht bzw. mit Datenträgerfehler: Ein
   neuer Versuch hilft nicht. Alles andere gilt als vorübergehend. */
const DAUERHAFT = new Set(["EACCES", "EPERM", "EIO", "EISDIR"]);
export const dauerhaftUnlesbar = (/** @type {any} */ e) => !(e && e.code) || DAUERHAFT.has(e.code);

/**
 * Ein Konto aus dem Sammelblob auf einen Einzelschlüssel heben.
 * Läuft beiläufig bei der Anmeldung; ein Fehler bleibt folgenlos.
 */
export async function kontoVereinzeln(store, schluessel) {
  /* Unter der Sperre des Sammelblobs (KONTEN_SPERRE, raumsperre.mjs) — wie
     dessen Bereinigung bei der Raumlöschung (raumloeschung.mjs). Ohne sie
     konnte eine Anmeldung während der Löschung konto:X aus dem noch vollen
     Sammelblob neu anlegen, und der Code zeigte danach auf einen gelöschten
     Raum. */
  try {
    return await unterRaumsperre(KONTEN_SPERRE, async () => {
      const einzeln = await store.get(PRAEFIX + schluessel, { type: "json" });
      if (einzeln) return false;
      const sammel = (await store.get(SAMMEL, { type: "json" })) || {};
      if (!sammel[schluessel]) return false;
      await store.setJSON(PRAEFIX + schluessel, sammel[schluessel]);
      return true;
    });
  } catch { return false; }
}

/**
 * Die Zugänge eines Raums und die Selbststarts — ohne Codes, ohne
 * Prüfsummen. Die gekürzte Kennung (letzte acht Zeichen) genügt zum
 * Sperren.
 *
 * Zwei Türen führen hierher, und beide bleiben getrennt: /einrichten mit
 * Verwalterschlüssel (Bereitstellungsskript) und /api mit Betreibersitzung
 * (Konsole). Was hinausgeht, ist an beiden dasselbe — deshalb steht es
 * einmal hier.
 *
 * @param eigen Prüfsumme des Zugangs, mit dem der Aufrufer angemeldet ist.
 *   Der passende Eintrag wird als `eigen` markiert — die Konsole sperrt
 *   ihn nicht, sonst sägt sie sich den Ast ab. Der Hash selbst bleibt hier.
 */
export async function raumUebersicht(store, raum, { eigen = null } = {}) {
  const konten = await alleKonten(store);
  const zugaenge = Object.entries(konten)
    .filter(([, k]) => k && k.bestand === raum)
    .map(([h, k]) => ({
      kennung: h.slice(-8), id: k.id || null, rolle: k.rolle || null,
      betrieb: k.betrieb ?? 0, mandantId: k.mandantId || null, person: k.person ?? null, demo: !!k.demo,
      gruppe: k.gruppe || null, name: k.name || null, gesperrt: !!k.gesperrt,
      selbstAngelegt: !!k.selbstAngelegt, laeuftAb: k.laeuftAb || null,
      angelegt: k.angelegt || null,
      ...(eigen ? { eigen: h === eigen } : {}),
    }))
    .sort((a, b) => String(a.angelegt || "").localeCompare(String(b.angelegt || "")));
  let selbst = [];
  try { selbst = (await store.get("selbststarts", { type: "json" })) || []; } catch { /* keine */ }
  const selbststarts = selbst.filter((x) => x && x.raum).map((x) => ({
    raum: x.raum, name: x.name || null, branche: x.branche || null,
    zugaenge: x.zugaenge ?? null, angelegt: x.angelegt || null, laeuftAb: x.laeuftAb || null,
    abgelaufen: !!(x.laeuftAb && new Date(x.laeuftAb).getTime() < Date.now()),
  }));
  return { bestand: raum, zugaenge, selbststarts };
}
