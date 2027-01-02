/* ==========================================================================
   W07-BANK — GRENKE BANK AG PROFIL (EBICS 3.0 + FinTS/HBCI ALTERNATIVE)

   Rein konfiguratives, fail-closed Bankprofil für `grenke Business`
   (Einzelunternehmen / offene Rechtsform nach Option C):
     - KEIN Bankkontakt, KEINE echten Schlüssel, KEINE echte Gläubiger-ID,
       KEINE eigenen Kryptografie-Protokolle.
     - Sämtliche bankseitig noch nicht bestätigten Parameter, Limits,
       Auftragsarten und Fähigkeiten sind ausdrücklich mit
       `unbestaetigt: true` gekennzeichnet.
     - Keine Speicherung von Klartext-IBAN, Passwörtern, PINs oder
       kryptografischem Schlüsselmaterial.
   ========================================================================== */

import {
  liveZahlungFreigegeben,
  buchungAktiv,
  ibanMaskieren,
  bicNormalisieren,
  glaeubigerIdNormalisieren,
} from "../zahlungsadapter.mjs";
import { pspBasisUrlPruefen } from "../zahlungs-http-transport.mjs";
import { normalisiereBankProtokoll } from "./bank-konfig.mjs";

const STEUERZEICHEN_RE = /[\u0000-\u001F\u007F-\u009F]/; // eslint-disable-line no-control-regex
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const VERBOTENE_GEHEIMFELDER = new Set([
  "pin",
  "passwort",
  "password",
  "secret",
  "apischluessel",
  "apikey",
  "privatekey",
  "ebicskey",
  "schluessel",
  "zertifikat",
  "token",
  "freigabetoken",
]);
const ID_RE = /^[A-Za-z0-9._:-]{1,64}$/;
const CUTOFF_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export const BANK_KANAELE = Object.freeze(["ebics_3_0", "fints_hbci"]);

/**
 * Normalisiert Protokollnamen zwischen `grenke-profil.mjs` und `bank-konfig.mjs` (fail-closed).
 * @param {unknown} name
 * @returns {"ebics_3_0" | "fints_hbci" | null}
 */
export function protokollNameNormalisieren(name) {
  const norm = normalisiereBankProtokoll(name, "kanal");
  return norm === "ebics_3_0" || norm === "fints_hbci" ? norm : null;
}

export const EBICS_AUFTRAGSARTEN = Object.freeze({
  CD1: Object.freeze({
    code: "CD1",
    beschreibung: "SEPA-Basislastschrift (CORE, Erst-/Einmal-Sammler, pain.008)",
    richtung: "upload",
    schema: "pain.008.001.08",
    unbestaetigt: true,
  }),
  CDD: Object.freeze({
    code: "CDD",
    beschreibung: "SEPA-Basislastschrift (CORE, pain.008)",
    richtung: "upload",
    schema: "pain.008.001.08",
    unbestaetigt: true,
  }),
  CDB: Object.freeze({
    code: "CDB",
    beschreibung: "SEPA-Firmenlastschrift (B2B, pain.008)",
    richtung: "upload",
    schema: "pain.008.001.08",
    unbestaetigt: true,
  }),
  C52: Object.freeze({
    code: "C52",
    beschreibung: "Untertägige Kontoumsätze (camt.052)",
    richtung: "download",
    schema: "camt.052.001.08",
    unbestaetigt: true,
  }),
  C53: Object.freeze({
    code: "C53",
    beschreibung: "Tageskontoauszug (camt.053)",
    richtung: "download",
    schema: "camt.053.001.08",
    unbestaetigt: true,
  }),
  C54: Object.freeze({
    code: "C54",
    beschreibung: "Sammel-/Einzelumsatz-Soll-/Habenanzeige (camt.054)",
    richtung: "download",
    schema: "camt.054.001.08",
    unbestaetigt: true,
  }),
  CRZ: Object.freeze({
    code: "CRZ",
    beschreibung: "Zahlungsstatusbericht (pain.002)",
    richtung: "download",
    schema: "pain.002.001.10",
    unbestaetigt: true,
  }),
  HAC: Object.freeze({
    code: "HAC",
    beschreibung: "Kundenprotokoll (Technischer Status)",
    richtung: "download",
    schema: "ebics-hac-xml",
    unbestaetigt: true,
  }),
  PTK: Object.freeze({
    code: "PTK",
    beschreibung: "Kundenprotokoll (Textform)",
    richtung: "download",
    schema: "ebics-ptk-txt",
    unbestaetigt: true,
  }),
  HVE: Object.freeze({
    code: "HVE",
    beschreibung: "VEU — Einzel-/Sammelfreigabe hinzufügen",
    richtung: "freigabe",
    schema: "ebics-veu",
    unbestaetigt: true,
  }),
  HVS: Object.freeze({
    code: "HVS",
    beschreibung: "VEU — Auftrag stornieren/ablehnen",
    richtung: "freigabe",
    schema: "ebics-veu",
    unbestaetigt: true,
  }),
});

export const FINTS_PROFIL_STANDARD = Object.freeze({
  protokoll: "fints_hbci",
  version: "3.0",
  endpoint: "",
  blz: "",
  tanVerfahren: "unbekannt",
  sepaLastschriftFaehig: null,
  camtAbrufFaehig: null,
  unbestaetigt: true,
  hinweis: "Alternative Anbindung; FinTS-3.0-Freischaltung, TAN-Verfahren und Grenzen erst nach Bestätigung durch GRENKE BANK AG.",
});

export const BANK_UNBESTAETIGTE_FELDER_STANDARD = Object.freeze([
  "hostUrl",
  "hostId",
  "customerId",
  "partnerId",
  "userId",
  "glaeubigerId",
  "ibanMaskiert",
  "bic",
  "tageslimitCent",
  "einzellimitCent",
  "sammlerMaxTransaktionen",
  "cutOffZeit",
  "auftragsarten",
  "fintsAlternative",
  "veuFreigabeVerfahren",
]);

export const GRENKE_BANK_PROFIL = Object.freeze({
  profilId: "grenke-business-einzelunternehmen",
  bankName: "GRENKE BANK AG",
  produkt: "grenke Business (Einzelunternehmen)",
  rechtsformModus: "einzelunternehmen_offen",
  kanal: "ebics_3_0",
  alternativKanal: "fints_hbci",
  ebicsVersion: "3.0",
  hostUrl: "",
  hostId: "",
  customerId: "",
  partnerId: "",
  userId: "",
  orderIdPraefix: "CTR",
  glaeubigerId: "",
  ibanMaskiert: "",
  bic: "",
  veuModus: "getrennt_persoenlich",
  veuFreigabeVerfahren: "unbekannt",
  tageslimitCent: null,
  einzellimitCent: null,
  sammlerMaxTransaktionen: null,
  cutOffZeit: null,
  auftragsarten: EBICS_AUFTRAGSARTEN,
  fintsAlternative: FINTS_PROFIL_STANDARD,
  bestaetigungsRef: null,
  unbestaetigt: true,
  unbestaetigteFelder: BANK_UNBESTAETIGTE_FELDER_STANDARD,
  liveZulaessig: false,
});

function istObjekt(x) {
  return !!x && typeof x === "object" && !Array.isArray(x);
}

function hatVerbotenenSchluessel(wert, gesehen = new WeakSet()) {
  if (!wert || typeof wert !== "object") return false;
  if (gesehen.has(wert)) return false;
  gesehen.add(wert);
  if (Array.isArray(wert)) {
    return wert.some((el) => hatVerbotenenSchluessel(el, gesehen));
  }
  for (const k of Object.keys(wert)) {
    const norm = k.toLowerCase().replace(/[_-]/g, "");
    if (VERBOTENE_SCHLUESSEL.has(k) || VERBOTENE_GEHEIMFELDER.has(norm)) return true;
    if (hatVerbotenenSchluessel(wert[k], gesehen)) return true;
  }
  return false;
}

function idBereinigen(wert, feld) {
  if (wert === undefined || wert === null || wert === "") return { ok: true, wert: "" };
  if (typeof wert !== "string" || STEUERZEICHEN_RE.test(wert)) {
    return { ok: false, fehler: `${feld} muss ein gültiger ASCII-Text ohne Steuerzeichen sein.` };
  }
  const s = wert.trim();
  if (!s) return { ok: true, wert: "" };
  if (!ID_RE.test(s)) {
    return { ok: false, fehler: `${feld} entspricht nicht dem zulässigen Kennungsformat.` };
  }
  return { ok: true, wert: s };
}

function limitBereinigen(wert, feld) {
  if (wert === undefined || wert === null) return { ok: true, wert: null };
  if (typeof wert !== "number" || !Number.isSafeInteger(wert) || wert <= 0) {
    return { ok: false, fehler: `${feld} muss eine positive ganze Zahl oder null sein.` };
  }
  return { ok: true, wert };
}

function auftragsartenErstellen(vorgabe, bestaetigteMenge) {
  if (vorgabe === undefined || vorgabe === null) {
    return { ok: true, wert: EBICS_AUFTRAGSARTEN };
  }
  if (!Array.isArray(vorgabe) || vorgabe.length === 0) {
    return { ok: false, fehler: "auftragsarten muss eine nicht-leere Liste bekannter EBICS-Codes sein." };
  }
  const aus = {};
  for (const code of vorgabe) {
    if (typeof code !== "string" || !Object.hasOwn(EBICS_AUFTRAGSARTEN, code)) {
      return { ok: false, fehler: `Unbekannte EBICS-Auftragsart: ${String(code)}.` };
    }
    const basis = EBICS_AUFTRAGSARTEN[code];
    aus[code] = Object.freeze({
      ...basis,
      unbestaetigt: !bestaetigteMenge.has("auftragsarten"),
    });
  }
  return { ok: true, wert: Object.freeze(aus) };
}

function fintsErstellen(vorgabe, bestaetigteMenge) {
  if (vorgabe === undefined || vorgabe === null) {
    return { ok: true, wert: FINTS_PROFIL_STANDARD };
  }
  if (!istObjekt(vorgabe)) {
    return { ok: false, fehler: "fintsAlternative muss ein Objekt sein." };
  }
  let endpoint = "";
  if (vorgabe.endpoint !== undefined && vorgabe.endpoint !== null && vorgabe.endpoint !== "") {
    const p = pspBasisUrlPruefen(vorgabe.endpoint);
    if (!p.ok) return { ok: false, fehler: `FinTS-Endpoint unzulässig (${p.grund}).` };
    endpoint = p.url;
  }
  let blz = "";
  if (vorgabe.blz !== undefined && vorgabe.blz !== null && vorgabe.blz !== "") {
    if (typeof vorgabe.blz !== "string" || !/^\d{8}$/.test(vorgabe.blz.trim())) {
      return { ok: false, fehler: "FinTS-BLZ muss 8-stellig numerisch sein." };
    }
    blz = vorgabe.blz.trim();
  }
  let tanVerfahren = "unbekannt";
  if (vorgabe.tanVerfahren !== undefined && vorgabe.tanVerfahren !== null && vorgabe.tanVerfahren !== "") {
    if (typeof vorgabe.tanVerfahren !== "string" || STEUERZEICHEN_RE.test(vorgabe.tanVerfahren) || vorgabe.tanVerfahren.trim().length > 60) {
      return { ok: false, fehler: "FinTS-TAN-Verfahren ist ungültig." };
    }
    tanVerfahren = vorgabe.tanVerfahren.trim();
  }
  const boolOderNull = (v) => (typeof v === "boolean" ? v : null);
  return {
    ok: true,
    wert: Object.freeze({
      protokoll: "fints_hbci",
      version: "3.0",
      endpoint,
      blz,
      tanVerfahren,
      sepaLastschriftFaehig: boolOderNull(vorgabe.sepaLastschriftFaehig),
      camtAbrufFaehig: boolOderNull(vorgabe.camtAbrufFaehig),
      unbestaetigt: !bestaetigteMenge.has("fintsAlternative"),
      hinweis: FINTS_PROFIL_STANDARD.hinweis,
    }),
  };
}

/**
 * Erstellt ein validiertes, unveränderliches Bankprofil auf Basis von
 * `GRENKE_BANK_PROFIL`. Jeder nicht ausdrücklich mit `bestaetigungsRef`
 * bestätigte Bankparameter bleibt strikt als `unbestaetigt: true` markiert.
 * @param {Record<string, any>} [eingabe]
 */
export function bankProfilErstellen(eingabe = {}) {
  if (!istObjekt(eingabe)) {
    return { ok: false, code: "BANK_PROFIL_UNGUELTIG", fehler: "Bankprofil muss ein Objekt sein." };
  }
  if (hatVerbotenenSchluessel(eingabe)) {
    return { ok: false, code: "PROTOTYP_SCHLUESSEL", fehler: "Unzulässiger oder geheimer Schlüssel im Bankprofil." };
  }

  const kanalRoh = eingabe.kanal === undefined ? GRENKE_BANK_PROFIL.kanal : eingabe.kanal;
  const kanal = protokollNameNormalisieren(kanalRoh);
  if (!kanal || !BANK_KANAELE.includes(kanal)) {
    return { ok: false, code: "BANK_PROFIL_UNGUELTIG", fehler: "kanal muss ebics_3_0 oder fints_hbci sein." };
  }

  const profilIdRes = idBereinigen(eingabe.profilId ?? GRENKE_BANK_PROFIL.profilId, "profilId");
  if (!profilIdRes.ok || !profilIdRes.wert) {
    return { ok: false, code: "BANK_PROFIL_UNGUELTIG", fehler: profilIdRes.fehler || "profilId fehlt." };
  }

  let hostUrl = "";
  if (eingabe.hostUrl !== undefined && eingabe.hostUrl !== null && eingabe.hostUrl !== "") {
    const p = pspBasisUrlPruefen(eingabe.hostUrl);
    if (!p.ok) {
      return { ok: false, code: "BANK_PROFIL_UNGUELTIG", fehler: `hostUrl unzulässig (${p.grund}).` };
    }
    hostUrl = p.url;
  }

  const ids = {};
  for (const feld of ["hostId", "customerId", "partnerId", "userId", "orderIdPraefix"]) {
    const vorgabe = feld === "orderIdPraefix" && eingabe[feld] === undefined ? GRENKE_BANK_PROFIL.orderIdPraefix : eingabe[feld];
    const r = idBereinigen(vorgabe, feld);
    if (!r.ok) return { ok: false, code: "BANK_PROFIL_UNGUELTIG", fehler: r.fehler };
    ids[feld] = r.wert;
  }

  let ibanMaskiert = "";
  if (eingabe.iban !== undefined && eingabe.iban !== null && eingabe.iban !== "") {
    const m = ibanMaskieren(eingabe.iban);
    if (!m) return { ok: false, code: "IBAN_UNGUELTIG", fehler: "Ungültige Bank-IBAN." };
    ibanMaskiert = m;
  }

  let bic = "";
  if (eingabe.bic !== undefined && eingabe.bic !== null && eingabe.bic !== "") {
    const b = bicNormalisieren(eingabe.bic);
    if (!b) return { ok: false, code: "BANK_PROFIL_UNGUELTIG", fehler: "Ungültige BIC." };
    bic = b;
  }

  let glaeubigerId = "";
  if (eingabe.glaeubigerId !== undefined && eingabe.glaeubigerId !== null && eingabe.glaeubigerId !== "") {
    const g = glaeubigerIdNormalisieren(eingabe.glaeubigerId);
    if (!g) return { ok: false, code: "BANK_PROFIL_UNGUELTIG", fehler: "Ungültige Gläubiger-ID." };
    glaeubigerId = g;
  }

  const tages = limitBereinigen(eingabe.tageslimitCent, "tageslimitCent");
  const einzel = limitBereinigen(eingabe.einzellimitCent, "einzellimitCent");
  const sammler = limitBereinigen(eingabe.sammlerMaxTransaktionen, "sammlerMaxTransaktionen");
  for (const l of [tages, einzel, sammler]) {
    if (!l.ok) return { ok: false, code: "BANK_PROFIL_UNGUELTIG", fehler: l.fehler };
  }
  if (tages.wert !== null && einzel.wert !== null && einzel.wert > tages.wert) {
    return { ok: false, code: "BANK_PROFIL_UNGUELTIG", fehler: "einzellimitCent darf tageslimitCent nicht übersteigen." };
  }

  let cutOffZeit = null;
  if (eingabe.cutOffZeit !== undefined && eingabe.cutOffZeit !== null && eingabe.cutOffZeit !== "") {
    if (typeof eingabe.cutOffZeit !== "string" || !CUTOFF_RE.test(eingabe.cutOffZeit.trim())) {
      return { ok: false, code: "BANK_PROFIL_UNGUELTIG", fehler: "cutOffZeit muss HH:MM sein." };
    }
    cutOffZeit = eingabe.cutOffZeit.trim();
  }

  let bestaetigungsRef = null;
  if (eingabe.bestaetigungsRef !== undefined && eingabe.bestaetigungsRef !== null && eingabe.bestaetigungsRef !== "") {
    const refRes = idBereinigen(eingabe.bestaetigungsRef, "bestaetigungsRef");
    if (!refRes.ok) return { ok: false, code: "BANK_PROFIL_UNGUELTIG", fehler: refRes.fehler };
    bestaetigungsRef = refRes.wert;
  }

  let veuFreigabeVerfahren = "unbekannt";
  if (eingabe.veuFreigabeVerfahren !== undefined && eingabe.veuFreigabeVerfahren !== null && eingabe.veuFreigabeVerfahren !== "") {
    if (typeof eingabe.veuFreigabeVerfahren !== "string" || STEUERZEICHEN_RE.test(eingabe.veuFreigabeVerfahren) || eingabe.veuFreigabeVerfahren.trim().length > 80) {
      return { ok: false, code: "BANK_PROFIL_UNGUELTIG", fehler: "veuFreigabeVerfahren ist ungültig." };
    }
    veuFreigabeVerfahren = eingabe.veuFreigabeVerfahren.trim();
  }

  const fintsBasisRes = fintsErstellen(eingabe.fintsAlternative, new Set());
  if (!fintsBasisRes.ok) return { ok: false, code: "BANK_PROFIL_UNGUELTIG", fehler: fintsBasisRes.fehler };

  // Nur tatsächlich gesetzte (nicht leere/null/"unbekannt") Felder dürfen als bestätigt gelten.
  const feldGesetzt = {
    hostUrl: Boolean(hostUrl),
    hostId: Boolean(ids.hostId),
    customerId: Boolean(ids.customerId),
    partnerId: Boolean(ids.partnerId),
    userId: Boolean(ids.userId),
    glaeubigerId: Boolean(glaeubigerId),
    ibanMaskiert: Boolean(ibanMaskiert),
    bic: Boolean(bic),
    tageslimitCent: tages.wert !== null,
    einzellimitCent: einzel.wert !== null,
    sammlerMaxTransaktionen: sammler.wert !== null,
    cutOffZeit: cutOffZeit !== null,
    auftragsarten: eingabe.auftragsarten !== undefined && eingabe.auftragsarten !== null,
    fintsAlternative: Boolean(
      fintsBasisRes.wert.endpoint
      && fintsBasisRes.wert.blz
      && fintsBasisRes.wert.tanVerfahren !== "unbekannt",
    ),
    veuFreigabeVerfahren: veuFreigabeVerfahren !== "unbekannt",
  };

  const bestaetigteMenge = new Set();
  if (bestaetigungsRef && Array.isArray(eingabe.bestaetigteFelder)) {
    for (const f of eingabe.bestaetigteFelder) {
      if (typeof f === "string" && BANK_UNBESTAETIGTE_FELDER_STANDARD.includes(f) && feldGesetzt[f] === true) {
        bestaetigteMenge.add(f);
      }
    }
  }

  const auftragsartenRes = auftragsartenErstellen(eingabe.auftragsarten, bestaetigteMenge);
  if (!auftragsartenRes.ok) return { ok: false, code: "BANK_PROFIL_UNGUELTIG", fehler: auftragsartenRes.fehler };

  const fintsWert = bestaetigteMenge.has("fintsAlternative")
    ? Object.freeze({ ...fintsBasisRes.wert, unbestaetigt: false })
    : fintsBasisRes.wert;

  const unbestaetigteFelder = BANK_UNBESTAETIGTE_FELDER_STANDARD.filter((f) => !bestaetigteMenge.has(f));
  const unbestaetigt = unbestaetigteFelder.length > 0;

  return {
    ok: true,
    profil: Object.freeze({
      profilId: profilIdRes.wert,
      bankName: typeof eingabe.bankName === "string" && eingabe.bankName.trim() && !STEUERZEICHEN_RE.test(eingabe.bankName)
        ? eingabe.bankName.trim().slice(0, 120)
        : GRENKE_BANK_PROFIL.bankName,
      produkt: typeof eingabe.produkt === "string" && eingabe.produkt.trim() && !STEUERZEICHEN_RE.test(eingabe.produkt)
        ? eingabe.produkt.trim().slice(0, 120)
        : GRENKE_BANK_PROFIL.produkt,
      rechtsformModus: GRENKE_BANK_PROFIL.rechtsformModus,
      kanal,
      alternativKanal: kanal === "ebics_3_0" ? "fints_hbci" : "ebics_3_0",
      ebicsVersion: "3.0",
      hostUrl,
      hostId: ids.hostId,
      customerId: ids.customerId,
      partnerId: ids.partnerId,
      userId: ids.userId,
      orderIdPraefix: ids.orderIdPraefix || "CTR",
      glaeubigerId,
      ibanMaskiert,
      bic,
      veuModus: "getrennt_persoenlich",
      veuFreigabeVerfahren,
      tageslimitCent: tages.wert,
      einzellimitCent: einzel.wert,
      sammlerMaxTransaktionen: sammler.wert,
      cutOffZeit,
      auftragsarten: auftragsartenRes.wert,
      fintsAlternative: fintsWert,
      bestaetigungsRef,
      unbestaetigt,
      unbestaetigteFelder: Object.freeze(unbestaetigteFelder),
      get liveZulaessig() {
        return !unbestaetigt
          && liveZahlungFreigegeben() === true
          && buchungAktiv() === true;
      },
    }),
  };
}

/**
 * Prüft ausschließlich Booleans und Blocker-Codes eines Bankprofils (keine
 * URLs, keine Kennungen, keine Bankdaten in der Ausgabe).
 * @param {any} profil
 */
export function bankProfilBereitschaftPruefen(profil) {
  if (!istObjekt(profil)) {
    return Object.freeze({ ok: false, profilVollstaendig: false, bestaetigt: false, blocker: Object.freeze(["BANK_PROFIL_FEHLT"]) });
  }
  const blocker = [];
  if (profil.kanal === "ebics_3_0") {
    for (const f of ["hostUrl", "hostId", "customerId", "partnerId", "userId", "glaeubigerId", "ibanMaskiert", "bic"]) {
      if (!profil[f]) blocker.push(`FEHLT_${f.toUpperCase()}`);
    }
  } else if (profil.kanal === "fints_hbci") {
    if (!profil.fintsAlternative || !profil.fintsAlternative.endpoint) blocker.push("FEHLT_FINTS_ENDPOINT");
    if (!profil.fintsAlternative || !profil.fintsAlternative.blz) blocker.push("FEHLT_FINTS_BLZ");
    if (!profil.glaeubigerId) blocker.push("FEHLT_GLAEUBIGERID");
    if (!profil.ibanMaskiert) blocker.push("FEHLT_IBANMASKIERT");
  } else {
    blocker.push("KANAL_UNGUELTIG");
  }
  const bestaetigt = profil.unbestaetigt === false && Array.isArray(profil.unbestaetigteFelder) && profil.unbestaetigteFelder.length === 0;
  if (!bestaetigt) blocker.push("BANK_PARAMETER_UNBESTAETIGT");
  const profilVollstaendig = blocker.every((b) => b === "BANK_PARAMETER_UNBESTAETIGT");
  return Object.freeze({
    ok: profilVollstaendig && bestaetigt,
    profilVollstaendig,
    bestaetigt,
    blocker: Object.freeze(blocker),
  });
}

/**
 * Liefert den ehrlichen, rein lesenden GRENKE-Profilstatus für Status-APIs und UI.
 * Enthält ausschließlich Booleans, Zähler und Feldnamen — niemals URLs, Kennungen,
 * Klartext-IBANs oder Geheimfelder. `liveZulaessig` bleibt fail-closed `false`,
 * solange die harten Code-Sperren geschlossen oder Bankparameter unbestätigt sind.
 * @param {any} [profil]
 */
export function grenkeProfilStatusLesen(profil = GRENKE_BANK_PROFIL) {
  const aktivProfil = istObjekt(profil) ? profil : GRENKE_BANK_PROFIL;
  const bereitschaft = bankProfilBereitschaftPruefen(aktivProfil);
  const unbestaetigteFelder = Array.isArray(aktivProfil.unbestaetigteFelder)
    ? aktivProfil.unbestaetigteFelder.filter((f) => typeof f === "string")
    : [...BANK_UNBESTAETIGTE_FELDER_STANDARD];
  /** @type {string[]} */
  const fehlendeParameter = [];
  if (aktivProfil.kanal === "ebics_3_0") {
    for (const f of ["hostUrl", "hostId", "customerId", "partnerId", "userId", "glaeubigerId", "ibanMaskiert", "bic"]) {
      if (!aktivProfil[f]) fehlendeParameter.push(f);
    }
  } else if (aktivProfil.kanal === "fints_hbci") {
    if (!aktivProfil.fintsAlternative || !aktivProfil.fintsAlternative.endpoint) fehlendeParameter.push("fintsAlternative.endpoint");
    if (!aktivProfil.fintsAlternative || !aktivProfil.fintsAlternative.blz) fehlendeParameter.push("fintsAlternative.blz");
    if (!aktivProfil.glaeubigerId) fehlendeParameter.push("glaeubigerId");
    if (!aktivProfil.ibanMaskiert) fehlendeParameter.push("ibanMaskiert");
  }
  const unbestaetigt = aktivProfil.unbestaetigt !== false || unbestaetigteFelder.length > 0;
  const liveZulaessig = Boolean(
    liveZahlungFreigegeben() === true
    && buchungAktiv() === true
    && !unbestaetigt
    && aktivProfil.liveZulaessig === true,
  );
  return Object.freeze({
    profilId: typeof aktivProfil.profilId === "string" ? aktivProfil.profilId : GRENKE_BANK_PROFIL.profilId,
    bankName: typeof aktivProfil.bankName === "string" ? aktivProfil.bankName : GRENKE_BANK_PROFIL.bankName,
    kanal: typeof aktivProfil.kanal === "string" ? aktivProfil.kanal : GRENKE_BANK_PROFIL.kanal,
    unbestaetigt,
    liveZulaessig,
    profilVollstaendig: bereitschaft.profilVollstaendig,
    bestaetigt: bereitschaft.bestaetigt,
    fehlendeParameter: Object.freeze(fehlendeParameter),
    unbestaetigteFelder: Object.freeze([...unbestaetigteFelder]),
    anzahlUnbestaetigteFelder: unbestaetigteFelder.length,
    blocker: bereitschaft.blocker,
  });
}
