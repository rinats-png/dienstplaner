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
import { vertragPruefen } from "./vertragsstatus.mjs";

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

const ARTEN = new Set(["annahme", "kuendigung", "kuendigungZuruecknehmen"]);
const nurFelder = (o, erlaubt) => Object.keys(o).every((k) => erlaubt.includes(k));
const FELDER_EINTRAG = ["nr", "art", "am", "person", "fassung", "dokumente", "wirksamZum", "vertretung", "vorher", "hash", "nachRuecknahmeNr"];

const TAG = /^\d{4}-\d{2}-\d{2}$/;
const ISO_ZEIT = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
const tagGueltig = (t) => typeof t === "string" && TAG.test(t) && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
const zeitstempelGueltig = (s) => {
  if (typeof s !== "string" || !s) return false;
  if (tagGueltig(s)) return true;
  const m = ISO_ZEIT.exec(s);
  return !!m && tagGueltig(m[1]) && !Number.isNaN(Date.parse(s));
};
const personGueltig = (p) => typeof p === "string" && p.trim() !== "";

/** C06: Form eines Eintrags — Typen, Art, Dokumentform und Hashformat; die Hashkette selbst prüft `kettePruefen`. */
function eintragFormGueltig(e) {
  if (!e || typeof e !== "object" || Array.isArray(e) || !nurFelder(e, FELDER_EINTRAG)) return false;
  if (!ARTEN.has(e.art) || !zeitstempelGueltig(e.am)) return false;
  if (!personGueltig(e.person) || e.vertretung !== true) return false;
  if (!(e.wirksamZum === null || tagGueltig(e.wirksamZum))) return false;
  if (typeof e.vorher !== "string" || !HEX.test(e.vorher) || typeof e.hash !== "string" || !HEX.test(e.hash)) return false;
  if (e.art === "annahme") return typeof e.fassung === "string" && e.fassung !== "" && dokumenteGueltig(e.dokumente);
  return e.fassung === null && Array.isArray(e.dokumente) && e.dokumente.length === 0;
}

export function kettePruefen(kette) {
  if (!Array.isArray(kette)) return false;
  let vorher = NULL_HASH;
  return kette.every((e, i) => {
    if (!eintragFormGueltig(e) || e.nr !== i + 1 || e.vorher !== vorher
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
  if (!kettePruefen(kette)) return absage("VERTRAG_UNGUELTIG", "Die gespeicherte Kette ist nicht unversehrt.", 503);
  if (!personGueltig(person)) return absage("ANGABEN", "Die Kennung der Person fehlt.", 400);
  if (!zeitstempelGueltig(am)) return absage("DATUM", "Kein gültiger Zeitstempel.", 422);
  if (fassung !== frei.fassung || !dokumenteGueltig(dokumente) || dokumente.some((d, i) => d.sha256 !== frei.dokumente[i].sha256))
    return absage("FASSUNG", "Die Unterlagen wurden aktualisiert. Bitte lade neu und lies sie noch einmal.");
  if (kette.some((e) => e.art === "annahme" && e.fassung === frei.fassung && e.dokumente.every((d, i) => d.sha256 === frei.dokumente[i].sha256)))
    return absage("SCHON_ANGENOMMEN", "Dieser Fassung ist schon zugestimmt worden.");
  return { ok: true, kette: anhaengen(kette, { art: "annahme", am, person, fassung: frei.fassung, dokumente: frei.dokumente, wirksamZum: null }) };
}

/** Liefert eine noch offene, weder von der Leitung noch vom Betreiber zurückgenommene Kündigungserklärung oder null. */
export function offeneKuendigung(kette, vertrag, heute) {
  if (!Array.isArray(kette) || !tagGueltig(heute)) return null;
  let letzter = null;
  for (let i = kette.length - 1; i >= 0; i -= 1) {
    const e = kette[i];
    if (e && (e.art === "kuendigung" || e.art === "kuendigungZuruecknehmen")) {
      letzter = e;
      break;
    }
  }
  if (!letzter || letzter.art !== "kuendigung") return null;
  if (letzter.wirksamZum !== null && letzter.wirksamZum < heute) return null;
  const zurueck = vertrag && Array.isArray(vertrag.historie)
    ? vertrag.historie.filter((e) => e && e.von === "gekuendigt" && e.nach === "aktiv")
    : [];
  return istZurueckgenommen(letzter, zurueck) ? null : letzter;
}

/** Rücknahme einer offenen Kündigungserklärung (nur angehängt). Der Vertragsstatus bleibt beim Betreiber. */
export function kuendigungZuruecknehmen(kette, { person, am, heute, vertrag, vertretungsberechtigt }) {
  if (!vertrag)
    return absage("KEIN_LAUFENDER_VERTRAG", "Für diesen Betrieb ist kein laufender Vertrag erfasst.");
  if (!vertragPruefen(vertrag).ok)
    return absage("VERTRAG_UNGUELTIG", "Der Vertragsdatensatz ist nicht unversehrt.", 503);
  if (vertrag.status !== "aktiv" && vertrag.status !== "gekuendigt")
    return absage("KEIN_LAUFENDER_VERTRAG", "Die Kündigung kann in diesem Vertragsstatus nicht mehr zurückgenommen werden.");
  if (vertretungsberechtigt !== true) return ERKLAERUNG_FEHLT();
  if (!kettePruefen(kette))
    return absage("VERTRAG_UNGUELTIG", "Die gespeicherte Kette ist nicht unversehrt.", 503);
  if (!personGueltig(person))
    return absage("ANGABEN", "Die Kennung der Person fehlt.", 400);
  if (!zeitstempelGueltig(am) || !tagGueltig(heute))
    return absage("DATUM", "Kein gültiges Datum.", 422);
  const offen = offeneKuendigung(kette, vertrag, heute);
  if (!offen)
    return absage("KEINE_OFFENE_KUENDIGUNG", "Es liegt keine offene Kündigungserklärung vor.");
  if ((offen.wirksamZum !== null && heute >= offen.wirksamZum)
    || (typeof vertrag.vertragsendeAm === "string" && heute >= vertrag.vertragsendeAm))
    return absage("STICHTAG_ERREICHT", "Das Vertragsende ist bereits erreicht; die Kündigung kann nicht mehr zurückgenommen werden.");
  return { ok: true, kette: anhaengen(kette, { art: "kuendigungZuruecknehmen", am, person, fassung: null, dokumente: [], wirksamZum: null }) };
}

/** Kündigungserklärung zum laufenden Vertrag. `wirksamZum` aus der Laufzeit (ohne Kündigungsfrist) oder null. */
export function kuendigen(kette, { person, am, heute, vertrag, jahresAb, vertretungsberechtigt }) {
  if (!vertrag)
    return absage("KEIN_LAUFENDER_VERTRAG", "Für diesen Betrieb ist kein laufender, ungekündigter Vertrag erfasst.");
  if (!vertragPruefen(vertrag).ok)
    return absage("VERTRAG_UNGUELTIG", "Der Vertragsdatensatz ist nicht unversehrt.", 503);
  if (vertrag.status !== "aktiv")
    return absage("KEIN_LAUFENDER_VERTRAG", "Für diesen Betrieb ist kein laufender, ungekündigter Vertrag erfasst.");
  if (vertretungsberechtigt !== true) return ERKLAERUNG_FEHLT();
  if (!kettePruefen(kette))
    return absage("VERTRAG_UNGUELTIG", "Die gespeicherte Kette ist nicht unversehrt.", 503);
  if (!personGueltig(person))
    return absage("ANGABEN", "Die Kennung der Person fehlt.", 400);
  if (!zeitstempelGueltig(am) || !tagGueltig(heute))
    return absage("DATUM", "Kein gültiges Datum.", 422);
  if (jahresAb !== null && jahresAb !== undefined && !tagGueltig(jahresAb))
    return absage("DATUM", "Kein gültiges Datum.", 422);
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

/** C06 serverseitige Idempotenz: Geschrieben wird nur eine unversehrte Kette, die die gespeicherte nur VERLÄNGERT (Anhängen,
 *  nie ersetzen oder kürzen). Ist die Kette schon genau so gespeichert, ist der Aufruf ein folgenloser Wiederholungsfall;
 *  eine veraltete (parallel überholte) Kette wird abgewiesen statt Einträge zu überschreiben. */
export async function annahmeSchreiben(store, raum, mandantId, kette) {
  if (!kettePruefen(kette)) throw new Error("Vertragsannahme: nicht unversehrt, nicht geschrieben");
  const alt = await annahmeLesen(store, raum, mandantId);
  if (!alt.ok) throw new Error("Vertragsannahme: gespeicherte Kette nicht lesbar oder nicht unversehrt, nicht geschrieben");
  if (kette.length < alt.kette.length || alt.kette.some((e, i) => e.hash !== kette[i].hash))
    throw new Error("Vertragsannahme: Kette verlängert den gespeicherten Stand nicht, nicht geschrieben");
  if (kette.length === alt.kette.length && alt.kette.length > 0) return;
  await store.setJSON(schluessel(raum, mandantId), { eintraege: kette });
}
