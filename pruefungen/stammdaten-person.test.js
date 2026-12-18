/* ==========================================================================
   STAMMDATEN EINER PERSON (Personalakte → Stammdaten; Person hinzufügen → Personalnummer)

   Lücke: Eine Person ließ sich anlegen, aber Name, Funktion und Personalnummer danach nicht mehr ändern; die Personalnummer
   (Lohnausgabe) kam nur über den Import. Der Server prüfte sie seit dem Datenreview PR #130 (Eindeutigkeit je Betrieb), ohne dass
   eine Oberfläche sie erreichte. Geprüft wird hier
     - die reine Prüfung vor dem Speichern (Form, Länge, Steuerzeichen, Doppel, vergebene Nummer fällt nicht weg),
     - wer den Block sieht (staff.edit; eine Leitung nur Leitung und Kundenzugang; anonymisierte Personen nicht),
     - die Aktion (Rückmeldung, Absage ohne Änderung, Protokolltext),
     - der Server: Planung ändert Name/Nummer einer Leitung nicht (403), einer Beschäftigten schon; die Schichtverantwortung
       ändert keine fremde Person; eine doppelte Nummer ist 409 PERSONALNUMMER_DOPPELT; eine geänderte Nummer erscheint als
       frühere Nummer (Verlauf).
   Erfundene Daten, Wegwerfablage, feste Uhr.
   zeit-ok: Die Uhr ist eingefroren (Fake-Timer, Daten der Prüfung); keine Messung gegen die echte Zeit.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Personalakte } from "../src/ansichten/personalakte.jsx";
import { neuePersonFormular } from "../src/ansichten/personal.jsx";
import { PersonStammdaten } from "../src/komponenten/stammdaten-person.jsx";
import { stammdatenPruefen, stammdatenAenderbar, personalnummerFehler } from "../src/lib/stammdaten-person.js";
import { aktionenStammdaten } from "../src/app/aktionen/stammdaten.js";
import { aktionenPlan } from "../src/app/aktionen/plan.js";
import { pruefeRollenwechsel } from "../server/lib/rollenvergabe.mjs";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-11-05T09:00:00Z";
let wurzel, laden, daten, B, G, sitzungAnlegen;
const kopie = (x) => JSON.parse(JSON.stringify(x));
const person = (id, rolle) => ({ id, rolle, vorname: "V", nachname: `N${id}`, status: "aktiv", eintritt: "2020-01-01", austritt: null,
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], bereich: "ALLE", wochenstunden: 40, urlaubsanspruch: 30,
  qualifikationen: [], einschraenkungen: {} });
const PERSONEN = () => [person("l1", "leitung"), person("l2", "leitung"), person("p1", "planer"), person("s1", "subplaner"), person("a1", "mitarbeiter"), person("a2", "mitarbeiter")];
function bestand() {
  return { version: 9, stand: 1, mandanten: [{
    id: "m1", name: "Haus", branche: "pflege", bundesland: "BE", einheitLabel: "Wohnbereich", status: "aktiv",
    stichtag: null, laeuftAb: null, pakete: [], matrix: null, einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
    zyklus: ["F", "-"], anker: "2026-01-05", zyklusLaenge: 2, gruppen: [], versatzTageVon: {}, zuschlaege: [],
    einstellungen: { ruhezeit: 11, maxFolge: 6 }, rollennamen: {}, briefing: [], aufgaben: [], qualifikationen: [],
    genehmigungsstufen: [], tarifwerk: null, version: 9, stand: 1, personen: PERSONEN(),
    abweichungen: {}, planstaende: {}, freigaben: {}, unterschreitungen: [], belegung: {}, therapie: {}, aushang: [],
    monatsabschluss: {}, istEingefroren: {}, standorte: [], abwesenheiten: [], krankmeldungen: [], anfragen: [],
    wuensche: [], einspruenge: [], ausschreibungen: [], selbstplanung: [], nachrichten: [], notrufe: [],
    erfassung: {}, einstempeln: {}, fahrzeiten: {}, checks: {}, ansichten: {}, kompetenzen: [], einarbeitung: [],
    aenderungen: [], bestaetigungen: [], dienstbuch: [], uebergaben: [], protokoll: [], notizen: {}, tagesnotizen: {},
    tarif: "basis", seit: "2026-01-01", preisgestaltung: {}, kontakt: "k@example.org",
  }] };
}


let nr = 0;
async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.78.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
let raumNr = 0;
async function neuerRaum() {
  const raum = `stamm-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(bestand())), { durch: "Pruefung" });
  const token = {};
  for (const [id, rolle] of [["l1", "leitung"], ["p1", "planer"], ["s1", "subplaner"]])
    token[id] = (await sitzungAnlegen({ bestand: raum, name: `V N${id}`, rolle, person: id, betrieb: 0, mandantId: "m1", einheit: "e1" }, 3600 * 1000)).token;
  return { raum, token };
}
const personIn = async (raum, id) => (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0].personen.find((p) => p.id === id);
const lesen = (token) => anfrage("bestand", { token });
const mit = (liste, id, f) => liste.map((p) => (p.id === id ? { ...p, ...f } : p));
function voll(token, g, fn) {
  const b = kopie(g.bestand);
  b.mandanten[0].personen = fn(b.mandanten[0].personen);
  return anfrage("bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-stamm-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });   // zeit-ok: feste Uhr für die Prüfung
  vi.setSystemTime(new Date(JETZT));
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

const betrieb = () => ({ ...bestand().mandanten[0], zyklus: { tage: ["F", "-"] } });
const mitNummer = (m, id, nr2) => ({ ...m, personen: m.personen.map((p) => (p.id === id ? { ...p, personalnummer: nr2 } : p)) });
const sitzVon = (m, id, zugangRolle) => { const person = m.personen.find((p) => p.id === id);
  return { rolle: "kunde", zugangRolle: zugangRolle || person.rolle, person, mandant: m }; };

describe("Prüfung vor dem Speichern", () => {
  const m = mitNummer(mitNummer(betrieb(), "a1", "A-100"), "a2", "a-200");
  const a1 = m.personen.find((p) => p.id === "a1");
  const roh = (f) => ({ vorname: "Ida", nachname: "Neu", funktion: "", personalnummer: "A-100", ...f });
  it("liefert nur die geänderten Felder; ohne Änderung geaendert false", () => {
    const r = stammdatenPruefen(m, a1, roh({ vorname: "  Ina ", funktion: "Fachkraft" }));
    expect(r).toEqual({ ok: true, felder: { vorname: "Ina", nachname: "Neu", funktion: "Fachkraft" }, geaendert: true });
    expect(stammdatenPruefen(m, { ...a1, vorname: "Ida", nachname: "Neu", funktion: "" }, roh())).toMatchObject({ ok: true, felder: {}, geaendert: false });
  });
  it("verlangt Vor- und Nachnamen, begrenzt Längen, weist Steuerzeichen ab", () => {
    expect(stammdatenPruefen(m, a1, roh({ vorname: "   " }))).toMatchObject({ ok: false, feld: "vorname" });
    expect(stammdatenPruefen(m, a1, roh({ nachname: "" }))).toMatchObject({ ok: false, feld: "nachname" });
    expect(stammdatenPruefen(m, a1, roh({ nachname: "x".repeat(81) }))).toMatchObject({ ok: false, feld: "nachname" });
    expect(stammdatenPruefen(m, a1, roh({ funktion: "y".repeat(61) }))).toMatchObject({ ok: false, feld: "funktion" });
    expect(stammdatenPruefen(m, a1, roh({ vorname: "Ida\nNeu" }))).toMatchObject({ ok: false, feld: "vorname" });
  });
  it("Personalnummer: Form, Länge, Doppel (ohne Groß-/Kleinschreibung), vergebene Nummer fällt nicht weg", () => {
    expect(personalnummerFehler(m, a1, "=1+1")).toMatch(/Buchstaben, Ziffern/);
    expect(personalnummerFehler(m, a1, "@x")).toMatch(/Buchstaben, Ziffern/);
    expect(personalnummerFehler(m, a1, "9".repeat(41))).toMatch(/höchstens 40/);
    expect(personalnummerFehler(m, a1, "A 7/b-1.2_3")).toBeNull();
    expect(personalnummerFehler(m, a1, "A-200")).toMatch(/schon an eine andere Person vergeben/);
    expect(personalnummerFehler(m, a1, "")).toMatch(/nicht leeren/);
    /* die eigene Nummer, auch in anderer Schreibweise, ist kein Doppel */
    expect(personalnummerFehler(m, a1, "a-100")).toBeNull();
    /* ohne bisherige Nummer darf das Feld leer bleiben */
    expect(personalnummerFehler(m, m.personen.find((p) => p.id === "p1"), "")).toBeNull();
    expect(stammdatenPruefen(m, a1, roh({ personalnummer: "A-200" }))).toMatchObject({ ok: false, feld: "personalnummer" });
  });
  it("eine übernommene Nummer anderer Form bleibt bei einer reinen Namensänderung unangetastet", () => {
    const alt = mitNummer(betrieb(), "a1", "12 34 #");
    const p = alt.personen.find((x) => x.id === "a1");
    expect(stammdatenPruefen(alt, p, { vorname: "Ida", nachname: "Neuer", funktion: "", personalnummer: "12 34 #" }))
      .toMatchObject({ ok: true, felder: { vorname: "Ida", nachname: "Neuer" } });
  });
});

describe("Wer die Stammdaten ändern darf (Oberfläche)", () => {
  const m = betrieb();
  const aender = (wer, ziel, zugang) => stammdatenAenderbar(sitzVon(m, wer, zugang), m.personen.find((p) => p.id === ziel));
  it("Leitung und Planung bei Beschäftigten; Schichtverantwortung und Beschäftigte nie", () => {
    expect(aender("l1", "a1")).toBe(true);
    expect(aender("p1", "a1")).toBe(true);
    expect(aender("s1", "a1")).toBe(false);
    expect(aender("a1", "a2")).toBe(false);
  });
  it("an einer Leitung nur Leitung und Kundenzugang, nicht die Planung", () => {
    expect(aender("l1", "l2")).toBe(true);
    expect(aender("p1", "l2")).toBe(false);
    expect(aender("p1", "l2", "kunde")).toBe(true);
  });
  it("anonymisierte Personen bleiben unverändert", () => {
    const an = { ...m, personen: m.personen.map((p) => (p.id === "a1" ? { ...p, anonym: true } : p)) };
    expect(stammdatenAenderbar(sitzVon(an, "l1"), an.personen.find((p) => p.id === "a1"))).toBe(false);
  });
  const block = (wer, ziel) => {
    const sitz = sitzVon(m, wer);
    return renderToStaticMarkup(createElement(Personalakte, { sitz, personId: ziel, ym: "2026-11", onClose: () => {}, akt: {} }));
  };
  it("die Personalakte zeigt den Block nur, wo er gilt; die Felder stapeln sich schmal (auto-fit)", () => {
    const html = block("p1", "a1");
    expect(html).toContain("data-stammdaten");
    for (const l of ["Vorname", "Nachname", "Funktion", "Personalnummer", "Stammdaten speichern"]) expect(html).toContain(l);
    expect(html).toContain("auto-fit");
    expect(block("p1", "l2")).not.toContain("data-stammdaten");
    expect(block("s1", "a1")).not.toContain("data-stammdaten");
  });
  it("Person hinzufügen kennt die Personalnummer", () => {
    expect(neuePersonFormular(m)).toMatchObject({ personalnummer: "" });
  });
});

describe("Aktion setzeStammdaten", () => {
  const aufbau = (wer = "p1") => {
    let m = mitNummer(betrieb(), "a2", "A-200");
    const meldungen = [], protokoll = [];
    const sitz = () => ({ rolle: "kunde", zugangRolle: wer, person: m.personen.find((p) => p.id === wer), mandant: m });
    const akt = () => aktionenStammdaten({ mUpd: (f, t) => { const n = f(m); if (n !== m) { m = n; if (t) protokoll.push(t); } }, melde: (t) => meldungen.push(t),
      serverstandNachladen: async () => null, setAusgabe: () => {}, setImp: () => {}, sitz: sitz() });
    return { akt, get m() { return m; }, meldungen, protokoll };
  };
  it("speichert, meldet zurück und schreibt ein Protokoll", () => {
    const t = aufbau();
    expect(t.akt().setzeStammdaten("a1", { vorname: "Ida", nachname: "Neu", funktion: "Fachkraft", personalnummer: "A-100" })).toBe(true);
    expect(t.m.personen.find((p) => p.id === "a1")).toMatchObject({ vorname: "Ida", nachname: "Neu", funktion: "Fachkraft", personalnummer: "A-100" });
    expect(t.meldungen).toEqual(["Stammdaten von Ida Neu gespeichert."]);
    expect(t.protokoll).toEqual(["Stammdaten geändert"]);
  });
  it("weist ab, ohne etwas zu ändern: Doppel, leerer Name, Leitung durch die Planung, Schichtverantwortung", () => {
    const t = aufbau();
    const vor = JSON.stringify(t.m);
    expect(t.akt().setzeStammdaten("a1", { vorname: "Ida", nachname: "Neu", funktion: "", personalnummer: "a-200" }).fehler).toMatch(/schon an eine andere Person/);
    expect(t.akt().setzeStammdaten("a1", { vorname: "", nachname: "Neu", funktion: "", personalnummer: "" }).fehler).toMatch(/Vornamen/);
    expect(t.akt().setzeStammdaten("l2", { vorname: "X", nachname: "Y", funktion: "", personalnummer: "" }).fehler).toMatch(/berechtigt/);
    expect(aufbau("s1").akt().setzeStammdaten("a1", { vorname: "X", nachname: "Y", funktion: "", personalnummer: "" }).fehler).toMatch(/berechtigt/);
    expect(JSON.stringify(t.m)).toBe(vor);
    expect(t.meldungen).toHaveLength(3);
  });
  it("ohne Änderung meldet es das und schreibt kein Protokoll", () => {
    const t = aufbau();
    const p = t.m.personen.find((x) => x.id === "a1");
    expect(t.akt().setzeStammdaten("a1", { vorname: p.vorname, nachname: p.nachname, funktion: "", personalnummer: "" })).toBe(true);
    expect(t.meldungen).toEqual(["Es gab nichts zu ändern."]);
    expect(t.protokoll).toEqual([]);
  });
  it("Person hinzufügen: Personalnummer wird übernommen; ein Doppel lässt das Blatt offen (Rückgabe mit Fehler)", () => {
    let m = mitNummer(betrieb(), "a2", "A-200");
    const meldungen = [];
    const k = { mUpd: (f) => { m = f(m); }, melde: (t) => meldungen.push(t), sitz: { person: m.personen[0], mandant: m }, ref: { current: null },
      serverstandNachladen: async () => null };
    const akt = aktionenPlan(k);
    const f = { ...neuePersonFormular(m), vorname: "Ida", nachname: "Neu", eintritt: "2026-01-01" };
    expect(akt.neuePerson({ ...f, personalnummer: " a-200 " })).toMatchObject({ fehler: expect.stringMatching(/schon an eine andere Person/) });
    expect(m.personen).toHaveLength(6);
    expect(akt.neuePerson({ ...f, personalnummer: "B-1" })).toBe(true);
    expect(m.personen[m.personen.length - 1]).toMatchObject({ vorname: "Ida", personalnummer: "B-1" });
    expect(akt.neuePerson({ ...f, eintritt: "kein Datum" })).toMatchObject({ fehler: expect.any(String) });
  });
});

describe("Server: Regel für Name und Personalnummer einer Leitung", () => {
  const alt = PERSONEN();
  const ok = (neu, v) => pruefeRollenwechsel(alt, neu, v).ok;
  it("Planung, Schichtverantwortung, Beschäftigte ändern sie nicht; Leitung und Betreiber schon", () => {
    for (const f of [{ vorname: "Neu" }, { nachname: "Neu" }, { personalnummer: "Z-9" }])
      for (const v of ["planer", "subplaner", "mitarbeiter", "betriebsrat"]) expect(ok(mit(alt, "l2", f), v), `${v} ${JSON.stringify(f)}`).toBe(false);
    for (const v of ["leitung", "betreiber"]) expect(ok(mit(alt, "l2", { vorname: "Neu", personalnummer: "Z-9" }), v)).toBe(true);
  });
  it("Absage nennt die Rolle beim Namen; andere Felder und andere Personen bleiben frei", () => {
    expect(pruefeRollenwechsel(alt, mit(alt, "l2", { nachname: "Neu" }), "planer").grund).toBe("Name und Personalnummer von „Organisationsleitung\" ändert nur eine Leitung oder eine höhere Rolle.");
    expect(ok(mit(alt, "l2", { funktion: "Chef", telefon: "0" }), "planer")).toBe(true);
    expect(ok(mit(alt, "a1", { vorname: "Neu", personalnummer: "Z-9" }), "planer")).toBe(true);
    expect(ok(mit(alt, "l2", { personalnummer: "" }), "planer")).toBe(true);   // null und "" sind dasselbe: keine Änderung
  });
});

describe("Server: Schreibwege", () => {
  it("Planung ändert Name, Funktion und Nummer einer Beschäftigten (200), nicht die einer Leitung (403)", async () => {
    const { raum, token } = await neuerRaum();
    const r = await voll(token.p1, await lesen(token.p1), (l) => mit(l, "a1", { vorname: "Ida", nachname: "Neu", funktion: "Fachkraft", personalnummer: "A-100" }));
    expect(r.status, JSON.stringify(r).slice(0, 300)).toBe(200);
    expect(await personIn(raum, "a1")).toMatchObject({ vorname: "Ida", nachname: "Neu", funktion: "Fachkraft", personalnummer: "A-100" });
    for (const f of [{ vorname: "Mallory" }, { personalnummer: "L-1" }]) {
      const x = await voll(token.p1, await lesen(token.p1), (l) => mit(l, "l1", f));
      expect(x.status, JSON.stringify(f)).toBe(403);
    }
    expect(await personIn(raum, "l1")).toMatchObject({ vorname: "V" });
    const l = await voll(token.l1, await lesen(token.l1), (list) => mit(list, "l2", { nachname: "Anders" }));
    expect(l.status, JSON.stringify(l).slice(0, 300)).toBe(200);
  });
  it("die Schichtverantwortung ändert keine fremde Person (403)", async () => {
    const { raum, token } = await neuerRaum();
    const r = await voll(token.s1, await lesen(token.s1), (l) => mit(l, "a1", { nachname: "Fremd", personalnummer: "S-1" }));
    expect(r.status, JSON.stringify(r).slice(0, 300)).toBe(403);
    expect(await personIn(raum, "a1")).toMatchObject({ nachname: "Na1" });
  });
  it("eine doppelte Nummer ist 409 mit Text; eine geänderte Nummer bleibt als frühere vermerkt", async () => {
    const { raum, token } = await neuerRaum();
    expect((await voll(token.l1, await lesen(token.l1), (l) => mit(l, "a1", { personalnummer: "A-100" }))).status).toBe(200);
    const doppelt = await voll(token.l1, await lesen(token.l1), (l) => mit(l, "a2", { personalnummer: "a-100" }));
    expect([doppelt.status, doppelt.code]).toEqual([409, "PERSONALNUMMER_DOPPELT"]);
    expect(doppelt.text).toMatch(/schon an eine andere Person vergeben/);
    expect(await personIn(raum, "a2")).not.toHaveProperty("personalnummer");
    expect((await voll(token.l1, await lesen(token.l1), (l) => mit(l, "a1", { personalnummer: "A-101" }))).status).toBe(200);
    expect(await personIn(raum, "a1")).toMatchObject({ personalnummer: "A-101", frueherePersonalnummern: ["a-100"] });
  });
});
