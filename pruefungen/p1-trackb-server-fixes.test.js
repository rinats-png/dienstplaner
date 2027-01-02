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
    raum = "standard",
    tarifId = "pro",
    standorte = 1,
    planer = 2,
    positionen = undefined,
    rabattProzent = 0,
    zahlungsart = "sepa_lastschrift",
    mandatReferenz = "MDT-P1-AUTO-001",
    gueltigAb = "2026-12-01",
    gueltigBis = undefined,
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
          ...(gueltigBis ? { gueltigBis } : {}),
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
    expect(jLauf.daten.erstellt).toBe(1);
    expect(jLauf.daten.fehler).toBe(2);
    const nachMandant = Object.fromEntries(
      jLauf.daten.monate[0].eintraege.map((e) => [e.mandantId, e]),
    );
    expect(nachMandant["m-p1-indiv"].fehlerCode).toBe("VERTRAG_PREISDATEN_FEHLEN");
    expect(nachMandant["m-p1-excel-stub"].fehlerCode).toBe("VERTRAG_PREISDATEN_FEHLEN");
    expect(nachMandant["m-p1-posrab"].status).toBe("erstellt");
    const rechPosRab = (await rechnungLesen(store, nachMandant["m-p1-posrab"].rechnungsNr)).rechnung;
    expect(rechPosRab.nettoCent).toBe(9000);
    const zaehler = await zaehlerStandLesen(store, { modus: "test", jahr: 2026 });
    expect(zaehler.lfd).toBe(1);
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

  it("(e1) P1-1: kundenId-Mismatch bindet keinen anderen Kunden & raum-Vertrag bindet keinen standard::-Kunden", async () => {
    // 1. Kunde kd-echt unter mandant m-p11-a in standard (raum: "")
    const kA = await abrechnungBehandeln(baueReq("/api/abrechnung/kunden", {
      methode: "POST",
      body: {
        kunde: {
          kundeId: "kd-p11-echt",
          mandantId: "m-p11-a",
          unternehmensname: "Geheimkunde A GmbH",
          rechnungsAnschrift: { strasse: "A-Str. 1", plz: "10115", ort: "Berlin", land: "DE" },
          zahlungsart: "sepa_lastschrift",
          mandatReferenz: "MDT-NICHT-BINDEN-A",
        },
      },
    }), basisDeps());
    expect(kA.status).toBe(201);

    // 2. Kunde kd-std unter mandant m-p11-b in standard (raum: "")
    const kB = await abrechnungBehandeln(baueReq("/api/abrechnung/kunden", {
      methode: "POST",
      body: {
        kunde: {
          kundeId: "kd-p11-std",
          mandantId: "m-p11-b",
          unternehmensname: "Standardkunde B GmbH",
          rechnungsAnschrift: { strasse: "B-Str. 2", plz: "10115", ort: "Berlin", land: "DE" },
          zahlungsart: "sepa_lastschrift",
          mandatReferenz: "MDT-NICHT-BINDEN-B",
        },
      },
    }), basisDeps());
    expect(kB.status).toBe(201);

    // Vertrag A: explizite kundenId existiert NICHT im Stamm (muss fail-closed bleiben, darf NICHT auf kd-p11-echt zurückfallen)
    // Vertrag B: eigener raum "raum-isoliert" darf NICHT auf standard::-Kunden kd-p11-std zugreifen
    await store.setJSON("abrechnung:vertraege:zustand", [
      {
        vertragsId: "vt-p11-mismatch",
        mandantId: "m-p11-a",
        kundenId: "kd-p11-nicht-vorhanden",
        raum: "standard",
        status: "aktiv",
        gueltigAb: "2026-12-01",
        positionen: [{ bezeichnung: "Test A", menge: 1, einzelpreisCent: 5000 }],
      },
      {
        vertragsId: "vt-p11-crossraum",
        mandantId: "m-p11-b",
        kundenId: "kd-p11-std",
        raum: "raum-isoliert",
        status: "aktiv",
        gueltigAb: "2026-12-01",
        positionen: [{ bezeichnung: "Test B", menge: 1, einzelpreisCent: 6000 }],
      },
    ]);

    const rLauf = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: { modus: "test", monat: "2026-12", abrechnungstag: 1 },
    }), basisDeps());
    expect(rLauf.status).toBe(200);
    const jLauf = await rLauf.json();
    expect(jLauf.daten.erstellt).toBe(2);

    const nrA = jLauf.daten.monate[0].eintraege.find((e) => e.mandantId === "m-p11-a").rechnungsNr;
    const nrB = jLauf.daten.monate[0].eintraege.find((e) => e.mandantId === "m-p11-b").rechnungsNr;
    const rechA = (await rechnungLesen(store, nrA)).rechnung;
    const rechB = (await rechnungLesen(store, nrB)).rechnung;
    expect(rechA.mandant).toBeUndefined();
    expect(rechA.mandatsRef).toBeUndefined();
    expect(rechA.sepaEinzug).toBeUndefined();
    expect(rechB.mandant).toBeUndefined();
    expect(rechB.mandatsRef).toBeUndefined();
    expect(rechB.sepaEinzug).toBeUndefined();
  });

  it("(e2) P1-2: Store-Lesefehler liefert 503 ABLAGE_LESEFEHLER & ungültige gespeicherte Betreiberdaten mit kleinunternehmer:true liefern 422 BETREIBERDATEN_UNGUELTIG", async () => {
    await kundeUndVertragAnlegen();

    // 1. Ungültige gespeicherte Betreiberdaten mit kleinunternehmer: true + ungültiger IBAN -> 422 (kein stiller 19%-Fallback!)
    await store.setJSON("zahlung:zustand", {
      version: 1,
      rechnungen: [],
      audit: [],
      betreiberdaten: {
        firma: "Kleinunternehmer GmbH",
        kleinunternehmer: true,
        iban: "DE00370400440532013000",
      },
    });
    const rBadBtLauf = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: { modus: "test", monat: "2026-12", abrechnungstag: 1 },
    }), basisDeps());
    expect(rBadBtLauf.status).toBe(422);
    expect((await rBadBtLauf.json()).code).toBe("BETREIBERDATEN_UNGUELTIG");

    const rBadBtRech = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen", {
      methode: "POST",
      body: {
        modus: "test",
        art: "monatlich",
        mandantId: "m-p12-bad",
        vertragId: "vt-p12-bad",
        abrechnungsMonat: "2026-12",
        ausstellungsDatum: "2026-12-28",
        ustSatz: 19,
        positionen: [{ text: "Test", mengeZahl: 1, einzelCent: 1000 }],
      },
    }), basisDeps());
    expect(rBadBtRech.status).toBe(422);
    expect((await rBadBtRech.json()).code).toBe("BETREIBERDATEN_UNGUELTIG");

    // 2. Store-Lesefehler auf zahlung:zustand -> 503 ABLAGE_LESEFEHLER (niemals still geschluckt)
    const fehlerStore = {
      ...store,
      async get(key, opt) {
        if (key === "zahlung:zustand") throw new Error("Disk IO error");
        return store.get(key, opt);
      },
    };
    const depsMitFehler = { ...basisDeps(), store: fehlerStore };
    const rErrLauf = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: { modus: "test", monat: "2026-12", abrechnungstag: 1 },
    }), depsMitFehler);
    expect(rErrLauf.status).toBe(503);
    expect((await rErrLauf.json()).code).toBe("ABLAGE_LESEFEHLER");

    const rErrRech = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen", {
      methode: "POST",
      body: {
        modus: "test",
        art: "monatlich",
        mandantId: "m-p12-io",
        vertragId: "vt-p12-io",
        abrechnungsMonat: "2026-12",
        ausstellungsDatum: "2026-12-28",
        ustSatz: 19,
        positionen: [{ text: "Test", mengeZahl: 1, einzelCent: 1000 }],
      },
    }), depsMitFehler);
    expect(rErrRech.status).toBe(503);
    expect((await rErrRech.json()).code).toBe("ABLAGE_LESEFEHLER");
  });

  it("(e3) P1-3(b): einmalige Einrichtungsgebühr wird bei v1 (2026-12) -> v2 (2027-01) nicht doppelt abgerechnet", async () => {
    await kundeUndVertragAnlegen({
      kundeId: "kd-p13-einm",
      mandantId: "m-p13-einm",
      vertragsId: "vt-p13-einm",
      gueltigAb: "2026-12-01",
      positionen: [
        {
          id: "pos-grund",
          art: "grundtarif",
          bezeichnung: "Monatslizenz",
          menge: 1,
          einzelpreisCent: 14900,
          intervall: "monatlich",
        },
        {
          id: "pos-einr-once",
          art: "einrichtungsgebuehr",
          bezeichnung: "Einrichtungsgebühr einmalig",
          menge: 1,
          einzelpreisCent: 29900,
          intervall: "einmalig",
        },
      ],
    });

    // Vertragsänderung v2 zum 2027-01-01 (Mengen-/Planer-Update; pos-einr-once bleibt in v2.positionen erhalten)
    const rAend = await abrechnungBehandeln(baueReq("/api/abrechnung/vertraege", {
      methode: "POST",
      body: {
        aktion: "aendern",
        vertragsId: "vt-p13-einm",
        aenderung: {
          grund: "menge",
          gueltigAb: "2027-01-01",
          planer: 3,
        },
      },
    }), basisDeps());
    expect(rAend.status).toBe(200);

    // 2026-12: v1 enthält pos-grund + pos-einr-once -> 448,00 €
    const rDez = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: { modus: "test", monat: "2026-12", abrechnungstag: 1 },
    }), basisDeps());
    expect(rDez.status).toBe(200);
    const jDez = await rDez.json();
    const rechDez = (await rechnungLesen(store, jDez.daten.monate[0].eintraege[0].rechnungsNr)).rechnung;
    expect(rechDez.nettoCent).toBe(44800);

    // 2027-01: v2 aktiv, pos-einr-once ist in v1 (2026-12) verankert -> KEINE doppelte Einrichtungsgebühr!
    const rJan = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: { modus: "test", monat: "2027-01", abrechnungstag: 1 },
    }), basisDeps());
    expect(rJan.status).toBe(200);
    const jJan = await rJan.json();
    const rechJan = (await rechnungLesen(store, jJan.daten.monate[0].eintraege[0].rechnungsNr)).rechnung;
    expect(rechJan.nettoCent).toBe(14900);
    expect(rechJan.positionen).toHaveLength(1);
    expect(rechJan.positionen[0].text).toBe("Monatslizenz");
  });

  it("(e4) P1-3(a): teilMonat bei Einzelpositionen -> VERTRAG_TEILMONAT_POSITIONEN_MANUELL; Katalogtarif setzt leistungszeitraumVon/Bis; untermonatiger Versionswechsel -> VERTRAG_MEHRERE_VERSIONEN_IM_MONAT", async () => {
    // 1. Teilmonat mit Einzelpositionen (2026-12-01..2026-12-15) -> fail-closed
    await kundeUndVertragAnlegen({
      kundeId: "kd-p13-tm-pos",
      mandantId: "m-p13-tm-pos",
      vertragsId: "vt-p13-tm-pos",
      gueltigAb: "2026-12-01",
      gueltigBis: "2026-12-15",
      positionen: [
        {
          id: "pos-tm-1",
          art: "grundtarif",
          bezeichnung: "Festpreisposition",
          menge: 1,
          einzelpreisCent: 10000,
          intervall: "monatlich",
        },
      ],
    });

    // 2. Teilmonat mit Katalogtarif (2026-12-01..2026-12-15) -> anteilig + exakter Leistungszeitraum
    await kundeUndVertragAnlegen({
      kundeId: "kd-p13-tm-kat",
      mandantId: "m-p13-tm-kat",
      vertragsId: "vt-p13-tm-kat",
      gueltigAb: "2026-12-01",
      gueltigBis: "2026-12-15",
      tarifId: "pro",
      standorte: 1,
      planer: 1,
    });

    // 3. Untermonatiger Versionswechsel (v1 ab 2026-12-01, v2 ab 2026-12-15) -> fail-closed
    await kundeUndVertragAnlegen({
      kundeId: "kd-p13-multi",
      mandantId: "m-p13-multi",
      vertragsId: "vt-p13-multi",
      gueltigAb: "2026-12-01",
      tarifId: "pro",
      standorte: 1,
      planer: 1,
    });
    const rAend = await abrechnungBehandeln(baueReq("/api/abrechnung/vertraege", {
      methode: "POST",
      body: {
        aktion: "aendern",
        vertragsId: "vt-p13-multi",
        aenderung: {
          grund: "menge",
          heute: "2026-12-10",
          gueltigAb: "2026-12-15",
          planer: 3,
        },
      },
    }), basisDeps());
    expect(rAend.status).toBe(200);

    const rLauf = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: { modus: "test", monat: "2026-12", abrechnungstag: 1 },
    }), basisDeps());
    expect(rLauf.status).toBe(200);
    const jLauf = await rLauf.json();
    expect(jLauf.daten.erstellt).toBe(3);
    expect(jLauf.daten.fehler).toBe(0);

    const nachMandant = Object.fromEntries(jLauf.daten.monate[0].eintraege.map((e) => [e.mandantId, e]));
    expect(nachMandant["m-p13-tm-pos"].status).toBe("erstellt");
    const rechTmPos = (await rechnungLesen(store, nachMandant["m-p13-tm-pos"].rechnungsNr)).rechnung;
    expect(rechTmPos.abrechnungsArt).toBe("anteilig");
    expect(rechTmPos.leistungszeitraumVon).toBe("2026-12-01");
    expect(rechTmPos.leistungszeitraumBis).toBe("2026-12-15");
    expect(rechTmPos.nettoCent).toBe(4839);

    expect(nachMandant["m-p13-multi"].status).toBe("erstellt");
    const rechMulti = (await rechnungLesen(store, nachMandant["m-p13-multi"].rechnungsNr)).rechnung;
    expect(rechMulti.abrechnungsArt).toBe("anteilig");
    expect(rechMulti.leistungszeitraumVon).toBe("2026-12-01");
    expect(rechMulti.leistungszeitraumBis).toBe("2026-12-31");
    const erwartetMulti = berechnungErstellen({
      abrechnungsMonat: "2026-12",
      segmente: [
        { von: "2026-12-01", bis: "2026-12-14", preisversion: AKTUELLE_PREISVERSION, tarif: "pro", standorte: 1, planer: 1, zahlweise: "monat" },
        { von: "2026-12-15", bis: "2026-12-31", preisversion: AKTUELLE_PREISVERSION, tarif: "pro", standorte: 1, planer: 3, zahlweise: "monat" },
      ],
    });
    expect(rechMulti.nettoCent).toBe(erwartetMulti.nettoCent);
    expect(nachMandant["m-p13-tm-kat"].status).toBe("erstellt");

    const rechKat = (await rechnungLesen(store, nachMandant["m-p13-tm-kat"].rechnungsNr)).rechnung;
    expect(rechKat.abrechnungsArt).toBe("anteilig");
    expect(rechKat.leistungszeitraumVon).toBe("2026-12-01");
    expect(rechKat.leistungszeitraumBis).toBe("2026-12-15");
    const erwartetAnteil = berechnungErstellen({
      abrechnungsMonat: "2026-12",
      segmente: [{
        von: "2026-12-01",
        bis: "2026-12-15",
        preisversion: AKTUELLE_PREISVERSION,
        tarif: "pro",
        standorte: 1,
        planer: 1,
        zahlweise: "monat",
      }],
    });
    expect(rechKat.nettoCent).toBe(erwartetAnteil.nettoCent);
  });

  it("(e5) P1-3(c): Flache Verträge prüfen rabattProzent, art:'rabatt', fehlende menge, intervall & zahlweise:'jaehrlich'->'jahr'", async () => {
    await store.setJSON("abrechnung:vertraege:zustand", [
      // 1. rabattProzent > 0 auf Positionen -> VERTRAG_RABATT_POSITIONEN_MANUELL
      {
        vertragsId: "vt-fl-rabpct",
        mandantId: "m-fl-rabpct",
        raum: "standard",
        status: "aktiv",
        gueltigAb: "2026-12-01",
        rabattProzent: 10,
        positionen: [{ bezeichnung: "Lizenz", menge: 1, einzelpreisCent: 10000 }],
      },
      // 2. p.art === "rabatt" -> VERTRAG_RABATT_POSITIONEN_MANUELL
      {
        vertragsId: "vt-fl-rabart",
        mandantId: "m-fl-rabart",
        raum: "standard",
        status: "aktiv",
        gueltigAb: "2026-12-01",
        positionen: [
          { bezeichnung: "Lizenz", menge: 1, einzelpreisCent: 10000 },
          { art: "rabatt", bezeichnung: "Sonderrabatt", menge: 1, einzelpreisCent: 0 },
        ],
      },
      // 3. fehlende menge -> VERTRAG_PREISDATEN_UNGUELTIG (kein stilles Default 1!)
      {
        vertragsId: "vt-fl-nomenge",
        mandantId: "m-fl-nomenge",
        raum: "standard",
        status: "aktiv",
        gueltigAb: "2026-12-01",
        positionen: [{ bezeichnung: "Ohne Menge", einzelpreisCent: 5000 }],
      },
      // 4. flacher Katalogvertrag mit zahlweise: "jaehrlich" -> mapped auf "jahr" (inkl. Jahresrabatt)
      {
        vertragsId: "vt-fl-jahr",
        mandantId: "m-fl-jahr",
        raum: "standard",
        status: "aktiv",
        gueltigAb: "2026-12-01",
        preisversion: AKTUELLE_PREISVERSION,
        tarifId: "pro",
        standorte: 1,
        planer: 1,
        zahlweise: "jaehrlich",
      },
      // 5. nicht unterstützte zahlweise ohne explizite Positionen -> VERTRAG_PREISDATEN_UNGUELTIG
      {
        vertragsId: "vt-fl-quartal",
        mandantId: "m-fl-quartal",
        raum: "standard",
        status: "aktiv",
        gueltigAb: "2026-12-01",
        preisversion: AKTUELLE_PREISVERSION,
        tarifId: "pro",
        standorte: 1,
        planer: 1,
        zahlweise: "quartalsweise",
      },
      // 6. flacher Vertrag mit monatlicher + einmaliger + jährlicher Position (intervall respektieren)
      {
        vertragsId: "vt-fl-intervall",
        mandantId: "m-fl-intervall",
        raum: "standard",
        status: "aktiv",
        gueltigAb: "2026-12-01",
        positionen: [
          { bezeichnung: "Monatspaket", menge: 1, einzelpreisCent: 4000, intervall: "monatlich" },
          { bezeichnung: "Setup einmalig", menge: 1, einzelpreisCent: 9000, intervall: "einmalig" },
          { bezeichnung: "Jahreswartung", menge: 1, einzelpreisCent: 12000, intervall: "jaehrlich" },
        ],
      },
    ]);

    const rLauf = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: { modus: "test", monat: "2026-12", abrechnungstag: 1 },
    }), basisDeps());
    expect(rLauf.status).toBe(200);
    const jLauf = await rLauf.json();
    expect(jLauf.daten.erstellt).toBe(2);
    expect(jLauf.daten.fehler).toBe(4);

    const nachM = Object.fromEntries(jLauf.daten.monate[0].eintraege.map((e) => [e.mandantId, e]));
    expect(nachM["m-fl-rabpct"].fehlerCode).toBe("VERTRAG_RABATT_POSITIONEN_MANUELL");
    expect(nachM["m-fl-rabart"].fehlerCode).toBe("VERTRAG_RABATT_POSITIONEN_MANUELL");
    expect(nachM["m-fl-nomenge"].fehlerCode).toBe("VERTRAG_PREISDATEN_UNGUELTIG");
    expect(nachM["m-fl-quartal"].fehlerCode).toBe("VERTRAG_PREISDATEN_UNGUELTIG");
    expect(nachM["m-fl-jahr"].status).toBe("erstellt");
    expect(nachM["m-fl-intervall"].status).toBe("erstellt");

    // 2026-12 (Start- & Jahrestagsmonat): alle 3 Positionen (40 + 90 + 120 = 250 €)
    const rechIntDez = (await rechnungLesen(store, nachM["m-fl-intervall"].rechnungsNr)).rechnung;
    expect(rechIntDez.nettoCent).toBe(25000);
    // 2027-01: weder einmalig noch jaehrlich fällig -> nur Monatspaket (40 €)
    const rJanInt = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: {
        aktion: "einzelkunde",
        modus: "test",
        monat: "2027-01",
        kunde: { raum: "standard", mandantId: "m-fl-intervall" },
      },
    }), basisDeps());
    expect(rJanInt.status).toBe(200);
    const rechIntJan = (await rechnungLesen(store, (await rJanInt.json()).daten.rechnungsNr)).rechnung;
    expect(rechIntJan.nettoCent).toBe(4000);
    expect(rechIntJan.positionen).toHaveLength(1);

    const rechJahr = (await rechnungLesen(store, nachM["m-fl-jahr"].rechnungsNr)).rechnung;
    const erwartetJahr = berechnungErstellen({
      abrechnungsMonat: "2026-12",
      preisversion: AKTUELLE_PREISVERSION,
      tarif: "pro",
      standorte: 1,
      planer: 1,
      zahlweise: "jahr",
    });
    expect(rechJahr.nettoCent).toBe(erwartetJahr.nettoCent);
    expect(rechJahr.rabattAbzugCent).toBeGreaterThan(0);
  });

  it("(e6) P2-4: einzelKundeWiederholen normalisiert raum:'' -> 'standard', schützt Felder vor leeren Strings & propagiert !autoErg.ok", async () => {
    await kundeUndVertragAnlegen({
      kundeId: "kd-p24-ek",
      mandantId: "m-p24-ek",
      vertragsId: "vt-p24-ek",
      raum: "standard",
    });

    // 1. raum: "" + leere Strings dürfen treffer-Werte nicht überschreiben
    const rEk = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: {
        aktion: "einzelkunde",
        modus: "test",
        monat: "2026-12",
        kunde: {
          raum: "",
          mandantId: "m-p24-ek",
          vertragId: "",
          mandantName: "   ",
        },
      },
    }), basisDeps());
    expect(rEk.status).toBe(200);
    const jEk = await rEk.json();
    expect(jEk.daten.ok).toBe(true);
    expect(jEk.daten.raum).toBe("standard");
    const rechEk = (await rechnungLesen(store, jEk.daten.rechnungsNr)).rechnung;
    expect(rechEk.vertragId).toBe("vt-p24-ek");
    expect(rechEk.mandant).toBe("Pflegezentrum Nord GmbH");

    // 2. Beschädigter Vertrags-Store -> !autoErg.ok wird sofort als 503 STORE_BESCHAEDIGT propagiert
    await store.setJSON("abrechnung:vertraege:zustand", "korrupt-kein-array");
    const rKaputt = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: {
        aktion: "einzelkunde",
        modus: "test",
        monat: "2026-12",
        kunde: { raum: "", mandantId: "m-p24-ek" },
      },
    }), basisDeps());
    expect(rKaputt.status).toBe(503);
    expect((await rKaputt.json()).code).toBe("STORE_BESCHAEDIGT");
  });

  it("(e7) W-R02c: flachSegVon nutzt beginnAm als Fallback für gueltigAb bei Teilmonatsabrechnung", async () => {
    const basisKat = {
      status: "aktiv",
      preisversion: AKTUELLE_PREISVERSION,
      tarifId: "pro",
      standorte: 1,
      planer: 1,
    };

    const rLauf = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: {
        modus: "test",
        monat: "2026-12",
        abrechnungstag: 1,
        kunden: [
          {
            raum: "standard",
            mandantId: "m-fl-bm-pos",
            vertragId: "vt-fl-bm-pos",
            vertragDaten: {
              status: "aktiv",
              beginnAm: "2026-12-15",
              positionen: [{ bezeichnung: "Festpreis", menge: 1, einzelpreisCent: 10000, intervall: "monatlich" }],
            },
          },
          {
            raum: "standard",
            mandantId: "m-fl-bm-kat",
            vertragId: "vt-fl-bm-kat",
            vertragDaten: { ...basisKat, beginnAm: "2026-12-15" },
          },
          {
            raum: "standard",
            mandantId: "m-fl-bm-ws",
            vertragId: "vt-fl-bm-ws",
            vertragDaten: { ...basisKat, gueltigAb: "   ", beginnAm: "2026-12-15" },
          },
          {
            raum: "standard",
            mandantId: "m-fl-bm-pref",
            vertragId: "vt-fl-bm-pref",
            vertragDaten: { ...basisKat, gueltigAb: "2026-12-01", beginnAm: "2026-12-15" },
          },
        ],
      },
    }), basisDeps());

    expect(rLauf.status).toBe(200);
    const jLauf = await rLauf.json();
    expect(jLauf.daten.erstellt).toBe(3);
    expect(jLauf.daten.fehler).toBe(1);

    const nachM = Object.fromEntries(jLauf.daten.monate[0].eintraege.map((e) => [e.mandantId, e]));
    expect(nachM["m-fl-bm-pos"].fehlerCode).toBe("VERTRAG_TEILMONAT_POSITIONEN_MANUELL");

    const rechKat = (await rechnungLesen(store, nachM["m-fl-bm-kat"].rechnungsNr)).rechnung;
    expect(rechKat.abrechnungsArt).toBe("anteilig");
    expect(rechKat.leistungszeitraumVon).toBe("2026-12-15");
    expect(rechKat.leistungszeitraumBis).toBe("2026-12-31");

    const erwartetAnteil = berechnungErstellen({
      abrechnungsMonat: "2026-12",
      preisversion: AKTUELLE_PREISVERSION,
      tarif: "pro",
      standorte: 1,
      planer: 1,
      zahlweise: "monat",
      segmente: [{ von: "2026-12-15", bis: "2026-12-31", preisversion: AKTUELLE_PREISVERSION, tarif: "pro", standorte: 1, planer: 1, zahlweise: "monat" }],
    });
    expect(rechKat.nettoCent).toBe(erwartetAnteil.nettoCent);

    const rechWs = (await rechnungLesen(store, nachM["m-fl-bm-ws"].rechnungsNr)).rechnung;
    expect(rechWs.abrechnungsArt).toBe("anteilig");
    expect(rechWs.leistungszeitraumVon).toBe("2026-12-15");
    expect(rechWs.nettoCent).toBe(erwartetAnteil.nettoCent);

    const rechPref = (await rechnungLesen(store, nachM["m-fl-bm-pref"].rechnungsNr)).rechnung;
    expect(rechPref.abrechnungsArt).toBe("monatlich");
    const erwartetVoll = berechnungErstellen({
      abrechnungsMonat: "2026-12",
      preisversion: AKTUELLE_PREISVERSION,
      tarif: "pro",
      standorte: 1,
      planer: 1,
      zahlweise: "monat",
    });
    expect(rechPref.nettoCent).toBe(erwartetVoll.nettoCent);
  });
});
