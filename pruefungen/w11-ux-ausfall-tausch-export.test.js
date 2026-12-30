/* W11-15: Gezielte Regressionstests für die UX-Fixes in Ausfall/Ersatz, Tausch, Einladungen, Mitteilungen und Export. */
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { Ersatzliste } from "../src/ansichten/ersatzliste.jsx";
import { Tauschboerse } from "../src/ansichten/tauschboerse.jsx";
import { Nachrichten } from "../src/ansichten/nachrichten.jsx";
import { LohnDateiformat } from "../src/komponenten/lohn-dateiformat.jsx";
import { heute } from "../src/lib/datum.js";
import { addDays } from "../src/regelwerk.js";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const TAG = addDays(heute(), 10);

const basisBetrieb = () => ({
  id: "m-ux",
  name: "Testbetrieb",
  bundesland: "BY",
  anker: TAG,
  zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
  einheiten: [{ id: "e1", name: "Station A" }],
  dienstarten: [
    { id: "F", name: "Frühdienst", kurz: "F", start: "06:00", ende: "14:00", pause: 30, farbe: "#336699", soll: 1 },
    { id: "S", name: "Spätdienst", kurz: "S", start: "14:00", ende: "22:00", pause: 30, farbe: "#884422", soll: 1 },
  ],
  personen: [
    { id: "p1", vorname: "Anna", nachname: "Müller", rolle: "mitarbeiter", status: "aktiv", eintritt: "2020-01-01", qualifikationen: [], wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "p2", vorname: "Bernd", nachname: "Müller", rolle: "mitarbeiter", status: "aktiv", eintritt: "2020-01-01", qualifikationen: [], wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "p3", vorname: "Clara", nachname: "Ahorn", rolle: "mitarbeiter", status: "aktiv", eintritt: "2020-01-01", qualifikationen: [], wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "p9", vorname: "Paul", nachname: "Plan", rolle: "planer", status: "aktiv", eintritt: "2020-01-01", qualifikationen: [], wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
  ],
  abweichungen: { [`p1|${TAG}`]: "F", [`p2|${TAG}`]: "S", [`p3|${TAG}`]: "S" },
  abwesenheiten: [],
  erfassung: {},
  einstellungen: { maxFolge: 7, ruhezeit: 11 },
  qualifikationen: [],
  anfragen: [],
  nachrichten: [],
  freigaben: { [TAG.slice(0, 7)]: { stand: 1 } },
  lohnarten: [],
  monatsabschluss: {},
});

afterEach(() => {
  vi.useRealTimers();
});

describe("W11-15 UX-Fixes", () => {
  it("Ersatzliste: Begründung-Knopf erfüllt 24px Mindestgröße und trägt personenbezogenes aria-label", () => {
    const m = basisBetrieb();
    m.abweichungen[`p2|${TAG}`] = "-";
    const sitz = { mandant: m, person: m.personen[3], rolle: "kunde" };
    const html = renderToStaticMarkup(h(Ersatzliste, { sitz, datum: TAG, dienstId: "F", akt: {} }));
    expect(html).toContain('aria-label="Begründung für Bernd Müller anzeigen"');
    expect(html).toMatch(/min-width:24px/);
    expect(html).toMatch(/min-height:24px/);
  });

  it("Tauschbörse: Zuteil-Knöpfe zeigen Vor- und Nachnamen inkl. aria-label (keine Verwechslung bei gleichem Nachnamen)", () => {
    const m = basisBetrieb();
    m.anfragen = [{ id: "t1", personId: "p3", typ: "tausch", status: "offen", von: TAG, bis: TAG, erstellt: "2026-12-20T09:00:00Z", interessenten: ["p1", "p2"] }];
    const sitz = { mandant: m, person: m.personen[3], rolle: "kunde" };
    const html = renderToStaticMarkup(h(Tauschboerse, { sitz, akt: {} }));
    expect(html).toContain("Anna Müller");
    expect(html).toContain("Bernd Müller");
    expect(html).toContain('aria-label="Tausch mit Anna Müller bestätigen');
    expect(html).toContain('aria-label="Tausch mit Bernd Müller bestätigen');
  });

  it("Tauschbörse & Meine Schichten: sortierte Partnerwahl, Revalidierung, Vorwarnung und Fehlerbehandlung beim Einstellen", () => {
    const tb = lies("src/ansichten/tauschboerse.jsx");
    expect(tb).toContain("const partnerKandidaten = tauschPartnerKandidaten(m, ich, f.datum || heute());");
    expect(tb).toContain("if (r && r.fehler) { setFehler(r.fehler); return; }");
    expect(tb).toContain("leeren(); setNeu(false);");
    const ms = lies("src/ansichten/meineschichten.jsx");
    expect(ms).toContain("tauschPartnerKandidaten(m, ich, tausch.datum || heute())");
    expect(ms).toContain("<TauschVorwarnung m={m} ich={ich}");
  });

  it("Krankmeldung & Einladungen: Fehler werden beim Tippen/Ändern gelöscht, Einladung erhält Kopierknöpfe ohne Secret im Status", () => {
    const km = lies("src/ansichten/krankmeldung.jsx");
    expect(km.match(/setFehler\(null\); setF\(/g)).toHaveLength(3);
    const el = lies("src/ansichten/einladungen.jsx");
    expect(el).toContain("Einladung kopieren");
    expect(el).toContain("Link kopieren");
    expect(el).toContain("setKopierStand(`${was} kopiert.`)");
    expect(el).toContain("onChange={(e) => { setFehler(null); setEinladung(e.target.value); }}");
  });

  it("Nachrichten: 'Alle als gelesen markieren' ist deaktiviert, wenn nichts ungelesen ist", () => {
    const m = basisBetrieb();
    m.nachrichten = [{ id: "n1", personId: "p1", titel: "Info", text: "Alles gut", zeit: "10:00", erstellt: "2026-12-20T10:00:00Z", gelesen: true }];
    const gelesenHtml = renderToStaticMarkup(h(Nachrichten, { sitz: { mandant: m, person: m.personen[0] }, akt: { alleGelesen: () => {} }, onClose: () => {} }));
    expect(gelesenHtml).toMatch(/<button[^>]*disabled=""[^>]*>Alle als gelesen markieren<\/button>/);

    m.nachrichten[0].gelesen = false;
    const offenHtml = renderToStaticMarkup(h(Nachrichten, { sitz: { mandant: m, person: m.personen[0] }, akt: { alleGelesen: () => {} }, onClose: () => {} }));
    expect(offenHtml).not.toMatch(/<button[^>]*disabled=""[^>]*>Alle als gelesen markieren<\/button>/);
  });

  it("LohnDateiformat: kennzeichnet unvollendeten Monat als Zwischenstand mit Prüf-Umschalter; abgeschlossener Monat ohne Umschalter", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-20T10:00:00Z"));
    const m = basisBetrieb();
    const offen = renderToStaticMarkup(h(LohnDateiformat, { mk: m, ym: "2026-12", layout: "standard", setLayout: () => {} }));
    expect(offen).toContain("Vorläufig mit Planzeiten prüfen");
    expect(offen).toContain("Vorschau (Zwischenstand)");

    const vergangen = renderToStaticMarkup(h(LohnDateiformat, { mk: m, ym: "2026-11", layout: "standard", setLayout: () => {} }));
    expect(vergangen).not.toContain("Vorläufig mit Planzeiten prüfen");
    expect(vergangen).not.toContain("Vorschau (Zwischenstand)");
  });

  it("aushangPDF: meldet Pop-up-Blocker klar statt stillem Fallback-Text", () => {
    const src = lies("src/app/aktionen/assistenz.js");
    expect(src).toContain("Der Browser hat das Druckfenster blockiert.");
    expect(src).toContain('titel: "Aushangplan (Druckfenster blockiert)"');
  });
});
