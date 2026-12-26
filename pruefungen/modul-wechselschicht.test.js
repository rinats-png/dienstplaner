/* ==========================================================================
   MODUL WECHSELSCHICHT (W-BP-WECHSEL, Track D, BE-12 P0.2)

   Deckt POSITIV + NEGATIV ab:
     - Modulvertrag & Registerregeln (vorläufig, höchstens Hinweis, keine erfundenen Zahlen)
     - 4-/5-/6-Schicht-Gruppen und individuelle Gruppen
     - Vorwärtsrotation ohne Befund vs. Rückwärtswechsel (N→S, N→F, S→F)
     - Betriebliche Nachtschichtfolge (null = aus, Grenze eingehalten vs. überschritten)
     - Gruppen-Unterdeckung am Stichtag (ohne PII)
     - Wochenendquote (Zielwert & Ungleichverteilung)
     - Planer-Hilfsfunktion wechselschichtSollDienstFuer (Determinismus, Jahres- & Schaltjahrwechsel)
     - Art.-16-Berichtigungsschema positiv & negativ
     - Waisenschutz, ungültige Eingaben, unbekannte Felder, Rollen-/Mandanten-/Modulgates
     - HTTP GET + POST /api/wechselschicht (200, 401, 403, 404, 405, 409, 422, 500-Härtung)
     - Crystal-1.5-Oberfläche SSR + 0 Farb-Literale
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  WECHSELSCHICHT_MODUL_VERTRAG,
  WECHSELSCHICHT_REGELN,
  bekannteWechselgruppe,
  bekannteWechselgruppeOderEintrag,
  pruefeWechselgruppe,
  wechselschichtSollDienstFuer,
  wechselschichtZusammen,
  wechselschichtBefunde,
} from "../server/lib/modul-wechselschicht.mjs";
import { pruefeModulStatus } from "../server/lib/branchenmodule.mjs";
import { WechselschichtAnsicht } from "../src/module/WechselschichtAnsicht.jsx";

const REGISTRY = Object.freeze([WECHSELSCHICHT_MODUL_VERTRAG]);
const WIRT = "127.0.0.1:3000";
const PFAD = "/api/wechselschicht";
const STICHTAG = "2026-12-24";

const gruppe4 = (extra = {}) => ({
  id: "grp-a",
  name: "Gruppe A",
  schichtsystem: "4-schicht",
  rotationsrichtung: "vorwaerts",
  zyklusfolge: ["F", "F", "S", "S", "N", "N", "FREI", "FREI"],
  maxNachtschichtfolge: 3,
  sollGruppenstaerke: 2,
  zielWochenendquote: null,
  anker: "2026-01-01",
  ...extra,
});

const gruppe5 = (extra = {}) => ({
  id: "grp-5",
  name: "Fünfschicht Nord",
  schichtsystem: "5-schicht",
  rotationsrichtung: "vorwaerts",
  zyklusfolge: ["F", "F", "S", "S", "N", "N", "FREI", "FREI", "FREI", "FREI"],
  maxNachtschichtfolge: null,
  sollGruppenstaerke: 1,
  zielWochenendquote: 40,
  anker: "2026-01-01",
  ...extra,
});

const gruppe6 = (extra = {}) => ({
  id: "grp-6",
  name: "Sechsschicht Süd",
  schichtsystem: "6-schicht",
  rotationsrichtung: "flexibel",
  zyklusfolge: ["F", "S", "N", "FREI", "FREI", "FREI"],
  maxNachtschichtfolge: 2,
  sollGruppenstaerke: 1,
  zielWochenendquote: null,
  anker: "2026-01-01",
  ...extra,
});

const mandantAktiv = (extra = {}) => ({
  id: "m-ws-1",
  name: "Werk Nord",
  pakete: ["komplexe_wechselschicht"],
  einstellungen: { branchenmodule: { wechselschicht: { an: true } } },
  personen: [
    { id: "lt", vorname: "Anna", nachname: "Leitung", rolle: "leitung" },
    { id: "pl", vorname: "Berta", nachname: "Planer", rolle: "planer" },
    { id: "sv", vorname: "Clara", nachname: "Schicht", rolle: "subplaner" },
    { id: "br", vorname: "Dieter", nachname: "Rat", rolle: "betriebsrat" },
    { id: "ma1", vorname: "Emil", nachname: "Mitarb", rolle: "mitarbeiter" },
    { id: "ma2", vorname: "Frieda", nachname: "Mitarb", rolle: "mitarbeiter" },
    { id: "ku", vorname: "Gerd", nachname: "Kunde", rolle: "kunde" },
  ],
  wechselgruppen: [],
  wechselPlan: {},
  ...extra,
});

describe("Modulvertrag & Registerregeln", () => {
  it("erfüllt den Modulstatus-Vertrag für Status vorlaeufig", () => {
    expect(WECHSELSCHICHT_MODUL_VERTRAG).toMatchObject({
      id: "wechselschicht",
      merkmal: "wechselschicht",
      pakete: ["komplexe_wechselschicht"],
      status: "vorlaeufig",
      datenfelder: ["wechselgruppen", "wechselPlan"],
      personenfelder: ["wechselPlan"],
      sachfelder: ["wechselgruppen"],
      regelIds: ["WECHSEL-ROTATION-01", "WECHSEL-GRUPPE-01", "WECHSEL-NACHTBLOCK-01"],
      ausnahmeUi: true,
    });
    expect(typeof WECHSELSCHICHT_MODUL_VERTRAG.berichtigungsWerte.wechselPlan).toBe("function");
    expect(pruefeModulStatus(REGISTRY)).toEqual([]);
  });

  it("alle drei Regeln sind vorläufig, höchstens Hinweis, ebene betrieb und ohne erfundenen Regelstand", () => {
    expect(WECHSELSCHICHT_REGELN.map((r) => r.id)).toEqual([
      "WECHSEL-ROTATION-01",
      "WECHSEL-GRUPPE-01",
      "WECHSEL-NACHTBLOCK-01",
    ]);
    for (const r of WECHSELSCHICHT_REGELN) {
      expect(r.modul).toBe("wechselschicht");
      expect(r.pruefstatus).toBe("provisional");
      expect(r.hoechsteStufe).toBe("hinweis");
      expect(r.ebene).toBe("betrieb");
      expect(r.regelstand).toBeNull();
      expect(r.scope.branche).toEqual(["komplexe_wechselschicht", "produktion"]);
      expect(r.pruefhinweis.length).toBeGreaterThan(20);
    }
  });
});

describe("Fachlogik positiv & negativ", () => {
  it("akzeptiert 4-, 5-, 6-Schicht- und individuelle Gruppen im Schreibweg", () => {
    const m = mandantAktiv({
      wechselgruppen: [
        gruppe4(),
        gruppe5(),
        gruppe6(),
        gruppe4({ id: "grp-ind", name: "Individuell", schichtsystem: "individuell" }),
      ],
      wechselPlan: {
        [`ma1|${STICHTAG}`]: "grp-a",
        [`ma2|${STICHTAG}`]: { gruppe: "grp-5", phase: 3 },
      },
    });
    expect(wechselschichtZusammen(mandantAktiv(), m, { rolle: "leitung" })).toEqual({ ok: true });
    expect(wechselschichtZusammen(mandantAktiv(), m, { rolle: "kunde" })).toEqual({ ok: true });
    expect(wechselschichtZusammen(mandantAktiv(), m, { rolle: "planer" })).toMatchObject({
      ok: false, status: 403, code: "KEINE_BERECHTIGUNG",
    });
    expect(wechselschichtZusammen(mandantAktiv(), m, { rolle: "leitung", darfOrgEdit: false, darfPlanEditAll: true })).toMatchObject({
      ok: false, status: 403, code: "KEINE_BERECHTIGUNG",
    });
    expect(wechselschichtZusammen(mandantAktiv(), m, { demo: false, schreiben: true })).toMatchObject({
      ok: false, status: 403, code: "KEINE_BERECHTIGUNG",
    });
    const mitGruppen = mandantAktiv({ wechselgruppen: m.wechselgruppen });
    expect(wechselschichtZusammen(mitGruppen, { ...mitGruppen, wechselPlan: m.wechselPlan }, { rolle: "planer" })).toEqual({ ok: true });
    expect(wechselschichtZusammen(mitGruppen, { ...mitGruppen, wechselPlan: m.wechselPlan }, {
      rolle: "planer", darfOrgEdit: false, darfPlanEditAll: true,
    })).toEqual({ ok: true });
  });

  it("Vorwärtsrotation mit ausreichender Besetzung erzeugt keinen Befund", () => {
    const m = mandantAktiv({
      wechselgruppen: [gruppe4({ sollGruppenstaerke: 2 })],
      wechselPlan: {
        [`ma1|${STICHTAG}`]: "grp-a",
        [`ma2|${STICHTAG}`]: { gruppe: "grp-a", phase: 1 },
      },
    });
    expect(wechselschichtBefunde(m, STICHTAG, { module: REGISTRY })).toEqual([]);
  });

  it("erkennt Rückwärtswechsel (N→S, N→F, S→F) und unterdrückt sie bei flexibel", () => {
    const rueck = mandantAktiv({
      wechselgruppen: [gruppe4({ zyklusfolge: ["N", "S", "F", "FREI"], sollGruppenstaerke: 1 })],
      wechselPlan: { [`ma1|${STICHTAG}`]: "grp-a" },
    });
    const b = wechselschichtBefunde(rueck, STICHTAG, { module: REGISTRY });
    const rot = b.filter((x) => x.regelId === "WECHSEL-ROTATION-01");
    expect(rot.length).toBe(2); // N→S und S→F
    expect(rot.every((x) => x.stufe === "hinweis" && x.art === "branche")).toBe(true);

    const nf = mandantAktiv({
      wechselgruppen: [gruppe4({ zyklusfolge: ["N", "F", "FREI"], sollGruppenstaerke: 1 })],
      wechselPlan: { [`ma1|${STICHTAG}`]: "grp-a" },
    });
    expect(wechselschichtBefunde(nf, STICHTAG, { module: REGISTRY }).some((x) => x.text.includes("N → F"))).toBe(true);

    const flex = mandantAktiv({
      wechselgruppen: [gruppe4({ zyklusfolge: ["N", "S", "F", "FREI"], rotationsrichtung: "flexibel", sollGruppenstaerke: 1 })],
      wechselPlan: { [`ma1|${STICHTAG}`]: "grp-a" },
    });
    expect(wechselschichtBefunde(flex, STICHTAG, { module: REGISTRY })).toEqual([]);
  });

  it("prüft betriebliche Nachtschichtfolge (null = aus, Grenze OK vs. überschritten inkl. Wrap-around)", () => {
    const mOhne = mandantAktiv({
      wechselgruppen: [gruppe4({ zyklusfolge: ["N", "N", "N", "N", "N"], maxNachtschichtfolge: null, sollGruppenstaerke: 1 })],
      wechselPlan: { [`ma1|${STICHTAG}`]: "grp-a" },
    });
    expect(wechselschichtBefunde(mOhne, STICHTAG, { module: REGISTRY }).filter((x) => x.regelId === "WECHSEL-NACHTBLOCK-01")).toEqual([]);

    const mOk = mandantAktiv({
      wechselgruppen: [gruppe4({ zyklusfolge: ["N", "N", "FREI", "N"], maxNachtschichtfolge: 3, sollGruppenstaerke: 1 })],
      wechselPlan: { [`ma1|${STICHTAG}`]: "grp-a" },
    });
    expect(wechselschichtBefunde(mOk, STICHTAG, { module: REGISTRY }).filter((x) => x.regelId === "WECHSEL-NACHTBLOCK-01")).toEqual([]);

    const mZuLang = mandantAktiv({
      wechselgruppen: [gruppe4({ zyklusfolge: ["N", "N", "FREI", "N", "N"], maxNachtschichtfolge: 3, sollGruppenstaerke: 1 })],
      wechselPlan: { [`ma1|${STICHTAG}`]: "grp-a" },
    });
    const bf = wechselschichtBefunde(mZuLang, STICHTAG, { module: REGISTRY }).filter((x) => x.regelId === "WECHSEL-NACHTBLOCK-01");
    expect(bf).toHaveLength(1);
    expect(bf[0].text).toContain("4 Nachtschichten in Folge");
    expect(bf[0].stufe).toBe("hinweis");
  });

  it("meldet Gruppen-Unterdeckung ohne PII und erkennt Wochenendquoten-Abweichungen", () => {
    const mUnter = mandantAktiv({
      wechselgruppen: [gruppe4({ sollGruppenstaerke: 3 })],
      wechselPlan: { [`ma1|${STICHTAG}`]: "grp-a" },
    });
    const bf = wechselschichtBefunde(mUnter, STICHTAG, { module: REGISTRY });
    const gbf = bf.filter((x) => x.regelId === "WECHSEL-GRUPPE-01");
    expect(gbf).toHaveLength(1);
    expect(gbf[0].text).toContain("1 von 3 besetzt");
    expect(gbf[0].text).not.toMatch(/Emil|Mitarb|ma1/);

    /* Wochenendquote: Zyklus nur Arbeit (100 %) vs. Ziel 40 % → Hinweis; ungleiche Personen → Hinweis. */
    const mWe = mandantAktiv({
      wechselgruppen: [gruppe4({ zyklusfolge: ["F"], sollGruppenstaerke: 1, zielWochenendquote: 40 })],
      wechselPlan: { [`ma1|${STICHTAG}`]: "grp-a" },
    });
    expect(wechselschichtBefunde(mWe, STICHTAG, { module: REGISTRY, periodeTage: 14 }).some((x) => x.text.includes("Wochenendquote"))).toBe(true);

    const mUngleich = mandantAktiv({
      wechselgruppen: [gruppe4({ zyklusfolge: ["F", "FREI"], sollGruppenstaerke: 1, zielWochenendquote: 50, anker: "2026-12-26" })],
      wechselPlan: {
        [`ma1|2026-12-26`]: { gruppe: "grp-a", phase: 0 }, // arbeitet Sa 26.12.
        [`ma2|2026-12-26`]: { gruppe: "grp-a", phase: 1 }, // frei Sa 26.12.
      },
    });
    expect(
      wechselschichtBefunde(mUngleich, "2026-12-26", { module: REGISTRY, periodeTage: 7 })
        .some((x) => x.text.includes("ungleiche Wochenendverteilung")),
    ).toBe(true);
  });

  it("inaktives Modul oder nicht gebuchtes Paket liefert keine Befunde", () => {
    const gruppe = [gruppe4({ zyklusfolge: ["N", "S", "F"], sollGruppenstaerke: 5, maxNachtschichtfolge: 1 })];
    const aus = mandantAktiv({ wechselgruppen: gruppe, einstellungen: { branchenmodule: { wechselschicht: { an: false } } } });
    const ohnePaket = mandantAktiv({ wechselgruppen: gruppe, pakete: [] });
    expect(wechselschichtBefunde(aus, STICHTAG, { module: REGISTRY })).toEqual([]);
    expect(wechselschichtBefunde(ohnePaket, STICHTAG, { module: REGISTRY })).toEqual([]);
    expect(wechselschichtBefunde(mandantAktiv({ wechselgruppen: gruppe }), STICHTAG, { module: [] })).toEqual([]);
  });

  it("Planer-Hilfsfunktion wechselschichtSollDienstFuer ist deterministisch inkl. Jahres- und Schaltjahrwechsel", () => {
    const g = gruppe4({ zyklusfolge: ["F", "S", "N", "FREI"], anker: "2024-02-28" });
    const snap = JSON.stringify(g);
    expect(wechselschichtSollDienstFuer(g, "2024-02-28", 0)).toBe("F");
    expect(wechselschichtSollDienstFuer(g, "2024-02-29", 0)).toBe("S"); // Schaltjahr!
    expect(wechselschichtSollDienstFuer(g, "2024-03-01", 0)).toBe("N");
    expect(wechselschichtSollDienstFuer(g, "2024-02-29", 2)).toBe("FREI"); // Phase +2
    expect(wechselschichtSollDienstFuer(g, "2024-02-27", 0)).toBe("FREI"); // negativer Offset

    const gJahr = gruppe4({ zyklusfolge: ["F", "S", "N"], anker: "2026-12-30" });
    expect(wechselschichtSollDienstFuer(gJahr, "2026-12-31", 0)).toBe("S");
    expect(wechselschichtSollDienstFuer(gJahr, "2027-01-01", 0)).toBe("N");
    expect(wechselschichtSollDienstFuer(gJahr, "2027-01-01", 0)).toBe("N"); // deterministisch

    /* Nicht-Schaltjahr 2025 */
    const g2025 = gruppe4({ zyklusfolge: ["F", "S", "N"], anker: "2025-02-28" });
    expect(wechselschichtSollDienstFuer(g2025, "2025-03-01", 0)).toBe("S");
    expect(wechselschichtSollDienstFuer(g, "2025-02-29", 0)).toBeNull();
    expect(wechselschichtSollDienstFuer({ zyklusfolge: [] }, STICHTAG, 0)).toBeNull();
    expect(wechselschichtSollDienstFuer(g, STICHTAG, 1.5)).toBeNull();
    expect(JSON.stringify(g)).toBe(snap); // keine Mutation
  });

  it("Negativfälle: Waisen-Gruppe, leerer Zyklus, ungültiges System, Nachtblock außerhalb 1..14, unbekannte Felder, Rollen", () => {
    const alt = mandantAktiv({
      wechselgruppen: [gruppe4()],
      wechselPlan: { [`ma1|${STICHTAG}`]: "grp-a" },
    });
    const waise = wechselschichtZusammen(alt, { ...alt, wechselgruppen: [] }, { rolle: "leitung" });
    expect(waise).toMatchObject({ ok: false, status: 422, code: "WAISEN_GRUPPE" });

    for (const kaputt of [
      gruppe4({ zyklusfolge: [] }),
      gruppe4({ schichtsystem: "7-schicht" }),
      gruppe4({ rotationsrichtung: "chaos" }),
      gruppe4({ maxNachtschichtfolge: 0 }),
      gruppe4({ maxNachtschichtfolge: 15 }),
      gruppe4({ maxNachtschichtfolge: 2.5 }),
      gruppe4({ sollGruppenstaerke: 0 }),
      gruppe4({ zielWochenendquote: -1 }),
      gruppe4({ zielWochenendquote: 101 }),
      gruppe4({ extra: true }),
    ]) {
      expect(pruefeWechselgruppe(kaputt), JSON.stringify(kaputt)).toBeTruthy();
      expect(wechselschichtZusammen(mandantAktiv(), mandantAktiv({ wechselgruppen: [kaputt] }), { rolle: "leitung" }).ok).toBe(false);
    }

    const unbekPerson = mandantAktiv({
      wechselgruppen: [gruppe4()],
      wechselPlan: { [`unbekannt|${STICHTAG}`]: "grp-a" },
    });
    expect(wechselschichtZusammen(mandantAktiv(), unbekPerson, { rolle: "leitung" })).toMatchObject({
      ok: false, status: 422, code: "PERSON_UNBEKANNT",
    });

    for (const verboten of [{ rolle: "mitarbeiter" }, { rolle: "betriebsrat" }, { rolle: "subplaner" }, { rolle: "leitung", demo: true }]) {
      expect(wechselschichtZusammen(mandantAktiv(), mandantAktiv(), verboten)).toMatchObject({ ok: false, status: 403 });
    }

    const inaktiv = mandantAktiv({ einstellungen: { branchenmodule: { wechselschicht: { an: false } } } });
    expect(wechselschichtZusammen(inaktiv, inaktiv, { rolle: "leitung" }, { module: REGISTRY })).toMatchObject({
      ok: false, status: 404, code: "MODUL_INAKTIV",
    });
    expect(wechselschichtZusammen(inaktiv, inaktiv, { rolle: "leitung" }, { pruefeModul: true })).toMatchObject({
      ok: false, status: 404, code: "MODUL_INAKTIV",
    });
  });

  it("Art.-16-Wertschema positiv und negativ", () => {
    const m = mandantAktiv({ wechselgruppen: [gruppe4()] });
    expect(bekannteWechselgruppe("grp-a", m)).toBe(true);
    expect(bekannteWechselgruppe("unbekannt", m)).toBe(false);
    expect(bekannteWechselgruppeOderEintrag("grp-a", m)).toBe(true);
    expect(bekannteWechselgruppeOderEintrag({ gruppe: "grp-a", phase: 0 }, m)).toBe(true);
    expect(bekannteWechselgruppeOderEintrag({ gruppe: "grp-a", phase: 7 }, m)).toBe(true);

    for (const schlecht of [
      "unbekannt",
      "",
      null,
      123,
      [],
      { gruppe: "unbekannt", phase: 0 },
      { gruppe: "grp-a", phase: -1 },
      { gruppe: "grp-a", phase: 8 },
      { gruppe: "grp-a", phase: 1.5 },
      { gruppe: "grp-a", extra: 1 },
      { phase: 0 },
    ]) {
      expect(bekannteWechselgruppeOderEintrag(schlecht, m), JSON.stringify(schlecht)).toBe(false);
    }
  });
});

describe("HTTP GET & POST /api/wechselschicht", () => {
  let wurzel, laden, daten, modul, kontoSchreiben, ablageSchluessel, B, schutz, rechte, grenzeSchreiben, grenzeLesen;
  let nr = 0;
  /** @type {Record<string, string>} */
  const T = {};

  const schreiben = (raum, b) => B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [b] }, { durch: "Pruefung" });

  async function anfrage(handler, pfad, { methode = "GET", rumpf, token, herkunft = true, extraKopf = {} } = {}) {
    nr += 1;
    /** @type {Record<string, string>} */
    const kopf = { host: WIRT, "x-forwarded-for": `10.14.${Math.floor(nr / 250)}.${nr % 250}`, ...extraKopf };
    if (herkunft) kopf.origin = typeof herkunft === "string" ? herkunft : `http://${WIRT}`;
    if (methode !== "GET" && methode !== "HEAD") kopf["content-type"] = "application/json";
    if (token) kopf.authorization = `Bearer ${token}`;
    const init = { method: methode, headers: kopf };
    if (methode !== "GET" && methode !== "HEAD" && rumpf !== undefined) {
      init.body = typeof rumpf === "string" ? rumpf : JSON.stringify(rumpf);
    }
    const res = await handler(new Request(`http://${WIRT}${pfad}`, init), { module: REGISTRY });
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { /* leer */ }
    return { status: res.status, headers: res.headers, text, json };
  }

  async function sitzung(code, rolle, person, mandantId, raum, extra = {}) {
    await kontoSchreiben(laden(), ablageSchluessel(code), {
      name: `${rolle} ${person}`, bestand: raum, rolle, person, betrieb: 0, mandantId,
      angelegt: "2026-01-01T00:00:00.000Z", ...extra,
    });
    const a = await anfrage(daten, "/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
    expect(a.json.token, a.text).toBeTruthy();
    return a.json.token;
  }

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-wechselschicht-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-wechselschicht-012345";
    delete process.env.CENTRIC_LOESCHBUCH;
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    schutz = await import("../server/lib/schutz.mjs");
    grenzeSchreiben = { ...schutz.GRENZEN.schreiben };
    grenzeLesen = { ...schutz.GRENZEN.lesen };
    schutz.GRENZEN.schreiben = { ...grenzeSchreiben, versuche: 100000 };
    schutz.GRENZEN.lesen = { ...grenzeLesen, versuche: 100000 };
    daten = (await import("../server/funktionen/daten.mjs")).default;
    modul = await import("../server/funktionen/wechselschicht.mjs");
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    B = await import("../server/lib/bestand.mjs");
    rechte = await import("../server/lib/rechte.mjs");

    await schreiben("ws-aktiv", mandantAktiv());
    await schreiben("ws-aus", mandantAktiv({ id: "m-ws-aus", einstellungen: { branchenmodule: { wechselschicht: { an: false } } } }));
    await schreiben("ws-ohnepaket", mandantAktiv({ id: "m-ws-nopkg", pakete: [] }));
    await schreiben("ws-fremd", mandantAktiv({ id: "m-ws-fremd" }));

    T.lt = await sitzung("WS01-LLLL-0001", "leitung", "lt", "m-ws-1", "ws-aktiv");
    T.pl = await sitzung("WS02-PPPP-0002", "planer", "pl", "m-ws-1", "ws-aktiv");
    T.sv = await sitzung("WS03-SSSS-0003", "subplaner", "sv", "m-ws-1", "ws-aktiv");
    T.br = await sitzung("WS04-BBBB-0004", "betriebsrat", "br", "m-ws-1", "ws-aktiv");
    T.ma = await sitzung("WS05-MMMM-0005", "mitarbeiter", "ma1", "m-ws-1", "ws-aktiv");
    T.ku = await sitzung("WS06-KKKK-0006", "kunde", "ku", "m-ws-1", "ws-aktiv");
    T.betr = await sitzung("WS07-BTRB-0007", "betreiber", null, null, "ws-aktiv");
    T.demo = await sitzung("WS08-DEMO-0008", "leitung", "lt", "m-ws-1", "ws-aktiv", { demo: true });
    T.aus = await sitzung("WS09-KAUS-0009", "leitung", "lt", "m-ws-aus", "ws-aus");
    T.nopkg = await sitzung("WS10-NPKG-0010", "leitung", "lt", "m-ws-nopkg", "ws-ohnepaket");
    T.fremd = await sitzung("WS11-FRMD-0011", "leitung", "lt", "m-ws-fremd", "ws-fremd");
  }, 180000);

  afterAll(async () => {
    schutz.GRENZEN.schreiben = grenzeSchreiben;
    schutz.GRENZEN.lesen = grenzeLesen;
    await rm(wurzel, { recursive: true, force: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("ist gegen eine leere Registry fail-closed (404) und gegen die verdrahtete Standard-Registry erreichbar (200)", async () => {
    const resZu = await modul.wechselschichtBehandeln(new Request(`http://${WIRT}${PFAD}`, {
      method: "GET",
      headers: { host: WIRT, authorization: `Bearer ${T.lt}` },
    }), { module: [] });
    expect(resZu.status).toBe(404);
    const res = await modul.default(new Request(`http://${WIRT}${PFAD}`, {
      method: "GET",
      headers: { host: WIRT, authorization: `Bearer ${T.lt}` },
    }));
    expect(res.status).toBe(200);
  });

  it("POST legt 4-/5-/6-Schicht-Gruppen an, GET liest sie wieder ein (inkl. BR-Datensparsamkeit)", async () => {
    const payload = {
      tag: STICHTAG,
      periodeTage: 28,
      wechselgruppen: [gruppe4(), gruppe5(), gruppe6()],
      wechselPlan: {
        [`ma1|${STICHTAG}`]: "grp-a",
        [`ma2|${STICHTAG}`]: { gruppe: "grp-a", phase: 2 },
      },
    };
    const post = await anfrage(modul.wechselschichtBehandeln, PFAD, { methode: "POST", token: T.lt, rumpf: payload });
    expect(post.status, post.text).toBe(200);
    expect(post.json.ok).toBe(true);
    expect(post.json.wechselgruppen).toHaveLength(3);
    expect(post.headers.get("cache-control")).toBe("no-store");
    expect(post.headers.get("x-content-type-options")).toBe("nosniff");

    const get = await anfrage(modul.wechselschichtBehandeln, `${PFAD}?tag=${STICHTAG}&periodeTage=28`, { token: T.pl });
    expect(get.status).toBe(200);
    expect(get.json.wechselgruppen.map((g) => g.id)).toEqual(["grp-a", "grp-5", "grp-6"]);
    expect(get.json.wechselPlan[`ma1|${STICHTAG}`]).toBe("grp-a");
    expect(get.json.schreibrecht).toBe(true);

    const getSv = await anfrage(modul.wechselschichtBehandeln, `${PFAD}?tag=${STICHTAG}`, { token: T.sv });
    expect(getSv.status).toBe(200);
    expect(getSv.json.schreibrecht).toBe(false);

    const getBr = await anfrage(modul.wechselschichtBehandeln, `${PFAD}?tag=${STICHTAG}`, { token: T.br });
    expect(getBr.status).toBe(200);
    expect(getBr.json.wechselgruppen).toEqual([]);
    expect(getBr.json.wechselPlan).toEqual({});
    expect(getBr.json.zuordnungenAnzahl).toBeNull();
    expect(getBr.text).not.toMatch(/ma1|ma2|Emil|Frieda|Gruppe A|Fünfschicht Nord|Sechsschicht Süd|grp-a|grp-5|grp-6/);

    /* P1-1: planer darf wechselgruppen nicht ändern (403), wohl aber wechselPlan (200). */
    const plGruppen = await anfrage(modul.wechselschichtBehandeln, PFAD, {
      methode: "POST",
      token: T.pl,
      rumpf: { tag: STICHTAG, wechselgruppen: [gruppe4()] },
    });
    expect(plGruppen.status).toBe(403);
    const plPlan = await anfrage(modul.wechselschichtBehandeln, PFAD, {
      methode: "POST",
      token: T.pl,
      rumpf: {
        tag: STICHTAG,
        wechselPlan: { ...payload.wechselPlan, [`ma1|${STICHTAG}`]: { gruppe: "grp-a", phase: 1 } },
      },
    });
    expect(plPlan.status, plPlan.text).toBe(200);

    /* P1-3: String-Stand aus GET/POST wird für optimistisches Locking akzeptiert und bei Abweichung mit 409 abgewiesen. */
    const altStand = String(get.json.stand);
    const aktuellerStand = String(plPlan.json.stand);
    expect(typeof get.json.stand).toBe("string");
    expect(typeof plPlan.json.stand).toBe("string");
    expect(altStand).not.toBe(aktuellerStand);

    const konfliktString = await anfrage(modul.wechselschichtBehandeln, PFAD, {
      methode: "POST",
      token: T.lt,
      rumpf: { ...payload, erwarteterStand: altStand },
    });
    expect(konfliktString.status).toBe(409);

    const okString = await anfrage(modul.wechselschichtBehandeln, PFAD, {
      methode: "POST",
      token: T.lt,
      rumpf: { ...payload, erwarteterStand: aktuellerStand },
    });
    expect(okString.status, okString.text).toBe(200);

    for (const badStand of ["abc", "", -1, 1.5]) {
      const rBad = await anfrage(modul.wechselschichtBehandeln, PFAD, {
        methode: "POST",
        token: T.lt,
        rumpf: { ...payload, erwarteterStand: badStand },
      });
      expect(rBad.status, String(badStand)).toBe(422);
    }

    /* Konfliktprüfung bei veraltetem Stand */
    const konflikt = await anfrage(modul.wechselschichtBehandeln, PFAD, {
      methode: "POST",
      token: T.lt,
      rumpf: { ...payload, erwarteterStand: 0 },
    });
    expect(konflikt.status).toBe(409);
  });

  it("weist 401, 403, 404, 405, 422 und CSRF sauber ab ohne PII/Pfade zu leaken", async () => {
    expect((await anfrage(modul.wechselschichtBehandeln, PFAD)).status).toBe(401);
    expect((await anfrage(modul.wechselschichtBehandeln, PFAD, { token: "falsch" })).status).toBe(401);

    for (const k of ["sv", "br", "ma", "ku", "betr", "demo"]) {
      expect((await anfrage(modul.wechselschichtBehandeln, PFAD, { methode: "POST", token: T[k], rumpf: { wechselgruppen: [] } })).status, k).toBe(403);
    }
    for (const k of ["ma", "ku", "betr", "demo"]) {
      expect((await anfrage(modul.wechselschichtBehandeln, PFAD, { token: T[k] })).status, k).toBe(403);
    }
    expect((await anfrage(modul.wechselschichtBehandeln, PFAD, { methode: "POST", token: T.lt, rumpf: { wechselgruppen: [] }, herkunft: "https://boese.example" })).status).toBe(403);

    expect((await anfrage(modul.wechselschichtBehandeln, PFAD, { token: T.aus })).status).toBe(404);
    expect((await anfrage(modul.wechselschichtBehandeln, PFAD, { token: T.nopkg })).status).toBe(404);
    expect((await anfrage(modul.wechselschichtBehandeln, `${PFAD}?mandantId=m-ws-1`, { token: T.fremd })).status).toBe(404);
    expect((await anfrage(modul.wechselschichtBehandeln, PFAD, { methode: "POST", token: T.fremd, rumpf: { mandantId: "m-ws-1", wechselgruppen: [] } })).status).toBe(404);
    expect((await anfrage(modul.wechselschichtBehandeln, PFAD, { methode: "POST", token: T.lt, rumpf: { mandantId: "m-ws-1", wechselgruppen: [] } })).status).toBe(404);

    const put = await anfrage(modul.wechselschichtBehandeln, PFAD, { methode: "PUT", token: T.lt, rumpf: {} });
    expect(put.status).toBe(405);
    expect(put.headers.get("allow")).toBe("GET, POST");

    for (const schlecht of [
      { wechselgruppen: [], extra: 1 },
      { wechselgruppen: [gruppe4({ zyklusfolge: [] })] },
      { wechselgruppen: [gruppe4({ schichtsystem: "8-schicht" })] },
      { wechselgruppen: [gruppe4({ maxNachtschichtfolge: 15 })] },
      { wechselgruppen: [] }, // Waisenschutz greift gegen gespeicherten wechselPlan!
      {},
    ]) {
      const r = await anfrage(modul.wechselschichtBehandeln, PFAD, { methode: "POST", token: T.lt, rumpf: schlecht });
      expect(r.status, JSON.stringify(schlecht)).toBe(422);
      expect(r.text).not.toMatch(/\/home\/|\/tmp\/|Emil|Frieda|stack/i);
    }

    expect((await anfrage(modul.wechselschichtBehandeln, `${PFAD}?tag=2026-02-30`, { token: T.lt })).status).toBe(422);
    expect((await anfrage(modul.wechselschichtBehandeln, `${PFAD}?periodeTage=2`, { token: T.lt })).status).toBe(422);
  });

  it("gibt bei internem Fehler keine Exception-Details oder Pfade zurück (500)", async () => {
    vi.spyOn(rechte, "eigenerMandant").mockImplementationOnce(() => {
      throw new Error("GEHEIM /home/beispiel/secret.json VornameGeheim");
    });
    const r = await anfrage(modul.wechselschichtBehandeln, PFAD, { token: T.lt });
    expect(r.status).toBe(500);
    expect(r.text).not.toMatch(/GEHEIM|\/home\/|secret\.json|VornameGeheim/);
  });
});

describe("Crystal-1.5-Oberfläche WechselschichtAnsicht", () => {
  it("rendert Matrix, Kennzahlen, Hinweise und Formular nur bei Schreibrecht", () => {
    const m = mandantAktiv({
      wechselgruppen: [gruppe4({ zyklusfolge: ["N", "S", "F", "FREI"], sollGruppenstaerke: 2 })],
      wechselPlan: { [`ma1|${STICHTAG}`]: "grp-a" },
    });
    const lesend = renderToStaticMarkup(h(WechselschichtAnsicht, { m, tag: STICHTAG, kannSchreiben: false, module: REGISTRY }));
    expect(lesend).toContain("Komplexe Wechselschicht");
    expect(lesend).toContain("Gruppe A");
    expect(lesend).toContain("WECHSEL-ROTATION-01");
    expect(lesend).toContain("1 / 2");
    expect(lesend).not.toContain("Gruppe speichern");

    const schreibend = renderToStaticMarkup(h(WechselschichtAnsicht, { m, tag: STICHTAG, kannSchreiben: true, module: REGISTRY }));
    expect(schreibend).toContain("Gruppe speichern");
    expect(schreibend).toContain("Schichtsystem");
    expect(schreibend).toContain("Rotationsrichtung");
  });

  it("enthält null Farb-Literale (Hex/RGB/HSL) im JSX-Quelltext", async () => {
    const src = await readFile(path.resolve("src/module/WechselschichtAnsicht.jsx"), "utf8");
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(src).not.toMatch(/\brgba?\s*\(|\bhsla?\s*\(/i);
  });
});
