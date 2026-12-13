/* IMP-7 Oberfläche: Ablauf und Anzeige gegen den echten Analysekern; die Modelltabelle der erkannten Muster wird
   vom Schichtmodell-Import gelesen. Feste Uhr über `heute`. */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { planhistorieAnalysieren } from "../server/lib/import/planmuster.mjs";
import { parseDatei } from "../server/lib/import/parser.mjs";
import { modelleLesen } from "../server/lib/import/schichtmodelle.mjs";
import { erzeugePlanhistorieAblauf, modelltabelle } from "../src/lib/import-planhistorie-ablauf.js";
import { ImportPlanhistorieAnsicht } from "../src/ansichten/import-schicht.jsx";
import { auswertungSchalterSetzen, auswertungAn } from "../src/lib/auswertung-schalter.js";

const HEUTE = "2026-03-02";
const MANDANT = { dienstarten: [{ id: "f", kurz: "F", start: "06:00", ende: "14:00" }], personen: [{ id: "p1", personalnummer: "PN-1", vorname: "Test", nachname: "Eins" }] };
const tag = (i) => new Date(Date.UTC(2026, 0, 5 + i)).toISOString().slice(0, 10);
const ZEILEN = [["Personalnummer", "Datum", "Dienst"], ...Array.from({ length: 28 }, (_, i) => ["PN-1", tag(i), i % 7 < 5 ? "F" : "-"])];

function attrappe() {
  const aufrufe = [];
  const rechne = (mehr) => planhistorieAnalysieren({ zeilen: ZEILEN, mandant: MANDANT, heute: HEUTE, ...mehr });
  return { aufrufe,
    upload: async (d, art) => { aufrufe.push(["upload", art]); return { ok: true, daten: { vorgang: "v1" } }; },
    analyse: async ({ zuordnung }) => { const p = rechne({ zuordnung }); return { ok: true, daten: { blatt: 0, spalten: p.spalten, zuordnung: p.zuordnung, fehlendePflicht: p.fehlendePflicht, ...p.ergebnis } }; },
    zeitraumVorschau: async ({ von, bis }) => { aufrufe.push(["vorschau", von, bis]); return { ok: true, daten: { zeitraum: { von, bis }, ...rechne({ von, bis }).ergebnis } }; },
    verwerfen: async () => { aufrufe.push(["verwerfen"]); return { ok: true, daten: {} }; } };
}

describe("IMP-7 Oberfläche", () => {
  it("lädt als planhistorie, zeigt Muster mit Namen aus dem Bestand und wertet einen gewählten Zeitraum aus", async () => {
    const s = attrappe();
    const a = erzeugePlanhistorieAblauf(s);
    await a.hochladen({ name: "alt.csv" });
    expect(s.aufrufe[0]).toEqual(["upload", "planhistorie"]);
    expect(a.zustand()).toMatchObject({ schritt: "ergebnis", von: tag(0), bis: tag(27) });
    const html = renderToStaticMarkup(h(ImportPlanhistorieAnsicht, { z: a.zustand(), a, personen: MANDANT.personen, onModelle: () => {} }));
    expect(html).toContain("Test Eins");
    expect(html).toContain("Muster als Schichtmodelle prüfen");
    a.zeitraumSetzen(tag(14), tag(7));
    expect(await a.zeitraumAuswerten()).toBe(false);
    a.zeitraumSetzen(tag(0), tag(13));
    expect(await a.zeitraumAuswerten()).toBe(true);
    expect(a.zustand().ergebnis.zaehler.tageAusgewertet).toBe(14);
    a.verwerfen();
    expect(s.aufrufe.at(-1)).toEqual(["verwerfen"]);
  });

  it("die Modelltabelle der Muster liest der Schichtmodell-Import; unbekannte Kürzel bleiben draußen", async () => {
    const { gruppen } = planhistorieAnalysieren({ zeilen: ZEILEN, mandant: MANDANT, heute: HEUTE }).ergebnis;
    const csv = modelltabelle(gruppen);
    const datei = await parseDatei({ buffer: new TextEncoder().encode(csv), name: "erkannte-muster.csv" });
    expect(datei.ok).toBe(true);
    const m = modelleLesen({ zeilen: datei.blaetter[0].zeilen, dienstarten: MANDANT.dienstarten });
    expect(m.ok).toBe(true);
    expect(m.modelle).toHaveLength(1);
    expect(m.modelle[0].tage ?? m.modelle[0].zyklus).toHaveLength(7);
    expect(modelltabelle([{ ...gruppen[0], modellFaehig: false }])).toBe("");
  });

  it("das Angebot folgt allein der Meldung des Servers", () => {
    auswertungSchalterSetzen({ planmusterImport: true });
    expect(auswertungAn("planmusterImport")).toBe(true);
    auswertungSchalterSetzen({});
    expect(auswertungAn("planmusterImport")).toBe(false);
  });
});
