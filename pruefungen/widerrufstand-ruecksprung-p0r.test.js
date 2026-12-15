/* ==========================================================================
   RÜCKSPRUNG DES WIDERRUFSTANDS — FAIL-CLOSED (P0, Betreiberentscheidung 3 vom 15.12.2026)
   Wird ein älterer Stand der Widerrufbücher erkannt (laufend, beim Start gegen den Höchststand, gegen die Statuskopie
   des Jobs) oder ist er nach einer Wiederherstellung über die Marke nicht ausgeschlossen, gilt kein Zugang außer dem
   Betreiberzugang: Codes, Konten und bestehende Sitzungen 503, auch nach Neustart. Nichts wird widerrufen. Aufgehoben
   wird die Sperre nur mit `widerrufstand-freigeben`, wenn die Bücher nachweislich jede Referenz enthalten.
   Echte Serverprozesse, echtes Werkzeug, nur synthetische Daten.
   ========================================================================== */
// zeit-ok: echte Serverprozesse und Sicherungsstempel laufen auf der echten Uhr; alle fachlichen Daten sind davon unabhängig.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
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
      if (hinweis) expect(s.log()).toMatch(/ALARM Widerrufstand \(Hinweis, keine Sperre\): Höchststand fehlt in der Ablage/);
      expect(existsSync(path.join(z, SPERRE)), "keine Sperrdatei").toBe(false);
    });
    await ende(false);
    /* Gleicher Rückweg mit einem data/ ohne Höchststand (z. B. vor P0 gesichert): Hinweis, Prüfung gegen den Spiegel. */
    await rm(await ablageDatei(d, "widerrufbuch:hoechststand"));
    await ende(true);
  }, LIMIT);
});
