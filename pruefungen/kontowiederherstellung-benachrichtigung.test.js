/* ==========================================================================
   WR-3 / Freigabevoraussetzungen: I.11 Benachrichtigung und H1 Faktoralter

   I.11  Der Träger erfährt von jedem Verlustfall auf seinen Zugang — bei der
         Eröffnung und beim Einlösen — über die Kanäle, die das System für ihn
         hat: Adresse eines Kontos mit aktiver Mitgliedschaft für dieselbe
         Person im selben Betrieb (bestätigt, aktiv, nicht im
         Konto-Widerrufbuch) und die Push-Anmeldung der Person. Nie
         person.email aus dem Bestand, nie Token, Code, Geheimnis oder Link.
         Entscheidung (fail-closed-Frage): Ohne zustellbaren Kanal wird der
         Fall trotzdem eröffnet — vermerkt im Fall und im Protokoll, und die
         Freigebenden erfahren es (traegerBenachrichtigt: false).
   H1    Eine Freigabe zählt nur mit einem Faktor, der VOR der Eröffnung des
         Falls aktiviert wurde. Wer den Zugangscode einer Leitung kennt, kann
         keinen eigenen Faktor einrichten und damit freigeben; eine frühere
         Freigabe verfällt, wenn ihr Faktor danach neu eingerichtet wurde.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { abloesebuchWirksam } from "./hilfen/abloesebuch-wirksam.mjs";

vi.mock("../server/lib/post.mjs", async (original) => {
  const m = await original();
  return { ...m, sendeMail: (...a) => globalThis.__w6Post("mail", ...a) };
});
vi.mock("../server/lib/webpush.mjs", async (original) => {
  const m = await original();
  return { ...m, sendePush: (...a) => globalThis.__w6Post("push", ...a) };
});

const LIMIT = 120000;
const WIRT = "127.0.0.1:3000";
const T0 = Date.UTC(2026, 10, 14, 9, 0, 15);
const RAUM = "w6-benach";
const PFEFFER = "pfeffer-w6-benach-0123456789abcdef";

let wurzel, laden, daten, ZF, BZ, KB, A, ZR, CODES;
let nr = 0;
let jetzt = T0;
const uhr = (ms) => { jetzt = ms; vi.setSystemTime(ms); };
const weiter = (s = 30) => uhr(jetzt + s * 1000);
const totp = (b32, d = 0) => hotp(base32Dekodieren(b32), schrittZu(jetzt) + d);
/** @type {{kanal: string, an: any, titel: string, text: string}[]} */
let post = [];

const anmelden = async (rumpf) => {
  nr += 1;
  const a = await daten(new Request(`http://${WIRT}/api/anmelden`, { method: "POST",
    headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json",
      "x-forwarded-for": `10.72.${Math.floor(nr / 250) % 250}.${nr % 250}` },
    body: JSON.stringify(rumpf) }), {});
  const roh = await a.text();
  let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, roh, ...d };
};

const person = (id, rolle, einheit, extra = {}) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: "ALLE",
  status: "aktiv", geburtstag: "1980-01-01", personalnummer: `PN-${id}`,
  ...(einheit ? { zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }] } : {}), ...extra });
const mandant = (id, personen) => ({ id, name: `Haus ${id}`, status: "aktiv",
  einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }, { id: "e2", name: "WB 2", versatzTage: 0 },
    { id: "e3", name: "WB 3", versatzTage: 0 }, { id: "e4", name: "WB 4", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }], qualifikationen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6 }, personen,
  abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [], bestaetigungen: [] });

/** Zugänge: Name → { code, person } */
const Z = {};
const F = {};
const KONTO_T1 = "traeger-eins@example.org";
const PERSON_MAIL = "nie-hierhin@example.org";

async function einrichten(name) {
  const b = await anmelden({ zugangscode: Z[name].code, zweifaktorAktion: "beginnen" });
  expect(b.status, b.roh).toBe(200);
  const f = await anmelden({ zugangscode: Z[name].code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(b.geheimnis) });
  expect(f.status, f.roh).toBe(200);
  F[name] = b.geheimnis;
}
const melden = (name) => anmelden({ zugangscode: Z[name].code, zweifaktorAktion: "verlust-melden" });
async function freigeben(name, fall, traeger) {
  weiter();
  return anmelden({ zugangscode: Z[name].code, zweifaktorAktion: "verlust-freigeben", zweifaktor: totp(F[name]),
    fall, verfahren: "persoenlich", personalnummer: `PN-${Z[traeger].person}` });
}
const einloesen = (name, freigabe) => anmelden({ zugangscode: Z[name].code, zweifaktorAktion: "verlust-einloesen", freigabe });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  uhr(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w6-benach-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = `${wurzel}-zustand`;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  process.env.CENTRIC_KONTOWIEDERHERSTELLUNG = "1";
  /* G-3 (2026-12-03): Nur eine echte Zustellung benachrichtigt den Träger — die Attrappe meldet deshalb „zugestellt“
     ({ ok: true }), nicht den Trockenlauf; Trockenlauf und Fehler prüft e7-abschluss.test.js. */
  globalThis.__w6Post = async (kanal, an, titel, text) => { post.push({ kanal, an, titel, text }); return { ok: true }; };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const SCHUTZ = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(SCHUTZ.GRENZEN)) SCHUTZ.GRENZEN[art] = { ...SCHUTZ.GRENZEN[art], versuche: 100000 };
  SCHUTZ.WEITERE.anmelden = { ziel: { versuche: 100000, fenster: 300 }, gesamt: { versuche: 100000, fenster: 300 } };
  SCHUTZ.NOTGRENZEN.anmelden = { versuche: 100000, fenster: 300, gesamt: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  const B = await import("../server/lib/bestand.mjs");
  const K = await import("../server/lib/konten.mjs");
  CODES = await import("../server/lib/codes.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  KB = await import("../server/lib/kontowiderrufbuch.mjs");
  A = await import("../server/lib/accounts.mjs");
  ZR = await import("../server/lib/passwortzuruecksetzen.mjs");
  const V = await import("../server/lib/versand.mjs");

  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [
    mandant("m1", [person("t1", "leitung", "e4", { email: PERSON_MAIL }), person("t2", "leitung", "e4"),
      person("t3", "leitung", "e4"), person("t4", "leitung", "e4"), person("t5", "leitung", "e4"),
      person("l1", "leitung", "e1"), person("l2", "leitung", "e2"), person("l3", "leitung", "e3")]) ] }, { durch: "W6" });
  let i = 0;
  for (const n of ["T1", "T2", "T3", "T4", "T5", "L1", "L2", "L3"]) {
    Z[n] = { code: `W6BN-${n.padEnd(4, "X")}-${String(++i).padStart(4, "0")}`, person: n.toLowerCase() };
    await K.kontoSchreiben(laden(), CODES.ablageSchluessel(Z[n].code), { name: "Probe", bestand: RAUM, rolle: "leitung",
      person: Z[n].person, betrieb: 0, mandantId: "m1", angelegt: "2026-01-01T00:00:00.000Z" });
  }
  /* L3 richtet seinen Faktor erst NACH der Eröffnung ein (H1). */
  for (const n of ["T1", "T2", "T3", "T4", "T5", "L1", "L2"]) await einrichten(n);
  /* Fälle werden erst nach der Einrichtung eröffnet (H1 vergleicht streng: aktiviert < eröffnet). */
  weiter(300);

  /* T1: Konto mit aktiver Mitgliedschaft für die Person t1 (Kanal Mail). */
  const k1 = await A.accountAnlegen(laden(), { email: KONTO_T1 });
  await A.emailBestaetigen(laden(), k1.account.id);
  await A.passwortSetzen(laden(), k1.account.id, "s1$platzhalter");
  expect((await A.mitgliedschaftAnlegen(laden(), { accountId: k1.account.id, raum: RAUM, betrieb: 0, mandantId: "m1",
    person: "t1", rolle: "leitung", status: "aktiv" })).ok).toBe(true);
  /* T4: Konto vorhanden, aber im Konto-Widerrufbuch gesperrt → kein Kanal. Und ein Konto einer ANDEREN Person. */
  const k4 = await A.accountAnlegen(laden(), { email: "gesperrt-t4@example.org" });
  await A.emailBestaetigen(laden(), k4.account.id);
  await A.mitgliedschaftAnlegen(laden(), { accountId: k4.account.id, raum: RAUM, betrieb: 0, mandantId: "m1",
    person: "t4", rolle: "leitung", status: "aktiv" });
  await KB.kontoSperreVermerken(laden(), k4.account.id);
  /* T2: nur eine Push-Anmeldung (Kanal Push). */
  await laden().setJSON(V.pushSchluessel(RAUM, "m1", "t2"),
    { endpoint: "https://fcm.googleapis.com/fcm/send/w6-probe", keys: { p256dh: "x", auth: "y" } });
}, 300000);

afterAll(async () => {
  vi.useRealTimers();
  await rm(wurzel, { recursive: true, force: true });
  await rm(`${wurzel}-zustand`, { recursive: true, force: true });
});
beforeEach(async () => { await ZR.hintergrundAbwarten(); post = []; });

const keinGeheimnis = (m, extra = []) => {
  for (const x of [m.titel, m.text]) {
    expect(x).not.toMatch(/https?:\/\/|#token=|otpauth:/);
    for (const g of extra) if (g) expect(x).not.toContain(g);
  }
};

async function spur() {
  const texte = [];
  const gehe = async (d) => { for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
    const q = path.join(d, e.name); if (e.isDirectory()) await gehe(q); else if (/centric-spur/.test(q)) texte.push(await readFile(q, "utf8")); } };
  await gehe(wurzel);
  return texte.join("\n");
}

/* Z10 (W27): Der Verlustweg öffnet nur mit wirksamem Ablösebuch (CENTRIC_ABLOESEBUCH=true, gebunden, prüfbar) —
   hier wie im Betrieb hergestellt (hilfen/abloesebuch-wirksam.mjs). */
let abloesebuchProbe;
beforeAll(async () => { abloesebuchProbe = await abloesebuchWirksam({ laden, wurzel }); });
afterAll(async () => { if (abloesebuchProbe) await abloesebuchProbe.aufraeumen(); });

describe("I.11: Benachrichtigung des Trägers", () => {
  it("Eröffnung: Mail an die Kontoadresse (nie person.email), ohne Token/Code/Link, mit Handlungsanweisung", async () => {
    const r = await melden("T1");
    expect(r.status, r.roh).toBe(200);
    await ZR.hintergrundAbwarten();
    const mails = post.filter((m) => m.kanal === "mail");
    expect(mails.map((m) => m.an)).toEqual([KONTO_T1]);
    expect(post.some((m) => m.an === PERSON_MAIL)).toBe(false);
    const m = mails[0];
    expect(m.titel).toMatch(/Verlust/);
    expect(m.text).toContain(r.fall);
    expect(m.text).toMatch(/Code aus (deiner|der) App/);         // wie man den Fall zurückzieht
    expect(m.text).toMatch(/Organisationsleitung/);
    keinGeheimnis(m, [Z.T1.code, F.T1]);
    const f = await laden().get(`verlustfall:${r.fall}`, { type: "json" });
    expect(f.benachrichtigung).toMatchObject({ eroeffnet: ["mail"] });
    await anmelden({ zugangscode: Z.T1.code, zweifaktorAktion: "verlust-zurueckziehen" });
  }, LIMIT);

  it("Eröffnung ohne Konto: Push an die angemeldete Person, neutraler Text", async () => {
    const r = await melden("T2");
    expect(r.status, r.roh).toBe(200);
    await ZR.hintergrundAbwarten();
    expect(post.map((m) => m.kanal)).toEqual(["push"]);
    expect(post[0].an.endpoint).toContain("w6-probe");
    keinGeheimnis(post[0], [Z.T2.code, F.T2]);
    await anmelden({ zugangscode: Z.T2.code, zweifaktorAktion: "verlust-zurueckziehen" });
  }, LIMIT);

  it("ohne zustellbaren Kanal (kein Konto, Konto im Widerrufbuch): Fall wird eröffnet, vermerkt, Freigebende erfahren es", async () => {
    for (const t of ["T3", "T4"]) {
      const r = await melden(t);
      expect(r.status, r.roh).toBe(200);
      await ZR.hintergrundAbwarten();
      expect(post, t).toEqual([]);
      const f = await laden().get(`verlustfall:${r.fall}`, { type: "json" });
      expect(f.benachrichtigung).toMatchObject({ eroeffnet: [] });
      const a = await freigeben("L1", r.fall, t);
      expect(a.status, a.roh).toBe(200);
      expect(a.traegerBenachrichtigt).toBe(false);
      expect(a.hinweis).toMatch(/nicht benachrichtigt/);
      await anmelden({ zugangscode: Z[t].code, zweifaktorAktion: "verlust-zurueckziehen" });
    }
    expect(await spur()).toMatch(/Verlust · Fall eröffnet .* ohne Benachrichtigung/);
  }, LIMIT);

  it("Einlösen: zweite Mail „Faktor ersetzt“ — ohne Geheimnis, ohne otpauth, ohne Token", async () => {
    const r = await melden("T1");
    await ZR.hintergrundAbwarten();   // G-3: die Zustellung steht erst nach dem Versand im Fall
    const a = await freigeben("L1", r.fall, "T1");
    expect(a.traegerBenachrichtigt).toBe(true);
    const b = await freigeben("L2", r.fall, "T1");
    expect(b.stand, b.roh).toBe("freigegeben");
    await ZR.hintergrundAbwarten();
    post = [];
    const e = await einloesen("T1", b.freigabe);
    expect(e.status, e.roh).toBe(200);
    await ZR.hintergrundAbwarten();
    expect(post.map((m) => `${m.kanal}:${m.an}`)).toEqual([`mail:${KONTO_T1}`]);
    expect(post[0].titel).toMatch(/ersetzt/);
    keinGeheimnis(post[0], [e.geheimnis, b.freigabe, Z.T1.code]);
    const f = await laden().get(`verlustfall:${r.fall}`, { type: "json" });
    expect(f.stand).toBe("eingeloest");
    /* T1 zurück in einen gewöhnlichen Zustand für spätere Prüfungen nicht nötig. */
  }, LIMIT);
});

describe("H1: nur Faktoren, die vor der Eröffnung aktiviert wurden", () => {
  it("Faktor der Freigebenden nach der Eröffnung eingerichtet: Freigabe zählt nicht (403 wie jedes Nein)", async () => {
    const r = await melden("T5");
    expect(r.status, r.roh).toBe(200);
    weiter();
    await einrichten("L3");                     // Angreifer mit dem Zugangscode von L3 richtet „seinen“ Faktor ein
    const a = await freigeben("L3", r.fall, "T5");
    expect(a.status, a.roh).toBe(403);
    const b = await freigeben("L1", r.fall, "T5");
    expect(b.stand, b.roh).toBe("teilfreigegeben");     // L3 zählt nicht mit
    expect(await spur()).toMatch(/Verlust · Freigabe · r:[0-9a-f]+ · faktor-nach-eroeffnung/);
    await anmelden({ zugangscode: Z.T5.code, zweifaktorAktion: "verlust-zurueckziehen" });
  }, LIMIT);

  it("eine frühere Freigabe verfällt, wenn ihr Faktor danach neu eingerichtet wurde", async () => {
    weiter(120);
    const r = await melden("T5");
    expect(r.status, r.roh).toBe(200);
    const a = await freigeben("L1", r.fall, "T5");
    expect(a.stand, a.roh).toBe("teilfreigegeben");
    /* Der Faktor von L1 gilt jetzt als NACH der Eröffnung aktiviert (neu eingerichtet). Nachgestellt über den
       Zeitstempel des Eintrags — genau das Feld, das H1 liest; der Weg über Abschalten + Einrichten löst die
       Rücksprungsperre aus und ist eigener Gegenstand (verlustbuch-ruecksprung). */
    const id = BZ.rollenZweifaktorId(CODES.ablageSchluessel(Z.L1.code));
    const schl = `zweifaktor:${id}`;
    const e = await laden().get(schl, { type: "json" });
    weiter();
    await laden().setJSON(schl, { ...e, aktiviert: new Date(jetzt).toISOString() });
    const b = await freigeben("L2", r.fall, "T5");
    expect(b.stand, b.roh).toBe("teilfreigegeben");     // nicht „freigegeben“: L1 verfiel
    await anmelden({ zugangscode: Z.T5.code, zweifaktorAktion: "verlust-zurueckziehen" });
  }, LIMIT);
});
