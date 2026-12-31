/* ==========================================================================
   W31-04 — KI-UX FEHLER-, BUDGET- & DOKU-HYGIENE

   Prüft die sechs aktiven Karten auf einheitliches Verhalten bei:
   - HTTP 400 (inkl. Gutachten), 402, 403, 404 (inkl. AusfallVorschlag),
     429 (mit und ohne strukturierten `code`/`grund`), 503, 504
   - AbortError / TimeoutError (inkl. gesehenAusfuehren)
   - GATE_GESCHLOSSEN und KI_KONTINGENT ohne Daten-/Code-Leaks
   - Doku-/Text-Hygiene (AltplanUploadKarte ohne ZDR, gemini-katalog-Kommentar)
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FEHLER_GRUENDE_TEXTE } from "../src/ansichten/intelligence/fehler-meldungen.js";
import { erklaerungHolen, ERKLAERER_TEXTE } from "../src/ansichten/intelligence/Erklaerer.jsx";
import { ausfallAusfuehren, AUSFALL_TEXTE } from "../src/ansichten/intelligence/AusfallVorschlag.jsx";
import { fragenAusfuehren, FRAGEN_TEXTE } from "../src/ansichten/intelligence/FragenAnDaten.jsx";
import { gutachtenHolen, GUTACHTEN_UI } from "../src/ansichten/intelligence/Gutachten.jsx";
import { werkstattAusfuehren, werkstattFehlerText, WERKSTATT_TEXTE } from "../src/ansichten/intelligence/NachrichtenWerkstatt.jsx";
import { gesehenAusfuehren, GESEHEN_TEXTE } from "../src/ansichten/intelligence/Aenderungsuebersicht.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mkErr = (name) => Object.assign(new Error(name), { name });

const KARTEN = [
  {
    name: "Erklaerer (F1/F2)",
    run: (fn) => erklaerungHolen({ art: "befund" }, fn).then((r) => r.meldung),
    texte: {
      aus: ERKLAERER_TEXTE.aus,
      verboten: ERKLAERER_TEXTE.verboten,
      kontingent: ERKLAERER_TEXTE.kontingent,
      zuViele: ERKLAERER_TEXTE.zuViele,
      voruebergehend: ERKLAERER_TEXTE.voruebergehend,
      ungueltig: ERKLAERER_TEXTE.ungueltig,
    },
  },
  {
    name: "AusfallVorschlag (F3)",
    run: (fn) => ausfallAusfuehren({ ausfaelle: [{ personId: "p1", von: "2026-12-01" }] }, fn).then((r) => r.meldung),
    texte: {
      aus: AUSFALL_TEXTE.aus,
      verboten: AUSFALL_TEXTE.verboten,
      kontingent: AUSFALL_TEXTE.kontingent,
      zuViele: AUSFALL_TEXTE.zuViele,
      voruebergehend: AUSFALL_TEXTE.voruebergehend,
      ungueltig: AUSFALL_TEXTE.eingabe,
    },
  },
  {
    name: "FragenAnDaten (F6)",
    run: (fn) => fragenAusfuehren({ frage: "Wer ist frei?" }, fn).then((r) => r.meldung),
    texte: {
      aus: FRAGEN_TEXTE.nichtFreigeschaltet,
      verboten: FRAGEN_TEXTE.nichtBerechtigt,
      kontingent: FRAGEN_TEXTE.kontingent,
      zuViele: FRAGEN_TEXTE.zuViele,
      voruebergehend: FRAGEN_TEXTE.geradeNichtVerfuegbar,
      ungueltig: FRAGEN_TEXTE.eingabe,
    },
  },
  {
    name: "Gutachten (F18)",
    run: (fn) => gutachtenHolen("2026-12", fn).then((r) => r.meldung),
    texte: {
      aus: GUTACHTEN_UI.aus,
      verboten: GUTACHTEN_UI.verboten,
      kontingent: GUTACHTEN_UI.kontingent,
      zuViele: GUTACHTEN_UI.zuViele,
      voruebergehend: GUTACHTEN_UI.voruebergehend,
      ungueltig: GUTACHTEN_UI.ungueltig,
    },
  },
  {
    name: "NachrichtenWerkstatt (F5)",
    run: (fn) => werkstattAusfuehren({ vorlage: "freitext", stichworte: "Hinweis" }, fn).then((r) => r.meldung),
    texte: {
      aus: WERKSTATT_TEXTE.nichtVerfuegbar,
      verboten: WERKSTATT_TEXTE.keineBerechtigung,
      kontingent: WERKSTATT_TEXTE.kontingent,
      zuViele: WERKSTATT_TEXTE.zuViele,
      voruebergehend: WERKSTATT_TEXTE.zeitueberschreitung,
      ungueltig: WERKSTATT_TEXTE.eingabe,
    },
  },
  {
    name: "Aenderungsuebersicht gesehenAusfuehren (F15)",
    run: (fn) => gesehenAusfuehren({ stand: "a".repeat(32) }, { von: "2026-12-01", bis: "2026-12-28" }, fn, vi.fn()),
    texte: {
      aus: GESEHEN_TEXTE.aus,
      verboten: GESEHEN_TEXTE.verboten,
      kontingent: GESEHEN_TEXTE.kontingent,
      zuViele: GESEHEN_TEXTE.zuViele,
      voruebergehend: GESEHEN_TEXTE.voruebergehend,
      ungueltig: GESEHEN_TEXTE.fehler,
    },
  },
];

describe("W31-04: Einheitliches Fehlermapping aller 6 aktiven KI-Karten", () => {
  for (const k of KARTEN) {
    it(`${k.name}: deckt 400, 402, 403, 404, 429-Gründe, GATE_GESCHLOSSEN, 503, 504, AbortError und TimeoutError ab`, async () => {
      expect(await k.run(async () => ({ status: 400 }))).toBe(k.texte.ungueltig);
      expect(await k.run(async () => ({ status: 402 }))).toBe(k.texte.kontingent);
      expect(await k.run(async () => ({ status: 403 }))).toBe(k.texte.verboten);
      expect(await k.run(async () => ({ status: 403, daten: { code: "KI_PAUSIERT" } }))).toBe(k.texte.aus);
      expect(await k.run(async () => ({ status: 404, daten: { code: "KI_AUS" } }))).toBe(k.texte.aus);
      expect(await k.run(async () => ({ status: 404, daten: { code: "KI_FUNKTION" } }))).toBe(k.texte.aus);
      expect(await k.run(async () => ({ status: 404, daten: { code: "KI_NICHT_GEFUNDEN" } }))).toBe(k.texte.aus);
      expect(await k.run(async () => ({ status: 403, daten: { code: "GATE_GESCHLOSSEN" } }))).toBe(FEHLER_GRUENDE_TEXTE.gateGeschlossen);
      expect(await k.run(async () => ({ status: 404, daten: { grund: "GATE_GESCHLOSSEN" } }))).toBe(FEHLER_GRUENDE_TEXTE.gateGeschlossen);
      expect(await k.run(async () => ({ status: 503, daten: { code: "GATE_GESCHLOSSEN" } }))).toBe(FEHLER_GRUENDE_TEXTE.gateGeschlossen);

      expect(await k.run(async () => ({ status: 429 }))).toBe(k.texte.zuViele);
      expect(await k.run(async () => ({ status: 429, daten: { grund: "parallel" } }))).toBe(FEHLER_GRUENDE_TEXTE.parallel);
      expect(await k.run(async () => ({ status: 429, daten: { grund: "kostenfenster" } }))).toBe(FEHLER_GRUENDE_TEXTE.kostenfenster);
      expect(await k.run(async () => ({ status: 429, daten: { grund: "gleiche_anfrage" } }))).toBe(FEHLER_GRUENDE_TEXTE.gleicheAnfrage);
      expect(await k.run(async () => ({ status: 429, daten: { grund: "person_stunde" } }))).toBe(FEHLER_GRUENDE_TEXTE.personenRate);
      expect(await k.run(async () => ({ status: 429, daten: { grund: "person_tag" } }))).toBe(FEHLER_GRUENDE_TEXTE.personenRate);
      expect(await k.run(async () => ({ status: 429, daten: { grund: "klasse_a_stunde" } }))).toBe(FEHLER_GRUENDE_TEXTE.personenRate);
      expect(await k.run(async () => ({ status: 429, daten: { grund: "tageslimit" } }))).toBe(FEHLER_GRUENDE_TEXTE.tageslimit);
      expect(await k.run(async () => ({ status: 429, daten: { code: "KI_KONTINGENT" } }))).toBe(k.texte.kontingent);
      expect(await k.run(async () => ({ status: 429, daten: { grund: "credits" } }))).toBe(k.texte.kontingent);

      const geheim = await k.run(async () => ({ status: 429, daten: { grund: "internes-geheimnis-xyz", code: "SECRET_42" } }));
      expect(geheim).toBe(k.texte.zuViele);
      expect(geheim).not.toMatch(/internes-geheimnis|SECRET_42/);

      expect(await k.run(async () => ({ status: 503 }))).toBe(k.texte.voruebergehend);
      expect(await k.run(async () => ({ status: 504 }))).toBe(k.texte.voruebergehend);
      expect(await k.run(async () => { throw mkErr("AbortError"); })).toBe(k.texte.voruebergehend);
      expect(await k.run(async () => { throw mkErr("TimeoutError"); })).toBe(k.texte.voruebergehend);
    });
  }

  it("429-Gründe sind untereinander unterscheidbar und enthalten keine internen Begriffe", () => {
    const werte = [
      FEHLER_GRUENDE_TEXTE.parallel,
      FEHLER_GRUENDE_TEXTE.kostenfenster,
      FEHLER_GRUENDE_TEXTE.gleicheAnfrage,
      FEHLER_GRUENDE_TEXTE.personenRate,
      FEHLER_GRUENDE_TEXTE.tageslimit,
      FEHLER_GRUENDE_TEXTE.kontingent,
      FEHLER_GRUENDE_TEXTE.gateGeschlossen,
      FEHLER_GRUENDE_TEXTE.zuViele,
    ];
    expect(new Set(werte).size).toBe(werte.length);
    for (const w of Object.values(FEHLER_GRUENDE_TEXTE)) {
      expect(w).not.toMatch(/\bKI\b|Intelligence|künstlich|Sprachmodell|API|Budget|Token|Euro|€|\$|Modell|Anbieter|GATE_GESCHLOSSEN|kostenfenster|\b402\b|\b429\b|\b503\b|\b504\b/i);
    }
    expect(werkstattFehlerText({ status: 429, daten: { grund: "kostenfenster" } })).toBe(FEHLER_GRUENDE_TEXTE.kostenfenster);
  });

  it("gesehenAusfuehren lädt bei 503/504/402/403/404/Timeout nicht neu", async () => {
    const lesen = vi.fn();
    for (const fn of [
      async () => ({ status: 402 }),
      async () => ({ status: 403 }),
      async () => ({ status: 404 }),
      async () => ({ status: 503 }),
      async () => ({ status: 504 }),
      async () => { throw mkErr("AbortError"); },
      async () => { throw mkErr("TimeoutError"); },
      async () => null,
    ]) {
      await gesehenAusfuehren({ stand: "b".repeat(32) }, { von: "2026-12-01", bis: "2026-12-28" }, fn, lesen);
    }
    expect(lesen).not.toHaveBeenCalled();
  });

  it("403/404-Texte sind über alle 6 Karten sprachlich konsistent", () => {
    for (const k of KARTEN) {
      expect(k.texte.verboten, k.name).toContain("steht für deine Rolle oder deinen Tarif derzeit nicht zur Verfügung.");
      expect(k.texte.aus, k.name).toContain("ist derzeit nicht freigeschaltet oder pausiert.");
      expect(k.texte.kontingent, k.name).toBe(FEHLER_GRUENDE_TEXTE.kontingent);
    }
  });
});

describe("W31-04: Doku- & Text-Hygiene", () => {
  it("AltplanUploadKarte TOR_TEXTE['BE-02'] suggeriert kein ZDR", () => {
    const src = readFileSync(path.join(WURZEL, "src/komponenten/AltplanUploadKarte.jsx"), "utf8");
    const m = /"BE-02":\s*"([^"]+)"/.exec(src);
    expect(m).not.toBeNull();
    expect(m[1]).not.toMatch(/\bZDR\b/i);
    expect(m[1]).toContain("Datenhaltung");
    expect(src).toContain("keine Zero-Data-Retention-Zusage");
  });

  it("gemini-katalog.mjs Kommentar unterscheidet TARIFE vs TARIFE_2027", () => {
    const src = readFileSync(path.join(WURZEL, "server/lib/intelligence/transport/gemini-katalog.mjs"), "utf8");
    const kopf = src.slice(0, 1800);
    expect(kopf).toContain("TARIFE");
    expect(kopf).toContain("TARIFE_2027");
    expect(kopf).toContain("budgetMikroEuro: null");
    expect(kopf).toContain("NACHBUCHUNGEN_2027");
  });
});
