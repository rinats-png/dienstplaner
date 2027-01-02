/* ==========================================================================
   AUTONOME DIENSTPLANUNG — PERSISTENTE STEUERUNGSSCHICHT (P0-A, § 4.1–§ 4.7)

   Setzt die autonome Hintergrundplanung ohne offenen Browser und ohne
   Knopfdruck auf dem bestehenden Rechenkern (engine/planer.mjs), Rechenpool
   (planer-auftrag.mjs / planer-rechenpool.mjs) und den bestehenden
   Schutzmechanismen (anheften.mjs, planfreigabe.mjs, monatsabschluss.mjs,
   planer-entwurfsziel.mjs, planer-uebernahme.mjs) um.

   Verbindliche Invarianten:
   - Striktes Opt-in für Bestandskunden: ohne ausdrückliches
     `einstellungen.kiSteuerung.planerModus.modus === "automatisch"` (gesetzt
     durch die Leitung, nicht Demo) läuft NICHTS im Hintergrund. Standard bleibt
     `"knopfdruck"` (planerModusWirksam).
   - Veröffentlichte Pläne (`freigaben` ohne Entwurfsmodell) und manuell
     fixierte Zellen (`angeheftet`) werden NIEMALS überschrieben oder verändert.
   - Persistenz getrennt vom Planbestand (`planer-auto/aufgaben.json` und
     `planer-auto/entwurf-<sha256>.json` im Store): kein `vorschlagBasis`-Loop,
     restart-fest, kein Verlust fälliger Trigger bei Prozessneustart.
   - Stabile Aufgaben-ID: `auto-<sha256(raum|mandantId|ym|basis).slice(0,24)>`.
   - Debounce (`30 s`) mit Höchst-Stauzeit (`180 s`): Serienänderungen (Import,
     mehrere Abwesenheiten) lösen genau EINEN Lauf aus.
   - Zweifache optimistische Versionsprüfung (`basis` + `entwurfHash`) vor dem
     Einreihen und nach der Berechnung; Abweichung → `veraltet` + Verwerfen.
   - Entwurf statt Direktveröffentlichung: jedes Ergebnis trägt
     `herkunft: "centric-auto-entwurf"`, `teilplan`, `offen`, `bericht`,
     `alternativen` und bleibt bis zur ausdrücklichen menschlichen Übernahme
     & Freigabe für Beschäftigte unsichtbar.
   ========================================================================== */
import { createHash, randomBytes } from "node:crypto";
import { PLANER_AN, PLANER_EINTEILUNGEN_HOECHST, planerEinstieg, planerModusWirksam } from "./engine/planer.mjs";
import { planungsreife } from "./engine/planungsreife.mjs";
import { vorschlagBasis, patchAnwenden, UEBERNAHME_GRENZE } from "./engine/planer-uebernahme.mjs";
import { erfuellungsbericht } from "./engine/erfuellungsbericht.mjs";
import { mitTagesdatum } from "./engine/zeit.mjs";
import { dim_, pad } from "./regelwerk.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { bestandLesenStreng, unterRaumsperre } from "./bestand.mjs";
import { nachgeben } from "./nachgeben.mjs";
import { eigenerMandant } from "./rechte.mjs";
import { monatAbgeschlossen } from "./monatsabschluss.mjs";
import { freigegebeneMonate, planFreigabeAktiv } from "./planfreigabe.mjs";
import { entwurfsziel, entwurfVorbereiten, entwurfGrundlage, entwurfHashVon, patchInEntwurf, KI_HERKUNFT, ZIEL_ENTWURF } from "./planer-entwurfsziel.mjs";
import { kiPauseAktiv, kiPlanerEntscheidung, kiSteuerungUnlesbar } from "./ki-steuerung.mjs";
import { auftragStarten, bestandZuGrossFuerAuftrag, uebernahmeImPoolRechnen } from "./planer-auftrag.mjs";
import { planerRechenstandAus } from "./planer-berichtigung.mjs";
import { modulBerichtigungAn, berichtWunschAn } from "./schalter.mjs";
import { personDerSitzung } from "./platzhalter.mjs";
import { RUECKGAENGIG_FELD, RUECKGAENGIG_GRENZE, aufbewahrenBis, rueckgaengigFaellig, rueckgaengigListe } from "./planer-rueckgaengig.mjs";
import { kontextAus, planerAktionErlaubt, planerSchreiben, planerProtokoll, planerAenderungen, planerSichtbarGrund } from "./planer-aktion.mjs";
import { pruefeTarifZugriff, tarifDurchsetzungModus, tarifFehlerAntwort } from "./tarifzugriff.mjs";
import { tarifShadowErfassen } from "./tarif-weg.mjs";
import { kundenOverrideFuerTarifpruefung, preisCacheAusStoreLaden } from "./preisverwaltung.mjs";
import { vertragLaufendFuerHintergrund } from "./vertragsstatus-ablage.mjs";

export const AUTO_STATE_KEY = "planer-auto/aufgaben.json";
export const AUTO_ENTWURF_PRAEFIX = "planer-auto/entwurf-";
export const AUTO_HERKUNFT = "centric-auto-entwurf";
export const AUTO_VERSION = 1;

export const AUTO_STANDARD = Object.freeze({
  debounceMs: 30_000,
  maxWaitMs: 180_000,
  taktMs: 15_000,
  sweepTaktMs: 60_000,
  horizontMonate: 2,
  maxAufgaben: 500,
  maxVersuche: 3,
  fehlerPauseMs: 60_000,
});

const AUTO_AUSLOESER = new Set(["aenderung", "zeitplan", "reife_erreicht", "manuell"]);
const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
const AUTO_AUFGABE_ID = /^auto-[0-9a-f]{24}$/;
const SHA256_HASH = /^sha256:[0-9a-f]{64}$/;
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

const AUTO_UEBERNAHME_STATUS = Object.freeze({
  "anfrage-ungueltig": 400, "monat-ungueltig": 400, "auswahl-ungueltig": 400, "auswahl-leer": 400, "auswahl-doppelt": 400,
  "auswahl-nicht-im-vorschlag": 400, "auswahl-zu-gross": 413, "vorschlag-zu-gross": 413,
  "keine-berechtigung": 403,
  "entwurf-unbekannt": 404, "betrieb-unbekannt": 404,
  "eintrag-abgelehnt": 422, "nachpruefung-nicht-bestanden": 422, "vorschlag-ungueltig": 422, "betrieb-ungueltig": 422, "bestand-grenze": 422,
  "pruefung-fehlgeschlagen": 500, "anwendung-fehlgeschlagen": 500, "schreiben-unklar": 500,
  "schreiben-fehlgeschlagen": 503,
  "planer-nicht-freigegeben": 409, "planer-pausiert": 409, "planer-im-betrieb-aus": 409, "nicht-automatisch": 409,
  "vergangen": 409, "monat-abgeschlossen": 409, "monat-veroeffentlicht": 409, "plan-sichtbar": 409,
  "benutzerkennung-fehlt": 409, "entwurf-unstimmig": 409, "bereits-uebernommen": 409,
  "seit-vorschlag-geaendert": 409, "konflikt": 409, "protokoll-voll": 409,
  "bestaetigung-fehlt": 409, "anheftungen-unlesbar": 409, "zeit-ungueltig": 409,
});

const autoFehler = (code, mehr = {}) => ({
  status: AUTO_UEBERNAHME_STATUS[code] || 409,
  daten: { ok: false, code, fehler: code, ...mehr },
});

const abgelehntAus = (r) => (Array.isArray(r && r.abgelehnt)
  ? { abgelehnt: r.abgelehnt.map((a) => ({ index: a.index, grund: a.grund, ...(Array.isArray(a.regeln) ? { regeln: a.regeln } : {}) })) }
  : {});

function entwurfGehoertZu(entwurf, raum, mandantId, ym) {
  return istObjekt(entwurf)
    && entwurf.herkunft === AUTO_HERKUNFT
    && String(entwurf.raum) === String(raum)
    && String(entwurf.mandantId) === String(mandantId)
    && entwurf.ym === ym;
}

function vorschlagAusEntwurf(entwurf, ym) {
  if (entwurf.status !== "ok" && entwurf.status !== "teilplan") return { code: "vorschlag-ungueltig" };
  if (!Array.isArray(entwurf.gesetzt)) return { code: "vorschlag-ungueltig" };
  if (!entwurf.gesetzt.length) return { code: "auswahl-leer" };
  if (entwurf.gesetzt.length > UEBERNAHME_GRENZE.eintraege) return { code: "vorschlag-zu-gross" };
  const gesetzt = entwurf.gesetzt.map((g) => Object.freeze({ personId: g.personId, datum: g.datum, dienstId: g.dienstId, art: g.art }));
  const gesetztSchl = new Set(gesetzt.map((g) => `${g.personId}|${g.datum}`));
  const zuMerk = new Map();
  for (const z of Array.isArray(entwurf.tageszuordnungen) ? entwurf.tageszuordnungen : []) {
    const k = istObjekt(z) ? `${z.personId}|${z.datum}` : "";
    if (gesetztSchl.has(k) && !zuMerk.has(k) && typeof z.einheitId === "string" && z.einheitId.length > 0 && z.einheitId.length <= 120) {
      zuMerk.set(k, z.einheitId);
    }
  }
  const tageszuordnungen = gesetzt
    .filter((g) => zuMerk.has(`${g.personId}|${g.datum}`))
    .map((g) => Object.freeze({ personId: g.personId, datum: g.datum, einheitId: zuMerk.get(`${g.personId}|${g.datum}`) }));
  const vorschlag = Object.freeze({
    status: "ok",
    ym,
    gesetzt: Object.freeze(gesetzt),
    basis: entwurf.basis,
    ...(tageszuordnungen.length ? { tageszuordnungen: Object.freeze(tageszuordnungen) } : {}),
  });
  return { vorschlag, gesetzt };
}

function auswahlAusEntwurf(roh, gesetzt) {
  const indizes = roh === undefined ? gesetzt.map((_, i) => i) : roh;
  if (!Array.isArray(indizes)) return { code: "auswahl-ungueltig" };
  if (!indizes.length) return { code: "auswahl-leer" };
  if (indizes.length > UEBERNAHME_GRENZE.eintraege) return { code: "auswahl-zu-gross" };
  const gesehen = new Set();
  for (const i of indizes) {
    if (!Number.isInteger(i) || i < 0 || i >= gesetzt.length) return { code: "auswahl-ungueltig" };
    if (gesehen.has(i)) return { code: "auswahl-doppelt" };
    gesehen.add(i);
  }
  return { auswahl: indizes.map((i) => ({ personId: gesetzt[i].personId, datum: gesetzt[i].datum, dienstId: gesetzt[i].dienstId })) };
}

/** Schalter: Hintergrund-Scheduler nur aus, wenn ausdrücklich `CENTRIC_PLANER_AUTO_SCHEDULER=aus`.
 *  Pro Betrieb bleibt `"automatisch"` trotzdem striktes Opt-in! */
export function planerAutoSchedulerAn(env = process.env) {
  return String(env && env.CENTRIC_PLANER_AUTO_SCHEDULER || "").trim().toLowerCase() !== "aus";
}

function debounceAusEnv(env = process.env) {
  const n = Number(env && env.CENTRIC_PLANER_AUTO_DEBOUNCE_MS);
  return Number.isInteger(n) && n >= 0 && n <= 600_000 ? n : AUTO_STANDARD.debounceMs;
}

function taktAusEnv(env = process.env) {
  const n = Number(env && env.CENTRIC_PLANER_AUTO_TAKT_MS);
  return Number.isInteger(n) && n >= 200 && n <= 300_000 ? n : AUTO_STANDARD.taktMs;
}

function sweepTaktAusEnv(env = process.env) {
  const n = Number(env && env.CENTRIC_PLANER_AUTO_SWEEP_MS);
  return Number.isInteger(n) && n >= 200 && n <= 3_600_000 ? n : AUTO_STANDARD.sweepTaktMs;
}

let STATE_SPERRE = Promise.resolve();
/** Serialisiert Lese-Änderungs-Schreibzugriffe auf `planer-auto/aufgaben.json` innerhalb des Prozesses.
 * @template T
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
function mitStateSperre(fn) {
  const lauf = STATE_SPERRE.then(fn, fn);
  STATE_SPERRE = lauf.then(() => undefined, () => undefined);
  return lauf;
}

/** Listet vorhandene Kundenräume über `kern:`-Einträge (wie `lohnfreigabe-verfall.mjs`). */
async function raeumeAuflisten(store) {
  try {
    const res = await store.list({ prefix: "kern:" });
    const blobs = res && Array.isArray(res.blobs) ? res.blobs : [];
    return [...new Set(blobs.map((b) => String(b.key || "").slice("kern:".length)).filter(Boolean))];
  } catch {
    return [];
  }
}

const sha256Hex = (s) => createHash("sha256").update(String(s)).digest("hex");
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const aufgabenSchluessel = (raum, mandantId, ym) => `${String(raum)}|${String(mandantId)}|${String(ym)}`;
const entwurfKey = (raum, mandantId, ym) => `${AUTO_ENTWURF_PRAEFIX}${sha256Hex(aufgabenSchluessel(raum, mandantId, ym)).slice(0, 32)}.json`;

/** Deterministische, neustartfeste Aufgaben-ID für genau diesen fachlichen Stand. */
export function autoAufgabeId(raum, mandantId, ym, basis) {
  return `auto-${sha256Hex(`${raum}|${mandantId}|${ym}|${basis || "leer"}`).slice(0, 24)}`;
}

/** Liste der Tage eines Monats (JJJJ-MM-TT). */
function tageDesMonats(ym) {
  const [j, mo] = ym.split("-").map(Number);
  const n = dim_(j, mo - 1);
  const aus = [];
  for (let i = 1; i <= n; i++) aus.push(`${ym}-${pad(i)}`);
  return aus;
}

/** Nächste `anzahl` Kalendermonate ab `startYm` (einschließlich).
 * @param {string} startYm
 * @param {number} [anzahl]
 */
export function autoHorizontMonate(startYm, anzahl = AUTO_STANDARD.horizontMonate) {
  if (!MONAT.test(startYm)) return [];
  let [j, mo] = startYm.split("-").map(Number);
  const n = Math.max(1, Math.min(12, Math.trunc(anzahl)));
  const aus = [];
  for (let i = 0; i < n; i++) {
    aus.push(`${j}-${pad(mo)}`);
    mo++;
    if (mo > 12) { mo = 1; j++; }
  }
  return aus;
}

/** Prüft, ob ein Monat für einen autonomen Entwurf gesperrt ist (veröffentlicht ohne Entwurfsweg). */
function sichtbarGesperrt(m, ym, heute) {
  const tage = tageDesMonats(ym);
  let frei;
  try { frei = freigegebeneMonate(m); } catch { return "betrieb-ungueltig"; }
  const planFrei = planFreigabeAktiv(m);
  if (frei.has(ym)) return "monat-veroeffentlicht";
  if (!planFrei && tage.some((d) => d >= heute)) return null;
  return null;
}

/** Zustand laden (fail-safe: fehlend/defekt → leerer Zustand). */
async function stateLesen(store) {
  try {
    const roh = await store.get(AUTO_STATE_KEY, { type: "json" });
    if (!istObjekt(roh) || roh.version !== AUTO_VERSION || !istObjekt(roh.aufgaben)) {
      return { version: AUTO_VERSION, aufgaben: {} };
    }
    return { version: AUTO_VERSION, aufgaben: { ...roh.aufgaben } };
  } catch {
    return { version: AUTO_VERSION, aufgaben: {} };
  }
}

async function stateSchreiben(store, state) {
  const eintraege = Object.entries(state.aufgaben);
  if (eintraege.length > AUTO_STANDARD.maxAufgaben) {
    eintraege.sort((a, b) => (Number(b[1]?.aktualisiertMs) || 0) - (Number(a[1]?.aktualisiertMs) || 0));
    state.aufgaben = Object.fromEntries(eintraege.slice(0, AUTO_STANDARD.maxAufgaben));
  }
  await store.setJSON(AUTO_STATE_KEY, state);
}

/** Projiziert ausschließlich die für Tarifzugriffsprüfungen benötigten Override-Felder. */
function overrideFuerTarif(vertragDoc) {
  const akt = vertragDoc && istObjekt(vertragDoc.aktuell) ? vertragDoc.aktuell : null;
  if (!akt) return null;
  return {
    ...(akt.gueltigAb !== undefined ? { gueltigAb: akt.gueltigAb } : {}),
    ...(akt.gueltigBis !== undefined ? { gueltigBis: akt.gueltigBis } : {}),
    ...(akt.funktionsumfang !== undefined ? { funktionsumfang: akt.funktionsumfang } : {}),
  };
}

/** Lädt Preis-Cache und minimalen Kunden-Override für die Tarifprüfung eines Mandanten (fail-closed bei Store-Fehler im strikt-Modus). */
async function tarifKontextLaden(store, raum, mandantId) {
  const modus = tarifDurchsetzungModus();
  if (modus === "aus") return { ok: true, modus, kundenOverride: null };
  let cacheOk = true;
  try {
    const cacheErg = await preisCacheAusStoreLaden(store);
    if (cacheErg && cacheErg.ok === false) cacheOk = false;
  } catch {
    cacheOk = false;
  }
  const ovErg = await kundenOverrideFuerTarifpruefung(store, { raum, mandantId: String(mandantId) });
  if (!cacheOk || !ovErg.ok) {
    if (modus === "strikt") return { ok: false, modus, code: "tarifpruefung-nicht-verfuegbar" };
    return { ok: true, modus, kundenOverride: null };
  }
  return { ok: true, modus, kundenOverride: overrideFuerTarif(ovErg.vertrag) };
}

/** Bereitet den aktuellen Mandantenstand für einen autonomen Lauf vor. */
function standFuerAutoPruefen(roh, ym, heute, { kundenOverride = null, durchsetzung = tarifDurchsetzungModus() } = {}) {
  if (!roh || !istObjekt(roh)) return { ok: false, zustand: "fehler", code: "betrieb-unbekannt" };
  if (ym < heute.slice(0, 7)) return { ok: false, zustand: "nicht_bereit", code: "vergangen" };
  if (monatAbgeschlossen(roh, ym)) return { ok: false, zustand: "nicht_bereit", code: "monat-abgeschlossen" };
  if ((/** @type {boolean} */ (PLANER_AN)) !== true) return { ok: false, zustand: "pausiert", code: "planer-nicht-freigegeben" };
  let pause = true;
  try { pause = kiPauseAktiv(roh.einstellungen); } catch { pause = true; }
  if (pause) return { ok: false, zustand: "pausiert", code: "planer-pausiert" };
  if (kiPlanerEntscheidung(roh.einstellungen) !== "OK") return { ok: false, zustand: "pausiert", code: "planer-im-betrieb-aus" };
  const modus = planerModusWirksam(roh.einstellungen, true);
  if (modus !== "automatisch") return { ok: false, zustand: "pausiert", code: "nicht-automatisch", modus };
  const tarifPruef = pruefeTarifZugriff({
    betrieb: roh,
    funktionsNr: "R12",
    stichtag: heute,
    kundenOverride,
    durchsetzung,
  });
  if (tarifPruef.blockiert) {
    return { ok: false, zustand: "pausiert", code: tarifPruef.code || "TARIF_FUNKTION_NICHT_ENTHALTEN" };
  }
  if (tarifPruef.waereBlockiert) {
    void tarifShadowErfassen(tarifPruef, { art: "schreiben", pfad: "planer-auto", protokollFn: null });
  }

  const ziel = entwurfsziel(roh, ym);
  const ev = ziel ? entwurfGrundlage(roh, ym, heute) : null;
  if (!ev) {
    const sg = sichtbarGesperrt(roh, ym, heute);
    if (sg) return { ok: false, zustand: "nicht_bereit", code: sg };
  }
  const rechen = planerRechenstandAus(ev ? ev.sicht : roh, { an: modulBerichtigungAn() });
  const m = rechen.m;
  const entwurfHash = ev ? entwurfHashVon(ev.roh, ym) : null;
  const basis = vorschlagBasis(m, ym);
  if (!basis) return { ok: false, zustand: "fehler", code: "betrieb-ungueltig" };
  const [j, mo] = ym.split("-").map(Number);
  const reife = planungsreife(m, { von: `${ym}-01`, bis: `${ym}-${pad(dim_(j, mo - 1))}`, heute });
  return { ok: true, m, basis, entwurfHash, nachtraege: rechen.nachtraege, modus, reife, ziel: ziel || null };
}

/**
 * Merkt eine planungsrelevante Änderung persistent für einen oder mehrere Monate vor (Debounce + Loop-Schutz).
 * Wird niemals vom autonomen Planer selbst aufgerufen, wenn er nur seinen eigenen Entwurf ablegt.
 */
export async function planerAutoVormerken(store, { raum, mandantId, monate, ausloeser = "aenderung", jetztMs = Date.now(), debounceMs = debounceAusEnv() }) {
  if (!store || !raum || !mandantId || !Array.isArray(monate) || !monate.length) return { ok: false, vorgemerkt: 0 };
  const art = AUTO_AUSLOESER.has(ausloeser) ? ausloeser : "aenderung";
  return mitStateSperre(async () => {
    const state = await stateLesen(store);
    let vorgemerkt = 0;
    for (const ym of monate) {
      if (typeof ym !== "string" || !MONAT.test(ym)) continue;
      const key = aufgabenSchluessel(raum, mandantId, ym);
      const alt = istObjekt(state.aufgaben[key]) ? state.aufgaben[key] : null;
      const erstMs = alt && alt.zustand === "wartet_debounce" && Number.isFinite(alt.erstMs) ? alt.erstMs : jetztMs;
      const zielMs = Math.min(jetztMs + Math.max(0, debounceMs), erstMs + AUTO_STANDARD.maxWaitMs);
      state.aufgaben[key] = {
        ...(alt || {}),
        raum: String(raum),
        mandantId: String(mandantId),
        ym,
        ausloeser: art,
        zustand: "wartet_debounce",
        erstMs,
        faelligAb: art === "manuell" ? jetztMs : zielMs,
        versuche: 0,
        letzterFehler: null,
        aktualisiertMs: jetztMs,
        aktualisiertAm: new Date(jetztMs).toISOString(),
      };
      vorgemerkt++;
    }
    if (vorgemerkt > 0) await stateSchreiben(store, state);
    return { ok: true, vorgemerkt };
  });
}

/**
 * Reiht eine Aufgabe nur dann ein, wenn sie nicht bereits aktiv/wartend ist, für genau diese
 * `(basis, entwurfHash)` noch kein fertiges Ergebnis vorliegt und keine Fehler-Sperre greift.
 */
async function aufgabeEinreihenWennNoetig(store, { raum, mandantId, ym, basis, entwurfHash, ausloeser, jetztMs, debounceMs, debounceErneuern = false }) {
  if (!store || !raum || !mandantId || !MONAT.test(String(ym || ""))) return false;
  const art = AUTO_AUSLOESER.has(ausloeser) ? ausloeser : "zeitplan";
  return mitStateSperre(async () => {
    const state = await stateLesen(store);
    const key = aufgabenSchluessel(raum, mandantId, ym);
    const alt = istObjekt(state.aufgaben[key]) ? state.aufgaben[key] : null;
    if (alt) {
      if (alt.zustand === "eingereiht" || alt.zustand === "laeuft") return false;
      if (alt.zustand === "wartet_debounce" && !debounceErneuern) return false;
      if (alt.letzteFertigeBasis === basis && alt.letzterEntwurfHash === entwurfHash
        && (alt.ergebnisRef || alt.letzterZustand === "nicht_bereit")) return false;
      if (alt.zustand === "fehler" && alt.basis === basis && alt.entwurfHash === entwurfHash) {
        if ((Number(alt.versuche) || 0) >= AUTO_STANDARD.maxVersuche) return false;
        if ((Number(alt.faelligAb) || 0) > jetztMs) return false;
      }
    }
    const erstMs = alt && alt.zustand === "wartet_debounce" && Number.isFinite(alt.erstMs) ? alt.erstMs : jetztMs;
    const zielMs = Math.min(jetztMs + Math.max(0, debounceMs), erstMs + AUTO_STANDARD.maxWaitMs);
    const versuche = alt && alt.zustand === "fehler" && alt.basis === basis && alt.entwurfHash === entwurfHash
      ? (Number(alt.versuche) || 0) : 0;
    state.aufgaben[key] = {
      ...(alt || {}),
      raum: String(raum),
      mandantId: String(mandantId),
      ym,
      basis,
      entwurfHash,
      ausloeser: art,
      zustand: "wartet_debounce",
      erstMs,
      faelligAb: art === "manuell" ? jetztMs : zielMs,
      versuche,
      letzterFehler: null,
      aktualisiertMs: jetztMs,
      aktualisiertAm: new Date(jetztMs).toISOString(),
    };
    await stateSchreiben(store, state);
    return true;
  });
}

/**
 * Nach einem Server-Neustart: hängende `eingereiht`/`laeuft`-Aufgaben deterministisch
 * auf `wartet_debounce` (sofort fällig) zurücksetzen — kein Trigger geht verloren.
 */
export async function planerAutoErholen(store, jetztMs = Date.now()) {
  return mitStateSperre(async () => {
    const state = await stateLesen(store);
    let erholt = 0;
    for (const [k, a] of Object.entries(state.aufgaben)) {
      if (!istObjekt(a)) { delete state.aufgaben[k]; continue; }
      if (a.zustand === "eingereiht" || a.zustand === "laeuft") {
        a.zustand = "wartet_debounce";
        a.faelligAb = jetztMs;
        a.aktualisiertMs = jetztMs;
        a.aktualisiertAm = new Date(jetztMs).toISOString();
        erholt++;
      }
    }
    if (erholt > 0) await stateSchreiben(store, state);
    return { erholt };
  });
}

/** Findet einen Mandanten innerhalb eines geladenen Raumbestands. */
function mandantImBestand(bestand, mandantId) {
  const list = bestand && Array.isArray(bestand.mandanten) ? bestand.mandanten : [];
  return list.find((x) => istObjekt(x) && String(x.id) === String(mandantId)) || null;
}

/** Speichert den erzeugten Auto-Entwurf strikt getrennt von `abweichungen`/`freigaben`/`angeheftet`. */
async function entwurfSpeichern(store, { raum, mandantId, ym, aufgabeId, basis, entwurfHash, ausloeser, ergebnis, bericht, reife, jetztMs }) {
  const satz = {
    version: AUTO_VERSION,
    herkunft: AUTO_HERKUNFT,
    aufgabeId,
    raum: String(raum),
    mandantId: String(mandantId),
    ym,
    basis,
    entwurfHash: entwurfHash || null,
    ausloeser,
    status: ergebnis.status,
    teilplan: ergebnis.status === "teilplan" || ergebnis.teilplan === true,
    modus: ergebnis.modus || "automatisch",
    erzeugtAm: new Date(jetztMs).toISOString(),
    gesetzt: Array.isArray(ergebnis.gesetzt) ? ergebnis.gesetzt : [],
    tageszuordnungen: Array.isArray(ergebnis.tageszuordnungen) ? ergebnis.tageszuordnungen : [],
    offen: Array.isArray(ergebnis.offen) ? ergebnis.offen : [],
    ursachenUnvollstaendig: Number(ergebnis.ursachenUnvollstaendig) || 0,
    angeheftet: Number(ergebnis.angeheftet) || 0,
    ausgeschlosseneIds: ergebnis.ausgeschlosseneIds || null,
    voraussetzungen: Array.isArray(ergebnis.voraussetzungen) ? ergebnis.voraussetzungen : [],
    rang: ergebnis.rang || null,
    nichtBewertet: Array.isArray(ergebnis.nichtBewertet) ? ergebnis.nichtBewertet : [],
    verteilung: ergebnis.verteilung || null,
    kapazitaet: ergebnis.kapazitaet || null,
    gewichte: ergebnis.gewichte || null,
    alternativen: Array.isArray(ergebnis.alternativen) ? ergebnis.alternativen : [],
    bericht: bericht && bericht.ok === true ? bericht : null,
    reife: reife ? { urteil: reife.urteil, bereit: reife.bereit, luecken: reife.luecken, zaehler: reife.zaehler } : null,
    uebernommen: false,
    veroeffentlicht: false,
    /* Abschnittsweise Planung (PR #809 / REQ-042): Kappung am 2.000er-Übernahmelimit nie still verschlucken. */
    ...(ergebnis.teilvorschlag === true || (istObjekt(ergebnis.partition) && ergebnis.partition.gekappt === true) ? {
      teilvorschlag: true,
      fortsetzungMoeglich: ergebnis.fortsetzungMoeglich !== false,
      ...(istObjekt(ergebnis.abschnitt) ? { abschnitt: ergebnis.abschnitt } : {}),
      ...(istObjekt(ergebnis.partition) ? { partition: ergebnis.partition } : {}),
    } : {}),
  };
  const key = entwurfKey(raum, mandantId, ym);
  await store.setJSON(key, satz);
  return { key, satz };
}

/**
 * Führt eine einzelne fällige Auto-Aufgabe aus — wahlweise direkt synchron/headless (`direkt: true`, für Tests & CLI)
 * oder über den Worker-Thread-Rechenpool (`auftragStarten`, Standard in Produktion).
 */
async function aufgabeAusfuehren(store, key, aufgabe, { jetzt, direkt = false, teilplan = true, alternativen = true, aufwand }) {
  const jetztMs = jetzt.getTime();
  const heute = betriebstag(jetzt);
  const { raum, mandantId, ym } = aufgabe;

  const setzeZustand = (mutieren) => mitStateSperre(async () => {
    const s2 = await stateLesen(store);
    const a2 = istObjekt(s2.aufgaben[key]) ? s2.aufgaben[key] : { ...aufgabe };
    mutieren(a2);
    s2.aufgaben[key] = a2;
    await stateSchreiben(store, s2);
    return a2;
  });

  if (!direkt && await bestandZuGrossFuerAuftrag(store, raum)) {
    await setzeZustand((a2) => {
      a2.zustand = "fehler";
      a2.letzterFehler = "planer-bestand-zu-gross";
      a2.aktualisiertMs = jetztMs;
      a2.aktualisiertAm = jetzt.toISOString();
    });
    return { status: "fehler", code: "planer-bestand-zu-gross" };
  }

  let mit;
  try { mit = await bestandLesenStreng(store, raum); } catch { mit = null; }
  const roh = mit && mit.bestand ? mandantImBestand(mit.bestand, mandantId) : null;
  if (!roh) {
    await setzeZustand((a2) => {
      a2.zustand = "fehler";
      a2.letzterFehler = "betrieb-unbekannt";
      a2.aktualisiertMs = jetztMs;
      a2.aktualisiertAm = jetzt.toISOString();
    });
    return { status: "fehler", code: "betrieb-unbekannt" };
  }
  if (!(await vertragLaufendFuerHintergrund(store, raum, mandantId, heute))) {
    await setzeZustand((a2) => {
      a2.zustand = "nicht_bereit";
      a2.letzterFehler = "vertrag-beendet";
      a2.aktualisiertMs = jetztMs;
      a2.aktualisiertAm = jetzt.toISOString();
    });
    return { status: "uebersprungen", code: "vertrag-beendet" };
  }

  const tarifK = await tarifKontextLaden(store, raum, mandantId);
  if (!tarifK.ok) {
    await setzeZustand((a2) => {
      a2.zustand = "fehler";
      a2.letzterFehler = tarifK.code;
      a2.aktualisiertMs = jetztMs;
      a2.aktualisiertAm = jetzt.toISOString();
    });
    return { status: "fehler", code: tarifK.code };
  }
  const pruef = standFuerAutoPruefen(roh, ym, heute, { kundenOverride: tarifK.kundenOverride, durchsetzung: tarifK.modus });
  if (!pruef.ok) {
    await setzeZustand((a2) => {
      a2.zustand = pruef.zustand;
      a2.letzterFehler = pruef.code;
      a2.aktualisiertMs = jetztMs;
      a2.aktualisiertAm = jetzt.toISOString();
    });
    return { status: pruef.zustand, code: pruef.code };
  }

  const id = autoAufgabeId(raum, mandantId, ym, pruef.basis);

  /* Idempotenz & Loop-Schutz: identischer Stand wurde bereits erfolgreich geplant → nichts neu rechnen. */
  if (aufgabe.letzteFertigeBasis === pruef.basis && aufgabe.letzterEntwurfHash === pruef.entwurfHash
    && (aufgabe.ergebnisRef || aufgabe.letzterZustand === "nicht_bereit") && aufgabe.ausloeser !== "manuell") {
    await setzeZustand((a2) => {
      a2.aufgabeId = id;
      a2.basis = pruef.basis;
      a2.entwurfHash = pruef.entwurfHash;
      a2.zustand = a2.letzterZustand || "entwurf_bereit";
      a2.aktualisiertMs = jetztMs;
      a2.aktualisiertAm = jetzt.toISOString();
    });
    return { status: "uebersprungen", aufgabeId: id, grund: "basis-unveraendert" };
  }

  /* Atomarer Übergang auf `laeuft` unter Sperre — verhindert Doppelstarts durch parallele Ticks. */
  const beansprucht = await mitStateSperre(async () => {
    const s2 = await stateLesen(store);
    const a2 = istObjekt(s2.aufgaben[key]) ? s2.aufgaben[key] : null;
    if (!a2 || a2.zustand !== "wartet_debounce") return false;
    a2.aufgabeId = id;
    a2.basis = pruef.basis;
    a2.entwurfHash = pruef.entwurfHash;
    a2.zustand = "laeuft";
    a2.aktualisiertMs = jetztMs;
    a2.aktualisiertAm = jetzt.toISOString();
    s2.aufgaben[key] = a2;
    await stateSchreiben(store, s2);
    return true;
  });
  if (!beansprucht) return { status: "uebersprungen", aufgabeId: id, grund: "laeuft-bereits" };

  const planerOpt = {
    freigabe: true,
    sollOrientiert: true,
    knopf: false,
    teilplan: teilplan !== false,
    alternativen: alternativen !== false,
    ...(Number.isInteger(aufwand) ? { aufwand } : {}),
    ...(berichtWunschAn() ? { berichtWunsch: true } : {}),
  };

  const abschliessen = async (erg) => {
    const abschlussZeit = direkt ? jetzt : new Date();
    const abschlussMs = abschlussZeit.getTime();
    let mitNach;
    try { mitNach = await bestandLesenStreng(store, raum); } catch { mitNach = null; }
    const rohNach = mitNach && mitNach.bestand ? mandantImBestand(mitNach.bestand, mandantId) : null;
    const tarifKNach = rohNach ? await tarifKontextLaden(store, raum, mandantId) : null;
    const pruefNach = rohNach && tarifKNach && tarifKNach.ok
      ? standFuerAutoPruefen(rohNach, ym, betriebstag(abschlussZeit), { kundenOverride: tarifKNach.kundenOverride, durchsetzung: tarifKNach.modus })
      : null;

    /* Zweite Versionsprüfung: Wurde der Plan während der Berechnung geändert → Ergebnis verwerfen (`veraltet`). */
    if (!pruefNach || !pruefNach.ok || pruefNach.basis !== pruef.basis || pruefNach.entwurfHash !== pruef.entwurfHash) {
      await setzeZustand((a2) => {
        a2.zustand = "veraltet";
        a2.letzterFehler = "seit-vorschlag-geaendert";
        a2.aktualisiertMs = abschlussMs;
        a2.aktualisiertAm = abschlussZeit.toISOString();
        if (pruefNach && pruefNach.ok && pruefNach.basis !== pruef.basis) {
          a2.zustand = "wartet_debounce";
          a2.faelligAb = abschlussMs;
        }
      });
      return { zustand: "veraltet", code: "seit-vorschlag-geaendert", status: 409, daten: null };
    }

    const r = istObjekt(erg) ? erg.planer : null;
    if (!r || (r.status !== "ok" && r.status !== "teilplan")) {
      const st = r && r.status === "nicht_planungsreif" ? "nicht_bereit" : r && r.status === "pausiert" ? "pausiert" : "fehler";
      const code = r && r.grund ? String(r.grund) : "vorschlag-ungueltig";
      await setzeZustand((a2) => {
        a2.zustand = st;
        a2.letzterZustand = st;
        if (st === "nicht_bereit") {
          a2.letzteFertigeBasis = pruef.basis;
          a2.letzterEntwurfHash = pruef.entwurfHash;
        }
        a2.letzterFehler = code;
        a2.voraussetzungen = r && Array.isArray(r.voraussetzungen) ? r.voraussetzungen : [];
        a2.aktualisiertMs = abschlussMs;
        a2.aktualisiertAm = abschlussZeit.toISOString();
      });
      return { zustand: st === "nicht_bereit" ? "fertig" : "fehlgeschlagen", code, status: 422, daten: null };
    }

    let bericht = erg && erg.bericht ? erg.bericht : null;
    if (!bericht && !erg?.berichtFehler) {
      try { bericht = mitTagesdatum(heute, () => erfuellungsbericht(pruefNach.m, r, { wunsch: berichtWunschAn() })); } catch { bericht = null; }
    }
    const { key: refKey, satz } = await entwurfSpeichern(store, {
      raum, mandantId, ym, aufgabeId: id, basis: pruef.basis, entwurfHash: pruef.entwurfHash,
      ausloeser: aufgabe.ausloeser, ergebnis: r, bericht, reife: pruefNach.reife, jetztMs: abschlussMs,
    });
    const endZustand = r.status === "teilplan" ? "teilplan_bereit" : "entwurf_bereit";
    await setzeZustand((a2) => {
      a2.zustand = endZustand;
      a2.letzterZustand = endZustand;
      a2.letzteFertigeBasis = pruef.basis;
      a2.letzterEntwurfHash = pruef.entwurfHash;
      a2.ergebnisRef = refKey;
      a2.letzterFehler = null;
      a2.versuche = 0;
      a2.gesetztAnzahl = satz.gesetzt.length;
      a2.offenAnzahl = satz.offen.length;
      a2.aktualisiertMs = abschlussMs;
      a2.aktualisiertAm = abschlussZeit.toISOString();
    });
    return { zustand: "fertig", code: null, status: 200, daten: { ok: true, aufgabeId: id, zustand: endZustand, ym } };
  };

  if (direkt) {
    /* Gleiche globale Übernahmekappe wie im Rechenworker (planer-rechenworker.mjs), damit Auto-Entwürfe > 2.000 MA nie unübernehmbar sind. */
    const r = mitTagesdatum(heute, () => planerEinstieg(pruef.m, ym, { ...planerOpt, maxEinteilungen: PLANER_EINTEILUNGEN_HOECHST, heute }));
    let bericht = null;
    let berichtFehler = false;
    if (r && (r.status === "ok" || r.status === "teilplan")) {
      try { bericht = mitTagesdatum(heute, () => erfuellungsbericht(pruef.m, r, { wunsch: berichtWunschAn() })); } catch { berichtFehler = true; }
    }
    const erg = await abschliessen({ planer: r, bericht, berichtFehler });
    return { status: erg.zustand === "fertig" ? (r.status === "teilplan" ? "teilplan_bereit" : "entwurf_bereit") : erg.zustand, aufgabeId: id, ergebnis: r, bericht };
  }

  const besitz = Object.freeze({ raum: String(raum), mandantId: String(mandantId), wer: "system:auto" });
  const st = auftragStarten({
    art: "vorschlag",
    besitz,
    m: pruef.m,
    ym,
    heute,
    basis: pruef.basis,
    optionen: planerOpt,
    prioritaet: "auto",
    abschluss: abschliessen,
  });
  if (!st.ok) {
    let endZustand = "wartet_debounce";
    await mitStateSperre(async () => {
      const s2 = await stateLesen(store);
      const a2 = istObjekt(s2.aufgaben[key]) ? s2.aufgaben[key] : null;
      if (!a2 || a2.zustand !== "laeuft" || a2.aufgabeId !== id) return;
      a2.versuche = (Number(a2.versuche) || 0) + 1;
      a2.letzterFehler = st.code || "planer-ausgelastet";
      a2.zustand = a2.versuche >= AUTO_STANDARD.maxVersuche ? "fehler" : "wartet_debounce";
      a2.faelligAb = jetztMs + AUTO_STANDARD.fehlerPauseMs;
      a2.aktualisiertMs = jetztMs;
      a2.aktualisiertAm = jetzt.toISOString();
      endZustand = a2.zustand;
      s2.aufgaben[key] = a2;
      await stateSchreiben(store, s2);
    });
    return { status: endZustand, code: st.code || "planer-ausgelastet", aufgabeId: id };
  }
  /* Nur auf `eingereiht` setzen, falls der schnelle Worker nicht bereits fertig abgeschlossen hat. */
  await mitStateSperre(async () => {
    const s2 = await stateLesen(store);
    const a2 = istObjekt(s2.aufgaben[key]) ? s2.aufgaben[key] : null;
    if (!a2 || a2.zustand !== "laeuft" || a2.aufgabeId !== id) return;
    a2.zustand = "eingereiht";
    a2.poolAuftragId = st.auftragId;
    a2.aktualisiertMs = jetztMs;
    a2.aktualisiertAm = jetzt.toISOString();
    s2.aufgaben[key] = a2;
    await stateSchreiben(store, s2);
  });
  return { status: "eingereiht", aufgabeId: id, poolAuftragId: st.auftragId };
}

/**
 * Ein Durchgang des autonomen Schedulers: arbeitet alle fälligen Aufgaben ab.
 * Kein offener Browser oder Benutzersitzung erforderlich.
 * @param {any} store
 * @param {{ jetzt?: Date, direkt?: boolean, maxAufgaben?: number, teilplan?: boolean, alternativen?: boolean, aufwand?: number, abbruch?: () => boolean }} [opt]
 */
export async function planerAutoLauf(store, { jetzt = new Date(), direkt = false, maxAufgaben = 5, teilplan = true, alternativen = true, aufwand, abbruch = () => false } = {}) {
  if (abbruch()) return { verarbeitet: 0, ergebnisse: [] };
  const jetztMs = jetzt.getTime();
  const state = await mitStateSperre(() => stateLesen(store));
  const faellig = Object.entries(state.aufgaben)
    .filter(([, a]) => istObjekt(a) && a.zustand === "wartet_debounce" && (Number(a.faelligAb) || 0) <= jetztMs)
    .sort((a, b) => (Number(a[1].faelligAb) || 0) - (Number(b[1].faelligAb) || 0))
    .slice(0, Math.max(1, maxAufgaben));

  const ergebnisse = [];
  for (const [key, aufgabe] of faellig) {
    if (abbruch()) break;
    const r = await aufgabeAusfuehren(store, key, aufgabe, { jetzt, direkt, teilplan, alternativen, aufwand });
    ergebnisse.push({ key, ...r });
  }
  return { verarbeitet: ergebnisse.length, ergebnisse };
}

/**
 * Zeitplan-Sweep über alle Räume/Betriebe mit explizitem Opt-in `planerModus === "automatisch"`.
 * Betriebe im Standardmodus (`"knopfdruck"`) oder `"aus"` werden nie vorgemerkt.
 * Bereits laufende, wartende oder für dieselbe `(basis, entwurfHash)` abgeschlossene Aufgaben bleiben unberührt.
 */
export async function planerAutoSweep(store, { raeume = [], jetzt = new Date(), horizontMonate = AUTO_STANDARD.horizontMonate } = {}) {
  if ((/** @type {boolean} */ (PLANER_AN)) !== true) return { vorgemerkt: 0, monate: [] };
  const heute = betriebstag(jetzt);
  const jetztMs = jetzt.getTime();
  const monate = autoHorizontMonate(heute.slice(0, 7), horizontMonate);
  let vorgemerkt = 0;
  for (const raum of raeume) {
    let mit;
    try { mit = await bestandLesenStreng(store, raum); } catch { continue; }
    const mandanten = mit && mit.bestand && Array.isArray(mit.bestand.mandanten) ? mit.bestand.mandanten : [];
    for (const m of mandanten) {
      if (!istObjekt(m) || m.id === undefined || m.id === null) continue;
      if (planerModusWirksam(m.einstellungen, true) !== "automatisch") continue;
      if (!(await vertragLaufendFuerHintergrund(store, raum, m.id, heute))) continue;
      const tarifK = await tarifKontextLaden(store, raum, m.id);
      if (!tarifK.ok) continue;
      for (const ym of monate) {
        const pruef = standFuerAutoPruefen(m, ym, heute, { kundenOverride: tarifK.kundenOverride, durchsetzung: tarifK.modus });
        if (!pruef.ok) continue;
        const neu = await aufgabeEinreihenWennNoetig(store, {
          raum,
          mandantId: m.id,
          ym,
          basis: pruef.basis,
          entwurfHash: pruef.entwurfHash,
          ausloeser: pruef.reife && pruef.reife.bereit ? "reife_erreicht" : "zeitplan",
          jetztMs,
          debounceMs: 0,
          debounceErneuern: false,
        });
        if (neu) vorgemerkt++;
      }
    }
  }
  return { vorgemerkt, monate };
}

/**
 * Nach erfolgreichem Speichern eines Bestands (`PUT /api/bestand`): merkt geänderte oder neu
 * freigeschaltete Horizonte persistent vor — ausschließlich bei explizitem Opt-in `automatisch`.
 * @param {any} store
 * @param {{ raum?: string, vorherBestand?: any, nachherBestand?: any, mandantId?: string | number | null, jetzt?: Date, horizontMonate?: number, env?: NodeJS.ProcessEnv }} [opt]
 */
export async function planerAutoNachSpeichern(store, {
  raum,
  vorherBestand = null,
  nachherBestand = null,
  mandantId = null,
  jetzt = new Date(),
  horizontMonate = AUTO_STANDARD.horizontMonate,
  env = process.env,
} = {}) {
  if (!store || !raum || !planerAutoSchedulerAn(env) || (/** @type {boolean} */ (PLANER_AN)) !== true) {
    return { vorgemerkt: 0 };
  }
  const nachListe = nachherBestand && Array.isArray(nachherBestand.mandanten) ? nachherBestand.mandanten : [];
  if (!nachListe.length) return { vorgemerkt: 0 };
  const heute = betriebstag(jetzt);
  const jetztMs = jetzt.getTime();
  const monate = autoHorizontMonate(heute.slice(0, 7), horizontMonate);
  const debounceMs = debounceAusEnv(env);
  let vorgemerkt = 0;

  for (const mNeu of nachListe) {
    if (!istObjekt(mNeu) || mNeu.id === undefined || mNeu.id === null) continue;
    if (mandantId !== null && mandantId !== undefined && String(mNeu.id) !== String(mandantId)) continue;
    if (planerModusWirksam(mNeu.einstellungen, true) !== "automatisch") continue;
    if (!(await vertragLaufendFuerHintergrund(store, raum, mNeu.id, heute))) continue;
    const tarifK = await tarifKontextLaden(store, raum, mNeu.id);
    if (!tarifK.ok) continue;
    const mAlt = vorherBestand ? mandantImBestand(vorherBestand, mNeu.id) : null;
    for (const ym of monate) {
      const pruefNeu = standFuerAutoPruefen(mNeu, ym, heute, { kundenOverride: tarifK.kundenOverride, durchsetzung: tarifK.modus });
      if (!pruefNeu.ok) continue;
      const pruefAlt = mAlt ? standFuerAutoPruefen(mAlt, ym, heute, { kundenOverride: tarifK.kundenOverride, durchsetzung: tarifK.modus }) : null;
      if (pruefAlt && pruefAlt.ok && pruefAlt.basis === pruefNeu.basis && pruefAlt.entwurfHash === pruefNeu.entwurfHash) continue;
      const ausloeser = (!pruefAlt || !pruefAlt.ok) && pruefNeu.reife && pruefNeu.reife.bereit ? "reife_erreicht" : "aenderung";
      const neu = await aufgabeEinreihenWennNoetig(store, {
        raum,
        mandantId: mNeu.id,
        ym,
        basis: pruefNeu.basis,
        entwurfHash: pruefNeu.entwurfHash,
        ausloeser,
        jetztMs,
        debounceMs,
        debounceErneuern: true,
      });
      if (neu) vorgemerkt++;
    }
  }
  return { vorgemerkt };
}

/** Status und gespeicherter Auto-Entwurf für die Oberfläche (`GET /api/planer-auto-status`). */
export async function planerAutoStatusAbrufen({ store, sitzung, ym, jetzt = new Date() }) {
  if (!MONAT.test(String(ym || ""))) return { status: 400, daten: { ok: false, code: "monat-ungueltig", fehler: "monat-ungueltig" } };
  const mit = await bestandLesenStreng(store, sitzung.bestand);
  const roh = mit && mit.bestand ? eigenerMandant(mit.bestand, sitzung) : null;
  if (!roh) return { status: 404, daten: { ok: false, code: "betrieb-unbekannt", fehler: "betrieb-unbekannt" } };
  const heute = betriebstag(jetzt);
  const [j, mo] = ym.split("-").map(Number);
  const reife = planungsreife(roh, { von: `${ym}-01`, bis: `${ym}-${pad(dim_(j, mo - 1))}`, heute });
  const modus = planerModusWirksam(roh.einstellungen, (/** @type {boolean} */ (PLANER_AN)) === true);
  const state = await stateLesen(store);
  const key = aufgabenSchluessel(sitzung.bestand, roh.id, ym);
  const aufgabe = istObjekt(state.aufgaben[key]) ? state.aufgaben[key] : null;
  const erwarteterRef = entwurfKey(sitzung.bestand, roh.id, ym);
  let entwurf = null;
  if (aufgabe && aufgabe.ergebnisRef === erwarteterRef) {
    try {
      const kandidat = await store.get(aufgabe.ergebnisRef, { type: "json" });
      if (entwurfGehoertZu(kandidat, sitzung.bestand, roh.id, ym)) entwurf = kandidat;
    } catch { entwurf = null; }
  }
  const ziel = entwurfsziel(roh, ym);
  const eg = ziel ? entwurfGrundlage(roh, ym, heute) : null;
  const rechen = planerRechenstandAus(eg ? eg.sicht : roh, { an: modulBerichtigungAn() });
  const basisAktuell = vorschlagBasis(rechen.m, ym);
  const entwurfHashAktuell = eg ? entwurfHashVon(eg.roh, ym) : null;
  const aktuell = !!(entwurf && basisAktuell && entwurf.basis === basisAktuell
    && (entwurf.entwurfHash ?? null) === entwurfHashAktuell);
  return {
    status: 200,
    daten: {
      ok: true,
      ym,
      modus,
      entwurfZiel: ziel ? "entwurf" : "plan",
      reife: { urteil: reife.urteil, bereit: reife.bereit, luecken: reife.luecken, zaehler: reife.zaehler },
      aufgabe: aufgabe ? {
        aufgabeId: aufgabe.aufgabeId || null,
        zustand: aufgabe.zustand,
        ausloeser: aufgabe.ausloeser,
        faelligAb: aufgabe.faelligAb || null,
        letzterFehler: aufgabe.letzterFehler || null,
        gesetztAnzahl: aufgabe.gesetztAnzahl ?? null,
        offenAnzahl: aufgabe.offenAnzahl ?? null,
        aktualisiertAm: aufgabe.aktualisiertAm || null,
        voraussetzungen: Array.isArray(aufgabe.voraussetzungen) ? aufgabe.voraussetzungen : [],
      } : null,
      entwurf: entwurf ? { ...entwurf, aktuell } : null,
    },
  };
}

/**
 * Kontrollierte Übernahme eines gespeicherten Auto-Entwurfs (`POST /api/planer-auto-uebernehmen`).
 * - Ohne `bestaetigt: true`: nur Prüfung (Dry-Run), nichts geschrieben.
 * - Mit `bestaetigt: true`: unter Raumsperre, mit Optimistic Lock (`aufgabeId`, `basis`, `entwurfHash`, `etag`)
 *   und denselben Regel-/Sichtbarkeits-/Entwurfsprüfungen wie `/api/planer-uebernahme`, atomar in EINEM
 *   `bestandSchreiben` (inkl. Rückgängig-Datensatz `pu-...`).
 */
export async function planerAutoUebernehmen({ store, sitzung, rumpf, jetzt = new Date(), shadowErfasst = false }) {
  if (!planerAktionErlaubt(sitzung)) return autoFehler("keine-berechtigung");
  if ((/** @type {boolean} */ (PLANER_AN)) !== true) return autoFehler("planer-nicht-freigegeben");
  const erlaubt = ["ym", "aufgabeId", "basis", "entwurfHash", "bestaetigt", "auswahl"];
  if (!istObjekt(rumpf) || Object.keys(rumpf).some((k) => !erlaubt.includes(k))) return autoFehler("anfrage-ungueltig");
  if (typeof rumpf.ym !== "string" || !MONAT.test(rumpf.ym)) return autoFehler("monat-ungueltig");
  if (typeof rumpf.aufgabeId !== "string" || !AUTO_AUFGABE_ID.test(rumpf.aufgabeId)) return autoFehler("anfrage-ungueltig");
  if (typeof rumpf.basis !== "string" || !SHA256_HASH.test(rumpf.basis)) return autoFehler("anfrage-ungueltig");
  if (hat(rumpf, "entwurfHash") && rumpf.entwurfHash !== null
    && (typeof rumpf.entwurfHash !== "string" || !SHA256_HASH.test(rumpf.entwurfHash))) {
    return autoFehler("anfrage-ungueltig");
  }
  if (hat(rumpf, "bestaetigt") && typeof rumpf.bestaetigt !== "boolean") return autoFehler("anfrage-ungueltig");

  const ym = rumpf.ym;
  const bestaetigt = rumpf.bestaetigt === true;
  const kontext = kontextAus(sitzung, jetzt, bestaetigt);
  const heute = betriebstag(jetzt);
  const raum = String(sitzung.bestand);

  return unterRaumsperre(raum, async () => {
    const mit = await bestandLesenStreng(store, raum);
    const m = mit && mit.bestand ? eigenerMandant(mit.bestand, sitzung) : null;
    if (!m || (typeof m.id !== "string" && typeof m.id !== "number")) return autoFehler("betrieb-unbekannt");

    const key = aufgabenSchluessel(raum, m.id, ym);
    const erwarteterRef = entwurfKey(raum, m.id, ym);
    const state = await mitStateSperre(() => stateLesen(store));
    const aufgabe = istObjekt(state.aufgaben[key]) ? state.aufgaben[key] : null;
    if (!aufgabe || aufgabe.ergebnisRef !== erwarteterRef) return autoFehler("entwurf-unbekannt");

    let entwurf = null;
    try { entwurf = await store.get(erwarteterRef, { type: "json" }); } catch { entwurf = null; }
    if (!entwurfGehoertZu(entwurf, raum, m.id, ym)) return autoFehler("entwurf-unbekannt");
    if (entwurf.uebernommen === true) return autoFehler("bereits-uebernommen");
    if (entwurf.aufgabeId !== rumpf.aufgabeId || entwurf.basis !== rumpf.basis) return autoFehler("seit-vorschlag-geaendert");
    if (hat(rumpf, "entwurfHash") && (rumpf.entwurfHash ?? null) !== (entwurf.entwurfHash ?? null)) {
      return autoFehler("seit-vorschlag-geaendert");
    }

    const vErg = vorschlagAusEntwurf(entwurf, ym);
    if (vErg.code) return autoFehler(vErg.code);
    const aErg = auswahlAusEntwurf(rumpf.auswahl, vErg.gesetzt);
    if (aErg.code) return autoFehler(aErg.code);
    const { vorschlag } = vErg;
    const { auswahl } = aErg;

    if (monatAbgeschlossen(m, ym)) return autoFehler("monat-abgeschlossen");
    let pause = true;
    try { pause = kiSteuerungUnlesbar(m.einstellungen) || kiPauseAktiv(m.einstellungen); } catch { pause = true; }
    if (pause) return autoFehler("planer-pausiert");
    if (kiPlanerEntscheidung(m.einstellungen) !== "OK") return autoFehler("planer-im-betrieb-aus");
    if (planerModusWirksam(m.einstellungen, true) !== "automatisch") return autoFehler("nicht-automatisch");
    const tarifK = await tarifKontextLaden(store, raum, m.id);
    if (!tarifK.ok) {
      return { status: 503, daten: { ok: false, code: "TARIFPRUEFUNG_NICHT_VERFUEGBAR", fehler: "Die Tarifprüfung ist derzeit nicht verfügbar." } };
    }
    const tarifPruef = pruefeTarifZugriff({
      betrieb: m,
      funktionsNr: "R12",
      stichtag: heute,
      kundenOverride: tarifK.kundenOverride,
      durchsetzung: tarifK.modus,
    });
    if (tarifPruef.blockiert) {
      const f = tarifFehlerAntwort(tarifPruef);
      return { status: f.status, daten: f.koerper };
    }
    if (tarifPruef.waereBlockiert && !shadowErfasst) {
      await tarifShadowErfassen(tarifPruef, { art: "schreiben", pfad: "/api/planer-auto-uebernehmen", rolle: sitzung.rolle || null });
    }

    const ziel = entwurfsziel(m, ym);
    const tage = auswahl.map((x) => x.datum);
    const ev = ziel ? entwurfVorbereiten(m, ym, tage, heute, personDerSitzung(sitzung)) : null;
    if (ev && ev.grund) return autoFehler(ev.grund);
    const aktuellEntwurfHash = ev ? entwurfHashVon(ev.roh, ym) : null;
    if ((entwurf.entwurfHash ?? null) !== aktuellEntwurfHash) return autoFehler("seit-vorschlag-geaendert");
    if (!ziel) {
      const sg = planerSichtbarGrund(m, tage, heute);
      if (sg) return autoFehler(sg.grund, sg.hinweis ? { hinweis: sg.hinweis } : {});
    }

    const rechen = planerRechenstandAus(ev ? ev.sicht : m, { an: modulBerichtigungAn() });
    const mr = rechen.m;
    const poolBesitz = Object.freeze({
      raum,
      mandantId: String(m.id),
      wer: sitzung.person !== null && sitzung.person !== undefined ? `p:${sitzung.person}` : `r:${sitzung.rolle}`,
    });

    if (!bestaetigt) {
      await nachgeben();
      const p = /** @type {any} */ (await uebernahmeImPoolRechnen({
        art: "uebernahme-pruefen", besitz: poolBesitz, m: mr, ym, heute,
        vorschlag, auswahl, kontext,
      }));
      if (!p.ok) return autoFehler(p.grund, abgelehntAus(p));
      return {
        status: 200,
        daten: {
          ok: true,
          geprueft: true,
          geschrieben: false,
          ym,
          aufgabeId: entwurf.aufgabeId,
          basis: entwurf.basis,
          entwurfHash: aktuellEntwurfHash,
          teilplan: entwurf.teilplan === true,
          ziel: ziel ? "entwurf" : "plan",
          anzahl: p.eintraege.length,
        },
      };
    }

    await nachgeben();
    const r = /** @type {any} */ (await uebernahmeImPoolRechnen({
      art: "uebernahme-anwenden", besitz: poolBesitz, m: mr, ym, heute,
      vorschlag, auswahl, kontext,
    }));
    if (!r.ok) return autoFehler(r.grund, abgelehntAus(r));
    await nachgeben();

    const id = `pu-${randomBytes(16).toString("hex")}`;
    let neuM, satz;
    if (ev) {
      const pe = patchInEntwurf(ev.roh, ym, r.patch, {
        herkunft: KI_HERKUNFT.vorschlag,
        am: kontext.jetzt,
        von: ev.von,
        version: ziel.version,
        heute,
      });
      if (!pe.ok) return autoFehler(pe.grund);
      neuM = pe.mandant;
      satz = {
        id,
        vorschlag: entwurf.aufgabeId,
        ...r.rueckgaengig,
        ziel: ZIEL_ENTWURF,
        version: ziel.version,
        entwurfVorher: pe.vorher,
        aufbewahrenBis: aufbewahrenBis(ym),
      };
    } else {
      const pa = patchAnwenden(m, r.patch);
      if (!pa.ok) return autoFehler("anwendung-fehlgeschlagen");
      neuM = planerAenderungen(pa.mandant, r.aenderungen);
      satz = { id, vorschlag: entwurf.aufgabeId, ...r.rueckgaengig, aufbewahrenBis: aufbewahrenBis(ym) };
    }
    neuM = planerProtokoll(neuM, r.protokoll, heute, false);
    if (!neuM) return autoFehler("protokoll-voll");
    const rest = rueckgaengigFaellig(neuM, heute, { abgeschlossen: (x) => monatAbgeschlossen(neuM, x) }).rest;
    const saetze = [...rest, satz].sort((x, y) => String(x.am).localeCompare(String(y.am)));
    let verdraengt = 0;
    while (saetze.length > RUECKGAENGIG_GRENZE.saetze) { saetze.shift(); verdraengt += 1; }
    neuM = { ...neuM, [RUECKGAENGIG_FELD]: saetze };

    const w = await planerSchreiben(store, raum, mit, m, neuM, "Planvorschlag-Auto",
      (x) => rueckgaengigListe(x).some((s) => s.id === id), sitzung);
    if (!w.ok) return autoFehler(w.code);

    const jetztMs = jetzt.getTime();
    try {
      await mitStateSperre(async () => {
        await store.setJSON(erwarteterRef, {
          ...entwurf,
          uebernommen: true,
          uebernommenAm: kontext.jetzt,
          uebernahmeId: id,
          uebernommenAnzahl: r.protokoll.anzahl,
        });
        const s2 = await stateLesen(store);
        const a2 = istObjekt(s2.aufgaben[key]) ? s2.aufgaben[key] : null;
        if (a2 && a2.ergebnisRef === erwarteterRef && a2.aufgabeId === entwurf.aufgabeId) {
          a2.zustand = "uebernommen";
          a2.letzterZustand = "uebernommen";
          a2.uebernahmeId = id;
          a2.uebernommenAm = kontext.jetzt;
          a2.uebernommenAnzahl = r.protokoll.anzahl;
          a2.aktualisiertMs = jetztMs;
          a2.aktualisiertAm = kontext.jetzt;
          s2.aufgaben[key] = a2;
          await stateSchreiben(store, s2);
        }
      });
    } catch {
      /* Die Übernahme ist atomar im Bestand gesichert; ein Fehler am Metadaten-Vermerk
         verursacht keinen zweiten Eintrag, da die geänderte Basis jede Wiederholung sperrt. */
    }

    return {
      status: 200,
      daten: {
        ok: true,
        geschrieben: true,
        ym,
        aufgabeId: entwurf.aufgabeId,
        uebernahme: id,
        anzahl: r.protokoll.anzahl,
        zeitraum: r.protokoll.zeitraum,
        ziel: ziel ? "entwurf" : "plan",
        rueckgaengigBis: satz.aufbewahrenBis,
        rueckgaengigVerdraengt: verdraengt,
        mitteilungen: {
          versandt: false,
          planFreigegeben: r.mitteilungen.planFreigegeben,
          betroffenePersonen: r.mitteilungen.betroffenePersonen,
        },
        etag: w.stand,
      },
    };
  });
}

/** Explizites Anstoßen eines persistenten Auto-Laufs (`POST /api/planer-auto-ausloesen`). */
export async function planerAutoAusloesen({ store, sitzung, rumpf, jetzt = new Date() }) {
  if (!istObjekt(rumpf) || Object.keys(rumpf).some((k) => k !== "ym") || !MONAT.test(String(rumpf.ym || ""))) {
    return { status: 400, daten: { ok: false, code: "anfrage-ungueltig", fehler: "anfrage-ungueltig" } };
  }
  const mit = await bestandLesenStreng(store, sitzung.bestand);
  const roh = mit && mit.bestand ? eigenerMandant(mit.bestand, sitzung) : null;
  if (!roh) return { status: 404, daten: { ok: false, code: "betrieb-unbekannt", fehler: "betrieb-unbekannt" } };
  if (planerModusWirksam(roh.einstellungen, (/** @type {boolean} */ (PLANER_AN)) === true) !== "automatisch") {
    return { status: 409, daten: { ok: false, code: "nicht-automatisch", fehler: "nicht-automatisch" } };
  }
  const ym = rumpf.ym;
  const r = await planerAutoVormerken(store, { raum: sitzung.bestand, mandantId: roh.id, monate: [ym], ausloeser: "manuell", jetztMs: jetzt.getTime(), debounceMs: 0 });
  return { status: 202, daten: { ok: true, ym, vorgemerkt: r.vorgemerkt, zustand: "wartet_debounce" } };
}

let SCHEDULER_TIMER = null;
let SCHEDULER_START_TIMER = null;
let SCHEDULER_LAEUFT = false;
let SCHEDULER_GESTOPPT = false;
/** @type {Promise<void> | null} */
let SCHEDULER_AKTIVER_LAUF = null;

/** Startet den restart-festen Hintergrund-Scheduler (Erholung + Raum-Sweep + Ausführungstakt).
 * @param {any} store
 * @param {{ taktMs?: number, sweepTaktMs?: number, env?: NodeJS.ProcessEnv }} [opt]
 */
export function planerAutoSchedulerStarten(store, { taktMs, sweepTaktMs, env = process.env } = {}) {
  if (SCHEDULER_TIMER || SCHEDULER_START_TIMER || !planerAutoSchedulerAn(env)) return false;
  const wirksamTaktMs = Number.isInteger(taktMs) && taktMs >= 200 ? taktMs : taktAusEnv(env);
  const wirksamSweepMs = Number.isInteger(sweepTaktMs) && sweepTaktMs >= 200 ? sweepTaktMs : sweepTaktAusEnv(env);
  SCHEDULER_GESTOPPT = false;
  let erholtFertig = false;
  let letzterSweepMs = 0;

  const tick = () => {
    if (SCHEDULER_LAEUFT || SCHEDULER_GESTOPPT || !planerAutoSchedulerAn(env)) return Promise.resolve();
    SCHEDULER_LAEUFT = true;
    /** @type {Promise<void>} */
    let lauf;
    lauf = (async () => {
      try {
        if (!erholtFertig) {
          await planerAutoErholen(store);
          erholtFertig = true;
        }
        if (!SCHEDULER_GESTOPPT && Date.now() - letzterSweepMs >= wirksamSweepMs) {
          letzterSweepMs = Date.now();
          const raeume = await raeumeAuflisten(store);
          if (raeume.length && !SCHEDULER_GESTOPPT) await planerAutoSweep(store, { raeume, jetzt: new Date() });
        }
        if (!SCHEDULER_GESTOPPT) await planerAutoLauf(store, { direkt: false, abbruch: () => SCHEDULER_GESTOPPT });
      } catch (e) {
        console.error("Autonome Dienstplanung fehlgeschlagen:", e && e.message ? e.message : e);
      } finally {
        SCHEDULER_LAEUFT = false;
        if (SCHEDULER_AKTIVER_LAUF === lauf) SCHEDULER_AKTIVER_LAUF = null;
      }
    })();
    SCHEDULER_AKTIVER_LAUF = lauf;
    return lauf;
  };

  SCHEDULER_START_TIMER = setTimeout(() => {
    SCHEDULER_START_TIMER = null;
    tick();
  }, Math.min(500, wirksamTaktMs));
  SCHEDULER_START_TIMER.unref();
  SCHEDULER_TIMER = setInterval(tick, wirksamTaktMs);
  SCHEDULER_TIMER.unref();
  return true;
}

/** Wartet auf einen ggf. noch laufenden Scheduler-Durchgang (wirft niemals). */
export function planerAutoSchedulerDrain() {
  return SCHEDULER_AKTIVER_LAUF ?? Promise.resolve();
}

export function planerAutoSchedulerStoppen() {
  SCHEDULER_GESTOPPT = true;
  if (SCHEDULER_START_TIMER) { clearTimeout(SCHEDULER_START_TIMER); SCHEDULER_START_TIMER = null; }
  if (SCHEDULER_TIMER) { clearInterval(SCHEDULER_TIMER); SCHEDULER_TIMER = null; }
  return planerAutoSchedulerDrain();
}
