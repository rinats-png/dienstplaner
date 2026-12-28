/* ==========================================================================
   WAVE 30 — MAIL, PUSH & HINTERGRUNDDIENSTE (IDs 01.03, 25.01, PB-39, 83)

   Prüft:
   1. ID 83: Echter SIGTERM-Kindprozess-Test (node server.mjs) mit laufenden
      Hintergrundtakten und vorgemerkten ki:loeschung:*-Einträgen — Exit 0,
      kein „Beenden erzwungen“, keine PII/Raumnamen im Log, sauberes Beenden.
   2. ID 83: Kooperative `abbruch`-Weitergabe in alle 6 `aufraeumen`-Teiljobs
      (datenschutzLauf + feeddatenRaeumen/altlinksBereinigen/testansprueche,
      spurFristLauf + spurAufraeumen, eingangFristLauf, uebergangLauf,
      altfehlerLauf, verfallLauf) sowie Drain-Promise in `ueberwachungStarten()`.
   3. Ausfallkette: globaler Default `AUSFALLKETTE_AN === false` und strenges
      Pro-Mandant-Opt-in mit nachgewiesener Mail/Push-Zustellprüfung.
   4. 01.03: Kontaktformular fail-closed (Standard aus → 404, ohne Origin → 403,
      Honigtopf still verworfen, ohne Mailweg ehrliche interne Ablage ohne
      unautorisierten Versand).
   5. 25.01 / PB-39: Krankmeldungs-Mail/Push-Hinweis PII-frei; SMTP/VAPID-Prüfung,
      SSRF-Block und 404/410-Einordnung ohne Netzversand an Dritte.
   ========================================================================== */
// zeit-ok: Echte Kindprozess-Laufzeitprüfung (node server.mjs) und feste Test-Zeitstempel ohne Stichtagsbezug.
import { describe, it, expect, afterEach, vi } from "vitest";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { serverStarten } from "./hilfen/port.mjs";
import {
  AUSFALLKETTE_AN,
  ausfallketteMasterAn,
  ausfallketteBereitschaft,
  istAusfallketteAktiv,
} from "../server/lib/ausfallkette.mjs";
import { datenschutzLauf, feeddatenRaeumen, VERMERK as DS_VERMERK } from "../server/lib/datenschutzlauf.mjs";
import { altlinksBereinigen } from "../server/lib/kalender-altlinks.mjs";
import { testansprueche } from "../server/lib/provisionierung.mjs";
import { spurFristLauf, VERMERK as SPUR_VERMERK } from "../server/lib/spurfrist.mjs";
import { spurAufraeumen } from "../server/lib/schutz.mjs";
import { eingangFristLauf, eingangSpeichern, EINGANG_SCHLUESSEL } from "../server/lib/kontakt-eingang.mjs";
import { uebergangLauf } from "../server/lib/b3-uebergang.mjs";
import { altfehlerLauf } from "../server/lib/altfehler-hinweis.mjs";
import { verfallLauf } from "../server/lib/lohnfreigabe-verfall.mjs";
import { alleBestaetigt } from "../server/lib/loeschregeln.mjs";
import { ueberwachungStarten } from "../server/lib/gesund.mjs";
import { kontaktHandler } from "../server/funktionen/kontakt.mjs";
import { markeAusstellen } from "../server/lib/kontakt.mjs";
import { krankmeldungMelden, krankmeldungMitteilungen } from "../server/lib/krankmeldung.mjs";
import { hinweis, pushZiel } from "../server/lib/zustellregeln.mjs";
import { smtpKonfig } from "../server/lib/post-smtp.mjs";
import { sendeMail } from "../server/lib/post.mjs";
import { sendePush, pushKlasse } from "../server/lib/webpush.mjs";
import { pushEndpunktErlaubt } from "../server/lib/pushziel.mjs";
import { ergebnisSchluessel, VORMERKUNG_PRAEFIX } from "../server/lib/intelligence/gateway/ergebnis.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PFEFFER = "w30-test-pfeffer-nur-lokal-0123456789abcdef";
const TAG_MS = 86_400_000;

function memStore(initial = {}) {
  const daten = new Map(Object.entries(initial).map(([k, v]) => [k, structuredClone(v)]));
  return {
    daten,
    async get(k) { return daten.has(k) ? structuredClone(daten.get(k)) : null; },
    async getWithMetadata(k) {
      return daten.has(k) ? { data: structuredClone(daten.get(k)), etag: '"1"', metadata: {} } : null;
    },
    async getMetadata(k) { return daten.has(k) ? { etag: '"1"', metadata: {} } : null; },
    async setJSON(k, v) { daten.set(k, structuredClone(v)); },
    async setJSONWennNeu(k, v) {
      if (daten.has(k)) return false;
      daten.set(k, structuredClone(v));
      return true;
    },
    async delete(k) { daten.delete(k); },
    async list({ prefix = "" } = {}) {
      return {
        blobs: [...daten.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })),
        directories: [],
      };
    },
  };
}

async function dateiUmschlagSchreiben(storeDir, schluessel, daten) {
  await mkdir(storeDir, { recursive: true, mode: 0o700 });
  let encoded = "";
  for (const byte of Buffer.from(schluessel, "utf8")) {
    const ch = String.fromCharCode(byte);
    encoded += /[A-Za-z0-9_-]/.test(ch) ? ch : "%" + byte.toString(16).toUpperCase().padStart(2, "0");
  }
  await writeFile(
    path.join(storeDir, `${encoded}.json`),
    JSON.stringify({ fassung: 1, etag: '"1"', typ: "json", metadata: {}, daten }),
  );
}

const tempDirs = [];
async function neuesTemp(praefix) {
  const d = await mkdtemp(path.join(tmpdir(), `centric-w30-${praefix}-`));
  tempDirs.push(d);
  return d;
}

const origEnv = new Map();
function envSetzen(patch) {
  for (const [k, v] of Object.entries(patch)) {
    if (!origEnv.has(k)) origEnv.set(k, process.env[k]);
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

afterEach(async () => {
  vi.restoreAllMocks();
  for (const [k, v] of origEnv.entries()) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  origEnv.clear();
  while (tempDirs.length) {
    await rm(tempDirs.pop(), { recursive: true, force: true }).catch(() => {});
  }
});

describe("ID 83: Echter SIGTERM-Kindprozess-Test (server.mjs)", { timeout: 60_000 }, () => {
  it("beendet realen Serverprozess unter laufenden Hintergrundtakten & KI-Nachholen sauber mit Exit 0", async () => {
    const daten = await neuesTemp("srv-daten");
    const zustand = await neuesTemp("srv-zustand");
    const statik = await neuesTemp("srv-statik");
    await writeFile(path.join(statik, "index.html"), "<!doctype html><title>W30</title>");
    const sicherungStatus = path.join(zustand, "letzte-erfolgreiche.json");
    await writeFile(sicherungStatus, JSON.stringify({ zeit: new Date().toISOString() }));

    const kiDir = path.join(daten, "centric-ki-lauf");
    const jetzt = Date.now();
    const fp = "b".repeat(64);
    for (let i = 0; i < 25; i++) {
      const raum = `w30-geheim-raum-${String(i).padStart(2, "0")}`;
      await dateiUmschlagSchreiben(kiDir, ergebnisSchluessel(raum, fp), { art: "erg", ablauf: jetzt + TAG_MS });
      await dateiUmschlagSchreiben(kiDir, `${VORMERKUNG_PRAEFIX}${raum}`, { v: 1, raum, vorgemerkt: jetzt - 1000 });
    }

    const s = await serverStarten({
      cwd: WURZEL,
      env: {
        NODE_ENV: "production",
        CENTRIC_DATEN: daten,
        CENTRIC_ZUSTAND: zustand,
        CENTRIC_SICHERUNG_STATUS: sicherungStatus,
        CENTRIC_STATIK: statik,
        CENTRIC_ABLAGE: "dateien",
        CENTRIC_PFEFFER: PFEFFER,
        CENTRIC_AUFRAEUMEN: "an",
        CENTRIC_DATENSCHUTZLAUF: "vorschau",
        CENTRIC_UEBERWACHUNG: "an",
        CENTRIC_ZUSTELL_TAKT: "an",
        CENTRIC_AUSFALLKETTE_AN: "false",
        CENTRIC_KI_ANBIETER_LIVE: "aus",
        CENTRIC_GEMINI_GLOBAL_FREIGABE: "aus",
      },
    });

    const gesund = await fetch(`${s.basis}/gesund`);
    expect(gesund.status).toBe(200);
    expect(await gesund.json()).toEqual({ status: "ok" });

    // Echtes SIGTERM schicken, während Takte scharf und KI-Nachholen potenziell noch aktiv sind.
    const t0 = Date.now();
    const exitInfo = await new Promise((resolve) => {
      const killTimer = setTimeout(() => { s.kind.kill("SIGKILL"); }, 10_000);
      s.kind.once("exit", (code, signal) => {
        clearTimeout(killTimer);
        resolve({ code, signal });
      });
      s.kind.kill("SIGTERM");
    });
    const dauerMs = Date.now() - t0;
    const logs = s.log();

    expect(exitInfo.signal).toBeNull();
    expect(exitInfo.code).toBe(0);
    expect(dauerMs).toBeLessThan(8_000);
    expect(logs).toContain("SIGTERM: Server wird beendet");
    expect(logs).not.toContain("Beenden erzwungen");
    expect(logs).not.toContain("w30-geheim-raum-");
    expect(logs).not.toContain("UnhandledPromiseRejection");
  });

  it("verdrahtet abbruch-Signal in alle 6 aufraeumen-Teiljobs und wartet auf ueberwachungDrain", () => {
    const src = readFileSync(path.join(WURZEL, "server.mjs"), "utf8");
    for (const aufruf of [
      /datenschutzLauf\([\s\S]{0,120}abbruch:\s*\(\)\s*=>\s*beendet/,
      /spurFristLauf\([\s\S]{0,120}abbruch:\s*\(\)\s*=>\s*beendet/,
      /eingangFristLauf\([\s\S]{0,120}abbruch:\s*\(\)\s*=>\s*beendet/,
      /uebergangLauf\([\s\S]{0,120}abbruch:\s*\(\)\s*=>\s*beendet/,
      /altfehlerLauf\([\s\S]{0,120}abbruch:\s*\(\)\s*=>\s*beendet/,
      /verfallLauf\([\s\S]{0,120}abbruch:\s*\(\)\s*=>\s*beendet/,
    ]) {
      expect(src, String(aufruf)).toMatch(aufruf);
    }
    expect(src).toContain("const ueberwachungDrain = ueberwachungStoppen();");
    expect(src).toContain("ueberwachungDrain");
  });
});

describe("ID 83: Kooperativer abbruch in aufraeumen-Teiljobs & Überwachungs-Drain", () => {
  it("datenschutzLauf bricht zwischen Räumen sauber ab, ohne Vermerk zu überschreiben", async () => {
    const store = memStore({
      "kern:r1": { version: 9, mandanten: [{ id: "m1", personen: [] }] },
      "kern:r2": { version: 9, mandanten: [{ id: "m2", personen: [] }] },
      "feeddaten:f1": { x: 1 },
    });
    let gestoppt = false;
    const origGetMeta = store.getWithMetadata.bind(store);
    store.getWithMetadata = async (k) => {
      const res = await origGetMeta(k);
      if (k === "kern:r1") gestoppt = true;
      return res;
    };
    const erg = await datenschutzLauf(store, {
      jetzt: new Date("2026-12-27T10:00:00Z"),
      modus: "vorschau",
      spur: false,
      abbruch: () => gestoppt,
    });
    expect(erg.abgebrochen).toBe(true);
    expect(erg.raeume).toBe(1);
    expect(erg.feeddatenFaellig).toBe(0);
    expect(store.daten.has(DS_VERMERK)).toBe(false);
  });

  it("feeddatenRaeumen, altlinksBereinigen und testansprueche brechen zwischen Einträgen ab", async () => {
    const sFeed = memStore({ "feeddaten:a": { x: 1 }, "feeddaten:b": { x: 2 } });
    const vFeed = { feeddatenGeloescht: 0, feeddatenFaellig: 0, feeddatenZurueckgehalten: 0, fehler: [] };
    let feedStopp = false;
    const origFeedDel = sFeed.delete.bind(sFeed);
    sFeed.delete = async (k) => { await origFeedDel(k); feedStopp = true; };
    const feedAbbr = await feeddatenRaeumen(sFeed, { loeschen: true, vermerk: vFeed, abbruch: () => feedStopp });
    expect(feedAbbr).toBe(true);
    expect(vFeed.feeddatenGeloescht).toBe(1);
    expect(sFeed.daten.has("feeddaten:b")).toBe(true);

    envSetzen({ CENTRIC_KALENDER_UMSTELLUNG: "true", CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE: "raum1/m1=2027-01-01" });
    const sAlt = memStore({
      "feed:h1": { bestand: "raum1", mandantId: "m1" },
      "feed:h2": { bestand: "raum1", mandantId: "m1" },
    });
    const vAlt = { kalenderAltlinksBereinigt: 0, kalenderAltlinksFaellig: 0, kalenderAltlinksZurueckgehalten: 0, fehler: [] };
    let altStopp = false;
    const origAltGet = sAlt.get.bind(sAlt);
    sAlt.get = async (k) => { const r = await origAltGet(k); altStopp = true; return r; };
    const altAbbr = await altlinksBereinigen(sAlt, {
      heute: "2027-06-01",
      loeschen: false,
      vermerk: vAlt,
      abbruch: () => altStopp,
    });
    expect(altAbbr).toBe(true);
    expect(vAlt.kalenderAltlinksFaellig).toBe(1);

    const sTest = memStore({
      "testanspruch:a": { zeit: "2020-01-01T00:00:00Z" },
      "testanspruch:b": { zeit: "2020-01-01T00:00:00Z" },
    });
    const vTest = { testanspruchGeloescht: 0, testanspruchFaellig: 0, testanspruchZurueckgehalten: 0, fehler: [] };
    let testStopp = false;
    const origTestGet = sTest.get.bind(sTest);
    sTest.get = async (k) => { const r = await origTestGet(k); testStopp = true; return r; };
    const testAbbr = await testansprueche(sTest, {
      jetzt: new Date("2026-12-27T10:00:00Z"),
      loeschen: false,
      vermerk: vTest,
      abbruch: () => testStopp,
    });
    expect(testAbbr).toBe(true);
    expect(vTest.testanspruchFaellig).toBe(1);
  });

  it("testansprueche meldet Abbruch auf dem letzten Schlüssel in nacheinander und datenschutzLauf überschreibt Vermerk nicht", async () => {
    const sDirekt = memStore({
      "testanspruch:letzter": { zeit: "2020-01-01T00:00:00Z" },
    });
    const vDirekt = { testanspruchGeloescht: 0, testanspruchFaellig: 0, testanspruchZurueckgehalten: 0, fehler: [] };
    let direktStopp = false;
    const origDirektGet = sDirekt.get.bind(sDirekt);
    sDirekt.get = async (k) => {
      const r = await origDirektGet(k);
      if (k === "testanspruch:letzter") direktStopp = true;
      return r;
    };
    const direktAbbr = await testansprueche(sDirekt, {
      jetzt: new Date("2026-12-27T10:00:00Z"),
      loeschen: true,
      vermerk: vDirekt,
      abbruch: () => direktStopp,
    });
    expect(direktAbbr).toBe(true);
    expect(vDirekt.testanspruchFaellig).toBe(1);
    expect(vDirekt.testanspruchGeloescht).toBe(0);
    expect(sDirekt.daten.has("testanspruch:letzter")).toBe(true);

    const vorherigerVermerk = { zeit: "2026-12-26T00:00:00.000Z", vorherig: true };
    const sLauf = memStore({
      [DS_VERMERK]: vorherigerVermerk,
      "testanspruch:letzter": { zeit: "2020-01-01T00:00:00Z" },
    });
    let laufStopp = false;
    const origLaufGet = sLauf.get.bind(sLauf);
    sLauf.get = async (k) => {
      const r = await origLaufGet(k);
      if (k === "testanspruch:letzter") laufStopp = true;
      return r;
    };
    const erg = await datenschutzLauf(sLauf, {
      jetzt: new Date("2026-12-27T10:00:00Z"),
      modus: "an",
      spur: false,
      regeln: alleBestaetigt(),
      abbruch: () => laufStopp,
    });
    expect(erg.abgebrochen).toBe(true);
    expect(erg.testanspruchFaellig).toBe(1);
    expect(erg.testanspruchGeloescht).toBe(0);
    expect(sLauf.daten.has("testanspruch:letzter")).toBe(true);
    expect(sLauf.daten.get(DS_VERMERK)).toEqual(vorherigerVermerk);
  });

  it("spurAufraeumen und spurFristLauf respektieren abbruch ohne Vermerk-Überschreiben", async () => {
    const tmp = await neuesTemp("spur");
    envSetzen({ CENTRIC_DATEN: tmp, CENTRIC_ABLAGE: "dateien" });
    const { getStore } = await import("../server/lib/ablage.mjs");
    const spurStore = getStore({ name: "centric-spur", consistency: "strong" });
    await spurStore.setJSON("2026-10-01/fehler/a", { zeit: "2026-10-01T10:00:00Z" });
    await spurStore.setJSON("2026-10-02/fehler/b", { zeit: "2026-10-02T10:00:00Z" });

    let nSpur = 0;
    const sRes = await spurAufraeumen({
      jetzt: new Date("2026-12-27T10:00:00Z"),
      trocken: false,
      abbruch: () => ++nSpur > 2,
    });
    expect(sRes.abgebrochen).toBe(true);
    expect(sRes.geloescht).toBe(1);
    expect(await spurStore.get("2026-10-02/fehler/b")).not.toBeNull();

    const store = memStore({
      selbststarts: [{ raum: "t-1", angelegt: "2026-01-01T00:00:00Z", herkunft: "h-1" }],
    });
    const fRes = await spurFristLauf(store, {
      jetzt: new Date("2026-12-27T10:00:00Z"),
      regeln: alleBestaetigt(),
      abbruch: () => true,
    });
    expect(fRes.abgebrochen).toBe(true);
    expect(store.daten.has(SPUR_VERMERK)).toBe(false);
    expect(store.daten.get("selbststarts")[0].herkunft).toBe("h-1");
  });

  it("eingangFristLauf, uebergangLauf, altfehlerLauf und verfallLauf respektieren abbruch", async () => {
    const sEingang = memStore();
    await eingangSpeichern(sEingang, { anliegen: "kontakt", name: "Ada", mail: "ada@example.org", nachricht: "Hallo Testnachricht" }, {
      jetzt: Date.parse("2026-01-01T00:00:00Z"),
    });
    const kRes = await eingangFristLauf(sEingang, { jetzt: Date.parse("2026-12-27T00:00:00Z"), abbruch: () => true });
    expect(kRes.abgebrochen).toBe(true);
    expect(sEingang.daten.get(EINGANG_SCHLUESSEL)).toHaveLength(1);

    const tmp = await neuesTemp("subjobs");
    envSetzen({
      CENTRIC_DATEN: tmp,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_PFEFFER: PFEFFER,
      CENTRIC_TEILSPEICHERUNG: "true",
      CENTRIC_TEILPUT_INKREMENTELL: "true",
      CENTRIC_LOHN_FREIGABE_PERSON: "true",
    });

    const uStore = memStore({
      "code:a": { bestand: "r1", mandantId: "m1", rolle: "mitarbeiter", person: null },
      "code:b": { bestand: "r2", mandantId: "m2", rolle: "mitarbeiter", person: null },
      "kern:r1": { version: 9, mandanten: [{ id: "m1", personen: [] }] },
      "kern:r2": { version: 9, mandanten: [{ id: "m2", personen: [] }] },
    });
    const uRes = await uebergangLauf(uStore, { jetzt: new Date("2026-12-27T10:00:00Z"), abbruch: () => true });
    expect(uRes.abgebrochen).toBe(true);
    expect(uRes.gemeldet).toBe(0);

    const aStore = memStore({
      "kern:r1": { version: 9, mandanten: [{ id: "m1", personen: [], dienstarten: [], abweichungen: {} }] },
      "kern:r2": { version: 9, mandanten: [{ id: "m2", personen: [], dienstarten: [], abweichungen: {} }] },
    });
    let altLaufStopp = false;
    const origAltLaufGet = aStore.getWithMetadata.bind(aStore);
    aStore.getWithMetadata = async (k) => {
      const r = await origAltLaufGet(k);
      if (k === "kern:r1") altLaufStopp = true;
      return r;
    };
    const aRes = await altfehlerLauf(aStore, { jetzt: new Date("2026-12-27T10:00:00Z"), abbruch: () => altLaufStopp });
    expect(aRes.abgebrochen).toBe(true);
    expect(aRes.raeume).toBe(1);

    const vStore = memStore({
      "kern:r1": { version: 9, mandanten: [{ id: "m1", personen: [] }] },
      "kern:r2": { version: 9, mandanten: [{ id: "m2", personen: [] }] },
    });
    const vRes = await verfallLauf(vStore, { jetzt: new Date("2026-12-27T10:00:00Z"), abbruch: () => true });
    expect(vRes.abgebrochen).toBe(true);
    expect(vRes.verfallen).toBe(0);
  });

  it("ueberwachungStarten liefert beim Stoppen ein Drain-Promise", async () => {
    const tmp = await neuesTemp("ueberwachung");
    envSetzen({ CENTRIC_DATEN: tmp, CENTRIC_ABLAGE: "dateien", CENTRIC_ALARM_WEBHOOK: undefined });
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const stopp = ueberwachungStarten();
    const drain = stopp();
    expect(drain).toBeInstanceOf(Promise);
    await expect(drain).resolves.toBeUndefined();
  });
});

describe("Ausfallkette: global AUSFALLKETTE_AN=false & Pro-Mandant-Opt-in", () => {
  it("bleibt global fail-closed und erfordert vollständige Zustellprüfung + freigabeRef je Betrieb", () => {
    expect(AUSFALLKETTE_AN).toBe(false);
    expect(ausfallketteMasterAn({})).toBe(false);
    expect(ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: "false", AUSFALLKETTE_AN: "true" })).toBe(false);
    expect(ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: "aus" })).toBe(false);

    const ohnePruefung = {
      einstellungen: { ausfallkette: { an: true, freigabeRef: "REF-SECRET-1" } },
    };
    const b1 = ausfallketteBereitschaft(ohnePruefung, { env: { CENTRIC_AUSFALLKETTE_AN: "true" } });
    expect(b1.bereit).toBe(false);
    expect(b1.aktiv).toBe(false);
    expect(b1.fehlend).toContain("ZUSTELLPRUEFUNG_OFFEN");
    expect(JSON.stringify(b1)).not.toContain("REF-SECRET-1");

    const vollstaendig = {
      einstellungen: {
        ausfallkette: {
          an: true,
          freigabeRef: "REF-SECRET-2",
          zustellpruefungOk: true,
          zustellpruefungAm: "2026-12-27",
          zustellpruefungRef: "PROBE-MAIL-PUSH-1",
        },
      },
    };
    expect(istAusfallketteAktiv(vollstaendig, false)).toBe(false);
    expect(istAusfallketteAktiv(vollstaendig, true)).toBe(true);
    const b2 = ausfallketteBereitschaft(vollstaendig, { env: { CENTRIC_AUSFALLKETTE_AN: "false" } });
    expect(b2.bereit).toBe(false);
    expect(b2.fehlend).toEqual(["MASTER_SCHALTER_AUS"]);
  });
});

describe("01.03, 25.01 & PB-39: Bereitschaft & Datenschutz ohne Versand an Dritte", () => {
  it("01.03 Kontaktformular: aus=404, ohne Origin=403, Honigtopf still, ohne Mailweg interne Ablage ohne Versand", async () => {
    const tmp = await neuesTemp("kontakt");
    const gesendet = [];
    const handler = kontaktHandler({
      senden: async (an, betreff, text) => { gesendet.push({ an, betreff, text }); return { ok: true }; },
    });

    envSetzen({ CENTRIC_KONTAKTFORMULAR: undefined, CENTRIC_PFEFFER: PFEFFER, CENTRIC_DATEN: tmp, CENTRIC_ABLAGE: "dateien" });
    const rAus = await handler(new Request("http://localhost/api/kontakt", {
      method: "POST",
      headers: { origin: "https://centric-dienstplanung.de", "content-type": "application/json" },
      body: "{}",
    }));
    expect(rAus.status).toBe(404);

    envSetzen({
      CENTRIC_KONTAKTFORMULAR: "true",
      CENTRIC_KONTAKT_POSTFACH: undefined,
      CENTRIC_KONTAKT_HERKUNFT: "https://centric-dienstplanung.de",
    });
    const rNoOrigin = await handler(new Request("http://localhost/api/kontakt", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    }));
    expect(rNoOrigin.status).toBe(403);

    const marke = markeAusstellen(Date.now() - 10_000);
    const rHonig = await handler(new Request("http://localhost/api/kontakt", {
      method: "POST",
      headers: {
        origin: "https://centric-dienstplanung.de",
        "content-type": "application/json",
        "x-forwarded-for": "10.30.0.1",
      },
      body: JSON.stringify({
        anliegen: "kontakt",
        name: "Bot",
        mail: "bot@example.invalid",
        nachricht: "Hallo Spamtext lang genug",
        website: "https://spam.example",
        marke,
      }),
    }));
    expect(rHonig.status).toBe(200);
    expect(gesendet).toHaveLength(0);

    const rGespeichert = await handler(new Request("http://localhost/api/kontakt", {
      method: "POST",
      headers: {
        origin: "https://centric-dienstplanung.de",
        "content-type": "application/json",
        "x-forwarded-for": "10.30.0.2",
      },
      body: JSON.stringify({
        anliegen: "kontakt",
        name: "Max Mustermann",
        mail: "max@example.org",
        nachricht: "Testanfrage ohne externen Versand.",
        einwilligung: true,
        marke: markeAusstellen(Date.now() - 10_000),
      }),
    }));
    expect(rGespeichert.status).toBe(200);
    const body = await rGespeichert.json();
    expect(body.zustellung).toBe("gespeichert");
    expect(body.hinweis).toContain("nicht eingerichtet");
    expect(gesendet).toHaveLength(0);
  });

  it("25.01 & PB-39: Krankmeldungs-Hinweis PII-frei, SMTP/VAPID-Checks, SSRF-Guard & 404/410-Klasse", async () => {
    const betrieb = {
      id: "m-w30",
      name: "Klinik Test",
      einheiten: [{ id: "e1", name: "Station 1" }],
      dienstarten: [{ id: "F", name: "Früh", kurz: "F" }],
      personen: [
        { id: "p-ma", vorname: "Erika", nachname: "Musterfrau", rolle: "mitarbeiter", status: "aktiv", zugehoerigkeit: [{ einheitId: "e1", ab: "2026-01-01" }] },
        { id: "p-pl", vorname: "Petra", nachname: "Planung", rolle: "planer", status: "aktiv", email: "pl@example.invalid" },
      ],
      abweichungen: { "p-ma|2026-12-28": "F" },
      krankmeldungen: [],
      nachrichten: [],
    };
    const gem = krankmeldungMelden(
      betrieb,
      { personId: "p-ma", rolle: "mitarbeiter" },
      { von: "2026-12-28", bis: "2026-12-28", notiz: "Diagnose Grippe J10", clientEventId: "w30-evt-1" },
      new Date("2026-12-27T08:00:00Z"),
      "km-w30-1",
    );
    const mit = krankmeldungMitteilungen(betrieb, gem.mandant, "p-ma", "2026-12-27");
    const msg = mit.nachrichten.find((n) => n.personId === "p-pl");
    const h = hinweis(msg);
    const ziel = pushZiel(msg);
    const zusammen = JSON.stringify({ h, ziel, titel: msg.titel, text: msg.text });
    expect(zusammen).not.toMatch(/Erika|Musterfrau|Grippe|J10|krank|2026-12-28/i);
    expect(h.titel).toBe("Neue Meldung zur Abwesenheit");
    expect(ziel).toBe("lage");

    const pw = "SuperSecretSmtp30!";
    expect(smtpKonfig({
      CENTRIC_MAIL_WEG: "smtp",
      CENTRIC_SMTP_HOST: "smtp.ionos.com",
      CENTRIC_SMTP_BENUTZER: "mailer@example.org",
      CENTRIC_SMTP_PASSWORT: pw,
      CENTRIC_SMTP_ABSENDER: "CENTRIC <mailer@example.org>",
    })).toMatchObject({ zustand: "smtp", port: 465, sicher: "tls" });
    const gemischt = smtpKonfig({
      CENTRIC_MAIL_WEG: "smtp",
      RESEND_API_KEY: "re_dummy",
      CENTRIC_SMTP_HOST: "smtp.ionos.com",
      CENTRIC_SMTP_BENUTZER: "mailer@example.org",
      CENTRIC_SMTP_PASSWORT: pw,
      CENTRIC_SMTP_ABSENDER: "mailer@example.org",
    });
    expect(gemischt.zustand).toBe("fehler");
    expect(JSON.stringify(gemischt)).not.toContain(pw);

    envSetzen({
      CENTRIC_MAIL_WEG: undefined,
      RESEND_API_KEY: undefined,
      VAPID_PUBLIC: "   ",
      VAPID_PRIVATE: " \t ",
    });
    expect(await sendeMail("test@example.invalid", h.titel, h.text)).toMatchObject({ ok: true, trocken: true });
    expect(await sendePush(
      { endpoint: "https://fcm.googleapis.com/fcm/send/w30", keys: { p256dh: "AAAA", auth: "BBBB" } },
      h.titel,
      h.text,
      ziel,
    )).toEqual({ ok: true, trocken: true });

    expect(pushEndpunktErlaubt("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(pushEndpunktErlaubt("https://web.push.apple.com/QBSx")).toBe(true);
    expect(pushEndpunktErlaubt("https://127.0.0.1/hook")).toBe(false);
    expect(pushEndpunktErlaubt("https://127.0.0.1;.push.apple.com/x")).toBe(false);
    expect(pushKlasse(404)).toBe("erloschen");
    expect(pushKlasse(410)).toBe("erloschen");
    expect(pushKlasse(401)).toBe("konfiguration");
  });
});
