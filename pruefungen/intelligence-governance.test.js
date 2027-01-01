/* ==========================================================================
   WP-I36 — Erklär- und Änderungsblatt, Einsicht für den Betriebsrat

   G1  Konstante GOVERNANCE_AN an (seit 17.12.2026): Route aktiv; nur der Parameter `an` der Prüfungen schaltet sie aus (dann 404 vor jeder Prüfung).
   G2  Nur Leitung, Planung, Betriebsrat (wirksame Rolle); sonst 403, ohne Sitzung 401; nur der eigene Betrieb.
   G3  Nur Angaben über Systeme und Einstellungen: keine Namen, keine Personenkennung, kein Freitext, keine Plandaten.
   G4  Die Sätze über den Rechenkern und den Anbieter stimmen mit dem Programm überein.
   G5  Anzeige nur für die drei Rollen und nur mit Antwort des Servers.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { governanceBlaetter, GRUNDSAETZE, GRUNDSATZ_KI_ANBIETER_AUS, kiAnbieterGrundsatz, STUFEN_TEXT, GEWICHTUNG_HINWEISE } from "../server/lib/intelligence/governance.mjs";
import { GEMINI_ENV_NAMEN } from "../server/lib/intelligence/transport/gemini-status.mjs";
import { kiSteuerungAnwenden, kiSteuerungLesen, PLANER_GEWICHTE_STANDARD } from "../server/lib/ki-steuerung.mjs";
import { RANGFOLGE, rangVergleich } from "../server/lib/engine/planer.mjs";
import { BERICHT_RANGFOLGE } from "../server/lib/engine/erfuellungsbericht.mjs";
import { VERBESSERN_RANGFOLGE } from "../server/lib/engine/planer-verbessern.mjs";
import { FUNKTIONEN_IDS } from "../server/lib/intelligence/schemas.mjs";
import { hilfeGateway } from "../server/lib/intelligence/hilfe/gateway.mjs";
import { Governance, GovernanceBlaetter, GOVERNANCE_ROLLEN, GOVERNANCE_TEXTE } from "../src/ansichten/intelligence/Governance.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const s = (rolle, vonPerson) => ({ am: "2026-11-10T10:00:00.000Z", vonRolle: rolle, vonPerson });
const EINSTELLUNGEN = { kiSteuerung: {
  betrieb: { an: true, ...s("leitung", "GEHEIMPERSON1") },
  funktionen: { F3: { an: true, ...s("leitung", "GEHEIMPERSON1") } },
  betriebsratFrage: { antwort: "ja", ...s("leitung", "GEHEIMPERSON1") },
  protokoll: [
    { art: "betrieb-an", ziel: "betrieb", wert: true, ...s("leitung", "GEHEIMPERSON1") },
    { art: "funktion-an", ziel: "F3", wert: true, ...s("leitung", "GEHEIMPERSON1") },
    { art: "frage", ziel: "betriebsrat", wert: "ja", ...s("leitung", "GEHEIMPERSON1") },
    { art: "GEHEIMART", ziel: "GEHEIMZIEL", wert: "GEHEIMWERT", hinweis: "GEHEIMTEXT", am: "2026-11-11T10:00:00.000Z", vonRolle: "GEHEIMROLLE" },
  ],
} };

describe("G3/G4 Inhalt der Blätter", () => {
  const b = governanceBlaetter(kiSteuerungLesen(EINSTELLUNGEN), "betriebsrat", RANGFOLGE);
  it("keine Personenkennung, kein Freitext, keine unbekannten Werte; Protokoll neueste zuerst", () => {
    expect(JSON.stringify(b)).not.toMatch(/GEHEIM|vonPerson/);
    expect(b.aenderungsblatt.map((a) => a.text)).toEqual(["Sonstige Änderung der Steuerung",
      "Frage nach der Mitbestimmungsvertretung beantwortet", "Funktion eingeschaltet", "Intelligence für den Betrieb eingeschaltet"]);
    expect(b.aenderungsblatt[1]).toEqual({ am: "2026-11-10", vonRolle: "leitung", text: "Frage nach der Mitbestimmungsvertretung beantwortet", funktion: null, wert: "Ja" });
    expect(b.aenderungsblatt[2].funktion).toMatch(/^F3 /);
  });
  it("alle Funktionen, die Rangfolge des Rechenkerns vollständig und in seiner Reihenfolge; als ungeprüft gekennzeichnet", () => {
    expect(b.erklaerblatt.funktionen.map((f) => f.id)).toEqual([...FUNKTIONEN_IDS]);
    expect(Object.keys(STUFEN_TEXT)).toEqual([...RANGFOLGE]);
    expect(b.erklaerblatt.gewichtung.stufen).toEqual(RANGFOLGE.map((k) => STUFEN_TEXT[k]));
    expect(b.stand).toMatch(/nicht geprüft/);
  });
  it("Gewichtungsaussage gegen alle Rangfolgen des Rechenkerns: die Stufe Qualifikation der anderen Wege ist genannt (I6)", () => {
    /* Der Planvorschlag zählt Qualifikation zur Besetzung (RANGFOLGE); Erfüllungsbericht und Verbessern führen sie als eigene Stufe. */
    const ohneQual = (l) => l.filter((k) => k !== "qualifikation");
    for (const l of [BERICHT_RANGFOLGE, VERBESSERN_RANGFOLGE]) {
      expect(l.indexOf("qualifikation")).toBe(l.indexOf("gesetz") + 1);
      expect(l.indexOf("besetzung")).toBe(l.indexOf("qualifikation") + 1);
      expect(RANGFOLGE.filter((k) => ohneQual(l).includes(k)), "Reihenfolge der übrigen Stufen").toEqual(ohneQual(l));
    }
    expect(b.erklaerblatt.gewichtung.hinweise.join(" ")).toMatch(/Qualifikation[^.]*zwischen Gesetz und Besetzung/);
  });
  it("Kommentar der Route beschreibt den tatsächlichen Schalter: GOVERNANCE_AN sperrt die ganze Route, nicht nur die Betriebsrat-Einsicht (I6)", () => {
    const q = readFileSync(path.join(WURZEL, "server/funktionen/governance.mjs"), "utf8");
    expect(q).not.toMatch(/Einsicht für den Betriebsrat\s+wird erst nach rechtlicher Prüfung aktiviert/);
  });
  it("die Aussage „kein externer KI-Anbieter“ gilt: kein Einhänger, kein Serverweg baut den Live-Anbieter", () => {
    expect(GRUNDSAETZE.join(" ")).toContain("kein externer KI-Anbieter");
    expect(hilfeGateway()).toBeNull();
    expect(readFileSync(path.join(WURZEL, "server.mjs"), "utf8")).not.toMatch(/anbieter-live|erzeugeGateway/);
  });
  it("Q-5: Grundsatz zum externen KI-Anbieter folgt dynamisch dem realen Gate-Status ohne Geheimnis-Leck", () => {
    const synthKey = ["synth", "gov", "nur", "test", "0123456789abcdef"].join("-");
    const synthProjekt = "centric-prod-synth-01";
    const envZu = {};
    const envNurLive = { [GEMINI_ENV_NAMEN.liveSchalter]: "ja" };
    const envEu = {
      [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
      [GEMINI_ENV_NAMEN.schluessel]: synthKey,
      [GEMINI_ENV_NAMEN.endpunkt]: "vertex_gemini",
      [GEMINI_ENV_NAMEN.projekt]: synthProjekt,
      [GEMINI_ENV_NAMEN.region]: "europe-west3",
      [GEMINI_ENV_NAMEN.avvDatum]: "2026-01-15",
      [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "200",
      [GEMINI_ENV_NAMEN.eurJeUsd]: "1.0",
    };
    const envGlobal = {
      [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
      [GEMINI_ENV_NAMEN.schluessel]: synthKey,
      [GEMINI_ENV_NAMEN.endpunkt]: "gemini_generate",
      [GEMINI_ENV_NAMEN.globalFreigabe]: "ja",
      [GEMINI_ENV_NAMEN.avvDatum]: "2026-01-15",
      [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "200",
      [GEMINI_ENV_NAMEN.eurJeUsd]: "1.0",
    };
    expect(governanceBlaetter(kiSteuerungLesen(EINSTELLUNGEN), "betriebsrat", RANGFOLGE, { env: envZu }).erklaerblatt.grundsaetze[1])
      .toBe(GRUNDSATZ_KI_ANBIETER_AUS);
    expect(governanceBlaetter(kiSteuerungLesen(EINSTELLUNGEN), "betriebsrat", RANGFOLGE, { env: envNurLive }).erklaerblatt.grundsaetze[1])
      .toBe(GRUNDSATZ_KI_ANBIETER_AUS);

    const bEu = governanceBlaetter(kiSteuerungLesen(EINSTELLUNGEN), "betriebsrat", RANGFOLGE, { env: envEu });
    expect(bEu.erklaerblatt.grundsaetze[1]).toContain("Google Gemini");
    expect(bEu.erklaerblatt.grundsaetze[1]).toContain("EU-Datenresidenz, Region europe-west3");
    expect(bEu.erklaerblatt.grundsaetze[1]).not.toContain("kein externer KI-Anbieter");
    expect(JSON.stringify(bEu)).not.toContain(synthKey);
    expect(JSON.stringify(bEu)).not.toContain(synthProjekt);

    const bGlobal = governanceBlaetter(kiSteuerungLesen(EINSTELLUNGEN), "betriebsrat", RANGFOLGE, { env: envGlobal });
    expect(bGlobal.erklaerblatt.grundsaetze[1]).toContain("Google Gemini");
    expect(bGlobal.erklaerblatt.grundsaetze[1]).toContain("Klarnamen nur bei erfüllten Schutzbedingungen");
    expect(bGlobal.erklaerblatt.grundsaetze[1]).toContain("Gesundheitsdaten ausnahmslos ausgeschlossen");
    expect(bGlobal.erklaerblatt.grundsaetze[1]).toContain("Interactions-API-Speicherung aus");
    expect(bGlobal.erklaerblatt.grundsaetze[1]).toContain("7-Tage-Löschfrist");
    expect(bGlobal.erklaerblatt.grundsaetze[1]).toContain("55 Tage");
    expect(bGlobal.erklaerblatt.grundsaetze[1]).not.toContain("kein externer KI-Anbieter");
    expect(JSON.stringify(bGlobal)).not.toContain(synthKey);

    expect(kiAnbieterGrundsatz({ bereit: false })).toBe(GRUNDSATZ_KI_ANBIETER_AUS);
    expect(governanceBlaetter(kiSteuerungLesen(EINSTELLUNGEN), "betriebsrat", RANGFOLGE, {
      kiAnbieterBereit: true,
      euDatenresidenz: true,
      region: "europe-west3",
    }).erklaerblatt.grundsaetze[1]).toBe(bEu.erklaerblatt.grundsaetze[1]);
  });
  it("andere Rollen: nichts", () => {
    for (const r of ["mitarbeiter", "subplaner", "betreiber", "kunde", "gast", "", undefined, null])
      expect(governanceBlaetter(kiSteuerungLesen(EINSTELLUNGEN), r, RANGFOLGE), String(r)).toBeNull();
  });
  it("FB4-10: Erklärblatt widerspricht planerGewichte nicht und legt aktive Gewichte ohne Personenkennung offen", () => {
    const hinweiseText = GEWICHTUNG_HINWEISE.join(" ");
    expect(hinweiseText).not.toMatch(/Zahlengewichte gibt es zwischen den Stufen nicht/);
    expect(hinweiseText).not.toMatch(/Reihenfolge ist fest im Programm und je Betrieb nicht einstellbar/);
    expect(hinweiseText).toMatch(/gewichtete Summe/i);
    expect(hinweiseText).toMatch(/harten Stufen/i);
    expect(hinweiseText).toMatch(/weichen Stufen/i);
    expect(hinweiseText).toMatch(/planerGewichte/);
    expect(hinweiseText).toMatch(/ohne eigene Eingabemaske/);
    expect(hinweiseText).toMatch(/besetzung.*mehrarbeitScheu/);

    expect(b.erklaerblatt.gewichtung.optimierungsgewichte).toEqual({
      aktiv: false,
      werte: null,
      weicheReihenfolge: ["soll", "verteilung", "wunsch", "stabilitaet"].map((k) => STUFEN_TEXT[k]),
    });

    const leitung = { rolle: "leitung", person: "GEHEIMPERSON2", demo: false };
    const angewandt = kiSteuerungAnwenden(null, { planerGewichte: { wunsch: 95, stabilitaet: 80, sollTreue: 40, fairness: 40 } }, leitung, "2026-12-20T10:00:00.000Z");
    expect(angewandt.grund).toBeUndefined();
    const mitExtra = { kiSteuerung: { ...angewandt.stand, planerGewichte: { ...angewandt.stand.planerGewichte, geheimFeld: "GEHEIMEXTRA" } } };
    const bg = governanceBlaetter(kiSteuerungLesen(mitExtra), "betriebsrat", RANGFOLGE);
    expect(JSON.stringify(bg)).not.toMatch(/GEHEIM|vonPerson|geheimFeld/);
    expect(bg.aenderungsblatt[0]).toEqual({
      am: "2026-12-20",
      vonRolle: "leitung",
      text: "Optimierungsgewichte des Planers geändert",
      funktion: null,
      wert: null,
    });
    expect(bg.erklaerblatt.gewichtung.optimierungsgewichte).toEqual({
      aktiv: true,
      werte: { besetzung: 100, sollTreue: 40, fairness: 40, wunsch: 95, stabilitaet: 80, mehrarbeitScheu: 60 },
      weicheReihenfolge: ["wunsch", "stabilitaet", "soll", "verteilung"].map((k) => STUFEN_TEXT[k]),
    });

    /* Abgleich gegen das echte rangVergleich: Wunsch schlägt Stabilität, Stabilität schlägt Soll, Soll schlägt Verteilung bei Gleichstand. */
    const g = bg.erklaerblatt.gewichtung.optimierungsgewichte.werte;
    const basisRang = { gesetz: 0, besetzung: 0, muss: 0, soll: 0, verteilung: 0, wunsch: 0, stabilitaet: 0 };
    expect(rangVergleich({ ...basisRang, wunsch: 0, stabilitaet: 5 }, { ...basisRang, wunsch: 1, stabilitaet: 0 }, g)).toBeLessThan(0);
    expect(rangVergleich({ ...basisRang, stabilitaet: 0, soll: 5 }, { ...basisRang, stabilitaet: 1, soll: 0 }, g)).toBeLessThan(0);
    expect(rangVergleich({ ...basisRang, soll: 0, verteilung: 5 }, { ...basisRang, soll: 1, verteilung: 0 }, g)).toBeLessThan(0);

    /* Standardprofil als gespeicherte Gewichte: stabilitaet (50) liegt vor wunsch (40) — Erklärblatt bildet genau das ab. */
    const std = kiSteuerungAnwenden(null, { planerGewichte: { ...PLANER_GEWICHTE_STANDARD } }, leitung, "2026-12-20T10:00:00.000Z");
    const bStd = governanceBlaetter(kiSteuerungLesen({ kiSteuerung: std.stand }), "betriebsrat", RANGFOLGE);
    expect(bStd.erklaerblatt.gewichtung.optimierungsgewichte.weicheReihenfolge).toEqual(
      ["soll", "verteilung", "stabilitaet", "wunsch"].map((k) => STUFEN_TEXT[k]),
    );
    expect(rangVergleich({ ...basisRang, stabilitaet: 0, wunsch: 5 }, { ...basisRang, stabilitaet: 1, wunsch: 0 }, PLANER_GEWICHTE_STANDARD)).toBeLessThan(0);

    /* Ungültiger Stand in planerGewichte bleibt fail closed. */
    const bKaputt = governanceBlaetter({ ...kiSteuerungLesen(EINSTELLUNGEN), planerGewichte: { besetzung: 0, am: "2026-12-20T10:00:00.000Z" } }, "betriebsrat", RANGFOLGE);
    expect(bKaputt.erklaerblatt.gewichtung.optimierungsgewichte.aktiv).toBe(false);
    expect(bKaputt.erklaerblatt.gewichtung.optimierungsgewichte.werte).toBeNull();

    /* Fehlermeldung in kiSteuerungAnwenden nennt den echten Wertebereich für besetzung. */
    const nichtObj = kiSteuerungAnwenden(null, { planerGewichte: 42 }, leitung, "2026-12-20T10:00:00.000Z");
    expect(nichtObj.grund).toMatch(/besetzung: 1 bis 100/);
  });
});

describe("G1/G2 über den Handler", () => {
  let wurzel, modul, T;
  let nr = 0;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-12T09:00:00.000Z") });
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-governance-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    const laden = () => getStore({ name: "centric", consistency: "strong" });
    const daten = (await import("../server/funktionen/daten.mjs")).default;
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    const B = await import("../server/lib/bestand.mjs");
    modul = await import("../server/funktionen/governance.mjs");
    const person = (id, rolle) => ({ id, vorname: `Vorname${id}`, nachname: `Nachname${id}`, rolle, bereich: "ALLE",
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
    const betrieb = (id, einstellungen) => ({ id, name: id, einheiten: [{ id: "e1" }], einstellungen,
      personen: [person("lt", "leitung"), person("pl", "planer"), person("br", "betriebsrat"), person("ma", "mitarbeiter"), person("sv", "subplaner")],
      abweichungen: {}, nachrichten: [], notrufe: [], anfragen: [] });
    await B.bestandSchreiben(laden(), "gov", { version: 9, mandanten: [betrieb("m-a", EINSTELLUNGEN),
      betrieb("m-b", { kiSteuerung: { protokoll: [{ art: "planer-an", ziel: "planer", wert: true, ...s("leitung", "x") }] } })] }, { durch: "Pruefung" });
    T = {};
    let code = 0;
    for (const [rolle, pid] of [["leitung", "lt"], ["planer", "pl"], ["betriebsrat", "br"], ["mitarbeiter", "ma"], ["subplaner", "sv"]]) {
      const zugang = `GOV${++code}-AAAA-000${code}`;
      await kontoSchreiben(laden(), ablageSchluessel(zugang), { name: rolle, bestand: "gov", rolle, person: pid, betrieb: 0, mandantId: "m-a",
        angelegt: "2026-01-01T00:00:00.000Z" });
      const a = await daten(new Request("http://127.0.0.1:3000/api/anmelden", { method: "POST",
        headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json", "x-forwarded-for": `10.9.0.${code}` },
        body: JSON.stringify({ zugangscode: zugang }) }), {});
      T[rolle] = (await a.json()).token;
      expect(T[rolle], rolle).toBeTruthy();
    }
  }, 120000);
  afterAll(async () => { vi.useRealTimers(); await rm(wurzel, { recursive: true, force: true }); });

  const holen = async (token, an, methode = "GET") => {
    nr += 1;
    const req = new Request("http://127.0.0.1:3000/api/governance", { method: methode,
      headers: { host: "127.0.0.1:3000", "x-forwarded-for": `10.8.0.${nr}`, ...(token ? { authorization: `Bearer ${token}` } : {}) } });
    const a = await (an === undefined ? modul.default(req) : modul.governanceBehandeln(req, an));
    const text = await a.text();
    return { status: a.status, text, daten: JSON.parse(text) };
  };

  it("Sollwert an (seit 17.12.2026): Route aktiv; mit dem Prüfparameter `an` = false 404 auch für den Betriebsrat, jeder Wert außer true 404", async () => {
    expect(modul.GOVERNANCE_AN).toBe(true);
    expect(modul.config.aktiv()).toBe(true);
    for (const wert of [false, "true", 1, null]) {
      expect((await holen(T.betriebsrat, wert)).status, String(wert)).toBe(404);
      expect((await holen(null, wert)).status, String(wert)).toBe(404);
    }
  });
  it("Standard-Handler (Konstante an): ohne Sitzung 401, Betriebsrat 200", async () => {
    expect((await holen(null)).status).toBe(401);
    expect((await holen(T.betriebsrat)).status).toBe(200);
  });
  it("an: Leitung, Planung, Betriebsrat sehen dieselben Blätter des eigenen Betriebs, ohne Namen und Kennungen", async () => {
    const antworten = [];
    for (const r of GOVERNANCE_ROLLEN) {
      const a = await holen(T[r], true);
      expect(a.status, r).toBe(200);
      expect(a.text).not.toMatch(/GEHEIM|Vorname|Nachname|vonPerson|Planer eingeschaltet/);
      antworten.push(a.text);
    }
    expect(new Set(antworten).size).toBe(1);
  });
  it("an: Beschäftigte und Schichtverantwortung 403, ohne Sitzung 401, andere Methode 405", async () => {
    for (const r of ["mitarbeiter", "subplaner"]) expect((await holen(T[r], true)).status, r).toBe(403);
    expect((await holen(null, true)).status).toBe(401);
    expect((await holen(T.leitung, true, "DELETE")).status).toBe(405);
  });
});

describe("G5 Anzeige", () => {
  const blaetter = governanceBlaetter(kiSteuerungLesen(EINSTELLUNGEN), "betriebsrat", RANGFOLGE);
  it("zeigt Sätze, Rangfolge, Funktionen und Änderungen ohne Bedienelement", () => {
    const html = renderToStaticMarkup(h(GovernanceBlaetter, { blaetter }));
    for (const t of [GOVERNANCE_TEXTE.titel, GRUNDSAETZE[1], STUFEN_TEXT.stabilitaet, "Funktion eingeschaltet"]) expect(html).toContain(t);
    expect(html).not.toContain(GOVERNANCE_TEXTE.gewichteAktiv);
    expect(html).not.toMatch(/<button|<input|GEHEIM/);
  });
  it("FB4-10: zeigt aktive Optimierungsgewichte nur lesend und ohne Personenkennung", () => {
    const angewandt = kiSteuerungAnwenden(null, { planerGewichte: { wunsch: 90 } }, { rolle: "leitung", person: "GEHEIMPERSON3", demo: false }, "2026-12-20T10:00:00.000Z");
    const bAktiv = governanceBlaetter(kiSteuerungLesen({ kiSteuerung: angewandt.stand }), "betriebsrat", RANGFOLGE);
    const html = renderToStaticMarkup(h(GovernanceBlaetter, { blaetter: bAktiv }));
    expect(html).toContain(GOVERNANCE_TEXTE.gewichteAktiv);
    expect(html).toContain("Wünsche: 90");
    expect(html).toContain("Besetzung (ohne Wirkung auf den Stufenvergleich): 100");
    expect(html).toContain("Mehrarbeit-Scheu (ohne Wirkung auf den Stufenvergleich): 60");
    expect(html).not.toMatch(/<button|<input|GEHEIM/);
  });
  it("ohne Antwort des Servers und für andere Rollen: nichts; andere Rollen fragen nicht", () => {
    expect(renderToStaticMarkup(h(GovernanceBlaetter, { blaetter: null }))).toBe("");
    const laden = vi.fn(async () => blaetter);
    for (const rolle of ["mitarbeiter", "subplaner", "betreiber", "kunde"])
      expect(renderToStaticMarkup(h(Governance, { sitz: { rolle, mandant: {} }, laden }))).toBe("");
    expect(laden).not.toHaveBeenCalled();
  });
});
