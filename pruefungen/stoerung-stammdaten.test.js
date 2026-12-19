/* ==========================================================================
   STÖRUNGEN der Stammdatenpflege durch die Leitung: „Jetzt sichern“, Personal- und Schichtmodellimport.
   Nichts gilt als gelungen, was nicht bestätigt ist; was sich nicht abbrechen lässt, wird nicht als Abbruch angeboten.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as SP from "../src/speicher.js";
import { erzeugeAblauf } from "../src/lib/import-ablauf.js";
import { erzeugeSchichtAblauf } from "../src/lib/import-schicht-ablauf.js";
import { erzeugeImportSchnittstelle, UEBERNAHME_ZEITGRENZE } from "../src/lib/import-schnittstelle.js";
import { ImportFuss } from "../src/ansichten/import-datei.jsx";

const antwort = (status, d) => ({ ok: status < 300, status, json: async () => d, headers: new Headers() });
const ohneRumpf = (status) => ({ ok: status < 300, status, json: async () => { throw new SyntaxError("x"); }, headers: new Headers() });
const netzfehler = async () => { throw new TypeError("Failed to fetch"); };
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("Jetzt sichern", () => {
  it("Doppelklick: eine Anfrage; danach ist eine neue möglich", async () => {
    const f = vi.fn(async () => antwort(200, { ok: true, marke: "m" }));
    vi.stubGlobal("fetch", f);
    await Promise.all([SP.sicherung(), SP.sicherung()]);
    expect(f).toHaveBeenCalledTimes(1);
    await SP.sicherung();
    expect(f).toHaveBeenCalledTimes(2);
  });
  it("200 ohne Inhalt und 500 ohne ausdrückliche Absage: Ausgang offen", async () => {
    for (const f of [async () => ohneRumpf(200), async () => antwort(200, {}), async () => antwort(500, { fehler: "Serverfehler" })]) {
      vi.stubGlobal("fetch", f);
      await expect(SP.sicherung()).rejects.toThrow(/ob die Sicherung angelegt wurde, ist offen/);
    }
  });
  it("die ausdrückliche Absage des Servers bleibt eine Absage", async () => {
    vi.stubGlobal("fetch", async () => antwort(503, { fehler: "Die Sicherung konnte nicht angelegt werden.", code: "SICHERUNG_FEHLGESCHLAGEN" }));
    await expect(SP.sicherung()).rejects.toThrow(/konnte nicht angelegt werden/);
  });
});

/* Die echte Schnittstelle, je Weg eine Antwort; `uebernahmen` der Reihe nach. */
function server(uebernahmen) {
  const wege = [];
  const ja = {
    upload: { vorgang: "v1", blaetter: [] }, analyse: { datensaetze: [] },
    vorschau: { vorschau: {}, bestaetigung: "h", bereit: true },
  };
  const fetchFn = (pfad, init) => {
    const weg = pfad.split("/")[3].split("?")[0];
    wege.push(weg);
    if (weg === "uebernahme") return uebernahmen.shift()(init);
    return Promise.resolve(antwort(200, ja[weg] || { ok: true }));
  };
  return { wege, schnittstelle: erzeugeImportSchnittstelle({ fetchFn }) };
}
const haengt = () => { let fertig; const p = new Promise((j) => { fertig = j; }); return { f: () => p, fertig }; };

async function personal(uebernahmen) {
  const s = server(uebernahmen);
  const a = erzeugeAblauf(s.schnittstelle);
  await a.hochladen({ name: "a.csv" });
  await a.vorschauErstellen();
  a.bestaetigtSetzen(true);
  return { a, ...s };
}
async function schicht(uebernahmen) {
  const s = server(uebernahmen);
  const a = erzeugeSchichtAblauf(s.schnittstelle, { heute: () => "2030-01-01" });
  await a.hochladen({ name: "a.xlsx" });
  await a.pruefen();
  a.bestaetigtSetzen(true);
  return { a, ...s };
}
const fuss = (z) => renderToStaticMarkup(React.createElement(ImportFuss, { z, onSchliessen: () => {} }));

describe.each([["Personalimport", personal], ["Schichtmodellimport", schicht]])("%s", (_, aufbauen) => {
  it("Abbrechen während der Übernahme: nichts wird verworfen, die Anzeige sagt es", async () => {
    const h = haengt();
    const { a, wege } = await aufbauen([h.f]);
    const lauf = a.uebernehmen();
    expect(a.beenden()).toEqual({ zu: false, neuLaden: false });
    expect(wege).not.toContain("verwerfen");
    expect(fuss(a.zustand())).toMatch(/lässt sich nicht mehr abbrechen/);
    expect(fuss(a.zustand())).toMatch(/disabled/);
    h.fertig(antwort(200, { ok: true, zaehler: { neu: 1 } }));
    await lauf;
    expect(a.zustand()).toMatchObject({ schritt: "fertig", uebernimmt: false });
    /* Schließen über das Kreuz statt „Fertig“: trotzdem neu laden. */
    expect(a.beenden()).toEqual({ zu: true, neuLaden: true });
  });

  it.each([["Netzfehler", netzfehler], ["Proxy 502", async () => ohneRumpf(502)], ["200 ohne Rumpf", async () => ohneRumpf(200)], ["200 leer", async () => antwort(200, {})]])(
    "%s bei der Übernahme: offen statt „nichts übernommen“ oder „abgeschlossen“", async (_n, f) => {
      const { a } = await aufbauen([f]);
      await a.uebernehmen();
      expect(a.zustand()).toMatchObject({ schritt: "vorschau", bestaetigt: true, ausgangOffen: true, uebernimmt: false });
      expect(a.zustand().fehler).toMatch(/ob übernommen wurde, ist offen/);
      expect(fuss(a.zustand())).toMatch(/Schließen und Stand neu laden/);
      expect(a.beenden()).toEqual({ zu: true, neuLaden: true });
    });

  it("erneuter Versuch nach verlorener Antwort schließt mit dem Ergebnis des Servers ab", async () => {
    const { a } = await aufbauen([netzfehler, async () => antwort(409, { code: "BEREITS_UEBERNOMMEN", ergebnis: { zaehler: { neu: 3 } } })]);
    await a.uebernehmen();
    await a.uebernehmen();
    expect(a.zustand()).toMatchObject({ schritt: "fertig", ergebnis: { neu: 3 }, fehler: null, ausgangOffen: false });
  });

  it("hängende Übernahme: endet an der Zeitgrenze, das Blatt lässt sich wieder schließen", async () => {
    const { a } = await aufbauen([(init) => new Promise((_j, nein) => { init.signal.addEventListener("abort", () => nein(new Error("abort"))); })]);
    vi.useFakeTimers();
    const lauf = a.uebernehmen();
    await vi.advanceTimersByTimeAsync(UEBERNAHME_ZEITGRENZE);
    await lauf;
    expect(a.zustand()).toMatchObject({ uebernimmt: false, ausgangOffen: true });
  });

  it("Abbrechen ohne laufende Übernahme: verwirft, ohne neu zu laden", async () => {
    const { a, wege } = await aufbauen([]);
    expect(a.beenden()).toEqual({ zu: true, neuLaden: false });
    await Promise.resolve();
    expect(wege).toContain("verwerfen");
  });
});

describe("2xx ohne Inhalt vor der Übernahme", () => {
  it("ist keine Vorschau und keine Analyse", async () => {
    const s = erzeugeImportSchnittstelle({ fetchFn: async () => ohneRumpf(200) });
    for (const r of [await s.upload({ name: "a.csv" }), await s.analyse({ vorgang: "v" }), await s.vorschau({ vorgang: "v" })])
      expect(r).toMatchObject({ ok: false, code: "OHNE_INHALT" });
  });
});

describe("Schichtmodellimport: veraltete Vorschau", () => {
  it("führt zurück zum Prüfzeitraum statt dieselbe Bestätigung erneut anzubieten", async () => {
    const { a } = await schicht([async () => antwort(409, { code: "VORSCHAU_VERALTET", fehler: "Der Betrieb hat sich geändert." })]);
    await a.uebernehmen();
    expect(a.zustand()).toMatchObject({
      schritt: "zeitraum",
      vorschau: null,
      bestaetigt: false,
      fehler: "Der Bestand hat sich geändert. Bitte die Vorschau neu erstellen und prüfen.",
    });
  });
});
