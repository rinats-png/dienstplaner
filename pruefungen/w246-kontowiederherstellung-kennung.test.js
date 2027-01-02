/* ==========================================================================
   W246: Kontowiederherstellung ordnet allein über Raum und Betriebskennung zu

   Nach Entfernen oder Umsortieren von Betrieben zeigt die gespeicherte Stelle (`betrieb`) auf einen anderen Betrieb.
     - umsortiert: Warnungen an den Inhaber gehen weiter raus, Freigaben (auch eine frühere Teilfreigabe) gelten,
       Einheiten und Personalnummer kommen aus dem eigenen Betrieb
     - entfernt und wieder eingefügt: nichts wird geerbt (Adresse, Push, Fall, Rückrufweg)
     - ohne Kennung oder ohne Bestand: nichts (fail-closed)
   Alle Daten synthetisch.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { abloesebuchWirksam } from "./hilfen/abloesebuch-wirksam.mjs";

vi.mock("../server/lib/post.mjs", async (original) => ({ ...(await original()),
  sendeMail: async (an, titel) => { globalThis.__w246Post.push({ an, titel }); return { ok: true, trocken: true }; } }));
vi.mock("../server/lib/webpush.mjs", async (original) => ({ ...(await original()),
  sendePush: async () => ({ ok: true, trocken: true }) }));

const WIRT = "127.0.0.1:3000";
const T0 = Date.UTC(2026, 11, 3, 9, 0, 15);
const H = 60 * 60 * 1000;

let wurzel, laden, daten, B, K, CODES, A, VB, V, ZR, VS, abloesebuchProbe;
let nr = 0;
let jetzt = T0;
const uhr = (ms) => { jetzt = ms; vi.setSystemTime(ms); };
const weiter = (s = 30) => uhr(jetzt + s * 1000);
const totp = (b32) => hotp(base32Dekodieren(b32), schrittZu(jetzt));

const anfrage = async (rumpf) => {
  nr += 1;
  const a = await daten(new Request(`http://${WIRT}/api/anmelden`, { method: "POST", headers: { host: WIRT,
    origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": `10.74.0.${nr % 250}` },
    body: JSON.stringify(rumpf) }), {});
  const roh = await a.text();
  let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, roh, ...d };
};

const person = (id, einheit) => ({ id, vorname: "V", nachname: `N${id}`, rolle: "leitung", bereich: "ALLE", status: "aktiv",
  geburtstag: "1980-01-01", personalnummer: `PN-${id}`, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }] });
const mandant = (id, personen) => ({ id, name: `Haus ${id}`, status: "aktiv",
  einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }], dienstarten: [], qualifikationen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6 }, personen, abweichungen: {}, abwesenheiten: [], erfassung: {},
  einstempeln: {}, anfragen: [], nachrichten: [], bestaetigungen: [] });
const m1 = () => mandant("m1", [person("t", "e1"), person("l1", "e2"), person("l2", "e3")]);
const m2 = () => mandant("m2", [person("x", "e1")]);

let raumNr = 0;
let codeNr = 0;
const schreiben = (raum, mandanten) => { weiter(); return B.bestandSchreiben(laden(), raum, { version: 9, mandanten }, { durch: "W246" }); };
/** Raum mit m1 (Stelle 0) und m2, Träger t und zwei Leitungen mit Faktor, ein bestätigtes Konto des Trägers. */
async function raum() {
  raumNr += 1;
  const name = `w246-${raumNr}`;
  await schreiben(name, [m1(), m2()]);
  const z = {};
  for (const p of ["t", "l1", "l2"]) {
    codeNr += 1;
    z[p] = { code: `W246-ZUGA-${String(codeNr).padStart(4, "0")}` };
    await K.kontoSchreiben(laden(), CODES.ablageSchluessel(z[p].code), { name: "Probe", bestand: name, rolle: "leitung",
      person: p, betrieb: 0, mandantId: "m1", angelegt: "2026-01-01T00:00:00.000Z" });
    weiter();
    const b = await anfrage({ zugangscode: z[p].code, zweifaktorAktion: "beginnen" });
    expect(b.status, b.roh).toBe(200);
    z[p].geheimnis = b.geheimnis;
    const f = await anfrage({ zugangscode: z[p].code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(b.geheimnis) });
    expect(f.status, f.roh).toBe(200);
  }
  const email = `w246-${raumNr}@example.org`;
  const k = await A.accountAnlegen(laden(), { email });
  await A.emailBestaetigen(laden(), k.account.id);
  await A.accountAendern(laden(), k.account.id, { status: "aktiv" });
  await A.mitgliedschaftAnlegen(laden(), { accountId: k.account.id, raum: name, betrieb: 0, mandantId: "m1", person: "t",
    rolle: "leitung", status: "aktiv" });
  weiter(300);
  return { name, z, email, traeger: { raum: name, mandantId: "m1", betrieb: 0, person: "t" } };
}
const melden = async (r) => { const a = await anfrage({ zugangscode: r.z.t.code, zweifaktorAktion: "verlust-melden" });
  await ZR.hintergrundAbwarten(); return a; };
const freigeben = (r, wer, fall) => { weiter(); return anfrage({ zugangscode: r.z[wer].code, zweifaktorAktion: "verlust-freigeben",
  fall, verfahren: "persoenlich", personalnummer: "PN-t", zweifaktor: totp(r.z[wer].geheimnis) }); };

/** Die Protokolldateien des Laufs (der Grund einer Absage steht nur dort). */
async function spur(ordner = wurzel) {
  let aus = "";
  for (const e of await readdir(ordner, { withFileTypes: true })) {
    const q = path.join(ordner, e.name);
    if (e.isDirectory()) aus += await spur(q);
    else if (/centric-spur/.test(q)) aus += await readFile(q, "utf8");
  }
  return aus;
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  uhr(T0);
  globalThis.__w246Post = [];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w246-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = `${wurzel}-zustand`;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w246-0123456789abcdef";
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  process.env.CENTRIC_KONTOWIEDERHERSTELLUNG = "1";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const SCHUTZ = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(SCHUTZ.GRENZEN)) SCHUTZ.GRENZEN[art] = { ...SCHUTZ.GRENZEN[art], versuche: 100000 };
  SCHUTZ.WEITERE.anmelden = { ziel: { versuche: 100000, fenster: 300 }, gesamt: { versuche: 100000, fenster: 300 } };
  SCHUTZ.NOTGRENZEN.anmelden = { versuche: 100000, fenster: 300, gesamt: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  CODES = await import("../server/lib/codes.mjs");
  A = await import("../server/lib/accounts.mjs");
  ZR = await import("../server/lib/passwortzuruecksetzen.mjs");
  VB = await import("../server/lib/verlustbenachrichtigung.mjs");
  VS = await import("../server/lib/versand.mjs");
  V = await import("../server/lib/kontowiederherstellung-vertretung.mjs");
  abloesebuchProbe = await abloesebuchWirksam({ laden, wurzel });
}, 300000);
afterAll(async () => {
  if (abloesebuchProbe) await abloesebuchProbe.aufraeumen();
  vi.useRealTimers();
  delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG;
  await rm(wurzel, { recursive: true, force: true });
  await rm(`${wurzel}-zustand`, { recursive: true, force: true });
});

describe("W246 umsortiert", () => {
  it("die Warnung an den Inhaber bleibt nicht aus, obwohl die Stelle der Mitgliedschaft veraltet ist", async () => {
    const r = await raum();
    await schreiben(r.name, [m2(), m1()]);
    globalThis.__w246Post.length = 0;
    const f = await melden(r);
    expect(f.status, f.roh).toBe(200);
    expect(globalThis.__w246Post.map((p) => p.an)).toContain(r.email);
    expect((await VB.kanaeleDesTraegers(laden(), { ...r.traeger, betrieb: 1 })).mail).toEqual([r.email]);
  });

  it("Umsortieren zwischen den Freigaben: die frühere gilt weiter, die zweite gelingt", async () => {
    const r = await raum();
    const f = await melden(r);
    const eins = await freigeben(r, "l1", f.fall);
    expect(eins, eins.roh).toMatchObject({ status: 200, stand: "teilfreigegeben" });
    await schreiben(r.name, [m2(), m1()]);
    const zwei = await freigeben(r, "l2", f.fall);
    expect(zwei, zwei.roh).toMatchObject({ status: 200, stand: "freigegeben" });
  });
});

describe("W246 entfernt und wieder eingefügt", () => {
  it("erbt weder die bestätigte Adresse noch die Push-Anmeldung", async () => {
    const r = await raum();
    await laden().setJSON(VS.pushSchluessel(r.name, "m1", "t"), { endpoint: "https://push.example.org/a" },
      { metadata: { zeit: new Date(jetzt).toISOString() } });
    const vorher = await VB.kanaeleDesTraegers(laden(), r.traeger);
    expect(vorher.mail).toEqual([r.email]);
    expect(vorher.push).not.toBeNull();
    await schreiben(r.name, [m2()]);
    expect(await VB.kanaeleDesTraegers(laden(), r.traeger)).toEqual({ mail: [], push: null });
    await schreiben(r.name, [m2(), m1()]);
    expect(await VB.kanaeleDesTraegers(laden(), { ...r.traeger, betrieb: 1 })).toEqual({ mail: [], push: null });
  });

  it("ein Fall aus der Zeit davor lässt sich nicht freigeben, auch nicht mit neuen Zugängen", async () => {
    const r = await raum();
    const f = await melden(r);
    await schreiben(r.name, [m2()]);
    await schreiben(r.name, [m1(), m2()]);
    weiter();
    /* Die Leitung wird neu gebunden (wie ein neuer Code) — der alte Fall gehört trotzdem nicht zum Betrieb. */
    await K.kontoAendern(laden(), CODES.ablageSchluessel(r.z.l1.code), (alt) => ({ ...alt, angelegt: new Date(jetzt).toISOString() }));
    const eins = await freigeben(r, "l1", f.fall);
    expect(eins, eins.roh).toMatchObject({ status: 403, verlust: "nein" });
  });

  it("ein schon freigegebener Fall aus der Zeit davor lässt sich nicht einlösen (Grund „betrieb“)", async () => {
    const r = await raum();
    const f = await melden(r);
    expect(await freigeben(r, "l1", f.fall)).toMatchObject({ status: 200, stand: "teilfreigegeben" });
    const zwei = await freigeben(r, "l2", f.fall);
    expect(zwei, zwei.roh).toMatchObject({ status: 200, stand: "freigegeben" });
    await schreiben(r.name, [m2()]);
    await schreiben(r.name, [m1(), m2()]);
    weiter();
    /* Der Träger wird neu gebunden, damit die Anmeldung durchgeht — allein der alte Fall darf nicht mehr wirken. */
    await K.kontoAendern(laden(), CODES.ablageSchluessel(r.z.t.code), (alt) => ({ ...alt, angelegt: new Date(jetzt).toISOString() }));
    const e = await anfrage({ zugangscode: r.z.t.code, zweifaktorAktion: "verlust-einloesen", freigabe: zwei.freigabe });
    expect(e, e.roh).toMatchObject({ status: 401, verlust: "falsch" });
    expect(e.geheimnis).toBeUndefined();
    expect(await spur()).toMatch(/Verlust · Einlösen · r:[0-9a-f]+ · betrieb/);
  });

  it("ein Rückrufweg aus der Zeit davor trägt keine Benennung", async () => {
    const r = await raum();
    const betrieb = { raum: r.name, mandantId: "m1", betrieb: 0 };
    const w = await V.rueckrufwegHinterlegen(laden(), { ...betrieb, art: "telefon", bezug: "VERTRAG-W246",
      person: "vertragspartner-gf", von: "betreiber:b1", ms: jetzt - 9 * 24 * H });
    expect(await V.rueckrufwegBestaetigen(laden(), { id: w.id, von: "leitung-extern", ms: jetzt - 8 * 24 * H }))
      .toMatchObject({ ok: true });
    await schreiben(r.name, [m2()]);
    await schreiben(r.name, [m1(), m2()]);
    weiter();
    /* Dieselbe Stelle wie zuvor — nur die Entfernung dazwischen macht den Weg ungültig. */
    expect(await V.benennungAnlegen(laden(), { ...betrieb, kennung: "k-neu", von: "l1", ms: jetzt }))
      .toEqual({ ok: false, grund: "kein-rueckrufweg" });
  });
});

describe("W246 fail-closed", () => {
  it("ohne Kennung oder ohne Bestand keine Kanäle", async () => {
    const r = await raum();
    expect(await VB.kanaeleDesTraegers(laden(), { ...r.traeger, mandantId: undefined })).toEqual({ mail: [], push: null });
    expect(await VB.eigeneBestaetigteAdressen(laden(), { ...r.traeger, raum: "w246-ohne-bestand" })).toEqual([]);
  });

  it("Rückrufweg nach Umsortieren: die Kennung zählt, nicht die gespeicherte Stelle", async () => {
    const r = await raum();
    const w = await V.rueckrufwegHinterlegen(laden(), { raum: r.name, mandantId: "m1", betrieb: 0, art: "telefon",
      bezug: "VERTRAG-W246", person: "vertragspartner-gf", von: "betreiber:b1", ms: jetzt - 9 * 24 * H });
    await V.rueckrufwegBestaetigen(laden(), { id: w.id, von: "leitung-extern", ms: jetzt - 8 * 24 * H });
    await schreiben(r.name, [m2(), m1()]);
    weiter();
    expect(await V.benennungAnlegen(laden(), { raum: r.name, mandantId: "m1", betrieb: 1, kennung: "k-um", von: "l1", ms: jetzt }))
      .toMatchObject({ ok: true });
  });

  it("E7-W nach Umsortieren: Gegenzeichnen und Widersprechen ordnen allein über mandantId zu", async () => {
    const r = await raum();
    const w = await V.rueckrufwegHinterlegen(laden(), { raum: r.name, mandantId: "m1", betrieb: 0, art: "telefon",
      bezug: "VERTRAG-E7W-UM", person: "vertragspartner-gf", von: "betreiber:b1", ms: jetzt - 9 * 24 * H });
    await V.rueckrufwegBestaetigen(laden(), { id: w.id, von: "leitung-extern", ms: jetzt - 8 * 24 * H });
    const b = await V.benennungAnlegen(laden(), { raum: r.name, mandantId: "m1", betrieb: 0, kennung: "k-um-gw", von: "l1", ms: jetzt });
    expect(b.ok).toBe(true);
    await schreiben(r.name, [m2(), m1()]);
    weiter();
    expect(await V.benennungRueckrufVormerken(laden(), { id: b.id, rueckrufweg: w.id, von: "betreiber:b1", ms: jetzt }))
      .toMatchObject({ ok: true });
    expect(await V.benennungGegenzeichnen(laden(), { id: b.id, von: "l2", ms: jetzt + 1000 }))
      .toMatchObject({ ok: true });
    /* Negativfall (F55-3): falsche mandantId mit passendem betrieb-Index darf nichts widersprechen. */
    expect(await V.benennungWidersprechen(laden(), { raum: r.name, mandantId: "m2", betrieb: 1, id: b.id, von: "l2", ms: jetzt + 1500 }))
      .toMatchObject({ ok: true, widersprochen: 0, kennungen: [], gesperrtSoll: [] });
    expect(await V.benennungWidersprechen(laden(), { raum: r.name, mandantId: "m1", betrieb: 1, id: b.id, von: "l2", ms: jetzt + 2000 }))
      .toMatchObject({ ok: true, widersprochen: 1 });
  });

  it("eine gespeicherte Benennung ohne Kennung wird nicht aufgewertet", async () => {
    const r = await raum();
    await laden().setJSON("vertretung:B-AAAAAAAAAAAAAAAA", { v: 2, id: "B-AAAAAAAAAAAAAAAA", raum: r.name, betrieb: 0,
      kennung: "k-alt", von: "l1", benanntMs: jetzt, rueckruf: null, widerspruch: null });
    expect((await V.benennungWidersprechen(laden(), { raum: r.name, mandantId: "m1", betrieb: 0, von: "l1" })).widersprochen).toBe(0);
  });
});
