/* ==========================================================================
   ZENTRALE BETREIBER-FREIGABEN (P0-Sperren, Bereich H)

   Persistenz- und Hashketten-Schicht (`node:crypto`). Die browser- und
   worker-sichere Leseschicht (Katalog, Validierung, dynamische Laufzeit-
   Auswertung ohne `node:*`-Importe) liegt in `./betreiber-freigaben-leser.mjs`
   und wird hier zur vollen Abwärtskompatibilität re-exportiert.
   ========================================================================== */

import { createHash } from "node:crypto";
import {
  FREIGABEN_STORE_SCHLUESSEL,
  FREIGABEN_NOTAUS_ENV,
  FREIGABEN_SNAPSHOT_GLOBAL,
  FREIGABEN_KATALOG,
  FREIGABEN_NAMEN,
  NULL_HASH,
  HEX64_RE,
  kanonischJson,
  klonWert,
  bereinigeText,
  isoGueltig,
  wertValidieren,
  werteGleich,
  envNotAusAktiv,
  snapshotGlobalSetzen,
  freigabeMeta,
  freigabeWert,
  istFreigegeben,
  freigabeAktiviertAm,
  freigabenStatus,
} from "./betreiber-freigaben-leser.mjs";

export {
  FREIGABEN_STORE_SCHLUESSEL,
  FREIGABEN_NOTAUS_ENV,
  FREIGABEN_SNAPSHOT_GLOBAL,
  FREIGABEN_KATALOG,
  FREIGABEN_NAMEN,
  freigabeMeta,
  freigabeWert,
  istFreigegeben,
  freigabeAktiviertAm,
  freigabenStatus,
};

const schreibWarteschlange = new WeakMap();

/** Führt asynchrone Schreiboperationen je Store streng nacheinander aus. */
function serialisiereProStore(store, fn) {
  const vorher = schreibWarteschlange.get(store) || Promise.resolve();
  const naechste = vorher.catch(() => {}).then(fn);
  schreibWarteschlange.set(store, naechste);
  return naechste.finally(() => {
    if (schreibWarteschlange.get(store) === naechste) schreibWarteschlange.delete(store);
  });
}

function hashEintrag(e) {
  const nutzlast = [
    e.nr,
    e.art,
    e.schalter,
    e.vorherWert,
    e.wert,
    e.aktiviertAm,
    e.am,
    e.akteur,
    e.begruendung,
    e.referenz,
    e.vorher,
  ];
  return createHash("sha256").update(kanonischJson(nutzlast)).digest("hex");
}

/**
 * Prüft Schema, vollständige SHA-256-Hashkette und exakte Übereinstimmung
 * des gespeicherten Zustands mit dem Replay der Historie (manipulationssicher).
 * @param {any} stand
 */
export function freigabenKettePruefen(stand) {
  if (!stand || typeof stand !== "object" || Array.isArray(stand)) {
    return { ok: false, fehler: "Gespeicherter Freigabenstand ist kein Objekt." };
  }
  if (stand.fassung !== 1 || !Array.isArray(stand.historie)) {
    return { ok: false, fehler: "Ungültige Fassung oder fehlende Historie." };
  }
  if (typeof stand.letzterHash !== "string" || !HEX64_RE.test(stand.letzterHash)) {
    return { ok: false, fehler: "Ungültiger letzter Hash." };
  }
  if (typeof stand.notAus !== "boolean") {
    return { ok: false, fehler: "Ungültiger Not-Aus-Zustand." };
  }
  const gespeicherteSchalter = stand.schalter && typeof stand.schalter === "object" && !Array.isArray(stand.schalter)
    ? stand.schalter
    : (stand.eintraege && typeof stand.eintraege === "object" && !Array.isArray(stand.eintraege) ? stand.eintraege : null);
  if (!gespeicherteSchalter) {
    return { ok: false, fehler: "Fehlende Schaltertabelle im Freigabenstand." };
  }

  let vorherHash = NULL_HASH;
  let replayNotAus = false;
  let replayNotAusGrund = null;
  let replayNotAusAm = null;
  let replayNotAusVon = null;
  const replaySchalter = {};

  for (let i = 0; i < stand.historie.length; i += 1) {
    const e = stand.historie[i];
    if (!e || typeof e !== "object" || Array.isArray(e)) {
      return { ok: false, fehler: `Historieneintrag ${i + 1} ist kein Objekt.` };
    }
    if (e.nr !== i + 1 || e.vorher !== vorherHash) {
      return { ok: false, fehler: `Hashkettenbruch an Position ${i + 1}.` };
    }
    if (!isoGueltig(e.am) || typeof e.akteur !== "string" || !e.akteur.trim()) {
      return { ok: false, fehler: `Ungültige Metadaten an Position ${i + 1}.` };
    }
    if (typeof e.begruendung !== "string" || !(e.referenz === null || typeof e.referenz === "string")) {
      return { ok: false, fehler: `Ungültige Begründung/Referenz an Position ${i + 1}.` };
    }
    if (!(e.aktiviertAm === null || isoGueltig(e.aktiviertAm))) {
      return { ok: false, fehler: `Ungültiger Aktivierungszeitpunkt an Position ${i + 1}.` };
    }
    if (typeof e.hash !== "string" || !HEX64_RE.test(e.hash) || e.hash !== hashEintrag(e)) {
      return { ok: false, fehler: `Prüfsummenfehler an Position ${i + 1}.` };
    }

    if (e.art === "notAus") {
      if (e.schalter !== null || typeof e.wert !== "boolean" || typeof e.vorherWert !== "boolean") {
        return { ok: false, fehler: `Ungültiger Not-Aus-Eintrag an Position ${i + 1}.` };
      }
      if (e.vorherWert !== replayNotAus) {
        return { ok: false, fehler: `Inkonsistenter Not-Aus-Vorzustand an Position ${i + 1}.` };
      }
      replayNotAus = e.wert;
      replayNotAusGrund = e.wert ? (e.begruendung || null) : null;
      replayNotAusAm = e.wert ? e.am : null;
      replayNotAusVon = e.wert ? e.akteur : null;
    } else if (e.art === "schalter") {
      if (typeof e.schalter !== "string" || !Object.hasOwn(FREIGABEN_KATALOG, e.schalter)) {
        return { ok: false, fehler: `Unbekannter Schalter in Historie an Position ${i + 1}.` };
      }
      const geprueft = wertValidieren(e.schalter, e.wert);
      if (!geprueft.ok) {
        return { ok: false, fehler: `Ungültiger Schalterwert in Historie an Position ${i + 1}.` };
      }
      const def = FREIGABEN_KATALOG[e.schalter];
      const bisher = Object.hasOwn(replaySchalter, e.schalter) ? replaySchalter[e.schalter].wert : def.default;
      if (!werteGleich(e.vorherWert, bisher)) {
        return { ok: false, fehler: `Inkonsistenter Schalter-Vorzustand an Position ${i + 1}.` };
      }
      replaySchalter[e.schalter] = {
        wert: klonWert(geprueft.wert),
        aktiviertAm: e.aktiviertAm,
        geaendertAm: e.am,
        geaendertVon: e.akteur,
        begruendung: e.begruendung,
        referenz: e.referenz,
      };
    } else {
      return { ok: false, fehler: `Unbekannte Eintragsart an Position ${i + 1}.` };
    }
    vorherHash = e.hash;
  }

  if (stand.letzterHash !== vorherHash) {
    return { ok: false, fehler: "letzterHash entspricht nicht dem Ende der Hashkette." };
  }
  if (stand.notAus !== replayNotAus
    || (stand.notAusGrund || null) !== replayNotAusGrund
    || (stand.notAusAm || null) !== replayNotAusAm
    || (stand.notAusVon || null) !== replayNotAusVon) {
    return { ok: false, fehler: "Not-Aus-Zustand weicht von der Hashkette ab." };
  }

  const gespeicherteKeys = Object.keys(gespeicherteSchalter).sort();
  const replayKeys = Object.keys(replaySchalter).sort();
  if (!werteGleich(gespeicherteKeys, replayKeys)) {
    return { ok: false, fehler: "Schaltermenge weicht von der Hashkette ab." };
  }
  for (const k of replayKeys) {
    const g = gespeicherteSchalter[k];
    const r = replaySchalter[k];
    if (!g || typeof g !== "object" || Array.isArray(g)
      || !werteGleich(g.wert, r.wert)
      || (g.aktiviertAm || null) !== (r.aktiviertAm || null)
      || (g.geaendertAm || null) !== (r.geaendertAm || null)
      || (g.geaendertVon || null) !== (r.geaendertVon || null)
      || (g.begruendung || "") !== (r.begruendung || "")
      || (g.referenz || null) !== (r.referenz || null)) {
      return { ok: false, fehler: `Schalterzustand für ${k} weicht von der Hashkette ab.` };
    }
  }

  return {
    ok: true,
    notAus: replayNotAus,
    notAusGrund: replayNotAusGrund,
    notAusAm: replayNotAusAm,
    notAusVon: replayNotAusVon,
    schalter: replaySchalter,
    historie: stand.historie.map(klonWert),
    letzterHash: vorherHash,
  };
}

function leererStand() {
  return {
    fassung: 1,
    notAus: false,
    notAusGrund: null,
    notAusAm: null,
    notAusVon: null,
    schalter: {},
    historie: [],
    letzterHash: NULL_HASH,
  };
}

function persistStandBauen(basis) {
  return {
    fassung: 1,
    notAus: basis.notAus === true,
    notAusGrund: basis.notAusGrund || null,
    notAusAm: basis.notAusAm || null,
    notAusVon: basis.notAusVon || null,
    schalter: klonWert(basis.schalter || {}),
    historie: (basis.historie || []).map(klonWert),
    letzterHash: basis.letzterHash || NULL_HASH,
  };
}

/**
 * Liest den persistierten Freigabenstand aus dem Store und prüft die Hashkette.
 * Verändert den globalen Laufzeit-Snapshot nicht.
 * @param {any} store
 */
export async function freigabenSpeicherLesen(store) {
  if (!store || typeof store.get !== "function") {
    return {
      ok: false,
      vorhanden: false,
      integritaetOk: false,
      fehler: "STORE_FEHLT",
      notAus: true,
      notAusGrund: "Ablage nicht verfügbar (fail-closed).",
      notAusAm: null,
      notAusVon: null,
      schalter: {},
      historie: [],
      letzterHash: NULL_HASH,
    };
  }
  let roh;
  try {
    roh = await store.get(FREIGABEN_STORE_SCHLUESSEL, { type: "json" });
  } catch {
    return {
      ok: false,
      vorhanden: false,
      integritaetOk: false,
      fehler: "STORE_LESEFEHLER",
      notAus: true,
      notAusGrund: "Freigabenstand konnte nicht gelesen werden (fail-closed).",
      notAusAm: null,
      notAusVon: null,
      schalter: {},
      historie: [],
      letzterHash: NULL_HASH,
    };
  }
  if (roh === null || roh === undefined) {
    return {
      ok: true,
      vorhanden: false,
      integritaetOk: true,
      ...leererStand(),
    };
  }
  const pruefung = freigabenKettePruefen(roh);
  if (!pruefung.ok) {
    return {
      ok: false,
      vorhanden: true,
      integritaetOk: false,
      fehler: "HASHKETTE_UNGUELTIG",
      detail: pruefung.fehler,
      notAus: true,
      notAusGrund: "Hashkette des Freigabenprotokolls ungültig (fail-closed).",
      notAusAm: null,
      notAusVon: null,
      schalter: {},
      historie: [],
      letzterHash: NULL_HASH,
    };
  }
  return {
    ok: true,
    vorhanden: true,
    integritaetOk: true,
    notAus: pruefung.notAus,
    notAusGrund: pruefung.notAusGrund,
    notAusAm: pruefung.notAusAm,
    notAusVon: pruefung.notAusVon,
    schalter: pruefung.schalter,
    historie: pruefung.historie,
    letzterHash: pruefung.letzterHash,
  };
}

/**
 * Lädt den aktuellen Freigabenstand aus dem Store in
 * `globalThis.__CENTRIC_BETREIBER_FREIGABEN__`.
 * Bei Lesefehler oder Hashkettenfehler wird fail-closed auf Not-Aus geschaltet.
 * @param {any} store
 */
export async function ladeFreigabenSnapshot(store) {
  const stand = await freigabenSpeicherLesen(store);
  if (!stand.ok) {
    snapshotGlobalSetzen({
      integritaetOk: false,
      notAus: true,
      notAusGrund: stand.notAusGrund,
      notAusAm: null,
      notAusVon: null,
      schalter: {},
      historie: [],
      letzterHash: NULL_HASH,
    });
    return stand;
  }
  if (!stand.vorhanden) {
    globalThis[FREIGABEN_SNAPSHOT_GLOBAL] = null;
    return stand;
  }
  snapshotGlobalSetzen(stand);
  return stand;
}

/**
 * Setzt einen der 13 Schalter dauerhaft mit SHA-256-Hashkette und aktualisiert
 * sofort `globalThis.__CENTRIC_BETREIBER_FREIGABEN__`.
 * @param {any} store
 * @param {string} name
 * @param {any} wert
 * @param {{ akteur?: string, begruendung?: string, referenz?: string|null, jetztIso?: string }} [meta]
 */
export async function freigabeSetzen(store, name, wert, meta = {}) {
  if (!Object.hasOwn(FREIGABEN_KATALOG, name)) {
    return { ok: false, status: 400, code: "UNBEKANNTER_SCHALTER", fehler: "Unbekannter Freigabeschalter." };
  }
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    return { ok: false, status: 503, code: "STORE_FEHLT", fehler: "Ablage nicht verfügbar." };
  }
  const geprueft = wertValidieren(name, wert);
  if (!geprueft.ok) {
    return { ok: false, status: 422, code: "UNGUELTIGER_WERT", fehler: geprueft.fehler };
  }
  const akteur = bereinigeText(meta && meta.akteur, 120);
  if (!akteur) {
    return { ok: false, status: 400, code: "AKTEUR_FEHLT", fehler: "Akteurkennung fehlt." };
  }
  const begruendung = bereinigeText(meta && meta.begruendung, 500);
  const referenzRoh = meta && typeof meta.referenz === "string" ? bereinigeText(meta.referenz, 120) : "";
  const referenz = referenzRoh || null;
  const jetztIso = meta && isoGueltig(meta.jetztIso) ? meta.jetztIso : new Date().toISOString();

  return serialisiereProStore(store, async () => {
    const aktuell = await freigabenSpeicherLesen(store);
    if (!aktuell.ok) {
      return {
        ok: false,
        status: 503,
        code: aktuell.fehler || "HASHKETTE_UNGUELTIG",
        fehler: aktuell.notAusGrund || "Freigabenstand nicht lesbar (fail-closed).",
      };
    }
    const def = FREIGABEN_KATALOG[name];
    const zielAktiv = def.typ === "boolean" ? geprueft.wert === true : geprueft.wert !== null;
    if (zielAktiv && aktuell.notAus) {
      return {
        ok: false,
        status: 409,
        code: "NOTAUS_AKTIV",
        fehler: "Während des aktiven Not-Aus kann kein Schalter freigegeben werden.",
      };
    }
    const altEintrag = Object.hasOwn(aktuell.schalter, name) ? aktuell.schalter[name] : null;
    const vorherWert = altEintrag ? klonWert(altEintrag.wert) : def.default;
    const altAktiv = def.typ === "boolean" ? vorherWert === true : vorherWert !== null;
    let aktiviertAm = null;
    if (zielAktiv) {
      aktiviertAm = altAktiv && werteGleich(vorherWert, geprueft.wert) && altEintrag && isoGueltig(altEintrag.aktiviertAm)
        ? altEintrag.aktiviertAm
        : jetztIso;
    }

    const eintragBasis = {
      nr: aktuell.historie.length + 1,
      art: "schalter",
      schalter: name,
      vorherWert: klonWert(vorherWert),
      wert: klonWert(geprueft.wert),
      aktiviertAm,
      am: jetztIso,
      akteur,
      begruendung,
      referenz,
      vorher: aktuell.letzterHash,
    };
    const eintrag = { ...eintragBasis, hash: hashEintrag(eintragBasis) };
    const neueSchalter = {
      ...klonWert(aktuell.schalter),
      [name]: {
        wert: klonWert(geprueft.wert),
        aktiviertAm,
        geaendertAm: jetztIso,
        geaendertVon: akteur,
        begruendung,
        referenz,
      },
    };
    const neuerStand = persistStandBauen({
      notAus: aktuell.notAus,
      notAusGrund: aktuell.notAusGrund,
      notAusAm: aktuell.notAusAm,
      notAusVon: aktuell.notAusVon,
      schalter: neueSchalter,
      historie: [...aktuell.historie, eintrag],
      letzterHash: eintrag.hash,
    });
    try {
      await store.setJSON(FREIGABEN_STORE_SCHLUESSEL, neuerStand);
    } catch {
      return { ok: false, status: 503, code: "STORE_SCHREIBFEHLER", fehler: "Freigabenstand konnte nicht gespeichert werden." };
    }
    snapshotGlobalSetzen({ ...neuerStand, integritaetOk: true });
    return {
      ok: true,
      name,
      wert: klonWert(geprueft.wert),
      aktiv: zielAktiv,
      aktiviertAm,
      vorherWert: klonWert(vorherWert),
      eintrag,
      stand: neuerStand,
    };
  });
}

/**
 * Schaltet den globalen Not-Aus im Store (Hashkette) und sofort im Laufzeit-Snapshot.
 * Hinweis: Ein per Umgebungsvariable `CENTRIC_BETREIBER_FREIGABEN_NOTAUS=true`
 * erzwungener Not-Aus bleibt auch nach `notAusSetzen(store, false)` wirksam.
 * @param {any} store
 * @param {boolean} aktiv
 * @param {{ akteur?: string, begruendung?: string, referenz?: string|null, jetztIso?: string }} [meta]
 */
export async function notAusSetzen(store, aktiv, meta = {}) {
  if (typeof aktiv !== "boolean") {
    return { ok: false, status: 422, code: "UNGUELTIGER_WERT", fehler: "notAus erwartet true oder false." };
  }
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    return { ok: false, status: 503, code: "STORE_FEHLT", fehler: "Ablage nicht verfügbar." };
  }
  const akteur = bereinigeText(meta && meta.akteur, 120);
  if (!akteur) {
    return { ok: false, status: 400, code: "AKTEUR_FEHLT", fehler: "Akteurkennung fehlt." };
  }
  const begruendung = bereinigeText(meta && meta.begruendung, 500);
  const referenzRoh = meta && typeof meta.referenz === "string" ? bereinigeText(meta.referenz, 120) : "";
  const referenz = referenzRoh || null;
  const jetztIso = meta && isoGueltig(meta.jetztIso) ? meta.jetztIso : new Date().toISOString();

  return serialisiereProStore(store, async () => {
    const aktuell = await freigabenSpeicherLesen(store);
    if (!aktuell.ok) {
      return {
        ok: false,
        status: 503,
        code: aktuell.fehler || "HASHKETTE_UNGUELTIG",
        fehler: aktuell.notAusGrund || "Freigabenstand nicht lesbar (fail-closed).",
      };
    }
    const vorherWert = aktuell.notAus === true;
    const eintragBasis = {
      nr: aktuell.historie.length + 1,
      art: "notAus",
      schalter: null,
      vorherWert,
      wert: aktiv,
      aktiviertAm: null,
      am: jetztIso,
      akteur,
      begruendung,
      referenz,
      vorher: aktuell.letzterHash,
    };
    const eintrag = { ...eintragBasis, hash: hashEintrag(eintragBasis) };
    const neuerStand = persistStandBauen({
      notAus: aktiv,
      notAusGrund: aktiv ? (begruendung || null) : null,
      notAusAm: aktiv ? jetztIso : null,
      notAusVon: aktiv ? akteur : null,
      schalter: aktuell.schalter,
      historie: [...aktuell.historie, eintrag],
      letzterHash: eintrag.hash,
    });
    try {
      await store.setJSON(FREIGABEN_STORE_SCHLUESSEL, neuerStand);
    } catch {
      return { ok: false, status: 503, code: "STORE_SCHREIBFEHLER", fehler: "Not-Aus konnte nicht gespeichert werden." };
    }
    snapshotGlobalSetzen({ ...neuerStand, integritaetOk: true });
    return {
      ok: true,
      notAus: aktiv,
      notAusEnv: envNotAusAktiv(),
      eintrag,
      stand: neuerStand,
    };
  });
}
