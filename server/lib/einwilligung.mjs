/* ==========================================================================
   RECHTSTEXTE UND EINWILLIGUNG BEI DER ÖFFENTLICHEN ANLAGE (SELBSTSTART-1, Option B · P0 Bereich D)

   Wer sich öffentlich einen Betrieb anlegt (POST /starten) oder ein Konto
   registriert (POST /api/registrierung), muss die Rechtstexte gesehen und
   angenommen haben — genau den Stand, der freigegeben ist. Das entscheidet
   der Server, nie die Oberfläche.

   Einheitlicher Freigabevertrag & kryptografischer Integritätsschutz (Sperre 13):
     - Zentrale Quelle:              server/lib/betreiber-freigaben.mjs
     - Kanonische Umgebungsvariable: CENTRIC_FREIGEGEBENER_STAND
     - Snapshot-Schlüssel:           snapshot.schalter.FREIGEGEBENER_STAND
     - Not-Aus:                      CENTRIC_BETREIBER_FREIGABEN_NOTAUS=true, snapshot.notAus=true
                                     oder CENTRIC_FREIGEGEBENER_STAND=aus|false schließt sofort.
     - Strikte Integritätsbindung:   freigegebenerStand() akzeptiert eine Freigabe NUR DANN,
       wenn (a) kein Not-Aus aktiv ist, (b) der Wert einem gültigen kanonischen Format entspricht
       ({ stand, sha256 }, { stand, dokumente }, <64-hex>, <praefix>-<64-hex> oder gebauter Stand),
       (c) kein Platzhalter-Hash, kein DEMO-Stand und kein Manifest-Drift vorliegt, (d) SHA-256
       und Stand exakt mit den tatsächlich gebauten Rechtstexten übereinstimmen UND (e) die
       Pflicht-Rechtstexte (agb, datenschutz) zu 100 % frei von offenen Platzhalter-/Entwurfsmarken sind.

   Die Oberfläche kennt den Stand ihrer eingebauten Texte (src/lib/rechtstext-stand.js) und schickt ihn
   mit. Weicht er vom freigegebenen Stand ab (Oberfläche und Server gehören zu verschiedenen
   Auslieferungen), nimmt der Server die Zustimmung nicht an: Zugestimmt wird nie zu einem Text, der nicht
   angezeigt wurde.

   Nichts hier verlässt den Server mit Personenbezug: Der Nachweis besteht aus Stand,
   Textkennungen und Zeitpunkt.

   DEMO-STAND (Betreiberauftrag 18.12.2026, Paket B1): Ist kein freigegebener Stand wirksam (freigegebenerStand() === null),
   kann der Betreiber mit dem Schalter CENTRIC_DEMO_REGISTRIERUNG=true (nur genau `true`) die Demo-Registrierung öffnen.
   Dann gilt ein eigener, ausdrücklich vorläufiger Stand (DEMO_STAND) mit zwei kurzen Demotexten (src/lib/demo-rechtstexte.js)
   statt der Rechtstexte. Das ist KEINE Rechtsfreigabe. Ein wirksam freigegebener Stand hat immer Vorrang.
   ========================================================================== */
import { freigabeWert, freigabeMeta, freigabeAktiviertAm } from "./betreiber-freigaben-leser.mjs";
import {
  istFreigabeNotAus,
  istPlatzhalterSha256,
  pruefeRechtstextFreigabeReife,
  RECHTSTEXT_REIHENFOLGE,
} from "./rechtstext-integritaet.mjs";

export { pruefeRechtstextFreigabeReife };

export const FREIGEGEBENER_STAND_ENV = "CENTRIC_FREIGEGEBENER_STAND";
export const FREIGEGEBENER_STAND_SNAPSHOT_KEY = "FREIGEGEBENER_STAND";

/** Pflichttexte, die für den freigegebenen Stand angenommen sein müssen (Kennungen wie in src/rechtstexte.jsx). */
export const RECHTSTEXTE_PFLICHT = Object.freeze(["agb", "datenschutz"]);

/** Vorläufiger Stand der Demo-Registrierung. Gleichlauf mit DEMO_STAND in src/lib/demo-rechtstexte.js (pruefungen/demo-registrierung.test.js). */
export const DEMO_STAND = "DEMO-2-3ee5b2d3";
/** Diese Demotexte müssen angenommen werden (Kennungen wie in src/lib/demo-rechtstexte.js). */
export const DEMO_RECHTSTEXTE_PFLICHT = Object.freeze(["demo-nutzung", "demo-datenschutz"]);

/** Ist die Demo-Registrierung eingeschaltet? Nur genau `true`; gelesen bei jeder Anfrage. */
export const demoRegistrierungAn = (env = process.env) => Boolean(env && env.CENTRIC_DEMO_REGISTRIERUNG === "true");

const STAND_FORM = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const PRAEFIX_HEX64 = /^([A-Za-z0-9][A-Za-z0-9._-]{0,39})-([0-9a-f]{64})$/;
const STANDARD_ENV = () => (typeof process !== "undefined" && process && process.env ? process.env : undefined);
const IST_VITEST = () => Boolean(typeof process !== "undefined" && process && process.env && process.env.VITEST);
/** @param {unknown} x @returns {x is Record<string, any>} */
const istPlainObject = (x) => {
  if (!x || typeof x !== "object" || Array.isArray(x)) return false;
  const proto = Object.getPrototypeOf(x);
  return proto === Object.prototype || proto === null;
};

/** Synthetischer Prüf-Override: nur unter VITEST über standFuerPruefungen() setzbar. */
/** @type {string|null} */
let pruefStandOverride = null;

/** Ist dieser Stand der Stand einer Demo-Zustimmung (Kennzeichnung im Nachweis und in der Betreiberliste)? */
export const istDemoStand = (stand) => typeof stand === "string" && stand.startsWith("DEMO-");

function envWertParsen(roh) {
  const getrimmt = roh.trim();
  if (getrimmt.startsWith("{") || getrimmt.startsWith("[")) {
    try {
      const parsed = JSON.parse(getrimmt);
      return istPlainObject(parsed) ? { ok: true, wert: parsed } : { ok: false, wert: null };
    } catch {
      return { ok: false, wert: null };
    }
  }
  return { ok: true, wert: getrimmt };
}

/**
 * Validiert eine dynamische Rechtstextstand-Freigabe (Sperre 13) gegen die tatsächlich
 * ausgelieferten, SHA-256-verifizierten und platzhalterfreien Rechtstexte.
 *
 * Unterstützte kanonische Formate:
 *   1. `{ stand: string, sha256: <64-hex> }`
 *   2. `{ stand: string, dokumente: [{ id, sha256: <64-hex> }, ...] }`
 *   3. `<64-hex>` | `<praefix>-<64-hex>` | `<gebauterStand>` (z. B. `R4-1a2b3c4d`)
 *
 * @param {{ env?: Record<string, string|undefined>, betreiberFreigaben?: any, rechtstextQuelle?: any }} [opt]
 * @returns {{
 *   ok: boolean,
 *   stand: string|null,
 *   quelle: "notaus"|"snapshot"|"env"|"vitest_override"|"default"|"keine",
 *   code: string,
 *   grund: string|null,
 *   aktiviertAm: string|null,
 *   reife: any,
 * }}
 */
export function freigegebenerStandPruefen(opt = {}) {
  const stdEnv = STANDARD_ENV();
  const env = opt.env !== undefined ? opt.env : stdEnv;
  const meta = freigabeMeta(FREIGEGEBENER_STAND_SNAPSHOT_KEY);
  const aktiviertAm = freigabeAktiviertAm(FREIGEGEBENER_STAND_SNAPSHOT_KEY) ?? null;
  const envRoh = env && typeof env === "object" && Object.hasOwn(env, FREIGEGEBENER_STAND_ENV)
    ? env[FREIGEGEBENER_STAND_ENV]
    : undefined;

  if (meta?.notAus === true || meta?.quelle === "notaus"
    || (env && typeof env === "object" && env.CENTRIC_BETREIBER_FREIGABEN_NOTAUS === "true")) {
    return { ok: false, stand: null, quelle: "notaus", code: "NOT_AUS", grund: "Globaler Not-Aus aktiv.", aktiviertAm, reife: null };
  }
  if (envRoh !== undefined && typeof envRoh === "string" && envRoh.trim() !== "" && istFreigabeNotAus(envRoh)) {
    return { ok: false, stand: null, quelle: "notaus", code: "NOT_AUS", grund: "Not-Aus über CENTRIC_FREIGEGEBENER_STAND aktiv.", aktiviertAm, reife: null };
  }
  if (/** @type {unknown} */ (envRoh) === false) {
    return { ok: false, stand: null, quelle: "notaus", code: "NOT_AUS", grund: "Not-Aus aktiv.", aktiviertAm, reife: null };
  }

  if (pruefStandOverride !== null && pruefStandOverride !== undefined) {
    const gueltig = typeof pruefStandOverride === "string"
      && STAND_FORM.test(pruefStandOverride)
      && !istDemoStand(pruefStandOverride);
    return gueltig
      ? { ok: true, stand: pruefStandOverride, quelle: "vitest_override", code: "OK_VITEST", grund: null, aktiviertAm: null, reife: null }
      : { ok: false, stand: null, quelle: "vitest_override", code: "STAND_UNGUELTIG", grund: "Ungültiger Prüfstand.", aktiviertAm: null, reife: null };
  }

  /** @type {"snapshot"|"env"|"default"|"keine"} */
  let quelle = "keine";
  /** @type {unknown} */
  let kandidat = null;

  if (opt.betreiberFreigaben !== undefined) {
    const snapRoot = opt.betreiberFreigaben;
    if (istPlainObject(snapRoot)) {
      if (snapRoot.notAus === true) {
        return { ok: false, stand: null, quelle: "notaus", code: "NOT_AUS", grund: "Snapshot-Not-Aus aktiv.", aktiviertAm, reife: null };
      }
      const schalter = istPlainObject(snapRoot.schalter) ? snapRoot.schalter : null;
      if (schalter && Object.hasOwn(schalter, FREIGEGEBENER_STAND_SNAPSHOT_KEY)) {
        const eintrag = schalter[FREIGEGEBENER_STAND_SNAPSHOT_KEY];
        if (eintrag === null || eintrag === undefined || eintrag === "") {
          return { ok: false, stand: null, quelle: "keine", code: "NICHT_GESETZT", grund: "Kein Rechtstextstand freigegeben.", aktiviertAm, reife: null };
        }
        if (istFreigabeNotAus(eintrag)) {
          return { ok: false, stand: null, quelle: "notaus", code: "DEAKTIVIERT", grund: "Betreiber-Freigabe ist deaktiviert.", aktiviertAm, reife: null };
        }
        if (istPlainObject(eintrag) && (eintrag.notAus === true || eintrag.aktiv === false)) {
          return { ok: false, stand: null, quelle: "notaus", code: "DEAKTIVIERT", grund: "Betreiber-Freigabe ist deaktiviert.", aktiviertAm, reife: null };
        }
        kandidat = istPlainObject(eintrag) && !Object.hasOwn(eintrag, "stand") && Object.hasOwn(eintrag, "wert")
          ? eintrag.wert
          : eintrag;
        quelle = "snapshot";
      }
    }
    if (quelle === "keine" && typeof envRoh === "string" && envRoh.trim() !== "") {
      const parsed = envWertParsen(envRoh);
      if (!parsed.ok) {
        return { ok: false, stand: null, quelle: "env", code: "STAND_FORMAT_UNGUELTIG", grund: "CENTRIC_FREIGEGEBENER_STAND ist ungültig.", aktiviertAm, reife: null };
      }
      kandidat = parsed.wert;
      quelle = "env";
    }
  } else if (env !== stdEnv) {
    if (meta?.quelle === "snapshot") {
      kandidat = freigabeWert(FREIGEGEBENER_STAND_SNAPSHOT_KEY);
      quelle = "snapshot";
    } else if (typeof envRoh === "string" && envRoh.trim() !== "") {
      const parsed = envWertParsen(envRoh);
      if (!parsed.ok) {
        return { ok: false, stand: null, quelle: "env", code: "STAND_FORMAT_UNGUELTIG", grund: "CENTRIC_FREIGEGEBENER_STAND ist ungültig.", aktiviertAm, reife: null };
      }
      kandidat = parsed.wert;
      quelle = "env";
    } else if (envRoh !== undefined && envRoh !== null && envRoh !== "") {
      return { ok: false, stand: null, quelle: "env", code: "STAND_FORMAT_UNGUELTIG", grund: "Ungültiger Typ für CENTRIC_FREIGEGEBENER_STAND.", aktiviertAm, reife: null };
    }
  } else {
    quelle = meta?.quelle === "snapshot" || meta?.quelle === "env" ? meta.quelle : "default";
    kandidat = freigabeWert(FREIGEGEBENER_STAND_SNAPSHOT_KEY);
  }

  if (kandidat === null || kandidat === undefined || kandidat === "") {
    return { ok: false, stand: null, quelle, code: "NICHT_GESETZT", grund: "Kein Rechtstextstand freigegeben.", aktiviertAm, reife: null };
  }
  if (typeof kandidat === "string") {
    const getrimmt = kandidat.trim();
    if (!getrimmt) {
      return { ok: false, stand: null, quelle, code: "NICHT_GESETZT", grund: "Kein Rechtstextstand freigegeben.", aktiviertAm, reife: null };
    }
    if (getrimmt.startsWith("{") || getrimmt.startsWith("[")) {
      const parsed = envWertParsen(getrimmt);
      if (!parsed.ok) {
        return { ok: false, stand: null, quelle, code: "STAND_FORMAT_UNGUELTIG", grund: "Ungültiges JSON-Format für FREIGEGEBENER_STAND.", aktiviertAm, reife: null };
      }
      kandidat = parsed.wert;
    } else {
      kandidat = getrimmt;
    }
  }

  if (typeof kandidat === "string") {
    if (kandidat.toLowerCase() === "true") {
      return { ok: false, stand: null, quelle, code: "STAND_FORMAT_UNGUELTIG", grund: "Pauschales 'true' ist keine gültige Rechtstextstand-Freigabe.", aktiviertAm, reife: null };
    }
    if (istDemoStand(kandidat)) {
      return { ok: false, stand: null, quelle, code: "DEMO_STAND_UNZULAESSIG", grund: "Ein DEMO-Stand ist keine Rechtsfreigabe.", aktiviertAm, reife: null };
    }
  } else if (istPlainObject(kandidat)) {
    if (kandidat.notAus === true || kandidat.aktiv === false) {
      return { ok: false, stand: null, quelle, code: "DEAKTIVIERT", grund: "Rechtstextstand-Freigabe ist deaktiviert.", aktiviertAm, reife: null };
    }
    const standRoh = typeof kandidat.stand === "string" ? kandidat.stand.trim() : "";
    if (!standRoh || !STAND_FORM.test(standRoh)) {
      return { ok: false, stand: null, quelle, code: "STAND_FORMAT_UNGUELTIG", grund: "Freigabe-Objekt benötigt eine gültige stand-Kennung.", aktiviertAm, reife: null };
    }
    if (istDemoStand(standRoh)) {
      return { ok: false, stand: null, quelle, code: "DEMO_STAND_UNZULAESSIG", grund: "Ein DEMO-Stand ist keine Rechtsfreigabe.", aktiviertAm, reife: null };
    }
    const hatSha = Object.hasOwn(kandidat, "sha256") && kandidat.sha256 !== undefined;
    const hatDok = Object.hasOwn(kandidat, "dokumente") && kandidat.dokumente !== undefined;
    if (!hatSha && !hatDok) {
      return { ok: false, stand: null, quelle, code: "HASH_FEHLT", grund: "Freigabe-Objekt muss sha256 oder dokumente mit echten SHA-256-Prüfsummen tragen.", aktiviertAm, reife: null };
    }
    if (hatSha && (typeof kandidat.sha256 !== "string" || istPlatzhalterSha256(kandidat.sha256))) {
      return { ok: false, stand: null, quelle, code: "PLATZHALTER_HASH", grund: "Ungültiger oder trivialer Platzhalter-SHA-256.", aktiviertAm, reife: null };
    }
    if (hatDok) {
      if (!Array.isArray(kandidat.dokumente) || kandidat.dokumente.length === 0) {
        return { ok: false, stand: null, quelle, code: "DOKUMENTE_UNGUELTIG", grund: "dokumente muss eine nicht-leere Liste aus { id, sha256 } sein.", aktiviertAm, reife: null };
      }
      const gesehen = new Set();
      for (const d of kandidat.dokumente) {
        if (!istPlainObject(d)
          || !Object.keys(d).every((k) => k === "id" || k === "sha256")
          || typeof d.id !== "string"
          || !RECHTSTEXT_REIHENFOLGE.includes(d.id)
          || gesehen.has(d.id)
          || typeof d.sha256 !== "string"
          || istPlatzhalterSha256(d.sha256)) {
          return { ok: false, stand: null, quelle, code: "DOKUMENTE_UNGUELTIG", grund: "Ungültiger oder doppelter Dokumenteintrag / Platzhalter-SHA-256.", aktiviertAm, reife: null };
        }
        gesehen.add(d.id);
      }
    }
  } else {
    return { ok: false, stand: null, quelle, code: "STAND_FORMAT_UNGUELTIG", grund: "Freigabe muss ein gültiger Stand-String, SHA-256 oder Objekt mit stand + sha256/dokumente sein.", aktiviertAm, reife: null };
  }

  const reife = pruefeRechtstextFreigabeReife(
    opt.rechtstextQuelle !== undefined ? { rechtstextQuelle: opt.rechtstextQuelle } : undefined,
  );
  if (reife.manifestDrift) {
    return {
      ok: false,
      stand: null,
      quelle,
      code: "MANIFEST_DRIFT",
      grund: reife.driftGruende.join("; ") || "Rechtstext-Manifest weicht vom ausgelieferten Build ab.",
      aktiviertAm,
      reife,
    };
  }
  if (!reife.pruefsummeStimmt || !reife.gebauterStand || istPlatzhalterSha256(reife.angezeigtSha256)) {
    return {
      ok: false,
      stand: null,
      quelle,
      code: "PRUEFSUMME_DRIFT",
      grund: "Eingebaute Rechtstext-Prüfsumme weicht von den ausgelieferten Rechtstexten ab.",
      aktiviertAm,
      reife,
    };
  }
  if (!reife.standFreigabeReif) {
    return {
      ok: false,
      stand: null,
      quelle,
      code: "PLATZHALTER_OFFEN",
      grund: reife.standBlockierendeGruende.join("; "),
      aktiviertAm,
      reife,
    };
  }

  if (typeof kandidat === "string") {
    if (HEX64.test(kandidat)) {
      if (istPlatzhalterSha256(kandidat)) {
        return { ok: false, stand: null, quelle, code: "PLATZHALTER_HASH", grund: "Trivialer Platzhalter-SHA-256 unzulässig.", aktiviertAm, reife };
      }
      if (kandidat !== reife.angezeigtSha256) {
        return { ok: false, stand: null, quelle, code: "SHA256_ABWEICHUNG", grund: "SHA-256 stimmt nicht mit den ausgelieferten Rechtstexten überein.", aktiviertAm, reife };
      }
    } else {
      const m = PRAEFIX_HEX64.exec(kandidat);
      if (m) {
        const [, praefix, hash] = m;
        if (istPlatzhalterSha256(hash)) {
          return { ok: false, stand: null, quelle, code: "PLATZHALTER_HASH", grund: "Trivialer Platzhalter-SHA-256 unzulässig.", aktiviertAm, reife };
        }
        if (hash !== reife.angezeigtSha256) {
          return { ok: false, stand: null, quelle, code: "SHA256_ABWEICHUNG", grund: "SHA-256 stimmt nicht mit den ausgelieferten Rechtstexten überein.", aktiviertAm, reife };
        }
        if (praefix !== reife.revision && praefix !== reife.gebauterStand) {
          return { ok: false, stand: null, quelle, code: "STAND_ABWEICHUNG", grund: `Präfix (${praefix}) stimmt nicht mit dem gebauten Stand (${reife.gebauterStand}) überein.`, aktiviertAm, reife };
        }
      } else {
        if (!STAND_FORM.test(kandidat)) {
          return { ok: false, stand: null, quelle, code: "STAND_FORMAT_UNGUELTIG", grund: "Stand-Kennung entspricht nicht der erlaubten Form.", aktiviertAm, reife };
        }
        if (kandidat === reife.gebauterStand) return { ok: false, stand: null, quelle, code: "HASH_FEHLT", grund: "Die Kurzkennung allein genügt nicht.", aktiviertAm, reife };
        if (kandidat !== reife.gebauterStand) {
          return { ok: false, stand: null, quelle, code: "STAND_ABWEICHUNG", grund: `Freigegebener Stand (${kandidat}) weicht vom tatsächlich gebauten RECHTSTEXT_STAND (${reife.gebauterStand}) ab.`, aktiviertAm, reife };
        }
      }
    }
  } else {
    const stand = /** @type {string} */ (kandidat.stand).trim();
    if (stand !== reife.gebauterStand) {
      return { ok: false, stand: null, quelle, code: "STAND_ABWEICHUNG", grund: `Freigegebener Stand (${stand}) weicht vom tatsächlich gebauten RECHTSTEXT_STAND (${reife.gebauterStand}) ab.`, aktiviertAm, reife };
    }
    if (Object.hasOwn(kandidat, "sha256") && kandidat.sha256 !== undefined && kandidat.sha256 !== reife.angezeigtSha256) {
      return { ok: false, stand: null, quelle, code: "SHA256_ABWEICHUNG", grund: "SHA-256 stimmt nicht mit den ausgelieferten Rechtstexten überein.", aktiviertAm, reife };
    }
    if (Object.hasOwn(kandidat, "dokumente") && kandidat.dokumente !== undefined) {
      const geliefert = new Map(/** @type {any[]} */ (kandidat.dokumente).map((d) => [d.id, d.sha256]));
      for (const pflichtId of reife.pflichtEinwilligung) {
        if (!geliefert.has(pflichtId)) {
          return { ok: false, stand: null, quelle, code: "DOKUMENTE_UNVOLLSTAENDIG", grund: `Pflichtdokument ${pflichtId} fehlt in der Freigabe.`, aktiviertAm, reife };
        }
      }
      for (const [id, hash] of geliefert.entries()) {
        const istDok = reife.dokumente?.[id];
        if (!istDok || !istDok.vorhanden || istDok.bytes <= 0 || istPlatzhalterSha256(istDok.sha256) || hash !== istDok.sha256) {
          return { ok: false, stand: null, quelle, code: "SHA256_ABWEICHUNG", grund: `SHA-256 für ${id} stimmt nicht mit der ausgelieferten Rechtstextdatei überein.`, aktiviertAm, reife };
        }
      }
    }
  }

  if (!STAND_FORM.test(reife.gebauterStand) || istDemoStand(reife.gebauterStand)) {
    return { ok: false, stand: null, quelle, code: "STAND_FORMAT_UNGUELTIG", grund: "Gebauter Rechtstextstand ist ungültig.", aktiviertAm, reife };
  }

  return {
    ok: true,
    stand: reife.gebauterStand,
    quelle,
    code: "OK",
    grund: null,
    aktiviertAm,
    reife,
  };
}

/**
 * Der integritätsgeprüfte freigegebene Stand allein (ohne Demo-Stand) oder null.
 * Der Selbststart `/starten` öffnet ausschließlich mit ihm.
 * @param {{ env?: Record<string, string|undefined>, betreiberFreigaben?: any, rechtstextQuelle?: any }} [opt]
 * @returns {string|null}
 */
export function freigegebenerStand(opt) {
  return freigegebenerStandPruefen(opt).stand;
}

/** Initialer Auswertungs-Snapshot beim Modulladen; Laufzeitpfade werten freigegebenerStand() dynamisch aus. */
export const FREIGEGEBENER_STAND = freigegebenerStand();

/**
 * Der geltende Rechtstextstand für die öffentliche Registrierung, oder null (dann geschlossen).
 * Ein wirksam freigegebener Stand hat Vorrang vor dem vorläufigen Demo-Stand (`DEMO-...`).
 * @param {{ env?: Record<string, string|undefined>, betreiberFreigaben?: any, rechtstextQuelle?: any }} [opt]
 * @returns {string|null}
 */
export function rechtstextStand(opt) {
  const frei = freigegebenerStand(opt);
  if (frei !== null) return frei;
  return demoRegistrierungAn(opt?.env) ? DEMO_STAND : null;
}

/** Gilt gerade der vorläufige Demo-Stand (kein freigegebener Stand aktiv, Demo-Schalter an)? */
export const demoStandAktiv = (opt) => freigegebenerStand(opt) === null && demoRegistrierungAn(opt?.env);

/** Die Pflichttexte des gerade geltenden Stands. */
export const pflichtTexte = (opt) => (demoStandAktiv(opt) ? DEMO_RECHTSTEXTE_PFLICHT : RECHTSTEXTE_PFLICHT);

/**
 * NUR FÜR PRÜFUNGEN: setzt einen synthetischen Stand im laufenden Vitest-Prozess (oder null zum Zurücksetzen auf
 * die echte Laufzeit-/Integritätsprüfung). Wirft außerhalb von vitest.
 * @param {string|null} wert
 */
export function standFuerPruefungen(wert) {
  if (!IST_VITEST()) throw new Error("standFuerPruefungen: nur unter vitest");
  pruefStandOverride = wert;
}

/**
 * Prüft die Zustimmung aus dem Rumpf gegen den freigegebenen Stand.
 *
 * Erwartet `{ stand: string, texte: string[] }`. Jede Pflichttext-Kennung muss in `texte` stehen; weitere
 * Kennungen schaden nicht, werden aber nicht übernommen. Ein bloßes `true` zählt nicht.
 *
 * @param {unknown} einwilligung
 * @param {{jetzt?: () => number, nurFreigegeben?: boolean, env?: Record<string, string|undefined>}} [o]
 * @returns {{ok: true, nachweis: {stand: string, texte: string[], am: string}}
 *   | {ok: false, grund: "geschlossen"|"fehlt"|"stand"|"unvollstaendig"}}
 */
export function einwilligungPruefen(einwilligung, { jetzt = Date.now, nurFreigegeben = false, env } = {}) {
  const opt = env !== undefined ? { env } : undefined;
  const frei = nurFreigegeben ? freigegebenerStand(opt) : rechtstextStand(opt);
  if (frei === null) return { ok: false, grund: "geschlossen" };
  if (!einwilligung || typeof einwilligung !== "object" || Array.isArray(einwilligung))
    return { ok: false, grund: "fehlt" };
  const e = /** @type {any} */ (einwilligung);
  if (typeof e.stand !== "string" || e.stand.trim() !== frei) return { ok: false, grund: "stand" };
  if (!Array.isArray(e.texte)) return { ok: false, grund: "unvollstaendig" };
  const gegeben = new Set(e.texte.filter((t) => typeof t === "string"));
  const pflicht = nurFreigegeben ? RECHTSTEXTE_PFLICHT : pflichtTexte(opt);
  if (!pflicht.every((t) => gegeben.has(t))) return { ok: false, grund: "unvollstaendig" };
  return { ok: true, nachweis: { stand: frei, texte: [...pflicht], am: new Date(jetzt()).toISOString() } };
}

/** Was ein Mensch zu einer abgelehnten Zustimmung liest (nie der Stand selbst). */
export const EINWILLIGUNG_HINWEISE = Object.freeze({
  fehlt: "Bitte bestätige, dass du die Allgemeinen Geschäftsbedingungen und die Datenschutzerklärung gelesen hast und die Bedingungen annimmst.",
  unvollstaendig: "Bitte bestätige, dass du die Allgemeinen Geschäftsbedingungen und die Datenschutzerklärung gelesen hast und die Bedingungen annimmst.",
  stand: "Die Rechtstexte wurden aktualisiert. Bitte lade die Seite neu und lies sie noch einmal.",
});

/** Was ein Mensch zu einer abgelehnten Zustimmung liest — im Demo-Stand mit den Demotexten statt AGB und Datenschutzerklärung. */
export function einwilligungHinweis(grund) {
  if (demoStandAktiv() && (grund === "fehlt" || grund === "unvollstaendig"))
    return "Bitte bestätige, dass du die vorläufigen Demo-Nutzungsbedingungen und den Datenschutzhinweis zur Demo gelesen hast und annimmst.";
  return typeof grund === "string" && Object.hasOwn(EINWILLIGUNG_HINWEISE, grund) ? EINWILLIGUNG_HINWEISE[grund] : undefined;
}
