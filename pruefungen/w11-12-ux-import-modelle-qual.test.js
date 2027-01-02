/* ==========================================================================
   W11-12 — UX-Audit Import, Schichtmodelle & Qualifikationen (gezielte Regressionen)
   Aufruf: npx vitest run pruefungen/w11-12-ux-import-modelle-qual.test.js --maxWorkers=1
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { dublettenText } from "../src/lib/import-ablauf.js";
import { erzeugeSchichtAblauf, konfliktText } from "../src/lib/import-schicht-ablauf.js";
import { erzeugePlanhistorieAblauf } from "../src/lib/import-planhistorie-ablauf.js";
import { folgeLesen } from "../src/lib/schichtmodelle-pflege.js";
import { letzteNachweisErinnerung, ERINNERUNG_SPERRE_TAGE } from "../src/lib/nachweiserinnerung.js";
import { ImportDateiAnsicht } from "../src/ansichten/import-datei.jsx";
import { ImportSchichtAnsicht } from "../src/ansichten/import-schicht.jsx";
import { Nachweise } from "../src/ansichten/nachweise.jsx";
import { Kompetenzen } from "../src/ansichten/kompetenzen.jsx";
import { Qualifikationsmatrix } from "../src/ansichten/qualifikationsmatrix.jsx";
import { demobestand } from "../src/lib/fachlogik.js";
import { erzeugeAblauf } from "../src/lib/import-ablauf.js";
import { erzeugeAttrappe } from "./hilfen/import-schnittstelle-attrappe.mjs";

afterEach(() => { vi.useRealTimers(); });

describe("W11-12 Import-UX", () => {
  it("dublettenText erklärt alle Dublettenarten des Servers auf Deutsch", () => {
    expect(dublettenText({ dublette: { art: "personalnummer-mehrdeutig" } })).toMatch(/mehrfach vergeben/);
    expect(dublettenText({ dublette: { art: "personalnummer-aehnlich" } })).toMatch(/ähnelt einer vorhandenen/);
    expect(dublettenText({ dublette: { art: "personalnummer-ocr" } })).toMatch(/O\/0 oder I\/1/);
    expect(dublettenText({ dublette: { art: "name-mehrdeutig" } })).toMatch(/^Vorschlag:.*nichts zusammengeführt/);
  });

  it("konfliktText übersetzt geschuetzt-tausch und geschuetzt-abwesenheit", () => {
    expect(konfliktText({ art: "geschuetzt-tausch" })).toBe("berührt einen genehmigten Schichttausch");
    expect(konfliktText({ art: "geschuetzt-abwesenheit" })).toBe("berührt eine aktive oder genehmigte Abwesenheit");
  });

  it("ImportSchicht: fehlgeschlagene Analyse verwirft den frischen Vorgang und lässt vorgang null (auch bei verwerfen-Fehler)", async () => {
    const verworfen = [];
    const s = {
      upload: async () => ({ ok: true, daten: { vorgang: "v-neu" } }),
      analyse: async () => ({ ok: false, status: 422, code: "ANALYSE_FEHLER", fehler: "Datei unlesbar." }),
      verwerfen: async (arg) => { verworfen.push(arg); throw new Error("Netz weg"); },
    };
    const a = erzeugeSchichtAblauf(s, { heute: () => "2026-12-01" });
    await a.hochladen({ name: "kaputt.xlsx" });
    await Promise.resolve();
    expect(a.zustand()).toMatchObject({ schritt: "wahl", vorgang: null, fehler: "Datei unlesbar." });
    expect(verworfen).toEqual([{ vorgang: "v-neu" }]);
  });

  it("ImportPlanhistorie: abgelaufener Vorgang (NICHT_GEFUNDEN) setzt zurück auf Dateiwahl", async () => {
    const s = {
      upload: async () => ({ ok: true, daten: { vorgang: "v-alt" } }),
      analyse: async () => ({ ok: true, daten: { blatt: 0, spalten: [{ index: 0, kopf: "Nr" }], zuordnung: {}, fehlendePflicht: ["datum"] } }),
      zeitraumVorschau: async () => ({ ok: false, status: 404, code: "NICHT_GEFUNDEN", fehler: "abgelaufen" }),
      verwerfen: async () => ({ ok: true }),
    };
    const a = erzeugePlanhistorieAblauf(s);
    await a.hochladen({ name: "plan.csv" });
    expect(a.zustand().schritt).toBe("ergebnis");
    a.zeitraumSetzen("2026-01-01", "2026-01-31");
    await a.zeitraumAuswerten();
    expect(a.zustand().schritt).toBe("wahl");
    expect(a.zustand().vorgang).toBeNull();
    expect(a.zustand().fehler).toMatch(/abgelaufen/);
  });

  it("ImportDateiAnsicht: „Andere Datei wählen“, Ladehinweis und fail-closed Anlegen-Haken", async () => {
    const s = erzeugeAttrappe();
    const a = erzeugeAblauf(s);
    await a.hochladen({ name: "personal.csv" });
    const htmlDefault = renderToStaticMarkup(h(ImportDateiAnsicht, { z: { ...a.zustand(), laeuft: true }, a, onClose() {} }));
    expect(htmlDefault).toContain("Andere Datei wählen");
    expect(htmlDefault).toContain("Wird geprüft …");
    expect(htmlDefault).not.toContain('type="checkbox" checked=""');
    expect(htmlDefault).toContain("legt nur die Leitung an");
    const htmlLeitung = renderToStaticMarkup(h(ImportDateiAnsicht, { z: a.zustand(), a, onClose() {}, darfAnlegen: true }));
    expect(htmlLeitung).toContain("Fehlende Einheiten, Standorte und Qualifikationen mit anlegen (nur Leitung)");
    expect(htmlLeitung).not.toContain("legt nur die Leitung an");
  });

  it("ImportSchichtAnsicht: Zeitraum zeigt „Andere Datei wählen“, sperrt bei fehlenden Pflichtspalten, kürzt >20 Zeilen ehrlich und nutzt deutsches Datum", () => {
    const noop = () => {};
    const a = { verwerfen: noop, zeitraumSetzen: noop, pruefen: noop };
    const zZeitraum = {
      schritt: "zeitraum", laeuft: false, fehler: null, von: "2027-06-01", bis: "2027-06-28",
      analyse: {
        zyklenGesamt: 1,
        zyklen: [{ nr: 1, laenge: 1, dienste: 1, pruefbar: false }],
        zuordnungen: { gesamt: 1, uebernehmbar: 1, personen: 1 },
        fehlendePflicht: ["Dienst"],
        unbekannteBezeichnungen: [{ zeilen: Array.from({ length: 23 }, (_, i) => i + 2) }],
      },
    };
    const htmlZ = renderToStaticMarkup(h(ImportSchichtAnsicht, { z: zZeitraum, a, onClose: noop }));
    expect(htmlZ).toContain("Andere Datei wählen");
    expect(htmlZ).toContain("1 Modell");
    expect(htmlZ).toContain("1 Tag, 1 Dienst");
    expect(htmlZ).toContain("1 Zeile, davon 1 ohne Fehler und Konflikt, 1 Person");
    expect(htmlZ).toContain("und 3 weitere");
    expect(htmlZ).toMatch(/disabled=""[^>]*>Prüfen und Vorschau erstellen</);

    const htmlV = renderToStaticMarkup(h(ImportSchichtAnsicht, {
      z: { schritt: "vorschau", laeuft: false, fehler: null, bestaetigt: false, vorschau: { bereit: false, zaehler: {}, vorschau: { zeitraum: { von: "2027-06-01", bis: "2027-06-28" }, pruefung: { modelle: [{ nr: 1, laenge: 1, befunde: [], befundeGesamt: 0, konflikte: [], erlaubt: ["ueberspringen"], wahl: "ueberspringen" }], zuordnungen: [] } } } },
      a, onClose: noop,
    }));
    expect(htmlV).toContain("01.06.2027 bis 28.06.2027");
    expect(htmlV).toContain("(1 Tag)");

    const htmlF = renderToStaticMarkup(h(ImportSchichtAnsicht, {
      z: { schritt: "fertig", ergebnis: { modelleNeu: 1, zuordnungenNeu: 1, personen: 1, zuordnungenKlaeren: 1, zuordnungenUebersprungen: 0, planFristNichtUebernommen: 1 } },
      a, onClose: noop,
    }));
    expect(htmlF).toContain("1 Schichtmodell neu, 1 Zuordnung für 1 Person; 1 Zeile noch zu klären, 0 übersprungen. 1 Eintrag vor dem Beginn der Aufbewahrungsfrist wurde wegen der Plandatenfrist nicht übernommen.");
  });
});

describe("W11-12 Schichtmodelle-UX", () => {
  it("folgeLesen akzeptiert eindeutige Kürzel zusätzlich zu IDs, löst mehrdeutige Kürzel nicht still auf", () => {
    const dienstarten = [
      null,
      { id: "F9", kurz: "F" },
      { id: "da-123", kurz: "TD" },
      { id: "da-a", kurz: "DOP" },
      { id: "da-b", kurz: "DOP" },
    ];
    expect(folgeLesen("F td frei - F9 DOP", dienstarten)).toEqual(["F9", "da-123", "-", "-", "F9", "DOP"]);
  });
});

describe("W11-12 Qualifikationen & Nachweise UX", () => {
  it("Nachweise zeigt letzte Erinnerung und sperrt Erinnern innerhalb der Sperrfrist", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-04T10:00:00Z"));
    const m = demobestand().mandanten.find((x) => x.id === "m-lindenhof");
    const q = m.qualifikationen.find((x) => x.gueltigMonate);
    const ziel = m.personen.find((p) => p.rolle === "mitarbeiter" && !p.austritt);
    const leitung = m.personen.find((p) => p.rolle === "leitung");
    const mMit = {
      ...m,
      personen: m.personen.map((p) => p.id === ziel.id
        ? { ...p, qualifikationen: [...new Set([...(p.qualifikationen || []), q.id])], qualNachweise: [{ qualId: q.id, ablauf: "2026-10-01", datei: null }] }
        : p),
      nachrichten: [{ id: "n1", personId: ziel.id, art: "nachweisLaeuftAb", bezug: `${ziel.id}|${q.id}`, erstellt: "2026-11-02T10:00:00.000Z" }],
    };
    const l = letzteNachweisErinnerung(mMit, ziel.id, q.id);
    expect(l).toMatchObject({ datum: "2026-11-02", gesperrt: true });
    expect(ERINNERUNG_SPERRE_TAGE).toBe(7);
    const html = renderToStaticMarkup(h(Nachweise, { sitz: { rolle: "kunde", mandant: mMit, person: leitung }, akt: new Proxy({}, { get: () => () => {} }) }));
    expect(html).toContain("erinnert 02.11.2026");
    expect(html).toContain("Erinnerung am 02.11.2026 gesendet — nächste nach 7 Tagen");
  });

  it("Kompetenzen nutzt Singular „1 Person“ und aria-pressed am Umschalter", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-04T10:00:00Z"));
    const m = demobestand().mandanten.find((x) => x.id === "m-lindenhof");
    const p1 = m.personen.find((p) => p.rolle === "mitarbeiter");
    const mKomp = {
      ...m,
      kompetenzen: [{ id: "k1", name: "Beatmungsgerät", art: "geraet", pflichtFuer: [], grundlage: "§ 4 MPBetreibV" }],
      personen: m.personen.map((p) => ({
        ...p,
        kompetenzNachweise: p.id === p1.id ? [{ kompetenzId: "k1", ab: "2026-01-01", bis: null }] : [],
      })),
    };
    const leitung = m.personen.find((p) => p.rolle === "leitung");
    const html = renderToStaticMarkup(h(Kompetenzen, {
      sitz: { rolle: "kunde", mandant: mKomp, person: leitung },
      akt: new Proxy({}, { get: () => () => {} }),
      startOffen: "k1",
    }));
    expect(html).toContain("1 Person<");
    expect(html).not.toContain("1 Personen<");
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain("(Klick entfernt sie)");
  });

  it("Qualifikationsmatrix zeigt Leerzustand ohne Qualifikationen", () => {
    const m = { ...demobestand().mandanten[0], qualifikationen: [] };
    const html = renderToStaticMarkup(h(Qualifikationsmatrix, { sitz: { rolle: "kunde", mandant: m, person: m.personen[0] }, akt: {} }));
    expect(html).toContain("Noch keine Qualifikationen hinterlegt");
    expect(html).toContain("Verwaltung → Betrieb");
  });
});
