/* ==========================================================================
   LESEFENSTER (WP-48.8, docs/acc45/WP48-TEILSPEICHERUNG.md 2.5 und 7.13)

   GET /api/bestand?von=JJJJ-MM&bis=JJJJ-MM liefert den Kern und von den Monatsfeldern (scherben.mjs MONATSFELDER) nur
   die Einträge der Monate im Fenster; GET /api/bestand/monat/JJJJ-MM lädt einen Monat nach. Beides nur mit dem Schalter
   CENTRIC_BESTAND_FENSTER (Vorgabe an; nur "aus" schaltet ab, siehe server/lib/schalter.mjs) und nur für Rollen, die den Teilweg nutzen (sie bekommen `teile.versionen`
   über ALLE Segmente, denn das Schreiben braucht von Zellen außerhalb des Fensters nichts).

   Dieses Modul ist rein (keine Ablage, keine Sitzung): Es schneidet eine schon berechnete Sicht zu. Die Sicht der
   Rolle ist bereits gebildet — das Fenster macht nie etwas sichtbar, was die Sicht verbirgt (Mandantentrennung und
   Rechte bleiben in sicht.mjs/rechte.mjs).

   Schlüssel ohne erkennbaren Monat bleiben im Fenster stehen (wie zerlegen: lieber eine unerwartete Form mitschleppen
   als sie verlieren). Die Eingabe wird nie verändert.
   ========================================================================== */

import { MONATSFELDER, monatVon } from "./scherben.mjs";

const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
/** Längste Spanne eines Fensters in Monaten (10 Jahre) — eine größere Anfrage ist ein Fehler, kein Vollabruf. */
export const FENSTER_MAX_MONATE = 120;

const monateZaehlen = (monat) => Number(monat.slice(0, 4)) * 12 + Number(monat.slice(5, 7));

/** Ein einzelner Monat „JJJJ-MM“ oder null. */
export const monatGueltig = (m) => (typeof m === "string" && MONAT.test(m) ? m : null);

/**
 * Das Fenster aus den Abfrageparametern.
 * @param {URLSearchParams} p
 * @returns {null | { von: string, bis: string } | { fehler: string }}
 *   null = kein Fenster verlangt (weder von noch bis); { fehler } bei unvollständiger oder ungültiger Angabe.
 */
export function fensterAusAnfrage(p) {
  const hatVon = p.has("von"), hatBis = p.has("bis");
  if (!hatVon && !hatBis) return null;
  /* Doppelte Angaben sind mehrdeutig: Fehler statt „die erste gilt“. */
  if (p.getAll("von").length > 1 || p.getAll("bis").length > 1) return { fehler: "Das Fenster ist mehrdeutig." };
  const von = monatGueltig(p.get("von")), bis = monatGueltig(p.get("bis"));
  if (!von || !bis) return { fehler: "Das Fenster braucht von und bis als JJJJ-MM." };
  if (von > bis) return { fehler: "Das Fenster beginnt nach seinem Ende." };
  if (monateZaehlen(bis) - monateZaehlen(von) + 1 > FENSTER_MAX_MONATE) return { fehler: `Das Fenster ist größer als ${FENSTER_MAX_MONATE} Monate.` };
  return { von, bis };
}

/** Schneidet die Monatsfelder eines Betriebs auf `behalten(monat)`; null = Betrieb ohne Änderung (dasselbe Objekt). */
function betriebZuschneiden(m, behalten) {
  if (!m || typeof m !== "object") return m;
  let neu = null;
  for (const feld of MONATSFELDER) {
    const inhalt = m[feld];
    if (!inhalt || typeof inhalt !== "object" || Array.isArray(inhalt)) continue;
    let aus = null;
    for (const k of Object.keys(inhalt)) {
      const monat = monatVon(k);
      if (monat && !behalten(monat)) continue;
      (aus ||= {})[k] = inhalt[k];
    }
    /* Das Feld bleibt als Objekt stehen (auch leer), damit die Oberfläche nichts vermisst. */
    const ergebnis = aus || {};
    if (Object.keys(ergebnis).length !== Object.keys(inhalt).length) (neu ||= { ...m })[feld] = ergebnis;
  }
  return neu || m;
}

/**
 * Die Sicht auf das Fenster zuschneiden: In jedem Betrieb der Sicht bleiben von den Monatsfeldern nur Einträge der Monate
 * von…bis (einschließlich) und Einträge ohne erkennbaren Monat. Alles andere bleibt unverändert.
 * @param {any} sicht
 * @param {{ von: string, bis: string }} fenster
 */
export function sichtImFenster(sicht, fenster) {
  if (!sicht || !Array.isArray(sicht.mandanten)) return sicht;
  const behalten = (monat) => monat >= fenster.von && monat <= fenster.bis;
  return { ...sicht, mandanten: sicht.mandanten.map((m) => betriebZuschneiden(m, behalten)) };
}

/**
 * Alle Monate, die in den Monatsfeldern der (vollen) Sicht vorkommen, aufsteigend. Die Oberfläche lädt damit genau den Rest
 * außerhalb des Fensters nach und prüft, dass nichts fehlt (src/app/lesefenster.js). Nur Monate, keine Inhalte. Auch
 * ungültige Monate wie „2026-13“ werden genannt — die Oberfläche lädt dann ohne Fenster (sie kann sie nicht abrufen).
 * @param {any} sicht
 * @returns {string[]}
 */
export function monateDerSicht(sicht) {
  const monate = new Set();
  if (!sicht || !Array.isArray(sicht.mandanten)) return [];
  for (const m of sicht.mandanten) {
    if (!m || typeof m !== "object") continue;
    for (const feld of MONATSFELDER) {
      const inhalt = m[feld];
      if (!inhalt || typeof inhalt !== "object" || Array.isArray(inhalt)) continue;
      for (const k of Object.keys(inhalt)) { const monat = monatVon(k); if (monat) monate.add(monat); }
    }
  }
  return [...monate].sort();
}

/**
 * Ein Monat aus der Sicht des eigenen Betriebs: die Einträge aller Monatsfelder, die der Sicht angehören.
 * @param {any} betrieb  der eigene Betrieb in der Sicht (sichtBetrieb)
 * @param {string} monat "JJJJ-MM"
 * @returns {Record<string, Record<string, any>>} Feld → Schlüssel → Wert (nur vorhandene Felder)
 */
export function monatAusSicht(betrieb, monat) {
  /** @type {Record<string, Record<string, any>>} */
  const aus = {};
  if (!betrieb || typeof betrieb !== "object") return aus;
  for (const feld of MONATSFELDER) {
    const inhalt = betrieb[feld];
    if (!inhalt || typeof inhalt !== "object" || Array.isArray(inhalt)) continue;
    aus[feld] = {};
    for (const k of Object.keys(inhalt)) if (monatVon(k) === monat) aus[feld][k] = inhalt[k];
  }
  return aus;
}

/** Die ETag-Endung einer Antwort mit Fenster: Sie ist bewusst KEIN gültiger ETag für den Voll-PUT (nur Ziffern gelten,
    server/funktionen/daten.mjs etagGueltig) — ein Voll-PUT auf Grundlage eines Ausschnitts bekäme 409 statt Monate zu
    löschen. Der Teil-PUT braucht keinen ETag. */
export const FENSTER_ETAG_ENDUNG = "-fenster";
