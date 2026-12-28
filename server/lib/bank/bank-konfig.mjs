/* ==========================================================================
   BANK-KONFIG — Strenge Validierung, Fail-Closed-Sperren & Voraussetzungsliste
                 für die optionale Bankanbindung (W12-KONFIG, 2026-12-28)

   Grundsätze:
   - Null Bankkontakt, null echte Zugangsdaten, null automatische Freischaltung.
   - Standardmodus ist `aus` (fail-closed).
   - Umgebungsvariablen können die vier harten Code-Sperren NIEMALS übersteuern:
       LIVE_ZAHLUNG_FREIGEGEBEN = false
       SEPA_AUTO_EINZUG_ERLAUBT = false
       BUCHUNG_AKTIV            = false
       SELBSTBUCHUNG_FREIGEGEBEN = false
   - Fehlertexte enthalten ausschließlich Variablennamen und feste Fehlercodes —
     niemals Pfade, URLs, IBANs, Gläubiger-IDs, Kennungen oder Rohwerte.
   - Validierte IBANs werden ausschließlich maskiert (`DE**...XXXX`) ausgegeben.
   ========================================================================== */

import { alarmWebhookUrlPruefen } from "../gesund.mjs";
import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
  glaeubigerIdNormalisieren,
  ibanNormalisieren,
  ibanMaskieren,
} from "../zahlungsadapter.mjs";
import { SEPA_AUTO_EINZUG_ERLAUBT } from "../sepa-mandat.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../selbstbuchung.mjs";

export const BANK_MODI = Object.freeze(["aus", "test", "produktiv"]);
export const BANK_PROFILE = Object.freeze(["grenke_business"]);
export const BANK_PROTOKOLLE = Object.freeze(["ebics30", "fints"]);

/**
 * Normalisiert Bankprotokoll-Namen zwischen Konfigurations- und Kanalformat (fail-closed).
 * Akzeptiert ausschließlich die festen Aliase `ebics30`/`ebics_3_0` und `fints`/`fints_hbci`
 * (Groß-/Kleinschreibung und Rand-Leerzeichen ignoriert). Unbekannte Werte,
 * Steuerzeichen oder ungültige Zielformate ergeben `null`.
 * @param {unknown} roh
 * @param {"konfig" | "kanal"} [ziel]
 * @returns {"ebics30" | "fints" | "ebics_3_0" | "fints_hbci" | null}
 */
export function normalisiereBankProtokoll(roh, ziel = "konfig") {
  if (typeof roh !== "string" || STEUERZEICHEN_RE.test(roh)) return null;
  if (ziel !== "konfig" && ziel !== "kanal") return null;
  const norm = roh.trim().toLowerCase();
  if (norm === "ebics30" || norm === "ebics_3_0") {
    return ziel === "kanal" ? "ebics_3_0" : "ebics30";
  }
  if (norm === "fints" || norm === "fints_hbci") {
    return ziel === "kanal" ? "fints_hbci" : "fints";
  }
  return null;
}

export const BANK_LIMIT_DEFAULTS = Object.freeze({
  maxTxJeDatei: 500,
  maxTxOberGrenze: 10_000,
  maxBetragCentJeDatei: 2_500_000,
  maxBetragCentOberGrenze: 50_000_000,
});

export const BANK_HARTE_SPERREN = Object.freeze({
  LIVE_ZAHLUNG_FREIGEGEBEN,
  SEPA_AUTO_EINZUG_ERLAUBT,
  BUCHUNG_AKTIV,
  SELBSTBUCHUNG_FREIGEGEBEN,
});

const STEUERZEICHEN_RE = /[\u0000-\u001f\u007f-\u009f]/; // eslint-disable-line no-control-regex
const EBICS_ID_RE = /^[A-Za-z0-9._-]{1,35}$/;
const FINTS_BLZ_RE = /^\d{8}$/;
const FINTS_BENUTZER_RE = /^[A-Za-z0-9._@-]{1,64}$/;
const FINTS_PRODUKT_RE = /^[A-Za-z0-9._-]{4,64}$/;
const GANZZAHL_RE = /^\d+$/;

const leseEnv = (env, name) => {
  if (!env || typeof env !== "object" || !Object.hasOwn(env, name)) return undefined;
  const wert = env[name];
  return typeof wert === "string" ? wert : wert === undefined || wert === null ? undefined : String(wert);
};

const getrimmt = (env, name) => {
  const roh = leseEnv(env, name);
  if (roh === undefined) return { gesetzt: false, roh: undefined, wert: "", steuerzeichen: false };
  const steuerzeichen = STEUERZEICHEN_RE.test(roh);
  const wert = roh.trim();
  return { gesetzt: wert.length > 0, roh, wert, steuerzeichen };
};

const pruefeGrenze = (env, name, vorgabe, max, fehler) => {
  const eintrag = getrimmt(env, name);
  if (!eintrag.gesetzt) return vorgabe;
  if (eintrag.steuerzeichen || !GANZZAHL_RE.test(eintrag.wert)) {
    fehler.push({ feld: name, code: "ZAHL_UNGUELTIG", meldung: `${name} muss eine positive ganze Zahl sein.` });
    return vorgabe;
  }
  const n = Number(eintrag.wert);
  if (!Number.isSafeInteger(n) || n < 1 || n > max) {
    fehler.push({ feld: name, code: "ZAHL_AUSSERHALB_BEREICH", meldung: `${name} liegt außerhalb des zulässigen Bereichs (1 bis ${max}).` });
    return vorgabe;
  }
  return n;
};

const pruefeBankUrl = (env, name, erforderlich, fehler) => {
  const eintrag = getrimmt(env, name);
  if (!eintrag.gesetzt) {
    if (erforderlich) {
      fehler.push({ feld: name, code: "PFLICHTFELD_FEHLT", meldung: `${name} fehlt.` });
    }
    return { gesetzt: false, ok: false };
  }
  if (eintrag.steuerzeichen) {
    fehler.push({ feld: name, code: "URL_STEUERZEICHEN", meldung: `${name} enthält unzulässige Steuerzeichen.` });
    return { gesetzt: true, ok: false };
  }
  const pruef = alarmWebhookUrlPruefen(eintrag.wert);
  if (!pruef.ok) {
    fehler.push({ feld: name, code: `URL_${pruef.grund}`, meldung: `${name} wurde abgewiesen (${pruef.grund}).` });
    return { gesetzt: true, ok: false };
  }
  return { gesetzt: true, ok: true, host: new URL(pruef.url).host };
};

const pruefeMuster = (env, name, muster, erforderlich, fehler, code, hinweis) => {
  const eintrag = getrimmt(env, name);
  if (!eintrag.gesetzt) {
    if (erforderlich) fehler.push({ feld: name, code: "PFLICHTFELD_FEHLT", meldung: `${name} fehlt.` });
    return { gesetzt: false, ok: false };
  }
  if (eintrag.steuerzeichen || !muster.test(eintrag.wert)) {
    fehler.push({ feld: name, code, meldung: `${name}: ${hinweis}` });
    return { gesetzt: true, ok: false };
  }
  return { gesetzt: true, ok: true, wert: eintrag.wert };
};

/**
 * Validiert die Bankanbindungs-Umgebungsvariablen strikt fail-closed.
 * Gibt niemals Geheimwerte, URLs, Pfade oder Klartext-IBANs zurück.
 * @param {Record<string, string | undefined>} [env]
 */
export function bankKonfigAusUmgebung(env = process.env) {
  /** @type {{ feld: string, code: string, meldung: string }[]} */
  const fehler = [];

  const modusEintrag = getrimmt(env, "CENTRIC_BANK_MODUS");
  let modus = "aus";
  if (modusEintrag.gesetzt) {
    if (modusEintrag.steuerzeichen || !BANK_MODI.includes(modusEintrag.wert)) {
      fehler.push({ feld: "CENTRIC_BANK_MODUS", code: "MODUS_UNGUELTIG", meldung: "CENTRIC_BANK_MODUS muss aus, test oder produktiv sein." });
    } else {
      modus = modusEintrag.wert;
    }
  }
  const aktiv = modus !== "aus";

  const profilEintrag = getrimmt(env, "CENTRIC_BANK_PROFIL");
  /** @type {string | null} */
  let profil = null;
  if (profilEintrag.gesetzt) {
    if (profilEintrag.steuerzeichen || !BANK_PROFILE.includes(profilEintrag.wert)) {
      fehler.push({ feld: "CENTRIC_BANK_PROFIL", code: "PROFIL_UNGUELTIG", meldung: "CENTRIC_BANK_PROFIL muss grenke_business sein." });
    } else {
      profil = profilEintrag.wert;
    }
  } else if (aktiv) {
    fehler.push({ feld: "CENTRIC_BANK_PROFIL", code: "PFLICHTFELD_FEHLT", meldung: "CENTRIC_BANK_PROFIL fehlt." });
  }

  const protokollEintrag = getrimmt(env, "CENTRIC_BANK_PROTOKOLL");
  /** @type {string | null} */
  let protokoll = null;
  if (protokollEintrag.gesetzt) {
    const normalisiert = protokollEintrag.steuerzeichen
      ? null
      : normalisiereBankProtokoll(protokollEintrag.wert, "konfig");
    if (!normalisiert) {
      fehler.push({ feld: "CENTRIC_BANK_PROTOKOLL", code: "PROTOKOLL_UNGUELTIG", meldung: "CENTRIC_BANK_PROTOKOLL muss ebics30 (ebics_3_0) oder fints (fints_hbci) sein." });
    } else {
      protokoll = normalisiert;
    }
  } else if (aktiv) {
    fehler.push({ feld: "CENTRIC_BANK_PROTOKOLL", code: "PFLICHTFELD_FEHLT", meldung: "CENTRIC_BANK_PROTOKOLL fehlt." });
  }

  const ebicsPflicht = aktiv && protokoll === "ebics30";
  const fintsPflicht = aktiv && protokoll === "fints";

  const hostUrl = pruefeBankUrl(env, "CENTRIC_BANK_HOST_URL", ebicsPflicht, fehler);
  const hostId = pruefeMuster(env, "CENTRIC_BANK_HOST_ID", EBICS_ID_RE, ebicsPflicht, fehler,
    "EBICS_ID_UNGUELTIG", "ungültige EBICS-Host-ID (1 bis 35 ASCII-Zeichen).");
  const partnerId = pruefeMuster(env, "CENTRIC_BANK_PARTNER_ID", EBICS_ID_RE, ebicsPflicht, fehler,
    "EBICS_ID_UNGUELTIG", "ungültige EBICS-Partner-ID (1 bis 35 ASCII-Zeichen).");
  const userId = pruefeMuster(env, "CENTRIC_BANK_USER_ID", EBICS_ID_RE, ebicsPflicht, fehler,
    "EBICS_ID_UNGUELTIG", "ungültige EBICS-User-ID (1 bis 35 ASCII-Zeichen).");

  const glaeubigerEintrag = getrimmt(env, "CENTRIC_BANK_GLAEUBIGER_ID");
  let glaeubigerIdOk = false;
  if (!glaeubigerEintrag.gesetzt) {
    if (aktiv) {
      fehler.push({ feld: "CENTRIC_BANK_GLAEUBIGER_ID", code: "PFLICHTFELD_FEHLT", meldung: "CENTRIC_BANK_GLAEUBIGER_ID fehlt." });
    }
  } else if (glaeubigerEintrag.steuerzeichen || !glaeubigerIdNormalisieren(glaeubigerEintrag.wert)) {
    fehler.push({ feld: "CENTRIC_BANK_GLAEUBIGER_ID", code: "GLAEUBIGER_ID_UNGUELTIG", meldung: "CENTRIC_BANK_GLAEUBIGER_ID ist ungültig (EPC MOD-97)." });
  } else {
    glaeubigerIdOk = true;
  }

  const ibanEintrag = getrimmt(env, "CENTRIC_BANK_IBAN");
  /** @type {string | null} */
  let ibanMaskiert = null;
  let ibanOk = false;
  if (!ibanEintrag.gesetzt) {
    if (aktiv) {
      fehler.push({ feld: "CENTRIC_BANK_IBAN", code: "PFLICHTFELD_FEHLT", meldung: "CENTRIC_BANK_IBAN fehlt." });
    }
  } else if (ibanEintrag.steuerzeichen || !ibanNormalisieren(ibanEintrag.wert)) {
    fehler.push({ feld: "CENTRIC_BANK_IBAN", code: "IBAN_UNGUELTIG", meldung: "CENTRIC_BANK_IBAN ist ungültig (ISO 13616 / MOD-97)." });
  } else {
    ibanMaskiert = ibanMaskieren(ibanEintrag.wert);
    ibanOk = true;
  }

  const fintsUrl = pruefeBankUrl(env, "CENTRIC_BANK_FINTS_URL", fintsPflicht, fehler);
  const fintsBlz = pruefeMuster(env, "CENTRIC_BANK_FINTS_BLZ", FINTS_BLZ_RE, fintsPflicht, fehler,
    "FINTS_BLZ_UNGUELTIG", "ungültige Bankleitzahl (8 Ziffern erwartet).");
  const fintsBenutzer = pruefeMuster(env, "CENTRIC_BANK_FINTS_BENUTZER", FINTS_BENUTZER_RE, fintsPflicht, fehler,
    "FINTS_BENUTZER_UNGUELTIG", "ungültige FinTS-Benutzerkennung.");
  const fintsProdukt = pruefeMuster(env, "CENTRIC_BANK_FINTS_PRODUKT_ID", FINTS_PRODUKT_RE, fintsPflicht, fehler,
    "FINTS_PRODUKT_UNGUELTIG", "ungültige FinTS-Produktregistrierungsnummer.");

  const maxTxJeDatei = pruefeGrenze(
    env,
    "CENTRIC_BANK_MAX_TX_JE_DATEI",
    BANK_LIMIT_DEFAULTS.maxTxJeDatei,
    BANK_LIMIT_DEFAULTS.maxTxOberGrenze,
    fehler,
  );
  const maxBetragCentJeDatei = pruefeGrenze(
    env,
    "CENTRIC_BANK_MAX_BETRAG_CENT_JE_DATEI",
    BANK_LIMIT_DEFAULTS.maxBetragCentJeDatei,
    BANK_LIMIT_DEFAULTS.maxBetragCentOberGrenze,
    fehler,
  );

  const veuEintrag = getrimmt(env, "CENTRIC_BANK_VEU_PFLICHT");
  let veuPflicht = true;
  if (veuEintrag.gesetzt) {
    if (veuEintrag.wert === "true") veuPflicht = true;
    else if (veuEintrag.wert === "false") veuPflicht = false;
    else {
      fehler.push({ feld: "CENTRIC_BANK_VEU_PFLICHT", code: "VEU_PFLICHT_UNGUELTIG", meldung: "CENTRIC_BANK_VEU_PFLICHT muss true oder false sein." });
      veuPflicht = true;
    }
  }
  if (modus === "produktiv" && veuPflicht !== true) {
    fehler.push({ feld: "CENTRIC_BANK_VEU_PFLICHT", code: "VEU_PFLICHT_ERFORDERLICH", meldung: "Im Modus produktiv muss CENTRIC_BANK_VEU_PFLICHT aktiv (true) bleiben." });
  }

  return Object.freeze({
    ok: fehler.length === 0,
    modus,
    profil,
    protokoll,
    ebics: Object.freeze({
      hostUrlGesetzt: hostUrl.gesetzt,
      hostUrlOk: hostUrl.ok,
      host: hostUrl.ok ? hostUrl.host : null,
      hostIdGesetzt: hostId.gesetzt,
      hostIdOk: hostId.ok,
      partnerIdGesetzt: partnerId.gesetzt,
      partnerIdOk: partnerId.ok,
      userIdGesetzt: userId.gesetzt,
      userIdOk: userId.ok,
    }),
    fints: Object.freeze({
      urlGesetzt: fintsUrl.gesetzt,
      urlOk: fintsUrl.ok,
      host: fintsUrl.ok ? fintsUrl.host : null,
      blzGesetzt: fintsBlz.gesetzt,
      blzOk: fintsBlz.ok,
      benutzerGesetzt: fintsBenutzer.gesetzt,
      benutzerOk: fintsBenutzer.ok,
      produktIdGesetzt: fintsProdukt.gesetzt,
      produktIdOk: fintsProdukt.ok,
    }),
    glaeubigerIdGesetzt: glaeubigerEintrag.gesetzt,
    glaeubigerIdOk,
    ibanGesetzt: ibanEintrag.gesetzt,
    ibanOk,
    ibanMaskiert,
    limits: Object.freeze({
      maxTxJeDatei,
      maxBetragCentJeDatei,
    }),
    veuPflicht,
    fehler: Object.freeze(fehler.map((f) => Object.freeze(f))),
  });
}

/**
 * Prüft fail-closed, ob eine produktive Bankfreigabe zulässig wäre.
 * Umgebungsvariablen können keine der vier geschlossenen Code-Konstanten öffnen.
 * Selbst ein übergebenes `schalter`-Objekt kann eine geschlossene Code-Konstante
 * ausschließlich weiter schließen, niemals öffnen.
 * @param {Record<string, string | undefined>} [env]
 * @param {Partial<typeof BANK_HARTE_SPERREN>} [schalter]
 */
export function bankFreigabeVoraussetzungenPruefen(env = process.env, schalter = undefined) {
  const konfig = bankKonfigAusUmgebung(env);
  const override = schalter && typeof schalter === "object" ? schalter : {};

  const harteSperren = Object.freeze({
    LIVE_ZAHLUNG_FREIGEGEBEN: LIVE_ZAHLUNG_FREIGEGEBEN === true && override.LIVE_ZAHLUNG_FREIGEGEBEN !== false,
    SEPA_AUTO_EINZUG_ERLAUBT: SEPA_AUTO_EINZUG_ERLAUBT === true && override.SEPA_AUTO_EINZUG_ERLAUBT !== false,
    BUCHUNG_AKTIV: BUCHUNG_AKTIV === true && override.BUCHUNG_AKTIV !== false,
    SELBSTBUCHUNG_FREIGEGEBEN: SELBSTBUCHUNG_FREIGEGEBEN === true && override.SELBSTBUCHUNG_FREIGEGEBEN !== false,
  });

  const envUmgehungVersuche = Object.keys(BANK_HARTE_SPERREN).filter((name) => {
    const wert = getrimmt(env, name);
    return wert.gesetzt && wert.wert.toLowerCase() !== "false" && wert.wert !== "0";
  });

  /** @type {string[]} */
  const blocker = [];
  if (!harteSperren.LIVE_ZAHLUNG_FREIGEGEBEN) blocker.push("LIVE_ZAHLUNG_FREIGEGEBEN_FALSE");
  if (!harteSperren.SEPA_AUTO_EINZUG_ERLAUBT) blocker.push("SEPA_AUTO_EINZUG_ERLAUBT_FALSE");
  if (!harteSperren.BUCHUNG_AKTIV) blocker.push("BUCHUNG_AKTIV_FALSE");
  if (!harteSperren.SELBSTBUCHUNG_FREIGEGEBEN) blocker.push("SELBSTBUCHUNG_FREIGEGEBEN_FALSE");
  if (envUmgehungVersuche.length > 0) blocker.push("ENV_UMGEHUNGSVERSUCH_ABGEWIESEN");
  if (konfig.modus !== "produktiv") blocker.push("BANK_MODUS_NICHT_PRODUKTIV");
  if (!konfig.ok) blocker.push("BANK_KONFIG_UNGUELTIG");
  if (!konfig.veuPflicht) blocker.push("VEU_PFLICHT_DEAKTIVIERT");

  const produktivErlaubt = blocker.length === 0;
  return Object.freeze({
    ok: produktivErlaubt,
    freigegeben: produktivErlaubt,
    produktivErlaubt,
    modus: konfig.modus,
    harteSperren,
    envUmgehungErkannt: envUmgehungVersuche.length > 0,
    envUmgehungVersuche: Object.freeze(envUmgehungVersuche),
    konfigOk: konfig.ok,
    konfigFehler: konfig.fehler,
    blocker: Object.freeze(blocker),
    hinweis: produktivErlaubt
      ? "Alle Code-Gates und Bankkonfigurationsprüfungen sind bestanden."
      : "Fail-closed gesperrt: Umgebungsvariablen können geschlossene Code-Sperren nicht umgehen.",
  });
}

/**
 * Maschinenlesbare Checkliste ausschließlich der offenen bankseitigen Voraussetzungen.
 * Kein Punkt ist ein Code-Blocker; alle Punkte bleiben bis zur Bankbestätigung unbestätigt.
 */
export function bankAnschlussVoraussetzungen() {
  const voraussetzungen = Object.freeze([
    Object.freeze({
      id: "grenke-konto",
      titel: "GRENKE Business Einzelunternehmen Kontoeröffnung",
      beschreibung: "Abgeschlossene Kontoeröffnung inkl. freigegebener IBAN für das Einzelunternehmen.",
      umgebungsvariablen: Object.freeze(["CENTRIC_BANK_PROFIL", "CENTRIC_BANK_IBAN"]),
      unbestaetigt: true,
      bankseitig: true,
      keinCodeBlocker: true,
    }),
    Object.freeze({
      id: "bundesbank-glaeubiger-id",
      titel: "Bundesbank Gläubiger-ID",
      beschreibung: "Beantragte und zugeteilte SEPA-Gläubiger-Identifikationsnummer der Deutschen Bundesbank.",
      umgebungsvariablen: Object.freeze(["CENTRIC_BANK_GLAEUBIGER_ID"]),
      unbestaetigt: true,
      bankseitig: true,
      keinCodeBlocker: true,
    }),
    Object.freeze({
      id: "ebics30-freischaltung",
      titel: "EBICS 3.0 Freischaltung und Kennungen",
      beschreibung: "Bankseitige EBICS-3.0-Freischaltung sowie schriftlich übermittelte Host-URL, HostID, PartnerID und UserID.",
      umgebungsvariablen: Object.freeze([
        "CENTRIC_BANK_PROTOKOLL",
        "CENTRIC_BANK_HOST_URL",
        "CENTRIC_BANK_HOST_ID",
        "CENTRIC_BANK_PARTNER_ID",
        "CENTRIC_BANK_USER_ID",
      ]),
      unbestaetigt: true,
      bankseitig: true,
      keinCodeBlocker: true,
    }),
    Object.freeze({
      id: "ebics-schluessel-ini-hia-h3k",
      titel: "INI/HIA/H3K-Schlüsselinitialisierung und Freigabebrief",
      beschreibung: "Bankseitig freigeschaltete Teilnehmerschlüssel (INI, HIA, H3K) nach Versand und Prüfung des unterschriebenen Freigabebriefs.",
      umgebungsvariablen: Object.freeze(["CENTRIC_BANK_PROTOKOLL", "CENTRIC_BANK_USER_ID"]),
      unbestaetigt: true,
      bankseitig: true,
      keinCodeBlocker: true,
    }),
    Object.freeze({
      id: "veu-unterschriftsklasse",
      titel: "VEU-Unterschriftsklasse",
      beschreibung: "Bestätigte Verteilte Elektronische Unterschrift (z. B. Klasse E/A/B) und Freigaberegel für Sammeleinzug.",
      umgebungsvariablen: Object.freeze(["CENTRIC_BANK_VEU_PFLICHT"]),
      unbestaetigt: true,
      bankseitig: true,
      keinCodeBlocker: true,
    }),
    Object.freeze({
      id: "datei-betrags-limits",
      titel: "Bestätigte Datei- und Betragslimits",
      beschreibung: "Von der Bank schriftlich bestätigte Obergrenzen für Transaktionen und Gesamtbetrag je Einreichungsdatei.",
      umgebungsvariablen: Object.freeze(["CENTRIC_BANK_MAX_TX_JE_DATEI", "CENTRIC_BANK_MAX_BETRAG_CENT_JE_DATEI"]),
      unbestaetigt: true,
      bankseitig: true,
      keinCodeBlocker: true,
    }),
    Object.freeze({
      id: "camt054-einzelaufloesung",
      titel: "camt.054-Einzelauflösung von Sammelgutschriften",
      beschreibung: "Bankseitige Aktivierung der camt.054-Detailauslieferung für Einzelsätze in SEPA-Sammelgutschriften und Rücklastschriften.",
      umgebungsvariablen: Object.freeze(["CENTRIC_BANK_PROTOKOLL"]),
      unbestaetigt: true,
      bankseitig: true,
      keinCodeBlocker: true,
    }),
    Object.freeze({
      id: "fints-fallback",
      titel: "FinTS-Fallback-Bestätigung",
      beschreibung: "Schriftliche Bestätigung, ob FinTS als Ausweichprotokoll inkl. BLZ, Benutzerkennung und Produkt-ID verfügbar ist.",
      umgebungsvariablen: Object.freeze([
        "CENTRIC_BANK_FINTS_URL",
        "CENTRIC_BANK_FINTS_BLZ",
        "CENTRIC_BANK_FINTS_BENUTZER",
        "CENTRIC_BANK_FINTS_PRODUKT_ID",
      ]),
      unbestaetigt: true,
      bankseitig: true,
      keinCodeBlocker: true,
    }),
  ]);

  return Object.freeze({
    schema: "centric-bank-voraussetzungen/v1",
    profil: "grenke_business",
    gesamtOffen: voraussetzungen.length,
    keinCodeBlocker: true,
    voraussetzungen,
  });
}
