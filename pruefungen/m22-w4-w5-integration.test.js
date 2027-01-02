/* ==========================================================================
   M22 W4+W5 Integration — Gemeinsame Einhängepunkte, Alias-Dedup & Shadow-Mode

   Prüft:
     1. SSOT-Konstanten: GESETZLICHE_PFLICHTFUNKTIONEN & FUNKTIONEN_2027_MINDESTTARIF
        sind identische Referenzen aus server/lib/preise.mjs (kein Drift).
     2. Dynamische Folgeversionen >= 2026-12-21 in preise.mjs:funktionErlaubtFuerBetrieb
        (inkl. Vorrang expliziter v.funktionen-Einträge).
     3. paketPosten & preisRechnen: Alias-Deduplizierung (pflege/pflegeeinrichtungen = 49 €,
        klinik/krankenhaus = 149 €) und ov.paketPreise über kanonischen Alias.
     4. modulGebucht / modulAktiv / modulZustand: bidirektionaler Alias + Kündigung.
     5. rechte.mjs:891 (bestandFuerAntwort): sichtPersonalansatz für enterprise,
        corporate und individual (nicht basis/pro/nicht-leitung).
     6. daten.mjs Endpunkte: Default Shadow-Mode ("protokoll" erlaubt + Header
        x-centric-tarif-pruefung: waere-blockiert) vs. "strikt" (403 neutral),
        serverseitiges modus: "entfernen" (Client-Payload ignoriert), R6 für
        betriebsrat frei, planer-auto.mjs direkt & über HTTP.
   ========================================================================== */
// zeit-ok: Uhr fest (fake timers, nur Date) im Handler-Block.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { einsatzOptInEinstellungen } from "./hilfen/einsatzauswertung-optin.mjs";
import {
  PREISVERSION_2027,
  FUNKTIONEN_2027_MINDESTTARIF as PREISE_F2027,
  GESETZLICHE_PFLICHTFUNKTIONEN as PREISE_GESETZLICH,
  funktionErlaubtFuerBetrieb,
  paketPosten,
  preisCacheAktualisieren,
  preisCacheInvalidieren,
  preisRechnen,
  preisversion,
} from "../server/lib/preise.mjs";
import {
  FUNKTIONEN_2027_MINDESTTARIF as TZ_F2027,
  GESETZLICHE_PFLICHTFUNKTIONEN as TZ_GESETZLICH,
  TARIF_FEHLERCODES,
  pruefeTarifZugriff,
} from "../server/lib/tarifzugriff.mjs";
import { kundenOverrideFuerTarifpruefung, preisverwaltungVertragKey } from "../server/lib/preisverwaltung.mjs";
import { modulAktiv, modulGebucht, modulZustand } from "../server/lib/branchenmodule.mjs";
import { bestandFuerAntwort } from "../server/lib/rechte.mjs";
import { BETREIBER_LEER } from "../src/lib/fachlogik.js";
import { VERSION } from "../src/migration.js";

const HEUTE = "2027-01-15";
const JETZT_ISO = "2027-01-15T09:00:00.000Z";

const betreiber = {
  ...BETREIBER_LEER,
  firma: "Synth Integration GmbH",
  anschrift: "Musterstraße 1\n00000 Prüfstadt",
  ustId: "DE000000000",
  iban: "DE00000000000000000000",
  steuersatz: 19,
  zahlungsziel: 14,
};

const person = (id, rolle = "mitarbeiter", einheitId = "e1") => ({
  id,
  vorname: "V",
  nachname: `N${id}`,
  rolle,
  bereich: "ALLE",
  status: "aktiv",
  geburtstag: "1985-01-01",
  qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId }],
});

const basisMandant = (extra = {}) => ({
  id: "m1",
  name: "W4W5 Testbetrieb",
  branche: "pflege",
  status: "aktiv",
  seit: "2026-10-01",
  kontakt: "kontakt@example.invalid",
  anschrift: "Testweg 1\n00000 Prüfstadt",
  tarif: "basis",
  preisversion: PREISVERSION_2027,
  preisversionZustimmungen: [],
  rabattGrund: 0,
  pakete: [],
  paketZustimmungen: [],
  paketGrundlage: [],
  preisgestaltung: {},
  standorte: [{ id: "s1", name: "Hauptsitz" }],
  einheiten: [{ id: "e1", name: "Bereich 1", standortId: "s1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
  qualifikationen: [],
  zyklus: { tage: ["F", "-", "-", "-", "-", "-", "-"] },
  anker: "2026-01-05",
  einstellungen: { ruhezeit: 11, maxFolge: 6, ...einsatzOptInEinstellungen() },
  personen: [person("l1", "leitung"), person("br1", "betriebsrat")],
  abweichungen: {},
  abwesenheiten: [],
  erfassung: {},
  einstempeln: {},
  anfragen: [],
  nachrichten: [],
  bestaetigungen: [],
  protokoll: [],
  ...extra,
});

const dbMit = (m) => ({ version: VERSION, stand: 1, betreiber, tarife: [], protokoll: [], rechnungen: [], mandanten: [m] });

describe("SSOT-Konstanten & dynamische Folgeversionen (preise.mjs ↔ tarifzugriff.mjs)", () => {
  afterEach(() => {
    preisCacheInvalidieren();
  });

  it("exportiert dieselben Referenzen für gesetzliche Pflicht- und 2027-Mindesttariffunktionen", () => {
    expect(TZ_GESETZLICH).toBe(PREISE_GESETZLICH);
    expect(TZ_F2027).toBe(PREISE_F2027);
  });

  it("wendet FUNKTIONEN_2027_MINDESTTARIF auf dynamische Folgeversionen >= 2026-12-21 an und respektiert explizite v.funktionen", () => {
    const vBasis = structuredClone(preisversion(PREISVERSION_2027));
    vBasis.funktionen = { T6: "enterprise", R7: "basis", R8: "basis" };
    preisCacheAktualisieren({
      versionen: {
        "2027-04-01": { status: "aktiv", gueltigAb: "2027-04-01", daten: vBasis },
      },
      aktivVersionId: "2027-04-01",
    });
    const basis = { tarif: "basis", pakete: [] };
    const pro = { tarif: "pro", pakete: [] };
    const ent = { tarif: "enterprise", pakete: [] };

    expect(funktionErlaubtFuerBetrieb("2027-04-01", basis, "lohnvorbereitung", { stichtag: "2027-04-15" })).toBe(false);
    expect(funktionErlaubtFuerBetrieb("2027-04-01", pro, "lohnvorbereitung", { stichtag: "2027-04-15" })).toBe(true);
    expect(funktionErlaubtFuerBetrieb("2027-04-01", basis, "R7", { stichtag: "2027-04-15" })).toBe(true);
    // Expliziter Eintrag T6: "enterprise" in der dynamischen Version hat Vorrang vor Fallback T6: "pro".
    expect(funktionErlaubtFuerBetrieb("2027-04-01", pro, "T6", { stichtag: "2027-04-15" })).toBe(false);
    expect(funktionErlaubtFuerBetrieb("2027-04-01", ent, "T6", { stichtag: "2027-04-15" })).toBe(true);
  });

  it("prueft bidirektionale Alias-Kuendigungen in funktionErlaubtFuerBetrieb und laesst R15 fuer betriebsrat frei", () => {
    const pflegeGekuendigt = {
      tarif: "basis",
      pakete: ["pflegeeinrichtungen"],
      preisgestaltung: {
        paketKuendigungen: { pflege: { bis: "2026-12", zum: "2027-01", von: "Betreiber", datum: "2026-12-15" } },
      },
    };
    expect(funktionErlaubtFuerBetrieb(PREISVERSION_2027, pflegeGekuendigt, "fachkraftquote", { stichtag: "2026-12-31" })).toBe(true);
    expect(funktionErlaubtFuerBetrieb(PREISVERSION_2027, pflegeGekuendigt, "fachkraftquote", { stichtag: "2027-01-01" })).toBe(false);

    const klinikGekuendigt = {
      tarif: "basis",
      pakete: ["krankenhaus"],
      preisgestaltung: {
        paketKuendigungen: { klinik: { bis: "2026-12", zum: "2027-01", von: "Betreiber", datum: "2026-12-15" } },
      },
    };
    expect(funktionErlaubtFuerBetrieb(PREISVERSION_2027, klinikGekuendigt, "fachkraftquote", { stichtag: "2026-12-31" })).toBe(true);
    expect(funktionErlaubtFuerBetrieb(PREISVERSION_2027, klinikGekuendigt, "fachkraftquote", { stichtag: "2027-01-01" })).toBe(false);

    const r15BR = pruefeTarifZugriff({
      betrieb: basisMandant({ tarif: "basis", preisversion: PREISVERSION_2027 }),
      funktionsNr: "R15",
      stichtag: HEUTE,
      rolle: "betriebsrat",
      durchsetzung: "strikt",
    });
    expect(r15BR.erlaubt).toBe(true);
    expect(r15BR.status).toBe(200);
  });
});

describe("paketPosten & preisRechnen — Alias-Deduplizierung & ov.paketPreise", () => {
  const v2027 = preisversion(PREISVERSION_2027);

  it("berechnet alias-identische Pakete nur einmal (pflege/pflegeeinrichtungen = 49 €, klinik/krankenhaus = 149 €)", () => {
    const p1 = paketPosten(v2027, ["pflege", "pflegeeinrichtungen"]);
    expect(p1).toHaveLength(1);
    expect(p1[0].betrag).toBe(49);

    const p2 = paketPosten(v2027, ["pflegeeinrichtungen", "pflege"]);
    expect(p2).toHaveLength(1);
    expect(p2[0].betrag).toBe(49);

    const k1 = paketPosten(v2027, ["klinik", "krankenhaus"]);
    expect(k1).toHaveLength(1);
    expect(k1[0].betrag).toBe(149);

    const kp = paketPosten(v2027, ["krankenhaus", "pflegeeinrichtungen", "pflege"]);
    const summe = kp.reduce((a, p) => a + p.betrag, 0);
    expect(summe).toBe(149);
    expect(kp.filter((p) => p.betrag > 0)).toHaveLength(1);
  });

  it("wendet ov.paketPreise in preisRechnen über kanonischen Alias an (exakter Schlüssel hat Vorrang)", () => {
    const rAlias = preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: 1,
      standorte: 1,
      pakete: ["pflege"],
      override: { paketPreise: { pflegeeinrichtungen: 39 } },
    });
    expect(rAlias.posten.find((p) => p.art === "paket")?.betrag).toBe(39);

    const rDedup = preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: 1,
      standorte: 1,
      pakete: ["pflege", "pflegeeinrichtungen"],
      override: { paketPreise: { pflege: 35, pflegeeinrichtungen: 39 } },
    });
    const paketPostenListe = rDedup.posten.filter((p) => p.art === "paket");
    expect(paketPostenListe).toHaveLength(1);
    expect(paketPostenListe[0].betrag).toBe(35);

    const rKlinik = preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: 1,
      standorte: 1,
      pakete: ["klinik"],
      override: { paketPreise: { krankenhaus: 119 } },
    });
    expect(rKlinik.posten.find((p) => p.art === "paket")?.betrag).toBe(119);
  });
});

describe("branchenmodule.mjs — modulGebucht Alias & Kündigung", () => {
  it("erkennt Aliase (pflegeeinrichtungen ↔ pflege, krankenhaus ↔ klinik) und Kündigung über jeden Alias", () => {
    const pflegeAlias = basisMandant({
      pakete: ["pflegeeinrichtungen"],
      einstellungen: { branchenmodule: { bereichsplan: { an: true, eingeschaltetAm: "2026-12-01T00:00:00Z" } } },
    });
    expect(modulGebucht(pflegeAlias, "bereichsplan", undefined, "2026-12-31")).toBe(true);
    expect(modulAktiv(pflegeAlias, "bereichsplan", undefined, undefined, "2026-12-31")).toBe(true);
    expect(modulZustand(pflegeAlias, "bereichsplan")).toBe("an");

    const pflegeGekuendigtViaKanon = {
      ...pflegeAlias,
      preisgestaltung: {
        paketKuendigungen: { pflege: { bis: "2026-12", zum: "2027-01", von: "Betreiber", datum: "2026-12-15" } },
      },
    };
    expect(modulGebucht(pflegeGekuendigtViaKanon, "bereichsplan", undefined, "2026-12-31")).toBe(true);
    expect(modulGebucht(pflegeGekuendigtViaKanon, "bereichsplan", undefined, "2027-01-01")).toBe(false);
    expect(modulAktiv(pflegeGekuendigtViaKanon, "bereichsplan", undefined, undefined, "2027-01-01")).toBe(false);

    const klinikKanon = basisMandant({
      pakete: ["klinik"],
      preisgestaltung: {
        paketKuendigungen: { krankenhaus: { bis: "2026-12", zum: "2027-01", von: "Betreiber", datum: "2026-12-15" } },
      },
      einstellungen: { branchenmodule: { geteilterdienst: { an: true, eingeschaltetAm: "2026-12-01T00:00:00Z" } } },
    });
    expect(modulGebucht(klinikKanon, "geteilterdienst", undefined, "2026-12-31")).toBe(true);
    expect(modulGebucht(klinikKanon, "geteilterdienst", undefined, "2027-01-01")).toBe(false);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(JETZT_ISO));
      expect(modulZustand(klinikKanon, "geteilterdienst")).toBe("nicht-gebucht");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("rechte.mjs:891 — sichtPersonalansatz für enterprise, corporate & individual", () => {
  it.each([
    ["basis", "leitung", undefined],
    ["pro", "leitung", undefined],
    ["enterprise", "leitung", true],
    ["corporate", "leitung", true],
    ["individual", "leitung", true],
    ["corporate", "planer", undefined],
    ["individual", "betriebsrat", undefined],
  ])("Tarif %s + Rolle %s → sichtPersonalansatz=%s", (tarif, rolle, erwartet) => {
    const m = basisMandant({ tarif, preisversion: PREISVERSION_2027 });
    const bestand = dbMit(m);
    const out = bestandFuerAntwort(bestand, { rolle, mandantId: "m1", betrieb: 0, person: rolle === "leitung" ? "l1" : "br1" });
    expect(out.mandanten[0].sichtPersonalansatz).toBe(erwartet);
  });
});

describe("daten.mjs & planer-auto.mjs — Shadow-Mode (protokoll) vs. strikt (403 neutral)", () => {
  const WIRT = "127.0.0.1:3000";
  const RAUM = "m22-w4w5-int";
  let wurzel;
  let laden;
  let daten;
  let B;
  let TL;
  let TP;
  let TBR;
  let nr = 0;
  let origDurchsetzung;
  let origLohnarten;

  beforeAll(async () => {
    origDurchsetzung = process.env.CENTRIC_TARIFDURCHSETZUNG;
    origLohnarten = process.env.CENTRIC_LOHNARTEN_EDITOR;
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-m22-w4w5-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-m22-w4w5-nur-zum-pruefen-0123456789";
    process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
    delete process.env.CENTRIC_TARIFDURCHSETZUNG;

    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    daten = (await import("../server/funktionen/daten.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(JETZT_ISO));

    await B.bestandSchreiben(laden(), RAUM, dbMit(basisMandant({
      tarif: "basis",
      preisversion: PREISVERSION_2027,
      personen: [person("l1", "leitung"), person("pl1", "planer"), person("br1", "betriebsrat")],
      betriebsmittel: [{ id: "bm1", name: "Funkgerät", art: "geraet", kennung: "FG-1" }],
      einstellungen: {
        ruhezeit: 11,
        maxFolge: 6,
        ...einsatzOptInEinstellungen(),
        kiSteuerung: {
          betrieb: { an: true, am: "2026-12-10T09:00:00.000Z", vonRolle: "leitung", vonPerson: "l1" },
          betriebsratFrage: { antwort: "nein", am: "2026-12-10T09:00:00.000Z", vonRolle: "leitung", vonPerson: "l1" },
          funktionen: { F13: { an: true, am: "2026-12-10T09:00:00.000Z", vonRolle: "leitung", vonPerson: "l1" } },
          planerSchalter: { an: true, am: "2026-12-10T09:00:00.000Z", vonRolle: "leitung", vonPerson: "l1" },
          planerModus: { modus: "automatisch", am: "2026-12-10T09:00:00.000Z", vonRolle: "leitung", vonPerson: "l1" },
        },
      },
    })), { durch: "Pruefung" });

    const codeL = "W4W5-L001-0001";
    await kontoSchreiben(laden(), ablageSchluessel(codeL), {
      name: "Leitung", bestand: RAUM, rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", angelegt: "2026-01-01T00:00:00.000Z",
    });
    const codeP = "W4W5-P001-0001";
    await kontoSchreiben(laden(), ablageSchluessel(codeP), {
      name: "Planung", bestand: RAUM, rolle: "planer", person: "pl1", betrieb: 0, mandantId: "m1", angelegt: "2026-01-01T00:00:00.000Z",
    });
    const codeBR = "W4W5-BR01-0001";
    await kontoSchreiben(laden(), ablageSchluessel(codeBR), {
      name: "BR", bestand: RAUM, rolle: "betriebsrat", person: "br1", betrieb: 0, mandantId: "m1", angelegt: "2026-01-01T00:00:00.000Z",
    });
    TL = (await anfrage("/api/anmelden", { rumpf: { zugangscode: codeL } })).token;
    TP = (await anfrage("/api/anmelden", { rumpf: { zugangscode: codeP } })).token;
    TBR = (await anfrage("/api/anmelden", { rumpf: { zugangscode: codeBR } })).token;
  }, 120000);

  afterEach(() => {
    delete process.env.CENTRIC_TARIFDURCHSETZUNG;
  });

  afterAll(async () => {
    vi.useRealTimers();
    if (origDurchsetzung === undefined) delete process.env.CENTRIC_TARIFDURCHSETZUNG;
    else process.env.CENTRIC_TARIFDURCHSETZUNG = origDurchsetzung;
    if (origLohnarten === undefined) delete process.env.CENTRIC_LOHNARTEN_EDITOR;
    else process.env.CENTRIC_LOHNARTEN_EDITOR = origLohnarten;
    preisCacheInvalidieren();
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.99.2.${nr % 250}` };
    if (methode !== "GET") kopf["content-type"] = "application/json";
    if (token) kopf.authorization = `Bearer ${token}`;
    const res = await daten(new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers: kopf,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
    }), {});
    const roh = await res.text();
    let d = {};
    try { d = JSON.parse(roh); } catch { /* leer */ }
    return { ...d, status: res.status, httpStatus: res.status, headers: res.headers, roh };
  };

  it("PUT /api/bestand (T6): Default Shadow-Mode erlaubt + markiert waere-blockiert; strikt blockiert trotz Fake-modus; echtes Entfernen bleibt erlaubt", async () => {
    const g1 = await anfrage("/api/bestand", { methode: "GET", token: TL });
    const b1 = JSON.parse(JSON.stringify(g1.bestand));
    b1.mandanten[0].betriebsmittel.push({ id: "bm2", name: "Schlüssel", art: "schluessel", kennung: "S-2" });

    // Default = "protokoll" (Shadow-Mode)
    const rShadow = await anfrage("/api/bestand", {
      methode: "PUT",
      token: TL,
      rumpf: { bestand: b1, etag: g1.etag, durch: "Pruefung" },
    });
    expect(rShadow.status, rShadow.roh).toBe(200);
    expect(rShadow.headers.get("x-centric-tarif-pruefung")).toBe("waere-blockiert");

    // "strikt": Hinzufügen wird trotz clientseitigem Fake-modus: "entfernen" mit 403 neutral abgewiesen
    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    const g2 = await anfrage("/api/bestand", { methode: "GET", token: TL });
    const b2 = JSON.parse(JSON.stringify(g2.bestand));
    b2.mandanten[0].betriebsmittel.push({ id: "bm3", name: "Fahrzeug", art: "fahrzeug", kennung: "F-3" });
    const rStrikt = await anfrage("/api/bestand", {
      methode: "PUT",
      token: TL,
      rumpf: { bestand: b2, etag: g2.etag, modus: "entfernen", durch: "Pruefung" },
    });
    expect(rStrikt.status, rStrikt.roh).toBe(403);
    expect(rStrikt.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
    expect(rStrikt.ok).toBe(false);
    expect(rStrikt.roh).not.toContain("m1"); // kollision-ok: fester Testschlüssel-Vergleich auf striktem Fehlerobjekt

    // "strikt": echtes serverseitiges Entfernen bleibt erlaubt
    const b3 = JSON.parse(JSON.stringify(g2.bestand));
    b3.mandanten[0].betriebsmittel = [b3.mandanten[0].betriebsmittel[0]];
    const rEntfernen = await anfrage("/api/bestand", {
      methode: "PUT",
      token: TL,
      rumpf: { bestand: b3, etag: g2.etag, durch: "Pruefung" },
    });
    expect(rEntfernen.status, rEntfernen.roh).toBe(200);
  });

  it("POST /api/lohnarten (S6): Shadow-Mode erlaubt + Header; strikt blockiert mit 403 neutral", async () => {
    const { LOHNARTEN_STD } = await import("../server/lib/lohnrechnung.mjs");
    const lohnarten = Object.fromEntries(Object.entries(LOHNARTEN_STD).map(([k, v]) => [
      k,
      { nr: k === "grund" ? "2000" : v.nr, text: v.text, quelle: "Lohnbüro-Test (erfunden)" },
    ]));

    const rShadow = await anfrage("/api/lohnarten", { token: TL, rumpf: { lohnarten } });
    expect(rShadow.status, rShadow.roh).toBe(200);
    expect(rShadow.headers.get("x-centric-tarif-pruefung")).toBe("waere-blockiert");

    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    const rStrikt = await anfrage("/api/lohnarten", { token: TL, rumpf: { lohnarten } });
    expect(rStrikt.status, rStrikt.roh).toBe(403);
    expect(rStrikt.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
    expect(rStrikt.ok).toBe(false);
  });

  it("GET /api/br-auswertung (R6): bleibt für betriebsrat auch auf basis im strikt-Modus frei", async () => {
    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    const r = await anfrage("/api/br-auswertung", { methode: "GET", token: TBR });
    expect(r.httpStatus).not.toBe(403);
    expect([200, 202]).toContain(r.httpStatus);
  });

  it("POST /api/monatsabschluss (S4) & POST /api/planer-auto-ausloesen (R12): Shadow-Mode vs. strikt", async () => {
    const maShadow = await anfrage("/api/monatsabschluss", { token: TL, rumpf: { aktion: "abschliessen", monat: "2026-12" } });
    expect(maShadow.status).not.toBe(403);
    expect(maShadow.headers.get("x-centric-tarif-pruefung")).toBe("waere-blockiert");

    const paShadow = await anfrage("/api/planer-auto-ausloesen", { token: TL, rumpf: { ym: "2027-02" } });
    expect(paShadow.status).not.toBe(403);
    expect(paShadow.headers.get("x-centric-tarif-pruefung")).toBe("waere-blockiert");

    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    const maStrikt = await anfrage("/api/monatsabschluss", { token: TL, rumpf: { aktion: "abschliessen", monat: "2026-12" } });
    expect(maStrikt.status, maStrikt.roh).toBe(403);
    expect(maStrikt.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);

    const paStrikt = await anfrage("/api/planer-auto-ausloesen", { token: TL, rumpf: { ym: "2027-02" } });
    expect(paStrikt.status, paStrikt.roh).toBe(403);
    expect(paStrikt.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
  });

  it("PUT /api/bestand (R15): blockiert alle realen Aktivierungs-/Entsperr-Wege im strikt-Modus und markiert sie im Shadow-Mode", async () => {
    const store = laden();
    const basisKi = {
      betriebsratFrage: { antwort: "nein", am: "2026-12-10T09:00:00.000Z", vonRolle: "leitung", vonPerson: "l1" },
      betrieb: { an: false, am: "2026-12-10T09:00:00.000Z", vonRolle: "leitung", vonPerson: "l1" },
      funktionen: { F13: { an: false, am: "2026-12-10T09:00:00.000Z", vonRolle: "leitung", vonPerson: "l1" } },
      planerSchalter: { an: false, am: "2026-12-10T09:00:00.000Z", vonRolle: "leitung", vonPerson: "l1" },
      leitungPause: { aktiv: true, nr: 1, am: "2026-12-10T09:00:00.000Z", vonRolle: "leitung", vonPerson: "l1" },
      systemSperre: { aktiv: true, nr: 1, am: "2026-12-10T09:00:00.000Z", vonRolle: "system", vonPerson: null },
    };
    const dbAlt = await B.bestandLesen(store, RAUM);
    const altKiSicherung = structuredClone(dbAlt.bestand.mandanten[0].einstellungen.kiSteuerung);
    await B.bestandSchreiben(store, RAUM, {
      ...dbAlt.bestand,
      mandanten: [{ ...dbAlt.bestand.mandanten[0], einstellungen: { ...dbAlt.bestand.mandanten[0].einstellungen, kiSteuerung: basisKi } }],
    }, { durch: "Pruefung", erwarteterStand: dbAlt.stand });

    const faelle = [
      ["betrieb.an: true", (ki) => { ki.betrieb = { an: true }; }],
      ["funktionen.F13.an: true", (ki) => { ki.funktionen = { F13: { an: true } }; }],
      ["planerSchalter.an: true", (ki) => { ki.planerSchalter = { an: true }; }],
      ["leitungPause.aktiv: false", (ki) => { ki.leitungPause = { aktiv: false, am: basisKi.leitungPause.am, nr: basisKi.leitungPause.nr }; }],
      ["systemSperre.aktiv: false", (ki) => { ki.systemSperre = { aktiv: false, am: basisKi.systemSperre.am, nr: basisKi.systemSperre.nr }; }],
    ];

    try {
      for (const [name, mutiere] of faelle) {
        process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
        const g = await anfrage("/api/bestand", { methode: "GET", token: TL });
        const b = JSON.parse(JSON.stringify(g.bestand));
        mutiere(b.mandanten[0].einstellungen.kiSteuerung);
        const rStrikt = await anfrage("/api/bestand", { methode: "PUT", token: TL, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
        expect(rStrikt.status, `${name} strikt: ${rStrikt.roh}`).toBe(403);
        expect(rStrikt.code, name).toBe(TARIF_FEHLERCODES.INTELLIGENCE_NICHT_GEBUCHT);

        delete process.env.CENTRIC_TARIFDURCHSETZUNG;
        const rShadow = await anfrage("/api/bestand", { methode: "PUT", token: TL, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
        expect(rShadow.status, `${name} shadow: ${rShadow.roh}`).toBe(200);
        expect(rShadow.headers.get("x-centric-tarif-pruefung"), name).toBe("waere-blockiert");

        // Zustand vor nächstem Fall zurücksetzen
        const cur = await B.bestandLesen(store, RAUM);
        await B.bestandSchreiben(store, RAUM, {
          ...cur.bestand,
          mandanten: [{ ...cur.bestand.mandanten[0], einstellungen: { ...cur.bestand.mandanten[0].einstellungen, kiSteuerung: basisKi } }],
        }, { durch: "Pruefung", erwarteterStand: cur.stand });
      }
    } finally {
      const cur = await B.bestandLesen(store, RAUM);
      await B.bestandSchreiben(store, RAUM, {
        ...cur.bestand,
        mandanten: [{ ...cur.bestand.mandanten[0], einstellungen: { ...cur.bestand.mandanten[0].einstellungen, kiSteuerung: altKiSicherung } }],
      }, { durch: "Pruefung", erwarteterStand: cur.stand });
    }
  });

  it("kundenOverrideFuerTarifpruefung wirkt fuer planer im eigenen Mandanten (R12) ohne Sitzungs-Spoofing & fail-closed bei Store-Fehler", async () => {
    const store = laden();
    const key = preisverwaltungVertragKey(RAUM, "m1");
    await store.setJSON(key, { aktuell: { gueltigAb: "2027-01-01", gueltigBis: "2027-12-31", funktionsumfang: { R12: true } } });
    try {
      const ov = await kundenOverrideFuerTarifpruefung(store, { raum: RAUM, mandantId: "m1" });
      expect(ov.ok).toBe(true);
      expect(ov.vertrag.aktuell.funktionsumfang.R12).toBe(true);

      process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
      const rPlaner = await anfrage("/api/planer-auto-ausloesen", { token: TP, rumpf: { ym: "2027-02" } });
      expect(rPlaner.status, rPlaner.roh).toBe(202);

      // Negativtest: Store-Fehler beim Override-Lesen → fail-closed 503
      const kaputterStore = { get: async () => { throw new Error("io-fehler"); } };
      const ovFehler = await kundenOverrideFuerTarifpruefung(kaputterStore, { raum: RAUM, mandantId: "m1" });
      expect(ovFehler.ok).toBe(false);
      expect(ovFehler.status).toBe(503);
    } finally {
      await store.delete(key);
    }
  });

  it("W-OP-48: Shadow-Telemetrie, 503-Propagierung bei monatsabschluss-ohne-sperre sowie M2/M3/S6/S11/R16/F8-Routenabdeckung", async () => {
    const TW = await import("../server/lib/tarif-weg.mjs");
    TW.tarifShadowZuruecksetzen();

    // 1. Default Shadow-Mode (protokoll) auf bisher unverdrahteten Routen: /api/objektbericht (M3) & /api/wachbuch (M2)
    //    Hinweis: m1 hat das Modul objektbericht/wachbuch nicht aktiviert, daher liefert die nachgelagerte Modulprüfung 403
    //    (aber NICHT den Tarifcode PAKET_NICHT_GEBUCHT), während der Shadow-Header `waere-blockiert` gesetzt ist.
    const objShadow = await anfrage("/api/objektbericht?objekt=o1&von=2027-01-01&bis=2027-01-02", { methode: "GET", token: TL });
    expect(objShadow.code).not.toBe(TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT);
    expect(objShadow.headers.get("x-centric-tarif-pruefung")).toBe("waere-blockiert");
    expect(TW.tarifShadowZaehler()["M3|PAKET_NICHT_GEBUCHT|basis"]).toBeGreaterThanOrEqual(1);

    const wbShadow = await anfrage("/api/wachbuch", {
      token: TL,
      rumpf: { datum: HEUTE, uhrzeit: "08:00", objektId: "o1", art: "kontrollgang", text: "Test" },
    });
    expect(wbShadow.code).not.toBe(TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT);
    expect(wbShadow.headers.get("x-centric-tarif-pruefung")).toBe("waere-blockiert");
    expect(TW.tarifShadowZaehler()["M2|PAKET_NICHT_GEBUCHT|basis"]).toBeGreaterThanOrEqual(1);

    // /api/lohnfreigabe-recht (S6): echte 2FA-Sitzung → Shadow-Mode erlaubt Durchlass + Header; strikt blockiert (nutzen=403, erteilen:false=entfernen erlaubt Durchlass)
    const origLf = process.env.CENTRIC_LOHN_FREIGABE_PERSON;
    process.env.CENTRIC_LOHN_FREIGABE_PERSON = "true";
    try {
      const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
      const { token: tl2fa } = await sitzungAnlegen({
        bestand: RAUM, name: "Leitung", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", zweifaktor: true,
      }, 60 * 60 * 1000);
      delete process.env.CENTRIC_TARIFDURCHSETZUNG;
      const lrShadow = await anfrage("/api/lohnfreigabe-recht", { token: tl2fa, rumpf: { personId: "pl1", erteilen: true } });
      expect(lrShadow.code).not.toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
      expect(lrShadow.headers.get("x-centric-tarif-pruefung")).toBe("waere-blockiert");
      expect(TW.tarifShadowZaehler()["S6|TARIF_FUNKTION_NICHT_ENTHALTEN|basis"]).toBeGreaterThanOrEqual(1);

      process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
      const lrStrikt = await anfrage("/api/lohnfreigabe-recht", { token: tl2fa, rumpf: { personId: "pl1", erteilen: true } });
      expect(lrStrikt.status, lrStrikt.roh).toBe(403);
      expect(lrStrikt.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);

      const lrEntziehen = await anfrage("/api/lohnfreigabe-recht", { token: tl2fa, rumpf: { personId: "pl1", erteilen: false } });
      expect(lrEntziehen.code).not.toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
    } finally {
      if (origLf === undefined) delete process.env.CENTRIC_LOHN_FREIGABE_PERSON;
      else process.env.CENTRIC_LOHN_FREIGABE_PERSON = origLf;
    }

    // /api/wachbuch (M2) im strikt-Modus -> 403 PAKET_NICHT_GEBUCHT
    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    const objStrikt = await anfrage("/api/objektbericht?objekt=o1&von=2027-01-01&bis=2027-01-02", { methode: "GET", token: TL });
    expect(objStrikt.status).toBe(403);
    expect(objStrikt.code).toBe(TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT);

    const wbStrikt = await anfrage("/api/wachbuch", {
      token: TL,
      rumpf: { datum: HEUTE, uhrzeit: "08:00", objektId: "o1", art: "kontrollgang", text: "Test" },
    });
    expect(wbStrikt.status, wbStrikt.roh).toBe(403);
    expect(wbStrikt.code).toBe(TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT);

    // /api/einsatzauswertung (S11, enterprise)
    const origEA = process.env.CENTRIC_EINSATZ_AUSWERTUNG;
    process.env.CENTRIC_EINSATZ_AUSWERTUNG = "true";
    try {
      const eaMod = (await import("../server/funktionen/einsatzauswertung.mjs")).default;
      delete process.env.CENTRIC_TARIFDURCHSETZUNG;
      const eaShadow = await eaMod(new Request(`http://${WIRT}/api/einsatzauswertung?person=l1&monat=2027-01`, {
        method: "GET",
        headers: { host: WIRT, origin: `http://${WIRT}`, authorization: `Bearer ${TL}`, "x-forwarded-for": "10.99.8.1" },
      }));
      expect(eaShadow.status).toBe(200);
      expect(eaShadow.headers.get("x-centric-tarif-pruefung")).toBe("waere-blockiert");

      process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
      const eaStrikt = await eaMod(new Request(`http://${WIRT}/api/einsatzauswertung?person=l1&monat=2027-01`, {
        method: "GET",
        headers: { host: WIRT, origin: `http://${WIRT}`, authorization: `Bearer ${TL}`, "x-forwarded-for": "10.99.8.2" },
      }));
      expect(eaStrikt.status).toBe(403);
      expect((await eaStrikt.json()).code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
    } finally {
      if (origEA === undefined) delete process.env.CENTRIC_EINSATZ_AUSWERTUNG;
      else process.env.CENTRIC_EINSATZ_AUSWERTUNG = origEA;
    }

    // R16-Feature-Routen (Ausfallvorschlag, Erklärer, Fragendaten, Gutachten, Nachrichtenwerkstatt, Planänderungen)
    const ausfallMod = (await import("../server/funktionen/ausfallvorschlag.mjs")).ausfallvorschlagBehandeln;
    const erklaerMod = (await import("../server/funktionen/erklaerer.mjs")).erklaererBehandeln;
    const fragenMod = (await import("../server/funktionen/fragendaten.mjs")).fragendatenBehandeln;
    const gutachtMod = (await import("../server/funktionen/gutachten.mjs")).gutachtenBehandeln;
    const nachrMod = (await import("../server/funktionen/nachrichtenwerkstatt.mjs")).nachrichtenwerkstattBehandeln;
    const aendMod = (await import("../server/funktionen/planaenderungen.mjs")).planaenderungenBehandeln;
    const dmMod = (await import("../server/funktionen/dienstmodell.mjs")).dienstmodellBehandeln;

    const postReq = (pfad, body = {}, ip = "10.99.8.10") => new Request(`http://${WIRT}${pfad}`, {
      method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${TL}`, "x-forwarded-for": ip },
      body: JSON.stringify(body),
    });
    const getReq = (pfad, ip = "10.99.8.11") => new Request(`http://${WIRT}${pfad}`, {
      method: "GET",
      headers: { host: WIRT, origin: `http://${WIRT}`, authorization: `Bearer ${TL}`, "x-forwarded-for": ip },
    });

    // Default Shadow-Mode: Header gesetzt, nicht blockiert
    delete process.env.CENTRIC_TARIFDURCHSETZUNG;
    const rDmShadow = await dmMod(postReq("/api/dienstmodell/vergleichen", { horizont: "vollzyklus" }, "10.99.8.20"));
    expect(rDmShadow.status).toBe(200);
    expect(rDmShadow.headers.get("x-centric-tarif-pruefung")).toBe("waere-blockiert");
    expect(TW.tarifShadowZaehler()["F8|TARIF_FUNKTION_NICHT_ENTHALTEN|basis"]).toBeGreaterThanOrEqual(1);

    // Strikt-Modus: R16 → 403 INTELLIGENCE_NICHT_GEBUCHT; /status → verfuegbar: false; F8 → 403 NICHT_ENTHALTEN
    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    const rDmStrikt = await dmMod(postReq("/api/dienstmodell/vergleichen", { horizont: "vollzyklus" }, "10.99.8.21"));
    expect(rDmStrikt.status).toBe(403);
    expect((await rDmStrikt.json()).code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);

    // KI-Funktionen F1, F2, F3, F5, F6, F15, F18 temporär im Betrieb einschalten, um echtes R16-Tarifgate zu prüfen
    const storeKi = laden();
    const altBestandKi = await B.bestandLesen(storeKi, RAUM);
    const altKiBackup = structuredClone(altBestandKi.bestand.mandanten[0].einstellungen.kiSteuerung);
    const alleKiAn = {
      ...altKiBackup,
      betrieb: { an: true, am: "2026-12-10T09:00:00.000Z", vonRolle: "leitung", vonPerson: "l1" },
      betriebsratFrage: { antwort: "nein", am: "2026-12-10T09:00:00.000Z", vonRolle: "leitung", vonPerson: "l1" },
      funktionen: Object.fromEntries(["F1", "F2", "F3", "F5", "F6", "F13", "F15", "F18"].map((id) => [
        id,
        { an: true, am: "2026-12-10T09:00:00.000Z", vonRolle: "leitung", vonPerson: "l1" },
      ])),
    };
    await B.bestandSchreiben(storeKi, RAUM, {
      ...altBestandKi.bestand,
      mandanten: [{
        ...altBestandKi.bestand.mandanten[0],
        einstellungen: { ...altBestandKi.bestand.mandanten[0].einstellungen, kiSteuerung: alleKiAn },
      }],
    }, { durch: "Pruefung", erwarteterStand: altBestandKi.stand });

    const kiRouten = [
      ["ausfallvorschlag", ausfallMod, "/api/ausfallvorschlag", "/api/ausfallvorschlag/status", { ausfaelle: [] }],
      ["erklaerer", erklaerMod, "/api/erklaerer", "/api/erklaerer/status", {}],
      ["fragendaten", fragenMod, "/api/fragendaten", "/api/fragendaten/status", { frage: "Besetzung heute?" }],
      ["gutachten", gutachtMod, "/api/gutachten", "/api/gutachten/status", { ym: "2027-02" }],
      ["nachrichtenwerkstatt", nachrMod, "/api/nachrichtenwerkstatt", "/api/nachrichtenwerkstatt/status", {}],
      ["planaenderungen", aendMod, "/api/planaenderungen", "/api/planaenderungen/status", { zeitraum: { von: "2027-01-01", bis: "2027-01-07" } }],
    ];
    try {
      let idx = 30;
      for (const [name, fn, postPfad, statusPfad, body] of kiRouten) {
        idx += 1;
        delete process.env.CENTRIC_TARIFDURCHSETZUNG;
        const rStatusShadow = await fn(getReq(statusPfad, `10.99.8.${idx + 40}`), true);
        expect(rStatusShadow.status, `${name} status shadow`).toBe(200);
        expect(rStatusShadow.headers.get("x-centric-tarif-pruefung"), `${name} shadow header`).toBe("waere-blockiert");
        expect((await rStatusShadow.json()).verfuegbar, `${name} verfuegbar shadow`).toBe(true);

        process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
        const rPost = await fn(postReq(postPfad, body, `10.99.8.${idx}`), true);
        expect(rPost.status, `${name} POST strikt`).toBe(403);
        expect((await rPost.json()).code, `${name} code`).toBe(TARIF_FEHLERCODES.INTELLIGENCE_NICHT_GEBUCHT);
        const rStatus = await fn(getReq(statusPfad, `10.99.8.${idx + 20}`), true);
        expect(rStatus.status, `${name} status strikt`).toBe(200);
        expect((await rStatus.json()).verfuegbar, `${name} verfuegbar`).toBe(false);
      }
      expect(TW.tarifShadowZaehler()["R16|INTELLIGENCE_NICHT_GEBUCHT|basis"]).toBeGreaterThanOrEqual(kiRouten.length);
    } finally {
      const curKi = await B.bestandLesen(storeKi, RAUM);
      await B.bestandSchreiben(storeKi, RAUM, {
        ...curKi.bestand,
        mandanten: [{
          ...curKi.bestand.mandanten[0],
          einstellungen: { ...curKi.bestand.mandanten[0].einstellungen, kiSteuerung: altKiBackup },
        }],
      }, { durch: "Pruefung", erwarteterStand: curKi.stand });
    }

    // Store-Fehler im strikt-Modus bei /api/monatsabschluss (ohne Sperre) liefert 503 statt 403
    const origOhne = process.env.CENTRIC_ABSCHLUSS_OHNE_SPERRE;
    const origSeg = process.env.CENTRIC_ABSCHLUSS_SEGMENTWEISE;
    process.env.CENTRIC_ABSCHLUSS_OHNE_SPERRE = "true";
    process.env.CENTRIC_ABSCHLUSS_SEGMENTWEISE = "true";
    try {
      const store = laden();
      const origGet = store.get.bind(store);
      const key = preisverwaltungVertragKey(RAUM, "m1");
      const spy = vi.spyOn(store, "get").mockImplementation(async (k, opt) => {
        if (k === key) throw new Error("io-fehler");
        return origGet(k, opt);
      });
      try {
        const res503 = await TW.tarifZugriffPruefen({
          store,
          s: { bestand: RAUM, rolle: "leitung" },
          betrieb: { id: "m1", tarif: "basis", preisversion: PREISVERSION_2027 },
          funktionsNr: "S4",
          stichtag: HEUTE,
        });
        expect(res503.status).toBe(503);
        expect(TW.tarifAntwortAus(res503).status).toBe(503);

        // P2-2: Bei erlaubtem Tarif, gesetzlicher Pflichtfunktion, entfernen, betriebsrat und betreiber KEIN 503
        const resPro = await TW.tarifZugriffPruefen({
          store,
          s: { bestand: RAUM, rolle: "leitung" },
          betrieb: { id: "m1", tarif: "pro", preisversion: PREISVERSION_2027 },
          funktionsNr: "S4",
          stichtag: HEUTE,
        });
        expect(resPro.status).toBe(200);
        expect(resPro.erlaubt).toBe(true);

        const resGesetz = await TW.tarifZugriffPruefen({
          store,
          s: { bestand: RAUM, rolle: "leitung" },
          betrieb: { id: "m1", tarif: "basis", preisversion: PREISVERSION_2027 },
          funktionsNr: "arbzg",
          stichtag: HEUTE,
        });
        expect(resGesetz.status).toBe(200);

        const resEntfernen = await TW.tarifZugriffPruefen({
          store,
          s: { bestand: RAUM, rolle: "leitung" },
          betrieb: { id: "m1", tarif: "basis", preisversion: PREISVERSION_2027 },
          funktionsNr: "S4",
          modus: "entfernen",
          stichtag: HEUTE,
        });
        expect(resEntfernen.status).toBe(200);

        const resBR = await TW.tarifZugriffPruefen({
          store,
          s: { bestand: RAUM, rolle: "betriebsrat" },
          betrieb: { id: "m1", tarif: "basis", preisversion: PREISVERSION_2027 },
          funktionsNr: "R6",
          stichtag: HEUTE,
        });
        expect(resBR.status).toBe(200);

        const spyBetreiber = vi.spyOn(store, "get");
        spyBetreiber.mockClear();
        const resBetreiber = await TW.tarifZugriffPruefen({
          store,
          s: { bestand: RAUM, rolle: "betreiber" },
          betrieb: { id: "m1", tarif: "basis", preisversion: PREISVERSION_2027 },
          funktionsNr: "S4",
          stichtag: HEUTE,
        });
        expect(resBetreiber.status).not.toBe(503);
        expect(spyBetreiber).not.toHaveBeenCalledWith(key, expect.anything());
      } finally {
        spy.mockRestore();
      }
    } finally {
      if (origOhne === undefined) delete process.env.CENTRIC_ABSCHLUSS_OHNE_SPERRE;
      else process.env.CENTRIC_ABSCHLUSS_OHNE_SPERRE = origOhne;
      if (origSeg === undefined) delete process.env.CENTRIC_ABSCHLUSS_SEGMENTWEISE;
      else process.env.CENTRIC_ABSCHLUSS_SEGMENTWEISE = origSeg;
    }

    // P1-2, P2-3, P2-4 & P3: feste Kennung "tarif-shadow", Stundendedup, begrenzte Schlüssel, Cache-Fehler in protokoll/strikt
    TW.tarifShadowZuruecksetzen();
    const logEintraege = [];
    const mockProtokoll = async (...args) => { logEintraege.push(args); };
    const shadowErg = pruefeTarifZugriff({
      betrieb: { id: "m1", tarif: "basis", preisversion: PREISVERSION_2027 },
      funktionsNr: "M2",
      stichtag: HEUTE,
      durchsetzung: "protokoll",
    });
    await TW.tarifShadowErfassen(shadowErg, {
      art: "schreiben",
      k: "GEHEIME-PERSONENKENNUNG-999",
      pfad: "/api/wachbuch",
      rolle: "leitung",
      protokollFn: mockProtokoll,
      jetztMs: 1_800_000_000_000,
    });
    await TW.tarifShadowErfassen(shadowErg, {
      art: "schreiben",
      k: "GEHEIME-PERSONENKENNUNG-999",
      pfad: "/api/wachbuch",
      rolle: "leitung",
      protokollFn: mockProtokoll,
      jetztMs: 1_800_000_060_000, // innerhalb 1 Stunde -> nur Zähler, keine 2. Logzeile
    });
    await TW.tarifShadowErfassen(shadowErg, {
      art: "schreiben",
      k: "GEHEIME-PERSONENKENNUNG-999",
      pfad: "/api/wachbuch",
      rolle: "leitung",
      protokollFn: mockProtokoll,
      jetztMs: 1_800_003_600_001, // nach > 1 Stunde -> wieder protokolliert
    });
    expect(TW.tarifShadowZaehler()["M2|PAKET_NICHT_GEBUCHT|basis"]).toBe(3);
    expect(logEintraege).toHaveLength(2);
    expect(logEintraege[0][1]).toBe("tarif-shadow");
    expect(JSON.stringify(logEintraege)).not.toContain("GEHEIME-PERSONENKENNUNG-999");

    // P3: unbekannter Tarif/Code im Zählerschlüssel wird auf bekannte/begrenzte Werte normalisiert
    await TW.tarifShadowErfassen({
      waereBlockiert: true,
      blockiert: false,
      funktionsNr: "bad\nkey\t" + "x".repeat(50),
      code: "FREITEXT_GEHEIM",
      tarif: "mandant-geheim-tarif",
      stufe: 7,
      durchsetzung: "protokoll",
    }, { protokollFn: null });
    expect(TW.tarifShadowZaehler()["unbekannt|SONSTIGER_CODE|unbekannt"]).toBe(1);

    // P2-3: kaputter Preis-Cache-Store wird in protokoll geschluckt und liefert in strikt (wenn gesperrt wäre) 503
    const kaputterCacheStore = { get: async () => { throw new Error("cache-io"); }, list: async () => { throw new Error("cache-io"); } };
    delete process.env.CENTRIC_TARIFDURCHSETZUNG;
    const cacheShadow = await TW.tarifZugriffPruefen({
      store: kaputterCacheStore,
      s: { bestand: RAUM, rolle: "leitung" },
      betrieb: { id: "m1", tarif: "basis", preisversion: PREISVERSION_2027 },
      funktionsNr: "S4",
      stichtag: HEUTE,
      protokollFn: null,
    });
    expect(cacheShadow.erlaubt).toBe(true);
    expect(cacheShadow.waereBlockiert).toBe(true);
    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    const cacheStrikt = await TW.tarifZugriffPruefen({
      store: kaputterCacheStore,
      s: { bestand: RAUM, rolle: "leitung" },
      betrieb: { id: "m1", tarif: "basis", preisversion: PREISVERSION_2027 },
      funktionsNr: "S4",
      stichtag: HEUTE,
      protokollFn: null,
    });
    expect(cacheStrikt.status).toBe(503);
    delete process.env.CENTRIC_TARIFDURCHSETZUNG;
  });
});
