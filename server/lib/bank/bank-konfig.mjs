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
import { pspBasisUrlPruefen } from "../zahlungs-http-transport.mjs";
import {
  glaeubigerIdNormalisieren,
  ibanNormalisieren,
  ibanMaskieren,
} from "../zahlungsadapter.mjs";
import { istFreigegeben } from "../betreiber-freigaben-leser.mjs";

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
  get LIVE_ZAHLUNG_FREIGEGEBEN() { return istFreigegeben("LIVE_ZAHLUNG_FREIGEGEBEN") === true; },
  get SEPA_AUTO_EINZUG_ERLAUBT() { return istFreigegeben("SEPA_AUTO_EINZUG_ERLAUBT") === true; },
  get BUCHUNG_AKTIV() { return istFreigegeben("BUCHUNG_AKTIV") === true; },
  get SELBSTBUCHUNG_FREIGEGEBEN() { return istFreigegeben("SELBSTBUCHUNG_FREIGEGEBEN") === true; },
});

export const BANK_SIDECAR_DEFAULTS = Object.freeze({
  timeoutMs: 15_000,
  minTimeoutMs: 500,
  maxTimeoutMs: 60_000,
  maxAntwortBytes: 512 * 1024,
  minAntwortBytes: 1024,
  maxAntwortBytesOberGrenze: 16 * 1024 * 1024,
  erlaubteLoopbackHosts: Object.freeze(["127.0.0.1", "localhost", "::1"]),
});

const LOOPBACK_HOST_MENGE = new Set(["127.0.0.1", "localhost", "::1", "0:0:0:0:0:0:0:1"]);
const HOST_EINFACH_RE = /^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/;
const IPV4_OBFUSKIERT_RE = /^(?:0x[0-9a-f]+|\d+|0[0-7]+\.[0-9.]+|\d+\.\d+)$/i;
const PORT_NUMMER_RE = /^\d{1,5}$/;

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
    LIVE_ZAHLUNG_FREIGEGEBEN: istFreigegeben("LIVE_ZAHLUNG_FREIGEGEBEN") === true && override.LIVE_ZAHLUNG_FREIGEGEBEN !== false,
    SEPA_AUTO_EINZUG_ERLAUBT: istFreigegeben("SEPA_AUTO_EINZUG_ERLAUBT") === true && override.SEPA_AUTO_EINZUG_ERLAUBT !== false,
    BUCHUNG_AKTIV: istFreigegeben("BUCHUNG_AKTIV") === true && override.BUCHUNG_AKTIV !== false,
    SELBSTBUCHUNG_FREIGEGEBEN: istFreigegeben("SELBSTBUCHUNG_FREIGEGEBEN") === true && override.SELBSTBUCHUNG_FREIGEGEBEN !== false,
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

function hostnameNormalisieren(hostRoh) {
  const s = String(hostRoh || "").trim().replace(/^\[|\]$/g, "").toLowerCase().replace(/\.+$/, "");
  return s === "0:0:0:0:0:0:0:1" ? "::1" : s;
}

function portPruefen(portRoh) {
  if (!PORT_NUMMER_RE.test(portRoh)) return null;
  const n = Number(portRoh);
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? String(n) : null;
}

function allowlistEintragParsen(eintragRoh) {
  if (typeof eintragRoh !== "string" || STEUERZEICHEN_RE.test(eintragRoh)) return null;
  const s = eintragRoh.trim().toLowerCase();
  if (!s || s.includes("*") || s.includes("/") || s.includes("\\") || s.includes("?") || s.includes("#") || s.includes("@") || s.includes("%") || /\s/.test(s)) {
    return null;
  }
  if (s.startsWith("[")) {
    const ende = s.indexOf("]");
    if (ende <= 1) return null;
    const host = hostnameNormalisieren(s.slice(1, ende));
    if (host !== "::1") return null;
    const rest = s.slice(ende + 1);
    if (!rest) return { hostname: "::1", port: null, schluessel: "::1" };
    if (!rest.startsWith(":")) return null;
    const port = portPruefen(rest.slice(1));
    return port ? { hostname: "::1", port, schluessel: `[::1]:${port}` } : null;
  }
  if (s === "::1") return { hostname: "::1", port: null, schluessel: "::1" };
  const teile = s.split(":");
  if (teile.length > 2) return null;
  const hostname = hostnameNormalisieren(teile[0]);
  if (!hostname || IPV4_OBFUSKIERT_RE.test(hostname) || !HOST_EINFACH_RE.test(hostname)) return null;
  if (teile.length === 1) return { hostname, port: null, schluessel: hostname };
  const port = portPruefen(teile[1]);
  return port ? { hostname, port, schluessel: `${hostname}:${port}` } : null;
}

/**
 * Normalisiert eine explizite Host-/Host:Port-Allowlist für den Bank-Sidecar
 * (keine Wildcards, keine Pfade, keine Query-/Hash-Anteile, keine Credentials).
 * @param {unknown} allowlist
 */
export function bankSidecarAllowlistNormalisieren(allowlist) {
  if (allowlist === undefined || allowlist === null || allowlist === "") {
    return Object.freeze({ ok: true, eintraege: Object.freeze([]) });
  }
  const rohListe = Array.isArray(allowlist)
    ? allowlist
    : (typeof allowlist === "string" ? allowlist.split(",") : null);
  if (!rohListe) {
    return Object.freeze({ ok: false, grund: "ALLOWLIST_UNGUELTIG", eintraege: Object.freeze([]) });
  }
  /** @type {string[]} */
  const eintraege = [];
  const gesehen = new Set();
  for (const roh of rohListe) {
    if (typeof roh !== "string") {
      return Object.freeze({ ok: false, grund: "ALLOWLIST_UNGUELTIG", eintraege: Object.freeze([]) });
    }
    if (!Array.isArray(allowlist) && roh.trim() === "") continue;
    const geparst = allowlistEintragParsen(roh);
    if (!geparst) {
      return Object.freeze({ ok: false, grund: "ALLOWLIST_UNGUELTIG", eintraege: Object.freeze([]) });
    }
    if (!gesehen.has(geparst.schluessel)) {
      gesehen.add(geparst.schluessel);
      eintraege.push(geparst.schluessel);
    }
  }
  return Object.freeze({ ok: true, eintraege: Object.freeze(eintraege) });
}

function hostInAllowlist(hostname, effPort, allowlistEintraege) {
  for (const eintrag of allowlistEintraege) {
    const geparst = allowlistEintragParsen(eintrag);
    if (!geparst || geparst.hostname !== hostname) continue;
    if (geparst.port === null || geparst.port === effPort) return true;
  }
  return false;
}

/**
 * Strenger SSRF-/Loopback-/Allowlist-Guard für Bank-Sidecar-Basis-URLs.
 * - HTTP ist ausschließlich für exaktes Loopback (`127.0.0.1`, `localhost`, `[::1]`) zulässig.
 * - Außerhalb von Loopback gelten `https:`, `pspBasisUrlPruefen()` (voller SSRF-Schutz)
 *   und eine explizite Host-Allowlist (fail-closed ohne Allowlist).
 * - Gibt niemals unbereinigte URL-Bestandteile in Fehlern zurück.
 * @param {unknown} roh
 * @param {{
 *   allowlist?: string | string[],
 *   loopbackHttpErlaubt?: boolean,
 *   ohneAllowlistExternErlaubt?: boolean,
 * }} [optionen]
 */
export function bankSidecarUrlPruefen(roh, optionen = {}) {
  const opt = optionen && typeof optionen === "object" ? optionen : {};
  if (typeof roh !== "string" || !roh.trim()) {
    return { ok: false, grund: "URL_LEER" };
  }
  if (STEUERZEICHEN_RE.test(roh)) {
    return { ok: false, grund: "URL_STEUERZEICHEN" };
  }
  const text = roh.trim();
  if (/\s/.test(text)) {
    return { ok: false, grund: "URL_UNGUELTIG" };
  }
  const authority = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)/i.exec(text)?.[1] ?? "";
  if (authority.includes("@")) {
    return { ok: false, grund: "ZUGANGSDATEN_IN_URL" };
  }
  if (authority.includes("%")) {
    return { ok: false, grund: "ZIEL_NICHT_ERLAUBT" };
  }
  const rohHost = /^([^:[\]]+)(?::\d*)?$/.exec(authority)?.[1]?.toLowerCase() || "";
  if (rohHost && IPV4_OBFUSKIERT_RE.test(rohHost)) {
    return { ok: false, grund: "ZIEL_NICHT_ERLAUBT" };
  }

  const allow = bankSidecarAllowlistNormalisieren(opt.allowlist);
  if (!allow.ok) {
    return { ok: false, grund: allow.grund };
  }

  let parsed;
  try {
    parsed = new URL(text);
  } catch {
    return { ok: false, grund: "URL_UNGUELTIG" };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, grund: "PROTOKOLL_UNGUELTIG" };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, grund: "ZUGANGSDATEN_IN_URL" };
  }
  if (parsed.search || parsed.hash || text.includes("?") || text.includes("#")) {
    return { ok: false, grund: "QUERY_ODER_HASH_VERBOTEN" };
  }
  const rohPfadMatch = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*([^?#]*)/i.exec(text);
  const rohPfad = rohPfadMatch ? rohPfadMatch[1] : "";
  if (
    rohPfad.includes("\\")
    || /(?:^|\/)(?:\.\.|%2e%2e|%2e\.|\.%2e)(?:\/|$)/i.test(rohPfad)
    || /%2f|%5c/i.test(rohPfad)
    || parsed.pathname.includes("\\")
    || parsed.pathname.split("/").includes("..")
  ) {
    return { ok: false, grund: "PFAD_UNGUELTIG" };
  }

  const hostname = hostnameNormalisieren(parsed.hostname);
  if (!hostname) {
    return { ok: false, grund: "ZIEL_NICHT_ERLAUBT" };
  }
  const effPort = parsed.port || (parsed.protocol === "https:" ? "443" : "80");
  const istLoopback = LOOPBACK_HOST_MENGE.has(parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.+$/, ""));

  if (istLoopback) {
    if (parsed.protocol === "http:" && opt.loopbackHttpErlaubt === false) {
      return { ok: false, grund: "NUR_HTTPS" };
    }
    if (allow.eintraege.length > 0 && !hostInAllowlist(hostname, effPort, allow.eintraege)) {
      return { ok: false, grund: "HOST_NICHT_IN_ALLOWLIST" };
    }
    return {
      ok: true,
      url: parsed.toString().replace(/\/+$/, ""),
      host: parsed.host,
      hostname,
      protokoll: parsed.protocol.slice(0, -1),
      istLoopback: true,
    };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, grund: "NUR_HTTPS" };
  }
  const pspPruef = pspBasisUrlPruefen(text);
  if (!pspPruef.ok) {
    return { ok: false, grund: pspPruef.grund };
  }
  if (allow.eintraege.length === 0) {
    if (opt.ohneAllowlistExternErlaubt !== true) {
      return { ok: false, grund: "ALLOWLIST_ERFORDERLICH" };
    }
  } else if (!hostInAllowlist(hostname, effPort, allow.eintraege)) {
    return { ok: false, grund: "HOST_NICHT_IN_ALLOWLIST" };
  }
  return {
    ok: true,
    url: pspPruef.url,
    host: parsed.host,
    hostname,
    protokoll: "https",
    istLoopback: false,
  };
}

function begrenzteZahlPruefen(wert, vorgabe, min, max, feld, fehler) {
  if (wert === undefined || wert === null || wert === "") return vorgabe;
  if (typeof wert === "string") {
    if (STEUERZEICHEN_RE.test(wert) || !GANZZAHL_RE.test(wert.trim())) {
      fehler.push({ feld, code: "ZAHL_UNGUELTIG", meldung: `${feld} muss eine positive ganze Zahl sein.` });
      return vorgabe;
    }
    const n = Number(wert.trim());
    if (!Number.isSafeInteger(n) || n < min || n > max) {
      fehler.push({ feld, code: "ZAHL_AUSSERHALB_BEREICH", meldung: `${feld} liegt außerhalb des zulässigen Bereichs (${min} bis ${max}).` });
      return vorgabe;
    }
    return n;
  }
  if (typeof wert !== "number" || !Number.isSafeInteger(wert) || wert < min || wert > max) {
    fehler.push({ feld, code: "ZAHL_AUSSERHALB_BEREICH", meldung: `${feld} liegt außerhalb des zulässigen Bereichs (${min} bis ${max}).` });
    return vorgabe;
  }
  return wert;
}

/**
 * Validiert eine optionale Bank-Sidecar-Konfiguration strikt fail-closed.
 * Gibt niemals die Roh-URL, Pfade oder Zugangs-Tokens zurück.
 * @param {{
 *   url?: unknown,
 *   allowlist?: unknown,
 *   modus?: unknown,
 *   timeoutMs?: unknown,
 *   maxAntwortBytes?: unknown,
 *   token?: unknown,
 *   loopbackHttpErlaubt?: boolean,
 * }} [eingabe]
 */
export function bankSidecarKonfigValidieren(eingabe = {}) {
  const cfg = eingabe && typeof eingabe === "object" ? eingabe : {};
  /** @type {{ feld: string, code: string, meldung: string }[]} */
  const fehler = [];

  let modus = "aus";
  if (cfg.modus !== undefined && cfg.modus !== null && cfg.modus !== "") {
    if (typeof cfg.modus !== "string" || STEUERZEICHEN_RE.test(cfg.modus) || !BANK_MODI.includes(cfg.modus.trim())) {
      fehler.push({ feld: "modus", code: "MODUS_UNGUELTIG", meldung: "Sidecar-Modus muss aus, test oder produktiv sein." });
    } else {
      modus = cfg.modus.trim();
    }
  }

  const timeoutMs = begrenzteZahlPruefen(
    cfg.timeoutMs,
    BANK_SIDECAR_DEFAULTS.timeoutMs,
    BANK_SIDECAR_DEFAULTS.minTimeoutMs,
    BANK_SIDECAR_DEFAULTS.maxTimeoutMs,
    "timeoutMs",
    fehler,
  );
  const maxAntwortBytes = begrenzteZahlPruefen(
    cfg.maxAntwortBytes,
    BANK_SIDECAR_DEFAULTS.maxAntwortBytes,
    BANK_SIDECAR_DEFAULTS.minAntwortBytes,
    BANK_SIDECAR_DEFAULTS.maxAntwortBytesOberGrenze,
    "maxAntwortBytes",
    fehler,
  );

  const allow = bankSidecarAllowlistNormalisieren(cfg.allowlist);
  if (!allow.ok) {
    fehler.push({ feld: "allowlist", code: allow.grund, meldung: "Sidecar-Allowlist ist ungültig." });
  }

  const tokenRoh = cfg.token;
  let tokenHinterlegt = false;
  if (tokenRoh !== undefined && tokenRoh !== null && tokenRoh !== "") {
    if (typeof tokenRoh !== "string" || STEUERZEICHEN_RE.test(tokenRoh) || tokenRoh.trim().length < 16) {
      fehler.push({ feld: "token", code: "TOKEN_UNGUELTIG", meldung: "Sidecar-Token ist ungültig (min. 16 Zeichen ohne Steuerzeichen)." });
    } else {
      tokenHinterlegt = true;
    }
  }

  const urlGesetzt = typeof cfg.url === "string"
    ? cfg.url.trim().length > 0
    : (cfg.url !== undefined && cfg.url !== null);
  let urlOk = false;
  let host = null;
  let hostname = null;
  let protokoll = null;
  let istLoopback = false;
  let urlFehlerGrund = null;

  if (urlGesetzt) {
    const pruef = bankSidecarUrlPruefen(cfg.url, {
      allowlist: allow.ok ? allow.eintraege : [],
      loopbackHttpErlaubt: cfg.loopbackHttpErlaubt !== false,
    });
    if (!pruef.ok) {
      urlFehlerGrund = pruef.grund;
      fehler.push({ feld: "url", code: `URL_${pruef.grund}`, meldung: `Sidecar-URL wurde abgewiesen (${pruef.grund}).` });
    } else {
      urlOk = true;
      host = pruef.host;
      hostname = pruef.hostname;
      protokoll = pruef.protokoll;
      istLoopback = pruef.istLoopback;
    }
  }

  return Object.freeze({
    konfiguriert: urlGesetzt,
    ok: fehler.length === 0,
    modus,
    urlOk,
    urlFehlerGrund,
    host,
    hostname,
    protokoll,
    istLoopback,
    allowlist: allow.eintraege,
    timeoutMs,
    maxAntwortBytes,
    tokenHinterlegt,
    fehler: Object.freeze(fehler.map((f) => Object.freeze(f))),
  });
}
