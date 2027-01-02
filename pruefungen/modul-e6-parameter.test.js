/* ==========================================================================
   E-6 E6-3 (Q-E) — Moduleinstellungen: generische Parametermaske, zuerst Kontimodelle

   Die Registry-Parameter eines Moduls (server/lib/branchenmodule.mjs, `parameter`) setzt nur die Leitung (org.edit), über
   den Schreibweg der Schalter (`branchenmoduleZusammen`). Der Server prüft Typ und Bereich; andere Rollen ändern nichts
   (ihr Stand wird verworfen), ein ungültiger Wert der Leitung wird mit Grund abgewiesen (403). Die Maske
   (src/module/parameter-pflege.js) gibt es zunächst nur für `kontimodelle` (sollWochenstunden, stundenJeFreischicht);
   geteilter Dienst und Bereitschaft folgen mit W2 (E-3), Wachbuch mit W5.
   A  reine Funktionen (Server-Schreibweg, Entwurf der Maske)
   B  Oberfläche (Leitung: Felder; andere Rollen: nur lesen; nur bei wirkendem Modul)
   C  echte Handler (PUT /api/bestand): Leitung 200/403, Planung und Beschäftigte verworfen
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { readFileSync } from "node:fs";
import { BRANCHENMODULE, branchenmoduleZusammen, modulParameter } from "../server/lib/branchenmodule.mjs";
import { ModulParameterPflege, PARAMETER_MASKE, parameterEntwurf, parameterFelder, darfParameter }
  from "../src/module/parameter-pflege.js";
import { MODUL_OBERFLAECHEN } from "../src/module/index.js";
import { pilotSetzen } from "../src/paketlogik.js";

const SITZUNG = { person: "l1" };
const stand = (parameter) => ({ id: "m1", pakete: ["industrie"],
  einstellungen: { branchenmodule: { kontimodelle: { an: true, eingeschaltetAm: "2026-12-01T08:00:00.000Z", geaendertAm: "2026-12-01T08:00:00.000Z",
    geaendertVon: "l1", ...(parameter ? { parameter } : {}) } } } });
const mitParameter = (alt, parameter) => ({ ...alt, einstellungen: { ...alt.einstellungen,
  branchenmodule: { kontimodelle: { ...alt.einstellungen.branchenmodule.kontimodelle, parameter } } } });

describe("A  Server-Schreibweg und Entwurf der Maske", () => {
  it("Leitung: gültige Werte werden gespeichert und wirken (modulParameter), Protokoll „parameter“", () => {
    const alt = stand();
    const r = branchenmoduleZusammen(alt, mitParameter(alt, { sollWochenstunden: 37.5, stundenJeFreischicht: 7.5 }), SITZUNG, true);
    expect(r.grund).toBeUndefined();
    expect(modulParameter(r.mandant, "kontimodelle")).toEqual({ sollWochenstunden: 37.5, stundenJeFreischicht: 7.5 });
    expect(r.mandant.einstellungen.modulprotokoll.at(-1)).toMatchObject({ art: "parameter", modul: "kontimodelle", von: "l1" });
  });

  it("Leitung: Bereich und Typ werden geprüft (abgewiesen mit Grund), unbekannter Parameter ebenso", () => {
    const alt = stand();
    for (const [p, muster] of [
      [{ sollWochenstunden: 61 }, /höchstens 60/], [{ sollWochenstunden: 0 }, /mindestens 1/], [{ stundenJeFreischicht: 25 }, /höchstens 24/],
      [{ sollWochenstunden: "40" }, /erwartet eine Zahl/], [{ sollWochenstunden: Number.NaN }, /erwartet eine Zahl/],
      [{ sollWochenstunden: null }, /erwartet eine Zahl/], [{ fremd: 1 }, /unbekannt/],
    ]) {
      const r = branchenmoduleZusammen(alt, mitParameter(alt, p), SITZUNG, true);
      expect(r.grund, JSON.stringify(p)).toMatch(muster);
      expect(r.mandant).toBeUndefined();
    }
  });

  it("andere Rollen (ohne org.edit): Parameter verworfen, gespeicherter Stand bleibt", () => {
    const alt = stand({ sollWochenstunden: 39 });
    const r = branchenmoduleZusammen(alt, mitParameter(alt, { sollWochenstunden: 20, stundenJeFreischicht: 4 }), { person: "p1" }, false);
    expect(r.grund).toBeUndefined();
    expect(r.mandant.einstellungen.branchenmodule).toEqual(alt.einstellungen.branchenmodule);
    expect(modulParameter(r.mandant, "kontimodelle")).toEqual({ sollWochenstunden: 39, stundenJeFreischicht: 8 });
  });

  it("Maske für kontimodelle, wachbuch, pflegequal und bereitschaftsdienst (W32-SK-Z5: ohne E-3-Duplikate); Felder aus der Registry", () => {
    /* Nachtrag W56 (2026-12-04): Kontrollintervall des Wachbuchs. Nachtrag W32-SK-Z5: ruhezeitNachEinsatzStunden (ohne grundlage). */
    expect(PARAMETER_MASKE).toEqual(["kontimodelle", "wachbuch", "pflegequal", "bereitschaftsdienst"]);
    expect(parameterFelder("kontimodelle").map((f) => f.schluessel)).toEqual(["sollWochenstunden", "stundenJeFreischicht"]);
    for (const f of parameterFelder("kontimodelle")) {
      expect(f.schema).toBe(BRANCHENMODULE.find((x) => x.id === "kontimodelle").parameter[f.schluessel]);
      expect(f.name).toBeTruthy();
    }
    expect(parameterFelder("geteilterdienst")).toEqual([]);
    expect(parameterFelder("wachbuch").map((f) => f.schluessel)).toEqual(["kontrollIntervallMinuten"]);
    expect(parameterFelder("bereitschaftsdienst").map((f) => f.schluessel)).toEqual(["ruhezeitNachEinsatzStunden"]);
    expect(parameterFelder("unbekannt")).toEqual([]);
  });

  it("Entwurf: Komma als Dezimalzeichen, gleiche Prüfung wie der Server, übrige Module bleiben", () => {
    const m = { ...stand(), einstellungen: { branchenmodule: { ...stand().einstellungen.branchenmodule, anlagen: { an: true } } } };
    const r = parameterEntwurf(m, "kontimodelle", { sollWochenstunden: "38,5", stundenJeFreischicht: "8" });
    expect(r.fehler).toBeUndefined();
    expect(r.branchenmodule.anlagen).toEqual({ an: true });
    expect(r.branchenmodule.kontimodelle).toMatchObject({ an: true, parameter: { sollWochenstunden: 38.5, stundenJeFreischicht: 8 } });
    expect(branchenmoduleZusammen(m, { ...m, einstellungen: { branchenmodule: r.branchenmodule } }, SITZUNG, true).grund).toBeUndefined();
    expect(parameterEntwurf(m, "kontimodelle", { sollWochenstunden: "", stundenJeFreischicht: "8" }).fehler).toMatch(/Zahl/);
    expect(parameterEntwurf(m, "kontimodelle", { sollWochenstunden: "abc", stundenJeFreischicht: "8" }).fehler).toMatch(/Zahl/);
    expect(parameterEntwurf(m, "kontimodelle", { sollWochenstunden: "80", stundenJeFreischicht: "8" }).fehler).toMatch(/höchstens 60/);
    expect(parameterEntwurf(m, "geteilterdienst", { hoechstSpanneStunden: "12" }).fehler).toMatch(/keine Maske/);
    expect(parameterEntwurf({ ...m, einstellungen: {} }, "kontimodelle", { sollWochenstunden: "38", stundenJeFreischicht: "8" }).fehler).toMatch(/nicht eingeschaltet/);
  });
});

describe("B  Oberfläche", () => {
  const darfVon = (...r) => (x) => r.includes(x);
  const kVon = (darf, m = stand()) => ({ m, darf, akt: { branchenmoduleSetzen: () => {} } });

  it("Leitung bei wirkendem Modul: zwei Zahlfelder mit Grenzen der Registry und Speichern", () => {
    const k = kVon(darfVon("org.edit"));
    expect(darfParameter(k, "kontimodelle")).toBe(true);
    const html = renderToStaticMarkup(h(ModulParameterPflege, { k, modul: "kontimodelle" }));
    expect((html.match(/<input/g) || []).length).toBe(2);
    expect(html).toMatch(/min="1"[^>]*max="60"|max="60"[^>]*min="1"/);
    expect(html).toMatch(/min="1"[^>]*max="24"|max="24"[^>]*min="1"/);
    expect(html).toContain("Einstellungen speichern");
    expect(html).toContain('aria-label="Moduleinstellungen');
  });

  it("andere Rollen: nur die wirksamen Werte, keine Eingabe; Modul aus: nichts zu schreiben", () => {
    for (const darf of [darfVon("pattern.edit", "staff.edit", "plan.edit"), darfVon(), darfVon("export.data")]) {
      const k = kVon(darf, stand({ sollWochenstunden: 39 }));
      expect(darfParameter(k, "kontimodelle")).toBe(false);
      const html = renderToStaticMarkup(h(ModulParameterPflege, { k, modul: "kontimodelle" }));
      expect(html).not.toContain("<input");
      expect(html).not.toContain("<button");
      expect(html).toContain("39");
      expect(html).toContain("nur die Organisationsleitung");
    }
    const aus = { ...stand(), einstellungen: { branchenmodule: { kontimodelle: { an: false } } } };
    expect(darfParameter(kVon(darfVon("org.edit"), aus), "kontimodelle")).toBe(false);
    expect(darfParameter(kVon(darfVon("org.edit")), "geteilterdienst")).toBe(false);
    expect(darfParameter({ ...kVon(darfVon("org.edit")), akt: {} }, "kontimodelle")).toBe(false);
  });

  it("eingehängt in die Oberfläche der Kontimodelle (index.js), Assistent rechnet mit den gespeicherten Werten", () => {
    const e = MODUL_OBERFLAECHEN.find((x) => x.modul === "kontimodelle");
    const html = renderToStaticMarkup(e.ansicht({ ...kVon(darfVon("org.edit"), stand({ sollWochenstunden: 37.5 })), heute: "2026-12-01" }));
    expect(html).toContain("Moduleinstellungen");
    expect(html).toContain('value="37.5"');
    expect(readFileSync(new URL("../src/module/parameter-pflege.js", import.meta.url), "utf8")).toContain("branchenmoduleSetzen");
  });
});

/* --- C  echte Handler --- */
const WIRT = "127.0.0.1:3000";
const RAUM = "e6parameter";
let wurzel, laden, daten, B, PS;
const TOKEN = {};
let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.62.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const kopie = (x) => JSON.parse(JSON.stringify(x));
const gespeichert = async () => (await B.bestandLesen(laden(), RAUM)).bestand.mandanten[0];
async function schreiben(wer, aendern) {
  const r = await anfrage("/api/bestand", { methode: "GET", token: TOKEN[wer] });
  expect(r.status, r.roh).toBe(200);
  const b = kopie(r.bestand);
  aendern(b.mandanten[0]);
  return anfrage("/api/bestand", { methode: "PUT", token: TOKEN[wer], rumpf: { bestand: b, etag: r.etag, durch: "Pruefung E6-3" } });
}
const setzeParameter = (parameter) => (m) => {
  m.einstellungen.branchenmodule = { ...m.einstellungen.branchenmodule,
    kontimodelle: { ...m.einstellungen.branchenmodule.kontimodelle, parameter } };
};
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: rolle === "mitarbeiter" ? "e1" : "ALLE",
  status: "aktiv", geburtstag: "1980-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });

describe("C  echte Handler (PUT /api/bestand)", () => {
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-e6-parameter-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    daten = (await import("../server/funktionen/daten.mjs")).default;
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    B = await import("../server/lib/bestand.mjs");
    PS = await import("../server/lib/paketstand.mjs");
    await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [{ id: "m1", name: "Testbetrieb (synthetisch)", status: "aktiv", pakete: [],
      einstellungen: { ruhezeit: 11 }, einheiten: [{ id: "e1", name: "Halle 1" }],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
      personen: [person("l1", "leitung"), person("p1", "planer"), person("a1", "mitarbeiter")],
      abweichungen: {}, einstempeln: {}, erfassung: {}, anfragen: [], nachrichten: [], abwesenheiten: [] }] }, { durch: "Pruefung" });
    let i = 0;
    for (const [wer, rolle, pid] of [["LT", "leitung", "l1"], ["PL", "planer", "p1"], ["MA", "mitarbeiter", "a1"], ["BE", "betreiber", null]]) {
      i += 1;
      const code = `E6PA-${String(i).padStart(4, "0")}-0001`;
      await kontoSchreiben(laden(), ablageSchluessel(code), { name: `${wer}-param`, bestand: RAUM, rolle, person: pid, betrieb: 0,
        mandantId: rolle === "betreiber" ? null : "m1", angelegt: "2026-01-01T00:00:00.000Z" });
      const a = await anfrage("/api/anmelden", { rumpf: { zugangscode: code } });
      expect(a.token, `${wer}: ${a.roh}`).toBeTruthy();
      TOKEN[wer] = a.token;
    }
    /* Betreiber bucht im Pilot (synthetisch), Leitung schaltet ein. */
    const bu = await schreiben("BE", (m) => { m.pakete = ["industrie"]; m.preisgestaltung = pilotSetzen(m, true, PS.paketTag(), "Autorisierter Testbetrieb E6-3 (synthetisch)"); });
    expect(bu.status, bu.roh).toBe(200);
    const an = await schreiben("LT", (m) => { m.einstellungen.branchenmodule = { kontimodelle: { an: true } }; });
    expect(an.status, an.roh).toBe(200);
  }, 120000);
  afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

  it("Leitung setzt gültige Werte: 200, gespeichert, wirksam", async () => {
    const r = await schreiben("LT", setzeParameter({ sollWochenstunden: 37.5, stundenJeFreischicht: 7.5 }));
    expect(r.status, r.roh).toBe(200);
    expect(modulParameter(await gespeichert(), "kontimodelle")).toEqual({ sollWochenstunden: 37.5, stundenJeFreischicht: 7.5 });
  });

  it("Leitung mit ungültigem Wert (Bereich, Typ, unbekannt): 403 mit Grund, Stand unverändert", async () => {
    for (const p of [{ sollWochenstunden: 61 }, { sollWochenstunden: "40" }, { stundenJeFreischicht: 0 }, { fremd: 3 }]) {
      const vor = kopie((await gespeichert()).einstellungen.branchenmodule);
      const r = await schreiben("LT", setzeParameter(p));
      expect(r.status, `${JSON.stringify(p)}: ${r.roh}`).toBe(403);
      expect(r.roh).toMatch(/Kontischichtmodelle/);
      expect((await gespeichert()).einstellungen.branchenmodule, JSON.stringify(p)).toEqual(vor);
    }
  });

  it("Planung und Beschäftigte: Parameter werden verworfen, Stand unverändert", async () => {
    for (const wer of ["PL", "MA"]) {
      const vor = kopie((await gespeichert()).einstellungen.branchenmodule);
      const r = await schreiben(wer, setzeParameter({ sollWochenstunden: 20, stundenJeFreischicht: 4 }));
      expect([200, 403], `${wer}: ${r.roh}`).toContain(r.status);
      expect((await gespeichert()).einstellungen.branchenmodule, wer).toEqual(vor);
      expect(modulParameter(await gespeichert(), "kontimodelle"), wer).toEqual({ sollWochenstunden: 37.5, stundenJeFreischicht: 7.5 });
    }
  });
});
