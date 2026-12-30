/* ==========================================================================
   WP-I16 (Review PR #715, Klasse B Server) — ein UNLESBARER gespeicherter Stand der Intelligence-Steuerung fällt beim
   Schreiben der Leitung nicht still weg

   Befund: Ist `einstellungen.kiSteuerung` vorhanden, aber unlesbar (Datenbeschädigung, Ablagebearbeitung, Import/Wiederherstellung),
   zählt der Stand fail closed als Pause. Schrieb die Leitung danach über PUT /api/bestand eine Änderung an der Steuerung, entstand
   aus `kiSteuerungLesen(...) = null` ein LEERER Stand: Die Pause fiel ohne Ereignis „pause-aufgehoben“ weg. Ein unlesbarer Wert als
   Text, Liste, Zahl oder Wahrheitswert ließ zudem jeden normalen Speichervorgang der Leitung scheitern (Echo des gelesenen Werts
   wurde als ungültige Absicht abgewiesen — der Betrieb hing).

   Erwartet (rot vor, grün nach der Änderung):
   - normaler Speichervorgang der Leitung (andere Änderung, Steuerung nur zurückgeschickt) geht durch, der unlesbare Stand bleibt
     genau so liegen (Pause gilt weiter, nichts entsteht, nichts verschwindet);
   - ändert die Leitung die Steuerung, gilt die SPERRE DURCH DAS SYSTEM (Betreiberentscheidung 01.12.): eigener Zustand `systemSperre`,
     Ereignis „system-sperre“ mit Rolle „system“ (keine Personenkennung, nur die Art des Werts, nie der Inhalt, Hinweis auf den nicht
     lesbaren früheren Zustand der Pause des Betriebsrats). KEINE Pause des Betriebsrats wird vorgetäuscht; kiBrPauseAktiv bleibt vor
     und nach dem Ersetzen nein (D5), die Betriebsrat-Konten bleiben frei;
   - Aufheben nur die Leitung, als eigenes Ereignis „system-sperre-aufgehoben“, nur mit dem Stempel der GESPEICHERTEN Sperre (Review #716
     C-3: der ersetzende Schreibvorgang hebt nichts auf, er legt die Sperre erst an); ohne Stempel nur eine selbst unlesbare Sperre;
   - Weg des Betriebsrats auf ganz unlesbarem Stand (Review #716 C-1): System-Sperre und Vermerk bleiben, die Pause kommt dazu; Anzeige und Aufheben in der Oberfläche (ki-grundlagen.jsx) nur bei lesbarem Stand (Review C-1);
   - alle anderen Rollen ändern nichts; der Weg des Betriebsrats ist unverändert; andere Betriebe bleiben unberührt.
   Nur erfundene Testdaten; feste Uhr (nur Date gefälscht, QS-2/QS-4), keine festen Daten in den Erwartungen.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { zusammenfuehren, bestandFuerRolle, rollenwechselErlaubt } from "../server/lib/rechte.mjs";
import { betriebWiederherstellen } from "../server/lib/sicherungen.mjs";
import {
  kiPauseAktiv, kiBrPauseAktiv, kiSteuerungLesen, kiSteuerungUnlesbar, kiSteuerungProtokollZeilen, kiPauseDurchBetriebsrat,
  intelligenceErlaubt, kiPlanerEntscheidung, betriebsratKontenSperre,
} from "../server/lib/ki-steuerung.mjs";
import { KiGrundlagenAnsicht, kiGrundlagenZustand, kiGrundlagenSchritt, kiGrundlagenSperreAufheben, protokollText, KI_GRUNDLAGEN_TEXTE } from "../src/komponenten/ki-grundlagen.jsx";
import { kiAbsichtAnwenden, kiSteuerungBestaetigt } from "../src/lib/ki-steuerung-aktionen.js";
import { KI_GRUNDLAGEN_TEILE } from "../src/lib/planer-aktionen.js";

const SCHALTER = "CENTRIC_KI_BR_PAUSE";
let schalterVorher;
beforeAll(() => { schalterVorher = process.env[SCHALTER]; delete process.env[SCHALTER]; });
/* Feste Uhr: nur Date (Zeitgeber laufen echt, der Handler-Teil wartet auf Ablage und Anfragen). */
const UHR = "2026-12-01T09:00:00.000Z";
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(UHR)); });
afterEach(() => { vi.useRealTimers(); });
afterAll(() => { if (schalterVorher === undefined) delete process.env[SCHALTER]; else process.env[SCHALTER] = schalterVorher; });

const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = (id, einstellungen) => ({ id, name: `Haus ${id}`, einheiten: [{ id: "e1", name: "WB" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
  personen: [person("a1", "mitarbeiter"), person("s1", "subplaner"), person("r1", "betriebsrat"), person("p1", "planer"), person("l1", "leitung")],
  abweichungen: {}, einstellungen, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [], nachrichten: [] });
const kopie = (x) => JSON.parse(JSON.stringify(x));
const SITZ = {
  leitung: { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" },
  planer: { rolle: "planer", person: "p1", betrieb: 0, mandantId: "m1" },
  kunde: { rolle: "kunde", person: null, betrieb: 0, mandantId: "m1" },
  subplaner: { rolle: "subplaner", person: "s1", betrieb: 0, mandantId: "m1" },
  mitarbeiter: { rolle: "mitarbeiter", person: "a1", betrieb: 0, mandantId: "m1" },
  betriebsrat: { rolle: "betriebsrat", person: "r1", betrieb: 0, mandantId: "m1" },
  betreiber: { rolle: "betreiber", person: null },
  leitungDemo: { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", demo: true },
};
const ST = { am: "2026-11-27T10:00:00.000Z", vonRolle: "leitung", vonPerson: "l1" };

/** Unlesbare Stände des GANZEN Felds (kiSteuerungUnlesbar) — vorher: Schreiben der Leitung legte einen leeren Stand an. */
const GANZ_UNLESBAR = [
  ["null", null], ["Text", "kaputt"], ["leerer Text", ""], ["Liste leer", []], ["Liste mit Inhalt", [{ pause: { aktiv: true } }]],
  ["Zahl", 5], ["Zahl 0", 0], ["Wahrheitswert wahr", true], ["Wahrheitswert falsch", false],
];
/** Objekt mit ungültiger Form bzw. nur Teilfelder ungültig — schon vorher als synthetische Pause behandelt (Gegenprobe, bleibt grün). */
const TEIL_UNLESBAR = [
  ["Objekt, beide Pausen ungültig", { pause: "kaputt", leitungPause: 7 }],
  ["Objekt, Pause ohne Stempel", { betrieb: { an: true, ...ST }, pause: { aktiv: true } }],
  ["Objekt, nur Leitungspause ungültig", { betrieb: { an: true, ...ST }, betriebsratFrage: { antwort: "nein", ...ST }, leitungPause: { aktiv: "ja" } }],
  ["Objekt, Hauptschalter/Funktion/Frage ungültig", { betrieb: "x", funktionen: { F3: "x", F4: { an: true, ...ST } }, betriebsratFrage: 3, pause: { aktiv: true } }],
];

const bestandMit = (k, extra = []) => ({ version: 9, stand: 1, mandanten: [betrieb("m1", { geoPruefung: false, kiSteuerung: k }), ...extra] });
const KI = (b, i = 0) => b.mandanten[i].einstellungen.kiSteuerung;
/** Schreibversuch wie der Client: der gelesene Bestand (Sicht der Rolle) zurück, mit einer Änderung. */
function schreibe(sitz, alt, aendere) {
  const neu = kopie(alt);
  aendere(neu.mandanten[0]);
  const e = zusammenfuehren(alt, neu, SITZ[sitz]);
  if (!e || e.verweigert) return { abgewiesen: true, grund: e && e.verweigert, bestand: alt };
  return { abgewiesen: false, bestand: e };
}
const steuere = (absicht) => (m) => {
  const k = m.einstellungen.kiSteuerung;
  m.einstellungen.kiSteuerung = { ...(k && typeof k === "object" && !Array.isArray(k) ? k : {}), ...absicht };
};
const umbenennen = (m) => { m.name = "Haus umbenannt"; };

describe("normaler Speichervorgang der Leitung bei unlesbarem Stand", () => {
  it("geht durch (kein Hängenbleiben) und lässt den unlesbaren Stand genau so liegen — die Pause gilt weiter", () => {
    for (const [name, k] of [...GANZ_UNLESBAR, ...TEIL_UNLESBAR]) {
      const alt = bestandMit(k);
      expect(kiPauseAktiv(alt.mandanten[0].einstellungen), name).toBe(true);
      const r = schreibe("leitung", alt, umbenennen);
      expect(r.abgewiesen, `${name}: ${r.grund}`).toBe(false);
      expect(r.bestand.mandanten[0].name, name).toBe("Haus umbenannt");
      expect(KI(r.bestand), name).toEqual(k);                                   // unverändert, nichts fällt weg
      expect(kiPauseAktiv(r.bestand.mandanten[0].einstellungen), name).toBe(true);
    }
  });
  it("auch wenn die Leitung den Stand gar nicht mitschickt oder als Text/Liste/Zahl zurückschickt", () => {
    for (const [name, k] of GANZ_UNLESBAR) {
      for (const [w, mit] of [["fehlt", undefined], ["Text", "anders"], ["Zahl", 9], ["Liste", [1]]]) {
        const r = schreibe("leitung", bestandMit(k), (m) => { umbenennen(m); if (mit === undefined) delete m.einstellungen.kiSteuerung; else m.einstellungen.kiSteuerung = mit; });
        expect(r.abgewiesen, `${name}/${w}: ${r.grund}`).toBe(false);
        expect(KI(r.bestand), `${name}/${w}`).toEqual(k);
      }
    }
  });
  it("Planung, Kundenrolle und Demo-Leitung speichern ebenso, ohne den Stand zu berühren", () => {
    for (const [name, k] of GANZ_UNLESBAR) for (const s of ["planer", "kunde", "leitungDemo"]) {
      const r = schreibe(s, bestandMit(k), s === "planer" ? (m) => { m.abweichungen["a1|2026-12-09"] = "F"; } : umbenennen);
      expect(r.abgewiesen, `${name}/${s}: ${r.grund}`).toBe(false);
      expect(KI(r.bestand), `${name}/${s}`).toEqual(k);
    }
  });
});

describe("die Leitung ändert die Steuerung bei unlesbarem Stand: Sperre durch das System (Betreiberentscheidung 01.12.)", () => {
  it("eigene System-Sperre statt Pausen; protokolliert mit Rolle system — keine Betriebsratsentscheidung vorgetäuscht, keine Person, kein Inhalt", () => {
    for (const [name, k] of GANZ_UNLESBAR) {
      const r = schreibe("leitung", bestandMit(k), steuere({ funktionen: { F3: { an: true } } }));
      expect(r.abgewiesen, `${name}: ${r.grund}`).toBe(false);
      const e = r.bestand.mandanten[0].einstellungen;
      const s = kiSteuerungLesen(e);
      expect(s, name).toBeTruthy();
      expect(s.funktionen.F3.an, name).toBe(true);                               // die Absicht wirkt
      expect(s.systemSperre, name).toMatchObject({ aktiv: true, vonRolle: "system", vonPerson: null });
      expect(s.pause, name).toBeNull();                                         // keine Pause des Betriebsrats vorgetäuscht
      expect(s.leitungPause, name).toBeNull();
      expect(kiPauseAktiv(e), name).toBe(true);
      expect(intelligenceErlaubt(r.bestand.mandanten[0], "F3", "leitung", { prozess: "an" }), name).toBe(false);
      expect(kiPlanerEntscheidung(e), name).toBe("KI_PAUSIERT");
      const sp = s.protokoll[0];
      expect(sp, name).toMatchObject({ art: "system-sperre", ziel: "betrieb", vonRolle: "system", vonPerson: null });
      expect(["null", "text", "liste", "zahl", "wahrheitswert"], name).toContain(sp.wert);
      expect(sp.hinweis, name).toMatch(/Pause des Betriebsrats/);               // verdeckte BR-Pause nicht still verworfen
      expect(JSON.stringify(sp), name).not.toMatch(/kaputt|"l1"|"r1"/);
      expect(s.protokoll.some((x) => x.vonRolle === "betriebsrat" || /^pause-/.test(x.art)), name).toBe(false);
      expect(s.protokoll.map((x) => x.art), name).toEqual(["system-sperre", "funktion-an"]);
      /* Betriebsprotokoll des Servers: Art, Ziel, Rolle */
      const zeilen = kiSteuerungProtokollZeilen(bestandMit(k), r.bestand);
      expect(zeilen, name).toContain("system-sperre betrieb (system)");
      for (const z of zeilen) expect(z).not.toMatch(/l1|Haus|kaputt|betriebsrat/);
    }
  });
  it("D5 bleibt: kiBrPauseAktiv nein vor UND nach dem Ersetzen, Betriebsrat-Konten frei, solange nur die System-Sperre besteht", () => {
    for (const [name, k] of GANZ_UNLESBAR) {
      const alt = bestandMit(k);
      expect(kiBrPauseAktiv(alt.mandanten[0].einstellungen), name).toBe(false);
      const r = schreibe("leitung", alt, steuere({ funktionen: { F3: { an: true } } }));
      const nach = r.bestand;
      expect(kiBrPauseAktiv(nach.mandanten[0].einstellungen), name).toBe(false);
      expect(kiPauseAktiv(nach.mandanten[0].einstellungen), name).toBe(true);
      const neu = kopie(nach); neu.mandanten[0].personen.find((x) => x.id === "r1").rolle = "mitarbeiter";
      expect(betriebsratKontenSperre(nach.mandanten[0], neu.mandanten[0]), name).toEqual({ ok: true, grund: null });
      expect(rollenwechselErlaubt(nach, neu, SITZ.leitung).ok, name).toBe(true);
    }
  });
  it("Aufheben nur die Leitung, als eigenes Ereignis, nur mit dem Stempel der gespeicherten Sperre (C-3: der ersetzende Schreibvorgang hebt nichts auf)", () => {
    for (const [name, k] of GANZ_UNLESBAR) {
      /* 1. Die Leitung spricht die Sperre an: der Stand wird ersetzt, die Sperre bleibt (kein Stempel gesehen) */
      const an = schreibe("leitung", bestandMit(k), steuere({ systemSperre: { aktiv: false } }));
      expect(an.abgewiesen, `${name}: ${an.grund}`).toBe(false);
      const s0 = kiSteuerungLesen(an.bestand.mandanten[0].einstellungen);
      expect(s0.protokoll.map((x) => [x.art, x.vonRolle]), name).toEqual([["system-sperre", "system"]]);
      expect(s0.systemSperre, name).toMatchObject({ aktiv: true, nr: 1, vonRolle: "system" });
      expect(kiPauseAktiv(an.bestand.mandanten[0].einstellungen), name).toBe(true);
      /* 2. mit dem Stempel der gespeicherten Sperre: aufgehoben */
      const auf = schreibe("leitung", an.bestand, steuere({ systemSperre: { aktiv: false, am: s0.systemSperre.am, nr: s0.systemSperre.nr } }));
      expect(auf.abgewiesen, `${name}: ${auf.grund}`).toBe(false);
      const s1 = kiSteuerungLesen(auf.bestand.mandanten[0].einstellungen);
      expect(s1.protokoll.map((x) => [x.art, x.vonRolle]), name).toEqual([["system-sperre", "system"], ["system-sperre-aufgehoben", "leitung"]]);
      expect(s1.systemSperre, name).toMatchObject({ aktiv: false, nr: 2, vonRolle: "leitung" });
      expect(kiPauseAktiv(auf.bestand.mandanten[0].einstellungen), name).toBe(false);
      expect(intelligenceErlaubt(auf.bestand.mandanten[0], "F3", "leitung", { prozess: "an" }), name).toBe(false);   // nichts eingeschaltet
      /* Demo-Leitung und andere Rollen lösen kein Ersetzen aus */
      for (const r of ["leitungDemo", "planer", "kunde"]) expect(KI(schreibe(r, bestandMit(k), steuere({ systemSperre: { aktiv: false } })).bestand), `${name}/${r}`).toEqual(k);
      /* „Pause aufheben“ hebt die System-Sperre nicht auf (es gibt keine Pause): der unlesbare Stand bleibt liegen */
      const falsch = schreibe("leitung", bestandMit(k), steuere({ pause: { aktiv: false }, leitungPause: { aktiv: false } }));
      expect(KI(falsch.bestand), name).toEqual(k);
      /* nach dem Ersetzen: Compare-and-set */
      const ersetzt = schreibe("leitung", bestandMit(k), steuere({ funktionen: { F3: { an: true } } })).bestand;
      const sp = KI(ersetzt).systemSperre;
      for (const p of [{ aktiv: false }, { aktiv: false, am: "1999-01-01T00:00:00.000Z", nr: sp.nr }, { aktiv: false, am: sp.am, nr: sp.nr + 1 }, { aktiv: false, am: sp.am }]) {
        const r = schreibe("leitung", ersetzt, steuere({ systemSperre: p }));
        expect(KI(r.bestand).systemSperre, `${name} ${JSON.stringify(p)}`).toEqual(sp);
      }
      for (const s of ["planer", "kunde", "leitungDemo", "subplaner", "mitarbeiter", "betriebsrat", "betreiber"]) {
        const r = schreibe(s, ersetzt, steuere({ systemSperre: { aktiv: false, am: sp.am, nr: sp.nr } }));
        expect(KI(r.bestand).systemSperre, `${name}/${s}`).toEqual(sp);
      }
      const ok = schreibe("leitung", ersetzt, steuere({ systemSperre: { aktiv: false, am: sp.am, nr: sp.nr } }));
      expect(KI(ok.bestand).systemSperre, name).toMatchObject({ aktiv: false, nr: sp.nr + 1, vonRolle: "leitung" });
      expect(KI(ok.bestand).protokoll.at(-1), name).toMatchObject({ art: "system-sperre-aufgehoben", vonRolle: "leitung" });
      /* setzen kann sie nur der Server: aktiv:true der Leitung bleibt wirkungslos */
      const wieder = schreibe("leitung", ok.bestand, steuere({ systemSperre: { aktiv: true } }));
      expect(KI(wieder.bestand).systemSperre.aktiv, name).toBe(false);
      expect(schreibe("leitung", ersetzt, steuere({ systemSperre: { aktiv: "nein" } })).abgewiesen, name).toBe(true);
    }
  });
  it("die Einstellungen selbst unlesbar (Text, Liste): ein Speichervorgang ersetzt sie nicht still — System-Sperre mit Vermerk", () => {
    for (const [name, e0] of [["Text", "kaputt"], ["Liste", []]]) {
      const alt = bestandMit(undefined); alt.mandanten[0].einstellungen = e0;
      expect(kiPauseAktiv(e0), name).toBe(true);
      const neu = kopie(alt); neu.mandanten[0].name = "Haus umbenannt"; neu.mandanten[0].einstellungen = { geoPruefung: false };
      const e = zusammenfuehren(alt, neu, SITZ.leitung);
      expect(e && e.verweigert, name).toBeFalsy();
      const m = e.mandanten[0];
      expect(kiPauseAktiv(m.einstellungen), name).toBe(true);
      expect(kiBrPauseAktiv(m.einstellungen), name).toBe(false);
      const s = kiSteuerungLesen(m.einstellungen);
      expect(s.protokoll[0], name).toMatchObject({ art: "system-sperre", wert: `einstellungen-${name === "Text" ? "text" : "liste"}`, vonRolle: "system", vonPerson: null });
    }
  });
  it("Hauptschalter und Frage heben keine Sperre auf (kein Umweg)", () => {
    for (const [name, k] of GANZ_UNLESBAR) {
      const r = schreibe("leitung", bestandMit(k), steuere({ betriebsratFrage: { antwort: "nein" }, betrieb: { an: true }, funktionen: { F3: { an: true } } }));
      expect(r.abgewiesen, `${name}: ${r.grund}`).toBe(false);
      expect(kiPauseAktiv(r.bestand.mandanten[0].einstellungen), name).toBe(true);
      expect(intelligenceErlaubt(r.bestand.mandanten[0], "F3", "leitung", { prozess: "an" }), name).toBe(false);
    }
  });
  it("eine selbst unlesbare System-Sperre sperrt (fail closed), löst keine Betriebsrat-Konten-Sperre aus; die Leitung hebt sie ohne Stempel auf", () => {
    for (const w of ["kaputt", { aktiv: "ja" }, { aktiv: true }, null]) {
      const e = { kiSteuerung: { betrieb: { an: true, ...ST }, betriebsratFrage: { antwort: "nein", ...ST }, funktionen: { F3: { an: true, ...ST } }, systemSperre: w } };
      expect(kiPauseAktiv(e), JSON.stringify(w)).toBe(true);
      expect(kiBrPauseAktiv(e), JSON.stringify(w)).toBe(false);
      expect(intelligenceErlaubt({ einstellungen: e }, "F3", "leitung", { prozess: "an" }), JSON.stringify(w)).toBe(false);
      const r = schreibe("leitung", bestandMit(e.kiSteuerung), steuere({ systemSperre: { aktiv: false } }));
      expect(KI(r.bestand).systemSperre, JSON.stringify(w)).toMatchObject({ aktiv: false, vonRolle: "leitung" });
      expect(intelligenceErlaubt(r.bestand.mandanten[0], "F3", "leitung", { prozess: "an" }), JSON.stringify(w)).toBe(true);
    }
  });
  it("Gegenprobe Teilfelder ungültig: unverändert synthetische Pause, keine System-Sperre (der Stand war lesbar)", () => {
    for (const [name, k] of TEIL_UNLESBAR) {
      const r = schreibe("leitung", bestandMit(k), steuere({ funktionen: { F3: { an: true } } }));
      expect(r.abgewiesen, `${name}: ${r.grund}`).toBe(false);
      expect(kiPauseAktiv(r.bestand.mandanten[0].einstellungen), name).toBe(true);
      expect(KI(r.bestand).protokoll.some((x) => /^system-sperre/.test(x.art)), name).toBe(false);
      expect(KI(r.bestand).systemSperre, name).toBeUndefined();
    }
  });
});

/* Folgepunkte aus dem Delta-Review PR #716 (vor KI_STEUERUNG_PROZESS): C-5 selbst unlesbare Sperre nicht still ersetzen, C-2 Wiederherstellung. */
describe("Review #716 C-5: eine selbst unlesbare System-Sperre wird bei einem anderen Schreibvorgang nicht still ersetzt", () => {
  const ARTEN = [["Text", "kaputt", "text"], ["null", null, "null"], ["Zahl", 3, "zahl"], ["Liste", [1], "liste"], ["Wahrheitswert", true, "wahrheitswert"],
    ["Objekt mit ungültigem aktiv", { aktiv: "ja" }, "objekt"], ["Objekt ohne aktiv", { nr: 1 }, "objekt"]];
  const kern = (sperre) => ({ betrieb: { an: true, ...ST }, betriebsratFrage: { antwort: "nein", ...ST }, funktionen: { F3: { an: false, ...ST } }, systemSperre: sperre });
  it("die Leitung ändert etwas anderes: die Sperre bleibt aktiv, genau ein Vermerk „system-sperre“ (Art des Werts, keine Person, kein Inhalt) steht im Protokoll", () => {
    for (const [name, wert, art] of ARTEN) {
      const r = schreibe("leitung", bestandMit(kern(wert)), steuere({ funktionen: { F3: { an: true } } }));
      expect(r.abgewiesen, name).toBe(false);
      const k = KI(r.bestand);
      expect(k.systemSperre, name).toMatchObject({ aktiv: true, vonRolle: "system", vonPerson: null });
      const vermerke = k.protokoll.filter((x) => x.art === "system-sperre");
      expect(vermerke, name).toHaveLength(1);
      expect(vermerke[0], name).toMatchObject({ ziel: "betrieb", wert: art, vonRolle: "system", vonPerson: null });
      expect(JSON.stringify(vermerke[0]), name).not.toMatch(/kaputt|ja"/);
      expect(kiSteuerungProtokollZeilen(bestandMit(kern(wert)), r.bestand), name).toContain(`system-sperre betrieb (system)`);
      expect(kiPauseAktiv(r.bestand.mandanten[0].einstellungen), name).toBe(true);
      expect(kiBrPauseAktiv(r.bestand.mandanten[0].einstellungen), name).toBe(false);
      expect(intelligenceErlaubt(r.bestand.mandanten[0], "F3", "leitung", { prozess: "an" }), name).toBe(false);
    }
  });
  it("der Vermerk steht vor der eigentlichen Änderung, und ein zweiter Schreibvorgang fügt keinen weiteren hinzu (die Sperre ist jetzt lesbar)", () => {
    const r1 = schreibe("leitung", bestandMit(kern("kaputt")), steuere({ funktionen: { F3: { an: true } } }));
    const arten = KI(r1.bestand).protokoll.map((x) => x.art);
    expect(arten).toEqual(["system-sperre", "funktion-an"]);
    const r2 = schreibe("leitung", r1.bestand, steuere({ funktionen: { F3: { an: false } } }));
    expect(KI(r2.bestand).protokoll.filter((x) => x.art === "system-sperre")).toHaveLength(1);
    expect(KI(r2.bestand).systemSperre).toMatchObject({ aktiv: true, nr: 1 });
  });
  it("Aufheben ohne Stempel: Vermerk und Aufhebung stehen beide im Protokoll (der Weg dorthin bleibt nachvollziehbar)", () => {
    const r = schreibe("leitung", bestandMit(kern("kaputt")), steuere({ systemSperre: { aktiv: false } }));
    expect(KI(r.bestand).protokoll.map((x) => x.art)).toEqual(["system-sperre", "system-sperre-aufgehoben"]);
    expect(KI(r.bestand).systemSperre).toMatchObject({ aktiv: false, vonRolle: "leitung" });
  });
  it("nichts geändert (nur anderes Feld im Betrieb): der unlesbare Wert bleibt genau so liegen, kein Vermerk", () => {
    const r = schreibe("leitung", bestandMit(kern("kaputt")), umbenennen);
    expect(r.abgewiesen).toBe(false);
    expect(KI(r.bestand).systemSperre).toBe("kaputt");
    expect(KI(r.bestand).protokoll).toBeUndefined();
  });
  it("lesbarer Stand: kein Vermerk (Gegenprobe)", () => {
    const lesbar = { ...kern({ aktiv: true, nr: 1, ...ST }) };
    const r = schreibe("leitung", bestandMit(lesbar), steuere({ funktionen: { F3: { an: true } } }));
    expect(KI(r.bestand).protokoll.map((x) => x.art)).toEqual(["funktion-an"]);
    expect(KI(r.bestand).systemSperre).toMatchObject({ aktiv: true, nr: 1, vonRolle: "leitung" });
  });
});

describe("Review #716 C-2: Wiederherstellen über unlesbare Einstellungen löscht die Steuerung nicht still", () => {
  const sicherung = () => bestandMit({ betrieb: { an: true, ...ST }, betriebsratFrage: { antwort: "nein", ...ST }, funktionen: { F3: { an: true, ...ST } } });
  const jetztMit = (einstellungen) => { const b = bestandMit({}); b.mandanten[0].einstellungen = einstellungen; return b; };
  /* [Name, Wert, Art im Vermerk]; die falschen Werte 0, false und "" sind unlesbar, nur undefined und null gelten als „kein Eintrag“. */
  const UNLESBAR_EINSTELLUNGEN = [["Text", "kaputt", "text"], ["leerer Text", "", "text"], ["Liste", [{ kiSteuerung: { pause: { aktiv: true } } }], "liste"],
    ["leere Liste", [], "liste"], ["Zahl", 5, "zahl"], ["Zahl 0", 0, "zahl"], ["Wahrheitswert wahr", true, "wahrheitswert"], ["Wahrheitswert falsch", false, "wahrheitswert"]];
  it("Einstellungen des heutigen Betriebs unlesbar: danach System-Sperre mit Vermerk, nichts aus der Sicherung eingeschaltet, keine Pause des Betriebsrats vorgetäuscht", () => {
    for (const [name, e, art] of UNLESBAR_EINSTELLUNGEN) {
      const aus = betriebWiederherstellen(jetztMit(e), sicherung(), SITZ.leitung, { marke: "t1" });
      expect(aus.verweigert, `${name}: ${aus.verweigert}`).toBeUndefined();
      const m = aus.bestand.mandanten[0];
      expect(kiSteuerungUnlesbar(m.einstellungen), name).toBe(false);
      expect(kiSteuerungLesen(m.einstellungen).systemSperre, name).toMatchObject({ aktiv: true, vonRolle: "system", vonPerson: null });
      const vermerke = KI(aus.bestand).protokoll.filter((x) => x.art === "system-sperre");
      expect(vermerke, name).toHaveLength(1);
      expect(vermerke[0], name).toMatchObject({ ziel: "betrieb", wert: `einstellungen-${art}`, vonRolle: "system", vonPerson: null });
      expect(JSON.stringify(vermerke[0]), `${name}: kein Inhalt im Vermerk`).not.toMatch(/kaputt|pause|aktiv":true,"nr":5/);
      expect(kiPauseAktiv(m.einstellungen), name).toBe(true);
      expect(kiBrPauseAktiv(m.einstellungen), name).toBe(false);
      expect(intelligenceErlaubt(m, "F3", "leitung", { prozess: "an" }), name).toBe(false);
      expect(KI(aus.bestand).betrieb, `${name}: Schalter aus der Sicherung nicht übernommen`).toBeUndefined();
    }
  });
  it("Einstellungen null oder fehlend heißt „kein Eintrag“ (wie kiSteuerungUnlesbar): keine System-Sperre, kein Vermerk", () => {
    for (const [name, e] of [["null", null], ["fehlt", undefined]]) {
      expect(kiSteuerungUnlesbar(e), name).toBe(false);
      const aus = betriebWiederherstellen(jetztMit(e), sicherung(), SITZ.leitung, { marke: "t5" });
      expect(aus.verweigert, name).toBeUndefined();
      const ein = aus.bestand.mandanten[0].einstellungen;
      expect(kiSteuerungLesen(ein && typeof ein === "object" ? ein : {}), name).toBeNull();
      expect(JSON.stringify(aus.bestand.mandanten[0]), name).not.toMatch(/system-sperre|systemSperre/);
    }
  });
  it("die Leitung kann die Sperre danach mit ihrem Stempel aufheben (kein Dauer-Sperrzustand)", () => {
    const aus = betriebWiederherstellen(jetztMit("kaputt"), sicherung(), SITZ.leitung, { marke: "t1" });
    const s = KI(aus.bestand).systemSperre;
    const r = schreibe("leitung", aus.bestand, steuere({ systemSperre: { aktiv: false, am: s.am, nr: s.nr } }));
    expect(KI(r.bestand).systemSperre).toMatchObject({ aktiv: false, vonRolle: "leitung" });
  });
  it("unveränderte Fälle: lesbarer Stand bleibt wie heute; selbst unlesbares Feld kiSteuerung bleibt unlesbar (gesperrt); fehlende Einstellungen heute: kein Eintrag", () => {
    const pausiert = bestandMit({ pause: { aktiv: true, nr: 1, ...ST } });
    const a = betriebWiederherstellen(pausiert, sicherung(), SITZ.leitung, { marke: "t2" });
    expect(KI(a.bestand)).toEqual(KI(pausiert));
    const b = betriebWiederherstellen(bestandMit("kaputt"), sicherung(), SITZ.leitung, { marke: "t3" });
    expect(KI(b.bestand)).toBe("kaputt");
    expect(kiPauseAktiv(b.bestand.mandanten[0].einstellungen)).toBe(true);
    const ohne = bestandMit({}); delete ohne.mandanten[0].einstellungen;
    const c = betriebWiederherstellen(ohne, sicherung(), SITZ.leitung, { marke: "t4" });
    expect(c.verweigert).toBeUndefined();
    expect(kiSteuerungLesen(c.bestand.mandanten[0].einstellungen || {})).toBeNull();
  });
});

describe("Rollen, Betriebsrat-Weg, Mandantentrennung, Sicht", () => {
  it("keine andere Rolle verändert oder ersetzt den unlesbaren Stand", () => {
    for (const [name, k] of GANZ_UNLESBAR) for (const s of ["planer", "kunde", "leitungDemo", "subplaner", "mitarbeiter", "betriebsrat", "betreiber"]) {
      const r = schreibe(s, bestandMit(k), steuere({ pause: { aktiv: false }, leitungPause: { aktiv: false }, betrieb: { an: true }, funktionen: { F3: { an: true } } }));
      expect(KI(r.bestand), `${name}/${s}`).toEqual(k);
    }
  });
  it("Weg des Betriebsrats (C-1): Rechte unverändert; auf ganz unlesbarem Stand bleiben System-Sperre und Vermerk, die Pause kommt dazu", () => {
    for (const [name, k] of GANZ_UNLESBAR) {
      const alt = bestandMit(k);
      const neu = kopie(alt); neu.mandanten[0].einstellungen.kiSteuerung = { pause: { aktiv: true } };
      const vorherSchalter = process.env.CENTRIC_KI_BR_PAUSE;
      process.env.CENTRIC_KI_BR_PAUSE = "aus";
      try {
        expect(zusammenfuehren(alt, neu, SITZ.betriebsrat), name).toBeNull();                       // Schalter explizit aus
      } finally {
        if (vorherSchalter === undefined) delete process.env.CENTRIC_KI_BR_PAUSE; else process.env.CENTRIC_KI_BR_PAUSE = vorherSchalter;
      }
      const r = kiPauseDurchBetriebsrat(alt.mandanten[0], neu.mandanten[0], SITZ.betriebsrat, { schalter: true });
      const st = r && r.mandant && r.mandant.einstellungen.kiSteuerung;
      expect(st && st.pause, name).toMatchObject({ aktiv: true, vonRolle: "betriebsrat" });
      expect(st.systemSperre, name).toMatchObject({ aktiv: true, vonRolle: "system", vonPerson: null });
      expect(st.protokoll.map((x) => [x.art, x.vonRolle]), name).toEqual([["system-sperre", "system"], ["pause-gesetzt", "betriebsrat"]]);
      expect(kiBrPauseAktiv(r.mandant.einstellungen), name).toBe(true);                         // die echte Pause des Betriebsrats
      /* Aufheben (Pause oder Sperre) bleibt dem Betriebsrat verwehrt; andere Teile zählen nicht */
      for (const k2 of [{ pause: { aktiv: false } }, { systemSperre: { aktiv: false } }, { betrieb: { an: true } }]) {
        const auf = kopie(alt); auf.mandanten[0].einstellungen.kiSteuerung = k2;
        expect(kiPauseDurchBetriebsrat(alt.mandanten[0], auf.mandanten[0], SITZ.betriebsrat, { schalter: true }), `${name} ${JSON.stringify(k2)}`).toBeNull();
      }
      const gesperrt = { ...alt, mandanten: [r.mandant] };
      const sp = st.systemSperre;
      const nachher = kopie(gesperrt); nachher.mandanten[0].einstellungen.kiSteuerung = { ...st, systemSperre: { aktiv: false, am: sp.am, nr: sp.nr } };
      expect(kiPauseDurchBetriebsrat(gesperrt.mandanten[0], nachher.mandanten[0], SITZ.betriebsrat, { schalter: true }), name).toBeNull();
    }
  });
  it("Mandantentrennung: das Schreiben der Leitung in Betrieb m1 lässt den unlesbaren Stand von m2 unberührt", () => {
    for (const [name, k] of GANZ_UNLESBAR) {
      const alt = { version: 9, stand: 1, mandanten: [betrieb("m1", {}), betrieb("m2", { kiSteuerung: k })] };
      const neu = kopie(alt);
      neu.mandanten[0].einstellungen = { kiSteuerung: { funktionen: { F3: { an: true } } } };
      neu.mandanten[1].einstellungen = { kiSteuerung: { pause: { aktiv: false }, leitungPause: { aktiv: false } } };
      const e = zusammenfuehren(alt, neu, SITZ.leitung);
      const m2 = e && !e.verweigert ? e.mandanten[1] : alt.mandanten[1];
      expect(m2.einstellungen.kiSteuerung, name).toEqual(k);
      expect(kiSteuerungUnlesbar(m2.einstellungen), name).toBe(true);
    }
  });
  it("Sicht: Betriebsrat sieht den ersetzten Stand ohne Personenkennung; Beschäftigte und Schichtverantwortung nichts", () => {
    const r = schreibe("leitung", bestandMit("kaputt"), steuere({ funktionen: { F3: { an: true } } }));
    const br = bestandFuerRolle(r.bestand, SITZ.betriebsrat).mandanten[0].einstellungen.kiSteuerung;
    expect(br.protokoll.some((x) => x.art === "system-sperre")).toBe(true);
    expect(br.systemSperre).toMatchObject({ aktiv: true, vonRolle: "system" });
    expect(JSON.stringify(br)).not.toMatch(/vonPerson|"l1"/);
    for (const s of ["subplaner", "mitarbeiter"]) expect(bestandFuerRolle(r.bestand, SITZ[s]).mandanten[0].einstellungen.kiSteuerung, s).toBeUndefined();
  });
});

/* ------------------------------------------------- echter Handler: PUT /api/bestand der Leitung */

const WIRT = "127.0.0.1:3000";
const RAUM = "kiunlesbar";
let wurzel, laden, daten, B, nr = 0, tokenL = null;
const anfrage = async (pfad, opt = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.21.${Math.floor(nr / 250)}.${nr % 250}`, "content-type": "application/json",
    ...(tokenL ? { authorization: `Bearer ${tokenL}` } : {}) };
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: opt.method || "GET", headers: kopf, ...(opt.body ? { body: JSON.stringify(opt.body) } : {}) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, d };
};
const setzeStand = async (k) => {
  const b = (await B.bestandLesen(laden(), RAUM)).bestand;
  b.mandanten[0].einstellungen = { kiSteuerung: k };
  b.mandanten[0].name = "A";
  await B.bestandSchreiben(laden(), RAUM, b, { durch: "Pruefung" });
};
const gespeichert = async () => (await B.bestandLesen(laden(), RAUM)).bestand.mandanten[0];
/** Die Leitung liest (GET), ändert und schreibt mit dem gelesenen ETag zurück. */
const leitungSchreibt = async (aendere) => {
  const g = await anfrage("/api/bestand");
  expect(g.status, g.roh).toBe(200);
  const b = kopie(g.d.bestand);
  aendere(b.mandanten[0]);
  return anfrage("/api/bestand", { method: "PUT", body: { bestand: b, etag: g.d.etag, durch: "Leitung" } });
};

describe("echter Handler PUT /api/bestand (Leitung)", () => {
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-kiunlesbar-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    daten = (await import("../server/funktionen/daten.mjs")).default;
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    B = await import("../server/lib/bestand.mjs");
    await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [{
      id: "m-a", name: "A", status: "aktiv", einstellungen: {},
      einheiten: [{ id: "e1" }], dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
      personen: [person("l1", "leitung"), person("r1", "betriebsrat")],
      abweichungen: {}, einstempeln: {}, erfassung: {}, anfragen: [], notrufe: [], nachrichten: [], abwesenheiten: [],
    }] }, { durch: "Pruefung" });
    const code = "KIU1-AAAA-0001";
    await kontoSchreiben(laden(), ablageSchluessel(code), { name: "l1", bestand: RAUM, rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m-a",
      angelegt: "2026-01-01T00:00:00.000Z" });
    tokenL = (await anfrage("/api/anmelden", { method: "POST", body: { zugangscode: code } })).d.token;
    expect(tokenL).toBeTruthy();
  }, 120000);
  afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); }, 60000);

  it("normaler Speichervorgang: 200, der unlesbare Stand bleibt unverändert liegen", async () => {
    for (const [name, k] of GANZ_UNLESBAR) {
      await setzeStand(k);
      const p = await leitungSchreibt(umbenennen);
      expect(p.status, `${name}: ${p.roh}`).toBe(200);
      const m = await gespeichert();
      expect(m.name, name).toBe("Haus umbenannt");
      expect(m.einstellungen.kiSteuerung, name).toEqual(k);
      expect(kiPauseAktiv(m.einstellungen), name).toBe(true);
    }
  }, 180000);
  it("Änderung an der Steuerung: System-Sperre (keine BR-Pause), Ereignis im Protokoll; Aufheben mit Stempel als eigenes Ereignis", async () => {
    for (const [name, k] of [["Text", "kaputt"], ["null", null], ["Liste", []]]) {
      await setzeStand(k);
      const p = await leitungSchreibt(steuere({ funktionen: { F3: { an: true } } }));
      expect(p.status, `${name}: ${p.roh}`).toBe(200);
      let s = kiSteuerungLesen((await gespeichert()).einstellungen);
      expect(s.systemSperre, name).toMatchObject({ aktiv: true, vonRolle: "system", vonPerson: null });
      expect(s.pause, name).toBeNull();
      expect(kiBrPauseAktiv((await gespeichert()).einstellungen), name).toBe(false);
      expect(s.protokoll.map((x) => x.art), name).toEqual(["system-sperre", "funktion-an"]);
      /* Aufheben jetzt wie bei jedem gültigen Stand: mit dem Stempel der gesehenen Sperre */
      const auf = await leitungSchreibt((m) => {
        const kk = m.einstellungen.kiSteuerung;
        m.einstellungen.kiSteuerung = { ...kk, systemSperre: { aktiv: false, am: kk.systemSperre.am, nr: kk.systemSperre.nr } };
      });
      expect(auf.status, `${name}: ${auf.roh}`).toBe(200);
      s = kiSteuerungLesen((await gespeichert()).einstellungen);
      expect(s.protokoll.map((x) => x.art), name).toEqual(["system-sperre", "funktion-an", "system-sperre-aufgehoben"]);
      expect(kiPauseAktiv((await gespeichert()).einstellungen), name).toBe(false);
    }
  }, 180000);
  it("#716-C2 über den Handler: Wiederherstellen bei unlesbaren Einstellungen setzt die System-Sperre; die Leitung hebt sie mit Stempel auf", async () => {
    const { markeNeu } = await import("../server/lib/sicherungen.mjs");
    const marke = markeNeu(new Date("2026-11-30T08:00:00.000Z"));
    await setzeStand({ betrieb: { an: true, ...ST }, funktionen: { F3: { an: true, ...ST } } });
    await laden().setJSON(`sicherung:${RAUM}:${marke}`, (await B.bestandLesen(laden(), RAUM)).bestand,
      { metadata: { zeit: "2026-11-30T08:00:00.000Z", durch: "Leitung" } });
    const b = (await B.bestandLesen(laden(), RAUM)).bestand;
    b.mandanten[0].einstellungen = "kaputt";
    await B.bestandSchreiben(laden(), RAUM, b, { durch: "Pruefung" });
    /* Wiederherstellen verlangt eine frische Anmeldung — unter der festen Uhr neu anmelden. */
    tokenL = null;
    tokenL = (await anfrage("/api/anmelden", { method: "POST", body: { zugangscode: "KIU1-AAAA-0001" } })).d.token;
    expect(tokenL).toBeTruthy();
    const g = await anfrage("/api/bestand");
    expect(g.status, g.roh).toBe(200);
    const w = await anfrage("/api/wiederherstellen", { method: "POST", body: { marke, etag: g.d.etag } });
    expect(w.status, w.roh).toBe(200);
    let e = (await gespeichert()).einstellungen;
    let st = kiSteuerungLesen(e);
    expect(st.systemSperre).toMatchObject({ aktiv: true, vonRolle: "system", vonPerson: null });
    expect(st.protokoll.filter((x) => x.art === "system-sperre")).toHaveLength(1);
    expect(e.kiSteuerung.betrieb, "Schalter aus der Sicherung nicht übernommen").toBeUndefined();
    expect(kiPauseAktiv(e)).toBe(true);
    expect(kiBrPauseAktiv(e)).toBe(false);
    const gesehen = await anfrage("/api/bestand");
    expect(gesehen.d.bestand.mandanten[0].einstellungen.kiSteuerung.systemSperre).toMatchObject({ aktiv: true });
    const auf = await leitungSchreibt((m) => {
      const kk = m.einstellungen.kiSteuerung;
      m.einstellungen.kiSteuerung = { ...kk, systemSperre: { aktiv: false, am: kk.systemSperre.am, nr: kk.systemSperre.nr } };
    });
    expect(auf.status, auf.roh).toBe(200);
    e = (await gespeichert()).einstellungen;
    expect(kiSteuerungLesen(e).systemSperre).toMatchObject({ aktiv: false, vonRolle: "leitung" });
    expect(kiPauseAktiv(e)).toBe(false);
  }, 180000);
});

/* ------------------------------------------------- Oberfläche (ki-grundlagen.jsx, Aktion): Anzeige und Aufheben */

describe("Oberfläche: Sperre durch das System", () => {
  const T = KI_GRUNDLAGEN_TEXTE;
  const html = (el) => renderToStaticMarkup(el);
  const ersetzt = () => KI(schreibe("leitung", bestandMit("kaputt"), steuere({ funktionen: { F3: { an: true } } })).bestand);
  it("ganz unlesbarer Stand: Anzeige „Sperre durch das System (Stand nicht lesbar)“, keine Bedienung (Review C-1 bleibt)", () => {
    for (const [name, k] of GANZ_UNLESBAR) {
      const z = kiGrundlagenZustand({ kiSteuerung: k });
      expect(z.systemSperreAktiv, name).toBe(true);
      const s = html(h(KiGrundlagenAnsicht, { z, steuern: true, sperreAufheben: true }));
      expect(s, name).toContain(T.systemSperre);
      expect(s, name).toContain(T.unlesbar);
      expect(s, name).not.toContain(T.systemSperreAufheben);
      expect(kiGrundlagenSchritt("bestaetigt-system-aufheben", z).senden, name).toBeNull();
    }
  });
  it("ersetzter Stand: Anzeige, Aufheben im zweiten Schritt mit Erklärung, Absicht mit dem Stempel der gesehenen Sperre", () => {
    const k = ersetzt();
    const z = kiGrundlagenZustand({ kiSteuerung: k });
    expect(z.systemSperreAktiv).toBe(true);
    expect(z.brPauseAktiv).toBe(false);
    const s = html(h(KiGrundlagenAnsicht, { z, steuern: true, sperreAufheben: true }));
    expect(s).toContain(T.systemSperre);
    expect(s).toContain(T.systemSperreAufheben);
    expect(s).toContain("Pause des Betriebsrats: keine");
    expect(kiGrundlagenSchritt("system-aufheben", z)).toEqual({ senden: null, bestaetigen: "system-aufheben" });
    const offen = html(h(KiGrundlagenAnsicht, { z, steuern: true, sperreAufheben: true, bestaetigen: "system-aufheben" }));
    expect(offen).toContain(T.systemSperreErklaerung);
    const { senden } = kiGrundlagenSchritt("bestaetigt-system-aufheben", z);
    expect(senden).toEqual({ systemSperre: { aktiv: false, am: k.systemSperre.am, nr: k.systemSperre.nr } });
    expect(KI_GRUNDLAGEN_TEILE).toContain("systemSperre");
    /* die gesendete Absicht wirkt am Server und die Aktion bestätigt sie am zurückgelesenen Stand */
    const alt = bestandMit(k);
    const r = schreibe("leitung", alt, (m) => { m.einstellungen.kiSteuerung = kiAbsichtAnwenden(m.einstellungen.kiSteuerung, senden); });
    expect(KI(r.bestand).systemSperre).toMatchObject({ aktiv: false, vonRolle: "leitung" });
    expect(kiSteuerungBestaetigt(senden, KI(r.bestand))).toBe(true);
    expect(kiSteuerungBestaetigt(senden, k)).toBe(false);
    /* ohne Recht (Planung liest, Demo) kein Knopf */
    for (const [steuern, sperreAufheben] of [[false, false], [true, false]]) {
      expect(html(h(KiGrundlagenAnsicht, { z, steuern, sperreAufheben })), String(sperreAufheben)).not.toContain(T.systemSperreAufheben);
    }
    const sitzR = (rolle, extra = {}) => ({ zugangRolle: rolle, person: { id: "x", rolle }, mandant: { id: "m1", einstellungen: {} }, ...extra });
    expect(kiGrundlagenSperreAufheben(sitzR("leitung"))).toBe(true);
    for (const r2 of ["planer", "betriebsrat", "mitarbeiter", "subplaner", "kunde", "betreiber"]) expect(kiGrundlagenSperreAufheben(sitzR(r2)), r2).toBe(false);
    expect(kiGrundlagenSperreAufheben(sitzR("leitung"), { demo: true })).toBe(false);
    expect(kiGrundlagenSperreAufheben(sitzR("leitung", { demo: true }))).toBe(false);
  });
  it("Protokolltexte nennen die Sperre durch das System, nie eine Person und nie eine Betriebsratsentscheidung", () => {
    const k = ersetzt();
    const z = kiGrundlagenZustand({ kiSteuerung: k });
    const sp = z.protokoll.find((x) => /Sperre durch das System/.test(x.text));
    expect(sp).toMatchObject({ rolle: "System" });
    expect(protokollText({ art: "system-sperre-aufgehoben" })).toBe("Sperre durch das System aufgehoben");
    expect(JSON.stringify(z.protokoll)).not.toMatch(/l1|Betriebsrat gesetzt|Pause des Betriebsrats gesetzt/);
  });
});
