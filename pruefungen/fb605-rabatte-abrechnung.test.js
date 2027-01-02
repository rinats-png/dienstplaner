/* ==========================================================================
   FB6-05 — Rabatt-/Aktionssystem <-> Abrechnung (gemeinsame Quelle)

   Prüft:
     1. Gemeinsame Brücke `server/lib/rabatt-abrechnung.mjs`:
        - Enterprise 2026-12-19: 2 Inklusivplätze (0 €)
        - Enterprise 2026-12-11 (historisch): 1 Inklusivplatz (teuerstes frei)
        - basisKonditionen (nicht-kumulativ) & strikte Validierung (fail-closed)
        - 0-€-Schutz (§ 147 Abs. 3 AO) & Rabatttext <= 60 Zeichen
     2. HTTP-Endpunkt `POST /api/rabatte/vorschau` mit `basisKonditionen`:
        - Standard 10 % (Preismodell) vs. Standard 20 % (/api/rabatte) -> 20 % (nicht kumulativ)
        - Standard 10 % vs. Einzelvereinbarung ersetzen (5 % / 0 %) & zusaetzlich (10 %)
        - Unzulässige basisKonditionen (ersetzen/zusaetzlich) -> 422
        - abgeschlosseneMonate sperrt rückwirkende Rabatte
     3. Roundtrip `baueRechnung` -> `rechnungenPruefen` -> `rechnungPDF` / `rechnungHTML`:
        - Korrekte Zwischensumme / Rabatt / Nettobetrag / USt / Gesamtbetrag (keine Doppel-Subtraktion)
        - Freimonat mit Intelligence (nur rabattfähige Posten auf 0 €, Intelligence bleibt)
        - Freimonat ohne Intelligence (0 €, geschützt durch istNullEuroRechnung)
        - Aktionspaket auf Enterprise 2026-12-19 (verdrängt keinen der 2 Inklusivplätze, frei: true)
        - Historische Rechnungen bleiben unverändert
     4. Aktionsverdrahtung `rechnungStellen` / `rechnungslauf`:
        - Mit aktiver Sitzung: ruft /api/rabatte/vorschau, wendet Rabatt an, blockt 0-€-Belege
        - Fail-closed: bei Fehler in /api/rabatte/vorschau wird keine unrabattierte Rechnung erzeugt
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi, afterEach } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  postenAusPreisRechnung,
  vorschauPostenFuerMandant,
  basisKonditionenAusPreis,
  basisKonditionenValidieren,
  abgeschlosseneMonateFuerMandant,
  istNullEuroRechnung,
  rabattKurztextAusErgebnis,
} from "../server/lib/rabatt-abrechnung.mjs";
import {
  PREISVERSION_1211,
  PREISVERSION_1219,
  PREISVERSION_2027,
  preisRechnen,
} from "../server/lib/preise.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { rechnungenPruefen } from "../server/lib/rechnungsausgang.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import {
  rabatteBehandeln,
  rabatteAufPostenAnwenden,
  rabattfaehigeArtenFuerPreisversion,
} from "../server/funktionen/rabatte.mjs";
import {
  baueRechnung,
  preisAnteilig,
  rechnungPDF,
  rechnungHTML,
} from "../src/lib/fachlogik.js";
import { eur } from "../src/lib/format.js";
import * as SP from "../src/speicher.js";
import { aktionenBetreiber } from "../src/app/aktionen/betreiber.js";

const WIRT = "127.0.0.1:3000";
const JETZT = "2027-02-15T12:00:00.000Z";
const HEUTE = "2027-02-15";

const LISTE_Z5 = BRANCHENMODULE.map((m) => ({
  ...m,
  abnahme: { datum: "2026-12-01", nachweis: "synthetisch" },
  ausnahmeUi: true,
}));
const FREIGABEN_Z5 = {
  sicherheit: { stufe: "buchbar", datum: "2026-12-01", von: "Betreiber", nachweis: "synthetisch" },
  pflege: { stufe: "buchbar", datum: "2026-12-01", von: "Betreiber", nachweis: "synthetisch" },
  klinik: { stufe: "buchbar", datum: "2026-12-01", von: "Betreiber", nachweis: "synthetisch" },
  industrie: { stufe: "buchbar", datum: "2026-12-01", von: "Betreiber", nachweis: "synthetisch" },
};

const person = (id, rolle, einheitId = "e1") => ({
  id,
  vorname: "Test",
  nachname: id,
  rolle,
  bereich: einheitId,
  eintritt: "2025-01-01",
  zugehoerigkeit: [{ ab: "2025-01-01", einheitId }],
});

const zustimmung = (paket, preis, datum = "2026-12-20") => ({
  paket,
  preis,
  datum,
  intervall: "monatlich",
  von: "Leitung",
});

function mandantBasis(extra = {}) {
  return {
    id: "m-fb605",
    name: "Musterbetrieb FB605",
    status: "aktiv",
    tarif: "pro",
    preisversion: PREISVERSION_1219,
    seit: "2026-01-01",
    rabattGrund: 0,
    standorte: [{ id: "s1", name: "Hauptsitz" }],
    einheiten: [{ id: "e1", name: "Einheit 1", standortId: "s1", versatzTage: 0 }],
    personen: [person("l1", "leitung"), person("p1", "planer")],
    dienstarten: [],
    pakete: [],
    paketZustimmungen: [],
    paketGrundlage: [],
    preisgestaltung: {},
    ...extra,
  };
}

function dbMit(mandanten) {
  return {
    betreiber: {
      firma: "CENTRIC GmbH",
      anschrift: "Musterstr. 1\n10115 Berlin",
      ustId: "DE000000000",
      iban: "DE00000000000000000000",
      steuersatz: 19,
      zahlungsziel: 14,
    },
    mandanten: Array.isArray(mandanten) ? mandanten : [mandanten],
    rechnungen: [],
    protokoll: [],
  };
}

function pruefe(rg, mandant, alt = []) {
  return rechnungenPruefen(
    JSON.parse(JSON.stringify([rg, ...alt])),
    alt,
    {
      mandanten: Array.isArray(mandant) ? mandant : [mandant],
      heute: HEUTE,
      jetzt: JETZT,
      liste: LISTE_Z5,
      freigaben: FREIGABEN_Z5,
    },
  );
}

function req(pfad, { method = "GET", token = null, body = undefined } = {}) {
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": "10.65.0.1",
  };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`http://${WIRT}${pfad}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("FB6-05 (1): Gemeinsame Berechnungsbrücke server/lib/rabatt-abrechnung.mjs", () => {
  it("Enterprise 2026-12-19 nutzt 2 Inklusivplätze, historisches 2026-12-11 genau 1", () => {
    const neu = vorschauPostenFuerMandant(
      { id: "m-ent-neu", tarif: "enterprise", preisversion: PREISVERSION_1219 },
      "2027-02",
    );
    const paketeNeu = neu.filter((p) => p.art === "paket");
    expect(paketeNeu).toHaveLength(2);
    expect(paketeNeu.every((p) => p.inklusiv === true && p.betragEuro === 0)).toBe(true);
    expect(neu.find((p) => p.art === "grundtarif").betragEuro).toBe(379);

    const alt = vorschauPostenFuerMandant(
      { id: "m-ent-alt", tarif: "enterprise", preisversion: PREISVERSION_1211 },
      "2027-02",
    );
    const paketeAlt = alt.filter((p) => p.art === "paket");
    expect(paketeAlt).toHaveLength(2);
    expect(paketeAlt.find((p) => p.paketId === "sicherheit")).toMatchObject({ inklusiv: true, betragEuro: 0 });
    expect(paketeAlt.find((p) => p.paketId === "pflege").betragEuro).toBe(39);
    expect(alt.find((p) => p.art === "grundtarif").betragEuro).toBe(299);
  });

  it("W19-01: vorschauPostenFuerMandant bricht bei preisErgebnis.tarifFehlt fail-closed mit [] ab (kein pro-Fallback)", () => {
    const mitPro = vorschauPostenFuerMandant(
      { id: "m-tarif-fehlt", tarif: "pro", preisversion: PREISVERSION_1219 },
      "2027-02",
      { tarifFehlt: true, rechnung: null },
    );
    expect(mitPro).toEqual([]);
    const ohneTarif = vorschauPostenFuerMandant(
      { id: "m-ohne-tarif", tarif: null, preisversion: PREISVERSION_1219 },
      "2027-02",
      { tarifFehlt: true, rechnung: null },
    );
    expect(ohneTarif).toEqual([]);
  });

  it("übersetzt preisRechnen inkl. Intelligence (nicht rabattfähig) & validiert basisKonditionen streng", () => {
    const rechnung = preisRechnen(PREISVERSION_1219, {
      tarif: "pro",
      planer: 3,
      standortPersonen: [40],
      pakete: ["sicherheit"],
      intelligence: "plus",
      zahlweise: "jahr",
    });
    const posten = postenAusPreisRechnung(rechnung);
    expect(posten.find((p) => p.art === "grundtarif").betragEuro).toBe(199);
    expect(posten.find((p) => p.art === "intelligence").betragEuro).toBe(39);

    const basis = basisKonditionenAusPreis({ rechnung, gestaltung: { herkunft: "tarif" } }, "2027-02");
    expect(basis).toEqual([{
      id: "preismodell:jahresvorauszahlung",
      art: "prozentnachlass",
      status: "aktiv",
      prozent: 10,
      anwendungsbereich: "gesamt",
      individuell: false,
      kombinationsModus: null,
      gueltigAb: "2027-02-01",
      gueltigBis: null,
    }]);

    expect(basisKonditionenValidieren(basis, "2027-02").ok).toBe(true);
    expect(basisKonditionenValidieren([{ ...basis[0], individuell: true }], "2027-02").ok).toBe(false);
    expect(basisKonditionenValidieren([{ ...basis[0], kombinationsModus: "ersetzen" }], "2027-02").ok).toBe(false);
    expect(basisKonditionenValidieren([{ ...basis[0], kombinationsModus: "zusaetzlich" }], "2027-02").ok).toBe(false);
    expect(basisKonditionenValidieren([{ ...basis[0], prozent: 101 }], "2027-02").ok).toBe(false);
    expect(basisKonditionenValidieren([{ ...basis[0], art: "freimonate" }], "2027-02").ok).toBe(false);
    expect(basisKonditionenValidieren(Array(6).fill(basis[0]), "2027-02").ok).toBe(false);
  });

  it("0-€-Schutz, abgeschlossene Monate und Rabatttext-Längenlimit (<= 60 Zeichen)", () => {
    expect(istNullEuroRechnung({ art: "rechnung", netto: 0, brutto: 0 })).toBe(true);
    expect(istNullEuroRechnung({ netto: 0, brutto: 0 })).toBe(true);
    expect(istNullEuroRechnung({ art: "storno", netto: 0, brutto: 0 })).toBe(false);
    expect(istNullEuroRechnung({ netto: 39, brutto: 46.41 })).toBe(false);

    expect(abgeschlosseneMonateFuerMandant([
      { mandantId: "m1", monat: "2026-12" },
      { mandantId: "m1", monat: "2026-12" },
      { mandantId: "m1", monat: "2027-01", art: "storno" },
      { mandantId: "m2", monat: "2027-01" },
    ], "m1")).toEqual(["2026-12"]);

    const lang = rabattKurztextAusErgebnis({
      abrechnungsMonat: "2027-02",
      angewendet: Array.from({ length: 10 }, (_, i) => ({ art: "prozentnachlass", prozent: i + 1, kombinationsModus: "zusaetzlich" })),
    }, 60);
    expect(lang.length).toBeLessThanOrEqual(60);
  });

  it("Commercial Gates bleiben unangetastet (SELBSTBUCHUNG_FREIGEGEBEN=false, buchungAktiv=false)", async () => {
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    const gk = await readFile(path.join(import.meta.dirname, "..", "server/funktionen/grosskunden.mjs"), "utf8");
    expect(gk).toContain("buchungAktiv: false");
    expect(gk).not.toContain("buchungAktiv: true");
  });
});

describe("FB6-05 (2): POST /api/rabatte/vorschau mit basisKonditionen", () => {
  let wurzel, store, betreiberToken, betreiberCode, leitung27Token, leitung26Token;

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(JETZT));
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-fb605-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-fb605-nur-fuer-pruefung-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    const B = await import("../server/lib/bestand.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const K = await import("../server/lib/konten.mjs");
    const ZF = await import("../server/lib/zweifaktor.mjs");
    const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
    store = getStore({ name: "centric", consistency: "strong" });
    await B.bestandSchreiben(store, "fb605-raum", {
      version: 9,
      mandanten: [
        mandantBasis({ id: "m-std" }),
        mandantBasis({ id: "m-ers" }),
        mandantBasis({ id: "m-zus" }),
        mandantBasis({ id: "m-null" }),
        mandantBasis({ id: "m-2027", preisversion: PREISVERSION_2027 }),
        mandantBasis({ id: "m-2026", preisversion: PREISVERSION_1219 }),
      ],
    }, { durch: "FB605-Test" });
    const btSchluessel = "pruef-fb605-bt";
    await K.kontoSchreiben(store, btSchluessel, {
      bestand: "fb605-raum", name: "Betreiber-FB605", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const btFid = BZ.betreiberZweifaktorId(btSchluessel);
    const btEin = await ZF.zweifaktorBeginnen(store, btFid, { name: "Betreiber-FB605" });
    const btGeheim = ZF.base32Dekodieren(btEin.geheimnis);
    let btMs = Date.now();
    await ZF.zweifaktorBestaetigen(store, btFid, ZF.hotp(btGeheim, ZF.schrittZu(btMs)), btMs);
    betreiberCode = () => { btMs += 30_000; vi.setSystemTime(new Date(btMs)); return ZF.hotp(btGeheim, ZF.schrittZu(btMs)); };
    betreiberToken = (await sitzungAnlegen({
      bestand: "fb605-raum", name: "Betreiber-FB605", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      konto: btSchluessel, zweifaktor: true,
    }, 24 * 3600 * 1000)).token;
    leitung27Token = (await sitzungAnlegen({
      bestand: "fb605-raum", name: "Leitung 2027", rolle: "leitung", person: "l1", betrieb: 4, mandantId: "m-2027",
    }, 24 * 3600 * 1000)).token;
    leitung26Token = (await sitzungAnlegen({
      bestand: "fb605-raum", name: "Leitung 2026", rolle: "leitung", person: "l1", betrieb: 5, mandantId: "m-2026",
    }, 24 * 3600 * 1000)).token;
  });

  afterAll(async () => {
    vi.useRealTimers();
    await rm(wurzel, { recursive: true, force: true });
  });

  it("verhindert Doppelrabattierung (10 % Basis vs. 20 % Standard -> 20 %), respektiert ersetzen/zusaetzlich & weist Manipulation ab (422)", async () => {
    const anlegen = async (body) => {
      const res = await rabatteBehandeln(req("/api/rabatte", { method: "POST", token: betreiberToken, body: { ...body, zweifaktor: betreiberCode() } }), { store, jetztIso: JETZT });
      expect(res.status).toBe(201);
    };
    await anlegen({ mandantId: "m-std", art: "prozentnachlass", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2027-01-01", gueltigBis: "2027-06-30", begruendung: "Standard 20%" });
    await anlegen({ mandantId: "m-ers", art: "prozentnachlass", prozent: 5, anwendungsbereich: "gesamt", individuell: true, kombinationsModus: "ersetzen", gueltigAb: "2027-01-01", gueltigBis: "2027-06-30", begruendung: "Ersetzen 5%" });
    await anlegen({ mandantId: "m-zus", art: "prozentnachlass", prozent: 10, anwendungsbereich: "gesamt", individuell: true, kombinationsModus: "zusaetzlich", gueltigAb: "2027-01-01", gueltigBis: "2027-06-30", begruendung: "Zusatz 10%" });
    await anlegen({ mandantId: "m-null", art: "prozentnachlass", prozent: 0, anwendungsbereich: "gesamt", individuell: true, kombinationsModus: "ersetzen", gueltigAb: "2027-01-01", gueltigBis: "2027-06-30", begruendung: "0% ersetzt" });

    const basis10 = [{ id: "preismodell:jahresvorauszahlung", art: "prozentnachlass", prozent: 10, anwendungsbereich: "gesamt" }];
    const posten = [{ text: "Grundtarif", art: "grundtarif", betragEuro: 100 }];

    const vStd = await (await rabatteBehandeln(req("/api/rabatte/vorschau", { method: "POST", token: betreiberToken, body: { mandantId: "m-std", abrechnungsMonat: "2027-02", posten, basisKonditionen: basis10 } }), { store, jetztIso: JETZT })).json();
    expect(vStd.endsummeEuro).toBe(80);
    expect(vStd.rabattBetragEuro).toBe(20);

    const vErs = await (await rabatteBehandeln(req("/api/rabatte/vorschau", { method: "POST", token: betreiberToken, body: { mandantId: "m-ers", abrechnungsMonat: "2027-02", posten, basisKonditionen: basis10 } }), { store, jetztIso: JETZT })).json();
    expect(vErs.endsummeEuro).toBe(95);

    const vZus = await (await rabatteBehandeln(req("/api/rabatte/vorschau", { method: "POST", token: betreiberToken, body: { mandantId: "m-zus", abrechnungsMonat: "2027-02", posten, basisKonditionen: basis10 } }), { store, jetztIso: JETZT })).json();
    expect(vZus.endsummeEuro).toBe(81);

    const vNull = await (await rabatteBehandeln(req("/api/rabatte/vorschau", { method: "POST", token: betreiberToken, body: { mandantId: "m-null", abrechnungsMonat: "2027-02", posten, basisKonditionen: basis10 } }), { store, jetztIso: JETZT })).json();
    expect(vNull.endsummeEuro).toBe(100);
    expect(vNull.rabattBetragEuro).toBe(0);

    const vBad = await rabatteBehandeln(req("/api/rabatte/vorschau", {
      method: "POST",
      token: betreiberToken,
      body: {
        mandantId: "m-std",
        abrechnungsMonat: "2027-02",
        posten,
        basisKonditionen: [{ id: "preismodell:x", art: "prozentnachlass", prozent: 50, anwendungsbereich: "gesamt", kombinationsModus: "ersetzen" }],
      },
    }), { store, jetztIso: JETZT });
    expect(vBad.status).toBe(422);
  });

  it("W-OP-46: /api/rabatte/vorschau löst preisversion aus Bestand autoritativ auf (2027 vs. 2026-12-19, 422 bei unbekannt)", async () => {
    const anlegen = async (body) => {
      const res = await rabatteBehandeln(req("/api/rabatte", { method: "POST", token: betreiberToken, body: { ...body, zweifaktor: betreiberCode() } }), { store, jetztIso: JETZT });
      expect(res.status).toBe(201);
    };
    await anlegen({ mandantId: "m-2027", art: "prozentnachlass", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2027-01-01", gueltigBis: "2027-12-31", begruendung: "Pilot 2027" });
    await anlegen({ mandantId: "m-2026", art: "prozentnachlass", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2027-01-01", gueltigBis: "2027-12-31", begruendung: "Pilot 2026" });

    const posten326 = [
      { text: "Grundtarif Basis", art: "grundtarif", betragEuro: 89 },
      { text: "Zusätzliche Betriebsleiter (1×)", art: "betriebsleiter", betragEuro: 39 },
      { text: "Eigenes Branding", art: "addon", betragEuro: 49 },
      { text: "Support Premium", art: "support", betragEuro: 149 },
    ];

    /* 2027 mit expliziter Preisversion -> 326 - 65,20 = 260,80 € */
    const v27Explizit = await (await rabatteBehandeln(req("/api/rabatte/vorschau", {
      method: "POST",
      token: betreiberToken,
      body: { mandantId: "m-2027", abrechnungsMonat: "2027-02", preisversion: PREISVERSION_2027, posten: posten326 },
    }), { store, jetztIso: JETZT })).json();
    expect(v27Explizit.rabattBetragEuro).toBe(65.2);
    expect(v27Explizit.endsummeEuro).toBe(260.8);

    /* 2027 ohne preisversion im Body -> Server löst m-2027 aus Bestand auf -> ebenfalls 260,80 € */
    const v27AusBestand = await (await rabatteBehandeln(req("/api/rabatte/vorschau", {
      method: "POST",
      token: betreiberToken,
      body: { mandantId: "m-2027", abrechnungsMonat: "2027-02", posten: posten326 },
    }), { store, jetztIso: JETZT })).json();
    expect(v27AusBestand.rabattBetragEuro).toBe(65.2);
    expect(v27AusBestand.endsummeEuro).toBe(260.8);

    /* 2026-12-19 trotz gesendeter preisversion 2026-12-21 -> Altvertrag bleibt geschützt (nur 89 € rabattfähig: 17,80 € Rabatt, 308,20 € netto) */
    const v26Geschuetzt = await (await rabatteBehandeln(req("/api/rabatte/vorschau", {
      method: "POST",
      token: betreiberToken,
      body: { mandantId: "m-2026", abrechnungsMonat: "2027-02", preisversion: PREISVERSION_2027, posten: posten326 },
    }), { store, jetztIso: JETZT })).json();
    expect(v26Geschuetzt.rabattBetragEuro).toBe(17.8);
    expect(v26Geschuetzt.endsummeEuro).toBe(308.2);

    /* Unbekannte Preisversion sowie Prototyp-Strings -> 422 */
    for (const badVersion of ["2099-01-01", "constructor", "__proto__"]) {
      const vUnbekannt = await rabatteBehandeln(req("/api/rabatte/vorschau", {
        method: "POST",
        token: betreiberToken,
        body: { mandantId: "m-2027", abrechnungsMonat: "2027-02", preisversion: badVersion, posten: posten326 },
      }), { store, jetztIso: JETZT });
      expect(vUnbekannt.status, badVersion).toBe(422);
    }

    /* Anti-Spoofing ohne Bestandstreffer: Client-preisversion 2026-12-21 darf niemals greifen */
    await anlegen({ mandantId: "m-nicht-im-bestand", art: "prozentnachlass", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2027-01-01", gueltigBis: "2027-12-31", begruendung: "Ohne Bestand" });
    const vSpoof = await (await rabatteBehandeln(req("/api/rabatte/vorschau", {
      method: "POST",
      token: betreiberToken,
      body: { mandantId: "m-nicht-im-bestand", abrechnungsMonat: "2027-02", preisversion: PREISVERSION_2027, posten: posten326 },
    }), { store, jetztIso: JETZT })).json();
    expect(vSpoof.rabattBetragEuro).toBe(17.8);
    expect(vSpoof.endsummeEuro).toBe(308.2);
  });

  it("W-OP-46: Kunden-Sitzung wird auf POST /api/rabatte/vorschau mit 403 abgewiesen (Betreiber-only)", async () => {
    const posten326 = [
      { text: "Grundtarif Basis", art: "grundtarif", betragEuro: 89 },
      { text: "Zusätzliche Betriebsleiter (1×)", art: "betriebsleiter", betragEuro: 39 },
      { text: "Eigenes Branding", art: "addon", betragEuro: 49 },
      { text: "Support Premium", art: "support", betragEuro: 149 },
    ];
    for (const token of [leitung27Token, leitung26Token]) {
      const res = await rabatteBehandeln(req("/api/rabatte/vorschau", {
        method: "POST",
        token,
        body: { mandantId: "m-2027", abrechnungsMonat: "2027-02", preisversion: PREISVERSION_2027, posten: posten326 },
      }), { store, jetztIso: JETZT });
      expect(res.status).toBe(403);
    }
  });
});

describe("W-OP-46: Versionsabhängige RABATTFAEHIGE_ARTEN (2026-12-21 vs. historisch <= 2026-12-19)", () => {
  const posten326 = [
    { text: "Grundtarif Basis", art: "grundtarif", betragEuro: 89 },
    { text: "Zusätzliche Betriebsleiter (1×)", art: "betriebsleiter", betragEuro: 39 },
    { text: "Eigenes Branding", art: "addon", betragEuro: 49 },
    { text: "Support Premium", art: "support", betragEuro: 149 },
  ];
  const pilot20 = [{
    id: "rk_pilot20",
    art: "prozentnachlass",
    status: "aktiv",
    prozent: 20,
    anwendungsbereich: "gesamt",
    gueltigAb: "2027-01-01",
    gueltigBis: "2027-12-31",
  }];
  const freimonat = [{
    id: "rk_fm",
    art: "freimonate",
    status: "aktiv",
    anzahlMonate: 1,
    startMonat: "2027-02",
    gueltigAb: "2027-02-01",
    gueltigBis: "2027-02-28",
  }];

  it("2026-12-21: exakte Menge rabattfähiger Arten (alle 7) und Parität Vorschau == Rechnung == preisRechnen", () => {
    expect([...rabattfaehigeArtenFuerPreisversion(PREISVERSION_2027)].sort()).toEqual([
      "addon",
      "betriebsleiter",
      "grundtarif",
      "paket",
      "planer",
      "standort",
      "support",
    ]);
    expect([...rabattfaehigeArtenFuerPreisversion(PREISVERSION_1219)].sort()).toEqual([
      "grundtarif",
      "paket",
      "planer",
      "standort",
    ]);
    expect([...rabattfaehigeArtenFuerPreisversion(undefined)].sort()).toEqual([
      "grundtarif",
      "paket",
      "planer",
      "standort",
    ]);

    const erg = rabatteAufPostenAnwenden(posten326, pilot20, "2027-02", { preisversion: PREISVERSION_2027 });
    expect(erg.zwischensummeEuro).toBe(326);
    expect(erg.rabattBetragEuro).toBe(65.2);
    expect(erg.endsummeEuro).toBe(260.8);
    expect(erg.posten.map((p) => p.endbetragEuro)).toEqual([71.2, 31.2, 39.2, 119.2]);

    /* Vollparität über alle 7 rabattfähigen Arten: grundtarif, planer, betriebsleiter, standort, paket, addon, support */
    const pr = preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: 3,
      standortPersonen: [10, 10],
      betriebsleiter: 2,
      pakete: ["sicherheit"],
      addons: ["branding"],
      support: "premium",
      pilotrabatt: { seit: "2027-02-01", nummer: 1 },
      stichtag: "2027-02-01",
    });
    const postenAusPreis = postenAusPreisRechnung(pr);
    expect(postenAusPreis.map((p) => p.art).sort()).toEqual([
      "addon",
      "betriebsleiter",
      "grundtarif",
      "paket",
      "planer",
      "standort",
      "support",
    ]);
    const basis = basisKonditionenAusPreis({ rechnung: pr, gestaltung: { herkunft: "tarif" } }, "2027-02");
    const ergPreis = rabatteAufPostenAnwenden(postenAusPreis, basis, "2027-02", { preisversion: PREISVERSION_2027 });
    expect(Math.round(ergPreis.rabattBetragEuro * 100)).toBe(Math.round(pr.rabatt.betrag * 100));
    expect(Math.round(ergPreis.endsummeEuro * 100)).toBe(Math.round(pr.gesamt * 100));

    /* Vorschau == Rechnung == preisRechnen für 2026-12-21 inkl. betriebsleiter, addon, support */
    const m27 = mandantBasis({
      id: "m-par-27",
      tarif: "basis",
      preisversion: PREISVERSION_2027,
      standorte: [{ id: "s1", name: "Hauptsitz" }, { id: "s2", name: "Filiale" }],
      einheiten: [
        { id: "e1", name: "E1", standortId: "s1", versatzTage: 0 },
        { id: "e2", name: "E2", standortId: "s2", versatzTage: 0 },
      ],
      personen: [
        person("l1", "leitung"),
        person("p1", "planer"),
        person("p2", "planer"),
        person("p3", "planer"),
        person("bl1", "betriebsleiter"),
        person("bl2", "betriebsleiter"),
      ],
      pakete: ["sicherheit"],
      paketZustimmungen: [zustimmung("sicherheit", 79, "2027-01-10")],
      preisgestaltung: {
        addons: ["branding"],
        support: "premium",
        pilotrabatt: { seit: "2027-02-01", nummer: 1 },
      },
    });
    const db27 = dbMit(m27);
    const p27 = preisAnteilig(db27, m27, "2027-02");
    const posten27 = postenAusPreisRechnung(p27.rechnung, { anteil: p27.anteil });
    const basis27 = basisKonditionenAusPreis(p27, "2027-02");
    const erg27 = rabatteAufPostenAnwenden(posten27, basis27, "2027-02", { preisversion: p27.preisversion });
    const rg27 = baueRechnung(db27, m27, "2027-02", { rabattErgebnis: erg27 });
    const rgDirekt = baueRechnung(db27, m27, "2027-02");
    expect(Math.round(erg27.rabattBetragEuro * 100)).toBe(Math.round(p27.rechnung.rabatt.betrag * 100));
    expect(Math.round(erg27.endsummeEuro * 100)).toBe(Math.round(p27.rechnung.gesamt * 100));
    expect(Math.round(rg27.rabattBetrag * 100)).toBe(Math.round(erg27.rabattBetragEuro * 100));
    expect(Math.round(rg27.netto * 100)).toBe(Math.round(erg27.endsummeEuro * 100));
    expect(Math.round(rg27.netto * 100)).toBe(Math.round(rgDirekt.netto * 100));
  });

  it("2026-12-21: Rundungsparität mit krummen Centbeträgen (33,33 € bei 10 / 15 / 20 %)", () => {
    const krummePosten = [
      { text: "Grundtarif", art: "grundtarif", betragEuro: 33.33 },
      { text: "Zusatz-BL", art: "betriebsleiter", betragEuro: 33.33 },
      { text: "Branding", art: "addon", betragEuro: 33.33 },
      { text: "Support", art: "support", betragEuro: 33.33 },
    ];
    for (const prozent of [10, 15, 20]) {
      const kond = [{
        id: `rk_rund_${prozent}`,
        art: "prozentnachlass",
        status: "aktiv",
        prozent,
        anwendungsbereich: "gesamt",
        gueltigAb: "2027-01-01",
        gueltigBis: "2027-12-31",
      }];
      const erg = rabatteAufPostenAnwenden(krummePosten, kond, "2027-02", { preisversion: PREISVERSION_2027 });
      const erwarteterZeilenRabattCent = Math.round((3333 * prozent) / 100);
      const erwartetGesamtRabattCent = erwarteterZeilenRabattCent * 4;
      const erwartetZwischenCent = 3333 * 4;
      const erwartetEndCent = erwartetZwischenCent - erwartetGesamtRabattCent;
      expect(Math.round(erg.zwischensummeEuro * 100), `${prozent}% zwischen`).toBe(erwartetZwischenCent);
      expect(Math.round(erg.rabattBetragEuro * 100), `${prozent}% rabatt`).toBe(erwartetGesamtRabattCent);
      expect(Math.round(erg.endsummeEuro * 100), `${prozent}% end`).toBe(erwartetEndCent);
      for (const z of erg.posten) {
        expect(Math.round(z.rabattEuro * 100), `${prozent}% ${z.art}`).toBe(erwarteterZeilenRabattCent);
        expect(Math.round(z.endbetragEuro * 100), `${prozent}% ${z.art} end`).toBe(3333 - erwarteterZeilenRabattCent);
      }
    }
  });

  it("2026-12-21: freimonate nullt alle 4 rabattfähigen Positionen auf 0,00 €", () => {
    const erg = rabatteAufPostenAnwenden(posten326, freimonat, "2027-02", { preisversion: PREISVERSION_2027 });
    expect(erg.zwischensummeEuro).toBe(326);
    expect(erg.rabattBetragEuro).toBe(326);
    expect(erg.endsummeEuro).toBe(0);
    expect(erg.posten.every((p) => p.endbetragEuro === 0)).toBe(true);
  });

  it("2026-12-21: intelligence, creditZusatzpaket, creditNachbuchung, einrichtung, migration, services, sonderposition bleiben unrabattiert", () => {
    const nichtRabattfaehig = [
      { text: "Intelligence Assist", art: "intelligence", betragEuro: 19 },
      { text: "Zusatzcredits", art: "creditZusatzpaket", betragEuro: 15 },
      { text: "KI-Nachbuchung", art: "creditNachbuchung", betragEuro: 29 },
      { text: "Einrichtung", art: "einrichtung", betragEuro: 199 },
      { text: "Migration", art: "migration", betragEuro: 799 },
      { text: "Schulung", art: "services", betragEuro: 249 },
      { text: "Sonderposition", art: "sonderposition", betragEuro: 100 },
    ];
    const gemischt = [...posten326, ...nichtRabattfaehig];
    const erwartetNichtRabattiert = 19 + 15 + 29 + 199 + 799 + 249 + 100;

    const ergProzent = rabatteAufPostenAnwenden(gemischt, pilot20, "2027-02", { preisversion: PREISVERSION_2027 });
    expect(ergProzent.rabattBetragEuro).toBe(65.2);
    expect(ergProzent.endsummeEuro).toBe(260.8 + erwartetNichtRabattiert);
    for (const art of nichtRabattfaehig.map((p) => p.art)) {
      expect(ergProzent.posten.find((p) => p.art === art).rabattEuro).toBe(0);
    }

    const ergFm = rabatteAufPostenAnwenden(gemischt, freimonat, "2027-02", { preisversion: PREISVERSION_2027 });
    expect(ergFm.rabattBetragEuro).toBe(326);
    expect(ergFm.endsummeEuro).toBe(erwartetNichtRabattiert);
    for (const art of nichtRabattfaehig.map((p) => p.art)) {
      expect(ergFm.posten.find((p) => p.art === art).rabattEuro).toBe(0);
    }
  });

  it("2026-12-19 historisch & ohne preisversion: betriebsleiter, addon, support bleiben unrabattiert (100 % Bestandsschutz)", () => {
    for (const opt of [{ preisversion: PREISVERSION_1219 }, { preisversion: PREISVERSION_1211 }, {}]) {
      const ergP = rabatteAufPostenAnwenden(posten326, pilot20, "2027-02", opt);
      expect(ergP.rabattBetragEuro).toBe(17.8);
      expect(ergP.endsummeEuro).toBe(308.2);
      expect(ergP.posten.find((p) => p.art === "betriebsleiter").rabattEuro).toBe(0);
      expect(ergP.posten.find((p) => p.art === "addon").rabattEuro).toBe(0);
      expect(ergP.posten.find((p) => p.art === "support").rabattEuro).toBe(0);

      const ergFm = rabatteAufPostenAnwenden(posten326, freimonat, "2027-02", opt);
      expect(ergFm.rabattBetragEuro).toBe(89);
      expect(ergFm.endsummeEuro).toBe(237);
      expect(ergFm.posten.find((p) => p.art === "betriebsleiter").rabattEuro).toBe(0);
      expect(ergFm.posten.find((p) => p.art === "addon").rabattEuro).toBe(0);
      expect(ergFm.posten.find((p) => p.art === "support").rabattEuro).toBe(0);
    }
  });

  it("vorschauRumpfFuer in aktionenBetreiber übermittelt preisversion 2026-12-21 an SP.rabatteVorschau", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2027-02-15T10:00:00Z"));
      vi.spyOn(SP, "angemeldet").mockReturnValue(true);

      const m27 = mandantBasis({ id: "m-akt-27", name: "Neu 2027 GmbH", preisversion: PREISVERSION_2027, tarif: "basis" });
      const geseheneVersionen = [];
      const spy = vi.spyOn(SP, "rabatteVorschau").mockImplementation(async (rumpf) => {
        geseheneVersionen.push(rumpf.preisversion);
        return rabatteAufPostenAnwenden(rumpf.posten, [...pilot20, ...(rumpf.basisKonditionen || [])], rumpf.abrechnungsMonat, {
          abgeschlosseneMonate: rumpf.abgeschlosseneMonate || [],
          preisversion: rumpf.preisversion,
        });
      });

      let s = dbMit([m27]);
      const akt = aktionenBetreiber({
        db: s, ym: "2027-02", melde() {}, setAusgabe() {}, setDetail() {}, bLog: (x) => x,
        upd: (f) => { s = f(s); },
      });
      await akt.rechnungStellen("m-akt-27");
      expect(spy).toHaveBeenCalledTimes(1);
      expect(geseheneVersionen).toEqual([PREISVERSION_2027]);
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });
});

describe("FB6-05 (3): baueRechnung, rechnungenPruefen, PDF/HTML & 0-€-Schutz", () => {
  it("erzeugt konsistente Rechnung, PDF & Word ohne Doppel-Subtraktion bei Prozentnachlass", () => {
    const m = mandantBasis({
      tarif: "pro",
      preisgestaltung: { jahresvorauszahlung: { ab: "2027-01-01" } },
    });
    const db = dbMit(m);
    const p = preisAnteilig(db, m, "2027-02");
    const posten = postenAusPreisRechnung(p.rechnung, { anteil: p.anteil });
    const basis = basisKonditionenAusPreis(p, "2027-02");
    const erg = rabatteAufPostenAnwenden(posten, [
      ...basis,
      { id: "rk_20", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2027-01-01", gueltigBis: "2027-06-30" },
    ], "2027-02");

    const rg = baueRechnung(db, m, "2027-02", { rabattErgebnis: erg });
    expect(rg.rabattBetrag).toBe(39.8);
    expect(rg.netto).toBe(159.2);
    expect(rg.steuer).toBe(30.25);
    expect(rg.brutto).toBe(189.45);
    expect("fehler" in pruefe(rg, m)).toBe(false);

    const html = rechnungHTML(rg);
    expect(html).toContain(eur(199)); // Zwischensumme vor Rabatt
    expect(html).toContain(eur(39.8)); // Rabatt
    expect(html).toContain("Nettobetrag");
    expect(html).toContain(eur(159.2)); // Netto nach Rabatt
    expect(html).toContain(eur(189.45)); // Brutto

    const pdfBytes = Buffer.from(rechnungPDF(rg)).toString("latin1");
    expect(pdfBytes).toContain("Nettobetrag");
    expect(pdfBytes).toContain("199,00");
    expect(pdfBytes).toContain("159,20");
    expect(pdfBytes).toContain("189,45");
  });

  it("Freimonat setzt Grundtarif auf 0 €, lässt Intelligence unberührt; ohne Intelligence -> 0-€-Schutz", () => {
    const mMitKi = mandantBasis({
      tarif: "pro",
      preisgestaltung: {
        intelligence: { tarif: "plus", ab: "2027-01", zustimmung: { von: "Leitung", datum: "2026-12-20" } },
      },
    });
    const dbKi = dbMit(mMitKi);
    const pKi = preisAnteilig(dbKi, mMitKi, "2027-02");
    const ergKi = rabatteAufPostenAnwenden(postenAusPreisRechnung(pKi.rechnung), [{
      id: "rk_fm", art: "freimonate", status: "aktiv", anzahlMonate: 1, startMonat: "2027-02", gueltigAb: "2027-02-01", gueltigBis: "2027-02-28",
    }], "2027-02");
    const rgKi = baueRechnung(dbKi, mMitKi, "2027-02", { rabattErgebnis: ergKi });
    expect(rgKi.rabattBetrag).toBe(199);
    expect(rgKi.netto).toBe(39);
    expect(istNullEuroRechnung(rgKi)).toBe(false);
    expect("fehler" in pruefe(rgKi, mMitKi)).toBe(false);

    const mOhneKi = mandantBasis({ tarif: "pro" });
    const dbOhne = dbMit(mOhneKi);
    const pOhne = preisAnteilig(dbOhne, mOhneKi, "2027-02");
    const ergOhne = rabatteAufPostenAnwenden(postenAusPreisRechnung(pOhne.rechnung), [{
      id: "rk_fm", art: "freimonate", status: "aktiv", anzahlMonate: 1, startMonat: "2027-02", gueltigAb: "2027-02-01", gueltigBis: "2027-02-28",
    }], "2027-02");
    const rgOhne = baueRechnung(dbOhne, mOhneKi, "2027-02", { rabattErgebnis: ergOhne });
    expect(rgOhne.netto).toBe(0);
    expect(rgOhne.brutto).toBe(0);
    expect(istNullEuroRechnung(rgOhne)).toBe(true);
  });

  it("Aktionspaket auf Enterprise 2026-12-19 verdrängt keinen der 2 Inklusivplätze und passiert rechnungenPruefen", () => {
    const m = mandantBasis({
      tarif: "enterprise",
      pakete: ["sicherheit", "pflege", "industrie"],
      paketZustimmungen: [zustimmung("sicherheit", 79), zustimmung("pflege", 39), zustimmung("industrie", 59)],
    });
    const db = dbMit(m);
    const p = preisAnteilig(db, m, "2027-02");
    const posten = postenAusPreisRechnung(p.rechnung);
    /* Die 2 teuersten berechenbaren Pakete (sicherheit 79 €, industrie 59 €) sind inklusiv; pflege (39 €) wird berechnet. */
    expect(posten.filter((z) => z.art === "paket" && z.inklusiv).map((z) => z.paketId).sort()).toEqual(["industrie", "sicherheit"]);

    /* Aktionspaket auf bereits inklusives industrie verdrängt keinen Inklusivplatz (pflege bleibt 39 €). */
    const ergInkl = rabatteAufPostenAnwenden(posten, [{
      id: "rk_akt_ind", art: "aktionspaket", status: "aktiv", paketId: "industrie", gueltigAb: "2027-01-01", gueltigBis: "2027-04-30", verdrängtInklusivplatz: false,
    }], "2027-02");
    expect(baueRechnung(db, m, "2027-02", { rabattErgebnis: ergInkl }).netto).toBe(418);

    /* Aktionspaket auf berechnetes pflege (39 €) nullt pflege als frei: true und hält beide Inklusivplätze unberührt. */
    const erg = rabatteAufPostenAnwenden(posten, [{
      id: "rk_akt_pfl", art: "aktionspaket", status: "aktiv", paketId: "pflege", gueltigAb: "2027-01-01", gueltigBis: "2027-04-30", verdrängtInklusivplatz: false,
    }], "2027-02");

    const rg = baueRechnung(db, m, "2027-02", { rabattErgebnis: erg });
    expect(rg.netto).toBe(379);
    expect(rg.rabattBetrag).toBe(0);
    const pflPos = rg.positionen.find((z) => z.paketId === "pflege");
    expect(pflPos).toMatchObject({ frei: true, betrag: eur(0), einzel: eur(0) });
    expect(rg.positionen.find((z) => z.paketId === "sicherheit")).toMatchObject({ frei: true, betrag: eur(0) });
    expect(rg.positionen.find((z) => z.paketId === "industrie")).toMatchObject({ frei: true, betrag: eur(0) });
    expect("fehler" in pruefe(rg, m)).toBe(false);
  });

  it("Sonderpreis mit rabattGrund hält Positionssumme == netto + rabattBetrag", () => {
    const m = mandantBasis({
      rabattGrund: 0.1,
      preisgestaltung: {
        sonderpreis: { betrag: 200, bezeichnung: "Rahmenvertrag" },
        intelligence: { tarif: "intelligence", ab: "2027-01", zustimmung: { von: "Leitung", datum: "2026-12-20" } },
      },
    });
    const db = dbMit(m);
    const rg = baueRechnung(db, m, "2027-02");
    expect(rg.netto).toBe(199); // 200 * 0.9 + 19
    expect(rg.rabattBetrag).toBe(20);
    expect(rg.positionen[0].betrag).toBe(eur(200));
    expect("fehler" in pruefe(rg, m)).toBe(false);
  });
});

describe("FB6-05 (4): Aktionen rechnungStellen / rechnungslauf mit aktiver Sitzung", () => {
  it("wendet Server-Rabatte an, unterdrückt 0-€-Rechnung, schützt Alt-Rechnungen und blockt fail-closed bei Fehler", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-02-15T10:00:00Z"));
    vi.spyOn(SP, "angemeldet").mockReturnValue(true);

    const mRab = mandantBasis({ id: "m-rab", name: "Rabatt GmbH" });
    const mFrei = mandantBasis({ id: "m-frei", name: "Freimonat GmbH" });
    const altRg = { nummer: "202701-ALT", mandantId: "m-rab", mandant: "Rabatt GmbH", monat: "2027-01", zeitraum: "Januar 2027", netto: 199, steuer: 37.81, brutto: 236.81 };
    const vorschauSpy = vi.spyOn(SP, "rabatteVorschau").mockImplementation(async (rumpf) => {
      const konditionen = rumpf.mandantId === "m-frei"
        ? [{ id: "rk_fm", art: "freimonate", status: "aktiv", anzahlMonate: 1, startMonat: "2027-02", gueltigAb: "2027-02-01", gueltigBis: "2027-02-28" }]
        : [{ id: "rk_10", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "gesamt", gueltigAb: "2027-01-01", gueltigBis: "2027-12-31" }];
      return rabatteAufPostenAnwenden(rumpf.posten, [...konditionen, ...(rumpf.basisKonditionen || [])], rumpf.abrechnungsMonat, {
        abgeschlosseneMonate: rumpf.abgeschlosseneMonate || [],
      });
    });

    let s = { ...dbMit([mRab, mFrei]), rechnungen: [altRg] };
    const meldungen = [];
    const akt = aktionenBetreiber({
      db: s, ym: "2027-02", melde: (t) => meldungen.push(t), setAusgabe() {}, setDetail() {}, bLog: (x) => x,
      upd: (f) => { s = f(s); },
    });

    await akt.rechnungslauf("2027-02");
    expect(vorschauSpy).toHaveBeenCalledTimes(2);
    expect(s.rechnungen).toHaveLength(2); // altRg + m-rab; m-frei wurde als 0 € übersprungen
    expect(s.rechnungen.find((r) => r.nummer === "202701-ALT")).toEqual(altRg); // historisch unverändert
    const neuRab = s.rechnungen.find((r) => r.mandantId === "m-rab" && r.monat === "2027-02");
    expect(neuRab.netto).toBe(179.1);
    expect(neuRab.rabattBetrag).toBe(19.9);
    expect(meldungen.at(-1)).toMatch(/1 Betrieb.*kostenlos/);

    // Fail-closed: bei Serverfehler keine unrabattierte Rechnung
    vorschauSpy.mockRejectedValueOnce(new Error("Netzwerk getrennt"));
    const akt2 = aktionenBetreiber({
      db: s, ym: "2027-02", melde: (t) => meldungen.push(t), setAusgabe() {}, setDetail() {}, bLog: (x) => x,
      upd: (f) => { s = f(s); },
    });
    await akt2.rechnungStellen("m-frei");
    expect(s.rechnungen).toHaveLength(2);
    expect(meldungen.at(-1)).toMatch(/keine Rechnung erzeugt/);
  });
});
