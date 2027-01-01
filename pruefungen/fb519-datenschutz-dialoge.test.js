/* ==========================================================================
   FB5-19: Datenschutz-Vorschau (gesperrte/vorläufige Kategorien), vorzeitiger
   Art.-17-Weg (strikt gesperrt bei LOESCHWIRKUNG_FREIGEGEBEN=false) und
   Fenster-Dialoge statt nativem window.confirm().
   Nur synthetische Daten, feste Uhr.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");
const HEUTE = "2026-12-20";
const klartext = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

let Datenschutz, ART17_VORZEITIG_FREIGEGEBEN, LOESCHWIRKUNG_FREIGEGEBEN, auswertungSchalterSetzen;

const basisBetrieb = (extra = {}) => ({
  id: "m1",
  name: "Testbetrieb",
  einheiten: [{ id: "e1", name: "Bereich 1" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
  personen: [
    { id: "p1", vorname: "Mara", nachname: "Aktiv", rolle: "mitarbeiter", bereich: "e1" },
    { id: "l1", vorname: "Lukas", nachname: "Leitung", rolle: "leitung", bereich: "ALLE" },
  ],
  abweichungen: {},
  erfassung: {},
  einstempeln: {},
  abwesenheiten: [],
  aenderungen: [],
  anfragen: [],
  nachrichten: [],
  protokoll: [],
  aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
  ...extra,
});
const sitzVon = (m) => ({ rolle: "leitung", mandant: m, person: m.personen.find((p) => p.id === "l1") });
const aktLeer = new Proxy({}, { get: () => () => undefined });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  ({ Datenschutz, ART17_VORZEITIG_FREIGEGEBEN } = await import("../src/ansichten/datenschutz.jsx"));
  ({ LOESCHWIRKUNG_FREIGEGEBEN } = await import("../server/lib/regelregister.mjs"));
  ({ auswertungSchalterSetzen } = await import("../src/lib/auswertung-schalter.js"));
});
afterEach(() => {
  auswertungSchalterSetzen({});
  vi.unstubAllGlobals();
});
afterAll(() => {
  vi.useRealTimers();
});

describe("FB5-19: Freigabegrenze & keine nativen confirm()-Dialoge", () => {
  it("vorzeitige Art.-17-Freigabe stimmt strikt mit LOESCHWIRKUNG_FREIGEGEBEN=false überein", () => {
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(ART17_VORZEITIG_FREIGEGEBEN).toBe(false);
  });

  it("datenschutz.jsx und sicherungausserhaus.jsx verwenden Fenster statt window.confirm()", () => {
    for (const rel of ["src/ansichten/datenschutz.jsx", "src/ansichten/sicherungausserhaus.jsx"]) {
      const q = lies(rel);
      expect(q, rel).not.toContain("window.confirm");
      expect(q, rel).toContain('from "./fenster.jsx"');
      expect(q, rel).toContain("<Fenster ");
    }
    const ds = lies("src/ansichten/datenschutz.jsx");
    expect(ds).toContain("akt.loeschlauf(kategorien ? wahl : undefined, { bestaetigen: fragBestaetigung })");
    expect(ds).toContain("akt.anonymisiere(zielId, { bestaetigt: true })");
  });
});

describe("FB5-19: Löschvorschau berücksichtigt gesperrte und vorläufige Kategorien", () => {
  it("vorläufige Regel (planerRueckgaengig) zählt nicht als fällig, wird aber als zurückgehalten ausgewiesen", () => {
    const m = basisBetrieb({
      planerRueckgaengig: [{ id: `pu-${"a".repeat(32)}`, ym: "2026-01", vorher: {} }],
    });
    const html = renderToStaticMarkup(h(Datenschutz, { sitz: sitzVon(m), akt: aktLeer }));
    const text = klartext(html);
    expect(text).toContain("0 fällig");
    expect(text).toContain("1 Eintrag durch vorläufige Löschregel zurückgehalten (nicht fällig)");
    expect(text).toContain("Rückgängig-Daten der Planvorschlag-Übernahme");
    expect(text).not.toContain("Alle Aufbewahrungsfristen sind eingehalten.");
  });

  it("gesperrtes Standort-Ergebnis (Stempel unveränderlich) zählt nicht als fällig und meldet Sperre", () => {
    const m = basisBetrieb({
      einstempeln: {
        "p1|2026-08-01": { start: "06:00", ende: "14:00", quelle: "app", ortStart: "Werk", geprueftStart: true, innerhalbStart: true },
      },
    });
    const html = renderToStaticMarkup(h(Datenschutz, { sitz: sitzVon(m), akt: aktLeer }));
    const text = klartext(html);
    expect(text).toContain("0 fällig");
    expect(text).toContain("Nicht ausführbar");
    expect(text).toContain("Stempel-Unveränderlichkeit");
    expect(text).not.toContain("Alle Aufbewahrungsfristen sind eingehalten.");
  });

  it("Plan fällig + gesperrtes Standort-Ergebnis: nur Plan fällig, Knopf ohne Teilweg gesperrt", () => {
    const m = basisBetrieb({
      abweichungen: { "p1|2023-01-10": "F", "p1|2023-01-11": "F" },
      einstempeln: {
        "p1|2026-08-01": { start: "06:00", ende: "14:00", quelle: "app", ortStart: "Werk", geprueftStart: true, innerhalbStart: true },
      },
    });
    const htmlOhneTeil = renderToStaticMarkup(h(Datenschutz, { sitz: sitzVon(m), akt: aktLeer }));
    expect(klartext(htmlOhneTeil)).toContain("2 fällig");
    expect(htmlOhneTeil).toMatch(/<button[^>]*disabled=""[^>]*>Löschlauf ausführen<\/button>/);

    auswertungSchalterSetzen({ loeschlaufKategorien: true });
    const htmlMitTeil = renderToStaticMarkup(h(Datenschutz, { sitz: sitzVon(m), akt: aktLeer }));
    expect(klartext(htmlMitTeil)).toContain("2 fällig");
    expect(klartext(htmlMitTeil)).toContain("Im kontrollierten Server-Löschschritt berücksichtigt: 1 Standort-Ergebnis (STEMPEL_UNVERAENDERLICH");
    expect(klartext(htmlMitTeil)).toContain("(0 fällig; 1 Standort-Ergebnis im Server-Löschschritt)");
    expect(klartext(htmlMitTeil)).toContain("Das Übrige bleibt ausführbar.");
    expect(htmlMitTeil).not.toMatch(/<button[^>]*disabled=""[^>]*>Löschlauf ausführen<\/button>/);
  });

  it("M22-SPLIT-S3-UX: nur Standort-Altlast mit loeschlaufKategorien bleibt über den Server-Löschweg ausführbar", () => {
    const m = basisBetrieb({
      einstempeln: {
        "p1|2026-08-01": { start: "06:00", ende: "14:00", quelle: "app", ortStart: "Werk", geprueftStart: true, innerhalbStart: true },
      },
    });
    auswertungSchalterSetzen({ loeschlaufKategorien: true });
    const html = renderToStaticMarkup(h(Datenschutz, { sitz: sitzVon(m), akt: aktLeer }));
    const text = klartext(html);
    expect(text).toContain("Im kontrollierten Server-Löschschritt berücksichtigt: 1 Standort-Ergebnis (STEMPEL_UNVERAENDERLICH");
    expect(text).toContain("(0 fällig; 1 Standort-Ergebnis im Server-Löschschritt)");
    expect(text).not.toContain("Zurückgehalten (gesperrt, nicht fällig): Standort-Ergebnisse");
    expect(text).not.toContain("Alle Aufbewahrungsfristen sind eingehalten.");
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Löschlauf ausführen<\/button>/);
  });

  it("vorläufig zurückgehaltene Übergaben bei 0 fällig: Prüfhinweis sichtbar, kein falscher Entwarnungstext", () => {
    const m = basisBetrieb({
      uebergaben: [{ id: "u1", datum: "2022-01-10", text: "Synthetischer Eintrag" }],
    });
    const text = klartext(renderToStaticMarkup(h(Datenschutz, { sitz: sitzVon(m), akt: aktLeer })));
    expect(text).toContain("AUFB-UEBERGABE-01");
    expect(text).toContain("Keine ausführbaren Löschungen fällig. Zurückgehaltene Einträge sind oben aufgeführt.");
    expect(text).not.toContain("Alle Aufbewahrungsfristen sind eingehalten.");
  });

  it("ausgeschiedene Person mit eingefrorenem Ist im abgeschlossenen Monat steht unter gesperrt, nicht löschbar", () => {
    const m = basisBetrieb({
      personen: [
        { id: "p1", vorname: "Mara", nachname: "Aktiv", rolle: "mitarbeiter", bereich: "e1" },
        { id: "l1", vorname: "Lukas", nachname: "Leitung", rolle: "leitung", bereich: "ALLE" },
        { id: "p2", vorname: "Vera", nachname: "Gesperrt", rolle: "mitarbeiter", bereich: "e1", austritt: "2020-01-15" },
      ],
      monatsabschluss: { "2020-01": { abgeschlossen: true, am: "2020-02-01T08:00:00.000Z", wer: "l1", lohnexportiert: true } },
      istEingefroren: { "p2|2020-01": { d: "F", std: 7.5, e: 1, nm: ["p2", "Gesperrt", "Vera"] } },
    });
    const html = renderToStaticMarkup(h(Datenschutz, { sitz: sitzVon(m), akt: aktLeer }));
    const text = klartext(html);
    expect(text).toContain("Zurückgehaltene Personen (gesperrt)");
    expect(text).toContain("Gesperrt, Vera");
    expect(text).not.toContain("Einzeln anonymisieren");
    expect(html).not.toMatch(/>Anonymisieren<\/button>/);
  });
});

describe("FB5-19: vorzeitiger Art.-17-Weg respektiert LOESCHWIRKUNG_FREIGEGEBEN=false", () => {
  it("bietet Prüf-Auswahl für Personen vor Fristablauf, kennzeichnet fehlende Freigabe und zeigt keinen Anonymisieren-Knopf", () => {
    const m = basisBetrieb({
      personen: [
        { id: "p1", vorname: "Mara", nachname: "Frisch", rolle: "mitarbeiter", bereich: "e1", austritt: "2026-10-01" },
        { id: "l1", vorname: "Lukas", nachname: "Leitung", rolle: "leitung", bereich: "ALLE" },
      ],
    });
    const html = renderToStaticMarkup(h(Datenschutz, { sitz: sitzVon(m), akt: aktLeer }));
    const text = klartext(html);
    expect(text).toContain("Vorzeitiger Antrag nach Artikel 17 DSGVO");
    expect(text).toContain("Nicht freigegeben");
    expect(text).toContain("es wird nichts geändert oder gelöscht");
    expect(html).toContain('aria-label="Person für vorzeitigen Antrag nach Artikel 17 DSGVO"');
    expect(text).toContain("Frisch, Mara (Austrittsdatum 01.10.2026)");
    expect(text).toContain("Vorzeitigen Antrag prüfen");
    expect(html).not.toMatch(/>Anonymisieren<\/button>/);
  });

  it("W-OP-57: Support-Lesezugriff nur für org.edit und nicht im Demo-Modus", () => {
    const m = basisBetrieb({
      personen: [
        { id: "l1", vorname: "Lukas", nachname: "Leitung", rolle: "leitung", bereich: "ALLE" },
        { id: "p1", vorname: "Mara", nachname: "Mitarbeit", rolle: "mitarbeiter", bereich: "e1" },
        { id: "b1", vorname: "Berta", nachname: "Rat", rolle: "betriebsrat", bereich: "ALLE" },
      ],
    });
    const leitungHtml = renderToStaticMarkup(h(Datenschutz, { sitz: sitzVon(m), akt: aktLeer }));
    /* Die Seiten-h1 liefert App.jsx; Datenschutz samt eingebettetem Supportzugriff darf keine eigene h1 erzeugen. */
    expect((leitungHtml.match(/<h1\b/gi) || []).length, "keine zusätzliche h1 in Datenschutz").toBe(0);
    expect(leitungHtml).toContain("<h2");
    const leitung = klartext(leitungHtml);
    expect(leitung).toContain("Support-Lesezugriff");

    const demo = klartext(renderToStaticMarkup(h(Datenschutz, { sitz: { ...sitzVon(m), demo: true }, akt: aktLeer })));
    expect(demo).not.toContain("Support-Lesezugriff");

    const mitarbeiter = klartext(renderToStaticMarkup(h(Datenschutz, {
      sitz: { rolle: "mitarbeiter", mandant: m, person: m.personen.find((p) => p.id === "p1") },
      akt: aktLeer,
    })));
    expect(mitarbeiter).not.toContain("Support-Lesezugriff");

    const betriebsrat = klartext(renderToStaticMarkup(h(Datenschutz, {
      sitz: { rolle: "betriebsrat", mandant: m, person: m.personen.find((p) => p.id === "b1") },
      akt: aktLeer,
    })));
    expect(betriebsrat).not.toContain("Support-Lesezugriff");

    for (const extra of [
      { nurSicherung: true },
      { intelligence: true },
      { platzhalter: true },
      { rolle: "betreiber" },
    ]) {
      const gesperrt = klartext(renderToStaticMarkup(h(Datenschutz, {
        sitz: { ...sitzVon(m), ...extra },
        akt: aktLeer,
      })));
      expect(gesperrt, JSON.stringify(extra)).not.toContain("Support-Lesezugriff");
    }
  });
});

describe("FB5-19: aktionenAusgaben nutzt übergebenes async bestaetigen ohne window.confirm()", () => {
  it("lokaler Löschlauf: ignoriert planerRueckgaengig, nutzt async bestaetigen, blockiert Doppelaufruf", async () => {
    vi.resetModules();
    vi.doMock("../src/speicher.js", () => ({
      teilwegAktiv: () => false,
      zugangsdaten: () => ({ rolle: "leitung" }),
      naechstesSpeichernVoll: () => {},
    }));
    const confirmFehler = vi.fn(() => { throw new Error("window.confirm darf nicht aufgerufen werden"); });
    vi.stubGlobal("window", { confirm: confirmFehler });
    const { aktionenAusgaben } = await import("../src/app/aktionen/ausgaben.js");

    const mStart = basisBetrieb({
      abweichungen: { "p1|2023-01-10": "F" },
      planerRueckgaengig: [{ id: `pu-${"b".repeat(32)}`, ym: "2026-01", vorher: {} }],
    });
    const ref = { current: { session: { mandantId: "m1", personId: "l1" }, mandanten: [mStart] } };
    const meldungen = [];
    const protokolle = [];
    const mUpd = (fn, text) => {
      protokolle.push(text);
      ref.current = { ...ref.current, mandanten: ref.current.mandanten.map((x) => (x.id === "m1" ? fn(x) : x)) };
    };
    const akt = aktionenAusgaben({ ref, mUpd, melde: (t) => meldungen.push(t), setAusgabe: () => {}, ym: "2026-12" });

    let loesen;
    const bestaetigen = vi.fn(() => new Promise((r) => { loesen = r; }));
    const lauf1 = akt.loeschlauf(undefined, { bestaetigen });
    const lauf2 = akt.loeschlauf(undefined, { bestaetigen });
    expect(lauf2).toBeUndefined();
    expect(meldungen).toContain("Der Löschlauf läuft bereits.");
    expect(bestaetigen).toHaveBeenCalledTimes(1);
    expect(bestaetigen.mock.calls[0][1]).toMatchObject({ titel: "Löschlauf bestätigen", gefahr: true });
    expect(bestaetigen.mock.calls[0][0]).not.toContain("Rückgängig");

    loesen(false);
    await lauf1;
    expect(protokolle).toEqual([]);
    expect(ref.current.mandanten[0].abweichungen["p1|2023-01-10"]).toBe("F");

    const lauf3 = akt.loeschlauf(undefined, { bestaetigen: async () => true });
    await lauf3;
    expect(ref.current.mandanten[0].abweichungen["p1|2023-01-10"]).toBeUndefined();
    expect(ref.current.mandanten[0].planerRueckgaengig).toHaveLength(1);
    expect(confirmFehler).not.toHaveBeenCalled();
    vi.doUnmock("../src/speicher.js");
  });

  it("Server-Löschlauf und anonymisiere nutzen async bestaetigen ohne window.confirm()", async () => {
    vi.resetModules();
    const loeschlaufServer = vi.fn(async (r) => (r.vorschau
      ? { status: 200, daten: { faellig: true, bericht: "1 Plan- oder Zeiteintrag zu löschen.", kennung: "a".repeat(32), zahlen: {} } }
      : { status: 200, daten: { ausgefuehrt: true, bericht: "1 Plan- oder Zeiteintrag gelöscht." } }));
    vi.doMock("../src/speicher.js", () => ({
      teilwegAktiv: () => true,
      zugangsdaten: () => ({ rolle: "leitung" }),
      schreibenAbschliessen: async () => {},
      schreibenAusstehend: () => false,
      ausstehend: () => false,
      neuLadenPflichtSetzen: () => {},
      loeschlaufServer,
    }));
    const confirmFehler = vi.fn(() => { throw new Error("window.confirm darf nicht aufgerufen werden"); });
    vi.stubGlobal("window", { confirm: confirmFehler });
    const { aktionenAusgaben } = await import("../src/app/aktionen/ausgaben.js");

    const mStart = basisBetrieb();
    const ref = { current: { session: { mandantId: "m1", personId: "l1" }, mandanten: [mStart] } };
    const mUpd = (fn) => {
      ref.current = { ...ref.current, mandanten: ref.current.mandanten.map((x) => (x.id === "m1" ? fn(x) : x)) };
    };
    const akt = aktionenAusgaben({ ref, mUpd, melde: () => {}, serverstandNachladen: async () => {}, setAusgabe: () => {}, ym: "2026-12" });

    expect(await akt.loeschlauf(undefined, { bestaetigen: async () => false })).toEqual({ ergebnis: "abgebrochen" });
    expect(loeschlaufServer).toHaveBeenCalledTimes(1);
    expect(await akt.loeschlauf(undefined, { bestaetigen: async () => true })).toEqual({ ergebnis: "ausgefuehrt" });
    expect(loeschlaufServer).toHaveBeenCalledTimes(3);

    await akt.anonymisiere("p1", { bestaetigen: async () => false });
    expect(ref.current.mandanten[0].personen.find((p) => p.id === "p1").anonym).toBeUndefined();
    await akt.anonymisiere("p1", { bestaetigen: async () => true });
    expect(ref.current.mandanten[0].personen.find((p) => p.id === "p1").anonym).toBe(true);
    expect(confirmFehler).not.toHaveBeenCalled();
    vi.doUnmock("../src/speicher.js");
  });
});
