/* ==========================================================================
   O1 (W6-Review, WR-3-NACHWEIS §9): Rücksprung nach eingelöstem Verlustfall

   Ein eingelöster Verlustfall ersetzt den zweiten Faktor eines Zugangscodes.
   Wird die Ablage danach auf einen Stand VOR dem Einlösen zurückgespielt,
   gilt der ersetzte Faktor (Geheimnis des verlorenen Geräts) wieder. Das
   Einlösen vermerkt deshalb jeden Fall außerhalb der Ablage
   (lib/verlustbuch.mjs, CENTRIC_ZUSTAND); Start und Werkzeug melden den
   Befund — nie automatisch zurücksetzen.

   Geprüft:
     - Einlösen vermerkt den Fall (ohne Geheimnis, ohne Code)
     - ohne Rücksprung kein Befund; nach Rücksprung genau einer
     - Faktor nach dem Rücksprung erneut ersetzt (neuer Fall/Code) → kein Befund mehr
     - Buch nicht schreibbar → kein Einlösen (fail-closed), Faktor unverändert
     - Werkzeug: Ausgang 2 mit Befund, 0 ohne; ändert die Ablage nicht
     - Serverstart meldet den Befund im Protokoll
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, cp, readFile, writeFile, chmod, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PFEFFER = "pfeffer-o1-verlustbuch-0123456789abcdef";
const LIMIT = 60000;

let basis, DATEN, ZUSTAND, getStore, ZF, KW, VB;

/* Feste Uhr nur für Date (Fall, Freigabe, Einlösen, TOTP). setTimeout bleibt echt: Der Kindprozess server.mjs und das
   Werkzeug vergleichen nur Verlustbuch und Ablage, keine Zeiten. Jeder TOTP-Code rückt die Uhr um einen Zeitschritt
   weiter, damit der Wiederholungsschutz nicht greift. */
const FEST = Date.UTC(2026, 11, 3, 9, 0, 0);
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(FEST);
  basis = await mkdtemp(path.join(tmpdir(), "centric-o1-"));
  DATEN = path.join(basis, "daten");
  ZUSTAND = path.join(basis, "zustand");
  process.env.CENTRIC_DATEN = DATEN;
  process.env.CENTRIC_ZUSTAND = ZUSTAND;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  ZF = await import("../server/lib/zweifaktor.mjs");
  KW = await import("../server/lib/kontowiederherstellung.mjs");
  VB = await import("../server/lib/verlustbuch.mjs");
});
afterAll(async () => { vi.useRealTimers(); await rm(basis, { recursive: true, force: true }); });
afterEach(() => { ZF.wiederherstellungEpocheQuelle(undefined); });

const laden = () => getStore({ name: "centric", consistency: "strong" });
const totp = (b32) => { vi.setSystemTime(Date.now() + 31000); return ZF.totp(ZF.base32Dekodieren(b32), Date.now()); };
let nr = 0;
const leitung = (n) => ({ kennung: `k-l${n}`, schluessel: `s-l${n}`, person: `l${n}`, raum: "r1",
  mandantId: "m1", betrieb: 0, rolle: "leitung", einheiten: [`e${n}`], faktorAktiviertMs: Date.UTC(2026, 0, 1) });

/** Ein Träger mit aktivem Faktor und einem freigegebenen Fall. */
async function freigegebenerFall() {
  const store = laden();
  const id = `o1-traeger-${++nr}-${Date.now()}`;
  const b = await ZF.zweifaktorBeginnen(store, id, "Probe");
  expect((await ZF.zweifaktorBestaetigen(store, id, totp(b.geheimnis))).ok).toBe(true);
  const stand = await ZF.zweifaktorStand(store, id);
  const ms = Date.now();
  const traeger = { id, kennung: `k-${id}`, schluessel: `s-${id}`, person: `t${nr}`, raum: "r1", mandantId: "m1", betrieb: 0, rolle: "leitung" };
  const f = await KW.fallEroeffnen(store, { traeger, faktorKennung: stand.faktorKennung, ms });
  expect(f.ok, JSON.stringify(f)).toBe(true);
  const ja = async () => true;
  await KW.fallFreigeben(store, { fall: f.fall, freigebender: leitung(1), verfahren: "persoenlich", ms: ms + 1000, nochGueltig: ja, identitaetPassend: ja });
  const z = await KW.fallFreigeben(store, { fall: f.fall, freigebender: leitung(2), verfahren: "rueckruf", ms: ms + 2000, nochGueltig: ja, identitaetPassend: ja });
  expect(z.stand).toBe("freigegeben");
  return { store, id, fall: f.fall, token: z.token, alt: stand.faktorKennung, ms: ms + 3000, geheimnisAlt: b.geheimnis };
}
const einloesen = (x) => KW.fallEinloesen(x.store, { traegerId: x.id, token: x.token, faktorKennung: x.alt, ms: x.ms,
  wirkung: (fall) => ZF.zweifaktorNachVerlustNeu(x.store, x.id, "Probe", { erwartet: x.alt, fall }) });

/** Ablage sichern / zurückspielen (Verzeichniskopie, wie restic restore). */
async function sichern() { const z = path.join(basis, `sicherung-${++nr}`); await cp(DATEN, z, { recursive: true }); return z; }
async function zurueckspielen(z) { await rm(DATEN, { recursive: true, force: true }); await cp(z, DATEN, { recursive: true }); }

describe("Verlustbuch: Vermerk beim Einlösen", () => {
  it("vermerkt den Fall außerhalb der Ablage, ohne Geheimnis; ohne Rücksprung kein Befund", async () => {
    ZF.wiederherstellungEpocheQuelle(async () => "E1");
    const x = await freigegebenerFall();
    const r = await einloesen(x);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    const roh = await readFile(path.join(ZUSTAND, VB.VERLUSTBUCH_DATEI), "utf8");
    expect(roh).toContain(x.fall);
    expect(roh).not.toContain(x.alt);                 // nur der Prüfwert der Kennung
    expect(roh).not.toContain(x.geheimnisAlt);
    expect(roh).not.toContain(r.ergebnis.geheimnis);
    expect((await VB.verlustbuchPruefen(laden())).befunde.filter((b) => b.fall === x.fall)).toEqual([]);
  }, LIMIT);

  it("Rücksprung vor das Einlösen: genau ein Befund; nichts wird zurückgesetzt", async () => {
    ZF.wiederherstellungEpocheQuelle(async () => "E1");
    const x = await freigegebenerFall();
    const sicherung = await sichern();
    expect((await einloesen(x)).ok).toBe(true);
    await zurueckspielen(sicherung);
    const vorher = await ZF.zweifaktorStand(laden(), x.id);
    expect(vorher.faktorKennung).toBe(x.alt);          // der ersetzte Faktor gilt wieder (O1)
    const p = await VB.verlustbuchPruefen(laden());
    const meine = p.befunde.filter((b) => b.fall === x.fall);
    expect(meine).toHaveLength(1);
    expect(meine[0]).toMatchObject({ traeger: x.id, fallStand: "freigegeben" });
    expect(VB.befundText(meine[0])).toContain(x.fall);
    expect((await ZF.zweifaktorStand(laden(), x.id)).faktorKennung).toBe(x.alt);   // nur gemeldet
  }, LIMIT);

  it("nach erneutem Ersetzen des Faktors kein Befund mehr", async () => {
    ZF.wiederherstellungEpocheQuelle(async () => "E1");
    const x = await freigegebenerFall();
    const sicherung = await sichern();
    expect((await einloesen(x)).ok).toBe(true);
    await zurueckspielen(sicherung);
    /* Rückweg des Betriebs: Faktor neu einrichten (hier: abschalten und neu). */
    await ZF.zweifaktorAbschalten(laden(), x.id);
    const b = await ZF.zweifaktorBeginnen(laden(), x.id, "Probe");
    expect((await ZF.zweifaktorBestaetigen(laden(), x.id, totp(b.geheimnis))).ok).toBe(true);
    expect((await VB.verlustbuchPruefen(laden())).befunde.filter((y) => y.fall === x.fall)).toEqual([]);
  }, LIMIT);

  it("Buch nicht schreibbar: kein Einlösen, Faktor unverändert, Fall nicht verbraucht", async () => {
    ZF.wiederherstellungEpocheQuelle(async () => "E1");
    const x = await freigegebenerFall();
    const datei = path.join(ZUSTAND, VB.VERLUSTBUCH_DATEI);
    await writeFile(datei, await readFile(datei, "utf8").catch(() => ""));
    await chmod(datei, 0o400);
    try {
      if (process.getuid && process.getuid() === 0) return;   // root schreibt trotzdem
      const r = await einloesen(x);
      expect(r).toMatchObject({ ok: false, grund: "buch" });
      expect((await ZF.zweifaktorStand(laden(), x.id)).faktorKennung).toBe(x.alt);
    } finally { await chmod(datei, 0o600); }
    expect((await einloesen(x)).ok).toBe(true);           // danach geht es
  }, LIMIT);
});

/* -------------------------------------------------------------------------- */

const freierPort = () => new Promise((ok) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
const umgebung = () => ({ ...process.env, CENTRIC_DATEN: DATEN, CENTRIC_ZUSTAND: ZUSTAND, CENTRIC_ABLAGE: "dateien",
  CENTRIC_PFEFFER: PFEFFER, NODE_OPTIONS: "" });

describe("Werkzeug und Start melden den Befund", () => {
  let x;
  beforeAll(async () => {
    ZF.wiederherstellungEpocheQuelle(async () => "E1");
    x = await freigegebenerFall();
    const sicherung = await sichern();
    expect((await einloesen(x)).ok).toBe(true);
    await zurueckspielen(sicherung);
    ZF.wiederherstellungEpocheQuelle(undefined);
  }, LIMIT);

  it("server.mjs meldet beim Start den Befund im Protokoll", async () => {
    const port = await freierPort();
    let log = "";
    const p = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, stdio: ["ignore", "pipe", "pipe"],
      env: { ...umgebung(), CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(port), NODE_ENV: "production", CENTRIC_ADMIN: "o1-verwalter-geheim-0815",
        CENTRIC_AUFRAEUMEN: "aus", CENTRIC_UEBERWACHUNG: "aus", CENTRIC_ZUSTELL_TAKT: "aus" } });
    p.stdout.on("data", (d) => { log += d; });
    p.stderr.on("data", (d) => { log += d; });
    try {
      for (let i = 0; i < 300 && !log.includes(x.fall) && p.exitCode === null; i++) await new Promise((r) => setTimeout(r, 100));
      expect(log).toMatch(/WARNUNG Verlustbuch: \d+ eingelöste Verlustfälle fehlen/);   // auch der Fall aus dem Test oben
      expect(log).toContain(x.fall);
    } finally {
      await new Promise((ok) => { if (p.exitCode !== null) return ok(); const n = setTimeout(() => p.kill("SIGKILL"), 9000);
        p.once("exit", () => { clearTimeout(n); ok(); }); p.kill("SIGTERM"); });
    }
  }, LIMIT);
  it("werkzeug/verlustfaelle-pruefen.mjs: Ausgang 2, nennt den Fall, ändert nichts", async () => {
    const liste = async () => (await readdir(DATEN, { recursive: true })).sort().join("\n");
    const vorher = await liste();
    const r = spawnSync(process.execPath, ["werkzeug/verlustfaelle-pruefen.mjs"], { cwd: WURZEL, env: umgebung(), encoding: "utf8" });
    expect(r.status, r.stdout + r.stderr).toBe(2);
    expect(r.stdout).toContain(x.fall);
    expect(await liste()).toBe(vorher);
    /* Rückweg gegangen → als erledigt vermerken: danach Ausgang 0 für diesen Fall; unbekannter Fall → 1. */
    const unbekannt = spawnSync(process.execPath, ["werkzeug/verlustfaelle-pruefen.mjs", "--erledigt", "F-GIBTESNICHT"], { cwd: WURZEL, env: umgebung(), encoding: "utf8" });
    expect(unbekannt.status).toBe(1);
    const andere = (await VB.verlustbuchPruefen(laden())).befunde.filter((b) => b.fall !== x.fall);
    for (const b of andere) await VB.verlustErledigt({ fall: b.fall });
    const erl = spawnSync(process.execPath, ["werkzeug/verlustfaelle-pruefen.mjs", "--erledigt", x.fall], { cwd: WURZEL, env: umgebung(), encoding: "utf8" });
    expect(erl.status, erl.stdout + erl.stderr).toBe(0);
    expect(await liste()).toBe(vorher);                  // auch dabei: Ablage unverändert
    expect((await ZF.zweifaktorStand(laden(), x.id)).faktorKennung).toBe(x.alt);
    const leer = await mkdtemp(path.join(basis, "leer-"));
    const r0 = spawnSync(process.execPath, ["werkzeug/verlustfaelle-pruefen.mjs"], { cwd: WURZEL,
      env: { ...umgebung(), CENTRIC_ZUSTAND: leer }, encoding: "utf8" });
    expect(r0.status, r0.stdout + r0.stderr).toBe(0);
  }, LIMIT);

});
