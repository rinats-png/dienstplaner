/* ==========================================================================
   SURGE-W38 (Post-#889): Vertragsannahme-Anker-Verdrahtung, GET /api/demos-Bucket,
   herkunftErlaubt-Härtung, Schlüssel-Kappung, W58 F-04 (Art. 16 Revierkontrolle) und
   F-07 (QA-Testausgang Mandantenbindung + Bremse). Rein synthetisch.
   ========================================================================== */
// zeit-ok: keine Zeitabhängigkeit außer gekappten Zählern.

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import * as S from "../server/lib/schutz.mjs";
import { revierkontrolleZusammen } from "../server/lib/modul-revierkontrolle.mjs";

const quelle = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8");

describe("W38-1a: daten.mjs verdrahtet den Vertragsannahme-Anker", () => {
  it("nutzt verankertes Lesen/Schreiben und den Wächter, keine rohen annahmeLesen/-Schreiben-Aufrufe mehr", async () => {
    const q = await quelle("server/funktionen/daten.mjs");
    expect(q).toMatch(/import \{[^}]*vertragsannahmeAnkerWaechter[^}]*\} from "\.\.\/lib\/vertragsannahme-anker-pruef\.mjs"/);
    expect(q).toMatch(/import \{[^}]*annahmeLesenVerankert[^}]*annahmeSchreibenVerankert[^}]*\} from "\.\.\/lib\/vertragsannahme-anker\.mjs"/);
    expect(q).not.toMatch(/\bawait annahmeLesen\(/);
    expect(q).not.toMatch(/\bawait annahmeSchreiben\(/);
    expect(q).toMatch(/annahmeLesenVerankert\(store, s\.bestand, betriebU, ankerOptU\)/);
    expect(q).toMatch(/annahmeLesenVerankert\(store, raumV, mandantV, ankerOptV\)/);
    expect(q).toMatch(/annahmeSchreibenVerankert\(store, s\.bestand, betriebU, rU\.kette, ankerOptU\)/);
    expect(q).toMatch(/await vertragsannahmeAnkerWaechter\(\{ store, raum: s\.bestand, mandantId: betriebU/);
    /* Wächter läuft vor dem Schreiben */
    expect(q.indexOf("vertragsannahmeAnkerWaechter({ store")).toBeLessThan(q.indexOf("annahmeSchreibenVerankert(store, s.bestand"));
  });
});

describe("W38-1b: GET /api/demos hat einen eigenen Bucket", () => {
  it("GRENZEN.demos existiert getrennt von demo; daten.mjs nutzt ihn nur für die Liste", async () => {
    expect(S.GRENZEN.demos).toBeTruthy();
    expect(S.GRENZEN.demos).not.toBe(S.GRENZEN.demo);
    const q = await quelle("server/funktionen/daten.mjs");
    expect(q).toMatch(/bremse\("demos", kennung\(req, null\)\)/);
    expect(q).toMatch(/bremse\("demo", kd\)/);
  });
  it("viele Listenaufrufe verbrauchen das Kontingent von POST /api/demo nicht", async () => {
    const k = `w38-demos-${Math.random().toString(36).slice(2)}`;
    for (let i = 0; i < S.GRENZEN.demo.versuche + 5; i++) await S.bremse("demos", k);
    const r = await S.bremse("demo", k);
    expect(r.frei).toBe(true);
  });
});

describe("W38-2: herkunftErlaubt gehärtet", () => {
  const req = (methode, kopf, url = "https://app.example/api/x") => new Request(url, { method: methode, headers: kopf });
  it("weist Scheme-Downgrade (http-Origin auf https-Anfrage) ab", () => {
    expect(S.herkunftErlaubt(req("POST", { origin: "http://app.example" }))).toBe(false);
    expect(S.herkunftErlaubt(req("POST", { origin: "https://app.example" }))).toBe(true);
    /* TLS-terminierender Proxy: intern http, Origin https bleibt gültig */
    expect(S.herkunftErlaubt(req("POST", { origin: "https://app.example" }, "http://app.example/api/x"))).toBe(true);
  });
  it('weist Origin "null" und leeren Origin bei Schreibmethoden ab; ohne Kopf und lesend frei', () => {
    expect(S.herkunftErlaubt(req("POST", { origin: "null" }))).toBe(false);
    expect(S.herkunftErlaubt(req("POST", { origin: "" }))).toBe(false);
    expect(S.herkunftErlaubt(req("POST", { origin: "   " }))).toBe(false);
    expect(S.herkunftErlaubt(req("POST", {}))).toBe(true);
    expect(S.herkunftErlaubt(req("GET", { origin: "null" }))).toBe(true);
  });
  it("weist leeren Host und fremde Schemes ab", () => {
    expect(S.herkunftErlaubt(req("POST", { origin: "file:///x" }))).toBe(false);
    expect(S.herkunftErlaubt(req("POST", { origin: "https://" }))).toBe(false);
  });
});

describe("W38-2: Schlüssel-Kappung der Prozesskarten", () => {
  it("kappt lange Schlüssel deterministisch, kurze bleiben, Präfix bleibt", () => {
    expect(S.schluesselKappen("kurz")).toBe("kurz");
    const lang = `sperrv:${"x".repeat(5000)}`;
    const a = S.schluesselKappen(lang);
    expect(a.length).toBeLessThanOrEqual(S.SCHLUESSEL_MAX);
    expect(a.startsWith("sperrv:")).toBe(true);
    expect(S.schluesselKappen(lang)).toBe(a);
    expect(S.schluesselKappen(`sperrv:${"x".repeat(4999)}y`)).not.toBe(a);
  });
  it("bremse zählt mit überlanger Kennung weiter (Grenze greift, Karte nimmt nur gekappte Schlüssel auf)", async () => {
    const k = "y".repeat(10000);
    const n = S.GRENZEN.lesen.versuche;
    let gesperrt = false;
    for (let i = 0; i < n * 3 && !gesperrt; i++) gesperrt = !(await S.bremse("lesen", k)).frei;
    expect(gesperrt).toBe(true);
  });
});

describe("W38-3a: W58 F-04 revierkontrolleZusammen lässt Art. 16 auf abgeschaltetem Modul zu", () => {
  const alt = { reviere: [{ id: "r1", name: "Alt" }] };
  const neu = { reviere: [{ id: "r1", name: "Berichtigt" }] };
  it("berichtigung-Ausnahme umgeht den Aktiv-Guard, ohne Ausnahme bleibt er gesperrt", () => {
    const ohne = revierkontrolleZusammen(alt, neu, "leitung", {});
    expect(ohne.code).toBe("MODUL_WIRKT_NICHT");
    const ber = revierkontrolleZusammen(alt, neu, "leitung", { ausnahme: { modul: "revierkontrolle", art: "berichtigung" } });
    expect(ber.code).not.toBe("MODUL_WIRKT_NICHT");
    expect(ber.code).not.toBe("MITBESTIMMUNG_FEHLT");
    const loe = revierkontrolleZusammen(alt, neu, "leitung", { ausnahme: { modul: "revierkontrolle", art: "loeschung" } });
    expect(loe.code).not.toBe("MODUL_WIRKT_NICHT");
  });
  it("fremde Module oder Arten öffnen den Guard nicht", () => {
    expect(revierkontrolleZusammen(alt, neu, "leitung", { ausnahme: { modul: "andere", art: "berichtigung" } }).code).toBe("MODUL_WIRKT_NICHT");
    expect(revierkontrolleZusammen(alt, neu, "leitung", { ausnahme: { modul: "revierkontrolle", art: "sonst" } }).code).toBe("MODUL_WIRKT_NICHT");
  });
});

describe("W38-3b: W58 F-07 QA-Testausgang", () => {
  const WIRT = "127.0.0.1:3000";
  const RAUM_A = "qa-w38-a";
  const RAUM_B = "qa-w38-b";
  let wurzel, zustand, handler, sitzungAnlegen, nr = 0;
  const mandant = (id) => ({ id, name: id, branche: "sicherheit", tarif: "basis", standorte: [{ id: "s1", name: "H" }],
    einheiten: [{ id: "e1", name: "T", versatzTage: 0, standortId: "s1" }], personen: [], plan: {}, schichtmodelle: [] });

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w38-qa-"));
    zustand = await mkdtemp(path.join(tmpdir(), "centric-w38-qa-z-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ZUSTAND = zustand;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-w38-qa-testausgang-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    const store = getStore({ name: "centric", consistency: "strong" });
    handler = (await import("../server/funktionen/qa-testausgang.mjs")).default;
    const B = await import("../server/lib/bestand.mjs");
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
    await B.bestandSchreiben(store, RAUM_A, { mandanten: [mandant("m-a")] }, { durch: "Test-Setup" });
    await B.bestandSchreiben(store, RAUM_B, { mandanten: [mandant("m-b")] }, { durch: "Test-Setup" });
  }, 60000);
  afterEach(() => { delete process.env.CENTRIC_QA_MODUS; });
  afterAll(async () => {
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
    if (zustand) await rm(zustand, { recursive: true, force: true });
  });

  async function post(token, rumpf) {
    nr += 1;
    const res = await handler(new Request(`http://${WIRT}/api/qa/testausgang/test-eintrag`, {
      method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${token}`, "x-forwarded-for": `10.38.0.${nr % 250}` },
      body: JSON.stringify(rumpf),
    }), {});
    return res.status;
  }

  it("raumgebundener Betreiber darf keinen Mandanten eines fremden Raums vermerken", async () => {
    process.env.CENTRIC_QA_MODUS = "1";
    let btJetzt = Date.parse("2026-12-20T10:00:15.000Z");
    vi.useFakeTimers({ now: btJetzt, toFake: ["Date"] });
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const K = await import("../server/lib/konten.mjs");
      const ZF = await import("../server/lib/zweifaktor.mjs");
      const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });
      const btSchluessel = "pruef-w38-qa-bt";
      await K.kontoSchreiben(store, btSchluessel, {
        bestand: RAUM_A, name: "QA Betreiber", rolle: "betreiber", person: null, betrieb: null, mandantId: null,
        angelegt: new Date(btJetzt).toISOString(),
      });
      const btFid = BZ.betreiberZweifaktorId(btSchluessel);
      const btEin = await ZF.zweifaktorBeginnen(store, btFid, { name: "QA Betreiber" });
      const btGeheim = ZF.base32Dekodieren(btEin.geheimnis);
      let btSchritt = ZF.schrittZu(btJetzt);
      await ZF.zweifaktorBestaetigen(store, btFid, ZF.hotp(btGeheim, btSchritt), btJetzt);
      const btCode = () => {
        btJetzt += 30_000;
        vi.setSystemTime(btJetzt);
        btSchritt = Math.max(btSchritt + 1, ZF.schrittZu(btJetzt));
        return ZF.hotp(btGeheim, btSchritt);
      };
      const s = await sitzungAnlegen({ bestand: RAUM_A, name: "QA Betreiber", rolle: "betreiber", person: null, betrieb: null, mandantId: null, einheit: null, konto: btSchluessel, zweifaktor: true }, 3600 * 1000);
      expect(await post(s.token, { art: "mail", mandantId: "m-b", zweifaktor: btCode() })).toBe(403);
      expect(await post(s.token, { art: "mail", mandantId: "m-unbekannt", zweifaktor: btCode() })).toBe(403);
      expect(await post(s.token, { art: "mail", mandantId: "m-a", zweifaktor: btCode() })).toBe(201);
      expect(await post(s.token, { art: "mail", zweifaktor: btCode() })).toBe(201);
    } finally {
      vi.useRealTimers();
    }
  });

  it("der Handler bremst auch im QA-Modus", async () => {
    const q = await quelle("server/funktionen/qa-testausgang.mjs");
    expect(q).toMatch(/await bremse\(req\.method === "GET" \? "bestandlesen" : "schreiben"/);
    expect(q.indexOf("await bremse(")).toBeGreaterThan(q.indexOf("const auth = await sitzungPruefen"));
  });
});
