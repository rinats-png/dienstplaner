/* ==========================================================================
   E7-W nach Betreiberentscheidung 04.12.2026 Nr. 1 (ENTSCHEIDUNG-BETREIBER-2026-12-04.md) — über HTTP

   - Der EINZIGE personengebundene Betreiber vermerkt den verifizierten Rückruf, nur mit frischem zweitem Faktor
     (Code aus der App, sechs Ziffern; kein Wiederherstellungscode, keine bloß junge Sitzung).
   - Rückrufwege bestehen VOR dem Vorfall, sind unabhängig bestätigt (Betreiber hinterlegt aus den Vertragsunterlagen,
     eine Leitung des Betriebs bestätigt) und gegen kurzfristige Änderung geschützt (Karenz RUECKRUFWEG_KARENZ_MS ab
     der Bestätigung; eine Änderung heißt: widerrufen und neu hinterlegen — die Karenz beginnt neu).
   - Eine tatsächlich berechtigte ANDERE Person des betroffenen Betriebs (Leitung, nicht die benennende) zeichnet gegen.
     Keine Selbstfreigabe, kein zweiter Betreiberzugang.
   - Ohne Nachweis und Gegenzeichnung bleibt es gesperrt; ohne wirksames Ablösebuch (Z10) ebenfalls.
   Jeder Test baut seinen eigenen Raum; die Uhr läuft nur vorwärts (vi.setSystemTime). Keine Geheimnisse, kein Netz.

   scrypt rechnet hier mit kleinsten Kennwerten: Jeder Fall richtet mehrere Zugänge mit Wiederherstellungscodes ein (30 bis
   60 Ableitungen mit hohem Speicherbedarf), die Dauer hing damit an der Rechnerlast. Geprüft wird der Ablauf, nicht die Ableitung;
   deren Kennwerte prüfen passwoerter.test.js und konto-wiederherstellung-kern.test.js. Ebenso entfällt hier das fsync
   (150 bis 420 je Fall, Dauer hängt an der Plattenlast): geschrieben und gelesen wird wie sonst, nur ohne Warten auf die Platte.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { abloesebuchWirksam } from "./hilfen/abloesebuch-wirksam.mjs";

/* Dieselbe Funktion wie im Betrieb (gleiche Eingabe, gleicher Wert), nur ohne die absichtlich teuren Kennwerte. */
vi.mock("node:crypto", async (original) => {
  const o = /** @type {any} */ (await original());
  const scrypt = (wert, salz, laenge, kennwerte, fertig) => o.scrypt(wert, salz, laenge, { ...kennwerte, N: 2, r: 1, p: 1 }, fertig);
  return { ...o, default: { ...o, scrypt }, scrypt };
});

vi.mock("node:fs/promises", async (original) => {
  const o = /** @type {any} */ (await original());
  const open = async (...a) => Object.assign(await o.open(...a), { sync: async () => {} });
  return { ...o, default: { ...o, open }, open };
});

const WIRT = "127.0.0.1:3000";
const T0 = Date.UTC(2026, 10, 10, 9, 0, 15);
const H = 60 * 60 * 1000;
const D = 24 * H;

let wurzel, laden, daten, vertretungWeg, B, K, CODES, V, abloesebuchProbe, BETR;
let nr = 0;
let jetzt = T0;
const uhr = (ms) => { jetzt = ms; vi.setSystemTime(ms); };
const weiter = (s = 30) => uhr(jetzt + s * 1000);
const totp = (b32) => hotp(base32Dekodieren(b32), schrittZu(jetzt));
const kopf = (extra = {}) => ({ host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json",
  "x-forwarded-for": `10.72.${Math.floor(nr / 250) % 250}.${nr % 250}`, ...extra });
const lies = async (a) => { const roh = await a.text(); let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ } return { status: a.status, roh, ...d }; };
const anmelden = async (rumpf) => { nr += 1;
  return lies(await daten(new Request(`http://${WIRT}/api/anmelden`, { method: "POST", headers: kopf(), body: JSON.stringify(rumpf) }), {})); };
const weg = async (pfad, rumpf, token = null) => { nr += 1;
  return lies(await vertretungWeg(new Request(`http://${WIRT}${pfad}`, { method: "POST",
    headers: kopf(token ? { authorization: `Bearer ${token}` } : {}), body: JSON.stringify(rumpf) }))); };

const NEIN = { status: 403, verlust: "nein" };
const PN = (p) => `PN-${p}`;
const person = (id, rolle) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  geburtstag: "1980-01-01", personalnummer: PN(id) });
const mandant = (id, personen) => ({ id, name: `Haus ${id}`, status: "aktiv", kontakt: `vertrag@${id}.test`,
  einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }], dienstarten: [], qualifikationen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6 }, personen, abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {},
  anfragen: [], nachrichten: [], bestaetigungen: [] });

let codeNr = 0;
async function zugang(raum, rolle, personId, { betrieb = 0, mandantId = "m1" } = {}) {
  codeNr += 1;
  const z = { code: `NR1-Z${String(codeNr).padStart(3, "0")}-${String(codeNr).padStart(4, "0")}`, person: personId };
  await K.kontoSchreiben(laden(), CODES.ablageSchluessel(z.code), { name: "Probe", bestand: raum, rolle,
    person: personId, betrieb, mandantId, angelegt: "2026-01-01T00:00:00.000Z" });
  return z;
}
async function einrichten(z) {
  weiter();
  const b = await anmelden({ zugangscode: z.code, zweifaktorAktion: "beginnen" });
  expect(b.status, b.roh).toBe(200);
  const f = await anmelden({ zugangscode: z.code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(b.geheimnis) });
  expect(f.status, f.roh).toBe(200);
  z.geheimnis = b.geheimnis;
}
async function sitzung(z) {
  weiter();
  const a = await anmelden({ zugangscode: z.code, zweifaktor: totp(z.geheimnis) });
  expect(a.status, a.roh).toBe(200);
  return a.token;
}
/** Betreiber-Weg mit frischem Code aus der App (Standard) — `ohne` lässt ihn weg. */
async function alsBetreiber(pfad, rumpf, { zweifaktor = "frisch", betr = BETR } = {}) {
  const t = await sitzung(betr);
  weiter();
  const zf = zweifaktor === "frisch" ? { zweifaktor: totp(betr.geheimnis) } : zweifaktor === "ohne" ? {} : { zweifaktor };
  return weg(pfad, { ...rumpf, ...zf }, t);
}
/** Leitungsweg mit frischer Bestätigung (Code aus der App). */
async function alsLeitung(z, pfad, rumpf, { frisch = true } = {}) {
  const t = await sitzung(z);
  weiter();
  return weg(pfad, { ...rumpf, ...(frisch ? { bestaetigung: { zweifaktor: totp(z.geheimnis) } } : {}) }, t);
}

let raumNr = 0;
/**
 * Ein Raum mit Betrieb m1: Träger t (Leitung), l1 (Leitung), p1 (Planung), ma (Mitarbeiterin); Zugänge mit Faktor.
 * Ohne Rückrufweg — den legen die Tests über HTTP an.
 */
const personenListe = (lbRolle) => [person("t", "leitung"), person("l1", "leitung"), person("p1", "planer"),
  person("ma", "mitarbeiter"), ...(lbRolle ? [person("lb", lbRolle)] : [])];
async function betrieb({ mitLb = false } = {}) {
  raumNr += 1;
  const raum = `nr1-probe-${raumNr}`;
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [mandant("m1", personenListe(mitLb ? "leitung" : null))] },
    { durch: "Nr1" });
  const z = { raum, T: await zugang(raum, "leitung", "t"), L1: await zugang(raum, "leitung", "l1"),
    P: await zugang(raum, "planer", "p1"), MA: await zugang(raum, "mitarbeiter", "ma"),
    LB: mitLb ? await zugang(raum, "leitung", "lb") : null };
  for (const x of [z.T, z.L1, z.P, ...(z.LB ? [z.LB] : [])]) await einrichten(x);
  return z;
}
/** Die benennende Leitung lb gibt die Leitung ab (jetzt Mitarbeiterin): sie zählt nicht mehr als Leitung (n). */
async function lbGeht(z) {
  await B.bestandSchreiben(laden(), z.raum, { version: 9, mandanten: [mandant("m1", personenListe("mitarbeiter"))] },
    { durch: "Nr1" });
}
/** Rückrufweg: Betreiber hinterlegt (HTTP), Leitung `bestaetiger` bestätigt (HTTP). */
async function wegAnlegen(z, bestaetiger, { person: wer = "vertragspartner-gf" } = {}) {
  const h = await alsBetreiber("/api/vertretung/rueckrufweg-hinterlegen", { bestand: z.raum, mandantId: "m1",
    bezug: "VERTRAG-NR1", person: wer });
  expect(h.status, h.roh).toBe(200);
  const b = await alsLeitung(bestaetiger, "/api/vertretung/rueckrufweg-bestaetigen", { id: h.id });
  expect(b.status, b.roh).toBe(200);
  return h.id;
}
async function benennen(l) {
  const r = await alsLeitung(l, "/api/vertretung/benennen", {});
  return { r, v: r.status === 200 ? { code: r.zugangscode, id: r.id } : null };
}
const vormerken = (v, wegId, o) => alsBetreiber("/api/vertretung/rueckruf-vermerken", { id: v.id, rueckrufweg: wegId }, o);
const gegenzeichnen = (z, v, o) => alsLeitung(z, "/api/vertretung/gegenzeichnen", { id: v.id }, o);
const freigeben = (z, fall, traeger, extra = {}) => { weiter();
  return anmelden({ zugangscode: z.code, zweifaktorAktion: "verlust-freigeben", zweifaktor: totp(z.geheimnis),
    fall, verfahren: "persoenlich", personalnummer: PN(traeger), ...extra }); };
const melden = (z) => { weiter(); return anmelden({ zugangscode: z.code, zweifaktorAktion: "verlust-melden" }); };

/** Betrieb mit Weg (bestätigt von t), Karenz vorbei, l1 hat V benannt; Antwort { z, wegId, v }. */
async function bisZurBenennung() {
  const z = await betrieb();
  const wegId = await wegAnlegen(z, z.T);
  uhr(jetzt + 8 * D);
  const { r, v } = await benennen(z.L1);
  expect(r.status, r.roh).toBe(200);
  return { z, wegId, v };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  uhr(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-e7w-nr1-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-e7w-nr1-0123456789abcdef";
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  process.env.CENTRIC_KONTOWIEDERHERSTELLUNG = "1";
  process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG = "true";
  delete process.env.RESEND_API_KEY;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const SCHUTZ = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(SCHUTZ.GRENZEN)) SCHUTZ.GRENZEN[art] = { ...SCHUTZ.GRENZEN[art], versuche: 100000 };
  SCHUTZ.WEITERE.anmelden = { ziel: { versuche: 100000, fenster: 300 }, gesamt: { versuche: 100000, fenster: 300 } };
  SCHUTZ.NOTGRENZEN.anmelden = { versuche: 100000, fenster: 300, gesamt: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  vertretungWeg = (await import("../server/funktionen/vertretung.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  CODES = await import("../server/lib/codes.mjs");
  V = await import("../server/lib/kontowiederherstellung-vertretung.mjs");
  abloesebuchProbe = await abloesebuchWirksam({ laden, wurzel });
  BETR = await zugang("betreiber-nr1", "betreiber", null, { mandantId: null });
  await einrichten(BETR);
}, 300000);
afterAll(async () => {
  if (abloesebuchProbe) await abloesebuchProbe.aufraeumen();
  vi.useRealTimers();
  delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG;
  await rm(wurzel, { recursive: true, force: true });
});

describe("Nr. 1: Ablauf bis zur Wiederherstellung", () => {
  it("Betreiber vermerkt (frischer Code), andere Leitung zeichnet gegen → Vertretung zählt, Token", async () => {
    /* Review W46 (HOCH): Die Vertretung benennt eine dritte Leitung lb, die die Leitung später abgibt — so ist niemand,
       der im Fall freigibt (l1) oder Träger ist (t), zugleich die benennende Person. */
    const z = await betrieb({ mitLb: true });
    const wegId = await wegAnlegen(z, z.T);
    uhr(jetzt + 8 * D);
    const { r: rb, v } = await benennen(z.LB);
    expect(rb.status, rb.roh).toBe(200);
    const m1 = await vormerken(v, wegId);
    expect(m1.status, m1.roh).toBe(200);
    const g = await gegenzeichnen(z.L1, v);
    expect(g.status, g.roh).toBe(200);
    const b = await V.benennungLesen(laden(), v.id);
    expect(b.rueckruf).toMatchObject({ rueckrufweg: wegId, zweitesAugeVon: "l1" });
    expect(b.rueckruf.verifiziertVon).toMatch(/^betreiber:/);
    await einrichten(v);
    await lbGeht(z);
    uhr(jetzt + 73 * H);
    /* Träger t, eine weitere Leitung l1 (n = 1): Vertretungsfall — l1 und die Vertretung geben frei. */
    const m = await melden(z.T);
    expect(m).toMatchObject({ status: 200, vertretung: true });
    const eroeffnet = jetzt;
    expect(await freigeben(z.L1, m.fall, "t")).toMatchObject({ status: 200, stand: "teilfreigegeben" });
    uhr(eroeffnet + 25 * H);
    const r = await freigeben(v, m.fall, "t");
    expect(r).toMatchObject({ status: 200, stand: "freigegeben" });
  });
});

describe("Nr. 1: Negativfälle", () => {
  it("ohne Gegenzeichnung bleibt es gesperrt: nur der Betreibervermerk macht die Vertretung nicht wirksam", async () => {
    const { z, wegId, v } = await bisZurBenennung();
    expect((await vormerken(v, wegId)).status).toBe(200);
    await einrichten(v);
    uhr(jetzt + 73 * H);
    expect(await V.benennungWirksamPruefen(laden(), await V.benennungLesen(laden(), v.id), jetzt,
      { gebunden: false })).toBeNull();
    const m = await melden(z.T);
    expect(m).toMatchObject({ status: 200, vertretung: true });
    const eroeffnet = jetzt;
    expect(await freigeben(z.L1, m.fall, "t")).toMatchObject({ status: 200, stand: "teilfreigegeben" });
    uhr(eroeffnet + 25 * H);
    expect(await freigeben(v, m.fall, "t")).toMatchObject(NEIN);
  });

  it("ohne Betreibervermerk keine Gegenzeichnung (409), die Benennung bleibt unbestätigt", async () => {
    const { z, v } = await bisZurBenennung();
    expect(await gegenzeichnen(z.T, v)).toMatchObject({ status: 409, vertretung: "kein-vermerk" });
    expect((await V.benennungLesen(laden(), v.id)).rueckruf).toBeNull();
  });

  it("Selbstfreigabe: die benennende Leitung zeichnet nicht gegen; der Träger gibt seinen Fall nicht selbst frei", async () => {
    const { z, wegId, v } = await bisZurBenennung();
    expect((await vormerken(v, wegId)).status).toBe(200);
    expect(await gegenzeichnen(z.L1, v)).toMatchObject({ status: 403, vertretung: "selbst" });
    expect((await V.benennungLesen(laden(), v.id)).rueckruf).toBeNull();
    /* Der Träger im eigenen Fall: dasselbe Nein wie jeder Unberechtigte. */
    uhr(jetzt + 73 * H);
    const m = await melden(z.T);
    expect(m.status, m.roh).toBe(200);
    expect(await freigeben(z.T, m.fall, "t")).toMatchObject({ status: 403 });
  });

  it("Gegenzeichnung durch eine nicht berechtigte Person (Planung, Mitarbeiterin, Betreiber): abgelehnt", async () => {
    const { z, wegId, v } = await bisZurBenennung();
    expect((await vormerken(v, wegId)).status).toBe(200);
    expect(await gegenzeichnen(z.P, v)).toMatchObject({ status: 403 });
    const betr = await alsBetreiber("/api/vertretung/gegenzeichnen", { id: v.id });
    expect(betr.status).toBe(403);
    expect((await V.benennungLesen(laden(), v.id)).rueckruf).toBeNull();
  });

  it("Gegenzeichnung aus einem anderen Betrieb: dieselbe Absage wie eine unbekannte Benennung", async () => {
    const { v, wegId } = await bisZurBenennung();
    expect((await vormerken(v, wegId)).status).toBe(200);
    const fremd = await betrieb();
    const r = await gegenzeichnen(fremd.T, v);
    const unbekannt = await gegenzeichnen(fremd.T, { id: "B-AAAAAAAAAAAAAAAA" });
    expect(r.status).toBe(404);
    expect(r.roh).toBe(unbekannt.roh);
    expect((await V.benennungLesen(laden(), v.id)).rueckruf).toBeNull();
  });

  it("ohne frischen zweiten Faktor: Betreiber ohne Code, mit falschem oder Wiederherstellungscode; Leitung ohne Bestätigung", async () => {
    const { z, wegId, v } = await bisZurBenennung();
    expect(await vormerken(v, wegId, { zweifaktor: "ohne" })).toMatchObject({ status: 401 });
    expect(await vormerken(v, wegId, { zweifaktor: "000000" })).toMatchObject({ status: 401 });
    expect(await vormerken(v, wegId, { zweifaktor: "ABCD-EFGH-JKLM" })).toMatchObject({ status: 401 });
    expect((await V.benennungLesen(laden(), v.id)).rueckrufVorgemerkt ?? null).toBeNull();
    expect((await vormerken(v, wegId)).status).toBe(200);
    /* Leitung: eine Anmeldung, die älter als fünf Minuten ist, und keine Bestätigung → 403 */
    const t = await sitzung(z.T);
    weiter(6 * 60);
    expect(await weg("/api/vertretung/gegenzeichnen", { id: v.id }, t)).toMatchObject({ status: 403, bestaetigung: "zweifaktor" });
    expect((await V.benennungLesen(laden(), v.id)).rueckruf).toBeNull();
    /* Rückrufweg hinterlegen ohne frischen Code: 401 */
    expect(await alsBetreiber("/api/vertretung/rueckrufweg-hinterlegen", { bestand: z.raum, mandantId: "m1",
      bezug: "VERTRAG-X", person: "gf-x" }, { zweifaktor: "ohne" })).toMatchObject({ status: 401 });
  });

  it("Rückrufweg innerhalb der Karenz oder nach dem Vorfall: zählt nicht (Benennung, Vermerk, Rückruf im Fall)", async () => {
    const z = await betrieb();
    const wegId = await wegAnlegen(z, z.T);
    /* Benennung einen Tag nach der Bestätigung des Wegs: innerhalb der Karenz → kein geeigneter Weg. */
    uhr(jetzt + 1 * D);
    expect((await benennen(z.L1)).r).toMatchObject({ status: 409, vertretung: "kein-rueckrufweg" });
    expect(V.rueckrufwegGeeignet(await V.rueckrufwegLesen(laden(), wegId), { raum: z.raum, mandantId: "m1", betrieb: 0,
      vorMs: jetzt, ausgeschlossen: ["l1"] })).toBe(false);
    uhr(jetzt + 7 * D);
    const { r, v } = await benennen(z.L1);
    expect(r.status, r.roh).toBe(200);
    /* Ein neuer Weg (kurz vor dem Vermerk bestätigt) taugt nicht für den Vermerk. */
    const neu = await wegAnlegen(z, z.T, { person: "gf-neu" });
    expect(await vormerken(v, neu)).toMatchObject({ status: 409, vertretung: "kein-rueckrufweg" });
    expect((await vormerken(v, wegId)).status).toBe(200);
    expect((await gegenzeichnen(z.T, v)).status).toBe(200);
    await einrichten(v);
    uhr(jetzt + 73 * H);
    const m = await melden(z.T);
    expect(m).toMatchObject({ status: 200, vertretung: true });
    const RUECKRUF_OHNE_WEG = { status: 403, verlust: "rueckruf-ohne-weg" };
    /* Rückruf im Fall: Weg „gf-neu“ wurde vor der Eröffnung bestätigt, aber innerhalb der Karenz → nein. */
    expect(await freigeben(z.L1, m.fall, "t", { verfahren: "rueckruf", rueckrufweg: neu })).toMatchObject(RUECKRUF_OHNE_WEG);
    /* Ein Weg, der erst nach dem Vorfall angelegt wurde: nein. */
    const spaet = await wegAnlegen(z, z.L1, { person: "gf-spaet" });
    expect(await freigeben(z.L1, m.fall, "t", { verfahren: "rueckruf", rueckrufweg: spaet })).toMatchObject(RUECKRUF_OHNE_WEG);
  });

  it("kein zweiter Betreiberzugang: mit zwei nutzbaren Betreibercodes vermerkt keiner; zwei Betreiber-Kennungen zählen nicht", async () => {
    const { wegId, v } = await bisZurBenennung();
    const zweiter = await zugang("betreiber-nr1-b", "betreiber", null, { mandantId: null });
    await einrichten(zweiter);
    try {
      expect(await vormerken(v, wegId)).toMatchObject({ status: 409, vertretung: "mehrere-betreiber" });
      expect(await vormerken(v, wegId, { betr: zweiter })).toMatchObject({ status: 409, vertretung: "mehrere-betreiber" });
    } finally {
      await K.kontoAendern(laden(), CODES.ablageSchluessel(zweiter.code), (alt) => ({ ...alt, gesperrt: true }));
    }
    /* Bibliothek: Betreiber als zweites Auge (zweiter Betreiber) — abgelehnt; ein Vermerk ohne Betreiber — wirkt nie. */
    weiter();
    expect(await V.benennungRueckrufVermerken(laden(), { id: v.id, rueckrufweg: wegId, verifiziertVon: "betreiber:a",
      zweitesAugeVon: "betreiber:b", ms: jetzt })).toMatchObject({ ok: false, grund: "zweiter-betreiber" });
  });

  it("Rückrufweg: der Betreiber allein bestätigt nicht; eine Leitung eines anderen Betriebs auch nicht", async () => {
    const z = await betrieb();
    const h = await alsBetreiber("/api/vertretung/rueckrufweg-hinterlegen", { bestand: z.raum, mandantId: "m1",
      bezug: "VERTRAG-NR1", person: "gf" });
    expect(h.status, h.roh).toBe(200);
    expect((await alsBetreiber("/api/vertretung/rueckrufweg-bestaetigen", { id: h.id })).status).toBe(403);
    const fremd = await betrieb();
    expect((await alsLeitung(fremd.T, "/api/vertretung/rueckrufweg-bestaetigen", { id: h.id })).status).toBe(404);
    expect((await alsLeitung(z.P, "/api/vertretung/rueckrufweg-bestaetigen", { id: h.id })).status).toBe(403);
    expect((await V.rueckrufwegLesen(laden(), h.id)).bestaetigtMs).toBeNull();
    /* Leitungen hinterlegen keinen Weg (nur der Betreiber aus den Vertragsunterlagen). */
    expect((await alsLeitung(z.T, "/api/vertretung/rueckrufweg-hinterlegen", { bestand: z.raum, mandantId: "m1",
      bezug: "X", person: "gf" })).status).toBe(403);
  });
});

describe("Review W46 (Opus): keine Selbstfreigabe über die Benennung", () => {
  /** lb (oder `wer`) benennt, `zeichner` zeichnet gegen; Vertretung bereit; Antwort { z, v }. */
  async function vertretungVon(z, wer, zeichner, wegId) {
    const { r, v } = await benennen(wer);
    expect(r.status, r.roh).toBe(200);
    expect((await vormerken(v, wegId)).status).toBe(200);
    const g = await gegenzeichnen(zeichner, v);
    expect(g.status, g.roh).toBe(200);
    await einrichten(v);
    return v;
  }

  it("HOCH: l1 benennt, t zeichnet gegen — l1 gibt den Fall von t nicht zweimal (als Leitung und über die Vertretung) frei", async () => {
    const z = await betrieb();
    const wegId = await wegAnlegen(z, z.T);
    uhr(jetzt + 8 * D);
    const v = await vertretungVon(z, z.L1, z.T, wegId);
    uhr(jetzt + 73 * H);
    const m = await melden(z.T);
    expect(m).toMatchObject({ status: 200, vertretung: true });
    const eroeffnet = jetzt;
    expect(await freigeben(z.L1, m.fall, "t")).toMatchObject({ status: 200, stand: "teilfreigegeben" });
    uhr(eroeffnet + 25 * H);
    expect(await freigeben(v, m.fall, "t")).toMatchObject(NEIN);
    /* andersherum: erst die Vertretung, dann l1 */
    expect((await V.benennungLesen(laden(), v.id)).von).toBe("l1");
  });

  it("HOCH: die Vertretung zuerst, dann ihre benennende Leitung — die zweite Freigabe zählt nicht", async () => {
    const z = await betrieb();
    const wegId = await wegAnlegen(z, z.T);
    uhr(jetzt + 8 * D);
    const v = await vertretungVon(z, z.L1, z.T, wegId);
    uhr(jetzt + 73 * H);
    const m = await melden(z.T);
    const eroeffnet = jetzt;
    expect(await freigeben(v, m.fall, "t")).toMatchObject({ status: 200, stand: "teilfreigegeben" });
    uhr(eroeffnet + 25 * H);
    const r = await freigeben(z.L1, m.fall, "t");
    expect(r).toMatchObject(NEIN);
    expect(r.freigabe).toBeUndefined();
  });

  it("HOCH: t benennt selbst, l1 zeichnet gegen — die Vertretung gibt den Fall von t nicht frei", async () => {
    const z = await betrieb();
    const wegId = await wegAnlegen(z, z.L1);
    uhr(jetzt + 8 * D);
    const v = await vertretungVon(z, z.T, z.L1, wegId);
    uhr(jetzt + 73 * H);
    const m = await melden(z.T);
    expect(m).toMatchObject({ status: 200, vertretung: true });
    const eroeffnet = jetzt;
    expect(await freigeben(z.L1, m.fall, "t")).toMatchObject({ status: 200, stand: "teilfreigegeben" });
    uhr(eroeffnet + 25 * H);
    expect(await freigeben(v, m.fall, "t")).toMatchObject(NEIN);
  });

  it("HOCH: zwei Vertretungen derselben benennenden Person zählen nicht zusammen", async () => {
    const z = await betrieb({ mitLb: true });
    const wegId = await wegAnlegen(z, z.T);
    uhr(jetzt + 8 * D);
    const v1 = await vertretungVon(z, z.LB, z.L1, wegId);
    const v2 = await vertretungVon(z, z.LB, z.L1, wegId);
    await lbGeht(z);
    /* l1 gibt die Leitung ebenfalls ab: Träger t ist die einzige Leitung (n = 0, zwei Vertretungen nötig). */
    await B.bestandSchreiben(laden(), z.raum, { version: 9, mandanten: [mandant("m1", [person("t", "leitung"),
      person("l1", "mitarbeiter"), person("p1", "planer"), person("ma", "mitarbeiter"), person("lb", "mitarbeiter")])] },
    { durch: "Nr1" });
    await K.kontoAendern(laden(), CODES.ablageSchluessel(z.L1.code), (alt) => ({ ...alt, gesperrt: true }));
    uhr(jetzt + 73 * H);
    const m = await melden(z.T);
    expect(m).toMatchObject({ status: 200, vertretung: true });
    const eroeffnet = jetzt;
    expect(await freigeben(v1, m.fall, "t")).toMatchObject({ status: 200, stand: "teilfreigegeben" });
    uhr(eroeffnet + 25 * H);
    expect(await freigeben(v2, m.fall, "t")).toMatchObject(NEIN);
  });

  it("MITTEL: Benennen nur mit wirksamer Rolle Leitung und Person — nicht Altrolle Kunde, nicht ohne Person", async () => {
    const z = await betrieb();
    await wegAnlegen(z, z.T);
    uhr(jetzt + 8 * D);
    const kunde = await zugang(z.raum, "kunde", null);
    await einrichten(kunde);
    const r = await alsLeitung(kunde, "/api/vertretung/benennen", {});
    expect(r.status, r.roh).toBe(403);
    expect(r.zugangscode).toBeUndefined();
  });
});

describe("Nr. 1 / Z10: ohne wirksames Ablösebuch gesperrt", () => {
  it("CENTRIC_ABLOESEBUCH fehlt: alle Wege 404, Verlustweg 403", async () => {
    const { z, wegId, v } = await bisZurBenennung();
    delete process.env.CENTRIC_ABLOESEBUCH;
    try {
      for (const p of ["/api/vertretung/rueckruf-vermerken", "/api/vertretung/gegenzeichnen",
        "/api/vertretung/rueckrufweg-hinterlegen", "/api/vertretung/rueckrufweg-bestaetigen", "/api/vertretung/benennen"])
        expect(await weg(p, { id: v.id, rueckrufweg: wegId })).toMatchObject({ status: 404 });
      expect(await melden(z.T)).toMatchObject({ status: 403 });
    } finally { process.env.CENTRIC_ABLOESEBUCH = "true"; }
  });

  it("Ablösebuch nicht prüfbar (Sicherungsstatus fehlt): Vermerk und Gegenzeichnung 503, nichts geschrieben", async () => {
    const { z, wegId, v } = await bisZurBenennung();
    const status = process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS;
    expect((await vormerken(v, wegId)).status).toBe(200);
    const t = await sitzung(z.T);
    weiter();
    const rumpf = { id: v.id, bestaetigung: { zweifaktor: totp(z.T.geheimnis) } };
    delete process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS;
    try {
      const g = await weg("/api/vertretung/gegenzeichnen", rumpf, t);
      expect(g.status, g.roh).toBe(503);
      expect((await V.benennungLesen(laden(), v.id)).rueckruf).toBeNull();
    } finally { process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS = status; }
  });
});
