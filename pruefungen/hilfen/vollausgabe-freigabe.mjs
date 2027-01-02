/* ==========================================================================
   Test-Helfer (rein synthetisch): legt die nach W35-31 erforderliche
   Pilot-Richtlinie (Vertragsablage) sowie die serverseitige
   Betreiber-Exportfreigabe (`vollausgabe-freigabe:<raum>:<mandantId>`) an
   und liefert den passenden Abfrage-String für `GET /api/vollausgabe`.
   ========================================================================== */

import { vertragAnlegen, pilotRichtlinieSetzen } from "../../server/lib/vertragsstatus.mjs";
import { vertragLesen, vertragSchreiben } from "../../server/lib/vertragsstatus-ablage.mjs";
import { vollausgabeFreigabeSchreiben } from "../../server/lib/vollausgabe-freigabe.mjs";

export function testPilotProfil(mandantId, {
  exportId = `exp-${mandantId}`,
  loeschId = `del-${mandantId}`,
  heuteTag = null,
  zweiterKanal = "telefon",
} = {}) {
  const tag = heuteTag || new Date().toISOString().slice(0, 10);
  return {
    mandantId,
    hauptkontakt: { id: `hk-${mandantId}`, kanal: "email", adresseRef: `hk-ref-${mandantId}` },
    vertretung: { id: `vt-${mandantId}`, kanal: "telefon", adresseRef: `vt-ref-${mandantId}` },
    vertragsempfaenger: {
      id: `ve-${mandantId}`,
      kanal: "email",
      adresseRef: `ve-ref-${mandantId}`,
      ausdruecklichBenannt: true,
      getrenntVonRechnungsempfaenger: true,
      benanntAm: tag,
      benanntDurch: "betreiber-test",
    },
    exportberechtigte: [{
      id: exportId,
      kanal: "email",
      adresseRef: `exp-ref-${mandantId}`,
      ausdruecklichBenannt: true,
      benanntAm: tag,
      benanntDurch: "betreiber-test",
    }],
    loeschberechtigte: [{
      id: loeschId,
      kanal: "email",
      adresseRef: `del-ref-${mandantId}`,
      ausdruecklichBenannt: true,
      benanntAm: tag,
      benanntDurch: "betreiber-test",
    }],
    zweiterKontaktwegKanal: zweiterKanal,
    exportUebergabe: { modus: "centric_download" },
  };
}

/**
 * Persistiert (falls noch nicht vorhanden) einen Vertrag mit pilotRichtlinie
 * sowie die serverseitige Betreiber-Exportfreigabe und liefert Query-Parameter
 * für `GET /api/vollausgabe`.
 * @param {any} store
 * @param {{
 *   raum: string,
 *   mandantId: string,
 *   berechtigtePersonId?: string,
 *   betreiberRef?: string,
 *   bestaetigungsRef?: string,
 *   primaerKanal?: string,
 *   bestaetigungsKanal?: string,
 *   mitBestaetigtAm?: boolean,
 *   nurFreigabe?: boolean,
 *   zustandVerz?: string,
 *   pfeffer?: string,
 * }} opt
 */
export async function vollausgabeFreigabeEinrichten(store, opt) {
  const {
    raum,
    mandantId,
    berechtigtePersonId = `exp-${mandantId}`,
    betreiberRef = `op-export-${mandantId}`,
    bestaetigungsRef = `call-export-${mandantId}`,
    primaerKanal = "email",
    bestaetigungsKanal = "telefon",
    mitBestaetigtAm = true,
    nurFreigabe = false,
    zustandVerz = process.env.CENTRIC_ZUSTAND,
    pfeffer = process.env.CENTRIC_PFEFFER,
  } = opt;
  const jetztMs = Date.now();
  const jetztIso = new Date(jetztMs).toISOString();
  const bestaetigtAm = new Date(jetztMs - 60_000).toISOString();
  const gueltigBis = new Date(jetztMs + 24 * 3600 * 1000).toISOString();
  const heuteTag = jetztIso.slice(0, 10);
  const ankerOpt = zustandVerz ? { zustandVerz, pfeffer } : {};

  if (!nurFreigabe) {
    const vorhanden = await vertragLesen(store, raum, mandantId, ankerOpt);
    if (!vorhanden.ok) throw new Error(`vertragLesen fehlgeschlagen: ${vorhanden.grund}`);
    const profil = testPilotProfil(mandantId, {
      exportId: berechtigtePersonId,
      heuteTag,
      zweiterKanal: bestaetigungsKanal,
    });
    let zielVertrag = null;
    if (vorhanden.vertrag) {
      if (!vorhanden.vertrag.pilotRichtlinie) {
        const up = pilotRichtlinieSetzen(vorhanden.vertrag, {
          pilotRichtlinie: profil,
          am: heuteTag,
          heute: heuteTag,
          durch: "betreiber-test",
          vermerk: "Pilot-Richtlinie fuer Exportpruefung",
        });
        if (!up.ok) throw new Error(`pilotRichtlinieSetzen fehlgeschlagen: ${up.grund}`);
        zielVertrag = up.vertrag;
      }
    } else {
      const vt = vertragAnlegen({
        raum,
        mandantId,
        heute: heuteTag,
        durch: "betreiber-test",
        pilotRichtlinie: profil,
      });
      if (!vt.ok) throw new Error(`vertragAnlegen fehlgeschlagen: ${vt.grund}`);
      zielVertrag = vt.vertrag;
    }
    if (zielVertrag) await vertragSchreiben(store, zielVertrag, ankerOpt);
  }

  const fr = await vollausgabeFreigabeSchreiben(store, {
    raum,
    mandantId,
    betreiberRef,
    bestaetigungsRef,
    berechtigtePersonId,
    primaerKanal,
    bestaetigungsKanal,
    bestaetigtAm,
    gueltigBis,
    freigegebenAm: jetztIso,
    freigegebenDurch: "betreiber-test",
  });
  if (!fr.ok) throw new Error(`vollausgabeFreigabeSchreiben fehlgeschlagen: ${fr.grund}`);

  const params = new URLSearchParams({
    betreiberAbwicklung: "true",
    betreiberRef,
    berechtigtePersonId,
    primaerKanal,
    bestaetigungsKanal,
    bestaetigungsRef,
    zweiterKontaktwegBestaetigt: "true",
    ...(mitBestaetigtAm ? { bestaetigtAm } : {}),
  });
  return { freigabe: fr.freigabe, qs: params.toString(), params, bestaetigtAm };
}

/**
 * Richtet Vertrag (`pilotRichtlinie`) und Betreiber-Exportfreigabe (`vollausgabeFreigabe`)
 * über die echte Betreiber-API (`POST /api/vertrag-aendern`) ein — für HTTP-Containerproben
 * ohne direkten Zugriff auf den Server-Dateispeicher.
 * @param {{
 *   basis: string,
 *   token: string,
 *   raum: string,
 *   mandantId: string,
 *   headers?: Record<string, string>,
 *   berechtigtePersonId?: string,
 *   betreiberRef?: string,
 *   bestaetigungsRef?: string,
 *   primaerKanal?: string,
 *   bestaetigungsKanal?: string,
 * }} opt
 */
export async function vollausgabeFreigabeUeberApi(opt) {
  const {
    basis,
    token,
    raum,
    mandantId,
    headers = {},
    berechtigtePersonId = `exp-${mandantId}`,
    betreiberRef = `op-export-${mandantId}`,
    bestaetigungsRef = `call-export-${mandantId}`,
    primaerKanal = "email",
    bestaetigungsKanal = "telefon",
  } = opt;
  const jetztMs = Date.now();
  const heuteTag = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(new Date(jetztMs));
  const bestaetigtAm = new Date(jetztMs - 60_000).toISOString();
  const gueltigBis = new Date(jetztMs + 24 * 3600 * 1000).toISOString();
  const apiHeaders = {
    ...headers,
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
  };

  const anlegen = await fetch(`${basis}/api/vertrag-aendern`, {
    method: "POST",
    headers: apiHeaders,
    body: JSON.stringify({
      aktion: "anlegen",
      raum,
      mandantId,
      pilotRichtlinie: testPilotProfil(mandantId, {
        exportId: berechtigtePersonId,
        heuteTag,
        zweiterKanal: bestaetigungsKanal,
      }),
    }),
  });
  const anlegenText = await anlegen.text();
  /** @type {any} */
  let anlegenDaten = {};
  try { anlegenDaten = JSON.parse(anlegenText); } catch { /* leer */ }
  if (anlegen.status !== 200 && !(anlegen.status === 409 && anlegenDaten.code === "VERTRAG_VORHANDEN")) {
    throw new Error(`Vertrag anlegen fehlgeschlagen (${anlegen.status}): ${anlegenText.slice(0, 240)}`);
  }

  const freigabe = await fetch(`${basis}/api/vertrag-aendern`, {
    method: "POST",
    headers: apiHeaders,
    body: JSON.stringify({
      aktion: "vollausgabeFreigabe",
      raum,
      mandantId,
      betreiberRef,
      bestaetigungsRef,
      berechtigtePersonId,
      primaerKanal,
      bestaetigungsKanal,
      bestaetigtAm,
      gueltigBis,
    }),
  });
  const freigabeText = await freigabe.text();
  if (freigabe.status !== 200) {
    throw new Error(`Exportfreigabe fehlgeschlagen (${freigabe.status}): ${freigabeText.slice(0, 240)}`);
  }

  const params = new URLSearchParams({
    betreiberAbwicklung: "true",
    betreiberRef,
    berechtigtePersonId,
    primaerKanal,
    bestaetigungsKanal,
    bestaetigungsRef,
    zweiterKontaktwegBestaetigt: "true",
    bestaetigtAm,
  });
  return { qs: params.toString(), params, bestaetigtAm };
}
