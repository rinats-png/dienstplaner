/* ==========================================================================
   WIDERRUFSTAND BEIM START: Lässt er sich nicht anwenden (Konto-Widerrufbuch unlesbar oder fehlend), gilt bis zur
   Behebung und einem Neustart kein alter Zugang — weder Konto noch Zugangscode, Sitzung oder Kalenderfeed. Der
   Betreiberzugang bleibt. Eine frische Installation und ein Start ohne je ein Buch sperren niemanden aus.
   Echte Serverprozesse, nur synthetische Daten.
   ========================================================================== */
// zeit-ok: echte Serverprozesse laufen auf der echten Uhr; alle fachlichen Daten sind davon unabhängig.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { aufbauen, adresse, GUT } from "./hilfen/szenario.mjs";
import { serverStarten } from "./hilfen/port.mjs";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";

const LIMIT = 180000;
const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ADMIN = "widerrufstand-start-geheim";
const BUCH_DATEI = "konto-widerrufe.json";

let Z, T;
const L = {};
let naechste = 0;
const neuerOrdner = async (was) => { const d = path.join(T, `${was}-${++naechste}`); await mkdir(d, { recursive: true }); return d; };
const kopieVon = async (von, was) => { const d = await neuerOrdner(was); await cp(von, d, { recursive: true }); return d; };

const starten = (daten, zustand) => serverStarten({ cwd: WURZEL, wartenMs: 60000, env: { CENTRIC_DATEN: daten,
  CENTRIC_ZUSTAND: zustand, NODE_ENV: "production", CENTRIC_ADMIN: ADMIN, CENTRIC_AUFRAEUMEN: "aus",
  CENTRIC_UEBERWACHUNG: "aus", CENTRIC_ZUSTELL_TAKT: "aus" } });
async function anhalten(s) {
  const aus = new Promise((ok) => (s.kind.exitCode !== null ? ok(undefined) : s.kind.once("exit", ok)));
  s.kind.kill("SIGTERM");
  await aus;
}

/** Eine Anfrage an den Prüfserver. */
async function ruf(s, pfad, { rumpf = null, token = null } = {}) {
  const kopf = {};
  if (rumpf) Object.assign(kopf, { "content-type": "application/json", origin: s.basis });
  if (token) kopf.authorization = `Bearer ${token}`;
  const r = await fetch(`${s.basis}${pfad}`, { method: rumpf ? "POST" : "GET", headers: kopf, ...(rumpf ? { body: JSON.stringify(rumpf) } : {}) });
  const text = await r.text();
  let daten = null;
  try { daten = JSON.parse(text); } catch { /* der Feed ist kein JSON */ }
  return { status: r.status, daten };
}


/** Jeder alte Zugang einmal: Statuscodes (beim Betreiber im Fehlerfall samt Antwort). */
async function zugaenge(s) {
  return {
    codeLeitung: (await ruf(s, "/api/anmelden", { rumpf: { zugangscode: L.L1 } })).status,
    codePerson: (await ruf(s, "/api/anmelden", { rumpf: { zugangscode: L.L2 } })).status,
    codeSitzung: (await ruf(s, "/api/bestand", { token: L.codeToken })).status,
    codeFeed: (await ruf(s, `/kalender/feed/${L.geheim}.ics`)).status,
    konto: (await ruf(s, "/api/account/anmelden", { rumpf: { email: L.email, passwort: GUT } })).status,
    kontoSitzung: (await ruf(s, "/api/bestand", { token: L.kontoToken })).status,
    betreiberSitzung: (await ruf(s, `/api/zugaenge-uebersicht?bestand=${L.betreiberRaum}`, { token: L.betreiberToken })).status,
    betreiber: await ruf(s, "/api/anmelden", { rumpf: { zugangscode: L.betreiber,
      zweifaktor: hotp(base32Dekodieren(L.betreiberGeheimnis), Math.max(L.betreiberLetzterSchritt + 1, schrittZu(Date.now()))) } }) // zeit-ok: unbenutzt in jeder Kopie und innerhalb ±1
      .then((r) => (r.status === 200 ? 200 : `${r.status} ${JSON.stringify(r.daten)}`)),
  };
}
const ALLE_OFFEN = { codeLeitung: 200, codePerson: 200, codeSitzung: 200, codeFeed: 200, konto: 200, kontoSitzung: 200,
  betreiberSitzung: 200, betreiber: 200 };
const NUR_BETREIBER = { codeLeitung: 503, codePerson: 503, codeSitzung: 503, codeFeed: 503, konto: 503, kontoSitzung: 503,
  betreiberSitzung: 200, betreiber: 200 };

beforeAll(async () => {
  Z = await aufbauen("widerrufstand-start");
  T = await mkdtemp(path.join(tmpdir(), "centric-widerrufstand-start-pruefung-"));
  const S = await import("../server/lib/widerrufbuch.mjs");
  const KB = await import("../server/lib/kontowiderrufbuch.mjs");
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  const zustand = `${Z.wurzel}-zustand`;
  const code = async (name, felder) => {
    const c = `widerrufstand-start-${name}-1846`;
    await kontoSchreiben(Z.laden(), ablageSchluessel(c), { name, betrieb: 0, ...felder });
    return c;
  };

  const l = await Z.arbeitsbereich("start", { rolle: "leitung" });
  L.raum = l.raum;
  L.leitungToken = l.token;
  L.L1 = await code("L1", { bestand: l.raum, rolle: "leitung", person: "p_1", mandantId: "m1" });
  L.L2 = await code("L2", { bestand: l.raum, rolle: "mitarbeiter", person: "p_2", mandantId: "m1" });
  L.email = adresse("start-ma");
  const k = await Z.kontoAnlegen(L.email);
  await Z.mitgliedAnlegen(k.id, l.raum, "mitarbeiter", "p_2");
  L.betreiberRaum = Z.raum("betreiber");
  await Z.betriebAnlegen(L.betreiberRaum);
  L.betreiber = await code("Betreiber", { bestand: L.betreiberRaum, rolle: "betreiber", person: null });
  await S.widerrufbuchStart(Z.laden());
  await KB.kontobuchStart(Z.laden());

  /* Sitzungen und Feed, die eine ältere Ablage mitbringt. */
  const anmelden = (rumpf) => Z.bearer(Z.daten, "/api/anmelden", null, { methode: "POST", rumpf });
  const a = await anmelden({ zugangscode: L.L2 });
  expect(a.status, JSON.stringify(a.daten)).toBe(200);
  L.codeToken = a.daten.token;
  const f = await Z.bearer(Z.kalender, "/kalender/einrichten", L.codeToken, { methode: "POST" });
  expect(f.status, JSON.stringify(f.daten)).toBe(200);
  L.geheim = f.daten.geheim;
  const ks = await Z.anmelden(L.email);
  L.kontoToken = (await Z.betriebOeffnen(ks.keks, l.raum)).token;
  expect(L.kontoToken).toBeTruthy();
  /* Betreiber mit zweitem Faktor (ohne ihn beendet der Start seine Sitzung). */
  const g = await anmelden({ zugangscode: L.betreiber, zweifaktorAktion: "beginnen" });
  expect(g.status, JSON.stringify(g.daten)).toBe(200);
  L.betreiberGeheimnis = g.daten.geheimnis;
  if (30_000 - (Date.now() % 30_000) < 3_000) await new Promise((r) => setTimeout(r, 3_200)); // zeit-ok: verhindert -2-Sprung bei 30s-Taktwechsel
  const startSchritt = schrittZu(Date.now()); // zeit-ok: gemeinsamer Startschritt gegen Serveruhr
  const b = await anmelden({ zugangscode: L.betreiber, zweifaktorAktion: "bestaetigen", zweifaktor: hotp(base32Dekodieren(L.betreiberGeheimnis), startSchritt - 1) });
  expect(b.status, JSON.stringify(b.daten)).toBe(200);
  const loginSchritt = Math.max(startSchritt, schrittZu(Date.now())); // zeit-ok: unbenutzt und innerhalb ±1
  L.betreiberLetzterSchritt = loginSchritt;
  const bs = await anmelden({ zugangscode: L.betreiber, zweifaktor: hotp(base32Dekodieren(L.betreiberGeheimnis), loginSchritt) });
  expect(bs.status, JSON.stringify(bs.daten)).toBe(200);
  L.betreiberToken = bs.daten.token;

  /* Stand eines Bestands aus der Zeit vor den Büchern: ohne Anker. */
  L.ablageOhneBuch = await kopieVon(Z.wurzel, "ohne-buch");
  process.env.CENTRIC_DATEN = L.ablageOhneBuch;
  await Z.laden().delete(S.ANKER_SCHLUESSEL);
  await Z.laden().delete(KB.KONTOBUCH_ANKER);
  process.env.CENTRIC_DATEN = Z.wurzel;

  /* Stand VOR der Sperre — die „ältere Ablage". Danach ruht p_2; das steht dann auch im Konto-Widerrufbuch. */
  L.ablageAlt = await kopieVon(Z.wurzel, "ablage-alt");
  L.zustandVorSperre = await kopieVon(zustand, "zustand-vor-sperre");
  const bestand = await Z.bearer(Z.daten, "/api/bestand", L.leitungToken);
  const neu = JSON.parse(JSON.stringify(bestand.daten.bestand));
  neu.mandanten[0].personen.find((p) => p.id === "p_2").status = "inaktiv";
  const w = await Z.bearer(Z.daten, "/api/bestand", L.leitungToken, { methode: "PUT", rumpf: { bestand: neu, etag: bestand.daten.etag } });
  expect(w.status, JSON.stringify(w.daten)).toBe(200);
  L.zustand = await kopieVon(zustand, "zustand-mit-sperre");
}, LIMIT);
afterAll(async () => {
  await Z.abbauen();
  await rm(T, { recursive: true, force: true });
});

describe("Start mit lesbarem Konto-Widerrufbuch", () => {
  it("vor der Sperre gelten alle Zugänge (die Proben greifen)", async () => {
    const s = await starten(await kopieVon(L.ablageAlt, "daten"), await kopieVon(L.zustandVorSperre, "zustand"));
    try {
      expect(await zugaenge(s), s.log()).toEqual(ALLE_OFFEN);
      expect(s.log()).not.toMatch(/FEHLER Widerrufstand/);
    } finally { await anhalten(s); }
  }, LIMIT);
});

describe("Start ohne prüfbares Konto-Widerrufbuch: eine ältere Ablage belebt keinen Zugang", () => {
  for (const [lage, beschaedigen] of [
    ["beschädigt", (zustand) => writeFile(path.join(zustand, BUCH_DATEI), "{kaputt")],
    ["fehlt, obwohl die Ablage eines kennt", (zustand) => rm(path.join(zustand, BUCH_DATEI))],
  ]) {
    it(`Buch ${lage}: nur der Betreiber kommt hinein, auch nach Zurücklegen erst nach dem Neustart`, async () => {
      const daten = await kopieVon(L.ablageAlt, "daten");
      const zustand = await kopieVon(L.zustand, "zustand");
      await beschaedigen(zustand);
      let s = await starten(daten, zustand);
      try {
        expect(await zugaenge(s), s.log()).toEqual(NUR_BETREIBER);
        expect(s.log()).toMatch(/FEHLER Widerrufstand: .*Neustart/);
        expect((await ruf(s, "/gesund")).status).toBe(200);
        /* Zurückgelegt im laufenden Betrieb: Ruhe und Austritte sind noch nicht angewandt, also weiter zu. */
        await cp(path.join(L.zustand, BUCH_DATEI), path.join(zustand, BUCH_DATEI));
        expect((await ruf(s, "/api/anmelden", { rumpf: { zugangscode: L.L2 } })).status).toBe(503);
        expect((await ruf(s, "/api/account/anmelden", { rumpf: { email: L.email, passwort: GUT } })).status).toBe(503);
      } finally { await anhalten(s); }
      s = await starten(daten, zustand);
      try {
        expect(s.log()).not.toMatch(/FEHLER Widerrufstand/);
        expect((await ruf(s, "/api/anmelden", { rumpf: { zugangscode: L.L1 } })).status).toBe(200);
        expect((await ruf(s, "/api/anmelden", { rumpf: { zugangscode: L.L2 } })).status, "gesperrte Person").toBe(403);
      } finally { await anhalten(s); }
    }, LIMIT);
  }
});

describe("Kein Buch, das es je gegeben hätte: niemand wird ausgesperrt", () => {
  it("bestehende Ablage ohne Buch und ohne Anker (erste Einführung): der Start legt die Bücher an, alles gilt", async () => {
    const s = await starten(await kopieVon(L.ablageOhneBuch, "daten"), await neuerOrdner("zustand-leer"));
    try {
      expect((await ruf(s, "/api/anmelden", { rumpf: { zugangscode: L.L1 } })).status, s.log()).toBe(200);
      expect((await ruf(s, "/api/anmelden", { rumpf: { zugangscode: L.L2 } })).status).toBe(200);
      expect((await ruf(s, "/api/account/anmelden", { rumpf: { email: L.email, passwort: GUT } })).status).toBe(200);
      expect(s.log()).not.toMatch(/(FEHLER|WARNUNG) (Widerrufstand|Konto-Widerrufbuch|Widerrufbuch)/);
    } finally { await anhalten(s); }
  }, LIMIT);

  it("frische Installation: leere Ablage, leerer Zustand — Einrichtung, Betreiber und nach Neustart auch ein Leitungscode", async () => {
    const daten = await neuerOrdner("frisch-daten"), zustand = await neuerOrdner("frisch-zustand");
    const ohneWarnung = (s) => expect(s.log()).not.toMatch(/(FEHLER|WARNUNG) (Widerrufstand|Konto-Widerrufbuch|Widerrufbuch)/);
    let s = await starten(daten, zustand);
    try {
      ohneWarnung(s);
      /* Unter production verlangt die Verwaltung den zweiten Faktor. */
      const g = await ruf(s, "/einrichten/zweifaktor", { rumpf: { verwaltung: ADMIN, aktion: "beginnen" } });
      expect(g.status, JSON.stringify(g.daten)).toBe(200);
      if (30_000 - (Date.now() % 30_000) < 3_000) await new Promise((r) => setTimeout(r, 3_200)); // zeit-ok: verhindert -2-Sprung bei 30s-Taktwechsel
      const verwStartSchritt = schrittZu(Date.now()); // zeit-ok: gemeinsamer Startschritt gegen Serveruhr
      const fa = await ruf(s, "/einrichten/zweifaktor", { rumpf: { verwaltung: ADMIN, aktion: "bestaetigen", zweifaktor: hotp(base32Dekodieren(g.daten.geheimnis), verwStartSchritt - 1) } });
      expect(fa.status, JSON.stringify(fa.daten)).toBe(200);
      const e = await ruf(s, "/einrichten", { rumpf: { verwaltung: ADMIN, name: "Betreiber", bestand: "betreiber-v4", rolle: "betreiber",
        person: null, betrieb: 0, zweifaktor: hotp(base32Dekodieren(g.daten.geheimnis), Math.max(verwStartSchritt, schrittZu(Date.now()))) } }); // zeit-ok: unbenutzt und innerhalb ±1
      expect(e.status, JSON.stringify(e.daten)).toBe(200);
      const a = await ruf(s, "/api/anmelden", { rumpf: { zugangscode: e.daten.zugangscode } });
      expect([a.status, a.daten.zweifaktor], JSON.stringify(a.daten)).toEqual([403, "einrichten"]);
    } finally { await anhalten(s); }
    /* Erster Betrieb mit Leitungscode (bei angehaltenem Server, unmittelbar in die Ablage). */
    const code = "widerrufstand-start-frisch-1846";
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    process.env.CENTRIC_DATEN = daten;
    await Z.betriebAnlegen("frisch-betrieb");
    await kontoSchreiben(Z.laden(), ablageSchluessel(code), { name: "Leitung", bestand: "frisch-betrieb", rolle: "leitung", person: "p_1", betrieb: 0, mandantId: "m1" });
    process.env.CENTRIC_DATEN = Z.wurzel;
    s = await starten(daten, zustand);
    try {
      const a = await ruf(s, "/api/anmelden", { rumpf: { zugangscode: code } });
      expect(a.status, `${JSON.stringify(a.daten)}\n${s.log()}`).toBe(200);
      ohneWarnung(s);
    } finally { await anhalten(s); }
  }, LIMIT);
});
