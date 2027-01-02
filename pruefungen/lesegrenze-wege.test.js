/* ==========================================================================
   Lesegrenzen für Kalender-Abrufe, Import und Anmeldung

   - Nachrangig (Kalender): hinter der Oberfläche, wenige zugleich, eigene Reihe.
   - Handler: Bei belegtem Budget 503 mit Retry-After — nichts widerrufen, nichts
     angelegt; eine Absage der Anmeldung zählt nicht als Fehlversuch.
   - Server: Große Rümpfe werden ohne bekannte Sitzung nicht eingelesen.
   Nur synthetische Daten, feste Uhr.
   Aufruf: npx vitest run pruefungen/lesegrenze-wege.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { aufbauen, adresse, WIRT } from "./hilfen/szenario.mjs";
import { serverStarten } from "./hilfen/port.mjs";

let Z, L, importHandler, VORGABE;
const MB = 1024 * 1024;
const RAUM = "lesegrenze-wege";
const GEHEIM = "geheim-nur-zum-pruefen-0123456789";
const h = (s) => createHash("sha256").update(s).digest("hex");

const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });

/** Das ganze Budget belegen (eine laufende Anfrage, deren Schätzung alles nimmt), kurze Wartezeiten. */
async function alles() {
  L.LESEGRENZE.heap = () => ({ heap_size_limit: 100 * MB, used_heap_size: 10 * MB });
  L.LESEGRENZE.warteMs = 20;
  L.LESEGRENZE.warteSchreibenMs = 20;
  return L.lesenBelegen(2 ** 50);
}

beforeAll(async () => {
  vi.useFakeTimers({ now: new Date("2026-11-14T09:00:00.000Z"), toFake: ["Date"] });   // zeit-ok: feste Uhr der Prüfung
  process.env.CENTRIC_IMPORT_AKTIV = "true";
  Z = await aufbauen("lesegrenze-wege");
  L = await import("../server/lib/lesegrenze.mjs");
  VORGABE = { ...L.LESEGRENZE };
  importHandler = (await import("../server/funktionen/import.mjs")).default;
  const e = await Z.B.bestandSchreiben(Z.laden(), RAUM, { version: 9, mandanten: [{ id: "m1", name: "Haus Probe", status: "aktiv",
    einheiten: [{ id: "e1" }], standorte: [], dienstarten: [], personen: [person("p_1", "leitung"), person("p_2", "mitarbeiter")],
    abweichungen: {}, abwesenheiten: [] }] }, { durch: "Prüfung" });
  expect(e.ok).toBe(true);
}, 60000);
afterEach(() => { L.lesegrenzeZuruecksetzen(); Object.assign(L.LESEGRENZE, VORGABE); });
afterAll(async () => { vi.useRealTimers(); delete process.env.CENTRIC_IMPORT_AKTIV; await Z.abbauen(); });

describe("Nachrangige Anfragen", () => {
  it("gehen hinter wartende Anfragen der Oberfläche, höchstens nachrangigMax zugleich", async () => {
    L.LESEGRENZE.heap = () => ({ heap_size_limit: 100 * MB, used_heap_size: 10 * MB });   // Budget 60 MB
    const lauf = await L.lesenBelegen(50 * MB, { sitzung: "l" });
    const folge = [];
    const feed = L.lesenBelegen(30 * MB, { sitzung: "f", nachrangig: true }).then((f) => { folge.push("feed"); return f; });
    const ui = L.lesenBelegen(50 * MB, { sitzung: "u" }).then((f) => { folge.push("ui"); return f; });
    await Promise.resolve();
    expect(folge).toEqual([]);
    lauf();
    const frei = await ui;
    expect(folge).toEqual(["ui"]);                     // der zuvor eingereihte Feed wartet
    frei();
    (await feed)();
    const a = await L.lesenBelegen(1, { sitzung: "a", nachrangig: true }), b = await L.lesenBelegen(1, { sitzung: "b", nachrangig: true });
    L.LESEGRENZE.warteMs = 20;
    await expect(L.lesenBelegen(1, { sitzung: "c", nachrangig: true })).rejects.toMatchObject({ code: "LESEN_BELEGT" });
    (await L.lesenBelegen(1, { sitzung: "u2" }))();    // die Oberfläche läuft daneben
    a(); b();
  });

  it("volle Reihe der Nachrangigen nimmt der Oberfläche keinen Platz", async () => {
    L.LESEGRENZE.heap = () => ({ heap_size_limit: 100 * MB, used_heap_size: 10 * MB });
    L.LESEGRENZE.nachrangigReiheMax = 1;
    L.LESEGRENZE.reiheMax = 1;
    const lauf = await L.lesenBelegen(2 ** 50, { sitzung: "l" });
    const feed = L.lesenBelegen(1, { sitzung: "f", nachrangig: true });
    await expect(L.lesenBelegen(1, { sitzung: "g", nachrangig: true })).rejects.toMatchObject({ code: "LESEN_BELEGT" });
    const ui = L.lesenBelegen(1, { sitzung: "u" });
    expect(L.lesegrenzeStand().wartend).toBe(2);
    lauf();
    (await ui)(); (await feed)();
  });
});

describe("Handler bei belegtem Budget", { timeout: 60000 }, () => {
  it("Kalender-Abruf: 503 mit Retry-After, der Feed bleibt und antwortet danach", async () => {
    await Z.laden().setJSON(`feed:${h(GEHEIM)}`, { bestand: RAUM, mandantId: "m1", personId: "p_2", seit: "2026-11-01T00:00:00.000Z" });
    const ruf = () => Z.kalender(new Request(`http://${WIRT}/kalender/feed/${GEHEIM}.ics`, { headers: { host: WIRT, "x-forwarded-for": "10.77.0.1" } }));
    const frei = await alles();
    const belegt = await ruf();
    expect(belegt.status).toBe(503);
    expect(Number(belegt.headers.get("retry-after"))).toBeGreaterThanOrEqual(60);
    frei();
    const gut = await ruf();
    expect(gut.status).toBe(200);
    expect(await gut.text()).toContain("BEGIN:VCALENDAR");
    expect(L.lesegrenzeStand()).toEqual({ laufend: 0, belegt: 0, wartend: 0 });
  });

  it("Anmeldung mit Zugangscode: 503 ohne Sitzung und ohne Fehlversuch; danach gelingt sie", async () => {
    const code = "PRUEF-LESE-0001";
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    await Z.K.kontoSchreiben(Z.laden(), ablageSchluessel(code), { rolle: "mitarbeiter", person: "p_2", bestand: RAUM,
      mandantId: "m1", betrieb: 0, name: "Zugang" });
    const ruf = () => Z.daten(new Request(`http://${WIRT}/api/anmelden`, { method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": "10.77.0.2" },
      body: JSON.stringify({ zugangscode: code }) }), {});
    const frei = await alles();
    /* Mehr Absagen als die Grenze der Fehlversuche je Herkunft (8). */
    for (let i = 0; i < 12; i++) {
      const a = await ruf();
      expect(a.status, `Versuch ${i + 1}`).toBe(503);
      expect(a.headers.get("retry-after")).toBeTruthy();
      expect((await a.json()).code).toBe("LESEN_BELEGT");
    }
    frei();
    const gut = await ruf();
    expect(gut.status).toBe(200);
    expect((await gut.json()).token).toBeTruthy();
    expect(L.lesegrenzeStand()).toEqual({ laufend: 0, belegt: 0, wartend: 0 });
  });

  it("Konto: Betriebsauswahl 503, danach 200; die Liste der Arbeitsbereiche ebenso", async () => {
    const { keks, raum } = await Z.arbeitsbereich(adresse("lg").split("@")[0]);
    let frei = await alles();
    const w = await Z.betriebOeffnen(keks, raum);
    expect(w.status).toBe(503);
    expect(w.antwort.headers.get("retry-after")).toBeTruthy();
    expect(w.token).toBeFalsy();
    const m = await Z.anfrageKonto({ pfad: "/api/account/mitgliedschaften", methode: "GET", keks });
    expect(m.status).toBe(503);
    frei();
    expect((await Z.betriebOeffnen(keks, raum)).status).toBe(200);
    const liste = await Z.anfrageKonto({ pfad: "/api/account/mitgliedschaften", methode: "GET", keks });
    expect(liste.daten.mitgliedschaften).toEqual([{ raum, name: "Haus Probe" }]);
    expect(L.lesegrenzeStand()).toEqual({ laufend: 0, belegt: 0, wartend: 0 });
  });

  it("Import und Kalender-Einrichtung: 503 mit Retry-After, danach wie bisher", async () => {
    const { token } = await Z.legacySitzung(RAUM);
    const imp = () => importHandler(new Request(`http://${WIRT}/api/import/analyse`, { method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${token}`,
        "x-forwarded-for": "10.77.0.3" }, body: JSON.stringify({ vorgang: "gibt-es-nicht" }) }));
    let frei = await alles();
    const a = await imp();
    expect(a.status).toBe(503);
    expect(a.headers.get("retry-after")).toBeTruthy();
    const k = await Z.bearer(Z.kalender, "/kalender/einrichten", token, { methode: "POST", rumpf: {} });
    expect(k.status).toBe(503);
    frei();
    expect((await imp()).status).toBe(404);
    expect(L.lesegrenzeStand()).toEqual({ laufend: 0, belegt: 0, wartend: 0 });
  });
});

describe("Server: große Rümpfe nur mit bekannter Sitzung", { timeout: 60000 }, () => {
  let kind, basis, statik, daten, token;
  beforeAll(async () => {
    statik = await mkdtemp(path.join(tmpdir(), "centric-lw-statik-"));
    daten = await mkdtemp(path.join(tmpdir(), "centric-lw-daten-"));
    await mkdir(path.join(statik, "assets"));
    await writeFile(path.join(statik, "index.html"), "<!doctype html><title>Probe</title>");
    ({ kind, basis } = await serverStarten({ cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."),
      env: { CENTRIC_STATIK: statik, CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien", NODE_ENV: "production",
        CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789", CENTRIC_IMPORT_AKTIV: "true" } }));
    token = "merkmal-nur-zum-pruefen";
    const vorher = process.env.CENTRIC_DATEN;
    process.env.CENTRIC_DATEN = daten;
    const sitzungen = Z.ablageArbeit();
    await sitzungen.setJSON(`sk:${h(token)}`, { bis: Number.MAX_SAFE_INTEGER });
    await sitzungen.setJSON(`skw:${h(token)}`, 1);
    process.env.CENTRIC_DATEN = vorher;
  }, 60000);
  afterAll(async () => {
    if (kind && kind.exitCode === null) kind.kill("SIGKILL");
    await rm(statik, { recursive: true, force: true });
    await rm(daten, { recursive: true, force: true });
  });
  const senden = async (weg, bytes, merkmal) => {
    const a = await fetch(`${basis}${weg}`, { method: "POST", body: Buffer.alloc(bytes, 0x20),
      headers: { "content-type": "application/json", origin: basis, ...(merkmal ? { authorization: `Bearer ${merkmal}` } : {}) } });
    return { status: a.status, d: await a.json().catch(() => ({})) };
  };

  it("ohne oder mit unbekanntem Merkmal: über 64 KB 401, darunter wie bisher; Konto-Wege über 16 KB 413", async () => {
    for (const weg of ["/api/anmelden", "/api/bestand", "/api/import/upload"]) {
      for (const merkmal of [null, "unbekannt"]) {
        const gross = await senden(weg, 64 * 1024 + 1, merkmal);
        expect(gross.status, weg).toBe(401);
        expect(gross.d.fehler).toBe("Nicht angemeldet.");
      }
    }
    /* Klein: Die Funktion wird erreicht (leerer Rumpf → Absage der Anmeldung selbst). */
    expect((await senden("/api/anmelden", 64 * 1024)).status).toBe(400);
    /* Strengere 16-KB-Grenzen (Konto, Registrierung, Selbststart): lehnen > 16 KB (inkl. > 64 KB) sofort mit 413 ab. */
    for (const weg of ["/api/account/anmelden", "/starten", "/api/registrierung"]) {
      expect((await senden(weg, 16 * 1024 + 1)).status, `${weg} 16KB+1`).toBe(413);
      expect((await senden(weg, 64 * 1024 + 1)).status, `${weg} 64KB+1`).toBe(413);
    }
    /* Mit bekanntem Eintrag liest der Server den großen Rumpf; die Grenze des Wegs gilt weiter. */
    expect((await senden("/api/bestand", 6 * MB + 1, token)).status).toBe(413);
    expect((await senden("/api/anmelden", 2 * MB, token)).status).toBe(400);
  });

  it("die Grenze ohne Sitzung gilt für jeden Weg; der Server bleibt erreichbar", async () => {
    for (const weg of ["/einrichten", "/lage", "/zustellung/abmelden", "/kalender/abo"]) {
      const gross = await senden(weg, 64 * 1024 + 1, null);
      expect(gross.status, weg).toBe(401);
    }
    expect((await fetch(`${basis}/gesund`)).status).toBe(200);
  });
});
