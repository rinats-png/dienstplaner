/* ==========================================================================
   BETREIBER-NOTSCHALTER CENTRIC_KI_NOTSCHALTER — Verhalten je Weg, über die echten Handler

   zeit-ok: Es gibt hier keine Uhr in der Prüfung; die Plantage liegen fest im Jahr 2099, der Server rechnet mit seinem eigenen „heute“.

   F1/F2 (Erklärer), F5 (Nachrichten-Werkstatt), F6 (Fragen an Daten), F15 (Planänderungen), F18 (Gutachten) und die
   Altplan-Vorschau. Die Konstanten der Wege bleiben aus; nur die Prüfung übergibt `an` bzw. setzt CENTRIC_ALTPLAN_VORSCHAU.

     N1  Liste trifft genau den Betrieb (Status nicht verfügbar, Aufruf 404), wirkt ab der nächsten Anfrage, Aufheben gibt frei.
     N2  Jede unklare Angabe sperrt alle Betriebe.
     N3  Wiederanlauf: frisch geladene Handler sind ab der ersten Anfrage gesperrt.
     N4  Unlesbarer Stand der Intelligence-Steuerung sperrt auch ohne Notschalter (nicht die Altplan-Vorschau, die ihn nicht liest).
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 30000 });

const WIRT = "127.0.0.1:3000";
const AM = "2026-12-01T08:00:00.000Z";
const TAG = "2099-03-04";
const KI_AN = { betrieb: { an: true, am: AM }, betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
  funktionen: Object.fromEntries(["F1", "F2", "F5", "F6", "F15", "F18"].map((f) => [f, { an: true, am: AM }])) };
let wurzel, laden, daten, B, kontoSchreiben, ablageSchluessel;
let nr = 0;
const T = {};
let M = {};

async function handlerLaden() {
  M = {
    erklaerer: await import("../server/funktionen/erklaerer.mjs"),
    werkstatt: await import("../server/funktionen/nachrichtenwerkstatt.mjs"),
    fragen: await import("../server/funktionen/fragendaten.mjs"),
    aenderungen: await import("../server/funktionen/planaenderungen.mjs"),
    gutachten: await import("../server/funktionen/gutachten.mjs"),
    altplan: await import("../server/funktionen/altplan.mjs"),
  };
}

const anfrage = async (handler, pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.7.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { ...d, http: a.status };
};

const holen = (behandeln, pfad, token) => anfrage((r) => behandeln(r, true), `${pfad}/status`, { methode: "GET", token });
const senden = (behandeln, pfad, token, rumpf) => anfrage((r) => behandeln(r, true), pfad, { token, rumpf });
const weg = (name, behandeln, pfad, rumpf) => ({ name,
  status: (t) => holen(behandeln(), pfad, t), aufruf: (t) => senden(behandeln(), pfad, t, rumpf) });

const ZEITRAUM = { von: "2099-03-01", bis: "2099-03-31" };
const BETRIEBS_WEGE = [
  weg("F1/F2 Erklärer", () => M.erklaerer.erklaererBehandeln, "/api/erklaerer", { art: "zelle", personId: "x1", datum: TAG }),
  weg("F5 Nachrichten-Werkstatt", () => M.werkstatt.nachrichtenwerkstattBehandeln, "/api/nachrichtenwerkstatt", { vorlage: "planaenderung", datum: TAG, einheit: "e1" }),
  weg("F6 Fragen an Daten", () => M.fragen.fragendatenBehandeln, "/api/fragendaten", { frage: `Wer ist am ${TAG} frei?` }),
  weg("F15 Planänderungen", () => M.aenderungen.planaenderungenBehandeln, "/api/planaenderungen", { zeitraum: ZEITRAUM }),
  weg("F18 Gutachten", () => M.gutachten.gutachtenBehandeln, "/api/gutachten", { ym: "2099-03" }),
];
/* Ohne status-Weg: die Oberfläche erfährt den Umgebungsschalter über /api/daten. */
const ALTPLAN = { name: "Altplan-Vorschau", status: null,
  aufruf: (token) => anfrage(M.altplan.default, "/api/altplan-vorschau", { token, rumpf: { tabelle: [["Personalnummer", "Datum", "Dienst"], ["100001", "03.03.2099", "F"]] } }) };
const WEGE = [...BETRIEBS_WEGE, ALTPLAN];

async function frei(w, token) {
  if (w.status) expect(await w.status(token), `${w.name} status`).toMatchObject({ http: 200, verfuegbar: true });
  expect((await w.aufruf(token)).http, `${w.name} Aufruf`).toBe(200);
}
async function gesperrt(w, token) {
  if (w.status) expect(await w.status(token), `${w.name} status`).toMatchObject({ http: 200, verfuegbar: false });
  expect((await w.aufruf(token)).http, `${w.name} Aufruf`).toBe(404);
}

async function sitzung(code, mandantId, raum) {
  await kontoSchreiben(laden(), ablageSchluessel(code), { name: "Leitung", bestand: raum, rolle: "leitung", person: "lt",
    betrieb: 0, mandantId, angelegt: "2026-01-01T00:00:00.000Z" });
  const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
  expect(a.token, JSON.stringify(a)).toBeTruthy();
  return a.token;
}
const P = (id, rolle = "mitarbeiter", extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", wochenstunden: 38,
  imSchichtdienst: rolle === "mitarbeiter", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const betrieb = (id, kiSteuerung = KI_AN) => ({ id, name: `Betrieb ${id}`, einheiten: [{ id: "e1", name: "Station" }], bundesland: "HB",
  dienstarten: [{ id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
  qualifikationen: [], personen: [P("lt", "leitung"), P("x1", "mitarbeiter", { personalnummer: "100001" })],
  abweichungen: { [`x1|${TAG}`]: "F" }, abwesenheiten: [], krankmeldungen: [], nachrichten: [], notrufe: [], anfragen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6, kiSteuerung } });
const schreiben = (raum, b) => B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [b] }, { durch: "Pruefung" });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-notschalter-i11-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  delete process.env.CENTRIC_KI_NOTSCHALTER;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  await handlerLaden();
  await schreiben("na", betrieb("m-a"));
  await schreiben("nb", betrieb("m-b"));
  await schreiben("nk", betrieb("m-k", "kaputt"));
  T.a = await sitzung("NOTA-LLLL-0001", "m-a", "na");
  T.b = await sitzung("NOTB-LLLL-0002", "m-b", "nb");
  T.k = await sitzung("NOTK-LLLL-0003", "m-k", "nk");
  process.env.CENTRIC_ALTPLAN_VORSCHAU = "true";
}, 180000);
afterAll(async () => { delete process.env.CENTRIC_ALTPLAN_VORSCHAU; await rm(wurzel, { recursive: true, force: true }); });
afterEach(() => { delete process.env.CENTRIC_KI_NOTSCHALTER; });

describe.each(WEGE)("Notschalter: $name", (w) => {
  it("N1 Liste trifft genau den Betrieb, wirkt je Anfrage, Aufheben gibt frei", async () => {
    await frei(w, T.a);
    process.env.CENTRIC_KI_NOTSCHALTER = "na/m-a";
    await gesperrt(w, T.a);
    await frei(w, T.b);
    process.env.CENTRIC_KI_NOTSCHALTER = "false";
    await frei(w, T.a);
  });

  it("N2 unklare Angaben sperren alle Betriebe", async () => {
    for (const wert of ["true", "alle", "na/m-a kaputt"]) {
      process.env.CENTRIC_KI_NOTSCHALTER = wert;
      await gesperrt(w, T.a);
      await gesperrt(w, T.b);
    }
  });

  it("N3 Wiederanlauf: frisch geladener Handler ist ab der ersten Anfrage gesperrt", async () => {
    process.env.CENTRIC_KI_NOTSCHALTER = "na/m-a";
    vi.resetModules();
    await handlerLaden();
    await gesperrt(w, T.a);
    delete process.env.CENTRIC_KI_NOTSCHALTER;
    await frei(w, T.a);
  });
});

describe.each(BETRIEBS_WEGE)("Fehlerfall: $name", (w) => {
  it("N4 unlesbarer Stand der Steuerung sperrt ohne Notschalter", async () => {
    await gesperrt(w, T.k);
  });
});
