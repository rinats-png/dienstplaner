/* ==========================================================================
   RUHEZEIT-EINSTELLUNG AM SCHREIBWEG (WP-22, Review B zu #631, Betreiberentscheidung 2026-11-29)

   „Keine unbelegte Ruhezeitverkürzung als zulässig behandeln." PUT /api/bestand weist einen NEUEN oder
   GEÄNDERTEN Wert `einstellungen.ruhezeit` außerhalb 11–24 h (oder keine Zahl) mit 422
   RUHEZEIT_EINSTELLUNG_UNGUELTIG ab; gespeichert wird nichts. Ein UNVERÄNDERTER Bestandswert (hier 10 h,
   Altbestand) blockiert das Speichern anderer Felder NICHT und wird nicht umgeschrieben. Das Entfernen des
   Felds ist erlaubt (wirksam 11 h). Kein Ausnahme-Schalter. Nur synthetische Daten.
   S1 unverändert 10 h + andere Änderung → 200, 10 bleibt
   S2 geändert auf 10,5 / 9 / 0 / 25 / 100 / "12" / null / Text → 422 mit Kennung und Text, nichts gespeichert
   S3 geändert auf 11 / 12,5 / 24 → 200; danach unverändert → 200
   S4 Feld entfernt → 200 (wirksam 11 h)
   Aufruf: npx vitest run pruefungen/ruhezeit-einstellung-schreibweg.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { RUHEZEIT_UNGUELTIG_CODE, RUFMERKER_UNGUELTIG_CODE } from "../server/lib/regelwerk.mjs";

const WIRT = "127.0.0.1:3000", RAUM = "ruhezeitschreiben", ADMIN = "rz-verwaltung-0123456789";
let wurzel, laden, daten, kontoSchreiben, ablageSchluessel, B, nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.48.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text(); let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = (id, personen) => ({ id, name: id, status: "aktiv", tarif: "pro",
  einheiten: [{ id: "e1" }], standorte: [],
  /* RB: Altdaten — Rufbereitschafts-Merker ohne Form „ruf“ (P5, Abschnitt unten). */
  dienstarten: [{ id: "F", name: "F" }, { id: "RB", name: "Alt-Ruf", start: "17:00", ende: "07:00", ruhezeitNeutral: true, rufbereitschaft: true },
    /* Zeitumstellung (Abschnitt unten): Spät 15–23 bzw. 16–24 Uhr, danach Früh ab 10 Uhr. */
    { id: "S2", name: "Spät", start: "15:00", ende: "23:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }, { id: "S3", name: "Spät bis Mitternacht", start: "16:00", ende: "00:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    { id: "F10", name: "Früh 10", start: "10:00", ende: "18:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }], personen,
  einstellungen: { ruhezeit: 10, maxFolge: 6 },          // Altbestand: unter 11 h gespeichert
  /* Vergangenheit: März 2026 (Nacht zum 29.03., 23 h) — nach Uhr 11 h, tatsächlich 10 h; gespeichert vor der Korrektur. */
  abweichungen: { "rm|2026-03-28": "S2", "rm|2026-03-29": "F10" }, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [] });
const bestand = () => ({ version: 9, stand: 1, session: null, mandanten: [betrieb("m-r", [person("rl", "leitung"), person("rm", "mitarbeiter")])] });
const eigener = (b) => b.mandanten.find((x) => x.id === "m-r");
const kopie = (x) => JSON.parse(JSON.stringify(x));
const gespeichert = async () => eigener((await B.bestandLesenStreng(laden(), RAUM)).bestand);
const lesen = async (t) => anfrage("/api/bestand", { methode: "GET", token: t });
/** Bestand lesen, ändern, schreiben. */
const schreiben = async (aendern) => {
  const g = await lesen(T);
  expect(g.status, g.roh).toBe(200);
  const b = kopie(g.bestand);
  aendern(eigener(b));
  return anfrage("/api/bestand", { methode: "PUT", token: T, rumpf: { bestand: b, etag: g.etag } });
};

let T;
/* Feste Uhr (nur Date, wie ruhezeit-einstellung.test.js): Die Zeitumstellungsfälle Z1–Z4 unterscheiden Vergangenheit
   (März 2026) und Zukunft (März/Oktober 2027) gegen das Tagesdatum des Servers; ohne feste Uhr kippen Z2–Z4, sobald
   der 23.10.2027 vorbei ist. Der Server läuft im Prozess, Sitzung und Ablage sehen dieselbe Uhr. */
const HEUTE = "2026-11-20";
beforeAll(() => { vi.useFakeTimers({ now: new Date(`${HEUTE}T10:00:00Z`), toFake: ["Date"] }); });
beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-ruhezeit-schreiben-"));
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789", CENTRIC_ADMIN: ADMIN });
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  await B.bestandSchreiben(laden(), RAUM, bestand(), { durch: "Pruefung" });
  await kontoSchreiben(laden(), ablageSchluessel("RZ-LEIT-0001"), { name: "Test leitung", bestand: RAUM, rolle: "leitung", person: "rl",
    betrieb: 0, mandantId: "m-r", angelegt: "2026-01-01T00:00:00.000Z" });
  const a = await anfrage("/api/anmelden", { rumpf: { zugangscode: "RZ-LEIT-0001" } });
  expect(a.token, a.roh).toBeTruthy();
  T = a.token;
}, 180000);
afterAll(async () => { vi.useRealTimers(); await rm(wurzel, { recursive: true, force: true }); });

describe("Ruhezeit-Einstellung am Schreibweg (PUT /api/bestand)", () => {
  it("S1 unveränderter Altbestand 10 h blockiert das Speichern anderer Felder nicht und bleibt 10", async () => {
    const w = await schreiben((m) => { m.personen.find((p) => p.id === "rm").nachname = "Geaendert"; });
    expect(w.status, w.roh).toBe(200);
    const m = await gespeichert();
    expect(m.personen.find((p) => p.id === "rm").nachname).toBe("Geaendert");
    expect(m.einstellungen.ruhezeit).toBe(10);
  });

  it.each([[10.5], [9], [0], [-1], [25], [100], ["12"], [null], ["abc"]])("S2 geändert auf %j → 422 mit Kennung, nichts gespeichert", async (wert) => {
    const w = await schreiben((m) => { m.einstellungen.ruhezeit = wert; m.name = "nicht-gespeichert"; });
    expect(w.status, w.roh).toBe(422);
    expect(w.code).toBe(RUHEZEIT_UNGUELTIG_CODE);
    expect(w.feld).toBe("mandanten[0].einstellungen.ruhezeit");
    expect(w.text).toMatch(/Erlaubt sind 11 bis 24 h|\(11 bis 24\)/);
    expect(w.text).toMatch(/Es wurde nichts geändert\.$/);
    expect(w.text).not.toMatch(/Ausnahme-Schalter|ausnahme:/i);
    if (typeof wert === "number" && wert < 11 && wert > 0) expect(w.text).toMatch(/§ 5 Abs\. 1 ArbZG.*belegten Ausnahme/);
    const m = await gespeichert();
    expect(m.einstellungen.ruhezeit).toBe(10);
    expect(m.name).toBe("m-r");
  });

  it.each([[11], [12.5], [24]])("S3 geändert auf %d → 200 und gespeichert", async (wert) => {
    const w = await schreiben((m) => { m.einstellungen.ruhezeit = wert; });
    expect(w.status, w.roh).toBe(200);
    expect((await gespeichert()).einstellungen.ruhezeit).toBe(wert);
    const w2 = await schreiben((m) => { m.personen.find((p) => p.id === "rm").vorname = `V${wert}`; });
    expect(w2.status, w2.roh).toBe(200);
  });

  it("S4 Feld entfernt → 200 (wirksam gelten 11 h)", async () => {
    const w = await schreiben((m) => { delete m.einstellungen.ruhezeit; });
    expect(w.status, w.roh).toBe(200);
    expect("ruhezeit" in (await gespeichert()).einstellungen).toBe(false);
  });
});

/* P5 (Betreiberentscheidung 2026-11-29): Rufbereitschafts-Merker ohne Form „ruf“. Der Altbestand trägt eine Dienstart
   „RB“ mit beiden Merkern, aber ohne Form (Altdaten/API) — sie blockiert nichts und wird nicht umgeschrieben. */
describe("Rufbereitschafts-Merker am Schreibweg (PUT /api/bestand)", () => {
  const rb = (m) => m.dienstarten.find((d) => d.id === "RB");
  it("S6a unveränderte Altdaten-Dienstart mit Merker ohne Form blockiert nichts, auch eine Umbenennung nicht", async () => {
    const w = await schreiben((m) => { m.personen.find((p) => p.id === "rm").nachname = "Ruf1"; rb(m).name = "Alt-Ruf umbenannt"; });
    expect(w.status, w.roh).toBe(200);
    expect(rb(await gespeichert())).toMatchObject({ name: "Alt-Ruf umbenannt", ruhezeitNeutral: true, rufbereitschaft: true });
    expect(rb(await gespeichert()).form).toBeUndefined();
  });
  it.each([
    ["neue Dienstart mit Merker", (m) => { m.dienstarten.push({ id: "X", name: "Neu", start: "08:00", ende: "16:00", form: "regel", rufbereitschaft: true, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }); }, 5],
    ["Merker an einer Regeldienstart gesetzt", (m) => { m.dienstarten.find((d) => d.id === "F").ruhezeitNeutral = true; }, 0],
    ["neue Regeldienstart mit beiden Merkern (wie die Oberfläche sie nie erzeugt)", (m) => { m.dienstarten.push({ id: "Y", name: "Y", start: "08:00", ende: "16:00", form: "regel", ruhezeitNeutral: true, rufbereitschaft: true, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }); }, 5],
  ])("S6b %s → 422 mit Kennung, Feld und Grund, nichts gespeichert", async (_n, aendern, index) => {
    const w = await schreiben((m) => { aendern(m); m.name = "nicht-gespeichert"; });
    expect(w.status, w.roh).toBe(422);
    expect(w.code, w.roh).toBe(RUFMERKER_UNGUELTIG_CODE);
    expect(w.feld).toBe(`mandanten[0].dienstarten[${index}]`);
    expect(w.text).toMatch(/nicht von Ruhezeit und Tageshöchstarbeitszeit aus.*Es wurde nichts geändert\.$/);
    const m = await gespeichert();
    expect(m.name).toBe("m-r");
    expect(m.dienstarten.map((d) => d.id)).toEqual(["F", "RB", "S2", "S3", "F10"]);
    expect(m.dienstarten.find((d) => d.id === "F").ruhezeitNeutral).toBeUndefined();
  });
  it("S6c stimmig: Altdaten-Dienstart auf Form ruf gestellt oder Merker entfernt → 200", async () => {
    let w = await schreiben((m) => { rb(m).form = "ruf"; });
    expect(w.status, w.roh).toBe(200);
    expect(rb(await gespeichert()).form).toBe("ruf");
    w = await schreiben((m) => { Object.assign(rb(m), { form: "regel", ruhezeitNeutral: false, rufbereitschaft: false }); });
    expect(w.status, w.roh).toBe(200);
    expect(rb(await gespeichert())).toMatchObject({ form: "regel", ruhezeitNeutral: false, rufbereitschaft: false });
  });
});

/* Zeitumstellung (Betreiberentscheidung 2026-11-29, B): Die Sperre beim Speichern rechnet die Ruhezeit mit der
   Umstellung wie die Planprüfung. Zukunft: März 2027 sperrt (nach Uhr 11 h, tatsächlich 10 h), Oktober 2027 nicht
   (Dienst bis Mitternacht, nach Uhr 10 h, tatsächlich 11 h). Vergangenheit: der gespeicherte Märzplan 2026 wird nicht
   rückwirkend gesperrt — andere Änderungen speichern, die Einteilung bleibt stehen. */
describe("Zeitumstellung am Schreibweg (PUT /api/bestand)", () => {
  it("Z1 Vergangenheit: gespeicherte Märzfolge 2026 blockiert nichts und bleibt unverändert", async () => {
    const w = await schreiben((m) => { m.personen.find((p) => p.id === "rm").vorname = "Zeit1"; });
    expect(w.status, w.roh).toBe(200);
    const m = await gespeichert();
    expect(m.abweichungen["rm|2026-03-28"]).toBe("S2");
    expect(m.abweichungen["rm|2026-03-29"]).toBe("F10");
  });
  it("Z2 Zukunft März 2027: Spät Sa 15–23 Uhr, Früh So 10 Uhr — gesperrt, nichts gespeichert", async () => {
    const w = await schreiben((m) => { m.abweichungen["rm|2027-03-27"] = "S2"; m.abweichungen["rm|2027-03-28"] = "F10"; });
    expect(w.status, w.roh).toBe(403);
    expect(w.text).toMatch(/Ruhezeit unter 11 Stunden/);
    expect((await gespeichert()).abweichungen["rm|2027-03-28"]).toBeUndefined();
  });
  it("Z3 Zukunft Oktober 2027: Spät Sa 16–24 Uhr (über Mitternacht), Früh So 10 Uhr — zulässig (tatsächlich 11 h)", async () => {
    const w = await schreiben((m) => { m.abweichungen["rm|2027-10-30"] = "S3"; m.abweichungen["rm|2027-10-31"] = "F10"; });
    expect(w.status, w.roh).toBe(200);
    expect((await gespeichert()).abweichungen["rm|2027-10-31"]).toBe("F10");
  });
  it("Z4 Gegenprobe gewöhnliches Wochenende (23./24.10.2027): nach Uhr = tatsächlich 10 h — gesperrt", async () => {
    const w = await schreiben((m) => { m.abweichungen["rm|2027-10-23"] = "S3"; m.abweichungen["rm|2027-10-24"] = "F10"; });
    expect(w.status, w.roh).toBe(403);
    expect(w.text).toMatch(/Ruhezeit unter 11 Stunden/);
  });
});
