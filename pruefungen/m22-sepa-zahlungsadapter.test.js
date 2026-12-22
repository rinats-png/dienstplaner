/* ==========================================================================
   M22 / BE-01 — Anbieterunabhängige Zahlungsschnittstelle & SEPA-Mock-Adapter

   Prüft:
     1. Harte Go-Live-Sperren (LIVE_ZAHLUNG_FREIGEGEBEN=false, BUCHUNG_AKTIV=false,
        SELBSTBUCHUNG_FREIGEGEBEN=false, produktiver Default ohne Live-Adapter).
     2. Schnittstellenvertrag (Pflichtmethoden, Verfahren rechnung/ueberweisung/
        sepa_lastschrift, Sperre für Nicht-Mock-Adapter, Prototyp-Schutz).
     3. IBAN-Validierung (MOD-97-10), Maskierung (DE**...XXXX) & Audit-Hygiene
        (keine Klartext-IBAN, keine BIC, keine Secrets in Mandaten/Logs/Fehlern).
     4. Mandatslebenszyklus (entwurf -> aktiv -> widerrufen, terminal, CORE/B2B,
        Mandantentrennung, Bestätigungspflicht, keine Rückdatierung).
     5. Vorabankündigung (Mindestfrist, Duplikat-/Konfliktschutz, nur aktives Mandat).
     6. Wiederkehrende Abbuchung (strikt idempotent, Idempotenz-Konflikt, Fail-closed
        ohne aktives Mandat / ohne oder mit abweichender Vorabankündigung /
        bei rechnung & ueberweisung).
     7. Ereignisverarbeitung & Replay-Schutz (eingereicht/bezahlt/fehlgeschlagen/
        ruecklastschrift/widerrufen, R-Codes, Gebührenfeld, Rücklastschrift-Adapter).
     8. Automatische Zahlungszuordnung (E2E-ID, Rechnungsnummer, Verwendungszweck
        mit Wortgrenze, exakt, Teilzahlung inkl. Nachzahlung, Überzahlung,
        Fehlzahlung 0 Cent, Währung, Mehrdeutigkeit, Storno, Mandantengrenze).
     9. Kompatibilität mit bestehender Verzugslogik (injizierte verzugTermine /
        zahlungsTermine ohne doppelte Stufenregeln) & keine PSP-Abhängigkeit.
   ========================================================================== */
// zeit-ok: feste synthetische Stichtage für deterministische Prüfungen.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
  ZAHLUNG_VERFAHREN,
  ADAPTER_FEHLERCODES,
  ADAPTER_PFLICHTMETHODEN,
  RUECKLASTSCHRIFT_R_CODES,
  liveZahlungFreigegeben,
  produktiverZahlungsadapterHolen,
  zahlungsadapterVertragPruefen,
  ibanNormalisieren,
  ibanMaskieren,
  auditDetailsBereinigen,
  zuBasisRuecklastschriftCode,
  zuVerzugRechnung,
  verzugBewerten,
  offeneRechnungenFuerVerzug,
  ruecklastschriftZuZahlungsstatus,
  zahlungZuordnen,
  erzeugeMockZahlungsadapter,
} from "../server/lib/zahlungsadapter.mjs";
import { verzugTermine, zahlungsTermine } from "../server/lib/zahlungsverzug.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { optInBereitschaft } from "../server/lib/schalter.mjs";
import { ANBIETER, RUECKLASTSCHRIFT_CODES } from "../server/funktionen/zahlungsstatus.mjs";

/* Öffentlich dokumentierte MOD-97-10-Prüf-IBANs (synthetische Testdaten). */
const IBAN_DE_A = "DE89 3704 0044 0532 0130 00";
const IBAN_DE_A_KOMPAKT = "DE89370400440532013000";
const IBAN_DE_B = "DE12500105170648489890";
const IBAN_AT = "AT611904300234573201";
const IBAN_UNGUELTIG = "DE00000000000000000000";
const JETZT = "2026-12-22T12:00:00.000Z";

function adapterNeu(extra = {}) {
  return erzeugeMockZahlungsadapter({
    anbieterId: "mock-test-neutral",
    jetzt: () => JETZT,
    ...extra,
  });
}

async function aktivesMandatEinrichten(adapter, override = {}) {
  const erstellt = await adapter.mandatErstellen({
    mandantId: "m-alpha",
    mandatReferenz: "CENTRIC-M-0001",
    schema: "CORE",
    zeichnungsDatum: "2026-12-10",
    kontoinhaber: "Klinik Alpha GmbH",
    iban: IBAN_DE_A,
    bic: "COBADEFFXXX",
    glaubigerId: "DE98ZZZ09999999999",
    jetztIso: JETZT,
    ...override,
  });
  expect(erstellt.ok).toBe(true);
  const aktiviert = await adapter.mandatAktivieren({
    mandatReferenz: erstellt.mandat.mandatReferenz,
    mandantId: erstellt.mandat.mandatReferenz === "CENTRIC-M-0001" ? "m-alpha" : (override.mandantId || "m-alpha"),
    aktivierungsDatum: override.aktivierungsDatum || "2026-12-11",
    pruefungBestaetigt: true,
    jetztIso: JETZT,
  });
  expect(aktiviert.ok).toBe(true);
  return aktiviert.mandat;
}

describe("M22 / BE-01 Zahlungsadapter (anbieterunabhängige Schnittstelle)", () => {
  describe("1. Harte Go-Live-Sperren & Schnittstellenvertrag", () => {
    it("sperrt Live-Zahlung, Buchung und Selbstbuchung strikt fail-closed", () => {
      expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
      expect(liveZahlungFreigegeben()).toBe(false);
      expect(BUCHUNG_AKTIV).toBe(false);
      expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
      expect(ANBIETER).toEqual(["rechnung", "testausgang"]);
      expect(optInBereitschaft().externBlockiert).toContain("buchungAktiv");
      expect(optInBereitschaft().externBlockiert).toContain("SELBSTBUCHUNG_FREIGEGEBEN");

      const prod = produktiverZahlungsadapterHolen();
      expect(prod).toMatchObject({
        ok: false,
        aktiv: false,
        liveZahlungFreigegeben: false,
        buchungAktiv: false,
        adapter: null,
        code: ADAPTER_FEHLERCODES.LIVE_GESPERRT,
      });
    });

    it("akzeptiert den Mock-Adapter und weist Live-/unvollständige Adapter ab", () => {
      expect(ZAHLUNG_VERFAHREN).toEqual(["rechnung", "ueberweisung", "sepa_lastschrift"]);
      const mock = adapterNeu();
      const pruef = zahlungsadapterVertragPruefen(mock);
      expect(pruef).toMatchObject({
        ok: true,
        anbieterId: "mock-test-neutral",
        istMock: true,
        unterstuetzteVerfahren: ["rechnung", "ueberweisung", "sepa_lastschrift"],
        liveFreigegeben: false,
        buchungAktiv: false,
      });

      const fakeLive = { ...mock, anbieterId: "live-psp", istMock: false };
      expect(zahlungsadapterVertragPruefen(fakeLive)).toMatchObject({
        ok: false,
        code: ADAPTER_FEHLERCODES.LIVE_GESPERRT,
      });

      const ohneMethode = { ...mock };
      delete ohneMethode[ADAPTER_PFLICHTMETHODEN[0]];
      expect(zahlungsadapterVertragPruefen(ohneMethode)).toMatchObject({
        ok: false,
        code: ADAPTER_FEHLERCODES.ADAPTER_VERTRAG_UNGUELTIG,
      });

      const fremdVerfahren = { ...mock, unterstuetzteVerfahren: ["kreditkarte"] };
      expect(zahlungsadapterVertragPruefen(fremdVerfahren)).toMatchObject({
        ok: false,
        code: ADAPTER_FEHLERCODES.VERFAHREN_UNGUELTIG,
      });

      const protoObj = JSON.parse('{"anbieterId":"x","istMock":true,"__proto__":{"polluted":true}}');
      expect(zahlungsadapterVertragPruefen(protoObj).code).toBe(ADAPTER_FEHLERCODES.PROTOTYP_SCHLUESSEL);
    });

    it("enthält keine PSP-SDKs oder Netzaufrufe in server/lib/zahlungsadapter.mjs", () => {
      const quelle = readFileSync(path.join(import.meta.dirname, "..", "server", "lib", "zahlungsadapter.mjs"), "utf8");
      expect(quelle).not.toMatch(/\bfetch\s*\(|node:http|node:https|node:net|node:tls|stripe|gocardless|mollie/i);
      expect(quelle).not.toMatch(/zahlungsverzug\.mjs"/);
    });
  });

  describe("2. IBAN-Validierung, Maskierung & Log-/Secret-Hygiene", () => {
    it("normalisiert und maskiert gültige IBANs und lehnt ungültige ab", () => {
      expect(ibanNormalisieren(IBAN_DE_A)).toBe(IBAN_DE_A_KOMPAKT);
      expect(ibanNormalisieren(IBAN_AT)).toBe(IBAN_AT);
      expect(ibanMaskieren(IBAN_DE_A)).toBe("DE**...3000");
      expect(ibanMaskieren(IBAN_AT)).toBe("AT**...3201");

      expect(ibanNormalisieren(IBAN_UNGUELTIG)).toBeNull();
      expect(ibanNormalisieren("DE89370400440532013001")).toBeNull();
      expect(ibanNormalisieren("DE893704004405320130")).toBeNull(); // falsche DE-Länge
      expect(ibanNormalisieren("nicht-eine-iban")).toBeNull();
      expect(ibanMaskieren(IBAN_UNGUELTIG)).toBeNull();
    });

    it("bereinigt Secrets und Klartext-IBANs rekursiv in Audit-Details", () => {
      const roh = {
        hinweis: `Rückfrage zu Konto ${IBAN_DE_A} bitte prüfen`,
        iban: IBAN_DE_B,
        bic: "COBADEFFXXX",
        apiKey: "geheim-123",
        webhookSecret: "whsec-test",
        verschachtelt: { token: "tok_abc", ok: true },
      };
      const sauber = auditDetailsBereinigen(roh);
      const text = JSON.stringify(sauber);
      expect(text).not.toContain(IBAN_DE_A_KOMPAKT);
      expect(text).not.toContain("3704 0044");
      expect(text).not.toContain(IBAN_DE_B);
      expect(text).not.toContain("COBADEFFXXX");
      expect(text).not.toContain("geheim-123");
      expect(text).not.toContain("whsec-test");
      expect(text).not.toContain("tok_abc");
      expect(sauber.hinweis).toContain("DE**...3000");
      expect(sauber.iban).toBe("DE**...9890");
      expect(sauber.apiKey).toBe("[ENTFERNT]");
      expect(sauber.verschachtelt.ok).toBe(true);
    });
  });

  describe("3. Mandatslebenszyklus (CORE/B2B, Maskierung, Mandantenschutz)", () => {
    it("führt entwurf -> aktiv -> widerrufen sauber durch ohne Klartext-IBAN im Audit", async () => {
      const adapter = adapterNeu();
      const m1 = await adapter.mandatErstellen({
        mandantId: "m-alpha",
        mandatReferenz: "MND-CORE-01",
        schema: "CORE",
        zeichnungsDatum: "2026-12-10",
        kontoinhaber: "Klinik Alpha GmbH",
        iban: IBAN_DE_A,
        bic: "COBADEFFXXX",
        glaubigerId: "DE98ZZZ09999999999",
        jetztIso: JETZT,
      });
      expect(m1.ok).toBe(true);
      expect(m1.mandat.status).toBe("entwurf");
      expect(m1.mandat.ibanMaskiert).toBe("DE**...3000");
      expect(m1.mandat.iban).toBeUndefined();
      expect(m1.mandat.bic).toBeUndefined();

      // Duplikat abgelehnt
      const dup = await adapter.mandatErstellen({
        mandantId: "m-alpha",
        mandatReferenz: "MND-CORE-01",
        zeichnungsDatum: "2026-12-10",
        kontoinhaber: "Doppelt",
        iban: IBAN_DE_B,
        jetztIso: JETZT,
      });
      expect(dup.code).toBe(ADAPTER_FEHLERCODES.MANDAT_BEREITS_VORHANDEN);

      // Aktivierung ohne Bestätigung -> fail-closed
      const ohneBestaetigung = await adapter.mandatAktivieren({
        mandatReferenz: "MND-CORE-01",
        mandantId: "m-alpha",
        aktivierungsDatum: "2026-12-11",
        pruefungBestaetigt: false,
        jetztIso: JETZT,
      });
      expect(ohneBestaetigung.ok).toBe(false);

      // Vor Aktivierung nicht einzugsfähig
      const pruefEntwurf = await adapter.mandatPruefen({
        mandatReferenz: "MND-CORE-01",
        mandantId: "m-alpha",
        stichtag: "2026-12-15",
      });
      expect(pruefEntwurf).toMatchObject({ ok: true, gueltig: false });

      // Cross-Tenant Aktivierung -> blockiert
      const fremd = await adapter.mandatAktivieren({
        mandatReferenz: "MND-CORE-01",
        mandantId: "m-beta",
        pruefungBestaetigt: true,
        jetztIso: JETZT,
      });
      expect(fremd.code).toBe(ADAPTER_FEHLERCODES.MANDAT_MANDANT_KONFLIKT);

      // Reguläre Aktivierung
      const aktiv = await adapter.mandatAktivieren({
        mandatReferenz: "MND-CORE-01",
        mandantId: "m-alpha",
        aktivierungsDatum: "2026-12-11",
        gueltigBis: "2027-12-31",
        pruefungBestaetigt: true,
        jetztIso: JETZT,
      });
      expect(aktiv.ok).toBe(true);
      expect(aktiv.mandat.status).toBe("aktiv");
      expect((await adapter.mandatPruefen({ mandatReferenz: "MND-CORE-01", mandantId: "m-alpha", stichtag: "2026-12-15" })).gueltig).toBe(true);
      expect((await adapter.mandatPruefen({ mandatReferenz: "MND-CORE-01", mandantId: "m-alpha", stichtag: "2028-01-01" })).gueltig).toBe(false);

      // B2B-Mandat ebenfalls unterstützt
      const b2b = await adapter.mandatErstellen({
        mandantId: "m-alpha",
        mandatReferenz: "MND-B2B-01",
        schema: "B2B",
        zeichnungsDatum: "2026-12-15",
        kontoinhaber: "Klinik Alpha GmbH",
        iban: IBAN_DE_B,
        jetztIso: JETZT,
      });
      expect(b2b.ok).toBe(true);
      expect(b2b.mandat.schema).toBe("B2B");

      // Widerruf (mit versehentlicher Klartext-IBAN im Grund -> wird maskiert!)
      const wid = await adapter.mandatWiderrufen({
        mandatReferenz: "MND-CORE-01",
        mandantId: "m-alpha",
        widerrufsDatum: "2026-12-20",
        grund: `Widerruf durch Kunde für ${IBAN_DE_A}`,
        jetztIso: JETZT,
      });
      expect(wid.ok).toBe(true);
      expect(wid.mandat.status).toBe("widerrufen");
      expect(wid.mandat.widerrufsGrund).toContain("DE**...3000");
      expect(wid.mandat.widerrufsGrund).not.toContain(IBAN_DE_A_KOMPAKT);

      // Widerrufen ist terminal (keine Reaktivierung, kein zweiter Widerruf)
      expect((await adapter.mandatAktivieren({ mandatReferenz: "MND-CORE-01", mandantId: "m-alpha", pruefungBestaetigt: true })).code)
        .toBe(ADAPTER_FEHLERCODES.MANDAT_STATUS_UNGUELTIG);
      expect((await adapter.mandatWiderrufen({ mandatReferenz: "MND-CORE-01", mandantId: "m-alpha" })).code)
        .toBe(ADAPTER_FEHLERCODES.MANDAT_STATUS_UNGUELTIG);
      expect((await adapter.mandatPruefen({ mandatReferenz: "MND-CORE-01", mandantId: "m-alpha", stichtag: "2026-12-21" })).gueltig).toBe(false);

      // Audit enthält nirgendwo Klartext-IBAN oder BIC
      const auditJson = JSON.stringify(adapter.auditLesen());
      expect(auditJson).not.toContain(IBAN_DE_A_KOMPAKT);
      expect(auditJson).not.toContain("3704 0044");
      expect(auditJson).not.toContain(IBAN_DE_B);
      expect(auditJson).not.toContain("COBADEFFXXX");
      expect(auditJson).toContain("DE**...3000");
    });

    it("weist ungültige IBAN, Zukunftsdatum, Nicht-SEPA-Verfahren und IBAN in kontoreferenz ab", async () => {
      const adapter = adapterNeu();
      const badIban = await adapter.mandatErstellen({
        mandantId: "m-alpha",
        mandatReferenz: "MND-BAD-1",
        zeichnungsDatum: "2026-12-10",
        kontoinhaber: "Test",
        iban: IBAN_UNGUELTIG,
        jetztIso: JETZT,
      });
      expect(badIban.code).toBe(ADAPTER_FEHLERCODES.IBAN_UNGUELTIG);
      expect(badIban.fehler).not.toContain(IBAN_UNGUELTIG);

      const future = await adapter.mandatErstellen({
        mandantId: "m-alpha",
        mandatReferenz: "MND-BAD-2",
        zeichnungsDatum: "2026-12-25",
        kontoinhaber: "Test",
        iban: IBAN_DE_A,
        jetztIso: JETZT,
      });
      expect(future.code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);

      const wrongMethod = await adapter.mandatErstellen({
        mandantId: "m-alpha",
        verfahren: "ueberweisung",
        mandatReferenz: "MND-BAD-3",
        zeichnungsDatum: "2026-12-10",
        kontoinhaber: "Test",
        iban: IBAN_DE_A,
        jetztIso: JETZT,
      });
      expect(wrongMethod.code).toBe(ADAPTER_FEHLERCODES.VERFAHREN_UNGUELTIG);

      const ibanRef = await adapter.mandatErstellen({
        mandantId: "m-alpha",
        mandatReferenz: "MND-BAD-4",
        zeichnungsDatum: "2026-12-10",
        kontoinhaber: "Test",
        iban: IBAN_DE_A,
        kontoreferenz: IBAN_DE_B,
        jetztIso: JETZT,
      });
      expect(ibanRef.code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);
    });
  });

  describe("4. Vorabankündigung & idempotenter Einzug (fail-closed)", () => {
    it("erzwingt Mindestvorlaufzeit, aktives Mandat und exakte Übereinstimmung", async () => {
      const adapter = adapterNeu();
      await aktivesMandatEinrichten(adapter);

      // Zu kurze Frist (5 Tage < 14 Standard-Tage)
      const zuKurz = await adapter.vorabankuenigungErstellen({
        vorabankuenigungId: "PN-001",
        mandatReferenz: "CENTRIC-M-0001",
        mandantId: "m-alpha",
        rechnungsNummer: "RE-2027-001",
        betragCent: 29631,
        versandDatum: "2026-12-22",
        faelligkeitsDatum: "2026-12-27",
        jetztIso: JETZT,
      });
      expect(zuKurz.code).toBe(ADAPTER_FEHLERCODES.VORANKUENDIGUNG_FRIST_ZU_KURZ);

      // Gültige Vorabankündigung (14 Kalendertage)
      const pn = await adapter.vorabankuenigungErstellen({
        vorabankuenigungId: "PN-001",
        mandatReferenz: "CENTRIC-M-0001",
        mandantId: "m-alpha",
        rechnungsNummer: "RE-2027-001",
        betragCent: 29631,
        versandDatum: "2026-12-22",
        faelligkeitsDatum: "2027-01-05",
        jetztIso: JETZT,
      });
      expect(pn).toMatchObject({ ok: true, duplikat: false });
      expect(pn.vorabankuenigung.vorlaufTage).toBe(14);
      expect(pn.vorabankuenigung.ibanMaskiert).toBe("DE**...3000");

      // Idempotentes Duplikat
      const pnDup = await adapter.vorabankuenigungErstellen({
        vorabankuenigungId: "PN-001",
        mandatReferenz: "CENTRIC-M-0001",
        mandantId: "m-alpha",
        rechnungsNummer: "RE-2027-001",
        betragCent: 29631,
        versandDatum: "2026-12-22",
        faelligkeitsDatum: "2027-01-05",
        jetztIso: JETZT,
      });
      expect(pnDup).toMatchObject({ ok: true, duplikat: true });

      // Konflikt bei abweichendem Betrag
      const pnKonflikt = await adapter.vorabankuenigungErstellen({
        vorabankuenigungId: "PN-001",
        mandatReferenz: "CENTRIC-M-0001",
        mandantId: "m-alpha",
        rechnungsNummer: "RE-2027-001",
        betragCent: 99999,
        versandDatum: "2026-12-22",
        faelligkeitsDatum: "2027-01-05",
        jetztIso: JETZT,
      });
      expect(pnKonflikt.code).toBe(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT);

      // Einzug ohne Vorabankündigung -> fail-closed
      const ohnePn = await adapter.einzugAnstossen({
        idempotenzSchluessel: "idem-ohne-pn-001",
        mandantId: "m-alpha",
        mandatReferenz: "CENTRIC-M-0001",
        rechnungsNummer: "RE-2027-001",
        endeZuEndeId: "E2E-RE-2027-001",
        betragCent: 29631,
        faelligkeitsDatum: "2027-01-05",
        einreichungsDatum: "2026-12-28",
        jetztIso: JETZT,
      });
      expect(ohnePn.code).toBe(ADAPTER_FEHLERCODES.VORANKUENDIGUNG_FEHLT);

      // Einzug mit abweichendem Betrag zur Vorabankündigung -> fail-closed
      const betragAbw = await adapter.einzugAnstossen({
        idempotenzSchluessel: "idem-abw-001",
        mandantId: "m-alpha",
        mandatReferenz: "CENTRIC-M-0001",
        vorabankuenigungId: "PN-001",
        rechnungsNummer: "RE-2027-001",
        endeZuEndeId: "E2E-RE-2027-001",
        betragCent: 10000,
        faelligkeitsDatum: "2027-01-05",
        einreichungsDatum: "2026-12-28",
        jetztIso: JETZT,
      });
      expect(betragAbw.code).toBe(ADAPTER_FEHLERCODES.VORANKUENDIGUNG_UNGUELTIG);

      // Einzug für Überweisung/Rechnung -> fail-closed
      expect((await adapter.einzugAnstossen({
        idempotenzSchluessel: "idem-ueberw-001",
        verfahren: "ueberweisung",
        mandantId: "m-alpha",
        rechnungsNummer: "RE-2027-001",
        endeZuEndeId: "E2E-RE-2027-001",
        betragCent: 29631,
        faelligkeitsDatum: "2027-01-05",
        einreichungsDatum: "2026-12-28",
      })).code).toBe(ADAPTER_FEHLERCODES.VERFAHREN_UNGUELTIG);

      // Gültiger wiederkehrender Einzug (RCUR) + idempotenter Retry
      const einzugEingabe = {
        idempotenzSchluessel: "idem-re-2027-001",
        mandantId: "m-alpha",
        mandatReferenz: "CENTRIC-M-0001",
        vorabankuenigungId: "PN-001",
        rechnungsNummer: "RE-2027-001",
        endeZuEndeId: "E2E-RE-2027-001",
        betragCent: 29631,
        faelligkeitsDatum: "2027-01-05",
        einreichungsDatum: "2026-12-28",
        sequenzTyp: "RCUR",
        jetztIso: JETZT,
      };
      const e1 = await adapter.einzugAnstossen(einzugEingabe);
      expect(e1).toMatchObject({ ok: true, idempotent: false });
      expect(e1.einzug).toMatchObject({
        status: "eingereicht",
        istMock: true,
        liveZahlungFreigegeben: false,
        buchungAktiv: false,
        ibanMaskiert: "DE**...3000",
        sequenzTyp: "RCUR",
      });

      const eRetry = await adapter.einzugAnstossen(einzugEingabe);
      expect(eRetry).toMatchObject({ ok: true, idempotent: true });
      expect(eRetry.einzug.einzugId).toBe(e1.einzug.einzugId);
      expect(adapter.statusLesen().anzahlEinzuege).toBe(1);

      // Gleicher Idempotenzschlüssel mit geändertem Betrag -> Konflikt
      const eKonflikt = await adapter.einzugAnstossen({ ...einzugEingabe, betragCent: 29632 });
      expect(eKonflikt.code).toBe(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT);
    });

    it("blockiert Einzug nach Mandatswiderruf trotz vorhandener Vorabankündigung", async () => {
      const adapter = adapterNeu();
      await aktivesMandatEinrichten(adapter);
      const pn = await adapter.vorabankuenigungErstellen({
        vorabankuenigungId: "PN-REV-1",
        mandatReferenz: "CENTRIC-M-0001",
        mandantId: "m-alpha",
        rechnungsNummer: "RE-2027-002",
        betragCent: 10591,
        versandDatum: "2026-12-22",
        faelligkeitsDatum: "2027-01-05",
        jetztIso: JETZT,
      });
      expect(pn.ok).toBe(true);

      await adapter.mandatWiderrufen({
        mandatReferenz: "CENTRIC-M-0001",
        mandantId: "m-alpha",
        widerrufsDatum: "2026-12-24",
        grund: "SEPA-Mandat beendet",
        jetztIso: JETZT,
      });

      const blocked = await adapter.einzugAnstossen({
        idempotenzSchluessel: "idem-after-revoke-001",
        mandantId: "m-alpha",
        mandatReferenz: "CENTRIC-M-0001",
        vorabankuenigungId: "PN-REV-1",
        rechnungsNummer: "RE-2027-002",
        endeZuEndeId: "E2E-RE-2027-002",
        betragCent: 10591,
        faelligkeitsDatum: "2027-01-05",
        einreichungsDatum: "2026-12-28",
        jetztIso: JETZT,
      });
      expect(blocked.code).toBe(ADAPTER_FEHLERCODES.MANDAT_NICHT_AKTIV);
    });
  });

  describe("5. Zahlungsstatus-, Rücklastschrift- & Replay-Verarbeitung", () => {
    it("verarbeitet bezahlt -> ruecklastschrift mit R-Code & Gebühr idempotent bei Replay", async () => {
      const adapter = adapterNeu();
      await aktivesMandatEinrichten(adapter);
      await adapter.vorabankuenigungErstellen({
        vorabankuenigungId: "PN-EV-1",
        mandatReferenz: "CENTRIC-M-0001",
        mandantId: "m-alpha",
        rechnungsNummer: "RE-2027-010",
        betragCent: 29631,
        versandDatum: "2026-12-22",
        faelligkeitsDatum: "2027-01-05",
        jetztIso: JETZT,
      });
      const einzug = (await adapter.einzugAnstossen({
        idempotenzSchluessel: "idem-ev-001",
        mandantId: "m-alpha",
        mandatReferenz: "CENTRIC-M-0001",
        vorabankuenigungId: "PN-EV-1",
        rechnungsNummer: "RE-2027-010",
        endeZuEndeId: "E2E-RE-2027-010",
        betragCent: 29631,
        faelligkeitsDatum: "2027-01-05",
        einreichungsDatum: "2026-12-28",
        jetztIso: JETZT,
      })).einzug;

      // Bezahlung verbuchen
      const bezahlt = await adapter.ereignisVerarbeiten({
        ereignisId: "EV-PAY-1",
        typ: "bezahlt",
        einzugId: einzug.einzugId,
        mandantId: "m-alpha",
        datum: "2027-01-05",
        betragCent: 29631,
        jetztIso: "2027-01-05T08:00:00.000Z",
      });
      expect(bezahlt).toMatchObject({ ok: true, replay: false, zahlungsstatusUebergang: "bezahlt" });

      // Rücklastschrift ohne gültigen R-Code -> fail-closed
      expect((await adapter.ereignisVerarbeiten({
        ereignisId: "EV-RL-BAD",
        typ: "ruecklastschrift",
        einzugId: einzug.einzugId,
        datum: "2027-01-08",
      })).code).toBe(ADAPTER_FEHLERCODES.R_CODE_UNGUELTIG);

      // Rücklastschrift mit AM04 und Bankgebühr 5,00 €
      const rlEingabe = {
        ereignisId: "EV-RL-1",
        typ: "ruecklastschrift",
        einzugId: einzug.einzugId,
        mandantId: "m-alpha",
        datum: "2027-01-08",
        grundcode: "AM04",
        gebuehrCent: 500,
        hinweis: `Rückläufer Konto ${IBAN_DE_A}`,
        jetztIso: "2027-01-08T10:00:00.000Z",
      };
      const rl = await adapter.ereignisVerarbeiten(rlEingabe);
      expect(rl).toMatchObject({
        ok: true,
        replay: false,
        zahlungsstatusUebergang: "ruecklastschrift",
        mandatPruefenEmpfohlen: false,
      });
      expect(rl.einzug.gebuehrCent).toBe(500);
      expect(rl.einzug.ruecklastschrift.basisCode).toBe("AM04");
      expect(rl.einzug.ruecklastschrift.hinweis).not.toContain(IBAN_DE_A_KOMPAKT);

      // Exaktes Replay -> keine doppelte Gebühr!
      const replay = await adapter.ereignisVerarbeiten(rlEingabe);
      expect(replay).toMatchObject({ ok: true, replay: true });
      expect(replay.einzug.gebuehrCent).toBe(500);

      // Replay-Konflikt mit anderer Gebühr -> fail-closed
      expect((await adapter.ereignisVerarbeiten({ ...rlEingabe, gebuehrCent: 900 })).code)
        .toBe(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT);

      // Kompatibilität mit zahlungsstatus.mjs Rücklastschrift-Payload
      const payload = ruecklastschriftZuZahlungsstatus(rl.ereignis);
      expect(payload.ok).toBe(true);
      expect(RUECKLASTSCHRIFT_CODES).toContain(payload.payload.grundcode);

      // Unbekannter R-Code Mapping auf "sonstige"
      expect(RUECKLASTSCHRIFT_R_CODES).toContain("MD06");
      expect(zuBasisRuecklastschriftCode("MD06")).toBe("sonstige");
      expect(RUECKLASTSCHRIFT_CODES).toContain(zuBasisRuecklastschriftCode("MD06"));

      // Terminal: weiteres Ereignis nach Rücklastschrift -> fail-closed
      expect((await adapter.ereignisVerarbeiten({
        ereignisId: "EV-AFTER-RL",
        typ: "bezahlt",
        einzugId: einzug.einzugId,
        datum: "2027-01-10",
      })).code).toBe(ADAPTER_FEHLERCODES.EREIGNIS_UNGUELTIG);
    });

    it("setzt mandatPruefenEmpfohlen bei MD01/widerrufen und sperrt fehlgeschlagen terminal", async () => {
      const adapter = adapterNeu();
      await aktivesMandatEinrichten(adapter);
      await adapter.vorabankuenigungErstellen({
        vorabankuenigungId: "PN-EV-2",
        mandatReferenz: "CENTRIC-M-0001",
        mandantId: "m-alpha",
        rechnungsNummer: "RE-2027-011",
        betragCent: 10591,
        versandDatum: "2026-12-22",
        faelligkeitsDatum: "2027-01-05",
        jetztIso: JETZT,
      });
      const einzug = (await adapter.einzugAnstossen({
        idempotenzSchluessel: "idem-ev-002",
        mandantId: "m-alpha",
        mandatReferenz: "CENTRIC-M-0001",
        vorabankuenigungId: "PN-EV-2",
        rechnungsNummer: "RE-2027-011",
        endeZuEndeId: "E2E-RE-2027-011",
        betragCent: 10591,
        faelligkeitsDatum: "2027-01-05",
        einreichungsDatum: "2026-12-28",
        jetztIso: JETZT,
      })).einzug;

      // Cross-Tenant Ereignis -> blockiert
      expect((await adapter.ereignisVerarbeiten({
        ereignisId: "EV-CROSS",
        typ: "fehlgeschlagen",
        einzugId: einzug.einzugId,
        mandantId: "m-beta",
        datum: "2027-01-05",
      })).code).toBe(ADAPTER_FEHLERCODES.MANDAT_MANDANT_KONFLIKT);

      // Rückdatiertes Ereignis vor Einreichung -> blockiert
      expect((await adapter.ereignisVerarbeiten({
        ereignisId: "EV-BACK",
        typ: "fehlgeschlagen",
        einzugId: einzug.einzugId,
        datum: "2026-12-27",
      })).code).toBe(ADAPTER_FEHLERCODES.EREIGNIS_UNGUELTIG);

      const wid = await adapter.ereignisVerarbeiten({
        ereignisId: "EV-WID-1",
        typ: "widerrufen",
        einzugId: einzug.einzugId,
        datum: "2027-01-06",
        grundcode: "MD01",
      });
      expect(wid).toMatchObject({ ok: true, mandatPruefenEmpfohlen: true, zahlungsstatusUebergang: "ruecklastschrift" });
    });
  });

  describe("6. Automatische Zahlungszuordnung", () => {
    const offene = [
      { id: "zr_1", rechnungsNummer: "RE-2027-01", mandantId: "m-alpha", bruttoEuro: 296.31, faelligAm: "2027-01-15", zahlungsreferenz: "E2E-A1" },
      { id: "zr_2", rechnungsNummer: "RE-2027-010", mandantId: "m-alpha", bruttoEuro: 105.91, faelligAm: "2027-01-15" },
      { nummer: "RE-2027-02", mandantId: "m-beta", brutto: 599, faellig: "2027-01-15" },
      { nummer: "RE-2027-03", mandantId: "m-alpha", brutto: 100, faellig: "2027-01-15" },
      { art: "storno", bezug: "RE-2027-03", nummer: "ST-2027-03", mandantId: "m-alpha", brutto: -100 },
    ];

    it("erkennt exakte Zuordnung über E2E-ID, Rechnungsnummer und Verwendungszweck (Wortgrenze)", () => {
      const viaE2e = zahlungZuordnen({
        zahlung: { endeZuEndeId: "e2e-a1", betragCent: 29631, verfahren: "sepa_lastschrift" },
        offeneRechnungen: offene,
      });
      expect(viaE2e).toMatchObject({ ok: true, zugeordnet: true, art: "exakt", trefferGrund: "endeZuEndeId", empfohlenerStatus: "bezahlt" });

      const viaVzw = zahlungZuordnen({
        zahlung: { verwendungszweck: "Ueberweisung fuer RE-2027-01 Januar", betragCent: 29631, verfahren: "ueberweisung" },
        offeneRechnungen: offene,
      });
      expect(viaVzw).toMatchObject({ ok: true, zugeordnet: true, art: "exakt", trefferGrund: "verwendungszweck" });
      expect(viaVzw.rechnung.rechnungsNummer).toBe("RE-2027-01");

      const viaNr = zahlungZuordnen({
        zahlung: { rechnungsNummer: "RE-2027-02", mandantId: "m-beta", betragCent: 59900, verfahren: "rechnung" },
        offeneRechnungen: offene,
      });
      expect(viaNr).toMatchObject({ ok: true, zugeordnet: true, art: "exakt", trefferGrund: "rechnungsNummer" });
    });

    it("erkennt Teil-, Über-, Fehl-, Fremdwährungs-, Storno-, unzugeordnete und mehrdeutige Zahlungen", () => {
      const teil = zahlungZuordnen({
        zahlung: { rechnungsNummer: "RE-2027-010", betragCent: 5000 },
        offeneRechnungen: offene,
      });
      expect(teil).toMatchObject({ ok: true, zugeordnet: true, art: "teilzahlung", restbetragCent: 5591, empfohlenerStatus: null });

      // Zweite Teilzahlung schließt Rest exakt ab
      const teil2 = zahlungZuordnen({
        zahlung: { rechnungsNummer: "RE-2027-010", betragCent: 5591 },
        offeneRechnungen: [{ ...offene[1], bereitsGezahltCent: 5000 }],
      });
      expect(teil2).toMatchObject({ ok: true, zugeordnet: true, art: "exakt", restbetragCent: 0, empfohlenerStatus: "bezahlt" });

      const ueber = zahlungZuordnen({
        zahlung: { rechnungsNummer: "RE-2027-010", betragCent: 12000 },
        offeneRechnungen: offene,
      });
      expect(ueber).toMatchObject({ ok: true, zugeordnet: true, art: "ueberzahlung", ueberzahlungCent: 1409, empfohlenerStatus: null });

      const nullEuro = zahlungZuordnen({
        zahlung: { rechnungsNummer: "RE-2027-010", betragCent: 0 },
        offeneRechnungen: offene,
      });
      expect(nullEuro).toMatchObject({ ok: true, zugeordnet: false, art: "fehlzahlung_betrag", restbetragCent: 10591 });

      const usd = zahlungZuordnen({
        zahlung: { rechnungsNummer: "RE-2027-010", betragCent: 10591, waehrung: "USD" },
        offeneRechnungen: offene,
      });
      expect(usd).toMatchObject({ ok: true, zugeordnet: false, art: "waehrung_abweichend" });

      const storno = zahlungZuordnen({
        zahlung: { rechnungsNummer: "RE-2027-03", betragCent: 10000 },
        offeneRechnungen: offene,
      });
      expect(storno).toMatchObject({ ok: true, zugeordnet: false, art: "storniert" });

      const unbekannt = zahlungZuordnen({
        zahlung: { verwendungszweck: "Unbekannt", betragCent: 5000 },
        offeneRechnungen: offene,
      });
      expect(unbekannt).toMatchObject({ ok: true, zugeordnet: false, art: "unzugeordnet" });

      const mehrdeutig = zahlungZuordnen({
        zahlung: { verwendungszweck: "Sammelzahlung RE-2027-01 und RE-2027-010", betragCent: 40222 },
        offeneRechnungen: offene,
      });
      expect(mehrdeutig).toMatchObject({ ok: true, zugeordnet: false, art: "mehrdeutig" });
      expect(mehrdeutig.kandidaten).toHaveLength(2);
    });
  });

  describe("7. Kompatibilität mit bestehender Verzugslogik (kein doppeltes Rad)", () => {
    it("normalisiert Rechnungen und delegiert ohne Duplikation an zahlungsverzug.mjs", () => {
      const rechnungOffen = { rechnungsNummer: "RE-Z-1", mandantId: "m-alpha", faelligAm: "2027-01-01", bruttoEuro: 105.91, status: "offen" };
      const rechnungBezahlt = { rechnungsNummer: "RE-Z-2", mandantId: "m-alpha", faelligAm: "2027-01-01", bruttoEuro: 105.91, status: "bezahlt" };
      const rechnungStorno = { rechnungsNummer: "RE-Z-3", mandantId: "m-alpha", faelligAm: "2027-01-01", bruttoEuro: 105.91, status: "storniert" };

      expect(zuVerzugRechnung(rechnungOffen)).toEqual({ nummer: "RE-Z-1", faellig: "2027-01-01", mandantId: "m-alpha", brutto: 105.91 });
      expect(zuVerzugRechnung(rechnungBezahlt)).toBeNull();
      expect(zuVerzugRechnung(rechnungStorno)).toBeNull();

      // Fail-closed ohne injizierte Berechnungsfunktion
      expect(verzugBewerten(rechnungOffen, "2027-01-10").code).toBe(ADAPTER_FEHLERCODES.VERZUG_RECHNER_FEHLT);

      expect(verzugBewerten(rechnungBezahlt, "2027-01-20", { verzugTermineFn: verzugTermine }))
        .toMatchObject({ ok: true, offen: false, grund: "bezahlt", empfohlenerMahnstatus: "geklaert" });
      expect(verzugBewerten(rechnungOffen, "2026-12-31", { verzugTermineFn: verzugTermine }))
        .toMatchObject({ ok: true, offen: true, empfohlenerMahnstatus: "keine" });
      expect(verzugBewerten(rechnungOffen, "2027-01-01", { verzugTermineFn: verzugTermine }))
        .toMatchObject({ ok: true, offen: true, empfohlenerMahnstatus: "hinweis_entwurf" });
      expect(verzugBewerten(rechnungOffen, "2027-01-04", { verzugTermineFn: verzugTermine }))
        .toMatchObject({ ok: true, offen: true, empfohlenerMahnstatus: "mahnung_1_entwurf" });
      expect(verzugBewerten(rechnungOffen, "2027-01-08", { verzugTermineFn: verzugTermine }))
        .toMatchObject({ ok: true, offen: true, empfohlenerMahnstatus: "mahnung_2_entwurf" });

      const uebersicht = offeneRechnungenFuerVerzug(
        [rechnungOffen, rechnungBezahlt, rechnungStorno],
        "m-alpha",
        "2027-01-10",
        { zahlungsTermineFn: zahlungsTermine },
      );
      expect(uebersicht.ok).toBe(true);
      expect(uebersicht.ergebnis.rechnungen.map((r) => r.nummer)).toEqual(["RE-Z-1"]);
      expect(JSON.stringify(uebersicht.ergebnis)).not.toMatch(/brutto/);
    });
  });
});
