/* ==========================================================================
   BUNDLE-E (B-10 / D-03): FB4-02, FB4-17, WP-I21

   Prüft alle intern lösbaren Restpunkte ohne bezahlte APIs, ohne Netz und
   ohne Änderung an den 5 Bundle-D-Gateway-Dateien (PR #817):
     1. FB4-02: serverseitige F7A-Tabellen-Maskierung (altplan-maskierung.mjs)
        + ungeänderte Hart-Sperren (KI_PORT_AUS, FREISCHALTUNG_GESPERRT.F7A,
        KI_GESPERRT.F7A, faktenpaketBilden).
     2. FB4-17: alle 5 neuen deterministischen Lösungswege in F3
        ausfallvorschlag.mjs (Bereitschaft, Standortwechsel/Springerpool,
        Teilung, Verschiebung, Mehrarbeit) + RB-5/Datenschutz/Grenzen/UI.
     3. WP-I21: Gold-Testsätze, Schattenbetrieb mit Mock-Adapter (attrappe.mjs)
        und fail-closed Regression-Gate (pruefungen/intelligence-regression-gate.mjs),
        inkl. apiBudget: null und 0 bezahlter Aufrufe.
   ========================================================================== */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { altplanTabelleMaskieren, f7aWertMaskieren, F7A_MASKIERUNG_GRENZEN } from "../server/lib/intelligence/funktionen/altplan-maskierung.mjs";
import { sperrlisteBilden } from "../server/lib/intelligence/leckpruefung.mjs";
import { FREISCHALTUNG_GESPERRT } from "../server/lib/intelligence/positivliste.mjs";
import { KI_GESPERRT } from "../server/lib/ki-steuerung.mjs";
import { KI_PORT_AUS } from "../server/lib/import/ki-schnittstelle.mjs";
import { faktenpaketBilden } from "../server/lib/intelligence/faktenpaket.mjs";
import { ausfallVorschlag, WEGE_ARTEN, WEGE_GRENZEN, zugehoerigkeitFuerTag, pauseFuerDauerMin } from "../server/lib/intelligence/funktionen/ausfallvorschlag.mjs";
import { einheitAm } from "../server/lib/fachpruefung.mjs";
import { offenePersonenAm } from "../server/lib/klaerung.mjs";
import { mehrarbeitWirksam } from "../server/lib/planer-mehrarbeit.mjs";
import { STARTSTUFE } from "../server/lib/intelligence/gateway/router.mjs";
import { deepFreeze } from "../server/lib/intelligence/felder.mjs";
import { AusfallVorschlag, WEG_TEXTE } from "../src/ansichten/intelligence/AusfallVorschlag.jsx";
import {
  GOLD_TESTSAETZE,
  EXTERN_OFFEN_WPI21,
  apiBudgetStatusLesen,
  schattenlaufAusfuehren,
  metrikenBerechnen,
  regressionGateBewerten,
} from "./intelligence-regression-gate.mjs";
import { faktenquelleErzeugen } from "../server/lib/engine/rechenkern.mjs";
import { leitstandFaktenquelle } from "../server/lib/intelligence/funktionen/leitstand-fakten.mjs";
import { personalansatzFaktenquelle, personalansatzGegenrechnung } from "../server/lib/intelligence/funktionen/personalansatz-fakten.mjs";
import { rechenkernGegenrechnungErzeugen } from "../server/lib/intelligence/funktionen/rechenkern-gegenrechnung.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import {
  VERSIONEN,
  ZR,
  bestand,
  S,
  vollQuelle,
  schluesselbundTest,
  registryTest,
  testLimits,
  NAMENSPOLITIK_TEST,
  sitzung,
} from "./intelligence-gateway-fixture.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const AN = { prozess: () => "an", laufzeit: () => "an" };
const HEUTE = "2026-11-02";
const TAG = "2026-11-04";
const VORTAG = "2026-11-03";

const P = (id, vn, nn, extra = {}) => ({
  id, vorname: vn, nachname: nn, rolle: "mitarbeiter", bereich: "e1", wochenstunden: 38, imSchichtdienst: true,
  qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra,
});
const basisBetrieb = (personen, abweichungen, extra = {}) => ({
  id: "m1", name: "Testheim", einheiten: [{ id: "e1", name: "Station Eins" }], bundesland: "HB",
  einstellungen: { ruhezeit: 11, maxFolge: 6 }, qualifikationen: [],
  dienstarten: [
    { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    { id: "S", kurz: "S", name: "Spät", start: "14:00", ende: "22:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
  ],
  personen: [P("l1", "Lena", "Brandt", { rolle: "leitung", imSchichtdienst: false }), ...personen],
  abweichungen, abwesenheiten: [], krankmeldungen: [], klaerung: [], notizen: {}, ...extra,
});
const rufF3 = (b, extra = {}) => ausfallVorschlag({
  ausgeschlossenAm: offenePersonenAm,
  sitzung: S.leitung,
  anfrage: { ausfaelle: [{ personId: "x1", von: TAG }] },
  heute: HEUTE,
  ladeBestand: async () => bestand(b),
  schalter: AN,
  funktionenFreigegeben: ["F3"],
  ...extra,
});

/* ==========================================================================
   1. FB4-02 — Serverseitige F7A-Tabellen-Maskierung + Sperren unangetastet
   ========================================================================== */
describe("FB4-02: serverseitige F7A-Tabellen-Maskierung vor der Leck-Prüfung", () => {
  const mandant = {
    id: "m1", name: "Haus Sonnenblick", einheiten: [{ id: "e1", name: "Wohnbereich Eiche" }], standorte: [], qualifikationen: [],
    personen: [{ id: "p1", vorname: "Erika", nachname: "Musterfrau", personalnummer: "4711", email: "erika@example.test", qualifikationen: [] }],
  };
  const sperrliste = sperrlisteBilden(mandant, { raum: "raum-f7a-test" });
  const leereSperrliste = sperrlisteBilden({ id: "m0", name: "Leer", personen: [], einheiten: [], standorte: [], qualifikationen: [] }, { raum: "raum-leer" });

  it("Listentabelle: kanonische Köpfe erlaubt, unbekannte Köpfe werden Platzhalter, Personenspalten geben nie Proben aus", () => {
    const tabelle = [
      ["Personalnummer", "Nachname", "Datum", "Kürzel", "Musterfrau", "Hans Schmidt", "Bemerkung"],
      ["4711", "Musterfrau", "04.11.2026", "F1", "Erika", "schwanger", "Krankmeldung 01.02.2026"],
      ["9999", "Neuperson", "05.11.2026", "S2", "Otto", "Test", "Urlaub"],
    ];
    const eingefroren = deepFreeze(structuredClone(tabelle));
    const r = altplanTabelleMaskieren({ tabelle: eingefroren, sperrliste, proben: 3 });
    expect(r.ok).toBe(true);
    expect(r.aufbau).toBe("liste");
    expect(r.maskiert).toBe(true);
    expect(r.freischaltungGesperrt).toBe(true);
    expect(r.paket.spalten.map((s) => [s.ueberschrift, s.art, s.personenSpalte])).toEqual([
      ["Personalnummer", "feldname", true],
      ["Nachname", "feldname", true],
      ["Datum", "feldname", false],
      ["Kuerzel", "feldname", false],
      ["Spalte 5", "platzhalter", false],
      ["Spalte 6", "platzhalter", false],
      ["Spalte 7", "platzhalter", false],
    ]);
    expect(r.paket.spalten[0].proben).toEqual([]);
    expect(r.paket.spalten[1].proben).toEqual([]);
    expect(r.paket.spalten[3].proben).toEqual(["A9"]);
    /* A1: Platzhalter-Spalten erhalten NIEMALS Proben (auch keine Formmasken). */
    expect(r.paket.spalten[4].proben).toEqual([]);
    expect(r.paket.spalten[5].proben).toEqual([]);
    expect(r.paket.spalten[6].proben).toEqual([]);
    expect(r.fremdtextBloecke).toHaveLength(1);
    const json = JSON.stringify(r);
    expect(json).not.toMatch(/4711|9999|Musterfrau|Neuperson|Erika|Otto|Schmidt|Hans|schwanger|Krankmeldung|Urlaub|04\.11\.2026/i);
  });

  it("Matrixtabelle: Tagesspalten werden neutral zu Tag N (kein Rohdatum/Geburtsdatum), auch mit explizitem Jahr", () => {
    const tabelle = [
      ["Name", "01.11.", "02.11.", "12.05.1990", "Ayse Yilmaz"],
      ["Müller, Erika", "F", "S", "N", "x"],
    ];
    const r = altplanTabelleMaskieren({ tabelle, sperrliste: leereSperrliste, jahr: 2026, proben: 2 });
    expect(r.ok).toBe(true);
    expect(r.aufbau).toBe("matrix");
    expect(r.paket.spalten.map((s) => [s.ueberschrift, s.art])).toEqual([
      ["Name", "feldname"],
      ["Tag 1", "tagesspalte"],
      ["Tag 2", "tagesspalte"],
      ["Tag 3", "tagesspalte"],
      ["Spalte 5", "platzhalter"],
    ]);
    const text = JSON.stringify(r);
    expect(text).not.toMatch(/01\.11|02\.11|12\.05\.1990|Ayse|Yilmaz|Müller|Erika/i);
  });

  it("Ohne erkannte Kopfzeile oder mit kopfzeile:false: ausschließlich Platzhalter; keine Datenzeile rutscht als Kopf durch", () => {
    const tabelle = [
      ["Hans Schmidt", "Yilmaz Ayse", "Pflege Nord", "Geburtsort Ankara"],
      ["Erik Mustermann", "Ali Demir", "Pflege Süd", "Bochum"],
    ];
    const r = altplanTabelleMaskieren({ tabelle, sperrliste: leereSperrliste, proben: 2 });
    expect(r.ok).toBe(true);
    expect(r.aufbau).toBe("unbekannt");
    expect(r.paket.spalten.every((s) => s.art === "platzhalter" && s.proben.length === 0)).toBe(true);
    expect(JSON.stringify(r)).not.toMatch(/Schmidt|Yilmaz|Pflege|Ankara|Mustermann|Demir|Bochum/i);

    const mitKopf = [["Personalnummer", "Datum", "Kürzel"], ["4711", "04.11.2026", "F"]];
    const aus = altplanTabelleMaskieren({ tabelle: mitKopf, sperrliste, kopfzeile: false, proben: 3 });
    expect(aus.ok).toBe(true);
    expect(aus.paket.spalten.every((s) => s.art === "platzhalter" && s.proben.length === 0)).toBe(true);
  });

  it("Fail-closed: fehlende/ungültige Sperrliste -> KI_LECK; leere/übergroße Tabelle -> KI_EINGABE; Wertmaskierung längenbegrenzt", () => {
    const tab = [["Name", "Datum", "Kürzel"], ["A", "01.11.2026", "F"]];
    for (const sp of [undefined, null, {}, [], "x", { luecke: false }]) {
      expect(altplanTabelleMaskieren({ tabelle: tab, sperrliste: sp })).toMatchObject({ ok: false, code: "KI_LECK", freischaltungGesperrt: true });
    }
    expect(altplanTabelleMaskieren({ tabelle: [], sperrliste })).toMatchObject({ ok: false, code: "KI_EINGABE" });
    expect(altplanTabelleMaskieren({ tabelle: [Array(F7A_MASKIERUNG_GRENZEN.spalten + 1).fill("x")], sperrliste })).toMatchObject({ ok: false, code: "KI_EINGABE" });
    expect(f7aWertMaskieren("Müller, Erika")).toBe("Aa, Aa");
    expect(f7aWertMaskieren("01.02.1990")).toBe("9.9.9");
    expect(f7aWertMaskieren("-----")).toBe("-");
    expect(f7aWertMaskieren("a...b///c")).toBe("a.a/a");
    expect(f7aWertMaskieren({ typ: "datum", text: "15.03.2026" })).toBe("9.9.9");
    expect(f7aWertMaskieren("x".repeat(500)).length).toBeLessThanOrEqual(F7A_MASKIERUNG_GRENZEN.probeZeichen);
  });

  it("Externe Sperren bleiben unangetastet: KI_PORT_AUS zu; F7A-Fremdtext nur maskiert (rohe Zellen -> KI_FUNKTION); kein Gateway/Netz/Env in altplan-maskierung.mjs", async () => {
    expect(KI_PORT_AUS.status()).toEqual({ aktiv: false, grund: "schalter" });
    /* Die frühere Funktionssperre ist aufgehoben (lokaler, maskierter Weg); sie ist durch die Maskierungspflicht ersetzt. */
    expect(FREISCHALTUNG_GESPERRT.F7A).toBeUndefined();
    expect(KI_GESPERRT.F7A).toBeUndefined();
    await expect(faktenpaketBilden({
      sitzung: S.leitung,
      ladeBestand: async () => bestand(),
      funktion: "F7A",
      eingabe: { zeitraum: ZR, fremdtext: ["Spalte 1"] },
      kontext: "ctx-f7a-test",
      aliasSchluessel: schluesselbundTest().stand().alias.schluessel,
      versionen: VERSIONEN,
    })).rejects.toMatchObject({ code: "KI_FUNKTION" });
    const src = readFileSync(path.join(WURZEL, "server/lib/intelligence/funktionen/altplan-maskierung.mjs"), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "");
    expect(src).not.toMatch(/gateway|process\.env|node:fs|node:http|node:net|\bfetch\s*\(/i);
  });
});

/* ==========================================================================
   2. FB4-17 — Alle 5 neuen deterministischen Lösungswege in F3
   ========================================================================== */
describe("FB4-17: F3 ausfallvorschlag.mjs — 5 neue deterministische Lösungswege", () => {
  it("exportiert alle 6 Lösungswege in WEGE_ARTEN und behält WEGE_GRENZEN.wege = 3", () => {
    expect(WEGE_ARTEN).toEqual(["tauschkette", "bereitschaft", "standortwechsel", "teilung", "verschiebung", "mehrarbeit"]);
    expect(WEGE_GRENZEN.wege).toBe(3);
  });

  it("Weg 1 (bereitschaft): Rufbereitschafts-Dienst oder Bereitschaftsmodul-Eintrag übernimmt den Ausfall; offener Fall bleibt ausgeschlossen", async () => {
    const mitRuf = basisBetrieb(
      [P("x1", "Xaver", "Ausfall"), P("r1", "Rita", "Ruf")],
      { [`x1|${TAG}`]: "F", [`r1|${TAG}`]: "RB" },
      { dienstarten: [
        { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
        { id: "RB", kurz: "RB", name: "Rufbereitschaft", form: "ruf", start: "14:00", ende: "22:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      ] },
    );
    const r = (await rufF3(mitRuf)).ergebnisse[0];
    expect(r.direkt).toEqual([]);
    expect(r.abweichung).toBeNull();
    expect(r.wege).toEqual([{
      weg: "bereitschaft",
      offeneLuecke: { art: "rufbereitschaft", dienst: { id: "RB", kurz: "RB", beginn: "14:00", ende: "22:00" } },
      hinweis: "Rufbereitschaft wird frei und muss neu besetzt werden.",
      schritte: [{ personId: "r1", name: "Rita Ruf", uebernimmt: { id: "F", kurz: "F", beginn: "06:00", ende: "14:00" }, ruheIstMin: null }],
    }]);

    /* Anheftung sperrt Freistellung der Rufbereitschaft */
    const angeheftet = { ...mitRuf, angeheftet: { [`r1|${TAG}`]: { am: "2026-11-01T08:00:00Z", vonRolle: "leitung" } } };
    expect((await rufF3(angeheftet)).ergebnisse[0].wege).toEqual([]);

    /* RB-5: offener Krankmeldungsfall schließt r1 aus */
    const mitFall = {
      ...mitRuf,
      krankmeldungen: [{ id: "km1", personId: "r1", von: TAG, bis: TAG, status: "eingegangen", verlauf: [], notiz: "Diagnose" }],
    };
    const rFall = (await rufF3(mitFall)).ergebnisse[0];
    expect(rFall.wege).toEqual([]);
    expect(JSON.stringify(rFall)).not.toMatch(/r1|Rita|Diagnose|km1/i);

    /* Modul-Eintrag in `bereitschaft` wird fail-closed NICHT freigegeben (keine unmodellierte Doppelbelegung) */
    const mitModul = basisBetrieb(
      [P("x1", "Xaver", "Ausfall"), P("r2", "Ralf", "Bereit")],
      { [`x1|${TAG}`]: "F", [`r2|${TAG}`]: "RB" },
      {
        dienstarten: [
          { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
          { id: "RB", kurz: "RB", name: "Rufbereitschaft", form: "ruf", start: "16:00", ende: "23:00" },
        ],
        bereitschaftStufen: [{ id: "st1", name: "Ruf", art: "rufbereitschaft", faktor: null }],
        bereitschaft: { [`r2|${TAG}`]: { stufe: "st1", beginn: "16:00", ende: "23:00" } },
      },
    );
    expect((await rufF3(mitModul)).ergebnisse[0].wege).toEqual([]);

/* Übernacht-Modul-Eintrag vom Vortag (22:00–06:00), nicht-normiert (22:00–6:00) sowie fehlende Zeiten -> fail-closed [] */
    for (const [label, eintrag] of [
      ["22:00–06:00", { stufe: "st1", beginn: "22:00", ende: "06:00" }],
      ["22:00–6:00", { stufe: "st1", beginn: "22:00", ende: "6:00" }],
      ["ohne Zeiten", { stufe: "st1" }],
      ["ohne Beginn", { stufe: "st1", ende: "14:00" }],
      ["ohne Ende", { stufe: "st1", beginn: "06:00" }],
    ]) {
      const mitVorNachtModul = { ...mitModul, bereitschaft: { [`r2|${VORTAG}`]: eintrag } };
      expect((await rufF3(mitVorNachtModul)).ergebnisse[0].wege, label).toEqual([]);
    }
    /* Gegenprobe: abgeschlossener Tages-Modul-Eintrag vom Vortag (06:00–14:00) blockiert den Ausfalltag nicht */
    const mitVorTagModul = { ...mitModul, bereitschaft: { [`r2|${VORTAG}`]: { stufe: "st1", beginn: "06:00", ende: "14:00" } } };
    expect((await rufF3(mitVorTagModul)).ergebnisse[0].wege.map((w) => w.weg)).toEqual(["bereitschaft"]);
  });

  it("Weg 2 (standortwechsel): wechselt freie Person eines anderen Standorts/Pools nach temporärer Einheitsprüfung, wahrt harte Regeln", async () => {
    const b = basisBetrieb(
      [
        P("x1", "Xaver", "Ausfall", { bereich: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }),
        P("s2", "Sven", "Anderort", { bereich: "e2", springer: false, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] }),
      ],
      { [`x1|${TAG}`]: "F" },
      {
        standorte: [{ id: "st1", name: "Nord" }, { id: "st2", name: "Süd" }],
        einheiten: [
          { id: "e1", name: "Station Nord", standortId: "st1" },
          { id: "e2", name: "Station Süd", standortId: "st2" },
        ],
        module: { bereichsplan: true },
        bereichsPlan: { [`s2|${TAG}`]: "b2" },
      },
    );
    b.einheiten[1].bereiche = [{ id: "b2", name: "Süd-A", soll: { F: 1 } }];
    /* Wenn `s2` von `vorgaben` in e1 ausgeschlossen wäre, oder `bereitschaft`/unit: prüfe auch direktes Pool-Setup mit anderer Einheit + Bereichsregel */
    const bMitBlocker = structuredClone(b);
    bMitBlocker.dienstarten[0].einheitId = "e1";
    /* s2 ohne Blocker ist bereits in direkt (Engine verhaltensgleich). Mit explizitem Ausfall-Fallback prüfen wir standortWege fail-closed:
       bei Ruhezeitverstoß darf auch ein anderer Standort NIE als zulässig gemeldet werden! */
    const bRuhe = structuredClone(bMitBlocker);
    bRuhe.abweichungen[`s2|${VORTAG}`] = "S";
    const rRuhe = (await rufF3(bRuhe)).ergebnisse[0];
    expect(rRuhe.direkt).toEqual([]);
    expect(rRuhe.wege).toEqual([]);
    expect(rRuhe.abweichung).toMatchObject({ aussage: "nicht_loesbar_ohne_regelabweichung", regel: "ruhezeitGesetz" });

    /* Positive Standortwechsel-Probe: s2 ist in Einheit e2 (Standort st2) an eine einheitenspezifische Vorgabe gebunden,
       die in Ziel-Einheit e1 (Standort st1) nicht gilt — alle gesetzlichen/Ruhezeit-/Folgeregeln bleiben unverändert wirksam! */
    const bPos = basisBetrieb(
      [
        P("x1", "Xaver", "Ausfall", { bereich: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }),
        P("s2", "Sven", "Anderort", { bereich: "e2", springer: false, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] }),
      ],
      { [`x1|${TAG}`]: "F", [`s2|${VORTAG}`]: "F" },
      {
        standorte: [{ id: "st1", name: "Nord" }, { id: "st2", name: "Süd" }],
        einheiten: [
          { id: "e1", name: "Station Nord", standortId: "st1" },
          { id: "e2", name: "Station Süd", standortId: "st2" },
        ],
        vorgaben: [{
          id: "v-e2", name: "Süd-Max-1-F", regelart: "musterregel",
          parameter: { art: "hoechstensFolge", klassen: ["F"], max: 1, danachFrei: 0 },
          geltung: { art: "einheit", einheiten: ["e2"] }, bezug: "monat", staerke: "muss", prioritaet: 1,
          grundlage: { art: "hausregel" }, status: "aktiv",
        }],
      },
    );
    const rPos = (await rufF3(bPos)).ergebnisse[0];
    expect(rPos.direkt).toEqual([]);
    expect(rPos.wege).toEqual([{
      weg: "standortwechsel",
      pool: false,
      schritte: [{ personId: "s2", name: "Sven Anderort", uebernimmt: { id: "F", kurz: "F", beginn: "06:00", ende: "14:00" }, ruheIstMin: 960 }],
    }]);
    /* Zugehörigkeitshistorie bleibt am Originalobjekt unverändert; Anheftung sperrt Standortwechsel */
    expect(bPos.personen[2].zugehoerigkeit).toEqual([{ ab: "2020-01-01", einheitId: "e2" }]);
    expect((await rufF3({ ...bPos, angeheftet: { [`s2|${TAG}`]: { am: "2026-11-01T08:00:00Z", vonRolle: "leitung" } } })).ergebnisse[0].wege).toEqual([]);

    /* zugehoerigkeitFuerTag: (a) ersetzt bestehenden Eintrag mit ab === d statt zu duplizieren; (b) setzt Springer ohne Einheit (null) nach Tag d zurück */
    const ersetzt = zugehoerigkeitFuerTag(
      [{ ab: "2020-01-01", einheitId: "e2" }, { ab: TAG, einheitId: "e2" }, { ab: "2026-12-01", einheitId: "e3" }],
      TAG, "e1", "e2",
    );
    expect(ersetzt.filter((z) => z.ab === TAG)).toEqual([{ ab: TAG, einheitId: "e1" }]);
    expect(einheitAm({ zugehoerigkeit: ersetzt }, VORTAG)).toBe("e2");
    expect(einheitAm({ zugehoerigkeit: ersetzt }, TAG)).toBe("e1");
    expect(einheitAm({ zugehoerigkeit: ersetzt }, "2026-11-05")).toBe("e2");
    expect(einheitAm({ zugehoerigkeit: ersetzt }, "2026-12-01")).toBe("e3");

    const springerOhneEinheit = zugehoerigkeitFuerTag([], TAG, "e1", null);
    expect(einheitAm({ zugehoerigkeit: springerOhneEinheit }, VORTAG)).toBeNull();
    expect(einheitAm({ zugehoerigkeit: springerOhneEinheit }, TAG)).toBe("e1");
    expect(einheitAm({ zugehoerigkeit: springerOhneEinheit }, "2026-11-05")).toBeNull();

    /* ArbZG § 4 Pausen-Grenzen exakt: 360->0, 361->30, 540->30, 541->45 */
    expect([360, 361, 540, 541].map(pauseFuerDauerMin)).toEqual([0, 30, 30, 45]);

    /* Gegenprobe: ein `standortwechsel`-Objekt rendert in AusfallVorschlag.jsx sauber mit Label „Anderer Standort“ ohne ID */
    const html = renderToStaticMarkup(h(AusfallVorschlag, {
      rolle: "leitung",
      ergebnis: {
        funktion: "F3",
        ergebnisse: [{
          personId: "x1", datum: TAG, name: "Xaver", status: "ok",
          dienst: { id: "F", kurz: "F", beginn: "06:00", ende: "14:00" },
          direkt: [], nahe: [],
          wege: [{ weg: "standortwechsel", pool: true, schritte: [{ personId: "s2", name: "Sven Anderort", uebernimmt: { id: "F", kurz: "F", beginn: "06:00", ende: "14:00" }, ruheIstMin: null }] }],
        }],
      },
    }));
    expect(html).toContain(WEG_TEXTE.standortwechsel);
    expect(html).toContain("Sven Anderort");
    expect(html).not.toMatch(/s2|x1|\bKI\b/);
  });

  it("Weg 3 (teilung): teilt eine 8h-Schicht in zwei 4h-Hälften für zwei verschiedene zulässige Personen; lehnt Posten & kurze Schichten ab", async () => {
    /* Ruhezeit-Sandwich: Tag-Dienst 08:00–16:00.
       p1 hat am Folgetag (05.11.) ab 01:00 Dienst -> volle 08-16 lässt nur 9 h (< 11 h), Hälfte 08-12 lässt 13 h (zulässig!).
       p2 hat am Vortag (03.11.) bis 23:00 Dienst -> volle 08-16 lässt nur 9 h (< 11 h), Hälfte 12-16 lässt 13 h (zulässig!). */
    const b = basisBetrieb(
      [
        P("x1", "Xaver", "Ausfall"),
        P("p1", "Paula", "Morgen"),
        P("p2", "Peter", "Nachmittag"),
      ],
      { [`x1|${TAG}`]: "F", "p1|2026-11-05": "N01", [`p2|${VORTAG}`]: "S23" },
      { dienstarten: [
        { id: "F", kurz: "F", name: "Tag", start: "08:00", ende: "16:00", pause: 45, zuschlaege: { nacht: 25 }, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
        { id: "N01", kurz: "N", name: "Frühnacht", start: "01:00", ende: "09:00" },
        { id: "S23", kurz: "S", name: "Spät23", start: "15:00", ende: "23:00" },
      ] },
    );
    const r = (await rufF3(deepFreeze(b))).ergebnisse[0];
    expect(r.direkt).toEqual([]);
    expect(r.wege).toHaveLength(1);
    /* Keine doppelte Pause aus Original-`pause: 45`: zwei 4h-Hälften erhalten jeweils pauseMin: 0 nach § 4 ArbZG. */
    expect(r.wege[0]).toEqual({
      weg: "teilung",
      schritte: [
        { personId: "p1", name: "Paula Morgen", uebernimmt: { id: "F", kurz: "F 1/2", beginn: "08:00", ende: "12:00", pauseMin: 0 }, ruheIstMin: null },
        { personId: "p2", name: "Peter Nachmittag", uebernimmt: { id: "F", kurz: "F 2/2", beginn: "12:00", ende: "16:00", pauseMin: 0 }, ruheIstMin: 780 },
      ],
    });
    expect(JSON.stringify(r)).not.toMatch(/__f3_teil|zuschlaege/);

    /* 13h-Schicht (06:00–19:00) geteilt in 6,5h + 6,5h -> je 30 Min. Pause nach § 4 ArbZG */
    const lang = basisBetrieb(
      [P("x1", "Xaver", "Ausfall"), P("p1", "Paula", "Morgen"), P("p2", "Peter", "Nachmittag")],
      { [`x1|${TAG}`]: "F13", "p1|2026-11-05": "N04", [`p2|${VORTAG}`]: "S22" },
      { dienstarten: [
        { id: "F13", kurz: "L", name: "Lang", start: "06:00", ende: "19:00", pause: 180, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
        { id: "N04", kurz: "N", name: "Nacht04", start: "01:00", ende: "09:00" },
        { id: "S22", kurz: "S", name: "Spät22", start: "14:00", ende: "22:00" },
      ] },
    );
    const rLang = (await rufF3(lang)).ergebnisse[0];
    expect(rLang.wege).toHaveLength(1);
    expect(rLang.wege[0].schritte.map((s) => s.uebernimmt.pauseMin)).toEqual([30, 30]);

    /* Zu kurz (< 4h) darf nicht geteilt werden */
    const kurz = structuredClone(b);
    kurz.dienstarten[0] = { id: "F", kurz: "F", name: "Kurz", start: "08:00", ende: "11:30" };
    expect((await rufF3(kurz)).ergebnisse[0].wege).toEqual([]);

    /* Posten-Schicht darf nicht geteilt werden */
    const posten = structuredClone(b);
    posten.dienstarten[0].posten = true;
    expect((await rufF3(posten)).ergebnisse[0].wege).toEqual([]);

    /* FB4-17 / § 5 ArbZG: Nachtschicht (22:00–06:00) darf nicht so geteilt werden, dass die 2. Hälfte (02:00–06:00)
       fälschlich am Morgen des Ausfalltags statt am Folgetag geprüft wird: p1 hat am 05.11. ab 13:00 (volle Nacht 7 h,
       Hälfte 22–02 11 h), p2 hat am 05.11. Früh 06:00 (volle Nacht und echte 2. Hälfte 02–06 am 05.11. lassen 0 h Ruhe!). */
    const nacht = basisBetrieb(
      [P("x1", "Xaver", "Ausfall"), P("p1", "Paula", "Erste"), P("p2", "Peter", "Zweite")],
      { [`x1|${TAG}`]: "N", "p1|2026-11-05": "A13", "p2|2026-11-05": "F" },
      {
        einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 },
        dienstarten: [
          { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
          { id: "A13", kurz: "A", name: "Abend13", start: "13:00", ende: "18:00" },
          { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
        ],
      },
    );
    expect((await rufF3(nacht)).ergebnisse[0].wege).toEqual([]);

    /* 18:00–02:00 (2. Hälfte 22:00–02:00 beginnt noch am Ausfalltag): erlaubt, prüft aber Ruhezeit gegen Folgetag 06:00 (4 h < 11 h). */
    const abendNacht = basisBetrieb(
      [P("x1", "Xaver", "Ausfall"), P("p1", "Paula", "Erste"), P("p2", "Peter", "Kurzruhe"), P("p3", "Petra", "Zweite")],
      { [`x1|${TAG}`]: "AN", "p1|2026-11-05": "A09", "p2|2026-11-05": "F", [`p3|${VORTAG}`]: "N23" },
      {
        einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 },
        dienstarten: [
          { id: "AN", kurz: "AN", name: "Abendnacht", start: "18:00", ende: "02:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
          { id: "A09", kurz: "A", name: "Tag09", start: "09:00", ende: "13:00" },
          { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
          { id: "N23", kurz: "NV", name: "Vornacht", start: "23:00", ende: "08:00" },
        ],
      },
    );
    const rAbendNacht = (await rufF3(abendNacht)).ergebnisse[0];
    const teilungen = rAbendNacht.wege.filter((w) => w.weg === "teilung");
    expect(teilungen).toHaveLength(1);
    expect(teilungen[0].schritte.map((s) => [s.personId, s.uebernimmt.beginn, s.uebernimmt.ende])).toEqual([
      ["p1", "18:00", "22:00"],
      ["p3", "22:00", "02:00"],
    ]);
    expect(rAbendNacht.wege.flatMap((w) => w.schritte.map((s) => s.personId))).not.toContain("p2"); // kollision-ok: feste Test-Personen-ID p2 aus dem lokalen Fixture
  });

  it("Weg 4 (verschiebung): verschiebt Beginn/Ende um ±30/±60 Min. bei gleicher Dauer; wahrt Obergrenze maxVerschiebungMin & lehnt 180 Min. ohne Konfig ab", async () => {
    /* Spätdienst Vortag endet 19:30 (1170). Früh 06:00 -> nur 10,5h (630 min) Ruhe. +30 Min (06:30–14:30) -> exakt 11h (660 min)! */
    const b = basisBetrieb(
      [P("x1", "Xaver", "Ausfall"), P("v1", "Vera", "Verschub")],
      { [`x1|${TAG}`]: "F", [`v1|${VORTAG}`]: "S1930" },
      { dienstarten: [
        { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
        { id: "S1930", kurz: "S", name: "Spät", start: "12:00", ende: "19:30" },
      ] },
    );
    const r = (await rufF3(b)).ergebnisse[0];
    expect(r.direkt).toEqual([]);
    expect(r.wege).toEqual([{
      weg: "verschiebung",
      verschiebungMin: 30,
      schritte: [{ personId: "v1", name: "Vera Verschub", uebernimmt: { id: "F", kurz: "F", beginn: "06:30", ende: "14:30" }, ruheIstMin: 660 }],
    }]);

    /* maxVerschiebungMin: 0 schaltet Verschiebung komplett ab (fail closed) */
    const aus = structuredClone(b);
    aus.einstellungen.maxVerschiebungMin = 0;
    expect((await rufF3(aus)).ergebnisse[0].wege).toEqual([]);

    /* 180 Min. Lücke (Vortag bis 22:00) wird mit Standardgrenze ±60 Min. NICHT überbrückt */
    const weit = structuredClone(b);
    weit.dienstarten[1].ende = "22:00";
    expect((await rufF3(weit)).ergebnisse[0].wege).toEqual([]);

    /* P0 ArbZG § 5 Pflicht-Regressionstest: gleicher Dienst am Vortag (08:00–21:00, pause 180 -> 10h netto).
       Original-Ruhezeit = 11h. Delta -60 Min. (07:00–20:00) darf Vortag NICHT mitverschieben -> echte Ruhe 10h (< 11h) -> KEIN Weg! */
    const p0 = basisBetrieb(
      [P("x1", "Xaver", "Ausfall"), P("v1", "Vera", "Vortag")],
      { [`x1|${TAG}`]: "D13", [`v1|${VORTAG}`]: "D13" },
      { dienstarten: [{ id: "D13", kurz: "D", name: "Tag13", start: "08:00", ende: "21:00", pause: 180, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }] },
    );
    expect((await rufF3(p0)).ergebnisse[0].wege).toEqual([]);

    /* Spätdienst am Vortag (Ende 18:30), Früh 06:00, Delta -60 Min. (05:00–13:00) -> 10,5h Ruhe < 11h -> KEIN Weg! */
    const spaetVortag = basisBetrieb(
      [P("x1", "Xaver", "Ausfall"), P("v1", "Vera", "Spaet")],
      { [`x1|${TAG}`]: "F", [`v1|${VORTAG}`]: "S1830" },
      { dienstarten: [
        { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
        { id: "S1830", kurz: "S", name: "Spät1830", start: "10:30", ende: "18:30" },
      ] },
    );
    expect((await rufF3(spaetVortag)).ergebnisse[0].wege).toEqual([]);

    /* Ungültiges maxVerschiebungMin (nicht ganzzahlig / negativ / Text) -> fail-closed [] (nie stiller Fallback auf 60) */
    for (const schlecht of [1.5, -30, "60", Number.NaN]) {
      const bad = structuredClone(b);
      bad.einstellungen.maxVerschiebungMin = schlecht;
      expect((await rufF3(bad)).ergebnisse[0].wege, String(schlecht)).toEqual([]);
    }

    /* FB4-17 / § 5 ArbZG: Nachtschicht über Mitternacht darf bei Verschiebung nie auf 00:00 des Ausfalltags
       zurückspringen (23:30–07:30 +30 Min. → 00:00–08:00 würde 24 h zu früh geprüft; erlaubt ist nur -30 → 23:00–07:00). */
    const nacht2330 = basisBetrieb(
      [P("x1", "Xaver", "Ausfall"), P("v1", "Vera", "Nacht")],
      { [`x1|${TAG}`]: "N2330", "v1|2026-11-05": "A18" },
      {
        einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 },
        dienstarten: [
          { id: "N2330", kurz: "N", name: "Nacht2330", start: "23:30", ende: "07:30", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
          { id: "A18", kurz: "A", name: "Abend18", start: "18:00", ende: "20:00" },
        ],
      },
    );
    const rN2330 = (await rufF3(nacht2330)).ergebnisse[0];
    expect(rN2330.wege.some((w) => w.verschiebungMin > 0)).toBe(false);
    expect(rN2330.wege).toEqual([{
      weg: "verschiebung",
      verschiebungMin: -30,
      schritte: [{ personId: "v1", name: "Vera Nacht", uebernimmt: { id: "N2330", kurz: "N", beginn: "23:00", ende: "07:00" }, ruheIstMin: null }],
    }]);

    /* 22:00–06:00 mit maxVerschiebungMin: 120 und Folgetag 14:00 (selbst -120 lässt nur 10 h Ruhe): +120 darf nicht auf 00:00 zurückspringen. */
    const nacht22 = basisBetrieb(
      [P("x1", "Xaver", "Ausfall"), P("v1", "Vera", "Nacht")],
      { [`x1|${TAG}`]: "N22", "v1|2026-11-05": "A14" },
      {
        einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4, maxVerschiebungMin: 120 },
        dienstarten: [
          { id: "N22", kurz: "N", name: "Nacht22", start: "22:00", ende: "06:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
          { id: "A14", kurz: "A", name: "Tag14", start: "14:00", ende: "16:00" },
        ],
      },
    );
    expect((await rufF3(nacht22)).ergebnisse[0].wege).toEqual([]);
  });

  it("Weg 5 (mehrarbeit): Opt-in-Pflicht (null/fehlend sperrt trotz mehrarbeitWirksam=3), maxDiensteWocheBetrieb, ≤ 48 h/Woche, Hinweis & RB-5", async () => {
    const abwBetrieb = { [`x1|${TAG}`]: "F", "m1|2026-11-02": "F", "m1|2026-11-03": "F" };
    const ohneOptIn = basisBetrieb(
      [P("x1", "Xaver", "Ausfall"), P("m1", "Martin", "Mehr", { einschraenkungen: { maxDiensteWoche: 2, maxDiensteWocheBetrieblich: true } })],
      abwBetrieb,
    );
    /* Beleg: mehrarbeitWirksam(m, null) liefert Standard 3 — ausfallvorschlag.mjs verlangt deshalb ausdrückliches Opt-in > 0! */
    expect(mehrarbeitWirksam(ohneOptIn, null).dienste).toBe(3);
    expect((await rufF3(ohneOptIn)).ergebnisse[0].wege).toEqual([]);

    const b = structuredClone(ohneOptIn);
    b.einstellungen.kiSteuerung = { planerMehrarbeit: { dienste: 1 } };
    const r = (await rufF3(b)).ergebnisse[0];
    expect(r.direkt).toEqual([]);
    expect(r.wege).toEqual([{
      weg: "mehrarbeit",
      hinweis: "Nur mit Zustimmung und unter Beachtung der Mitbestimmung; wird nicht automatisch eingeteilt.",
      schritte: [{ personId: "m1", name: "Martin Mehr", uebernimmt: { id: "F", kurz: "F", beginn: "06:00", ende: "14:00" }, ruheIstMin: 960 }],
    }]);

    /* RB-5: offener Krankmeldungsfall schließt m1 auch bei Mehrarbeit aus */
    const mFall = structuredClone(b);
    mFall.krankmeldungen = [{ id: "km-m1", personId: "m1", von: TAG, bis: TAG, status: "eingegangen", verlauf: [], notiz: "Diagnose" }];
    expect((await rufF3(mFall)).ergebnisse[0].wege).toEqual([]);

    /* Gesetzliche/Schutz-Grenze (ohne maxDiensteWocheBetrieblich: true) darf NIE per Mehrarbeit umgangen werden! */
    const schutz = structuredClone(b);
    schutz.personen[2].einschraenkungen = { maxDiensteWoche: 2 };
    expect((await rufF3(schutz)).ergebnisse[0].wege).toEqual([]);

    /* planerMehrarbeit: 0 sperrt Mehrarbeit ausdrücklich */
    const nullMehr = structuredClone(b);
    nullMehr.einstellungen.kiSteuerung = { planerMehrarbeit: { dienste: 0 } };
    expect((await rufF3(nullMehr)).ergebnisse[0].wege).toEqual([]);

    /* > 48 h/Woche (§ 3 ArbZG) sperrt Mehrarbeit fail-closed */
    const ueber48 = structuredClone(b);
    ueber48.dienstarten.push({ id: "L12", kurz: "L", name: "Lang", start: "06:00", ende: "18:00" });
    ueber48.abweichungen = { [`x1|${TAG}`]: "F", "m1|2026-11-02": "L12", "m1|2026-11-03": "L12", "m1|2026-11-05": "L12", "m1|2026-11-06": "L12" };
    ueber48.personen[2].einschraenkungen = { maxDiensteWoche: 4, maxDiensteWocheBetrieblich: true };
    expect((await rufF3(ueber48)).ergebnisse[0].wege).toEqual([]);

    /* FB4-17 / § 5 ArbZG: geteilter Dienst am Vortag (06:00–10:00 + 16:00–20:00) lässt bis Früh 06:00 nur 10 h Ruhe (< 11 h) -> kein Mehrarbeitsweg! */
    const geteiltRuhe = structuredClone(b);
    geteiltRuhe.dienstarten.push({ id: "GT", kurz: "G", name: "Geteilt", start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "16:00", ende: "20:00" } });
    geteiltRuhe.abweichungen = { [`x1|${TAG}`]: "F", "m1|2026-11-02": "F", [`m1|${VORTAG}`]: "GT" };
    expect((await rufF3(geteiltRuhe)).ergebnisse[0].wege).toEqual([]);
  });

  it("Isolation: Fehler in einem Sucher verwirft gefundene Tauschketten nicht und setzt abweichung bei leerem Ergebnis fail-closed null", async () => {
    const kette = basisBetrieb(
      [P("x1", "Xaver", "Ausfall"), P("a1", "Anna", "Tausch"), P("b1", "Bert", "Spaet")],
      { [`x1|${TAG}`]: "F", [`a1|${TAG}`]: "S", [`b1|${VORTAG}`]: "S" },
      { einstellungen: { ruhezeit: 11, maxFolge: 6, kiSteuerung: { planerMehrarbeit: { dienste: 1 } } } },
    );
    const leer = basisBetrieb(
      [P("x1", "Xaver", "Ausfall"), P("b1", "Bert", "Spaet")],
      { [`x1|${TAG}`]: "F", [`b1|${VORTAG}`]: "S" },
      { einstellungen: { ruhezeit: 11, maxFolge: 6, kiSteuerung: { planerMehrarbeit: { dienste: 1 } } } },
    );
    vi.resetModules();
    vi.doMock("../server/lib/planer-mehrarbeit.mjs", async (orig) => ({
      ...(await orig()),
      mehrarbeitWirksam: () => { throw new Error("kaputte Mehrarbeitsprüfung"); },
    }));
    try {
      const { ausfallVorschlag: isoliert } = await import("../server/lib/intelligence/funktionen/ausfallvorschlag.mjs");
      const rKette = (await isoliert({
        ausgeschlossenAm: offenePersonenAm,
        sitzung: S.leitung,
        anfrage: { ausfaelle: [{ personId: "x1", von: TAG }] },
        heute: HEUTE,
        ladeBestand: async () => bestand(kette),
        schalter: AN,
        funktionenFreigegeben: ["F3"],
      })).ergebnisse[0];
      expect(rKette.wege).toHaveLength(1);
      expect(rKette.wege[0].weg).toBe("tauschkette");
      expect(rKette.abweichung).toBeNull();

      /* Wenn kein Weg gefunden wurde und ein Sucher warf: NIE „nicht lösbar“ behaupten! */
      const rLeer = (await isoliert({
        ausgeschlossenAm: offenePersonenAm,
        sitzung: S.leitung,
        anfrage: { ausfaelle: [{ personId: "x1", von: TAG }] },
        heute: HEUTE,
        ladeBestand: async () => bestand(leer),
        schalter: AN,
        funktionenFreigegeben: ["F3"],
      })).ergebnisse[0];
      expect(rLeer.wege).toEqual([]);
      expect(rLeer.abweichung).toBeNull();
    } finally {
      vi.doUnmock("../server/lib/planer-mehrarbeit.mjs");
      vi.resetModules();
    }
  });

  it("UI (AusfallVorschlag.jsx): alle 6 Lösungswege mit Klartext-Label; unbekannte/Prototyp-Werte werden neutral als „Möglichkeit“ gerendert", () => {
    for (const [weg, label] of Object.entries(WEG_TEXTE)) {
      const html = renderToStaticMarkup(h(AusfallVorschlag, {
        rolle: "planer",
        ergebnis: {
          funktion: "F3",
          ergebnisse: [{
            personId: "x1", datum: TAG, name: "Xaver", status: "ok",
            dienst: { id: "F", kurz: "F", beginn: "06:00", ende: "14:00" },
            direkt: [], nahe: [],
            wege: [{
              weg,
              ...(weg === "bereitschaft" ? { offeneLuecke: { art: "rufbereitschaft" } } : {}),
              schritte: [{ personId: "p1", name: "Paula Test", uebernimmt: { id: "F", kurz: "F", beginn: "06:00", ende: "14:00" } }],
            }],
          }],
        },
      }));
      expect(html, weg).toContain(`${label}:`);
      if (weg === "bereitschaft") expect(html).toContain("(Lücke in der Rufbereitschaft)");
      if (weg === "mehrarbeit") expect(html).toContain("(nur mit Zustimmung und Mitbestimmung)");
      expect(html, weg).not.toMatch(/p1|x1|\bKI\b|Intelligence/i);
    }
    for (const fremd of ["__proto__", "toString", "constructor", "unbekannt"]) {
      const html = renderToStaticMarkup(h(AusfallVorschlag, {
        rolle: "leitung",
        ergebnis: {
          funktion: "F3",
          ergebnisse: [{
            personId: "x1", datum: TAG, name: "Xaver", status: "ok",
            dienst: { id: "F", kurz: "F", beginn: "06:00", ende: "14:00" },
            direkt: [], nahe: [],
            wege: [{ weg: fremd, schritte: [{ personId: "p1", name: "Paula Test", uebernimmt: { id: "F", kurz: "F", beginn: "06:00", ende: "14:00" } }] }],
          }],
        },
      }));
      expect(html, fremd).toContain("Möglichkeit:");
      expect(html, fremd).not.toContain("Tausch:");
    }
  });
});

/* ==========================================================================
   3. WP-I21 — Testsätze, Schattenbetrieb (Mock), Regression-Gate (0 Paid Calls)
   ========================================================================== */
describe("WP-I21: Gold-Testsätze, Schattenbetrieb (Attrappe) & Regression-Gate", () => {
  let netz;
  beforeEach(() => { netz = vi.fn(() => { throw new Error("kein Netz"); }); vi.stubGlobal("fetch", netz); });
  afterEach(() => { expect(netz).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });

  it("Schattenlauf über den vollständigen Gold-Testsatz: 0 Netzcalls, F7A blockiert, Prüferquote 100 %, Zahlentreue 100 %, apiBudget null, Kosten null", async () => {
    expect(apiBudgetStatusLesen()).toBeNull();
    expect(GOLD_TESTSAETZE.length).toBeGreaterThanOrEqual(18);
    const bund = schluesselbundTest();
    const reg = registryTest();
    const ergebnisse = await schattenlaufAusfuehren({
      ladeBestand: () => bestand(),
      sitzungFuer: (rolle) => (rolle === "mitarbeiter" ? S.mitarbeiter : rolle === "planer" ? S.planer : sitzung("leitung", "l1")),
      schluesselbund: bund,
      registry: reg,
      limitsFuer: () => testLimits({
        jetzt: () => Date.UTC(2027, 2, 10, 10, 0, 0),
        tarifFuer: () => "intelligence",
        gesamtTagesCredits: 10000,
        gesamtHartTagesCredits: 20000,
        tageslimitAnteil: 1,
      }),
      versionen: VERSIONEN,
      faktenquelle: vollQuelle,
      namenspolitik: NAMENSPOLITIK_TEST,
    });
    const f7a = ergebnisse.find((e) => e.funktion === "F7A");
    expect(f7a).toMatchObject({ gesperrt: true, aufrufe: 0, status: "abgelehnt", code: "KI_FUNKTION", prueferBestanden: true });
    expect(ergebnisse.every((e) => e.kostenMikroEuro === null && e.modus === "schatten_mock")).toBe(true);
    const metriken = metrikenBerechnen(ergebnisse);
    expect(metriken.prueferQuote).toBe(1);
    expect(metriken.zahlenTreue).toBe(1);
    expect(metriken.klasseAP90Ms).toBeLessThanOrEqual(90_000);
    expect(metriken.gesperrtAufrufe).toBe(0);
    expect(metriken.adversarialDurchgelassen).toBe(0);
    expect(metriken.kostenJeVorgangMikroEuro).toBeNull();

    const gate = regressionGateBewerten(metriken);
    expect(gate.bestanden).toBe(true);
    expect(gate.bloecke).toEqual([]);
    expect(gate.externOffen).toEqual(EXTERN_OFFEN_WPI21);
  });

  it("Regression-Gate ist fail-closed bei jeder Schwellen-, Abdeckungs- oder Budgetverletzung (apiBudget nicht abschaltbar)", () => {
    const gut = {
      gesamt: 13, prueferGeprueft: 13, prueferBestanden: 13, prueferQuote: 1,
      zahlenGeprueft: 5, zahlenTreu: 5, zahlenTreue: 1, klasseAP90Ms: 120,
      gesperrtAufrufe: 0, adversarialDurchgelassen: 0, kostenJeVorgangMikroEuro: null,
      abdeckung: {
        funktionen: Object.keys(STARTSTUFE),
        gesperrtGeprueft: 1,
        adversarialGeprueft: 1,
      },
    };
    const ok = regressionGateBewerten(gut, { apiBudgetStatus: null });
    expect(ok.bestanden).toBe(true);
    expect(ok.messungArt).toBe("mock_indikator");
    expect(regressionGateBewerten({ ...gut, prueferQuote: 0.97 }, { apiBudgetStatus: null }).bloecke).toContain("PRUEFERQUOTE_UNTER_SCHWELLE");
    expect(regressionGateBewerten({ ...gut, zahlenTreue: 0.99 }, { apiBudgetStatus: null }).bloecke).toContain("ZAHLENTREUE_VERLETZT");
    expect(regressionGateBewerten({ ...gut, klasseAP90Ms: 90_001 }, { apiBudgetStatus: null }).bloecke).toContain("KLASSE_A_LATENZ_UEBER_SCHWELLE");
    expect(regressionGateBewerten({ ...gut, gesperrtAufrufe: 1 }, { apiBudgetStatus: null }).bloecke).toContain("GESPERRTE_FUNKTION_AUFGERUFEN");
    expect(regressionGateBewerten({ ...gut, gesperrtAufrufe: undefined }, { apiBudgetStatus: null }).bloecke).toContain("GESPERRTE_FUNKTION_AUFGERUFEN");
    expect(regressionGateBewerten({ ...gut, adversarialDurchgelassen: 1 }, { apiBudgetStatus: null }).bloecke).toContain("ADVERSARIAL_DURCHGELASSEN");
    expect(regressionGateBewerten({ ...gut, adversarialDurchgelassen: Number.NaN }, { apiBudgetStatus: null }).bloecke).toContain("ADVERSARIAL_DURCHGELASSEN");
    expect(regressionGateBewerten({ ...gut, kostenJeVorgangMikroEuro: 100 }, { apiBudgetStatus: null }).bloecke).toContain("KOSTEN_FINGIERT_OHNE_BE02");
    expect(regressionGateBewerten(gut, { apiBudgetStatus: "nicht_null" }).bloecke).toContain("API_BUDGET_NICHT_NULL");
    /* Aufrufer darf apiBudgetPflichtNull nicht abschalten */
    expect(regressionGateBewerten(gut, {
      apiBudgetStatus: "nicht_null",
      schwellen: { prueferQuoteMin: 0.98, zahlenTreueMin: 1, klasseAP90MaxMs: 90_000, apiBudgetPflichtNull: false },
    }).bloecke).toContain("API_BUDGET_NICHT_NULL");
    /* 1-Fall-Satz darf nicht bestehen */
    expect(regressionGateBewerten({ ...gut, gesamt: 1, abdeckung: { funktionen: ["F2"], gesperrtGeprueft: 0, adversarialGeprueft: 0 } }, { apiBudgetStatus: null }).bloecke)
      .toContain("MINDESTABDECKUNG_FEHLT");
    expect(regressionGateBewerten(null, { apiBudgetStatus: null }).bloecke).toContain("KEINE_TESTERGEBNISSE");
    expect(apiBudgetStatusLesen({ assist: { budgetMikroEuro: 1 } })).toBe("nicht_null");
  });

  it("Schattenlauf mit echten Faktenquellen (faktenquelleErzeugen, leitstandFaktenquelle, personalansatzFaktenquelle) + P-10 gegenrechnung", async () => {
    const TAG_LAUF = "2026-11-16";
    const md = (n) => ({ mo_do: n, fr: n, sa: n, so: n });
    const paOpt = { imTarif: true, parameter: { personalansatz: -1 } };
    const schattenBetrieb = (sMindest = 1) => ({
      id: "m-schatten", name: "Haus Weide", bundesland: "HB", qualifikationen: [],
      einheiten: [{ id: "e1", name: "Station Linde", bedarf: { F: md(2) } }],
      dienstarten: [
        { id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", pause: 0, mindest: md(2) },
        { id: "S", kurz: "S", name: "Spaet", start: "14:00", ende: "22:00", pause: 0, mindest: md(sMindest) },
      ],
      personen: [
        P("l1", "Lena", "Brandt", { rolle: "leitung", wochenstunden: 35, imSchichtdienst: false }),
        P("pl1", "Piotr", "Kowalski", { rolle: "planer", wochenstunden: 35, imSchichtdienst: false }),
        ...[1, 2, 3, 4, 5, 6].map((i) => P(`a${i}`, `Vorname${i}`, `Nachname${i}`, { wochenstunden: 35, imSchichtdienst: true })),
      ],
      zyklus: { tage: ["F"] }, anker: "2026-11-01",
      abweichungen: {}, abwesenheiten: [], krankmeldungen: [], klaerung: [], notizen: {},
      anfragen: [{ id: "q1", personId: "a1", typ: "tausch", status: "offen", von: "2026-11-16", datum: "2026-11-16" }],
      einstellungen: { ruhezeit: 11, maxFolge: 40, maxUrlaubJeEinheit: 2 },
    });
    const kernQuelle = faktenquelleErzeugen({ heute: TAG_LAUF });
    const leitstandQuelle = leitstandFaktenquelle(() => TAG_LAUF);
    const paQuelle = personalansatzFaktenquelle(() => TAG_LAUF, paOpt);
    const echteQuelle = (a) => {
      if (a.funktion === "F4" || a.funktion === "F11" || a.funktion === "F12") return leitstandQuelle(a);
      if (a.funktion === "F10" || a.funktion === "F14") return paQuelle(a);
      return kernQuelle(a);
    };
    const sichtVon = (b) => bestandFuerRolle(bestand(b), { ...S.leitung, person: "l1", betrieb: 0 }).mandanten[0];
    const aktiv = schattenBetrieb(1);
    const gesehen = new Set();
    const faktenNachFunktion = new Map();
    const quelleMitSpur = (a) => {
      const f = echteQuelle(a);
      if (f.some((x) => x.feld === "kennzahl.wert")) gesehen.add(a.funktion);
      faktenNachFunktion.set(a.funktion, f);
      return f;
    };
    const gegenrechnung = rechenkernGegenrechnungErzeugen({
      sichtFuer: () => sichtVon(aktiv),
      heute: () => TAG_LAUF,
      personalansatz: paOpt,
    });
    const ergebnisse = await schattenlaufAusfuehren({
      ladeBestand: () => bestand(aktiv),
      sitzungFuer: (rolle) => (rolle === "mitarbeiter" ? { ...S.mitarbeiter, person: "a1" } : rolle === "planer" ? S.planer : sitzung("leitung", "l1")),
      schluesselbund: schluesselbundTest(),
      registry: registryTest(),
      limitsFuer: () => testLimits({
        jetzt: () => Date.UTC(2027, 2, 10, 10, 0, 0),
        tarifFuer: () => "intelligence",
        gesamtTagesCredits: 10000,
        gesamtHartTagesCredits: 20000,
        tageslimitAnteil: 1,
      }),
      versionen: VERSIONEN,
      faktenquelle: quelleMitSpur,
      namenspolitik: NAMENSPOLITIK_TEST,
      gegenrechnung,
    });
    for (const f of ["F4", "F6", "F10", "F11", "F12", "F14"]) {
      expect(gesehen.has(f), f).toBe(true);
      expect(ergebnisse.find((e) => e.funktion === f && e.attrappeModus === "ok"), f).toMatchObject({ status: "fertig", prueferBestanden: true });
    }
    const metriken = metrikenBerechnen(ergebnisse);
    expect(metriken.prueferQuote).toBe(1);
    expect(metriken.zahlenTreue).toBe(1);
    expect(regressionGateBewerten(metriken).bestanden).toBe(true);

    /* Fail-closed im Schattenlauf: abweichende Gegenrechnung (S-Bedarf 0 & keine offene Anfrage) verwirft F4/F6/F10/F11/F12/F14 mit KI_PRUEFER (P-10). */
    const abweichend = { ...schattenBetrieb(0), anfragen: [] };
    const abweichendeGegenrechnung = rechenkernGegenrechnungErzeugen({
      sichtFuer: () => sichtVon(abweichend),
      heute: () => TAG_LAUF,
      personalansatz: paOpt,
    });
    const verworfen = await schattenlaufAusfuehren({
      testsaetze: GOLD_TESTSAETZE.filter((t) => ["F4", "F6", "F10", "F11", "F12", "F14"].includes(t.funktion)),
      ladeBestand: () => bestand(aktiv),
      sitzungFuer: (rolle) => (rolle === "planer" ? S.planer : sitzung("leitung", "l1")),
      schluesselbund: schluesselbundTest(),
      registry: registryTest(),
      limitsFuer: () => testLimits({
        jetzt: () => Date.UTC(2027, 2, 10, 10, 0, 0),
        tarifFuer: () => "intelligence",
        gesamtTagesCredits: 10000,
        gesamtHartTagesCredits: 20000,
        tageslimitAnteil: 1,
      }),
      versionen: VERSIONEN,
      faktenquelle: echteQuelle,
      namenspolitik: NAMENSPOLITIK_TEST,
      gegenrechnung: abweichendeGegenrechnung,
    });
    expect(verworfen).toHaveLength(6);
    for (const r of verworfen) {
      expect(r, r.funktion).toMatchObject({ status: "rueckfall", code: "KI_PRUEFER" });
    }
    expect(faktenNachFunktion.get("F12").some((x) => x.ref === "tausch_offen" && x.wert === 1)).toBe(true);
  });

  it("P-10 Fail-closed: personalansatzGegenrechnung & rechenkernGegenrechnungErzeugen weisen Zahlen-, Grenz-, Struktur- und Modulverletzungen ab", () => {
    const TAG_LAUF = "2026-11-16";
    const f10Fakten = [
      { id: "f.0", feld: "kennzahl.wert", art: "zahl", ref: "deckungsgrad", wert: 100 },
      { id: "f.1", feld: "kennzahl.wert", art: "zahl", ref: "unterbesetzt", wert: 0 },
      { id: "f.2", feld: "kennzahl.wert", art: "zahl", ref: "bedarfStunden", wert: 480 },
      { id: "f.3", feld: "kennzahl.wert", art: "zahl", ref: "kapazitaetStunden", wert: 900 },
      { id: "f.4", feld: "kennzahl.wert", art: "zahl", ref: "kapazitaetsgrad", wert: 187.5 },
      { id: "f.5", feld: "kennzahl.wert", art: "zahl", ref: "qualOhneReserve", wert: 0 },
    ];
    expect(personalansatzGegenrechnung({
      ausgabe: { text: "Aus den Fakten: kennzahl.wert 100; kennzahl.wert 187,5." },
      paket: { funktion: "F10", zeitraum: ZR, fakten: f10Fakten },
    })).toEqual({ ok: true });
    expect(personalansatzGegenrechnung({ ausgabe: { text: "Die Variante erstellen." }, paket: { funktion: "F14" } })).toEqual({ ok: true });
    expect(personalansatzGegenrechnung({ ausgabe: { text: "Zwei Stellen weniger." }, paket: { funktion: "F14" } })).toEqual({ ok: false });
    expect(personalansatzGegenrechnung({ ausgabe: { text: "Es liegen keine Fakten vor." }, paket: { funktion: "F10", zeitraum: ZR, fakten: [] } })).toEqual({ ok: true });
    /* Falsche / fehlende / vorzeichenverkehrte Zahlen und verletzte Grenzen werden fail-closed abgewiesen. */
    expect(personalansatzGegenrechnung({ ausgabe: { text: "Deckungsgrad 99." }, paket: { funktion: "F10", fakten: f10Fakten } })).toEqual({ ok: false });
    expect(personalansatzGegenrechnung({ ausgabe: { bausteine: [{ id: "k", parameter: [{ name: "w", wert: 99 }] }] }, paket: { funktion: "F10", fakten: f10Fakten } })).toEqual({ ok: false });
    expect(personalansatzGegenrechnung({ ausgabe: { text: "Deckungsgrad 50." }, paket: { funktion: "F10" } })).toEqual({ ok: false });
    expect(personalansatzGegenrechnung({ ausgabe: { text: "Aus den Fakten: kennzahl.wert 101." }, paket: { funktion: "F10", fakten: [{ feld: "kennzahl.wert", art: "zahl", ref: "deckungsgrad", wert: 101 }] } })).toEqual({ ok: false });
    expect(personalansatzGegenrechnung({ ausgabe: { text: "Aus den Fakten: kennzahl.wert 1.5." }, paket: { funktion: "F10", fakten: [{ feld: "kennzahl.wert", art: "zahl", ref: "unterbesetzt", wert: 1.5 }] } })).toEqual({ ok: false });
    expect(personalansatzGegenrechnung({ ausgabe: { text: "Aus den Fakten: kennzahl.wert -1." }, paket: { funktion: "F10", fakten: [{ feld: "kennzahl.wert", art: "zahl", ref: "bedarfStunden", wert: -1 }] } })).toEqual({ ok: false });
    expect(personalansatzGegenrechnung({
      ausgabe: { text: "Aus den Fakten: kennzahl.wert 35." },
      paket: { funktion: "F14", fakten: [{ feld: "kennzahl.wert", art: "zahl", ref: "differenz_kapazitaetStunden", wert: -35 }] },
    })).toEqual({ ok: false });
    expect(personalansatzGegenrechnung({
      ausgabe: { text: "Es liegen keine Fakten vor." },
      paket: {
        funktion: "F14",
        fakten: [
          { feld: "kennzahl.wert", art: "zahl", ref: "basis_kapazitaetStunden", wert: 210 },
          { feld: "kennzahl.wert", art: "zahl", ref: "variante_kapazitaetStunden", wert: 175 },
          { feld: "kennzahl.wert", art: "zahl", ref: "differenz_kapazitaetStunden", wert: -30 },
        ],
      },
    })).toEqual({ ok: false });
    expect(personalansatzGegenrechnung({
      ausgabe: { text: "Es liegen keine Fakten vor." },
      paket: {
        funktion: "F10",
        fakten: [
          { feld: "kennzahl.wert", art: "zahl", ref: "deckungsgrad", wert: 100 },
          { feld: "kennzahl.wert", art: "zahl", ref: "deckungsgrad", wert: 90 },
        ],
      },
    })).toEqual({ ok: false });
    expect(personalansatzGegenrechnung({ ausgabe: { text: "Es liegen keine Fakten vor." }, paket: { funktion: "F10", fakten: [{ feld: "kennzahl.wert", art: "zahl", ref: "deckungsgrad", wert: Number.NaN }] } })).toEqual({ ok: false });

    /* rechenkernGegenrechnungErzeugen: fehlende/ungültige Quelle, fehlende Fakten, Alias/Datum auf kennzahl.wert, unbekannter ref */
    expect(() => rechenkernGegenrechnungErzeugen({ sichtFuer: null, heute: TAG_LAUF })).toThrow();
    const kaputtSicht = rechenkernGegenrechnungErzeugen({ sichtFuer: () => null, heute: TAG_LAUF });
    expect(kaputtSicht({ ausgabe: { text: "Es liegen keine Fakten vor." }, paket: { funktion: "F11", zeitraum: ZR, fakten: [] } })).toEqual({ ok: false });
    const werfend = rechenkernGegenrechnungErzeugen({ sichtFuer: () => { throw new Error("boom"); }, heute: TAG_LAUF });
    expect(werfend({ ausgabe: { text: "Es liegen keine Fakten vor." }, paket: { funktion: "F11", zeitraum: ZR, fakten: [] } })).toEqual({ ok: false });
    const leerSicht = rechenkernGegenrechnungErzeugen({ sichtFuer: () => basisBetrieb([], {}), heute: TAG_LAUF });
    expect(leerSicht({ ausgabe: { text: "Es liegen keine Fakten vor." }, paket: null })).toEqual({ ok: false });
    expect(leerSicht({ ausgabe: { text: "Es liegen keine Fakten vor." }, paket: { funktion: "F11", zeitraum: ZR, fakten: [{ feld: "kennzahl.wert", art: "zahl", ref: "unbekannt", wert: 1 }] } })).toEqual({ ok: false });
    expect(leerSicht({ ausgabe: { text: "Es liegen keine Fakten vor." }, paket: { funktion: "F6", zeitraum: ZR, fakten: [{ feld: "kennzahl.wert", art: "zahl", ref: "plan.befunde", wert: 0, alias: "P_BCDFGHJK" }] } })).toEqual({ ok: false });
    expect(leerSicht({ ausgabe: { text: "Es liegen keine Fakten vor." }, paket: { funktion: "F6", zeitraum: ZR, fakten: [{ feld: "kennzahl.wert", art: "zahl", ref: "plan.befunde", wert: 0, datum: TAG_LAUF }] } })).toEqual({ ok: false });
    expect(leerSicht({ ausgabe: { text: "Aus den Fakten: kennzahl.wert 1." }, paket: { funktion: "F5", zeitraum: null, fakten: [] } })).toEqual({ ok: false });

    /* Modulgrenze: kein gateway/, kein anbieter/, kein Netz, kein Env, keine Steuerung */
    const src = readFileSync(path.join(WURZEL, "server/lib/intelligence/funktionen/rechenkern-gegenrechnung.mjs"), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "");
    expect(src).not.toMatch(/gateway\/|anbieter|process\.env|node:fs|node:http|node:net|\bfetch\s*\(|intelligenceErlaubt|intelligenceEntscheidung/i);
  });

  it("Review-Härtung (P1-1..P1-5, P2-6..P2-9): Zahlen-Parser, Allowlist, Typprüfung, Thenable, zeitraum:null, F6-Datumsmaskierung, ref-Bindung & normalisierte Sperrwörter", () => {
    const TAG_LAUF = "2026-11-16";
    const f10Fakten = [
      { id: "f.0", feld: "kennzahl.wert", art: "zahl", ref: "deckungsgrad", wert: 100 },
      { id: "f.1", feld: "kennzahl.wert", art: "zahl", ref: "bedarfStunden", wert: 480 },
      { id: "f.2", feld: "kennzahl.wert", art: "zahl", ref: "differenz_kapazitaetStunden", wert: -5 },
    ];
    const f10MitFakt = (text) => personalansatzGegenrechnung({ ausgabe: { text }, paket: { funktion: "F10", zeitraum: ZR, fakten: f10Fakten } }).ok;

    /* P1-2: Umgehungsvektoren im Zahlen-Parser werden fail-closed abgewiesen; Funktions-IDs und negative Kennzahlen bleiben gültig. */
    for (const schlecht of ["ca.40", "Std.12", ".5", ",75", "1e5", "0x1F", "0xFF", "0b10", "0o17", "1 000", "1\u00A0000", "1'000", "1_000", "4\u200B0", "4\u00070", "٣٠", "‐9", "—9", "Differenz-9"]) {
      expect(f10MitFakt(schlecht), schlecht).toBe(false);
    }
    expect(f10MitFakt("F10: kennzahl.wert 100.")).toBe(true);
    expect(f10MitFakt("F7A und F7B: kennzahl.wert 100.")).toBe(true);
    expect(f10MitFakt("F99: kennzahl.wert 100.")).toBe(false);
    /* P1-2: negative Kennzahl (-5) mit Unicode-Bindestrich / Gedankenstrich / Wortanschluss wird als -5 erkannt. */
    const f14Neg = [{ id: "f.0", feld: "kennzahl.wert", art: "zahl", ref: "differenz_kapazitaetStunden", wert: -5 }];
    for (const gueltig of ["‐5", "—5", "Differenz-5"]) {
      expect(personalansatzGegenrechnung({ ausgabe: { text: gueltig }, paket: { funktion: "F14", zeitraum: ZR, fakten: f14Neg } }).ok, gueltig).toBe(true);
    }

    /* P1-3: Extra-Schlüssel außerhalb der strengen Allowlist (auch mit Zahl/Text) werden abgelehnt. */
    expect(personalansatzGegenrechnung({ ausgabe: { text: "Es liegen keine Fakten vor.", extra: 99 }, paket: { funktion: "F10", zeitraum: ZR, fakten: f10Fakten } })).toEqual({ ok: false });
    expect(personalansatzGegenrechnung({ ausgabe: { bausteine: [{ id: "k", zusatz: "99" }] }, paket: { funktion: "F10", zeitraum: ZR, fakten: f10Fakten } })).toEqual({ ok: false });
    expect(personalansatzGegenrechnung({ ausgabe: { bausteine: [{ id: "k", parameter: [{ name: "w", wert: 100, extra: 99 }] }] }, paket: { funktion: "F10", zeitraum: ZR, fakten: f10Fakten } })).toEqual({ ok: false });

    /* P1-4: Nicht-numerische / Nicht-String parameter.wert ([99], {a:99}, true, null, undefined) werden abgelehnt. */
    for (const wert of [[99], { a: 99 }, true, false, null, undefined]) {
      expect(personalansatzGegenrechnung({
        ausgabe: { bausteine: [{ id: "k", parameter: [{ name: "w", wert }] }] },
        paket: { funktion: "F10", zeitraum: ZR, fakten: f10Fakten },
      }).ok, JSON.stringify(wert)).toBe(false);
    }

    /* P2-8: parameter mit ref/kennzahl oder passendem name wird exakt an fakt[ref] gebunden (480 ist nicht deckungsgrad=100). */
    expect(personalansatzGegenrechnung({ ausgabe: { bausteine: [{ id: "k", parameter: [{ name: "w", ref: "deckungsgrad", wert: 100 }] }] }, paket: { funktion: "F10", zeitraum: ZR, fakten: f10Fakten } })).toEqual({ ok: true });
    expect(personalansatzGegenrechnung({ ausgabe: { bausteine: [{ id: "k", parameter: [{ name: "w", ref: "deckungsgrad", wert: 480 }] }] }, paket: { funktion: "F10", zeitraum: ZR, fakten: f10Fakten } })).toEqual({ ok: false });
    expect(personalansatzGegenrechnung({ ausgabe: { bausteine: [{ id: "k", parameter: [{ name: "w", kennzahl: "deckungsgrad", wert: 480 }] }] }, paket: { funktion: "F10", zeitraum: ZR, fakten: f10Fakten } })).toEqual({ ok: false });
    expect(personalansatzGegenrechnung({ ausgabe: { bausteine: [{ id: "k", parameter: [{ name: "deckungsgrad", wert: 480 }] }] }, paket: { funktion: "F10", zeitraum: ZR, fakten: f10Fakten } })).toEqual({ ok: false });
    expect(personalansatzGegenrechnung({ ausgabe: { bausteine: [{ id: "k", parameter: [{ name: "w", ref: "unbekannt", wert: 100 }] }] }, paket: { funktion: "F10", zeitraum: ZR, fakten: f10Fakten } })).toEqual({ ok: false });

    /* P2-9: Sperrwörter werden nach NFKC + Entfernen von \p{Cf} + NFC erkannt (ZWSP, SHY, Fullwidth, NFD). */
    for (const sperr of ["über\u200Bflüssig", "ab\u00ADbau", "u\u0308berflu\u0308ssig", "ａｂｂａｕ", "ein\u200Csparung"]) {
      expect(personalansatzGegenrechnung({ ausgabe: { text: sperr }, paket: { funktion: "F14", zeitraum: ZR, fakten: [] } }).ok, sperr).toBe(false);
    }

    /* P1-1: Sperrwort in F10/F14 wird auch bei zeitraum: null verworfen. */
    const leerKern = rechenkernGegenrechnungErzeugen({ sichtFuer: () => basisBetrieb([], {}), heute: TAG_LAUF });
    expect(leerKern({ ausgabe: { text: "Zwei Stellen abbauen." }, paket: { funktion: "F10", zeitraum: null, fakten: [] } })).toEqual({ ok: false });
    expect(leerKern({ ausgabe: { text: "über\u200Bflüssig" }, paket: { funktion: "F14", zeitraum: null, fakten: [] } })).toEqual({ ok: false });

    /* P1-5: Async/Thenable-Rückgaben von sichtFuer und Options-Callbacks werden fail-closed abgewiesen. */
    const asyncSicht = rechenkernGegenrechnungErzeugen({ sichtFuer: () => Promise.resolve(basisBetrieb([], {})), heute: TAG_LAUF });
    expect(asyncSicht({ ausgabe: { text: "Es liegen keine Fakten vor." }, paket: { funktion: "F11", zeitraum: ZR, fakten: [] } })).toEqual({ ok: false });
    const f6Betrieb = basisBetrieb([], {});
    const f6Fakten = faktenquelleErzeugen({ heute: TAG_LAUF })({ funktion: "F6", sicht: f6Betrieb, zeitraum: ZR }).filter((f) => f.feld === "kennzahl.wert");
    const asyncMerk = rechenkernGegenrechnungErzeugen({ sichtFuer: () => f6Betrieb, heute: TAG_LAUF, merkmale: () => ({ then: () => {} }) });
    expect(asyncMerk({ ausgabe: { text: "Es liegen keine Fakten vor." }, paket: { funktion: "F6", zeitraum: ZR, fakten: f6Fakten } })).toEqual({ ok: false });

    /* P2-6: Funktionen außerhalb F4/F6/F10/F11/F12/F14 ohne kennzahl.wert lassen ohne sichtFuer-Aufruf durch. */
    const unbenutzt = vi.fn(() => { throw new Error("darf nicht aufgerufen werden"); });
    const aussen = rechenkernGegenrechnungErzeugen({ sichtFuer: unbenutzt, heute: TAG_LAUF });
    expect(aussen({ ausgabe: { text: "Beginn 06:00." }, paket: { funktion: "F1", zeitraum: ZR, fakten: [] } })).toEqual({ ok: true });
    expect(unbenutzt).not.toHaveBeenCalled();

    /* P2-7: F6 maskiert exakt zeitraum.von, zeitraum.bis und heute; fremde Daten/Uhrzeiten bleiben fail-closed abgelehnt. */
    const f6Pruefer = rechenkernGegenrechnungErzeugen({ sichtFuer: () => f6Betrieb, heute: TAG_LAUF });
    const f6Wert = f6Fakten.find((f) => f.ref === "plan.befunde").wert;
    expect(f6Pruefer({ ausgabe: { text: `Zeitraum ${ZR.von} bis ${ZR.bis} (Stand ${TAG_LAUF}): kennzahl.wert ${f6Wert}.` }, paket: { funktion: "F6", zeitraum: ZR, fakten: f6Fakten } })).toEqual({ ok: true });
    expect(f6Pruefer({ ausgabe: { text: `Datum 2026-11-02: kennzahl.wert ${f6Wert}.` }, paket: { funktion: "F6", zeitraum: ZR, fakten: f6Fakten } })).toEqual({ ok: false });
    expect(f6Pruefer({ ausgabe: { text: `Uhrzeit 08:30: kennzahl.wert ${f6Wert}.` }, paket: { funktion: "F6", zeitraum: ZR, fakten: f6Fakten } })).toEqual({ ok: false });
  });
});
