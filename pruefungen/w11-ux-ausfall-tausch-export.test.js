/* W11-15: Verhaltenstests für die UX-Fixes in Ausfall/Ersatz, Tausch, Einladungen, Mitteilungen und Export. */
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Ersatzliste } from "../src/ansichten/ersatzliste.jsx";
import { Tauschboerse, tauschPartnerKandidaten } from "../src/ansichten/tauschboerse.jsx";
import { EinladungsErgebnis, FaktorcodeErgebnis, ZugangscodeErgebnis } from "../src/ansichten/einladungen.jsx";
import { Nachrichten } from "../src/ansichten/nachrichten.jsx";
import { LohnDateiformat } from "../src/komponenten/lohn-dateiformat.jsx";
import { aktionenAssistenz } from "../src/app/aktionen/assistenz.js";
import { heute } from "../src/lib/datum.js";
import { addDays } from "../src/regelwerk.js";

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

/** Alle Inhalte direkter `role="status"`-Elemente (prüft zugleich, dass kein `role="status"` verschachtelt ist). */
function statusBloecke(html) {
  const ergebnis = [];
  const re = /<(\w+)\b[^>]*\brole="status"[^>]*>/g;
  let match;
  while ((match = re.exec(html)) !== null) {
    const tag = match[1];
    let tiefe = 1;
    let pos = re.lastIndex;
    const schritt = new RegExp(`<(/?)${tag}\\b[^>]*>`, "g");
    schritt.lastIndex = pos;
    let inner;
    while (tiefe > 0 && (inner = schritt.exec(html)) !== null) {
      if (inner[1] === "/") tiefe -= 1;
      else if (!inner[0].endsWith("/>")) tiefe += 1;
      pos = schritt.lastIndex;
    }
    const inhalt = html.slice(re.lastIndex, pos);
    ergebnis.push(inhalt);
  }
  return ergebnis;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("W11-15 UX-Fixes (Verhalten & SSR)", () => {
  it("Ersatzliste: Begründung-Knopf erfüllt 24px Mindestgröße und WCAG 2.5.3 (Label in Name)", () => {
    const m = basisBetrieb();
    m.abweichungen[`p2|${TAG}`] = "-";
    const sitz = { mandant: m, person: m.personen[3], rolle: "kunde" };
    const html = renderToStaticMarkup(h(Ersatzliste, { sitz, datum: TAG, dienstId: "F", akt: {} }));
    expect(html).toContain('aria-label="warum? Begründung für Bernd Müller anzeigen"');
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

  it("tauschPartnerKandidaten: schließt eigene Person, Nicht-Schichtdienst und Nicht-Beschäftigte aus und sortiert deutsch", () => {
    const m = basisBetrieb();
    m.personen.push(
      { id: "p4", vorname: "Zora", nachname: "Verwaltung", rolle: "planer", status: "aktiv", imSchichtdienst: false, eintritt: "2020-01-01" },
      { id: "p5", vorname: "Erika", nachname: "Ausgeschieden", rolle: "mitarbeiter", status: "aktiv", eintritt: "2020-01-01", austritt: addDays(TAG, -1) },
      { id: "p6", vorname: "Otto", nachname: "Zukunft", rolle: "mitarbeiter", status: "aktiv", eintritt: addDays(TAG, 1) },
    );
    const liste = tauschPartnerKandidaten(m, m.personen[0], TAG);
    expect(liste.map((p) => p.id)).toEqual(["p3", "p2", "p9"]);
  });

  it("EinladungsErgebnis, FaktorcodeErgebnis und ZugangscodeErgebnis: kein Token/Link/Code in role='status' und keine Verschachtelung", () => {
    const token = "TESTTOKEN_EINLADUNG_1234567890";
    const link = `https://beispiel.invalid/einladung#einladung=${token}`;
    const einHtml = renderToStaticMarkup(h(EinladungsErgebnis, {
      ergebnis: { person: { name: "Anna Müller" }, rolle: "mitarbeiter", einladung: token, bis: Date.parse("2027-01-10T10:00:00Z") },
      link,
      kopierStand: "Link kopiert.",
      onKopiere: () => {},
    }));
    expect(einHtml).toContain("Einladung kopieren");
    expect(einHtml).toContain("Link kopieren");
    const einStatus = statusBloecke(einHtml);
    expect(einStatus).toHaveLength(2);
    for (const s of einStatus) {
      expect(s).not.toContain(token);
      expect(s).not.toContain(link);
      expect(s).not.toContain('role="status"');
    }

    const faktorCode = "FAKTOR-9876-5432";
    const fakHtml = renderToStaticMarkup(h(FaktorcodeErgebnis, {
      ergebnis: { person: { name: "Anna Müller" }, rolle: "mitarbeiter", code: faktorCode, bis: Date.parse("2027-01-10T10:00:00Z") },
    }));
    const fakStatus = statusBloecke(fakHtml);
    expect(fakStatus).toHaveLength(1);
    expect(fakStatus[0]).not.toContain(faktorCode);

    const zugangCode = "ZUGANG-ABCD-1234";
    const zugHtml = renderToStaticMarkup(h(ZugangscodeErgebnis, {
      ergebnis: { name: "Anna Müller", rolle: "mitarbeiter", zugangscode: zugangCode },
    }));
    const zugStatus = statusBloecke(zugHtml);
    expect(zugStatus).toHaveLength(2);
    for (const s of zugStatus) {
      expect(s).not.toContain(zugangCode);
      expect(s).not.toContain('role="status"');
    }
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

  it("LohnDateiformat: unvollendeter Monat zeigt Knopfbezug ohne role='alert' in role='status'; abgeschlossener Monat ohne Umschalter", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-20T10:00:00Z"));
    const m = basisBetrieb();
    m.personen[0].nachname = "Błaszczyk";
    m.personen[0].personalnummer = "1001";
    m.personen[0].stundenuebertrag = 5000;
    m.dienstarten.push({ id: "NZ", name: "Nacht", kurz: "NZ", start: "22:00", ende: "06:00", pause: 0, farbe: "#2C6B63", faktor: 1 });
    m.abweichungen["p1|2026-12-10"] = "NZ";
    m.freigaben["2026-12"] = { stand: 1 };

    const offen = renderToStaticMarkup(h(LohnDateiformat, { mk: m, ym: "2026-12", layout: "ansi", setLayout: () => {} }));
    expect(offen).toContain("Vorläufig mit Planzeiten prüfen");
    expect(offen).toContain("Vorschau · Zwischenstand (Knopf „Zwischenstand als CSV“)");
    expect(offen).toContain('role="alert"');
    for (const s of statusBloecke(offen)) expect(s).not.toContain('role="alert"');

    const mitPlan = renderToStaticMarkup(h(LohnDateiformat, { mk: m, ym: "2026-12", layout: "standard", setLayout: () => {}, mitPlan: true }));
    expect(mitPlan).toContain("Vorschau · vorläufig mit Planzeiten (Knopf „Vorläufig mit Planzeiten ausgeben“)");

    const vergangen = renderToStaticMarkup(h(LohnDateiformat, { mk: basisBetrieb(), ym: "2026-11", layout: "standard", setLayout: () => {} }));
    expect(vergangen).not.toContain("Vorläufig mit Planzeiten prüfen");
    expect(vergangen).not.toContain("Zwischenstand");
  });

  it("aushangPDF: setzt opener=null bei offenem Fenster und meldet Pop-up-Blocker klar beim Fallback", () => {
    vi.useFakeTimers();
    const m = basisBetrieb();
    const meldungen = [];
    const ausgaben = [];
    const akt = aktionenAssistenz({
      ref: { current: { session: { mandantId: m.id }, mandanten: [m] } },
      melde: (t) => meldungen.push(t),
      setAusgabe: (a) => ausgaben.push(a),
      mUpd: () => {}, setAssist: () => {}, setAusgl: () => {}, setEskal: () => {},
      setSchnell: () => {}, setView: () => {}, setWarnung: () => {}, setWizard: () => {},
      sitz: { mandant: m, person: m.personen[3], rolle: "kunde" }, wer: () => "Plan",
    });

    vi.stubGlobal("window", { open: () => null });
    akt.aushangPDF(TAG.slice(0, 7), "e1");
    expect(meldungen).toEqual(["Der Browser hat das Druckfenster blockiert. Bitte Pop-ups erlauben und erneut drucken."]);
    expect(ausgaben).toHaveLength(1);
    expect(ausgaben[0].titel).toBe("Aushangplan (Druckfenster blockiert)");

    const fakeWin = { opener: "ALT", document: { write: vi.fn(), close: vi.fn() }, print: vi.fn() };
    vi.stubGlobal("window", { open: () => fakeWin });
    akt.aushangPDF(TAG.slice(0, 7), "e1");
    expect(fakeWin.opener).toBeNull();
    expect(fakeWin.document.write).toHaveBeenCalledOnce();
    expect(fakeWin.document.close).toHaveBeenCalledOnce();
    expect(meldungen[1]).toBe("Aushangplan erstellt.");
  });
});
