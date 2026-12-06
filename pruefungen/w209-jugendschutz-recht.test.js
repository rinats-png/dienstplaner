/* ==========================================================================
   W209 Teil 2 (N-08 b, Betreiberentscheidung 06.12.2026): `jugendschutz.mehrschichtig` legen nur die Leitung (org.edit) und der
   Betreiber fest oder ändern es; die Planung sieht den Wert und die Prüfung berücksichtigt ihn, sie ändert ihn nicht.
   Ersetzt die Nutzerentscheidung vom 03.11. (STATUS.md:483; Pins in abnahme-a-b.test.js und nachpruefung-wp11.test.js mit Begründung).
   R1 Voll-PUT: Planung, Schichtverantwortung, Beschäftigte — Änderung wirkungslos, Wert und Herkunft bleiben; Leitung ändert.
   R2 Einheitsumfang (Kette des PUT): die Schichtverantwortung ändert nichts (der Teilweg: w209-jugendschutz-schreibweg G3).
   R3 Betreiberweg: hat keinen Weg zu den Einstellungen und bekommt keinen (keine Erweiterung von Zugriffsrechten).
   R4 Die Planung sieht den Wert (Sicht).
   R5 Protokoll: jugendschutzProtokollZeilen — nur bei Änderung, nur Wert und Richtung, ohne Person; fehlend = aus.
   R6 Schreibwege: PUT /api/bestand und Wiederherstellung rufen das Protokoll; der Import schreibt `einstellungen` nicht;
      die Wiederherstellung ist der Leitung vorbehalten (kein Weg, auf dem die Planung den Wert über einen Umweg setzt).
   Synthetische Daten.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { bestandFuerRolle, zusammenfuehren, jugendschutzProtokollZeilen } from "../server/lib/rechte.mjs";
import { WIEDERHERSTELLEN_ROLLEN } from "../server/lib/sicherungen.mjs";

const kopie = (x) => JSON.parse(JSON.stringify(x));
const person = (id, rolle, einheit) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit, status: "aktiv",
  geburtstag: "1980-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }] });
const SITZ = {
  PL: { rolle: "planer", person: "p1", betrieb: 0 }, LT: { rolle: "leitung", person: "l1", betrieb: 0 },
  SV: { rolle: "subplaner", person: "s1", betrieb: 0 }, MA: { rolle: "mitarbeiter", person: "a1", betrieb: 0 },
  BE: { rolle: "betreiber", person: null, betrieb: 0 },
};
const g = (jugend) => ({ version: 1, stand: 1, mandanten: [{ id: "m1", einheiten: [{ id: "e1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }], zyklus: { tage: ["F", "-"] }, anker: "2026-01-05",
  qualifikationen: [], einstellungen: { ruhezeit: 11, maxFolge: 6, ...(jugend ? { jugendschutz: jugend } : {}) },
  personen: [person("a1", "mitarbeiter", "e1"), person("s1", "subplaner", "e1"), person("p1", "planer", "ALLE"),
    person("l1", "leitung", "ALLE")],
  abweichungen: {}, nachrichten: [], anfragen: [], abwesenheiten: [], bestaetigungen: [] }] });
const GESETZT = { mehrschichtig: true, geaendertAm: "2026-10-01T10:00:00.000Z", geaendertVon: "l1" };
const schreiben = (gg, r, aendern) => {
  const s = kopie(bestandFuerRolle(gg, SITZ[r]));
  aendern(s.mandanten[0]);
  return zusammenfuehren(gg, s, SITZ[r]);
};
const wert = (erg) => erg && erg.mandanten && erg.mandanten[0].einstellungen.jugendschutz;

describe("W209 N-08 b: wer jugendschutz.mehrschichtig ändert", () => {
  it("R1 ohne Wert: nur die Leitung setzt ihn; andere Rollen bleiben wirkungslos", () => {
    const versuch = (r) => schreiben(g(), r, (m) => { m.einstellungen = { ...(m.einstellungen || {}), jugendschutz: { mehrschichtig: true } }; });
    /* Planung: Speichern geht durch, der Wert nicht. Schichtverantwortung und Beschäftigte: die Kette weist Änderungen an
       Einstellungen insgesamt ab (kein Speichern, nichts gesetzt). */
    const pl = versuch("PL");
    expect(pl.verweigert).toBeFalsy();
    expect(wert(pl)).toBeUndefined();
    expect(versuch("SV").verweigert).toMatch(/einstellungen/);
    expect(wert(versuch("MA"))).toBeUndefined();   // Beschäftigte schreiben hier nicht (kein Schreibumfang)
    const lt = schreiben(g(), "LT", (m) => { m.einstellungen.jugendschutz = { mehrschichtig: true }; });
    expect(wert(lt)).toMatchObject({ mehrschichtig: true, geaendertVon: "l1" });
  });
  it("R1b mit Wert: Planung kann ihn weder aus- noch umschalten noch löschen; Herkunft bleibt", () => {
    const aus = [{ mehrschichtig: false }, null, { mehrschichtig: true, geaendertVon: "p1", geaendertAm: "2030-01-01T00:00:00.000Z" }];
    for (const neu of aus) {
      const e = schreiben(g(GESETZT), "PL", (m) => { if (neu === null) delete m.einstellungen.jugendschutz; else m.einstellungen.jugendschutz = neu; });
      expect(e.verweigert, JSON.stringify(neu)).toBeFalsy();
      expect(wert(e), JSON.stringify(neu)).toEqual(GESETZT);
    }
    const lt = schreiben(g(GESETZT), "LT", (m) => { m.einstellungen.jugendschutz = { mehrschichtig: false }; });
    expect(wert(lt)).toMatchObject({ mehrschichtig: false, geaendertVon: "l1" });
  });
  it("R1c ungültige Form der Planung wird nicht angenommen und nicht gespeichert", () => {
    for (const w of [{ mehrschichtig: "ja" }, ["x"], 5]) {
      const e = schreiben(g(GESETZT), "PL", (m) => { m.einstellungen.jugendschutz = w; });
      expect(e.verweigert, JSON.stringify(w)).toBeFalsy();
      expect(wert(e), JSON.stringify(w)).toEqual(GESETZT);
    }
  });
  it("R2 Einheitsumfang (Schichtverantwortung, Kette des PUT): Wert bleibt; der Teilweg steht in w209-jugendschutz-schreibweg G3", () => {
    const e = schreiben(g(GESETZT), "SV", (m) => { if (m.einstellungen) m.einstellungen.jugendschutz = { mehrschichtig: false }; });
    expect(e.verweigert).toMatch(/einstellungen/);   // abgewiesen: der Wert bleibt gespeichert, nichts wird geschrieben
  });
  it("R3 Betreiberweg: hat heute keinen Weg zu den Einstellungen des Betriebs und bekommt keinen (keine Erweiterung von Zugriffsrechten)", () => {
    /* Der Betreiber-Schreibweg übernimmt nur die kaufmännischen Felder; Einstellungen bleiben, wie sie sind. Die Entscheidung
       „Leitung und Betreiber“ wird hier nicht durch einen neuen Betreiberweg erfüllt (W209-Grenze: keine Erweiterung von
       Zugriffsrechten); der Befund steht in der Meldung. Dieser Test pinnt den Ist-Stand: kein Weg für andere, auch nicht für ihn. */
    const s = kopie(g(GESETZT));
    s.mandanten[0].einstellungen.jugendschutz = { mehrschichtig: false };
    const e = zusammenfuehren(g(GESETZT), s, SITZ.BE);
    expect(e && !e.verweigert, e && e.verweigert).toBe(true);
    expect(e.mandanten[0].einstellungen.jugendschutz).toEqual(GESETZT);
  });
  it("R4 die Planung sieht den Wert", () => {
    const sicht = bestandFuerRolle(g(GESETZT), SITZ.PL);
    expect(sicht.mandanten[0].einstellungen.jugendschutz.mehrschichtig).toBe(true);
  });
});

describe("W209 N-08 b: Nachvollziehbarkeit", () => {
  it("R5 Protokollzeilen nur bei Änderung, ohne Person, fehlend = aus", () => {
    expect(jugendschutzProtokollZeilen(g(), g())).toEqual([]);
    expect(jugendschutzProtokollZeilen(g({ mehrschichtig: false }), g())).toEqual([]);
    expect(jugendschutzProtokollZeilen(g(), g(GESETZT))).toEqual(["Jugendschutz mehrschichtig: an (Betrieb m1)"]);
    expect(jugendschutzProtokollZeilen(g(GESETZT), g({ mehrschichtig: false }))).toEqual(["Jugendschutz mehrschichtig: aus (Betrieb m1)"]);
    expect(jugendschutzProtokollZeilen(g(GESETZT), g(GESETZT))).toEqual([]);
    for (const z of jugendschutzProtokollZeilen(g(), g(GESETZT))) expect(z).not.toMatch(/l1|2026/);
    expect(jugendschutzProtokollZeilen(null, g(GESETZT))).toEqual([]);
    expect(jugendschutzProtokollZeilen(g(), { mandanten: [{ id: "neu", einstellungen: { jugendschutz: GESETZT } }] })).toEqual([]);
  });
  it("R6 Schreibwege: PUT und Wiederherstellung protokollieren, Import schreibt keine Einstellungen, Wiederherstellen nur Leitung", () => {
    const daten = readFileSync(new URL("../server/funktionen/daten.mjs", import.meta.url), "utf8");
    expect(daten.match(/jugendschutzProtokollZeilen\(/g)).toHaveLength(2);
    expect(daten).toMatch(/jugendschutzProtokollZeilen\(jetzt \? jetzt\.bestand : null, zuSchreiben\)/);
    expect(daten).toMatch(/jugendschutzProtokollZeilen\(jetztGelesen\.bestand, w\.bestand\)/);
    const imp = readFileSync(new URL("../server/funktionen/import.mjs", import.meta.url), "utf8");
    expect(imp).not.toMatch(/jugendschutz/);
    expect(imp).not.toMatch(/\beinstellungen\b/);
    expect(WIEDERHERSTELLEN_ROLLEN).toEqual(["leitung"]);
    const rechte = readFileSync(new URL("../server/lib/rechte.mjs", import.meta.url), "utf8");
    const f = rechte.slice(rechte.indexOf("function jugendschutzZusammen"), rechte.indexOf("export function jugendschutzProtokollZeilen"));
    expect(f).toContain('if (!darf(rolle, "org.edit")) return behalten();');
    expect(f).not.toContain("pattern.edit");
  });
});
