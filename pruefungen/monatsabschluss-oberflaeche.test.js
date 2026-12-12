import { readFileSync } from "node:fs";
import { grundErfragen } from "../src/ansichten/monatskorrektur.jsx";
/* ==========================================================================
   MONATSABSCHLUSS UND PAUSE: OBERFLÄCHE (WP-16)

   Gerendert werden die echten Komponenten aus src/App.jsx mit Daten, wie der
   Server sie der Rolle liefert (bestandFuerRolle):
   - Monatsabschluss (Stempelbefunde): Status, Verlauf mit Grund, abgewiesene
     Stempel; „Monat abschließen“ für Leitung und Planung in vergangenen
     Monaten, „Wiederöffnen“ nur für die Leitung,
   - KorrekturKarte: im abgeschlossenen Monat kein „Korrektur beantragen“,
     stattdessen der Hinweis,
   - Stempeluhr: beim Ausstempeln ein Feld für die Pause.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { migriere } from "../src/migration.js";
import { personenAngleichen } from "../server/lib/gestalt.mjs";
import { berlinZeitpunkt } from "../server/lib/zeiterfassung.mjs";

const HEUTE = "2026-11-10";
let A;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(berlinZeitpunkt(HEUTE, "11:00")));
  A = await import("../src/App.jsx");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const akt = new Proxy({}, { get: () => () => {} });
const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const WER = { personId: "leitung", name: "Test leitung", rolle: "leitung" };

function betrieb() {
  const m = A.leererMandant("Abschluss", "pflege");
  const e = m.einheiten[0].id;
  const da = m.dienstarten[0].id;
  m.personen = ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"].map((rolle, i) => ({ ...A.zugangsPerson(rolle, e, i + 1),
    id: rolle, vorname: "Test", nachname: rolle, eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e }] }));
  const st = (t, s, en) => ({ start: s, startAm: `${t}T05:00:00.000Z`, ende: en, endeAm: `${t}T13:00:00.000Z` });
  m.abweichungen = { "mitarbeiter|2026-10-30": da, "mitarbeiter|2026-11-09": da };
  m.einstempeln = { "mitarbeiter|2026-10-30": st("2026-10-30", "06:00", "14:00"), "mitarbeiter|2026-11-09": st("2026-11-09", "06:00", "14:00") };
  m.erfassung = { "mitarbeiter|2026-10-30": { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" },
    "mitarbeiter|2026-11-09": { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" } };
  m.monatsabschluss = {
    "2026-10": { abgeschlossen: true, am: "2026-11-03T08:00:00.000Z", wer: WER, abdruck: "0123456789abcdef0123456789abcdef",
      verlauf: [
        { id: "ma-1", art: "abschluss", am: "2026-11-02T08:00:00.000Z", wer: WER, grund: "Lohnlauf Oktober" },
        { id: "ma-2", art: "wiederoeffnung", am: "2026-11-02T09:00:00.000Z", wer: WER, grund: "Nachtrag eines Nachtdiensts" },
        { id: "ma-3", art: "abschluss", am: "2026-11-03T08:00:00.000Z", wer: WER, grund: "" }],
      abgewiesen: [{ personId: "mitarbeiter", datum: "2026-10-31", art: "ende", zeitAm: "2026-11-01T05:00:00.000Z", offline: true, ereignis: "e1", am: "2026-11-04T07:00:00.000Z" }] },
  };
  return m;
}
function sitzFuer(m, rolle) {
  const mig = migriere({ version: 5, stand: 1, mandanten: [m] });
  if (!mig.ok) throw new Error(`Migration: ${mig.grund}`);
  const ms = bestandFuerRolle(personenAngleichen(mig.bestand), { rolle, person: rolle, betrieb: 0 }).mandanten[0];
  return { rolle: "kunde", db: { mandanten: [ms], session: { mandantId: ms.id, personId: rolle, rolle } }, mandant: ms,
    person: ms.personen.find((x) => x.id === rolle) };
}

describe("Monatsabschluss in den Stempelbefunden", () => {
  it("Leitung, abgeschlossener Monat: Status mit Wann und Wer, Verlauf mit Grund, abgewiesener Stempel, „Wiederöffnen“", () => {
    const t = text(h(A.Monatsabschluss, { sitz: sitzFuer(betrieb(), "leitung"), ym: "2026-10", akt }));
    expect(t).toContain("Oktober 2026 abgeschlossen");
    expect(t).toContain("Test leitung");
    expect(t).toContain("Lohnlauf Oktober");
    expect(t).toContain("wiedergeöffnet");
    expect(t).toContain("Nachtrag eines Nachtdiensts");
    expect(t).toContain("1 Stempel nach dem Abschluss abgewiesen");
    expect(t).toContain("Wiederöffnen");
    expect(t).not.toContain("Monat abschließen");
  });
  it("Planung, abgeschlossener Monat: kein „Wiederöffnen“ (nur die Leitung); offener vergangener Monat: „Monat abschließen“", () => {
    const zu = text(h(A.Monatsabschluss, { sitz: sitzFuer(betrieb(), "planer"), ym: "2026-10", akt }));
    expect(zu).toContain("Oktober 2026 abgeschlossen");
    expect(zu).not.toContain("Wiederöffnen");
    const offen = text(h(A.Monatsabschluss, { sitz: sitzFuer(betrieb(), "planer"), ym: "2026-09", akt }));
    expect(offen).toContain("September 2026 ist offen");
    expect(offen).toContain("Monat abschließen");
  });
  it("laufender Monat: kein Abschluss möglich, nur der Hinweis", () => {
    const t = text(h(A.Monatsabschluss, { sitz: sitzFuer(betrieb(), "leitung"), ym: "2026-11", akt }));
    expect(t).toContain("nach dem Monatsende");
    expect(t).not.toContain("Monat abschließen");
  });
  it("Schichtverantwortung, Betriebsrat, Beschäftigte: nichts (kein Verlauf, keine Gründe)", () => {
    for (const rolle of ["subplaner", "betriebsrat", "mitarbeiter"]) {
      const roh = renderToStaticMarkup(h(A.Monatsabschluss, { sitz: sitzFuer(betrieb(), rolle), ym: "2026-10", akt }));
      expect(roh, rolle).not.toMatch(/Lohnlauf|Nachtrag|Wiederöffnen|abschließen/);
    }
  });
});

describe("Prüffall ohne Eintrittsdatum (Review d6c92e0, Befund 3)", () => {
  const mitOhneEintritt = () => {
    const m = betrieb();
    m.personen.push({ ...m.personen.find((x) => x.id === "mitarbeiter"), id: "ohne", nachname: "Ohne", eintritt: null });
    m.einstempeln["ohne|2026-10-29"] = { start: "06:00", startAm: "2026-10-29T05:00:00.000Z", ende: "14:00", endeAm: "2026-10-29T13:00:00.000Z" };
    m.einstempeln["ohne|2026-09-29"] = { start: "06:00", startAm: "2026-09-29T04:00:00.000Z", ende: "14:00", endeAm: "2026-09-29T12:00:00.000Z" };
    return m;
  };
  it("offener Monat: „rechnen die Stunden mit“; abgeschlossener Monat: kein Versprechen, Hinweis auf Wiederöffnen", () => {
    const offen = text(h(A.Monatsabschluss, { sitz: sitzFuer(mitOhneEintritt(), "leitung"), ym: "2026-09", akt }));
    expect(offen).toContain("Eintrittsdatum fehlt");
    expect(offen).toContain("rechnen die Stunden mit");
    const zu = text(h(A.Monatsabschluss, { sitz: sitzFuer(mitOhneEintritt(), "leitung"), ym: "2026-10", akt }));
    expect(zu).toContain("Eintrittsdatum fehlt");
    expect(zu).not.toContain("rechnen die Stunden mit");
    expect(zu).toContain("ändert die eingefrorenen Stunden nicht");
    expect(zu).toContain("Wiederöffnen und erneuten Abschluss");
  });
});

describe("Beschäftigte: abgeschlossener Monat in „Meine Stempel“", () => {
  it("der Stempel vom 30.10. zeigt „Monat abgeschlossen“ ohne „Korrektur beantragen“; der vom 09.11. bleibt beantragbar", () => {
    const t = text(h(A.KorrekturKarte, { sitz: sitzFuer(betrieb(), "mitarbeiter"), akt }));
    expect(t).toContain("Monat abgeschlossen");
    expect((t.match(/Korrektur beantragen/g) || []).length).toBe(2);              // Überschrift + der Stempel vom 09.11.
  });
});

describe("Stempeluhr: Pause beim Ausstempeln", () => {
  it("eingestempelt: ein Feld „Pause (min)“ neben „Ausstempeln“, vorbelegt mit der Pause der Dienstart", () => {
    const m = betrieb();
    const da = m.dienstarten[0];
    m.abweichungen["mitarbeiter|2026-11-10"] = da.id;
    m.einstempeln["mitarbeiter|2026-11-10"] = { start: "06:00", startAm: "2026-11-10T05:00:00.000Z" };
    const sitz = sitzFuer(m, "mitarbeiter");
    const roh = renderToStaticMarkup(h(A.Stempeluhr, { sitz, akt }));
    expect(roh).toContain("Ausstempeln");
    expect(roh).toMatch(/aria-label="Pause in Minuten"/);
    if (da.pause) expect(roh).toContain(`value="${da.pause}"`);
    const mobil = renderToStaticMarkup(h(A.MStempel, { sitz, akt }));
    expect(mobil).toMatch(/aria-label="Pause in Minuten"/);
  });
});

/* Bediendurchgang Monatsabschluss (12.12.2026): Monat in den Abrechnungsdaten wählbar; nach Serverwegen kein „Rückgängig“,
   das nur die Anzeige zurückdreht. */
const appQuelle = readFileSync("src/App.jsx", "utf8");

describe("Abrechnungsdaten: Monatswahl", () => {
  it("bietet den Monatsknopf an, und die App reicht setYm durch", () => {
    expect(readFileSync("src/ansichten/abrechnungsdaten.jsx", "utf8")).toContain("<MonatsKnopf ym={ym} setYm={setYm} />");
    expect(appQuelle).toContain("<Abrechnungsdaten sitz={sitz} ym={ym} setYm={setYm} akt={akt} />");
  });
});

describe("Serverwege verwerfen den Rückgängig-Verlauf", () => {
  it("beide Ausgänge von serverstandNachladen leeren ihn", () => {
    const von = appQuelle.indexOf("const serverstandNachladen = async");
    const rumpf = appQuelle.slice(von, appQuelle.indexOf("modulstandBeobachten(serverstandNachladen", von));
    expect(rumpf).toMatch(/verlauf\.current = \[\];\s*setDb\(naechster\);/);
    expect(rumpf).toMatch(/upd\(spiegeln\);[\s\S]*setDb\(\(s\) => \{ verlauf\.current = \[\]; return s; \}\);/);
  });
});

describe("Korrektur verwerfen: Grund", () => {
  const antworten = (...folge) => { const gefragt = []; return { gefragt, frage: (text, vorher) => { gefragt.push({ text, vorher }); return folge.length ? folge.shift() : null; } }; };
  it("zu kurz: fragt erneut mit Hinweis und behält die Eingabe", () => {
    const a = antworten("kurz", "  falscher Anlass gewählt ");
    expect(grundErfragen(a.frage)).toBe("falscher Anlass gewählt");
    expect(a.gefragt).toHaveLength(2);
    expect(a.gefragt[1].text).toContain("Noch nicht verworfen");
    expect(a.gefragt[1].vorher).toBe("kurz");
  });
  it("Abbrechen verwirft nichts, auch nach zu kurzem Grund", () => {
    expect(grundErfragen(antworten().frage)).toBeNull();
    expect(grundErfragen(antworten("kurz").frage)).toBeNull();
  });
});
