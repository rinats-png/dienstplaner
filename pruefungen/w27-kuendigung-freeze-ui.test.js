/* ==========================================================================
   W27-UI — Sichtbarkeit und Bedienung der Wave-26-Backend-Fähigkeiten:
   1. SelbstbuchungKarte (`src/ansichten/lohnfreigabe-freigaben.jsx`):
      - `stand.paketKuendigungen` wird klar neben den gebuchten Paketen angezeigt
        (z. B. „Pflege (gekündigt zum 2027-01, aktiv bis 2026-12)“).
      - Option `{ bereich: "paket", aktion: "buchen", zu }` für ein vorgemerkt
        gekündigtes Paket zeigt Button „Kündigung zurücknehmen“; Wire-Payload
        bleibt exakt `aktion: "buchen"`.
      - Prototyp-Schlüssel (`__proto__`) werden nicht übernommen.
   2. Schema-3-Bereitschafts-`datevHinweise` (`freezeZeilen` / `lohnausgabeText`
      in `src/lib/fachlogik.js`):
      - `bereitschaftKontoOhneGrundlage` und `bereitschaftUngeklaert` werden als
        nicht-blockierende `HINWEIS:`-Zeilen ausgegeben.
      - `lohnWarnung` bleibt unverändert (nicht blockierend).
      - 8-spaltige DATEV-CSV bleibt unverändert.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SelbstbuchungKarte, selbstbuchungAnfrage } from "../src/ansichten/lohnfreigabe-freigaben.jsx";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { istEinfrieren, datevHinweise } from "../server/lib/isteinfrieren.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { buchungsAngebot } from "../server/lib/selbstbuchung.mjs";
import { AKTUELLE_PREISVERSION, preisversion } from "../server/lib/preise.mjs";
import { freezeZeilen, lohnPruefZeilen, lohnWarnung, lohnausgabeText, datevCSV } from "../src/lib/fachlogik.js";
import { branchenbestand } from "./hilfen/branchenbetrieb.mjs";

const ABNAHME = { datum: "2026-12-01", nachweis: "docs/acc45/abnahme-test.md" };
const LISTE = BRANCHENMODULE.map((m) => ({ ...m, status: "vorlaeufig", abnahme: ABNAHME, ausnahmeUi: true }));
const Z5 = Object.fromEntries(["klinik", "pflege", "sicherheit", "industrie"].map((id) => [
  id, { stufe: "buchbar", datum: "2026-12-15", von: "Betreiber", nachweis: "docs/acc45/freigabe-test.md" },
]));
const HEUTE = "2026-12-12";
const PREIS = (id) => preisversion(AKTUELLE_PREISVERSION).pakete[id];
const zust = (id) => ({ paket: id, datum: "2026-11-15", preis: PREIS(id), intervall: "monatlich", von: "Leitung Test" });
const vertrag = (extra = {}) => ({
  id: "m1", status: "aktiv", tarif: "basis", preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [],
  personen: [], standorte: [{ id: "s1" }], einheiten: [{ id: "e1", standortId: "s1" }], pakete: [], ...extra,
});
const kontext = { heute: HEUTE, von: "Lena Leitung", tarifwechsel: true, freigaben: Z5, registry: LISTE };

const STUFEN = [
  { id: "B", name: "Stufe B", art: "bereitschaft", faktor: 0.25, quelle: "Tarif X" },
  { id: "O", name: "ohne Tarifwert", art: "bereitschaft", faktor: null },
];
const DIENST = (extra = {}) => ({ stufe: "B", beginn: "16:00", ende: "08:00", ...extra });
const GRUNDLAGE_KONTO = { art: "betriebsvereinbarung", bezeichnung: "BV Konto", fundstelle: "Nr. 3.1", gueltigVon: "2026-01-01" };

function betrieb({ kontoModus = "aus", kontoGrundlage = GRUNDLAGE_KONTO, bereitschaft = {} } = {}) {
  const m = branchenbestand({
    pakete: ["klinik"],
    branchenmodule: {
      bereitschaftsdienst: {
        an: true,
        parameter: { kontoModus },
        ...(kontoModus !== "aus" && kontoGrundlage ? { grundlagen: { kontoModus: kontoGrundlage } } : {}),
      },
    },
  }).mandanten[0];
  m.dienstarten = [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00" }];
  m.qualifikationen = [];
  m.personen = m.personen.map((p) => ({ qualifikationen: [], personalnummer: p.id, ...p, wochenstunden: 40 }));
  m.bereitschaftStufen = STUFEN;
  m.bereitschaft = bereitschaft;
  return m;
}

describe("W27-UI: SelbstbuchungKarte mit und ohne paketKuendigungen", () => {
  it("ohne paketKuendigungen bleibt die Darstellung unverändert", () => {
    const angebot = buchungsAngebot(vertrag({ pakete: ["pflege"] }), kontext);
    expect(angebot.stand.paketKuendigungen).toBeUndefined();
    const html = renderToStaticMarkup(h(SelbstbuchungKarte, { vorgabe: { ...angebot, historie: [] } }));
    expect(html).toContain("Branchenpakete: pflege.");
    expect(html).not.toContain("Gekündigte Branchenpakete");
    expect(html).not.toContain("gekündigt zum");
    expect(html).not.toContain("Kündigung zurücknehmen");
    expect(html).toContain("Abbestellung prüfen");
    expect(html).toContain("Preis prüfen");
  });

  it("zeigt vorgemerkte Paketkündigungen neben gebuchten Paketen und rendert „Kündigung zurücknehmen“", () => {
    const m = vertrag({
      pakete: ["pflege", "sicherheit"],
      paketZustimmungen: [zust("pflege"), zust("sicherheit")],
      preisgestaltung: {
        paketKuendigungen: {
          pflege: { bis: "2026-12", zum: "2027-01", von: "Lena Leitung", datum: HEUTE },
        },
      },
    });
    const angebot = buchungsAngebot(m, kontext);
    expect(angebot.stand.paketKuendigungen).toEqual({
      pflege: { bis: "2026-12", zum: "2027-01", von: "Lena Leitung", datum: HEUTE },
    });

    const html = renderToStaticMarkup(h(SelbstbuchungKarte, { vorgabe: { ...angebot, historie: [] } }));
    expect(html).toContain("Branchenpakete: pflege, sicherheit.");
    expect(html).toContain("Gekündigte Branchenpakete: Pflege (gekündigt zum 2027-01, aktiv bis 2026-12).");
    expect(html).toContain("Branchenpaket Pflege buchen");
    expect(html).toContain("Kündigung zurücknehmen");
    // Ungekündigtes Paket bleibt normal abbestellbar, neues Paket bleibt normal buchbar
    expect(html).toContain("Abbestellung prüfen");
    expect(html).toContain("Preis prüfen");

    // Wire-Payload für die Rücknahme bleibt exakt aktion: "buchen"
    const rueckOpt = angebot.optionen.find((o) => o.bereich === "paket" && o.zu === "pflege");
    expect(rueckOpt).toMatchObject({ bereich: "paket", zu: "pflege", aktion: "buchen" });
    expect(selbstbuchungAnfrage(rueckOpt, { gesamtpreis: rueckOpt.preisNeu, zugestimmt: true })).toEqual({
      bereich: "paket",
      zu: "pflege",
      aktion: "buchen",
      gesamtpreis: rueckOpt.preisNeu,
      zugestimmt: true,
    });
  });

  it("ignoriert Prototyp-Schlüssel in stand.paketKuendigungen", () => {
    const paketKuendigungen = JSON.parse('{"__proto__":{"bis":"2026-12","zum":"2027-01"}}');
    const html = renderToStaticMarkup(h(SelbstbuchungKarte, {
      vorgabe: {
        hinweis: "Hinweis",
        stand: { monat: "2026-12", tarif: "basis", intelligence: null, pakete: ["pflege"], paketKuendigungen },
        optionen: [{ bereich: "paket", zu: "pflege", aktion: "abbestellen", name: "Branchenpaket Pflege abbestellen", ab: "2027-01", preisAlt: 108, preisNeu: 69 }],
        historie: [],
      },
    }));
    expect(html).not.toContain("Gekündigte Branchenpakete");
    expect(html).not.toContain("__proto__");
  });

  it("hält alle Quellcode-Regeln für lohnfreigabe-freigaben.jsx ein (keine Literale; „monate“ nur optional/gegated im Regelregister R-3)", () => {
    const q = readFileSync(path.resolve("src/ansichten/lohnfreigabe-freigaben.jsx"), "utf8");
    expect(q).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    expect(q).not.toMatch(/borderRadius:\s*\d/);
    expect(q).toMatch(/\{hatFristFeld && \(\s*<Field label="Regelfrist in Monaten \(optional\)"/);
    expect(q).toMatch(/min=\{a\.name === "plandaten" \? 24 : 1\} max=\{600\}/);
    const vorRegelregister = q.slice(0, q.indexOf("const LEER_ANTRAG ="));
    const nachRegelregister = q.slice(q.indexOf("export function Identitaetsklaerung"));
    expect(vorRegelregister).not.toMatch(/monate/i);
    expect(nachRegelregister).not.toMatch(/monate/i);
  });
});

describe("W27-UI: Schema-3-Bereitschafts-datevHinweise in freezeZeilen & lohnausgabeText", () => {
  it("gibt bereitschaftUngeklaert als nicht-blockierenden HINWEIS aus (CSV bleibt 8-spaltig)", () => {
    mitTagesdatum("2026-12-05", () => {
      const mFak = betrieb({
        kontoModus: "faktor",
        bereitschaft: {
          "a1|2026-11-07": DIENST({ inanspruchnahmen: [{ von: "02:00", bis: "04:00" }] }),
          "a1|2026-11-14": { stufe: "O", beginn: "16:00", ende: "20:00" },
        },
      });
      const fz = istEinfrieren(mFak, "2026-11");
      const mAbg = {
        ...mFak,
        monatsabschluss: { "2026-11": { abgeschlossen: true, am: "2026-12-01T10:00:00Z", wer: "l1", stand: "s1", schema: 3 } },
        istEingefroren: fz,
      };

      const h = datevHinweise(mAbg, "2026-11");
      expect(h.bereitschaftUngeklaert).toHaveLength(1);
      expect(h.bereitschaftKontoOhneGrundlage).toBeUndefined();

      const zeilen = freezeZeilen(mAbg, "2026-11");
      expect(zeilen.some((z) => z.startsWith("HINWEIS: Bereitschaft ungeklärt"))).toBe(true);
      expect(zeilen.some((z) => z.includes("(1 Eintrag)"))).toBe(true);
      expect(zeilen.some((z) => z.startsWith("HINWEIS: Bereitschaft im Stundenkonto ohne gültige Grundlage"))).toBe(false);
      // Nicht blockierend: keine ACHTUNG-Zeile für die Bereitschaftshinweise
      expect(zeilen.some((z) => z.startsWith("ACHTUNG: Bereitschaft"))).toBe(false);
      expect(lohnWarnung(mAbg, "2026-11", undefined)).toBeUndefined();

      // Im Blatt zum Gegenlesen enthalten
      expect(lohnPruefZeilen(mAbg, "2026-11").some((z) => z.startsWith("HINWEIS: Bereitschaft ungeklärt"))).toBe(true);
      expect(lohnausgabeText(mAbg, "2026-11")).toContain("HINWEIS: Bereitschaft ungeklärt");

      // DATEV-CSV bleibt unverändert 8-spaltig
      const csv = datevCSV(mAbg, "2026-11").replace(/^\uFEFF/, "");
      for (const z of csv.trimEnd().split("\r\n")) expect(z.split(";")).toHaveLength(8);
    });
  });

  it("gibt bereitschaftKontoOhneGrundlage als nicht-blockierenden HINWEIS mit Tag/Tagen aus", () => {
    mitTagesdatum("2026-12-05", () => {
      const mOhne = betrieb({
        kontoModus: "arbeitszeit",
        kontoGrundlage: null,
        bereitschaft: { "a1|2026-11-07": DIENST() }, // 2 Tage (07.11. + 08.11.)
      });
      const fz = istEinfrieren(mOhne, "2026-11");
      const mAbg = {
        ...mOhne,
        monatsabschluss: { "2026-11": { abgeschlossen: true, am: "2026-12-01T10:00:00Z", wer: "l1", stand: "s1", schema: 3 } },
        istEingefroren: fz,
      };

      const h = datevHinweise(mAbg, "2026-11");
      expect(h.bereitschaftKontoOhneGrundlage).toEqual([expect.objectContaining({ personId: "a1", anzahl: 2 })]);

      const zeilen = freezeZeilen(mAbg, "2026-11");
      expect(zeilen.some((z) => z.startsWith("HINWEIS: Bereitschaft im Stundenkonto ohne gültige Grundlage"))).toBe(true);
      expect(zeilen.some((z) => z.includes("(2 Tage)"))).toBe(true);
      expect(zeilen.some((z) => z.startsWith("ACHTUNG: Bereitschaft"))).toBe(false);
      expect(lohnWarnung(mAbg, "2026-11", undefined)).toBeUndefined();
      expect(lohnausgabeText(mAbg, "2026-11")).toContain("HINWEIS: Bereitschaft im Stundenkonto ohne gültige Grundlage");
    });
  });

  it("sauberer Schema-3-Abschluss ohne Bereitschafts-Auffälligkeiten emittiert keine zusätzlichen Hinweise", () => {
    mitTagesdatum("2026-12-05", () => {
      const mLeer = betrieb({ kontoModus: "aus", bereitschaft: {} });
      const fz = istEinfrieren(mLeer, "2026-11");
      const mAbg = {
        ...mLeer,
        monatsabschluss: { "2026-11": { abgeschlossen: true, am: "2026-12-01T10:00:00Z", wer: "l1", stand: "s1", schema: 3 } },
        istEingefroren: fz,
      };
      const zeilen = freezeZeilen(mAbg, "2026-11");
      expect(zeilen.some((z) => /Bereitschaft/.test(z))).toBe(false);
    });
  });
});
