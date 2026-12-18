// zeit-ok: Nur erfundene Testdaten in einer Wegwerfablage; Uhrzeiten dienen allein der Anlage von Zugangsdaten und Dateinamen.
/* ==========================================================================
   Löschbuch: Reparatur der Stand-Marken vor dem ersten Einschalten (Phase D)

   Werkzeug werkzeug/loeschbuch-marken.mjs und Bibliothek (markenBefund, markenEntfernen, markenZurueck in lib/loeschbuch.mjs).
   - Befund ist rein lesend (legt kein Buch an) und sagt voraus, wie viele Räume ein Start mit CENTRIC_LOESCHBUCH=true sperrt.
   - Eine Marke, die „vollständig angewandt“ behauptet, obwohl die Ablage eine Löschung nicht trägt, wird entfernt; der Start
     mit eingeschaltetem Buch wendet dann an, sperrt keinen Raum und baut die Marken neu auf.
   - Entfernt wird nur bei gesundem Buch und ohne auffällige Marke; sonst nichts geändert (Befund für das Störungsblatt).
   - Rückweg: gesicherte Marken wieder anlegen, ohne neu aufgebaute zu überschreiben.
   - Vorgabe des Schalters bleibt aus (kein Quellcode-Standard „an“).
   Nur Wegwerfablage, nur erfundene Daten, kein Netz.
   Aufruf: npx vitest run pruefungen/d-loeschbuch-marken.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach, vi } from "vitest";
import { mkdtemp, rm, readFile, writeFile, stat, readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 60000, hookTimeout: 90000 });

const PFEFFER = "pfeffer-d-loeschbuch-marken-0123456789";
const WERKZEUG = path.resolve(import.meta.dirname, "..", "werkzeug", "loeschbuch-marken.mjs");
let wurzel, zustand, laden, B, L, ablageBelegen, nr = 0;

const an = () => { process.env.CENTRIC_LOESCHBUCH = "true"; };
const aus = () => { delete process.env.CENTRIC_LOESCHBUCH; };
const neuerRaum = () => `d-raum-${++nr}`;

const person = (id, anonym) => ({ id, vorname: `Test${id}`, nachname: `Person${id}`, rolle: "mitarbeiter", bereich: "e1", status: "aktiv",
  ...(anonym ? { anonym: true } : {}), zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const bestand = () => ({ version: 9, stand: 1, session: null, mandanten: [{
  id: "m-a", name: "Testbetrieb", status: "aktiv", tarif: "pro", einheiten: [{ id: "e1", name: "WB1" }], standorte: [],
  dienstarten: [{ id: "F", name: "F", start: "06:00", ende: "14:00" }], abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [],
  dienstbuch: [], abwesenheiten: [], personen: [{ ...person("l"), rolle: "leitung" }, person("m1"), person("m2")] }] });
const raumAnlegen = async () => { const r = neuerRaum(); aus(); await B.bestandSchreiben(laden(), r, bestand(), { durch: "Pruefung" }); return r; };
const istAnonym = async (raum, id) => (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0].personen.find((p) => p.id === id).anonym === true;
const marke = (raum) => laden().get(L.LOESCHBUCH_STAND(raum), { type: "json" });
/** Das Buch kennt eine Anonymisierung von m1, die die Ablage (älteres Bild) nicht trägt. */
const loeschungEintragen = async (raum, id = "m1") => {
  expect((await L.loeschungenVermerken(laden(), [{ art: "person", raum, mandantId: "m-a", personId: id }])).geschrieben).toBe(true);
};
const alleMarkenWeg = async () => { for (const x of (await laden().list({ prefix: L.LOESCHBUCH_STAND_PRAEFIX })).blobs) await laden().delete(x.key); };
const cli = (...args) => spawnSync(process.execPath, [WERKZEUG, ...args], { encoding: "utf8",
  env: { ...process.env, CENTRIC_DATEN: wurzel, CENTRIC_ZUSTAND: zustand, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER } });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-d-lbm-"));
  zustand = `${wurzel}-zustand`;
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ZUSTAND: zustand, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER });
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  L = await import("../server/lib/loeschbuch.mjs");
  ({ ablageBelegen } = await import("../server/lib/prozesssperre.mjs"));
  L.loeschbuchErfassungSetzen(true);
});
afterAll(async () => {
  aus();
  L.loeschbuchErfassungSetzen(undefined);
  L.loeschbuchVergessen();
  for (const d of [wurzel, zustand]) await rm(d, { recursive: true, force: true });
});
beforeEach(() => { L.loeschbuchVergessen(); });
afterEach(() => { aus(); });

describe("Vorgabe", () => {
  it("der Schalter ist ohne Umgebungswert aus und nur genau true schaltet ein", () => {
    expect(L.loeschbuchAn({})).toBe(false);
    for (const w of ["1", "TRUE", "ja", "True", " true", ""]) expect(L.loeschbuchAn({ CENTRIC_LOESCHBUCH: w })).toBe(false);
    expect(L.loeschbuchAn({ CENTRIC_LOESCHBUCH: "true" })).toBe(true);
  });
});

describe("Befund (nur lesend)", () => {
  it("frische Ablage ohne Buch und Anker: in Ordnung, keine Marken, legt nichts an", async () => {
    const b = await L.markenBefund(laden());
    expect(b.buch).toMatchObject({ ok: true, eintraege: 0 });
    expect(b.marken).toEqual([]);
    expect(b.gesperrtVorhersage).toBe(0);
    await expect(stat(path.join(zustand, L.LOESCHBUCH_DATEI))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await laden().get(L.LOESCHBUCH_ANKER, { type: "json" })).toBeNull();
  });
});

describe("Marke, die mehr behauptet, als die Ablage trägt", () => {
  it("Entfernen, Start mit eingeschaltetem Buch: kein gesperrter Raum, Löschung angewandt, Marken neu aufgebaut", async () => {
    const raum = await raumAnlegen();
    await loeschungEintragen(raum);
    /* Der Fehlerzustand: die Ablage trägt m1 noch aktiv, die Marke sagt „Buch vollständig angewandt“. */
    const buch = await L.loeschbuchGeprueft(laden());
    await laden().setJSON(L.LOESCHBUCH_STAND(raum), { id: buch.id, n: 1 });
    an();
    expect((await L.raumFreigabe(laden(), raum)).angewandt).toBe(0);
    expect(await istAnonym(raum, "m1")).toBe(false);   // die Marke verdeckt die Löschung
    aus();
    const vor = await L.markenBefund(laden());
    expect(vor.buch.ok).toBe(true);
    expect(vor.marken.find((m) => m.raum === raum)).toMatchObject({ status: "ok", n: 1 });
    expect(vor.gesperrtVorhersage).toBe(0);

    const r = await L.markenEntfernen(laden());
    expect(r).toMatchObject({ ok: true });
    expect(r.vorher.find((m) => m.raum === raum)).toEqual({ raum, id: buch.id, n: 1 });
    expect(await marke(raum)).toBeNull();
    L.loeschbuchVergessen();

    an();
    const start = await L.loeschbuchStart(laden());
    expect(start).toMatchObject({ an: true, gesperrt: 0 });
    expect(start.angewandt).toBeGreaterThanOrEqual(1);
    expect(await istAnonym(raum, "m1")).toBe(true);
    expect(await istAnonym(raum, "m2")).toBe(false);
    expect(await marke(raum)).toEqual({ id: buch.id, n: 1 });
    aus();
    const nach = await L.markenBefund(laden());
    expect(nach.marken.every((m) => m.status === "ok")).toBe(true);
    expect(nach.ohneMarke).toBe(0);
  });

  it("Entfernen ist wiederholbar (zweiter Lauf ohne Marken ändert nichts)", async () => {
    await L.markenEntfernen(laden());
    const r = await L.markenEntfernen(laden());
    expect(r).toMatchObject({ ok: true, entfernt: 0 });
  });
});

describe("Auffälliges wird nicht verdeckt", () => {
  it("Marke länger als das Buch: Befund, Vorhersage stimmt mit dem Start überein, Entfernen abgelehnt, nichts geändert", async () => {
    await alleMarkenWeg();
    const raum = await raumAnlegen();
    const buch = await L.loeschbuchGeprueft(laden());
    await laden().setJSON(L.LOESCHBUCH_STAND(raum), { id: buch.id, n: 99 });
    const b = await L.markenBefund(laden());
    expect(b.auffaellig).toBe(1);
    expect(b.marken.find((m) => m.raum === raum).status).toBe("kuerzer");
    expect(b.gesperrtVorhersage).toBe(1);
    expect(await L.markenEntfernen(laden())).toEqual({ ok: false, grund: "marken-auffaellig" });
    expect(await marke(raum)).toEqual({ id: buch.id, n: 99 });
    an();
    expect((await L.loeschbuchStart(laden())).gesperrt).toBe(b.gesperrtVorhersage);
    aus();
    await laden().delete(L.LOESCHBUCH_STAND(raum));
  });

  it("Marke eines fremden Buchs und beschädigte Marke: abgelehnt", async () => {
    await alleMarkenWeg();
    const raum = await raumAnlegen();
    await laden().setJSON(L.LOESCHBUCH_STAND(raum), { id: "f".repeat(32), n: 0 });
    expect((await L.markenBefund(laden())).marken.find((m) => m.raum === raum).status).toBe("fremd");
    expect(await L.markenEntfernen(laden())).toEqual({ ok: false, grund: "marken-auffaellig" });
    await laden().setJSON(L.LOESCHBUCH_STAND(raum), { id: "kaputt", n: -1 });
    expect((await L.markenBefund(laden())).marken.find((m) => m.raum === raum).status).toBe("beschaedigt");
    expect(await L.markenEntfernen(laden())).toEqual({ ok: false, grund: "marken-auffaellig" });
    await laden().delete(L.LOESCHBUCH_STAND(raum));
  });

  it("Raum mit Löscheintrag „Raum“ wird vorhergesagt gesperrt (stimmt mit dem Start überein)", async () => {
    await alleMarkenWeg();
    const raum = await raumAnlegen();
    expect((await L.loeschungenVermerken(laden(), [{ art: "raum", raum }])).geschrieben).toBe(true);
    const b = await L.markenBefund(laden());
    expect(b.raumGeloescht).toContain(raum);
    expect(b.gesperrtVorhersage).toBe(1);
    an();
    expect((await L.loeschbuchStart(laden())).gesperrt).toBe(1);
    aus();
    await laden().delete(`kern:${raum}`);   // der Raum ist für die folgenden Fälle nicht mehr Teil der Ablage
    await alleMarkenWeg();
  });

  it("beschädigtes Buch: nichts wird entfernt, alle Räume gelten als gesperrt", async () => {
    const roh = await readFile(path.join(zustand, L.LOESCHBUCH_DATEI), "utf8");
    await laden().setJSON(L.LOESCHBUCH_STAND("d-marke-fuer-test"), { id: "a".repeat(32), n: 0 });
    await writeFile(path.join(zustand, L.LOESCHBUCH_DATEI), roh.slice(0, roh.length - 20));
    L.loeschbuchVergessen();
    const b = await L.markenBefund(laden());
    expect(b.buch.ok).toBe(false);
    expect(b.gesperrtVorhersage).toBeGreaterThan(0);
    expect(await L.markenEntfernen(laden())).toMatchObject({ ok: false, grund: "buch" });
    expect(await laden().get(L.LOESCHBUCH_STAND("d-marke-fuer-test"), { type: "json" })).not.toBeNull();
    await writeFile(path.join(zustand, L.LOESCHBUCH_DATEI), roh);
    await laden().delete(L.LOESCHBUCH_STAND("d-marke-fuer-test"));
    L.loeschbuchVergessen();
  });
});

describe("Rückweg: gesicherte Marken wieder anlegen", () => {
  it("legt fehlende an, überschreibt vorhandene nie, prüft die Form vor dem Schreiben", async () => {
    await alleMarkenWeg();
    const a = "a".repeat(32);
    expect(await L.markenZurueck(laden(), [{ raum: "r-x", id: a, n: 2 }, { raum: "r-y", id: a, n: 1 }])).toEqual({ ok: true, angelegt: 2 });
    expect(await marke("r-x")).toEqual({ id: a, n: 2 });
    await laden().setJSON(L.LOESCHBUCH_STAND("r-y"), { id: a, n: 7 });
    expect(await L.markenZurueck(laden(), [{ raum: "r-y", id: a, n: 1 }, { raum: "r-z", id: a, n: 0 }])).toEqual({ ok: true, angelegt: 1 });
    expect(await marke("r-y")).toEqual({ id: a, n: 7 });
    expect(await L.markenZurueck(laden(), [{ raum: "r-w", id: a, n: 0 }, { raum: "r-v", id: "zu-kurz", n: 0 }])).toEqual({ ok: false, grund: "form" });
    expect(await marke("r-w")).toBeNull();
    expect(await L.markenZurueck(laden(), "kein Feld")).toEqual({ ok: false, grund: "form" });
    await alleMarkenWeg();
  });
});

describe("Erster Start mit eingeschaltetem Buch baut die Marken einmal neu auf", () => {
  const vermerk = () => laden().get(L.LOESCHBUCH_MARKEN_NEU, { type: "json" });
  const aufraeumen = async (raum) => { await laden().delete(`kern:${raum}`); await alleMarkenWeg(); await laden().delete(L.LOESCHBUCH_MARKEN_NEU); };

  it("falsche Marke ohne Vermerk: der Start verwirft sie, wendet an, sperrt nichts und schreibt den Vermerk; der zweite Start lässt Marken stehen", async () => {
    await alleMarkenWeg(); await laden().delete(L.LOESCHBUCH_MARKEN_NEU);
    const raum = await raumAnlegen();
    await loeschungEintragen(raum);
    const buch = await L.loeschbuchGeprueft(laden());
    await laden().setJSON(L.LOESCHBUCH_STAND(raum), { id: buch.id, n: 1 });   // behauptet „angewandt“, die Ablage trägt es nicht
    an();
    const start = await L.loeschbuchStart(laden());
    expect(start).toMatchObject({ an: true, gesperrt: 0, marken: { entfernt: 1 } });
    expect(start.angewandt).toBeGreaterThanOrEqual(1);
    expect(await istAnonym(raum, "m1")).toBe(true);
    expect(await marke(raum)).toEqual({ id: buch.id, n: 1 });
    expect(await vermerk()).toEqual({ fassung: 1 });
    /* zweiter Start: nichts mehr entfernt (eine Marke bleibt, auch eine „falsche“ — die schreibt der Stand ab P0 nie) */
    const eigene = { id: buch.id, n: 0 };
    await laden().setJSON(L.LOESCHBUCH_STAND("d-eigene-marke"), eigene);
    const zweiter = await L.loeschbuchStart(laden());
    expect(zweiter).toMatchObject({ gesperrt: 0, marken: {} });
    expect(zweiter.marken.entfernt).toBeUndefined();
    expect(await marke("d-eigene-marke")).toEqual(eigene);
    aus();
    await aufraeumen(raum);
  });

  it("auffällige Marke: nichts verworfen, kein Vermerk, der Raum bleibt gesperrt (wie ohne diesen Schritt)", async () => {
    await alleMarkenWeg(); await laden().delete(L.LOESCHBUCH_MARKEN_NEU);
    const raum = await raumAnlegen();
    const buch = await L.loeschbuchGeprueft(laden());
    await laden().setJSON(L.LOESCHBUCH_STAND(raum), { id: buch.id, n: 99 });
    an();
    const start = await L.loeschbuchStart(laden());
    expect(start).toMatchObject({ gesperrt: 1, marken: { grund: "marken-auffaellig" } });
    expect(await vermerk()).toBeNull();
    expect(await marke(raum)).toEqual({ id: buch.id, n: 99 });
    aus();
    await aufraeumen(raum);
  });

  it("Schalter aus: der Start tut nichts (kein Vermerk, Marken unberührt)", async () => {
    await alleMarkenWeg(); await laden().delete(L.LOESCHBUCH_MARKEN_NEU);
    const raum = await raumAnlegen();
    const buch = await L.loeschbuchGeprueft(laden());
    await laden().setJSON(L.LOESCHBUCH_STAND(raum), { id: buch.id, n: 0 });
    expect(await L.loeschbuchStart(laden())).toEqual({ an: false, raeume: 0, angewandt: 0, gesperrt: 0 });
    expect(await vermerk()).toBeNull();
    expect(await marke(raum)).toEqual({ id: buch.id, n: 0 });
    await aufraeumen(raum);
  });
});

describe("Werkzeug werkzeug/loeschbuch-marken.mjs", () => {
  it("--pruefen: in Ordnung → Ausgang 0, nennt die Vorhersage, ändert nichts, keine Raumnamen", async () => {
    const raum = await raumAnlegen();
    await loeschungEintragen(raum);
    const buch = await L.loeschbuchGeprueft(laden());
    await laden().setJSON(L.LOESCHBUCH_STAND(raum), { id: buch.id, n: 1 });
    const r = cli("--pruefen");
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stdout).toContain("0 gesperrte(r) Raum/Räume");
    expect(r.stdout).toContain("Entfernen der Marken: zulässig");
    expect(r.stdout).not.toContain(raum);
    expect(await marke(raum)).toEqual({ id: buch.id, n: 1 });
  });

  it("ohne Modus oder ohne --ja: Ausgang 1, nichts geändert", async () => {
    expect(cli().status).toBe(1);
    const r = cli("--entfernen");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("--ja");
  });

  it("--entfernen --ja sichert die Marken (0600, nicht überschrieben), entfernt sie; --zurueck stellt sie wieder her", async () => {
    const vorher = (await laden().list({ prefix: L.LOESCHBUCH_STAND_PRAEFIX })).blobs.length;
    expect(vorher).toBeGreaterThan(0);
    const datei = path.join(`${wurzel}-sicherung.json`);
    const r = cli("--entfernen", "--ja", "--sicherung", datei);
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stdout).toContain(`${vorher} Marke(n) entfernt`);
    expect((await laden().list({ prefix: L.LOESCHBUCH_STAND_PRAEFIX })).blobs.length).toBe(0);
    expect((await stat(datei)).mode & 0o777).toBe(0o600);
    const doppelt = cli("--entfernen", "--ja", "--sicherung", datei);
    expect(doppelt.status).toBe(1);   // die Sicherung wird nie überschrieben
    expect(JSON.parse(await readFile(datei, "utf8")).marken.length).toBe(vorher);
    const zurueck = cli("--zurueck", datei, "--ja");
    expect(zurueck.status, zurueck.stderr).toBe(0);
    expect(zurueck.stdout).toContain(`${vorher} Marke(n) wieder angelegt`);
    expect((await laden().list({ prefix: L.LOESCHBUCH_STAND_PRAEFIX })).blobs.length).toBe(vorher);
    await rm(datei, { force: true });
  });

  it("ohne --sicherung liegt die Liste im Zustandsordner", async () => {
    const r = cli("--entfernen", "--ja");
    expect(r.status, r.stderr).toBe(0);
    const dateien = (await readdir(zustand)).filter((d) => d.startsWith("loeschbuch-marken-vor-"));
    expect(dateien.length).toBe(1);
    expect(r.stdout).toContain(dateien[0]);
  });

  it("auffällige Marke: --entfernen lehnt ab (Ausgang 1), --pruefen meldet gesperrte Räume (Ausgang 2)", async () => {
    await alleMarkenWeg();
    const raum = await raumAnlegen();
    const buch = await L.loeschbuchGeprueft(laden());
    await laden().setJSON(L.LOESCHBUCH_STAND(raum), { id: buch.id, n: 99 });
    const p = cli("--pruefen");
    expect(p.status, p.stderr + p.stdout).toBe(2);
    expect(p.stdout).toContain("NICHT zulässig");
    const e = cli("--entfernen", "--ja", "--sicherung", `${wurzel}-nie.json`);
    expect(e.status).toBe(1);
    await expect(stat(`${wurzel}-nie.json`)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await marke(raum)).toEqual({ id: buch.id, n: 99 });
    await laden().delete(L.LOESCHBUCH_STAND(raum));
  });

  it("läuft der Dienst (Ablage belegt), weigert sich das Werkzeug", async () => {
    const sperre = await ablageBelegen(wurzel, { puls: false, wartenMs: 0 });
    expect(sperre.ok).toBe(true);
    try {
      const r = cli("--pruefen");
      expect(r.status).toBe(1);
      expect(r.stderr).toContain("stoppen");
    } finally { await sperre.freigeben(); }
    expect(cli("--pruefen").status).toBe(0);   // und gibt die eigene Sperre wieder frei
    expect(cli("--pruefen").status).toBe(0);
  });
});
