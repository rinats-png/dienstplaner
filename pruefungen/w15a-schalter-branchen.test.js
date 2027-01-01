/* ==========================================================================
   W15-A: Verdrahtung aktiver Schalter und Branchenmodul-Korrekturen

   Prüft end-to-end das Verhalten der in W15-A behobenen Befunde:
   1. LOHN_AUSNAHME_GESETZLICH: serverseitige Projektion in lohnSchalterFuer,
      Übernahme in lohnSchalterSetzen, Weiterreichung in monatAbschliessen
      (inkl. Rückfragepfad ABSCHLUSS_PRUEFFAELLE) und UI-Sperren in
      AusnahmeGesetzlichAbschluss / MonatsKorrektur.
   2. MonatsKlaerung-Auffindbarkeit in Lohnausgabe (MonatsKlaerungZugang) bei
      aktivem lohnSchalter("klaerung") und org.edit, inkl. Direktzugriff und
      Statusanzeige ohne Objektabdruck.
   3. KalenderUmstellung mit `titel` (keine leere Karte ohne Hinweis).
   4. Branchenmodule (nicht-gepinnte Dateien): eindeutige Keys in
      EigenerEinsatz, ID-Abgleich Zahl/Zeichenkette in WachbuchTagesVoll,
      Rückfall auf erste verfügbare Dienstart in ModulArbeitsplatz.
   5. V4-Vorgaben der neuen Komponenten unter src/komponenten/ (keine
      Inline-Stile, keine Farb-/Form-/Übergangsliterale).
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { lohnSchalterFuer } from "../server/lib/schalter.mjs";
import { OHNE_ZWEITE_FREIGABE_GRUND } from "../server/lib/monatsabschluss.mjs";
import { lohnSchalter, lohnSchalterSetzen } from "../src/lib/lohn-schalter.js";
import { aktionenPlan } from "../src/app/aktionen/plan.js";
import { AusnahmeGesetzlichAbschluss } from "../src/komponenten/lohn-ausnahme-gesetzlich.jsx";
import { MonatsKlaerungZugang } from "../src/komponenten/monatsklaerung-zugang.jsx";
import { KalenderUmstellung } from "../src/komponenten/kalender-umstellung.jsx";
import { MonatsKorrektur } from "../src/ansichten/monatskorrektur.jsx";
import { Lohnausgabe } from "../src/ansichten/lohnausgabe.jsx";
import { EigenerEinsatz } from "../src/module/eigener-einsatz.js";
import { WachbuchTagesVoll } from "../src/module/wachbuch-ansicht.js";
import { ModulArbeitsplatz } from "../src/module/arbeitsplatz.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");
const nurText = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

const LOHN_ENV = [
  "CENTRIC_LOHNARTEN_EDITOR",
  "CENTRIC_LOHN_MEHRARBEIT_WAHL",
  "CENTRIC_LOHN_ZUSCHLAGSBASIS",
  "CENTRIC_LOHN_ZWEITE_FREIGABE",
  "CENTRIC_LOHN_STORNO",
  "CENTRIC_LOHN_KLAERUNG",
  "CENTRIC_LOHN_AUSNAHME_GESETZLICH",
  "CENTRIC_LOHN_FREIGABE_STANDARD_AB",
  "CENTRIC_LOHN_FREIGABE_PERSON",
];

beforeEach(() => {
  for (const k of LOHN_ENV) delete process.env[k];
  lohnSchalterSetzen(undefined);
});

afterEach(() => {
  for (const k of LOHN_ENV) delete process.env[k];
  lohnSchalterSetzen(undefined);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const basisMandant = (abschluss = {}) => ({
  id: "m1",
  name: "Testbetrieb",
  bundesland: "BY",
  einheiten: [{ id: "e1", name: "Bereich Nord" }],
  standorte: [],
  dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel" }],
  personen: [{ id: "p1", vorname: "Alex", nachname: "Beispiel", personalnummer: "1001", rolle: "leitung", eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
  einstellungen: { nachtVon: "23:00", nachtBis: "06:00", ruhezeit: 11 },
  zuschlaege: [],
  abweichungen: {},
  erfassung: {},
  einstempeln: {},
  abwesenheiten: [],
  anfragen: [],
  monatsabschluss: abschluss,
});

const sitzVon = (rolle, abschluss = {}) => ({
  rolle,
  person: { id: "p1", rolle, vorname: "Alex", nachname: "Beispiel" },
  mandant: basisMandant(abschluss),
});

describe("W15-A: LOHN_AUSNAHME_GESETZLICH end-to-end", () => {
  it("lohnSchalterFuer meldet ausnahmeGesetzlich nur bei genau 'true' und nur für Leitung/Planung/Kunde", () => {
    /* Variante C (01.01.2027): vierAugen ist für Leitung/Kunde ohne Umgebungsschalter immer aktiv. */
    expect(lohnSchalterFuer("leitung")).toEqual({ vierAugen: true });
    process.env.CENTRIC_LOHN_AUSNAHME_GESETZLICH = "TRUE";
    expect(lohnSchalterFuer("leitung")).toEqual({ vierAugen: true });
    process.env.CENTRIC_LOHN_AUSNAHME_GESETZLICH = "true";
    expect(lohnSchalterFuer("leitung")).toEqual({ ausnahmeGesetzlich: true, vierAugen: true });
    expect(lohnSchalterFuer("planer")).toEqual({ ausnahmeGesetzlich: true });
    expect(lohnSchalterFuer("kunde")).toEqual({ ausnahmeGesetzlich: true, vierAugen: true });
    expect(lohnSchalterFuer("mitarbeiter")).toBeNull();
    expect(lohnSchalterFuer("subplaner")).toBeNull();
  });

  it("lohnSchalterSetzen übernimmt ausnahmeGesetzlich fail-closed", () => {
    expect(lohnSchalter("ausnahmeGesetzlich")).toBe(false);
    lohnSchalterSetzen({ ausnahmeGesetzlich: "true" });
    expect(lohnSchalter("ausnahmeGesetzlich")).toBe(false);
    lohnSchalterSetzen({ ausnahmeGesetzlich: true });
    expect(lohnSchalter("ausnahmeGesetzlich")).toBe(true);
  });

  it("AusnahmeGesetzlichAbschluss respektiert Schalter, Rolle, Korrekturanlass und Berechtigtenliste", () => {
    const gesetzlich = {
      "2026-10": {
        abgeschlossen: false,
        revision: 2,
        korrektur: { offen: true, anlass: "gesetzlich", am: "2026-11-05T08:00:00.000Z", freigabeBerechtigte: ["p1"] },
      },
    };
    const andere = {
      "2026-10": {
        abgeschlossen: false,
        revision: 2,
        korrektur: { offen: true, anlass: "fehler", am: "2026-11-05T08:00:00.000Z", freigabeBerechtigte: ["p1"] },
      },
    };
    const zwei = {
      "2026-10": {
        abgeschlossen: false,
        revision: 2,
        korrektur: { offen: true, anlass: "gesetzlich", am: "2026-11-05T08:00:00.000Z", freigabeBerechtigte: ["p1", "p2"] },
      },
    };
    const akt = { monatAbschliessen: async () => true, monatKorrektur: async () => ({ ok: true }) };

    expect(renderToStaticMarkup(h(AusnahmeGesetzlichAbschluss, { sitz: sitzVon("leitung", gesetzlich), ym: "2026-10", akt }))).toBe("");

    lohnSchalterSetzen({ ausnahmeGesetzlich: true });
    expect(renderToStaticMarkup(h(AusnahmeGesetzlichAbschluss, { sitz: sitzVon("mitarbeiter", gesetzlich), ym: "2026-10", akt }))).toBe("");
    expect(renderToStaticMarkup(h(AusnahmeGesetzlichAbschluss, { sitz: sitzVon("leitung", andere), ym: "2026-10", akt }))).toBe("");
    expect(renderToStaticMarkup(h(AusnahmeGesetzlichAbschluss, { sitz: sitzVon("leitung", gesetzlich), ym: "2026-10", akt: {} }))).toBe("");

    const okHtml = renderToStaticMarkup(h(MonatsKorrektur, { sitz: sitzVon("leitung", gesetzlich), ym: "2026-10", akt }));
    expect(okHtml).toContain("data-vermerk=\"ausnahme-gesetzlich\"");
    expect(okHtml).toContain("Ohne zweite Freigabe abschließen");

    const zweiHtml = renderToStaticMarkup(h(AusnahmeGesetzlichAbschluss, { sitz: sitzVon("leitung", zwei), ym: "2026-10", akt }));
    expect(zweiHtml).toContain("nicht genau eine freigabeberechtigte Person");
    expect(zweiHtml).not.toContain("Ohne zweite Freigabe abschließen");
    expect(OHNE_ZWEITE_FREIGABE_GRUND.min).toBe(20);
  });

  it("aktionenPlan.monatAbschliessen reicht ohneZweiteFreigabe auch nach ABSCHLUSS_PRUEFFAELLE weiter", async () => {
    const aufrufe = [];
    vi.stubGlobal("window", { confirm: () => true });
    vi.stubGlobal("fetch", vi.fn(async (url, init) => {
      const body = init && init.body ? JSON.parse(init.body) : null;
      aufrufe.push({ url, body });
      if (aufrufe.length === 1) {
        return new Response(JSON.stringify({ fehler: "Offene Prüffälle", code: "ABSCHLUSS_PRUEFFAELLE" }), { status: 409 });
      }
      return new Response(JSON.stringify({ eintrag: { abgeschlossen: true, revision: 2 } }), { status: 200 });
    }));
    const meldungen = [];
    const akt = aktionenPlan({
      sitz: sitzVon("leitung"),
      melde: (t) => meldungen.push(t),
      serverstandNachladen: async () => {},
    });
    const grund = "Gesetzliche Berichtigung laut Bescheid vom 01.11.2026";
    const erg = await akt.monatAbschliessen("2026-10", { ohneZweiteFreigabe: { grund } });
    expect(erg).toBe(true);
    expect(aufrufe).toHaveLength(2);
    expect(aufrufe[0].url).toBe("/api/monatsabschluss");
    expect(aufrufe[0].body).toMatchObject({
      aktion: "abschliessen",
      monat: "2026-10",
      ohneZweiteFreigabe: true,
      ohneZweiteFreigabeGrund: grund,
    });
    expect(aufrufe[1].body).toMatchObject({
      aktion: "abschliessen",
      monat: "2026-10",
      trotzPrueffaellen: true,
      ohneZweiteFreigabe: true,
      ohneZweiteFreigabeGrund: grund,
    });
    expect(meldungen[0]).toContain("ohne zweite Freigabe");
  });
});

describe("W15-A: MonatsKlaerung-Direktzugriff in Lohnausgabe", () => {
  const abschlussOffen = {
    "2026-10": {
      abgeschlossen: true,
      klaerung: { status: "offen", anlaesse: [{ code: "EXPORT_ABWEICHEND" }] },
    },
  };
  const akt = {
    exportLohnBlatt: () => {},
    exportDATEV: () => {},
    monatKorrektur: async () => ({ ok: true }),
  };

  it("ohne Schalter oder ohne org.edit erscheint nichts", () => {
    expect(renderToStaticMarkup(h(MonatsKlaerungZugang, { sitz: sitzVon("leitung", abschlussOffen), ym: "2026-10", akt }))).toBe("");
    lohnSchalterSetzen({ klaerung: true });
    expect(renderToStaticMarkup(h(MonatsKlaerungZugang, { sitz: sitzVon("mitarbeiter", abschlussOffen), ym: "2026-10", akt }))).toBe("");
    expect(renderToStaticMarkup(h(MonatsKlaerungZugang, { sitz: sitzVon("planer", abschlussOffen), ym: "2026-10", akt }))).toBe("");
  });

  it("in Lohnausgabe sichtbar bei aktivem Schalter, mit Anlass-Text und zugänglichen Knöpfen", () => {
    lohnSchalterSetzen({ klaerung: true });
    const html = renderToStaticMarkup(h(Lohnausgabe, {
      sitz: sitzVon("leitung", abschlussOffen),
      ym: "2026-10",
      akt,
      onOeffneKlaerung: () => {},
    }));
    expect(html).toContain("data-monatsklaerung-zugang");
    expect(html).toContain("Monatsklärung — Oktober 2026");
    expect(html).toContain("Zeilen weichen vom bestätigten Export ab");
    expect(html).not.toContain("object Object");
    expect(html).toContain("Zu den Stempelbefunden");
    expect(html).toContain("Klärungsvorgang hier öffnen");
    expect(html).toContain('aria-expanded="false"');
  });

  it("zeigt bei offenem Monat einen klaren Hinweis ohne Direktöffnen-Knopf", () => {
    lohnSchalterSetzen({ klaerung: true });
    const text = nurText(h(MonatsKlaerungZugang, { sitz: sitzVon("leitung", {}), ym: "2026-10", akt }));
    expect(text).toContain("Der Monat ist noch offen");
    expect(text).not.toContain("Klärungsvorgang hier öffnen");
  });
});

describe("W15-A: KalenderUmstellung ohne leere Karte", () => {
  it("rendert mit titel nichts, solange kein Umstellungshinweis vorliegt", () => {
    expect(renderToStaticMarkup(h(KalenderUmstellung, { titel: "Kalender-Links" }))).toBe("");
  });
});

describe("W15-A: Branchenmodule (nicht-gepinnte Dateien)", () => {
  it("EigenerEinsatz vergibt eindeutige Schlüssel bei gleichzeitigem Einsatz und Zugehörigkeit", () => {
    const fehler = vi.spyOn(console, "error").mockImplementation(() => {});
    const m = {
      pakete: ["klinik"],
      einstellungen: { branchenmodule: { rotation: { an: true } } },
      einheiten: [{ id: "e2", name: "Station B" }],
      dienstarten: [],
      rotationen: {
        "r1|2026-12-20": { id: "r1", personId: "p1", art: "einsatz", einheitId: "e2", von: "2026-12-20", bis: "2026-12-25" },
        "r2|2026-12-20": { id: "r2", personId: "p1", art: "zugehoerigkeit", einheitId: "e2", von: "2026-12-20", bestaetigt: "2026-12-01", vermerk: "Leitungsbeschluss" },
      },
    };
    const html = renderToStaticMarkup(h(EigenerEinsatz, { m, ich: { id: "p1" }, tage: ["2026-12-20", "2026-12-21"] }));
    expect(html).toContain("Einsatz: Station B");
    expect(html).toContain("Zugehörigkeit: Station B");
    expect(fehler.mock.calls.flat().join(" ")).not.toContain("same key");
  });

  it("WachbuchTagesVoll löst Personen- und Einheitskennungen auch zwischen Zahl und Zeichenkette auf", () => {
    const m = {
      objekte: [{ id: "o1", name: "Werk Tor 1" }],
      einheiten: [{ id: 7, name: "Objekt Nord" }],
      personen: [{ id: 42, vorname: "Mira", nachname: "Test" }],
      wachbuch: {
        w1: { id: "w1", objektId: "o1", datum: "2026-12-18", uhrzeit: "08:00", art: "hinweis", text: "Rundgang erfolgt", vonId: "42", einheitId: "7", erfasst: "2026-12-18T08:01:00.000Z" },
      },
    };
    const text = nurText(h(WachbuchTagesVoll, { m, datum: "2026-12-18", zugriff: "voll" }));
    expect(text).toContain("von Mira Test");
    expect(text).toContain("Einheit: Objekt Nord");
  });

  it("ModulArbeitsplatz nutzt die erste verfügbare Dienstart als Rückfallwert", () => {
    const quelltext = lies("src/module/arbeitsplatz.js");
    expect(quelltext).toContain("const gewaehltDienstId = dienstarten.some");
    const m = {
      pakete: ["pflege"],
      einstellungen: { branchenmodule: { bereichsplan: { an: true } } },
      einheiten: [{ id: "e1", name: "Objekt A" }],
      dienstarten: [{ id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00" }],
      personen: [],
      bereichsPlan: {},
      abweichungen: {},
    };
    const html = renderToStaticMarkup(h(ModulArbeitsplatz, {
      sitz: { rolle: "subplaner", person: { id: "sv1", rolle: "subplaner", einheit: "e1" }, mandant: m },
      akt: {},
    }));
    expect(html).toContain("Spät");
  });
});

describe("W15-A: V4-Sauberkeit neuer Komponenten unter src/komponenten/", () => {
  for (const rel of ["src/komponenten/lohn-ausnahme-gesetzlich.jsx", "src/komponenten/monatsklaerung-zugang.jsx"]) {
    it(`${rel}: 0 Inline-Stile, 0 Farb-/Form-/Übergangsliterale`, () => {
      const q = lies(rel);
      expect(q).not.toMatch(/style\s*=/);
      expect(q).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(q).not.toMatch(/\brgba?\s*\(/i);
      expect(q).not.toMatch(/\b(borderRadius|boxShadow|transition)\b/);
    });
  }
});
