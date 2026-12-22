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
  einstellungen: { ruhezeit: 11, maxFolge: 6 },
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
});
