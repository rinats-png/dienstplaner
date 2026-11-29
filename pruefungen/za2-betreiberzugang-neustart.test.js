/* ==========================================================================
   Z-A2 (docs/acc45/vorlagen/K4-NEUSTART-NACHWEIS.md, Abschnitt 3) — Betreiberzugang nach dem Beiseitelegen von data/

   Beim V4-Neustart (Pfad 0) liegt data/ beiseite; Betreibercodes, Verwalterkonten und Faktoren gehen mit. Dieser Test
   spielt den Weg auf einer LEEREN Ablage unter NODE_ENV=production durch, mit den echten Handlern:

     Ursprungsschlüssel CENTRIC_ADMIN (ohne Faktor gesperrt) -> eigener Faktor -> Betreibercode anlegen
     -> Betreibercode ohne Faktor: keine Sitzung -> Faktor einrichten -> Anmeldung nur mit Code
     -> Wiederherstellungscode (gilt einmal) -> Code der alten Zeit (S-8) öffnet nichts.

   Die Einzelteile belegen auch betreiber-zweifaktor-pflicht.test.js; hier steht der Weg am Stück, ohne Abkürzung
   (kein direktes Schreiben der Konten), damit „leere Ablage -> erster Betreiber" als eigener Nachweis gilt.
   Sicherung: Eine leere Ablage mit gesetztem CENTRIC_ADMIN führt immer zu einem Zugang, nie in die Sackgasse.
   Werte (Schlüssel, Codes, Geheimnisse) entstehen im Test und stehen in keiner Ausgabe.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";

vi.setConfig({ testTimeout: 60_000 });

const WURZEL_REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";
const T0 = Date.UTC(2026, 10, 30, 9, 0, 15);
const PFEFFER = randomBytes(24).toString("hex");
const ADMIN = randomBytes(18).toString("hex");
let wurzel, daten, einrichten, schutz, laden;
let nr = 0;
let jetzt = T0;
const uhr = (ms) => { jetzt = ms; vi.setSystemTime(ms); };
const code = (b32) => hotp(base32Dekodieren(b32), schrittZu(jetzt));
const weiter = () => uhr(jetzt + 30_000);

const kopf = (extra = {}) => ({ host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json",
  "x-forwarded-for": `10.88.${Math.floor(++nr / 250)}.${nr % 250}`, ...extra });
const lesen = async (a) => { const roh = await a.text(); let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ } return { status: a.status, ...d }; };
const verwaltung = async (methode, pfad, rumpf, extra = {}) => lesen(await einrichten(new Request(`http://${WIRT}/einrichten${pfad}`, {
  method: methode, headers: kopf({ authorization: `Bearer ${ADMIN}`, ...extra }), body: rumpf ? JSON.stringify(rumpf) : undefined })));
const anmelden = async (rumpf) => lesen(await daten(new Request(`http://${WIRT}/api/anmelden`, {
  method: "POST", headers: kopf(), body: JSON.stringify(rumpf) }), {}));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  uhr(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-za2-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  process.env.CENTRIC_ADMIN = ADMIN;
  vi.stubEnv("NODE_ENV", "production");
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  schutz.GRENZEN.anmelden = { ...schutz.GRENZEN.anmelden, versuche: 100000 };
  schutz.WEITERE.anmelden = { ziel: { versuche: 100000, fenster: 300 }, gesamt: { versuche: 100000, fenster: 300 } };
  schutz.NOTGRENZEN.anmelden = { versuche: 100000, fenster: 300, gesamt: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  einrichten = (await import("../server/funktionen/einrichten.mjs")).default;
});
afterAll(async () => {
  delete process.env.CENTRIC_ADMIN;
  vi.unstubAllEnvs();
  vi.useRealTimers();
  await rm(wurzel, { recursive: true, force: true });
});

describe("Z-A2: leere Ablage -> erster Betreiberzugang unter NODE_ENV=production", () => {
  /** @type {{geheimnis: string, wiederherstellung: string[]}} */ let verw;
  /** @type {{zugangscode: string, geheimnis: string, wiederherstellung: string[]}} */ let betr;
  const ALT = "ALTE-ZEIT-CODE";

  it("Ursprungsschlüssel ohne Faktor: keine Verwaltung, kein Betreibercode (Pflicht greift, kein Umgehen)", async () => {
    expect((await laden().list({ prefix: "verwalter:" })).blobs).toHaveLength(0);       // die Ablage ist leer
    const u = await verwaltung("GET", "/umgebung");
    expect(u.status).toBe(403);
    expect(u.zweifaktor).toBe("einrichten");
    const b = await verwaltung("POST", "", { name: "Betreiber", bestand: "betreiber-v4", rolle: "betreiber", person: null, betrieb: 0 });
    expect(b.status).toBe(403);
    expect(b.zugangscode).toBeUndefined();
  });

  it("Ursprungsschlüssel richtet SEINEN Faktor ein (Geheimnis und zehn Wiederherstellungscodes, je einmal)", async () => {
    const g = await verwaltung("POST", "/zweifaktor", { aktion: "beginnen" });
    expect(g.status).toBe(200);
    expect(g.geheimnis).toMatch(/^[A-Z2-7]{32}$/);
    const f = await verwaltung("POST", "/zweifaktor", { aktion: "bestaetigen", zweifaktor: code(g.geheimnis) });
    expect(f.status).toBe(200);
    expect(f.wiederherstellung).toHaveLength(10);
    verw = { geheimnis: g.geheimnis, wiederherstellung: f.wiederherstellung };
    expect((await verwaltung("GET", "/umgebung")).status).toBe(401);                    // ohne Code jetzt gesperrt
  });

  it("Betreibercode anlegen: mit Code aus der App; der Umgebungsbericht nennt nur ja/nein", async () => {
    weiter();
    const b = await verwaltung("POST", "", { name: "Betreiber", bestand: "betreiber-v4", rolle: "betreiber", person: null, betrieb: 0,
      zweifaktor: code(verw.geheimnis) });
    expect(b.status).toBe(200);
    expect(b.zugangscode).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    betr = { zugangscode: b.zugangscode, geheimnis: "", wiederherstellung: [] };
    weiter();
    const um = await verwaltung("GET", "/umgebung", undefined, { "x-centric-zweifaktor": code(verw.geheimnis) });
    expect(um.status).toBe(200);
    expect(um.umgebung).toMatchObject({ pfeffer: true, ursprungsschluessel: true, zweifaktorPflicht: true });
    expect(JSON.stringify(um)).not.toContain(ADMIN);
    expect(JSON.stringify(um)).not.toContain(PFEFFER);
  });

  it("Benanntes Verwalterkonto (V-Schlüssel): nur mit frischem Code anlegbar; der neue Schlüssel braucht selbst einen Faktor", async () => {
    weiter();
    const ohne = await verwaltung("POST", "/verwalter", { neuerName: "Probe Betreiber", tage: 30 });
    expect(ohne.status).toBe(401);                               // Anlegen verlangt einen frischen Code, keinen Nachweis
    const v = await verwaltung("POST", "/verwalter", { neuerName: "Probe Betreiber", tage: 30, zweifaktor: code(verw.geheimnis) });
    expect(v.status).toBe(200);
    expect(v.schluessel).toMatch(/^V-/);
    const probe = await lesen(await einrichten(new Request(`http://${WIRT}/einrichten/uebersicht?bestand=betreiber-v4`, {
      headers: kopf({ authorization: `Bearer ${v.schluessel}` }) })));
    expect(probe.status).toBe(403);                              // ohne eigenen Faktor keine Verwaltung (Pflicht in production)
    expect(probe.zweifaktor).toBe("einrichten");
  });

  it("Betreibercode ohne Faktor: 403, keine Sitzung; dann Faktor einrichten wie die Anmeldemaske (zweifaktorAktion)", async () => {
    const ohne = await anmelden({ zugangscode: betr.zugangscode });
    expect(ohne.status).toBe(403);
    expect(ohne.zweifaktor).toBe("einrichten");
    expect(ohne.token).toBeUndefined();
    const g = await anmelden({ zugangscode: betr.zugangscode, zweifaktorAktion: "beginnen" });
    expect(g.status).toBe(200);
    expect(g.token).toBeUndefined();
    weiter();
    const f = await anmelden({ zugangscode: betr.zugangscode, zweifaktorAktion: "bestaetigen", zweifaktor: code(g.geheimnis) });
    expect(f.status).toBe(200);
    expect(f.wiederherstellung).toHaveLength(10);
    betr = { ...betr, geheimnis: g.geheimnis, wiederherstellung: f.wiederherstellung };
  });

  it("Anmeldung nur mit Faktor: ohne Code 401, falscher Code 401, Code aus der App 200 mit tragender Sitzung", async () => {
    expect((await anmelden({ zugangscode: betr.zugangscode })).status).toBe(401);
    const falsch = await anmelden({ zugangscode: betr.zugangscode, zweifaktor: "000000" });
    expect(falsch.status).toBe(401);
    expect(falsch.token).toBeUndefined();
    weiter();
    const mit = await anmelden({ zugangscode: betr.zugangscode, zweifaktor: code(betr.geheimnis) });
    expect(mit.status).toBe(200);
    expect(mit.token).toBeTruthy();
    const sitz = await daten(new Request(`http://${WIRT}/api/zugaenge-uebersicht?bestand=betreiber-v4`, {
      headers: kopf({ authorization: `Bearer ${mit.token}` }) }), {});
    expect(sitz.status).toBe(200);
  });

  it("Wiederherstellungscode: öffnet einmal, danach 401; die Anmeldung verbraucht sonst keinen", async () => {
    const eins = await anmelden({ zugangscode: betr.zugangscode, zweifaktor: betr.wiederherstellung[0] });
    expect(eins.status).toBe(200);
    expect(eins.token).toBeTruthy();
    const nochmal = await anmelden({ zugangscode: betr.zugangscode, zweifaktor: betr.wiederherstellung[0] });
    expect(nochmal.status).toBe(401);
    expect(nochmal.token).toBeUndefined();
    const stand = await anmelden({ zugangscode: betr.zugangscode, zweifaktorAktion: "stand", zweifaktor: betr.wiederherstellung[1] });
    expect(stand).toMatchObject({ status: 200, aktiv: true, wiederherstellungUebrig: 9 });
  });

  it("S-8: ein Betreibercode der alten Zeit (nicht in der neuen Ablage) öffnet nichts und richtet nichts ein", async () => {
    const a = await anmelden({ zugangscode: ALT });
    expect(a.status).toBe(401);
    expect(a.token).toBeUndefined();
    const b = await anmelden({ zugangscode: ALT, zweifaktorAktion: "beginnen" });
    expect(b.status).not.toBe(200);
    expect(b.geheimnis).toBeUndefined();
    const v = await lesen(await einrichten(new Request(`http://${WIRT}/einrichten/zweifaktor`, {
      headers: kopf({ authorization: `Bearer ${ALT}` }) })));
    expect(v.status).toBe(401);
  });

  it("Ablage und Antworten tragen weder Schlüssel noch Betreibercode im Klartext (nur Prüfsummen)", async () => {
    const alle = async (d) => {
      const { readdir } = await import("node:fs/promises");
      let t = "";
      for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) t += await alle(p);
        else t += await readFile(p, "utf8").catch(() => "");
      }
      return t;
    };
    const text = await alle(wurzel);
    for (const w of [ADMIN, betr.zugangscode, betr.geheimnis, verw.geheimnis, ...betr.wiederherstellung.slice(0, 2)])
      expect(text.includes(w), "Klartext in der Ablage").toBe(false);
  });
});

describe("Z-A2: Hinweis in der Oberfläche", () => {
  it("der einzige Einrichtungsweg vor der ersten Anmeldung nennt auch den Betreibercode", async () => {
    /* Die Betreiberkonsole selbst ist erst nach der Anmeldung erreichbar, die in production den Faktor verlangt. Der Weg
       zum ersten Faktor eines Betreibercodes ist deshalb die gewöhnliche Anmeldemaske (src/main.jsx: „Zweiten Faktor
       einrichten oder verwalten“, nur ohne „Betreiberkonsole"). Ihr Feldhinweis darf den Betreiber nicht ausschließen. */
    const q = await readFile(path.join(WURZEL_REPO, "src", "betreiber-2fa.jsx"), "utf8");
    const i = q.indexOf("Zweiter Faktor für deinen Zugangscode");
    expect(i).toBeGreaterThan(0);
    const hinweis = q.slice(i, i + 400);
    expect(hinweis).toMatch(/Betreiber/);
    const m = await readFile(path.join(WURZEL_REPO, "src", "main.jsx"), "utf8");
    expect(m).toMatch(/Zweiten Faktor einrichten oder verwalten/);
  });
});
