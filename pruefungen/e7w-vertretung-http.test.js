/* ==========================================================================
   E7-W: HINTERLEGTE VERTRETUNG — ÜBER HTTP (/api/anmelden, /api/vertretung/*)

   docs/acc45/E7-W-EINE-LEITUNG-ENTWURF.md. Ende zu Ende mit dem echten Anmeldeweg (funktionen/daten.mjs) und den
   Wegen aus funktionen/vertretung.mjs:
     - Benennen (Leitung, frische Bestätigung) nur mit hinterlegtem, bestätigtem Rückrufweg → verifizierter Rückruf
       (vermerkt über die Bibliothek: wer ihn vermerken darf, ist offen, dafür gibt es keinen HTTP-Weg) → 72 h.
       Betreiberentscheidung 03.12.2026 abends: kein Bestätigungscode an die Vertragsadresse, /bestaetigen immer 409
     - der Code der Vertretung: nur Faktor einrichten und freigeben/ablehnen, NIE eine Sitzung, kein eigener Fall
     - Betrieb mit einer weiteren Leitung: Leitung + Vertretung, frühestens 24 h nach Eröffnung, nie schriftlich
     - Träger einzige Leitung: zwei Vertretungen
     - Widerspruch: die Vertretung zählt nie (auch eine Teilfreigabe nach der Eröffnung verfällt); ohne
       Rückrufweg keine Benennung; Rückrufweg widerrufen: die Vertretung zählt nicht mehr
     - Betreiber: kein Weg; Schalter aus (fehlt, „1", „TRUE"): Wege 404, Code unbekannt (403) wie vor E7-W
   Jeder Test baut seinen eigenen Raum (Betrieb, Leitungen, Faktoren) und rechnet seine Zeitpunkte ab der Uhr beim
   Start — die Reihenfolge der Tests spielt keine Rolle. Die Uhr läuft nur vorwärts (vi.setSystemTime); Mail über
   einen abgefangenen Anbieteraufruf, kein Netz.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { abloesebuchWirksam } from "./hilfen/abloesebuch-wirksam.mjs";

const WIRT = "127.0.0.1:3000";
const T0 = Date.UTC(2026, 10, 10, 9, 0, 15);
const H = 60 * 60 * 1000;

let wurzel, laden, daten, vertretungWeg, B, K, CODES, V, abloesebuchProbe;
let nr = 0;
let jetzt = T0;
const uhr = (ms) => { jetzt = ms; vi.setSystemTime(ms); };
const weiter = (s = 30) => uhr(jetzt + s * 1000);
const totp = (b32) => hotp(base32Dekodieren(b32), schrittZu(jetzt));
const POST = [];
const kopf = (extra = {}) => ({ host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json",
  "x-forwarded-for": `10.71.${Math.floor(nr / 250) % 250}.${nr % 250}`, ...extra });
const lies = async (a) => { const roh = await a.text(); let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ } return { status: a.status, roh, ...d }; };

const anmelden = async (rumpf) => { nr += 1;
  return lies(await daten(new Request(`http://${WIRT}/api/anmelden`, { method: "POST", headers: kopf(), body: JSON.stringify(rumpf) }), {})); };
const weg = async (pfad, rumpf, token = null) => { nr += 1;
  return lies(await vertretungWeg(new Request(`http://${WIRT}${pfad}`, { method: "POST",
    headers: kopf(token ? { authorization: `Bearer ${token}` } : {}), body: JSON.stringify(rumpf) }))); };

/* Die Absagen, deren Grund geprüft wird (nicht nur der Status). */
const NUR_FREIGABE = { status: 403, zweifaktor: "nur-freigabe" };
const NEIN = { status: 403, verlust: "nein" };
const RUECKRUF_ERFORDERLICH = { status: 409, vertretung: "rueckruf-erforderlich" };
const KEIN_RUECKRUFWEG = { status: 409, vertretung: "kein-rueckrufweg" };
const NUR_LEITUNG = { status: 403, fehler: "Eine Vertretung benennt oder widerspricht nur die Organisationsleitung." };
const UNBEKANNT = { status: 403, fehler: "Dieser Zugang ist nicht nutzbar." };
const ZURUECKGEZOGEN = { status: 403, fehler: "Dieser Zugang wurde zurückgezogen." };

const PN = (p) => `PN-${p}`;
const person = (id, rolle) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  geburtstag: "1980-01-01", personalnummer: PN(id) });
const mandant = (id, personen, kontakt) => ({ id, name: `Haus ${id}`, status: "aktiv", ...(kontakt ? { kontakt } : {}),
  einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }], dienstarten: [], qualifikationen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6 }, personen, abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {},
  anfragen: [], nachrichten: [], bestaetigungen: [] });

let codeNr = 0;
/** Ein Zugangscode im Raum; Antwort { code }. */
async function zugang(raum, rolle, personId, { betrieb = 0, mandantId = "m1", bestand = raum } = {}) {
  codeNr += 1;
  const z = { code: `E7W-Z${String(codeNr).padStart(3, "0")}-${String(codeNr).padStart(4, "0")}` };
  await K.kontoSchreiben(laden(), CODES.ablageSchluessel(z.code), { name: "Probe", bestand, rolle,
    person: personId, betrieb, mandantId, angelegt: "2026-01-01T00:00:00.000Z" });
  return z;
}
async function einrichten(z) {
  weiter();
  const b = await anmelden({ zugangscode: z.code, zweifaktorAktion: "beginnen" });
  expect(b.status, b.roh).toBe(200);
  const f = await anmelden({ zugangscode: z.code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(b.geheimnis) });
  expect(f.status, f.roh).toBe(200);
  z.geheimnis = b.geheimnis;
}
async function sitzung(z) {
  weiter();
  const a = await anmelden({ zugangscode: z.code, zweifaktor: totp(z.geheimnis) });
  expect(a.status, a.roh).toBe(200);
  return a.token;
}

let raumNr = 0;
/**
 * Ein hinterlegter Rückrufweg des Betriebs zur Person „vertragspartner-gf", hinterlegt (Betreiber) und von einer zweiten
 * Person bestätigt VOR jetzt — nach Nr. 1 (04.12.2026) außerhalb der Karenz (Vorgabe acht Tage vor jetzt). Attrappe: nur
 * ein Bezug in die Vertragsunterlagen, keine Nummer, niemand wird angerufen. Ablauf über HTTP: e7w-nr1-rueckruf.test.js.
 */
async function rueckrufweg(raum, { person: wer = "vertragspartner-gf", von = "betreiber:b1", bestaetigtVon = "leitung-extern",
  hinterlegtMs = jetzt - 9 * 24 * H, bestaetigtMs = jetzt - 8 * 24 * H } = {}) {
  const w = await V.rueckrufwegHinterlegen(laden(), { raum, mandantId: "m1", betrieb: 0, art: "telefon", bezug: "VERTRAG-E7W",
    person: wer, von, ms: hinterlegtMs });
  expect(w.ok, JSON.stringify(w)).toBe(true);
  expect(await V.rueckrufwegBestaetigen(laden(), { id: w.id, von: bestaetigtVon, ms: bestaetigtMs })).toMatchObject({ ok: true });
  return w.id;
}
/**
 * Ein eigener Raum mit einem Betrieb „m1": Träger `t` (Leitung), `weitere` Leitungen l1…ln, eine Mitarbeiterin;
 * Zugänge der Leitungen mit eingerichtetem Faktor; ein Rückrufweg (abschaltbar). Antwort { raum, adresse, weg, T, L: [...] }.
 * @param {{weitere?: number, kontakt?: boolean|string, personen?: any[], weg?: boolean}} [o]
 */
async function betrieb({ weitere = 1, kontakt = true, personen = null, weg: mitWeg = true } = {}) {
  raumNr += 1;
  const raum = `e7w-probe-${raumNr}`;
  const adresse = typeof kontakt === "string" ? kontakt : kontakt ? `vertrag@r${raumNr}.test` : null;
  const liste = personen || [person("t", "leitung"),
    ...Array.from({ length: weitere }, (_, i) => person(`l${i + 1}`, "leitung")), person("ma", "mitarbeiter")];
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [mandant("m1", liste, adresse)] }, { durch: "E7-W" });
  const z = { raum, adresse, liste, weg: mitWeg ? await rueckrufweg(raum) : null, T: await zugang(raum, "leitung", "t"), L: [] };
  for (let i = 0; i < weitere; i += 1) z.L.push(await zugang(raum, "leitung", `l${i + 1}`));
  await einrichten(z.T);
  for (const l of z.L) await einrichten(l);
  for (const l of [z.T, ...z.L]) l.weg = z.weg;
  return z;
}

/**
 * W53 (Mail-Wächter): Die Vertragsadresse erhält die Nachricht nur, wenn sie die bestätigte Adresse eines aktiven
 * Kontos mit aktiver Mitgliedschaft im selben Betrieb ist. `art`: "bestaetigt" | "unbestaetigt" | "fremder-betrieb".
 */
async function vertragskonto(z, art = "bestaetigt") {
  const A = await import("../server/lib/accounts.mjs");
  const e = await A.accountAnlegen(laden(), { email: z.adresse });
  expect(e.ok, String(e.grund)).toBe(true);
  const id = e.account.id;
  if (art !== "unbestaetigt") await A.emailBestaetigen(laden(), id);
  await A.accountAendern(laden(), id, { status: "aktiv" });
  const m = await A.mitgliedschaftAnlegen(laden(), { accountId: id, raum: z.raum, betrieb: 0,
    mandantId: art === "fremder-betrieb" ? "m2" : "m1", person: "ma", rolle: "mitarbeiter", status: "aktiv" });
  expect(m.ok, String(m.grund)).toBe(true);
  return id;
}

/** Benennen durch die Leitung `l`. */
async function benennen(l) {
  const t = await sitzung(l);
  weiter();
  const r = await weg("/api/vertretung/benennen", { bestaetigung: { zweifaktor: totp(l.geheimnis) } }, t);
  if (r.status !== 200) return { r };
  return { r, v: { code: r.zugangscode, id: r.id, weg: l.weg } };
}
/** Der verifizierte Rückruf (menschlicher Schritt), vermerkt über die Bibliothek — vier Augen, Attrappen-Personen. */
const rueckruf = (v, extra = {}) => { weiter(); return V.benennungRueckrufVermerken(laden(), { id: v.id, rueckrufweg: v.weg,
  verifiziertVon: "betreiber:b1", zweitesAugeVon: "leitung-gegenzeichnung", ms: jetzt, ...extra }); };
/** Benannt, per Rückruf bestätigt, Faktor eingerichtet — wirksam erst 72 h nach der Benennung. */
async function vertretungBereit(l) {
  const { r, v } = await benennen(l);
  expect(r.status, r.roh).toBe(200);
  expect(await rueckruf(v)).toMatchObject({ ok: true });
  await einrichten(v);
  return v;
}
/**
 * Review W46 (HOCH): Wer benennt, gibt im Fall nie mit frei und ist nie Träger. Für die Abläufe benennt deshalb eine
 * dritte Leitung `name`, die die Leitung danach abgibt (jetzt Mitarbeiterin: zählt nicht als Leitung). Nur Testdaten.
 */
async function vertretungVonDritter(z, name) {
  const mitLeitung = [...z.liste, person(name, "leitung")];
  await B.bestandSchreiben(laden(), z.raum, { version: 9, mandanten: [mandant("m1", mitLeitung, z.adresse)] }, { durch: "E7-W" });
  const l = await zugang(z.raum, "leitung", name);
  await einrichten(l);
  l.weg = z.weg;
  const v = await vertretungBereit(l);
  z.liste = [...z.liste, person(name, "mitarbeiter")];
  await B.bestandSchreiben(laden(), z.raum, { version: 9, mandanten: [mandant("m1", z.liste, z.adresse)] }, { durch: "E7-W" });
  return v;
}
const freigeben = (z, fall, traeger, extra = {}) => { weiter();
  return anmelden({ zugangscode: z.code, zweifaktorAktion: "verlust-freigeben", zweifaktor: totp(z.geheimnis),
    fall, verfahren: "persoenlich", personalnummer: PN(traeger), ...extra }); };
const melden = (z) => { weiter(); return anmelden({ zugangscode: z.code, zweifaktorAktion: "verlust-melden" }); };

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  uhr(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-e7w-http-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-e7w-http-0123456789abcdef";
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  process.env.CENTRIC_KONTOWIEDERHERSTELLUNG = "1";
  process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG = "true";
  process.env.RESEND_API_KEY = "test-e7w";
  vi.stubGlobal("fetch", async (url, init) => {
    if (String(url).includes("resend")) POST.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ id: "m" }), { status: 200 });
  });
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const SCHUTZ = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(SCHUTZ.GRENZEN)) SCHUTZ.GRENZEN[art] = { ...SCHUTZ.GRENZEN[art], versuche: 100000 };
  SCHUTZ.WEITERE.anmelden = { ziel: { versuche: 100000, fenster: 300 }, gesamt: { versuche: 100000, fenster: 300 } };
  SCHUTZ.NOTGRENZEN.anmelden = { versuche: 100000, fenster: 300, gesamt: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  vertretungWeg = (await import("../server/funktionen/vertretung.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  CODES = await import("../server/lib/codes.mjs");
  V = await import("../server/lib/kontowiederherstellung-vertretung.mjs");
  /* Z10 (W27, nach dem Zusammenführen in W46): Der Verlustweg öffnet nur mit wirksamem Ablösebuch — hier wie im Betrieb
     hergestellt (Vorbedingung, keine Assertion gelockert). */
  abloesebuchProbe = await abloesebuchWirksam({ laden, wurzel });
}, 300000);
afterAll(async () => {
  if (abloesebuchProbe) await abloesebuchProbe.aufraeumen();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG;
  delete process.env.RESEND_API_KEY;
  await rm(wurzel, { recursive: true, force: true });
});

describe("E7-W über HTTP (Schalter an)", () => {
  it("Benennen: Code der Rolle freigabe; keine Mail, kein Bestätigungscode (auch nicht an die Vertragsadresse)", async () => {
    /* Betreiberentscheidung 03.12. abends: ersetzt die frühere Prüfung „genau eine Mail mit Bestätigungscode an die
       Vertragsadresse" — die Vertragsadresse ist kein Bestätigungsweg mehr. */
    const z = await betrieb({ weitere: 1, kontakt: "vertrag@m1.test" });
    const vorher = POST.length;
    const { r } = await benennen(z.L[0]);
    expect(r.status, r.roh).toBe(200);
    expect(r.zugangscode).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(r.roh).not.toMatch(/B-[A-Za-z0-9_-]{16}\./);
    expect(r.hinweis).toMatch(/Rückruf/);
    await new Promise((x) => setTimeout(x, 20));
    expect(POST.slice(vorher)).toEqual([]);
    const konto = await K.kontoLesen(laden(), CODES.ablageSchluessel(r.zugangscode));
    expect(konto).toMatchObject({ rolle: "freigabe", person: null, mandantId: "m1", vertretung: r.id });
    const b = await V.benennungLesen(laden(), r.id);
    expect(b).toMatchObject({ rueckruf: null, widerspruch: null });
    expect(b.bestaetigung).toBeUndefined();
  });

  it("höchstens zwei Benennungen je Betrieb; ohne Rückrufweg keine — eine Vertragsadresse allein reicht nicht", async () => {
    const z = await betrieb({ weitere: 0 });
    expect((await benennen(z.T)).r).toMatchObject({ status: 200 });
    expect((await benennen(z.T)).r).toMatchObject({ status: 200 });
    expect((await benennen(z.T)).r).toMatchObject({ status: 409, vertretung: "hoechstzahl" });
    const ohne = await betrieb({ weitere: 0, kontakt: "vertrag@ohne-weg.test", weg: false });
    const r = (await benennen(ohne.T)).r;
    expect(r).toMatchObject(KEIN_RUECKRUFWEG);
    expect(r.fehler).toMatch(/Rückrufweg/);
  });

  it("Rückrufweg der benennenden Leitung selbst oder von ihr hinterlegt: zählt nicht (409)", async () => {
    const a = await betrieb({ weitere: 1, weg: false });
    await rueckrufweg(a.raum, { person: "l1" });
    expect((await benennen(a.L[0])).r).toMatchObject(KEIN_RUECKRUFWEG);
    const b = await betrieb({ weitere: 1, weg: false });
    await rueckrufweg(b.raum, { von: "l1" });
    expect((await benennen(b.L[0])).r).toMatchObject(KEIN_RUECKRUFWEG);
    /* Für die andere Leitung ist derselbe Weg geeignet. */
    expect((await benennen(b.T)).r).toMatchObject({ status: 200 });
  });

  it("Benennen ohne frische Bestätigung oder ohne Sitzung: nein", async () => {
    const z = await betrieb({ weitere: 0 });
    const t = await sitzung(z.T);
    /* Eine Anmeldung mit Faktor gilt fünf Minuten als frische Bestätigung — danach nicht mehr. */
    weiter(6 * 60);
    expect(await weg("/api/vertretung/benennen", {}, t)).toMatchObject({ status: 403, bestaetigung: "zweifaktor" });
    expect(await weg("/api/vertretung/benennen", {})).toMatchObject({ status: 401, fehler: "Nicht angemeldet." });
  });

  it("/bestaetigen: immer 409 (kein Bestätigungscode mehr); ohne Rückruf wird die Benennung nie wirksam", async () => {
    /* Betreiberentscheidung 03.12. abends: ersetzt „Bestätigen ohne Sitzung mit dem Code aus der Mail: 200". */
    const z = await betrieb({ weitere: 1 });
    const a = (await benennen(z.L[0])).v;
    for (const rumpf of [{}, { bestaetigung: `${a.id}.${"A".repeat(43)}` }, { bestaetigung: a.id }])
      expect(await weg("/api/vertretung/bestaetigen", rumpf)).toMatchObject(RUECKRUF_ERFORDERLICH);
    await einrichten(a);
    uhr(jetzt + 73 * H);
    const m = await melden(z.T);
    expect(m).toMatchObject({ status: 200, vertretung: true });
    const eroeffnet = jetzt;
    expect(await freigeben(z.L[0], m.fall, "t")).toMatchObject({ status: 200, stand: "teilfreigegeben" });
    uhr(eroeffnet + 25 * H);
    /* benannt, Faktor da, aber nie per Rückruf bestätigt: die Vertretung gibt nicht frei */
    expect(await freigeben(a, m.fall, "t")).toMatchObject(NEIN);
  });

  it("Rückruf nach einem Widerspruch: nicht mehr möglich", async () => {
    const z = await betrieb({ weitere: 1 });
    const b = (await benennen(z.L[0])).v;
    const t = await sitzung(z.T);
    expect(await weg("/api/vertretung/widersprechen", { id: b.id }, t)).toMatchObject({ status: 200, widersprochen: 1 });
    expect(await rueckruf(b)).toMatchObject({ ok: false, grund: "stand" });
  });

  it("Rückrufweg nach der Eröffnung widerrufen: die Teilfreigabe der Vertretung verfällt, sie gibt nicht mehr frei", async () => {
    const z = await betrieb({ weitere: 0 });
    const w1 = await vertretungVonDritter(z, "b1");
    const w2 = await vertretungVonDritter(z, "b2");
    uhr(jetzt + 73 * H);
    const m = await melden(z.T);
    expect(m).toMatchObject({ status: 200, vertretung: true });
    const eroeffnet = jetzt;
    expect(await freigeben(w1, m.fall, "t")).toMatchObject({ status: 200, stand: "teilfreigegeben" });
    expect(await V.rueckrufwegWiderrufen(laden(), { id: z.weg, von: "betreiber:b1", ms: jetzt })).toMatchObject({ ok: true });
    uhr(eroeffnet + 25 * H);
    expect(await freigeben(w2, m.fall, "t")).toMatchObject(NEIN);
  });

  it("L2: Widerspruch sperrt den Code der Vertretung — kein Faktor mehr einrichten, nicht freigeben", async () => {
    const z = await betrieb({ weitere: 1 });
    const v1 = await vertretungBereit(z.L[0]);
    const v2 = (await benennen(z.L[0])).v;
    const t = await sitzung(z.T);
    expect(await weg("/api/vertretung/widersprechen", {}, t)).toMatchObject({ status: 200, widersprochen: 2 });
    weiter();
    expect(await anmelden({ zugangscode: v2.code, zweifaktorAktion: "beginnen" })).toMatchObject(ZURUECKGEZOGEN);
    expect(await anmelden({ zugangscode: v1.code, zweifaktorAktion: "beginnen" })).toMatchObject(ZURUECKGEZOGEN);
    expect(await freigeben(v1, "F-AAAAAAAAAAAAAAAA", "t")).toMatchObject(ZURUECKGEZOGEN);
    for (const v of [v1, v2])
      expect(await K.kontoLesen(laden(), CODES.ablageSchluessel(v.code))).toMatchObject({ gesperrt: true });
  });

  it("der Code der Vertretung: Faktor einrichten ja, Sitzung nie, kein eigener Fall", async () => {
    const z = await betrieb({ weitere: 1 });
    const { v } = await benennen(z.L[0]);
    await einrichten(v);
    weiter();
    const a = await anmelden({ zugangscode: v.code, zweifaktor: totp(v.geheimnis) });
    expect(a).toMatchObject(NUR_FREIGABE);
    expect(a.token).toBeUndefined();
    expect(await anmelden({ zugangscode: v.code })).toMatchObject(NUR_FREIGABE);
    expect(await anmelden({ zugangscode: v.code, zweifaktorAktion: "verlust-melden" })).toMatchObject(NUR_FREIGABE);
    expect(await anmelden({ zugangscode: v.code, zweifaktorAktion: "abschalten", zweifaktor: "123456" }))
      .toMatchObject(NUR_FREIGABE);
  });

  it.each(["ohne-konto", "unbestaetigt", "fremder-betrieb"])(
    "W53: Vertragsadresse %s — keine Mail an sie, der Fall läuft trotzdem (Betreiberstamm allein ist keine bestätigte Adresse)",
    async (art) => {
      const z = await betrieb({ weitere: 1 });
      await vertretungVonDritter(z, "b1");
      if (art !== "ohne-konto") await vertragskonto(z, art);
      uhr(jetzt + 73 * H);
      const vorher = POST.length;
      const m = await melden(z.T);
      expect(m).toMatchObject({ status: 200, vertretung: true });
      await new Promise((x) => setTimeout(x, 20));
      expect(POST.slice(vorher).filter((p) => p.to[0] === z.adresse)).toEqual([]);
    });

  it("eine weitere Leitung: Leitung + Vertretung, frühestens 24 h nach Eröffnung, nie schriftlich", async () => {
    const z = await betrieb({ weitere: 1 });
    const v1 = await vertretungVonDritter(z, "b1");
    const v2 = await vertretungVonDritter(z, "b2");
    const t = await sitzung(z.T);
    expect(await weg("/api/vertretung/widersprechen", { id: v2.id }, t)).toMatchObject({ status: 200, widersprochen: 1 });
    await vertragskonto(z);
    const t0 = jetzt;
    uhr(t0 + 73 * H);
    const m = await melden(z.T);
    expect(m).toMatchObject({ status: 200, vertretung: true });
    expect(Date.parse(m.gueltigBis)).toBe(jetzt + 48 * H);
    const eroeffnet = jetzt;
    await new Promise((x) => setTimeout(x, 20));
    expect(POST.some((p) => p.to[0] === z.adresse && p.text.includes(m.fall))).toBe(true);
    /* eigener Text für die Vertragsadresse (nicht „dein Zugangscode“), ohne Link und Code */
    const anVertrag = POST.filter((p) => p.to[0] === z.adresse);
    expect(anVertrag).toHaveLength(1);
    expect(anVertrag[0].subject).toBe("CENTRIC: Vertretungsfall in Ihrem Betrieb eröffnet");
    expect(anVertrag[0].text).not.toMatch(/https?:\/\/|#token=|otpauth:|deinen Zugangscode/);
    expect(await freigeben(z.L[0], m.fall, "t", { verfahren: "schriftlich" })).toMatchObject({ status: 403, verlust: "verfahren" });
    expect(await freigeben(z.L[0], m.fall, "t")).toMatchObject({ status: 200, stand: "teilfreigegeben" });
    /* widersprochene Vertretung: zählt nie — ihr Code ist gesperrt (L2) */
    expect(await freigeben(v2, m.fall, "t")).toMatchObject(ZURUECKGEZOGEN);
    uhr(eroeffnet + 7 * H);
    expect(await freigeben(v1, m.fall, "t")).toMatchObject({ status: 403, verlust: "wartefrist" });
    uhr(eroeffnet + 24 * H + 60 * 1000);
    const r = await freigeben(v1, m.fall, "t");
    expect(r).toMatchObject({ status: 200, stand: "freigegeben" });
    expect(r.freigabe).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const e = await anmelden({ zugangscode: z.T.code, zweifaktorAktion: "verlust-einloesen", freigabe: r.freigabe });
    expect(e).toMatchObject({ status: 200, ok: true });
  });

  it("Vertretungsfall: „Rückruf“ nur über einen hinterlegten Rückrufweg, nicht über einen des Trägers", async () => {
    const z = await betrieb({ weitere: 1 });
    const wegTraeger = await rueckrufweg(z.raum, { person: "t" });
    const v = await vertretungVonDritter(z, "b1");
    uhr(jetzt + 73 * H);
    const m = await melden(z.T);
    expect(m).toMatchObject({ status: 200, vertretung: true });
    const RUECKRUF_OHNE_WEG = { status: 403, verlust: "rueckruf-ohne-weg" };
    expect(await freigeben(z.L[0], m.fall, "t", { verfahren: "rueckruf" })).toMatchObject(RUECKRUF_OHNE_WEG);
    expect(await freigeben(z.L[0], m.fall, "t", { verfahren: "rueckruf", rueckrufweg: wegTraeger })).toMatchObject(RUECKRUF_OHNE_WEG);
    expect(await freigeben(z.L[0], m.fall, "t", { verfahren: "rueckruf", rueckrufweg: "R-AAAAAAAAAAAAAAAA" }))
      .toMatchObject(RUECKRUF_OHNE_WEG);
    /* Ein Weg, der erst nach der Eröffnung hinterlegt wurde, zählt nicht. */
    uhr(jetzt + 3 * H);
    const spaet = await rueckrufweg(z.raum, { person: "gf-spaet", hinterlegtMs: jetzt - 2 * H, bestaetigtMs: jetzt - H });
    expect(await freigeben(z.L[0], m.fall, "t", { verfahren: "rueckruf", rueckrufweg: spaet })).toMatchObject(RUECKRUF_OHNE_WEG);
    expect(await freigeben(z.L[0], m.fall, "t", { verfahren: "rueckruf", rueckrufweg: z.weg }))
      .toMatchObject({ status: 200, stand: "teilfreigegeben" });
    uhr(jetzt + 25 * H);
    expect(await freigeben(v, m.fall, "t")).toMatchObject({ status: 200, stand: "freigegeben" });
  });

  it("Nachprüfung W46: L1 benennt, L1 und deren Vertretung geben frei → abgewiesen, kein Token (beide Reihenfolgen)", async () => {
    for (const vertretungZuerst of [false, true]) {
      const z = await betrieb({ weitere: 1 });
      const v = await vertretungBereit(z.L[0]);
      uhr(jetzt + 73 * H);
      const m = await melden(z.T);
      expect(m).toMatchObject({ status: 200, vertretung: true });
      const eroeffnet = jetzt;
      const [erst, dann] = vertretungZuerst ? [v, z.L[0]] : [z.L[0], v];
      expect(await freigeben(erst, m.fall, "t")).toMatchObject({ status: 200, stand: "teilfreigegeben" });
      uhr(eroeffnet + 25 * H);
      const r = await freigeben(dann, m.fall, "t");
      expect(r).toMatchObject(NEIN);
      expect(r.freigabe).toBeUndefined();
      uhr(jetzt + 49 * H);
    }
  });

  it("Nachprüfung W46 (ii): Rückruf über einen Weg zur benennenden Person zählt nicht für deren Vertretung", async () => {
    const z = await betrieb({ weitere: 1 });
    const wegBenenner = await rueckrufweg(z.raum, { person: "b1" });
    const v = await vertretungVonDritter(z, "b1");
    uhr(jetzt + 73 * H);
    const m = await melden(z.T);
    expect(m).toMatchObject({ status: 200, vertretung: true });
    const eroeffnet = jetzt;
    expect(await freigeben(z.L[0], m.fall, "t")).toMatchObject({ status: 200, stand: "teilfreigegeben" });
    uhr(eroeffnet + 25 * H);
    expect(await freigeben(v, m.fall, "t", { verfahren: "rueckruf", rueckrufweg: wegBenenner }))
      .toMatchObject({ status: 403, verlust: "rueckruf-ohne-weg" });
    /* über den unabhängigen Weg: ja */
    expect(await freigeben(v, m.fall, "t", { verfahren: "rueckruf", rueckrufweg: z.weg }))
      .toMatchObject({ status: 200, stand: "freigegeben" });
  });

  it("Träger einzige Leitung: zwei Vertretungen; eine allein reicht nie", async () => {
    const z = await betrieb({ weitere: 0 });
    const w1 = await vertretungVonDritter(z, "b1");
    const w2 = await vertretungVonDritter(z, "b2");
    uhr(jetzt + 73 * H);
    const m = await melden(z.T);
    expect(m).toMatchObject({ status: 200, vertretung: true });
    const eroeffnet = jetzt;
    expect(await freigeben(w1, m.fall, "t")).toMatchObject({ status: 200, stand: "teilfreigegeben" });
    uhr(eroeffnet + 25 * H);
    expect(await freigeben(w1, m.fall, "t")).toMatchObject(NEIN);
    expect(await freigeben(w2, m.fall, "t")).toMatchObject({ status: 200, stand: "freigegeben" });
  });

  it("Widerspruch nach der Eröffnung: die Teilfreigabe der Vertretung verfällt", async () => {
    const z = await betrieb({ weitere: 1 });
    const v = await vertretungBereit(z.L[0]);
    uhr(jetzt + 73 * H);
    const m = await melden(z.T);
    expect(m).toMatchObject({ status: 200, vertretung: true });
    const eroeffnet = jetzt;
    expect(await freigeben(v, m.fall, "t")).toMatchObject({ status: 200, stand: "teilfreigegeben" });
    const t = await sitzung(z.L[0]);
    expect(await weg("/api/vertretung/widersprechen", { id: v.id }, t)).toMatchObject({ status: 200, widersprochen: 1 });
    uhr(eroeffnet + 24 * H + 60 * 1000);
    const r = await freigeben(z.L[0], m.fall, "t");
    expect(r).toMatchObject({ status: 200, stand: "teilfreigegeben" });
    expect(r.freigabe).toBeUndefined();
  });

  it("zwei weitere Leitungen: kein Vertretungsfall (24 h, ohne Vermerk), auch mit Schalter an", async () => {
    const z = await betrieb({ weitere: 2 });
    const m = await melden(z.T);
    expect(m.status, m.roh).toBe(200);
    expect(m.vertretung).toBeUndefined();
    expect(Date.parse(m.gueltigBis)).toBe(jetzt + 24 * H);
  });

  it("L1: eine Leitung ohne Person im Bestand, deren Code noch gilt, zählt mit — kein Vertretungsfall", async () => {
    /* Person l2 entfernt, ihr Leitungscode ist noch nutzbar (wirksame Rolle fällt auf die Coderolle zurück). */
    const z = await betrieb({ weitere: 1 });
    await zugang(z.raum, "leitung", "l2");
    const m = await melden(z.T);
    expect(m.status, m.roh).toBe(200);
    expect(m.vertretung).toBeUndefined();
    expect(Date.parse(m.gueltigBis)).toBe(jetzt + 24 * H);
  });

  it("L1: anonymisierte Leitung mit nutzbarem Code zählt mit — die Vertretung gibt nicht frei", async () => {
    const z = await betrieb({ personen: [person("t", "leitung"), { ...person("l9", "leitung"), anonym: true },
      person("ma", "mitarbeiter")], weitere: 0 });
    await zugang(z.raum, "leitung", "l9");
    const w1 = await vertretungVonDritter(z, "b1");
    const w2 = await vertretungVonDritter(z, "b2");
    uhr(jetzt + 73 * H);
    const m = await melden(z.T);
    /* n = 1 (l9 über den Code) statt 0: ein Vertretungsfall, aber nur EINE Vertretung zählt. */
    expect(m).toMatchObject({ status: 200, vertretung: true });
    const eroeffnet = jetzt;
    expect(await freigeben(w1, m.fall, "t")).toMatchObject({ status: 200, stand: "teilfreigegeben" });
    uhr(eroeffnet + 25 * H);
    expect(await freigeben(w2, m.fall, "t")).toMatchObject(NEIN);
  });

  it("Betreiber: kein Weg zur Benennung", async () => {
    const betr = await zugang("betreiber-e7w", "betreiber", null, { mandantId: null });
    const a = await anmelden({ zugangscode: betr.code });
    expect(a.status, a.roh).toBe(200);
    expect(await weg("/api/vertretung/benennen", { bestaetigung: { zugangscode: betr.code } }, a.token)).toMatchObject(NUR_LEITUNG);
    expect(await weg("/api/vertretung/widersprechen", {}, a.token)).toMatchObject(NUR_LEITUNG);
  });
});

describe("E7-W Schalter aus — Verhalten wie vor E7-W", () => {
  /** Ein Vertretungscode, angelegt mit Schalter an (je Test neu). */
  const vertretungsCode = async () => { const z = await betrieb({ weitere: 0 }); return (await benennen(z.T)).v; };

  for (const wert of [undefined, "1", "TRUE", "true "]) {
    it(`CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG=${JSON.stringify(wert)}: Wege 404, Code der Vertretung unbekannt`, async () => {
      const v = await vertretungsCode();
      if (wert === undefined) delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG;
      else process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG = wert;
      try {
        for (const p of ["/api/vertretung/benennen", "/api/vertretung/bestaetigen", "/api/vertretung/widersprechen"])
          expect(await weg(p, {})).toMatchObject({ status: 404, fehler: "Unbekannter Weg." });
        expect(await anmelden({ zugangscode: v.code, zweifaktorAktion: "verlust-freigeben" })).toMatchObject(UNBEKANNT);
      } finally { process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG = "true"; }
    });
  }
  it("ohne den Verlustweg (CENTRIC_KONTOWIEDERHERSTELLUNG fehlt) ist auch die Vertretung aus", async () => {
    const v = await vertretungsCode();
    delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG;
    try {
      expect(await weg("/api/vertretung/benennen", {})).toMatchObject({ status: 404, fehler: "Unbekannter Weg." });
      expect(await anmelden({ zugangscode: v.code })).toMatchObject(UNBEKANNT);
    } finally { process.env.CENTRIC_KONTOWIEDERHERSTELLUNG = "1"; }
  });
  it("L4: Schalter mitten im Fall ausgeschaltet — Vertretungsfreigabe fällt weg, Frist 24 h", async () => {
    const z = await betrieb({ weitere: 1 });
    const v = await vertretungBereit(z.L[0]);
    uhr(jetzt + 73 * H);
    const m = await melden(z.T);
    expect(m).toMatchObject({ status: 200, vertretung: true });
    const eroeffnet = jetzt;
    expect(await freigeben(v, m.fall, "t")).toMatchObject({ status: 200, stand: "teilfreigegeben" });
    delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG;
    try {
      /* Die Vertretung ist aus (Code unbekannt); ihre Teilfreigabe zählt nicht mehr — die Leitung allein: teilfreigegeben. */
      expect(await freigeben(v, m.fall, "t")).toMatchObject(UNBEKANNT);
      const r = await freigeben(z.L[0], m.fall, "t");
      expect(r).toMatchObject({ status: 200, stand: "teilfreigegeben" });
      expect(r.freigabe).toBeUndefined();
      /* Nach 24 h ist der Fall abgelaufen (nicht erst nach 48 h): der Träger kann einen neuen eröffnen. */
      uhr(eroeffnet + 25 * H);
      const neu = await melden(z.T);
      expect(neu.status, neu.roh).toBe(200);
      expect(neu.fall).not.toBe(m.fall);
      expect(neu.vertretung).toBeUndefined();
    } finally { process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG = "true"; }
  });
  it("ein gewöhnlicher Fall mit Schalter aus: 24 h, kein Vermerk „vertretung“", async () => {
    const z = await betrieb({ weitere: 0 });
    delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG;
    try {
      const m = await melden(z.T);
      expect(m.status, m.roh).toBe(200);
      expect(m.vertretung).toBeUndefined();
      expect(Date.parse(m.gueltigBis)).toBe(jetzt + 24 * H);
    } finally { process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG = "true"; }
  });
});

describe("E7-W Zählung der Leitungen (leitungenAusserTraeger)", () => {
  it("zählt Leitungen außer dem Träger, ohne anonymisierte; fremder oder unklarer Betrieb: NaN", async () => {
    const { leitungenAusserTraeger } = await import("../server/lib/kontowiederherstellung-zugang.mjs");
    const b = { mandanten: [{ id: "m1", personen: [person("t1", "leitung"), person("l1", "leitung"),
      { ...person("l2", "leitung"), anonym: true }, person("p1", "planer")] }] };
    expect(leitungenAusserTraeger(b, { mandantId: "m1", betrieb: 0, person: "t1" })).toBe(1);
    expect(leitungenAusserTraeger(b, { mandantId: "m1", betrieb: 0, person: "p1" })).toBe(2);
    expect(leitungenAusserTraeger(b, { mandantId: "mX", betrieb: 0, person: "t1" })).toBeNaN();
    expect(leitungenAusserTraeger(null, { mandantId: "m1", betrieb: 0, person: "t1" })).toBeNaN();
  });
  it("L1: Codes mit wirksamer Rolle Leitung zählen nach der Regel der Freigabeberechtigung (rein)", async () => {
    const { leitungscodesAusserTraeger } = await import("../server/lib/kontowiederherstellung-zugang.mjs");
    const b = { mandanten: [{ id: "m1", personen: [person("t1", "leitung"), person("l1", "leitung"),
      person("p1", "planer")] }, { id: "m2", personen: [] }] };
    const t = { raum: "r", mandantId: "m1", betrieb: 0, person: "t1" };
    const c = (person, extra = {}) => ({ bestand: "r", rolle: "leitung", person, betrieb: 0, mandantId: "m1", ...extra });
    const ms = Date.UTC(2026, 10, 10);
    const konten = {
      a: c("t1"), b: c("l1"), b2: c("l1"), d: c("weg"), e: c("p1"), f: c("x1", { gesperrt: true }),
      g: c("x2", { laeuftAb: "2026-01-01T00:00:00.000Z" }), h: c("x3", { bestand: "anders" }), i: c("x4", { betrieb: 1, mandantId: "m2" }),
      j: c(null), k: c("x5", { rolle: "freigabe" }), l: c("x6", { rolle: "betreiber" }), m: c("x7", { rolle: "planer" }),
    };
    /* l1 (einmal, zwei Codes) und „weg" (Person entfernt, Coderolle Leitung); p1 ist im Bestand Planer. */
    expect(leitungscodesAusserTraeger(konten, b, t, ms)).toBe(2);
    expect(leitungscodesAusserTraeger({}, b, t, ms)).toBe(0);
    /* BUG-6c: reines Datum JJJJ-MM-TT gilt bis Tagesende (23:59:59.999Z), ungültiges Datum fail-closed abgelaufen. */
    const datumKonten = {
      heute: c("d1", { laeuftAb: "2026-11-10" }),
      kaputt: c("d2", { laeuftAb: "kein-datum" }),
    };
    expect(leitungscodesAusserTraeger(datumKonten, b, t, Date.UTC(2026, 10, 10, 12, 0, 0))).toBe(1);
    expect(leitungscodesAusserTraeger(datumKonten, b, t, Date.UTC(2026, 10, 10, 23, 59, 59, 999))).toBe(1);
    expect(leitungscodesAusserTraeger(datumKonten, b, t, Date.UTC(2026, 10, 11, 0, 0, 0))).toBe(0);
  });
});
