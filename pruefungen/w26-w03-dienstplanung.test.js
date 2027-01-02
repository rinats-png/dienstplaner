/* ==========================================================================
   W26-W03 — Dienstplanung & Personaleinsatzplanung
   Ziel-IDs: 12.03, 12.04, 12.05, 13.02, PB-37 + W26-LIVE-Befund PpUGV

   1. W26-LIVE: Im Industrie-/Fertigungsbetrieb (Steinbach) sowie in anderen
      Branchen außerhalb Pflege/Klinik listet „Prüfung → Untergrenzen“ keine
      Klinik-Paragrafen (§§ 6–14 PpUGV) und keine PPP-RL-Auswahl, sondern weist
      ausdrücklich auf „nicht anwendbar“ hin; Startseite blendet PpUGV-Karte
      außerhalb Pflege/Klinik aus. Pflege/Klinik (inkl. Altkennungen) bleiben aktiv.
   2. E2E-Verdrahtung: 12.03 (Schichtmodell-Planwirkung), 12.04 (Schichtzyklus-
      Import & F8-Analyse), 12.05 (Kontischichtmodelle & Dienstmodell-API),
      13.02 & PB-37 (Planfreigabe & Entwurfsmodell).
   Rein deterministisch: kein Browser, kein Netz, keine Secrets.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { demobestand } from "../src/lib/fachlogik.js";
import { Untergrenzen } from "../src/ansichten/untergrenzen.jsx";
import { Prioritaeten } from "../src/ansichten/prioritaeten.jsx";
import { Schichtmodelle, wirkungHinweis } from "../src/ansichten/schichtmodelle.jsx";
import { PlanFreigabeSchalter } from "../src/ansichten/planfreigabeschalter.jsx";
import { EntwurfsmodellSteuerung } from "../src/ansichten/entwurfsmodell-steuerung.jsx";
import { schichtmodellPflegeSetzen } from "../src/lib/schichtmodell-schalter.js";
import { schichtmodellWirkungSetzen, schichtmodellStichtagSetzen } from "../server/lib/fachpruefung.mjs";
import { schichtImportErlaubt } from "../src/lib/import-recht.js";
import { erzeugeSchichtAblauf } from "../src/lib/import-schicht-ablauf.js";
import { ENTWURFSMODELL_WEGE } from "../src/lib/entwurfsmodell-steuerung.js";
import { ENTWURFSMODELL_AN } from "../server/lib/entwurfsmodell.mjs";
import { entwurfVerbergenFuer } from "../server/lib/planfreigabe.mjs";
import { standHinweis, entwurfAktiv } from "../src/lib/entwurfsansicht.js";
import { dienstmodellBehandeln } from "../server/funktionen/dienstmodell.mjs";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const akt = new Proxy({}, { get: () => () => {} });
const leitungVon = (m) => m.personen.find((p) => p.rolle === "leitung" && p.status === "aktiv") || m.personen[0];
const sitzFuer = (m, rolle = "leitung", extra = {}) => ({
  rolle: "kunde",
  zugangRolle: rolle,
  mandant: m,
  person: { ...(m.personen.find((p) => p.rolle === rolle && p.status === "aktiv") || leitungVon(m)), rolle },
  ...extra,
});
const mandant = (id) => structuredClone(demobestand().mandanten.find((x) => x.id === id));

const KLINIK_MARKEN = [
  "§ 6 PpUGV",
  "§ 6 Abs. 1 Nr. 2 PpUGV",
  "§ 6 Abs. 1 Nr. 3 PpUGV",
  "§ 6 Abs. 1 Nr. 5 PpUGV",
  "§ 6 Abs. 1 Nr. 6 PpUGV",
  "§ 6 Abs. 1 Nr. 7 PpUGV",
  "§ 6 Abs. 1 Nr. 8 PpUGV",
  "§ 6 Abs. 1 Nr. 9 PpUGV",
  "§ 6 Abs. 1 Nr. 10 PpUGV",
  "§ 6 Abs. 1 Nr. 12 PpUGV",
  "§ 6 Abs. 1 Nr. 13 PpUGV",
  "§ 6 Abs. 1 Nr. 14 PpUGV",
  "§ 6 Abs. 1 Nr. 15 PpUGV",
  "§ 6 Abs. 1 Nr. 16 PpUGV",
  "§ 6 Abs. 1 Nr. 17 PpUGV",
  "§ 6 Abs. 1 Nr. 18 PpUGV",
  "Herzchirurgie",
  "Pädiatrie",
  "Neonatologie",
  "Allgemeine Chirurgie",
  "Pflegesensitiver Bereich",
  "PPP-RL",
];

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-09-29T07:00:00Z"));
});
afterAll(() => {
  vi.useRealTimers();
});
afterEach(() => {
  schichtmodellPflegeSetzen(false);
  schichtmodellWirkungSetzen(false);
  schichtmodellStichtagSetzen(null);
});

describe("W26-LIVE: PpUGV branchenabhängig in Untergrenzen und Startseite", () => {
  it("Steinbach (produktion): keine Klinik-Paragrafen (§§ 6–14 PpUGV) und kein PPP-RL, stattdessen „nicht anwendbar“", () => {
    const m = mandant("m-steinbach");
    expect(m.branche).toBe("produktion");
    const html = renderToStaticMarkup(h(Untergrenzen, { sitz: sitzFuer(m), akt, ym: "2026-09" }));
    expect(html).toContain("Untergrenzen");
    expect(html).toContain("nicht anwendbar");
    expect(html).toContain("Produktion, Technik und Energie");
    for (const marke of KLINIK_MARKEN) expect(html).not.toContain(marke);
  });

  it("Nordwacht (sicherheit), Altkennung industrie, rettung, logistik und unbekannte Branche: „nicht anwendbar“ ohne PpUGV-Liste", () => {
    for (const branche of ["sicherheit", "industrie", "rettung", "logistik", "unbekannt", ""]) {
      const m = { ...mandant("m-steinbach"), branche };
      const html = renderToStaticMarkup(h(Untergrenzen, { sitz: sitzFuer(m), akt, ym: "2026-09" }));
      expect(html, `branche=${branche}`).toContain("nicht anwendbar");
      for (const marke of KLINIK_MARKEN) expect(html, `branche=${branche} marke=${marke}`).not.toContain(marke);
    }
  });

  it("Altbestand mit gespeichertem ppugvBereich außerhalb Pflege/Klinik bleibt inaktiv (kein Klinik-Widget, Hinweis auf Alt-Eintrag)", () => {
    const m = mandant("m-steinbach");
    m.einheiten[0].ppugvBereich = "intensiv";
    const sitz = sitzFuer(m);
    const ugHtml = renderToStaticMarkup(h(Untergrenzen, { sitz, akt, ym: "2026-09" }));
    expect(ugHtml).toContain("nicht anwendbar");
    expect(ugHtml).toContain("alter Bereichswert");
    expect(ugHtml).not.toContain("§ 6 Abs. 1 Nr. 2 PpUGV");
    expect(ugHtml).not.toContain("Intensivmedizin");

    const startHtml = renderToStaticMarkup(h(Prioritaeten, { sitz, akt, gehZu() {}, oeffneTag() {} }));
    expect(startHtml).not.toContain("Untergrenzen im Monat");
  });

  it("Pflege (Lindenhof) und Klinik (inkl. Altkennungen pflegeheim, krankenhaus): PpUGV-Bereichsliste, PPP-RL und Tabelle bleiben aktiv", () => {
    for (const branche of ["pflege", "klinik", "pflegeheim", "krankenhaus"]) {
      const m = mandant("m-lindenhof");
      m.branche = branche;
      const html = renderToStaticMarkup(h(Untergrenzen, { sitz: sitzFuer(m), akt, ym: "2026-09" }));
      expect(html, `branche=${branche}`).toContain("Pflegesensitiver Bereich");
      expect(html, `branche=${branche}`).toContain("§ 6 Abs. 1 Nr. 7 PpUGV");
      expect(html, `branche=${branche}`).toContain("§ 6 Abs. 1 Nr. 18 PpUGV");
      expect(html, `branche=${branche}`).toContain("PPP-RL");
      expect(html, `branche=${branche}`).not.toContain("Für diese Branche nicht anwendbar");
    }

    const mitBereich = mandant("m-lindenhof");
    mitBereich.einheiten[0].ppugvBereich = "herzchirurgie";
    const sitz = sitzFuer(mitBereich);
    const ugHtml = renderToStaticMarkup(h(Untergrenzen, { sitz, akt, ym: "2026-09" }));
    expect(ugHtml).toContain("§ 6 Abs. 1 Nr. 7 PpUGV");
    expect(ugHtml).toContain("Herzchirurgie, Tagschicht");
    expect(ugHtml).toContain("class=\"scrollbereich\"");
    expect(ugHtml).toContain("scope=\"col\"");

    const startHtml = renderToStaticMarkup(h(Prioritaeten, { sitz, akt, gehZu() {}, oeffneTag() {} }));
    expect(startHtml).toContain("Untergrenzen im Monat");
  });
});

describe("E2E-Verdrahtung: 12.03, 12.04, 12.05, 13.02 & PB-37", () => {
  it("12.03 Schichtmodell-Planwirkung: Einbindung, Schalter fail-closed, Wirkungshinweis & Schreibweg", () => {
    expect(lies("src/ansichten/schichtfolge.jsx")).toContain("<Schichtmodelle sitz={sitz} akt={akt} />");
    expect(lies("src/app/aktionen/plan.js")).toContain("setzeSchichtmodelle: (liste, text) => mUpd((m) => mitModellen(m, liste)");

    const m = mandant("m-steinbach");
    const sitz = sitzFuer(m, "leitung");
    expect(renderToStaticMarkup(h(Schichtmodelle, { sitz, akt, heuteTag: "2026-09-29" }))).toBe("");

    schichtmodellPflegeSetzen(true);
    const htmlAus = renderToStaticMarkup(h(Schichtmodelle, { sitz, akt, heuteTag: "2026-09-29" }));
    expect(htmlAus).toContain("Schichtmodelle je Person");
    expect(htmlAus).toContain("Noch ohne Wirkung auf den Dienstplan");

    schichtmodellWirkungSetzen(true);
    schichtmodellStichtagSetzen("2027-01-01");
    expect(wirkungHinweis(m, "2026-09-29").titel).toContain("ab 01.01.2027");
    expect(wirkungHinweis(m, "2027-01-05").titel).toContain("seit 01.01.2027");
  });

  it("12.04 Schichtzyklus-Import & Planmuster-Analyse (F8): Einbindung, Rollenparität & Zeitraum-Reset", async () => {
    const imp = lies("src/ansichten/import.jsx");
    expect(imp).toContain("<ImportSchicht schnittstelle={schnittstelle}");
    expect(imp).toContain("schichtImportErlaubt(sitz)");

    const m = mandant("m-steinbach");
    expect(schichtImportErlaubt(sitzFuer(m, "leitung"))).toBe(true);
    expect(schichtImportErlaubt(sitzFuer(m, "planer"))).toBe(true);
    expect(schichtImportErlaubt(sitzFuer(m, "mitarbeiter"))).toBe(false);
    expect(schichtImportErlaubt(sitzFuer(m, "betriebsrat"))).toBe(false);
    expect(schichtImportErlaubt({ ...sitzFuer(m, "leitung"), zugangRolle: "kunde" })).toBe(false);
    expect(schichtImportErlaubt({ rolle: "betreiber", mandant: m, person: leitungVon(m) })).toBe(false);

    const aufrufe = [];
    const ablauf = erzeugeSchichtAblauf({
      upload: async (datei, typ) => {
        aufrufe.push(["upload", typ]);
        return { ok: true, daten: { vorgang: "v-1" } };
      },
      analyse: async ({ vorgang }) => {
        aufrufe.push(["analyse", vorgang]);
        return { ok: true, daten: { zyklenGesamt: 1 } };
      },
      schichtVorschau: async (p) => {
        aufrufe.push(["vorschau", p.von, p.bis]);
        return { ok: true, daten: { bereit: true, vorschau: { pruefung: { modelle: [], zuordnungen: [] } } } };
      },
    }, { heute: () => "2026-09-29" });
    await ablauf.hochladen({ name: "zyklus.csv" });
    expect(ablauf.zustand().schritt).toBe("zeitraum");
    await ablauf.pruefen();
    expect(ablauf.zustand().schritt).toBe("vorschau");
    ablauf.bestaetigtSetzen(true);
    expect(ablauf.zustand().bestaetigt).toBe(true);
    ablauf.zeitraumSetzen("2026-10-05", "2026-11-01");
    expect(ablauf.zustand().vorschau).toBeNull();
    expect(ablauf.zustand().bestaetigt).toBe(false);
    expect(ablauf.zustand().schritt).toBe("zeitraum");
    expect(aufrufe).toEqual([["upload", "schichtzyklus"], ["analyse", "v-1"], ["vorschau", "2026-09-30", "2026-10-27"]]);

    const mv = lies("src/ansichten/automatisierung/Modellvergleich.jsx");
    expect(mv).toContain('fetch("/api/schichtmodell-analyse"');
    expect(mv).toContain('kiBetriebsEntscheidung(m && m.einstellungen, "F8") === "OK"');
  });

  it("12.05 Kontischichtmodelle & Dienstmodell-API: UI-Server-Routenparität und HTTP-Schutz", async () => {
    expect(lies("src/ansichten/schichtfolge.jsx")).toContain("<Modellvergleich sitz={sitz} akt={akt} />");
    const mv = lies("src/ansichten/automatisierung/Modellvergleich.jsx");
    const srv = lies("server/funktionen/dienstmodell.mjs");
    for (const pfad of ["/api/dienstmodell/vergleichen", "/api/dienstmodell/uebernehmen-vorschau", "/api/dienstmodell/uebernehmen"]) {
      expect(mv).toContain(pfad);
      expect(srv).toContain(`"${pfad}"`);
    }

    const rGet = await dienstmodellBehandeln(new Request("http://localhost/api/dienstmodell/vergleichen", { method: "GET" }));
    expect(rGet.status).toBe(405);
    const r401 = await dienstmodellBehandeln(new Request("http://localhost/api/dienstmodell/vergleichen", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost" },
      body: JSON.stringify({}),
    }), { sitzungLesenFn: async () => null });
    expect(r401.status).toBe(401);
  });

  it("13.02 & PB-37 Planfreigabe & Entwurfsmodell: Steckplatz, BR-Filter, Rollen & Routenparität", () => {
    expect(ENTWURFSMODELL_AN).toBe(true);
    expect(lies("src/App.jsx")).toContain("<EntwurfAnsicht sitz={sitz} ym={ym} kontext={akt.entwurfKontext()} />");
    expect(lies("src/ansichten/monatsplan.jsx")).toContain("{entwurf}");
    expect(lies("src/ansichten/monatsplan.jsx")).toContain('freigabeErlaubt={darf(sitz, "plan.publish") && !entwurfAktiv(m)}');
    expect(lies("src/ansichten/einstellungen.jsx")).toContain("<EntwurfsmodellSteuerung sitz={sitz} akt={akt} />");

    const speicher = lies("src/speicher.js");
    const daten = lies("server/funktionen/daten.mjs");
    for (const weg of ENTWURFSMODELL_WEGE) {
      expect(speicher).toContain(`"${weg}"`);
      expect(daten).toContain(`pfad === "${weg}"`);
    }

    const m = mandant("m-steinbach");
    m.einstellungen = { ...(m.einstellungen || {}), planFreigabePflicht: true, brEntwurfVerbergen: true };
    expect(entwurfVerbergenFuer(m, "mitarbeiter")).toBe(true);
    expect(entwurfVerbergenFuer(m, "betriebsrat")).toBe(true);
    m.einstellungen.brEntwurfVerbergen = false;
    expect(entwurfVerbergenFuer(m, "betriebsrat")).toBe(false);

    const ltHtml = renderToStaticMarkup(h(PlanFreigabeSchalter, { sitz: sitzFuer(m, "leitung"), akt }));
    expect(ltHtml).toContain("Entwürfe vor dem Betriebsrat verbergen");
    expect(ltHtml).toContain("Planfreigabe ausschalten");
    const plHtml = renderToStaticMarkup(h(PlanFreigabeSchalter, { sitz: sitzFuer(m, "planer"), akt }));
    expect(plHtml).not.toContain("Planfreigabe ausschalten");
    expect(plHtml).toContain("Umschalten kann nur die Leitung");

    const stLt = renderToStaticMarkup(h(EntwurfsmodellSteuerung, { sitz: sitzFuer(m, "leitung"), akt }));
    expect(stLt).toContain("Freigabemodell mit Entwurf");
    expect(stLt).toContain("1. Mitbestimmungsnachweis");
    expect(renderToStaticMarkup(h(EntwurfsmodellSteuerung, { sitz: sitzFuer(m, "mitarbeiter"), akt }))).toBe("");
    expect(renderToStaticMarkup(h(EntwurfsmodellSteuerung, { sitz: { ...sitzFuer(m, "leitung"), demo: true }, akt }))).toBe("");

    expect(entwurfAktiv(m)).toBe(false);
    expect(standHinweis(m, "2026-10")).toBeNull();
    const mAktiv = {
      ...m,
      einstellungen: { ...m.einstellungen, entwurfsmodell: { aktiv: true } },
      freigaben: { "2026-10": { stand: 2, zeit: "2026-09-29T07:00:00.000Z" } },
    };
    expect(entwurfAktiv(mAktiv)).toBe(true);
    expect(standHinweis(mAktiv, "2026-10")).toContain("(Version 2)");
  });
});
