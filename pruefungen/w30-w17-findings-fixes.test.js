import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { auditDetailsBereinigen } from "../server/lib/zahlungsadapter.mjs";
import { textFuerAblageBereinigen } from "../server/lib/abrechnung/ausnahme-warteschlange.mjs";
import { erzeugeHttpTransport, GEMINI_SYSTEM_ANWEISUNG } from "../server/lib/intelligence/transport/http-transport.mjs";
import { zuordnungErstellen } from "../server/lib/intelligence/monitoring/kunden-zuordnung.mjs";
import { Kapazitaetsvorschau } from "../src/ansichten/kapazitaetsvorschau.jsx";
import { AntraegeGeteilt } from "../src/ansichten/antraegegeteilt.jsx";
import { csvText, csvFeld } from "../src/csvfeld.js";

const h = React.createElement;
const WURZEL = join(import.meta.dirname, "..");
const MONAT = "2026-12";
const TAG = "2026-12-30";
const NOW_MS = Date.parse("2026-12-30T10:00:00.000Z");

describe("W30-W17 · Offene Befunde (P0–P3 & PASS_WITH_NOTES)", () => {
  describe("1. W11-SECRET-REGEX-PARITY (zahlungsadapter & ausnahme-warteschlange)", () => {
    const tokenMuster = () => [
      ["ASIA", "0123456789ABCDEF"].join(""),
      ["gho", "_", "FakeOauthToken0123456789"].join(""),
      ["ghu", "_", "FakeUserToken0123456789ab"].join(""),
      ["ghs", "_", "FakeServerToken0123456789"].join(""),
      ["ghr", "_", "FakeRefreshToken012345678"].join(""),
    ];

    it("maskiert ASIA-, gh[ousr]_- und echte sk--Token (nach Leerzeichen/=) in auditDetailsBereinigen ohne Fehlalarm auf 'task-'", () => {
      const tokens = tokenMuster();
      const skSpace = ["sk-proj", "-", "FakeKey0123456789abcdef"].join("");
      const skEq = ["sk", "-", "0123456789abcdef0123"].join("");
      const sauber = auditDetailsBereinigen({
        hinweis: `Fehler ${tokens.join(" | ")} ${skSpace} key=${skEq} task-0123456789abcdef risk-0123456789abcdef`,
      });
      for (const tok of [...tokens, skSpace, skEq]) {
        expect(sauber.hinweis, tok).not.toContain(tok);
      }
      expect(sauber.hinweis).toContain("[ENTFERNT]");
      expect(sauber.hinweis).toContain("key=[ENTFERNT]");
      expect(sauber.hinweis).toContain("task-0123456789abcdef");
      expect(sauber.hinweis).toContain("risk-0123456789abcdef");
    });

    it("maskiert ASIA-, gh[ousr]_- und echte sk--Token (nach Leerzeichen/=) in textFuerAblageBereinigen ohne Fehlalarm auf 'task-'", () => {
      const tokens = tokenMuster();
      const skSpace = ["sk-proj", "-", "FakeKey0123456789abcdef"].join("");
      const skEq = ["sk", "-", "0123456789abcdef0123"].join("");
      const sauber = textFuerAblageBereinigen(
        `Fehler ${tokens.join(" | ")} ${skSpace} key=${skEq} task-0123456789abcdef`,
        500,
      );
      for (const tok of [...tokens, skSpace, skEq]) {
        expect(sauber, tok).not.toContain(tok);
      }
      expect(sauber).toContain("[ENTFERNT]");
      expect(sauber).toContain("key=[ENTFERNT]");
      expect(sauber).toContain("task-0123456789abcdef");
    });
  });

  describe("2. W29-16H #4 / REV-PR965 (http-transport istF9HilfeEingabe & istF5UebersetzungEingabe)", () => {
    it("wirft keinen TypeError bei paket=null/undefined für F9 und weist nicht-Array paket.fakten für F5 fail-closed ab", async () => {
      const prompts = [];
      const fetchFn = vi.fn(async (_url, init) => {
        prompts.push(JSON.parse(init.body).systemInstruction.parts[0].text);
        return new Response(JSON.stringify({
          candidates: [{ finishReason: "STOP", content: { parts: [{ text: "{\"text\":\"ok\"}" }] } }],
          usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
        }), { status: 200, headers: { "content-type": "application/json" } });
      });
      const transport = erzeugeHttpTransport({
        basisUrl: "https://generativelanguage.googleapis.com/v1beta",
        protokoll: "gemini_generate",
        authHeader: "x-goog-api-key",
        fetchFn,
        netzFreigabe: true,
      });

      const rF9Null = await transport({
        modell: "gemini-3.5-flash-lite",
        maxAusgabeTokens: 200,
        funktion: "F9",
        stufe: 1,
        schemaVersion: "1.0",
        paket: null,
        schluessel: "sk-test-synthetisch-0123456789",
      });
      expect(rF9Null.status).toBe(200);
      expect(prompts[0]).toBe(GEMINI_SYSTEM_ANWEISUNG);

      const rF9Undef = await transport({
        modell: "gemini-3.5-flash-lite",
        maxAusgabeTokens: 200,
        funktion: "F9",
        stufe: 1,
        schemaVersion: "1.0",
        paket: undefined,
        schluessel: "sk-test-synthetisch-0123456789",
      });
      expect(rF9Undef.status).toBe(200);
      expect(prompts[1]).toBe(GEMINI_SYSTEM_ANWEISUNG);

      const rF9Arr = await transport({
        modell: "gemini-3.5-flash-lite",
        maxAusgabeTokens: 200,
        funktion: "F9",
        stufe: 1,
        schemaVersion: "1.0",
        paket: [],
        schluessel: "sk-test-synthetisch-0123456789",
      });
      expect(rF9Arr.status).toBe(200);
      expect(prompts[2]).toBe(GEMINI_SYSTEM_ANWEISUNG);

      await transport({
        modell: "gemini-3.5-flash-lite",
        maxAusgabeTokens: 200,
        funktion: "F5",
        stufe: 1,
        schemaVersion: "1.0",
        paket: {
          fakten: { manipuliert: true },
          fremdtext: [
            { kapselId: "k0", text: "Stichworte: Dienstplan morgen" },
            { kapselId: "k1", text: "Sprache: en" },
          ],
        },
        schluessel: "sk-test-synthetisch-0123456789",
      });
      expect(prompts[3]).toBe(GEMINI_SYSTEM_ANWEISUNG);
    });
  });

  describe("3. W16-KI-WKIM-SWEEP § 4 (kunden-zuordnung kostenUnvollstaendig bei korrupten Kostenfeldern)", () => {
    it("markiert kostenUnvollstaendig=true und Deckungsbeitrag null bei ungültigem kostenIstMikro/kostenReserviertMikro/kostenReserviertBeiUnbekanntMikro", () => {
      const fälle = [
        { id: "m-bad-ist", rollup: { kostenIstMikro: "kaputt", kostenReserviertMikro: 0, creditsVerbraucht: 1, aufrufe: 1 }, err: "kosten_rollup_ungueltig:kostenIstMikro" },
        { id: "m-bad-kmonat", rollup: { kMonat: -5, kostenReserviertMikro: 0, creditsVerbraucht: 1, aufrufe: 1 }, err: "kosten_rollup_ungueltig:kMonat" },
        { id: "m-bad-res", rollup: { kostenIstMikro: 1000, kostenReserviertMikro: -10, creditsVerbraucht: 1, aufrufe: 1 }, err: "kosten_rollup_ungueltig:kostenReserviertMikro" },
        { id: "m-bad-resunk", rollup: { kostenIstMikro: 1000, kostenReserviertMikro: 0, kostenReserviertBeiUnbekanntMikro: "x", creditsVerbraucht: 1, aufrufe: 1 }, err: "kosten_rollup_ungueltig:kostenReserviertBeiUnbekanntMikro" },
      ];
      const zRes = zuordnungErstellen({
        monat: MONAT,
        heuteTagBerlin: TAG,
        jetztMs: NOW_MS,
        mandanten: fälle.map((f) => ({
          id: f.id,
          raum: "w17-test",
          kategorie: "kunde",
          preisversion: "2026-12-24",
          preisgestaltung: { intelligence: { tarif: "max", ab: "2026-12", zustimmung: { von: "Leitung", datum: "2026-12-01" } } },
        })),
        kostenRollup: {
          monat: MONAT,
          betriebe: Object.fromEntries(fälle.map((f) => [f.id, f.rollup])),
        },
      });
      for (const f of fälle) {
        const row = zRes.betriebe.find((b) => b.mandantId === f.id);
        expect(row?.datenQualitaetFehler, f.id).toContain(f.err);
        expect(row?.kostenUnvollstaendig, f.id).toBe(true);
        expect(row?.deckungsbeitragMikro, f.id).toBeNull();
        expect(row?.apiKostenQuoteProzent, f.id).toBeNull();
        expect(row?.kostenpflichtigerAufrufErlaubt, f.id).toBe(false);
      }
      expect(zRes.gesamt.kostenUnvollstaendig).toBe(true);
      expect(zRes.gesamt.deckungsbeitragMikro).toBeNull();
    });
  });

  describe("4. W26-07 #4 (Kapazitaetsvorschau zählt offene Nicht-Abwesenheiten ehrlich aus)", () => {
    const basisMandant = (anfragen) => ({
      id: "m-w17-kap",
      name: "Test",
      einheiten: [{ id: "e1", name: "Bereich A", soll: { F: 1 } }],
      dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, aktiv: true }],
      personen: [{ id: "p1", vorname: "Anna", nachname: "Test", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", eintritt: "2026-01-01", gruppe: 0, qualifikationen: [] }],
      gruppen: [{ id: 0, name: "Gruppe 1", folge: ["F", "F", "X", "X"] }],
      anker: "2026-01-05",
      abweichungen: {},
      abwesenheiten: [],
      anfragen,
      einstellungen: {},
    });

    it("zeigt '3 von 4 offenen Anträgen einbezogen (nur Abwesenheiten)' bei gemischten offenen Anträgen", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-21T10:00:00Z"));
      let html = "";
      try {
        html = renderToStaticMarkup(h(Kapazitaetsvorschau, {
          sitz: {
            mandant: basisMandant([
              { id: "a1", personId: "p1", typ: "abwesenheit", art: "urlaub", von: "2026-12-22", bis: "2026-12-22", status: "offen" },
              { id: "a2", personId: "p1", typ: "abwesenheit", art: "urlaub", von: "2026-12-23", bis: "2026-12-23", status: "offen" },
              { id: "a3", personId: "p1", typ: "abwesenheit", art: "urlaub", von: "2026-12-24", bis: "2026-12-24", status: "offen" },
              { id: "a4", personId: "p1", typ: "tausch", von: "2026-12-25", bis: "2026-12-25", status: "offen" },
            ]),
          },
        }));
      } finally {
        vi.useRealTimers();
      }
      expect(html).toContain("3 von 4 offenen Anträgen einbezogen (nur Abwesenheiten)");
    });

    it("behält '1 offener Antrag einbezogen' bei rein offenen Abwesenheitsanträgen", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-21T10:00:00Z"));
      let html = "";
      try {
        html = renderToStaticMarkup(h(Kapazitaetsvorschau, {
          sitz: {
            mandant: basisMandant([
              { id: "a1", personId: "p1", typ: "abwesenheit", art: "urlaub", von: "2026-12-22", bis: "2026-12-22", status: "offen" },
            ]),
          },
        }));
      } finally {
        vi.useRealTimers();
      }
      expect(html).toContain("1 offener Antrag einbezogen");
    });
  });

  describe("5. W26-07 #8 (AntraegeGeteilt: kein 0%-Strich & keine Tastaturlegende im Leerzustand)", () => {
    it("rendert bei 0% abwesend keinen rechten 2px-Strich und blendet J/K/G/A im Leerzustand aus", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-21T10:00:00Z"));
      let html = "";
      try {
        html = renderToStaticMarkup(h(AntraegeGeteilt, {
          sitz: {
            person: { id: "lt1", rolle: "leitung", bereich: "ALLE", vorname: "Lea", nachname: "Leitung", status: "aktiv" },
            mandant: {
              id: "m-w17-ant",
              name: "Test",
              einheiten: [{ id: "e1", name: "Bereich A", soll: { F: 1 } }],
              dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, aktiv: true }],
              personen: [{ id: "lt1", vorname: "Lea", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", status: "aktiv", eintritt: "2026-01-01", gruppe: 0, qualifikationen: [] }],
              gruppen: [{ id: 0, name: "Gruppe 1", folge: ["F", "F", "X", "X"] }],
              anker: "2026-01-05",
              abweichungen: {},
              abwesenheiten: [],
              anfragen: [],
              einstellungen: {},
            },
          },
          akt: {},
        }));
      } finally {
        vi.useRealTimers();
      }
      expect(html).toContain("0 % abwesend");
      expect(html).not.toMatch(/width:0%[^"]*border-right:2px solid/);
      expect(html).not.toContain("<kbd class=\"taste\">J</kbd>");
    });

    it("behält den 2px-Marker bei 'unter 1 %' (w.abwesend > 0, w.quote === 0)", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-21T10:00:00Z"));
      const personen = Array.from({ length: 201 }, (_, i) => ({
        id: `p${i}`,
        vorname: "V",
        nachname: `N${i}`,
        rolle: i === 0 ? "leitung" : "mitarbeiter",
        bereich: i === 0 ? "ALLE" : "e1",
        status: "aktiv",
        eintritt: "2026-01-01",
        gruppe: 0,
        qualifikationen: [],
      }));
      let html = "";
      try {
        html = renderToStaticMarkup(h(AntraegeGeteilt, {
          sitz: {
            person: personen[0],
            mandant: {
              id: "m-w17-ant-u1",
              name: "Test",
              einheiten: [{ id: "e1", name: "Bereich A", soll: { F: 1 } }],
              dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, aktiv: true }],
              personen,
              gruppen: [{ id: 0, name: "Gruppe 1", folge: ["F", "F", "X", "X"] }],
              anker: "2026-01-05",
              abweichungen: {},
              abwesenheiten: [{ id: "ab1", personId: "p1", art: "urlaub", von: "2026-12-22", bis: "2026-12-22" }],
              anfragen: [],
              einstellungen: {},
            },
          },
          akt: {},
        }));
      } finally {
        vi.useRealTimers();
      }
      expect(html).toContain("unter 1 % abwesend");
      expect(html).toMatch(/width:0%[^"]*border-right:2px solid/);
    });
  });

  describe("6. W27-03 § 5 #2 (Legacy datevCSV in src/pruefung.jsx nutzt csvText/csvFeld & 8 Spalten)", () => {
    it("escapet Formel-Injection über csvText, führt Zahlen über csvFeld (unquoted Dezimal-/Negativstunde) und nutzt 8 Spalten", () => {
      const quelle = readFileSync(join(WURZEL, "src/pruefung.jsx"), "utf8");
      expect(quelle).toMatch(/import\s+\{\s*csvText,\s*csvFeld\s*\}\s+from\s+"\.\/csvfeld\.js"/);
      const start = quelle.indexOf("function datevCSV(");
      expect(start).toBeGreaterThan(-1);
      const end = quelle.indexOf("\n}", start);
      const fnQuelle = quelle.slice(start, end + 2);
      const n2 = (x) => Number(x).toFixed(2).replace(".", ",");
      const saetze = [
        { personalnummer: "001", nachname: "=CMD|' /C calc'!A0", vorname: "@SUM(A1:A2)", lohnart: "1400", bezeichnung: "Zuschlag Nacht; steuerfrei", stunden: 12.5, monat: "2026-12" },
        { personalnummer: "002", nachname: "Beispiel", vorname: "Alex", lohnart: "1200", bezeichnung: "Mehrarbeit", stunden: -2.5, monat: "2026-12" },
      ];
      const datevCSVFn = new Function("datevSaetze", "csvText", "csvFeld", "n2", `${fnQuelle}\nreturn datevCSV;`)(
        () => saetze,
        csvText,
        csvFeld,
        n2,
      );
      const csv = datevCSVFn({}, "2026-12");
      expect(csv.startsWith("\uFEFF")).toBe(true);
      const zeilen = csv.slice(1).split("\r\n");
      expect(zeilen).toHaveLength(3);
      expect(zeilen[0]).toBe("Personalnummer;Nachname;Vorname;Lohnart;Bezeichnung;Stunden;Monat;Jahr");
      expect(zeilen[1]).toBe(`001;'=CMD|' /C calc'!A0;'@SUM(A1:A2);1400;"Zuschlag Nacht; steuerfrei";12,50;12;2026`);
      expect(zeilen[2]).toBe("002;Beispiel;Alex;1200;Mehrarbeit;-2,50;12;2026");
    });
  });
});
