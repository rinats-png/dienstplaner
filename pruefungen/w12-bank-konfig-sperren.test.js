/* ==========================================================================
   W12-KONFIG — Bank-Konfigurationsvalidator, Fail-Closed-Sperren & Checkliste
   (2026-12-28)

   Ausschließlich synthetische Testdaten (ISO-13616-/EPC-Musterwerte),
   null Bankkontakt, null echte Zugangsdaten, keine freie Uhr.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BANK_HARTE_SPERREN,
  BANK_LIMIT_DEFAULTS,
  bankKonfigAusUmgebung,
  bankFreigabeVoraussetzungenPruefen,
  bankAnschlussVoraussetzungen,
} from "../server/lib/bank/bank-konfig.mjs";
import { SYNTHETISCHE_TEST_IBANS, SYNTHETISCHE_TEST_GLAEUBIGER_IDS } from "../server/lib/sepa-mandat.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEST_IBAN = SYNTHETISCHE_TEST_IBANS[0];
const TEST_GLAEUBIGER = SYNTHETISCHE_TEST_GLAEUBIGER_IDS[0];

const GUELTIGE_EBICS_ENV = Object.freeze({
  CENTRIC_BANK_MODUS: "test",
  CENTRIC_BANK_PROFIL: "grenke_business",
  CENTRIC_BANK_PROTOKOLL: "ebics30",
  CENTRIC_BANK_HOST_URL: "https://ebics.bank.example/ebicsweb",
  CENTRIC_BANK_HOST_ID: "TESTHOST1",
  CENTRIC_BANK_PARTNER_ID: "PARTNER01",
  CENTRIC_BANK_USER_ID: "USER01",
  CENTRIC_BANK_GLAEUBIGER_ID: TEST_GLAEUBIGER,
  CENTRIC_BANK_IBAN: TEST_IBAN,
  CENTRIC_BANK_MAX_TX_JE_DATEI: "250",
  CENTRIC_BANK_MAX_BETRAG_CENT_JE_DATEI: "1500000",
  CENTRIC_BANK_VEU_PFLICHT: "true",
});

const GUELTIGE_FINTS_ENV = Object.freeze({
  CENTRIC_BANK_MODUS: "test",
  CENTRIC_BANK_PROFIL: "grenke_business",
  CENTRIC_BANK_PROTOKOLL: "fints",
  CENTRIC_BANK_FINTS_URL: "https://fints.bank.example/hbci",
  CENTRIC_BANK_FINTS_BLZ: "37040044",
  CENTRIC_BANK_FINTS_BENUTZER: "demo.user",
  CENTRIC_BANK_FINTS_PRODUKT_ID: "PROD1234",
  CENTRIC_BANK_GLAEUBIGER_ID: TEST_GLAEUBIGER,
  CENTRIC_BANK_IBAN: TEST_IBAN,
});

describe("W12-KONFIG: bankKonfigAusUmgebung", () => {
  it("bleibt ohne Umgebungsvariablen fail-closed auf modus=aus mit konservativen Defaults", () => {
    const r = bankKonfigAusUmgebung({});
    expect(r.ok).toBe(true);
    expect(r.modus).toBe("aus");
    expect(r.profil).toBeNull();
    expect(r.protokoll).toBeNull();
    expect(r.limits).toEqual({
      maxTxJeDatei: BANK_LIMIT_DEFAULTS.maxTxJeDatei,
      maxBetragCentJeDatei: BANK_LIMIT_DEFAULTS.maxBetragCentJeDatei,
    });
    expect(r.veuPflicht).toBe(true);
    expect(r.ibanMaskiert).toBeNull();
    expect(r.fehler).toEqual([]);
  });

  it("akzeptiert gültige EBICS-3.0-Testkonfiguration und gibt IBAN nur maskiert zurück", () => {
    const r = bankKonfigAusUmgebung(GUELTIGE_EBICS_ENV);
    expect(r.ok).toBe(true);
    expect(r.modus).toBe("test");
    expect(r.profil).toBe("grenke_business");
    expect(r.protokoll).toBe("ebics30");
    expect(r.ebics).toMatchObject({ hostUrlOk: true, host: "ebics.bank.example", hostIdOk: true, partnerIdOk: true, userIdOk: true });
    expect(r.glaeubigerIdOk).toBe(true);
    expect(r.ibanOk).toBe(true);
    expect(r.ibanMaskiert).toBe("DE**...3000");
    expect(JSON.stringify(r)).not.toContain(TEST_IBAN);
    expect(JSON.stringify(r)).not.toContain(TEST_GLAEUBIGER);
    expect(JSON.stringify(r)).not.toContain("ebicsweb");
    expect(r.limits).toEqual({ maxTxJeDatei: 250, maxBetragCentJeDatei: 1_500_000 });
    expect(r.veuPflicht).toBe(true);
  });

  it("akzeptiert gültige FinTS-Alternativkonfiguration", () => {
    const r = bankKonfigAusUmgebung(GUELTIGE_FINTS_ENV);
    expect(r.ok).toBe(true);
    expect(r.protokoll).toBe("fints");
    expect(r.fints).toMatchObject({ urlOk: true, host: "fints.bank.example", blzOk: true, benutzerOk: true, produktIdOk: true });
    expect(r.ebics.hostUrlGesetzt).toBe(false);
    expect(r.ibanMaskiert).toBe("DE**...3000");
  });

  it("weist unvollständige Pflichtfelder im Modus test fail-closed ab", () => {
    const r = bankKonfigAusUmgebung({ CENTRIC_BANK_MODUS: "test" });
    expect(r.ok).toBe(false);
    const felder = r.fehler.map((f) => f.feld);
    expect(felder).toEqual(expect.arrayContaining([
      "CENTRIC_BANK_PROFIL",
      "CENTRIC_BANK_PROTOKOLL",
      "CENTRIC_BANK_GLAEUBIGER_ID",
      "CENTRIC_BANK_IBAN",
    ]));
  });

  it("weist HTTP, SSRF-Ziele, Zugangsdaten und Query/Hash ab ohne Werte in Fehlermeldungen zu spiegeln", () => {
    const schlechteUrls = [
      "http://ebics.bank.example/ebicsweb",
      "https://127.0.0.1/ebicsweb",
      "https://localhost/ebicsweb",
      "https://169.254.169.254/latest",
      "https://[::1]/ebicsweb",
      "https://user:pass@ebics.bank.example/ebicsweb",
      "https://ebics.bank.example/ebicsweb?geheim=pfad",
      "https://ebics.bank.example/ebicsweb#teil",
    ];
    for (const url of schlechteUrls) {
      const r = bankKonfigAusUmgebung({ ...GUELTIGE_EBICS_ENV, CENTRIC_BANK_HOST_URL: url });
      expect(r.ok, url).toBe(false);
      expect(r.fehler.some((f) => f.feld === "CENTRIC_BANK_HOST_URL"), url).toBe(true);
      expect(JSON.stringify(r.fehler), url).not.toContain(url);
      expect(JSON.stringify(r.fehler), url).not.toContain("geheim=pfad");
      expect(JSON.stringify(r.fehler), url).not.toContain("user:pass");
    }
    const rFints = bankKonfigAusUmgebung({ ...GUELTIGE_FINTS_ENV, CENTRIC_BANK_FINTS_URL: "http://fints.bank.example/hbci" });
    expect(rFints.ok).toBe(false);
    expect(rFints.fehler.some((f) => f.feld === "CENTRIC_BANK_FINTS_URL" && f.code === "URL_NUR_HTTPS")).toBe(true);
  });

  it("weist ungültige Gläubiger-ID, IBAN, Modus, Profil, Protokoll, FinTS-BLZ, Limits und VEU-Wert ohne Rohwert-Leak ab", () => {
    const r = bankKonfigAusUmgebung({
      CENTRIC_BANK_MODUS: "PRODUKTIV",
      CENTRIC_BANK_PROFIL: "fremdbank",
      CENTRIC_BANK_PROTOKOLL: "xml",
      CENTRIC_BANK_GLAEUBIGER_ID: "DE00ZZZ00000000001",
      CENTRIC_BANK_IBAN: "DE00370400440532013000",
      CENTRIC_BANK_FINTS_BLZ: "1234",
      CENTRIC_BANK_MAX_TX_JE_DATEI: "999999",
      CENTRIC_BANK_MAX_BETRAG_CENT_JE_DATEI: "-10",
      CENTRIC_BANK_VEU_PFLICHT: "vielleicht",
    });
    expect(r.ok).toBe(false);
    const codes = new Map(r.fehler.map((f) => [f.feld, f.code]));
    expect(codes.get("CENTRIC_BANK_MODUS")).toBe("MODUS_UNGUELTIG");
    expect(codes.get("CENTRIC_BANK_PROFIL")).toBe("PROFIL_UNGUELTIG");
    expect(codes.get("CENTRIC_BANK_PROTOKOLL")).toBe("PROTOKOLL_UNGUELTIG");
    expect(codes.get("CENTRIC_BANK_GLAEUBIGER_ID")).toBe("GLAEUBIGER_ID_UNGUELTIG");
    expect(codes.get("CENTRIC_BANK_IBAN")).toBe("IBAN_UNGUELTIG");
    expect(codes.get("CENTRIC_BANK_FINTS_BLZ")).toBe("FINTS_BLZ_UNGUELTIG");
    expect(codes.get("CENTRIC_BANK_MAX_TX_JE_DATEI")).toBe("ZAHL_AUSSERHALB_BEREICH");
    expect(codes.get("CENTRIC_BANK_MAX_BETRAG_CENT_JE_DATEI")).toBe("ZAHL_UNGUELTIG");
    expect(codes.get("CENTRIC_BANK_VEU_PFLICHT")).toBe("VEU_PFLICHT_UNGUELTIG");
    expect(r.veuPflicht).toBe(true);
    const fehlerText = JSON.stringify(r.fehler);
    expect(fehlerText).not.toContain("DE00ZZZ00000000001");
    expect(fehlerText).not.toContain("DE00370400440532013000");
    expect(fehlerText).not.toContain("vielleicht");
  });

  it("verlangt im Modus produktiv zwingend CENTRIC_BANK_VEU_PFLICHT=true", () => {
    const r = bankKonfigAusUmgebung({
      ...GUELTIGE_EBICS_ENV,
      CENTRIC_BANK_MODUS: "produktiv",
      CENTRIC_BANK_VEU_PFLICHT: "false",
    });
    expect(r.ok).toBe(false);
    expect(r.fehler.some((f) => f.feld === "CENTRIC_BANK_VEU_PFLICHT" && f.code === "VEU_PFLICHT_ERFORDERLICH")).toBe(true);
  });
});

describe("W12-KONFIG: Harte Code-Sperren nicht per Env übersteuerbar", () => {
  it("alle vier Code-Konstanten sind fest false", () => {
    expect(BANK_HARTE_SPERREN).toEqual({
      LIVE_ZAHLUNG_FREIGEGEBEN: false,
      SEPA_AUTO_EINZUG_ERLAUBT: false,
      BUCHUNG_AKTIV: false,
      SELBSTBUCHUNG_FREIGEGEBEN: false,
    });
  });

  it("produktiv scheitert fail-closed selbst wenn Env UND schalter-Parameter alle Sperren auf true setzen", () => {
    const angriffEnv = {
      ...GUELTIGE_EBICS_ENV,
      CENTRIC_BANK_MODUS: "produktiv",
      LIVE_ZAHLUNG_FREIGEGEBEN: "true",
      SEPA_AUTO_EINZUG_ERLAUBT: "true",
      BUCHUNG_AKTIV: "true",
      SELBSTBUCHUNG_FREIGEGEBEN: "true",
    };
    const r = bankFreigabeVoraussetzungenPruefen(angriffEnv, {
      LIVE_ZAHLUNG_FREIGEGEBEN: true,
      SEPA_AUTO_EINZUG_ERLAUBT: true,
      BUCHUNG_AKTIV: true,
      SELBSTBUCHUNG_FREIGEGEBEN: true,
    });
    expect(r.ok).toBe(false);
    expect(r.freigegeben).toBe(false);
    expect(r.produktivErlaubt).toBe(false);
    expect(r.envUmgehungErkannt).toBe(true);
    expect(r.harteSperren).toEqual({
      LIVE_ZAHLUNG_FREIGEGEBEN: false,
      SEPA_AUTO_EINZUG_ERLAUBT: false,
      BUCHUNG_AKTIV: false,
      SELBSTBUCHUNG_FREIGEGEBEN: false,
    });
    expect(r.blocker).toEqual(expect.arrayContaining([
      "LIVE_ZAHLUNG_FREIGEGEBEN_FALSE",
      "SEPA_AUTO_EINZUG_ERLAUBT_FALSE",
      "BUCHUNG_AKTIV_FALSE",
      "SELBSTBUCHUNG_FREIGEGEBEN_FALSE",
      "ENV_UMGEHUNGSVERSUCH_ABGEWIESEN",
    ]));
  });
});

describe("W12-KONFIG: bankAnschlussVoraussetzungen & Doku-Parität", () => {
  it("führt alle 8 offenen bankseitigen Voraussetzungen als unbestaetigt/bankseitig/keinCodeBlocker", () => {
    const liste = bankAnschlussVoraussetzungen();
    expect(liste.profil).toBe("grenke_business");
    expect(liste.keinCodeBlocker).toBe(true);
    expect(liste.gesamtOffen).toBe(8);
    expect(liste.voraussetzungen).toHaveLength(8);
    const ids = liste.voraussetzungen.map((p) => p.id);
    expect(ids).toEqual([
      "grenke-konto",
      "bundesbank-glaeubiger-id",
      "ebics30-freischaltung",
      "ebics-schluessel-ini-hia-h3k",
      "veu-unterschriftsklasse",
      "datei-betrags-limits",
      "camt054-einzelaufloesung",
      "fints-fallback",
    ]);
    for (const punkt of liste.voraussetzungen) {
      expect(punkt.unbestaetigt).toBe(true);
      expect(punkt.bankseitig).toBe(true);
      expect(punkt.keinCodeBlocker).toBe(true);
    }
  });

  it("alle CENTRIC_BANK_*-Namen stehen auskommentiert in .env.example und im Betriebshandbuch", () => {
    const quelltext = readFileSync(path.join(WURZEL, "server/lib/bank/bank-konfig.mjs"), "utf8");
    const envVorlage = readFileSync(path.join(WURZEL, ".env.example"), "utf8");
    const handbuch = readFileSync(path.join(WURZEL, "docs/BETRIEBSHANDBUCH.md"), "utf8");
    const namen = [...new Set([...quelltext.matchAll(/\bCENTRIC_BANK_[A-Z0-9_]+\b/g)].map((m) => m[0]))].sort();
    expect(namen.length).toBeGreaterThanOrEqual(16);
    for (const name of namen) {
      expect(envVorlage, `.env.example fehlt ${name}`).toMatch(new RegExp(`^# ${name}=`, "m"));
      expect(handbuch, `BETRIEBSHANDBUCH fehlt ${name}`).toContain(`\`${name}\``);
    }
    expect(envVorlage).not.toMatch(/^\s*CENTRIC_BANK_/m);
  });
});
