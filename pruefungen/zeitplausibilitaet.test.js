/* ZEIT-D (P2-38 Rest): reine Plausibilitätsregeln der Gerätezeit (Vertrag 7.2). Feste Zeiten, keine Uhr, nicht verdrahtet. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { plausibilitaet, PLAUS_GRUENDE, PLAUS_SCHWELLEN, PLAUS_TEXT_PERSON, PLAUS_TEXT_OFFLINE, PLAUS_TEXT_LEITUNG } from "../server/lib/zeitplausibilitaet.mjs";
import { UHR_TOLERANZ_MS, OFFLINE_MAX_ALTER_MS, OFFLINE_SOFORT_MS } from "../server/lib/zeiterfassung.mjs";

const T = Date.parse("2026-12-11T10:00:00Z");
const iso = (d) => new Date(T + d).toISOString();
const MIN = 60000;
const pl = (o) => plausibilitaet({ eingegangenAm: iso(0), ...o });

describe("Plausibilität der Gerätezeit (technisch, nie ablehnend)", () => {
  it("passende Zeiten sind unauffällig; Gerätezone spielt keine Rolle (nicht einmal übertragen)", () => {
    expect(pl({ geraetAm: iso(-2 * MIN), gesendetAm: iso(-1000) })).toEqual({ stufe: "unauffaellig", gruende: [], deltaMs: null });
    expect(pl({})).toEqual({ stufe: "unauffaellig", gruende: [], deltaMs: null });
  });
  it("Schwellen entsprechen den bestehenden Konstanten", () => {
    expect(PLAUS_SCHWELLEN).toMatchObject({ versatzMs: UHR_TOLERANZ_MS, zukunftMs: UHR_TOLERANZ_MS, sehrAltMs: OFFLINE_MAX_ALTER_MS, spaetMs: OFFLINE_SOFORT_MS });
  });
  it("VERSATZ und ZUKUNFT genau an der Toleranz: 5 min noch gut, 5 min 1 s auffällig", () => {
    expect(pl({ gesendetAm: iso(-5 * MIN) }).gruende).toEqual([]);
    expect(pl({ gesendetAm: iso(-5 * MIN - 1000) })).toEqual({ stufe: "pruefen", gruende: ["VERSATZ"], deltaMs: 5 * MIN + 1000 });
    expect(pl({ geraetAm: iso(5 * MIN) }).gruende).toEqual([]);
    expect(pl({ geraetAm: iso(5 * MIN + 1000) })).toMatchObject({ gruende: ["ZUKUNFT"], deltaMs: 5 * MIN + 1000 });
  });
  it("SEHR_ALT über 48 Stunden; SPAET offline ab 15 Minuten, außer der Betriebsschalter vertraut", () => {
    expect(pl({ geraetAm: iso(-48 * 60 * MIN) }).gruende).not.toContain("SEHR_ALT");   // kollision-ok: Kurzcode
    expect(pl({ geraetAm: iso(-48 * 60 * MIN - 1000) }).gruende).toContain("SEHR_ALT");
    expect(pl({ geraetAm: iso(-15 * MIN), offline: true }).gruende).toEqual(["SPAET"]);
    expect(pl({ geraetAm: iso(-15 * MIN + 1000), offline: true }).gruende).toEqual([]);
    expect(pl({ geraetAm: iso(-15 * MIN), offline: true, offlineSofortAus: true }).gruende).toEqual([]);
    expect(pl({ geraetAm: iso(-15 * MIN), offline: false }).gruende).toEqual([]);
  });
  it("VOR_KONTAKT fängt „Uhr zurückgestellt, dann wieder richtig“; UHRSPRUNG nur mit beiden Hinweisen", () => {
    expect(pl({ geraetAm: iso(-3 * MIN - 1000), letzterKontaktAm: iso(-1 * MIN) }).gruende).toEqual(["VOR_KONTAKT"]);
    expect(pl({ geraetAm: iso(-3 * MIN), letzterKontaktAm: iso(-1 * MIN) }).gruende).toEqual([]);   // genau an der Toleranz
    expect(pl({ geraetAm: iso(-2 * MIN), letzterKontaktAm: iso(-1 * MIN) }).gruende).toEqual([]);
    expect(pl({ geraetAm: iso(0), letzterKontaktAm: iso(-60 * MIN), monotonMs: 60 * MIN }).gruende).toEqual([]);
    expect(pl({ geraetAm: iso(0), letzterKontaktAm: iso(-60 * MIN), monotonMs: 70 * MIN })).toMatchObject({ gruende: ["UHRSPRUNG"], deltaMs: -10 * MIN });
    expect(pl({ geraetAm: iso(0), letzterKontaktAm: iso(-60 * MIN), monotonMs: 62 * MIN }).gruende).toEqual([]);   // genau an der Toleranz
    /* Ruhezustand: die monotone Uhr steht still und misst zu wenig — das ist kein sicherer Uhrsprung. */
    expect(pl({ geraetAm: iso(0), letzterKontaktAm: iso(-60 * MIN), monotonMs: 50 * MIN }).gruende).toEqual([]);
    expect(pl({ geraetAm: iso(0), letzterKontaktAm: iso(-600 * MIN), monotonMs: 0 }).gruende).toEqual([]);
    expect(pl({ geraetAm: iso(0), letzterKontaktAm: iso(-60 * MIN) }).gruende).toEqual([]);   // ohne monotonMs keine Aussage
    expect(pl({ geraetAm: iso(0), monotonMs: 1 }).gruende).toEqual([]);                      // ohne Kontakt keine Aussage
  });
  it("REIHENFOLGE: vor dem vorigen Stempel derselben Person (Toleranz 1 min)", () => {
    expect(pl({ geraetAm: iso(-2 * MIN - 1000), vorherigerStempelAm: iso(-1 * MIN) }).gruende).toEqual(["REIHENFOLGE"]);
    expect(pl({ geraetAm: iso(-2 * MIN), vorherigerStempelAm: iso(-1 * MIN) }).gruende).toEqual([]);   // genau an der Toleranz
    expect(pl({ geraetAm: iso(-1 * MIN), vorherigerStempelAm: iso(-1 * MIN + 30000) }).gruende).toEqual([]);
  });
  it("UNLESBAR: Eingang oder Gerätezeit kein Zeitpunkt → prüfen, nie Wurf, nie Ablehnung", () => {
    expect(plausibilitaet({ eingegangenAm: "kaputt" })).toEqual({ stufe: "pruefen", gruende: ["UNLESBAR"], deltaMs: null });
    expect(plausibilitaet(null).gruende).toEqual(["UNLESBAR"]);
    expect(pl({ geraetAm: "morgen" })).toMatchObject({ stufe: "pruefen", gruende: ["UNLESBAR"] });
  });
  it("mehrere Gründe: feste Reihenfolge, deltaMs vom ersten gemeldeten, auf Sekunden gerundet", () => {
    const r = pl({ geraetAm: iso(10 * MIN + 400), gesendetAm: iso(-9 * MIN), offline: true });
    expect(r.gruende).toEqual(["ZUKUNFT", "VERSATZ"]);
    expect(r.deltaMs).toBe(10 * MIN);
    expect(PLAUS_GRUENDE.indexOf("ZUKUNFT")).toBeLessThan(PLAUS_GRUENDE.indexOf("VERSATZ"));
  });
  it("Ergebnis enthält keine personenbezogenen Zusatzdaten (nur Stufe, Gründe, Messwert)", () => {
    expect(Object.keys(pl({ geraetAm: iso(10 * MIN) })).sort()).toEqual(["deltaMs", "gruende", "stufe"]);
  });
  it("Texte sind neutral", () => {
    for (const t of [PLAUS_TEXT_PERSON, PLAUS_TEXT_OFFLINE, PLAUS_TEXT_LEITUNG]) expect(t).not.toMatch(/Manipulation|Verdacht|Verstoß|Betrug|Fälschung/i);
  });
  it("verdrahtet nur über den Schalter: nur daten.mjs importiert das Modul, und der Aufruf steht hinter zeitPlausibilitaetAn(); Oberfläche und übrige Schreibwege nicht", () => {
    for (const f of ["server/lib/zeitmodell.mjs", "server/lib/zeiterfassung.mjs", "src/stempelvorgang.js"])
      expect(readFileSync(new URL(`../${f}`, import.meta.url), "utf8")).not.toContain("zeitplausibilitaet");   // kollision-ok: Modulname
    const daten = readFileSync(new URL("../server/funktionen/daten.mjs", import.meta.url), "utf8");
    expect(daten).toContain("zeitplausibilitaet");   // kollision-ok: Modulname
    expect(daten).toMatch(/if \(zeitPlausibilitaetAn\(\)\) \{\s+plausErg = plausibilitaetFuerStempel\(/);
  });
});
