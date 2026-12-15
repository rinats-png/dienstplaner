/* ==========================================================================
   RÜCKSPRUNG DES WIDERRUFSTANDS — FAIL-CLOSED (P0, Betreiberentscheidung 3 vom 15.12.2026)
   Wird ein älterer Stand der Widerrufbücher erkannt (laufend, beim Start gegen den Höchststand, gegen die Statuskopie
   des Jobs) oder ist er nach einer Wiederherstellung über die Marke nicht ausgeschlossen, gilt kein Zugang außer dem
   Betreiberzugang: Codes, Konten und bestehende Sitzungen 503, auch nach Neustart. Nichts wird widerrufen. Aufgehoben
   wird die Sperre nur mit `widerrufstand-freigeben`, wenn die Bücher nachweislich jede Referenz enthalten.
   Echte Serverprozesse, echtes Werkzeug, nur synthetische Daten.
   ========================================================================== */
// zeit-ok: echte Serverprozesse und Sicherungsstempel laufen auf der echten Uhr; alle fachlichen Daten sind davon unabhängig.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { aufbauen, adresse, GUT } from "./hilfen/szenario.mjs";
import { serverStarten } from "./hilfen/port.mjs";

const LIMIT = 300000;
const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BUECHER = ["zugang-widerrufe.json", "konto-widerrufe.json"];
const SPERRE = "widerrufstand-sperre.json";
const REFERENZ = "widerrufstand-sperre-referenz";

/* Nach den Widerrufen, mit aktuellem Stand: Leitung und ihre Sitzung gelten, Widerrufenes nicht. */
const AKTUELL = { leitung: 200, sitzung: 200, widerrufen: 403, konto: 403 };
/* Sperre nach Rücksprung: nichts gilt (503), auch nicht die bestehende Sitzung. */
const GESPERRT = { leitung: 503, sitzung: 503, widerrufen: 503, konto: 503 };

let Z, T;
const L = {};
let naechste = 0;
const neuerOrdner = async (was) => { const d = path.join(T, `${was}-${++naechste}`); await mkdir(d, { recursive: true }); return d; };
const kopieVon = async (von, was) => { const d = await neuerOrdner(was); await cp(von, d, { recursive: true }); return d; };
const kopie = (x) => JSON.parse(JSON.stringify(x));

async function buecherKopie(von, was = "buecher") {
  const d = await neuerOrdner(was);
  for (const b of BUECHER) await cp(path.join(von, b), path.join(d, b));
  return d;
}

function werkzeug(...args) {
  const r = spawnSync(process.execPath, ["werkzeug/ablage-sicherung.mjs", ...args], { cwd: WURZEL, encoding: "utf8",
    env: { ...process.env, CENTRIC_DATEN: "", CENTRIC_ZUSTAND: "" }, timeout: 60000 });
  return { code: r.status, text: `${r.stdout}${r.stderr}` };
}

async function mitServer(daten, zustand, arbeit, env = {}) {
  const s = await serverStarten({ cwd: WURZEL, wartenMs: 60000, env: { CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: zustand,
    NODE_ENV: "production", CENTRIC_ADMIN: "p0r-pruefung-geheim", CENTRIC_AUFRAEUMEN: "aus", CENTRIC_UEBERWACHUNG: "aus",
    CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: undefined, ...env } });
  try { return await arbeit(s); }
  finally {
    const aus = new Promise((ok) => (s.kind.exitCode !== null ? ok(undefined) : s.kind.once("exit", ok)));
    s.kind.kill("SIGTERM");
    await aus;
  }
}

async function ruf(s, pfad, { rumpf = null, token = null, keks = null } = {}) {
  const kopf = {};
  if (rumpf) Object.assign(kopf, { "content-type": "application/json", origin: s.basis });
  if (token) kopf.authorization = `Bearer ${token}`;
  if (keks) kopf.cookie = keks;
  const r = await fetch(`${s.basis}${pfad}`, { method: rumpf ? "POST" : "GET", headers: kopf, ...(rumpf ? { body: JSON.stringify(rumpf) } : {}) });
  const text = await r.text();
  let daten = null;
  try { daten = JSON.parse(text); } catch { /* kein JSON */ }
  return { status: r.status, daten, keks: String(r.headers.get("set-cookie") || "").split(";")[0] };
}

async function konto(s) {
  const a = await ruf(s, "/api/account/anmelden", { rumpf: { email: L.email, passwort: GUT } });
  if (a.status !== 200) return a.status;
  return (await ruf(s, "/api/account/betrieb", { rumpf: { raum: L.raum }, keks: a.keks })).status;
}

/** Die bestehende Sitzung zuerst (eine Anmeldung danach liest das Buch neu). */
async function proben(s) {
  const sitzung = (await ruf(s, "/api/bestand", { token: L.sitzung })).status;
  return {
    leitung: (await ruf(s, "/api/anmelden", { rumpf: { zugangscode: L.leitung } })).status,
    sitzung,
    widerrufen: (await ruf(s, "/api/anmelden", { rumpf: { zugangscode: L.widerrufen } })).status,
    konto: await konto(s),
  };
}

async function gesund(s) {
  const aussen = await ruf(s, "/gesund");
  const d = (await ruf(s, "/gesund?detail=1")).daten.pruefungen;
  return { status: aussen.daten.status, widerrufbuch: d.widerrufbuch.stufe, kontowiderrufbuch: d.kontowiderrufbuch.stufe,
    text: `${d.widerrufbuch.text || ""} | ${d.kontowiderrufbuch.text || ""}` };
}

async function statusMount(buecher) {
  const d = await neuerOrdner("status");
  await mkdir(path.join(d, "widerrufbuch-letzte"));
  for (const b of BUECHER) await cp(path.join(buecher, b), path.join(d, "widerrufbuch-letzte", b));
  const jetzt = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  await writeFile(path.join(d, "widerrufbuch-status.json"),
    JSON.stringify({ art: "widerrufbuch", ergebnis: "ok", zeit: jetzt, letzte_erfolgreiche: jetzt }));
  return { CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: path.join(d, "widerrufbuch-status.json") };
}

const marke = (zustand) => /marke=([0-9a-f]{24})/.exec(werkzeug("widerrufstand", "--zustand", zustand).text)?.[1];
const freigeben = (z, d, ...mehr) => werkzeug("widerrufstand-freigeben", "--zustand", z, "--daten", d, "--aktenzeichen", "PRUEF-P0R-1",
  "--ohne-serverpruefung", ...mehr);
const vereinen = (z, d, kopieOrdner) => werkzeug("widerrufbuch-vereinen", "--zustand", z, "--kopie", kopieOrdner, "--daten", d,
  "--ohne-serverpruefung");
const hoechststandDa = async (daten) => (await readdir(path.join(daten, "centric")).catch(() => []))
  .some((x) => decodeURIComponent(x).startsWith("widerrufbuch:hoechststand"));
const lage = async (daten, buecher) => [await kopieVon(daten, "daten"), await kopieVon(buecher, "zustand")];

async function neuerServer(sicherung, buecher, ...mehr) {
  const daten = await neuerOrdner("neu-daten"), zustand = await neuerOrdner("neu-zustand");
  const r = werkzeug("wiederherstellen", "--sicherung", sicherung, "--ziel", daten, "--zustand", zustand,
    "--ohne-serverpruefung", "--widerrufbuch-kopie", buecher, ...mehr);
  return { ...r, daten, zustand };
}

beforeAll(async () => {
  Z = await aufbauen("p0r");
  T = await mkdtemp(path.join(tmpdir(), "centric-p0r-pruefung-"));
  const S = await import("../server/lib/widerrufbuch.mjs");
  const KB = await import("../server/lib/kontowiderrufbuch.mjs");
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  const zustand = `${Z.wurzel}-zustand`;

  const l = await Z.arbeitsbereich("p0r", { rolle: "leitung" });
  L.raum = l.raum;
  const g = await Z.bearer(Z.daten, "/api/bestand", l.token);
  const b = kopie(g.daten.bestand);
  b.mandanten[0].personen.push({ ...kopie(b.mandanten[0].personen.find((p) => p.id === "p_2")), id: "p_4", vorname: "Ali", nachname: "Probe" });
  const w = await Z.bearer(Z.daten, "/api/bestand", l.token, { methode: "PUT", rumpf: { bestand: b, etag: g.daten.etag } });
  expect(w.status, JSON.stringify(w.daten)).toBe(200);
  const code = async (name, felder) => {
    const c = `p0r-pruefung-${name}-code-1846`;
    await kontoSchreiben(Z.laden(), ablageSchluessel(c), { name, bestand: l.raum, betrieb: 0, mandantId: "m1", ...felder });
    return c;
  };
  L.leitung = await code("leitung", { rolle: "leitung", person: "p_1" });
  L.widerrufen = await code("widerrufen", { rolle: "mitarbeiter", person: "p_2" });
  L.email = adresse("p0r-ma");
  const k = await Z.kontoAnlegen(L.email);
  await Z.mitgliedAnlegen(k.id, l.raum, "mitarbeiter", "p_4");
  await S.widerrufbuchStart(Z.laden());
  await KB.kontobuchStart(Z.laden());
  const a = await Z.bearer(Z.daten, "/api/anmelden", null, { methode: "POST", rumpf: { zugangscode: L.leitung } });
  expect(a.status, JSON.stringify(a.daten)).toBe(200);
  L.sitzung = a.daten.token;

  const sichern = async () => {
    const ziel = await neuerOrdner("sicherungen");
    const r = werkzeug("sichern", "--quelle", Z.wurzel, "--ziel", ziel, "--ruhe", "0");
    expect(r.code, r.text).toBe(0);
    return path.join(ziel, (await readdir(ziel)).filter((n) => !n.startsWith("."))[0]);
  };
  /* Stand 0 — VOR den Widerrufen. */
  L.daten0 = await kopieVon(Z.wurzel, "daten0");
  L.buecher0 = await buecherKopie(zustand, "buecher0");
  L.sicherung0 = await sichern();
  L.marke0 = marke(zustand);

  const sperren = await Z.bearer(Z.daten, "/api/zugang-sperren", l.token, { methode: "POST", rumpf: { code: L.widerrufen } });
  expect(sperren.status, JSON.stringify(sperren.daten)).toBe(200);
  expect((await Z.A.mitgliedschaftEntziehen(Z.laden(), k.id, l.raum)).ok).toBe(true);

  /* Stand 1 — NACH den Widerrufen. Ein Serverlauf vermerkt den Höchststand in der Ablage (wie im Betrieb). */
  L.buecher1 = await buecherKopie(zustand, "buecher1");
  L.sicherung1 = await sichern();
  L.marke1 = marke(zustand);
  const [d1, z1] = [await kopieVon(Z.wurzel, "daten1"), await kopieVon(L.buecher1, "zustand1")];
  await mitServer(d1, z1, async (s) => {
    expect(await proben(s), s.log()).toEqual(AKTUELL);
    /* Höchststand abwarten (ohne Behauptung: der Stand vor der Korrektur schreibt ihn nicht, siehe Fall 1 beim Start). */
    for (let i = 0; i < 100 && !(await hoechststandDa(d1)); i++) await new Promise((ok) => setTimeout(ok, 100));
  });
  L.daten1 = d1;
  L.zustand1 = z1;
}, LIMIT);
afterAll(async () => {
  await Z.abbauen();
  await rm(T, { recursive: true, force: true });
});

describe("Kontrolle", () => {
  it("aktueller Stand: Widerrufenes zu, Leitung und Sitzung offen, keine Sperre", async () => {
    const [d, z] = await lage(L.daten1, L.zustand1);
    await mitServer(d, z, async (s) => {
      expect(await proben(s), s.log()).toEqual(AKTUELL);
      expect(s.log()).not.toMatch(/ALARM Widerrufstand/);
    });
    expect(existsSync(path.join(z, SPERRE))).toBe(false);
  }, LIMIT);
});

describe("Fall 1: älteres Buch im laufenden Betrieb zurückgelegt", () => {
  it("sperrt alles außer dem Betreiber (auch die Sitzung), hält die Sperre fest, Neustart hebt sie nicht auf; Freigabe nur nach Vereinigung", async () => {
    const [d, z] = await lage(L.daten1, L.zustand1);
    await mitServer(d, z, async (s) => {
      expect(await proben(s), s.log()).toEqual(AKTUELL);
      for (const b of BUECHER) await cp(path.join(L.buecher0, b), path.join(z, b));
      await expect.poll(() => proben(s), { timeout: 70000, interval: 1000 }).toEqual(GESPERRT);
      expect(s.log()).toMatch(/ALARM Widerrufstand: Rücksprung erkannt/);
      /* /gesund hält sein Ergebnis kurz vor. */
      await expect.poll(async () => { const g = await gesund(s); return [g.status, g.widerrufbuch, g.kontowiderrufbuch]; },
        { timeout: 90000, interval: 1000 }).toEqual(["warnung", "warnung", "warnung"]);
      expect((await gesund(s)).text).toMatch(/Rücksprung des Widerrufstands/);
      await expect.poll(() => existsSync(path.join(z, SPERRE)), { timeout: 10000 }).toBe(true);
    });
    const sperre = JSON.parse(await readFile(path.join(z, SPERRE), "utf8"));
    expect(sperre.freigabe).toBeUndefined();
    expect(sperre.erkennungen[0]).toMatchObject({ quelle: "laufend" });
    expect(existsSync(path.join(z, REFERENZ))).toBe(true);
    /* Keine Massenwiderrufung: Die Ablage ist unverändert, die Sperre liegt allein im Tor. */
    await mitServer(d, z, async (s) => {
      expect(await proben(s), s.log()).toEqual(GESPERRT);
      expect(s.log()).toMatch(/Sperre nach Rücksprung besteht fort/);
    });
    /* Wiederherstellung aus der festgehaltenen Referenz (vereinen; die Freigabe prüft, dass sie ganz enthalten ist). */
    let r = vereinen(z, d, path.join(z, REFERENZ));
    expect(r.code, r.text).toBe(0);
    r = freigeben(z, d);
    expect([r.code, /ergebnis=freigegeben/.test(r.text)], r.text).toEqual([0, true]);
    expect(await readFile(path.join(z, "widerrufstand-protokoll.jsonl"), "utf8")).toMatch(/"befehl":"widerrufstand-freigeben".*"aktenzeichen":"PRUEF-P0R-1"/);
    await mitServer(d, z, async (s) => {
      expect(await proben(s), s.log()).toEqual(AKTUELL);
    });
  }, LIMIT);
});

describe("Fall 1: älteres Buch bei stehendem Server (Höchststand in der Ablage)", () => {
  it("Start erkennt den Rücksprung und sperrt; Freigabe nur mit Kopie, die vollständig enthalten ist", async () => {
    const [d, z] = await lage(L.daten1, L.buecher0);
    await mitServer(d, z, async (s) => {
      expect(await proben(s), s.log()).toEqual(GESPERRT);
      expect(s.log()).toMatch(/ALARM Widerrufstand: .*Quelle hoechststand/);
    });
    /* Ohne Kopie: abgewiesen (zum Höchststand gibt es keine Referenz). */
    let r = freigeben(z, d);
    expect([r.code, /keine vollständige Referenz/.test(r.text)], r.text).toEqual([2, true]);
    /* Der Start hat aus der (aktuellen) Ablage nachgesammelt: Die aktuelle Kopie ist vollständig enthalten. */
    r = freigeben(z, d, "--kopie", L.buecher1);
    expect([r.code, /ergebnis=freigegeben/.test(r.text)], r.text).toEqual([0, true]);
    await mitServer(d, z, async (s) => {
      expect(await proben(s), s.log()).toEqual(AKTUELL);
    });
  }, LIMIT);

  it("unlesbare Sperrdatei: gesperrt (fail-closed)", async () => {
    const [d, z] = await lage(L.daten1, L.zustand1);
    await writeFile(path.join(z, SPERRE), "{kaputt");
    await mitServer(d, z, async (s) => {
      expect(await proben(s), s.log()).toEqual(GESPERRT);
    });
  }, LIMIT);
});

describe("Fall 2: älteres Buch UND ältere Daten", () => {
  it("mit Statuskopie des Jobs erkannt: Codes und Konten bleiben NICHT offen (W-2)", async () => {
    const [d, z] = await lage(L.daten0, L.buecher0);
    await mitServer(d, z, async (s) => {
      const p = await proben(s);
      expect([p.leitung, p.widerrufen, p.konto], s.log()).toEqual([503, 503, 503]);
      expect(s.log()).toMatch(/ALARM Widerrufstand: .*Quelle letzte-kopie/);
    }, await statusMount(L.buecher1));
  }, LIMIT);

  it("Grenze: ohne jede äußere Referenz nicht erkennbar (dokumentiert, stabil/p0-ruecksprung.md)", async () => {
    const [d, z] = await lage(L.daten0, L.buecher0);
    await mitServer(d, z, async (s) => {
      expect((await proben(s)).widerrufen, s.log()).toBe(200);
    });
  }, LIMIT);
});

describe("Fall 4: Wiederherstellung über die Marke", () => {
  it("VOR dem Widerruf festgehaltene Marke: zurückgespielt, aber gesperrt; Freigabe erst nach Vereinigung mit der jüngeren Kopie", async () => {
    const n = await neuerServer(L.sicherung0, L.buecher0, "--widerrufstand", L.marke0);
    expect([n.code, /GESPERRT/.test(n.text)], n.text).toEqual([0, true]);
    await mitServer(n.daten, n.zustand, async (s) => {
      const p = await proben(s);
      expect([p.leitung, p.widerrufen, p.konto], s.log()).toEqual([503, 503, 503]);
    });
    let r = freigeben(n.zustand, n.daten, "--kopie", L.buecher0);
    expect([r.code, /Höchststand fehlt in Ablage und Zustand/.test(r.text)], r.text).toEqual([2, true]);
    r = freigeben(n.zustand, n.daten, "--ohne-hoechststand");
    expect([r.code, /keine vollständige Referenz/.test(r.text)], r.text).toEqual([2, true]);
    r = freigeben(n.zustand, n.daten, "--kopie", L.buecher1, "--ohne-hoechststand");
    expect([r.code, /fehlen in/.test(r.text)], r.text).toEqual([2, true]);
    expect(vereinen(n.zustand, n.daten, L.buecher1).code).toBe(0);
    r = freigeben(n.zustand, n.daten, "--kopie", L.buecher1, "--ohne-hoechststand");
    expect(r.code, r.text).toBe(0);
    await mitServer(n.daten, n.zustand, async (s) => {
      const p = await proben(s);
      expect([p.leitung, p.widerrufen, p.konto], s.log()).toEqual([200, 403, 403]);
    });
  }, LIMIT);

  it("aktuelle Marke: ebenfalls gesperrt bis zur Freigabe mit der jüngsten Kopie", async () => {
    const n = await neuerServer(L.sicherung1, L.buecher1, "--widerrufstand", L.marke1);
    expect(n.code, n.text).toBe(0);
    await mitServer(n.daten, n.zustand, async (s) => {
      expect((await proben(s)).leitung, s.log()).toBe(503);
    });
    /* Neuer Zustand, Sicherung ohne Höchststand: an beiden Orten keiner — nur bewusst (Review B1). */
    let r = freigeben(n.zustand, n.daten, "--kopie", L.buecher1);
    expect([r.code, /Höchststand fehlt in Ablage und Zustand/.test(r.text)], r.text).toEqual([2, true]);
    r = freigeben(n.zustand, n.daten, "--kopie", L.buecher1, "--ohne-hoechststand");
    expect(r.code, r.text).toBe(0);
    await mitServer(n.daten, n.zustand, async (s) => {
      const p = await proben(s);
      expect([p.leitung, p.widerrufen, p.konto], s.log()).toEqual([200, 403, 403]);
    });
  }, LIMIT);
});

/* ==========================================================================
   Auflagen aus dem unabhängigen Review (stabil/review-p0r.md, B1–B4, H3)
   ========================================================================== */
/** Datei eines Ablageschlüssels im Ordner centric/ (Namen sind kodiert). */
async function ablageDatei(daten, schluessel) {
  const n = (await readdir(path.join(daten, "centric")).catch(() => [])).find((x) => decodeURIComponent(x) === `${schluessel}.json`
    || decodeURIComponent(x).startsWith(`${schluessel}.`));
  return n ? path.join(daten, "centric", n) : null;
}
const ohneDaten = (z, ...mehr) => werkzeug("widerrufstand-freigeben", "--zustand", z, "--aktenzeichen", "PRUEF-P0R-2",
  "--ohne-serverpruefung", ...mehr);
/** Aktueller Datenstand, aktueller Zustand (mit Spiegel des Höchststands), aber die Bücher von vor den Widerrufen. */
async function altesBuchImZustand() {
  const [d, z] = await lage(L.daten1, L.zustand1);
  for (const b of BUECHER) await cp(path.join(L.buecher0, b), path.join(z, b));
  return [d, z];
}

describe("Review B1: Freigabe öffnet nie bei unvollständigen Angaben", () => {
  it("leerer oder fremder --daten-Ordner, fehlendes --daten, fehlender Anker, unlesbarer Höchststand: abgewiesen; nur der richtige Ordner gibt frei", async () => {
    const [d, z] = await lage(L.daten1, L.buecher0);
    await mitServer(d, z, async (s) => { expect(await proben(s), s.log()).toEqual(GESPERRT); });
    const offen = async () => JSON.parse(await readFile(path.join(z, SPERRE), "utf8")).freigabe === undefined;
    const leer = await neuerOrdner("leer");
    let r = freigeben(z, leer, "--kopie", L.buecher1);
    expect(r.code, r.text).toBe(2);
    r = freigeben(z, L.daten0, "--kopie", L.buecher1);                 // andere Ablage desselben Betriebs (älter)
    expect(r.code, r.text).toBe(2);
    r = ohneDaten(z, "--kopie", L.buecher1);                            // kein --daten, CENTRIC_DATEN leer: nie /data
    expect(r.code, r.text).toBe(2);
    expect(r.text).toMatch(/--daten/);
    /* Anker fehlt. */
    const d2 = await kopieVon(d, "daten-ohne-anker");
    await rm(await ablageDatei(d2, "kontowiderrufbuch:anker"));
    r = freigeben(z, d2, "--kopie", L.buecher1);
    expect(r.code, r.text).toBe(2);
    /* Höchststand unlesbar. */
    const d3 = await kopieVon(d, "daten-hoechst-kaputt");
    await writeFile(await ablageDatei(d3, "widerrufbuch:hoechststand"), "{kaputt");
    r = freigeben(z, d3, "--kopie", L.buecher1);
    expect(r.code, r.text).toBe(2);
    expect(await offen()).toBe(true);
    r = freigeben(z, d, "--kopie", L.buecher1);
    expect(r.code, r.text).toBe(0);
  }, LIMIT);
});

describe("Review B2: Höchststand unlesbar oder gelöscht", () => {
  it("unlesbar in der Ablage: gesperrt (nicht prüfbar)", async () => {
    const [d, z] = await lage(L.daten1, L.zustand1);
    await writeFile(await ablageDatei(d, "widerrufbuch:hoechststand"), "{kaputt");
    await mitServer(d, z, async (s) => {
      expect(await proben(s), s.log()).toEqual(GESPERRT);
      expect(s.log()).toMatch(/ALARM Widerrufstand: .*Quelle hoechststand-unlesbar/);
    });
  }, LIMIT);

  it("in der Ablage gelöscht, älteres Buch: der Spiegel im Zustand erkennt es", async () => {
    const [d, z] = await altesBuchImZustand();
    await rm(await ablageDatei(d, "widerrufbuch:hoechststand"));
    await mitServer(d, z, async (s) => { expect(await proben(s), s.log()).toEqual(GESPERRT); });
  }, LIMIT);

  it("Spiegel im Zustand gelöscht, Ablage trägt ihn: gesperrt", async () => {
    const [d, z] = await lage(L.daten1, L.zustand1);
    await rm(path.join(z, "widerrufstand-hoechststand.json"));
    await mitServer(d, z, async (s) => {
      expect(await proben(s), s.log()).toEqual(GESPERRT);
      expect(s.log()).toMatch(/ALARM Widerrufstand: .*Quelle hoechststand-fehlt/);
    });
  }, LIMIT);
});

describe("Review B3: Buchlinie", () => {
  it("nach widerrufbuch-neu (neue Linie, vom Werkzeug vermerkt) offen; das ältere Buch der früheren Linie zurückgelegt: gesperrt", async () => {
    const [d, z] = await lage(L.daten1, L.zustand1);
    await rm(path.join(z, "zugang-widerrufe.json"));
    const n = werkzeug("widerrufbuch-neu", "--zustand", z, "--daten", d, "--ohne-serverpruefung", "--alte-zugaenge-freigeben", "PRUEF-P0R-3");
    expect(n.code, n.text).toBe(0);
    await mitServer(d, z, async (s) => {
      expect(await proben(s), s.log()).toEqual(AKTUELL);
      expect(s.log()).not.toMatch(/ALARM Widerrufstand/);
    });
    await cp(path.join(L.buecher0, "zugang-widerrufe.json"), path.join(z, "zugang-widerrufe.json"));
    await mitServer(d, z, async (s) => {
      expect(await proben(s), s.log()).toEqual(GESPERRT);
      expect(s.log()).toMatch(/ALARM Widerrufstand: .*Quelle linie/);
    });
  }, LIMIT);
});

describe("Review B4: die Sperre hängt nicht allein an der Sperrdatei", () => {
  it("Sperrdatei gelöscht (nach Erkennung und nach Marken-Wiederherstellung): weiter gesperrt, ALARM", async () => {
    const [d, z] = await lage(L.daten1, L.buecher0);
    await mitServer(d, z, async (s) => { expect(await proben(s), s.log()).toEqual(GESPERRT); });
    await mitServer(d, z, async (s) => { expect(await proben(s), s.log()).toEqual(GESPERRT); });
    await rm(path.join(z, SPERRE));
    await mitServer(d, z, async (s) => {
      expect(await proben(s), s.log()).toEqual(GESPERRT);
      expect(s.log()).toMatch(/ALARM Widerrufstand: .*Quelle sperrvermerk/);
    });
    const m = await neuerServer(L.sicherung1, L.buecher1, "--widerrufstand", L.marke1);
    expect(m.code, m.text).toBe(0);
    await rm(path.join(m.zustand, SPERRE));
    await mitServer(m.daten, m.zustand, async (s) => { expect((await proben(s)).leitung, s.log()).toBe(503); });
  }, LIMIT);
});

describe("Review H3: Hörer bekommen keine Referenzbücher", () => {
  it("nur Quelle, Bücher (Namen), Anzahl, Zeitpunkt", async () => {
    const T2 = await import("../server/lib/widerrufstand-tor.mjs");
    const erhalten = [];
    T2.widerrufstandBeiRuecksprung((r) => { erhalten.push(r); });
    try {
      T2.widerrufstandRuecksprungSperren({ quelle: "pruefung", buecher: ["zugang-widerrufe.json"], fehlend: 1, referenz: { codes: { geheim: 1 } } });
      expect(erhalten).toHaveLength(1);
      expect(Object.keys(erhalten[0]).sort()).toEqual(["buecher", "fehlend", "quelle", "seit"]);
    } finally { T2.widerrufstandTorZuruecksetzen(); }
  });
});

describe("Rückweg nach In-place-Wiederherstellung (BETRIEB-SICHERUNG §4 Schritt 6): endet in definiertem Zustand", () => {
  it("älteren Stand am Ort zurückgespielt, dann Rückweg (data/ zurück, schluessel-erneuern): aktueller Stand, keine Sperre; ohne Ablage-Höchststand nur ALARM-Hinweis", async () => {
    const [d, z] = await lage(L.daten1, L.zustand1);
    const w = werkzeug("wiederherstellen", "--sicherung", L.sicherung0, "--ziel", d, "--zustand", z, "--ersetzen", "--ohne-serverpruefung");
    expect(w.code, w.text).toBe(0);
    /* Der zurückgespielte ältere Stand: die Bücher (aktuell, im Zustand) tragen die Widerrufe — keine Sperre nötig. */
    await mitServer(d, z, async (s) => {
      const p = await proben(s);
      expect([p.leitung, p.widerrufen, p.konto], s.log()).toEqual([200, 403, 403]);
      expect(s.log()).not.toMatch(/Rücksprung erkannt/);
    });
    /* Rückweg: wiederhergestelltes data/ beiseite, alter Inhalt zurück, Schlüsselepoche erneuern. */
    const beiseite = `${d}.wiederhergestellt`;
    await rename(d, beiseite);
    await mkdir(d, { mode: 0o700 });
    const alt = (await readdir(beiseite)).filter((n) => n.startsWith(".vor-wiederherstellung-"));
    expect(alt).toHaveLength(1);
    for (const n of await readdir(path.join(beiseite, alt[0]))) await rename(path.join(beiseite, alt[0], n), path.join(d, n));
    const se = werkzeug("schluessel-erneuern", "--zustand", z, "--daten", d, "--ohne-serverpruefung");
    expect(se.code, se.text).toBe(0);
    const ende = async (hinweis) => mitServer(d, z, async (s) => {
      expect(await proben(s), s.log()).toEqual(AKTUELL);
      expect(s.log()).not.toMatch(/Rücksprung erkannt/);
      if (hinweis) {
        expect(s.log()).toMatch(/ALARM Widerrufstand \(Hinweis, keine Sperre\): Höchststand fehlt in der Ablage, die Bücher tragen alles aus der Ablage/);
        expect(s.log()).not.toMatch(/Zustand möglicherweise älter/);
        /* Review R3: auch auf /gesund (Warnung, nicht gesperrt). */
        await expect.poll(async () => { const g = await gesund(s); return [g.status, g.widerrufbuch, /Rückweg/.test(g.text)]; },
          { timeout: 90000, interval: 1000 }).toEqual(["warnung", "warnung", true]);
      }
      expect(existsSync(path.join(z, SPERRE)), "keine Sperrdatei").toBe(false);
    });
    await ende(false);
    /* Gleicher Rückweg mit einem data/ ohne Höchststand (z. B. vor P0 gesichert): Hinweis, Prüfung gegen den Spiegel. */
    await rm(await ablageDatei(d, "widerrufbuch:hoechststand"));
    await ende(true);
  }, LIMIT);
});

/* ==========================================================================
   Gegenreview (review-p0r.md, Nachprüfung): Restauflagen R1–R5
   ========================================================================== */
describe("Gegenreview R1: ein Edit der Sperrdatei hebt die Sperre nicht auf", () => {
  it("Sperrdatei nur um freigabe ergänzt (Vermerk unverändert): weiter gesperrt, ALARM", async () => {
    const [d, z] = await lage(L.daten1, L.buecher0);
    await mitServer(d, z, async (s) => { expect(await proben(s), s.log()).toEqual(GESPERRT); });
    const datei = path.join(z, SPERRE);
    const roh = JSON.parse(await readFile(datei, "utf8"));
    roh.freigabe = { zeit: roh.seit, aktenzeichen: "GEFAELSCHT-1", marke: "x", kopien: 1 };
    await writeFile(datei, JSON.stringify(roh));
    await mitServer(d, z, async (s) => {
      expect(await proben(s), s.log()).toEqual(GESPERRT);
      expect(s.log()).toMatch(/ALARM Widerrufstand: .*Quelle sperrvermerk/);
    });
  }, LIMIT);

  it("Freigabe löscht zuerst den Vermerk: scheitert das, bleibt die Datei offen", async () => {
    const W = await import("../server/lib/widerrufstand.mjs");
    const z = await neuerOrdner("r1-zustand");
    const vermerke = new Map();
    const ablage = { setJSON: async (k, v) => { vermerke.set(k, v); }, get: async (k) => vermerke.get(k) ?? null,
      delete: async () => { throw new Error("Ablage nicht beschreibbar (Probe)"); } };
    await W.sperreFesthalten(z, { quelle: "pruefung", buecher: [], fehlend: 0 }, null, ablage);
    await expect(W.sperreFreigeben(z, { aktenzeichen: "PRUEF-R1", marke: "m", kopien: 1 }, ablage)).rejects.toThrow(/Probe/);
    expect((await W.sperreLesen(z))?.offen).toBe(true);
  });
});

describe("Gegenreview R2: --linie-uebernehmen nur mit vollständiger Kopie der vermerkten Linie", () => {
  it("ältere Linie zurückgelegt: Kopie der alten Linie weist ab", async () => {
    const [d, z] = await lage(L.daten1, L.zustand1);
    await rm(path.join(z, "zugang-widerrufe.json"));
    const n = werkzeug("widerrufbuch-neu", "--zustand", z, "--daten", d, "--ohne-serverpruefung", "--alte-zugaenge-freigeben", "PRUEF-P0R-R2");
    expect(n.code, n.text).toBe(0);
    await mitServer(d, z, async (s) => { expect(await proben(s), s.log()).toEqual(AKTUELL); });
    const neueLinie = await buecherKopie(z, "r2-neue-linie");
    await cp(path.join(L.buecher1, "zugang-widerrufe.json"), path.join(z, "zugang-widerrufe.json"));
    await mitServer(d, z, async (s) => { expect(await proben(s), s.log()).toEqual(GESPERRT); });
    let r = freigeben(z, d, "--kopie", L.buecher1, "--linie-uebernehmen");
    expect([r.code, /Linie/.test(r.text)], r.text).toEqual([2, true]);
    /* Die vermerkte Linie zurückgelegt: Das ist der Weg (ohne Schalter). */
    await cp(path.join(neueLinie, "zugang-widerrufe.json"), path.join(z, "zugang-widerrufe.json"));
    r = freigeben(z, d, "--kopie", neueLinie);
    expect(r.code, r.text).toBe(0);
    await mitServer(d, z, async (s) => { expect(await proben(s), s.log()).toEqual(AKTUELL); });
  }, LIMIT);
});

describe("Gegenreview R3: Zustand älter + Ablage-Höchststand gelöscht ist vom Rückweg unterscheidbar", () => {
  it("älterer Zustand samt Spiegel, aktuelle Ablage ohne Höchststand: eigener Hinweis, /gesund warnt, nicht gesperrt", async () => {
    const [d0, zAlt] = await lage(L.daten0, L.buecher0);
    await mitServer(d0, zAlt, async () => {
      for (let i = 0; i < 100 && !existsSync(path.join(zAlt, "widerrufstand-hoechststand.json")); i++) await new Promise((ok) => setTimeout(ok, 100));
    });
    expect(existsSync(path.join(zAlt, "widerrufstand-hoechststand.json"))).toBe(true);
    const d = await kopieVon(L.daten1, "r3-daten");
    await rm(await ablageDatei(d, "widerrufbuch:hoechststand"));
    await mitServer(d, zAlt, async (s) => {
      expect(s.log()).toMatch(/ALARM Widerrufstand \(Hinweis, keine Sperre\): .*Zustand möglicherweise älter als die Ablage/);
      expect(s.log()).not.toMatch(/Rücksprung erkannt/);
      expect((await proben(s)).leitung).toBe(200);
      await expect.poll(async () => { const g = await gesund(s); return [g.status, g.widerrufbuch, /Zustand möglicherweise älter/.test(g.text)]; },
        { timeout: 90000, interval: 1000 }).toEqual(["warnung", "warnung", true]);
    });
  }, LIMIT);
});

describe("Gegenreview R4: unveränderte Bücher werden im Takt nicht neu gelesen", () => {
  it("gleiches stat (mtime, Größe, inode): gemerkt; jede Änderung oder 60 s: voll gelesen", async () => {
    const W = await import("../server/lib/widerrufstand.mjs");
    const z = await neuerOrdner("r4");
    const datei = path.join(z, "zugang-widerrufe.json");
    await writeFile(datei, JSON.stringify({ n: 1 }));
    let gelesen = 0;
    const lies = async (v) => { gelesen++; return JSON.parse(await readFile(path.join(v, "zugang-widerrufe.json"), "utf8")); };
    const t0 = 1_000_000;
    expect(await W.buchGemerkt(z, "codes", lies, t0)).toEqual({ n: 1 });
    expect(await W.buchGemerkt(z, "codes", lies, t0 + 10_000)).toEqual({ n: 1 });
    expect(gelesen, "unverändert: gemerkt").toBe(1);
    await writeFile(datei, JSON.stringify({ n: 22 }));
    expect(await W.buchGemerkt(z, "codes", lies, t0 + 20_000)).toEqual({ n: 22 });
    expect(gelesen, "geändert: neu gelesen").toBe(2);
    /* Gleiche Größe und gleiche Änderungszeit, aber ersetzt (andere inode): neu gelesen. */
    const { stat, utimes } = await import("node:fs/promises");
    const alt = await stat(datei);
    const tmp = `${datei}.neu`;
    await writeFile(tmp, JSON.stringify({ n: 33 }));
    await utimes(tmp, alt.atime, alt.mtime);
    await rename(tmp, datei);
    expect(await W.buchGemerkt(z, "codes", lies, t0 + 30_000)).toEqual({ n: 33 });
    expect(gelesen).toBe(3);
    expect(await W.buchGemerkt(z, "codes", lies, t0 + 30_000 + 61_000)).toEqual({ n: 33 });
    expect(gelesen, "nach höchstens 60 s voll gelesen").toBe(4);
    /* Datei weg: nicht aus dem Gedächtnis. */
    await rm(datei);
    await expect(W.buchGemerkt(z, "codes", lies, t0 + 92_000)).rejects.toThrow();
  });
});

/** Eine Sicherung ohne Zugänge (nur Anker und Höchststand der aktuellen Ablage). */
async function sicherungOhneZugaenge() {
  const q = await kopieVon(L.daten1, "r5-quelle");
  for (const n of await readdir(path.join(q, "centric"))) {
    const k = decodeURIComponent(n);
    if (!/^(widerrufbuch|kontowiderrufbuch|loeschbuch)[:%]/.test(k)) await rm(path.join(q, "centric", n), { recursive: true, force: true });
  }
  const ziel = await neuerOrdner("r5-sicherung");
  const sg = werkzeug("sichern", "--quelle", q, "--ziel", ziel, "--ruhe", "0");
  expect(sg.code, sg.text).toBe(0);
  return path.join(ziel, (await readdir(ziel)).filter((n) => !n.startsWith("."))[0]);
}

describe("Gegenreview R5: Wiederherstellung ohne alte Zugänge in einen neuen Zustand", () => {
  it("Sicherung trägt einen Höchststand, aber keinen alten Zugang: startet ohne Sperre", async () => {
    const sicherung = await sicherungOhneZugaenge();
    const n = await neuerServer(sicherung, L.buecher1);
    expect([n.code, /keine-alten-zugaenge|keine alten Zugänge/i.test(n.text)], n.text).toEqual([0, true]);
    await mitServer(n.daten, n.zustand, async (s) => {
      expect(s.log()).not.toMatch(/Rücksprung erkannt/);
      expect((await ruf(s, "/api/anmelden", { rumpf: { zugangscode: L.leitung } })).status, s.log()).not.toBe(503);
    });
    expect(existsSync(path.join(n.zustand, SPERRE))).toBe(false);
  }, LIMIT);
});

describe("Nachprüfung S2: kein zweistufiges Umgehen über „keine alten Zugänge“", () => {
  it("bestehender Zustand mit zurückgesprungenen Büchern: Schritt 1 setzt keinen Höchststand neu, Schritt 2 öffnet nicht", async () => {
    const sicherung = await sicherungOhneZugaenge();
    const [d, z] = await lage(L.daten1, L.zustand1);
    for (const b of BUECHER) await cp(path.join(L.buecher0, b), path.join(z, b));   // Rücksprung der Bücher, Spiegel bleibt
    /* Widerrufe, die nur im verlorenen Buch standen (nicht in der Ablage; die sammelt das Werkzeug sonst nach): Der Spiegel
       zählt drei Codes-Einträge mehr, als irgendwo anders stehen. */
    const sp = path.join(z, "widerrufstand-hoechststand.json");
    await writeFile(sp, JSON.stringify({ ...JSON.parse(await readFile(sp, "utf8")), codes: JSON.parse(await readFile(sp, "utf8")).codes + 3 }));
    const spiegelVorher = await readFile(sp, "utf8");
    const s1 = werkzeug("wiederherstellen", "--sicherung", sicherung, "--ziel", d, "--zustand", z, "--ersetzen", "--ohne-serverpruefung");
    expect(s1.code, s1.text).toBe(0);
    expect(await readFile(path.join(z, "widerrufstand-hoechststand.json"), "utf8"), "Spiegel nicht neu begründet").toBe(spiegelVorher);
    await mitServer(d, z, async (s) => { expect(s.log()).toMatch(/ALARM Widerrufstand: Rücksprung erkannt/); });
    const s2 = werkzeug("wiederherstellen", "--sicherung", L.sicherung1, "--ziel", d, "--zustand", z, "--ersetzen", "--ohne-serverpruefung");
    if (s2.code === 0) await mitServer(d, z, async (s) => { expect(await proben(s), s.log()).toEqual({ ...GESPERRT, sitzung: 401 }); });   // Sitzungen gehören nicht zur Sicherung
    else expect(s2.code, s2.text).toBe(2);
  }, LIMIT);
});

describe("Nachprüfung S1: --linie-uebernehmen verlangt eine Kopie, die den vermerkten Höchststand erreicht", () => {
  it("Kopie der vermerkten Linie mit weniger Einträgen als vermerkt: abgewiesen; die vollständige: freigegeben", async () => {
    const [d, z] = await lage(L.daten1, L.zustand1);
    await rm(path.join(z, "zugang-widerrufe.json"));
    const n = werkzeug("widerrufbuch-neu", "--zustand", z, "--daten", d, "--ohne-serverpruefung", "--alte-zugaenge-freigeben", "PRUEF-P0R-S1");
    expect(n.code, n.text).toBe(0);
    await mitServer(d, z, async (s) => { expect(await proben(s), s.log()).toEqual(AKTUELL); });
    const neueLinie = await buecherKopie(z, "s1-neue-linie");
    await cp(path.join(L.buecher1, "zugang-widerrufe.json"), path.join(z, "zugang-widerrufe.json"));
    await mitServer(d, z, async (s) => { expect(await proben(s), s.log()).toEqual(GESPERRT); });
    /* Der vermerkte Höchststand der Linie ist höher als die Kopie (sie ist veraltet). */
    const spiegel = path.join(z, "widerrufstand-hoechststand.json");
    const echt = await readFile(spiegel, "utf8");
    await writeFile(spiegel, JSON.stringify({ ...JSON.parse(echt), codes: JSON.parse(echt).codes + 5 }));
    let r = freigeben(z, d, "--kopie", neueLinie, "--linie-uebernehmen");
    expect([r.code, /Höchststand/.test(r.text)], r.text).toEqual([2, true]);
    await writeFile(spiegel, echt);
    r = freigeben(z, d, "--kopie", neueLinie, "--linie-uebernehmen");
    expect(r.code, r.text).toBe(0);
    await mitServer(d, z, async (s) => { expect(await proben(s), s.log()).toEqual(AKTUELL); });
  }, LIMIT);
});

/* ==========================================================================
   Delta-Review (review-delta.md): Takt nicht stumm fail-open, Wiedererteilung beachtet die Sperre, benutzter Zustand
   ========================================================================== */
/** Prozessumgebung für Bibliotheksaufrufe im Prüfprozess setzen und danach zurück. */
async function mitUmgebung(werte, arbeit) {
  const vorher = Object.fromEntries(Object.keys(werte).map((k) => [k, process.env[k]]));
  Object.assign(process.env, werte);
  try { return await arbeit(); }
  finally { for (const [k, v] of Object.entries(vorher)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
}

describe("Delta (a): wiederholte Fehlschläge der laufenden Prüfung", () => {
  it("ab drei in Folge: /gesund-Warnung und genau eine ALARM-Zeile, Logzeilen gedrosselt; erster Erfolg: wieder ok", async () => {
    const W = await import("../server/lib/widerrufstand.mjs");
    const B = await import("../server/lib/widerrufbuch.mjs");
    const T2 = await import("../server/lib/widerrufstand-tor.mjs");
    const daten = await neuerOrdner("delta-a-daten");
    const zeilen = [];
    const spion = vi.spyOn(console, "error").mockImplementation((z) => { zeilen.push(String(z)); });
    let kaputt = true;
    const ablageProbe = { get: async () => null, delete: async () => {},
      setJSON: async () => { if (kaputt) throw new Error("Ablage nicht beschreibbar (Probe)"); } };
    try {
      await mitUmgebung({ CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: `${daten}-zustand` }, async () => {
        W.widerrufstandRuecksprungVergessen();
        for (let i = 0; i < 5; i++) await W.widerrufstandTaktDurchgang(ablageProbe, 1_000_000 + i * 10_000);
        expect(B.widerrufbuchLage().stufe).toBe("warnung");
        expect(B.widerrufbuchLage().text).toMatch(/laufende Rücksprungprüfung nicht möglich/);
        expect(zeilen.filter((z) => /^ALARM Widerrufstand: laufende Rücksprungprüfung/.test(z))).toHaveLength(1);
        expect(zeilen.filter((z) => /^WARNUNG Widerrufstand: Rücksprungprüfung gescheitert/.test(z)).length, "gedrosselt").toBe(1);
        expect(T2.widerrufstandRuecksprung(), "keine Sperre").toBeNull();
        kaputt = false;
        await W.widerrufstandTaktDurchgang(ablageProbe, 1_100_000);
        expect(B.widerrufbuchLage().stufe).toBe("ok");
      });
    } finally { spion.mockRestore(); W.widerrufstandRuecksprungVergessen(); T2.widerrufstandTorZuruecksetzen(); }
  });

  it("Testlücke aus dem Delta-Review: eine echte Erkennung sperrt auch mitten in einer Fehlschlagserie", async () => {
    const W = await import("../server/lib/widerrufstand.mjs");
    const B = await import("../server/lib/widerrufbuch.mjs");
    const T2 = await import("../server/lib/widerrufstand-tor.mjs");
    const daten = await neuerOrdner("delta-a2-daten");
    const zustand = await buecherKopie(L.buecher1, "delta-a2-zustand");       // aktuelle Bücher (Stand 1)
    const zeilen = [];
    const spion = vi.spyOn(console, "error").mockImplementation((z) => { zeilen.push(String(z)); });
    /* Die Ablage lässt sich lesen, aber nicht beschreiben: Der Durchgang scheitert erst nach den Vergleichen. */
    const ablageProbe = { get: async () => null, delete: async () => {},
      setJSON: async () => { throw new Error("Ablage nicht beschreibbar (Probe)"); } };
    try {
      await mitUmgebung({ CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: zustand }, async () => {
        W.widerrufstandRuecksprungVergessen();
        T2.widerrufstandTorZuruecksetzen();
        for (let i = 0; i < 5; i++) await W.widerrufstandTaktDurchgang(ablageProbe, 2_000_000 + i * 10_000);
        expect(B.widerrufbuchLage().text, "Serie läuft: Warnung steht").toMatch(/laufende Rücksprungprüfung nicht möglich/);
        expect(zeilen.filter((z) => /^ALARM Widerrufstand: laufende Rücksprungprüfung/.test(z))).toHaveLength(1);
        expect(T2.widerrufstandRuecksprung(), "bis hierher keine Sperre").toBeNull();
        expect(T2.widerrufstandTorZu()).toBe(false);
        /* Mitten in der Serie springt ein Buch zurück (Stand 0 statt Stand 1). */
        for (const b of BUECHER) await cp(path.join(L.buecher0, b), path.join(zustand, b));
        await W.widerrufstandTaktDurchgang(ablageProbe, 2_100_000);
        const r = T2.widerrufstandRuecksprung();
        expect(r, "die Erkennung sperrt trotz Fehlschlagserie").not.toBeNull();
        expect(r?.quelle).toBe("laufend");
        expect(r?.fehlend).toBeGreaterThan(0);
        expect(T2.widerrufstandTorZu(), "das Tor ist zu").toBe(true);
      });
    } finally { spion.mockRestore(); W.widerrufstandRuecksprungVergessen(); T2.widerrufstandTorZuruecksetzen(); }
  });
});

describe("Delta (b): zugang-neu-erteilen bei offener Rücksprungsperre", () => {
  it("Sperrdatei oder Sperrvermerk: Exit 2, klarer Text, nichts geschehen", async () => {
    const [d, z] = await lage(L.daten1, L.buecher0);
    await mitServer(d, z, async (s) => { expect(await proben(s), s.log()).toEqual(GESPERRT); });
    const env = { CENTRIC_DATEN: d, CENTRIC_ZUSTAND: z, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER };
    const { ausfuehren } = await import("../server/werkzeug/zugang-neu-erteilen.mjs");
    const argv = ["vorschau", "--raum", L.raum, "--betrieb", "m1", "--person", "p_2", "--art", "code", "--anfrage-am", "2026-12-15"];
    const eingabe = async () => ({ code: "unbenutzt", totp: "000000" });
    const r1 = await mitUmgebung(env, () => ausfuehren(argv, env, { eingabe, terminal: false }));
    expect([r1.ok, r1.code, /Widerrufstand.*gesperrt|Rücksprungsperre/.test(r1.text)], r1.text).toEqual([false, 2, true]);
    await rm(path.join(z, SPERRE));                                        // nur noch der Vermerk in der Ablage
    const r2 = await mitUmgebung(env, () => ausfuehren(argv, env, { eingabe, terminal: false }));
    expect([r2.ok, r2.code], r2.text).toEqual([false, 2]);
  }, LIMIT);
});

describe("Delta (b), Quelle Höchststand: zugang-neu-erteilen ohne Sperrdatei und ohne Vermerk", () => {
  it("Spiegel im Zustand zählt mehr, als die Bücher tragen: Exit 2 mit Quelle hoechststand, nichts geschehen", async () => {
    /* Zustand von Stand 1 (mit Spiegel), aber die Bücher von Stand 0: kein Serverstart, also weder Sperrdatei noch Vermerk. */
    const [d, z] = await lage(L.daten1, L.zustand1);
    for (const b of BUECHER) await cp(path.join(L.buecher0, b), path.join(z, b));
    expect(existsSync(path.join(z, SPERRE)), "Voraussetzung: keine Sperrdatei").toBe(false);
    expect(existsSync(path.join(z, "widerrufstand-hoechststand.json")), "Voraussetzung: Spiegel vorhanden").toBe(true);
    const env = { CENTRIC_DATEN: d, CENTRIC_ZUSTAND: z, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER };
    const { ausfuehren } = await import("../server/werkzeug/zugang-neu-erteilen.mjs");
    const eingabe = async () => ({ code: "unbenutzt", totp: "000000" });
    for (const wort of ["vorschau", "entsperren-vorschau"]) {
      const argv = [wort, "--raum", L.raum, "--betrieb", "m1", "--person", "p_2", "--anfrage-am", "2026-12-15",
        ...(wort === "vorschau" ? ["--art", "code"] : [])];
      const r = await mitUmgebung(env, () => ausfuehren(argv, env, { eingabe, terminal: false }));
      expect([r.ok, r.code, /Quelle hoechststand\)/.test(r.text)], `${wort}: ${r.text}`).toEqual([false, 2, true]);
    }
    expect(existsSync(path.join(z, SPERRE)), "das lesende Werkzeug sperrt nicht selbst und schreibt nichts").toBe(false);
  }, LIMIT);
});

describe("Delta: Protokoll- oder Epochendatei = benutzter Zustand (S2)", () => {
  it("nur Protokoll bzw. nur Epochendatei im Zustand: „keine alten Zugänge“ setzt den Höchststand nicht neu", async () => {
    const sicherung = await sicherungOhneZugaenge();
    for (const datei of ["widerrufstand-protokoll.jsonl", "schluessel-epoche.json"]) {
      const daten = await neuerOrdner("delta-s2-daten"), zustand = await neuerOrdner("delta-s2-zustand");
      await writeFile(path.join(zustand, datei), datei.endsWith(".jsonl") ? "" : "{}");
      const r = werkzeug("wiederherstellen", "--sicherung", sicherung, "--ziel", daten, "--zustand", zustand,
        "--ohne-serverpruefung", "--widerrufbuch-kopie", L.buecher1);
      expect(r.code, r.text).toBe(0);
      expect(existsSync(path.join(zustand, "widerrufstand-hoechststand.json")), `${datei}: kein neu begründeter Spiegel`).toBe(false);
    }
  }, LIMIT);
});

describe("Delta: Ausweg bei Falschsperre durch benutzten Zustand (Handbuch §5.2a)", () => {
  it("abgebrochene Wiederherstellung, Wiederholung: Start sperrt (hoechststand-fehlt); widerrufstand-freigeben mit der Buchkopie öffnet, ohne --ohne-hoechststand", async () => {
    const sicherung = await sicherungOhneZugaenge();
    const daten = await neuerOrdner("ausweg-daten"), zustand = await neuerOrdner("ausweg-zustand");
    await mitServer(daten, zustand, async () => {});                         // der neue Host lief schon einmal (legt Bücher und Spiegel an)
    const wh = () => werkzeug("wiederherstellen", "--sicherung", sicherung, "--ziel", daten, "--zustand", zustand, "--ersetzen",
      "--ohne-serverpruefung", "--widerrufbuch-kopie", L.buecher1);
    const erster = wh();                                                      // bricht ab, hat aber die Schlüsselepoche schon erneuert
    expect([erster.code, existsSync(path.join(zustand, "schluessel-epoche.json"))], erster.text).toEqual([2, true]);
    for (const n of ["konto-widerrufe.json", "zugang-widerrufe.json", "widerrufstand-hoechststand.json", "schreibhalt"])
      await rm(path.join(zustand, n), { recursive: true, force: true });      // vom Server angelegte Bücher beiseite
    const zweiter = wh();
    expect([zweiter.code, /keine-alten-zugaenge/.test(zweiter.text)], zweiter.text).toEqual([0, true]);
    await mitServer(daten, zustand, async (s) => {
      expect(s.log()).toMatch(/ALARM Widerrufstand: Rücksprung erkannt.*Quelle hoechststand-fehlt/);
    });
    expect(existsSync(path.join(zustand, SPERRE))).toBe(true);
    const f = freigeben(zustand, daten, "--kopie", L.buecher1);              // ohne --ohne-hoechststand: die Ablage trägt einen
    expect([f.code, /ergebnis=freigegeben/.test(f.text)], f.text).toEqual([0, true]);
    await mitServer(daten, zustand, async (s) => {
      expect(s.log()).not.toMatch(/Rücksprung erkannt/);
    });
    const datei = JSON.parse(await readFile(path.join(zustand, SPERRE), "utf8"));
    expect(datei.freigabe && typeof datei.freigabe === "object", "Sperrdatei trägt die Freigabe (Aktenzeichen, Marke)").toBe(true);
  }, LIMIT);
});
