/* ==========================================================================
   W14-C — Verhaltensprüfungen der P1-Kernabläufe:
     1. Personal / Austritt / Wiedereintritt / Lohnfreigabe
     2. Standorte & Einheiten (Löschschutz Client + Server, impliziter erster Standort, Eintritt fehlt)
     3. Qualifikationen, Nachweise, Kompetenzen, Einarbeitung (Archivfilter, veraltete Daten, R-02 org.edit)
     4. Lohnausgabe, Lohnvorbereitung, Zuschlagsbasis & DATEV-Export
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";

import { lohnfreigabeAusGespeichert } from "../server/lib/lohnfreigabe-person.mjs";
import { wiedereintrittPerson } from "../server/lib/beschaeftigung.mjs";
import { zusammenfuehren } from "../server/lib/rechte.mjs";
import { zuschlagsbasisSetzen, arbeitszeitAnteil } from "../server/lib/zuschlagsbasis.mjs";
import { qualMatrix, nachweisVerlauf, einarbeitungLage, nachweisLage } from "../src/lib/fachlogik.js";
import { lohnDateiPruefung, lohnLayoutDatei } from "../src/lib/lohn-layouts.js";
import { lohnSchalterSetzen } from "../src/lib/lohn-schalter.js";
import { aktionenPlan } from "../src/app/aktionen/plan.js";
import { aktionenStammdaten } from "../src/app/aktionen/stammdaten.js";
import { aktionenBetrieb } from "../src/app/aktionen/betrieb.js";
import { aktionenBranchen } from "../src/app/aktionen/branchen.js";
import { aktionenBegleitung } from "../src/app/aktionen/begleitung.js";
import { neuePersonFormular } from "../src/ansichten/personal.jsx";
import { akteEntwurfOffen } from "../src/ansichten/personalakte.jsx";
import { Nachweise } from "../src/ansichten/nachweise.jsx";
import { Kompetenzen } from "../src/ansichten/kompetenzen.jsx";
import { Lohnausgabe } from "../src/ansichten/lohnausgabe.jsx";

const basisBetrieb = (extra = {}) => ({
  id: "m1",
  name: "Pflegezentrum Nord",
  branche: "pflege",
  einheitLabel: "Wohnbereich",
  bundesland: "BE",
  zyklus: { wochen: 2, tage: ["F", "S", "N", "-", "-", "-", "-", "F", "S", "N", "-", "-", "-", "-"] },
  anker: "2026-01-05",
  standorte: [{ id: "st1", name: "Nord" }, { id: "st2", name: "Süd" }],
  einheiten: [{ id: "e1", name: "WB 1", versatz: 0, farbe: "#2563eb" }],
  dienstarten: [
    { id: "F", name: "Früh", kurz: "F", beginn: "06:00", ende: "14:00", pause: 30, form: "regel", mindestQual: { q1: 2 } },
    { id: "ALT", name: "Alt", kurz: "A", beginn: "06:00", ende: "14:00", pause: 30, form: "regel", archiviert: true, mindestQual: { q1: 9 } },
  ],
  qualifikationen: [{ id: "q1", name: "Exam. Pflege", kurz: "PF", farbe: "#059669", gueltigMonate: 24, nachweisPflicht: true }],
  personen: [
    { id: "l1", vorname: "Lena", nachname: "Leitung", rolle: "leitung", status: "aktiv", eintritt: "2024-01-01", austritt: null,
      bereich: "ALLE", zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }], qualifikationen: ["q1"], qualNachweise: [],
      wochenstunden: 40, urlaubsanspruch: 30, personalnummer: "1001" },
    { id: "p1", vorname: "Paul", nachname: "Planer", rolle: "planer", status: "aktiv", eintritt: "2024-01-01", austritt: null,
      bereich: "ALLE", zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }], qualifikationen: ["q1"], qualNachweise: [],
      wochenstunden: 40, urlaubsanspruch: 30, personalnummer: "1002" },
    { id: "m1p", vorname: "Mara", nachname: "Mitarbeit", rolle: "mitarbeiter", status: "aktiv", eintritt: "2024-01-01", austritt: null,
      bereich: "e1", zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }], qualifikationen: ["q1"], qualNachweise: [],
      wochenstunden: 40, urlaubsanspruch: 30, personalnummer: "1003" },
  ],
  abwesenheiten: [],
  abweichungen: {},
  erfassung: {},
  einstempeln: {},
  monatsabschluss: {},
  einstellungen: { sollWochenstunden: 40, nachtStart: "23:00", nachtEnde: "06:00" },
  ...extra,
});

const machCtx = (m, rolle = "leitung", person = m.personen[0]) => {
  const ref = { current: { mandanten: [m], session: { mandantId: m.id, personId: person ? person.id : null } } };
  const meldungen = [];
  const aufrufe = [];
  const mUpd = (fn, titel) => {
    aufrufe.push(titel);
    const neu = fn(ref.current.mandanten[0]);
    ref.current.mandanten = [neu];
    return neu;
  };
  const sitz = { rolle, zugangRolle: rolle, mandant: ref.current.mandanten[0], person, db: { tarife: [] } };
  return { ref, meldungen, aufrufe, get: () => ref.current.mandanten[0],
    k: { sitz, ref, mUpd, melde: (t) => meldungen.push(t), setAusgabe: () => {}, setImp: () => {}, serverstandNachladen: async () => null } };
};

const lies = (rel) => readFileSync(path.join(process.cwd(), rel), "utf8");

describe("W14-C 1: Personal, Austritt, Wiedereintritt & Lohnfreigabe", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-18T10:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("lohnfreigabeAusGespeichert: geleerter wirksamer Austritt lässt das Einzelrecht entfallen; künftiger Austritt erhält es", () => {
    const recht = { rolle: "planer", am: "2026-01-10T08:00:00.000Z", kennung: "lf-0123456789abcdef01234567", buch: "gen1" };
    const alt = basisBetrieb({
      personen: [
        { ...basisBetrieb().personen[1], austritt: "2026-06-30", lohnfreigabe: recht, angelegtAm: "2025-01-01T00:00:00.000Z" },
      ],
    });
    const neu = { ...alt, personen: [{ ...alt.personen[0], austritt: null }] };
    const nachher = lohnfreigabeAusGespeichert(alt, neu, { am: "2026-12-18T10:00:00.000Z" });
    expect(nachher.personen[0].lohnfreigabe).toBeUndefined();
    expect(nachher.personen[0].angelegtAm).toBe("2026-12-18T10:00:00.000Z");
    expect(nachher.lohnfreigabeVerlauf).toEqual([
      { aktion: "entfallen", person: "p1", am: "2026-12-18T10:00:00.000Z", grund: "austritt" },
    ]);

    const altZukunft = basisBetrieb({
      personen: [{ ...basisBetrieb().personen[1], austritt: "2027-03-31", lohnfreigabe: recht, angelegtAm: "2025-01-01T00:00:00.000Z" }],
    });
    const nachZukunft = lohnfreigabeAusGespeichert(altZukunft, { ...altZukunft, personen: [{ ...altZukunft.personen[0], austritt: "" }] },
      { am: "2026-12-18T10:00:00.000Z" });
    expect(nachZukunft.personen[0].lohnfreigabe).toEqual(recht);
    expect(nachZukunft.personen[0].angelegtAm).toBe("2026-12-18T10:00:00.000Z");

    /* Wiedereintritt wechselt auf mitarbeiter → Einzelrecht entfällt mit grund „rolle“. */
    const we = wiedereintrittPerson(alt.personen[0], { ab: "2026-08-01", einheitId: "e1" });
    const nachWe = lohnfreigabeAusGespeichert(alt, { ...alt, personen: [we] }, { am: "2026-12-18T10:00:00.000Z" });
    expect(nachWe.personen[0].lohnfreigabe).toBeUndefined();
    expect(nachWe.lohnfreigabeVerlauf[0]).toMatchObject({ aktion: "entfallen", person: "p1", grund: "rolle" });
  });

  it("setzeRolle & setzeAustritt: Null-Schutz, Leerzeichen-Rücknahme und ruhende/anonyme Leitungen", () => {
    const m = basisBetrieb({
      personen: [
        ...basisBetrieb().personen,
        { id: "l2", vorname: "Ralf", nachname: "Ruhend", rolle: "leitung", status: "aktiv", zugangRuht: true, eintritt: "2024-01-01", austritt: null, zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }] },
      ],
    });
    const ctx = machCtx(m);
    const akt = aktionenPlan(ctx.k);

    /* Unbekannte Person darf nicht abstürzen. */
    expect(() => akt.setzeRolle("gibt-es-nicht", "mitarbeiter")).not.toThrow();
    /* l2 ruht → l1 ist die einzige aktive Leitung und darf nicht herabgestuft werden. */
    akt.setzeRolle("l1", "planer");
    expect(ctx.get().personen.find((p) => p.id === "l1").rolle).toBe("leitung");
    expect(ctx.meldungen.at(-1)).toMatch(/letzte Zugang mit Organisationsleitung/);

    /* Leerzeichen ohne vorhandenen Austritt lösen keinen Speichervorgang aus. */
    const davor = ctx.aufrufe.length;
    akt.setzeAustritt("m1p", "   ");
    expect(ctx.aufrufe.length).toBe(davor);

    /* l2 ruht → Austritt für l1 wird blockiert. */
    akt.setzeAustritt("l1", "2027-01-31");
    expect(ctx.get().personen.find((p) => p.id === "l1").austritt).toBeNull();
    expect(ctx.meldungen.at(-1)).toMatch(/letzte Organisationsleitung/);
  });

  it("neuePersonFormular & akteEntwurfOffen: robust ohne Einheiten/Abwesenheiten/Zugehörigkeit", () => {
    const f = neuePersonFormular({ einheiten: [], einstellungen: { sollWochenstunden: 38.5 } });
    expect(f.einheitId).toBe("");
    expect(() => akteEntwurfOffen({ abwesenheiten: null }, { id: "p1", eintritt: "2024-01-01", zugehoerigkeit: null },
      { form: { art: "urlaub", von: "2026-12-18", bis: "2026-12-18" }, vers: { einheitId: "", ab: "" }, eintrittRoh: "" }, "2026-12-18")).not.toThrow();
  });

  it("Wiedereintritt besitzt Doppelklick- und try/finally-Schutz", () => {
    const q = lies("src/ansichten/personalakte.jsx");
    expect(q).toMatch(/if \(laeuft\) return;/);
    expect(q).toMatch(/finally \{\s*setLaeuft\(false\);/);
  });
});

describe("W14-C 2: Standorte & Einheiten Löschschutz (Client & Server)", () => {
  afterEach(() => { vi.useRealTimers(); });

  it("loescheStandort schützt impliziten ersten Standort und den letzten Standort", () => {
    const m = basisBetrieb(); // e1 hat keine standortId → gehört implizit zu st1!
    const ctx = machCtx(m);
    const akt = aktionenStammdaten(ctx.k);

    akt.loescheStandort("st1");
    expect(ctx.get().standorte.map((s) => s.id)).toEqual(["st1", "st2"]);
    expect(ctx.meldungen.at(-1)).toMatch(/1 Einheiten/);

    /* Unbenutzter zweiter Standort lässt sich entfernen. */
    akt.loescheStandort("st2");
    expect(ctx.get().standorte.map((s) => s.id)).toEqual(["st1"]);

    /* Letzter Standort bleibt geschützt. */
    akt.loescheStandort("st1");
    expect(ctx.get().standorte.map((s) => s.id)).toEqual(["st1"]);
    expect(ctx.meldungen.at(-1)).toMatch(/mindestens einen Standort/);
  });

  it("Server zusammenfuehren: lehnt Entfernen eines benutzten (auch implizit) oder letzten Standorts ab", () => {
    const alt = basisBetrieb();
    const sitz = { rolle: "leitung", person: "l1", mandant: "m1" };

    /* Impliziter Bezug: e1 ohne standortId gehört zu st1. */
    const r1 = zusammenfuehren({ mandanten: [alt] }, { mandanten: [{ ...alt, standorte: [{ id: "st2", name: "Süd" }] }] }, sitz);
    expect(r1.verweigert).toMatch(/Standort Nord/);

    /* Letzter Standort darf nicht entfernt werden. */
    const altEin = basisBetrieb({ standorte: [{ id: "st1", name: "Nord" }], einheiten: [{ id: "e1", name: "WB 1", standortId: "st1" }] });
    const r2 = zusammenfuehren({ mandanten: [altEin] }, { mandanten: [{ ...altEin, standorte: [] }] }, sitz);
    expect(r2.verweigert).toMatch(/mindestens einen Standort/);

    /* Unbenutzter st2 darf entfernt werden. */
    const r3 = zusammenfuehren({ mandanten: [alt] }, { mandanten: [{ ...alt, standorte: [{ id: "st1", name: "Nord" }] }] }, sitz);
    expect(r3.verweigert).toBeUndefined();
    expect(r3.mandanten[0].standorte.map((s) => s.id)).toEqual(["st1"]);
  });

  it("loescheEinheit blockiert Einheit mit Person ohne Eintrittsdatum; neueEinheit vermeidet NaN", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-18T10:00:00Z"));
    const m = basisBetrieb({
      einheiten: [
        { id: "e1", name: "WB 1", versatz: 0, farbe: "#2563eb" },
        { id: "e2", name: "WB 2", versatz: 1, farbe: "#059669" },
      ],
      personen: [
        ...basisBetrieb().personen,
        { id: "neu1", vorname: "Nora", nachname: "Neu", rolle: "mitarbeiter", status: "aktiv", eintritt: null, austritt: null,
          zugehoerigkeit: [{ ab: null, einheitId: "e2" }], qualifikationen: [] },
      ],
      zyklus: { wochen: 0, tage: [] },
    });
    const ctx = machCtx(m);
    const akt = aktionenBetrieb(ctx.k);

    akt.loescheEinheit("e2");
    expect(ctx.get().einheiten.map((e) => e.id)).toEqual(["e1", "e2"]);
    expect(ctx.meldungen.at(-1)).toMatch(/eine Person zugeordnet/);

    akt.neueEinheit();
    const dritte = ctx.get().einheiten[2];
    expect(Number.isNaN(dritte.versatz)).toBe(false);
  });
});

describe("W14-C 3: Qualifikationen, Nachweise, Kompetenzen, Einarbeitung (R-02)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-18T10:00:00Z"));
  });
  afterEach(() => { vi.useRealTimers(); });

  it("qualMatrix ignoriert archivierte Dienstarten; nachweisVerlauf ignoriert gelöschte/abgelegte Nachweise", () => {
    const m = basisBetrieb({
      personen: [
        { ...basisBetrieb().personen[0], qualNachweise: [
          { qualId: "q1", ablauf: "2027-01-15" },
          { qualId: "geloescht", ablauf: "2027-01-20" },
        ] },
        { ...basisBetrieb().personen[1], qualifikationen: [], qualNachweise: [
          { qualId: "q1", ablauf: "2027-01-25" },
        ] },
      ],
    });
    const qm = qualMatrix(m);
    /* ALT ist archiviert (mindestQual q1: 9), aktiv gilt nur F (mindestQual q1: 2). */
    expect(qm.spalten[0].bedarf).toBe(2);
    const verlauf = nachweisVerlauf(m, 3);
    const jan = verlauf.find((x) => x.ym === "2027-01");
    expect(jan.anzahl).toBe(1);
  });

  it("einarbeitungLage filtert abgelaufene Einträge sowie ausgetretene/anonymisierte Personen", () => {
    const m = basisBetrieb({
      personen: [
        ...basisBetrieb().personen,
        { id: "ex", vorname: "Eva", nachname: "Ex", rolle: "mitarbeiter", status: "aktiv", eintritt: "2025-01-01", austritt: "2026-10-01",
          zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }], qualifikationen: [] },
        { id: "an", vorname: "Anon", nachname: "Person", anonym: true, rolle: "mitarbeiter", status: "aktiv", eintritt: "2025-01-01", austritt: null,
          zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }], qualifikationen: [] },
      ],
      einarbeitung: [
        { personId: "m1p", mentorId: "p1", von: "2026-01-01", bis: "2026-02-01", ziel: "alt" },
        { personId: "ex", mentorId: "p1", von: "2026-12-01", bis: "2027-01-31", ziel: "ausgetreten" },
        { personId: "an", mentorId: "p1", von: "2026-12-01", bis: "2027-01-31", ziel: "anonym" },
        { personId: "m1p", mentorId: "p1", von: "2026-12-10", bis: "2027-01-31", ziel: "laufend" },
      ],
    });
    const lage = einarbeitungLage(m, "2026-12-18", "2027-03-18");
    expect(lage).toHaveLength(1);
    expect(lage[0].ziel).toBe("laufend");
  });

  it("neueEinarbeitung, speichereAufgabe, speichereKompetenz und setzeKompetenz prüfen Grenzen/Null", () => {
    const m = basisBetrieb({ aufgaben: [], kompetenzen: [] });
    const ctx = machCtx(m, "leitung", null); // sitz.person === null
    const beg = aktionenBegleitung(ctx.k);
    const br = aktionenBranchen(ctx.k);

    beg.neueEinarbeitung({ personId: "p1", mentorId: "p1", von: "2026-12-18", bis: "2027-01-18", ziel: "selbst" });
    beg.neueEinarbeitung({ personId: "p1", mentorId: "m1p", von: "2026-12-20", bis: "2026-12-10", ziel: "verdreht" });
    beg.neueEinarbeitung({ personId: "p1", mentorId: "m1p", von: "2026-12-18", bis: "2027-01-18", ziel: "eins" });
    beg.neueEinarbeitung({ personId: "p1", mentorId: "m1p", von: "2026-12-18", bis: "2027-01-25", ziel: "doppelt" });
    expect(ctx.get().einarbeitung).toHaveLength(1);
    expect(ctx.meldungen.at(-1)).toMatch(/bereits eine Einarbeitung/);

    br.speichereAufgabe({ name: "   ", grundlage: "§ 4 PflBG" });
    br.speichereKompetenz({ name: "   ", art: "taetigkeit" });
    expect(ctx.get().aufgaben).toHaveLength(0);
    expect(ctx.get().kompetenzen).toHaveLength(0);

    br.speichereKompetenz({ id: "k1", name: "Beatmung", art: "taetigkeit" });
    expect(() => br.setzeKompetenz("p1", "k1", true)).not.toThrow();
    expect(ctx.get().personen.find((p) => p.id === "p1").kompetenzNachweise).toHaveLength(1);
    expect("befaehigtePerson" in ctx.get().kompetenzen[0]).toBe(false);
  });

  it("FB3-01: speichereKompetenz erhält, validiert und entfernt befaehigtePerson (§ 2 Abs. 6 BetrSichV)", () => {
    const m = basisBetrieb({ kompetenzen: [] });
    const ctx = machCtx(m, "leitung", "p1");
    const br = aktionenBranchen(ctx.k);

    // Anlegen mit befaehigtePerson: true
    br.speichereKompetenz({ id: "km1", name: "Prüfung Kran", art: "geraet", betriebsmittelId: "bm1", befaehigtePerson: true, wiederholungMonate: 12 });
    expect(ctx.get().kompetenzen[0].befaehigtePerson).toBe(true);

    // Bearbeiten mit befaehigtePerson: true (wie UI-Dialog)
    br.speichereKompetenz({ ...ctx.get().kompetenzen[0], name: "Prüfung Kran Halle 2" });
    expect(ctx.get().kompetenzen[0]).toMatchObject({ id: "km1", name: "Prüfung Kran Halle 2", befaehigtePerson: true });

    // Bearbeiten ohne Feld im Payload erhält bisherigen Wert
    br.speichereKompetenz({ id: "km1", name: "Prüfung Kran Halle 3", art: "geraet", betriebsmittelId: "bm1", wiederholungMonate: 12 });
    expect(ctx.get().kompetenzen[0].befaehigtePerson).toBe(true);

    // Ungültiger Typ wird abgewiesen und überschreibt bestehenden Wert nicht
    br.speichereKompetenz({ id: "km1", name: "Prüfung Kran", art: "geraet", betriebsmittelId: "bm1", befaehigtePerson: "ja" });
    expect(ctx.get().kompetenzen[0].befaehigtePerson).toBe(true);
    expect(ctx.meldungen.at(-1)).toMatch(/befähigte Person/);

    // Explizites Zurücksetzen auf false bleibt als boolean false erhalten
    br.speichereKompetenz({ id: "km1", name: "Bedienung Kran", art: "geraet", betriebsmittelId: "bm1", befaehigtePerson: false });
    expect(ctx.get().kompetenzen[0].befaehigtePerson).toBe(false);

    // Explizites Entfernen (null) löscht den Schlüssel vollständig statt null zu speichern
    br.speichereKompetenz({ id: "km1", name: "Gerät allgemein", art: "geraet", betriebsmittelId: "bm1", befaehigtePerson: null });
    expect("befaehigtePerson" in ctx.get().kompetenzen[0]).toBe(false);

    // Normale Kompetenz ohne Feld bekommt keinen befaehigtePerson-Schlüssel (altmodul-schreiben.js)
    br.speichereKompetenz({ id: "kn1", name: "Einweisung", art: "taetigkeit" });
    expect("befaehigtePerson" in ctx.get().kompetenzen.find((x) => x.id === "kn1")).toBe(false);
  });

  it("R-02: Qualifikationskatalog bleibt serverseitig org.edit (Planung wird abgewiesen)", () => {
    const alt = basisBetrieb();
    const neu = { ...alt, qualifikationen: [...alt.qualifikationen, { id: "q2", name: "Neu", kurz: "N" }] };
    const r = zusammenfuehren({ mandanten: [alt] }, { mandanten: [neu] }, { rolle: "planer", person: "p1", mandant: "m1" });
    expect(r.verweigert).toBeTruthy();
  });

  it("Nachweise, nachweisLage und Kompetenzen rendern ohne Absturz bei fehlenden Feldern", () => {
    const m = basisBetrieb({
      personen: [{ id: "p1", vorname: undefined, nachname: "Test", rolle: "mitarbeiter", status: "aktiv", eintritt: "2024-01-01", austritt: null,
        zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }], qualifikationen: undefined,
        kompetenzNachweise: [{ kompetenzId: "k1", ab: "2026-01-01", bis: null, zurueckgenommen: null }] }],
      kompetenzen: [{ id: "k1", name: "Gerät", art: "taetigkeit" }],
    });
    expect(() => nachweisLage(m)).not.toThrow();
    const sitz = { rolle: "leitung", mandant: m, person: null, db: { tarife: [] } };
    expect(renderToStaticMarkup(h(Nachweise, { sitz, akt: {} }))).toContain("Nachweise");
    expect(renderToStaticMarkup(h(Kompetenzen, { sitz, akt: {}, startOffen: "k1" }))).toContain("Test");
  });
});

describe("W14-C 4: Lohnausgabe, Lohnvorbereitung, Zuschlagsbasis & DATEV-Export", () => {
  const ausgaben = [];
  beforeEach(() => {
    ausgaben.length = 0;
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-18T10:00:00Z"));
    vi.stubGlobal("URL", { createObjectURL: () => "blob:test", revokeObjectURL: () => {} });
    vi.stubGlobal("document", {
      createElement: () => ({ click() {}, setAttribute() {}, style: {} }),
      body: { appendChild() {}, removeChild() {} },
    });
  });
  afterEach(() => {
    lohnSchalterSetzen({});
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("Lohnausgabe kennzeichnet Mehrarbeit als (Zuwachs) statt (Kontostand) und meldet Leerzeichen-Personalnummer", () => {
    lohnSchalterSetzen({ mehrarbeitWahl: true });
    const m = basisBetrieb({
      lohnarten: {
        nacht: { nr: "1400", text: "Nachtzuschlag", quelle: "Lohnbüro" },
        mehrarbeit: { nr: "1200", text: "Mehrarbeit", form: "zuwachs", quelle: "Lohnbüro" },
      },
      personen: [
        { ...basisBetrieb().personen[0], personalnummer: "   ", wochenstunden: 1, stundenuebertrag: 10 },
        { ...basisBetrieb().personen[1], personalnummer: "1002", wochenstunden: 1, stundenuebertrag: 10 },
      ],
      abweichungen: { "l1|2026-11-02": "F", "p1|2026-11-02": "F" },
    });
    const sitz = { rolle: "leitung", zugangRolle: "leitung", mandant: m, person: m.personen[0], db: { tarife: [] } };
    const html = renderToStaticMarkup(h(Lohnausgabe, { sitz, ym: "2026-11", akt: {} }));
    expect(html).toContain("ohne Personalnummer");
    expect(html).toContain("Mehrarbeit (Zuwachs, vorläufig)");
    expect(html).not.toContain("Mehrarbeit (Kontostand");
  });

  it("exportDATEV zeigt Formatfehler auch beim Standard-Layout in der Rückfrage", () => {
    const m = basisBetrieb({
      personen: [{ ...basisBetrieb().personen[0], personalnummer: "" }],
      abweichungen: { "l1|2026-11-02": "F" },
      stundenuebertrag: 0,
    });
    m.personen[0].stundenuebertrag = 5;
    const fragen = [];
    vi.stubGlobal("window", { confirm: (t) => { fragen.push(String(t)); return false; } });
    const ctx = machCtx(m);
    aktionenStammdaten(ctx.k).exportDATEV("2026-11", { layout: "standard" });
    expect(fragen).toHaveLength(1);
    expect(fragen[0]).toContain("Formatprüfung (Standard)");
    expect(fragen[0]).toContain("ohne Personalnummer");
  });

  it("Leermonat und Formel-Injection in CSV bleiben sicher; Zuschlagsbasis weist fehlenden Tarifbeleg ab", () => {
    const leer = basisBetrieb({ personen: [] });
    expect(lohnDateiPruefung(leer, "2026-11", "standard").befunde.some((b) => b.code === "leer")).toBe(true);

    const inj = basisBetrieb({
      personen: [{ ...basisBetrieb().personen[0], nachname: "=CMD|'/C calc'!A0", stundenuebertrag: 5 }],
    });
    const datei = lohnLayoutDatei(inj, "2026-11", "punkt");
    expect(datei.text).toContain("'=CMD|'/C calc'!A0");

    expect(arbeitszeitAnteil(480, -10)).toBe(1);
    expect(arbeitszeitAnteil(480, 999)).toBe(0);
    expect(arbeitszeitAnteil(0, 30)).toBe(1);

    const zbNein = zuschlagsbasisSetzen(basisBetrieb(), { zuschlagsbasis: { nacht: { basis: "tarif", rechnet: "arbeitszeit", quelle: "x", fundstelle: "" } } },
      { personId: "l1", name: "Lena", rolle: "leitung" }, new Date("2026-12-18T10:00:00Z"));
    expect(zbNein.status).toBe(422);
  });

  it("lohnvorbereitung.jsx schützt alle vier Speicherwege gegen Doppelklick und hängendes laeuft", () => {
    const q = lies("src/komponenten/lohnvorbereitung.jsx");
    expect(q.match(/disabled=\{laeuft\}/g)).toHaveLength(3);
    expect(q.match(/finally \{/g).length).toBeGreaterThanOrEqual(4);
    expect(q).toContain("if (laeuft || !akt || !akt.lohnfreigabeRechtSetzen) return;");
  });
});
