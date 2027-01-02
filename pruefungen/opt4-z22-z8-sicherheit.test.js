/* ==========================================================================
   OPT-4 / FN:Z22 / FN:Z8 — Sicherheits- und Paritätsprüfung

   1. OPT-4 (Server, Fail-Closed-Parität):
      - Ist das Ablösebuch nicht prüfbar (`grund: "buch"`), geben alle
        Konto-Faktor-Aktionen (`bestaetigen`, `wiederherstellung-neu`,
        `wechsel-beginnen`, `wechsel-bestaetigen`) 503 (`nicht-pruefbar`)
        zurück — nie 401 (`zweifaktor-falsch`).
      - `kontoFaktorStand` und `zweifaktorAktion: "stand"` liefern die
        geheimnisfreien Felder `wiederherstellungUebrig`,
        `wiederherstellungNeuNoetig` und `pflicht` (sinkt nach Verbrauch,
        springt nach `wiederherstellung-neu` auf 10 zurück).
      - `faktorTor` bremst auch Nicht-6-Ziffern-Versuche (z. B.
        Wiederherstellungscodes oder Tippfehler) auf `wiederherstellung-neu`
        und `wechsel-beginnen` (Parität mit betreiber-zweifaktor.mjs).
      - Audit-Protokoll (`centric-spur`) speichert den vollen Aktionsnamen
        (`wiederherstellung-neu`, `wechsel-beginnen`, `wechsel-bestaetigen`),
        ohne Passwort, TOTP-Geheimnis, TOTP-Code oder Wiederherstellungscode.
      - BE-2 A1: `zweifaktorAktion: "abschalten"` bleibt 400 (kein Online-Abschalten).
   2. FN:Z8 (Schalter `CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT`):
      - Code-Default aus (kompatibel zu Bestandstests/Zugängen).
      - Nur genau „1“ (getrimmt) aktiviert die Pflicht und spiegelt sie in
        `stand.pflicht` sowie in `/api/account/betrieb` (403 `einrichten`).
      - Abweichende Werte („true“, „ja“) lassen die Pflicht aus und warnen
        über `rollenPflichtUnerwartet()`.
   3. FN:Z22 (Konto-UI & Crystal 1.5):
      - `K.faktorStand` sendet Ausweis nur im POST-Rumpf.
      - `KontoFaktorStatusKarte` (0 Inline-Stile, 0 native Dialoge,
        0 Browser-Speicher, 0 Farbliterale im CSS, `<Fenster>` für den
        BE-2-A1-Abschalthinweis) rendert sauber für beide Sitzungsstände.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { hotp, base32Dekodieren, schrittZu, abloesebuchQuelle } from "../server/lib/zweifaktor.mjs";

const LIMIT = 60000;
const WIRT = "127.0.0.1:3000";
const EIGEN = `http://${WIRT}`;
const GUT = "Nordwind und Sonne 1846";
const T0 = Date.UTC(2026, 11, 20, 12, 0, 15);
const P_AN = "/api/account/anmelden";
const P_WAHL = "/api/account/betrieb";

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");

let wurzel, getStore, handler, KEKS, schutz, A, B, P, REG, PROV, KF, BZ, K, Karte;
let jetzt = T0;
const uhr = (ms) => { jetzt = ms; vi.setSystemTime(ms); };
const weiter = (s = 30) => uhr(jetzt + s * 1000);
const totp = (b32, d = 0) => hotp(base32Dekodieren(b32), schrittZu(jetzt) + d);
let zaehler = 0;
const herkunft = () => `10.94.${Math.floor(++zaehler / 250) + 1}.${(zaehler % 250) + 1}`;
let origZfGrenze;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  uhr(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-opt4-z22-z8-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-opt4-z22-z8-test-0123456789";
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  delete process.env.REDIS_REST_URL;
  delete process.env.REDIS_REST_TOKEN;
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  schutz = await import("../server/lib/schutz.mjs");
  origZfGrenze = { ...schutz.GRENZEN.zweifaktor };
  for (const art of ["anmelden-konto", "zweifaktor", "konto-sitzung"])
    if (schutz.GRENZEN[art]) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  schutz.WEITERE["anmelden-konto"] = { ziel: { versuche: 100000, fenster: 300 },
    gesamt: { versuche: 100000, fenster: 300 } };
  schutz.NOTGRENZEN["anmelden-konto"] = { versuche: 100000, fenster: 300, gesamt: 100000 };
  const modul = await import("../server/funktionen/anmeldung.mjs");
  handler = modul.default;
  KEKS = modul.COOKIE;
  A = await import("../server/lib/accounts.mjs");
  B = await import("../server/lib/bestand.mjs");
  P = await import("../server/lib/passwoerter.mjs");
  REG = await import("../server/lib/registrierung.mjs");
  PROV = await import("../server/lib/provisionierung.mjs");
  KF = await import("../server/lib/kontofaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  K = await import("../src/lib/konto-api.js");
  ({ KontoFaktorStatusKarte: Karte } = await import("../src/komponenten/konto-faktor-karte.jsx"));
}, LIMIT);

afterEach(() => {
  abloesebuchQuelle(undefined);
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  schutz.GRENZEN.zweifaktor = { ...schutz.GRENZEN.zweifaktor, versuche: 100000 };
});

afterAll(async () => {
  abloesebuchQuelle(undefined);
  schutz.GRENZEN.zweifaktor = origZfGrenze;
  vi.useRealTimers();
  await rm(wurzel, { recursive: true, force: true });
});

const laden = () => getStore({ name: "centric", consistency: "strong" });
const arbeitAblage = () => getStore({ name: "centric-sitzungen", consistency: "strong" });

async function anfrage({ pfad = P_AN, rumpf = {}, keks = null, ip = null } = {}) {
  const kopf = { "x-forwarded-for": ip || herkunft(), host: WIRT, origin: EIGEN, "content-type": "application/json" };
  if (keks) kopf.cookie = `${KEKS}=${keks}`;
  const a = await handler(new Request(`${EIGEN}${pfad}`, { method: "POST", headers: kopf, body: JSON.stringify(rumpf) }));
  const text = await a.clone().text();
  let daten = {}; try { daten = JSON.parse(text); } catch { /* leer */ }
  return { antwort: a, status: a.status, daten, text };
}

const keksWert = (kopf) => {
  const m = new RegExp(`${KEKS.replace(/[-$]/g, "\\$&")}=([^;]*)`).exec(String(kopf || ""));
  return m ? m[1] : null;
};

async function mitErsteinrichtung(was) {
  const s = laden();
  const email = `${was}-${++zaehler}@example.org`;
  const briefe = [];
  const start = await REG.registrierungStarten(s, { vorname: "Mara", nachname: "Beispiel",
    betriebsname: "Testbetrieb Sicherheit", email,
    versand: async (_an, _betreff, text) => { briefe.push(String(text)); return { ok: true, trocken: true }; } });
  expect(start.ok, `Start: ${start.grund}`).toBe(true);
  const link = (/#token=([A-Za-z0-9_-]+)/.exec(briefe[briefe.length - 1]) || [])[1];
  const v = await REG.emailVerifizieren(s, { token: link });
  expect((await REG.passwortMitNachweisSetzen(s, { fortsetzung: v.fortsetzung, passwort: GUT })).ok).toBe(true);
  const e = await PROV.testbetriebFuerAccountAnlegen(s, arbeitAblage(), { accountId: v.accountId, ersteinrichtung: true });
  expect(e.ok, `Provisionierung: ${e.grund}`).toBe(true);
  return { email, accountId: v.accountId, raum: e.raum, code: e.ersteinrichtung.code };
}

async function faktorEinrichten(konto) {
  const b = await anfrage({ rumpf: { email: konto.email, passwort: GUT, zweifaktorAktion: "beginnen",
    ersteinrichtungscode: konto.code } });
  expect(b.status, b.text).toBe(200);
  const f = await anfrage({ rumpf: { email: konto.email, passwort: GUT, zweifaktorAktion: "bestaetigen",
    ersteinrichtungscode: konto.code, zweifaktor: totp(b.daten.geheimnis) } });
  expect(f.status, f.text).toBe(200);
  weiter();
  return { geheimnis: b.daten.geheimnis, codes: f.daten.wiederherstellung };
}

async function schlichtesKonto(was, rolle = "planer") {
  const s = laden();
  const email = `${was}-${++zaehler}@example.org`;
  const e = await A.accountAnlegen(s, { email });
  expect(e.ok).toBe(true);
  await A.emailBestaetigen(s, e.account.id);
  const g = await A.passwortSetzen(s, e.account.id, await P.passwortAblegen(GUT));
  expect(g.ok).toBe(true);
  const raum = `t-opt4z8-${was}-${++zaehler}`;
  const kern = { version: 5, mandanten: [{ id: "m1", name: "Haus Z8",
    personen: [{ id: "p_1", vorname: "Klara", nachname: "Plan", rolle, status: "aktiv",
      zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }], bereich: "ALLE" }],
    einheiten: [{ id: "e1", name: "Bereich 1" }] }] };
  expect((await B.bestandSchreiben(s, raum, kern, { durch: "Pruefung" })).ok).toBe(true);
  expect((await A.mitgliedschaftAnlegen(s, { accountId: g.account.id, raum, betrieb: 0, mandantId: "m1",
    person: "p_1", rolle, status: "aktiv" })).ok).toBe(true);
  return { id: g.account.id, email, raum };
}

async function spurText() {
  const spur = getStore({ name: "centric-spur" });
  const { blobs } = await spur.list();
  const teile = [];
  for (const b of blobs) {
    const raw = await spur.get(b.key, { type: "text" }).catch(() => "");
    teile.push(String(raw || ""));
  }
  return teile.join("\n");
}

const kaputtesBuch = {
  pruefen: async () => { throw new Error("Ablösebuch unlesbar"); },
  vermerken: async () => ({ geschrieben: true }),
};

describe("OPT-4: Statusfelder, Fail-Closed-Buch, Audit-Protokoll und Bremse", () => {
  it("stand liefert geheimnisfreie Zähler/Pflicht (vorher, nach Einrichtung, nach Recovery-Verbrauch, nach Neugenerierung)", async () => {
    const K1 = await mitErsteinrichtung("stand");
    const s0 = await anfrage({ rumpf: { email: K1.email, passwort: GUT, zweifaktorAktion: "stand" } });
    expect(s0.status, s0.text).toBe(200);
    expect(s0.daten).toMatchObject({ ok: true, aktiv: false, ausstehend: false,
      wiederherstellungUebrig: 0, wiederherstellungNeuNoetig: false, pflicht: true });
    expect(s0.text).not.toMatch(/geheimnis|otpauth|wiederherstellung":/i);

    const F1 = await faktorEinrichten(K1);
    const st1 = await KF.kontoFaktorStand(laden(), K1.accountId);
    expect(st1).toMatchObject({ aktiv: true, ausstehend: false, wiederherstellungUebrig: 10, wiederherstellungNeuNoetig: false });

    const s1 = await anfrage({ rumpf: { email: K1.email, passwort: GUT, zweifaktorAktion: "stand" } });
    expect(s1.status).toBe(200);
    expect(s1.daten).toMatchObject({ ok: true, aktiv: true, wiederherstellungUebrig: 10, pflicht: true });
    expect(s1.text).not.toContain(F1.geheimnis);
    expect(s1.text).not.toContain(F1.codes[0]);

    /* Ein Recovery-Code verbrauchen → Zähler sinkt auf 9; Wiederverwendung wird abgewiesen. */
    const l1 = await anfrage({ rumpf: { email: K1.email, passwort: GUT, zweifaktor: F1.codes[0] } });
    expect(l1.status, l1.text).toBe(200);
    const replay = await anfrage({ rumpf: { email: K1.email, passwort: GUT, zweifaktor: F1.codes[0] } });
    expect(replay.status).toBe(401);
    const s2 = await anfrage({ rumpf: { email: K1.email, passwort: GUT, zweifaktorAktion: "stand" } });
    expect(s2.daten.wiederherstellungUebrig).toBe(9);

    /* Neue Wiederherstellungscodes → wieder 10; alter ungenutzter Code gilt nicht mehr. */
    const neu = await anfrage({ rumpf: { email: K1.email, passwort: GUT, zweifaktorAktion: "wiederherstellung-neu",
      zweifaktor: totp(F1.geheimnis) } });
    expect(neu.status, neu.text).toBe(200);
    weiter();
    const s3 = await anfrage({ rumpf: { email: K1.email, passwort: GUT, zweifaktorAktion: "stand" } });
    expect(s3.daten.wiederherstellungUebrig).toBe(10);
    expect((await anfrage({ rumpf: { email: K1.email, passwort: GUT, zweifaktor: F1.codes[1] } })).status).toBe(401);

    /* BE-2 A1: Online-Abschalten bleibt gesperrt (400). */
    expect((await anfrage({ rumpf: { email: K1.email, passwort: GUT, zweifaktorAktion: "abschalten",
      zweifaktor: totp(F1.geheimnis) } })).status).toBe(400);
  }, LIMIT);

  it("Fail-Closed: nicht prüfbares Ablösebuch liefert 503 faktor-buch statt 401 auf allen Faktor-Aktionen", async () => {
    /* 1. bestaetigen */
    const K2 = await mitErsteinrichtung("buch-best");
    const b2 = await anfrage({ rumpf: { email: K2.email, passwort: GUT, zweifaktorAktion: "beginnen",
      ersteinrichtungscode: K2.code } });
    expect(b2.status).toBe(200);
    abloesebuchQuelle(kaputtesBuch);
    const best503 = await anfrage({ rumpf: { email: K2.email, passwort: GUT, zweifaktorAktion: "bestaetigen",
      ersteinrichtungscode: K2.code, zweifaktor: totp(b2.daten.geheimnis) } });
    expect(best503.status, best503.text).toBe(503);
    expect(best503.daten.zweifaktor).toBe("nicht-pruefbar");

    /* 2. wiederherstellung-neu und wechsel-beginnen */
    abloesebuchQuelle(undefined);
    const K3 = await mitErsteinrichtung("buch-akt");
    const F3 = await faktorEinrichten(K3);
    abloesebuchQuelle(kaputtesBuch);
    const wh503 = await anfrage({ rumpf: { email: K3.email, passwort: GUT, zweifaktorAktion: "wiederherstellung-neu",
      zweifaktor: totp(F3.geheimnis) } });
    expect(wh503.status, wh503.text).toBe(503);
    expect(wh503.daten.zweifaktor).toBe("nicht-pruefbar");
    const wb503 = await anfrage({ rumpf: { email: K3.email, passwort: GUT, zweifaktorAktion: "wechsel-beginnen",
      zweifaktor: totp(F3.geheimnis) } });
    expect(wb503.status, wb503.text).toBe(503);
    expect(wb503.daten.zweifaktor).toBe("nicht-pruefbar");

    /* 3. wechsel-bestaetigen (Vorprüfung) */
    abloesebuchQuelle(undefined);
    const wb = await anfrage({ rumpf: { email: K3.email, passwort: GUT, zweifaktorAktion: "wechsel-beginnen",
      zweifaktor: totp(F3.geheimnis) } });
    expect(wb.status, wb.text).toBe(200);
    weiter();
    abloesebuchQuelle(kaputtesBuch);
    const wbe503 = await anfrage({ rumpf: { email: K3.email, passwort: GUT, zweifaktorAktion: "wechsel-bestaetigen",
      zweifaktor: totp(wb.daten.geheimnis) } });
    expect(wbe503.status, wbe503.text).toBe(503);
    expect(wbe503.daten.zweifaktor).toBe("nicht-pruefbar");

    /* 4. wechsel-bestaetigen (Bestätigung nach Vorprüfung) */
    let aufrufe = 0;
    abloesebuchQuelle({
      pruefen: async () => {
        aufrufe += 1;
        /* 1./2. Vorprüfung ok, 3. Bestätigung wirft */
        if (aufrufe >= 3) throw new Error("Ablösebuch fiel während Wechsel aus");
        return false;
      },
      vermerken: async () => ({ geschrieben: true }),
    });
    const wbe2 = await anfrage({ rumpf: { email: K3.email, passwort: GUT, zweifaktorAktion: "wechsel-bestaetigen",
      zweifaktor: totp(wb.daten.geheimnis) } });
    expect(wbe2.status, wbe2.text).toBe(503);
    expect(wbe2.daten.zweifaktor).toBe("nicht-pruefbar");
  }, LIMIT);

  it("Audit-Protokoll nennt volle Aktionsnamen ohne Geheimnisse, Passwörter oder Codes", async () => {
    const K4 = await mitErsteinrichtung("audit");
    const F4 = await faktorEinrichten(K4);
    const codeWh = totp(F4.geheimnis);
    const wh = await anfrage({ rumpf: { email: K4.email, passwort: GUT, zweifaktorAktion: "wiederherstellung-neu",
      zweifaktor: codeWh } });
    expect(wh.status, wh.text).toBe(200);
    weiter();
    /* Nicht-6-Ziffern-Versuch protokolliert ungekürzten Aktionsnamen */
    const bad = await anfrage({ rumpf: { email: K4.email, passwort: GUT, zweifaktorAktion: "wechsel-beginnen",
      zweifaktor: F4.codes[0] } });
    expect(bad.status).toBe(401);
    const bad2 = await anfrage({ rumpf: { email: K4.email, passwort: GUT, zweifaktorAktion: "wechsel-bestaetigen",
      zweifaktor: "abcdef" } });
    expect(bad2.status).toBe(401);

    const log = await spurText();
    expect(log).toContain("wechsel-beginnen");
    expect(log).toContain("wechsel-bestaetigen");
    expect(log).toContain("Wiederherstellungscodes neu erzeugt");
    for (const geheim of [GUT, F4.geheimnis, codeWh, F4.codes[0], wh.daten.wiederherstellung[0]]) {
      expect(log, "Geheimnis im Audit-Log").not.toContain(geheim);
    }
  }, LIMIT);

  it("faktorTor bremst auch wiederholte Nicht-6-Ziffern-Versuche bei wiederherstellung-neu (429)", async () => {
    const K5 = await mitErsteinrichtung("bremse-format");
    const F5 = await faktorEinrichten(K5);
    schutz.GRENZEN.zweifaktor = { ...schutz.GRENZEN.zweifaktor, versuche: 5 };
    const ip = herkunft();
    for (let i = 0; i < 5; i++) {
      const r = await anfrage({ ip, rumpf: { email: K5.email, passwort: GUT, zweifaktorAktion: "wiederherstellung-neu",
        zweifaktor: F5.codes[i] } });
      expect(r.status, `Versuch ${i + 1}`).toBe(401);
    }
    const blockiert = await anfrage({ ip, rumpf: { email: K5.email, passwort: GUT, zweifaktorAktion: "wiederherstellung-neu",
      zweifaktor: totp(F5.geheimnis) } });
    expect(blockiert.status, blockiert.text).toBe(429);
  }, LIMIT);
});

describe("FN:Z8: Steuerbare 2FA-Pflicht für Leitung und Planung", () => {
  it("Code-Default aus; genau „1“ (getrimmt) aktiviert; abweichende Werte warnen", async () => {
    const k = await schlichtesKonto("z8-planer", "planer");
    expect(BZ.rollenPflicht({})).toBe(false);
    expect(BZ.rollenPflichtUnerwartet({})).toBe(false);
    expect(BZ.rollenPflicht({ CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: " 1 " })).toBe(true);
    for (const falsch of ["true", "ja", "an", "01"]) {
      expect(BZ.rollenPflicht({ CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: falsch }), falsch).toBe(false);
      expect(BZ.rollenPflichtUnerwartet({ CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: falsch }), falsch).toBe(true);
    }

    /* Default aus → bestehende Zugänge ohne Faktor werden nicht ausgesperrt */
    const l0 = await anfrage({ rumpf: { email: k.email, passwort: GUT } });
    expect(l0.status).toBe(200);
    const w0 = await anfrage({ pfad: P_WAHL, rumpf: { raum: k.raum }, keks: keksWert(l0.antwort.headers.get("set-cookie")) });
    expect(w0.status, w0.text).toBe(200);
    expect((await anfrage({ rumpf: { email: k.email, passwort: GUT, zweifaktorAktion: "stand" } })).daten.pflicht).toBe(false);

    /* Schalter „1“ → Pflicht aktiv, Betriebsauswahl 403 zweifaktor: „einrichten“ */
    process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
    expect((await anfrage({ rumpf: { email: k.email, passwort: GUT, zweifaktorAktion: "stand" } })).daten.pflicht).toBe(true);
    const l1 = await anfrage({ rumpf: { email: k.email, passwort: GUT } });
    expect(l1.status).toBe(200);
    const w1 = await anfrage({ pfad: P_WAHL, rumpf: { raum: k.raum }, keks: keksWert(l1.antwort.headers.get("set-cookie")) });
    expect(w1.status).toBe(403);
    expect(w1.daten.fehler).toBe("zweifaktor-pflicht");
    expect(w1.daten.zweifaktor).toBe("einrichten");

    /* Betreiber-Pflicht bleibt unabhängig */
    expect(BZ.betreiberPflicht({ NODE_ENV: "production" })).toBe(true);
  }, LIMIT);
});

describe("FN:Z22: Konto-API & Crystal-1.5-Statuskarte", () => {
  it("K.faktorStand sendet Ausweis nur im POST-Rumpf und nie in der URL", async () => {
    const aufrufe = [];
    const f = async (url, o) => {
      aufrufe.push({ url, o });
      return { status: 200, json: async () => ({ ok: true, aktiv: true, ausstehend: false,
        wiederherstellungUebrig: 2, wiederherstellungNeuNoetig: false, pflicht: true }) };
    };
    const res = await K.faktorStand("user@example.org", "pw-geheim", f);
    expect(res.wiederherstellungUebrig).toBe(2);
    expect(aufrufe[0].url).toBe(P_AN);
    expect(aufrufe[0].o.method).toBe("POST");
    expect(JSON.parse(aufrufe[0].o.body)).toEqual({ email: "user@example.org", passwort: "pw-geheim",
      zweifaktorAktion: "stand" });
  });

  it("KontoFaktorStatusKarte rendert sauber für Sitzungen mit und ohne 2FA", () => {
    const ohne = renderToStaticMarkup(h(Karte, { api: { faktorStand: async () => ({}) }, email: "u@example.org",
      zweifaktorSitzung: false, onEinrichten: () => {} }));
    expect(ohne).toContain("data-konto-faktor-karte");
    expect(ohne).toContain("Ohne zweiten Faktor angemeldet");
    expect(ohne).toContain("Status &amp; Codes prüfen");
    expect(ohne).toContain("Zweiten Faktor einrichten");
    expect(ohne).not.toContain("Faktor abschalten?");

    const mit = renderToStaticMarkup(h(Karte, { api: { faktorStand: async () => ({}) }, email: "u@example.org",
      zweifaktorSitzung: true }));
    expect(mit).toContain("Mit zweitem Faktor angemeldet");
    expect(mit).toContain("Faktor abschalten?");
    expect(mit).not.toContain("Zweiten Faktor einrichten");
  });

  it("Quelltext-Wächter: 0 Inline-Stile, 0 native Dialoge, 0 Farbliterale, 0 Browser-Speicher, nutzt <Fenster>", () => {
    const karte = lies("src/komponenten/konto-faktor-karte.jsx");
    const css = lies("src/crystal15/konto-faktor.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const konto = lies("src/konto.jsx");
    expect(karte).not.toMatch(/style\s*=/);
    expect(karte).not.toMatch(/\b(?:alert|confirm|prompt)\s*\(/);
    expect(karte).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie|console\./);
    expect(karte).toContain("<Fenster ");
    expect(karte).toContain("data-konto-faktor-abschalten-dialog");
    expect(konto).toContain("<KontoFaktorStatusKarte ");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    expect(css).toContain("--v4-schrift");
  });
});
