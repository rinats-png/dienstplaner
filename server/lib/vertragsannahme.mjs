/* ==========================================================================
   VERTRAGSANNAHME UND DIGITALE KÜNDIGUNG (Betreiberbeschluss 11.12.2026 Nr. 75, B-25) — BIBLIOTHEK samt Ablage, dunkel

   Die Leitung eines Betriebs vermerkt elektronisch ihre Zustimmung zu AGB und AVV in einer bestimmten Fassung (Kennung
   und SHA-256 je Dokument) oder erklärt die Kündigung. Beides wird als Kette mit Hashwerten nur angehängt, nie geändert
   oder gelöscht (Manipulationsanzeige, kein Schutz gegen einen Schreiber mit Zugriff auf die Ablage). Je Eintrag: Art,
   Zeitpunkt, Kennung der Person, Erklärung der Vertretungsberechtigung. Ob diese Selbsterklärung als Prüfung genügt, ist
   nicht entschieden.

   Der ganze Weg (Zustimmen und Kündigen) öffnet erst, wenn nach der rechtlichen Freigabe die Fassung in
   FREIGEGEBENE_UNTERLAGEN eingetragen und CENTRIC_VERTRAGSDATEN eingeschaltet ist.
   Die Kündigung ändert den Vertragsstatus NICHT (das tut der Betreiber, vertragsstatus.mjs); nichts wird versendet,
   gesperrt oder gelöscht.

   Ablage: Betreiberablage unter `vertragsannahme:<raum>:<betrieb>`, nicht im Betriebsbestand.
   ========================================================================== */
import { createHash } from "node:crypto";
import { vertragSchluessel } from "./vertragsstatus-ablage.mjs";
import { kuendigungZum } from "./vertragslaufzeit.mjs";

export const ANNAHME_HINWEIS = "Ungeprüfter Entwurf: Vertragsbestätigung per E-Mail, Fristen und Prüfung der Vertretungsberechtigung sind noch nicht festgelegt. Nichts wird versendet.";

/** Freigegebene Fassung, Form `{ fassung, dokumente: [{ id: "agb", sha256 }, { id: "avv", sha256 }] }`. null = nicht freigegeben. */
export const FREIGEGEBENE_UNTERLAGEN = null;

const DOKUMENT_IDS = ["agb", "avv"];
const NULL_HASH = "0".repeat(64);
const HEX = /^[0-9a-f]{64}$/;
let wirksam = FREIGEGEBENE_UNTERLAGEN;

const dokumenteGueltig = (d) => Array.isArray(d) && d.length === DOKUMENT_IDS.length
  && d.every((x, i) => x && x.id === DOKUMENT_IDS[i] && typeof x.sha256 === "string" && HEX.test(x.sha256));

export function freigegebeneUnterlagen() {
  const w = /** @type {any} */ (wirksam);
  return w && typeof w.fassung === "string" && w.fassung && dokumenteGueltig(w.dokumente)
    ? { fassung: w.fassung, dokumente: w.dokumente.map((x) => ({ id: x.id, sha256: x.sha256 })) } : null;
}

/** NUR FÜR PRÜFUNGEN (wie einwilligung.mjs): wirft außerhalb von vitest. */
export function unterlagenFuerPruefungen(wert) {
  if (!process.env.VITEST) throw new Error("unterlagenFuerPruefungen: nur unter vitest");
  wirksam = wert;
}

/* Feste Feldfolge: Der Hash hängt nicht von der Reihenfolge der Schlüssel in der Ablage ab.
   Optionale `nachRuecknahmeNr` wird nur angehängt, wenn sie gesetzt ist — Alt-Einträge ohne sie behalten exakt denselben SHA-256-Hash. */
const hashEintrag = (e) => {
  const felder = [e.nr, e.art, e.am, e.person, e.fassung,
    (e.dokumente || []).map((d) => [d.id, d.sha256]), e.wirksamZum, e.vertretung, e.vorher];
  if (e.nachRuecknahmeNr !== undefined) felder.push(e.nachRuecknahmeNr);
  return createHash("sha256").update(JSON.stringify(felder)).digest("hex");
};

export function kettePruefen(kette) {
  if (!Array.isArray(kette)) return false;
  let vorher = NULL_HASH;
  return kette.every((e, i) => {
    if (!e || e.nr !== i + 1 || e.vorher !== vorher
      || (e.nachRuecknahmeNr !== undefined && (!Number.isInteger(e.nachRuecknahmeNr) || e.nachRuecknahmeNr < 0))
      || e.hash !== hashEintrag(e)) return false;
    vorher = e.hash;
    return true;
  });
}

const hatZeit = (s) => typeof s === "string" && s.includes("T") && !Number.isNaN(Date.parse(s));
const istZurueckgenommen = (e, zurueck) => zurueck.some((z) => {
  if (e.nachRuecknahmeNr !== undefined && !(Number.isInteger(z.nr) && z.nr > e.nachRuecknahmeNr)) return false;
  if (hatZeit(z.am) && hatZeit(e.am)) {
    const zMs = Date.parse(z.am);
    const eMs = Date.parse(e.am);
    return e.nachRuecknahmeNr !== undefined ? zMs >= eMs : zMs > eMs;
  }
  return typeof z.am === "string" && typeof e.am === "string" && z.am.slice(0, 10) >= e.am.slice(0, 10);
});

const anhaengen = (kette, felder) => {
  const e = { nr: kette.length + 1, ...felder, vertretung: true, vorher: kette.length ? kette[kette.length - 1].hash : NULL_HASH };
  return [...kette, { ...e, hash: hashEintrag(e) }];
};
const absage = (/** @type {string} */ code, /** @type {string} */ grund, status = 409) => /** @type {{ok: false, code: string, grund: string, status: number}} */ ({ ok: false, code, grund, status });
const ERKLAERUNG_FEHLT = () => absage("VERTRETUNG", "Bitte bestätige, dass du den Betrieb vertreten darfst.", 422);

/** Zustimmung zu genau der freigegebenen Fassung. */
export function annehmen(kette, { person, am, fassung, dokumente, vertretungsberechtigt }) {
  const frei = freigegebeneUnterlagen();
  if (!frei) return absage("NICHT_FREIGEGEBEN", "Zurzeit ist keine Fassung zur Zustimmung freigegeben.");
  if (vertretungsberechtigt !== true) return ERKLAERUNG_FEHLT();
  if (fassung !== frei.fassung || !dokumenteGueltig(dokumente) || dokumente.some((d, i) => d.sha256 !== frei.dokumente[i].sha256))
    return absage("FASSUNG", "Die Unterlagen wurden aktualisiert. Bitte lade neu und lies sie noch einmal.");
  if (kette.some((e) => e.art === "annahme" && e.fassung === frei.fassung && e.dokumente.every((d, i) => d.sha256 === frei.dokumente[i].sha256)))
    return absage("SCHON_ANGENOMMEN", "Dieser Fassung ist schon zugestimmt worden.");
  return { ok: true, kette: anhaengen(kette, { art: "annahme", am, person, fassung: frei.fassung, dokumente: frei.dokumente, wirksamZum: null }) };
}

/** Liefert eine noch offene, nicht vom Betreiber zurückgenommene Kündigungserklärung oder null. */
export function offeneKuendigung(kette, vertrag, heute) {
  if (!Array.isArray(kette)) return null;
  const zurueck = vertrag && Array.isArray(vertrag.historie)
    ? vertrag.historie.filter((e) => e && e.von === "gekuendigt" && e.nach === "aktiv")
    : [];
  return kette.find((e) => e && e.art === "kuendigung" && (e.wirksamZum === null || e.wirksamZum >= heute) && !istZurueckgenommen(e, zurueck)) || null;
}

/** Kündigungserklärung zum laufenden Vertrag. `wirksamZum` aus der Laufzeit (ohne Kündigungsfrist) oder null. */
export function kuendigen(kette, { person, am, heute, vertrag, jahresAb, vertretungsberechtigt }) {
  if (!vertrag || vertrag.status !== "aktiv")
    return absage("KEIN_LAUFENDER_VERTRAG", "Für diesen Betrieb ist kein laufender, ungekündigter Vertrag erfasst.");
  if (vertretungsberechtigt !== true) return ERKLAERUNG_FEHLT();
  /* Offen ist eine frühere Erklärung, solange ihr Ende nicht vorbei ist und der Betreiber sie nicht danach zurückgenommen hat.
     Bei mehreren Übergängen am selben Kalendertag schützt `nachRuecknahmeNr` neue Erklärungen vor bereits früheren Rücknahmen;
     wenn beide Seiten volle ISO-Zeitstempel tragen, wird zeitstempelgenau verglichen. Alt-Einträge fallen auf den Datumsvergleich zurück. */
  const zurueck = (Array.isArray(vertrag.historie) ? vertrag.historie : [])
    .filter((e) => e && e.von === "gekuendigt" && e.nach === "aktiv");
  if (offeneKuendigung(kette, vertrag, heute))
    return absage("SCHON_GEKUENDIGT", "Die Kündigung ist schon erklärt.");
  const zurueckNrs = zurueck.map((z) => z.nr).filter((n) => Number.isInteger(n) && n > 0);
  const maxZurueckNr = zurueckNrs.length ? Math.max(...zurueckNrs) : 0;
  const k = vertrag.vertragsbeginn ? kuendigungZum({ vertragsbeginn: vertrag.vertragsbeginn, jahresAb }, heute) : null;
  const eintrag = { art: "kuendigung", am, person, fassung: null, dokumente: [], wirksamZum: k && k.ok ? k.wirksamZum : null };
  if (maxZurueckNr > 0) eintrag.nachRuecknahmeNr = maxZurueckNr;
  return { ok: true, kette: anhaengen(kette, eintrag) };
}

const schluessel = (raum, mandantId) => `vertragsannahme:${vertragSchluessel(raum, mandantId).slice("vertrag:".length)}`;

/** @returns {Promise<{ok: true, kette: any[]} | {ok: false}>} nicht lesbar oder nicht unversehrt: ok false */
export async function annahmeLesen(store, raum, mandantId) {
  try {
    const roh = await store.get(schluessel(raum, mandantId), { type: "json" });
    if (roh === null || roh === undefined) return { ok: true, kette: [] };
    return kettePruefen(roh.eintraege) ? { ok: true, kette: roh.eintraege } : { ok: false };
  } catch { return { ok: false }; }
}

export async function annahmeSchreiben(store, raum, mandantId, kette) {
  if (!kettePruefen(kette)) throw new Error("Vertragsannahme: nicht unversehrt, nicht geschrieben");
  await store.setJSON(schluessel(raum, mandantId), { eintraege: kette });
}
