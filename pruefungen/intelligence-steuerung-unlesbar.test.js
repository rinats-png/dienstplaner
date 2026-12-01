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
   - ändert die Leitung die Steuerung, gelten beide Pausen als gesetzt (synthetischer Stand, Rolle „system“), das Ersetzen steht als
     Ereignis „steuerung-unlesbar-ersetzt“ im Protokoll (nur Rolle, keine Personenkennung, nur die Art des Werts, nie der Inhalt);
   - Aufheben ist ein eigenes, protokolliertes Ereignis („pause-aufgehoben“ / „leitungspause-aufgehoben“) und nur durch die Leitung;
   - alle anderen Rollen ändern nichts; der Weg des Betriebsrats ist unverändert; andere Betriebe bleiben unberührt.
   Nur erfundene Testdaten; Zeit relativ (keine festen Daten in den Erwartungen).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { zusammenfuehren, bestandFuerRolle } from "../server/lib/rechte.mjs";
import {
  kiPauseAktiv, kiBrPauseAktiv, kiSteuerungLesen, kiSteuerungUnlesbar, kiSteuerungProtokollZeilen, kiPauseDurchBetriebsrat,
  intelligenceErlaubt, kiPlanerEntscheidung,
} from "../server/lib/ki-steuerung.mjs";

const SCHALTER = "CENTRIC_KI_BR_PAUSE";
let schalterVorher;
beforeAll(() => { schalterVorher = process.env[SCHALTER]; delete process.env[SCHALTER]; });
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
      const r = schreibe(s, bestandMit(k), umbenennen);
      expect(r.abgewiesen, `${name}/${s}: ${r.grund}`).toBe(false);
      expect(KI(r.bestand), `${name}/${s}`).toEqual(k);
    }
  });
});

describe("die Leitung ändert die Steuerung bei unlesbarem Stand", () => {
  it("beide Pausen bleiben (synthetisch, Rolle system), das Ersetzen steht im Protokoll — ohne Personenkennung, ohne Inhalt", () => {
    for (const [name, k] of GANZ_UNLESBAR) {
      const r = schreibe("leitung", bestandMit(k), steuere({ funktionen: { F3: { an: true } } }));
      expect(r.abgewiesen, `${name}: ${r.grund}`).toBe(false);
      const e = r.bestand.mandanten[0].einstellungen;
      const s = kiSteuerungLesen(e);
      expect(s, name).toBeTruthy();
      expect(s.funktionen.F3.an, name).toBe(true);                               // die Absicht wirkt
      expect(s.pause, name).toMatchObject({ aktiv: true, vonRolle: "system", vonPerson: null });
      expect(s.leitungPause, name).toMatchObject({ aktiv: true, vonRolle: "system", vonPerson: null });
      expect(kiPauseAktiv(e), name).toBe(true);
      expect(intelligenceErlaubt(r.bestand.mandanten[0], "F3", "leitung", { prozess: "an" }), name).toBe(false);
      expect(kiPlanerEntscheidung(e), name).toBe("KI_PAUSIERT");
      const ersetzt = s.protokoll.find((x) => x.art === "steuerung-unlesbar-ersetzt");
      expect(ersetzt, name).toMatchObject({ ziel: "betrieb", vonRolle: "leitung", vonPerson: null });
      expect(typeof ersetzt.wert, name).toBe("string");
      expect(JSON.stringify(ersetzt), name).not.toMatch(/kaputt|"l1"|pause/);       // nur die Art des Werts, keine Person, kein Inhalt
      expect(["null", "text", "liste", "zahl", "wahrheitswert"], name).toContain(ersetzt.wert);
      expect(s.protokoll.findIndex((x) => x.art === "steuerung-unlesbar-ersetzt"), name).toBe(0);
      expect(s.protokoll.some((x) => x.art === "funktion-an"), name).toBe(true);
      /* Betriebsprotokoll des Servers: Art, Ziel, Rolle */
      const zeilen = kiSteuerungProtokollZeilen(bestandMit(k), r.bestand);
      expect(zeilen, name).toContain("steuerung-unlesbar-ersetzt betrieb (leitung)");
      for (const z of zeilen) expect(z).not.toMatch(/l1|Haus|kaputt/);
    }
  });
  it("Aufheben ist ein eigenes, protokolliertes Ereignis; jede Pause einzeln; erst beide aufgehoben ist frei", () => {
    for (const [name, k] of GANZ_UNLESBAR) {
      const nurBr = schreibe("leitung", bestandMit(k), steuere({ pause: { aktiv: false } }));
      expect(nurBr.abgewiesen, `${name}: ${nurBr.grund}`).toBe(false);
      const s1 = kiSteuerungLesen(nurBr.bestand.mandanten[0].einstellungen);
      expect(s1.pause, name).toMatchObject({ aktiv: false, vonRolle: "leitung" });
      expect(s1.leitungPause, name).toMatchObject({ aktiv: true, vonRolle: "system" });
      expect(s1.protokoll.map((x) => x.art), name).toEqual(["steuerung-unlesbar-ersetzt", "pause-aufgehoben"]);
      expect(kiPauseAktiv(nurBr.bestand.mandanten[0].einstellungen), name).toBe(true);           // Leitungspause hält
      const beide = schreibe("leitung", bestandMit(k), steuere({ pause: { aktiv: false }, leitungPause: { aktiv: false } }));
      const s2 = kiSteuerungLesen(beide.bestand.mandanten[0].einstellungen);
      expect(s2.protokoll.map((x) => x.art), name).toEqual(["steuerung-unlesbar-ersetzt", "pause-aufgehoben", "leitungspause-aufgehoben"]);
      expect(kiPauseAktiv(beide.bestand.mandanten[0].einstellungen), name).toBe(false);
      expect(kiBrPauseAktiv(beide.bestand.mandanten[0].einstellungen), name).toBe(false);
    }
  });
  it("die Einstellungen selbst unlesbar (Text, Liste): ein Speichervorgang ersetzt sie nicht still — beide Pausen bleiben, mit Vermerk", () => {
    for (const [name, e0] of [["Text", "kaputt"], ["Liste", []]]) {
      const alt = bestandMit(undefined); alt.mandanten[0].einstellungen = e0;
      expect(kiPauseAktiv(e0), name).toBe(true);
      const neu = kopie(alt); neu.mandanten[0].name = "Haus umbenannt"; neu.mandanten[0].einstellungen = { geoPruefung: false };
      const e = zusammenfuehren(alt, neu, SITZ.leitung);
      expect(e && e.verweigert, name).toBeFalsy();
      const m = e.mandanten[0];
      expect(kiPauseAktiv(m.einstellungen), name).toBe(true);
      const s = kiSteuerungLesen(m.einstellungen);
      expect(s.protokoll[0], name).toMatchObject({ art: "steuerung-unlesbar-ersetzt", wert: `einstellungen-${name === "Text" ? "text" : "liste"}`, vonPerson: null });
    }
  });
  it("Hauptschalter und Frage heben keine Pause auf (kein Umweg)", () => {
    for (const [name, k] of GANZ_UNLESBAR) {
      const r = schreibe("leitung", bestandMit(k), steuere({ betriebsratFrage: { antwort: "nein" }, betrieb: { an: true }, funktionen: { F3: { an: true } } }));
      expect(r.abgewiesen, `${name}: ${r.grund}`).toBe(false);
      expect(kiPauseAktiv(r.bestand.mandanten[0].einstellungen), name).toBe(true);
      expect(intelligenceErlaubt(r.bestand.mandanten[0], "F3", "leitung", { prozess: "an" }), name).toBe(false);
    }
  });
  it("Gegenprobe Teilfelder ungültig: unverändert synthetische Pause, ohne Ersatz-Ereignis (der Stand war lesbar)", () => {
    for (const [name, k] of TEIL_UNLESBAR) {
      const r = schreibe("leitung", bestandMit(k), steuere({ funktionen: { F3: { an: true } } }));
      expect(r.abgewiesen, `${name}: ${r.grund}`).toBe(false);
      expect(kiPauseAktiv(r.bestand.mandanten[0].einstellungen), name).toBe(true);
      expect(KI(r.bestand).protokoll.some((x) => x.art === "steuerung-unlesbar-ersetzt"), name).toBe(false);
    }
  });
});

describe("Rollen, Betriebsrat-Weg, Mandantentrennung, Sicht", () => {
  it("keine andere Rolle verändert oder ersetzt den unlesbaren Stand", () => {
    for (const [name, k] of GANZ_UNLESBAR) for (const s of ["planer", "kunde", "leitungDemo", "subplaner", "mitarbeiter", "betriebsrat", "betreiber"]) {
      const r = schreibe(s, bestandMit(k), steuere({ pause: { aktiv: false }, leitungPause: { aktiv: false }, betrieb: { an: true }, funktionen: { F3: { an: true } } }));
      expect(KI(r.bestand), `${name}/${s}`).toEqual(k);
    }
  });
  it("der Weg des Betriebsrats ist unverändert (Schalter aus: nichts; an: nur Pause setzen, nie aufheben)", () => {
    for (const [name, k] of GANZ_UNLESBAR) {
      const alt = bestandMit(k);
      const neu = kopie(alt); neu.mandanten[0].einstellungen.kiSteuerung = { pause: { aktiv: true } };
      expect(zusammenfuehren(alt, neu, SITZ.betriebsrat), name).toBeNull();                       // Schalter aus
      const r = kiPauseDurchBetriebsrat(alt.mandanten[0], neu.mandanten[0], SITZ.betriebsrat, { schalter: true, jetzt: new Date().toISOString() });
      expect(r && r.mandant && r.mandant.einstellungen.kiSteuerung.pause, name).toMatchObject({ aktiv: true, vonRolle: "betriebsrat" });
      const auf = kopie(alt); auf.mandanten[0].einstellungen.kiSteuerung = { pause: { aktiv: false } };
      expect(kiPauseDurchBetriebsrat(alt.mandanten[0], auf.mandanten[0], SITZ.betriebsrat, { schalter: true }), name).toBeNull();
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
    expect(br.protokoll.some((x) => x.art === "steuerung-unlesbar-ersetzt")).toBe(true);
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
  it("Änderung an der Steuerung: Pausen bleiben, Ersatz-Ereignis im Protokoll; Aufheben als eigenes Ereignis", async () => {
    for (const [name, k] of [["Text", "kaputt"], ["null", null], ["Liste", []]]) {
      await setzeStand(k);
      const p = await leitungSchreibt(steuere({ funktionen: { F3: { an: true } } }));
      expect(p.status, `${name}: ${p.roh}`).toBe(200);
      let s = kiSteuerungLesen((await gespeichert()).einstellungen);
      expect(s.pause, name).toMatchObject({ aktiv: true, vonRolle: "system" });
      expect(s.leitungPause, name).toMatchObject({ aktiv: true, vonRolle: "system" });
      expect(s.protokoll.map((x) => x.art), name).toEqual(["steuerung-unlesbar-ersetzt", "funktion-an"]);
      /* Aufheben jetzt wie bei jedem gültigen Stand: mit dem Stempel der gesehenen Pause */
      const auf = await leitungSchreibt((m) => {
        const kk = m.einstellungen.kiSteuerung;
        m.einstellungen.kiSteuerung = { ...kk, pause: { aktiv: false, am: kk.pause.am, nr: kk.pause.nr },
          leitungPause: { aktiv: false, am: kk.leitungPause.am, nr: kk.leitungPause.nr } };
      });
      expect(auf.status, `${name}: ${auf.roh}`).toBe(200);
      s = kiSteuerungLesen((await gespeichert()).einstellungen);
      expect(s.protokoll.map((x) => x.art), name).toEqual(["steuerung-unlesbar-ersetzt", "funktion-an", "pause-aufgehoben", "leitungspause-aufgehoben"]);
      expect(kiPauseAktiv((await gespeichert()).einstellungen), name).toBe(false);
    }
  }, 180000);
});
