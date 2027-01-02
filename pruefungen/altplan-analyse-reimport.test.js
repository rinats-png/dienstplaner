/* ==========================================================================
   Altplanimport: Bestands-Konfliktanalyse & Reimport-Idempotenz
   Prüft strikte Trennung von Lesefehlern, bereits im Altplan enthaltenen vs.
   neuen Konflikten, Abweichungen/Auslassungen gegen veröffentlichten Plan,
   ehrliche „nicht beurteilbar“-Meldungen, Schutzregeln und 0-Dubletten-Reimport.
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  altplanVollAnalyse,
  duplikatPruefenSchicht,
  geschuetzteStellen,
  nichtBeurteilbarAus,
  schichtPlanen,
  schichtUebernehmen,
  betriebHash,
} from "../server/lib/import/schichtuebernahme.mjs";
import { ALTPLAN_UPLOAD_AN } from "../server/funktionen/altplan-upload.mjs";

const basisDienstarten = () => ([
  { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", nacht: false },
  { id: "S", kurz: "S", name: "Spät", start: "14:00", ende: "22:00", nacht: false },
  { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", nacht: true },
]);

const basisMandant = (ueber = {}) => ({
  id: "m1",
  name: "Pflege Nord",
  dienstarten: basisDienstarten(),
  einheiten: [{ id: "e1", name: "Station 1" }],
  personen: [
    { id: "p1", vorname: "Anna", nachname: "Test", personalnummer: "101", rolle: "mitarbeiter", einheitId: "e1", status: "aktiv", wochenstunden: 40 },
    { id: "p2", vorname: "Bert", nachname: "Probe", personalnummer: "102", rolle: "mitarbeiter", einheitId: "e1", status: "aktiv", wochenstunden: 40 },
  ],
  abwesenheiten: [],
  anfragen: [],
  abweichungen: {},
  einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 },
  veroeffentlichung: {},
  schichtmodelle: [],
  ...ueber,
});

describe("Altplan-Vollanalyse: 3 getrennte Klassen, Schutz & Auslassungen", () => {
  it("hält ALTPLAN_UPLOAD_AN strikt geschlossen", () => {
    expect(ALTPLAN_UPLOAD_AN).toBe(false);
  });

  it("trennt Lesefehler, bereits bestehende vs. neue Konflikte und Abweichungen samt Auslassungen", () => {
    const von = "2027-06-07";
    const bis = "2027-06-13";
    /* p1 hat bereits eine Ruhezeit-Verletzung (N -> F) im Bestand (muss als bereitsImAltplan erscheinen)
       und einen Dienst in p2, der im Import ausgelassen wird (nie löschen!). */
    const mandant = basisMandant({
      abweichungen: {
        "p1|2027-06-07": "N",
        "p1|2027-06-08": "F",
        "p2|2027-06-09": "F",
      },
      veroeffentlichung: {
        "2027-06": { am: "2027-05-25T10:00:00Z", von: "lt1" },
      },
      anfragen: [
        { id: "t1", typ: "tausch", status: "genehmigt", personId: "p1", partnerId: "p2", datum: "2027-06-10", zielDatum: "2027-06-11" },
      ],
    });
    const pruefung = {
      ok: true,
      hash: "pr-hash-1",
      hinweise: [],
      modelle: [
        { name: "BestandKonflikt", pruefbar: true, laenge: 7, tage: ["N", "F", "S", "F", "F", null, null], befunde: [] },
        { name: "Defekt", pruefbar: false, laenge: 0, tage: [], befunde: [] },
      ],
      zuordnungen: [
        { datensatz: 1, personId: "p1", werte: { modell: "BestandKonflikt", beginn: von, versatz: 0 }, fehler: [], konflikte: [], hinweise: [], befunde: [], erlaubt: ["uebernehmen", "ueberspringen", "klaeren"], vorgabe: "uebernehmen" },
        { datensatz: 2, personId: "p2", werte: { modell: null, beginn: von, versatz: 0 }, fehler: ["Unbekanntes Modell"], konflikte: [], hinweise: [], befunde: [], erlaubt: ["ueberspringen"], vorgabe: "ueberspringen" },
      ],
    };

    const a = altplanVollAnalyse({ mandant, pruefung, von, bis });

    /* 1. Lesefehler strikt getrennt */
    expect(a.lesefehler).toEqual(expect.arrayContaining([
      expect.objectContaining({ ebene: "modell", art: "modell-mit-konflikt" }),
      expect.objectContaining({ ebene: "zuordnung", datensatz: 2, art: "fehler" }),
    ]));

    /* 2. Konflikte im Altplan enthalten bereits im Bestand vorhandene UND neue Konflikte */
    expect(a.altplanKonflikteStatus).toBe("ok");
    expect(a.altplanKonflikteZaehler.bereitsImAltplan).toBeGreaterThan(0);
    expect(a.altplanKonflikteZaehler.gesamt).toBe(a.altplanKonflikteZaehler.bereitsImAltplan + a.altplanKonflikteZaehler.neu);
    expect(a.altplanKonflikte.some((b) => b.istNeu === false && b.imBestand === true && b.art === "ruhezeit")).toBe(true);
    expect(a.altplanKonflikte.some((b) => b.istNeu === true && b.imBestand === false)).toBe(true);

    /* 3. Abweichungen & Schutz gegen veröffentlichten Plan, Auslassungen bewahren p2 */
    expect(a.abweichungenZaehler.geloeschtAusLeer).toBe(0);
    expect(a.abweichungenZaehler.gegenVeroeffentlicht).toBeGreaterThan(0);
    expect(a.abweichungenZaehler.geschuetzt).toBeGreaterThan(0);
    expect(a.auslassungen.anzahl).toBe(1);
    expect(a.auslassungen.personenAnzahl).toBe(1);
    expect(a.auslassungen.geschuetztAnzahl).toBe(1);
    expect(a.auslassungen.beispiele[0]).toEqual({ datum: "2027-06-09", geschuetztGrund: "veroeffentlicht", vorher: "F" });
    expect(a.planStatus).toBe("entwurf");
    expect(a.veroeffentlichterPlanUnveraendert).toBe(true);

    /* 4. Cross-day Tausch (zielDatum 2027-06-11) wird geschützt */
    const schutz = geschuetzteStellen(mandant, von, bis);
    expect(schutz.genehmigteTausche.get("p1")?.has("2027-06-11")).toBe(true);
    expect(schutz.genehmigteTausche.get("p2")?.has("2027-06-11")).toBe(true);
  });

  it("weist fehlende Soll-, Vertrags-, Regel- und Kostengrundlagen direkt als „nicht beurteilbar“ aus", () => {
    const leer = basisMandant({
      einstellungen: {},
      personen: [{ id: "p1", rolle: "mitarbeiter", status: "aktiv" }],
    });
    const nb = nichtBeurteilbarAus(leer);
    const bereiche = nb.map((x) => x.bereich);
    expect(bereiche).toEqual(expect.arrayContaining([
      "sollbesetzung",
      "qualifikationssoll",
      "vertragsdaten",
      "arbeitszeitregeln",
      "kosten_und_zuschlaege",
      "rechtskonformitaet",
    ]));
    for (const eintrag of nb) {
      expect(eintrag.status).toBe("nicht beurteilbar");
      expect(eintrag.grund.length).toBeGreaterThan(5);
    }
  });
});

describe("Reimport-Idempotenz: 0 Dubletten & Schutz bei wiederholtem Import", () => {
  it("erkennt identische Zuordnung bei neuem Dateihash als unverändert (0 Dubletten, bereit=false)", () => {
    const beginn = "2027-07-05";
    const bis = "2027-08-01";
    const mandant = basisMandant({
      schichtmodelle: [{ id: "m-woche", name: "Woche", tage: ["F", "F", "F", "F", "F", "-", "-"] }],
      personen: [
        {
          id: "p1", vorname: "Anna", nachname: "Test", personalnummer: "101", rolle: "mitarbeiter", einheitId: "e1",
          status: "aktiv", wochenstunden: 40,
          schichtmodellZuordnungen: [
            { id: "z-alt", modellId: "m-woche", gueltigAb: beginn, gueltigBis: null, versatz: 0 },
          ],
        },
      ],
    });
    const pruefung = {
      ok: true,
      hash: "pr-reimport",
      hinweise: [],
      modelle: [{ name: "Woche", pruefbar: true, laenge: 7, tage: ["F", "F", "F", "F", "F", "-", "-"], befunde: [] }],
      zuordnungen: [
        { datensatz: 1, personId: "p1", werte: { modell: "Woche", beginn, versatz: 0 }, fehler: [], konflikte: [], hinweise: [], befunde: [], erlaubt: ["uebernehmen", "ueberspringen", "klaeren"], vorgabe: "uebernehmen" },
      ],
    };

    const plan = schichtPlanen({ mandant, pruefung, von: beginn, bis, heute: "2027-06-01", mandantHash: betriebHash(mandant) });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.zaehler).toMatchObject({ modelleNeu: 0, modelleVorhanden: 1, zuordnungenNeu: 0, zuordnungenUnveraendert: 1 });
    expect(plan.plan.personen).toEqual([]);

    /* Normalisierte Duplikatprüfung erkennt undefined vs. 0 als Duplikat */
    expect(duplikatPruefenSchicht({
      schichtmodelle: [],
      personen: [{ schichtmodellZuordnungen: [
        { modellId: "m1", gueltigAb: beginn, gueltigBis: null },
        { modellId: "m1", gueltigAb: beginn, gueltigBis: null, versatz: 0 },
      ] }],
    })).toBe("Zuordnungs-Duplikat");
  });

  it("verweigert bei schichtUebernehmen veraltete planRevision (409) und leeren Reimport (422)", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "centric-w9e6-reimport-"));
    const prevDaten = process.env.CENTRIC_DATEN;
    const prevZustand = process.env.CENTRIC_ZUSTAND;
    const prevAblage = process.env.CENTRIC_ABLAGE;
    try {
      process.env.CENTRIC_DATEN = path.join(dir, "data");
      process.env.CENTRIC_ZUSTAND = path.join(dir, "zustand");
      process.env.CENTRIC_ABLAGE = "dateien";
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });
      const raum = "raum-w9e6";
      const mandant = basisMandant();
      await bestandSchreiben(store, raum, { version: 9, mandanten: [mandant] }, { durch: "Test" });
      const mh = betriebHash(mandant);
      const vorgang = { besitz: { raum, mandantId: "m1" } };

      const rAlt = await schichtUebernehmen({
        store,
        sitzung: { rolle: "leitung", person: "lt1", bestand: raum, mandantId: "m1" },
        vorgang,
        bestaetigung: "h1",
        momentaufnahme: { hash: "h1", mandantHash: mh, dateiHash: "df-neu", plan: { neueModelle: [], personen: [] }, zaehler: {} },
        planRevision: "rev-alt",
        protokolliere: async () => {},
      });
      expect(rAlt.ok).toBe(false);
      expect(rAlt.status).toBe(409);
      expect(rAlt.code).toBe("VORSCHAU_VERALTET");

      const rLeer = await schichtUebernehmen({
        store,
        sitzung: { rolle: "leitung", person: "lt1", bestand: raum, mandantId: "m1" },
        vorgang,
        bestaetigung: "h1",
        momentaufnahme: { hash: "h1", mandantHash: mh, dateiHash: "df-neu", plan: { neueModelle: [], personen: [] }, zaehler: {} },
        protokolliere: async () => {},
      });
      expect(rLeer.ok).toBe(false);
      expect(rLeer.status).toBe(422);
      expect(rLeer.code).toBe("NICHTS_ZU_UEBERNEHMEN");
    } finally {
      if (prevDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = prevDaten;
      if (prevZustand === undefined) delete process.env.CENTRIC_ZUSTAND; else process.env.CENTRIC_ZUSTAND = prevZustand;
      if (prevAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = prevAblage;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("HTTP /api/altplan-vorschau: analyse-Block (3 Klassen, Schutz, Datenschutz, Entwurf)", () => {
  let basis;
  let vorherEnv;
  const setzeEnv = (karte) => {
    for (const [k, v] of Object.entries(karte)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };

  beforeEach(() => {
    basis = mkdtempSync(path.join(tmpdir(), "centric-w9e6-altplan-"));
    vorherEnv = {
      CENTRIC_DATEN: process.env.CENTRIC_DATEN,
      CENTRIC_ZUSTAND: process.env.CENTRIC_ZUSTAND,
      CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
      CENTRIC_BASIS: process.env.CENTRIC_BASIS,
      CENTRIC_ALTPLAN_VORSCHAU: process.env.CENTRIC_ALTPLAN_VORSCHAU,
      CENTRIC_KI_NOTSCHALTER: process.env.CENTRIC_KI_NOTSCHALTER,
    };
    setzeEnv({
      CENTRIC_DATEN: path.join(basis, "data"),
      CENTRIC_ZUSTAND: path.join(basis, "zustand"),
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_PFEFFER: ["Test", "Pfeffer", "Altplan", "Reimport", "123456"].join("-"),
      CENTRIC_BASIS: "https://app.beispiel.test",
      CENTRIC_ALTPLAN_VORSCHAU: "true",
      CENTRIC_KI_NOTSCHALTER: undefined,
    });
  });

  afterEach(() => {
    setzeEnv(vorherEnv);
    rmSync(basis, { recursive: true, force: true });
  });

  it("liefert getrennte lesefehler, altplanKonflikte (Bestand+Neu), abweichungen (Schutz+Auslassungen), nichtBeurteilbar ohne Datenlecks", async () => {
    const { getStore } = await import("../server/lib/ablage.mjs");
    const { bestandSchreiben, bestandLesenStreng } = await import("../server/lib/bestand.mjs");
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    const { default: datenHandler } = await import("../server/funktionen/daten.mjs");
    const { altplanBehandeln } = await import("../server/funktionen/altplan.mjs");
    const { laufenderTag } = await import("../server/lib/planfreigabe.mjs");

    const store = getStore({ name: "centric", consistency: "strong" });
    const raum = "w9e6-raum";
    const heute = laufenderTag();
    const ym = heute.slice(0, 7);
    const d1 = `${ym}-10`;
    const d2 = `${ym}-11`;
    const d3 = `${ym}-12`;

    const bestand = {
      version: 9,
      mandanten: [{
        id: "m1",
        name: "Testklinik",
        dienstarten: basisDienstarten(),
        einheiten: [{ id: "e1", name: "Station A" }],
        personen: [
          { id: "lt1", vorname: "Leitung", nachname: "Eins", personalnummer: "001", rolle: "leitung", bereich: "ALLE", status: "aktiv", wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
          { id: "p1", vorname: "Geheimname", nachname: "Alpha", personalnummer: "PN-998877", rolle: "mitarbeiter", bereich: "ALLE", status: "aktiv", wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
          { id: "p2", vorname: "Zweitname", nachname: "Beta", personalnummer: "102", rolle: "mitarbeiter", bereich: "ALLE", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        ],
        abwesenheiten: [],
        anfragen: [],
        abweichungen: {
          [`p1|${d1}`]: "N",
          [`p1|${d2}`]: "F",
          [`p2|${d2}`]: "F",
        },
        einstellungen: {},
        veroeffentlichung: { [ym]: { am: `${ym}-01T08:00:00Z`, von: "lt1" } },
        schichtmodelle: [],
      }],
    };
    await bestandSchreiben(store, raum, bestand, { durch: "Test" });
    const vorherRaw = JSON.stringify((await bestandLesenStreng(store, raum)).bestand);

    const code = "W9E6-LLLL-0001";
    await kontoSchreiben(store, ablageSchluessel(code), {
      name: "Leitung Test", bestand: raum, rolle: "leitung", person: "lt1", betrieb: 0, mandantId: "m1",
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const loginResp = await datenHandler(new Request("https://app.beispiel.test/api/anmelden", {
      method: "POST",
      headers: { host: "app.beispiel.test", origin: "https://app.beispiel.test", "content-type": "application/json", "x-forwarded-for": "10.9.1.1" },
      body: JSON.stringify({ zugangscode: code }),
    }), {});
    const loginJson = await loginResp.json();
    expect(loginJson.token, JSON.stringify(loginJson)).toBeTruthy();

    const req = new Request("https://app.beispiel.test/api/altplan-vorschau", {
      method: "POST",
      headers: {
        host: "app.beispiel.test",
        "content-type": "application/json",
        origin: "https://app.beispiel.test",
        authorization: `Bearer ${loginJson.token}`,
        "x-forwarded-for": "10.9.1.2",
      },
      body: JSON.stringify({
        tabelle: [
          ["Personalnummer", "Datum", "Kürzel"],
          ["PN-998877", d1, "N"],
          ["PN-998877", d2, "F"],
          ["PN-998877", d3, "UNBEK_XYZ"],
          ["PN-000000", d3, "F"],
          ["PN-998877", d3, "Urlaub"],
        ],
      }),
    });

    const resp = await altplanBehandeln(req);
    expect(resp.status).toBe(200);
    const body = await resp.json();
    expect(body.status).toBe("ok");
    expect(body.analyse).toBeDefined();

    const a = body.analyse;
    expect(a.planStatus).toBe("entwurf");
    expect(a.veroeffentlichterPlanUnveraendert).toBe(true);
    expect(a.lesefehler).toMatchObject({ unbekanntKuerzel: 1, unbekanntePerson: 1 });
    expect(a.altplanKonflikteStatus).toBe("ok");
    expect(a.altplanKonflikteZaehler.bereitsImAltplan).toBeGreaterThan(0);
    expect(a.altplanKonflikte.some((b) => b.istNeu === false && b.imBestand === true && b.art === "ruhezeit")).toBe(true);
    expect(a.abweichungenZaehler.geloeschtAusLeer).toBe(0);
    expect(a.auslassungen.anzahl).toBe(1);
    expect(a.auslassungen.beispiele[0]).toEqual({ datum: d2, geschuetztGrund: "veroeffentlicht", vorher: "F" });
    expect(a.nichtBeurteilbar.map((x) => x.bereich)).toEqual(expect.arrayContaining([
      "sollbesetzung", "vertragsdaten", "arbeitszeitregeln", "kosten_und_zuschlaege", "abwesenheitsarten",
    ]));

    /* Datenschutz: keine Klarnamen, keine Personalnummern, kein unbekanntes Rohkürzel in analyse */
    const analyseJson = JSON.stringify(a);
    expect(analyseJson).not.toContain("Geheimname");
    expect(analyseJson).not.toContain("Zweitname");
    expect(analyseJson).not.toContain("UNBEK_XYZ");
    expect(analyseJson).not.toContain("PN-998877");

    /* Veröffentlichter Bestand unverändert (nur lesende Vorschau) */
    const nachherRaw = JSON.stringify((await bestandLesenStreng(store, raum)).bestand);
    expect(nachherRaw).toBe(vorherRaw);
  });
});
