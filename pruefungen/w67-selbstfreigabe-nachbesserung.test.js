/* ==========================================================================
   W67 R9 Nachbesserung nach dem Opus-Review von 47c43f70 („ja nach Korrektur“):
   2. HOCH Zweitidentität: Leitungscodes ohne Person (wer.personId null) setzten das Kennzeichen nie; eine zweite
      Person derselben Leitung (gleiche Personalnummer, andere Kennung) wurde nicht erkannt.
      → Codes ohne Person zählen als „Selbstfreigabe möglich“ (selbstfreigabeMoeglich), gleiche Personalnummer
        als Selbstfreigabe (wie die Lohnfreigabe, lohnfreigabe-vergabe.mjs identitaet()).
   3. MITTEL „unbemerkt“: die zweite Person sieht die Zahl in der Monatsabschluss-Oberfläche (Ansicht der zweiten
      Freigabe beim Lohnexport) und im Verlauf (verlauf.selbstfreigaben). Bestehende Muster, keine neue Komponente.
   5. Kein Leck: Beschäftigte und Betriebsrat sehen weder Verlauf noch die Zahl.
   (1. HOCH Platzhaltersitzung bei stempel-korrektur: pruefungen/w57-b3-platzhalter.test.js.)
   Nicht gebaut (Betreiberentscheidung, offen): ob die Planung die eigene Zeit überhaupt korrigieren darf.
   ========================================================================== */
// zeit-ok: nur feste Zeitpunkte als Argumente, keine Uhr gelesen
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { selbstfreigabenImMonat, SELBSTFREIGABE_HINWEIS, abschliessen } from "../server/lib/monatsabschluss.mjs";
import { korrekturAnhaengen } from "../server/lib/stempelintegritaet.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { gleicheIdentitaet } from "../server/lib/lohnfreigabe-vergabe.mjs";
import { Monatsabschluss } from "../src/ansichten/monatsabschluss.jsx";

const JETZT = new Date("2026-11-05T09:00:00.000Z");
const st = (s, e) => ({ start: s, startAm: "x", ende: e, endeAm: "y" });
const betrieb = () => ({ id: "m1", personen: [
  { id: "p1", vorname: "Testperson", nachname: "Eins", personalnummer: "4711", rolle: "leitung" },
  { id: "l2", vorname: "Testperson", nachname: "Zweitkonto", personalnummer: " 4711 ", rolle: "leitung" },
  { id: "a1", vorname: "Testperson", nachname: "Andere", personalnummer: "0815", rolle: "mitarbeiter" },
  { id: "b1", vorname: "Testperson", nachname: "Rat", rolle: "betriebsrat" },
  { id: "l3", vorname: "Testperson", nachname: "Zweite Leitung", personalnummer: "9999", rolle: "leitung" }],
dienstarten: [], abweichungen: {}, einstempeln: { "p1|2026-10-28": st("06:00", "13:00") },
erfassung: { "p1|2026-10-28": { start: "06:00", ende: "13:00", bestaetigt: false } } });
/* wie der Handler (daten.mjs stempel-korrektur): die Identität prüft lohnfreigabe-vergabe.mjs, korrekturAnhaengen bekommt das Ergebnis */
const korrigiere = (m, wer) => korrekturAnhaengen(m, { personId: "p1", datum: "2026-10-28", start: "06:00", ende: "14:00", pause: 30,
  grund: "Zeit laut Dienstbuch korrigiert" }, wer, JETZT, "k-1", { gleicheIdentitaet: gleicheIdentitaet(m, wer.personId, "p1") });

describe("W67 R9 Nachbesserung 2: Zweitidentität und Codes ohne Person", () => {
  it("gleicheIdentitaet: gleiche Kennung oder Personalnummer ja; andere Nummer, keine handelnde Person nein", () => {
    const m = betrieb();
    expect([gleicheIdentitaet(m, "p1", "p1"), gleicheIdentitaet(m, "l2", "p1"), gleicheIdentitaet(m, "a1", "p1"), gleicheIdentitaet(m, null, "p1")])
      .toEqual([true, true, false, false]);
  });
  it("Handler gibt die Identität weiter (daten.mjs stempel-korrektur)", () => {
    const t = readFileSync(new URL("../server/funktionen/daten.mjs", import.meta.url), "utf8");
    expect(t).toContain("gleicheIdentitaet: gleicheIdentitaet(mK, s.person ?? null, rumpfK.personId)");
  });
  /* W78 F4 (ENTSCHEIDUNG-BETREIBER-2026-12-04-1500.md F4): gesperrt statt gekennzeichnet — vorher 200 mit selbstfreigabe bzw.
     selbstfreigabeMoeglich. Die Erkennung (gleicheIdentitaet, Code ohne Person) bleibt dieselbe. */
  it("gleiche Personalnummer, andere Kennung: 403 SELBSTKORREKTUR (W78 F4; vorher Selbstfreigabe gekennzeichnet)", () => {
    const r = korrigiere(betrieb(), { personId: "l2", name: "Zweitkonto", rolle: "leitung" });
    expect([r.status, r.code]).toEqual([403, "SELBSTKORREKTUR"]);
  });
  it("Code ohne Person (wer.personId null): 403 SELBSTKORREKTUR (W78 F4; vorher „Selbstfreigabe möglich“)", () => {
    const r = korrigiere(betrieb(), { personId: null, name: "Leitungscode", rolle: "leitung" });
    expect([r.status, r.code]).toEqual([403, "SELBSTKORREKTUR"]);
  });
  it("andere Person mit anderer Personalnummer: kein Kennzeichen, nicht gezählt", () => {
    const r = korrigiere(betrieb(), { personId: "a1", name: "Andere", rolle: "planer" });
    if ("status" in r) throw new Error(r.grund);
    expect([r.ereignis.selbstfreigabe, r.ereignis.selbstfreigabeMoeglich]).toEqual([undefined, undefined]);
    expect(selbstfreigabenImMonat(r.mandant, "2026-10")).toBe(0);
  });
  it("Hinweistext nennt beide Fälle, nur die Zahl", () => {
    expect(SELBSTFREIGABE_HINWEIS(1)).toBe("1 Stempelkorrektur im Monat ohne zweite Person: Die korrigierende Person war selbst betroffen "
      + "oder ist keiner Person zugeordnet (Selbstfreigabe). Bitte im Korrekturverlauf der Stempel gegenlesen.");
    expect(SELBSTFREIGABE_HINWEIS(3)).toBe("3 Stempelkorrekturen im Monat ohne zweite Person: Die korrigierende Person war jeweils selbst "
      + "betroffen oder ist keiner Person zugeordnet (Selbstfreigabe). Bitte im Korrekturverlauf der Stempel gegenlesen.");
  });
});

/* Abgeschlossener Monat mit zwei Selbstfreigaben; Erstfreigabe des Lohnexports durch p1 liegt vor, die zweite Person bestätigt.
   W78 F4: Neue Selbstkorrekturen sind gesperrt; bestehende bleiben unverändert und zählen weiter. Darum hier Altbestand: die
   Korrektur entsteht über korrekturAnhaengen durch eine andere Leitung (l3) und trägt dann handelnde Person und Kennzeichen
   wie vor W78 (selbstfreigabe bzw. selbstfreigabeMoeglich). */
const altbestand = (m, k, patch) => {
  const e = m.einstempeln[k];
  return { ...m, einstempeln: { ...m.einstempeln, [k]: { ...e, korrekturen: [...e.korrekturen.slice(0, -1), { ...e.korrekturen.at(-1), ...patch }] } } };
};
const L3 = { personId: "l3", name: "Zweite Leitung", rolle: "leitung" };
function abgeschlossen() {
  const m = betrieb();
  const r1 = korrigiere(m, L3);
  if ("status" in r1) throw new Error(r1.grund);
  const m1 = altbestand(r1.mandant, "p1|2026-10-28", { wer: { personId: "p1", name: "Eins", rolle: "leitung" }, selbstfreigabe: true });
  const m2 = { ...m1, einstempeln: { ...m1.einstempeln, "a1|2026-10-27": st("06:00", "13:00") },
    erfassung: { ...m1.erfassung, "a1|2026-10-27": { start: "06:00", ende: "13:00", bestaetigt: false } } };
  const r2 = korrekturAnhaengen(m2, { personId: "a1", datum: "2026-10-27", start: "06:00", ende: "14:00", pause: 30, grund: "Zeit laut Dienstbuch korrigiert" },
    L3, JETZT, "k-2");
  if ("status" in r2) throw new Error(r2.grund);
  const m3 = altbestand(r2.mandant, "a1|2026-10-27", { wer: { personId: null, name: "Leitungscode", rolle: "leitung" }, selbstfreigabeMoeglich: true });
  const ab = abschliessen(m3, { monat: "2026-10" }, { personId: "p1", name: "Eins", rolle: "leitung" }, JETZT, "ma-1", "2026-11-05");
  if ("status" in ab) throw new Error(ab.grund);
  return ab.mandant;
}

describe("W67 R9 Nachbesserung 3: die zweite Person sieht die Zahl", () => {
  const sitz = (m, pid) => ({ rolle: "leitung", mandant: m, person: m.personen.find((p) => p.id === pid) });
  it("Verlauf des Abschlusses trägt die Zahl (beide Fälle)", () => {
    const m = abgeschlossen();
    expect(m.monatsabschluss["2026-10"].verlauf.at(-1).selbstfreigaben).toBe(2);
  });
  it("Monatsabschluss-Oberfläche (dort bestätigt die zweite Person den Lohnexport): Hinweis mit der Zahl und Vermerk im Verlauf", () => {
    const m = abgeschlossen();
    const html = renderToStaticMarkup(h(Monatsabschluss, { sitz: sitz(m, "l3"), ym: "2026-10", akt: { lohnexportBestaetigen: () => {} } }));
    expect(html).toContain(SELBSTFREIGABE_HINWEIS(2));
    expect(html).toContain('data-vermerk="selbstfreigaben"');
    expect(html).toContain(" · 2 Stempelkorrekturen ohne zweite Person (Selbstfreigabe)");
  });
  it("ohne Selbstfreigaben: kein Hinweis, kein Vermerk", () => {
    const m = betrieb();
    const ab = abschliessen(m, { monat: "2026-10", trotzPrueffaellen: true }, { personId: "p1", name: "Eins", rolle: "leitung" }, JETZT, "ma-1", "2026-11-05");
    if ("status" in ab) throw new Error(ab.grund);
    const html = renderToStaticMarkup(h(Monatsabschluss, { sitz: sitz(ab.mandant, "l3"), ym: "2026-10", akt: { lohnexportBestaetigen: () => {} } }));
    expect(html).not.toContain('data-vermerk="selbstfreigaben"');
    expect(html).not.toContain("ohne zweite Person (Selbstfreigabe)");
  });
});

describe("W67 R9 Nachbesserung 5: kein Leck an Beschäftigte und Betriebsrat", () => {
  for (const [rolle, person] of [["mitarbeiter", "a1"], ["betriebsrat", "b1"]]) {
    it(`${rolle}: Monatsabschluss nur als Status, kein Verlauf, keine Zahl der Selbstfreigaben`, () => {
      const m = abgeschlossen();
      const sicht = bestandFuerRolle({ version: 9, mandanten: [m] }, { rolle, person, betrieb: 0 }).mandanten[0];
      expect(sicht.monatsabschluss["2026-10"]).toEqual({ abgeschlossen: true });
      expect(JSON.stringify(sicht)).not.toContain("selbstfreigaben");
    });
  }
  it("Gegenprobe Leitung: sieht den Verlauf mit der Zahl", () => {
    const m = abgeschlossen();
    const sicht = bestandFuerRolle({ version: 9, mandanten: [m] }, { rolle: "leitung", person: "p1", betrieb: 0 }).mandanten[0];
    expect(sicht.monatsabschluss["2026-10"].verlauf.at(-1).selbstfreigaben).toBe(2);
  });
});
