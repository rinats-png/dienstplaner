/* ==========================================================================
   W08 Abnahme-Suite — Betriebsmittel, BR-Geltung, Lohnfreigabe,
   Schichtmodelle, Überstunden/Mehrarbeit/Lohnarten, Pausen/Ruhezeiten &
   JArbSchG § 13 (IDs: 07.03, 08.02, 08.04, 12.03, 12.04, PB-32, PB-33).

   Nur synthetische Daten, keine echten Zugangsdaten, deterministische Daten.
   ========================================================================== */
// zeit-ok: alle Daten und Zeitpunkte sind festgesetzt.
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import {
  BETRIEBSMITTEL_FELDER_SICHT,
  betriebsmittelSicht,
  betriebsmittelGekuerzt,
  betriebSicht,
  betriebSichtSchicht,
  schichtKontext,
  brGeltung,
  brGeltungFiltern,
  brGeltungTagFuer,
  BR_BETRIEBSWEIT,
} from "../server/lib/sicht.mjs";
import {
  brEinheitWert,
  brEinheitArt,
  brZielFinden,
  brEinheitSetzen,
} from "../server/lib/br-einheit.mjs";
import {
  widerrufeSetzen,
  buchGeneration,
  einzelrechtStand,
  lohnfreigabeAusGespeichert,
  KARENZ_TAGE,
  WARTEN_TAGE,
} from "../server/lib/lohnfreigabe-person.mjs";
import {
  selbeIdentitaet,
  gleicheIdentitaet,
  eigenIdentitaeten,
  einzelrechtAendern,
  betreiberFreigabeRumpf,
  betreiberFreigabeEntscheiden,
} from "../server/lib/lohnfreigabe-vergabe.mjs";
import * as schichtWirkung from "../server/lib/schichtmodell-wirkung.mjs";
import {
  pruefeModelle,
  pruefeZuordnungen,
  modellVerzeichnis,
  modellKuerzungFehler,
  schichtzuordnungZusammen,
  wirkungsVorpruefung,
  wirkungsbeginnKonflikte,
  wiederherstellungBetriebsfolge,
  BETRIEBSFOLGE_CODE,
} from "../server/lib/schichtzuordnung.mjs";
import { schichtPlanen, wahlenBereinigt } from "../server/lib/import/schichtuebernahme.mjs";
import {
  schichtmodellAnalyse,
  schichtmodellAnalyseFuer,
  f8ImTarif,
} from "../server/lib/schichtmodell-analyse.mjs";
import * as LA from "../server/lib/lohnarten.mjs";
import {
  LOHNARTEN_STD,
  bereitschaftBegleitfelder,
  bereitschaftAusFreeze,
} from "../server/lib/lohnrechnung.mjs";
import {
  pausePflicht,
  pauseGenuegt,
  pausenLuecke,
  pausenAnwesenheit,
  ruhezeitLage,
  ruhezeitReifeLage,
} from "../server/lib/regelwerk.mjs";
import {
  abs2Hinterlegung,
  abs2PersonAusgeschlossen,
  istAbs2Verkuerzung,
  abs2Fristende,
  abs2Zuordnung,
  abs2Zustand,
  ruhezeitAusnahmeZusammen,
} from "../server/lib/ruhezeit-ausnahme.mjs";
import { ruhezeitUnterschreitungen } from "../server/lib/ruhezeit-freigabe.mjs";
import {
  JUGEND_FREIZEIT_STUNDEN,
  jugendfreizeitAn,
  jugendfreizeitSetzen,
} from "../server/lib/jarbschg13.mjs";
import { demobestand, pruefen } from "../src/lib/fachlogik.js";

const ENV_CLEAN = [
  "CENTRIC_BR_GELTUNG_SERVER",
  "CENTRIC_SCHICHTMODELL_WIRKUNG",
  "CENTRIC_SCHICHTMODELL_WIRKUNG_AB",
  "CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE",
  "CENTRIC_JARBSCHG13_HINWEIS",
];

afterEach(() => {
  for (const k of ENV_CLEAN) delete process.env[k];
  jugendfreizeitSetzen(undefined);
  widerrufeSetzen(null, null);
});

const vollLohnarten = (ueber = {}) =>
  Object.fromEntries(
    Object.entries(LOHNARTEN_STD).map(([k, v]) => [
      k,
      {
        nr: v.nr,
        text: v.text,
        quelle: "Lohnartenschlüssel Testbetrieb",
        ...(ueber[k] || {}),
      },
    ]),
  );

function basisBetrieb(extra = {}) {
  return {
    id: "m-w08",
    name: "W08 Testbetrieb",
    status: "aktiv",
    tarif: "enterprise",
    tarifVerlauf: [{ ab: "2026-01", tarif: "enterprise" }],
    einstellungen: { ruhezeit: 11, maxFolge: 6 },
    einheiten: [
      { id: "e1", name: "Einheit 1", versatzTage: 0 },
      { id: "e2", name: "Einheit 2", versatzTage: 2 },
    ],
    dienstarten: [
      { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30 },
      { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30 },
    ],
    zyklus: { tage: ["F", "F", "S", "S", "-", "-", "-"] },
    anker: "2026-01-05",
    qualifikationen: [],
    schichtmodelle: [],
    personen: [
      {
        id: "p-leit",
        vorname: "Lea",
        nachname: "Leitung",
        rolle: "leitung",
        bereich: "ALLE",
        status: "aktiv",
        angelegtAm: "2026-01-01T00:00:00.000Z",
        zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }],
      },
      {
        id: "p-a",
        vorname: "Anna",
        nachname: "Alpha",
        rolle: "mitarbeiter",
        bereich: "e1",
        status: "aktiv",
        email: "anna.alpha@example.invalid",
        personalnummer: "PNR-001",
        angelegtAm: "2026-01-01T00:00:00.000Z",
        zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }],
      },
      {
        id: "p-b",
        vorname: "Berta",
        nachname: "Beta",
        rolle: "mitarbeiter",
        bereich: "e2",
        status: "aktiv",
        email: "berta.beta@example.invalid",
        personalnummer: "PNR-002",
        angelegtAm: "2026-01-01T00:00:00.000Z",
        zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e2" }],
      },
      {
        id: "p-sv",
        vorname: "Sven",
        nachname: "Schicht",
        rolle: "subplaner",
        bereich: "e1",
        status: "aktiv",
        angelegtAm: "2026-01-01T00:00:00.000Z",
        zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }],
      },
      {
        id: "p-br",
        vorname: "Bruno",
        nachname: "Rat",
        rolle: "betriebsrat",
        bereich: "ALLE",
        status: "aktiv",
        angelegtAm: "2026-01-01T00:00:00.000Z",
        zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }],
      },
    ],
    abweichungen: {
      "p-a|2027-02-10": "F",
      "p-b|2027-02-10": "S",
    },
    abwesenheiten: [],
    unterschreitungen: [{ datum: "2027-02-10", dienst: "F", grund: "Geheimer Freitext" }],
    betriebsmittel: [
      { id: "bm-frei", art: "schluessel", name: "Tor", kennung: "S-1", personId: null, seit: null, notiz: "INTERN" },
      { id: "bm-a", art: "fahrzeug", name: "Bus A", kennung: "B-1", personId: "p-a", seit: "2026-05-01", grundlage: "INTERN" },
      { id: "bm-b", art: "geraet", name: "Scanner B", kennung: "G-2", personId: "p-b", seit: "2026-05-02", grundlage: "INTERN" },
      { id: "bm-anl", art: "anlage", name: "Linie 1", kennung: "L-1", mindestBesetzung: { F: 2 }, grundlage: "INTERN" },
    ],
    ...extra,
  };
}

describe("W08 Abnahme: 07.03, 08.02, 08.04, 12.03, 12.04, PB-32, PB-33", () => {
  it("07.03 Betriebsmittel je Person & Bestand: Positivliste, Rollensicht, Rückschreiben & UI-Verdrahtung", () => {
    expect([...BETRIEBSMITTEL_FELDER_SICHT]).toEqual(["id", "art", "name", "kennung", "personId", "seit"]);
    const m = basisBetrieb();
    expect(betriebsmittelSicht(m.betriebsmittel[3])).toEqual({
      id: "bm-anl",
      art: "anlage",
      name: "Linie 1",
      kennung: "L-1",
    });

    const gespeichert = m.betriebsmittel;
    const geschickt = [
      { kennung: "L-1", name: "Linie 1", id: "bm-anl", art: "anlage", grundlage: "FREMDFELD" },
      { id: "bm-frei", art: "schluessel", name: "Tor Neu", kennung: "S-1", personId: null, seit: null, notiz: "WEG" },
      { id: "bm-neu", art: "sonstiges", name: "Neu", kennung: "N-1", personId: null, seit: null },
    ];
    const gek = betriebsmittelGekuerzt(gespeichert, geschickt);
    expect(gek[0]).toBe(gespeichert[3]);
    expect(gek[1]).toEqual({ id: "bm-frei", art: "schluessel", name: "Tor Neu", kennung: "S-1", personId: null, seit: null });
    expect(gek[2]).toEqual(geschickt[2]);
    expect(betriebsmittelGekuerzt(null, geschickt)).toBe(geschickt);

    const ma = betriebSicht(m, { rolle: "mitarbeiter", person: "p-a" });
    expect(ma.betriebsmittel.map((x) => x.id).sort()).toEqual(["bm-a", "bm-anl", "bm-frei"]);
    expect(JSON.stringify(ma.betriebsmittel)).not.toContain("INTERN");

    const sv = betriebSichtSchicht(m, schichtKontext(m, { rolle: "subplaner", person: "p-sv" }, "e1", "2027-02-10"));
    expect(sv.betriebsmittel.map((x) => x.id).sort()).toEqual(["bm-a", "bm-anl", "bm-frei"]);
    expect(JSON.stringify(sv.betriebsmittel)).not.toContain("INTERN");

    const br = betriebSicht(m, { rolle: "betriebsrat", person: "p-br" });
    expect(br.betriebsmittel || []).toEqual([]);

    const ui = readFileSync(new URL("../src/ansichten/betriebsmittel.jsx", import.meta.url), "utf8");
    const akt = readFileSync(new URL("../src/app/aktionen/branchen.js", import.meta.url), "utf8");
    expect(ui).toContain("MITTEL_ARTEN");
    expect(akt).toContain("neuesMittel");
    expect(akt).toContain("setzeMittel");
    expect(akt).toContain("loescheMittel");
  });

  it("08.02 Bereichsbindung SV & BR-Geltung Server: brGeltung, Positivliste, bereich-Fallback & Schalter-Gate", () => {
    const m = basisBetrieb();
    expect(brGeltung(m, { einheit: "e1" })).toEqual({ einheit: "e1" });
    expect(brGeltung(m, { einheit: "e-unbekannt" })).toEqual({ einheit: null });
    expect(brGeltung(m, { einheit: "" })).toEqual({ einheit: null });
    expect(brGeltung(m, { einheit: BR_BETRIEBSWEIT })).toEqual({ einheit: BR_BETRIEBSWEIT });

    const mitAlleEinheit = basisBetrieb({ einheiten: [{ id: "ALLE", name: "Kollision" }, { id: "e1", name: "E1" }] });
    expect(brGeltung(mitAlleEinheit, { einheit: BR_BETRIEBSWEIT })).toEqual({ einheit: null });
    expect(brEinheitArt(mitAlleEinheit, { gruppe: "ALLE" })).toBe("mehrdeutig");
    expect(brEinheitWert("ALLE", mitAlleEinheit)).toBeNull();
    expect(brEinheitWert("e1", m)).toBe("e1");
    expect(brEinheitWert("fremd", m)).toBeNull();

    const kurz = "a1b2c3d4";
    const konten = {
      [`p1:test:${kurz}`]: { rolle: "betriebsrat", person: null, bestand: "r1", betrieb: 0, mandantId: m.id, gruppe: "e2", einheit: "e1", angelegt: "2026-01-01T00:00:00.000Z" },
    };
    const ziel = brZielFinden(konten, "r1", { betrieb: m, index: 0 }, kurz, Date.UTC(2026, 11, 1));
    expect(ziel).toBeTruthy();
    const geaendert = brEinheitSetzen(ziel.konto, "e2", { am: "2026-12-01T00:00:00.000Z", durch: "Leitung" });
    expect(geaendert.gruppe).toBe("e2");
    expect(geaendert.einheit).toBe("e2");

    // Ohne Schalter: brGeltungTagFuer inaktiv
    expect(brGeltungTagFuer(m, { rolle: "betriebsrat", person: null, einheit: "e1" })).toBeNull();
    process.env.CENTRIC_BR_GELTUNG_SERVER = "true";
    const tagPruefer = brGeltungTagFuer(m, { rolle: "betriebsrat", person: null, einheit: "e1" });
    expect(tagPruefer("p-a", "2027-02-10")).toBe(true);
    expect(tagPruefer("p-b", "2027-02-10")).toBe(false);

    // Person ohne zugehoerigkeit fällt in brGeltungFiltern auf bereich zurück
    m.personen.push({ id: "p-nur-bereich", vorname: "Nur", nachname: "Bereich", rolle: "mitarbeiter", bereich: "e1", status: "aktiv" });
    const brRoh = betriebSicht(m, { rolle: "betriebsrat", person: null, einheit: "e1" });
    brRoh.unbekanntesFeld = [{ geheim: true }];
    const gefiltert = brGeltungFiltern(brRoh, m, "e1");
    expect(gefiltert.personen.map((p) => p.id)).toContain("p-a");
    expect(gefiltert.personen.map((p) => p.id)).toContain("p-nur-bereich");
    expect(gefiltert.personen.map((p) => p.id)).not.toContain("p-b"); // kollision-ok: exakte Array-Element-Pruefung auf feste Fixture-Person-ID
    expect(Object.keys(gefiltert.abweichungen)).toEqual(["p-a|2027-02-10"]);
    expect(gefiltert.unterschreitungen[0]).toMatchObject({ grund: "", grundVerborgen: true });
    expect(gefiltert.unbekanntesFeld).toEqual([]);
  });

  it("08.04 Einzelrecht Lohnfreigabe & Identitätsklärung: Sperren, Widerrufbuch, Karenz/Verfall & Betreiberfreigabe", () => {
    const jetzt = new Date("2026-12-20T10:00:00.000Z");
    const heute = "2026-12-20";
    const gen = "gen-w08-1";
    const m = basisBetrieb({
      personen: [
        ...basisBetrieb().personen,
        { id: "p-plan-alt", vorname: "Petra", nachname: "Plan", rolle: "planer", bereich: "ALLE", status: "aktiv", personalnummer: "PL-10", angelegtAm: "2026-01-01T00:00:00.000Z" },
        { id: "p-plan-jung", vorname: "Jana", nachname: "Jung", rolle: "planer", bereich: "ALLE", status: "aktiv", personalnummer: "PL-20", angelegtAm: "2026-12-10T00:00:00.000Z" },
        { id: "p-zweit", vorname: "Lea", nachname: "Zweit", rolle: "planer", bereich: "ALLE", status: "aktiv", personalnummer: "  lt-01 ", frueherePersonalnummern: ["OLD-9"], angelegtAm: "2026-01-01T00:00:00.000Z" },
      ],
    });
    m.personen.find((p) => p.id === "p-leit").personalnummer = "LT-01";

    expect(selbeIdentitaet(m, "p-leit", "p-zweit")).toBe(true);
    expect(selbeIdentitaet(m, "p-leit", null)).toBe(true);
    expect(gleicheIdentitaet(m, "p-leit", "p-zweit")).toBe(true);
    expect(eigenIdentitaeten(m, "p-leit").has("p-zweit")).toBe(true);

    // Ohne geladenes Widerrufbuch: 503
    expect(einzelrechtAendern(m, { personId: "p-plan-alt", erteilen: true }, { personId: "p-leit" }, jetzt, heute).status).toBe(503);

    widerrufeSetzen(new Set(), gen);
    expect(buchGeneration()).toBe(gen);

    // Selbst-, Zweitidentitäts-, Rollen- und Alterssperre
    expect(einzelrechtAendern(m, { personId: "p-leit", erteilen: true }, { personId: "p-leit" }, jetzt, heute).code).toBe("EINZELRECHT_ZIEL");
    expect(einzelrechtAendern(m, { personId: "p-zweit", erteilen: true }, { personId: "p-leit" }, jetzt, heute).code).toBe("EINZELRECHT_ZIEL");
    expect(einzelrechtAendern(m, { personId: "p-a", erteilen: true }, { personId: "p-leit" }, jetzt, heute).code).toBe("EINZELRECHT_ZIEL");
    expect(einzelrechtAendern(m, { personId: "p-plan-jung", erteilen: true }, { personId: "p-leit" }, jetzt, heute).code).toBe("EINZELRECHT_ZU_FRUEH");

    // Nur 1 Leitung -> wartet auf Betreiberfreigabe
    const ert = einzelrechtAendern(m, { personId: "p-plan-alt", erteilen: true }, { personId: "p-leit" }, jetzt, heute);
    expect(ert.ereignis.betreiberFreigabe).toBe("ausstehend");
    const kennung = ert.ereignis.kennung;
    expect(einzelrechtStand(ert.mandant, "p-plan-alt", heute)).toBe("wartet");

    // Verfall nach WARTEN_TAGE (30)
    const nach30 = new Date(Date.parse("2026-12-20T00:00:00Z") + WARTEN_TAGE * 86400000).toISOString().slice(0, 10);
    expect(einzelrechtStand(ert.mandant, "p-plan-alt", nach30)).toBe("verfallen");

    // Betreiberfreigabe: fehlender Nachweis -> 422; gesperrter Kontakt -> 409; gültig -> freigegeben
    const kontaktRef = `kw-${"a".repeat(24)}`;
    expect(betreiberFreigabeRumpf({ kennung, entscheidung: "freigeben", nachweis: { art: "kontoadresse", bezug: "kurz" } }).status).toBe(422);
    const nachweis = {
      art: "kontoadresse",
      bezug: "Telefonisch durch Betreiber geprueft am Montag",
      kontakt: kontaktRef,
      ausweis: { art: "ausweis", bezug: "Videoprüfung durch Betreiber ohne Nummer" },
    };
    const sperre = betreiberFreigabeEntscheiden(ert.mandant, { kennung, entscheidung: "freigeben", nachweis }, jetzt, heute, {
      kontakte: [{ kontakt: kontaktRef, sperre: "leitung" }],
    });
    expect(sperre.code).toBe("EINZELRECHT_KONTAKT_LEITUNG");

    const frei = betreiberFreigabeEntscheiden(ert.mandant, { kennung, entscheidung: "freigeben", nachweis }, jetzt, heute, {
      kontakte: [{ kontakt: kontaktRef, sperre: null }],
    });
    expect(frei.ereignis.aktion).toBe("betreiberfreigabe");
    expect(einzelrechtStand(frei.mandant, "p-plan-alt", heute)).toBe("karenz");
    const nachKarenz = new Date(Date.parse("2026-12-20T00:00:00Z") + KARENZ_TAGE * 86400000).toISOString().slice(0, 10);
    expect(einzelrechtStand(frei.mandant, "p-plan-alt", nachKarenz)).toBe("ok");

    // Client-Fälschung / Rollenwechsel entfernt das Recht
    const faelsch = structuredClone(frei.mandant);
    faelsch.personen.find((p) => p.id === "p-plan-alt").rolle = "mitarbeiter";
    const bereinigt = lohnfreigabeAusGespeichert(frei.mandant, faelsch, { am: "2026-12-21T00:00:00.000Z" });
    expect(bereinigt.personen.find((p) => p.id === "p-plan-alt").lohnfreigabe).toBeUndefined();
    expect(bereinigt.lohnfreigabeVerlauf.at(-1)).toMatchObject({ aktion: "entfallen", grund: "rolle" });

    // Widerruf über Widerrufbuch
    const ent = einzelrechtAendern(frei.mandant, { personId: "p-plan-alt", erteilen: false }, { personId: "p-leit" }, jetzt, heute);
    expect(ent.widerruf).toMatch(/^[0-9a-f]{64}$/);
    widerrufeSetzen(new Set([ent.widerruf]), gen);
    expect(einzelrechtStand(frei.mandant, "p-plan-alt", nachKarenz)).toBe("fehlt");
  });

  it("12.03 Planwirkung der Schichtmodelle je Person: Sperre, Validierung, Verkürzung, NaN/null & bereich-Fallback", () => {
    // Modul-Einstieg vorhanden und fail-closed ohne Schalter/Stichtag/Raum
    expect(typeof schichtWirkung.schichtmodellWirkungVerbinden).toBe("function");
    expect(schichtWirkung.wirkungsbeginnServer(basisBetrieb(), null)).toBeNull();
    expect(schichtWirkung.wirkungsbeginnServer(basisBetrieb(), "2027-01-01", { raum: "r1", freigabe: () => null })).toBe(false);
    expect(
      schichtWirkung.wirkungsbeginnServer(
        basisBetrieb({ schichtmodellWirkungAb: "2027-02-01" }),
        "2027-01-01",
        { raum: "r1", freigabe: () => "2027-03-01" },
      ),
    ).toBe("2027-03-01");

    const m = basisBetrieb();
    const modelle = [{ id: "sm1", name: "Wechsel", tage: ["F", "S", "-", "-"] }];
    expect(pruefeModelle(modelle, m.dienstarten)).toBeNull();
    const verz = modellVerzeichnis({ ...m, schichtmodelle: modelle });
    expect(pruefeZuordnungen([
      { id: "z1", modellId: "betrieb", gueltigAb: null, gueltigBis: "2027-01-31" },
      { id: "z2", modellId: "sm1", gueltigAb: "2027-02-02", gueltigBis: null, versatz: 1 },
    ], verz)).toBeNull(); // Lücke zulässig
    expect(pruefeZuordnungen([
      { id: "z1", modellId: "sm1", gueltigAb: "2027-02-01", gueltigBis: "2027-02-10", versatz: 0 },
      { id: "z2", modellId: "sm1", gueltigAb: "2027-02-10", gueltigBis: null, versatz: 0 },
    ], verz).code).toBe("UEBERSCHNEIDUNG");

    // Rückwirkungs- & Stempel-Schutz
    const neuM = structuredClone(m);
    neuM.schichtmodelle = modelle;
    neuM.personen.find((p) => p.id === "p-a").schichtmodellZuordnungen = [
      { id: "z-alt", modellId: "betrieb", gueltigAb: null, gueltigBis: "2026-12-19" },
      { id: "z-neu", modellId: "sm1", gueltigAb: "2026-12-20", gueltigBis: null, versatz: 0 },
    ];
    expect(schichtzuordnungZusammen(m, neuM, {
      darf: true,
      person: "p-leit",
      jetzt: "2026-12-20T10:00:00.000Z",
      heute: "2026-12-20",
    }).code).toBe("RUECKWIRKEND");

    // Modellverkürzung unter vorhandenen Versatz -> MODELL_VERKUERZT_VERSATZ
    const altK = { ...m, schichtmodelle: [{ id: "sm1", name: "Lang", tage: ["F", "F", "S", "S"] }], personen: [{ id: "p-a", schichtmodellZuordnungen: [{ id: "z1", modellId: "sm1", gueltigAb: "2027-02-01", gueltigBis: null, versatz: 3 }] }] };
    const neuK = { ...altK, schichtmodelle: [{ id: "sm1", name: "Kurz", tage: ["F", "S"] }] };
    expect(modellKuerzungFehler(neuK, altK).code).toBe("MODELL_VERKUERZT_VERSATZ");

    // Regression: wirkungsbeginnKonflikte mit leerem/ungültigem ab gibt [] zurück
    const mitAbschluss = basisBetrieb({ monatsabschluss: { "2026-11": { abgeschlossen: true } } });
    expect(wirkungsbeginnKonflikte(mitAbschluss, "")).toEqual([]);
    expect(wirkungsbeginnKonflikte(mitAbschluss, null)).toEqual([]);
    expect(wirkungsbeginnKonflikte(mitAbschluss, "2026-11-01")).toHaveLength(1);

    // Regression: wirkungsVorpruefung respektiert Kappe auch bei maxTage: NaN
    const vpM = basisBetrieb();
    vpM.personen[1].schichtmodellZuordnungen = [{ id: "z1", modellId: "sm1", gueltigAb: "2020-01-01", gueltigBis: null, versatz: 0 }];
    vpM.schichtmodelle = modelle;
    expect(wirkungsVorpruefung(vpM, "2027-01-01", { maxTage: NaN, ab: null }).begrenzt).toBe(false);
    expect(wirkungsVorpruefung(vpM, "2020-01-10", { maxTage: NaN, ab: null }).begrenzt).toBe(false);
    expect(wirkungsVorpruefung(vpM, "2035-01-01", { maxTage: NaN, ab: null }).begrenzt).toBe(true);

    // Regression: wiederherstellungBetriebsfolge schützt `bereich`-Einheit bei fehlender `zugehoerigkeit`
    const jetztOhneZug = basisBetrieb({
      personen: [{ id: "p-nur-b", vorname: "N", nachname: "B", rolle: "mitarbeiter", bereich: "e2", status: "aktiv" }],
    });
    const sicherAndersE2 = basisBetrieb({
      einheiten: [{ id: "e1", name: "Einheit 1", versatzTage: 0 }, { id: "e2", name: "Einheit 2", versatzTage: 4 }],
      personen: [{ id: "p-nur-b", vorname: "N", nachname: "B", rolle: "mitarbeiter", bereich: "e2", status: "aktiv" }],
    });
    expect(wiederherstellungBetriebsfolge(jetztOhneZug, sicherAndersE2, "2026-12-20").fehler.code).toBe(BETRIEBSFOLGE_CODE);

    // Regression: NaN vs Infinity versatzTage kollidieren nicht über JSON null
    const jetztNaN = basisBetrieb({ einheiten: [{ id: "e1", versatzTage: NaN }, { id: "e2", versatzTage: 2 }] });
    const sicherInf = basisBetrieb({ einheiten: [{ id: "e1", versatzTage: Infinity }, { id: "e2", versatzTage: 2 }] });
    expect(wiederherstellungBetriebsfolge(jetztNaN, sicherInf, "2026-12-20").fehler.code).toBe(BETRIEBSFOLGE_CODE);
  });

  it("12.04 Schichtzyklus-Import & Planmuster-Analyse: schichtPlanen, Analyse, Tarif & Rollen", () => {
    const m = basisBetrieb();
    expect(wahlenBereinigt({ "1": "uebernehmen", "0": "uebernehmen", "2": "evil" })).toEqual({ "1": "uebernehmen" });

    const planKlaeren = schichtPlanen({
      mandant: m,
      pruefung: {
        ok: true,
        modelle: [{ name: "ImportModell", pruefbar: true, tage: ["F", "F", "-", "-", "S", "-", "-"], laenge: 7, befunde: [{ art: "warnung", schwere: "warn", zyklusTag: 1 }] }],
        zuordnungen: [],
      },
      von: "2027-01-01",
      bis: "2027-01-31",
      heute: "2026-12-20",
    });
    expect(planKlaeren.ok).toBe(true);
    expect(planKlaeren.bereit).toBe(false);

    const planOk = schichtPlanen({
      mandant: m,
      pruefung: {
        ok: true,
        modelle: [{ name: "ImportModell", pruefbar: true, tage: ["F", "F", "-", "-", "S", "-", "-"], laenge: 7, befunde: [{ art: "warnung", schwere: "warn", zyklusTag: 1 }] }],
        zuordnungen: [],
      },
      von: "2027-01-01",
      bis: "2027-01-31",
      heute: "2026-12-20",
      modellWahl: { "1": "uebernehmen" },
    });
    expect(planOk.ok).toBe(true);
    expect(planOk.bereit).toBe(true);

    // Analyse: gültiger Zyklus, leerer Zyklus, Tarif >= enterprise, nur Leitung
    const ana = schichtmodellAnalyse(m, { stichtag: "2027-01-04" });
    expect(ana.ok).toBe(true);
    expect(ana.ebenen.legalitaet.ruhezeitVerletzungen).toBe(0);
    expect(schichtmodellAnalyse({ ...m, zyklus: { tage: [] } }, { stichtag: "2027-01-04" })).toEqual({ ok: false, grund: "kein-zyklus" });

    expect(f8ImTarif(m, "2027-01-04")).toBe(true);
    expect(f8ImTarif({ tarif: "pro", tarifVerlauf: [{ ab: "2026-01", tarif: "pro" }] }, "2027-01-04")).toBe(false);
    expect(schichtmodellAnalyseFuer({ m, sitzung: { rolle: "mitarbeiter", person: "p-a" }, jetzt: new Date("2027-01-04T12:00:00Z") })).toEqual({ ok: false, grund: "keine-berechtigung" });
    expect(schichtmodellAnalyseFuer({ m, sitzung: { rolle: "leitung", person: "p-leit", demo: true }, jetzt: new Date("2027-01-04T12:00:00Z") })).toEqual({ ok: false, grund: "keine-berechtigung" });
    expect(schichtmodellAnalyseFuer({ m, sitzung: { rolle: "leitung", person: "p-leit" }, jetzt: new Date("2027-01-04T12:00:00Z") }).ok).toBe(true);
  });

  it("PB-32 Überstunden, Mehrarbeit & Lohnarten: Validierung, startwert-Schutz, Zuwachs-Gate & Monatsschutz", () => {
    const jetzt = new Date("2026-12-20T10:00:00.000Z");
    const wer = { personId: "p-leit", name: "Lea Leitung", rolle: "leitung" };
    const start = LA.lohnartenWirksam({});
    expect(start.mehrarbeit).toMatchObject({ nr: "1200", startwert: true });
    expect(start.mehrarbeit.quelle).toBeUndefined();

    expect(LA.lohnartenFehler(vollLohnarten())).toBeNull();
    expect(LA.lohnartenFehler(vollLohnarten({ mehrarbeit: { form: "zuwachs" } }))).toBeNull();
    expect(LA.lohnartenFehler(vollLohnarten({ nacht: { form: "zuwachs" } }))).toMatch(/nur die Mehrarbeit/);
    expect(LA.lohnartenFehler(vollLohnarten({ grund: { gueltigAb: "2026-02-30" } }))).toMatch(/gültig ab/);

    // Schalter aus: Zuwachs abgelehnt; opt = null stürzt nicht ab; ungültiges Datum -> 400
    expect(LA.lohnartenSetzen({ id: "m1" }, { lohnarten: vollLohnarten({ mehrarbeit: { form: "zuwachs" } }) }, wer, jetzt, null).status).toBe(422);
    expect(LA.lohnartenSetzen({ id: "m1" }, { lohnarten: vollLohnarten() }, wer, new Date("invalid")).status).toBe(400);

    // Regression: Client kann startwert: true nicht fälschen und dadurch quelle/verlauf beim nächsten Speichern löschen
    const spoof = LA.lohnartenSetzen({ id: "m1" }, { lohnarten: vollLohnarten({ grund: { startwert: true } }) }, wer, jetzt);
    expect(spoof.mandant.lohnarten.grund.startwert).toBeUndefined();
    const folge = LA.lohnartenSetzen(spoof.mandant, { lohnarten: vollLohnarten({ nacht: { nr: "1499" } }) }, wer, jetzt);
    expect(folge.geaendert).toEqual(["nacht"]);
    expect(folge.mandant.lohnarten.grund.quelle).toBe("Lohnartenschlüssel Testbetrieb");
    expect(folge.mandant.lohnarten.grund.verlauf).toHaveLength(1);

    // Mit Schalter: Zuwachs speicherbar; mehrarbeitFormDunkel entfernt nur in der Rechnungskopie
    const zw = LA.lohnartenSetzen(folge.mandant, { lohnarten: vollLohnarten({ nacht: { nr: "1499" }, mehrarbeit: { form: "zuwachs" } }) }, wer, jetzt, { mehrarbeitWahl: true });
    expect(zw.mandant.lohnarten.mehrarbeit.form).toBe("zuwachs");
    expect(LA.mehrarbeitFormDunkel(zw.mandant).lohnarten.mehrarbeit.form).toBeUndefined();
    expect(zw.mandant.lohnarten.mehrarbeit.form).toBe("zuwachs");

    // Regression: gueltigkeitHinweise prüft ym-Format streng
    const la = LA.lohnartenWirksam({ lohnarten: vollLohnarten({ nacht: { gueltigAb: "2027-01-01" } }) });
    expect(LA.gueltigkeitHinweise(la, "2026-12")).toEqual(["Lohnart 1400 (Nachtzuschlag steuerfrei) gilt erst ab 01.01.2027."]);
    expect(LA.gueltigkeitHinweise(la, "2026-13")).toEqual([]);
    expect(LA.gueltigkeitHinweise(la, "kaputt")).toEqual([]);
    expect(LA.gueltigkeitHinweise(la, null)).toEqual([]);

    // Bereitschafts-Begleitfelder fail-closed bei unbekanntem Modus / NaN
    const bg = bereitschaftBegleitfelder({ minuten: 120, ungeklaert: 0 }, { modus: "kaputt", tage: { "2027-01-01": NaN } });
    expect(bg.unklar).toBe(true);
    expect(bg.kontoMinuten).toBe(0);
    const fr = bereitschaftAusFreeze({ bereitschaftArbeitszeit: 2, bereitschaftKontoModus: "kaputt", bereitschaftKonto: 1 });
    expect(fr.unklar).toBe(true);
    expect(fr.konto).toBeNull();
  });

  it("PB-33 Pausen & Ruhezeiten (ArbZG §§ 4–5, JArbSchG § 13): Schwellen, § 5 Abs. 2, NaN/null & Planbefund", () => {
    // § 4 ArbZG & § 11 JArbSchG
    expect(pausePflicht(6, false)).toBe(0);
    expect(pausePflicht(6.1, false)).toBe(30);
    expect(pausePflicht(9.1, false)).toBe(45);
    expect(pausePflicht(4.6, true)).toBe(30);
    expect(pausePflicht(6.1, true)).toBe(60);
    expect(pauseGenuegt({ start: "08:00", ende: "15:00", pause: 30 }, false)).toBe(true);
    expect(pauseGenuegt({ start: "08:00", ende: "15:00", pause: 30 }, true)).toBe(false);
    expect(pauseGenuegt({ start: "08:00", ende: "15:00", pause: NaN }, false)).toBe(false);
    expect(pauseGenuegt({ start: "08:00", ende: "15:00", pause: -5 }, false)).toBe(false);

    // Geteilter Dienst: Lücke >= 15 min zählt als Ruhepause, < 15 min als Anwesenheit
    const kurzLuecke = { start: "08:00", ende: "12:00", pause: 0, zweiterAbschnitt: { start: "12:10", ende: "15:00" } };
    const langLuecke = { start: "08:00", ende: "12:00", pause: 0, zweiterAbschnitt: { start: "12:30", ende: "15:30" } };
    expect(pausenLuecke(kurzLuecke)).toBe(0);
    expect(pausenLuecke(langLuecke)).toBe(30);
    expect(pausenAnwesenheit(langLuecke)).toBe(7);
    expect(pauseGenuegt(langLuecke, false)).toBe(true);

    // § 5 Abs. 1 ArbZG: Boden 11 h, Reifeprüfung streng fail-closed
    expect(ruhezeitLage(10)).toMatchObject({ stunden: 11, angehoben: "unter" });
    expect(ruhezeitLage(NaN)).toMatchObject({ stunden: 11, angehoben: "ungueltig" });
    expect(ruhezeitReifeLage(10)).toMatchObject({ gueltig: false, grund: "unter" });
    expect(ruhezeitReifeLage("11")).toMatchObject({ gueltig: false, grund: "ungueltig" });
    expect(ruhezeitReifeLage(11)).toMatchObject({ gueltig: true, wert: 11 });

    // § 5 Abs. 2 ArbZG: nur hinterlegte Bereiche, keine Jugendlichen/Mutterschutz, Ausgleichspflicht
    expect(abs2Hinterlegung({}).gueltig).toBe(false);
    const zusamm = ruhezeitAusnahmeZusammen(
      { einstellungen: {} },
      { einstellungen: { ruhezeitAusnahmeAbs2: { bereich: "krankenhaus", nachweis: "Versorgungsvertrag Nr. 1" } } },
      { person: "p-leit" },
      (r, recht) => r === "leitung" && recht === "org.edit",
      "leitung",
      new Date("2026-12-20T10:00:00.000Z"),
    );
    const h = abs2Hinterlegung(zusamm.mandant.einstellungen);
    expect(h.gueltig).toBe(true);
    expect(abs2PersonAusgeschlossen({ geburtsdatum: "2010-06-01" }, "2026-12-20")).toMatch(/Jugendliche/);
    expect(abs2PersonAusgeschlossen({ mutterschutz: true }, "2026-12-20")).toMatch(/Mutterschutz/);
    expect(istAbs2Verkuerzung(10.5)).toBe(true);
    expect(istAbs2Verkuerzung(9.5)).toBe(false);
    expect(abs2Fristende("2026-12-20")).toBe("2027-01-17");

    const ruhen = [
      { tag: "2026-12-02", vorTag: "2026-12-01", stunden: 10.5 },
      { tag: "2026-12-05", vorTag: "2026-12-04", stunden: 13 },
    ];
    const zuord = abs2Zuordnung(ruhen);
    expect(zuord.get(0)).toBe("2026-12-05");
    expect(abs2Zustand(h, 10.5, "2026-12-02", "2026-12-05", "2026-12-20")).toMatchObject({ erfuellt: true, zustand: "erfuellt" });
    expect(abs2Zustand(h, 10.5, "2026-12-02", "2026-12-25", "2026-12-20")).toMatchObject({ erfuellt: true, zustand: "geplant" });
    expect(abs2Zustand(h, 10.5, "2026-12-02", null, "2026-12-20")).toMatchObject({ erfuellt: false, zustand: "offen" });
    expect(abs2Zustand(h, 10.5, "2026-11-01", null, "2026-12-20")).toMatchObject({ erfuellt: false, zustand: "versaeumt" });

    // Server-Freigabezählung
    const rf = basisBetrieb({
      abweichungen: { "p-a|2027-02-01": "S", "p-a|2027-02-02": "F" },
    });
    const ru = ruhezeitUnterschreitungen(rf, "2027-02", { heute: "2027-01-15" });
    expect(ru.unterschreitungen).toBeGreaterThanOrEqual(1);

    // JArbSchG § 13: Schalter fail-closed inkl. env = null
    expect(JUGEND_FREIZEIT_STUNDEN).toBe(12);
    process.env.CENTRIC_JARBSCHG13_HINWEIS = "true";
    expect(jugendfreizeitAn(null)).toBe(false);
    expect(jugendfreizeitAn({ CENTRIC_JARBSCHG13_HINWEIS: "true" })).toBe(true);
    jugendfreizeitSetzen(false);
    expect(jugendfreizeitAn()).toBe(false);
    jugendfreizeitSetzen(true);
    const dm = structuredClone(demobestand().mandanten[0]);
    dm.dienstarten.push(
      { ...dm.dienstarten[0], id: "J1", name: "Jugend lang", kurz: "J1", start: "08:00", ende: "18:30", pause: 60 },
      { ...dm.dienstarten[0], id: "J2", name: "Jugend früh", kurz: "J2", start: "06:00", ende: "12:00", pause: 30 },
      { ...dm.dienstarten[0], id: "J3", name: "Jugend kurz", kurz: "J3", start: "05:00", ende: "12:00", pause: 30 },
    );
    const pj = dm.personen[1];
    pj.geburtstag = "2010-06-01";
    for (const d of ["2026-12-05", "2026-12-06", "2026-12-09"]) dm.abweichungen[`${pj.id}|${d}`] = "-";
    dm.abweichungen[`${pj.id}|2026-12-07`] = "J1";
    dm.abweichungen[`${pj.id}|2026-12-08`] = "J2"; // 11,5 h Freizeit -> seit E7.2 harte Sperre (danger)
    const hinweise = pruefen(dm, "2026-12-07", "2026-12-08").filter((b) => b.personId === pj.id && String(b.ref).includes("jarbschg13"));
    expect(hinweise).toHaveLength(1);
    expect(hinweise[0]).toMatchObject({ art: "ruhezeit", schwere: "danger" });

    const dm2 = structuredClone(dm);
    dm2.abweichungen[`${pj.id}|2026-12-08`] = "J3"; // 10,5 h -> genau ein Ruhezeit-Verstoß (kein doppelter Befund)
    expect(pruefen(dm2, "2026-12-07", "2026-12-08").filter((b) => b.personId === pj.id && b.art === "ruhezeit")).toHaveLength(1);
    expect(pruefen(dm2, "2026-12-07", "2026-12-08").some((b) => b.personId === pj.id && b.art === "ruhezeit" && b.schwere === "danger")).toBe(true);
  });
});
