/* ==========================================================================
   N08C-REST — Nachweise ungeplant verlängerter Einsätze: erfassen und entscheiden (POST /api/einsatzauswertung), echte
   Handler. Vier Augen, zweiter Zugang derselben Person, Selbstbestätigung nur bei einer Leitung, abgeschlossene Monate,
   Mandantentrennung, keine Änderung am Bestand. Synthetische Daten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EinsatzNachweisKarte, LoeschlaufNachweise } from "../src/komponenten/einsatz-auswertung.jsx";
import { auswertungSchalterSetzen } from "../src/lib/auswertung-schalter.js";
import { entscheidungsweg } from "../server/lib/einsatz-nachweis.mjs";
import { ABSCHLUSS_FELD } from "../server/lib/monatsabschluss.mjs";
import { einsatzOptInEinstellungen } from "./hilfen/einsatzauswertung-optin.mjs";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-12-10T09:00:00Z";
const SCHALTER = "CENTRIC_EINSATZ_AUSWERTUNG";
let wurzel, laden, modul, B, G, sitzungAnlegen;

const person = (id, rolle, extra = {}) => ({ id, rolle, vorname: "V", nachname: `N${id}`, status: "aktiv", eintritt: "2020-01-01", austritt: null,
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], bereich: "ALLE", wochenstunden: 40, urlaubsanspruch: 30,
  qualifikationen: [], einschraenkungen: {}, ...extra });
const ZWEI = () => [person("l1", "leitung"), person("l2", "leitung"), person("p1", "planer"), person("a1", "mitarbeiter"), person("a2", "mitarbeiter")];
const EINE = () => ZWEI().filter((p) => p.id !== "l2");
function bestand(personen, extra = {}) {
  return { version: 9, stand: 1, mandanten: [{
    id: "m1", name: "Haus", branche: "pflege", bundesland: "BE", einheitLabel: "Wohnbereich", status: "aktiv",
    stichtag: null, laeuftAb: null, pakete: [], matrix: null, einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
    zyklus: ["F", "-"], anker: "2026-01-05", zyklusLaenge: 2, gruppen: [], versatzTageVon: {}, zuschlaege: [],
    einstellungen: { ruhezeit: 11, maxFolge: 6, ...einsatzOptInEinstellungen() }, rollennamen: {}, briefing: [], aufgaben: [], qualifikationen: [],
    genehmigungsstufen: [], tarifwerk: null, version: 9, stand: 1, personen,
    abweichungen: {}, planstaende: {}, freigaben: {}, unterschreitungen: [], belegung: {}, therapie: {}, aushang: [],
    monatsabschluss: {}, istEingefroren: {}, standorte: [], abwesenheiten: [], krankmeldungen: [], anfragen: [],
    wuensche: [], einspruenge: [], ausschreibungen: [], selbstplanung: [], nachrichten: [], notrufe: [],
    erfassung: {}, einstempeln: {}, fahrzeiten: {}, checks: {}, ansichten: {}, kompetenzen: [], einarbeitung: [],
    aenderungen: [], bestaetigungen: [], dienstbuch: [], uebergaben: [], protokoll: [], notizen: {}, tagesnotizen: {},
    tarif: "basis", seit: "2026-01-01", preisgestaltung: {}, kontakt: "k@example.org", ...extra,
  }] };
}

let raumNr = 0;
async function neuerRaum(personen = ZWEI(), extra = {}) {
  const raum = `nw-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(bestand(personen, extra))), { durch: "Pruefung" });
  const token = {};
  for (const p of personen)
    token[p.id] = (await sitzungAnlegen({ bestand: raum, name: `V N${p.id}`, rolle: p.rolle, person: p.id, betrieb: 0,
      mandantId: "m1", einheit: null }, 3600 * 1000)).token;
  return { raum, token };
}
let nr = 0;
async function ruf(token, rumpf, q = "nachweise=1") {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.78.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    ...(rumpf ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) };
  const a = await modul.default(new Request(`http://${WIRT}/api/einsatzauswertung${rumpf ? "" : `?${q}`}`,
    { method: rumpf ? "POST" : "GET", headers: kopf, ...(rumpf ? { body: JSON.stringify(rumpf) } : {}) }), {});
  return { status: a.status, ...(await a.json()) };
}
const erfassen = (person, f = {}) => ({ aktion: "erfassen", person, beginn: "2026-12-05T06:00", ende: "2026-12-06T09:00", pauseMin: 90,
  anlass: "sonstiges", begruendung: "Ablösung fiel aus, Dienst verlängert", ...f });
const entscheiden = (id, f = {}) => ({ aktion: "entscheiden", id, entscheidung: "bestaetigen", ...f });
const GRUND = "Keine zweite Leitung im Betrieb vorhanden";
const bestandText = async (raum) => JSON.stringify((await B.bestandLesenStreng(laden(), raum)).bestand);

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-nachweis-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env[SCHALTER] = "true";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  modul = await import("../server/funktionen/einsatzauswertung.mjs");
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  delete process.env[SCHALTER];
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("Erfassen", () => {
  it("die Person selbst und die Leitung; Planung nicht für andere; ohne Sitzung 401; Schalter aus: 404", async () => {
    const { raum, token } = await neuerRaum();
    const vorher = await bestandText(raum);
    const r = await ruf(token.a1, erfassen("a1"));
    expect(r.status, JSON.stringify(r)).toBe(200);
    expect(r.nachweis).toMatchObject({ status: "erfasst", personId: "a1", erfasstVon: "a1", startAm: "2026-12-05T05:00:00.000Z", endeAm: "2026-12-06T08:00:00.000Z" });
    expect((await ruf(token.a2, erfassen("a1", { beginn: "2026-12-01T06:00", ende: "2026-12-01T20:00" }))).status).toBe(403);
    expect((await ruf(token.p1, erfassen("a1", { beginn: "2026-12-01T06:00", ende: "2026-12-01T20:00" }))).status).toBe(403);
    expect((await ruf(null, erfassen("a1"))).status).toBe(401);
    expect((await ruf(token.a1, erfassen("a1"))).code).toBe("UEBERSCHNEIDUNG");
    /* Über 72 Stunden: keine Sperre. */
    expect((await ruf(token.l1, erfassen("a2", { beginn: "2026-12-01T06:00", ende: "2026-12-05T06:00" }))).status).toBe(200);
    expect(await bestandText(raum)).toBe(vorher);
    delete process.env[SCHALTER];
    try { expect((await ruf(token.l1, erfassen("a1"))).status).toBe(404); } finally { process.env[SCHALTER] = "true"; }
  });

  it("ungültige Angaben: Zukunft, Ende vor Beginn, Anlass, Begründung; abgeschlossener Monat", async () => {
    const { token } = await neuerRaum(ZWEI(), { [ABSCHLUSS_FELD]: { "2026-11": { abgeschlossen: true } } });
    for (const [f, code] of [[{ ende: "2026-12-20T09:00" }, "ZEIT"], [{ ende: "2026-12-05T05:00" }, "ZEIT"], [{ beginn: "05.12.2026" }, "ZEIT"],
      [{ anlass: "x" }, "ANLASS"], [{ begruendung: "kurz" }, "BEGRUENDUNG"], [{ pauseMin: -1 }, "PAUSE"],
      [{ beginn: "2026-11-30T20:00", ende: "2026-12-01T08:00" }, "ABGESCHLOSSEN"]]) {
      const r = await ruf(token.a1, erfassen("a1", f));
      expect(r.code, `${JSON.stringify(f)} ${JSON.stringify(r)}`).toBe(code);
    }
  });
});

describe("Vier Augen", () => {
  it("zwei Leitungen: nicht die erfassende, nicht die betroffene; die andere bestätigt einmal", async () => {
    const { raum, token } = await neuerRaum();
    const vorher = await bestandText(raum);
    const id = (await ruf(token.l1, erfassen("a1"))).nachweis.id;
    const selbst = await ruf(token.l1, entscheiden(id, { selbstbestaetigung: true, begruendung: GRUND }));
    expect([selbst.status, selbst.code]).toEqual([409, "VIER_AUGEN"]);
    for (const wer of ["a1", "p1"]) expect((await ruf(token[wer], entscheiden(id))).status, wer).toBe(403);
    const r = await ruf(token.l2, entscheiden(id));
    expect(r.nachweis).toMatchObject({ status: "bestaetigt", entschiedenVon: "l2" });
    expect(r.nachweis.selbstbestaetigt).toBeUndefined();
    expect((await ruf(token.l2, entscheiden(id, { entscheidung: "ablehnen", begruendung: GRUND }))).code).toBe("ENTSCHIEDEN");
    const eigener = (await ruf(token.l2, erfassen("l2"))).nachweis.id;
    expect((await ruf(token.l2, entscheiden(eigener, { selbstbestaetigung: true, begruendung: GRUND }))).code).toBe("VIER_AUGEN");
    expect(await bestandText(raum)).toBe(vorher);
  });

  it("zweiter Zugang derselben Person (gleiche Personalnummer) ist keine zweite Leitung", async () => {
    const personen = ZWEI().map((p) => (p.rolle === "leitung" ? { ...p, personalnummer: "P-7" } : p));
    const { token } = await neuerRaum(personen);
    const id = (await ruf(token.l1, erfassen("a1"))).nachweis.id;
    /* l2 ist l1: Es gibt nur EINE berechtigte Leitungsperson — nur als erklärte Selbstbestätigung. */
    expect((await ruf(token.l2, entscheiden(id))).code).toBe("SELBSTBESTAETIGUNG");
    const r = await ruf(token.l2, entscheiden(id, { selbstbestaetigung: true, begruendung: GRUND }));
    expect(r.nachweis).toMatchObject({ status: "bestaetigt", selbstbestaetigt: true });
  });

  it("eine frühere Personalnummer macht aus zwei Leitungen nicht eine", async () => {
    const personen = ZWEI().map((p) => (p.id === "l1" ? { ...p, personalnummer: "P-1" }
      : p.id === "l2" ? { ...p, personalnummer: "P-2", frueherePersonalnummern: ["P-1"] } : p));
    const { token } = await neuerRaum(personen);
    const id = (await ruf(token.l1, erfassen("a1"))).nachweis.id;
    for (const wer of ["l1", "l2"]) {
      const r = await ruf(token[wer], entscheiden(id, { selbstbestaetigung: true, begruendung: GRUND }));
      expect([r.status, r.code], wer).toEqual([409, "VIER_AUGEN"]);
    }
  });

  it("nur eine Leitung: Selbstbestätigung nur erklärt und begründet, als solche vermerkt", async () => {
    const { token } = await neuerRaum(EINE());
    const id = (await ruf(token.l1, erfassen("l1", { anlass: "notlage" }))).nachweis.id;
    expect((await ruf(token.l1, entscheiden(id))).code).toBe("SELBSTBESTAETIGUNG");
    expect((await ruf(token.l1, entscheiden(id, { selbstbestaetigung: true }))).code).toBe("BEGRUENDUNG");
    const r = await ruf(token.l1, entscheiden(id, { selbstbestaetigung: true, begruendung: GRUND }));
    expect(r.nachweis).toMatchObject({ status: "bestaetigt", selbstbestaetigt: true, entscheidungsgrund: GRUND });
    /* Selbstauskunft einer Beschäftigten: die eine Leitung ist unabhängig. */
    const fremd = (await ruf(token.a1, erfassen("a1"))).nachweis.id;
    expect((await ruf(token.l1, entscheiden(fremd))).nachweis.selbstbestaetigt).toBeUndefined();
  });

  it("Regel: ohne unabhängige Leitung bei zwei Leitungsmenschen bleibt der Nachweis offen", () => {
    const gleich = (a, b) => a === b;
    expect(entscheidungsweg({ erfasstVon: "l1", personId: "l2" }, "l1", ["l1", "l2"], gleich)).toBeNull();
    expect(entscheidungsweg({ erfasstVon: "l1", personId: "l2" }, "l2", ["l1", "l2"], gleich)).toBeNull();
    expect(entscheidungsweg({ erfasstVon: "a1", personId: "a1" }, "p1", ["l1"], gleich)).toBeNull();
  });
});

describe("Sicht und Trennung", () => {
  it("Beschäftigte sehen nur eigene; ein anderer Raum sieht und entscheidet nichts; Auswertung bleibt der Leitung", async () => {
    const x = await neuerRaum();
    const y = await neuerRaum();
    const id = (await ruf(x.token.a1, erfassen("a1"))).nachweis.id;
    expect((await ruf(x.token.a1)).nachweise.map((e) => e.id)).toEqual([id]);
    expect((await ruf(x.token.a2)).nachweise).toEqual([]);
    expect((await ruf(x.token.l1)).nachweise[0]).toMatchObject({ id, weg: "unabhaengig" });
    expect((await ruf(y.token.l1)).nachweise).toEqual([]);
    expect((await ruf(y.token.l1, entscheiden(id))).status).toBe(404);
    expect((await ruf(x.token.a1, null, "person=a1&monat=2026-12")).status).toBe(403);
  });
});

describe("Oberfläche", () => {
  const m = { id: "m1", personen: ZWEI() };
  const bild = (rolle, personId, start) => renderToStaticMarkup(createElement(EinsatzNachweisKarte,
    { sitz: { person: { id: rolle === "leitung" ? "l1" : "a1", rolle } }, m, personId, start }));
  const eintrag = { id: "n1", personId: "a1", erfasstVon: "a1", startAm: "2026-12-05T05:00:00.000Z", endeAm: "2026-12-06T08:00:00.000Z",
    pauseMin: 90, anlass: "sonstiges", begruendung: "Ablösung fiel aus", status: "erfasst" };
  it("ohne Merker nichts; Entscheidungsknöpfe nur mit Weg; Selbstbestätigung wird erklärt; fremde Person verborgen", () => {
    auswertungSchalterSetzen({});
    expect(bild("leitung", "a1", [])).toBe("");
    auswertungSchalterSetzen({ einsatzNachweis: true });
    expect(bild("leitung", "a1", [{ ...eintrag, weg: "unabhaengig" }])).toContain("Bestätigen");
    expect(bild("leitung", "a1", [{ ...eintrag, weg: "selbst" }])).toContain("Selbstbestätigung");
    expect(bild("mitarbeiter", "a1", [{ ...eintrag, weg: null }])).not.toContain("Bestätigen");
    expect(bild("mitarbeiter", "a2", [])).toBe("");
    /* Leitung ohne Entscheidungsrecht (Vier Augen): Hinweis statt Knöpfe; Beschäftigte bekommen ihn nicht. */
    const hinweis = "Darüber muss eine andere Leitungsperson entscheiden";
    expect(bild("leitung", "a1", [{ ...eintrag, weg: null }])).toContain(hinweis);
    expect(bild("leitung", "a1", [{ ...eintrag, weg: "unabhaengig" }])).not.toContain(hinweis);
    expect(bild("leitung", "a1", [{ ...eintrag, weg: null, status: "bestaetigt" }])).not.toContain(hinweis);
    expect(bild("mitarbeiter", "a1", [{ ...eintrag, weg: null }])).not.toContain(hinweis);
    auswertungSchalterSetzen({});
  });
});

describe("Löschlauf-Vorschau der Leitung: Hinweis zu den Nachweisen", () => {
  const bild = (rolle, start) => renderToStaticMarkup(createElement(LoeschlaufNachweise, { sitz: { person: { id: "l1", rolle } }, stand: {}, start }));
  it("nur für die Leitung, nur mit Schalter und nur, wenn etwas fällig ist", () => {
    auswertungSchalterSetzen({});
    expect(bild("leitung", { entfernt: 2, geleert: 1 })).toBe("");
    auswertungSchalterSetzen({ einsatzNachweis: true });
    expect(bild("leitung", { entfernt: 2, geleert: 1 })).toContain("2 zu entfernen, 1 Begründungen");
    expect(bild("planer", { entfernt: 2, geleert: 1 })).toBe("");
    expect(bild("leitung", null)).toBe("");
    auswertungSchalterSetzen({});
  });
});

describe("Ab 72 Stunden: vollständig erfasst, schwerwiegender Befund, Prüfung (3A)", () => {
  const codes = (n) => n.befunde.map((b) => `${b.art}:${b.code}`);
  const SCHWER = "schwerwiegend:EINSATZ_UEBER_GRENZE";
  const ERGEBNIS = "Dienstbuch geprüft, Zeiten so geleistet";

  it("Grenze einschliesslich: 71:59 ohne, 72:00 mit Befund", async () => {
    const { token } = await neuerRaum();
    const knapp = await ruf(token.a1, erfassen("a1", { beginn: "2026-12-01T06:00", ende: "2026-12-04T05:59" }));
    expect(codes(knapp.nachweis)).not.toContain(SCHWER);
    const genau = await ruf(token.a2, erfassen("a2", { beginn: "2026-12-01T06:00", ende: "2026-12-04T06:00" }));
    expect(codes(genau.nachweis)).toContain(SCHWER);
    expect(codes(genau.nachweis)).toContain("warnung:EINSATZ_TAGESGRENZE");
  });

  it("jede Dauer unverändert; Entscheidung nur mit Ergebnis, mit wer und wann; Bestand unberührt", async () => {
    const { raum, token } = await neuerRaum();
    const vorher = await bestandText(raum);
    const r = await ruf(token.a1, erfassen("a1", { beginn: "2026-11-01T06:00", ende: "2026-11-21T06:00", pauseMin: 600 }));
    expect(r.status, JSON.stringify(r)).toBe(200);
    expect(r.nachweis).toMatchObject({ startAm: "2026-11-01T05:00:00.000Z", endeAm: "2026-11-21T05:00:00.000Z", pauseMin: 600 });
    expect((await ruf(token.l1, entscheiden(r.nachweis.id))).code).toBe("BEGRUENDUNG");
    const ok = await ruf(token.l1, entscheiden(r.nachweis.id, { begruendung: ERGEBNIS }));
    expect(ok.nachweis).toMatchObject({ status: "bestaetigt", entschiedenVon: "l1", entschiedenAm: new Date(JETZT).toISOString(), entscheidungsgrund: ERGEBNIS });
    expect(codes(ok.nachweis)).toContain(SCHWER);
    expect(await bestandText(raum)).toBe(vorher);
  });

  it("nur Tippfehler-Grenze: über 366 Tage abgewiesen; abgeschlossener Monat auch weit hinten erkannt", async () => {
    const a = await neuerRaum();
    expect((await ruf(a.token.a1, erfassen("a1", { beginn: "2025-12-01T06:00", ende: "2026-12-05T06:00" }))).code).toBe("ZEIT");
    const b = await neuerRaum(ZWEI(), { [ABSCHLUSS_FELD]: { "2026-11": { abgeschlossen: true } } });
    expect((await ruf(b.token.a1, erfassen("a1", { beginn: "2026-10-01T06:00", ende: "2026-12-05T06:00" }))).code).toBe("ABGESCHLOSSEN");
  });

  it("Oberfläche: Befund, Pflicht zum Prüfergebnis, offene Befunde anderer nur für die Leitung", () => {
    auswertungSchalterSetzen({ einsatzNachweis: true });
    const m = { id: "m1", personen: ZWEI() };
    const e = { id: "n1", personId: "a2", erfasstVon: "a2", startAm: "2026-12-01T05:00:00.000Z", endeAm: "2026-12-05T05:00:00.000Z", pauseMin: 0,
      anlass: "notlage", begruendung: "Ablösung fiel aus", status: "erfasst", weg: "unabhaengig",
      befunde: [{ art: "schwerwiegend", code: "EINSATZ_UEBER_GRENZE", text: "Schwerwiegender Befund: Testtext." }] };
    const bild = (rolle, personId) => renderToStaticMarkup(createElement(EinsatzNachweisKarte,
      { sitz: { person: { id: rolle === "leitung" ? "l1" : "a1", rolle } }, m, personId, start: [e] }));
    expect(bild("leitung", "a2")).toContain("Ergebnis der Prüfung (Pflicht)");
    expect(bild("leitung", "a2")).toContain("Schwerwiegender Befund: Testtext.");
    expect(bild("leitung", "a1")).toContain("noch ungeprüft bei: V Na2");
    expect(bild("mitarbeiter", "a1")).not.toContain("ungeprüft");
    auswertungSchalterSetzen({});
  });

  it("W19-02: Demo-/Support-/Sicherung-Sperren, Rollen-Whitelist, PersVG/MAV-Hinweis und Null-Sicherheit", async () => {
    const { EinsatzAuswertungKarte } = await import("../src/komponenten/einsatz-auswertung.jsx");
    auswertungSchalterSetzen({ einsatzAuswertung: true, einsatzNachweis: true });
    try {
      const m = { id: "m1", personen: [null, ...ZWEI()] };
      const basisSitz = (rolle, extra = {}) => ({ person: { id: rolle === "leitung" ? "l1" : "a1", rolle }, ...extra });
      for (const flag of ["demo", "nurSicherung", "intelligence", "platzhalter", "support"]) {
        expect(renderToStaticMarkup(createElement(EinsatzAuswertungKarte, { sitz: basisSitz("leitung", { [flag]: true }), personId: "a1", ym: "2026-12" })), flag).toBe("");
        expect(renderToStaticMarkup(createElement(EinsatzNachweisKarte, { sitz: basisSitz("leitung", { [flag]: true }), m, personId: "a1", start: [] })), flag).toBe("");
        expect(renderToStaticMarkup(createElement(LoeschlaufNachweise, { sitz: basisSitz("leitung", { [flag]: true }), stand: {}, start: { entfernt: 1, geleert: 0 } })), flag).toBe("");
      }
      // Unbekannte Rolle / Betreiber / fehlende Personen-ID -> fail-closed leer
      for (const rolle of ["betreiber", "unbekannt", "freigabe"]) {
        expect(renderToStaticMarkup(createElement(EinsatzNachweisKarte, { sitz: { zugangRolle: rolle, person: { id: "a1", rolle: "mitarbeiter" } }, m, personId: "a1", start: [] })), rolle).toBe("");
      }
      expect(renderToStaticMarkup(createElement(EinsatzNachweisKarte, { sitz: { zugangRolle: "", person: { id: "a1", rolle: "" } }, m, personId: "a1", start: [] }))).toBe("");
      expect(renderToStaticMarkup(createElement(EinsatzNachweisKarte, { sitz: { person: { id: "  ", rolle: "leitung" } }, m, personId: "a1", start: [] }))).toBe("");
      expect(renderToStaticMarkup(createElement(EinsatzNachweisKarte, { sitz: basisSitz("leitung"), m, personId: "", start: [] }))).toBe("");
      // Selbst wenn weg="unabhaengig" am Eintrag steht, bekommt eine Nicht-Leitung keine Entscheidungsknöpfe
      const fremdWeg = { id: "n2", personId: "a1", erfasstVon: "a1", startAm: "2026-12-05T05:00:00.000Z", endeAm: "2026-12-05T15:00:00.000Z",
        pauseMin: 30, anlass: "sonstiges", begruendung: "Verlängert", status: "erfasst", weg: "unabhaengig", befunde: null };
      const maHtml = renderToStaticMarkup(createElement(EinsatzNachweisKarte, { sitz: basisSitz("mitarbeiter"), m, personId: "a1", start: [fremdWeg] }));
      expect(maHtml).not.toContain("Bestätigen");
      expect(maHtml).not.toContain("Ablehnen");
      // PersVG/MAV-Transparenz und Selbstbestätigungspflichtlabel
      const auswHtml = renderToStaticMarkup(createElement(EinsatzAuswertungKarte, { sitz: basisSitz("leitung"), personId: "a1", ym: "2026-12", start: { person: "a1", monat: "2026-12", ok: false } }));
      expect(auswHtml).toContain("PersVG");
      expect(auswHtml).toContain("MAV");
      expect(auswHtml).toContain("Die Auswertung ist gerade nicht verfügbar.");
      expect(maHtml).toContain("PersVG");
      expect(maHtml).toContain("MAV");
      const selbstHtml = renderToStaticMarkup(createElement(EinsatzNachweisKarte, {
        sitz: basisSitz("leitung"), m, personId: "a1", start: [{ ...fremdWeg, weg: "selbst" }],
      }));
      expect(selbstHtml).toContain("Begründung der Selbstbestätigung (Pflicht)");
      // Null-fällige Vorschau bleibt verborgen
      expect(renderToStaticMarkup(createElement(LoeschlaufNachweise, { sitz: basisSitz("leitung"), stand: {}, start: { entfernt: 0, geleert: 0 } }))).toBe("");
      // Null-Einträge in EinsatzAuswertungKarte crashen nicht
      const kaputtStart = { person: "a1", monat: "2026-12", einsaetze: [null, { tag: "2026-12-02", auswertung: { startAm: "2026-12-02T05:00:00.000Z", endeAm: "2026-12-02T13:00:00.000Z", jeMonat: {}, befunde: [null] } }], ruhe: [null], vorschlaege: null };
      const robustHtml = renderToStaticMarkup(createElement(EinsatzAuswertungKarte, { sitz: basisSitz("leitung"), personId: "a1", ym: "2026-12", start: kaputtStart }));
      expect(robustHtml).toContain('data-einsatz="2026-12-02"');
      // W21-01: Ablehnen-Button ist ohne mindestens 10 Zeichen Begründung deaktiviert (Parität zu einsatz-nachweis.mjs:192)
      const ablehnenHtml = renderToStaticMarkup(createElement(EinsatzNachweisKarte, {
        sitz: basisSitz("leitung"), m, personId: "a1", start: [fremdWeg],
      }));
      expect(ablehnenHtml).toMatch(/<button[^>]*disabled=""[^>]*>Ablehnen<\/button>/);
    } finally {
      auswertungSchalterSetzen({});
    }
  });

  it("W21-01: Nachweis-Refresh-GET entfällt, wenn Komponente nach POST ausgehängt oder seq überholt wurde", async () => {
    const slots = [];
    const cleanups = [];
    let idx = 0;
    vi.resetModules();
    vi.doMock("react", async (orig) => {
      const R = /** @type {any} */ (await orig());
      return {
        ...R,
        useState: (init) => {
          const i = idx++;
          if (!(i in slots)) slots[i] = typeof init === "function" ? init() : init;
          return [slots[i], (v) => { slots[i] = typeof v === "function" ? v(slots[i]) : v; }];
        },
        useRef: (init) => {
          const i = idx++;
          if (!(i in slots)) slots[i] = { current: init };
          return slots[i];
        },
        useEffect: (fn) => {
          const i = idx++;
          if (!(i in cleanups)) cleanups[i] = fn() || null;
        },
      };
    });
    const erweitere = (n) => {
      if (!n || typeof n !== "object") return n;
      if (Array.isArray(n)) return n.map(erweitere);
      if (typeof n.type === "function" && !["Btn", "Card", "Field", "Inp", "Sel"].includes(n.type.name)) {
        return erweitere(n.type(n.props));
      }
      if (n.props && n.props.children !== undefined) {
        return { ...n, props: { ...n.props, children: erweitere(n.props.children) } };
      }
      return n;
    };
    const findeBtn = (n, label) => {
      if (!n || typeof n !== "object") return null;
      if (Array.isArray(n)) {
        for (const x of n) { const r = findeBtn(x, label); if (r) return r; }
        return null;
      }
      if (n.props && n.props.children === label && typeof n.props.onClick === "function") return n;
      return n.props ? findeBtn(n.props.children, label) : null;
    };
    try {
      const { EinsatzNachweisKarte: KarteNeu } = await import("../src/komponenten/einsatz-auswertung.jsx");
      const { auswertungSchalterSetzen: setSchalter } = await import("../src/lib/auswertung-schalter.js");
      setSchalter({ einsatzNachweis: true });
      let resolvePost;
      const api = {
        einsatzNachweis: vi.fn((rumpf) => (rumpf ? new Promise((res) => { resolvePost = res; }) : Promise.resolve({ nachweise: [] }))),
      };
      const m = { id: "m1", personen: ZWEI() };
      const eintrag = { id: "n1", personId: "a1", erfasstVon: "a1", startAm: "2026-12-05T05:00:00.000Z", endeAm: "2026-12-05T15:00:00.000Z",
        pauseMin: 30, anlass: "sonstiges", begruendung: "Verlängert", status: "erfasst", weg: "unabhaengig", befunde: [] };
      idx = 0;
      const baum = erweitere(KarteNeu({ sitz: { person: { id: "l1", rolle: "leitung" } }, m, personId: "a1", api, start: [eintrag] }));
      const btn = findeBtn(baum, "Bestätigen");
      expect(btn).toBeTruthy();
      const lauf = btn.props.onClick();
      // Simuliere Unmount während des laufenden POST
      for (const c of cleanups) if (typeof c === "function") c();
      resolvePost({ ok: true });
      await lauf;
      expect(api.einsatzNachweis).toHaveBeenCalledTimes(1);
    } finally {
      vi.doUnmock("react");
      vi.resetModules();
    }
  });
});
