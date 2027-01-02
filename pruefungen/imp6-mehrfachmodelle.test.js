/* ==========================================================================
   IMP-6 Teil 2 — MEHRERE SCHICHTMODELLE JE PERSON (serverseitig, ohne Aktivierung)

   Betreiberentscheidung 2026-11-13. Geprüft wird die Bibliothek
   server/lib/schichtzuordnung.mjs rein und über den echten Handler
   (GET/PUT /api/bestand, POST /api/bestand/teile) mit Dateiablage, echten
   Sitzungen und absichtlich manipulierten Rümpfen:

   A. Bibliothek: genau ein Modell je Tag oder ausdrücklich keine/mehrdeutig/
      ungültig (nie still entschieden); Prüfung der ganzen Liste (Form,
      Kennung, Modell, Datum, Reihenfolge, Versatz, Überschneidung (Lücke zulässig, Frage 5),
      Obergrenzen); Altbestand = implizites Betriebsmodell; Zykluslage über
      Zeitumstellung und Schalttag.
   1. Lesen je Rolle: Planung, Leitung, Kundenrolle alles; Beschäftigte seit
      IMP-6 Q4 nur die eigenen Zuordnungen und deren Modelle ohne Stempel.
   2. Schreiben je Rolle: jede andere Rolle ändert nichts; erlaubte Rollen
      schreiben, Wann/Wer/Version vom Server (Fälschungen verfallen).
   3. Kontrollierte Klärung: mehrdeutige oder unvollständige Listen werden
      abgewiesen (deutscher Grund), nichts gespeichert.
   4. Historischer Schutz: vergangene Tage, heute, freigegebene und
      abgeschlossene Monate, geänderte Zyklustage eines geltenden Modells.
   5. Veraltete Kopie, Altbestand-Rundweg (keine Migration, kein neues Feld).
   6. Teilweg ist nie großzügiger als der Voll-PUT.
   7. Protokoll: nur Kennungen, keine Namen, keine Modellnamen.
   8. Importvorschau mit zwei Modellen je Person (ohne Schreiben, Schalter aus).
   9. Stabile 403-Codes SCHICHTMODELL_… (Voll- und Teilweg) und Schalter CENTRIC_SCHICHTMODELL_PFLEGE (nur
      Anzeige; aus: Modelle/Zuordnungen bleiben beim Speichern anderer Daten byte-gleich, Schreibweg unverändert).

   Aufruf: npx vitest run pruefungen/imp6-mehrfachmodelle.test.js --testTimeout=120000
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import * as L from "../server/lib/schichtzuordnung.mjs";
import { schichtVorschau } from "../server/lib/import/schichtvorschau.mjs";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";
import { imWirkungsRaum } from "../server/lib/wirkungsraum.mjs";


const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, imp, B, G, sitzungAnlegen, spur;
const kopie = (x) => JSON.parse(JSON.stringify(x));

const HEUTE = heuteBerlin();
const plus = (s, n) => L.plusTage(s, n);
/** Erster Tag des n-ten Folgemonats. */
const monat = (n) => new Date(Date.UTC(Number(HEUTE.slice(0, 4)), Number(HEUTE.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 10);
const M1 = monat(1), M2 = monat(2), M3 = monat(3);

let nr = 0;
async function anfrage(pfad, { methode = "GET", rumpf, token, handler } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.78.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  /* W71 (Opus zur Raumbindung): wie server.mjs je Anfrage ein Kontext für den Raum der Planwirkung (wirkungsraum.mjs). */
  const a = await imWirkungsRaum(null, () => (handler || daten)(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: typeof rumpf === "string" ? rumpf : JSON.stringify(rumpf || {}) }) }), {}));
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}

const ROLLEN = {
  LT: { rolle: "leitung", person: "l1" },
  KU: { rolle: "kunde", person: null },
  PL: { rolle: "planer", person: "p1" },
  SV: { rolle: "subplaner", person: "s1", einheit: "e1" },
  MA: { rolle: "mitarbeiter", person: "m0" },
  MA_EIGEN: { rolle: "mitarbeiter", person: "a1" },
  BR: { rolle: "betriebsrat", person: "r1" },
  BT: { rolle: "betreiber", person: null },
  DL: { rolle: "leitung", person: "l1", demo: true },
  DP: { rolle: "planer", person: "p1", demo: true },
  LT2: { rolle: "leitung", person: "l1", betrieb: 1, mandant: "m2" },
};
const ERLAUBT = ["LT", "KU", "PL"];
const NICHT = ["SV", "MA", "MA_EIGEN", "BR"];
const MARKE = "MODELLNAME-GEHEIM-4711";
const STEMPEL = { geaendertAm: "2026-06-01T10:00:00.000Z", geaendertVon: "l1", version: 2 };

const person = (id, rolle, einheit, extra = {}) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit,
  status: "aktiv", geburtstag: "1980-01-01", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }],
  telefon: "0", email: `${id}@example.org`, personalnummer: `PN-${id}`, ...extra });
const MODELLE = () => [{ id: "tag", name: MARKE, tage: ["F", "F", "-"], ...STEMPEL }, { id: "nacht", name: "Nacht", tage: ["N", "N", "-", "-"], ...STEMPEL }];
const ZUORDNUNGEN_A1 = () => [{ id: "a1-alt", modellId: "betrieb", gueltigAb: null, gueltigBis: "2026-06-30", ...STEMPEL },
  { id: "a1-tag", modellId: "tag", gueltigAb: "2026-07-01", gueltigBis: null, versatz: 0, ...STEMPEL }];

function bestand({ mit = true, freigegeben = [], abgeschlossen = [] } = {}) {
  const einheiten = [{ id: "e1", name: "WB 1", versatzTage: 0 }, { id: "e2", name: "WB 2", versatzTage: 0 }];
  const betrieb = (id, name) => ({
    id, name, branche: "pflege", bundesland: "BE", einheitLabel: "Wohnbereich", status: "aktiv", stichtag: null, laeuftAb: null, pakete: [], matrix: null,
    einheiten: kopie(einheiten), dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }, { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 }],
    zyklus: { wochen: 1, tage: ["F", "F", "-", "F", "F", "-", "-"], vorlage: null }, anker: "2026-01-05",
    zuschlaege: [], einstellungen: { ruhezeit: 11, maxFolge: 6 }, rollennamen: {}, briefing: [], aufgaben: [], qualifikationen: [],
    genehmigungsstufen: [], tarifwerk: null, version: 9, stand: 1,
    personen: [person("m0", "mitarbeiter", "e1"), person("a1", "mitarbeiter", "e1", mit ? { schichtmodellZuordnungen: ZUORDNUNGEN_A1() } : {}),
      person("r1", "betriebsrat", "ALLE"), person("s1", "subplaner", "e1"), person("p1", "planer", "ALLE"), person("l1", "leitung", "ALLE")],
    abweichungen: {}, planstaende: {}, freigaben: Object.fromEntries(freigegeben.map((m) => [m, { am: "2026-11-01T00:00:00.000Z", wer: "l1" }])),
    unterschreitungen: [], belegung: {}, therapie: {}, aushang: [],
    monatsabschluss: Object.fromEntries(abgeschlossen.map((m) => [m, { abgeschlossen: true, am: "2026-11-01T00:00:00.000Z", wer: "l1", verlauf: [] }])),
    istEingefroren: {}, standorte: [], abwesenheiten: [], krankmeldungen: [], anfragen: [], wuensche: [], einspruenge: [], ausschreibungen: [],
    selbstplanung: [], nachrichten: [], notrufe: [], erfassung: {}, einstempeln: {}, fahrzeiten: {}, checks: {}, ansichten: {},
    kompetenzen: [], einarbeitung: [], aenderungen: [], bestaetigungen: [], dienstbuch: [], uebergaben: [], protokoll: [],
    notizen: {}, tagesnotizen: {}, tarif: "pro", seit: "2026-01-01", preisgestaltung: {}, kontakt: "k@example.org",
    ...(mit ? { schichtmodelle: MODELLE() } : {}),
  });
  return { version: 9, stand: 1, mandanten: [betrieb("m1", "Haus"), betrieb("m2", "Haus 2")] };
}

let raumNr = 0;
async function neuerRaum({ rollen = Object.keys(ROLLEN), ...opt } = {}) {
  const raum = `imp6-mm-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(bestand(opt))), { durch: "Pruefung" });
  const token = {};
  for (const k of rollen) {
    const r = ROLLEN[k];
    token[k] = (await sitzungAnlegen({ bestand: raum, name: `V N${r.person}`, rolle: r.rolle, person: r.person, betrieb: r.betrieb || 0,
      mandantId: r.mandant || "m1", einheit: r.einheit || null, ...(r.demo ? { demo: true } : {}) }, 2 * 3600 * 1000)).token;
  }
  return { raum, token };
}
async function gespeichert(raum) {
  const g = await B.bestandLesenStreng(laden(), raum);
  const m1 = g.bestand.mandanten.find((m) => m.id === "m1");
  return { bestand: g.bestand, m1, m2: g.bestand.mandanten.find((m) => m.id === "m2"), a1: m1.personen.find((p) => p.id === "a1") };
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-imp6-mm-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  delete process.env.CENTRIC_IMPORT_AKTIV;
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  spur = () => getStore({ name: "centric-spur" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  imp = (await import("../server/funktionen/import.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
});
afterAll(async () => {
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

async function schreibeAls(token, k, aendern, { roh } = {}) {
  const g = await anfrage("/api/bestand", { token: token[k] });
  expect(g.status, `${k}: Lesen`).toBe(200);
  const rumpf = { bestand: kopie(g.bestand), etag: g.etag, durch: "Pruefung" };
  const m = rumpf.bestand.mandanten.find((x) => x.id === (ROLLEN[k].mandant || "m1"));
  aendern(m, rumpf);
  return anfrage("/api/bestand", { methode: "PUT", token: token[k], rumpf: roh ? roh(rumpf) : rumpf });
}
const pA1 = (m) => m.personen.find((p) => p.id === "a1");
/** Gültige Änderung: ab M2 das Nachtmodell (Versatz 1), mit gefälschten Stempeln. */
const WECHSEL = (m) => {
  const p = pA1(m);
  p.schichtmodellZuordnungen = [ZUORDNUNGEN_A1()[0], { ...ZUORDNUNGEN_A1()[1], gueltigBis: plus(M2, -1), geaendertVon: "fremd" },
    { id: "a1-nacht", modellId: "nacht", gueltigAb: M2, gueltigBis: null, versatz: 1, geaendertAm: "1999-01-01T00:00:00.000Z", geaendertVon: "fremd", version: 99 }];
};

/* ------------------------------------------------------------------------ */
describe("A. Bibliothek: genau ein Modell oder ausdrücklich Klärung", () => {
  const m = { dienstarten: [{ id: "F" }, { id: "N" }], schichtmodelle: MODELLE(), zyklus: { tage: ["F", "-"] }, anker: "2026-01-05",
    einheiten: [{ id: "e1", versatzTage: 0 }] };
  const verz = L.modellVerzeichnis(m);
  const p = { id: "a1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], schichtmodellZuordnungen: ZUORDNUNGEN_A1() };
  it("Altbestand ohne Feld oder mit leerer Liste: das Betriebsmodell, unbefristet", () => {
    for (const q of [{ id: "x" }, { id: "x", schichtmodellZuordnungen: [] }])
      for (const d of ["1999-01-01", HEUTE, "2099-12-31"]) expect(L.anzuwendendesModell(m, q, d)).toMatchObject({ art: "modell", modellId: "betrieb", quelle: "betrieb" });
  });
  it("je Tag genau ein Modell aus der Zuordnung", () => {
    expect(L.anzuwendendesModell(m, p, "2026-06-30")).toMatchObject({ art: "modell", modellId: "betrieb", zuordnungId: "a1-alt" });
    expect(L.anzuwendendesModell(m, p, "2026-07-01")).toMatchObject({ art: "modell", modellId: "tag", zuordnungId: "a1-tag", anker: "2026-07-01", versatz: 0 });
  });
  it("Überschneidung: mehrdeutig mit beiden Kennungen, keine stille Wahl", () => {
    const q = { schichtmodellZuordnungen: [{ id: "a", modellId: "tag", gueltigAb: "2027-01-01", gueltigBis: null }, { id: "b", modellId: "nacht", gueltigAb: "2027-02-01", gueltigBis: null }] };
    expect(L.anzuwendendesModell(m, q, "2027-02-10")).toEqual({ art: "mehrdeutig", zuordnungIds: ["a", "b"] });
    expect(L.anzuwendendesModell(m, q, "2026-12-31")).toEqual({ art: "keine" });
    expect(L.modellDienstAm(m, q, "2027-02-10").art).toBe("mehrdeutig");
  });
  it("fehlerhafte Daten: ungültig statt geraten", () => {
    expect(L.anzuwendendesModell(m, p, "2027-02-30").art).toBe("ungueltig");
    expect(L.anzuwendendesModell(m, { schichtmodellZuordnungen: [{ id: "a", modellId: "weg", gueltigAb: "2026-01-01", gueltigBis: null }] }, "2026-02-01"))
      .toEqual({ art: "ungueltig", grund: "modell-unbekannt" });
    expect(L.anzuwendendesModell(m, { schichtmodellZuordnungen: [{ id: "a", modellId: "tag", gueltigAb: "1.1.2026", gueltigBis: null }] }, "2026-02-01").art).toBe("ungueltig");
  });
  it("Zykluslage: über Zeitumstellung (März/Oktober) und Schalttag gleichmäßig weiter", () => {
    const q = { schichtmodellZuordnungen: [{ id: "a", modellId: "nacht", gueltigAb: "2027-03-01", gueltigBis: null, versatz: 0 }] };
    const folge = (von, n) => Array.from({ length: n }, (_, i) => L.modellDienstAm(m, q, plus(von, i)).dienstId);
    expect(folge("2027-03-26", 8)).toEqual(folge("2027-03-02", 8));        // über 2027-03-28 (Umstellung): 24 Tage = 6 Zyklen
    /* Zyklustag = Kalendertage seit Beginn modulo 4 — unabhängig von 23- oder 25-Stunden-Tagen. */
    const idx = (d) => ((Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8)) - Date.UTC(2027, 2, 1)) / 864e5) % 4;
    for (const d of ["2027-03-27", "2027-03-28", "2027-03-29", "2027-10-30", "2027-10-31", "2027-11-01", "2028-02-28", "2028-02-29", "2028-03-01"])
      expect(L.modellDienstAm(m, q, d).dienstId, d).toBe(["N", "N", null, null][idx(d)]);
  });
  it("Prüfung der Liste: gültig, und jeder Klärungsfall mit eigenem Code", () => {
    expect(L.pruefeZuordnungen(ZUORDNUNGEN_A1(), verz)).toBeNull();
    expect(L.pruefeZuordnungen([], verz)).toBeNull();
    const z = (x) => ({ id: "z", modellId: "tag", gueltigAb: "2027-01-01", gueltigBis: null, ...x });
    const faelle = [
      ["FORM", "x"], ["FORM", [1]], ["FORM", [z({ extra: 1 })]], ["KENNUNG", [z({ id: "mit leer" })]],
      ["DOPPELT", [z({ gueltigBis: "2027-01-31" }), z({ gueltigAb: "2027-02-01" })]],
      ["MODELL_UNBEKANNT", [z({ modellId: "gibtsnicht" })]], ["DATUM", [z({ gueltigAb: "2027-02-30" })]], ["DATUM", [{ id: "z", modellId: "tag", gueltigAb: "2027-01-01" }]],
      ["REIHENFOLGE", [z({ gueltigBis: "2026-12-31" })]], ["ANKER", [z({ gueltigAb: null })]], ["VERSATZ", [z({ versatz: 3 })]], ["VERSATZ", [z({ versatz: -1 })]],
      ["VERSATZ", [z({ modellId: "betrieb", versatz: 1 })]],
      ["UEBERSCHNEIDUNG", [z({ id: "a" }), z({ id: "b", gueltigAb: "2027-06-01" })]],
      ["UEBERSCHNEIDUNG", [z({ id: "a", modellId: "betrieb", gueltigAb: null }), z({ id: "b", gueltigAb: "2027-06-01" })]],
      ["ZU_VIELE", Array.from({ length: 51 }, (_, i) => z({ id: `z${i}`, gueltigAb: plus("2027-01-01", i), gueltigBis: plus("2027-01-01", i) }))],
    ];
    for (const [code, liste] of faelle) expect(L.pruefeZuordnungen(liste, verz), code).toMatchObject({ code });
    /* Umgestellt (Betreiberentscheidung 2026-11-14 Frage 5, „kein Schichtmodell“ zulässig): Eine Lücke war bis dahin der
       Befund LUECKE; jetzt ist die Liste gültig, an den Tagen dazwischen gilt „keine“ (pruefungen/imp6-zyklen-grenzfaelle.test.js Q5). */
    expect(L.pruefeZuordnungen([z({ id: "a", gueltigBis: "2027-01-31" }), z({ id: "b", gueltigAb: "2027-02-02" })], verz)).toBeNull();
  });
  it("Modellliste: reservierte Kennung, unbekannte Dienstart, Grenzen", () => {
    expect(L.pruefeModelle(MODELLE(), m.dienstarten)).toBeNull();
    expect(L.pruefeModelle([{ id: "betrieb", name: "x", tage: ["F"] }], m.dienstarten)).toMatchObject({ code: "KENNUNG" });
    expect(L.pruefeModelle([{ id: "a", name: "x", tage: ["Z"] }], m.dienstarten)).toMatchObject({ code: "DIENSTART" });
    expect(L.pruefeModelle([{ id: "a", name: "x", tage: [] }], m.dienstarten)).toMatchObject({ code: "TAGE" });
    expect(L.pruefeModelle([{ id: "a", name: "x", tage: new Array(1001).fill("-") }], m.dienstarten)).toMatchObject({ code: "TAGE" });
    expect(L.pruefeModelle(Array.from({ length: 51 }, (_, i) => ({ id: `m${i}`, name: "x", tage: ["-"] })), m.dienstarten)).toMatchObject({ code: "ZU_VIELE" });
    expect(L.pruefeModelle([{ id: "a", name: "x".repeat(81), tage: ["-"] }], m.dienstarten)).toMatchObject({ code: "NAME" });
  });
});

/* ------------------------------------------------------------------------ */
describe("1. Lesen je Rolle", () => {
  /* UMGESTELLT mit IMP-6 Q4 (Betreiberentscheidung 2026-11-14, „Beschäftigte sehen ihr eigenes Modell“; offengelegt im PR):
     Bis dahin sah MA_EIGEN (a1) wie alle anderen nichts. Jetzt sieht a1 die eigenen Zuordnungen und nur das Modell „tag“
     (das eine eigene Zuordnung nennt) — beides OHNE Wann/Wer/Version; das Modell „nacht“ nicht. Für alle übrigen Rollen
     dieses Abschnitts (MA fremd, SV mit a1 im eigenen Bereich, BR, BT) gilt die Prüfung unverändert streng. Die volle
     Matrix Rolle × Feld × Person steht in pruefungen/imp6-eigenes-modell.test.js. */
  it("Planung, Leitung, Kundenrolle sehen Modelle und Zuordnungen; Beschäftigte nur die eigenen ohne Stempel; alle anderen nichts davon", async () => {
    const { token } = await neuerRaum();
    for (const k of ERLAUBT) {
      const g = await anfrage("/api/bestand", { token: token[k] });
      const m = g.bestand.mandanten[0];
      expect(JSON.stringify(m.schichtmodelle), k).toContain(MARKE);
      expect(pA1(m).schichtmodellZuordnungen, k).toHaveLength(2);
    }
    for (const k of NICHT.filter((x) => x !== "MA_EIGEN").concat("BT")) {
      const g = await anfrage("/api/bestand", { token: token[k] });
      expect(g.status, k).toBe(200);
      const s = JSON.stringify(g);
      expect(s, k).not.toContain(MARKE);
      expect(s, k).not.toContain("schichtmodellZuordnungen");
      expect(s, k).not.toContain("a1-tag");
    }
    const g = await anfrage("/api/bestand", { token: token.MA_EIGEN });
    expect(g.status).toBe(200);
    const m = g.bestand.mandanten[0];
    const ohneStempel = ({ geaendertAm: _a, geaendertVon: _v, version: _n, ...rest }) => rest;
    expect(pA1(m).schichtmodellZuordnungen).toEqual(ZUORDNUNGEN_A1().map(ohneStempel));
    expect(m.schichtmodelle).toEqual([{ id: "tag", name: MARKE, tage: ["F", "F", "-"] }]);
    for (const p of m.personen) if (p.id !== "a1") expect(Object.prototype.hasOwnProperty.call(p, "schichtmodellZuordnungen"), p.id).toBe(false);
    const s = JSON.stringify(g);
    expect(s).not.toContain(STEMPEL.geaendertAm);
    expect(s).not.toContain('"nacht"');
  });
});

/* ------------------------------------------------------------------------ */
describe("2. Schreiben je Rolle mit manipulierten Rümpfen", () => {
  const FAELLE = {
    "gültiger Wechsel mit gefälschten Stempeln": WECHSEL,
    "Zuordnungen geleert": (m) => { pA1(m).schichtmodellZuordnungen = []; },
    "Unsinn statt Liste": (m) => { pA1(m).schichtmodellZuordnungen = "x"; },
    "Zuordnung an fremder Person angelegt": (m) => { m.personen.find((p) => p.id === "m0").schichtmodellZuordnungen = [{ id: "z", modellId: "tag", gueltigAb: M2, gueltigBis: null }]; },
    "Modelle ersetzt": (m) => { m.schichtmodelle = [{ id: "boese", name: "x", tage: ["F"] }]; },
    "Modelle als Unsinn": (m) => { m.schichtmodelle = 7; },
  };
  for (const k of NICHT) {
    for (const [name, aendern] of Object.entries(FAELLE)) {
      it(`${k} (${ROLLEN[k].rolle}): ${name} ändert nichts`, async () => {
        const { raum, token } = await neuerRaum({ rollen: [k] });
        const vorher = await gespeichert(raum);
        const a = await schreibeAls(token, k, aendern);
        expect([200, 403], JSON.stringify(a).slice(0, 200)).toContain(a.status);
        const nachher = await gespeichert(raum);
        expect(nachher.m1.schichtmodelle, k).toEqual(vorher.m1.schichtmodelle);
        expect(nachher.m1.personen.map((p) => p.schichtmodellZuordnungen ?? null), k).toEqual(vorher.m1.personen.map((p) => p.schichtmodellZuordnungen ?? null));
      });
    }
  }
  it("Betreiber: gefälschte Modelle und Zuordnungen bleiben wirkungslos, auch in einem neu angelegten Betrieb", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["BT"] });
    const vorher = await gespeichert(raum);
    const g = await anfrage("/api/bestand", { token: token.BT });
    const rumpf = { bestand: kopie(g.bestand), etag: g.etag, durch: "Pruefung" };
    for (const m of rumpf.bestand.mandanten || []) { m.schichtmodelle = [{ id: "boese", name: "x", tage: ["F"] }]; for (const p of m.personen || []) p.schichtmodellZuordnungen = []; }
    const neu = { ...kopie(rumpf.bestand.mandanten[0]), id: "m3", name: "Haus 3", schichtmodelle: [{ id: "boese", name: "x", tage: ["F"] }] };
    neu.personen = (neu.personen || []).map((p) => ({ ...p, schichtmodellZuordnungen: [{ id: "z", modellId: "boese", gueltigAb: "2020-01-01", gueltigBis: null }] }));
    rumpf.bestand.mandanten.push(neu);
    await anfrage("/api/bestand", { methode: "PUT", token: token.BT, rumpf });
    const nachher = await gespeichert(raum);
    expect(nachher.m1.schichtmodelle).toEqual(vorher.m1.schichtmodelle);
    expect(nachher.a1.schichtmodellZuordnungen).toEqual(vorher.a1.schichtmodellZuordnungen);
    const m3 = nachher.bestand.mandanten.find((m) => m.id === "m3");
    if (m3) {
      expect(Object.prototype.hasOwnProperty.call(m3, "schichtmodelle")).toBe(false);
      expect(JSON.stringify(m3.personen || [])).not.toContain("schichtmodellZuordnungen");
    }
  });
  for (const k of ERLAUBT) {
    it(`${k}: gültiger Wechsel ab ${M2} wird gespeichert; Wann, Wer und Version vom Server`, async () => {
      const { raum, token } = await neuerRaum({ rollen: [k] });
      const a = await schreibeAls(token, k, WECHSEL);
      expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
      const { a1, m1, m2 } = await gespeichert(raum);
      const [alt, tag, nacht] = a1.schichtmodellZuordnungen;
      expect(alt).toEqual(ZUORDNUNGEN_A1()[0]);                                 // unverändert: gespeicherter Datensatz samt Stempel
      expect(tag).toMatchObject({ gueltigBis: plus(M2, -1), version: 3, geaendertVon: ROLLEN[k].person });
      expect(nacht).toMatchObject({ modellId: "nacht", gueltigAb: M2, versatz: 1, version: 1, geaendertVon: ROLLEN[k].person });
      expect(Date.parse(nacht.geaendertAm)).toBeGreaterThan(Date.parse("2026-11-01"));
      expect(L.anzuwendendesModell(m1, a1, M2)).toMatchObject({ art: "modell", modellId: "nacht" });
      expect(L.anzuwendendesModell(m1, a1, plus(M2, -1))).toMatchObject({ art: "modell", modellId: "tag" });
      expect(m2.personen.find((p) => p.id === "a1").schichtmodellZuordnungen).toEqual(ZUORDNUNGEN_A1());   // anderer Betrieb unberührt
    });
  }
  it("Leitung legt ein neues Modell an und ordnet es ab M2 zu; Modellstempel vom Server", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["LT"] });
    const a = await schreibeAls(token, "LT", (m) => {
      m.schichtmodelle.push({ id: "spaet", name: "Spät", tage: ["N", "-"], geaendertVon: "fremd", version: 50 });
      pA1(m).schichtmodellZuordnungen = [ZUORDNUNGEN_A1()[0], { ...ZUORDNUNGEN_A1()[1], gueltigBis: plus(M2, -1) },
        { id: "a1-spaet", modellId: "spaet", gueltigAb: M2, gueltigBis: null }];
    });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
    const { m1 } = await gespeichert(raum);
    expect(m1.schichtmodelle.find((x) => x.id === "spaet")).toMatchObject({ version: 1, geaendertVon: "l1" });
    expect(m1.schichtmodelle.find((x) => x.id === "tag")).toEqual(MODELLE()[0]);
  });
});

/* ------------------------------------------------------------------------ */
describe("3. Kontrollierte Klärung statt stiller Auflösung (Leitung, PUT)", () => {
  const z = (x) => ({ id: "neu", modellId: "nacht", gueltigAb: M2, gueltigBis: null, ...x });
  const basis = () => [ZUORDNUNGEN_A1()[0], { ...ZUORDNUNGEN_A1()[1], gueltigBis: plus(M2, -1) }];
  const FAELLE = {
    "Überschneidung": [/überschneiden/, (m) => { pA1(m).schichtmodellZuordnungen = [ZUORDNUNGEN_A1()[0], ZUORDNUNGEN_A1()[1], z({})]; }],
    "unbekanntes Modell": [/gibt es im Betrieb nicht/, (m) => { pA1(m).schichtmodellZuordnungen = [...basis(), z({ modellId: "gibtsnicht" })]; }],
    "kein Kalenderdatum": [/kein gültiges Datum/, (m) => { pA1(m).schichtmodellZuordnungen = [...basis(), z({ gueltigAb: `${M2.slice(0, 7)}-32` })]; }],
    "Ende vor Beginn": [/vor „Gültig ab“/, (m) => { pA1(m).schichtmodellZuordnungen = [...basis(), z({ gueltigBis: plus(M2, -5) })]; }],
    "Versatz außerhalb des Zyklus": [/Versatz/, (m) => { pA1(m).schichtmodellZuordnungen = [...basis(), z({ versatz: 4 })]; }],
    "unbekanntes Feld": [/Unbekanntes Feld/, (m) => { pA1(m).schichtmodellZuordnungen = [...basis(), z({ admin: true })]; }],
    "doppelte Kennung": [/doppelt/, (m) => { pA1(m).schichtmodellZuordnungen = [...basis(), z({ id: "a1-tag" })]; }],
    "zu viele": [/Höchstens 50/, (m) => { pA1(m).schichtmodellZuordnungen = Array.from({ length: 51 }, (_, i) => z({ id: `z${i}`, gueltigAb: plus(M2, i), gueltigBis: plus(M2, i) })); }],
    "verwendetes Modell entfernt": [/noch Person a1 zugeordnet/, (m) => { m.schichtmodelle = m.schichtmodelle.filter((x) => x.id !== "tag"); }],
    "Modell mit reservierter Kennung": [/reserviert/, (m) => { m.schichtmodelle.push({ id: "betrieb", name: "x", tage: ["F"] }); }],
    "Modell mit unbekannter Dienstart": [/Dienstart des Betriebs/, (m) => { m.schichtmodelle.push({ id: "neu", name: "x", tage: ["Z"] }); }],
  };
  for (const [name, [text, aendern]] of Object.entries(FAELLE)) {
    it(`${name}: abgewiesen mit deutschem Grund, nichts gespeichert`, async () => {
      const { raum, token } = await neuerRaum({ rollen: ["LT"] });
      const vorher = await gespeichert(raum);
      const a = await schreibeAls(token, "LT", aendern);
      expect(a.status).toBe(403);
      expect(String(a.text)).toMatch(text);
      expect(String(a.text)).not.toContain("Na1");                            // kein Name im Grund (er steht auch im Protokoll)
      const nachher = await gespeichert(raum);
      expect(nachher.m1.schichtmodelle).toEqual(vorher.m1.schichtmodelle);
      expect(nachher.a1.schichtmodellZuordnungen).toEqual(vorher.a1.schichtmodellZuordnungen);
    });
  }
  it("__proto__ im rohen JSON ist ein unbekanntes Feld", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["LT"] });
    const vorher = await gespeichert(raum);
    const a = await schreibeAls(token, "LT", (m) => { pA1(m).schichtmodellZuordnungen = [...basis(), z({ id: "proto" })]; },
      { roh: (r) => JSON.stringify(r).replace('"id":"proto"', '"__proto__":{"admin":true},"id":"proto"') });
    expect(a.status).toBe(403);
    expect(({}).admin).toBeUndefined();
    expect((await gespeichert(raum)).a1.schichtmodellZuordnungen).toEqual(vorher.a1.schichtmodellZuordnungen);
  });
  /* Umgestellt (Betreiberentscheidung 2026-11-14 Frage 5): Die Lücke stand bis dahin unter den abgewiesenen Fällen. */
  it("Frage 5: Lücke ab M2 und befristetes Ende werden gespeichert; dort gilt „kein Schichtmodell“, nie still das Betriebsmodell", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["LT"] });
    const a = await schreibeAls(token, "LT", (m) => { pA1(m).schichtmodellZuordnungen = [...basis(),
      z({ gueltigAb: plus(M2, 3), gueltigBis: plus(M3, 9) })]; });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
    const g = await gespeichert(raum);
    expect(g.a1.schichtmodellZuordnungen.map((x) => [x.id, x.gueltigAb, x.gueltigBis])).toEqual([["a1-alt", null, "2026-06-30"],
      ["a1-tag", "2026-07-01", plus(M2, -1)], ["neu", plus(M2, 3), plus(M3, 9)]]);
    expect(g.a1.schichtmodellZuordnungen[2]).toMatchObject({ geaendertVon: "l1", version: 1 });
    for (const d of [M2, plus(M2, 2), plus(M3, 10)]) expect(L.anzuwendendesModell(g.m1, g.a1, d), d).toEqual({ art: "keine" });
    expect(L.anzuwendendesModell(g.m1, g.a1, plus(M2, 3))).toMatchObject({ art: "modell", modellId: "nacht" });
  });
  it("Frage 5: eine Lücke ab heute bleibt rückwirkend und wird abgewiesen; nichts gespeichert", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["LT"] });
    const vorher = await gespeichert(raum);
    const a = await schreibeAls(token, "LT", (m) => { pA1(m).schichtmodellZuordnungen = [ZUORDNUNGEN_A1()[0],
      { ...ZUORDNUNGEN_A1()[1], gueltigBis: plus(HEUTE, -1) }, z({ gueltigAb: M2 })]; });
    expect(a.status).toBe(403);
    expect(String(a.text)).toMatch(/vergangene Tage/);
    expect((await gespeichert(raum)).a1.schichtmodellZuordnungen).toEqual(vorher.a1.schichtmodellZuordnungen);
  });
});

/* ------------------------------------------------------------------------ */
describe("4. Historischer Schutz: kein rückwirkender Wechsel", () => {
  const abgewiesen = async (aendern, opt, text) => {
    const { raum, token } = await neuerRaum({ rollen: ["LT"], ...opt });
    const vorher = await gespeichert(raum);
    const a = await schreibeAls(token, "LT", aendern);
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(403);
    expect(String(a.text)).toMatch(text);
    const nachher = await gespeichert(raum);
    expect(nachher.a1.schichtmodellZuordnungen).toEqual(vorher.a1.schichtmodellZuordnungen);
    expect(nachher.m1.schichtmodelle).toEqual(vorher.m1.schichtmodelle);
  };
  const wechselAb = (tag) => (m) => {
    pA1(m).schichtmodellZuordnungen = [ZUORDNUNGEN_A1()[0], { ...ZUORDNUNGEN_A1()[1], gueltigBis: plus(tag, -1) },
      { id: "a1-nacht", modellId: "nacht", gueltigAb: tag, gueltigBis: null }];
  };
  it("Wechsel ab heute: abgewiesen (vergangene und laufende Tage bleiben)", () => abgewiesen(wechselAb(HEUTE), {}, /vergangene Tage/));
  it("Wechsel in der Vergangenheit: abgewiesen", () => abgewiesen(wechselAb("2026-08-01"), {}, /vergangene Tage/));
  it("bisherige Zuordnung rückwirkend verkürzt (Lücke wird zu „keines“): abgewiesen", () =>
    abgewiesen((m) => { pA1(m).schichtmodellZuordnungen = [ZUORDNUNGEN_A1()[1]]; }, {}, /vergangene Tage/));
  it("Altbestand-Person bekommt ein Modell seit jeher: abgewiesen", () =>
    abgewiesen((m) => { m.personen.find((p) => p.id === "m0").schichtmodellZuordnungen = [{ id: "z", modellId: "tag", gueltigAb: "2025-01-01", gueltigBis: null }]; }, {}, /vergangene Tage/));
  it(`Wechsel ab ${M1} in freigegebenem Monat: abgewiesen`, () => abgewiesen(wechselAb(M1), { freigegeben: [M1.slice(0, 7)] }, /freigegebenen Plan/));
  it(`Wechsel ab ${M2}, abgeschlossener Monat ${M3.slice(0, 7)} (offenes Ende): abgewiesen`, () =>
    abgewiesen(wechselAb(M2), { abgeschlossen: [M3.slice(0, 7)] }, /abgeschlossenen Monat/));
  it("Zyklustage eines Modells, das schon gilt, ändern: abgewiesen", () =>
    abgewiesen((m) => { m.schichtmodelle[0].tage = ["F", "-", "-"]; }, {}, /vergangene Tage/));
  it(`Wechsel ab ${M2}, nur ${M1.slice(0, 7)} freigegeben: erlaubt; ein Modell ohne Zuordnung lässt sich ändern`, async () => {
    const { raum, token } = await neuerRaum({ rollen: ["LT"], freigegeben: [M1.slice(0, 7)] });
    expect((await schreibeAls(token, "LT", wechselAb(M2))).status).toBe(200);
    const b = await neuerRaum({ rollen: ["LT"] });
    const a = await schreibeAls(b.token, "LT", (m) => { m.schichtmodelle[1].tage = ["N", "-", "-"]; });
    expect(a.status, JSON.stringify(a).slice(0, 200)).toBe(200);
    expect((await gespeichert(b.raum)).m1.schichtmodelle[1]).toMatchObject({ tage: ["N", "-", "-"], version: 3 });
    expect((await gespeichert(raum)).a1.schichtmodellZuordnungen).toHaveLength(3);
  });
  it("Zyklustage eines Modells, das erst ab M2 gilt, ändern: erlaubt; in einem freigegebenen Monat nicht", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["LT"] });
    expect((await schreibeAls(token, "LT", wechselAb(M2))).status).toBe(200);
    expect((await schreibeAls(token, "LT", (m) => { m.schichtmodelle[1].tage = ["N", "N", "N", "-"]; })).status).toBe(200);
    expect((await gespeichert(raum)).m1.schichtmodelle[1].tage).toEqual(["N", "N", "N", "-"]);
    await abgewiesen((m) => { wechselAb(M2)(m); }, { freigegeben: [M2.slice(0, 7)] }, /freigegebenen Plan/);
  });
  /* Vorbedingung vor Punkt 6 (Review PR #369, Auflage 1; ENTSCHEIDUNGSLISTE P2-4): Bis hierher speicherte der Server das
     Verkürzen mit 200 und die Zuordnung war danach still „ungültig/versatz“. Jetzt 422 MODELL_VERKUERZT_VERSATZ, nichts
     gespeichert; kein Modulo, kein Ersatzwert. Abschnitt 4b prüft die Grenzfälle. */
  it("Modell verkürzt bei unveränderter künftiger Zuordnung mit Versatz ≥ neue Länge: 422 MODELL_VERKUERZT_VERSATZ, nichts gespeichert", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["LT"] });
    const ab = (m) => { wechselAb(M2)(m); pA1(m).schichtmodellZuordnungen[2].versatz = 3; };
    expect((await schreibeAls(token, "LT", ab)).status).toBe(200);
    const vorher = await gespeichert(raum);
    expect(L.anzuwendendesModell(vorher.m1, vorher.a1, M2)).toMatchObject({ art: "modell", modellId: "nacht", versatz: 3 });
    const a = await schreibeAls(token, "LT", (m) => { m.schichtmodelle[1].tage = ["N", "N", "-"]; });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(422);
    expect(a.code).toBe("MODELL_VERKUERZT_VERSATZ");
    expect(String(a.text)).toMatch(/nacht.*3 Zyklustage.*a1-nacht.*Versatz 3.*Es wurde nichts geändert/);
    expect(a.feld).toBe("mandanten[0].schichtmodelle");
    const g = await gespeichert(raum);
    expect(g.bestand).toEqual(vorher.bestand);
    expect(L.anzuwendendesModell(g.m1, g.a1, M2)).toMatchObject({ art: "modell", modellId: "nacht", versatz: 3 });
  });
  it("neue Person: implizites Modell wie bisher; eigenes Modell ab M2 erlaubt, seit gestern abgewiesen", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["LT"] });
    const a = await schreibeAls(token, "LT", (m) => { m.personen.push({ ...person("n9", "mitarbeiter", "e1"),
      schichtmodellZuordnungen: [{ id: "n9-a", modellId: "betrieb", gueltigAb: null, gueltigBis: plus(M2, -1) }, { id: "n9-b", modellId: "tag", gueltigAb: M2, gueltigBis: null }] }); });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
    expect((await gespeichert(raum)).m1.personen.find((p) => p.id === "n9").schichtmodellZuordnungen).toHaveLength(2);
    await abgewiesen((m) => { m.personen.push({ ...person("n8", "mitarbeiter", "e1"),
      schichtmodellZuordnungen: [{ id: "n8-a", modellId: "tag", gueltigAb: plus(HEUTE, -1), gueltigBis: null }] }); }, {}, /vergangene Tage/);
  });
});

/* ------------------------------------------------------------------------ */
describe("4b. Modell verkürzt, Versatz ≥ n: abweisen statt still ungültig (Vorbedingung vor P2-4 Punkt 6)", () => {
  /* Bibliothek rein: nur verkürzte Modelle, jede Zuordnung zu ihnen, Grenze n−1 erlaubt, n abgewiesen. */
  const betrieb = (tageNacht, zuordnungen) => ({ schichtmodelle: [{ id: "tag", tage: ["F", "F", "-"] }, { id: "nacht", tage: tageNacht }],
    personen: [{ id: "a1", schichtmodellZuordnungen: zuordnungen }, { id: "m0" }] });
  const Z = (versatz, extra = {}) => [{ id: "z1", modellId: "nacht", gueltigAb: M2, gueltigBis: null, ...(versatz === undefined ? {} : { versatz }), ...extra }];
  const ALT4 = ["N", "N", "-", "-"];
  it("Bibliothek: Versatz n abgewiesen, n−1 erlaubt; Code, Kennungen, keine Namen", () => {
    const alt = betrieb(ALT4, Z(3));
    const f = L.modellKuerzungFehler(betrieb(["N", "N", "-"], Z(3)), alt);
    expect(f).toMatchObject({ code: L.MODELL_VERKUERZT_VERSATZ, modellId: "nacht", zuordnungId: "z1", personId: "a1", laenge: 3, versatz: 3 });
    expect(f.grund).toMatch(/erlaubt 0 bis 2/);
    expect(L.modellKuerzungFehler(betrieb(["N", "N", "-"], Z(2)), betrieb(ALT4, Z(2)))).toBeNull();
    expect(L.modellKuerzungFehler(betrieb(["N"], Z(1)), betrieb(ALT4, Z(1)))?.laenge).toBe(1);
    expect(L.modellKuerzungFehler(betrieb(["N"], Z(0)), betrieb(ALT4, Z(0)))).toBeNull();
  });
  it("Bibliothek: nicht verkürzt (gleich lang, länger, neues Modell), fehlender Versatz (= 0) oder anderes Modell: keine Abweisung", () => {
    expect(L.modellKuerzungFehler(betrieb(["F", "N", "-", "-"], Z(3)), betrieb(ALT4, Z(3)))).toBeNull();
    expect(L.modellKuerzungFehler(betrieb(["N", "N", "-", "-", "-"], Z(3)), betrieb(ALT4, Z(3)))).toBeNull();
    expect(L.modellKuerzungFehler(betrieb(["N"], Z(3)), { schichtmodelle: [], personen: [] })).toBeNull();
    expect(L.modellKuerzungFehler(betrieb(["N"], Z(undefined)), betrieb(ALT4, Z(undefined)))).toBeNull();
    expect(L.modellKuerzungFehler(betrieb(["N"], Z(null)), betrieb(ALT4, Z(null)))).toBeNull();
    expect(L.modellKuerzungFehler(betrieb(["N"], [{ id: "z", modellId: "tag", gueltigAb: M2, gueltigBis: null, versatz: 2 }]),
      betrieb(ALT4, [{ id: "z", modellId: "tag", gueltigAb: M2, gueltigBis: null, versatz: 2 }]))).toBeNull();
    expect(L.modellKuerzungFehler(betrieb(["N"], Z(3)), null)).toBeNull();
  });
  it("Bibliothek: jede Zuordnung zählt (auch vergangene oder befristete), und ein Versatz über der alten Länge ebenso", () => {
    const vergangen = Z(3, { gueltigAb: "2020-01-01", gueltigBis: "2020-12-31" });
    expect(L.modellKuerzungFehler(betrieb(["N", "N"], vergangen), betrieb(ALT4, vergangen))?.code).toBe(L.MODELL_VERKUERZT_VERSATZ);
    expect(L.modellKuerzungFehler(betrieb(["N", "N"], Z(9)), betrieb(ALT4, Z(9)))?.versatz).toBe(9);
  });
  it("Bestand: der Betrieb mit verkürztem Modell wird genannt; ein anderer Betrieb ohne Kürzung stört nicht", () => {
    const alt = { mandanten: [{ id: "x", ...betrieb(ALT4, Z(3)) }, { id: "y", ...betrieb(ALT4, Z(3)) }] };
    const neu = { mandanten: [{ id: "x", ...betrieb(ALT4, Z(3)) }, { id: "y", ...betrieb(["N", "N"], Z(3)) }] };
    expect(L.modellKuerzungFehlerBestand(neu, alt)).toMatchObject({ code: "MODELL_VERKUERZT_VERSATZ", feld: "mandanten[1].schichtmodelle" });
    expect(L.modellKuerzungFehlerBestand(alt, alt)).toBeNull();
    expect(L.modellKuerzungFehlerBestand(neu, null)).toBeNull();
  });

  /* Echter Handler. Ausgang: a1 hat ab M2 „nacht“ (4 Tage) mit Versatz v. */
  const ausgang = async (v) => {
    const r = await neuerRaum({ rollen: ["LT", "PL", "KU"] });
    const ab = (m) => { pA1(m).schichtmodellZuordnungen = [ZUORDNUNGEN_A1()[0], { ...ZUORDNUNGEN_A1()[1], gueltigBis: plus(M2, -1) },
      { id: "a1-nacht", modellId: "nacht", gueltigAb: M2, gueltigBis: null, versatz: v }]; };
    expect((await schreibeAls(r.token, "LT", ab)).status).toBe(200);
    return r;
  };
  for (const k of ERLAUBT) {
    it(`${k}: Versatz 3, Modell auf 3 Tage verkürzt: 422, Bestand byte-gleich, Text ohne Modellnamen`, async () => {
      const { raum, token } = await ausgang(3);
      const vorher = await gespeichert(raum);
      const a = await schreibeAls(token, k, (m) => { m.schichtmodelle[1].tage = ["N", "N", "-"]; m.schichtmodelle[0].name = "anders"; });
      expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(422);
      expect(a.code).toBe("MODELL_VERKUERZT_VERSATZ");
      expect(JSON.stringify(a)).not.toMatch(/Nacht|MODELLNAME-GEHEIM|anders/);
      expect((await gespeichert(raum)).bestand).toEqual(vorher.bestand);
    });
  }
  it("Versatz 2 (= n−1), Modell auf 3 Tage verkürzt: 200, Zuordnung gültig", async () => {
    const { raum, token } = await ausgang(2);
    const a = await schreibeAls(token, "LT", (m) => { m.schichtmodelle[1].tage = ["N", "N", "-"]; });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
    const g = await gespeichert(raum);
    expect(g.m1.schichtmodelle[1].tage).toEqual(["N", "N", "-"]);
    expect(L.anzuwendendesModell(g.m1, g.a1, M2)).toMatchObject({ art: "modell", modellId: "nacht", versatz: 2 });
  });
  it("Verkürzen und im selben Speichern den Versatz anpassen: 200 (der Weg, den die Absage nennt)", async () => {
    const { raum, token } = await ausgang(3);
    const a = await schreibeAls(token, "LT", (m) => { m.schichtmodelle[1].tage = ["N", "N", "-"]; pA1(m).schichtmodellZuordnungen[2].versatz = 0; });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
    const g = await gespeichert(raum);
    expect(g.a1.schichtmodellZuordnungen[2]).toMatchObject({ versatz: 0, version: 2 });
    expect(L.anzuwendendesModell(g.m1, g.a1, M2)).toMatchObject({ art: "modell", versatz: 0 });
  });
  it("Verkürzen und im selben Speichern die Zuordnung sonst ändern (Versatz bleibt 3): wie bisher 403 aus der Listenprüfung, nichts gespeichert", async () => {
    const { raum, token } = await ausgang(3);
    const vorher = await gespeichert(raum);
    const a = await schreibeAls(token, "LT", (m) => { m.schichtmodelle[1].tage = ["N", "N", "-"]; pA1(m).schichtmodellZuordnungen[2].gueltigBis = plus(M3, 10); });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(403);
    expect(String(a.text)).toMatch(/Versatz muss eine ganze Zahl von 0 bis 2/);
    expect((await gespeichert(raum)).bestand).toEqual(vorher.bestand);
  });
  it("Verlängern oder Tage tauschen bei gleicher Länge: 200", async () => {
    const { raum, token } = await ausgang(3);
    expect((await schreibeAls(token, "LT", (m) => { m.schichtmodelle[1].tage = ["N", "N", "-", "-", "-"]; })).status).toBe(200);
    expect((await schreibeAls(token, "LT", (m) => { m.schichtmodelle[1].tage = ["N", "-", "N", "-", "-"]; })).status).toBe(200);
    expect((await gespeichert(raum)).m1.schichtmodelle[1].tage).toEqual(["N", "-", "N", "-", "-"]);
  });
  it("gespeicherter Altfehler (Versatz ≥ n aus alter Sicherung): unabhängiges Speichern bleibt 200, Verkürzen dieses Modells 422", async () => {
    const { raum, token } = await ausgang(3);
    const g = await gespeichert(raum);
    const roh = kopie(g.bestand);
    roh.mandanten.find((m) => m.id === "m1").personen.find((p) => p.id === "a1").schichtmodellZuordnungen[2].versatz = 7;
    await B.bestandSchreiben(laden(), raum, roh, { durch: "Pruefung" });
    const u = await schreibeAls(token, "LT", (m) => { m.dienstarten = m.dienstarten.map((d) => (d.id === "F" ? { ...d, ende: "14:15" } : d)); });
    expect(u.status, JSON.stringify(u).slice(0, 300)).toBe(200);
    expect(L.anzuwendendesModell((await gespeichert(raum)).m1, (await gespeichert(raum)).a1, M2)).toEqual({ art: "ungueltig", grund: "versatz" });
    const k = await schreibeAls(token, "LT", (m) => { m.schichtmodelle[1].tage = ["N", "N", "-"]; });
    expect(k.status, JSON.stringify(k).slice(0, 300)).toBe(422);
    expect(k.code).toBe("MODELL_VERKUERZT_VERSATZ");
  });
  it("Teilweg: dasselbe 422 und derselbe Stand wie der Voll-PUT", async () => {
    const { raum, token } = await ausgang(3);
    const vorher = await gespeichert(raum);
    const gA = await anfrage("/api/bestand", { token: token.LT });
    expect(gA.teile).toBeTruthy();
    const m = kopie(gA.bestand.mandanten[0]);
    m.schichtmodelle[1].tage = ["N", "N", "-"];
    const t = await anfrage("/api/bestand/teile", { methode: "POST", token: token.LT, rumpf: { format: 1, epoche: gA.teile.epoche, durch: "Pruefung",
      kern: { schichtmodelle: { basis: gA.teile.versionen["kern:schichtmodelle"], wert: m.schichtmodelle } } } });
    expect(t.status, JSON.stringify(t).slice(0, 300)).toBe(422);
    expect(t.code).toBe("MODELL_VERKUERZT_VERSATZ");
    expect((await gespeichert(raum)).bestand).toEqual(vorher.bestand);
  });
  it("Rolle ohne Modellrecht (Schichtverantwortung, Beschäftigte): Verkürzen bleibt wirkungslos bzw. 403, nie 422, nichts gespeichert", async () => {
    const { raum } = await ausgang(3);
    const vorher = await gespeichert(raum);
    for (const k of ["SV", "MA"]) {
      const token = {};
      const r = ROLLEN[k];
      token[k] = (await sitzungAnlegen({ bestand: raum, name: `V N${r.person}`, rolle: r.rolle, person: r.person, betrieb: 0,
        mandantId: "m1", einheit: r.einheit || null }, 2 * 3600 * 1000)).token;
      const a = await schreibeAls(token, k, (mm) => { if (Array.isArray(mm.schichtmodelle) && mm.schichtmodelle[1]) mm.schichtmodelle[1].tage = ["N", "N", "-"]; });
      expect(a.status, `${k}: ${JSON.stringify(a).slice(0, 200)}`).not.toBe(422);
      expect((await gespeichert(raum)).m1.schichtmodelle, k).toEqual(vorher.m1.schichtmodelle);
    }
  });
});

/* ------------------------------------------------------------------------ */
describe("5. Veraltete Kopie und Altbestand (keine Migration)", () => {
  it("Planung schickt eine Kopie ohne beide Felder und ändert sonst Erlaubtes: 200, Modelle und Zuordnungen bleiben", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["PL"] });
    const vorher = await gespeichert(raum);
    const a = await schreibeAls(token, "PL", (m) => {
      delete m.schichtmodelle;
      for (const p of m.personen) delete p.schichtmodellZuordnungen;
      m.dienstarten = m.dienstarten.map((d) => (d.id === "F" ? { ...d, ende: "14:15" } : d));
    });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
    const nachher = await gespeichert(raum);
    expect(nachher.m1.dienstarten.find((d) => d.id === "F").ende).toBe("14:15");
    expect(nachher.m1.schichtmodelle).toEqual(vorher.m1.schichtmodelle);
    expect(nachher.a1.schichtmodellZuordnungen).toEqual(vorher.a1.schichtmodellZuordnungen);
  });
  it("Rundweg mit Zuordnungen: GET und unveränderter PUT ändern für keine Rolle etwas (Stempel bleiben)", async () => {
    for (const k of [...ERLAUBT, ...NICHT]) {
      const { raum, token } = await neuerRaum({ rollen: [k] });
      const vorher = await gespeichert(raum);
      const a = await schreibeAls(token, k, () => {});
      expect([200, 403], `${k}: ${JSON.stringify(a).slice(0, 150)}`).toContain(a.status);
      const nachher = await gespeichert(raum);
      expect(nachher.m1.schichtmodelle, k).toEqual(vorher.m1.schichtmodelle);
      expect(nachher.m1.personen.map((p) => p.schichtmodellZuordnungen ?? null), k).toEqual(vorher.m1.personen.map((p) => p.schichtmodellZuordnungen ?? null));
    }
  });
  it("Altbestand ohne die Felder: nach dem Rundweg jeder Rolle entsteht keines, alle Personen bleiben beim Betriebsmodell", async () => {
    for (const k of [...ERLAUBT, ...NICHT]) {
      const { raum, token } = await neuerRaum({ rollen: [k], mit: false });
      await schreibeAls(token, k, (m) => { for (const p of m.personen) if (ERLAUBT.includes(k)) p.schichtmodellZuordnungen = []; if (ERLAUBT.includes(k)) m.schichtmodelle = []; });
      const { m1 } = await gespeichert(raum);
      expect(Object.prototype.hasOwnProperty.call(m1, "schichtmodelle"), k).toBe(false);
      for (const p of m1.personen) {
        expect(Object.prototype.hasOwnProperty.call(p, "schichtmodellZuordnungen"), `${k} ${p.id}`).toBe(false);
        expect(L.anzuwendendesModell(m1, p, HEUTE)).toMatchObject({ art: "modell", modellId: "betrieb" });
      }
    }
  });
});

/* ------------------------------------------------------------------------ */
describe("6. Teilweg (POST /api/bestand/teile) ist nie großzügiger als der Voll-PUT", () => {
  const stabil = (x) => {
    if (x === undefined) return "null";
    if (x === null || typeof x !== "object") return JSON.stringify(x);
    if (Array.isArray(x)) return `[${x.map((e) => (e === undefined ? "null" : stabil(e))).join(",")}]`;
    return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stabil(x[k])}`).join(",")}}`;
  };
  const version = (x) => createHash("sha256").update(stabil(x)).digest("hex").slice(0, 32);
  const maske = (x) => JSON.parse(JSON.stringify(x ?? null).replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z/g, "ZEIT"));
  const UEBERLAPPUNG = (m) => { pA1(m).schichtmodellZuordnungen = [...ZUORDNUNGEN_A1(), { id: "x", modellId: "nacht", gueltigAb: M2, gueltigBis: null }]; };
  for (const [fall, aendern] of [["gültiger Wechsel", WECHSEL], ["Überschneidung", UEBERLAPPUNG]]) {
    for (const k of [...ERLAUBT, ...NICHT]) {
      it(`${k}, ${fall}: gleicher Status und gleicher Stand wie der Voll-PUT`, async () => {
        const A = await neuerRaum({ rollen: [k] });
        const Bv = await neuerRaum({ rollen: [k] });
        const gA = await anfrage("/api/bestand", { token: A.token[k] });
        /* Der Teilweg fehlt nur für Rollen ohne Schreibumfang (Betriebsrat); dann muss er abweisen und nichts schreiben. */
        expect(!!gA.teile, `${k}: Teilweg angeboten`).toBe(k !== "BR");
        if (!gA.teile) {
          const m0 = kopie(gA.bestand.mandanten[0]); aendern(m0);
          const t0 = await anfrage("/api/bestand/teile", { methode: "POST", token: A.token[k],
            rumpf: { format: 1, epoche: "x", durch: "Pruefung", kern: { personen: { basis: "0".repeat(32), wert: m0.personen } } } });
          expect(t0.status, `${k}: Teilweg abgewiesen`).toBeGreaterThanOrEqual(400);
          expect((await gespeichert(A.raum)).a1.schichtmodellZuordnungen).toEqual(ZUORDNUNGEN_A1());
          return;
        }
        const m = kopie(gA.bestand.mandanten[0]);
        aendern(m);
        const delta = { format: 1, epoche: gA.teile.epoche, durch: "Pruefung",
          kern: { personen: { basis: gA.teile.versionen["kern:personen"] ?? version(gA.bestand.mandanten[0].personen), wert: m.personen } } };
        const t = await anfrage("/api/bestand/teile", { methode: "POST", token: A.token[k], rumpf: delta });
        const v = await schreibeAls(Bv.token, k, aendern);
        const nachA = await gespeichert(A.raum), nachB = await gespeichert(Bv.raum);
        if (typeof t.code === "string" && t.code.startsWith("TEILE_") && t.code !== "TEILE_KONFLIKT") {
          expect(nachA.a1.schichtmodellZuordnungen, `${k}: früh abgewiesen`).toEqual(ZUORDNUNGEN_A1());
        } else {
          expect(t.status, `${k}: Teil ${JSON.stringify(t).slice(0, 150)} / Voll ${JSON.stringify(v).slice(0, 150)}`).toBe(v.status);
          expect(maske(nachA.a1.schichtmodellZuordnungen), `${k}: Stand`).toEqual(maske(nachB.a1.schichtmodellZuordnungen));
        }
        if (ERLAUBT.includes(k) && fall === "gültiger Wechsel") expect(nachA.a1.schichtmodellZuordnungen.map((x) => x.id)).toEqual(["a1-alt", "a1-tag", "a1-nacht"]);
        else expect(nachA.a1.schichtmodellZuordnungen, k).toEqual(ZUORDNUNGEN_A1());
      });
    }
  }
});

/* ------------------------------------------------------------------------ */
describe("2b. Demo-Rollen und Sitzung eines anderen Betriebs", () => {
  for (const k of ["DL", "DP"]) {
    it(`${k} (${ROLLEN[k].rolle}, Demo): darf wie die Rolle ohne Demo — gültiger Wechsel, Stempel vom Server; Überschneidung abgewiesen`, async () => {
      const { raum, token } = await neuerRaum({ rollen: [k] });
      const a = await schreibeAls(token, k, WECHSEL);
      expect(a.status, JSON.stringify(a).slice(0, 200)).toBe(200);
      expect((await gespeichert(raum)).a1.schichtmodellZuordnungen[2]).toMatchObject({ id: "a1-nacht", version: 1, geaendertVon: ROLLEN[k].person });
      const b = await neuerRaum({ rollen: [k] });
      const u = await schreibeAls(b.token, k, (m) => { pA1(m).schichtmodellZuordnungen = [...ZUORDNUNGEN_A1(), { id: "x", modellId: "nacht", gueltigAb: M2, gueltigBis: null }]; });
      expect(u.status).toBe(403);
      expect((await gespeichert(b.raum)).a1.schichtmodellZuordnungen).toEqual(ZUORDNUNGEN_A1());
    });
  }
  it("Leitung von Betrieb 2 ändert die eigenen Zuordnungen; Betrieb 1 bleibt, auch mit gefälschtem fremdem Betrieb im Rumpf", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["LT2"] });
    const vorher = await gespeichert(raum);
    const a = await schreibeAls(token, "LT2", (m, rumpf) => {
      WECHSEL(m);
      const fremd = kopie(vorher.m1); fremd.schichtmodelle = []; for (const p of fremd.personen) p.schichtmodellZuordnungen = [];
      rumpf.bestand.mandanten = [fremd, ...rumpf.bestand.mandanten];
    });
    const nachher = await gespeichert(raum);
    expect(nachher.m1).toEqual(vorher.m1);
    if (a.status === 200) expect(nachher.m2.personen.find((p) => p.id === "a1").schichtmodellZuordnungen.map((x) => x.id)).toEqual(["a1-alt", "a1-tag", "a1-nacht"]);
    const b = await schreibeAls(token, "LT2", WECHSEL);
    expect(b.status, JSON.stringify(b).slice(0, 200)).toBe(200);
    const n2 = await gespeichert(raum);
    expect(n2.m1).toEqual(vorher.m1);
    expect(n2.m2.personen.find((p) => p.id === "a1").schichtmodellZuordnungen.map((x) => x.id)).toEqual(["a1-alt", "a1-tag", "a1-nacht"]);
  });
  it("Leitung von Betrieb 2 liest die Modelle von Betrieb 1 nicht", async () => {
    const { token } = await neuerRaum({ rollen: ["LT2"] });
    const g = await anfrage("/api/bestand", { token: token.LT2 });
    expect(g.bestand.mandanten.map((m) => m.id)).toEqual(["m2"]);
  });
});

describe("2c. Dienstart, die ein Modell noch nennt, und Prototyp-Härtung", () => {
  it("Dienstart N löschen, solange das Modell nacht sie nennt: abgewiesen mit deutschem Grund", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["LT"] });
    const vorher = await gespeichert(raum);
    const a = await schreibeAls(token, "LT", (m) => { m.dienstarten = m.dienstarten.filter((d) => d.id !== "N"); });
    expect(a.status).toBe(403);
    expect(String(a.text)).toMatch(/Dienstart N wird noch im Schichtmodell nacht verwendet/);
    expect((await gespeichert(raum)).m1.dienstarten).toEqual(vorher.m1.dienstarten);
  });
  it("Altbestand ohne Modelle: Dienstart löschen geht wie bisher", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["LT"], mit: false });
    const a = await schreibeAls(token, "LT", (m) => { m.dienstarten = m.dienstarten.filter((d) => d.id !== "N"); });
    expect(a.status, JSON.stringify(a).slice(0, 200)).toBe(200);
    expect((await gespeichert(raum)).m1.dienstarten.map((d) => d.id)).toEqual(["F"]);
  });
  it("feldZurueck: ein eigener Schlüssel __proto__ wird Feld, nie Prototyp", () => {
    const obj = JSON.parse("{\"__proto__\":{\"admin\":true},\"a\":1,\"x\":2}");
    const r = L.feldZurueck(obj, { x: 3 }, "x");
    expect(Object.getPrototypeOf(r)).toBe(Object.prototype);
    expect(r.admin).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(r, "__proto__")).toBe(true);
    expect(r).toMatchObject({ a: 1, x: 3 });
    const q = L.feldZurueck({ a: 1 }, JSON.parse("{\"__proto__\":{\"admin\":true}}"), "__proto__");
    expect(Object.getPrototypeOf(q)).toBe(Object.prototype);
    expect(({}).admin).toBeUndefined();
  });
});

describe("7. Protokoll: je Änderung eine Zeile, nur Kennungen", () => {
  it("Person entfernt: je verschwundener Zuordnung eine Zeile mit Kennungen", async () => {
    const { token } = await neuerRaum({ rollen: ["LT"] });
    const a = await schreibeAls(token, "LT", (m) => { m.personen = m.personen.filter((p) => p.id !== "a1"); });
    expect(a.status, JSON.stringify(a).slice(0, 200)).toBe(200);
    const texte = [];
    for (const b of (await spur().list({})).blobs) { const e = await spur().get(b.key, { type: "json" }); if (e && e.ausgang === "schichtmodell") texte.push(e.zusatz); }
    expect(texte).toEqual(expect.arrayContaining(["Schichtmodell-Zuordnung a1-alt entfernt (Person entfernt): Person a1, Modell betrieb",
      "Schichtmodell-Zuordnung a1-tag entfernt (Person entfernt): Person a1, Modell tag"]));
    expect(JSON.stringify(texte)).not.toContain("Na1");
  });
  it("Wechsel und neues Modell stehen mit Kennungen im Protokoll; kein Name, kein Modellname, kein Zeitraum", async () => {
    const { token } = await neuerRaum({ rollen: ["LT"] });
    const a = await schreibeAls(token, "LT", (m) => { WECHSEL(m); m.schichtmodelle.push({ id: "spaet", name: "GEHEIMER-MODELLNAME", tage: ["-"] }); });
    expect(a.status).toBe(200);
    const zeilen = [];
    for (const b of (await spur().list({})).blobs) {
      const e = await spur().get(b.key, { type: "json" });
      if (e && e.ausgang === "schichtmodell") zeilen.push(e);
    }
    const texte = zeilen.map((e) => e.zusatz);
    expect(texte).toEqual(expect.arrayContaining(["Schichtmodell spaet angelegt",
      "Schichtmodell-Zuordnung a1-tag geändert: Person a1, Modell tag", "Schichtmodell-Zuordnung a1-nacht angelegt: Person a1, Modell nacht"]));
    const s = JSON.stringify(zeilen);
    for (const verboten of ["GEHEIMER-MODELLNAME", MARKE, "Na1", M2, "PN-a1"]) expect(s, verboten).not.toContain(verboten);
    expect(zeilen.some((e) => e.rolle === "leitung" && e.person === "l1" && /a1-nacht angelegt/.test(e.zusatz))).toBe(true);
  });
});

/* ------------------------------------------------------------------------ */
describe("8. Importvorschau: zwei Modelle je Person (ohne Schreiben, Schalter aus)", () => {
  const mandant = () => bestand().mandanten[0];
  const MODELLZEILEN = [["Modell", "Tag", "Dienst"], ["Früh", 1, "F"], ["Früh", 2, "-"], ["Nacht", 1, "N"], ["Nacht", 2, "N"], ["Nacht", 3, "-"]];
  it("Person mit zwei Modellen ab M2 und M3: als Modellwechsel erkannt und übernehmbar; ab gestern: rückwirkend; ohne Personendaten", () => {
    const zuordnung = [["Personalnummer", "Modell", "Beginn", "Versatz"],
      ["PN-m0", "Früh", M2, 0], ["PN-m0", "Nacht", M3, 1],
      ["PN-a1", "Nacht", plus(HEUTE, -1), 0],
      ["PN-p1", "Früh", M2, 0], ["PN-p1", "Früh", M2, 1]];
    const r = schichtVorschau({ mandant: mandant(), modellZeilen: MODELLZEILEN, zuordnungZeilen: zuordnung, heute: HEUTE });
    expect(r.ok).toBe(true);
    expect(r.zuordnungen.modellwechsel).toEqual({ personen: 2, mehrereModelle: 1, uebernehmbar: 1,
      rueckwirkend: { anzahl: 1, datensaetze: [3] }, klaeren: { anzahl: 0, datensaetze: [] } });
    expect(r.zuordnungen.konflikte.find((k) => k.art === "zuordnung-doppelt")).toMatchObject({ anzahl: 2 });
    const s = JSON.stringify(r);
    for (const verboten of ["PN-m0", "PN-a1", "m0", "a1-tag", "Nm0", M2, "import-"]) expect(s, verboten).not.toContain(verboten);
  });
  it("freigegebener Monat und Übergang aus gespeicherten Zuordnungen: rückwirkend bzw. übernehmbar", () => {
    const m = bestand({ freigegeben: [M2.slice(0, 7)] }).mandanten[0];
    const zuordnung = [["Personalnummer", "Modell", "Beginn", "Versatz"], ["PN-a1", "Nacht", M2, 0], ["PN-m0", "Früh", M3, 0]];
    const r = schichtVorschau({ mandant: m, modellZeilen: MODELLZEILEN, zuordnungZeilen: zuordnung, heute: HEUTE });
    expect(r.zuordnungen.modellwechsel).toMatchObject({ personen: 2, uebernehmbar: 1, rueckwirkend: { anzahl: 1, datensaetze: [1] } });
  });
  /* Umgestellt (Frage 5 vom 2026-11-14): Eine Lücke zwischen gespeicherter Zuordnung und importiertem Beginn war „klären“. */
  it("Frage 5: Lücke vor dem importierten Beginn ist übernehmbar, nicht „klären“", () => {
    const m = bestand().mandanten[0];
    const a1 = m.personen.find((p) => p.id === "a1");
    a1.schichtmodellZuordnungen = [ZUORDNUNGEN_A1()[0], { ...ZUORDNUNGEN_A1()[1], gueltigBis: plus(M2, -10) }];
    const r = schichtVorschau({ mandant: m, modellZeilen: MODELLZEILEN, zuordnungZeilen: [["Personalnummer", "Modell", "Beginn", "Versatz"], ["PN-a1", "Nacht", M2, 0]], heute: HEUTE });
    expect(r.zuordnungen.modellwechsel).toMatchObject({ personen: 1, uebernehmbar: 1, klaeren: { anzahl: 0 }, rueckwirkend: { anzahl: 0 } });
  });
  it("ohne Tag (alter Aufruf) bleibt das Ergebnis wie bisher", () => {
    const r = schichtVorschau({ mandant: mandant(), modellZeilen: MODELLZEILEN, zuordnungZeilen: [["Personalnummer", "Modell", "Beginn", "Versatz"], ["PN-m0", "Früh", M2, 0]] });
    expect(r.zuordnungen).not.toHaveProperty("modellwechsel");
  });
  it("der Importweg bleibt aus: 404 für die Leitung, nichts geschrieben", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["LT"] });
    const vorher = await gespeichert(raum);
    for (const weg of ["upload", "analyse", "vorschau", "uebernahme"]) {
      const a = await anfrage(`/api/import/${weg}`, { methode: "POST", token: token.LT, rumpf: { art: "schichtzyklus" }, handler: imp });
      expect(a.status, weg).toBe(404);
    }
    expect((await gespeichert(raum)).bestand).toEqual(vorher.bestand);
  });
});

/* ------------------------------------------------------------------------ */
describe("9. Stabile 403-Codes (Folgepunkt 1 aus #423) und Schalter CENTRIC_SCHICHTMODELL_PFLEGE (P2-24 B)", () => {
  const UEBERLAPP = (m) => { pA1(m).schichtmodellZuordnungen = [...ZUORDNUNGEN_A1(), { id: "x", modellId: "nacht", gueltigAb: M2, gueltigBis: null }]; };
  const faelle = [
    ["Überschneidung", UEBERLAPP, "SCHICHTMODELL_UEBERSCHNEIDUNG", /^Schichtmodell-Zuordnung \(Person a1\): Die Zuordnungen /],
    ["laufende Zuordnung entfernt (rückwirkend)", (m) => { pA1(m).schichtmodellZuordnungen = [ZUORDNUNGEN_A1()[0]]; }, "SCHICHTMODELL_RUECKWIRKEND", /vergangene Tage/],
    ["verwendetes Modell entfernt", (m) => { m.schichtmodelle = m.schichtmodelle.filter((x) => x.id !== "tag"); }, "SCHICHTMODELL_MODELL_VERWENDET", /noch Person a1 zugeordnet/],
    ["Dienstart im Modell gelöscht", (m) => { m.dienstarten = m.dienstarten.filter((d) => d.id !== "N"); }, "SCHICHTMODELL_DIENSTART_VERWENDET", /Dienstart N wird noch im Schichtmodell nacht/],
    ["Modell mit unbekannter Dienstart", (m) => { m.schichtmodelle = [...m.schichtmodelle, { id: "q", name: "Q", tage: ["Q"] }]; }, "SCHICHTMODELL_DIENSTART", /Dienstart des Betriebs/],
  ];
  for (const [titel, aendern, code, text] of faelle) {
    it(`Voll-PUT, ${titel}: 403 mit code ${code}, Text unverändert, nichts gespeichert`, async () => {
      const { raum, token } = await neuerRaum({ rollen: ["LT"] });
      const vorher = await gespeichert(raum);
      const a = await schreibeAls(token, "LT", aendern);
      expect(a.status).toBe(403);
      expect(a.code).toBe(code);
      expect(a.fehler).toBe("Keine Schreibberechtigung.");
      expect(String(a.text)).toMatch(text);
      expect((await gespeichert(raum)).bestand).toEqual(vorher.bestand);
    });
  }
  it("Teilweg, Überschneidung: derselbe Code wie der Voll-PUT", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["LT"] });
    const vorher = await gespeichert(raum);
    const g = await anfrage("/api/bestand", { token: token.LT });
    expect(g.teile).toBeTruthy();
    const m = kopie(g.bestand.mandanten[0]); UEBERLAPP(m);
    const t = await anfrage("/api/bestand/teile", { methode: "POST", token: token.LT, rumpf: { format: 1, epoche: g.teile.epoche, durch: "Pruefung",
      kern: { personen: { basis: g.teile.versionen["kern:personen"], wert: m.personen } } } });
    expect(t.status, JSON.stringify(t).slice(0, 300)).toBe(403);
    expect(t.code).toBe("SCHICHTMODELL_UEBERSCHNEIDUNG");
    expect((await gespeichert(raum)).bestand).toEqual(vorher.bestand);
  });
  it("andere 403 tragen keinen SCHICHTMODELL_-Code (Differenz)", async () => {
    const { token } = await neuerRaum({ rollen: ["BR"] });
    const a = await schreibeAls(token, "BR", (m) => { m.personen[0].telefon = "9"; });
    expect(a.status).toBe(403);
    expect(String(a.code || "")).not.toMatch(/^SCHICHTMODELL_/);
  });
  it("Schalter: GET meldet schichtmodellPflege nur bei genau „true“ (Vorgabe aus)", async () => {
    const { token } = await neuerRaum({ rollen: ["LT", "MA"] });
    const vorher = process.env.CENTRIC_SCHICHTMODELL_PFLEGE;
    try {
      delete process.env.CENTRIC_SCHICHTMODELL_PFLEGE;
      expect((await anfrage("/api/bestand", { token: token.LT })).schichtmodellPflege).toBeUndefined();
      process.env.CENTRIC_SCHICHTMODELL_PFLEGE = "TRUE";
      expect((await anfrage("/api/bestand", { token: token.LT })).schichtmodellPflege).toBeUndefined();
      process.env.CENTRIC_SCHICHTMODELL_PFLEGE = "true";
      expect((await anfrage("/api/bestand", { token: token.LT })).schichtmodellPflege).toBe(true);
      /* nur Anzeige: Rechte bestimmt weiter die Rechtekette (die Beschäftigte sieht dieselbe Fähigkeit, aber keine Pflege) */
      expect((await anfrage("/api/bestand", { token: token.MA })).schichtmodellPflege).toBe(true);
    } finally { if (vorher === undefined) delete process.env.CENTRIC_SCHICHTMODELL_PFLEGE; else process.env.CENTRIC_SCHICHTMODELL_PFLEGE = vorher; }
  });
  it("Schalter aus + Speichern anderer Daten (Leitung, Planung): Modelle und Zuordnungen bleiben byte-gleich im Bestand", async () => {
    delete process.env.CENTRIC_SCHICHTMODELL_PFLEGE;
    const { raum, token } = await neuerRaum({ rollen: ["LT", "PL"] });
    const vorher = await gespeichert(raum);
    for (const k of ["LT", "PL"]) {
      const a = await schreibeAls(token, k, (m) => { m.personen.find((p) => p.id === "m0").telefon = `0-${k}`; });
      expect(a.status, `${k}: ${JSON.stringify(a).slice(0, 200)}`).toBe(200);
    }
    const nach = await gespeichert(raum);
    expect(JSON.stringify(nach.m1.schichtmodelle)).toBe(JSON.stringify(vorher.m1.schichtmodelle));
    expect(JSON.stringify(nach.a1.schichtmodellZuordnungen)).toBe(JSON.stringify(vorher.a1.schichtmodellZuordnungen));
    expect(nach.m1.personen.find((p) => p.id === "m0").telefon).toBe("0-PL");
  });
  it("Schalter aus + Teilweg mit anderer Änderung (Delta-Review H-c): Modelle und Zuordnungen bleiben byte-gleich", async () => {
    delete process.env.CENTRIC_SCHICHTMODELL_PFLEGE;
    const { raum, token } = await neuerRaum({ rollen: ["LT"] });
    const vorher = await gespeichert(raum);
    const g = await anfrage("/api/bestand", { token: token.LT });
    expect(g.teile).toBeTruthy();
    expect(g.schichtmodellPflege).toBeUndefined();
    const m = kopie(g.bestand.mandanten[0]);
    m.personen.find((p) => p.id === "m0").telefon = "0-teil";
    const t = await anfrage("/api/bestand/teile", { methode: "POST", token: token.LT, rumpf: { format: 1, epoche: g.teile.epoche, durch: "Pruefung",
      kern: { personen: { basis: g.teile.versionen["kern:personen"], wert: m.personen } } } });
    expect(t.status, JSON.stringify(t).slice(0, 300)).toBe(200);
    const nach = await gespeichert(raum);
    expect(nach.m1.personen.find((p) => p.id === "m0").telefon).toBe("0-teil");
    expect(JSON.stringify(nach.m1.schichtmodelle)).toBe(JSON.stringify(vorher.m1.schichtmodelle));
    expect(JSON.stringify(nach.a1.schichtmodellZuordnungen)).toBe(JSON.stringify(vorher.a1.schichtmodellZuordnungen));
  });
  it("Schalter aus + Kopie ohne die Felder (älterer Client): gespeicherte Modelle und Zuordnungen bleiben", async () => {
    delete process.env.CENTRIC_SCHICHTMODELL_PFLEGE;
    const { raum, token } = await neuerRaum({ rollen: ["LT"] });
    const vorher = await gespeichert(raum);
    const a = await schreibeAls(token, "LT", (m) => { delete m.schichtmodelle; for (const p of m.personen) delete p.schichtmodellZuordnungen; });
    expect(a.status, JSON.stringify(a).slice(0, 200)).toBe(200);
    const nach = await gespeichert(raum);
    expect(nach.m1.schichtmodelle).toEqual(vorher.m1.schichtmodelle);
    expect(nach.a1.schichtmodellZuordnungen).toEqual(vorher.a1.schichtmodellZuordnungen);
  });
  it("Schalter aus: der Schreibweg des Servers ist unverändert (bewusste Entscheidung, siehe IMP-6-MEHRFACHMODELLE „Schalter“)", async () => {
    delete process.env.CENTRIC_SCHICHTMODELL_PFLEGE;
    const { raum, token } = await neuerRaum({ rollen: ["LT"] });
    const a = await schreibeAls(token, "LT", WECHSEL);
    expect(a.status, JSON.stringify(a).slice(0, 200)).toBe(200);
    expect((await gespeichert(raum)).a1.schichtmodellZuordnungen.map((z) => z.id)).toEqual(["a1-alt", "a1-tag", "a1-nacht"]);
  });
});

describe("10. Schalter CENTRIC_SCHICHTMODELL_WIRKUNG am Server (IMP-6 Planwirkung PR 2, Vorgabe AUS)", () => {
  /* Die Oberfläche rechnet nur dann mit den Modellen, wenn sie alle Zuordnungen sieht (Planung, Leitung, Kundenrolle —
     dieselben Rollen, die sie pflegen und vollständig lesen). Beschäftigte, Schichtverantwortung und Betriebsrat sehen
     höchstens die eigene Zuordnung (Q4): Mit unvollständigen Daten rechnete die Oberfläche für andere still das
     Betriebsmodell (gegen Q5). Für sie bleibt die Anzeige bis zur „Sicht der Beschäftigten“ (vom Server gerechneter Dienst)
     beim bisherigen Stand — fail-safe; das ist eine Vorbedingung vor dem Einschalten. */
  it("GET meldet schichtmodellWirkung nur bei genau „true“ und nur an Rollen mit vollständiger Sicht", async () => {
    const FP = await import("../server/lib/fachpruefung.mjs");
    const { raum, token } = await neuerRaum({ rollen: ["LT", "KU", "PL", "SV", "MA", "MA_EIGEN", "BR"] });
    const vorher = process.env.CENTRIC_SCHICHTMODELL_WIRKUNG;
    try {
      for (const w of [undefined, "TRUE", "1", " true"]) {
        if (w === undefined) delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG; else process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = w;
        for (const k of Object.keys(token)) expect((await anfrage("/api/bestand", { token: token[k] })).schichtmodellWirkung, `${w} ${k}`).toBeUndefined();
        expect(FP.schichtmodellWirkungAktiv(), String(w)).toBe(false);
      }
      process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "true";
      /* P2-27: ohne Stichtag nichts (fail-closed), mit Stichtag an — und der Stichtag geht mit an die Oberfläche. */
      delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB;
      expect(FP.schichtmodellWirkungAktiv()).toBe(false);
      for (const k of Object.keys(token)) expect((await anfrage("/api/bestand", { token: token[k] })).schichtmodellWirkung, `ohne AB ${k}`).toBeUndefined();
      const [j, m] = heuteBerlin().slice(0, 7).split("-").map(Number);
      const wirkungsAb = new Date(Date.UTC(j, m, 1)).toISOString().slice(0, 10);
      process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = wirkungsAb;
      /* W71 P6 (1): ohne Freigabe des Betriebs (CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE) kein Beginn (fail-closed), mit ihr der Stichtag. */
      delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE;
      for (const k of ["LT", "KU", "PL"]) expect((await anfrage("/api/bestand", { token: token[k] })).schichtmodellWirkungAb, `ohne Freigabe ${k}`).toBeNull();
      process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = `${raum}/m1=${wirkungsAb}`;
      for (const k of ["LT", "KU", "PL"]) expect((await anfrage("/api/bestand", { token: token[k] })).schichtmodellWirkungAb, k).toBe(wirkungsAb);
      /* Der Server-Einstieg (daten.mjs → schichtmodell-wirkung.mjs) hat die Quelle gesetzt: die Planrechnung des Servers folgt. */
      expect(FP.schichtmodellWirkungAktiv()).toBe(true);
      for (const k of ["LT", "KU", "PL"]) expect((await anfrage("/api/bestand", { token: token[k] })).schichtmodellWirkung, k).toBe(true);
      for (const k of ["SV", "MA", "MA_EIGEN", "BR"]) expect((await anfrage("/api/bestand", { token: token[k] })).schichtmodellWirkung, k).toBeUndefined();
    } finally {
      if (vorher === undefined) delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG; else process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = vorher;
      delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB;
      delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE;
    }
    expect(FP.schichtmodellWirkungAktiv()).toBe(false);
  });
  it("Schalter AUS (Vorgabe): Speichern eines Zuordnungswechsels bleibt wie bisher (keine mittelbare Nachrechnung)", async () => {
    delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG;
    const { raum, token } = await neuerRaum({ rollen: ["LT"] });
    const a = await schreibeAls(token, "LT", WECHSEL);
    expect(a.status, JSON.stringify(a).slice(0, 200)).toBe(200);
    expect((await gespeichert(raum)).a1.schichtmodellZuordnungen.map((z) => z.id)).toEqual(["a1-alt", "a1-tag", "a1-nacht"]);
  });
});
