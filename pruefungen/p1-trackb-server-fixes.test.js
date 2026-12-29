/* ==========================================================================
   P1 Track B Server Fixes — Regressionstests für Bug #1, Bug #2 und Bug #4

   Prüft:
     (a) Bug #1: Automatischer `modus: "test"`-Rechnungslauf OHNE `rechnungVorlage`
         leitet Pflichtfelder (`art`, `ausstellungsDatum`, `ustSatz`/`kleinunternehmer`,
         `positionen`/`preisEingabe` aus Vertrag/Preiskatalog, Käufer-/SEPA-Felder)
         ab, respektiert `vorlage`-Überschreibungen und weist Verträge ohne
         gültige Preis-/Positionsdaten fail-closed ab (keine erfundenen Preise).
     (b) Bug #2: `betreiber.iban`/`bic`/`bankname`/`glaeubigerId` werden streng
         validiert, in Rechnung + PDF + XRechnung (`<cac:PayeeFinancialAccount>`)
         übernommen; ungültige Formate/MOD-97 werden fail-closed (422) abgewiesen.
     (c) Harte Live-Sperre: `modus: "produktiv"` bleibt auf Rechnungslauf und
         Einzelrechnung strikt `403 LIVE_GESPERRT` ohne `RE`-Zählerverbrauch.
     (d) Bug #4: Rückwärtskompatibler kumulativer `erstellt`-Zähler + neuer
         `bereitsErledigt`-Zähler bei idempotentem Wiederholungs-/Fortsetzungslauf.
   ========================================================================== */

import { describe, it, expect, beforeEach } from "vitest";
import { abrechnungBehandeln } from "../server/funktionen/abrechnung.mjs";
import {
  rechnungErstellen,
  rechnungLesen,
  rechnungSiegelPruefen,
  zaehlerStandLesen,
} from "../server/lib/abrechnung/rechnung-erstellung.mjs";
import { berechnungErstellen } from "../server/lib/abrechnung/preis-rabatt-berechnung.mjs";
import { rechnungslaufAusfuehren } from "../server/lib/abrechnung/rechnungslauf-planer.mjs";
import { AKTUELLE_PREISVERSION } from "../server/lib/preise.mjs";

const FESTER_ZEITPUNKT = "2026-12-28T09:00:00.000Z";
const SYNTH_IBAN = "DE89370400440532013000";
const SYNTH_IBAN_LEERZEICHEN = "DE89 3704 0044 0532 0130 00";
const SYNTH_BIC = "COBADEFFXXX";
const SYNTH_GID = "DE98ZZZ09999999999";

const NACHWEIS_OK = Object.freeze({
  art: "angebot_bestaetigung",
  referenz: "ANG-P1-TB-2026-001",
  bestaetigtAm: "2026-11-25",
  bestaetigtDurch: "betreiber:ops",
});

function erstelleStore(initial = {}) {
  const map = new Map(Object.entries(initial).map(([k, v]) => [k, structuredClone(v)]));
  return {
    map,
    async get(key, opt) {
      if (!map.has(key)) return null;
      const val = map.get(key);
      if (opt && opt.type === "json") return structuredClone(val);
      return typeof val === "string" ? val : structuredClone(val);
    },
    async setJSON(key, val) {
      map.set(key, structuredClone(val));
    },
    async setJSONWennNeu(key, val) {
      if (map.has(key)) return false;
      map.set(key, structuredClone(val));
      return true;
    },
    async delete(key) {
      map.delete(key);
    },
    async list({ prefix = "" } = {}) {
      const blobs = [];
      for (const k of map.keys()) {
        if (k.startsWith(prefix)) blobs.push({ key: k });
      }
      return { blobs };
    },
  };
}

function baueReq(pfad, { methode = "GET", body = undefined } = {}) {
  const headers = {
    origin: "https://app.example.test",
    host: "app.example.test",
  };
  const init = { method: methode, headers };
  if (body !== undefined) {
    headers["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  return new Request(`https://app.example.test${pfad}`, init);
}

describe("P1 Track B Server Fixes (Bug #1, Bug #2, Bug #4)", () => {
  let store;

  beforeEach(() => {
    store = erstelleStore();
  });

  function basisDeps() {
    return {
      store,
      jetztIso: FESTER_ZEITPUNKT,
      sitzungLesenFn: async () => ({
        sitzung: {
          rolle: "betreiber",
          konto: "k-p1-betreiber",
          akteur: "betreiber:p1-test",
          zweifaktor: true,
        },
      }),
      sitzungBeendenFn: async () => {},
      merkmalAusFn: () => "merkmal-p1",
      betreiberPflichtFn: () => true,
      faktorPruefFn: async () => ({ aktiv: true }),
      herkunftFn: () => true,
      bremseFn: async () => ({ frei: true, wartet: 0 }),
      protokollFn: async () => {},
    };
  }

  async function kundeUndVertragAnlegen({
    kundeId = "kd-p1-auto",
    mandantId = "m-p1-auto",
    vertragsId = "vt-p1-auto",
    raum = "raum-p1",
    tarifId = "pro",
    standorte = 1,
    planer = 2,
    positionen = undefined,
    rabattProzent = 0,
    zahlungsart = "sepa_lastschrift",
    mandatReferenz = "MDT-P1-AUTO-001",
    gueltigAb = "2026-12-01",
  } = {}) {
    const kRes = await abrechnungBehandeln(baueReq("/api/abrechnung/kunden", {
      methode: "POST",
      body: {
        kunde: {
          kundeId,
          mandantId,
          unternehmensname: "Pflegezentrum Nord GmbH",
          rechnungsAnschrift: { strasse: "Hafenweg 10", plz: "20457", ort: "Hamburg", land: "DE" },
          rechnungsempfaenger: "billing@example.invalid",
          zahlungsart,
          ...(mandatReferenz ? { mandatReferenz } : {}),
        },
      },
    }), basisDeps());
    expect(kRes.status).toBe(201);

    const vRes = await abrechnungBehandeln(baueReq("/api/abrechnung/vertraege", {
      methode: "POST",
      body: {
        vertrag: {
          raum,
          mandantId,
          kundenId: kundeId,
          vertragsId,
          gueltigAb,
          tarifId,
          preisversion: AKTUELLE_PREISVERSION,
          standorte,
          planer,
          rabattProzent,
          ...(positionen ? { positionen } : {}),
          startStatus: "aktiv",
          vertraglicheGrundlage: NACHWEIS_OK,
        },
      },
    }), basisDeps());
    expect(vRes.status).toBe(201);
  }

  it("(a1) Bug #1: automatischer modus:'test'-Rechnungslauf OHNE rechnungVorlage erzeugt versiegelte TEST-Rechnung + PDF + XRechnung inkl. SEPA & Katalogpreis", async () => {
    await kundeUndVertragAnlegen();

    const rLauf = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: {
        modus: "test",
        monat: "2026-12",
        abrechnungstag: 1,
      },
    }), basisDeps());
    expect(rLauf.status).toBe(200);
    const jLauf = await rLauf.json();
    expect(jLauf.ok).toBe(true);
    expect(jLauf.daten.ok).toBe(true);
    expect(jLauf.daten.erstellt).toBe(1);
    expect(jLauf.daten.bereitsErledigt).toBe(0);
    expect(jLauf.daten.fehler).toBe(0);

    const eintrag = jLauf.daten.monate[0].eintraege[0];
    expect(eintrag.status).toBe("erstellt");
    expect(eintrag.rechnungsNr).toMatch(/^TEST-2026-\d{6}$/);
    expect(eintrag.dokumente?.archId).toBeTruthy();

    // Versiegelte Rechnung prüfen
    const gelesen = await rechnungLesen(store, eintrag.rechnungsNr);
    expect(gelesen.ok).toBe(true);
    expect(rechnungSiegelPruefen(gelesen.rechnung).gueltig).toBe(true);

    // Exakter Abgleich mit autoritativem Preiskatalog (keine erfundenen Preise)
    const erwartetSnap = berechnungErstellen({
      abrechnungsMonat: "2026-12",
      preisversion: AKTUELLE_PREISVERSION,
      tarif: "pro",
      standorte: 1,
      planer: 2,
      zahlweise: "monat",
    });
    expect(gelesen.rechnung.nettoCent).toBe(erwartetSnap.nettoCent);
    expect(gelesen.rechnung.ustSatz).toBe(19);
    expect(gelesen.rechnung.abrechnungsArt).toBe("monatlich");
    expect(gelesen.rechnung.datum).toBe("2026-12-28");
    expect(gelesen.rechnung.mandant).toBe("Pflegezentrum Nord GmbH");
    expect(gelesen.rechnung.mandatsRef).toBe("MDT-P1-AUTO-001");
    expect(gelesen.rechnung.sepaEinzug).toBe(true);
    expect(gelesen.rechnung.empfaengerEmail).toBe("billing@example.invalid");

    // Archivierte PDF + XRechnung abrufen & prüfen
    const rPdf = await abrechnungBehandeln(
      baueReq(`/api/abrechnung/dokumente?archId=${encodeURIComponent(eintrag.dokumente.archId)}&mandantId=m-p1-auto&format=pdf`),
      basisDeps(),
    );
    expect(rPdf.status).toBe(200);
    const jPdf = await rPdf.json();
    const pdfText = Buffer.from(jPdf.daten.inhaltBase64, "base64").toString("latin1");
    expect(pdfText.startsWith("%PDF-")).toBe(true);
    expect(pdfText).toContain(eintrag.rechnungsNr);
    expect(pdfText).toContain("MDT-P1-AUTO-001");

    const rXml = await abrechnungBehandeln(
      baueReq(`/api/abrechnung/dokumente?archId=${encodeURIComponent(eintrag.dokumente.archId)}&mandantId=m-p1-auto&format=xrechnung`),
      basisDeps(),
    );
    expect(rXml.status).toBe(200);
    const jXml = await rXml.json();
    const xml = Buffer.from(jXml.daten.inhaltBase64, "base64").toString("utf8");
    expect(xml).toContain(`<cbc:ID>${eintrag.rechnungsNr}</cbc:ID>`);
    expect(xml).toContain("<cbc:PaymentMeansCode>59</cbc:PaymentMeansCode>");
    expect(xml).toContain("<cac:PaymentMandate>");
    expect(xml).toContain("<cbc:ID>MDT-P1-AUTO-001</cbc:ID>");
  });

  it("(a2) Bug #1: nutzt Vertragspositionen (inkl. einmaliger Einrichtung nur im Startmonat), übernimmt Betreiberstammdaten & lässt explizite vorlage gewinnen", async () => {
    await store.setJSON("zahlung:zustand", {
      version: 1,
      rechnungen: [],
      audit: [],
      betreiberdaten: {
        firma: "CENTRIC Testbetrieb GmbH",
        anschrift: "Musterstraße 7, 10115 Berlin",
        steuernummer: "30/123/45678",
        kleinunternehmer: true,
        steuersatz: 19,
        zahlungsziel: 21,
        bankname: "Synthetikbank",
        iban: SYNTH_IBAN,
        bic: SYNTH_BIC,
        glaeubigerId: SYNTH_GID,
        email: "ops@example.invalid",
        telefon: "+49 30 123456",
      },
    });

    await kundeUndVertragAnlegen({
      kundeId: "kd-p1-pos",
      mandantId: "m-p1-pos",
      vertragsId: "vt-p1-pos",
      gueltigAb: "2026-12-01",
      positionen: [
        {
          id: "pos-grund",
          art: "grundtarif",
          bezeichnung: "CENTRIC Pro Monatslizenz",
          menge: 1,
          einzelpreisCent: 14900,
          intervall: "monatlich",
        },
        {
          id: "pos-einr",
          art: "einrichtungsgebuehr",
          bezeichnung: "Einmalige Einrichtung",
          menge: 1,
          einzelpreisCent: 29900,
          intervall: "einmalig",
        },
      ],
    });

    // Startmonat 2026-12 ohne rechnungVorlage: beide Positionen, Kleinunternehmer -> 0 % USt + gespeicherte Bankdaten
    const rDez = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: { modus: "test", monat: "2026-12", abrechnungstag: 1 },
    }), basisDeps());
    expect(rDez.status).toBe(200);
    const jDez = await rDez.json();
    const nrDez = jDez.daten.monate[0].eintraege[0].rechnungsNr;
    const rechDez = (await rechnungLesen(store, nrDez)).rechnung;
    expect(rechDez.nettoCent).toBe(44800);
    expect(rechDez.ustSatz).toBe(0);
    expect(rechDez.steuerCent).toBe(0);
    expect(rechDez.betreiber.kleinunternehmer).toBe(true);
    expect(rechDez.betreiber.iban).toBe(SYNTH_IBAN);
    expect(rechDez.betreiber.bic).toBe(SYNTH_BIC);
    expect(rechDez.betreiber.bankname).toBe("Synthetikbank");
    expect(rechDez.betreiber.glaeubigerId).toBe(SYNTH_GID);

    // Folgemonat 2027-01 ohne rechnungVorlage: nur monatliche Position, keine doppelte Einrichtung
    const rJan = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: { modus: "test", monat: "2027-01", abrechnungstag: 1 },
    }), basisDeps());
    expect(rJan.status).toBe(200);
    const jJan = await rJan.json();
    const nrJan = jJan.daten.monate[0].eintraege[0].rechnungsNr;
    const rechJan = (await rechnungLesen(store, nrJan)).rechnung;
    expect(rechJan.nettoCent).toBe(14900);
    expect(rechJan.positionen).toHaveLength(1);

    // Explizite rechnungVorlage überschreibt abgeleitete Standardwerte (z. B. ustSatz, ausstellungsDatum, positionen, betreiber)
    const rOvr = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: {
        modus: "test",
        monat: "2027-02",
        abrechnungstag: 1,
        rechnungVorlage: {
          art: "einmalig",
          ausstellungsDatum: "2027-02-05",
          ustSatz: 7,
          betreiber: { kleinunternehmer: false, firma: "Override GmbH" },
          positionen: [{ text: "Sonderleistung", mengeZahl: 1, einzelCent: 5000 }],
        },
      },
    }), basisDeps());
    expect(rOvr.status).toBe(200);
    const jOvr = await rOvr.json();
    const nrOvr = jOvr.daten.monate[0].eintraege[0].rechnungsNr;
    const rechOvr = (await rechnungLesen(store, nrOvr)).rechnung;
    expect(rechOvr.abrechnungsArt).toBe("einmalig");
    expect(rechOvr.datum).toBe("2027-02-05");
    expect(rechOvr.ustSatz).toBe(7);
    expect(rechOvr.nettoCent).toBe(5000);
    expect(rechOvr.betreiber.firma).toBe("Override GmbH");
    expect(rechOvr.betreiber.kleinunternehmer).toBe(false);
    expect(rechOvr.betreiber.iban).toBe(SYNTH_IBAN);
  });

  it("(a3) Bug #1: Verträge ohne gültige abrechenbare Preis-/Positionsdaten schlagen fail-closed fehl (keine erfundenen Preise)", async () => {
    // 1. Sondertarif "individual" (abPreis/aufAnfrage) ohne Positionen -> VERTRAG_PREISDATEN_FEHLEN
    await kundeUndVertragAnlegen({
      kundeId: "kd-p1-indiv",
      mandantId: "m-p1-indiv",
      vertragsId: "vt-p1-indiv",
      tarifId: "individual",
      positionen: [],
    });

    // 2. Vertrag mit Einzelpositionen + Rabatt -> VERTRAG_RABATT_POSITIONEN_MANUELL (kein stilles Weglassen von Rabatten)
    await kundeUndVertragAnlegen({
      kundeId: "kd-p1-posrab",
      mandantId: "m-p1-posrab",
      vertragsId: "vt-p1-posrab",
      rabattProzent: 10,
      positionen: [
        {
          id: "pos-rab-1",
          art: "grundtarif",
          bezeichnung: "Rabattierte Sonderposition",
          menge: 1,
          einzelpreisCent: 10000,
          intervall: "monatlich",
        },
      ],
    });

    // 3. Flacher Excel-Import-Vertrag ohne preisversion & ohne positionen -> VERTRAG_PREISDATEN_FEHLEN
    const altVertraege = await store.get("abrechnung:vertraege:zustand", { type: "json" });
    await store.setJSON("abrechnung:vertraege:zustand", [
      ...(Array.isArray(altVertraege) ? altVertraege : []),
      {
        vertragId: "vt-p1-excel-stub",
        vertragsId: "vt-p1-excel-stub",
        mandantId: "m-p1-excel-stub",
        tarif: "Pro",
        status: "aktiv",
        raum: "raum-p1",
        importQuelle: "excel-v4",
      },
    ]);

    const rLauf = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: { modus: "test", monat: "2026-12", abrechnungstag: 1 },
    }), basisDeps());
    expect(rLauf.status).toBe(200);
    const jLauf = await rLauf.json();
    expect(jLauf.daten.erstellt).toBe(0);
    expect(jLauf.daten.fehler).toBe(3);
    const codesNachMandant = Object.fromEntries(
      jLauf.daten.monate[0].eintraege.map((e) => [e.mandantId, e.fehlerCode]),
    );
    expect(codesNachMandant).toEqual({
      "m-p1-indiv": "VERTRAG_PREISDATEN_FEHLEN",
      "m-p1-posrab": "VERTRAG_RABATT_POSITIONEN_MANUELL",
      "m-p1-excel-stub": "VERTRAG_PREISDATEN_FEHLEN",
    });
    const zaehler = await zaehlerStandLesen(store, { modus: "test", jahr: 2026 });
    expect(zaehler.lfd).toBe(0);
  });

  it("(b) Bug #2: betreiber.iban/bic/bankname/glaeubigerId erscheinen in XRechnung (<cac:PayeeFinancialAccount>) & PDF; ungültige Bankdaten werden fail-closed abgewiesen", async () => {
    const rOk = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen", {
      methode: "POST",
      body: {
        modus: "test",
        art: "monatlich",
        mandantId: "m-p1-bank",
        vertragId: "vt-p1-bank",
        mandantName: "Klinik Bankcheck GmbH",
        mandantAnschrift: "Bankweg 3, 10115 Berlin",
        strasse: "Bankweg 3",
        plz: "10115",
        ort: "Berlin",
        land: "DE",
        empfaengerEmail: "kunde@example.invalid",
        abrechnungsMonat: "2026-12",
        ausstellungsDatum: "2026-12-28",
        zahlungszielTage: 14,
        ustSatz: 19,
        betreiber: {
          firma: "CENTRIC Bankcheck GmbH",
          anschrift: "Ringstr. 1, 10115 Berlin",
          strasse: "Ringstr. 1",
          plz: "10115",
          ort: "Berlin",
          land: "DE",
          email: "betreiber@example.invalid",
          telefon: "+49 30 987654",
          ustId: "DE123456789",
          iban: SYNTH_IBAN_LEERZEICHEN,
          bic: SYNTH_BIC.toLowerCase(),
          bankname: "Synthetikbank AG",
          glaeubigerId: SYNTH_GID,
        },
        positionen: [{ text: "CENTRIC Pro", mengeZahl: 1, einzelCent: 14900 }],
      },
    }), basisDeps());
    expect(rOk.status).toBe(201);
    const jOk = await rOk.json();
    // API-JSON-Antwort gibt niemals Klartext-IBAN aus (Audit-/Datenschutz-Maskierung)
    expect(jOk.daten.rechnung.betreiber.iban).not.toContain(SYNTH_IBAN);
    expect(jOk.daten.rechnung.betreiber.bankname).toBe("Synthetikbank AG");
    expect(jOk.daten.rechnung.betreiber.glaeubigerId).toBe(SYNTH_GID);

    // Gespeicherte versiegelte Rechnung trägt die normalisierten Bankfelder inkl. gültigem SHA-256-Siegel
    const gelesen = await rechnungLesen(store, jOk.daten.rechnung.nummer);
    expect(gelesen.ok).toBe(true);
    expect(gelesen.rechnung.betreiber.iban).toBe(SYNTH_IBAN);
    expect(gelesen.rechnung.betreiber.bic).toBe(SYNTH_BIC);
    expect(gelesen.rechnung.betreiber.bankname).toBe("Synthetikbank AG");
    expect(gelesen.rechnung.betreiber.glaeubigerId).toBe(SYNTH_GID);
    expect(rechnungSiegelPruefen(gelesen.rechnung).gueltig).toBe(true);

    const archId = jOk.daten.dokumente.archId;
    const rXml = await abrechnungBehandeln(
      baueReq(`/api/abrechnung/dokumente?archId=${encodeURIComponent(archId)}&mandantId=m-p1-bank&format=xrechnung`),
      basisDeps(),
    );
    expect(rXml.status).toBe(200);
    const jXml = await rXml.json();
    const xml = Buffer.from(jXml.daten.inhaltBase64, "base64").toString("utf8");
    expect(xml).toContain("<cac:PayeeFinancialAccount>");
    expect(xml).toContain(`<cbc:ID>${SYNTH_IBAN}</cbc:ID>`);
    expect(xml).toContain(`<cac:FinancialInstitutionBranch><cbc:ID>${SYNTH_BIC}</cbc:ID></cac:FinancialInstitutionBranch>`);

    const rPdf = await abrechnungBehandeln(
      baueReq(`/api/abrechnung/dokumente?archId=${encodeURIComponent(archId)}&mandantId=m-p1-bank&format=pdf`),
      basisDeps(),
    );
    expect(rPdf.status).toBe(200);
    const jPdf = await rPdf.json();
    const pdfText = Buffer.from(jPdf.daten.inhaltBase64, "base64").toString("latin1");
    expect(pdfText).toContain("Bank: Synthetikbank AG");
    expect(pdfText).toContain(`IBAN: ${SYNTH_IBAN}`);
    expect(pdfText).toContain(`BIC: ${SYNTH_BIC}`);
    expect(pdfText).toContain(`ID: ${SYNTH_GID}`);

    // Ungültige IBAN / BIC / Gläubiger-ID / Bankname werden strikt fail-closed abgewiesen (422 EINGABE_UNGUELTIG)
    const ungFaelle = [
      { iban: "DE00370400440532013000" }, // falsche MOD-97-Prüfziffer
      { iban: "KEINE-IBAN" },
      { iban: 12345 },
      { bic: "1234" },
      { glaeubigerId: "DE00ZZZ09999999999" }, // falsche MOD-97-Prüfziffer
      { bankname: "Bank\nInjected" },
    ];
    for (const [idx, badBetreiber] of ungFaelle.entries()) {
      const erg = await rechnungErstellen(store, {
        modus: "test",
        art: "monatlich",
        mandantId: `m-bad-${idx}`,
        vertragId: `vt-bad-${idx}`,
        abrechnungsMonat: "2026-12",
        ausstellungsDatum: "2026-12-28",
        ustSatz: 19,
        betreiber: { firma: "Test GmbH", ...badBetreiber },
        positionen: [{ text: "Test", mengeZahl: 1, einzelCent: 1000 }],
      });
      expect(erg.ok).toBe(false);
      expect(erg.code).toBe("EINGABE_UNGUELTIG");
    }

    const rApiBadIban = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen", {
      methode: "POST",
      body: {
        modus: "test",
        art: "monatlich",
        mandantId: "m-api-bad-iban",
        vertragId: "vt-api-bad-iban",
        abrechnungsMonat: "2026-12",
        ausstellungsDatum: "2026-12-28",
        ustSatz: 19,
        betreiber: { firma: "Test GmbH", iban: "DE00370400440532013000" },
        positionen: [{ text: "Test", mengeZahl: 1, einzelCent: 1000 }],
      },
    }), basisDeps());
    expect(rApiBadIban.status).toBe(422);
    expect((await rApiBadIban.json()).code).toBe("EINGABE_UNGUELTIG");
  });

  it("(c) modus:'produktiv' bleibt auf Rechnungslauf & Einzelrechnung strikt 403 LIVE_GESPERRT (RE-Zähler unberührt)", async () => {
    await kundeUndVertragAnlegen();

    const rLaufProd = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: { modus: "produktiv", monat: "2026-12", abrechnungstag: 1 },
    }), basisDeps());
    expect(rLaufProd.status).toBe(403);
    expect((await rLaufProd.json()).code).toBe("LIVE_GESPERRT");

    const rRechProd = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen", {
      methode: "POST",
      body: { modus: "produktiv" },
    }), basisDeps());
    expect(rRechProd.status).toBe(403);
    expect((await rRechProd.json()).code).toBe("LIVE_GESPERRT");

    const reZaehler = await zaehlerStandLesen(store, { modus: "produktiv", jahr: 2026 });
    expect(reZaehler.lfd).toBe(0);
  });

  it("(d) Bug #4: bewahrt kumulativen erstellt-Zähler rückwärtskompatibel und weist bereitsErledigt separat aus", async () => {
    const kunden = [
      { raum: "raum-p1", mandantId: "m-p1-1" },
      { raum: "raum-p1", mandantId: "m-p1-2" },
    ];
    let aufrufe = 0;
    const fn = async (k, ctx) => {
      aufrufe += 1;
      return { ok: true, rechnungsNr: `TEST-${ctx.monat}-${k.mandantId}` };
    };

    // 1. Erstlauf: 2 neu erstellt, 0 bereitsErledigt
    const lauf1 = await rechnungslaufAusfuehren(store, {
      modus: "test",
      monat: "2026-12",
      jetzt: FESTER_ZEITPUNKT,
      kunden,
      rechnungErstellenFn: fn,
    });
    expect(lauf1).toMatchObject({
      ok: true,
      erstellt: 2,
      uebersprungen: 0,
      bereitsErledigt: 0,
      fehler: 0,
    });
    expect(lauf1.monate[0]).toMatchObject({ erstellt: 2, uebersprungen: 0, bereitsErledigt: 0, fehler: 0 });
    expect(aufrufe).toBe(2);

    // 2. Idempotenter Wiederholungslauf: erstellt bleibt kumulativ 2, bereitsErledigt ist 2, kein erneuter Aufruf
    const lauf2 = await rechnungslaufAusfuehren(store, {
      modus: "test",
      monat: "2026-12",
      jetzt: "2026-12-28T10:00:00.000Z",
      kunden,
      rechnungErstellenFn: fn,
    });
    expect(lauf2).toMatchObject({
      ok: true,
      erstellt: 2,
      uebersprungen: 0,
      bereitsErledigt: 2,
      fehler: 0,
    });
    expect(lauf2.monate[0]).toMatchObject({ erstellt: 2, uebersprungen: 0, bereitsErledigt: 2, fehler: 0 });
    expect(lauf2.monate[0].eintraege.every((e) => e.uebersprungenBereitsErledigt === true)).toBe(true);
    expect(aufrufe).toBe(2);

    // 3. Teilweise Fortsetzung mit drittem Kunden: erstellt=3, bereitsErledigt=2, genau 1 neuer Aufruf
    const lauf3 = await rechnungslaufAusfuehren(store, {
      modus: "test",
      monat: "2026-12",
      jetzt: "2026-12-28T11:00:00.000Z",
      kunden: [...kunden, { raum: "raum-p1", mandantId: "m-p1-3" }],
      rechnungErstellenFn: fn,
    });
    expect(lauf3).toMatchObject({
      ok: true,
      erstellt: 3,
      uebersprungen: 0,
      bereitsErledigt: 2,
      fehler: 0,
    });
    expect(aufrufe).toBe(3);
  });
});
