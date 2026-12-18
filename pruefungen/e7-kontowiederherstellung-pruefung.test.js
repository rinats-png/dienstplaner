/* ==========================================================================
   E-7 (Betreiberentscheidung 2026-12-03): gezielte Sicherheitsprüfung der
   Kontowiederherstellung (WR-3) — Negativfälle, die die bestehenden
   Prüfungen (kontowiederherstellung-*.test.js, mail-ablaeufe-smtp-w5) nicht
   abdecken. Ergebnis und Grenzwerte: docs/acc45/E7-GRENZWERTE-VORLAGE.md.

     K1  Kanäle des Trägers: unbestätigte Adresse, eingeladene Mitgliedschaft,
         dieselbe Personenkennung in einem ANDEREN Mandanten oder Betrieb,
         gesperrtes Konto → keine Mail dorthin (Mandantentrennung).
     K2  SMTP fällt aus (Versand meldet Fehler oder wirft): der Fall wird
         trotzdem eröffnet, die Antwort bleibt 200, keine Sitzung, kein
         Geheimnis im Protokoll; der Ablauf bricht nicht.
     K3  Konten (E-Mail/Passwort) haben keinen Verlustweg: `verlust-*` über
         die Kontoanmeldung ist eine unbekannte Aktion (Trennung Kunde/Konto
         vom Zugangscode-Weg); Betreibercode bleibt 403 auch MIT Schalter und
         sein Faktor unverändert.
     K4  Bremse des Eröffnens je HERKUNFT (`vlh:`): Grenzwert I.12 — drei
         Eröffnungen verschiedener Zugänge aus derselben Herkunft sperren die
         vierte. Dokumentiert das jetzige Verhalten (Entscheidungsvorlage).
     K5  Schalter nur bei genau „1“: auch „ 1 “ (mit Leerzeichen) gilt — trim —,
         „01“, „1.0“, „yes“ nicht.
   Alle Daten synthetisch; der Schalter wird nur in diesem Prozess gesetzt.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { abloesebuchWirksam } from "./hilfen/abloesebuch-wirksam.mjs";

vi.mock("../server/lib/post.mjs", async (original) => {
  const m = await original();
  return { ...m, sendeMail: (...a) => globalThis.__e7Post("mail", ...a) };
});
vi.mock("../server/lib/webpush.mjs", async (original) => {
  const m = await original();
  return { ...m, sendePush: (...a) => globalThis.__e7Post("push", ...a) };
});

const WIRT = "127.0.0.1:3000";
const T0 = Date.UTC(2026, 11, 3, 9, 0, 15);
const RAUM = "e7-pruef";
const PFEFFER = "pfeffer-e7-pruef-0123456789abcdef";

let wurzel, laden, daten, A, KB, ZR, SCHUTZ, VB, ZF, BZ, CODES;
let nr = 0;
let jetzt = T0;
const uhr = (ms) => { jetzt = ms; vi.setSystemTime(ms); };
const weiter = (s = 30) => uhr(jetzt + s * 1000);
const totp = (b32, d = 0) => hotp(base32Dekodieren(b32), schrittZu(jetzt) + d);
let post = [];
let postVerhalten = "ok";
let GRENZEN_VORHER;

const anfrage = async (rumpf, ip) => {
  nr += 1;
  const a = await daten(new Request(`http://${WIRT}/api/anmelden`, { method: "POST",
    headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json",
      "x-forwarded-for": ip || `10.73.${Math.floor(nr / 250) % 250}.${nr % 250}` },
    body: JSON.stringify(rumpf) }), {});
  const roh = await a.text();
  let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, roh, ...d };
};

const person = (id, rolle, extra = {}) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: "ALLE",
  status: "aktiv", geburtstag: "1980-01-01", personalnummer: `PN-${id}`,
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const mandant = (id, personen) => ({ id, name: `Haus ${id}`, status: "aktiv",
  einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }], qualifikationen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6 }, personen,
  abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [], bestaetigungen: [] });

const Z = {};
const F = {};

async function einrichten(name) {
  const b = await anfrage({ zugangscode: Z[name].code, zweifaktorAktion: "beginnen" });
  expect(b.status, b.roh).toBe(200);
  const f = await anfrage({ zugangscode: Z[name].code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(b.geheimnis) });
  expect(f.status, f.roh).toBe(200);
  F[name] = b.geheimnis;
}

async function konto(email, { bestaetigt = true, status = "aktiv" } = {}) {
  const k = await A.accountAnlegen(laden(), { email });
  if (bestaetigt) await A.emailBestaetigen(laden(), k.account.id);
  if (status === "aktiv") await A.accountAendern(laden(), k.account.id, { status: "aktiv" });
  return k.account.id;
}

async function spur() {
  const texte = [];
  const gehe = async (d) => { for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
    const q = path.join(d, e.name); if (e.isDirectory()) await gehe(q); else if (/centric-spur/.test(q)) texte.push(await readFile(q, "utf8")); } };
  await gehe(wurzel);
  return texte.join("\n");
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  uhr(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-e7-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = `${wurzel}-zustand`;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  process.env.CENTRIC_KONTOWIEDERHERSTELLUNG = "1";
  globalThis.__e7Post = async (kanal, an, titel, text) => {
    post.push({ kanal, an, titel, text });
    if (postVerhalten === "wirft") throw new Error("smtp: Verbindung abgelehnt");
    if (postVerhalten === "fehler") return { ok: false, fehler: "smtp" };
    return { ok: true, trocken: true };
  };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  SCHUTZ = await import("../server/lib/schutz.mjs");
  GRENZEN_VORHER = structuredClone(SCHUTZ.GRENZEN);
  for (const art of Object.keys(SCHUTZ.GRENZEN)) SCHUTZ.GRENZEN[art] = { ...SCHUTZ.GRENZEN[art], versuche: 100000 };
  SCHUTZ.WEITERE.anmelden = { ziel: { versuche: 100000, fenster: 300 }, gesamt: { versuche: 100000, fenster: 300 } };
  SCHUTZ.NOTGRENZEN.anmelden = { versuche: 100000, fenster: 300, gesamt: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  const B = await import("../server/lib/bestand.mjs");
  const K = await import("../server/lib/konten.mjs");
  CODES = await import("../server/lib/codes.mjs");
  A = await import("../server/lib/accounts.mjs");
  KB = await import("../server/lib/kontowiderrufbuch.mjs");
  ZR = await import("../server/lib/passwortzuruecksetzen.mjs");
  VB = await import("../server/lib/verlustbenachrichtigung.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");

  /* Zwei Mandanten im selben Raum; die Personenkennung „p1“ gibt es in BEIDEN (Mandantentrennung K1). */
  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [
    mandant("m1", [person("p1", "leitung"), person("q1", "leitung"), person("q2", "leitung"), person("q3", "leitung"),
      person("q4", "leitung")]),
    mandant("m2", [person("p1", "leitung")]) ] }, { durch: "E7" });
  let i = 0;
  for (const [n, p] of [["P1", "p1"], ["Q1", "q1"], ["Q2", "q2"], ["Q3", "q3"], ["Q4", "q4"]]) {
    Z[n] = { code: `E7PR-${n.padEnd(4, "X")}-${String(++i).padStart(4, "0")}`, person: p };
    await K.kontoSchreiben(laden(), CODES.ablageSchluessel(Z[n].code), { name: "Probe", bestand: RAUM, rolle: "leitung",
      person: p, betrieb: 0, mandantId: "m1", angelegt: "2026-01-01T00:00:00.000Z" });
  }
  for (const n of Object.keys(Z)) await einrichten(n);
  weiter(300);

  /* K1: Konten rund um die Person p1 in m1 — genau EINES ist ein gültiger Kanal. */
  const gut = await konto("e7-gut@example.org");
  await A.mitgliedschaftAnlegen(laden(), { accountId: gut, raum: RAUM, betrieb: 0, mandantId: "m1", person: "p1", rolle: "leitung", status: "aktiv" });
  const unbestaetigt = await konto("e7-unbestaetigt@example.org", { bestaetigt: false });
  await A.mitgliedschaftAnlegen(laden(), { accountId: unbestaetigt, raum: RAUM, betrieb: 0, mandantId: "m1", person: "p1", rolle: "leitung", status: "aktiv" });
  const eingeladen = await konto("e7-eingeladen@example.org");
  await A.mitgliedschaftAnlegen(laden(), { accountId: eingeladen, raum: RAUM, betrieb: 0, mandantId: "m1", person: "p1", rolle: "leitung", status: "eingeladen" });
  const fremd = await konto("e7-fremder-mandant@example.org");
  await A.mitgliedschaftAnlegen(laden(), { accountId: fremd, raum: RAUM, betrieb: 1, mandantId: "m2", person: "p1", rolle: "leitung", status: "aktiv" });
  const gesperrt = await konto("e7-gesperrt@example.org");
  await A.mitgliedschaftAnlegen(laden(), { accountId: gesperrt, raum: RAUM, betrieb: 0, mandantId: "m1", person: "p1", rolle: "leitung", status: "aktiv" });
  await KB.kontoSperreVermerken(laden(), gesperrt);
}, 300000);

afterAll(async () => {
  if (GRENZEN_VORHER) for (const k of Object.keys(GRENZEN_VORHER)) SCHUTZ.GRENZEN[k] = GRENZEN_VORHER[k];
  delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG;
  vi.useRealTimers();
  await rm(wurzel, { recursive: true, force: true });
  await rm(`${wurzel}-zustand`, { recursive: true, force: true });
});
beforeEach(async () => { await ZR.hintergrundAbwarten(); post = []; postVerhalten = "ok"; });

/* Z10 (W27): Der Verlustweg öffnet nur mit wirksamem Ablösebuch (CENTRIC_ABLOESEBUCH=true, gebunden, prüfbar) —
   hier wie im Betrieb hergestellt (hilfen/abloesebuch-wirksam.mjs). */
let abloesebuchProbe;
beforeAll(async () => { abloesebuchProbe = await abloesebuchWirksam({ laden, wurzel }); });
afterAll(async () => { if (abloesebuchProbe) await abloesebuchProbe.aufraeumen(); });

describe("E-7 K1: Kanäle des Trägers — Mandantentrennung und bestätigte Adresse", () => {
  it("nur das aktive, bestätigte, ungesperrte Konto derselben Person im selben Mandanten/Betrieb", async () => {
    const k = await VB.kanaeleDesTraegers(laden(), { raum: RAUM, mandantId: "m1", betrieb: 0, person: "p1" });
    expect(k.mail).toEqual(["e7-gut@example.org"]);
    /* dieselbe Personenkennung im anderen Mandanten sieht nur ihr eigenes Konto */
    const k2 = await VB.kanaeleDesTraegers(laden(), { raum: RAUM, mandantId: "m2", betrieb: 1, person: "p1" });
    expect(k2.mail).toEqual(["e7-fremder-mandant@example.org"]);
    /* W246: Die Stelle zählt nicht (Umsortieren), allein die Kennung — und ohne Kennung kein Kanal. */
    const k3 = await VB.kanaeleDesTraegers(laden(), { raum: RAUM, mandantId: "m1", betrieb: 1, person: "p1" });
    expect(k3.mail).toEqual(["e7-gut@example.org"]);
    const k4 = await VB.kanaeleDesTraegers(laden(), { raum: RAUM, mandantId: "", betrieb: 0, person: "p1" });
    expect(k4.mail).toEqual([]);
  });
});

describe("E-7 K2: SMTP-Ausfall", () => {
  for (const art of ["fehler", "wirft"]) {
    it(`Versand ${art === "wirft" ? "wirft" : "meldet Fehler"}: Fall eröffnet (200), keine Sitzung, Rückzug geht`, async () => {
      postVerhalten = art;
      const r = await anfrage({ zugangscode: Z.P1.code, zweifaktorAktion: "verlust-melden" });
      expect(r.status, r.roh).toBe(200);
      expect(r.fall).toMatch(/^F-/);
      expect(r.sitzung).toBeUndefined();
      expect(r.roh).not.toMatch(/geheimnis|otpauth|freigabe/);
      await ZR.hintergrundAbwarten();
      expect(post.some((p) => p.kanal === "mail" && p.an === "e7-gut@example.org")).toBe(true);
      expect(post.every((p) => p.an !== "e7-unbestaetigt@example.org" && p.an !== "e7-fremder-mandant@example.org"
        && p.an !== "e7-eingeladen@example.org" && p.an !== "e7-gesperrt@example.org")).toBe(true);
      const z = await anfrage({ zugangscode: Z.P1.code, zweifaktorAktion: "verlust-zurueckziehen" });
      expect(z.status, z.roh).toBe(200);
      weiter(60);
    });
  }
  it("Protokoll nach SMTP-Ausfall ohne Code, Fallgeheimnis oder Adresse", async () => {
    const s = await spur();
    expect(s).not.toContain(Z.P1.code);
    expect(s).not.toContain("e7-gut@example.org");
    expect(s).not.toMatch(/otpauth:/);
  });
});

describe("E-7 K3: Trennung — Konto- und Betreiberzugänge haben keinen Verlustweg", () => {
  it("Kontoanmeldung: verlust-* ist keine Aktion des Kontofaktors (kein Fall, keine Mail)", async () => {
    const AA = await import("../server/lib/accountanmeldung.mjs");
    expect(AA.KONTO_FAKTOR_AKTIONEN.some((a) => a.startsWith("verlust"))).toBe(false);
  });
  it("Betreibercode: auch MIT Schalter 403 „gesperrt“, Betreiberfaktor unverändert", async () => {
    const K = await import("../server/lib/konten.mjs");
    const code = "E7PR-BETR-0099";
    await K.kontoSchreiben(laden(), CODES.ablageSchluessel(code), { name: "Betrieb", bestand: null, rolle: "betreiber",
      person: null, betrieb: 0, angelegt: "2026-01-01T00:00:00.000Z" });
    for (const aktion of ["verlust-melden", "verlust-freigeben", "verlust-einloesen", "verlust-zurueckziehen"]) {
      const r = await anfrage({ zugangscode: code, zweifaktorAktion: aktion, fall: "F-AAAAAAAAAAAAAAAA",
        personalnummer: "x", verfahren: "persoenlich", zweifaktor: "123456", freigabe: "x" });
      expect([401, 403]).toContain(r.status);
      expect(r.fall).toBeUndefined();
      expect(r.freigabe).toBeUndefined();
      expect(r.geheimnis).toBeUndefined();
    }
    await ZR.hintergrundAbwarten();
    expect(post).toEqual([]);
  });
});

describe("E-7 K4: Grenzwert I.12 — Bremse des Eröffnens je Herkunft", () => {
  it("jetziger Stand: drei Eröffnungen verschiedener Zugänge aus EINER Herkunft sperren die vierte (429)", async () => {
    SCHUTZ.GRENZEN.verlust = { ...GRENZEN_VORHER.verlust };
    try {
      const ip = "10.99.0.7";
      const st = [];
      for (const n of ["Q1", "Q2", "Q3", "Q4"]) st.push((await anfrage({ zugangscode: Z[n].code, zweifaktorAktion: "verlust-melden" }, ip)).status);
      expect(st.slice(0, 3)).toEqual([200, 200, 200]);
      expect(st[3]).toBe(429);
      /* Der Träger kann aus derselben Herkunft trotzdem zurückziehen (eigener Zähler, M1). */
      for (const n of ["Q1", "Q2", "Q3"]) {
        const z = await anfrage({ zugangscode: Z[n].code, zweifaktorAktion: "verlust-zurueckziehen" }, ip);
        expect(z.status, z.roh).toBe(200);
      }
    } finally {
      SCHUTZ.GRENZEN.verlust = { ...GRENZEN_VORHER.verlust, versuche: 100000 };
    }
  });
});

describe("E-7 K5: Schalter nur bei genau „1“", () => {
  it("„1“ mit Leerzeichen gilt (trim), „01“, „1.0“, „yes“ nicht", async () => {
    const { verlustwegAn } = await import("../server/lib/kontowiederherstellung-zugang.mjs");
    /* Z10 (W27): zusätzlich nur mit CENTRIC_ABLOESEBUCH=true (z10-nachweis.test.js). */
    const AB = { CENTRIC_ABLOESEBUCH: "true" };
    expect(verlustwegAn({ ...AB, CENTRIC_KONTOWIEDERHERSTELLUNG: "1" })).toBe(true);
    expect(verlustwegAn({ ...AB, CENTRIC_KONTOWIEDERHERSTELLUNG: " 1 " })).toBe(true);
    for (const w of ["01", "1.0", "yes", "true", "", undefined]) expect(verlustwegAn({ ...AB, CENTRIC_KONTOWIEDERHERSTELLUNG: w })).toBe(false);
    expect(verlustwegAn({ CENTRIC_KONTOWIEDERHERSTELLUNG: "1" })).toBe(false);
  });
});

/* --------------------------------------------------------------------------
   G-3 (Entscheidung Koordination 2026-12-03): Ohne zugestellte Benachrichtigung des Trägers zählt eine schriftliche
   Identitätsprüfung nicht — nur persönlich oder Rückruf. Kern ohne HTTP, eigene Ablage im Speicher.
   -------------------------------------------------------------------------- */
describe("G-3: Verfahren bei nicht benachrichtigtem Träger", () => {
  const speicherG3 = () => {
    const m = new Map();
    return {
      async get(k) { return m.has(k) ? JSON.parse(m.get(k)) : null; },
      async setJSON(k, v) { m.set(k, JSON.stringify(v)); },
      async delete(k) { m.delete(k); },
      async list({ prefix = "" } = {}) { return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
    };
  };
  const T = Date.UTC(2026, 10, 10, 8, 0, 0);
  const TR = { id: "g3-traeger", kennung: "k-t", schluessel: "s-t", person: "t1", raum: "r1", mandantId: "m1", betrieb: 0, rolle: "leitung" };
  const L = (n) => ({ kennung: `k-l${n}`, schluessel: `s-l${n}`, person: `l${n}`, raum: "r1", mandantId: "m1", betrieb: 0,
    rolle: "leitung", einheiten: [`e${n}`], faktorAktiviertMs: Date.UTC(2026, 0, 1) });
  const ja = async () => true;
  const fall = async (KW, s, benachrichtigung) => {
    const r = await KW.fallEroeffnen(s, { traeger: TR, faktorKennung: "g:gen1:x", ms: T,
      ...(benachrichtigung === undefined ? {} : { benachrichtigung }) });
    expect(r.ok).toBe(true);
    return r.fall;
  };

  it("nicht benachrichtigt oder unbekannt: „schriftlich“ abgewiesen; persönlich und Rückruf gehen", async () => {
    const KW = await import("../server/lib/kontowiederherstellung.mjs");
    for (const b of [[], undefined]) {
      const s = speicherG3();
      const f = await fall(KW, s, b);
      const nein = await KW.fallFreigeben(s, { fall: f, freigebender: L(1), verfahren: "schriftlich", ms: T + 60000,
        nochGueltig: ja, identitaetPassend: ja });
      expect(nein, JSON.stringify(b)).toEqual({ ok: false, grund: "verfahren-ohne-benachrichtigung" });
      const a = await KW.fallFreigeben(s, { fall: f, freigebender: L(1), verfahren: "persoenlich", ms: T + 120000,
        nochGueltig: ja, identitaetPassend: ja });
      expect(a.ok && a.stand).toBe("teilfreigegeben");
      const c = await KW.fallFreigeben(s, { fall: f, freigebender: L(2), verfahren: "rueckruf", ms: T + 180000,
        nochGueltig: ja, identitaetPassend: ja });
      expect(c.ok && c.stand).toBe("freigegeben");
    }
  });

  it("benachrichtigt: „schriftlich“ bleibt zulässig; ohne passende Identität kommt die G-3-Absage nie (kein Orakel)", async () => {
    const KW = await import("../server/lib/kontowiederherstellung.mjs");
    const s = speicherG3();
    const f = await fall(KW, s, ["mail"]);
    /* G-3 (Betreiberentscheidung 2026-12-03): benachrichtigt heißt zugestellt — ein bekannter Kanal genügt nicht. */
    const vorher = await KW.fallFreigeben(s, { fall: f, freigebender: L(1), verfahren: "schriftlich", ms: T + 30000,
      nochGueltig: ja, identitaetPassend: ja });
    expect(vorher).toEqual({ ok: false, grund: "verfahren-ohne-benachrichtigung" });
    expect(await KW.fallZustellungVermerken(s, { traegerId: TR.id, fall: f, kanaele: ["mail"] })).toEqual({ ok: true });
    const a = await KW.fallFreigeben(s, { fall: f, freigebender: L(1), verfahren: "schriftlich", ms: T + 60000,
      nochGueltig: ja, identitaetPassend: ja });
    expect(a.ok && a.stand).toBe("teilfreigegeben");
    const s2 = speicherG3();
    const f2 = await fall(KW, s2, []);
    const r = await KW.fallFreigeben(s2, { fall: f2, freigebender: L(1), verfahren: "schriftlich", ms: T + 60000,
      nochGueltig: ja, identitaetPassend: async () => false });
    expect(r).toEqual({ ok: false, grund: "identitaet" });
  });
});
