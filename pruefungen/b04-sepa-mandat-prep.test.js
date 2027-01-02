/* ==========================================================================
   B-04 ABRECHNUNG — SEPA-Mandat & Pre-Notification Prep (rein lokal/synthetisch)

   Prüft:
     1. Harte Sperren: buchungAktiv=false, liveZahlungFreigegeben=false,
        autoEinzugErlaubt=false, keine Netzaufrufe/PSP-SDKs.
     2. Mandatsreferenz-Format (EPC Max35Text, /, //, Steuerzeichen, IBAN-Sperre).
     3. Unterschriftsdatum (Kalendertag, Schaltjahr, nicht in Zukunft).
     4. Nur synthetische Test-IBANs (0 echte Bankdaten), Maskierung & Log-Hygiene.
     5. Statusübergänge entwurf -> angefragt -> aktiv -> widerrufen -> abgelaufen
        inkl. Sperrung unzulässiger Sprünge, Rücksprünge, Selbstübergänge & Prototyp-Schlüssel.
     6. Pre-Notification-Vorlaufzeit (Standard 14 Kalendertage, COR1 nur bei
        explizitem boolean cor1: true und nur für CORE, Jahreswechsel/Schaltjahr/DST).
     7. Idempotenz-Schlüssel (Formatprüfung, deterministische Erzeugung,
        Replay & Konflikterkennung, Mandantentrennung).
     8. Kompatibilität der harten Sperren mit zahlungsadapter.mjs.
   ========================================================================== */
// zeit-ok: feste synthetische Stichtage für deterministische Prüfungen.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  SEPA_LIVE_FREIGEGEBEN,
  SEPA_BUCHUNG_AKTIV,
  SEPA_AUTO_EINZUG_ERLAUBT,
  SEPA_MANDAT_STATUS,
  SEPA_MANDAT_UEBERGAENGE,
  SEPA_ABLAGE_STATUS,
  SEPA_ABLAGE_FEHLERCODES,
  SEPA_VORANKUENDIGUNG_STATUS,
  SEPA_PRE_NOTIFICATION_STANDARD_TAGE,
  SEPA_COR1_MIN_VORLAUF_TAGE,
  SEPA_PRE_NOTIFICATION_MAX_TAGE,
  SEPA_MANDAT_INAKTIV_ABLAUF_MONATE,
  SYNTHETISCHE_TEST_IBANS,
  SEPA_FEHLERCODES,
  istSynthetischeTestIban,
  mandatsReferenzPruefen,
  unterschriftsDatumPruefen,
  mandatStatusUebergangErlaubt,
  idempotenzSchluesselPruefen,
  idempotenzSchluesselErzeugen,
  sepaMandatValidieren,
  preNotificationBerechnen,
  preNotificationPruefen,
  erzeugeSepaMandatVorbereitung,
  erzeugeSepaMandatVerwaltung,
  mandatAusRuecklastschriftAktualisieren,
} from "../server/lib/sepa-mandat.mjs";
import {
  BUCHUNG_AKTIV,
  LIVE_ZAHLUNG_FREIGEGEBEN,
  ibanNormalisieren,
} from "../server/lib/zahlungsadapter.mjs";
import {
  ibanReferenzAufloesen,
  mandateBeiVertragsendeSperren,
  zahlungsartFallbackHinweisFuerMandat,
} from "../server/lib/sepa-mandat-ablage.mjs";

const IBAN_SYNTH_DE = "DE89 3704 0044 0532 0130 00";
const IBAN_SYNTH_DE_KOMPAKT = "DE89370400440532013000";
const IBAN_SYNTH_AT = "AT611904300234573201";
/* MOD-97-10-gültige, aber NICHT in der synthetischen Allowlist enthaltene Test-IBAN (simuliert fremde/echte Bankdaten). */
const IBAN_NICHT_ALLOWLIST = "ES9121000418450200051332";
const GLAEUBIGER_MUSTER = "DE98ZZZ09999999999";
const JETZT = "2026-12-23T12:00:00.000Z";
const HEUTE = "2026-12-23";

function basisMandat(extra = {}) {
  return {
    mandantId: "m-alpha",
    mandatReferenz: "CENTRIC-SEPA-0001",
    schema: "CORE",
    unterschriftsDatum: "2026-12-10",
    kontoinhaber: "Klinik Alpha GmbH",
    iban: IBAN_SYNTH_DE,
    bic: "COBADEFFXXX",
    glaeubigerId: GLAEUBIGER_MUSTER,
    idempotenzSchluessel: "idem-mandat-create-0001",
    jetztIso: JETZT,
    ...extra,
  };
}

describe("B-04 SEPA-Mandat & Pre-Notification Prep", () => {
  describe("1. Harte Sperren & Netzfreiheit", () => {
    it("hält Buchung, Live-Zahlung und Auto-Einzug strikt deaktiviert", () => {
      expect(SEPA_LIVE_FREIGEGEBEN).toBe(false);
      expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
      expect(SEPA_BUCHUNG_AKTIV).toBe(false);
      expect(BUCHUNG_AKTIV).toBe(false);
      expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);

      const prep = erzeugeSepaMandatVorbereitung({ jetzt: () => JETZT });
      expect(prep.liveZahlungFreigegeben).toBe(false);
      expect(prep.buchungAktiv).toBe(false);
      expect(prep.autoEinzugErlaubt).toBe(false);
      expect(prep.statusLesen()).toMatchObject({
        liveZahlungFreigegeben: false,
        buchungAktiv: false,
        autoEinzugErlaubt: false,
        nurSynthetischeTestIbans: true,
        anzahlMandate: 0,
        anzahlPreNotifications: 0,
      });
    });

    it("enthält keine Netzaufrufe, PSP-SDKs oder Einzugs-Ausführung", () => {
      const quelle = readFileSync(
        path.join(import.meta.dirname, "..", "server", "lib", "sepa-mandat.mjs"),
        "utf8",
      );
      expect(quelle).not.toMatch(/\bfetch\s*\(|node:http|node:https|node:net|node:tls|stripe|gocardless|mollie/i);
      expect(quelle).not.toMatch(/einzugAusfuehren|einzugAnstossen/);
      expect(quelle).not.toMatch(/authorization/i);
    });
  });

  describe("2. Synthetische Test-IBANs & Mandatsvalidierung (0 echte Bankdaten)", () => {
    it("akzeptiert ausschließlich MOD-97-gültige synthetische Allowlist-IBANs", () => {
      expect(SYNTHETISCHE_TEST_IBANS.length).toBeGreaterThanOrEqual(4);
      for (const iban of SYNTHETISCHE_TEST_IBANS) {
        expect(ibanNormalisieren(iban)).toBe(iban);
        expect(istSynthetischeTestIban(iban)).toBe(true);
      }
      expect(istSynthetischeTestIban(IBAN_SYNTH_DE)).toBe(true);
      expect(istSynthetischeTestIban(IBAN_SYNTH_AT)).toBe(true);

      // Prüfziffer gültig, aber nicht in synthetischer Allowlist -> fail-closed
      expect(ibanNormalisieren(IBAN_NICHT_ALLOWLIST)).toBe(IBAN_NICHT_ALLOWLIST);
      expect(istSynthetischeTestIban(IBAN_NICHT_ALLOWLIST)).toBe(false);

      const gesperrt = sepaMandatValidieren(basisMandat({ iban: IBAN_NICHT_ALLOWLIST }));
      expect(gesperrt).toMatchObject({
        ok: false,
        code: SEPA_FEHLERCODES.ECHTE_BANKDATEN_GESPERRT,
        buchungAktiv: false,
      });
      expect(gesperrt.fehler).not.toContain(IBAN_NICHT_ALLOWLIST);

      const ungueltig = sepaMandatValidieren(basisMandat({ iban: "DE00000000000000000000" }));
      expect(ungueltig.code).toBe(SEPA_FEHLERCODES.IBAN_UNGUELTIG);
      expect(ungueltig.fehler).not.toContain("DE00000000000000000000");
    });

    it("maskiert IBAN, entfernt BIC aus der Rückgabe und prüft Gläubiger-ID", () => {
      const ok = sepaMandatValidieren(basisMandat());
      expect(ok.ok).toBe(true);
      expect(ok.buchungAktiv).toBe(false);
      expect(ok.mandat).toMatchObject({
        mandatReferenz: "CENTRIC-SEPA-0001",
        status: "entwurf",
        ibanMaskiert: "DE**...3000",
        ibanLand: "DE",
        ibanLetzteVier: "3000",
        istSynthetischeTestIban: true,
        bicVorhanden: true,
        glaeubigerId: GLAEUBIGER_MUSTER,
        buchungAktiv: false,
        autoEinzugErlaubt: false,
      });
      const json = JSON.stringify(ok);
      expect(json).not.toContain(IBAN_SYNTH_DE_KOMPAKT);
      expect(json).not.toContain("COBADEFFXXX");

      // Ungültige Gläubiger-ID (falsche MOD-97-Prüfziffer) -> fail-closed
      const badCred = sepaMandatValidieren(basisMandat({ glaeubigerId: "DE97ZZZ09999999999" }));
      expect(badCred.code).toBe(SEPA_FEHLERCODES.EINGABE_UNGUELTIG);

      // Prüfziffer 01 auf Gläubiger-ID -> fail-closed
      const badCheck = sepaMandatValidieren(basisMandat({ glaeubigerId: "DE01ZZZ09999999999" }));
      expect(badCheck.code).toBe(SEPA_FEHLERCODES.EINGABE_UNGUELTIG);

      // Prototyp-Verschmutzung -> fail-closed
      const proto = JSON.parse('{"mandantId":"m","__proto__":{"polluted":true}}');
      expect(sepaMandatValidieren(proto).code).toBe(SEPA_FEHLERCODES.PROTOTYP_SCHLUESSEL);

      // Zirkuläres Objekt verursacht keinen Stack-Overflow
      const zyklus = basisMandat();
      zyklus.extra = zyklus;
      expect(sepaMandatValidieren(zyklus).ok).toBe(true);
    });
  });

  describe("3. Mandatsreferenz-Format & Unterschriftsdatum", () => {
    it("prüft EPC-Mandatsreferenz-Regeln inkl. /, //, Länge, Steuerzeichen und IBAN-Schutz", () => {
      expect(mandatsReferenzPruefen("CENTRIC-M-2026/001")).toMatchObject({
        ok: true,
        mandatReferenz: "CENTRIC-M-2026/001",
      });
      expect(mandatsReferenzPruefen("A".repeat(35)).ok).toBe(true);

      expect(mandatsReferenzPruefen("").code).toBe(SEPA_FEHLERCODES.MANDATSREF_UNGUELTIG);
      expect(mandatsReferenzPruefen("   ").code).toBe(SEPA_FEHLERCODES.MANDATSREF_UNGUELTIG);
      expect(mandatsReferenzPruefen("A".repeat(36)).code).toBe(SEPA_FEHLERCODES.MANDATSREF_UNGUELTIG);
      expect(mandatsReferenzPruefen("/LEADING").code).toBe(SEPA_FEHLERCODES.MANDATSREF_UNGUELTIG);
      expect(mandatsReferenzPruefen("TRAILING/").code).toBe(SEPA_FEHLERCODES.MANDATSREF_UNGUELTIG);
      expect(mandatsReferenzPruefen("DOPPEL//SLASH").code).toBe(SEPA_FEHLERCODES.MANDATSREF_UNGUELTIG);
      expect(mandatsReferenzPruefen("UMLAUT-Ä").code).toBe(SEPA_FEHLERCODES.MANDATSREF_UNGUELTIG);
      expect(mandatsReferenzPruefen("TAB\tREF").code).toBe(SEPA_FEHLERCODES.MANDATSREF_UNGUELTIG);
      expect(mandatsReferenzPruefen(IBAN_SYNTH_DE).code).toBe(SEPA_FEHLERCODES.MANDATSREF_UNGUELTIG);
      expect(mandatsReferenzPruefen(IBAN_SYNTH_DE_KOMPAKT).code).toBe(SEPA_FEHLERCODES.MANDATSREF_UNGUELTIG);
      expect(mandatsReferenzPruefen(12345).code).toBe(SEPA_FEHLERCODES.MANDATSREF_UNGUELTIG);
    });

    it("lehnt Unterschriftsdatum in der Zukunft oder ungültige Kalenderdaten ab", () => {
      expect(unterschriftsDatumPruefen(HEUTE, HEUTE).ok).toBe(true);
      expect(unterschriftsDatumPruefen("2024-02-29", HEUTE).ok).toBe(true);

      expect(unterschriftsDatumPruefen("2026-12-24", HEUTE).code)
        .toBe(SEPA_FEHLERCODES.UNTERSCHRIFTSDATUM_ZUKUNFT);
      expect(unterschriftsDatumPruefen("2026-02-29", HEUTE).code)
        .toBe(SEPA_FEHLERCODES.EINGABE_UNGUELTIG);
      expect(unterschriftsDatumPruefen("2026-02-30", HEUTE).code)
        .toBe(SEPA_FEHLERCODES.EINGABE_UNGUELTIG);
      expect(unterschriftsDatumPruefen("23.12.2026", HEUTE).code)
        .toBe(SEPA_FEHLERCODES.EINGABE_UNGUELTIG);

      // Konflikt zwischen unterschriftsDatum und zeichnungsDatum -> fail-closed
      const konflikt = sepaMandatValidieren(basisMandat({
        unterschriftsDatum: "2026-12-10",
        zeichnungsDatum: "2026-12-11",
      }));
      expect(konflikt.code).toBe(SEPA_FEHLERCODES.EINGABE_UNGUELTIG);
    });
  });

  describe("4. Statusübergänge entwurf -> angefragt -> aktiv -> widerrufen -> abgelaufen", () => {
    it("erlaubt nur definierte Übergänge und sperrt Sprünge, Rückwege & Prototyp-Namen", () => {
      expect(SEPA_MANDAT_STATUS).toEqual([
        "entwurf",
        "angefragt",
        "aktiv",
        "widerrufen",
        "abgelaufen",
      ]);
      expect(SEPA_MANDAT_UEBERGAENGE.abgelaufen).toEqual([]);

      // Hauptkette
      expect(mandatStatusUebergangErlaubt("entwurf", "angefragt")).toBe(true);
      expect(mandatStatusUebergangErlaubt("angefragt", "aktiv")).toBe(true);
      expect(mandatStatusUebergangErlaubt("aktiv", "widerrufen")).toBe(true);
      expect(mandatStatusUebergangErlaubt("widerrufen", "abgelaufen")).toBe(true);

      // Abbruch/Ablauf-Seitenpfade
      expect(mandatStatusUebergangErlaubt("entwurf", "widerrufen")).toBe(true);
      expect(mandatStatusUebergangErlaubt("angefragt", "widerrufen")).toBe(true);
      expect(mandatStatusUebergangErlaubt("angefragt", "abgelaufen")).toBe(true);
      expect(mandatStatusUebergangErlaubt("aktiv", "abgelaufen")).toBe(true);

      // Unzulässige Sprünge & Rückwege
      expect(mandatStatusUebergangErlaubt("entwurf", "aktiv")).toBe(false);
      expect(mandatStatusUebergangErlaubt("entwurf", "abgelaufen")).toBe(false);
      expect(mandatStatusUebergangErlaubt("angefragt", "entwurf")).toBe(false);
      expect(mandatStatusUebergangErlaubt("aktiv", "angefragt")).toBe(false);
      expect(mandatStatusUebergangErlaubt("aktiv", "entwurf")).toBe(false);
      expect(mandatStatusUebergangErlaubt("widerrufen", "aktiv")).toBe(false);
      expect(mandatStatusUebergangErlaubt("widerrufen", "angefragt")).toBe(false);
      expect(mandatStatusUebergangErlaubt("abgelaufen", "aktiv")).toBe(false);
      expect(mandatStatusUebergangErlaubt("abgelaufen", "widerrufen")).toBe(false);

      // Selbstübergänge & Prototyp-Namen
      for (const s of SEPA_MANDAT_STATUS) {
        expect(mandatStatusUebergangErlaubt(s, s)).toBe(false);
      }
      expect(mandatStatusUebergangErlaubt("__proto__", "aktiv")).toBe(false);
      expect(mandatStatusUebergangErlaubt("constructor", "aktiv")).toBe(false);
      expect(mandatStatusUebergangErlaubt("toString", "aktiv")).toBe(false);
    });

    it("durchläuft den vollständigen Lebenszyklus idempotent, monoton und mandantentrennend", () => {
      const prep = erzeugeSepaMandatVorbereitung({ jetzt: () => JETZT });

      const angelegt = prep.mandatAnlegen(basisMandat());
      expect(angelegt).toMatchObject({ ok: true, idempotent: false, buchungAktiv: false });
      expect(angelegt.mandat.status).toBe("entwurf");

      // Idempotentes Replay bei Anlage
      const replayAnlage = prep.mandatAnlegen(basisMandat());
      expect(replayAnlage).toMatchObject({ ok: true, idempotent: true });

      // Konflikt bei abweichendem Inhalt mit selbem Idempotenz-Schlüssel
      const konfliktAnlage = prep.mandatAnlegen(basisMandat({ kontoinhaber: "Andere Firma" }));
      expect(konfliktAnlage.code).toBe(SEPA_FEHLERCODES.IDEMPOTENZ_KONFLIKT);

      // Direkter Sprung entwurf -> aktiv -> fail-closed
      const sprung = prep.mandatStatusWechseln({
        mandatReferenz: "CENTRIC-SEPA-0001",
        mandantId: "m-alpha",
        zielStatus: "aktiv",
        ereignisDatum: "2026-12-12",
        pruefungBestaetigt: true,
        idempotenzSchluessel: "idem-skip-aktiv-01",
        jetztIso: JETZT,
      });
      expect(sprung.code).toBe(SEPA_FEHLERCODES.MANDAT_STATUS_UNGUELTIG);

      // entwurf -> angefragt (inkl. Cross-Tenant-Sperre & Replay)
      const fremd = prep.mandatStatusWechseln({
        mandatReferenz: "CENTRIC-SEPA-0001",
        mandantId: "m-beta",
        zielStatus: "angefragt",
        ereignisDatum: "2026-12-11",
        idempotenzSchluessel: "idem-cross-tenant-1",
        jetztIso: JETZT,
      });
      expect(fremd.code).toBe(SEPA_FEHLERCODES.MANDAT_MANDANT_KONFLIKT);

      const anfrageEingabe = {
        mandatReferenz: "CENTRIC-SEPA-0001",
        mandantId: "m-alpha",
        zielStatus: "angefragt",
        ereignisDatum: "2026-12-11",
        idempotenzSchluessel: "idem-step-angefragt-1",
        jetztIso: JETZT,
      };
      const angefragt = prep.mandatStatusWechseln(anfrageEingabe);
      expect(angefragt.ok).toBe(true);
      expect(angefragt.mandat.status).toBe("angefragt");
      expect(prep.mandatStatusWechseln(anfrageEingabe)).toMatchObject({ ok: true, idempotent: true });

      // Aktivierung ohne pruefungBestaetigt -> fail-closed
      expect(prep.mandatStatusWechseln({
        mandatReferenz: "CENTRIC-SEPA-0001",
        mandantId: "m-alpha",
        zielStatus: "aktiv",
        ereignisDatum: "2026-12-12",
        pruefungBestaetigt: false,
        idempotenzSchluessel: "idem-step-aktiv-nobest",
        jetztIso: JETZT,
      }).code).toBe(SEPA_FEHLERCODES.EINGABE_UNGUELTIG);

      // Datums-Monotonie verletzt (vor angefragt-Datum) -> fail-closed
      expect(prep.mandatStatusWechseln({
        mandatReferenz: "CENTRIC-SEPA-0001",
        mandantId: "m-alpha",
        zielStatus: "aktiv",
        ereignisDatum: "2026-12-10",
        pruefungBestaetigt: true,
        idempotenzSchluessel: "idem-step-aktiv-back",
        jetztIso: JETZT,
      }).code).toBe(SEPA_FEHLERCODES.DATUM_MONOTONIE_VERLETZT);

      // angefragt -> aktiv
      const aktiv = prep.mandatStatusWechseln({
        mandatReferenz: "CENTRIC-SEPA-0001",
        mandantId: "m-alpha",
        zielStatus: "aktiv",
        ereignisDatum: "2026-12-12",
        gueltigBis: "2027-12-31",
        pruefungBestaetigt: true,
        idempotenzSchluessel: "idem-step-aktiv-ok",
        jetztIso: JETZT,
      });
      expect(aktiv.ok).toBe(true);
      expect(aktiv.mandat.status).toBe("aktiv");

      // aktiv -> widerrufen (versehentliche IBAN im Grund wird maskiert!)
      const widerrufen = prep.mandatStatusWechseln({
        mandatReferenz: "CENTRIC-SEPA-0001",
        mandantId: "m-alpha",
        zielStatus: "widerrufen",
        ereignisDatum: "2026-12-20",
        grund: `Widerruf Konto ${IBAN_SYNTH_DE}`,
        idempotenzSchluessel: "idem-step-widerruf-ok",
        jetztIso: JETZT,
      });
      expect(widerrufen.ok).toBe(true);
      expect(widerrufen.mandat.status).toBe("widerrufen");
      expect(widerrufen.mandat.widerrufsGrund).toContain("DE**...3000");
      expect(widerrufen.mandat.widerrufsGrund).not.toContain(IBAN_SYNTH_DE_KOMPAKT);

      // Zukunftsdatum für terminalen Übergang `abgelaufen` -> fail-closed
      // (geplantes künftiges Ablaufdatum gehört in `gueltigBis` am aktiven Mandat)
      expect(prep.mandatStatusWechseln({
        mandatReferenz: "CENTRIC-SEPA-0001",
        mandantId: "m-alpha",
        zielStatus: "abgelaufen",
        ereignisDatum: "2028-01-01",
        idempotenzSchluessel: "idem-step-ablauf-zukunft",
        jetztIso: JETZT,
      }).code).toBe(SEPA_FEHLERCODES.DATUM_MONOTONIE_VERLETZT);

      // widerrufen -> abgelaufen zum eingetretenen Ablaufdatum (terminal)
      const abgelaufen = prep.mandatStatusWechseln({
        mandatReferenz: "CENTRIC-SEPA-0001",
        mandantId: "m-alpha",
        zielStatus: "abgelaufen",
        ereignisDatum: "2028-01-01",
        idempotenzSchluessel: "idem-step-ablauf-ok",
        jetztIso: "2028-01-01T12:00:00.000Z",
      });
      expect(abgelaufen.ok).toBe(true);
      expect(abgelaufen.mandat.status).toBe("abgelaufen");
      expect(abgelaufen.mandat.verlauf.map((v) => v.status)).toEqual([
        "entwurf",
        "angefragt",
        "aktiv",
        "widerrufen",
        "abgelaufen",
      ]);

      // abgelaufen ist terminal
      expect(prep.mandatStatusWechseln({
        mandatReferenz: "CENTRIC-SEPA-0001",
        mandantId: "m-alpha",
        zielStatus: "aktiv",
        ereignisDatum: "2028-01-02",
        pruefungBestaetigt: true,
        idempotenzSchluessel: "idem-step-after-end",
        jetztIso: "2028-01-02T12:00:00.000Z",
      }).code).toBe(SEPA_FEHLERCODES.MANDAT_STATUS_UNGUELTIG);

      // Cross-Tenant Lesen gesperrt
      expect(prep.mandatLesen({ mandatReferenz: "CENTRIC-SEPA-0001", mandantId: "m-beta" }).code)
        .toBe(SEPA_FEHLERCODES.MANDAT_MANDANT_KONFLIKT);

      // Audit enthält nirgendwo Klartext-IBAN oder BIC
      const auditJson = JSON.stringify(prep.auditLesen());
      expect(auditJson).not.toContain(IBAN_SYNTH_DE_KOMPAKT);
      expect(auditJson).not.toContain("COBADEFFXXX");
      expect(auditJson).toContain("DE**...3000");
    });
  });

  describe("5. Pre-Notification-Vorlaufzeit (14 Kalendertage Standard / COR1 explizit)", () => {
    it("berechnet standardmäßig 14 Kalendertage inkl. Jahreswechsel, Schaltjahr und DST", () => {
      expect(SEPA_PRE_NOTIFICATION_STANDARD_TAGE).toBe(14);
      expect(SEPA_COR1_MIN_VORLAUF_TAGE).toBe(1);
      expect(SEPA_PRE_NOTIFICATION_MAX_TAGE).toBe(90);
      expect(SEPA_MANDAT_INAKTIV_ABLAUF_MONATE).toBe(36);

      // Obergrenze mindestVorlaufTage: 90 erlaubt, 91 fail-closed
      expect(preNotificationBerechnen({
        faelligkeitsDatum: "2027-06-01",
        mindestVorlaufTage: 90,
      }).ok).toBe(true);
      expect(preNotificationBerechnen({
        faelligkeitsDatum: "2027-06-01",
        mindestVorlaufTage: 91,
      }).code).toBe(SEPA_FEHLERCODES.VORANKUENDIGUNG_UNGUELTIG);

      const standard = preNotificationBerechnen({ faelligkeitsDatum: "2027-01-05" });
      expect(standard).toMatchObject({
        ok: true,
        buchungAktiv: false,
        preNotification: {
          modus: "STANDARD",
          cor1Aktiv: false,
          schema: "CORE",
          mindestVorlaufTage: 14,
          spaetestesVersandDatum: "2026-12-22",
        },
      });

      // Schaltjahr 2024 vs. Nicht-Schaltjahr 2026
      expect(preNotificationBerechnen({ faelligkeitsDatum: "2024-03-01" }).preNotification.spaetestesVersandDatum)
        .toBe("2024-02-16");
      expect(preNotificationBerechnen({ faelligkeitsDatum: "2026-03-01" }).preNotification.spaetestesVersandDatum)
        .toBe("2026-02-15");

      // DST-Wechsel März 2027: exakt 14 Kalendertage
      expect(preNotificationBerechnen({
        faelligkeitsDatum: "2027-04-04",
        versandDatum: "2027-03-21",
      }).preNotification.tatsaechlicherVorlaufTage).toBe(14);

      // 13 Kalendertage ohne COR1 -> fail-closed
      expect(preNotificationBerechnen({
        faelligkeitsDatum: "2027-01-05",
        versandDatum: "2026-12-23",
      }).code).toBe(SEPA_FEHLERCODES.VORANKUENDIGUNG_FRIST_ZU_KURZ);

      // Versuch mindestVorlaufTage < 14 ohne cor1: true -> fail-closed
      expect(preNotificationBerechnen({
        faelligkeitsDatum: "2027-01-05",
        mindestVorlaufTage: 5,
      }).code).toBe(SEPA_FEHLERCODES.COR1_KENNZEICHEN_FEHLT);
    });

    it("erlaubt COR1 ausschließlich bei explizitem boolean cor1: true und Schema CORE", () => {
      // Explizites COR1 auf CORE -> 1 Kalendertag erlaubt
      const cor1Ok = preNotificationBerechnen({
        faelligkeitsDatum: "2027-01-15",
        versandDatum: "2027-01-14",
        schema: "CORE",
        cor1: true,
      });
      expect(cor1Ok).toMatchObject({
        ok: true,
        preNotification: {
          modus: "COR1",
          cor1Aktiv: true,
          mindestVorlaufTage: 1,
          tatsaechlicherVorlaufTage: 1,
          spaetestesVersandDatum: "2027-01-14",
        },
      });

      // COR1 mit 0 Tagen -> fail-closed
      expect(preNotificationBerechnen({
        faelligkeitsDatum: "2027-01-15",
        versandDatum: "2027-01-15",
        cor1: true,
      }).code).toBe(SEPA_FEHLERCODES.VORANKUENDIGUNG_FRIST_ZU_KURZ);

      // Nicht-boolesches cor1 ("true" / 1) -> fail-closed
      expect(preNotificationBerechnen({
        faelligkeitsDatum: "2027-01-15",
        cor1: "true",
      }).code).toBe(SEPA_FEHLERCODES.EINGABE_UNGUELTIG);
      expect(preNotificationBerechnen({
        faelligkeitsDatum: "2027-01-15",
        cor1: 1,
      }).code).toBe(SEPA_FEHLERCODES.EINGABE_UNGUELTIG);

      // COR1 auf B2B -> fail-closed
      expect(preNotificationBerechnen({
        faelligkeitsDatum: "2027-01-15",
        schema: "B2B",
        cor1: true,
      }).code).toBe(SEPA_FEHLERCODES.COR1_SCHEMA_UNGUELTIG);
    });

    it("erfordert aktives Mandat, Idempotenz-Schlüssel und verhindert Doppel-/Konflikt-Vorbereitung", () => {
      const prep = erzeugeSepaMandatVorbereitung({ jetzt: () => JETZT });
      prep.mandatAnlegen(basisMandat());

      const pnBasis = {
        idempotenzSchluessel: "idem-pn-2027-0001",
        mandantId: "m-alpha",
        mandatReferenz: "CENTRIC-SEPA-0001",
        rechnungsNummer: "RE-2027-0001",
        betragCent: 19900,
        versandDatum: "2026-12-22",
        faelligkeitsDatum: "2027-01-05",
        jetztIso: JETZT,
      };

      // Im Status entwurf abgelehnt
      expect(prep.preNotificationVorbereiten(pnBasis).code).toBe(SEPA_FEHLERCODES.MANDAT_NICHT_AKTIV);

      // entwurf -> angefragt -> weiterhin abgelehnt
      prep.mandatStatusWechseln({
        mandatReferenz: "CENTRIC-SEPA-0001",
        mandantId: "m-alpha",
        zielStatus: "angefragt",
        ereignisDatum: "2026-12-11",
        idempotenzSchluessel: "idem-pn-step-1",
        jetztIso: JETZT,
      });
      expect(prep.preNotificationVorbereiten(pnBasis).code).toBe(SEPA_FEHLERCODES.MANDAT_NICHT_AKTIV);

      // angefragt -> aktiv -> Vorbereitung gelingt ohne Buchungsfreischaltung
      prep.mandatStatusWechseln({
        mandatReferenz: "CENTRIC-SEPA-0001",
        mandantId: "m-alpha",
        zielStatus: "aktiv",
        ereignisDatum: "2026-12-12",
        gueltigBis: "2027-01-31",
        pruefungBestaetigt: true,
        idempotenzSchluessel: "idem-pn-step-2",
        jetztIso: JETZT,
      });
      const pn1 = prep.preNotificationVorbereiten(pnBasis);
      expect(pn1).toMatchObject({
        ok: true,
        idempotent: false,
        buchungAktiv: false,
        autoEinzugErlaubt: false,
        preNotification: {
          modus: "STANDARD",
          ibanMaskiert: "DE**...3000",
        },
      });
      expect(prep.preNotificationVorbereiten(pnBasis)).toMatchObject({ ok: true, idempotent: true });
      expect(prep.preNotificationVorbereiten({ ...pnBasis, betragCent: 20000 }).code)
        .toBe(SEPA_FEHLERCODES.IDEMPOTENZ_KONFLIKT);

      // Mandat läuft vor Fälligkeit ab -> fail-closed
      expect(prep.preNotificationVorbereiten({
        ...pnBasis,
        idempotenzSchluessel: "idem-pn-2027-0002",
        versandDatum: "2027-01-20",
        faelligkeitsDatum: "2027-02-05",
      }).code).toBe(SEPA_FEHLERCODES.MANDAT_NICHT_AKTIV);

      // Fremdwährung / 0 Cent -> fail-closed
      expect(preNotificationPruefen({ ...pnBasis, waehrung: "USD" }).code)
        .toBe(SEPA_FEHLERCODES.EINGABE_UNGUELTIG);
      expect(preNotificationPruefen({ ...pnBasis, betragCent: 0 }).code)
        .toBe(SEPA_FEHLERCODES.EINGABE_UNGUELTIG);
    });
  });

  describe("6. Idempotenz-Schlüssel", () => {
    it("validiert Format, sperrt IBAN im Schlüssel und erzeugt deterministische Keys", () => {
      expect(idempotenzSchluesselPruefen("sepa_ok:2027-01.a").ok).toBe(true);
      expect(idempotenzSchluesselPruefen("kurz").code).toBe(SEPA_FEHLERCODES.IDEMPOTENZ_SCHLUESSEL_UNGUELTIG);
      expect(idempotenzSchluesselPruefen("leer zeichen 123").code).toBe(SEPA_FEHLERCODES.IDEMPOTENZ_SCHLUESSEL_UNGUELTIG);
      expect(idempotenzSchluesselPruefen(IBAN_SYNTH_DE_KOMPAKT).code).toBe(SEPA_FEHLERCODES.IDEMPOTENZ_SCHLUESSEL_UNGUELTIG);
      expect(idempotenzSchluesselPruefen("x".repeat(129)).code).toBe(SEPA_FEHLERCODES.IDEMPOTENZ_SCHLUESSEL_UNGUELTIG);

      const k1 = idempotenzSchluesselErzeugen({
        mandantId: "m-alpha",
        mandatReferenz: "CENTRIC-SEPA-0001",
        aktion: "pre_notification",
        rechnungsNummer: "RE-2027-001",
        faelligkeitsDatum: "2027-01-05",
        betragCent: 19900,
      });
      const kIdentisch = idempotenzSchluesselErzeugen({
        mandantId: "m-alpha",
        mandatReferenz: "CENTRIC-SEPA-0001",
        aktion: "pre_notification",
        rechnungsNummer: "RE-2027-001",
        faelligkeitsDatum: "2027-01-05",
        betragCent: 19900,
      });
      // EPC case-sensitiv: abweichende Groß-/Kleinschreibung ergibt eigenen Schlüssel
      const kRefCase = idempotenzSchluesselErzeugen({
        mandantId: "m-alpha",
        mandatReferenz: "centric-sepa-0001",
        aktion: "pre_notification",
        rechnungsNummer: "RE-2027-001",
        faelligkeitsDatum: "2027-01-05",
        betragCent: 19900,
      });
      const kRechCase = idempotenzSchluesselErzeugen({
        mandantId: "m-alpha",
        mandatReferenz: "CENTRIC-SEPA-0001",
        aktion: "pre_notification",
        rechnungsNummer: "re-2027-001",
        faelligkeitsDatum: "2027-01-05",
        betragCent: 19900,
      });
      const kMandant = idempotenzSchluesselErzeugen({
        mandantId: "m-beta",
        mandatReferenz: "CENTRIC-SEPA-0001",
        aktion: "pre_notification",
        rechnungsNummer: "RE-2027-001",
        faelligkeitsDatum: "2027-01-05",
        betragCent: 19900,
      });
      const k3 = idempotenzSchluesselErzeugen({
        mandantId: "m-alpha",
        mandatReferenz: "CENTRIC-SEPA-0001",
        aktion: "pre_notification",
        rechnungsNummer: "RE-2027-001",
        faelligkeitsDatum: "2027-01-05",
        betragCent: 19901,
      });
      expect(k1.ok).toBe(true);
      expect(k1.idempotenzSchluessel).toMatch(/^sepa_[a-f0-9]{32}$/);
      expect(k1.idempotenzSchluessel).toBe(kIdentisch.idempotenzSchluessel);
      expect(k1.idempotenzSchluessel).not.toBe(kRefCase.idempotenzSchluessel);
      expect(k1.idempotenzSchluessel).not.toBe(kRechCase.idempotenzSchluessel);
      expect(k1.idempotenzSchluessel).not.toBe(kMandant.idempotenzSchluessel);
      expect(k1.idempotenzSchluessel).not.toBe(k3.idempotenzSchluessel);

      // Gleicher Idempotenz-Schlüssel bei unterschiedlichem mandantId oder Case-Abweichung -> IDEMPOTENZ_KONFLIKT
      const prep = erzeugeSepaMandatVorbereitung({ jetzt: () => JETZT });
      expect(prep.mandatAnlegen(basisMandat()).ok).toBe(true);
      expect(prep.mandatAnlegen(basisMandat({ mandantId: "m-beta" })).code)
        .toBe(SEPA_FEHLERCODES.IDEMPOTENZ_KONFLIKT);
      expect(prep.mandatAnlegen(basisMandat({ mandatReferenz: "centric-sepa-0001" })).code)
        .toBe(SEPA_FEHLERCODES.IDEMPOTENZ_KONFLIKT);

      expect(prep.mandatStatusWechseln({
        mandatReferenz: "CENTRIC-SEPA-0001",
        mandantId: "m-alpha",
        zielStatus: "angefragt",
        ereignisDatum: "2026-12-11",
        idempotenzSchluessel: "idem-shared-status-1",
        jetztIso: JETZT,
      }).ok).toBe(true);
      expect(prep.mandatStatusWechseln({
        mandatReferenz: "CENTRIC-SEPA-0001",
        mandantId: "m-beta",
        zielStatus: "angefragt",
        ereignisDatum: "2026-12-11",
        idempotenzSchluessel: "idem-shared-status-1",
        jetztIso: JETZT,
      }).code).toBe(SEPA_FEHLERCODES.IDEMPOTENZ_KONFLIKT);

      expect(prep.mandatStatusWechseln({
        mandatReferenz: "CENTRIC-SEPA-0001",
        mandantId: "m-alpha",
        zielStatus: "aktiv",
        ereignisDatum: "2026-12-12",
        pruefungBestaetigt: true,
        idempotenzSchluessel: "idem-shared-aktiv-1",
        jetztIso: JETZT,
      }).ok).toBe(true);
      expect(prep.preNotificationVorbereiten({
        idempotenzSchluessel: "idem-shared-pn-0001",
        mandantId: "m-alpha",
        mandatReferenz: "CENTRIC-SEPA-0001",
        rechnungsNummer: "RE-2027-001",
        betragCent: 19900,
        versandDatum: "2026-12-22",
        faelligkeitsDatum: "2027-01-05",
        jetztIso: JETZT,
      }).ok).toBe(true);
      expect(prep.preNotificationVorbereiten({
        idempotenzSchluessel: "idem-shared-pn-0001",
        mandantId: "m-beta",
        mandatReferenz: "CENTRIC-SEPA-0001",
        rechnungsNummer: "RE-2027-001",
        betragCent: 19900,
        versandDatum: "2026-12-22",
        faelligkeitsDatum: "2027-01-05",
        jetztIso: JETZT,
      }).code).toBe(SEPA_FEHLERCODES.IDEMPOTENZ_KONFLIKT);
      expect(prep.preNotificationVorbereiten({
        idempotenzSchluessel: "idem-shared-pn-0001",
        mandantId: "m-alpha",
        mandatReferenz: "CENTRIC-SEPA-0001",
        rechnungsNummer: "re-2027-001",
        betragCent: 19900,
        versandDatum: "2026-12-22",
        faelligkeitsDatum: "2027-01-05",
        jetztIso: JETZT,
      }).code).toBe(SEPA_FEHLERCODES.IDEMPOTENZ_KONFLIKT);
    });
  });

  describe("9. Persistente Mandats- & Vorankündigungsablage (§ 16 / ID 66)", () => {
    function erzeugeStore() {
      const map = new Map();
      return {
        map,
        async get(schl) { return map.has(schl) ? structuredClone(map.get(schl)) : null; },
        async setJSON(schl, wert) { map.set(schl, structuredClone(wert)); },
      };
    }

    it("trennt In-Memory-Vorbereitung strikt vom persistenten Bestand und erhält Lebenszyklus, Versionierung, Hashkette & Rollen-/Vertragsbindung", async () => {
      const store = erzeugeStore();
      expect(() => erzeugeSepaMandatVorbereitung({ store })).toThrow(/erzeugeSepaMandatVerwaltung/);
      expect(SEPA_ABLAGE_STATUS).toEqual(["entwurf", "angefragt", "aktiv", "ausgesetzt", "widerrufen", "abgelaufen"]);
      expect(SEPA_VORANKUENDIGUNG_STATUS).toEqual(["entwurf", "versendet", "zugestellt", "fehlgeschlagen", "unklar", "storniert"]);

      const verw1 = erzeugeSepaMandatVerwaltung({ store, raum: "standard", jetzt: () => JETZT });
      const angelegt = await verw1.mandatAnlegen(basisMandat({
        vertragId: "v-alpha-1",
        rolle: "leitung",
        akteur: "leitung-alpha",
      }));
      expect(angelegt).toMatchObject({ ok: true, idempotent: false });
      expect(angelegt.mandat.version).toBe(1);
      expect(angelegt.mandat.status).toBe("entwurf");
      expect(JSON.stringify([...store.map.values()])).not.toContain(IBAN_SYNTH_DE_KOMPAKT);
      expect(JSON.stringify([...store.map.values()])).not.toContain("COBADEFFXXX");

      // Unzulässige Rolle abweisen
      const verboteneRolle = await verw1.mandatAnlegen(basisMandat({
        mandatReferenz: "CENTRIC-SEPA-0002",
        idempotenzSchluessel: "idem-mandat-create-0002",
        rolle: "pfleger",
      }));
      expect(verboteneRolle.code).toBe(SEPA_ABLAGE_FEHLERCODES.MANDAT_ROLLE_VERBOTEN);

      // Neustart-Simulation über frische Instanz auf demselben Store
      const verw2 = erzeugeSepaMandatVerwaltung({ store, raum: "standard", jetzt: () => JETZT });
      const geladen = await verw2.mandatLesen({ mandantId: "m-alpha", mandatReferenz: "CENTRIC-SEPA-0001", vertragId: "v-alpha-1" });
      expect(geladen.ok).toBe(true);
      expect(geladen.mandat.version).toBe(1);
      expect((await verw2.mandatLesen({ mandantId: "m-beta", mandatReferenz: "CENTRIC-SEPA-0001" })).code)
        .toBe(SEPA_ABLAGE_FEHLERCODES.MANDAT_NICHT_GEFUNDEN);
      expect((await verw2.mandatLesen({ mandantId: "m-alpha", mandatReferenz: "CENTRIC-SEPA-0001", vertragId: "v-fremd" })).code)
        .toBe(SEPA_ABLAGE_FEHLERCODES.MANDAT_VERTRAG_KONFLIKT);

      // Direkte Aktivierung entwurf -> aktiv erfordert Bestätigung + Nachweis
      const ohneNachweis = await verw2.mandatStatusWechseln({
        mandatReferenz: "CENTRIC-SEPA-0001",
        mandantId: "m-alpha",
        vertragId: "v-alpha-1",
        zielStatus: "aktiv",
        ereignisDatum: "2026-12-11",
        pruefungBestaetigt: true,
        idempotenzSchluessel: "idem-ablage-aktiv-nonachweis",
        jetztIso: JETZT,
      });
      expect(ohneNachweis.code).toBe(SEPA_ABLAGE_FEHLERCODES.MANDAT_NACHWEIS_FEHLT);

      const aktiv = await verw2.mandatStatusWechseln({
        mandatReferenz: "CENTRIC-SEPA-0001",
        mandantId: "m-alpha",
        vertragId: "v-alpha-1",
        zielStatus: "aktiv",
        ereignisDatum: "2026-12-11",
        pruefungBestaetigt: true,
        nachweis: { art: "digital_signiert", referenz: "SIG-SYNTH-001", datum: "2026-12-10" },
        idempotenzSchluessel: "idem-ablage-aktiv-ok",
        jetztIso: JETZT,
      });
      expect(aktiv.ok).toBe(true);
      expect(aktiv.mandat.version).toBe(2);
      expect(aktiv.mandat.status).toBe("aktiv");

      // Versionskonflikt (optimistische Sperre)
      const konflikt = await verw2.mandatStatusWechseln({
        mandatReferenz: "CENTRIC-SEPA-0001",
        mandantId: "m-alpha",
        zielStatus: "ausgesetzt",
        ereignisDatum: "2026-12-12",
        erwarteteVersion: 1,
        idempotenzSchluessel: "idem-ablage-version-konflikt",
        jetztIso: JETZT,
      });
      expect(konflikt.code).toBe(SEPA_ABLAGE_FEHLERCODES.MANDAT_VERSION_KONFLIKT);

      // Getrennte Vorankündigung: `unklar` sperrt direkten Neuversand bis zur Abstimmung
      const pnAnlage = await verw2.preNotificationVorbereiten({
        idempotenzSchluessel: "idem-ablage-pn-0001",
        mandantId: "m-alpha",
        vertragId: "v-alpha-1",
        mandatReferenz: "CENTRIC-SEPA-0001",
        rechnungsNummer: "RE-2027-010",
        betragCent: 11900,
        versandDatum: "2026-12-22",
        faelligkeitsDatum: "2027-01-05",
        jetztIso: JETZT,
      });
      expect(pnAnlage.ok).toBe(true);
      expect(pnAnlage.preNotification.status).toBe("entwurf");
      expect((await verw2.preNotificationStatusWechseln({
        mandantId: "m-alpha",
        idempotenzSchluessel: "idem-ablage-pn-0001",
        zielStatus: "versendet",
        zustellnachweis: { kanal: "email", nachrichtId: "msg-synth-1" },
        jetztIso: JETZT,
      })).preNotification.status).toBe("versendet");
      expect((await verw2.preNotificationStatusWechseln({
        mandantId: "m-alpha",
        idempotenzSchluessel: "idem-ablage-pn-0001",
        zielStatus: "unklar",
        jetztIso: JETZT,
      })).preNotification.status).toBe("unklar");
      expect((await verw2.preNotificationStatusWechseln({
        mandantId: "m-alpha",
        idempotenzSchluessel: "idem-ablage-pn-0001",
        zielStatus: "versendet",
        zustellnachweis: { kanal: "email", nachrichtId: "msg-synth-2" },
        jetztIso: JETZT,
      })).code).toBe(SEPA_ABLAGE_FEHLERCODES.VORANKUENDIGUNG_ABSTIMMUNG_ERFORDERLICH);
      expect((await verw2.preNotificationStatusWechseln({
        mandantId: "m-alpha",
        idempotenzSchluessel: "idem-ablage-pn-0001",
        zielStatus: "fehlgeschlagen",
        zustellnachweis: { kanal: "email", fehlerCode: "SMTP_TEMP_451" },
        jetztIso: JETZT,
      })).preNotification.status).toBe("fehlgeschlagen");
      expect((await verw2.rechnungsStatusZusammenfassen({
        mandantId: "m-alpha",
        vertragId: "v-alpha-1",
        mandatsRef: "CENTRIC-SEPA-0001",
        rechnungsNummer: "RE-2027-010",
        stichtag: "2026-12-23",
      }))).toMatchObject({
        mandatStatus: "aktiv",
        istEinzugsfaehig: true,
        vorankuendigungZustellStatus: "fehlgeschlagen",
        vorankuendigungAbstimmungErforderlich: false,
      });

      // aktiv -> ausgesetzt -> widerrufen -> abgelaufen
      const ausgesetzt = await verw2.mandatStatusWechseln({
        mandatReferenz: "CENTRIC-SEPA-0001",
        mandantId: "m-alpha",
        zielStatus: "ausgesetzt",
        ereignisDatum: "2026-12-12",
        erwarteteVersion: 2,
        grund: "Prüfung nach R-Code",
        idempotenzSchluessel: "idem-ablage-ausgesetzt",
        jetztIso: JETZT,
      });
      expect(ausgesetzt.mandat.status).toBe("ausgesetzt");
      const widerrufen = await verw2.mandatStatusWechseln({
        mandatReferenz: "CENTRIC-SEPA-0001",
        mandantId: "m-alpha",
        zielStatus: "widerrufen",
        ereignisDatum: "2026-12-13",
        erwarteteVersion: 3,
        idempotenzSchluessel: "idem-ablage-widerrufen",
        jetztIso: JETZT,
      });
      expect(widerrufen.mandat.status).toBe("widerrufen");
      expect((await verw2.mandatStatusWechseln({
        mandatReferenz: "CENTRIC-SEPA-0001",
        mandantId: "m-alpha",
        zielStatus: "aktiv",
        ereignisDatum: "2026-12-14",
        pruefungBestaetigt: true,
        nachweis: { art: "bestaetigt", referenz: "REF-REAKT" },
        idempotenzSchluessel: "idem-ablage-reakt-verboten",
        jetztIso: JETZT,
      })).code).toBe(SEPA_ABLAGE_FEHLERCODES.MANDAT_STATUS_UNGUELTIG);
      const abgelaufen = await verw2.mandatStatusWechseln({
        mandatReferenz: "CENTRIC-SEPA-0001",
        mandantId: "m-alpha",
        zielStatus: "abgelaufen",
        ereignisDatum: "2026-12-15",
        erwarteteVersion: 4,
        idempotenzSchluessel: "idem-ablage-abgelaufen",
        jetztIso: JETZT,
      });
      expect(abgelaufen.mandat.status).toBe("abgelaufen");
      expect(abgelaufen.mandat.version).toBe(5);

      // Manipulation am gespeicherten Datensatz bricht Hashkette fail-closed
      for (const [k, v] of store.map.entries()) {
        if (k.startsWith("sepa-mandat:")) {
          store.map.set(k, { ...v, status: "aktiv" });
        }
      }
      expect((await verw2.mandatLesen({ mandantId: "m-alpha", mandatReferenz: "CENTRIC-SEPA-0001" })).code)
        .toBe(SEPA_ABLAGE_FEHLERCODES.STORE_BESCHAEDIGT);
    });

    it("Wave F: mandatAusRuecklastschriftAktualisieren scheitert fail-closed bei Vertrags-/Referenz-/Mandantenkonflikten", async () => {
      const store = erzeugeStore();
      const verw = erzeugeSepaMandatVerwaltung({ store, raum: "standard", jetzt: () => JETZT });
      await verw.mandatAnlegen(basisMandat({
        vertragId: "v-alpha-1",
        rolle: "leitung",
        akteur: "leitung-alpha",
      }));

      // Vertrags-Konflikt -> fail-closed (ok: false), nicht als KEIN_PERSISTENTES_MANDAT verschluckt
      const vertragKonflikt = await mandatAusRuecklastschriftAktualisieren(store, {
        raum: "standard",
        mandantId: "m-alpha",
        mandatReferenz: "CENTRIC-SEPA-0001",
        vertragId: "v-fremd",
        ereignisId: "rls-konflikt-1",
        rTransaktionscode: "MD01",
        datum: "2026-12-20",
        jetztIso: JETZT,
      });
      expect(vertragKonflikt).toMatchObject({ ok: false, dokumentiert: false, code: SEPA_ABLAGE_FEHLERCODES.MANDAT_VERTRAG_KONFLIKT });

      // Ungültige Mandatsreferenz -> fail-closed (ok: false)
      const refUngueltig = await mandatAusRuecklastschriftAktualisieren(store, {
        raum: "standard",
        mandantId: "m-alpha",
        mandatReferenz: "///UNGUELTIG///",
        vertragId: "v-alpha-1",
        ereignisId: "rls-konflikt-2",
        rTransaktionscode: "MD01",
        datum: "2026-12-20",
        jetztIso: JETZT,
      });
      expect(refUngueltig).toMatchObject({ ok: false, dokumentiert: false, code: SEPA_ABLAGE_FEHLERCODES.MANDATSREF_UNGUELTIG });

      // Echter fehlender Eintrag -> weiter ok: true, dokumentiert: false, KEIN_PERSISTENTES_MANDAT
      const fehlt = await mandatAusRuecklastschriftAktualisieren(store, {
        raum: "standard",
        mandantId: "m-alpha",
        mandatReferenz: "CENTRIC-NICHT-DA",
        vertragId: "v-alpha-1",
        ereignisId: "rls-fehlt-1",
        rTransaktionscode: "AC04",
        datum: "2026-12-20",
        jetztIso: JETZT,
      });
      expect(fehlt).toEqual({ ok: true, dokumentiert: false, grund: "KEIN_PERSISTENTES_MANDAT" });
    });

    it("W2-C: mandateBeiVertragsendeSperren, zahlungsartFallbackHinweisFuerMandat & ibanReferenzAufloesen", async () => {
      const store = erzeugeStore();
      const verw = erzeugeSepaMandatVerwaltung({ store, raum: "standard", jetzt: () => JETZT });
      await verw.mandatAnlegen(basisMandat({ vertragId: "v-end-1", mandatReferenz: "CENTRIC-END-001" }));
      await verw.mandatStatusWechseln({
        mandantId: "m-alpha",
        vertragId: "v-end-1",
        mandatReferenz: "CENTRIC-END-001",
        zielStatus: "aktiv",
        ereignisDatum: "2026-12-12",
        pruefungBestaetigt: true,
        nachweis: { art: "digital_signiert", referenz: "SIG-END-1", datum: "2026-12-10" },
        idempotenzSchluessel: "idem-end-akt-001",
        jetztIso: JETZT,
      });

      const sperre = await mandateBeiVertragsendeSperren(store, {
        raum: "standard",
        mandantId: "m-alpha",
        vertragId: "v-end-1",
        vertragsStatus: "gekuendigt",
        ereignisDatum: "2026-12-20",
        jetztIso: JETZT,
      });
      expect(sperre.ok).toBe(true);
      expect(sperre.anzahl).toBe(1);
      expect(sperre.gesperrteMandate[0].neuerStatus).toBe("widerrufen");
      expect(sperre.zahlungsartFallback).toMatchObject({
        zahlungsart: "ueberweisung",
        preisUnveraendert: true,
      });

      const fb = zahlungsartFallbackHinweisFuerMandat("ausgesetzt", "AC04");
      expect(fb).toMatchObject({ zahlungsart: "ueberweisung", preisUnveraendert: true });
      expect(zahlungsartFallbackHinweisFuerMandat("aktiv", null)).toBeNull();

      const ohneResolver = await ibanReferenzAufloesen(null, {
        raum: "standard",
        mandantId: "m-alpha",
        mandatReferenz: "CENTRIC-END-001",
      });
      expect(ohneResolver.ok).toBe(false);
      expect(ohneResolver.code).toBe(SEPA_ABLAGE_FEHLERCODES.IBAN_REFERENZ_NICHT_VERFUEGBAR);

      const mitResolver = await ibanReferenzAufloesen(
        async () => ({ ok: true, iban: IBAN_SYNTH_DE_KOMPAKT, bic: "COBADEFFXXX" }),
        { raum: "standard", mandantId: "m-alpha", mandatReferenz: "CENTRIC-END-001", nurSynthetisch: true },
      );
      expect(mitResolver).toMatchObject({ ok: true, quelle: "sidecar_vault", iban: IBAN_SYNTH_DE_KOMPAKT });
    });
  });
});
