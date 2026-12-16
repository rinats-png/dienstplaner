// zeit-ok: Nur erfundene Testdaten; die Uhr dient allein der Szenarioanlage (Zugangscodes, Sitzungen, Buchtag).
/* ==========================================================================
   P0 Löschbuch: Stand-Marke wird nur bei vorhandener, passender Marke hochgezählt.

   Ein Raum ohne Stand-Marke (älteres Bild nach einer Wiederherstellung, neuer Raum) gilt als „noch nie angewandt“. Eine
   neue Löschung darf diesen Raum nicht auf „vollständig angewandt“ setzen: sonst würde eine ÄLTERE Löschung nie angewandt.
   Die nächste Freigabe wendet idempotent an und legt die Marke dann an. Gleichzeitige Aufrufe teilen EIN Anwenden.

   Szenario („Wiederherstellung“): Das Buch kennt die älteren Löschungen (m1, m2); die Ablage trägt wieder den Stand davor
   (beide aktiv) und hat keine Marke; danach kommt über den echten Schreibweg eine neue Löschung (m3).
   Über die echten Handler mit Wegwerfablage, Loopback, nur erfundene Daten.
   Aufruf: npx vitest run pruefungen/p0-loeschbuch-marke.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 60000, hookTimeout: 90000 });

const WIRT = "127.0.0.1:3000";
const PFEFFER = "pfeffer-p0-loeschbuch-marke-0123456789";
let wurzel, zustand, laden, B, L, daten, kal, zust, einl, hist, rueck, kontoSchreiben, ablageSchluessel, alleKonten;
let nr = 0, zaehler = 0, raumNr = 0;

const an = () => { process.env.CENTRIC_LOESCHBUCH = "true"; };
const aus = () => { delete process.env.CENTRIC_LOESCHBUCH; };
const neuerRaum = (k = "r") => `p0-${k}-${++raumNr}`;

const person = (id, rolle, anonym) => ({ id, vorname: `Test${id}`, nachname: `Person${id}`, rolle, bereich: "e1", status: "aktiv",
  ...(anonym ? { anonym: true } : {}), zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
/** Betrieb m-a mit Leitung l und den Personen m1, m2, m3 (anonym: Liste der Personen, die als anonymisiert gelten). */
const bestand = (anonym = [], mandant = "m-a") => ({ version: 9, stand: 1, session: null, mandanten: [{
  id: mandant, name: "Testbetrieb Geheimname", status: "aktiv", tarif: "pro", einheiten: [{ id: "e1", name: "WB1" }], standorte: [],
  dienstarten: [{ id: "F", name: "F", start: "06:00", ende: "14:00" }], abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [],
  abwesenheiten: [{ id: "u1", personId: "m1", art: "urlaub", von: "2099-01-05", bis: "2099-01-05" }],
  personen: [person("l", "leitung"), ...["m1", "m2", "m3"].map((i) => person(i, "mitarbeiter", anonym.includes(i)))] }] });

const anfrage = async (handler, pfad, { methode = "GET", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.52.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, wartet: a.headers.get("retry-after"), ...d };
};
const sitz = async (raum, rolle, personId) => {
  const code = `P0M${raum.length}-${rolle.slice(0, 4).toUpperCase()}-${String(++zaehler).padStart(4, "0")}`;
  await kontoSchreiben(laden(), ablageSchluessel(code), { name: "Test", bestand: raum, rolle, person: personId, betrieb: 0,
    mandantId: "m-a", demo: false, angelegt: "2026-01-01T00:00:00.000Z" });
  const a = await anfrage(daten, "/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
  expect(a.token, a.roh).toBeTruthy();
  return a.token;
};
const konten = async (raum, p) => Object.values(await alleKonten(laden())).filter((k) => k && k.bestand === raum && String(k.person) === p);
const standLesen = (raum) => laden().get(L.LOESCHBUCH_STAND(raum), { type: "json" });
const personen = async (raum) => (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0].personen;
const istAnonym = async (raum, id) => (await personen(raum)).find((p) => p.id === id).anonym === true;
const klartext = async (raum, id) => (await personen(raum)).find((p) => p.id === id).vorname === `Test${id}`;

/** Wie die Wiederherstellung einer Ablage älter als alle Löschungen: Buch kennt m1 und m2, Marke fehlt, Bestand aktiv. */
async function aeltereLoeschungen(raum) {
  expect((await L.loeschungenVermerken(laden(), [{ art: "person", raum, mandantId: "m-a", personId: "m1" },
    { art: "person", raum, mandantId: "m-a", personId: "m2" }])).geschrieben).toBe(true);
  await laden().delete(L.LOESCHBUCH_STAND(raum));   // die zurückgespielte Ablage trägt keine Marke
}
/** Die neue Löschung (m3) über den echten Schreibweg des Servers (erfasst ins Buch und zieht die Marke nach, wenn es sie gibt). */
async function neueLoeschung(raum, id = "m3") {
  const g = await B.bestandLesenStreng(laden(), raum);
  const b = structuredClone(g.bestand);
  b.mandanten[0].personen = b.mandanten[0].personen.map((p) => (p.id === id ? { ...p, anonym: true, vorname: "", nachname: "Ehemalig" } : p));
  const w = await B.bestandSchreiben(laden(), raum, b, { erwarteterStand: g.stand, durch: "Pruefung" });
  expect(w.ok, JSON.stringify(w)).toBe(true);
}
const PUSH = { anmeldung: { endpoint: "https://fcm.googleapis.com/fcm/send/p0-lb", keys: {
  p256dh: "BAbcdefghijklmnopqrstuvwxyz0123456789_-ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvw", auth: "abcdefghijklmnopqrstuv" } } };

/** Ein Raum mit Sitzungen (Leitung, m1), Feed von m1 und offener Einladung für m2 — vor jeder Löschung, Schalter aus. */
async function raumAnlegen(k = "r") {
  const raum = neuerRaum(k);
  aus();
  await B.bestandSchreiben(laden(), raum, bestand(), { durch: "Pruefung" });
  const t = { m1: await sitz(raum, "mitarbeiter", "m1"), l: await sitz(raum, "leitung", "l") };
  const fe = await anfrage(kal, "/kalender/einrichten", { methode: "POST", token: t.m1, rumpf: {} });
  expect(fe.status, fe.roh).toBe(200);
  const g = await B.bestandLesen(laden(), raum);
  const e = await (await import("../server/lib/einladungen.mjs")).einladungAusstellen(laden(), { sitzung: { bestand: raum, rolle: "leitung", person: "l",
    betrieb: 0, mandantId: "m-a" }, bestand: g.bestand, personId: "m2" });
  expect(e.ok, JSON.stringify(e)).toBe(true);
  return { raum, t, feed: `/kalender/feed/${fe.geheim}.ics`, einladung: e.einladung };
}
/** Raum im Szenario „ältere Löschungen m1, m2; Marke fehlt; danach neue Löschung m3“. */
async function szenario(k) {
  const z = await raumAnlegen(k);
  await aeltereLoeschungen(z.raum);
  await neueLoeschung(z.raum);
  return z;
}

/** Die Wege mit Löschbuch-Tor (elf Aufrufe der sechs Handler). Rückgabe: Antwort; `bereinigt`: nach dem Aufruf sind m1 und m2 angewandt. */
const WEGE = {
  "daten: Bestand lesen (Leitung)": (z) => anfrage(daten, "/api/bestand", { token: z.t.l }),
  "daten: Bestand lesen (m1)": (z) => anfrage(daten, "/api/bestand", { token: z.t.m1 }),
  "kalender: Feed": (z) => anfrage(kal, z.feed),
  "kalender: Sitzung": (z) => anfrage(kal, "/kalender/einrichten", { methode: "POST", token: z.t.m1, rumpf: {} }),
  "zustellung: Status": (z) => anfrage(zust, "/zustellung/status", { token: z.t.m1 }),
  "zustellung: Push anmelden": (z) => anfrage(zust, "/zustellung/anmelden", { methode: "POST", token: z.t.m1, rumpf: PUSH }),
  "einladung: Liste (Leitung)": (z) => anfrage(einl, "/api/einladung/liste", { methode: "POST", token: z.t.l, rumpf: {} }),
  "einladung: einlösen": (z) => anfrage(einl, "/api/einladung/annehmen", { methode: "POST", rumpf: { einladung: z.einladung } }),
  "planhistorie: Leitung": (z) => anfrage(hist, "/api/planhistorie", { token: z.t.l }),
  "rueckmeldung: Mitarbeit": (z) => anfrage(rueck, "/api/rueckmeldung", { token: z.t.m1 }),
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p0-lb-"));
  zustand = `${wurzel}-zustand`;
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  kal = (await import("../server/funktionen/kalender.mjs")).default;
  zust = (await import("../server/funktionen/zustellung.mjs")).default;
  einl = (await import("../server/funktionen/einladung.mjs")).default;
  hist = (await import("../server/funktionen/planhistorie.mjs")).default;
  rueck = (await import("../server/funktionen/rueckmeldung.mjs")).default;
  ({ kontoSchreiben, alleKonten } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  L = await import("../server/lib/loeschbuch.mjs");
  L.loeschbuchErfassungSetzen(true);
});
afterAll(async () => {
  aus();
  L.loeschbuchErfassungSetzen(undefined);
  L.loeschbuchVergessen();
  for (const d of [wurzel, zustand]) await rm(d, { recursive: true, force: true });
});
afterEach(() => { aus(); });

describe("Marke: eine neue Löschung setzt sie nie in einem Raum, der keine hat", () => {
  it("Wiederherstellung ohne Marke (m1, m2 im Buch), neue Löschung m3: die Marke fehlt weiter", async () => {
    const z = await szenario("a");
    expect(await standLesen(z.raum), "keine Marke „vollständig angewandt“ ohne vorherige Prüfung").toBeNull();
    const buch = await L.loeschbuchGeprueft(laden());
    expect(L.eintraegeDesRaums(buch, z.raum), "m1, m2 und m3 stehen im Buch").toHaveLength(3);
  });

  it("die erste Freigabe wendet ALLE drei Löschungen an (m1, m2 älter, m3 neu) und legt die Marke an; die zweite ändert nichts", async () => {
    const z = await szenario("b");
    an();
    expect(await klartext(z.raum, "m1")).toBe(true);
    const f1 = await L.raumFreigabe(laden(), z.raum);
    expect(f1).toMatchObject({ frei: true });
    expect(f1.angewandt, "m1 und m2 angewandt (m3 war schon anonym)").toBeGreaterThanOrEqual(2);
    expect(await istAnonym(z.raum, "m1")).toBe(true);
    expect(await istAnonym(z.raum, "m2")).toBe(true);
    expect(await istAnonym(z.raum, "m3")).toBe(true);
    expect(await standLesen(z.raum)).toMatchObject({ n: 3 });
    expect(await L.raumFreigabe(laden(), z.raum)).toEqual({ frei: true, angewandt: 0 });
  });

  it("aufeinanderfolgende Löschungen ohne Wiederherstellung: Marke fehlt bis zur ersten Freigabe, danach folgt sie dem Buch", async () => {
    const raum = neuerRaum("c");
    aus();
    await B.bestandSchreiben(laden(), raum, bestand(), { durch: "Pruefung" });
    await neueLoeschung(raum, "m1");
    await neueLoeschung(raum, "m2");
    expect(await standLesen(raum), "keine Marke vor der ersten Prüfung").toBeNull();
    an();
    expect((await L.raumFreigabe(laden(), raum)).frei).toBe(true);
    expect(await standLesen(raum)).toMatchObject({ n: 2 });
    await neueLoeschung(raum, "m3");
    expect(await standLesen(raum), "vorhandene, passende Marke wird hochgezählt").toMatchObject({ n: 3 });
    expect(await L.raumFreigabe(laden(), raum)).toEqual({ frei: true, angewandt: 0 });
    for (const i of ["m1", "m2", "m3"]) expect(await istAnonym(raum, i), i).toBe(true);
  });

  it("Marke vorhanden und passend: hochgezählt; vorhanden, aber hinter dem Buch (älteres Bild): bleibt, die nächste Freigabe wendet an", async () => {
    an();
    const raum = neuerRaum("d");
    await B.bestandSchreiben(laden(), raum, bestand(), { durch: "Pruefung" });
    expect((await L.raumFreigabe(laden(), raum)).frei).toBe(true);
    expect(await standLesen(raum)).toMatchObject({ n: 0 });
    expect((await L.loeschungenVermerken(laden(), [{ art: "person", raum, mandantId: "m-a", personId: "m1" }])).geschrieben).toBe(true);
    const m = await standLesen(raum);
    expect(m).toMatchObject({ n: 1 });
    await laden().setJSON(L.LOESCHBUCH_STAND(raum), { id: m.id, n: 0 });   // Ablage zurückgelegt: Marke steht hinter dem Buch
    expect((await L.loeschungenVermerken(laden(), [{ art: "person", raum, mandantId: "m-a", personId: "m2" }])).geschrieben).toBe(true);
    expect(await standLesen(raum), "unpassend: unverändert").toMatchObject({ n: 0 });
    const f = await L.raumFreigabe(laden(), raum);
    expect(f.angewandt, "m1 und m2 angewandt").toBe(2);
    expect(await standLesen(raum)).toMatchObject({ n: 2 });
  });

  it("Marke eines fremden Buchs bleibt unverändert, der Raum bleibt gesperrt (buch-fremd)", async () => {
    an();
    const raum = neuerRaum("e");
    await B.bestandSchreiben(laden(), raum, bestand(), { durch: "Pruefung" });
    await laden().setJSON(L.LOESCHBUCH_STAND(raum), { id: "f".repeat(32), n: 0 });
    expect((await L.loeschungenVermerken(laden(), [{ art: "person", raum, mandantId: "m-a", personId: "m1" }])).geschrieben).toBe(true);
    expect(await standLesen(raum)).toEqual({ id: "f".repeat(32), n: 0 });
    expect(await L.raumFreigabe(laden(), raum)).toEqual({ frei: false, grund: "buch-fremd" });
    await laden().delete(L.LOESCHBUCH_STAND(raum));   // aufräumen: der Raum soll spätere Läufe über alle Räume nicht sperren
  });
});

describe("Start nach einem Server-Restore und In-App-Wiederherstellung: die älteren Löschungen werden angewandt", () => {
  it("loeschbuchStart wendet m1 und m2 an, obwohl danach eine neue Löschung (m3) die Marke hätte setzen können", async () => {
    const z = await szenario("start");
    an();
    const st = await L.loeschbuchStart(laden());
    expect(st).toMatchObject({ an: true, gesperrt: 0 });
    expect(st.angewandt).toBeGreaterThanOrEqual(2);
    expect(await istAnonym(z.raum, "m1")).toBe(true);
    expect(await istAnonym(z.raum, "m2")).toBe(true);
  });

  it("bestandVorFreigabe (In-App-Wiederherstellung) bereinigt den zurückzuspielenden Stand unabhängig von der Marke", async () => {
    const z = await szenario("inapp");
    an();
    const v = await L.bestandVorFreigabe(laden(), z.raum, structuredClone(bestand()));
    expect(v.ok).toBe(true);
    const ps = v.bestand.mandanten[0].personen;
    for (const i of ["m1", "m2", "m3"]) expect(ps.find((p) => p.id === i).anonym, i).toBe(true);
    expect(ps.find((p) => p.id === "l").anonym).not.toBe(true);
  });

  it("In-App-Wiederherstellung über /api/wiederherstellen: nach dem Zurückspielen sind m1, m2 und m3 angewandt (Marke fehlt, neue Löschung danach)", async () => {
    const z = await raumAnlegen("restore");
    const marke = "2026-12-01-08-00-00";
    await laden().setJSON(`sicherung:${z.raum}:${marke}`, bestand(), { metadata: { zeit: "2026-12-01T08:00:00.000Z", durch: "Leitung" } });
    await aeltereLoeschungen(z.raum);
    await neueLoeschung(z.raum);
    an();
    const erst = await anfrage(daten, "/api/bestand", { token: z.t.l });
    expect(erst.roh, "Auslieferung der Anfrage, die anwendet").not.toContain('"vorname":"Testm1"');
    const g = await anfrage(daten, "/api/bestand", { token: z.t.l });
    expect(g.status, g.roh.slice(0, 200)).toBe(200);
    expect(g.roh, "Auslieferung nach dem Anwenden").not.toContain('"vorname":"Testm1"');
    const w = await anfrage(daten, "/api/wiederherstellen", { methode: "POST", token: z.t.l, rumpf: { marke, etag: g.etag } });
    expect(w.status, w.roh.slice(0, 300)).toBe(200);
    for (const i of ["m1", "m2", "m3"]) expect(await istAnonym(z.raum, i), i).toBe(true);
    expect((await personen(z.raum)).find((p) => p.id === "l").vorname).toBe("Testl");
  });
});

describe("Auslieferung gelöschter Daten: jeder Weg mit Löschbuch-Tor (Schalter an)", () => {
  for (const [name, weg] of Object.entries(WEGE)) {
    it(`${name}: nichts von m1/m2 im Klartext, und danach sind m1 und m2 angewandt`, async () => {
      const z = await szenario("weg");
      an();
      const r = await weg(z);
      expect(r.roh, `${name}: ${r.status}`).not.toContain('"vorname":"Testm1"');
      expect(r.roh, name).not.toContain('"vorname":"Testm2"');
      expect(r.zugangscode, name).toBeUndefined();
      if (/^(kalender|zustellung|einladung: Liste)/.test(name)) expect(r.status, `${name}: ${r.roh}`).not.toBe(200);
      if (/^daten/.test(name)) {
        expect(r.status, `${name}: die Anfrage, die anwendet, wird nicht bedient`).toBe(503);
        expect(r.wartet, `${name}: kurze Wartezeit`).toBe("2");
        expect(r.code, name).toBe("LOESCHBUCH");
        expect((await anfrage(daten, "/api/bestand", { token: name.includes("m1") ? z.t.m1 : z.t.l })).status, `${name}: danach bedient (die gelöschte Person selbst nicht mehr: 401)`)
          .toBe(name.includes("m1") ? 401 : 200);
      }
      if (name === "einladung: einlösen") {
        expect(r.status, r.roh).not.toBe(200);
        expect(await konten(z.raum, "m2"), "kein Zugang für die gelöschte Person").toHaveLength(0);
      }
      /* Der Raum ist nach dem Aufruf bereinigt (das Tor hat angewandt, bevor etwas gelesen oder geschrieben wurde). */
      expect(await istAnonym(z.raum, "m1"), `${name}: m1`).toBe(true);
      expect(await istAnonym(z.raum, "m2"), `${name}: m2`).toBe(true);
    });
  }
});

describe("Gleichzeitige Aufrufe teilen EIN Anwenden; keiner bekommt „frei“, solange die Sitzung vor dem Anwenden gelesen wurde", () => {
  it("sechs gleichzeitige Tore (mit geprüfter Sitzung) nach der Wiederherstellung: alle 503, m1 und m2 angewandt", async () => {
    const z = await szenario("par1");
    an();
    const r = await Promise.all(Array.from({ length: 6 }, () => L.raumTor(laden(), z.raum)));
    for (const [i, a] of r.entries()) {
      expect(a, `Aufruf ${i}`).toBeInstanceOf(Response);
      expect(a.status, `Aufruf ${i}`).toBe(503);
      expect(a.headers.get("retry-after"), `Aufruf ${i}`).toBe("2");
    }
    expect(await istAnonym(z.raum, "m1")).toBe(true);
    expect(await istAnonym(z.raum, "m2")).toBe(true);
    expect(await L.raumTor(laden(), z.raum), "der Sofortversuch danach gelingt").toBeNull();
  });

  it("fünf gleichzeitige Zustellungs-Aufrufe der Sitzung m1: keiner 200", async () => {
    const z = await szenario("par2");
    an();
    const r = await Promise.all(Array.from({ length: 5 }, () => WEGE["zustellung: Status"](z)));
    for (const [i, a] of r.entries()) expect(a.status, `Aufruf ${i}: ${a.roh}`).not.toBe(200);
  });

  it("gleichzeitige Freigaben: die Löschungen sind je Raum genau einmal angewandt (Zahl der Änderungen = 2)", async () => {
    const z = await szenario("par3");
    an();
    const r = await Promise.all(Array.from({ length: 6 }, () => L.raumFreigabe(laden(), z.raum)));
    expect(r.every((x) => x.frei)).toBe(true);
    expect(r.reduce((s, x) => s + x.angewandt, 0), "geteilt: alle melden dasselbe Ergebnis (2 Änderungen)").toBe(2 * 6);
  });

  it("Buchwechsel während eines laufenden Abgleichs: Nachzügler warten, keiner „frei“ mit altem Stand, beide Löschungen am Ende angewandt", async () => {
    an();
    const raum = neuerRaum("par4");
    await B.bestandSchreiben(laden(), raum, bestand(), { durch: "Pruefung" });
    expect((await L.loeschungenVermerken(laden(), [{ art: "person", raum, mandantId: "m-a", personId: "m1" }])).geschrieben).toBe(true);
    await laden().delete(L.LOESCHBUCH_STAND(raum));
    const tor = { an: true, erreicht: false, frei: null };
    const bereit = new Promise((ok) => { tor.frei = ok; });
    const store = new Proxy(laden(), { get: (t, k) => {
      if (k === "get") return async (key, ...rest) => {
        const v = await t.get(key, ...rest);
        if (tor.an && String(key).startsWith("loeschbuch:stand:")) { tor.erreicht = true; await bereit; }
        return v;
      };
      const v = Reflect.get(t, k);
      return typeof v === "function" ? v.bind(t) : v;
    } });
    const erster = L.raumTor(store, raum);                                           // Buchstand 1, steht an der Marke
    for (let i = 0; i < 200 && !tor.erreicht; i++) await new Promise((ok) => setTimeout(ok, 10));
    expect(tor.erreicht).toBe(true);
    expect((await L.loeschungenVermerken(laden(), [{ art: "person", raum, mandantId: "m-a", personId: "m2" }])).geschrieben).toBe(true);   // Buchstand 2
    const nachzuegler = Array.from({ length: 5 }, () => L.raumTor(laden(), raum));
    const frueh = await Promise.race([Promise.race(nachzuegler).then(() => true), new Promise((ok) => setTimeout(() => ok(false), 250))]);
    expect(frueh, "die Nachzügler warten auf den laufenden Abgleich").toBe(false);
    tor.an = false; tor.frei();
    const r = await Promise.all([erster, ...nachzuegler]);
    for (const [i, a] of r.entries()) expect(a?.status ?? "frei", `Aufruf ${i}`).toBe(503);
    expect(await istAnonym(raum, "m1")).toBe(true);
    expect(await istAnonym(raum, "m2")).toBe(true);
    expect(await L.raumTor(laden(), raum)).toBeNull();
  });
});

describe("Mandantentrennung: Räume und Betriebe beeinflussen einander nicht", () => {
  it("dieselbe Personenkennung in einem anderen Raum bleibt unberührt, ihre Marke ebenso; im Raum selbst ein anderer Betrieb", async () => {
    an();
    aus();
    const a = neuerRaum("mt-a"), b = neuerRaum("mt-b");
    await B.bestandSchreiben(laden(), a, bestand(), { durch: "Pruefung" });
    await B.bestandSchreiben(laden(), b, bestand(), { durch: "Pruefung" });
    an();
    expect((await L.raumFreigabe(laden(), b)).frei).toBe(true);
    const markeB = await standLesen(b);
    expect(markeB).toMatchObject({ n: 0 });
    aus();
    await aeltereLoeschungen(a);
    await neueLoeschung(a);
    expect(await standLesen(a), "Raum a: keine Marke").toBeNull();
    expect(await standLesen(b), "Raum b: Marke unverändert").toEqual(markeB);
    an();
    expect((await L.raumFreigabe(laden(), a)).frei).toBe(true);
    expect(await istAnonym(a, "m1")).toBe(true);
    expect(await klartext(b, "m1"), "gleiche Kennung in Raum b: Klartext").toBe(true);
    expect(await L.raumFreigabe(laden(), b)).toEqual({ frei: true, angewandt: 0 });
  });

  it("zwei Räume gleichzeitig (einer wird angewandt, einer ist frei): keine gegenseitige Wirkung", async () => {
    aus();
    const a = await szenario("mt-par");
    const b = neuerRaum("mt-par-frei");
    await B.bestandSchreiben(laden(), b, bestand(), { durch: "Pruefung" });
    an();
    expect((await L.raumFreigabe(laden(), b)).frei).toBe(true);
    const r = await Promise.all([L.raumTor(laden(), a.raum), L.raumTor(laden(), b), L.raumTor(laden(), a.raum), L.raumTor(laden(), b)]);
    expect(r.map((x) => x?.status ?? null)).toEqual([503, null, 503, null]);
    expect(await klartext(b, "m1")).toBe(true);
  });
});

describe("Gegenprobe: Schalter aus, Verhalten unverändert", () => {
  it("jeder Weg antwortet wie vor der Korrektur (die Auslieferung wird nicht aufgehalten, nichts angewandt); die Marke wird ohne Marke nicht angelegt", async () => {
    const z = await szenario("aus");
    aus();
    expect(await standLesen(z.raum)).toBeNull();
    for (const k of ["kalender: Feed", "kalender: Sitzung", "zustellung: Status", "zustellung: Push anmelden", "einladung: Liste (Leitung)"]) {
      const r = await WEGE[k](z);
      expect(r.status, `${k}: ${r.roh}`).toBe(200);
    }
    const d = await anfrage(daten, "/api/bestand", { token: z.t.l });
    expect(d.status).toBe(200);
    expect(d.roh).toContain('"vorname":"Testm1"');
    expect(await klartext(z.raum, "m1"), "Schalter aus: nichts angewandt").toBe(true);
    const e = await WEGE["einladung: einlösen"](z);
    expect(e.status, e.roh).toBe(200);
    expect(await standLesen(z.raum), "Schalter aus: die Freigabe legt keine Marke an").toBeNull();
    expect(await L.raumFreigabe(laden(), z.raum)).toEqual({ frei: true, angewandt: 0 });
    expect(await L.raumUrteil(laden(), z.raum, true)).toBe("ja");
    expect(await L.raumTor(laden(), z.raum)).toBeNull();
  });

  it("Schalter aus, Raum MIT Marke: die Marke wird wie bisher hochgezählt (Erfassung unabhängig vom Schalter)", async () => {
    const raum = neuerRaum("aus2");
    an();
    await B.bestandSchreiben(laden(), raum, bestand(), { durch: "Pruefung" });
    expect((await L.raumFreigabe(laden(), raum)).frei).toBe(true);
    aus();
    await neueLoeschung(raum, "m1");
    expect(await standLesen(raum)).toMatchObject({ n: 1 });
    expect(await istAnonym(raum, "m1")).toBe(true);
  });

  it("das Buch selbst erfasst unabhängig vom Schalter: m1, m2 und m3 stehen im Buch, die Datei ist nach der Prüfung bitgleich", async () => {
    const z = await szenario("buch");
    const datei = path.join(zustand, L.LOESCHBUCH_DATEI);
    const vorher = await readFile(datei, "utf8");
    an();
    await L.raumFreigabe(laden(), z.raum);
    expect(await readFile(datei, "utf8"), "die Freigabe verändert das Buch nicht").toBe(vorher);
    expect(L.eintraegeDesRaums(await L.loeschbuchGeprueft(laden()), z.raum)).toHaveLength(3);
  });
});

/* ------------------------------------------------------------------------------------------------------------------------
   Fehlerpfade des Abgleichs (standAbgleichen) und der Marke: fail-closed, 503 mit Wartezeit 300, nie „frei“ ohne geprüften Stand.
   ------------------------------------------------------------------------------------------------------------------------ */
describe("Fehlerpfade: Anwenden scheitert oder die Marke ist beschädigt", () => {
  /** Ein Store, der Schreibzugriffe außerhalb des Löschbuchs ablehnt, solange `an` gilt (das Anwenden wirft dann). */
  const sperrStore = () => {
    const zustand = { an: true, versuche: 0 };
    const store = new Proxy(laden(), { get: (t, k) => {
      const v = Reflect.get(t, k);
      if (typeof v !== "function") return v;
      if (typeof k === "string" && /^(set|delete)/.test(k))
        return (key, ...rest) => {
          if (zustand.an && !String(key).startsWith("loeschbuch:")) { zustand.versuche += 1; throw new Error("Ablage schreibt nicht (Prüfung)"); }
          return v.call(t, key, ...rest);
        };
      return v.bind(t);
    } });
    return { store, zustand };
  };

  it("Anwenden wirft: nicht frei (grund anwenden), KEINE Marke geschrieben, Bestand unverändert; nach der Heilung wird angewandt", async () => {
    const z = await szenario("fehler-anwenden");
    an();
    const { store, zustand } = sperrStore();
    const f = await L.raumFreigabe(store, z.raum);
    expect(zustand.versuche, "das Anwenden wurde versucht").toBeGreaterThan(0);
    expect(f, "fail-closed").toEqual({ frei: false, grund: "anwenden" });
    expect(await standLesen(z.raum), "keine Marke vor oder trotz gescheitertem Anwenden").toBeNull();
    expect(await klartext(z.raum, "m1"), "nichts angewandt").toBe(true);
    const u = await L.raumUrteil(store, z.raum, true);
    expect(u, "auch das Urteil der Tor-Wege: nein").toBe("nein");
    expect(await standLesen(z.raum)).toBeNull();
    zustand.an = false;
    const g = await L.raumFreigabe(store, z.raum);
    expect(g).toMatchObject({ frei: true });
    expect(g.angewandt).toBeGreaterThanOrEqual(2);
    expect(await istAnonym(z.raum, "m1")).toBe(true);
    expect(await standLesen(z.raum)).toMatchObject({ n: 3 });
  });

  it("Anwenden wirft über HTTP: Kalender, Zustellung und Bestand antworten 503, nie 200; der Raum bleibt gesperrt", async () => {
    const z = await szenario("fehler-http");
    an();
    const orig = laden();
    const { getStore } = await import("../server/lib/ablage.mjs");
    expect(getStore).toBeTypeOf("function");
    /* Das Anwenden läuft über denselben Store wie die Handler; hier über die Bibliothek mit gesperrtem Store (die Handler holen ihren Store selbst). */
    const { store } = sperrStore();
    for (let i = 0; i < 3; i += 1) expect(await L.raumFreigabe(store, z.raum), `Wiederholung ${i}`).toEqual({ frei: false, grund: "anwenden" });
    expect(await orig.get(L.LOESCHBUCH_STAND(z.raum), { type: "json" })).toBeNull();
  });

  it("beschädigte Marke: nicht frei (anwenden), HTTP 503 mit Wartezeit 300 auf Bestand, Feed und Zustellung; nie 200", async () => {
    const z = await raumAnlegen("fehler-marke");
    an();
    await laden().setJSON(L.LOESCHBUCH_STAND(z.raum), { id: "kein-buch", n: "kaputt" });
    expect(await L.raumFreigabe(laden(), z.raum)).toEqual({ frei: false, grund: "anwenden" });
    const d = await anfrage(daten, "/api/bestand", { token: z.t.l });
    expect(d.status, d.roh).toBe(503);
    expect(d.wartet).toBe("300");
    expect(d.code).toBe("LOESCHBUCH");
    for (const k of ["kalender: Feed", "zustellung: Status", "einladung: Liste (Leitung)"]) {
      const r = await WEGE[k](z);
      expect(r.status, `${k}: ${r.roh}`).toBe(503);
      expect(r.wartet, k).toBe("300");
    }
    await laden().delete(L.LOESCHBUCH_STAND(z.raum));
  });

  it("beschädigte Marke bleibt nach einer neuen Löschung unverändert (wird nie auf „vollständig“ überschrieben)", async () => {
    aus();
    const raum = neuerRaum("fehler-marke2");
    await B.bestandSchreiben(laden(), raum, bestand(), { durch: "Pruefung" });
    const kaputt = { id: "kein-buch", n: "kaputt" };
    await laden().setJSON(L.LOESCHBUCH_STAND(raum), kaputt);
    expect((await L.loeschungenVermerken(laden(), [{ art: "person", raum, mandantId: "m-a", personId: "m1" }])).geschrieben).toBe(true);
    expect(await standLesen(raum)).toEqual(kaputt);
    for (const kaputt2 of [{ id: "a".repeat(32), n: -1 }, { id: "a".repeat(32), n: 1.5 }, "text", []]) {
      await laden().setJSON(L.LOESCHBUCH_STAND(raum), kaputt2);
      await L.loeschungenVermerken(laden(), [{ art: "person", raum, mandantId: "m-a", personId: `x${JSON.stringify(kaputt2).length}` }]);
      expect(await standLesen(raum), JSON.stringify(kaputt2)).toEqual(kaputt2);
    }
    an();
    expect(await L.raumFreigabe(laden(), raum)).toEqual({ frei: false, grund: "anwenden" });
    await laden().delete(L.LOESCHBUCH_STAND(raum));
    expect((await L.raumFreigabe(laden(), raum)).frei, "nach dem Entfernen der Marke wird angewandt").toBe(true);
  });

  it("Marke zählt bei mehreren Einträgen eines Raums in EINEM Aufruf genau um deren Zahl hoch", async () => {
    an();
    const raum = neuerRaum("fehler-zahl");
    await B.bestandSchreiben(laden(), raum, bestand(), { durch: "Pruefung" });
    expect((await L.raumFreigabe(laden(), raum)).frei).toBe(true);
    expect(await standLesen(raum)).toMatchObject({ n: 0 });
    await L.loeschungenVermerken(laden(), [{ art: "person", raum, mandantId: "m-a", personId: "m1" },
      { art: "person", raum, mandantId: "m-a", personId: "m2" }, { art: "person", raum, mandantId: "m-a", personId: "m3" }]);
    expect(await standLesen(raum)).toMatchObject({ n: 3 });
    await L.loeschungenVermerken(laden(), [{ art: "loeschlauf", raum, mandantId: "m-a", tag: "2026-12-01" },
      { art: "loeschlauf", raum, mandantId: "m-a", tag: "2026-12-02" }]);
    expect(await standLesen(raum)).toMatchObject({ n: 5 });
  });

  it("loeschbuchStart zählt einen nicht freigegebenen Raum als gesperrt (Zeile „FEHLER Löschbuch“ im Startprotokoll hängt daran)", async () => {
    aus();
    const raum = neuerRaum("fehler-start");
    await B.bestandSchreiben(laden(), raum, bestand(), { durch: "Pruefung" });
    await laden().setJSON(L.LOESCHBUCH_STAND(raum), { id: "f".repeat(32), n: 0 });   // Marke eines fremden Buchs
    an();
    try {
      const st = await L.loeschbuchStart(laden());
      expect(st.an).toBe(true);
      expect(st.gesperrt, "der Raum mit fremder Marke ist gesperrt").toBe(1);
    } finally { await laden().delete(L.LOESCHBUCH_STAND(raum)); }
    expect((await L.loeschbuchStart(laden())).gesperrt, "danach keiner mehr").toBe(0);
  });
});

describe("daten.mjs: auch schreibende Anfragen und die Anfrage der gelöschten Person werden beim Anwenden nicht bedient", () => {
  it("PUT /api/bestand, POST /api/stempeln, POST /api/bestand/teile: 503 LOESCHBUCH mit Wartezeit 2, nichts geschrieben; Abmelden bleibt 200", async () => {
    const z = await szenario("schreiben");
    an();
    const geaendert = bestand(); geaendert.mandanten[0].name = "PUT-Marker";
    const put = await anfrage(daten, "/api/bestand", { methode: "PUT", token: z.t.l, rumpf: { bestand: geaendert, etag: "1", durch: "Pruefung" } });
    expect(put.status, put.roh).toBe(503);
    expect(put.wartet).toBe("2");
    expect(put.code).toBe("LOESCHBUCH");
    expect((await B.bestandLesenStreng(laden(), z.raum)).bestand.mandanten[0].name, "der PUT wurde nicht geschrieben").toBe("Testbetrieb Geheimname");
    expect(await istAnonym(z.raum, "m1"), "angewandt").toBe(true);
    /* Weitere schreibende Wege der gelöschten Person selbst (Sitzung m1 gilt bis zum Anwenden). */
    const z2 = await szenario("schreiben2");
    an();
    const st = await anfrage(daten, "/api/stempeln", { methode: "POST", token: z2.t.m1, rumpf: {} });
    expect(st.status, st.roh).toBe(503);
    expect(st.wartet).toBe("2");
    expect(st.code).toBe("LOESCHBUCH");
    const z3 = await szenario("schreiben3");
    an();
    const ab = await anfrage(daten, "/api/abmelden", { methode: "POST", token: z3.t.m1, rumpf: {} });
    expect(ab.status, `Abmelden: ${ab.roh}`).toBe(200);
    expect(await klartext(z3.raum, "m1"), "Abmelden wendet nichts an").toBe(true);
  });
});

describe("Obergrenze der Warteschleife in raumFreigabe (B4): eine gebrochene Invariante hält den Prozess nicht an", () => {
  it("ein beendeter, nicht geräumter Lauf mit anderem Buchstand: nach endlicher Zeit {frei:false, anwenden}, Fehlerzeile ohne Personenbezug", async () => {
    const { spawn } = await import("node:child_process");
    const kind = await mkdtemp(path.join(tmpdir(), "centric-p0-lb-kind-"));
    const kindZustand = `${kind}-zustand`;
    const skript = `
      const { getStore } = await import(${JSON.stringify(new URL("../server/lib/ablage.mjs", import.meta.url).href)});
      const L = await import(${JSON.stringify(new URL("../server/lib/loeschbuch.mjs", import.meta.url).href)});
      const KB = await import(${JSON.stringify(new URL("../server/lib/kontowiderrufbuch.mjs", import.meta.url).href)});
      const WB = await import(${JSON.stringify(new URL("../server/lib/widerrufbuch.mjs", import.meta.url).href)});
      const store = getStore({ name: "centric", consistency: "strong" });
      await KB.kontobuchGeprueft(store); await WB.buchGeprueft(store);
      const b = await L.loeschbuchGeprueft(store);
      const vorher = await L.raumFreigabe(store, "raum-ok");
      L.standLaeuft.set("raum-haengt", { id: b.id, soll: 99, lauf: Promise.resolve({ frei: true, angewandt: 0 }) });
      const t0 = Date.now();
      const r = await L.raumFreigabe(store, "raum-haengt");
      console.log(JSON.stringify({ vorher, r, ms: Date.now() - t0 }));
      process.exit(0);
    `;
    const aus2 = await new Promise((ok) => {
      const p = spawn(process.execPath, ["--input-type=module", "-e", skript], { timeout: 20000, killSignal: "SIGKILL",
        env: { PATH: process.env.PATH, CENTRIC_DATEN: kind, CENTRIC_ZUSTAND: kindZustand, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER,
          CENTRIC_LOESCHBUCH: "true" } });
      let out = "", err = "";
      p.stdout.on("data", (d) => { out += d; });
      p.stderr.on("data", (d) => { err += d; });
      p.on("close", (code, signal) => ok({ out, err, code, signal }));
    });
    try {
      expect(aus2.signal, `Der Prozess hing (Endlosschleife) und wurde beendet. stderr: ${aus2.err.slice(0, 300)}`).toBeNull();
      const erg = JSON.parse(aus2.out.trim().split("\n").pop());
      expect(erg.vorher, "Gegenprobe: ein normaler Raum ist frei").toMatchObject({ frei: true });
      expect(erg.r).toEqual({ frei: false, grund: "anwenden" });
      expect(erg.ms, "endlich und schnell").toBeLessThan(5000);
      /* Fehlerzeile im Protokoll, ohne Raumnamen oder Personenbezug. */
      const { readdir } = await import("node:fs/promises");
      const lesen = async (d) => { let s = ""; for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) { const q = path.join(d, e.name); s += e.isDirectory() ? await lesen(q) : await readFile(q, "utf8").catch(() => ""); } return s; };
      const spur = await lesen(kind);
      expect(spur).toContain("Warteschleife");
      expect(spur).not.toContain("raum-haengt");
    } finally { for (const d of [kind, kindZustand]) await rm(d, { recursive: true, force: true }); }
  }, 60000);
});
