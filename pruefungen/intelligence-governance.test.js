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
import { governanceBlaetter, GRUNDSAETZE, STUFEN_TEXT } from "../server/lib/intelligence/governance.mjs";
import { kiSteuerungLesen } from "../server/lib/ki-steuerung.mjs";
import { RANGFOLGE } from "../server/lib/engine/planer.mjs";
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
  it("andere Rollen: nichts", () => {
    for (const r of ["mitarbeiter", "subplaner", "betreiber", "kunde", "gast", "", undefined, null])
      expect(governanceBlaetter(kiSteuerungLesen(EINSTELLUNGEN), r, RANGFOLGE), String(r)).toBeNull();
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
