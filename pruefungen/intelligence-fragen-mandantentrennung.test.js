/* ==========================================================================
   I9 (RG) — Fragen an Daten: Mandantentrennung in einem Raum mit zwei Betrieben

   Der Bestand der Route ist der des ganzen Raums; Betrieb, Person und Rolle kommen nur aus der Sitzung. Bisher gab es
   Prüfungen für zwei getrennte Räume mit je einem Betrieb (intelligence-werkstatt-http.test.js, W6). Hier: ein Raum, zwei Betriebe,
   GLEICHE Personenkennungen in beiden, unterschiedliche Namen — und Sitzungen, deren Betriebsangaben nicht zusammenpassen.

   M1  Je Betrieb nur die eigenen Namen, in allen fünf Abfragearten; Gegenprobe: die eigenen erscheinen.
   M2  Untergeschobene Angaben (Query und Rumpf: bestand, betrieb, mandantId) ändern nichts.
   M3  Sitzungen mit nicht zusammenpassenden Betriebsangaben (Kennung des einen, Stelle des anderen; unbekannte Kennung; Stelle
       außerhalb): Die Anmeldung lehnt die meisten ab, sie erreichen die Route nie. Was durchkommt, gilt für den Betrieb der
       Kennung. Ehrlich: Der Test bindet insgesamt nur gegen einen festen Betriebsindex (M1, M4, M5); M3 prüft die Antwort, nicht die
       Bindung von Kennung und Stelle selbst; die tragen `w225-betriebsbindung.test.js` (Mutationen dort rot, hier grün; Review rg).
   M4  Die Freigabe gilt je Betrieb: ein Betrieb ohne Freigabe bekommt nichts, auch wenn der Nachbar freigegeben ist, und umgekehrt.
   M5  Eine Person, die nur im anderen Betrieb steht, hat auch mit einer Leitungssitzung keinen Zugang.
   Nur erfundene Daten, Wegwerfablage im Temp-Verzeichnis.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 30000 });

const WIRT = "127.0.0.1:3000";
const AM = "2026-12-01T08:00:00.000Z";
const KI_AN = { betrieb: { an: true, am: AM }, funktionen: { F6: { an: true, am: AM } }, betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" } };
const TAG = "2099-03-04";
const RAUM = "rg9";
let wurzel, laden, daten, fmod, kontoSchreiben, ablageSchluessel, B, schutz, grenzeF;
let nr = 0;
const T = {};

const anfrage = async (handler, pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.9.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { ...d, http: a.status, text };
};
const frag = (token, frage, pfadZusatz = "", extra = {}) => anfrage((r) => fmod.fragendatenBehandeln(r, true), `/api/fragendaten${pfadZusatz}`, { token, rumpf: { frage, ...extra } });
const status = (token) => anfrage((r) => fmod.fragendatenBehandeln(r, true), "/api/fragendaten/status", { methode: "GET", token });

/* Zwei Betriebe, gleiche Kennungen, Namen mit Betriebsmarke: A = "Amarke…", B = "Bmarke…". */
const P = (id, rolle, m) => ({ id, vorname: `${m}vor${id}`, nachname: `${m}nach${id}`, rolle, bereich: "e1", wochenstunden: 38, imSchichtdienst: rolle === "mitarbeiter",
  qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = (id, m, { ki = true, mehr = [] } = {}) => ({ id, name: `${m}betrieb`, einheiten: [{ id: "e1", name: `${m}station` }], bundesland: "HB",
  dienstarten: [{ id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } }],
  qualifikationen: [],
  personen: [P("lt", "leitung", m), P("pl", "planer", m), P("ma", "mitarbeiter", m), P("a1", "mitarbeiter", m), P("a2", "mitarbeiter", m), ...mehr],
  abweichungen: {},
  abwesenheiten: [{ id: `u-${m}`, personId: "a2", von: TAG, bis: "2099-03-06", art: "urlaub" }],
  krankmeldungen: [], nachrichten: [], notrufe: [], anfragen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6, ...(ki ? { kiSteuerung: KI_AN } : {}) } });

async function sitzung(code, rolle, person, mandantId, betrieb, raum = RAUM, o = {}) {
  await kontoSchreiben(laden(), ablageSchluessel(code), { name: `${rolle} ${person}`, bestand: raum, rolle, person,
    ...(betrieb === undefined ? {} : { betrieb }), ...(mandantId ? { mandantId } : {}), angelegt: "2026-01-01T00:00:00.000Z", ...o });
  const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
  return a.token || null;
}

const FRAGEN = {
  frei: `Wer ist am ${TAG} frei?`,
  urlaub: "Wer hat im März 2099 Urlaub?",
  stunden: "Wie sind die Überstunden im März 2099?",
  besetzung: `Wie ist die Besetzung am ${TAG}?`,
  ablauf: "Welche Nachweise laufen bald ab?",
};
const ALLE = Object.values(FRAGEN);

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-rg9-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  delete process.env.CENTRIC_KI_MODUS;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  grenzeF = { ...schutz.GRENZEN.fragendaten };
  schutz.GRENZEN.fragendaten = { ...grenzeF, versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  fmod = await import("../server/funktionen/fragendaten.mjs");
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  const e = await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [betrieb("m-a", "A"), betrieb("m-b", "B", { mehr: [P("nurb", "leitung", "B")] })] }, { durch: "Pruefung" });
  expect(e.ok, JSON.stringify(e)).toBe(true);
  /* Raum mit einem freigegebenen und einem nicht freigegebenen Betrieb. */
  const e2 = await B.bestandSchreiben(laden(), "rg9k", { version: 9, mandanten: [betrieb("m-a", "A"), betrieb("m-b", "B", { ki: false })] }, { durch: "Pruefung" });
  expect(e2.ok, JSON.stringify(e2)).toBe(true);
  const e3 = await B.bestandSchreiben(laden(), "rg9l", { version: 9, mandanten: [betrieb("m-a", "A", { ki: false }), betrieb("m-b", "B")] }, { durch: "Pruefung" });
  expect(e3.ok, JSON.stringify(e3)).toBe(true);
  T.a = await sitzung("RGA1-LLLL-0001", "leitung", "lt", "m-a", 0);
  T.b = await sitzung("RGB1-LLLL-0002", "leitung", "lt", "m-b", 1);
  T.pa = await sitzung("RGA2-PPPP-0003", "planer", "pl", "m-a", 0);
  T.pb = await sitzung("RGB2-PPPP-0004", "planer", "pl", "m-b", 1);
  /* nur Stelle, keine Kennung, in einem Raum mit zwei Betrieben: die Anmeldung lehnt ab. */
  T.bStelle = await sitzung("RGB3-LLLL-0005", "leitung", "lt", null, 1);
  /* widersprüchlich */
  T.kennungAStelleB = await sitzung("RGX1-LLLL-0006", "leitung", "lt", "m-a", 1);
  T.kennungBStelleA = await sitzung("RGX2-LLLL-0007", "leitung", "lt", "m-b", 0);
  T.unbekannt = await sitzung("RGX3-LLLL-0008", "leitung", "lt", "m-zzz", 0);
  T.stelleDraussen = await sitzung("RGX4-LLLL-0009", "leitung", "lt", null, 7);
  T.ohneAlles = await sitzung("RGX5-LLLL-0010", "leitung", "lt", null, undefined);
  /* die Person steht nur in B, die Sitzung nennt A */
  T.nurBinA = await sitzung("RGX6-LLLL-0011", "leitung", "nurb", "m-a", 0);
  T.nurBinB = await sitzung("RGB4-LLLL-0012", "leitung", "nurb", "m-b", 1);
  /* gemischte Freigabe */
  T.kA = await sitzung("RGK1-LLLL-0013", "leitung", "lt", "m-a", 0, "rg9k");
  T.kB = await sitzung("RGK2-LLLL-0014", "leitung", "lt", "m-b", 1, "rg9k");
  T.kBmitStelleA = await sitzung("RGK3-LLLL-0015", "leitung", "lt", "m-b", 0, "rg9k");
  T.lA = await sitzung("RGL1-LLLL-0016", "leitung", "lt", "m-a", 0, "rg9l");
  T.lB = await sitzung("RGL2-LLLL-0017", "leitung", "lt", "m-b", 1, "rg9l");
  T.lAmitStelleB = await sitzung("RGL3-LLLL-0018", "leitung", "lt", "m-a", 1, "rg9l");
}, 180000);
afterAll(async () => { schutz.GRENZEN.fragendaten = grenzeF; await rm(wurzel, { recursive: true, force: true }); });

describe("M1 je Betrieb nur die eigenen Namen", () => {
  it("Leitung und Planung von A sehen nie B, die von B nie A; die eigenen Namen erscheinen (Gegenprobe)", async () => {
    let eigeneGesehen = 0;
    for (const [wer, token, eigen, fremd] of [["Leitung A", T.a, "Anach", "Bnach"], ["Planung A", T.pa, "Anach", "Bnach"], ["Leitung B", T.b, "Bnach", "Anach"],
      ["Planung B", T.pb, "Bnach", "Anach"]]) {
      expect(token, wer).toBeTruthy();
      for (const f of ALLE) {
        const r = await frag(token, f);
        expect(r.http, `${wer}: ${f}: ${r.text.slice(0, 200)}`).toBe(200);
        expect(r.text, `${wer}: ${f}`).not.toMatch(new RegExp(`${fremd}|${fremd[0]}vor|${fremd[0]}betrieb|${fremd[0]}station`));
        if (r.text.includes(eigen)) eigeneGesehen++;
      }
    }
    expect(eigeneGesehen, "die eigenen Namen kommen vor (sonst prüft der Test nichts)").toBeGreaterThan(5);
  });
});

describe("M2 untergeschobene Angaben", () => {
  it("Query und Rumpf mit bestand, betrieb und mandantId ändern nichts (Rumpf: 400, Query: wirkungslos)", async () => {
    for (const extra of [{ bestand: "rg9l" }, { betrieb: 1 }, { mandantId: "m-b" }, { raum: "rg9l" }, { person: "nurb" }])
      expect((await frag(T.a, FRAGEN.frei, "", extra)).http, JSON.stringify(extra)).toBe(400);
    for (const q of ["?betrieb=1", "?mandantId=m-b", "?bestand=rg9l", "?betrieb=1&mandantId=m-b&bestand=rg9l&person=nurb"]) {
      const r = await frag(T.a, FRAGEN.urlaub, q);
      expect(r.http, q).toBe(200);
      expect(r.text, q).not.toMatch(/Bnach|Bvor|Bbetrieb/);
      expect(r.text, q).toContain("Anach");
    }
  });
});

describe("M3 widersprüchliche Sitzungen", () => {
  it("Kennung und Stelle passen nicht zusammen, die Kennung ist unbekannt, die Stelle liegt außerhalb: abgelehnt, oder nur der Betrieb der Kennung", async () => {
    /* Die Anmeldung lehnt die meisten ab („passt nicht mehr zu seinem Betrieb“). Was durchkommt, gilt für genau den Betrieb,
       den die Kennung nennt — nie für den der Stelle. */
    const erlaubt = { kennungAStelleB: "A", kennungBStelleA: "B", unbekannt: null, stelleDraussen: null, ohneAlles: null, bStelle: null };
    for (const [wer, betrieb] of Object.entries(erlaubt)) {
      const token = T[wer];
      if (!token) continue;                       // die Anmeldung selbst abgelehnt: dicht
      const fremd = betrieb === "A" ? /Bnach|Bvor|Bstation|Bbetrieb/ : betrieb === "B" ? /Anach|Avor|Astation|Abetrieb/ : /Anach|Bnach|Avor|Bvor|Astation|Bstation/;
      for (const f of ALLE) {
        const r = await frag(token, f);
        if (betrieb === null) expect([401, 403, 404, 503], `${wer}: ${f}: ${r.http} ${r.text.slice(0, 160)}`).toContain(r.http);
        expect(r.text, `${wer}: ${f}`).not.toMatch(fremd);
      }
      if (betrieb === null) expect((await status(token)).verfuegbar === true, `${wer}: Status`).toBe(false);
    }
    expect(Object.keys(erlaubt).filter((w) => T[w]).length, "mindestens eine widersprüchliche Sitzung kam durch die Anmeldung").toBeGreaterThan(0);
  });
});

describe("M4 die Freigabe gilt je Betrieb", () => {
  it("A freigegeben, B nicht: B bekommt nichts, auch nicht mit der Stelle von A; und umgekehrt", async () => {
    expect((await frag(T.kA, FRAGEN.frei)).http).toBe(200);
    for (const [wer, token] of [["B ohne Freigabe", T.kB], ["Kennung B, Stelle A", T.kBmitStelleA], ["A ohne Freigabe", T.lA], ["Kennung A, Stelle B", T.lAmitStelleB]]) {
      if (!token) continue;
      for (const f of ALLE) {
        const r = await frag(token, f);
        expect([403, 404, 401, 503], `${wer}: ${f}: ${r.http} ${r.text.slice(0, 160)}`).toContain(r.http);
        expect(r.text, `${wer}: ${f}`).not.toMatch(/Anach|Bnach/);
      }
      expect((await status(token)).verfuegbar, `${wer}: Status`).toBe(false);
    }
    expect((await frag(T.lB, FRAGEN.frei)).http).toBe(200);
    expect((await status(T.kA)).verfuegbar).toBe(true);
    expect((await status(T.lB)).verfuegbar).toBe(true);
  });
});

describe("M5 eine Person, die nur im anderen Betrieb steht", () => {
  it("mit der Kennung von A hat sie keinen Zugang; im eigenen Betrieb schon (Gegenprobe)", async () => {
    if (T.nurBinA) for (const f of ALLE) {
      const r = await frag(T.nurBinA, f);
      expect([401, 403, 404], `${f}: ${r.http}`).toContain(r.http);
      expect(r.text).not.toMatch(/Anach|Bnach/);
    }
    expect((await frag(T.nurBinB, FRAGEN.frei)).http).toBe(200);
  });
});
