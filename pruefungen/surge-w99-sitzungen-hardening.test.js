/* ==========================================================================
   SURGE-W99 (W71-Fix) — Härtung von server/lib/sitzungen.mjs

   1. Strikte Längen- und Zeichenprüfung für Bearer-Merkmale vor SHA-256 und
      vor jedem Ablagezugriff (analog merkmalBrauchbar, ohne legitime
      Tokenformate abzulehnen).
   2. Strenge `bis`-Prüfung (`streng: true` / endliche Zahl) in `sitzungLesen`:
      Arbeitssitzungen ohne brauchbares Ablaufende gelten fail-closed als
      abgelaufen und werden weggeräumt.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

const JETZT = Date.UTC(2026, 11, 26, 12, 0, 0);
const STUNDE = 60 * 60 * 1000;

const sha256 = (s) => createHash("sha256").update(String(s)).digest("hex");
const anfrage = (kopfWert) => ({
  headers: { get: (n) => (n === "authorization" ? kopfWert : null) },
});
const bearer = (token) => anfrage(`Bearer ${token}`);

let wurzel, S, AS;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-surge-w99-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  S = await import("../server/lib/sitzungen.mjs");
  AS = await import("../server/lib/arbeitssitzung.mjs");
});

afterAll(async () => {
  await rm(wurzel, { recursive: true, force: true });
});

describe("SURGE-W99: Token-Längenobergrenze und Zeichenprüfung vor SHA-256 & Store-Read", () => {
  it("weist überlange Bearer-Tokens (> 200 Zeichen) in merkmalAus ab", () => {
    expect(S.merkmalAus(bearer("a".repeat(200)))).toBe("a".repeat(200));
    expect(S.merkmalAus(bearer("a".repeat(201)))).toBeNull();
    expect(S.merkmalAus(bearer("x".repeat(10_000)))).toBeNull();
    expect(S.merkmalAus(bearer("z".repeat(1_000_000)))).toBeNull();
  });

  it("weist leere, lückenhafte, Steuerzeichen- und Nicht-ASCII-Tokens in merkmalAus ab", () => {
    for (const roh of [
      "",
      " ",
      "   ",
      "abc def",
      "Bearer abc",
      "abc\tdef",
      "abc\ndef",
      "abc\r\ndef",
      "abc\u0000def",
      "abc\u007fdef",
      "abc;def",
      "abc,def",
      "abc\"def",
      "äöü-token-12345",
    ]) {
      expect(S.merkmalAus(bearer(roh)), JSON.stringify(roh)).toBeNull();
    }
    expect(S.merkmalAus(anfrage("Bearer "))).toBeNull();
    expect(S.merkmalAus(anfrage("Bearer"))).toBeNull();
    expect(S.merkmalAus(anfrage(null))).toBeNull();
    expect(S.merkmalAus({ headers: { get: () => 42 } })).toBeNull();
    expect(S.merkmalAus({ headers: { get: () => ["Bearer abc"] } })).toBeNull();
  });

  it("lässt legitime Tokenformate aus Produktion und bestehenden Prüfungen unverändert zu", async () => {
    const echt = await S.sitzungAnlegen({ bestand: "w99-legit", rolle: "planer" }, undefined, { jetzt: () => JETZT });
    for (const gueltig of [
      echt.token,
      "abc",
      "x",
      "t-gut",
      "sk-gut",
      "merkmal-nur-zum-pruefen",
      "A1_b2-C3.d4~E5+f6/G7=",
      "f".repeat(64),
      "m".repeat(200),
    ]) {
      expect(S.merkmalAus(bearer(gueltig)), gueltig.slice(0, 24)).toBe(gueltig);
    }
    const gelesen = await S.sitzungLesen(bearer(echt.token), { jetzt: () => JETZT });
    expect(gelesen && gelesen.bestand).toBe("w99-legit");
  });

  it("führt für überlange oder unzulässige Tokens weder SHA-256-Lookup noch Store-Zugriffe aus", async () => {
    const speicher = S.sitzungsSpeicher();
    const ueberlang = "u".repeat(201);
    const riesig = "r".repeat(250_000);
    const mitLeerzeichen = "gueltig wirkendes token mit leerzeichen";

    /* Selbst wenn unter der SHA-256-Prüfsumme ein Datensatz läge, darf kein Pfad ihn je erreichen oder löschen. */
    for (const tok of [ueberlang, riesig, mitLeerzeichen]) {
      const h = sha256(tok);
      await speicher.setJSON(`t:${h}`, {
        bestand: "w99-verboten", mandantId: "m1", rolle: "leitung",
        seit: JETZT, zuletzt: JETZT, bis: JETZT + STUNDE,
      });
      await speicher.setJSON(`sk:${h}`, {
        bestand: "w99-verboten", mandantId: "m1", rolle: "leitung",
        nurSicherung: true, bis: JETZT + STUNDE,
      });
    }

    for (const tok of [ueberlang, riesig, mitLeerzeichen]) {
      const koepfe = { authorization: `Bearer ${tok}` };
      expect(await S.sitzungBekannt(koepfe)).toBe(false);
      expect(await S.sitzungsRaum(koepfe, JETZT)).toBeNull();
      expect(await S.sitzungLesen(bearer(tok), { jetzt: () => JETZT })).toBeNull();
      expect(await S.sitzungBeenden(tok)).toBe(false);
      expect(await S.sicherungsschluesselEntfernen(tok)).toBe(false);

      const h = sha256(tok);
      expect(await speicher.get(`t:${h}`, { type: "json" })).toBeTruthy();
      expect(await speicher.get(`sk:${h}`, { type: "json" })).toBeTruthy();
    }

    /* Gegenprobe mit absichtlich unlesbarer Ablage: Bei unzulässigem Token darf kein Store-Read angestoßen werden
       (sitzungsRaum und sitzungLesen würden bei jedem echten Ablagezugriff werfen). */
    const kaputtWurzel = await mkdtemp(path.join(tmpdir(), "centric-surge-w99-kaputt-"));
    const vorher = process.env.CENTRIC_DATEN;
    try {
      await writeFile(path.join(kaputtWurzel, "centric-sitzungen"), "blockiert");
      process.env.CENTRIC_DATEN = kaputtWurzel;
      for (const tok of ["", "a".repeat(201), "r".repeat(100_000), "mit leerzeichen", "mit\u0000nul"]) {
        const koepfe = { authorization: `Bearer ${tok}` };
        expect(await S.sitzungBekannt(koepfe)).toBe(false);
        expect(await S.sitzungsRaum(koepfe, JETZT)).toBeNull();
        expect(await S.sitzungLesen(bearer(tok), { jetzt: () => JETZT })).toBeNull();
        expect(await S.sitzungBeenden(tok)).toBe(false);
        expect(await S.sicherungsschluesselEntfernen(tok)).toBe(false);
        const arb = await AS.arbeitssitzungLesen(bearer(tok), { sicherungsschluessel: true });
        expect(arb).toEqual({ sitzung: null, abgewiesen: false, grund: null, mitMerkmal: false });
      }
    } finally {
      process.env.CENTRIC_DATEN = vorher;
      await rm(kaputtWurzel, { recursive: true, force: true });
    }
  });
});

describe("SURGE-W99: Strenge bis-Prüfung in sitzungLesen (fail-closed)", () => {
  it("weist Arbeitssitzungen (t:) mit fehlendem oder ungültigem bis ab und räumt sie samt ta: weg", async () => {
    const speicher = S.sitzungsSpeicher();
    const faelle = [
      ["fehlt", (s) => { delete s.bis; }],
      ["null", (s) => { s.bis = null; }],
      ["NaN", (s) => { s.bis = NaN; }],
      ["Infinity", (s) => { s.bis = Infinity; }],
      ["String-ISO", (s) => { s.bis = "2099-01-01T00:00:00.000Z"; }],
      ["String-Zahl", (s) => { s.bis = String(JETZT + STUNDE); }],
      ["Leerstring", (s) => { s.bis = ""; }],
      ["Boolean-true", (s) => { s.bis = true; }],
      ["Boolean-false", (s) => { s.bis = false; }],
      ["Array-Zahl", (s) => { s.bis = [JETZT + STUNDE]; }],
      ["Objekt", (s) => { s.bis = { ende: JETZT + STUNDE }; }],
    ];

    for (const [label, manipuliere] of faelle) {
      const tok = `w99-bis-ungueltig-${label}`;
      const id = sha256(tok);
      const satz = {
        bestand: "w99-raum", mandantId: "m1", rolle: "planer",
        seit: JETZT - 60_000, zuletzt: JETZT - 10_000, bis: JETZT + STUNDE,
      };
      manipuliere(satz);
      await speicher.setJSON(`t:${id}`, satz);
      await speicher.setJSON(`ta:${id}`, { zuletzt: JETZT - 5_000 });

      expect(await S.sitzungLesen(bearer(tok), { jetzt: () => JETZT }), `Code-Sitzung ${label}`).toBeNull();
      expect(await speicher.get(`t:${id}`, { type: "json" }), `t: gelöscht (${label})`).toBeNull();
      expect(await speicher.get(`ta:${id}`, { type: "json" }), `ta: gelöscht (${label})`).toBeNull();

      /* Ebenso für gebundene Sitzungen (mit herkunft) und auch bei Uhrstand 0 (Regression gegen Number(null) === 0). */
      const tokGebunden = `w99-bis-gebunden-${label}`;
      const idGebunden = sha256(tokGebunden);
      const satzGebunden = {
        bestand: "w99-raum", mandantId: "m1", rolle: "leitung", person: "p1",
        herkunft: { art: "account", accountId: "acc1", epoche: 1, generation: 1, sitzung: "a".repeat(64) },
        seit: 0, zuletzt: 0, bis: JETZT + STUNDE,
      };
      manipuliere(satzGebunden);
      await speicher.setJSON(`t:${idGebunden}`, satzGebunden);
      expect(await S.sitzungLesen(bearer(tokGebunden), { jetzt: () => 0 }), `gebunden ${label}`).toBeNull();
      expect(await speicher.get(`t:${idGebunden}`, { type: "json" }), `gebunden t: gelöscht (${label})`).toBeNull();
    }
  });

  it("weist Nicht-Objekt-Datensätze unter t: fail-closed ab und räumt sie weg", async () => {
    const speicher = S.sitzungsSpeicher();
    for (const [nr, fremd] of [[1, ["kein", "objekt"]], [2, "zeichenkette"], [3, 12345]]) {
      const tok = `w99-kein-objekt-${nr}`;
      const id = sha256(tok);
      await speicher.setJSON(`t:${id}`, fremd);
      expect(await S.sitzungLesen(bearer(tok), { jetzt: () => JETZT })).toBeNull();
      expect(await speicher.get(`t:${id}`, { type: "json" })).toBeNull();
    }
  });

  it("akzeptiert gültiges endliches bis einschließlich Grenzzeitpunkt und verwirft bis < jetzt", async () => {
    const speicher = S.sitzungsSpeicher();
    const tokGenau = "w99-bis-grenze-genau";
    await speicher.setJSON(`t:${sha256(tokGenau)}`, {
      bestand: "w99-raum", rolle: "planer", seit: JETZT - 1000, zuletzt: JETZT - 1000, bis: JETZT,
    });
    const ok = await S.sitzungLesen(bearer(tokGenau), { jetzt: () => JETZT });
    expect(ok && ok.bestand).toBe("w99-raum");
    expect(await S.sitzungLesen(bearer(tokGenau), { jetzt: () => JETZT + 1 })).toBeNull();
    expect(await speicher.get(`t:${sha256(tokGenau)}`, { type: "json" })).toBeNull();
  });
});
