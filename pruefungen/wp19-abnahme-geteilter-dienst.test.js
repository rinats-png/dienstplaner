/* ==========================================================================
   WP-19.7 — Abnahme des Moduls Geteilter Dienst (Stempelpfade) gegen die Akzeptanztests (f) in docs/acc45/WP19-MODULPLAN.md
   (Abschnitt 7) und die Entscheidungen T1 bis T3 (WP19-PRODUKTENTSCHEIDUNGEN) samt Betreiberentscheidung 04.12.2026 Nr. 3.
   Nur synthetische Daten.

   Eine Prüfung je Kriterium, im Namen die Kennung des Nachweises (docs/acc45/wp19-modul-rest-nachweis.md, Abschnitt 6).
   Server über den echten Handler server/funktionen/daten.mjs mit Dateiablage im Wegwerfordner, feste Uhr (nur Date). Die Bedienwege
   im Browser stehen in e2e/wp19-abnahme-geteilter-dienst.spec.mjs. Die Registry bleibt unverändert („vorlaeufig“ wie ausgeliefert).
   Die Fachlogik der Einzelteile (Regel zweitesPaar, Ist-Rechnung, Zuschläge, Pausen) prüfen w56-d2-stempeln-abschnitte,
   modul-geteilterdienst-* (Verweis im Nachweis); hier die durchgehenden Wege.

   GD-1  Ablauf zwei Stempelpaare 07–11 und 16–20 über /api/stempeln: Ist 8 h, Lücke keine Arbeitszeit, Monatsabschluss friert beide ein
   GD-2  ein Paar über die Lücke: Prüffall, Stempel unverändert (Entscheidung 04.12. Nr. 3)
   GD-3  fehlendes zweites Paar: zählt nur das Gestempelte (keine Planzeit); GD-3b (GD-B2): Prüffall am Monatsabschluss (unvollständiger Stempel)
   GD-4  Korrektur nur des zweiten Paars: Original beider Paare unberührt, Ereignis mit vorher/nachher
   GD-5  Nachtzuordnung: zweiter Abschnitt bis 23:30 → 30 Minuten Nachtanteil
   GD-6  Verbindungsabbruch: offline „Gehen“ Abschnitt 2, Wiederholung → genau ein Ereignis, Abschnitt 2, offline gekennzeichnet
   GD-7  parallele Änderungen: Stempel und Leitungskorrektur gleichzeitig → kein Verlust
   GD-8  Monat abgeschlossen → Stempel 409 MONAT_ABGESCHLOSSEN, je Abschnitt
   GD-9  Rollen: Schichtverantwortung, Betriebsrat und Beschäftigte sehen keine Stempel anderer; Auskunft enthält beide Paare
   GD-10 Mandantentrennung und Identität: Stempel nur für die eigene Person, nur im eigenen Raum
   GD-11 Schreibweg der Dienstart (zweiter Abschnitt): Rollen, Form, wirkendes Modul
   GD-12 Altbestand ohne zweites Paar bleibt bei fremden Stempeln unverändert
   GD-13 Pause beim zweiten Ausstempeln: letzte Angabe ersetzt (GD-B1)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { istZeitFuer, zurPruefung } from "../server/lib/istdaten.mjs";
import { pauseAnwesenheitFaelle } from "../src/lib/fachlogik.js";
import { offenePunkte, abschlussSperre, abgewiesenVermerken } from "../server/lib/monatsabschluss.mjs";
import { nachtAnteil, nachtMinuten } from "../server/lib/schutzpruefung.mjs";

/* 07–11 und 16–20: acht Stunden Arbeit, fünf Stunden Lücke (WP19-MODULPLAN Abschnitt 7 f). */
const GET = { id: "G", name: "Geteilt", start: "07:00", ende: "11:00", zweiterAbschnitt: { start: "16:00", ende: "20:00" } };
const FRUEH = { id: "F", name: "Früh", start: "06:00", ende: "14:00" };
const TAG = "2026-11-03";                                     // Dienstag, MEZ (UTC+1)
const MONAT = "2026-11";
const WIRT = "127.0.0.1:3000", RAUM = "wp19gdienst", RAUM2 = "wp19gdienst2";
const person = (id, rolle = "mitarbeiter", bereich = "e1") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich, status: "aktiv",
  wochenstunden: 40, eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: bereich === "ALLE" ? "e1" : bereich }] });
const PERSONEN = [person("el", "leitung", "ALLE"), person("ep", "planer", "ALLE"), person("es1", "subplaner", "e1"), person("eb", "betriebsrat", "ALLE"),
  person("a1"), person("a2"), person("a3"), person("a4"), person("a5"), person("a6"), person("a7"), person("x1", "mitarbeiter", "e2")];
const betrieb = (id, extra = {}) => ({ id, name: "Klinik Abnahme", status: "aktiv", tarif: "pro", branche: "klinik", pakete: ["klinik"],
  einstellungen: { ruhezeit: 11, maxFolge: 6, branchenmodule: { geteilterdienst: { an: true } } },
  einheiten: [{ id: "e1", name: "Station 1", versatzTage: 0 }, { id: "e2", name: "Station 2", versatzTage: 0 }], standorte: [],
  dienstarten: [GET, FRUEH], zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] }, anker: "2026-01-05", qualifikationen: [], kompetenzen: [], betriebsmittel: [],
  personen: PERSONEN.map((p) => ({ ...p })),
  abweichungen: Object.fromEntries(["a1", "a2", "a3", "a4", "a5", "a6", "a7"].map((p) => [`${p}|${TAG}`, "G"])),
  anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [], erfassung: {}, einstempeln: {}, ...extra });

let wurzel, laden, daten, sitzungAnlegen, B, nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.77.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf, ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text(); let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const zeitAuf = (iso) => vi.setSystemTime(new Date(iso));
const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ROLLEN = { el: "leitung", ep: "planer", es1: "subplaner", eb: "betriebsrat" };
const tokenFuer = async (raum, pid, mandantId = "m1") => (await sitzungAnlegen({ bestand: raum, name: pid, rolle: ROLLEN[pid] || "mitarbeiter", person: pid, betrieb: 0, mandantId,
  einheit: null }, 24 * 60 * 60 * 1000)).token;
const stempeln = async (raum, pid, rumpf, mandantId = "m1") => anfrage("/api/stempeln", { token: await tokenFuer(raum, pid, mandantId), rumpf });
const stand = async (raum = RAUM) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
const raum = async (name, m) => B.bestandSchreiben(laden(), name, { version: 9, mandanten: [m] }, { durch: "Pruefung" });
const p = (pid) => PERSONEN.find((x) => x.id === pid);
/** Beide Paare stempeln: Zeiten sind UTC (MEZ − 1 h im November). */
async function zweiPaare(r, pid, n0, [s1, e1, s2, e2] = ["06:00:00Z", "10:00:00Z", "15:00:00Z", "19:00:00Z"], tag = TAG, anzahl = 4) {
  const ereignisse = [];
  for (const [i, [art, uhr]] of [["start", s1], ["ende", e1], ["start", s2], ["ende", e2]].slice(0, anzahl).entries()) {
    zeitAuf(`${tag}T${uhr}`);
    ereignisse.push(await stempeln(r, pid, { art, clientEventId: ID(n0 + i) }));
  }
  return ereignisse;
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-wp19-abnahme-gd-"));
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789" });
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  B = await import("../server/lib/bestand.mjs");
  vi.useFakeTimers({ toFake: ["Date"] });
  zeitAuf(`${TAG}T05:00:00Z`);
  await raum(RAUM, betrieb("m1"));
  await raum(RAUM2, betrieb("m2"));
}, 120000);
afterAll(async () => { vi.useRealTimers(); await rm(wurzel, { recursive: true, force: true }); });

describe("GD-1 Ablauf „geteilter Dienst zwei Stempelpaare“", () => {
  it("07–11 und 16–20: vier Stempel, Ist 8 h, Lücke ohne Arbeitszeit, kein offener Stempel", async () => {
    const e = await zweiPaare(RAUM, "a1", 100, ["06:00:00Z", "10:00:00Z", "15:00:00Z", "19:00:00Z"]);
    expect(e.map((x) => x.status), JSON.stringify(e)).toEqual([200, 200, 200, 200]);
    expect(e.map((x) => x.abschnitt || 1)).toEqual([1, 1, 2, 2]);
    expect(e[3].erfassung).toEqual({ start: "07:00", ende: "11:00", bestaetigt: true, grund: "", pruefstand: "automatisch", zweiterAbschnitt: { start: "16:00", ende: "20:00" } });
    const m = await stand();
    expect(istZeitFuer(m, p("a1"), TAG, GET)).toMatchObject({ std: 8, erfasst: true });
    expect(offenePunkte(m, MONAT).offeneStempel).toBe(0);
  });
});

const abschliessen = async (r, rumpf = {}) => anfrage("/api/monatsabschluss", { token: await tokenFuer(r, "el"), rumpf: { aktion: "abschliessen", monat: MONAT, ...rumpf } });
const lesen = async (r, pid) => anfrage("/api/bestand", { methode: "GET", token: await tokenFuer(r, pid) });
const korrektur = async (r, rumpf, pid = "el") => anfrage("/api/stempel-korrektur", { token: await tokenFuer(r, pid), rumpf });

describe("GD-1b Monatsabschluss friert beide Abschnitte ein", () => {
  it("Abschluss nach dem Monat: eingefrorenes Ist des Tages 8 h, Monatssumme 8 h (Konto), Lücke ohne Arbeitszeit", async () => {
    await raum("wp19gdab", betrieb("m1"));
    await zweiPaare("wp19gdab", "a1", 200, ["06:00:00Z", "10:00:00Z", "15:00:00Z", "19:00:00Z"]);
    zeitAuf("2026-12-10T10:00:00Z");
    const r = await abschliessen("wp19gdab");
    expect(r.status, r.roh).toBe(200);
    const m = await stand("wp19gdab");
    expect(m.istEingefroren[`a1|${TAG}`]).toMatchObject({ std: 8 });
    expect(m.istEingefroren[`a1|${MONAT}`]).toMatchObject({ g: 8, ig: 8 });
    /* Einmal eingefroren, ändert ein weiterer Stempel am Tag nichts mehr (Sperre je Abschnitt: GD-8). */
    zeitAuf(`${TAG}T05:00:00Z`);
  });
});

describe("GD-2 ein Stempelpaar über die Lücke (Entscheidung 04.12.2026 Nr. 3)", () => {
  it("07:00–17:00 über die Lücke 11–16: Prüffall GETEILT_PRUEFEN, Stempel unverändert, keine Kürzung, keine Pause, kein zweites Paar", async () => {
    const e = await zweiPaare(RAUM, "a2", 300, ["06:00:00Z", "16:00:00Z", "16:30:00Z", "17:00:00Z"]);
    expect(e.map((x) => x.status)).toEqual([200, 200, 409, 409]);
    expect(e[1].erfassung).toMatchObject({ start: "07:00", ende: "17:00", bestaetigt: false });
    expect(e[1].erfassung.grund).toMatch(/^GETEILT_PRUEFEN: .*Unterbrechung/);
    expect(e[1].erfassung).not.toHaveProperty("pause");
    expect(e[1].erfassung).not.toHaveProperty("zweiterAbschnitt");
    const m = await stand();
    const st = m.einstempeln[`a2|${TAG}`];
    expect(st).toMatchObject({ start: "07:00", ende: "17:00", ereignisStart: ID(300), ereignisEnde: ID(301) });
    expect(st).not.toHaveProperty("abschnitt2");
    expect(zurPruefung(m.erfassung[`a2|${TAG}`])).toBe(true);
    expect(offenePunkte(m, MONAT).zurPruefung).toBeGreaterThanOrEqual(1);
  });
});

describe("GD-3 fehlendes zweites Paar", () => {
  it("nur das erste Paar gestempelt: gezählt wird, was gestempelt wurde (4 h), nicht die Planzeit (8 h)", async () => {
    const e = await zweiPaare(RAUM, "a3", 400, undefined, TAG, 2);
    expect(e.map((x) => x.status)).toEqual([200, 200]);
    const m = await stand();
    expect(m.einstempeln[`a3|${TAG}`]).not.toHaveProperty("abschnitt2");
    expect(istZeitFuer(m, p("a3"), TAG, GET)).toMatchObject({ std: 4, erfasst: true });
  });
  it("die Leitung trägt das fehlende zweite Paar über die Korrektur nach: Ist 8 h, das Original bleibt ohne zweites Paar", async () => {
    const orig = JSON.parse(JSON.stringify((await stand()).einstempeln[`a3|${TAG}`]));
    zeitAuf("2026-11-04T08:00:00Z");
    const k = await korrektur(RAUM, { personId: "a3", datum: TAG, start: "07:00", ende: "11:00", grund: "Zweites Paar vergessen, mit der Person geklärt",
      zweiterAbschnitt: { start: "16:00", ende: "20:00" } });
    expect(k.status, k.roh).toBe(200);
    const m = await stand();
    const { korrekturen, ...rest } = m.einstempeln[`a3|${TAG}`];
    expect(rest).toEqual(orig);
    expect(korrekturen).toHaveLength(1);
    expect(istZeitFuer(m, p("a3"), TAG, GET).std).toBe(8);
  });
});

describe("GD-3b (GD-B2) fehlendes zweites Paar ist am Monatsabschluss ein Prüffall", () => {
  const FEHLT = "wp19gdb2";
  it("nur das erste Paar eines geplanten geteilten Dienstes: der Abschluss meldet es als unvollständigen Stempel (409 ABSCHLUSS_PRUEFFAELLE); vollständige, ungeteilte und nicht geplante Tage zählen nicht", async () => {
    await raum(FEHLT, betrieb("m1", { abweichungen: { [`a1|${TAG}`]: "G", [`a2|${TAG}`]: "F", [`a3|${TAG}`]: "G", [`a4|${TAG}`]: "G" } }));
    await zweiPaare(FEHLT, "a1", 1600);                                 // beide Paare: vollständig
    await zweiPaare(FEHLT, "a2", 1610, ["05:00:00Z", "13:00:00Z"], TAG, 2);   // Früh 06–14, ein Paar: ungeteilter Dienst
    await zweiPaare(FEHLT, "a3", 1620, undefined, TAG, 2);              // geteilt, nur das erste Paar
    await zweiPaare(FEHLT, "a4", 1630, undefined, TAG, 2);              // geteilt, nur das erste Paar
    zeitAuf("2026-12-10T10:00:00Z");
    const r = await abschliessen(FEHLT);
    expect(r.status, r.roh).toBe(409);
    expect(r).toMatchObject({ code: "ABSCHLUSS_PRUEFFAELLE", offen: { offeneStempel: 2 } });
    expect((await stand(FEHLT)).abschluss || {}).not.toHaveProperty(MONAT);   // nichts geschlossen
    /* Das Gestempelte bleibt unverändert: keine Kürzung, keine Planzeit (Entscheidung 04.12.2026 Nr. 3, gleiches Prinzip). */
    expect(istZeitFuer(await stand(FEHLT), p("a3"), TAG, GET)).toMatchObject({ std: 4, erfasst: true });
  });
  it("die Leitung klärt über die Korrektur: zweites Paar nachtragen ODER bewusst „nur ein Paar gewollt“ (zweiterAbschnitt null, gleiche Zeiten) — beides hebt den Prüffall auf; ohne die Angabe bleibt „nichts zu korrigieren“", async () => {
    zeitAuf("2026-11-04T08:00:00Z");
    const k1 = await korrektur(FEHLT, { personId: "a3", datum: TAG, start: "07:00", ende: "11:00", grund: "Zweites Paar vergessen, mit der Person geklärt",
      zweiterAbschnitt: { start: "16:00", ende: "20:00" } });
    expect(k1.status, k1.roh).toBe(200);
    const ohne = await korrektur(FEHLT, { personId: "a4", datum: TAG, start: "07:00", ende: "11:00", grund: "Person war nach dem ersten Abschnitt krank, mit ihr geklärt" });
    expect(ohne.status, ohne.roh).toBe(409);                                                  // ohne die Angabe: nichts zu korrigieren
    zeitAuf("2026-12-10T10:00:00Z");
    expect(await abschliessen(FEHLT)).toMatchObject({ status: 409, code: "ABSCHLUSS_PRUEFFAELLE", offen: { offeneStempel: 1 } });      // nur noch a4
    zeitAuf("2026-11-04T08:00:00Z");
    const k2 = await korrektur(FEHLT, { personId: "a4", datum: TAG, start: "07:00", ende: "11:00", zweiterAbschnitt: null,
      grund: "Person war nach dem ersten Abschnitt krank, mit ihr geklärt: nur ein Paar" });
    expect(k2.status, k2.roh).toBe(200);
    const m = await stand(FEHLT);
    expect(m.einstempeln[`a4|${TAG}`]).not.toHaveProperty("abschnitt2");                       // das Original bleibt ohne zweites Paar
    expect(m.erfassung[`a4|${TAG}`]).toMatchObject({ bestaetigt: true, korrigiert: true });
    expect(m.erfassung[`a4|${TAG}`]).not.toHaveProperty("zweiterAbschnitt");
    expect(istZeitFuer(m, p("a4"), TAG, GET).std).toBe(4);
    zeitAuf("2026-12-10T10:00:00Z");
    const r = await abschliessen(FEHLT);
    expect(r.status, r.roh).toBe(200);                                                        // ohne „trotzdem“
    expect(r.ereignis).not.toHaveProperty("offen");
  });
  it("„trotzdem abschließen“ geht ausdrücklich und wird im Verlauf vermerkt", async () => {
    await raum("wp19gdb2d", betrieb("m1", { abweichungen: { [`a3|${TAG}`]: "G" } }));
    zeitAuf(`${TAG}T05:00:00Z`);
    await zweiPaare("wp19gdb2d", "a3", 1720, undefined, TAG, 2);
    zeitAuf("2026-12-10T10:00:00Z");
    expect((await abschliessen("wp19gdb2d")).status).toBe(409);
    const t = await abschliessen("wp19gdb2d", { trotzPrueffaellen: true });
    expect(t.status, t.roh).toBe(200);
    expect((await stand("wp19gdb2d")).monatsabschluss[MONAT].verlauf[0].offen).toMatchObject({ offeneStempel: 1 });
  });
  it("ohne wirkendes Modul ist es kein Prüffall (Verhalten wie bisher)", async () => {
    await raum("wp19gdb2c", betrieb("m1", { abweichungen: { [`a3|${TAG}`]: "G" }, einstellungen: { ruhezeit: 11, maxFolge: 6 } }));
    zeitAuf(`${TAG}T05:00:00Z`);
    await zweiPaare("wp19gdb2c", "a3", 1710, undefined, TAG, 2);
    zeitAuf("2026-12-10T10:00:00Z");
    expect((await abschliessen("wp19gdb2c")).status).toBe(200);
  });
});

describe("GD-4 Korrektur nur des zweiten Paars", () => {
  it("die Leitung berichtigt den zweiten Abschnitt (16:00–19:30); die gestempelten Originale beider Paare bleiben, das Ereignis nennt vorher und nachher", async () => {
    await zweiPaare(RAUM, "a4", 500);
    const vorher = await stand();
    const orig = JSON.parse(JSON.stringify(vorher.einstempeln[`a4|${TAG}`]));
    zeitAuf("2026-11-04T08:00:00Z");
    const k = await korrektur(RAUM, { personId: "a4", datum: TAG, start: "07:00", ende: "11:00", grund: "Zweiter Abschnitt endete 19:30, mit der Person geklärt",
      zweiterAbschnitt: { start: "16:00", ende: "19:30" } });
    expect(k.status, k.roh).toBe(200);
    const m = await stand();
    const st = m.einstempeln[`a4|${TAG}`];
    const { korrekturen, ...rest } = st;
    expect(rest).toEqual(orig);                                   // beide Originalpaare unverändert
    expect(korrekturen).toHaveLength(1);
    expect(korrekturen[0]).toMatchObject({ vorher: { start: "07:00", ende: "11:00", zweiterAbschnitt: { start: "16:00", ende: "20:00" } },
      nachher: { start: "07:00", ende: "11:00", zweiterAbschnitt: { start: "16:00", ende: "19:30" } }, wer: { rolle: "leitung" } });
    expect(m.erfassung[`a4|${TAG}`]).toMatchObject({ start: "07:00", ende: "11:00", bestaetigt: true, korrigiert: true, zweiterAbschnitt: { start: "16:00", ende: "19:30" } });
    expect(istZeitFuer(m, p("a4"), TAG, GET).std).toBe(7.5);
  });
  it("Selbstkorrektur bleibt gesperrt (auch für den zweiten Abschnitt); Planung darf, Schichtverantwortung, Betriebsrat und Beschäftigte nicht", async () => {
    const selbst = await anfrage("/api/stempel-korrektur", { token: await tokenFuer(RAUM, "ep"), rumpf: { personId: "ep", datum: TAG, start: "07:00", ende: "11:00",
      grund: "Eigene Zeit korrigieren", zweiterAbschnitt: { start: "16:00", ende: "19:00" } } });
    expect([403, 404]).toContain(selbst.status);
    const durchPlanung = await korrektur(RAUM, { personId: "a4", datum: TAG, start: "07:00", ende: "11:00", grund: "Planung berichtigt den Abschnitt",
      zweiterAbschnitt: { start: "16:00", ende: "19:15" } }, "ep");
    expect(durchPlanung.status, durchPlanung.roh).toBe(200);        // Planung darf (staff.edit), Modul wirkt, Plan geteilt
    for (const pid of ["es1", "eb", "a2"]) expect((await korrektur(RAUM, { personId: "a4", datum: TAG, start: "07:00", ende: "11:00", grund: "Fremde Rolle versucht es",
      zweiterAbschnitt: { start: "16:00", ende: "19:00" } }, pid)).status, pid).toBe(403);
  });
});

describe("GD-5 Nachtzuordnung des zweiten Abschnitts", () => {
  const SPAET = { id: "S", name: "Spät geteilt", start: "07:00", ende: "11:00", zweiterAbschnitt: { start: "19:30", ende: "23:30" } };
  it("Rechenkern: 19:30–23:30 hat 30 Minuten Nacht (23–6 Uhr), ohne zweiten Abschnitt keine", () => {
    expect(nachtMinuten(SPAET)).toBe(30);
    expect(nachtAnteil(SPAET)).toBe(0.5);
    expect(nachtMinuten({ start: "07:00", ende: "11:00" })).toBe(0);
  });
  it("gestempelt über /api/stempeln und eingefroren: Nacht 0,5 h im Monat, Arbeitszeit 8 h", async () => {
    await raum("wp19gdnacht", betrieb("m1", { dienstarten: [SPAET, FRUEH], abweichungen: { [`a1|${TAG}`]: "S" } }));
    const e = await zweiPaare("wp19gdnacht", "a1", 600, ["06:00:00Z", "10:00:00Z", "18:30:00Z", "22:30:00Z"]);
    expect(e.map((x) => x.status), JSON.stringify(e.map((x) => x.roh))).toEqual([200, 200, 200, 200]);
    expect(e[3].erfassung).toMatchObject({ bestaetigt: true, zweiterAbschnitt: { start: "19:30", ende: "23:30" } });
    zeitAuf("2026-12-10T10:00:00Z");
    expect((await abschliessen("wp19gdnacht")).status).toBe(200);
    const m = await stand("wp19gdnacht");
    expect(m.istEingefroren[`a1|${TAG}`]).toMatchObject({ std: 8 });
    expect(m.istEingefroren[`a1|${MONAT}`].z[0], JSON.stringify(m.istEingefroren[`a1|${MONAT}`])).toBe(0.5);
  });
});

describe("GD-6 Verbindungsabbruch: offline „Gehen“ im zweiten Abschnitt", () => {
  it("Wiederholung und zwei gleichzeitige Sendungen derselben Kennung: genau ein Ereignis, Abschnitt 2, als offline gekennzeichnet", async () => {
    await zweiPaare(RAUM, "a5", 700, undefined, TAG, 3);
    zeitAuf(`${TAG}T19:05:00Z`);                                  // das Netz kommt zurück, das Gerät hat um 19:00 erfasst
    const offline = { art: "ende", clientEventId: ID(703), offline: true, erfasstAm: `${TAG}T19:00:00Z`, gesendetAm: `${TAG}T19:05:00Z` };
    const erste = await stempeln(RAUM, "a5", offline);
    expect(erste).toMatchObject({ status: 200, abschnitt: 2, zeit: "20:00" });
    const [w1, w2] = await Promise.all([stempeln(RAUM, "a5", offline), stempeln(RAUM, "a5", offline)]);
    expect([w1.status, w2.status]).toEqual([200, 200]);
    expect([w1.wiederholt, w2.wiederholt]).toEqual([true, true]);
    const m = await stand();
    const st = m.einstempeln[`a5|${TAG}`];
    expect(st.abschnitt2).toMatchObject({ start: "16:00", ende: "20:00", ereignisStart: ID(702), ereignisEnde: ID(703) });
    expect(JSON.stringify(m.einstempeln[`a5|${TAG}`]).split(ID(703)).length - 1, "die Kennung kommt genau einmal vor").toBe(1);
    expect(st.abschnitt2.offlineEnde, "Offline-Angaben am zweiten Paar festgehalten").toMatchObject({ offline: true });
    expect(st.offlineEnde, "nicht am ersten Paar").toBeUndefined();
    expect(st.abschnitt2.markierungen).toContain("OFFLINE_ERFASST");
    expect(st.markierungen || []).not.toContain("OFFLINE_ERFASST");   // das erste Paar war online
    expect(Object.keys(m.einstempeln).filter((k) => k.startsWith("a5|"))).toEqual([`a5|${TAG}`]);
    expect(istZeitFuer(m, p("a5"), TAG, GET).std).toBe(8);
  });
  it("dieselbe Kennung für eine andere Art (Beginn statt Ende) ist ein Widerspruch: 422, nichts geändert", async () => {
    const vorher = await stand();
    const r = await stempeln(RAUM, "a5", { art: "start", clientEventId: ID(703) });
    expect(r).toMatchObject({ status: 422, code: "STEMPEL_EREIGNIS_WIDERSPRUCH" });
    expect((await stand()).einstempeln[`a5|${TAG}`]).toEqual(vorher.einstempeln[`a5|${TAG}`]);
  });
});

describe("GD-7 parallele Änderungen: Stempel und Leitungskorrektur gleichzeitig", () => {
  it("zweites Ende der Person und Korrektur der Leitung am selben Tag: beides gespeichert, nichts überschrieben", async () => {
    await zweiPaare(RAUM, "a6", 800, undefined, TAG, 3);
    zeitAuf(`${TAG}T19:00:00Z`);
    const tL = await tokenFuer(RAUM, "el"), tA = await tokenFuer(RAUM, "a6");
    const [s, k] = await Promise.all([
      anfrage("/api/stempeln", { token: tA, rumpf: { art: "ende", clientEventId: ID(803) } }),
      anfrage("/api/stempel-korrektur", { token: tL, rumpf: { personId: "a6", datum: TAG, start: "07:00", ende: "11:00", grund: "Zweiter Abschnitt bis 19:30, geklärt",
        zweiterAbschnitt: { start: "16:00", ende: "19:30" } } }),
    ]);
    expect([s.status, k.status], `${s.roh} | ${k.roh}`).toEqual([200, 200]);
    const m = await stand();
    const st = m.einstempeln[`a6|${TAG}`];
    expect(st.abschnitt2).toMatchObject({ start: "16:00", ende: "20:00", ereignisEnde: ID(803) });     // Stempel nicht verloren
    expect(st.korrekturen).toHaveLength(1);                                                            // Korrektur nicht verloren
    expect(m.erfassung[`a6|${TAG}`]).toMatchObject({ bestaetigt: true, korrigiert: true, zweiterAbschnitt: { start: "16:00", ende: "19:30" } });
  });
});

describe("GD-8 Monat abgeschlossen: Stempel je Abschnitt abgewiesen", () => {
  const LETZTER = "2026-11-30";
  it("Abschluss am Monatsersten nach laufendem Dienst: das Ende des ersten Paars wie das des zweiten gibt 409 MONAT_ABGESCHLOSSEN, nichts gespeichert, Leitung sieht beide", async () => {
    const abw = { [`a1|${LETZTER}`]: "G", [`a2|${LETZTER}`]: "G" };
    await raum("wp19gdmonat", betrieb("m1", { abweichungen: abw }));
    /* a1: erstes Paar fertig, zweites Paar offen (Beginn 22:00); a2: erstes Paar offen. */
    for (const [pid, n, folge] of [["a1", 900, [["start", "06:00:00Z"], ["ende", "10:00:00Z"], ["start", "21:00:00Z"]]], ["a2", 910, [["start", "06:30:00Z"]]]]) {
      for (const [i, [art, uhr]] of folge.entries()) {
        zeitAuf(`${LETZTER}T${uhr}`);
        expect((await stempeln("wp19gdmonat", pid, { art, clientEventId: ID(n + i) })).status, `${pid} ${art}`).toBe(200);
      }
    }
    zeitAuf("2026-11-30T23:30:00Z");                              // 00:30 Uhr am 01.12. (Berlin)
    const zu = await abschliessen("wp19gdmonat");
    expect(zu.status, "offene Stempel sperren den Abschluss ohne ausdrückliche Bestätigung").toBe(409);
    expect(zu.code).toBe("ABSCHLUSS_PRUEFFAELLE");
    expect((await abschliessen("wp19gdmonat", { trotzPrueffaellen: true })).status).toBe(200);
    const vorher = (await stand("wp19gdmonat")).einstempeln;
    zeitAuf("2026-12-01T00:30:00Z");
    const r2 = await stempeln("wp19gdmonat", "a1", { art: "ende", clientEventId: ID(903) });
    const r1 = await stempeln("wp19gdmonat", "a2", { art: "ende", clientEventId: ID(911) });
    expect([r1.status, r2.status]).toEqual([409, 409]);
    expect([r1.code, r2.code]).toEqual(["MONAT_ABGESCHLOSSEN", "MONAT_ABGESCHLOSSEN"]);
    const m = await stand("wp19gdmonat");
    expect(m.einstempeln).toEqual(vorher);                         // die Ist-Daten des abgeschlossenen Monats bleiben unverändert
    const abgewiesen = m.monatsabschluss[MONAT].abgewiesen || [];
    expect(abgewiesen.map((x) => `${x.personId}|${x.datum}|${x.art}`).sort()).toEqual([`a1|${LETZTER}|ende`, `a2|${LETZTER}|ende`]);
    /* GD-B3: Der Vermerk nennt den Abschnitt: a1 stempelte im zweiten Paar, a2 im ersten (ohne Feld). */
    expect(abgewiesen.find((x) => x.personId === "a1")).toMatchObject({ abschnitt: 2 });
    expect(abgewiesen.find((x) => x.personId === "a2").abschnitt).toBeUndefined();
    expect(abschlussSperre(m, LETZTER)).toMatchObject({ code: "MONAT_ABGESCHLOSSEN", monat: MONAT });
  });
});

describe("GD-9 Rollen und Auskunft", () => {
  const FREMD = [ID(100), ID(101), ID(102), ID(103)];             // die vier Ereigniskennungen von a1 (GD-1)
  it("Schichtverantwortung, Betriebsrat und andere Beschäftigte sehen die Stempel (beide Paare) einer anderen Person nicht", async () => {
    for (const pid of ["es1", "eb", "a2"]) {
      const g = await lesen(RAUM, pid);
      expect(g.status, pid).toBe(200);
      const m = g.bestand.mandanten[0];
      expect(Object.keys(m.einstempeln || {}).filter((k) => k.startsWith("a1|")), `${pid}: Stempel von a1`).toEqual([]);
      for (const id of FREMD) expect(g.roh.includes(id), `${pid}: Kennung ${id}`).toBe(false);
    }
  });
  it("die Person sieht beide Paare; die Selbstauskunft nennt beide Paare (Art. 15 DSGVO)", async () => {
    const g = await lesen(RAUM, "a1");
    expect(g.bestand.mandanten[0].einstempeln[`a1|${TAG}`]).toMatchObject({ start: "07:00", abschnitt2: { start: "16:00", ende: "20:00" } });
    const a = await anfrage("/api/auskunft", { methode: "GET", token: await tokenFuer(RAUM, "a1") });
    expect(a.status, a.roh.slice(0, 300)).toBe(200);
    const st = (a.stempel || []).find((x) => x && x.datum === TAG) || (a.stempel || [])[0];
    expect(JSON.stringify(a.stempel)).toContain(ID(103));
    expect(JSON.stringify(a.stempel)).toMatch(/"abschnitt2"/);
    expect(st).toBeTruthy();
  });
  it("Auskunft über eine andere Person nur für die Leitung, nicht für Schichtverantwortung, Betriebsrat, Beschäftigte", async () => {
    expect((await anfrage("/api/auskunft?person=a1", { methode: "GET", token: await tokenFuer(RAUM, "el") })).status).toBe(200);
    for (const pid of ["es1", "eb", "a2"]) expect((await anfrage("/api/auskunft?person=a1", { methode: "GET", token: await tokenFuer(RAUM, pid) })).status, pid).toBe(403);
  });
});

describe("GD-10 Identität und Mandantentrennung", () => {
  it("ein Stempel gilt nur der angemeldeten Person: eine fremde personId im Rumpf bleibt ohne Wirkung", async () => {
    await raum("wp19gdid", betrieb("m1"));
    zeitAuf(`${TAG}T06:00:00Z`);
    const r = await stempeln("wp19gdid", "a1", { art: "start", clientEventId: ID(1000), personId: "a2", person: "a2" });
    expect(r.status).toBe(200);
    const m = await stand("wp19gdid");
    expect(Object.keys(m.einstempeln)).toEqual([`a1|${TAG}`]);
  });
  it("der Stempel im anderen Betrieb ändert den ersten Raum nicht; eine Sitzung des falschen Betriebs stempelt und korrigiert dort nichts", async () => {
    const vorherRaum1 = await stand("wp19gdid");
    zeitAuf(`${TAG}T06:10:00Z`);
    const r2 = await stempeln(RAUM2, "a1", { art: "start", clientEventId: ID(1001) }, "m2");
    expect(r2.status).toBe(200);
    expect((await stand("wp19gdid")).einstempeln).toEqual(vorherRaum1.einstempeln);
    expect(Object.keys((await stand(RAUM2)).einstempeln)).toContain(`a1|${TAG}`);
    /* Eine Sitzung des Betriebs 2 erreicht den Bestand des Betriebs 1 nicht (Raum und Betrieb stecken in der Sitzung). */
    const fremd = await anfrage("/api/stempel-korrektur", { token: await tokenFuer(RAUM2, "el", "m2"), rumpf: { personId: "a2", datum: TAG, start: "07:00", ende: "11:00",
      grund: "Fremder Betrieb versucht es" } });
    expect(fremd.status).toBe(404);                                // a2 hat in Raum 2 an diesem Tag keinen Stempel
    const vorherRaum2 = await stand(RAUM2);
    for (const r of [await stempeln(RAUM2, "a2", { art: "start", clientEventId: ID(1002) }, "m1"),
      await anfrage("/api/stempel-korrektur", { token: await tokenFuer(RAUM2, "el", "m1"), rumpf: { personId: "a1", datum: TAG, start: "07:00", ende: "11:00", grund: "Falscher Betrieb versucht es" } })])
      expect([401, 403, 404], r.roh).toContain(r.status);
    expect((await stand(RAUM2)).einstempeln).toEqual(vorherRaum2.einstempeln);
    expect((await stand("wp19gdid")).einstempeln).toEqual(vorherRaum1.einstempeln);
  });
});

describe("GD-12 Bestandsstempel bleiben unverändert", () => {
  it("ein Stempelpaar von vor dem Modul (ohne abschnitt2) wird durch das zweite Paar nur ergänzt, nie umgeschrieben; fremde Stempel berühren es nicht", async () => {
    const alt = { start: "07:00", ende: "11:00", startAm: `${TAG}T06:00:00.000Z`, endeAm: `${TAG}T10:00:00.000Z`, ereignisStart: ID(1100), ereignisEnde: ID(1101), markierungen: [] };
    const ist = { start: "07:00", ende: "11:00", bestaetigt: true, grund: "" };
    const anderer = { start: "06:00", ende: "14:00", startAm: "2026-10-20T05:00:00.000Z", endeAm: "2026-10-20T13:00:00.000Z" };
    await raum("wp19gdalt", betrieb("m1", { einstempeln: { [`a7|${TAG}`]: alt, "a2|2026-10-20": anderer }, erfassung: { [`a7|${TAG}`]: ist } }));
    const vorher = JSON.parse(JSON.stringify(await stand("wp19gdalt")));
    zeitAuf(`${TAG}T15:00:00Z`);
    const s = await stempeln("wp19gdalt", "a7", { art: "start", clientEventId: ID(1102) });
    expect(s).toMatchObject({ status: 200, abschnitt: 2 });
    zeitAuf(`${TAG}T19:00:00Z`);
    expect((await stempeln("wp19gdalt", "a7", { art: "ende", clientEventId: ID(1103) })).status).toBe(200);
    const m = await stand("wp19gdalt");
    const { abschnitt2, ...erstesPaar } = m.einstempeln[`a7|${TAG}`];
    expect(erstesPaar).toEqual(vorher.einstempeln[`a7|${TAG}`]);
    expect(abschnitt2).toMatchObject({ start: "16:00", ende: "20:00" });
    expect(m.einstempeln["a2|2026-10-20"]).toEqual(anderer);
    expect(istZeitFuer(m, p("a7"), TAG, GET).std).toBe(8);
  });
});

describe("GD-13 Pause beim zweiten Ausstempeln (GD-B1: letzte Angabe ersetzt)", () => {
  const LANG = { id: "L", name: "Lang geteilt", start: "06:00", ende: "09:00", zweiterAbschnitt: { start: "10:00", ende: "18:00" } };
  const KURZ = { id: "K", name: "Kurz geteilt", start: "06:00", ende: "06:20", zweiterAbschnitt: { start: "10:00", ende: "10:30" } };
  const LANGE_PERSONEN = ["a1", "a2", "a3", "a4", "a5", "a6"];
  const lang = (name) => raum(name, betrieb("m1", { dienstarten: [LANG, FRUEH], abweichungen: Object.fromEntries(LANGE_PERSONEN.map((x) => [`${x}|${TAG}`, "L"])) }));
  /** Beide Paare (UTC; MEZ = +1 h): 06–09 und 10–18 Uhr; je Ende eine eigene Pause-Angabe (oder keine). */
  async function paare(r, pid, n0, pause1, pause2, wiederholen = false) {
    const mit = (art, id, pause) => ({ art, clientEventId: ID(id), ...(pause === undefined ? {} : { pause }) });
    const ablauf = [["05:00:00Z", mit("start", n0)], ["08:00:00Z", mit("ende", n0 + 1, pause1)], ["09:00:00Z", mit("start", n0 + 2)], ["17:00:00Z", mit("ende", n0 + 3, pause2)]];
    const erg = [];
    for (const [uhr, rumpf] of ablauf) { zeitAuf(`${TAG}T${uhr}`); erg.push(await stempeln(r, pid, rumpf)); }
    if (wiederholen) erg.push(await stempeln(r, pid, ablauf[3][1]));
    return erg;
  }
  it("Pause am zweiten „Gehen“ wird gespeichert (am Stempel des zweiten Paars und an der Ist-Zeit) und ersetzt die des ersten Paars, sie addiert sich nicht: Ist 10,5 h", async () => {
    await lang("wp19gdpause");
    const e = await paare("wp19gdpause", "a1", 1200, 15, 30);
    expect(e.map((x) => x.status), JSON.stringify(e.map((x) => x.roh))).toEqual([200, 200, 200, 200]);
    expect(e[1].erfassung).toMatchObject({ pause: 15 });
    expect(e[3]).toMatchObject({ abschnitt: 2, zeit: "18:00" });
    expect(e[3].erfassung).toMatchObject({ bestaetigt: true, pause: 30, zweiterAbschnitt: { start: "10:00", ende: "18:00" } });
    const m = await stand("wp19gdpause");
    expect(m.einstempeln[`a1|${TAG}`].abschnitt2).toMatchObject({ ende: "18:00", ereignisEnde: ID(1203), pause: 30 });
    expect(m.einstempeln[`a1|${TAG}`].abschnitt2.markierungen || []).not.toContain("PAUSE_UNGUELTIG");
    expect(m.einstempeln[`a1|${TAG}`]).toMatchObject({ pause: 15, ende: "09:00" });     // das Original des ersten Paars bleibt
    expect(m.erfassung[`a1|${TAG}`].pause).toBe(30);
    expect(istZeitFuer(m, p("a1"), TAG, LANG).std).toBe(10.5);
  });
  it("ohne Angabe am zweiten „Gehen“ bleibt die Pause des ersten Paars; ohne jede Angabe gilt die der Dienstart (wie bisher)", async () => {
    await lang("wp19gdpause2");
    const e = await paare("wp19gdpause2", "a2", 1210, 15, undefined);
    expect(e[3].erfassung).toMatchObject({ bestaetigt: true, pause: 15 });
    const m = await stand("wp19gdpause2");
    expect(m.einstempeln[`a2|${TAG}`].abschnitt2).not.toHaveProperty("pause");
    expect(istZeitFuer(m, p("a2"), TAG, LANG).std).toBe(10.75);
    const e3 = await paare("wp19gdpause2", "a3", 1220, undefined, undefined);
    expect(e3[3].erfassung).not.toHaveProperty("pause");
    expect(istZeitFuer(await stand("wp19gdpause2"), p("a3"), TAG, LANG).std).toBe(11);
  });
  it("ungültige Angabe (keine ganze Zahl 0–180, nicht kürzer als die Anwesenheit): Stempel gespeichert, PAUSE_UNGUELTIG, keine Pause übernommen, Ist-Zeit unverändert", async () => {
    await lang("wp19gdpause3");
    for (const [i, falsch] of ["abc", 999, -5, 7.5].entries()) {
      const pid = LANGE_PERSONEN[i];
      const e = await paare("wp19gdpause3", pid, 1300 + i * 10, 15, falsch);
      expect(e[3].status, JSON.stringify(e[3])).toBe(200);
      const m = await stand("wp19gdpause3");
      expect(m.einstempeln[`${pid}|${TAG}`].abschnitt2, String(falsch)).toMatchObject({ ende: "18:00", markierungen: expect.arrayContaining(["PAUSE_UNGUELTIG"]) });
      expect(m.einstempeln[`${pid}|${TAG}`].abschnitt2).not.toHaveProperty("pause");
      expect(m.erfassung[`${pid}|${TAG}`].pause, String(falsch)).toBe(15);
    }
  });
  it("Pause über 180 min (PAUSE_MAX): PAUSE_UNGUELTIG, nichts verloren", async () => {
    await lang("wp19gdpause4");
    const e = await paare("wp19gdpause4", "a5", 1400, undefined, 660);
    expect(e[3].status).toBe(200);
    const m = await stand("wp19gdpause4");
    expect(m.einstempeln[`a5|${TAG}`].abschnitt2.markierungen).toContain("PAUSE_UNGUELTIG");
    expect(m.erfassung[`a5|${TAG}`]).not.toHaveProperty("pause");
  });
  it("Längenprüfung gegen die Anwesenheit beider Paare (20 + 30 min): 49 gültig (länger als das zweite Paar allein), 50 = Anwesenheit ungültig", async () => {
    await raum("wp19gdpause6", betrieb("m1", { dienstarten: [KURZ, FRUEH], abweichungen: Object.fromEntries(["a1", "a2"].map((x) => [`${x}|${TAG}`, "K"])) }));
    for (const [pid, n0, pause] of [["a1", 1600, 49], ["a2", 1610, 50]]) {
      for (const [uhr, art, id] of [["05:00:00Z", "start", n0], ["05:20:00Z", "ende", n0 + 1], ["09:00:00Z", "start", n0 + 2], ["09:30:00Z", "ende", n0 + 3]]) {
        zeitAuf(`${TAG}T${uhr}`);
        const e = await stempeln("wp19gdpause6", pid, { art, clientEventId: ID(id), ...(art === "ende" && id === n0 + 3 ? { pause } : {}) });
        expect(e.status, e.roh).toBe(200);
      }
    }
    const m = await stand("wp19gdpause6");
    expect(m.einstempeln[`a1|${TAG}`].abschnitt2).toMatchObject({ pause: 49 });
    expect(m.einstempeln[`a1|${TAG}`].abschnitt2.markierungen || []).not.toContain("PAUSE_UNGUELTIG");
    expect(m.erfassung[`a1|${TAG}`].pause).toBe(49);
    expect(m.einstempeln[`a2|${TAG}`].abschnitt2.markierungen).toContain("PAUSE_UNGUELTIG");
    expect(m.einstempeln[`a2|${TAG}`].abschnitt2).not.toHaveProperty("pause");
    expect(m.erfassung[`a2|${TAG}`]).not.toHaveProperty("pause");
    /* Folgewege rechnen mit beiden Paaren (A1): die angenommene Tagespause 49 min ist kein Prüffall der Ist-Rechnung, und die Korrektur
       des zweiten Abschnitts ohne neue Pausenangabe behält sie (vorher 422: Pause länger als das erste Paar allein). */
    const ist = istZeitFuer(m, p("a1"), TAG, KURZ);
    expect(ist).toMatchObject({ erfasst: true });
    expect(ist).not.toHaveProperty("zurPruefung");
    expect(pauseAnwesenheitFaelle(m, MONAT)).toBeNull();
    zeitAuf("2026-11-04T08:00:00Z");
    const k = await korrektur("wp19gdpause6", { personId: "a1", datum: TAG, start: "06:00", ende: "06:20", grund: "Zweiter Abschnitt endete 10:40, mit der Person geklärt",
      zweiterAbschnitt: { start: "10:00", ende: "10:40" } });
    expect(k.status, k.roh).toBe(200);
    expect((await stand("wp19gdpause6")).erfassung[`a1|${TAG}`]).toMatchObject({ pause: 49, korrigiert: true, zweiterAbschnitt: { start: "10:00", ende: "10:40" } });
    /* … und eine Korrektur, die den zweiten Abschnitt so kürzt, dass die Pause die Anwesenheit erreicht, bleibt abgewiesen. */
    const zuKurz = await korrektur("wp19gdpause6", { personId: "a1", datum: TAG, start: "06:00", ende: "06:20", grund: "Zweiter Abschnitt nur 20 Minuten, mit der Person geklärt",
      zweiterAbschnitt: { start: "10:00", ende: "10:20" } });
    expect(zuKurz.status, zuKurz.roh).toBe(422);
  });
  it("zu kurze Pause am zweiten „Gehen“ (Lücke unter 15 min zählt nicht als Pause): gespeichert, PAUSE_ZU_KURZ am zweiten Paar; ausreichende Pause ohne Kennzeichen", async () => {
    const EIL = { id: "E", name: "Eng geteilt", start: "06:00", ende: "09:00", zweiterAbschnitt: { start: "09:10", ende: "18:00" } };
    await raum("wp19gdpause7", betrieb("m1", { dienstarten: [EIL, FRUEH], abweichungen: Object.fromEntries(["a1", "a2"].map((x) => [`${x}|${TAG}`, "E"])) }));
    for (const [pid, n0, pause] of [["a1", 1800, 5], ["a2", 1810, 60]]) {
      for (const [uhr, art, id] of [["05:00:00Z", "start", n0], ["08:00:00Z", "ende", n0 + 1], ["08:10:00Z", "start", n0 + 2], ["17:00:00Z", "ende", n0 + 3]]) {
        zeitAuf(`${TAG}T${uhr}`);
        const e = await stempeln("wp19gdpause7", pid, { art, clientEventId: ID(id), ...(art === "ende" && id === n0 + 3 ? { pause } : {}) });
        expect(e.status, e.roh).toBe(200);
      }
    }
    const m = await stand("wp19gdpause7");
    expect(m.einstempeln[`a1|${TAG}`].abschnitt2).toMatchObject({ pause: 5, markierungen: expect.arrayContaining(["PAUSE_ZU_KURZ"]) });
    expect(m.erfassung[`a1|${TAG}`]).toMatchObject({ pause: 5, bestaetigt: true });          // Hinweis, keine Sperre (wie beim ersten Paar)
    expect(m.einstempeln[`a2|${TAG}`].abschnitt2).toMatchObject({ pause: 60 });
    expect(m.einstempeln[`a2|${TAG}`].abschnitt2.markierungen || []).not.toContain("PAUSE_ZU_KURZ");
  });
  it("Wiederholung derselben Kennung: ein Ereignis, die Pause bleibt 30 (nicht verdoppelt), Antwort „wiederholt“", async () => {
    await lang("wp19gdpause5");
    const e = await paare("wp19gdpause5", "a4", 1500, 15, 30, true);
    expect(e[4]).toMatchObject({ status: 200, wiederholt: true });
    const m = await stand("wp19gdpause5");
    expect(m.erfassung[`a4|${TAG}`].pause).toBe(30);
    expect(m.einstempeln[`a4|${TAG}`].abschnitt2.pause).toBe(30);
    expect(istZeitFuer(m, p("a4"), TAG, LANG).std).toBe(10.5);
  });
});

describe("GD-11 Schreibweg: zweiter Abschnitt der Dienstart", () => {
  const speichern = async (r, pid, fn) => {
    const g = await lesen(r, pid);
    const b = JSON.parse(JSON.stringify(g.bestand)); fn(b.mandanten[0]);
    return anfrage("/api/bestand", { methode: "PUT", token: await tokenFuer(r, pid), rumpf: { bestand: b, etag: g.etag } });
  };
  const zweiter = (z) => (m) => { m.dienstarten = m.dienstarten.map((d) => (d.id === "F" ? { ...d, zweiterAbschnitt: z } : d)); };
  const dienstart = async (r = RAUM) => (await stand(r)).dienstarten.find((d) => d.id === "F");
  it("Leitung und Planung speichern einen gültigen zweiten Abschnitt (200), Leitung entfernt ihn wieder", async () => {
    for (const pid of ["el", "ep"]) {
      const w = await speichern(RAUM, pid, zweiter({ start: "17:00", ende: "20:00" }));
      expect(w.status, `${pid}: ${w.roh}`).toBe(200);
      expect((await dienstart()).zweiterAbschnitt).toEqual({ start: "17:00", ende: "20:00" });
    }
    expect((await speichern(RAUM, "el", zweiter(null))).status).toBe(200);
  });
  it("ungültig (Überschneidung, fehlende Lücke, falsche Uhrzeit, über 24 Stunden Spanne): 403 mit Grund, nichts gespeichert", async () => {
    for (const z of [{ start: "13:00", ende: "16:00" }, { start: "14:00", ende: "17:00" }, { start: "25:00", ende: "26:00" }, { start: "05:30", ende: "06:30" }]) {
      const w = await speichern(RAUM, "el", zweiter(z));
      expect(w.status, JSON.stringify(z)).toBe(403);
      expect(await dienstart(), JSON.stringify(z)).not.toHaveProperty("zweiterAbschnitt", z);
    }
  });
  it("Schichtverantwortung und Betriebsrat: 403; Beschäftigte: wirkungslos; nichts gespeichert", async () => {
    for (const pid of ["es1", "eb"]) expect((await speichern(RAUM, pid, zweiter({ start: "17:00", ende: "20:00" }))).status, pid).toBe(403);
    /* Beschäftigte: der Schreibweg nimmt die Änderung entgegen und verwirft sie wirkungslos (RECHTEMATRIX „wirkungslos“). */
    expect([200, 403]).toContain((await speichern(RAUM, "a1", zweiter({ start: "17:00", ende: "20:00" }))).status);
    expect(await dienstart()).not.toHaveProperty("zweiterAbschnitt", { start: "17:00", ende: "20:00" });
  });
  it("Modul aus oder Paket nicht gebucht: auch die Leitung speichert keinen zweiten Abschnitt", async () => {
    await raum("wp19gdaus", betrieb("m1", { einstellungen: { ruhezeit: 11, maxFolge: 6, branchenmodule: { geteilterdienst: { an: false } } } }));
    expect((await speichern("wp19gdaus", "el", zweiter({ start: "17:00", ende: "20:00" }))).status).toBe(403);
    await raum("wp19gdpaket", betrieb("m1", { pakete: [] }));
    expect((await speichern("wp19gdpaket", "el", zweiter({ start: "17:00", ende: "20:00" }))).status).toBe(403);
    expect((await dienstart("wp19gdaus")).zweiterAbschnitt).toBeUndefined();
  });
});

describe("E2E-Spec der Abnahme Geteilter Dienst: Seed, Räume, axe-Flächen", () => {
  const lies = async (datei) => (await import("node:fs")).readFileSync(path.join(path.resolve(import.meta.dirname, ".."), datei), "utf8");
  const flaechen = async (datei, konst) => {
    const q = await lies(datei);
    const block = new RegExp(`${konst} = Object\\.freeze\\(\\[([\\s\\S]*?)\\]\\)`).exec(q);
    expect(block, datei).not.toBeNull();
    const n = [...block[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    for (const x of n) expect(q, x).toContain(`"${x}")`);
    return n;
  };
  const seedMandant = async () => {
    const S = await import("../e2e/module-seed.mjs");
    const { baueLeerenBetrieb } = await import("../server/lib/leerbetrieb.mjs");
    const { erfassungZweiterAbschnitt } = await import("../server/lib/modul-stempelabschnitt.mjs");
    const G = await import("../server/lib/gestalt.mjs");
    const g = G.personenAngleichen(S.moduleBestand(baueLeerenBetrieb));
    S.geteiltAbnahmeErgaenzen(g.mandanten[0], erfassungZweiterAbschnitt);
    return { S, g };
  };
  it("Flächen eindeutig, im Namensmuster, ohne Überschneidung mit den anderen Modul-Specs, keine Ausnahme in axe-ausnahmen.json", async () => {
    const a = await flaechen("e2e/wp19-abnahme-geteilter-dienst.spec.mjs", "ABNAHME_GETEILT_FLAECHEN");
    const alt = [...await flaechen("e2e/branchenmodule-ablauf.spec.mjs", "MODULE_FLAECHEN"), ...await flaechen("e2e/branchenmodule-rest.spec.mjs", "MODULE_REST_FLAECHEN"),
      ...await flaechen("e2e/wp19-abnahme-anlagen-konti.spec.mjs", "ABNAHME_FLAECHEN"), ...await flaechen("e2e/wp19-abnahme-pflege.spec.mjs", "ABNAHME_PFLEGE_FLAECHEN")];
    expect(a.length).toBe(4);
    expect(new Set([...a, ...alt]).size).toBe(a.length + alt.length);
    for (const x of a) expect(x).toMatch(/^module-abnahme-geteilt-[a-z0-9-]+$/);
    const ausnahmen = JSON.parse(await lies("e2e/axe-ausnahmen.json")).ausnahmen;
    for (const x of ausnahmen) expect(a).not.toContain(x.flaeche);
  });
  it("eigene Räume „abnahme-geteilt“ je Projekt, getrennt von allen anderen; zweite Beschäftigte nur dort; der Seed der übrigen Räume bleibt unverändert", async () => {
    const T = await import("../e2e/module-testumgebung.mjs");
    const S = await import("../e2e/module-seed.mjs");
    expect([...T.ABNAHME_GETEILT_PROJEKTE]).toEqual(["360x740", "390x844", "768x1024", "1024x768"]);
    for (const p of T.ABNAHME_GETEILT_PROJEKTE) {
      const r = T.moduleRaum(p, "abnahme-geteilt");
      expect(r).toBe(`e2e-module-abnahme-geteilt-${p}`);
      expect(r.startsWith(S.ABNAHME_GETEILT_PRAEFIX)).toBe(true);
      expect(r.startsWith(S.ABNAHME_PRAEFIX), "erhält auch die Beschäftigte p1").toBe(true);
      expect(r.startsWith(S.ABNAHME_PFLEGE_PRAEFIX)).toBe(false);
      for (const anders of [T.moduleRaum(p, "abnahme"), T.moduleRaum(p, "abnahme-pflege"), T.moduleRaum(p, "rest"), T.moduleRaum(p)]) {
        expect(r).not.toBe(anders);
        expect(anders.startsWith(S.ABNAHME_GETEILT_PRAEFIX), anders).toBe(false);
      }
    }
    expect(S.MODULE_ZUGAENGE_GETEILT).toEqual({ mitarbeiter2: ["p2", "mitarbeiter"] });
    const { baueLeerenBetrieb } = await import("../server/lib/leerbetrieb.mjs");
    const ohne = S.moduleBetrieb(baueLeerenBetrieb, "m-x");
    expect(ohne.dienstarten.some((d) => d.id === "GD"), "gemeinsamer Seed unverändert").toBe(false);
    expect(ohne.einstempeln || {}).toEqual({});
  });
  it("Seed: drei Beschäftigte im geteilten Dienst; das Modul ist aus (die Leitung schaltet es ein); der Prüffall entsteht über dieselbe Regel wie am Server", async () => {
    const { S, g } = await seedMandant();
    const m = g.mandanten[0];
    expect(m.einstellungen.branchenmodule || {}).not.toHaveProperty("geteilterdienst");
    expect(m.dienstarten.find((d) => d.id === "GD").zweiterAbschnitt).toEqual({ start: "15:00", ende: "19:00" });
    expect(m.dienstarten.find((d) => d.id === "TD").zweiterAbschnitt).toBeUndefined();
    for (const id of ["p1", "p2", "p3"]) expect(m.abweichungen[`${id}|${S.MODULE_TAG}`]).toBe("GD");
    expect(m.erfassung[`p3|${S.MODULE_TAG}`]).toMatchObject({ bestaetigt: false });
    expect(m.erfassung[`p3|${S.MODULE_TAG}`].grund).toMatch(/^GETEILT_PRUEFEN/);
    expect(m.erfassung[`p1|${S.MODULE_TAG}`]).toMatchObject({ bestaetigt: true });
  });
  it("die Schritte des Browsers am echten Handler: p1 beendet das zweite Paar, p2 beginnt den zweiten Abschnitt, p3 bleibt Prüffall; Stempelzeiten gelten gegen die Seed-Zeiten", async () => {
    const { S, g } = await seedMandant();
    const m = g.mandanten[0];
    m.einstellungen = { ...m.einstellungen, branchenmodule: { geteilterdienst: { an: true } } };
    await B.bestandSchreiben(laden(), "wp19gdseed", g, { durch: "Pruefung" });
    const T = S.MODULE_TAG;
    const kopie = JSON.parse(JSON.stringify(m.einstempeln));
    zeitAuf(`${T}T09:05:00Z`);
    const e1 = await stempeln("wp19gdseed", "p1", { art: "ende", clientEventId: ID(1300) }, m.id);
    expect(e1).toMatchObject({ status: 200, abschnitt: 2 });
    expect(e1.erfassung).toMatchObject({ bestaetigt: true, zweiterAbschnitt: { start: "09:30", ende: "10:05" } });
    const e2 = await stempeln("wp19gdseed", "p2", { art: "start", clientEventId: ID(1301) }, m.id);
    expect(e2).toMatchObject({ status: 200, abschnitt: 2 });
    const neu = (await B.bestandLesen(laden(), "wp19gdseed")).bestand.mandanten[0];
    const { abschnitt2: a1, ...p1 } = neu.einstempeln[`p1|${T}`];
    const { abschnitt2: a1alt, ...p1alt } = kopie[`p1|${T}`];
    expect(p1).toEqual(p1alt);
    expect(a1).toMatchObject({ ...a1alt, ende: "10:05" });
    expect(neu.einstempeln[`p3|${T}`]).toEqual(kopie[`p3|${T}`]);
    expect(zurPruefung(neu.erfassung[`p3|${T}`])).toBe(true);
  });
  it("Registry im Code unverändert „vorlaeufig“ (keine Statusänderung durch diese Abnahme)", async () => {
    const { modulVon } = await import("../server/lib/branchenmodule.mjs");
    expect(modulVon("geteilterdienst").status).toBe("vorlaeufig");
  });
});

describe("GD-B3 Vermerk eines abgewiesenen Stempels nennt den Abschnitt", () => {
  const stand = () => ({ monatsabschluss: { "2026-11": { abgeschlossen: true } } });
  const v = (ereignis, abschnitt) => ({ personId: "a1", datum: "2026-11-30", art: "ende", zeit: "10:00", zeitAm: "2026-11-30T09:00:00Z",
    offline: false, ereignis, am: "2026-12-01T00:30:00Z", ...(abschnitt ? { abschnitt } : {}) });
  it("derselbe Tag und dieselbe Art im ersten und im zweiten Paar sind zwei Einträge; eine Wiederholung im selben Paar zählt hoch", () => {
    let m = abgewiesenVermerken(stand(), "2026-11", v("e1"));
    m = abgewiesenVermerken(m, "2026-11", v("e2", 2));
    m = abgewiesenVermerken(m, "2026-11", v("e3", 2));
    const l = m.monatsabschluss["2026-11"].abgewiesen;
    expect(l.length).toBe(2);
    expect(l[0].abschnitt).toBeUndefined();
    expect(l[1]).toMatchObject({ abschnitt: 2, anzahl: 2 });
  });
});
