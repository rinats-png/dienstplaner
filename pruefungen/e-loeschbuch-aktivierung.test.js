// zeit-ok: Nur erfundene Testdaten in einer Wegwerfablage; Tage und Uhrzeiten werden fest übergeben (Parameter ms bzw. tag), die Uhr dient nur Dateinamen.
/* ==========================================================================
   Löschbuch (CENTRIC_LOESCHBUCH): Betrieb des Schalters, Phase E (17.12.2026)

   Belegt, was für das Einschalten OHNE Löschweg technisch gilt (Löschweg, Datenschutzlauf und Löschwirkung bleiben aus):
   1. /gesund trägt die Prüfung „loeschbuch“ (Warnung, nie eine Sperre; aus: ok mit Vorhersage „bereit“), die das Betriebshandbuch
      bisher nur behauptete.
   2. Die Vorhersage des Werkzeugs (`--pruefen`) nennt, was das Anwenden des Buchs an den Beständen änderte: bei einem unversehrten
      Betrieb 0, nach einer Wiederherstellung die fehlenden Löschungen. Sie schreibt nichts.
   3. Einschaltfolge: aus (Eintragen läuft) → Vorschau → an (Start wendet an, Marken neu) → zweiter Start ohne Wirkung → aus (Rückweg)
      → wieder an. In einem unversehrten Betrieb bleibt der Bestand beim ersten Start bytegleich.
   4. Das Buch verankert sich selbst außerhalb der Ablage (Siegel mit dem Pfeffer, Anker und Stand-Marken in der Ablage): wird der
      Zustand mit einem älteren Buch zurückgespielt, gibt der Raum nicht frei (503-Grund „buch-kuerzer“), /gesund warnt; die Rückführung
      des aktuellen Buchs hebt die Sperre auf. Das ist der Nachweis, den die „Hashkettenverankerung“ (Review W210 M1) für das Regelregister
      fordert — für das Löschbuch ist sie gebaut, ohne dass das Regelregister mitwirkt.
   5. Der Schalter berührt den Löschweg nicht.
   Nur Wegwerfablage, nur erfundene Daten, kein Netz.
   Aufruf: npx vitest run pruefungen/e-loeschbuch-aktivierung.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach, vi } from "vitest";
import { mkdtemp, rm, readFile, writeFile, readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 60000, hookTimeout: 90000 });

const PFEFFER = "pfeffer-e-loeschbuch-aktivierung-0123456789";
const WERKZEUG = path.resolve(import.meta.dirname, "..", "werkzeug", "loeschbuch-marken.mjs");
const TAG = "2026-12-01";
const MS0 = Date.UTC(2026, 11, 17, 8, 0, 0);
let wurzel, zustand, laden, B, L, G, nr = 0;

const an = () => { process.env.CENTRIC_LOESCHBUCH = "true"; };
const aus = () => { delete process.env.CENTRIC_LOESCHBUCH; };
const neuerRaum = () => `e-raum-${++nr}`;

const person = (id, anonym) => ({ id, vorname: `Test${id}`, nachname: `Person${id}`, rolle: "mitarbeiter", bereich: "e1", status: "aktiv",
  ...(anonym ? { anonym: true, anonymSeit: TAG } : {}), zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const bestand = ({ m1Anonym = false, geraeumt = null } = {}) => ({ version: 9, stand: 1, session: null, mandanten: [{
  id: "m-a", name: "Testbetrieb", status: "aktiv", tarif: "pro", einheiten: [{ id: "e1", name: "WB1" }], standorte: [],
  dienstarten: [{ id: "F", name: "F", start: "06:00", ende: "14:00" }], abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [],
  dienstbuch: [], abwesenheiten: [], ...(geraeumt ? { aufbewahrung: { zuletztGeraeumt: geraeumt } } : {}),
  personen: [{ ...person("l"), rolle: "leitung" }, person("m1", m1Anonym), person("m2")] }] });
const raumAnlegen = async (o) => { const r = neuerRaum(); aus(); await B.bestandSchreiben(laden(), r, bestand(o), { durch: "Pruefung" }); return r; };
const lesen = async (raum) => JSON.stringify((await B.bestandLesenStreng(laden(), raum)).bestand);
const istAnonym = async (raum, id) => (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0].personen.find((p) => p.id === id).anonym === true;
const eintragen = async (liste) => expect((await L.loeschungenVermerken(laden(), liste)).geschrieben).toBe(true);
/** Eigene Ausgangslage je Fall: Räume früherer Fälle (gleiche Ablage, eigene Einträge im Buch) gehören nicht zur Vorschau. */
const raeumeLeeren = async () => { for (const x of (await laden().list({ prefix: "kern:" })).blobs) await laden().delete(x.key); };
const alleMarkenWeg = async () => { for (const x of (await laden().list({ prefix: L.LOESCHBUCH_STAND_PRAEFIX })).blobs) await laden().delete(x.key); };
const buchDatei = () => path.join(zustand, L.LOESCHBUCH_DATEI);
const cli = (...args) => spawnSync(process.execPath, [WERKZEUG, ...args], { encoding: "utf8",
  env: { ...process.env, CENTRIC_DATEN: wurzel, CENTRIC_ZUSTAND: zustand, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER } });
const dateien = async (dir) => {
  const aus_ = [];
  for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const q = path.join(dir, e.name);
    if (e.isDirectory()) aus_.push(...await dateien(q)); else aus_.push(`${q}\u0000${await readFile(q, "utf8")}`);
  }
  return aus_.sort();
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-e-lba-"));
  zustand = `${wurzel}-zustand`;
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ZUSTAND: zustand, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER,
    CENTRIC_GESUND_PLATZ_KRITISCH_MB: "0" });
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  L = await import("../server/lib/loeschbuch.mjs");
  G = await import("../server/lib/gesund.mjs");
  L.loeschbuchErfassungSetzen(true);
});
afterAll(async () => {
  aus();
  L.loeschbuchErfassungSetzen(undefined);
  L.loeschbuchVergessen();
  delete process.env.CENTRIC_GESUND_PLATZ_KRITISCH_MB;
  for (const d of [wurzel, zustand]) await rm(d, { recursive: true, force: true });
});
beforeEach(() => { L.loeschbuchVergessen(); G.zustandVergessen(); });
afterEach(() => { aus(); });

describe("/gesund: Prüfung „loeschbuch“, aus (Vorgabe)", () => {
  it("frische Ablage ohne Buch: ok, bereit, legt nichts an; /gesund führt die Prüfung", async () => {
    const e = await G.zustand({ frisch: true });
    expect(e.pruefungen.loeschbuch).toMatchObject({ stufe: "ok", an: false, bereit: true, eintraege: 0, gesperrtVorhersage: 0 });
    expect(await dateien(zustand).catch(() => [])).toEqual([]);
    expect(await laden().get(L.LOESCHBUCH_ANKER, { type: "json" })).toBeNull();
  });

  it("die Vorhersage wird zehn Minuten zwischengespeichert, danach neu gelesen", async () => {
    const raum = await raumAnlegen();
    await eintragen([{ art: "person", raum, mandantId: "m-a", personId: "m1" }]);
    L.loeschbuchVergessen();
    const a = await L.loeschbuchGesund(laden(), { ms: MS0 });
    expect(a).toMatchObject({ stufe: "ok", an: false, bereit: true, eintraege: 1 });
    await eintragen([{ art: "person", raum, mandantId: "m-a", personId: "m2" }]);
    expect((await L.loeschbuchGesund(laden(), { ms: MS0 + 9 * 60 * 1000 })).eintraege).toBe(1);
    expect((await L.loeschbuchGesund(laden(), { ms: MS0 + 10 * 60 * 1000 + 1 })).eintraege).toBe(2);
  });

  it("aus ist nie eine Warnung, auch wenn ein Einschalten Räume sperrte (Vorhersage nur in den Einzelheiten)", async () => {
    await alleMarkenWeg();
    const raum = await raumAnlegen();
    const buch = await L.loeschbuchGeprueft(laden());
    await laden().setJSON(L.LOESCHBUCH_STAND(raum), { id: buch.id, n: 99 });
    const g = await L.loeschbuchGesund(laden(), { ms: MS0 + 3_600_000 });
    expect(g).toMatchObject({ stufe: "ok", an: false, bereit: false, gesperrtVorhersage: 1 });
    expect(G.oeffentlich({ stufe: "ok", pruefungen: { loeschbuch: g } })).toEqual({ status: 200, inhalt: { status: "ok" } });
    await laden().delete(L.LOESCHBUCH_STAND(raum));
  });

  it("aus und Eintragen scheitert (Buch gehört nicht zur Ablage): Warnung mit Hinweis auf den Nachtrag, kein 503 nach außen", async () => {
    const anker = await laden().get(L.LOESCHBUCH_ANKER, { type: "json" });
    await laden().setJSON(L.LOESCHBUCH_ANKER, { id: "e".repeat(32) });
    try {
      await expect(L.loeschbuchGeprueft(laden())).rejects.toThrow();
      const g = await L.loeschbuchGesund(laden(), { ms: MS0 });
      expect(g).toMatchObject({ stufe: "warnung", an: false, ursachen: ["buch"] });
      expect(g.text).toContain("Nachtrag");
      expect(G.oeffentlich({ stufe: "warnung", pruefungen: { loeschbuch: g } })).toEqual({ status: 200, inhalt: { status: "warnung" } });
    } finally { await laden().setJSON(L.LOESCHBUCH_ANKER, anker); }
  });
});

describe("Vorschau und Einschaltfolge, ohne Löschweg", () => {
  it("der Schalter berührt den Löschweg nicht: Löschweg, Datenschutzlauf und Löschwirkung bleiben aus", async () => {
    const { loeschwegKontrolliertAn } = await import("../server/lib/schalter.mjs");
    const { LOESCHWIRKUNG_FREIGEGEBEN } = await import("../server/lib/regelregister.mjs");
    const vor = [loeschwegKontrolliertAn(), process.env.CENTRIC_DATENSCHUTZLAUF, process.env.CENTRIC_LOESCHWEG_KONTROLLIERT];
    an();
    const nach = [loeschwegKontrolliertAn(), process.env.CENTRIC_DATENSCHUTZLAUF, process.env.CENTRIC_LOESCHWEG_KONTROLLIERT];
    expect(nach).toEqual(vor);
    expect(nach).toEqual([false, undefined, undefined]);
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
  });

  it("unversehrter Betrieb: Vorschau 0, erster Start mit Schalter wendet nichts an, der Bestand bleibt bytegleich, kein Raum gesperrt", async () => {
    await raeumeLeeren();
    await alleMarkenWeg();
    const raum = await raumAnlegen({ m1Anonym: true, geraeumt: TAG });
    await eintragen([{ art: "person", raum, mandantId: "m-a", personId: "m1" },
      { art: "loeschlauf", raum, mandantId: "m-a", tag: TAG }]);
    const vorher = await lesen(raum);
    const dateienVorher = await dateien(zustand);
    const v = await L.anwendungsVorschau(laden());
    expect(v).toMatchObject({ buch: true, raeumeMitAenderung: 0, aenderungen: 0, konten: 0, nichtLesbar: 0 });
    expect(await dateien(zustand)).toEqual(dateienVorher);
    expect(await lesen(raum)).toBe(vorher);

    an();
    const start = await L.loeschbuchStart(laden());
    expect(start).toMatchObject({ an: true, gesperrt: 0 });
    expect(await lesen(raum)).toBe(vorher);
    expect(await laden().get(L.LOESCHBUCH_MARKEN_NEU, { type: "json" })).toEqual({ fassung: 1 });
  });

  it("Wiederherstellung (ältere Ablage): die Vorschau nennt die fehlenden Löschungen, der Start wendet sie an, ein zweiter Start nichts mehr", async () => {
    await raeumeLeeren();
    const raum = await raumAnlegen({ m1Anonym: false, geraeumt: "2026-11-01" });
    await eintragen([{ art: "person", raum, mandantId: "m-a", personId: "m1" },
      { art: "loeschlauf", raum, mandantId: "m-a", tag: TAG }]);
    const vorher = await lesen(raum);
    const v = await L.anwendungsVorschau(laden());
    expect(v).toMatchObject({ buch: true, raeumeMitAenderung: 1, nichtLesbar: 0 });
    expect(v.aenderungen).toBeGreaterThanOrEqual(2);
    expect(await lesen(raum)).toBe(vorher);   // nur gerechnet

    L.loeschbuchVergessen();
    an();
    const start = await L.loeschbuchStart(laden());
    expect(start).toMatchObject({ an: true, gesperrt: 0 });
    expect(start.angewandt).toBeGreaterThanOrEqual(2);
    expect(await istAnonym(raum, "m1")).toBe(true);
    expect(await istAnonym(raum, "m2")).toBe(false);
    aus();
    expect(await L.anwendungsVorschau(laden())).toMatchObject({ aenderungen: 0, raeumeMitAenderung: 0 });
    an();
    const zweiter = await L.loeschbuchStart(laden());
    expect(zweiter).toMatchObject({ an: true, gesperrt: 0, angewandt: 0 });
  });

  it("Rückweg: Schalter aus, Raum frei und nichts angewandt (das Buch wird weiter fortgeschrieben); erneut an wendet nach", async () => {
    const raum = await raumAnlegen({ m1Anonym: true });
    an();
    expect(await L.raumFreigabe(laden(), raum)).toMatchObject({ frei: true });
    aus();
    /* zurückgespielte ältere Ablage und eine neue Löschung bei ausgeschaltetem Schalter */
    await laden().delete(L.LOESCHBUCH_STAND(raum));
    await B.bestandSchreiben(laden(), raum, bestand(), { durch: "Pruefung" });
    await eintragen([{ art: "person", raum, mandantId: "m-a", personId: "m2" }]);
    expect(await L.raumFreigabe(laden(), raum)).toEqual({ frei: true, angewandt: 0 });
    expect(await istAnonym(raum, "m2")).toBe(false);
    expect(L.loeschbuchLage()).toEqual({ stufe: "ok" });
    an();
    expect(await L.raumFreigabe(laden(), raum)).toMatchObject({ frei: true });
    expect(await istAnonym(raum, "m2")).toBe(true);
  });
});

describe("Zustand mit älterem Buch zurückgespielt (Verankerung des Löschbuchs außerhalb der Ablage)", () => {
  it("Buch gekürzt: Raum nicht frei (buch-kuerzer), /gesund warnt, der Bestand wird nicht ausgeliefert; Rückführung hebt die Sperre auf", async () => {
    await alleMarkenWeg();
    const raum = await raumAnlegen();
    an();
    await eintragen([{ art: "person", raum, mandantId: "m-a", personId: "m1" }]);
    expect(await L.raumFreigabe(laden(), raum)).toMatchObject({ frei: true });
    const aelter = await readFile(buchDatei(), "utf8");
    await eintragen([{ art: "person", raum, mandantId: "m-a", personId: "m2" }]);
    expect(await L.raumFreigabe(laden(), raum)).toMatchObject({ frei: true });
    const aktuell = await readFile(buchDatei(), "utf8");
    expect(aktuell).not.toBe(aelter);

    /* der Zustand kommt mit dem älteren Buch zurück */
    await writeFile(buchDatei(), aelter);
    L.loeschbuchVergessen();
    expect(await L.raumFreigabe(laden(), raum)).toEqual({ frei: false, grund: "buch-kuerzer" });
    expect(await L.raumUrteil(laden(), raum)).toBe("nein");
    const g = await L.loeschbuchGesund(laden(), { ms: MS0 });
    expect(g).toMatchObject({ stufe: "warnung", an: true, ursachen: ["buch-kuerzer"], gesperrt: 1 });
    expect(JSON.stringify(g)).not.toContain(raum);
    expect((await G.zustand({ frisch: true })).pruefungen.loeschbuch).toMatchObject({ stufe: "warnung", gesperrt: 1 });
    expect(G.oeffentlich({ stufe: "warnung", pruefungen: { loeschbuch: g } })).toEqual({ status: 200, inhalt: { status: "warnung" } });

    /* Rückführung der letzten Kopie (hier: das aktuelle Buch) */
    await writeFile(buchDatei(), aktuell);
    L.loeschbuchVergessen();
    expect(await L.raumFreigabe(laden(), raum)).toMatchObject({ frei: true });
    expect(await L.loeschbuchGesund(laden(), { ms: MS0 })).toEqual({ stufe: "ok", an: true });
  });

  it("Buch verändert (falsches Siegel) oder fehlt: Raum nicht frei (buch), Warnung; ein Raum, der wieder frei wird, verlässt die Liste", async () => {
    const raum = await raumAnlegen();
    an();
    expect(await L.raumFreigabe(laden(), raum)).toMatchObject({ frei: true });
    const gut = await readFile(buchDatei(), "utf8");
    const bad = JSON.parse(gut);
    bad.eintraege = bad.eintraege.length ? bad.eintraege.slice(1) : bad.eintraege;
    bad.siegel = "0".repeat(64);
    await writeFile(buchDatei(), JSON.stringify(bad));
    L.loeschbuchVergessen();
    expect(await L.raumFreigabe(laden(), raum)).toEqual({ frei: false, grund: "buch" });
    expect(await L.loeschbuchGesund(laden(), { ms: MS0 })).toMatchObject({ stufe: "warnung", an: true, ursachen: ["buch"] });
    await rm(buchDatei());
    L.loeschbuchVergessen();
    expect(await L.raumFreigabe(laden(), raum)).toEqual({ frei: false, grund: "buch" });
    await writeFile(buchDatei(), gut);
    L.loeschbuchVergessen();
    expect(await L.raumFreigabe(laden(), raum)).toMatchObject({ frei: true });
    expect(await L.loeschbuchGesund(laden(), { ms: MS0 })).toEqual({ stufe: "ok", an: true });
  });

  it("ein gesperrter Raum sperrt nur sich: ein anderer Raum bleibt frei", async () => {
    const a = await raumAnlegen();
    const b = await raumAnlegen();
    an();
    expect(await L.raumFreigabe(laden(), a)).toMatchObject({ frei: true });
    expect(await L.raumFreigabe(laden(), b)).toMatchObject({ frei: true });
    const buch = await L.loeschbuchGeprueft(laden());
    await laden().setJSON(L.LOESCHBUCH_STAND(a), { id: buch.id, n: 99 });
    expect(await L.raumFreigabe(laden(), a)).toEqual({ frei: false, grund: "buch-kuerzer" });
    expect(await L.raumFreigabe(laden(), b)).toMatchObject({ frei: true });
    expect(await L.loeschbuchGesund(laden(), { ms: MS0 })).toMatchObject({ stufe: "warnung", gesperrt: 1 });
  });
});

describe("Werkzeug --pruefen nennt, was das Anwenden ändert", () => {
  it("unversehrt: Zeile mit 0, kein Hinweis, Ausgang 0; Wiederherstellungsfall: Zahl und Hinweis, nichts geschrieben", async () => {
    aus();
    await raeumeLeeren();
    await alleMarkenWeg();
    const r0 = await raumAnlegen({ m1Anonym: true, geraeumt: TAG });
    await eintragen([{ art: "person", raum: r0, mandantId: "m-a", personId: "m1" }]);
    const roh0 = await lesen(r0);
    const dateienVorher = await dateien(zustand);
    const o = cli("--pruefen");
    expect(o.stderr).toBe("");
    expect(o.stdout).toContain("Anwenden des Buchs ändert: 0 Löschung(en) in 0 Raum/Räumen, 0 Konto/Konten noch in der Ablage.");
    expect(o.stdout).not.toContain("HINWEIS");
    expect(o.status).toBe(0);
    expect(await dateien(zustand)).toEqual(dateienVorher);
    expect(await lesen(r0)).toBe(roh0);

    const r1 = await raumAnlegen({ m1Anonym: false });
    await eintragen([{ art: "person", raum: r1, mandantId: "m-a", personId: "m1" }]);
    const roh1 = await lesen(r1);
    const o1 = cli("--pruefen");
    expect(o1.stdout).toMatch(/ändert: [1-9]\d* Löschung\(en\) in [1-9]\d* Raum\/Räumen/);
    expect(o1.stdout).toContain("HINWEIS: Erwartet ist 0");
    expect(await lesen(r1)).toBe(roh1);
  });
});
