/* ==========================================================================
   VERTRAGSANNAHME UND DIGITALE KÜNDIGUNG (Betreiberbeschluss 11.12.2026 Nr. 75, B-25) — BIBLIOTHEK samt Ablage, dunkel

   Die Leitung eines Betriebs vermerkt elektronisch ihre Zustimmung zu AGB und AVV in einer bestimmten Fassung (Kennung
   und SHA-256 je Dokument) oder erklärt die Kündigung. Beides wird als Kette mit Hashwerten nur angehängt, nie geändert
   oder gelöscht (Manipulationsanzeige, kein Schutz gegen einen Schreiber mit Zugriff auf die Ablage). Je Eintrag: Art,
   Zeitpunkt, Kennung der Person, Erklärung der Vertretungsberechtigung. Ob diese Selbsterklärung als Prüfung genügt, ist
   nicht entschieden.

   Der ganze Weg (Zustimmen und Kündigen) öffnet erst, wenn eine echte, platzhalterfreie und
   SHA-256-verifizierte Unterlagenfassung über server/lib/betreiber-freigaben.mjs
   (FREIGEGEBENE_UNTERLAGEN / CENTRIC_FREIGEGEBENE_UNTERLAGEN) freigegeben und
   CENTRIC_VERTRAGSDATEN eingeschaltet ist. Globaler/einzelner Not-Aus schließt sofort.
   Die reine Bibliotheksfunktion `kuendigen`/`kuendigungZuruecknehmen` verändert die Annahmekette;
   `vertragsstatusFuerErklaerung` synchronisiert Eingang und Rücknahme mit dem getrennten
   `vertragsstatus.mjs`-Hashketten-Modell (`aktiv ↔ gekuendigt`). Nichts wird versendet oder gelöscht.

   Ablage: Betreiberablage unter `vertragsannahme:<raum>:<betrieb>`, nicht im Betriebsbestand.
   ========================================================================== */
import { createHash } from "node:crypto";
import { vertragSchluessel } from "./vertragsstatus-ablage.mjs";
import { kuendigungZum, monatsendeVereinbart } from "./vertragslaufzeit.mjs";
import { vertragPruefen, statusWechseln } from "./vertragsstatus.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { freigabeWert, freigabeMeta, freigabeAktiviertAm } from "./betreiber-freigaben-leser.mjs";
import {
  istFreigabeNotAus,
  istPlatzhalterSha256,
  pruefeRechtstextFreigabeReife,
} from "./rechtstext-integritaet.mjs";

export const ANNAHME_HINWEIS = "Die Bestätigung gilt für die bezeichnete Fassung dieses Betriebs. Eine Zustellung ist erst durch einen gesonderten Nachweis belegt.";

export const FREIGEGEBENE_UNTERLAGEN_ENV = "CENTRIC_FREIGEGEBENE_UNTERLAGEN";
export const FREIGEGEBENE_UNTERLAGEN_SNAPSHOT_KEY = "FREIGEGEBENE_UNTERLAGEN";

const DOKUMENT_IDS = ["agb", "avv"];
const NULL_HASH = "0".repeat(64);
const HEX = /^[0-9a-f]{64}$/;
const FASSUNG_FORM = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const standardEnv = () => (typeof process !== "undefined" && process && process.env ? process.env : undefined);
const istVitest = () => Boolean(typeof process !== "undefined" && process && process.env && process.env.VITEST);
/** @param {unknown} x @returns {x is Record<string, any>} */
const istPlainObject = (x) => {
  if (!x || typeof x !== "object" || Array.isArray(x)) return false;
  const proto = Object.getPrototypeOf(x);
  return proto === Object.prototype || proto === null;
};

/** Synthetischer Prüf-Override: nur unter VITEST über unterlagenFuerPruefungen() setzbar. */
/** @type {any} */
let pruefUnterlagenOverride = null;

const dokumenteGueltig = (d) => Array.isArray(d) && d.length === DOKUMENT_IDS.length
  && d.every((x, i) => x && x.id === DOKUMENT_IDS[i] && typeof x.sha256 === "string" && HEX.test(x.sha256));

const dokumenteStrengGueltig = (d) => Array.isArray(d) && d.length === DOKUMENT_IDS.length
  && d.every((x, i) => istPlainObject(x)
    && Object.keys(x).every((k) => k === "id" || k === "sha256")
    && x.id === DOKUMENT_IDS[i]
    && typeof x.sha256 === "string"
    && !istPlatzhalterSha256(x.sha256));

function jsonObjektAusEnvString(roh) {
  const getrimmt = roh.trim();
  if (!getrimmt.startsWith("{")) return { ok: false, wert: null };
  try {
    const parsed = JSON.parse(getrimmt);
    return istPlainObject(parsed) ? { ok: true, wert: parsed } : { ok: false, wert: null };
  } catch {
    return { ok: false, wert: null };
  }
}

/**
 * Validiert die dynamische Freigabe von AGB/AVV (Sperre 12) kryptografisch gegen die
 * tatsächlich ausgelieferten, platzhalterfreien Rechtstexte (rechtstext-integritaet.mjs).
 * Fail-closed `null` bei fehlender Freigabe, Not-Aus, Platzhalter-Hashes, Manifest-Drift,
 * offenen Entwurfs-/Platzhaltermarken oder SHA-256-Abweichung.
 *
 * @param {{ env?: Record<string, string|undefined>, betreiberFreigaben?: any, rechtstextQuelle?: any }} [opt]
 * @returns {{
 *   ok: boolean,
 *   unterlagen: { fassung: string, dokumente: { id: string, sha256: string }[] } | null,
 *   quelle: "notaus"|"snapshot"|"env"|"vitest_override"|"default"|"keine",
 *   code: string,
 *   grund: string|null,
 *   aktiviertAm: string|null,
 *   reife: any,
 * }}
 */
export function freigegebeneUnterlagenPruefen(opt = {}) {
  const stdEnv = standardEnv();
  const env = opt.env !== undefined ? opt.env : stdEnv;
  const meta = freigabeMeta(FREIGEGEBENE_UNTERLAGEN_SNAPSHOT_KEY);
  const aktiviertAm = freigabeAktiviertAm(FREIGEGEBENE_UNTERLAGEN_SNAPSHOT_KEY) ?? null;
  const envRoh = env && typeof env === "object" && Object.hasOwn(env, FREIGEGEBENE_UNTERLAGEN_ENV)
    ? env[FREIGEGEBENE_UNTERLAGEN_ENV]
    : undefined;

  if (meta?.notAus === true || meta?.quelle === "notaus"
    || (env && typeof env === "object" && env.CENTRIC_BETREIBER_FREIGABEN_NOTAUS === "true")) {
    return { ok: false, unterlagen: null, quelle: "notaus", code: "NOT_AUS", grund: "Globaler Not-Aus aktiv.", aktiviertAm, reife: null };
  }
  if (envRoh !== undefined && typeof envRoh === "string" && envRoh.trim() !== "" && istFreigabeNotAus(envRoh)) {
    return { ok: false, unterlagen: null, quelle: "notaus", code: "NOT_AUS", grund: "Not-Aus über CENTRIC_FREIGEGEBENE_UNTERLAGEN aktiv.", aktiviertAm, reife: null };
  }
  if (/** @type {unknown} */ (envRoh) === false) {
    return { ok: false, unterlagen: null, quelle: "notaus", code: "NOT_AUS", grund: "Not-Aus aktiv.", aktiviertAm, reife: null };
  }

  if (pruefUnterlagenOverride !== null && pruefUnterlagenOverride !== undefined) {
    const w = pruefUnterlagenOverride;
    if (istPlainObject(w) && typeof w.fassung === "string" && w.fassung && dokumenteGueltig(w.dokumente)) {
      return {
        ok: true,
        unterlagen: { fassung: w.fassung, dokumente: w.dokumente.map((x) => ({ id: x.id, sha256: x.sha256 })) },
        quelle: "vitest_override",
        code: "OK_VITEST",
        grund: null,
        aktiviertAm: null,
        reife: null,
      };
    }
    return { ok: false, unterlagen: null, quelle: "vitest_override", code: "FORMAT_UNGUELTIG", grund: "Ungültige Prüfunterlagen.", aktiviertAm: null, reife: null };
  }

  /** @type {"snapshot"|"env"|"default"|"keine"} */
  let quelle = "keine";
  /** @type {unknown} */
  let kandidat = null;

  if (opt.betreiberFreigaben !== undefined) {
    const snapRoot = opt.betreiberFreigaben;
    if (istPlainObject(snapRoot)) {
      if (snapRoot.notAus === true) {
        return { ok: false, unterlagen: null, quelle: "notaus", code: "NOT_AUS", grund: "Snapshot-Not-Aus aktiv.", aktiviertAm, reife: null };
      }
      const schalter = istPlainObject(snapRoot.schalter) ? snapRoot.schalter : null;
      if (schalter && Object.hasOwn(schalter, FREIGEGEBENE_UNTERLAGEN_SNAPSHOT_KEY)) {
        const eintrag = schalter[FREIGEGEBENE_UNTERLAGEN_SNAPSHOT_KEY];
        if (eintrag === null || eintrag === undefined || eintrag === "") {
          return { ok: false, unterlagen: null, quelle: "keine", code: "NICHT_GESETZT", grund: "Keine Unterlagenfassung freigegeben.", aktiviertAm, reife: null };
        }
        if (istFreigabeNotAus(eintrag)) {
          return { ok: false, unterlagen: null, quelle: "notaus", code: "DEAKTIVIERT", grund: "Betreiber-Freigabe ist deaktiviert.", aktiviertAm, reife: null };
        }
        if (istPlainObject(eintrag) && (eintrag.notAus === true || eintrag.aktiv === false)) {
          return { ok: false, unterlagen: null, quelle: "notaus", code: "DEAKTIVIERT", grund: "Betreiber-Freigabe ist deaktiviert.", aktiviertAm, reife: null };
        }
        kandidat = istPlainObject(eintrag) && !Object.hasOwn(eintrag, "fassung") && Object.hasOwn(eintrag, "wert")
          ? eintrag.wert
          : eintrag;
        quelle = "snapshot";
      }
    }
    if (quelle === "keine" && typeof envRoh === "string" && envRoh.trim() !== "") {
      const parsed = jsonObjektAusEnvString(envRoh);
      if (!parsed.ok) {
        return { ok: false, unterlagen: null, quelle: "env", code: "FORMAT_UNGUELTIG", grund: "CENTRIC_FREIGEGEBENE_UNTERLAGEN ist kein gültiges JSON-Objekt.", aktiviertAm, reife: null };
      }
      kandidat = parsed.wert;
      quelle = "env";
    }
  } else if (env !== stdEnv) {
    if (meta?.quelle === "snapshot") {
      kandidat = freigabeWert(FREIGEGEBENE_UNTERLAGEN_SNAPSHOT_KEY);
      quelle = "snapshot";
    } else if (typeof envRoh === "string" && envRoh.trim() !== "") {
      const parsed = jsonObjektAusEnvString(envRoh);
      if (!parsed.ok) {
        return { ok: false, unterlagen: null, quelle: "env", code: "FORMAT_UNGUELTIG", grund: "CENTRIC_FREIGEGEBENE_UNTERLAGEN ist kein gültiges JSON-Objekt.", aktiviertAm, reife: null };
      }
      kandidat = parsed.wert;
      quelle = "env";
    } else if (envRoh !== undefined && envRoh !== null && envRoh !== "") {
      return { ok: false, unterlagen: null, quelle: "env", code: "FORMAT_UNGUELTIG", grund: "Ungültiger Typ für CENTRIC_FREIGEGEBENE_UNTERLAGEN.", aktiviertAm, reife: null };
    }
  } else {
    quelle = meta?.quelle === "snapshot" || meta?.quelle === "env" ? meta.quelle : "default";
    kandidat = freigabeWert(FREIGEGEBENE_UNTERLAGEN_SNAPSHOT_KEY);
  }

  if (kandidat === null || kandidat === undefined || kandidat === "") {
    return { ok: false, unterlagen: null, quelle, code: "NICHT_GESETZT", grund: "Keine Unterlagenfassung freigegeben.", aktiviertAm, reife: null };
  }
  if (typeof kandidat === "string") {
    const parsed = jsonObjektAusEnvString(kandidat);
    if (!parsed.ok) {
      return { ok: false, unterlagen: null, quelle, code: "FORMAT_UNGUELTIG", grund: "Freigabe muss ein gültiges Unterlagen-Objekt mit fassung und dokumente sein.", aktiviertAm, reife: null };
    }
    kandidat = parsed.wert;
  }
  if (!istPlainObject(kandidat)) {
    return { ok: false, unterlagen: null, quelle, code: "FORMAT_UNGUELTIG", grund: "Freigabe muss ein Objekt { fassung, dokumente } sein.", aktiviertAm, reife: null };
  }
  if (kandidat.notAus === true || kandidat.aktiv === false) {
    return { ok: false, unterlagen: null, quelle, code: "DEAKTIVIERT", grund: "Unterlagen-Freigabe ist deaktiviert.", aktiviertAm, reife: null };
  }

  const fassung = typeof kandidat.fassung === "string" ? kandidat.fassung.trim() : "";
  if (!fassung || !FASSUNG_FORM.test(fassung)) {
    return { ok: false, unterlagen: null, quelle, code: "FASSUNG_UNGUELTIG", grund: "Fassungskennung fehlt oder entspricht nicht der erlaubten Form.", aktiviertAm, reife: null };
  }
  if (fassung.startsWith("DEMO-")) {
    return { ok: false, unterlagen: null, quelle, code: "DEMO_FASSUNG_UNZULAESSIG", grund: "Eine DEMO-Fassung ist keine freigegebene Vertragsunterlage.", aktiviertAm, reife: null };
  }
  if (!dokumenteStrengGueltig(kandidat.dokumente)) {
    return { ok: false, unterlagen: null, quelle, code: "DOKUMENTE_UNGUELTIG", grund: "Erwartet genau agb und avv mit echten, nicht-trivialen 64-Hex-SHA-256-Prüfsummen.", aktiviertAm, reife: null };
  }

  const reife = pruefeRechtstextFreigabeReife(
    opt.rechtstextQuelle !== undefined ? { rechtstextQuelle: opt.rechtstextQuelle } : undefined,
  );
  if (reife.manifestDrift) {
    return {
      ok: false,
      unterlagen: null,
      quelle,
      code: "MANIFEST_DRIFT",
      grund: reife.driftGruende.join("; ") || "Rechtstext-Manifest weicht vom ausgelieferten Build ab.",
      aktiviertAm,
      reife,
    };
  }
  if (!reife.unterlagenFreigabeReif) {
    return {
      ok: false,
      unterlagen: null,
      quelle,
      code: "PLATZHALTER_OFFEN",
      grund: reife.unterlagenBlockierendeGruende.join("; "),
      aktiviertAm,
      reife,
    };
  }

  for (const dok of kandidat.dokumente) {
    const istDok = reife.dokumente?.[dok.id];
    if (!istDok || !istDok.vorhanden || istDok.bytes <= 0 || istPlatzhalterSha256(istDok.sha256)) {
      return { ok: false, unterlagen: null, quelle, code: "DOKUMENT_UNGUELTIG", grund: `Dokument ${dok.id} fehlt oder hat keinen gültigen SHA-256.`, aktiviertAm, reife };
    }
    if (dok.sha256 !== istDok.sha256) {
      return {
        ok: false,
        unterlagen: null,
        quelle,
        code: "SHA256_ABWEICHUNG",
        grund: `SHA-256 für ${dok.id} stimmt nicht mit der ausgelieferten Rechtstextdatei überein.`,
        aktiviertAm,
        reife,
      };
    }
  }

  if (fassung !== reife.gebauterStand) {
    return { ok: false, unterlagen: null, quelle, code: "FASSUNG_UNGUELTIG",
      grund: "Die Vertragsfassung passt nicht zum veröffentlichten Stand.", aktiviertAm, reife };
  }

  return {
    ok: true,
    unterlagen: {
      fassung,
      dokumente: kandidat.dokumente.map((x) => ({ id: x.id, sha256: x.sha256 })),
    },
    quelle,
    code: "OK",
    grund: null,
    aktiviertAm,
    reife,
  };
}

export function freigegebeneUnterlagen(opt) {
  return freigegebeneUnterlagenPruefen(opt).unterlagen;
}

/** Initialer Auswertungs-Snapshot beim Modulladen; Laufzeitpfade werten freigegebeneUnterlagen() dynamisch aus. */
export const FREIGEGEBENE_UNTERLAGEN = freigegebeneUnterlagen();

/** NUR FÜR PRÜFUNGEN (wie einwilligung.mjs): wirft außerhalb von vitest. */
export function unterlagenFuerPruefungen(wert) {
  if (!istVitest()) throw new Error("unterlagenFuerPruefungen: nur unter vitest");
  pruefUnterlagenOverride = wert ?? null;
}

/* Feste Feldfolge: Der Hash hängt nicht von der Reihenfolge der Schlüssel in der Ablage ab.
   Optionale `nachRuecknahmeNr` wird nur angehängt, wenn sie gesetzt ist — Alt-Einträge ohne sie behalten exakt denselben SHA-256-Hash. */
const hashEintrag = (e) => {
  const felder = [e.nr, e.art, e.am, e.person, e.fassung,
    (e.dokumente || []).map((d) => [d.id, d.sha256]), e.wirksamZum, e.vertretung, e.vorher];
  if (e.preisversion !== undefined) felder.push(["preisversion",e.preisversion]);
  if (e.nachRuecknahmeNr !== undefined) felder.push(e.nachRuecknahmeNr);
  return createHash("sha256").update(JSON.stringify(felder)).digest("hex");
};

const ARTEN = new Set(["annahme", "kuendigung", "kuendigungZuruecknehmen"]);
const nurFelder = (o, erlaubt) => Object.keys(o).every((k) => erlaubt.includes(k));
const FELDER_EINTRAG = ["nr", "art", "am", "person", "fassung", "dokumente", "wirksamZum", "vertretung", "vorher", "hash", "nachRuecknahmeNr", "preisversion"];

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
  if (e.preisversion !== undefined && (e.art !== "annahme" || typeof e.preisversion !== "string" || !e.preisversion.trim())) return false;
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
export function annehmen(kette, { person, am, fassung, dokumente, vertretungsberechtigt, preisversion = null }) {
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
  return { ok: true, kette: anhaengen(kette, { art: "annahme", am, person, ...(preisversion ? {preisversion} : {}), fassung: frei.fassung, dokumente: frei.dokumente, wirksamZum: null }) };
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
  if (vertrag.status === "gekuendigt")
    return absage("SCHON_GEKUENDIGT", "Die Kündigung ist schon erklärt.");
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
  const k = vertrag.vertragsbeginn ? kuendigungZum({ vertragsbeginn: vertrag.vertragsbeginn, jahresAb, zumMonatsende: monatsendeVereinbart(kette) }, heute) : null;
  const eintrag = { art: "kuendigung", am, person, fassung: null, dokumente: [], wirksamZum: k && k.ok ? k.wirksamZum : null };
  if (maxZurueckNr > 0) eintrag.nachRuecknahmeNr = maxZurueckNr;
  return { ok: true, kette: anhaengen(kette, eintrag) };
}

/**
 * § 11: Synchronisiert eine digitale Kündigung oder Kündigungsrücknahme aus der
 * Annahmekette (`vertragsannahme`) in die getrennte `vertragsstatus`-Hashkette
 * (`aktiv ↔ gekuendigt`) mit echtem Eingangsdatum (Europe/Berlin) und wirksamem Enddatum.
 * Rein und idempotent; bei fehlendem `wirksamZum` oder bereits passendem Status erfolgt keine Änderung.
 */
export function vertragsstatusFuerErklaerung(vertrag, kette, { aktion, am, heute, durch }) {
  if (!vertrag) return absage("KEIN_LAUFENDER_VERTRAG", "Für diesen Betrieb ist kein laufender Vertrag erfasst.");
  if (!vertragPruefen(vertrag).ok) return absage("VERTRAG_UNGUELTIG", "Der Vertragsdatensatz ist nicht unversehrt.", 503);
  if (!kettePruefen(kette)) return absage("VERTRAG_UNGUELTIG", "Die gespeicherte Kette ist nicht unversehrt.", 503);
  if (!zeitstempelGueltig(am) || !tagGueltig(heute)) return absage("DATUM", "Kein gültiges Datum.", 422);
  const eingangTag = TAG.test(am) ? am : betriebstag(new Date(am));
  if (aktion === "kuendigen") {
    const offen = offeneKuendigung(kette, vertrag, heute);
    if (!offen || offen.art !== "kuendigung" || !tagGueltig(offen.wirksamZum)) {
      return { ok: true, geaendert: false, vertrag };
    }
    const offenTag = TAG.test(offen.am) ? offen.am : betriebstag(new Date(offen.am));
    if (vertrag.status === "gekuendigt" && vertrag.vertragsendeAm === offen.wirksamZum) {
      return { ok: true, geaendert: false, vertrag };
    }
    if (vertrag.status !== "aktiv") {
      return absage("UEBERGANG", `Kündigungsstatus lässt sich aus „${vertrag.status}“ nicht synchronisieren.`, 409);
    }
    const r = statusWechseln(vertrag, {
      nach: "gekuendigt",
      am: offenTag,
      heute,
      durch,
      vertragsendeAm: offen.wirksamZum,
      vermerk: "Digitale Kuendigung durch Leitung eingegangen",
    });
    return r.ok ? { ok: true, geaendert: true, vertrag: r.vertrag } : r;
  }
  if (aktion === "kuendigungZuruecknehmen") {
    if (vertrag.status === "aktiv") return { ok: true, geaendert: false, vertrag };
    if (vertrag.status !== "gekuendigt") {
      return absage("UEBERGANG", `Kündigungsrücknahme lässt sich aus „${vertrag.status}“ nicht synchronisieren.`, 409);
    }
    if (typeof vertrag.vertragsendeAm === "string" && heute >= vertrag.vertragsendeAm) {
      return absage("STICHTAG_ERREICHT", "Das Vertragsende ist bereits erreicht; die Kündigung kann nicht mehr zurückgenommen werden.");
    }
    const r = statusWechseln(vertrag, {
      nach: "aktiv",
      am: eingangTag,
      heute,
      durch,
      vermerk: "Digitale Kuendigungsruecknahme eingegangen",
    });
    return r.ok ? { ok: true, geaendert: true, vertrag: r.vertrag } : r;
  }
  return { ok: true, geaendert: false, vertrag };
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
