/* ==========================================================================
   TABLET-07 + 08 + 09 — Unit- & Render-Prüfungen für die 3 Tablet-Kernansichten
   (Ref 02 Dienstmodellvergleich, Ref 03 Nachbesetzung, Ref 04 Personal Split)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  AUSFALL_STUFEN_PCT,
  TabletModellvergleich,
  findeStressEintrag,
  loeseSchichtfolge,
  modellKennzahlen,
  naechsterTagIso,
  schichtArt,
} from "../src/tablet/TabletModellvergleich.jsx";
import {
  TabletNachbesetzung,
  baueAnfragekette,
  berechneRestZeit,
  bereinigeKetteDatenschutz,
  ermittleFristIso,
  sortiereKettenNachPrioritaet,
} from "../src/tablet/TabletNachbesetzung.jsx";
import {
  TabletPersonalSplit,
  avatarInitialen,
  avatarTonIndex,
  berechnePersonFristen,
  filterPersonen,
} from "../src/tablet/TabletPersonalSplit.jsx";

const ROOT = resolve(process.cwd());
const css = readFileSync(resolve(ROOT, "src/tablet/tablet-kernansichten.css"), "utf8");

function testMandant() {
  return {
    id: "m-tablet-1",
    name: "Testbetrieb Tablet",
    einheitLabel: "Team",
    einstellungen: { sollWochenstunden: 38.5, ruhezeit: 11, urlaubTage: 30 },
    standorte: [
      { id: "st-nord", name: "Standort Nord" },
      { id: "st-sued", name: "Standort Süd" },
    ],
    einheiten: [
      { id: "e-a", name: "Team Alpha", standortId: "st-nord" },
      { id: "e-b", name: "Team Beta", standortId: "st-sued" },
      { id: "e-pool", name: "Reservepool", pool: true, standortId: "st-nord" },
    ],
    dienstarten: [
      { id: "F", name: "Frühdienst", kurz: "F", start: "06:00", ende: "14:00", ort: "Station A" },
      { id: "S", name: "Spätdienst", kurz: "S", start: "14:00", ende: "22:00", ort: "Station A" },
      { id: "N", name: "Nachtdienst", kurz: "N", start: "22:00", ende: "06:00", ort: "Station B" },
    ],
    qualifikationen: [
      { id: "q-fk", name: "Fachkraft", kurz: "FK" },
      { id: "q-eh", name: "Erste Hilfe", kurz: "EH" },
    ],
    zyklus: { wochen: 1, tage: ["F", "F", "S", "S", "N", "-", "-"] },
    personen: [
      {
        id: "p-1",
        vorname: "Anna",
        nachname: "Bergmann",
        personalnummer: "1001",
        funktion: "Stationsleitung",
        einheit: "e-a",
        rolle: "leitung",
        wochenstunden: 38.5,
        eintritt: "2022-01-01",
        arbeitstage: ["Mo", "Di", "Mi", "Do", "Fr"],
        qualifikationen: ["q-fk", "q-eh"],
        befristung: "2027-06-30",
        probezeitBis: "2022-06-30",
      },
      {
        id: "p-2",
        vorname: "Bernd",
        nachname: "Keller",
        personalnummer: "1002",
        funktion: "Pflegefachkraft",
        einheit: "e-a",
        rolle: "mitarbeiter",
        wochenstunden: 32,
        eintritt: "2023-03-01",
        qualifikationen: ["q-fk"],
      },
      {
        id: "p-3",
        vorname: "Clara",
        nachname: "Weber",
        personalnummer: "1003",
        funktion: "Springer",
        einheit: "e-b",
        rolle: "mitarbeiter",
        wochenstunden: 25,
        eintritt: "2024-01-01",
        austritt: "2026-11-30",
        qualifikationen: [],
      },
    ],
    abwesenheiten: [],
    anfragen: [
      {
        id: "anf-1",
        typ: "einsatz",
        status: "offen",
        personId: "p-2",
        dienstId: "F",
        von: "2026-12-22",
        expiresAt: "2099-01-01T12:00:00.000Z",
        grund: "Grippe Geheim",
        ausfallPersonId: "p-1",
      },
    ],
    abweichungen: {},
    nachweise: [],
    schichtmodelle: [],
  };
}

function testRangfolge() {
  return [
    {
      rang: 1,
      modellId: "fuenf-schicht",
      modellName: "5-Schicht-System",
      status: "empfohlen",
      gesamtScore: 91.4,
      harteBlocker: [],
      erklaerSaetze: ["Deckungsgrad 96,5 %; 1 unterdeckte Schicht."],
      simulation: {
        modellId: "fuenf-schicht",
        kleingruppeHinweis: false,
        zuordnung: { regulaerAnzahl: 20, reserveAnzahl: 4 },
        besetzung: {
          status: "gemessen",
          deckungsgradPct: 96.5,
          slotsGesamt: 84,
          unterdeckteSchichten: 1,
          leereSchichten: 0,
          qualifikationsLuecken: 0,
        },
        legalitaet: {
          ruhezeitVerletzungen: 0,
          tageUeberZehnStunden: 0,
          wochenstundenUeberschritten: 0,
          serieUeberschritten: 0,
        },
        sollzeit: {
          modellWochenstunden: 39.2,
          sollWochenstunden: 38.5,
          abweichungWochenstunden: 0.7,
          freischichtenVorschlagJahr: 5,
        },
        stresstest: [
          { anteil: 0, modus: "gleichmaessig", betroffenAnzahl: 0, unterdeckteSchichten: 1, leereSchichten: 0, qualLuecken: 0, haltbar: false },
          { anteil: 0.1, modus: "gleichmaessig", betroffenAnzahl: 2, unterdeckteSchichten: 3, leereSchichten: 0, qualLuecken: 1, haltbar: false },
        ],
      },
    },
    {
      rang: 2,
      modellId: "bestand",
      modellName: "Aktuelles Modell",
      status: "nicht_ohne_ausnahme_zulaessig",
      gesamtScore: 62.0,
      harteBlocker: ["1 Ruhezeitverletzung(en) unter Grenzwert (§ 5 ArbZG)"],
      erklaerSaetze: ["Deckungsgrad 82 %; 6 unterdeckte Schichten."],
      simulation: {
        modellId: "bestand",
        kleingruppeHinweis: true,
        zuordnung: { regulaerAnzahl: 20, reserveAnzahl: 4 },
        besetzung: {
          status: "gemessen",
          deckungsgradPct: 82,
          slotsGesamt: 84,
          unterdeckteSchichten: 6,
          leereSchichten: 2,
          qualifikationsLuecken: null,
        },
        legalitaet: {
          ruhezeitVerletzungen: 1,
          tageUeberZehnStunden: 0,
          wochenstundenUeberschritten: 0,
          serieUeberschritten: 0,
        },
        sollzeit: {
          modellWochenstunden: 38.5,
          sollWochenstunden: 38.5,
          abweichungWochenstunden: 0,
          freischichtenVorschlagJahr: 0,
        },
        stresstest: [
          { anteil: 0.1, modus: "gleichmaessig", betroffenAnzahl: 2, unterdeckteSchichten: 9, leereSchichten: 3, qualLuecken: null, haltbar: false, hinweisKleingruppe: true },
        ],
      },
    },
  ];
}

describe("tablet-kernansichten.css (Design-Token-Hygiene & Responsive)", () => {
  it("enthält keine hartcodierten Farben (Hex/rgb/hsl/color-mix)", () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\brgba?\s*\(/i);
    expect(css).not.toMatch(/\bhsla?\s*\(/i);
    expect(css).not.toMatch(/color-mix\s*\(/i);
  });

  it("definiert Quer-/Hochformat-Umschaltungen und opake Barrierefreiheits-Rückfälle", () => {
    expect(css).toContain("orientation: landscape");
    expect(css).toContain("prefers-reduced-transparency: reduce");
    expect(css).toContain("prefers-contrast: more");
    expect(css).toContain("forced-colors: active");
    expect(css).toContain(".feldmodus");
    expect(css).toContain("min-height: 44px");
  });
});

describe("TABLET-07 — TabletModellvergleich (Ref 02)", () => {
  it("liefert exakte Hilfsfunktionen ohne erfundene Werte", () => {
    expect(AUSFALL_STUFEN_PCT).toEqual([0, 5, 10, 20, 30]);
    expect(naechsterTagIso("2026-12-20")).toBe("2026-12-21");
    expect(schichtArt("F")).toBe("frueh");
    expect(schichtArt("S")).toBe("spaet");
    expect(schichtArt("N12")).toBe("nacht");
    expect(schichtArt("-")).toBe("frei");

    const m = testMandant();
    const rang = testRangfolge();
    expect(loeseSchichtfolge(m, rang[1])).toEqual(["F", "F", "S", "S", "N", "-", "-"]);
    expect(loeseSchichtfolge(m, rang[0]).length).toBeGreaterThan(0);

    const st10 = findeStressEintrag(rang[0].simulation, 10, "gleichmaessig");
    expect(st10.unterdeckteSchichten).toBe(3);

    const kz0 = modellKennzahlen(rang[0], 0, "gleichmaessig");
    expect(kz0.bedarfSlots).toBe(84);
    expect(kz0.reserve).toBe(4);
    expect(kz0.defizit).toBe(1);
    expect(kz0.qualiLuecken).toBe(0);
    expect(kz0.ueberstunden).toBe(0.7);
    expect(kz0.konflikte).toBe(0);

    const kz10 = modellKennzahlen(rang[0], 10, "gleichmaessig");
    expect(kz10.defizit).toBe(3);
    expect(kz10.qualiLuecken).toBe(1);

    const kzBlocker = modellKennzahlen(rang[1], 10, "gleichmaessig");
    expect(kzBlocker.konflikte).toBe(2);
    expect(kzBlocker.kleingruppe).toBe(true);
    expect(kzBlocker.qualiLuecken).toBeNull();
  });

  it("rendert Glaskarten, Hervorhebung, Live-Regler und Übernahme-Aktion", () => {
    const m = testMandant();
    const html = renderToStaticMarkup(
      createElement(TabletModellvergleich, {
        sitz: { rolle: "leitung", mandant: m, person: m.personen[0] },
        initialRangfolge: testRangfolge(),
      }),
    );
    expect(html).toContain("5-Schicht-System");
    expect(html).toContain("Empfohlen");
    expect(html).toContain("Personalausfallquote");
    expect(html).toContain("tmv-ausfall-regler");
    expect(html).toContain("Bedarf / Reserve");
    expect(html).toContain("Quali-Engpässe");
    expect(html).toContain("geschützt");
    expect(html).toContain("Modell übernehmen");
    expect(html).toContain("Ruhezeitverletzung");
    expect(html).not.toMatch(/<h1\b/i);
    expect(html).toContain('<h2 class="tk-titel">Dienstmodellvergleich</h2>');
  });

  it("zeigt ehrlichen Leerzustand ohne Serverdaten (keine erfundenen Demo-Prozentzahlen)", () => {
    const html = renderToStaticMarkup(
      createElement(TabletModellvergleich, {
        sitz: { rolle: "leitung", mandant: testMandant() },
        initialRangfolge: [],
      }),
    );
    expect(html).toContain("Noch keine Simulationsergebnisse verfügbar.");
    expect(html).not.toContain("tmv-karte--empfohlen");
  });
});

describe("TABLET-08 — TabletNachbesetzung (Ref 03)", () => {
  it("berechnet serverzeitgestützten Countdown stabil und priorisiert Mehrfachketten", () => {
    const jetztMs = Date.parse("2026-12-20T10:00:00.000Z");
    const c1 = berechneRestZeit("2026-12-20T10:08:05.000Z", jetztMs);
    expect(c1.text).toBe("08:05");
    expect(c1.dringend).toBe(true);
    expect(c1.abgelaufen).toBe(false);

    const c2 = berechneRestZeit("2026-12-20T12:30:00.000Z", jetztMs);
    expect(c2.text).toBe("02:30:00");
    expect(c2.dringend).toBe(false);

    const c3 = berechneRestZeit("2026-12-20T09:59:00.000Z", jetztMs);
    expect(c3.abgelaufen).toBe(true);
    expect(c3.text).toBe("Frist abgelaufen");

    expect(ermittleFristIso({ fristBis: "2026-12-20T11:00:00Z" })).toBe("2026-12-20T11:00:00Z");
    expect(ermittleFristIso({ expiresAt: "2026-12-20T10:30:00Z", fristBis: "2026-12-20T11:00:00Z" })).toBe("2026-12-20T10:30:00Z");

    const sortiert = sortiereKettenNachPrioritaet([
      { id: "k-ende", status: "BESETZT", dringlichkeit: "kritisch", datum: "2026-12-20" },
      { id: "k-normal", status: "WARTET_ANTWORT", dringlichkeit: "normal", fristBis: "2026-12-20T14:00:00Z" },
      { id: "k-krit", status: "WARTET_ANTWORT", dringlichkeit: "kritisch", fristBis: "2026-12-20T10:15:00Z" },
      { id: "k-esk", status: "ESKALIERT", dringlichkeit: "dringend", fristBis: "2026-12-20T12:00:00Z" },
    ]);
    expect(sortiert.map((k) => k.id)).toEqual(["k-esk", "k-krit", "k-normal", "k-ende"]);
  });

  it("entfernt Ausfallperson & Krankheitsgrund und baut vollständige Anfragekette", () => {
    const sauber = bereinigeKetteDatenschutz({
      id: "k-1",
      ausfallPersonId: "p-1",
      krankheitsgrund: "Diagnose X",
      ausloeser: "krankmeldung_endgueltig",
      status: "WARTET_ANTWORT",
    });
    expect(sauber.ausfallPersonId).toBeUndefined();
    expect(sauber.krankheitsgrund).toBeUndefined();
    expect(sauber.anlassLabel).toBe("Kurzfristiger Ausfall");

    const m = testMandant();
    const pMap = new Map(m.personen.map((p) => [p.id, p]));
    const aMap = new Map([["a-1", { id: "a-1", status: "abgelehnt", antwort: "Keine Zeit" }]]);
    const schritte = baueAnfragekette({
      id: "k-1",
      status: "WARTET_ANTWORT",
      cursor: 2,
      rangliste: [
        { personId: "p-1", status: "kontaktiert" },
        { personId: "p-2", status: "abgelehnt" },
        { personId: "p-3" },
      ],
      offeneAnfragen: [{ personId: "p-3", anfrageId: "a-open", expiresAt: "2099-01-01T12:00:00Z" }],
    }, pMap, aMap);
    expect(schritte.map((s) => s.stand)).toEqual(["kontaktiert", "abgelehnt", "aktiv"]);
  });

  it("wahrt strikten Datenschutz für Mitarbeitende (kein Name/Krankheitsgrund)", () => {
    const m = testMandant();
    const html = renderToStaticMarkup(
      createElement(TabletNachbesetzung, {
        sitz: { rolle: "mitarbeiter", mandant: m, person: m.personen[1] },
      }),
    );
    expect(html).toContain("Offene Einsatzangebote");
    expect(html).toContain("Frühdienst");
    expect(html).toContain("tnb-countdown");
    expect(html).not.toContain("Bergmann");
    expect(html).not.toContain("Anna");
    expect(html).not.toContain("Grippe");
    expect(html).not.toContain("p-1"); // kollision-ok: feste Personen-ID aus testMandant(), kein Zufallswert/Hash in der SSR-Ausgabe
    expect(html).not.toMatch(/<h1\b/i);
    expect(html).toContain('<h2 class="tnb-diensttitel">Offene Einsatzangebote</h2>');
  });

  it("rendert Leitungsansicht mit Mehrfachketten, Dienstkopf und Steueraktionen", () => {
    const m = testMandant();
    const html = renderToStaticMarkup(
      createElement(TabletNachbesetzung, {
        sitz: { rolle: "leitung", mandant: m, person: m.personen[0] },
        initialKetten: [
          {
            id: "k-1",
            datum: "2026-12-22",
            dienstId: "F",
            einheitId: "e-a",
            soll: 4,
            fehlt: 1,
            dringlichkeit: "kritisch",
            status: "WARTET_ANTWORT",
            ausloeser: "krankmeldung_endgueltig",
            ausfallPersonId: "p-1",
            expiresAt: "2099-01-01T12:00:00.000Z",
            cursor: 1,
            rangliste: [{ personId: "p-2" }, { personId: "p-3" }],
            offeneAnfragen: [{ personId: "p-2", expiresAt: "2099-01-01T12:00:00.000Z" }],
          },
          {
            id: "k-2",
            datum: "2026-12-23",
            dienstId: "N",
            einheitId: "e-b",
            soll: 2,
            fehlt: 1,
            dringlichkeit: "normal",
            status: "ESKALIERT",
          },
        ],
      }),
    );
    expect(html).toContain("Priorität (2 Ketten)");
    expect(html).toContain("Nachtdienst");
    expect(html).toContain("Suche pausieren");
    expect(html).toContain("Manuell besetzen");
    expect(html).not.toContain("krankmeldung_endgueltig");
    expect(html).not.toMatch(/<h1\b/i);
    expect(html).toContain('<h2 class="tk-titel">Nachbesetzung</h2>');
  });
});

describe("TABLET-09 — TabletPersonalSplit (Ref 04)", () => {
  it("liefert deterministische Crystal-Avatar-Daten, Filter und Fristensortierung", () => {
    const m = testMandant();
    expect(avatarInitialen(m.personen[0])).toBe("AB");
    const ton = avatarTonIndex(m.personen[0]);
    expect(["1", "2", "3", "4", "5"]).toContain(ton);
    expect(avatarTonIndex(m.personen[0])).toBe(ton);

    const trefferSuche = filterPersonen(m, m.personen, { suche: "1002", stichtag: "2026-12-20" });
    expect(trefferSuche.map((p) => p.id)).toEqual(["p-2"]);

    const trefferAus = filterPersonen(m, m.personen, { statusFilter: "aus", stichtag: "2026-12-20" });
    expect(trefferAus.map((p) => p.id)).toEqual(["p-3"]);

    const fristen = berechnePersonFristen(
      m.personen[0],
      [{ id: "q-eh", name: "Erste Hilfe", datum: "2027-01-15", abgelaufen: false }],
      { verfall: "2027-03-31" },
    );
    expect(fristen.map((f) => f.datum)).toEqual(["2022-06-30", "2027-01-15", "2027-03-31", "2027-06-30"]);
  });

  it("rendert 2-Spalten Master-Detail, Avatare und alle 7 Detailsektionen", () => {
    const m = testMandant();
    const html = renderToStaticMarkup(
      createElement(TabletPersonalSplit, {
        sitz: { rolle: "leitung", mandant: m, person: m.personen[0] },
        ym: "2026-12",
      }),
    );
    expect(html).toContain("tps-split");
    expect(html).toContain("tps-avatar");
    expect(html).toContain("AB");
    expect(html).toContain("Zurück zur Liste");
    expect(html).toContain("Stammdaten");
    expect(html).toContain("Vertrag");
    expect(html).toContain("Zeitkonto");
    expect(html).toContain("Resturlaub");
    expect(html).toContain("Qualifikationen");
    expect(html).toContain("Fristen");
    expect(html).toContain("Berechtigungen");
  });

  it("blendet Konten ohne Berechtigung aus", () => {
    const m = testMandant();
    const html = renderToStaticMarkup(
      createElement(TabletPersonalSplit, {
        sitz: { rolle: "mitarbeiter", mandant: m, person: m.personen[1] },
        ym: "2026-12",
      }),
    );
    expect(html).toContain("Nicht sichtbar");
  });

  it("DEF-JC-001/002/003: zeigt Funktion neben Einheit, nutzt kein h1 und kürzt Rollenpillen nicht mitten im Wort", () => {
    const basis = testMandant();
    const personenMitEinheit = basis.personen.map((p) => ({
      ...p,
      zugehoerigkeit: [{ ab: p.eintritt || "2022-01-01", einheitId: p.einheit }],
    }));
    const m = {
      ...basis,
      rollennamen: { mitarbeiter: "Arbeitnehmer" },
      personen: personenMitEinheit,
    };
    const html = renderToStaticMarkup(
      createElement(TabletPersonalSplit, {
        sitz: { rolle: "leitung", mandant: m, person: m.personen[0] },
        ym: "2026-12",
      }),
    );
    expect(html).not.toMatch(/<h1\b/i);
    expect(html).toContain('<h2 class="tk-titel">Personal</h2>');

    const tbodyMatch = html.match(/<tbody>([\s\S]*?)<\/tbody>/);
    expect(tbodyMatch).toBeTruthy();
    const tbody = tbodyMatch[1];

    // DEF-JC-001: gespeicherte Funktion bleibt trotz zugeordneter Einheit in der Masterliste sichtbar
    expect(tbody).toContain("Stationsleitung · Team Alpha");
    expect(tbody).toContain("Pflegefachkraft · Team Alpha");
    expect(tbody).toContain("Springer · Team Beta");
    expect(tbody).toContain('title="Pflegefachkraft · Team Alpha"');

    // DEF-JC-003: volle Rollenbezeichnung mit title-Attribut statt .slice(0, 10)
    expect(tbody).toContain('title="Organisationsleitung"');
    expect(tbody).toContain('<span class="tps-rolle-text">Organisationsleitung</span>');
    expect(tbody).toContain('title="Arbeitnehmer"');
    expect(tbody).toContain('<span class="tps-rolle-text">Arbeitnehmer</span>');
    expect(tbody).not.toContain(">Organisati<");
    expect(tbody).not.toContain(">Arbeitnehm<");
    expect(tbody).not.toContain(">Mitarbeite<");

    const srcSplit = readFileSync(resolve(ROOT, "src/tablet/TabletPersonalSplit.jsx"), "utf8");
    expect(srcSplit).not.toMatch(/rollenName\([^)]*\)\.slice\(\s*0\s*,\s*10\s*\)/);
    expect(css).toMatch(/\.tps-rolle-text\s*\{[^}]*text-overflow:\s*ellipsis/s);
    expect(css).toMatch(/\.tps-rolle-text\s*\{[^}]*white-space:\s*nowrap/s);

    // Auch Mitarbeiter ohne gesetzte Funktion erhalten keine redundante doppelte Rollenanzeige in aktiver Zeile,
    // aber den Rollennamen als Fallback bei ausgetretenen Personen ohne Funktion.
    const mOhneFunktion = {
      ...basis,
      personen: [
        { ...personenMitEinheit[1], funktion: "" },
        { ...personenMitEinheit[2], funktion: "" },
      ],
    };
    const htmlOhne = renderToStaticMarkup(
      createElement(TabletPersonalSplit, {
        sitz: { rolle: "leitung", mandant: mOhneFunktion, person: personenMitEinheit[0] },
        ym: "2026-12",
      }),
    );
    const tbodyOhne = htmlOhne.match(/<tbody>([\s\S]*?)<\/tbody>/)[1];
    expect(tbodyOhne).toContain('title="Team Alpha"');
    expect(tbodyOhne).toContain('<span class="tps-rolle-text">Mitarbeiter</span>');
    expect(tbodyOhne).toContain("Mitarbeiter · Team Beta");
  });
});
