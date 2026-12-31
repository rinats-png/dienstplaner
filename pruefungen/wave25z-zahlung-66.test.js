/* ==========================================================================
   WAVE-25Z — ID 66 Zahlungs-Fixes (providerunabhängig, Locks hart gesperrt)

   Prüft:
     1. Client-HTML-Download (`htmlHerunterladen` in zahlungsstatus-karte.jsx)
        übergibt konfigurierte Betreiberstammdaten an `testrechnungHtmlErzeugen`
        (Parität zu `server/funktionen/zahlungsstatus.mjs`).
     2. `betreiberstammdatenPruefen` validiert nicht-leere `iban` (ISO 13616 MOD-97),
        `bic` (ISO 9362, 8/11 Zeichen) und `glaeubigerId` (EPC MOD-97) strukturell,
        erlaubt leere Werte weiterhin für den offenen Gründungsstatus.
     3. Rückwärtskompatible Alias-Akzeptanz & Konfliktschutz zwischen
        `vorabankuenigungId` / `vorankuendigungId` sowie `mandatReferenz` / `mandatId`
        im Mock- und HTTPS-Transport-Adapter.
     4. `idempotenzSchluessel`-Deduplizierung, Konflikterkennung und Validierung in
        `erzeugeMockZahlungsadapter.mandatErstellen` (ohne Klartext-IBAN/BIC).
     5. Harte Freigabe-Sperren (`LIVE_ZAHLUNG_FREIGEGEBEN`, `BUCHUNG_AKTIV`,
        `SEPA_AUTO_EINZUG_ERLAUBT`) bleiben `false`.
   ========================================================================== */
// zeit-ok: feste synthetische Stichtage für deterministische Tests.
import { describe, it, expect, vi } from "vitest";

import {
  betreiberstammdatenPruefen,
  betreiberstammdatenNormalisieren,
} from "../server/lib/betreiberstammdaten.mjs";
import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
  ADAPTER_FEHLERCODES,
  ibanNormalisieren,
  bicNormalisieren,
  glaeubigerIdNormalisieren,
  aliasFeldAufloesen,
  erzeugeMockZahlungsadapter,
} from "../server/lib/zahlungsadapter.mjs";
import {
  erzeugePspHttpAdapter,
} from "../server/lib/zahlungs-http-transport.mjs";
import {
  SEPA_AUTO_EINZUG_ERLAUBT,
} from "../server/lib/sepa-mandat.mjs";
import {
  htmlHerunterladen,
} from "../src/komponenten/zahlungsstatus-karte.jsx";

const SYNTH_IBAN_DE = "DE89 3704 0044 0532 0130 00";
const SYNTH_IBAN_DE_KOMPAKT = "DE89370400440532013000";
const SYNTH_IBAN_AT = "AT611904300234573201";
const SYNTH_BIC_11 = "COBADEFFXXX";
const SYNTH_BIC_8 = "DEUTDEFF";
const SYNTH_CREDITOR_DE = "DE98ZZZ09999999999";
const SYNTH_PSP_KEY = ["dummy", "test", "psp", "w25z66", "0".repeat(12)].join("-");
const JETZT = "2026-12-26T12:00:00.000Z";

function mockNeu() {
  return erzeugeMockZahlungsadapter({
    anbieterId: "mock-w25z-66",
    jetzt: () => JETZT,
  });
}

describe("Wave-25Z ID 66 — Harte Sperren & HTML-Betreiberdaten", () => {
  it("hält sämtliche Live-Zahlungssperren unverändert auf false", () => {
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);
  });

  it("übergibt über htmlHerunterladen betreiberdaten an testrechnungHtmlErzeugen und ignoriert Arrays", async () => {
    let erfassterBlob = null;
    let angehaengterLink = null;
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    const origDocument = globalThis.document;
    const createSpy = vi.fn((blob) => {
      erfassterBlob = blob;
      return "blob:w25z-66";
    });
    const revokeSpy = vi.fn();
    const clickSpy = vi.fn();
    const removeSpy = vi.fn();
    URL.createObjectURL = createSpy;
    URL.revokeObjectURL = revokeSpy;
    globalThis.document = {
      createElement: () => ({
        href: "",
        download: "",
        click: clickSpy,
        remove: removeSpy,
      }),
      body: {
        appendChild: (el) => {
          angehaengterLink = el;
        },
      },
    };

    try {
      const rechnung = {
        rechnungsNummer: "RE-2026-66",
        mandantName: "Klinik Synth",
        istTestrechnung: false,
        anbieter: "rechnung",
        status: "offen",
        positionen: [{ text: "Basis", art: "grundtarif", betragEuro: 89 }],
      };

      htmlHerunterladen(rechnung, {
        firma: "CENTRIC Synth GmbH",
        ustId: "DE123456789",
        ustIdBestaetigt: true,
        ustIdHerkunft: "BZSt-Mitteilung 2026-01-01 (synthetischer Test)",
        bankname: "Musterbank",
        iban: SYNTH_IBAN_DE_KOMPAKT,
        bic: SYNTH_BIC_11,
        glaeubigerId: SYNTH_CREDITOR_DE,
      });

      expect(createSpy).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(removeSpy).toHaveBeenCalledTimes(1);
      expect(revokeSpy).toHaveBeenCalledWith("blob:w25z-66");
      expect(angehaengterLink.download).toBe("rechnung-RE-2026-66.html");
      const html = await erfassterBlob.text();
      expect(html).not.toContain("(Platzhalter)");
      expect(html).toContain("CENTRIC Synth GmbH");
      expect(html).toContain(SYNTH_IBAN_DE_KOMPAKT);
      expect(html).toContain(SYNTH_BIC_11);
      expect(html).toContain(SYNTH_CREDITOR_DE);
      expect(html).toContain("DE123456789");

      htmlHerunterladen(rechnung, ["ungueltig"]);
      const htmlOhneBetreiber = await erfassterBlob.text();
      expect(htmlOhneBetreiber).not.toContain("ungueltig");
      expect(htmlOhneBetreiber).toContain("(Platzhalter)");
    } finally {
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
      globalThis.document = origDocument;
    }
  });
});

describe("Wave-25Z ID 66 — Betreiberstammdaten IBAN/BIC/Gläubiger-ID", () => {
  it("erlaubt leere Bank-/SEPA-Felder bei offener Gründung", () => {
    const erg = betreiberstammdatenPruefen({
      firma: "CENTRIC Offen",
      iban: "",
      bic: "",
      glaeubigerId: "",
    });
    expect(erg.ok).toBe(true);
    if (erg.ok) {
      expect(erg.daten.iban).toBe("");
      expect(erg.daten.bic).toBe("");
      expect(erg.daten.glaeubigerId).toBe("");
    }
  });

  it("akzeptiert und normalisiert gültige IBAN, BIC (8/11) und Gläubiger-ID", () => {
    const erg1 = betreiberstammdatenPruefen({
      iban: ` ${SYNTH_IBAN_DE.toLowerCase()} `,
      bic: ` ${SYNTH_BIC_11.toLowerCase()} `,
      glaeubigerId: ` ${SYNTH_CREDITOR_DE.toLowerCase()} `,
    });
    expect(erg1.ok).toBe(true);
    if (erg1.ok) {
      expect(erg1.daten.iban).toBe(SYNTH_IBAN_DE_KOMPAKT);
      expect(erg1.daten.bic).toBe(SYNTH_BIC_11);
      expect(erg1.daten.glaeubigerId).toBe(SYNTH_CREDITOR_DE);
    }

    const erg2 = betreiberstammdatenPruefen({
      iban: SYNTH_IBAN_AT,
      bic: SYNTH_BIC_8,
    });
    expect(erg2.ok).toBe(true);
    if (erg2.ok) {
      expect(erg2.daten.iban).toBe(SYNTH_IBAN_AT);
      expect(erg2.daten.bic).toBe(SYNTH_BIC_8);
    }
  });

  it("weist ungültige IBAN (Format/MOD-97), BIC (ISO 9362) und Gläubiger-ID (MOD-97) fail-closed ab", () => {
    for (const badIban of ["Muster-IBAN", "DE00000000000000000000", "DE89370400440532013001", "DE893704004405320130"]) {
      expect(betreiberstammdatenPruefen({ iban: badIban }), badIban).toMatchObject({ ok: false, feld: "iban" });
    }
    for (const badBic of ["ABC", "COBADEFFXX", "COBADEFFXXXX", "1234DEFF", "COBAZZFFXXX"]) {
      expect(betreiberstammdatenPruefen({ bic: badBic }), badBic).toMatchObject({ ok: false, feld: "bic" });
    }
    for (const badGid of ["UNGUELTIG", "DE00ZZZ09999999999", "DE97ZZZ09999999999", "DE98ZZZ", `DE98ZZZ${"0".repeat(29)}`]) {
      expect(betreiberstammdatenPruefen({ glaeubigerId: badGid }), badGid).toMatchObject({ ok: false, feld: "glaeubigerId" });
    }
  });

  it("leert in betreiberstammdatenNormalisieren nur einzelne ungültige Legacy-Bankfelder ohne übrige Stammdaten zu verlieren", () => {
    const normIban = betreiberstammdatenNormalisieren({
      firma: "CENTRIC Altbestand",
      kleinunternehmer: true,
      steuersatz: 7,
      zahlungsziel: 21,
      kulanzTage: 10,
      iban: "Muster-IBAN",
      bic: SYNTH_BIC_11,
      glaeubigerId: SYNTH_CREDITOR_DE,
    });
    expect(normIban.iban).toBe("");
    expect(normIban.firma).toBe("CENTRIC Altbestand");
    expect(normIban.kleinunternehmer).toBe(true);
    expect(normIban.steuersatz).toBe(7);
    expect(normIban.zahlungsziel).toBe(21);
    expect(normIban.kulanzTage).toBe(10);
    expect(normIban.bic).toBe(SYNTH_BIC_11);
    expect(normIban.glaeubigerId).toBe(SYNTH_CREDITOR_DE);

    const normBic = betreiberstammdatenNormalisieren({
      firma: "CENTRIC Altbestand",
      iban: SYNTH_IBAN_DE,
      bic: "ALT-BIC",
      glaeubigerId: SYNTH_CREDITOR_DE,
    });
    expect(normBic.iban).toBe(SYNTH_IBAN_DE_KOMPAKT);
    expect(normBic.bic).toBe("");
    expect(normBic.glaeubigerId).toBe(SYNTH_CREDITOR_DE);

    const normGid = betreiberstammdatenNormalisieren({
      firma: "CENTRIC Altbestand",
      iban: SYNTH_IBAN_DE,
      bic: SYNTH_BIC_8,
      glaeubigerId: "ALT-GID",
    });
    expect(normGid.iban).toBe(SYNTH_IBAN_DE_KOMPAKT);
    expect(normGid.bic).toBe(SYNTH_BIC_8);
    expect(normGid.glaeubigerId).toBe("");
  });

  it("weist Nicht-ASCII-Unicode-Case-Folding vor .toUpperCase() ab und behält NBSP in ibanNormalisieren", () => {
    expect(bicNormalisieren("deutde\uFB00")).toBeNull();
    expect(bicNormalisieren("\u017FobaDEFF")).toBeNull();
    expect(glaeubigerIdNormalisieren("DE98Z\u00DF09999999999")).toBeNull();
    expect(ibanNormalisieren("DE89\u00A03704\u00A00044\u00A00532\u00A00130\u00A000")).toBe(SYNTH_IBAN_DE_KOMPAKT);
    expect(ibanNormalisieren("de89370400440532013000\u017F")).toBeNull();
  });
});

describe("Wave-25Z ID 66 — aliasFeldAufloesen Prototyp-Schutz", () => {
  it("ignoriert geerbte Prototyp-Eigenschaften und akzeptiert eigene Null-Prototyp-Felder", () => {
    const geerbt = Object.create({ mandatId: "PROTO-1", mandatReferenz: "PROTO-2" });
    expect(aliasFeldAufloesen(geerbt, "mandatId", "mandatReferenz", { max: 80 })).toEqual({
      ok: true,
      wert: null,
    });

    const nullProto = Object.create(null);
    nullProto.mandatId = "EIGEN-01";
    expect(aliasFeldAufloesen(nullProto, "mandatId", "mandatReferenz", { max: 80 })).toEqual({
      ok: true,
      wert: "EIGEN-01",
    });
  });
});

describe("Wave-25Z ID 66 — Mock-Adapter Alias-Abgleich & Mandat-Idempotenz", () => {
  it("akzeptiert mandatId und vorankuendigungId über den gesamten Lebenszyklus und dedupliziert über Aliasse", async () => {
    const mock = mockNeu();

    const m1 = await mock.mandatErstellen({
      mandantId: "m-w25z",
      mandatId: "CENTRIC-W25Z-01",
      idempotenzSchluessel: "idem-mandat-w25z-01",
      zeichnungsDatum: "2026-12-10",
      kontoinhaber: "Klinik W25Z GmbH",
      iban: SYNTH_IBAN_DE,
      bic: SYNTH_BIC_11,
      glaeubigerId: SYNTH_CREDITOR_DE,
    });
    expect(m1.ok).toBe(true);
    expect(m1.idempotent).toBe(false);
    expect(m1.mandat.mandatReferenz).toBe("CENTRIC-W25Z-01");

    // Gleicher idempotenzSchluessel über mandatReferenz statt mandatId -> idempotent: true
    const m2 = await mock.mandatErstellen({
      mandantId: "m-w25z",
      mandatReferenz: "CENTRIC-W25Z-01",
      idempotenzSchluessel: "idem-mandat-w25z-01",
      zeichnungsDatum: "2026-12-10",
      kontoinhaber: "Klinik W25Z GmbH",
      iban: SYNTH_IBAN_DE,
      bic: SYNTH_BIC_11,
      glaeubigerId: SYNTH_CREDITOR_DE,
    });
    expect(m2.ok).toBe(true);
    expect(m2.idempotent).toBe(true);
    expect(m2.mandat.mandatReferenz).toBe("CENTRIC-W25Z-01");

    // Gleicher idempotenzSchluessel mit abweichender IBAN oder BIC -> IDEMPOTENZ_KONFLIKT
    const mKonfIban = await mock.mandatErstellen({
      mandantId: "m-w25z",
      mandatReferenz: "CENTRIC-W25Z-01",
      idempotenzSchluessel: "idem-mandat-w25z-01",
      zeichnungsDatum: "2026-12-10",
      kontoinhaber: "Klinik W25Z GmbH",
      iban: SYNTH_IBAN_AT,
      bic: SYNTH_BIC_11,
      glaeubigerId: SYNTH_CREDITOR_DE,
    });
    expect(mKonfIban.code).toBe(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT);

    // Ungültiger idempotenzSchluessel -> EINGABE_UNGUELTIG
    const mBadKey = await mock.mandatErstellen({
      mandantId: "m-w25z",
      mandatReferenz: "CENTRIC-W25Z-02",
      idempotenzSchluessel: `idem-${SYNTH_IBAN_DE_KOMPAKT}`,
      zeichnungsDatum: "2026-12-10",
      kontoinhaber: "Klinik W25Z GmbH",
      iban: SYNTH_IBAN_DE,
    });
    expect(mBadKey.code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);

    // Aktivieren, Prüfen, Vorankündigung und Einzug mit mandatId / vorankuendigungId
    expect((await mock.mandatAktivieren({
      mandatId: "CENTRIC-W25Z-01",
      mandantId: "m-w25z",
      pruefungBestaetigt: true,
      aktivierungsDatum: "2026-12-11",
    })).ok).toBe(true);

    expect((await mock.mandatPruefen({
      mandatId: "CENTRIC-W25Z-01",
      mandantId: "m-w25z",
      stichtag: "2026-12-12",
    })).gueltig).toBe(true);

    const va1 = await mock.vorabankuenigungErstellen({
      vorankuendigungId: "VA-W25Z-01",
      mandatId: "CENTRIC-W25Z-01",
      mandantId: "m-w25z",
      rechnungsNummer: "RE-W25Z-01",
      betragCent: 8900,
      versandDatum: "2026-12-12",
      faelligkeitsDatum: "2026-12-26",
    });
    expect(va1.ok).toBe(true);
    expect(va1.vorabankuenigung.vorabankuenigungId).toBe("VA-W25Z-01");

    const e1 = await mock.einzugAnstossen({
      idempotenzSchluessel: "idem-einzug-w25z-01",
      mandantId: "m-w25z",
      mandatId: "CENTRIC-W25Z-01",
      vorankuendigungId: "VA-W25Z-01",
      rechnungsNummer: "RE-W25Z-01",
      endeZuEndeId: "E2E-W25Z-01",
      betragCent: 8900,
      einreichungsDatum: "2026-12-15",
      faelligkeitsDatum: "2026-12-26",
    });
    expect(e1.ok).toBe(true);
    expect(e1.idempotent).toBe(false);

    // Identischer Retry mit alten Aliasnamen -> idempotent: true
    const e2 = await mock.einzugAnstossen({
      idempotenzSchluessel: "idem-einzug-w25z-01",
      mandantId: "m-w25z",
      mandatReferenz: "CENTRIC-W25Z-01",
      vorabankuenigungId: "VA-W25Z-01",
      rechnungsNummer: "RE-W25Z-01",
      endeZuEndeId: "E2E-W25Z-01",
      betragCent: 8900,
      einreichungsDatum: "2026-12-15",
      faelligkeitsDatum: "2026-12-26",
    });
    expect(e2.ok).toBe(true);
    expect(e2.idempotent).toBe(true);
    expect(e2.einzug.einzugId).toBe(e1.einzug.einzugId);

    // Widersprüchliche Aliasse -> EINGABE_UNGUELTIG
    expect((await mock.mandatWiderrufen({
      mandatId: "CENTRIC-W25Z-01",
      mandatReferenz: "ANDERES",
      mandantId: "m-w25z",
    })).code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);

    expect((await mock.vorabankuenigungErstellen({
      vorankuendigungId: "VA-A",
      vorabankuenigungId: "VA-B",
      mandatId: "CENTRIC-W25Z-01",
      mandantId: "m-w25z",
      rechnungsNummer: "RE-W25Z-02",
      betragCent: 8900,
      versandDatum: "2026-12-12",
      faelligkeitsDatum: "2026-12-26",
    })).code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);

    expect((await mock.mandatWiderrufen({
      mandatId: "CENTRIC-W25Z-01",
      mandantId: "m-w25z",
      widerrufsDatum: "2026-12-26",
    })).ok).toBe(true);
  });
});

describe("Wave-25Z ID 66 — HTTP-Transport Alias-Abgleich", () => {
  it("akzeptiert mandatReferenz und vorabankuenigungId im HTTP-Adapter und lehnt Konflikte vor fetch ab", async () => {
    const anfragen = [];
    const adapter = erzeugePspHttpAdapter({
      anbieterId: "psp-w25z-66",
      basisUrl: "https://psp.example/v1",
      apiSchluessel: SYNTH_PSP_KEY,
      testModusNurPruefung: true,
      fetchFn: async (url, init) => {
        anfragen.push({
          url: String(url),
          method: init.method,
          body: init.body ? JSON.parse(init.body) : null,
        });
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });

    // Konflikte müssen vor fetch abgewiesen werden
    expect((await adapter.mandatPruefen({ mandatId: "m-1", mandatReferenz: "m-2" })).code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);
    expect((await adapter.einzugAnstossen({
      mandatId: "m-1",
      vorankuendigungId: "va-1",
      vorabankuenigungId: "va-2",
      betragCent: 500,
    })).code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);
    expect(anfragen).toHaveLength(0);

    // mandatReferenz & vorabankuenigungId werden korrekt weitergeleitet
    expect((await adapter.mandatAktivieren({ mandantId: "m-1", mandatReferenz: "REF-HTTP-01" })).ok).toBe(true);
    expect((await adapter.mandatWiderrufen({ mandantId: "m-1", mandatReferenz: "REF-HTTP-01" })).ok).toBe(true);
    expect((await adapter.mandatPruefen({ mandatReferenz: "REF-HTTP-01" })).ok).toBe(true);
    expect((await adapter.vorabankuenigungErstellen({
      mandantId: "m-1",
      mandatReferenz: "REF-HTTP-01",
      vorabankuenigungId: "VA-HTTP-01",
      betragCent: 4900,
      einzugsdatum: "2027-01-15",
    })).ok).toBe(true);
    expect((await adapter.einzugAnstossen({
      mandantId: "m-1",
      mandatReferenz: "REF-HTTP-01",
      vorabankuenigungId: "VA-HTTP-01",
      betragCent: 4900,
    })).ok).toBe(true);

    expect(anfragen[0].url).toContain("/mandate/REF-HTTP-01/aktivieren");
    expect(anfragen[1].url).toContain("/mandate/REF-HTTP-01/widerrufen");
    expect(anfragen[2].url).toContain("/mandate/REF-HTTP-01");
    expect(anfragen[3].body.vorankuendigungId).toBe("VA-HTTP-01");
    expect(anfragen[4].body.mandatId).toBe("REF-HTTP-01");
    expect(anfragen[4].body.vorankuendigungId).toBe("VA-HTTP-01");
  });

  it("weist Pfadtrenner und Klartext-IBANs in Mandatskennungen über alle HTTP-Methoden vor fetch ab", async () => {
    const anfragen = [];
    const adapter = erzeugePspHttpAdapter({
      anbieterId: "psp-w25z-66-guard",
      basisUrl: "https://psp.example/v1",
      apiSchluessel: SYNTH_PSP_KEY,
      testModusNurPruefung: true,
      fetchFn: async (url) => {
        anfragen.push(String(url));
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });

    expect((await adapter.mandatErstellen({
      mandantId: "m-1",
      iban: SYNTH_IBAN_DE_KOMPAKT,
      mandatId: "M/01",
    })).code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);

    expect((await adapter.mandatErstellen({
      mandantId: "m-1",
      iban: SYNTH_IBAN_DE_KOMPAKT,
      mandatId: SYNTH_IBAN_DE_KOMPAKT,
    })).code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);

    expect((await adapter.mandatAktivieren({ mandantId: "m-1", mandatId: SYNTH_IBAN_DE_KOMPAKT })).code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);
    expect((await adapter.mandatWiderrufen({ mandantId: "m-1", mandatId: SYNTH_IBAN_DE_KOMPAKT })).code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);
    expect((await adapter.mandatPruefen({ mandatId: SYNTH_IBAN_DE_KOMPAKT })).code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);
    expect((await adapter.vorabankuenigungErstellen({
      mandantId: "m-1",
      mandatId: SYNTH_IBAN_DE_KOMPAKT,
      betragCent: 4900,
      einzugsdatum: "2027-01-15",
    })).code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);
    expect((await adapter.einzugAnstossen({
      mandantId: "m-1",
      mandatId: SYNTH_IBAN_DE_KOMPAKT,
      betragCent: 4900,
    })).code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);

    const geerbt = Object.create({ mandatId: "PROTO-HTTP-01" });
    expect((await adapter.mandatPruefen(geerbt)).code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);

    expect(anfragen).toHaveLength(0);
  });
});
