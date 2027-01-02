/* ==========================================================================
   AU-3 / V-6 (Stabilisierung 15.12.2026): Löschbuch auch in Kalender-Feed, Kalender-Sitzungswegen, Zustellung und Einladung

   Mit CENTRIC_LOESCHBUCH=true gibt daten.mjs einen Raum erst nach `raumFreigabe` aus. Die Wege Einladung einlösen,
   Kalender (Feed und Sitzung), Zustellung und Einladung (Sitzung) prüften das nicht: Eine vor der Löschung ausgestellte
   Einladung ließ sich in einem gelöschten, zurückgespielten Raum einlösen (neuer Code, Betriebsname, Feed mit eigenen
   Terminen); eine zurückgespielte, im Buch anonymisierte Person wurde bis zum ersten Aufruf über daten.mjs weiter bedient.
   Jetzt: dieselbe Freigabe vor dem Lesen und Schreiben, 503 wie dort; Schalter aus: unverändert.

   Zustände (ein lebender Raum, damit Codes, Sitzungen, Feeds und Einladungen gültig bleiben und nur das Buch zählt):
     RB  Buch trägt „raum“  → nicht freigegeben („raum-geloescht“)
     RC  Buch trägt „person“ für eine noch aktive Person (älteres Bild) → die Freigabe wendet an
   Über die echten Handler mit Wegwerfablage — nur erfundene Testdaten.
   Aufruf: npx vitest run pruefungen/au3-loeschbuch-wege.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 30000, hookTimeout: 60000 });

const WIRT = "127.0.0.1:3000";
const PFEFFER = "pfeffer-au3-loeschbuch-wege-0123456789";
let wurzel, zustand, laden, kal, zust, einl, B, E, L, alleKonten, sitzungAnlegen;
let nr = 0;
let zaehler = 0;
let daten, kontoSchreiben, ablageSchluessel;

const anfrage = async (handler, pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.34.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, wartet: a.headers.get("retry-after"), ...d };
};
const person = (id, rolle) => ({ id, vorname: `Test${id}`, nachname: `Person${id}`, rolle, bereich: "e1", status: "aktiv",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const bestand = () => ({ version: 9, stand: 1, session: null, mandanten: [{
  id: "m-a", name: "Testbetrieb Geheimname", status: "aktiv", tarif: "pro", einheiten: [{ id: "e1", name: "WB1" }], standorte: [],
  dienstarten: [{ id: "F", name: "F", start: "06:00", ende: "14:00" }], abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [],
  abwesenheiten: [{ id: "u1", personId: "m1", art: "urlaub", von: "2099-01-05", bis: "2099-01-05" }],
  personen: [person("l", "leitung"), person("m1", "mitarbeiter"), person("m2", "mitarbeiter"), person("m3", "mitarbeiter")] }] });
/* Sitzung über die echte Codeanmeldung (nur sie trägt die Herkunft, die der Kalender verlangt). */
const sitz = async (raum, rolle, personId) => {
  const code = `AU3${raum.length}-${rolle.slice(0, 4).toUpperCase()}-${String(++zaehler).padStart(4, "0")}`;
  await kontoSchreiben(laden(), ablageSchluessel(code), { name: "Test", bestand: raum, rolle, person: personId, betrieb: 0,
    mandantId: "m-a", demo: false, angelegt: "2026-01-01T00:00:00.000Z" });
  const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
  expect(a.token, a.roh).toBeTruthy();
  return a.token;
};
const konten = async (raum, p) => Object.values(await alleKonten(laden())).filter((k) => k && k.bestand === raum && String(k.person) === p);

/** Ein Raum mit Leitung, einer Person mit Sitzung und Feed, einer offenen Einladung. */
async function raumAnlegen(raum, einzuladen) {
  await B.bestandSchreiben(laden(), raum, bestand(), { durch: "Pruefung" });
  const t = { m1: await sitz(raum, "mitarbeiter", "m1"), l: await sitz(raum, "leitung", "l") };
  const fe = await anfrage(kal, "/kalender/einrichten", { token: t.m1, rumpf: {} });
  expect(fe.status, fe.roh).toBe(200);
  const g = await B.bestandLesen(laden(), raum);
  const e = await E.einladungAusstellen(laden(), { sitzung: { bestand: raum, rolle: "leitung", person: "l", betrieb: 0, mandantId: "m-a" },
    bestand: g.bestand, personId: einzuladen });
  expect(e.ok, JSON.stringify(e)).toBe(true);
  return { raum, t, feed: `/kalender/feed/${fe.geheim}.ics`, einladung: e.einladung, einzuladen };
}
const an = () => { process.env.CENTRIC_LOESCHBUCH = "true"; };
const aus = () => { delete process.env.CENTRIC_LOESCHBUCH; };

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-au3-lb-"));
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
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  kal = (await import("../server/funktionen/kalender.mjs")).default;
  zust = (await import("../server/funktionen/zustellung.mjs")).default;
  einl = (await import("../server/funktionen/einladung.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  E = await import("../server/lib/einladungen.mjs");
  L = await import("../server/lib/loeschbuch.mjs");
  ({ alleKonten } = await import("../server/lib/konten.mjs"));
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  L.loeschbuchErfassungSetzen(true);
});
afterAll(async () => {
  aus();
  L.loeschbuchErfassungSetzen(undefined);
  L.loeschbuchVergessen();
  for (const d of [wurzel, zustand]) await rm(d, { recursive: true, force: true });
});

const PUSH = { anmeldung: { endpoint: "https://fcm.googleapis.com/fcm/send/au3-lb", keys: {
  p256dh: "BAbcdefghijklmnopqrstuvwxyz0123456789_-ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvw", auth: "abcdefghijklmnopqrstuv" } } };
const wege = (z) => ({
  feed: () => anfrage(kal, z.feed, { methode: "GET" }),
  kalenderSitzung: () => anfrage(kal, "/kalender/einrichten", { token: z.t.m1, rumpf: {} }),
  zustellStatus: () => anfrage(zust, "/zustellung/status", { methode: "GET", token: z.t.m1 }),
  pushAnmelden: () => anfrage(zust, "/zustellung/anmelden", { token: z.t.m1, rumpf: PUSH }),
  einladungListe: () => anfrage(einl, "/api/einladung/liste", { token: z.t.l, rumpf: {} }),
  einladungAnnehmen: () => anfrage(einl, "/api/einladung/annehmen", { rumpf: { einladung: z.einladung } }),
});

describe("Raum nicht freigegeben (Buch trägt „raum“): alle fünf Wege 503, nichts geschrieben, Einladung gilt weiter", () => {
  let z;
  beforeAll(async () => {
    z = await raumAnlegen("au3-lb-raum", "m2");
    aus();
    expect((await wege(z).feed()).status, "vorher: Feed liefert").toBe(200);
    expect((await L.loeschungenVermerken(laden(), [{ art: "raum", raum: z.raum }])).geschrieben).toBe(true);
  });
  it("Schalter an: Feed, Kalender, Zustellung, Einladung (Sitzung) und Einlösen antworten 503", async () => {
    an();
    try {
      const w = wege(z);
      for (const k of ["feed", "kalenderSitzung", "zustellStatus", "pushAnmelden", "einladungListe", "einladungAnnehmen"]) {
        const r = await w[k]();
        expect(r.status, `${k}: ${r.roh}`).toBe(503);
        expect(r.roh, `${k}: kein Betriebsname`).not.toContain("Geheimname");
        if (k !== "feed") expect(r.code, `${k}: gleiche 503-Form`).toBe("LOESCHBUCH");
        expect(r.zugangscode, k).toBeUndefined();
      }
      expect(await konten(z.raum, "m2"), "kein Zugang angelegt").toHaveLength(0);
    } finally { aus(); }
  });
  it("Schalter aus: unverändert (Feed 200, Kalender 200, Zustellung 200, Einlösen 200)", async () => {
    aus();
    const w = wege(z);
    for (const k of ["feed", "kalenderSitzung", "zustellStatus", "pushAnmelden", "einladungListe"]) {
      const r = await w[k]();
      expect(r.status, `${k}: ${r.roh}`).toBe(200);
    }
    const e = await w.einladungAnnehmen();
    expect(e.status, e.roh).toBe(200);
    expect(await konten(z.raum, "m2")).toHaveLength(1);
  });
});

describe("Buch trägt „person“ für eine noch aktive Person (älteres Bild ohne Neustart): die Freigabe wendet an, bevor etwas bedient wird", () => {
  it("Feed der Person und neuer Kalender-Feed: nicht 200; Push-Anmeldung nicht gespeichert; Einlösen für die Person 409", async () => {
    const z = await raumAnlegen("au3-lb-person", "m3");
    aus();
    expect((await wege(z).feed()).status, "vorher: Feed liefert").toBe(200);
    expect((await L.loeschungenVermerken(laden(), [{ art: "person", raum: z.raum, mandantId: "m-a", personId: "m1" },
      { art: "person", raum: z.raum, mandantId: "m-a", personId: "m3" }])).geschrieben).toBe(true);
    /* „Älteres Bild“: Die Ablage kennt den Eintrag noch nicht angewandt (der Stand je Raum fehlt), das Buch trägt ihn. */
    await laden().delete(L.LOESCHBUCH_STAND(z.raum));
    an();
    try {
      const w = wege(z);
      const f = await w.feed();
      expect(f.status, `Feed: ${f.roh}`).not.toBe(200);
      const k = await w.kalenderSitzung();
      expect(k.status, `Kalender: ${k.roh}`).not.toBe(200);
      const p = await w.pushAnmelden();
      expect(p.status, `Push: ${p.roh}`).not.toBe(200);
      const e = await w.einladungAnnehmen();
      expect(e.status, `Einlösen: ${e.roh}`).toBe(409);
      expect(await konten(z.raum, "m3"), "kein Zugang für die anonymisierte Person").toHaveLength(0);
    } finally { aus(); }
  });
});

describe("A2 (Review au3): Sonderfälle des Tors", () => {
  it("veraltete Sitzung: werden beim ersten Aufruf Löschungen angewandt, antwortet auch eine unbeteiligte Sitzung 503 (kurze Wartezeit), der Sofortversuch gelingt", async () => {
    const z = await raumAnlegen("au3-lb-stale", "m2");
    aus();
    expect((await L.loeschungenVermerken(laden(), [{ art: "person", raum: z.raum, mandantId: "m-a", personId: "m3" }])).geschrieben).toBe(true);
    await laden().delete(L.LOESCHBUCH_STAND(z.raum));          // älteres Bild: der Eintrag ist noch nicht angewandt
    an();
    try {
      const erst = await wege(z).zustellStatus();               // Sitzung m1: unbeteiligt, aber die Freigabe wendet gerade an
      expect(erst.status, erst.roh).toBe(503);
      expect(erst.code).toBe("LOESCHBUCH");
      expect(erst.wartet, "nach dem Anwenden: kurze Wartezeit").toBe("2");
      const zweit = await wege(z).zustellStatus();
      expect(zweit.status, zweit.roh).toBe(200);
    } finally { aus(); }
  });
  it("nicht freigegeben: lange Wartezeit (300 s)", async () => {
    const z = await raumAnlegen("au3-lb-lang", "m2");
    aus();
    await L.loeschungenVermerken(laden(), [{ art: "raum", raum: z.raum }]);
    an();
    try { expect((await wege(z).zustellStatus()).wartet).toBe("300"); } finally { aus(); }
  });
  it("abmelden des eigenen Geräts bleibt im gesperrten Raum möglich (Zustellung), alles andere dort 503", async () => {
    const z = await raumAnlegen("au3-lb-abmelden", "m2");
    aus();
    await L.loeschungenVermerken(laden(), [{ art: "raum", raum: z.raum }]);
    an();
    try {
      const a = await anfrage(zust, "/zustellung/abmelden", { token: z.t.m1, rumpf: {} });
      expect(a.status, a.roh).toBe(200);
      expect((await wege(z).zustellStatus()).status).toBe(503);
    } finally { aus(); }
  });
  it("Betreiber-Sitzung: vom Tor ausgenommen (keine Raumdaten, nur der öffentliche Schlüssel der Zustellung)", async () => {
    const z = await raumAnlegen("au3-lb-betreiber", "m2");
    aus();
    await L.loeschungenVermerken(laden(), [{ art: "raum", raum: z.raum }]);
    const tok = (await sitzungAnlegen({ bestand: z.raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null, einheit: null }, 2 * 3600 * 1000)).token;
    an();
    try {
      const r = await anfrage(zust, "/zustellung/schluessel", { methode: "GET", token: tok });
      expect(r.code, r.roh).not.toBe("LOESCHBUCH");
      expect(r.status, r.roh).not.toBe(503);
      for (const [m, pfad, h] of [[kal, "/kalender/einrichten", {}], [einl, "/api/einladung/liste", {}]]) {
        const b = await anfrage(m, pfad, { token: tok, rumpf: h });
        expect(b.code, `${pfad}: ${b.roh}`).not.toBe("LOESCHBUCH");
      }
      expect((await wege(z).zustellStatus()).code, "Gegenprobe: die Person im selben Raum wird abgewiesen").toBe("LOESCHBUCH");
    } finally { aus(); }
  });
  it("kein Raum, keine Freigabe: ohne Raumkennung und Schalter an nein, Schalter aus ja", async () => {
    an();
    try {
      for (const raum of [undefined, null, "", 7]) expect(await L.raumUrteil(laden(), raum), String(raum)).toBe("nein");
      expect(await L.raumBedienbar(laden(), undefined)).toBe(false);
    } finally { aus(); }
    expect(await L.raumUrteil(laden(), undefined)).toBe("ja");
  });
  it("Feed-Eintrag ohne Raumkennung (beschädigt): Schalter an 503, nie am Tor vorbei", async () => {
    const geheim = "au3-ohne-raumkennung-0123456789abcdef";
    await laden().setJSON(`feed:${createHash("sha256").update(geheim).digest("hex")}`, { mandantId: "m-a", personId: "m1", seit: "2026-01-01T00:00:00.000Z" });
    an();
    try {
      const r = await anfrage(kal, `/kalender/feed/${geheim}.ics`, { methode: "GET" });
      expect(r.status, r.roh).toBe(503);
    } finally { aus(); }
  });
});

describe("A2 (Review au3): Löschbuch unlesbar → die neuen Wege antworten 503 (fail-closed)", () => {
  it("beschädigte Datei loeschungen.json: Feed, Kalender, Zustellung, Einladung (Leitung), Einlösen 503; danach wieder wie vorher", async () => {
    const z = await raumAnlegen("au3-lb-defekt", "m2");
    aus();
    expect((await wege(z).feed()).status, "vorher: Feed liefert").toBe(200);
    an();
    await L.raumBedienbar(laden(), z.raum);                      // Buch vorhanden und geprüft
    const datei = path.join(zustand, L.LOESCHBUCH_DATEI);
    const heil = await readFile(datei, "utf8");
    try {
      await writeFile(datei, heil.slice(0, Math.floor(heil.length / 2)));
      const w = wege(z);
      for (const k of ["feed", "kalenderSitzung", "zustellStatus", "pushAnmelden", "einladungListe", "einladungAnnehmen"]) {
        const r = await w[k]();
        expect(r.status, `${k}: ${r.roh}`).toBe(503);
        expect(r.zugangscode, k).toBeUndefined();
      }
      expect(await konten(z.raum, "m2")).toHaveLength(0);
    } finally {
      await writeFile(datei, heil);
      L.loeschbuchVergessen();
      aus();
    }
    an();
    try { expect((await wege(z).zustellStatus()).status, "nach der Heilung").toBe(200); } finally { aus(); }
  });
});

describe("Last: Lesezugriffe der Freigabe je Anfrage (Schalter an, Raum frei; Schalter aus: keiner)", () => {
  /** Ein Store, der die Zugriffe zählt. */
  const zaehlend = (store) => {
    const n = { get: 0, list: 0, getMetadata: 0, schreiben: 0 };
    return { n, store: new Proxy(store, { get(ziel, name) {
      const w = ziel[name];
      if (typeof w !== "function") return w;
      return (...a) => {
        if (name in n) n[name] += 1;
        else if (/^(set|delete)/.test(String(name))) n.schreiben += 1;
        return w.apply(ziel, a);
      };
    } }) };
  };
  it("aus: kein Zugriff; an und frei: gleich viele je Anfrage wie in daten.mjs (eine Freigabe), ohne Schreiben", async () => {
    const z = await raumAnlegen("au3-lb-last", "m2");
    aus();
    const a = zaehlend(laden());
    expect(await L.raumBedienbar(a.store, z.raum)).toBe(true);
    expect(a.n, "Schalter aus").toEqual({ get: 0, list: 0, getMetadata: 0, schreiben: 0 });
    an();
    try {
      await L.raumBedienbar(laden(), z.raum);                       // erste Freigabe darf den Stand schreiben
      const b = zaehlend(laden());
      expect(await L.raumBedienbar(b.store, z.raum)).toBe(true);
      /* Stabil: Anker und Stand des Raums, dazu die Prüfung der Widerrufbücher; nichts wird geschrieben. Wächst die Zahl,
         wird der Weg teurer — dann bewusst entscheiden (Messung im Bericht au3.md). */
      expect(b.n.schreiben).toBe(0);
      expect(b.n.list).toBe(0);
      expect(b.n.get + b.n.getMetadata).toBeLessThanOrEqual(3);
      const t0 = performance.now();
      for (let i = 0; i < 100; i += 1) await L.raumBedienbar(laden(), z.raum);
      console.log("Lesezugriffe je Freigabe:", JSON.stringify(b.n), `| ${((performance.now() - t0) / 100).toFixed(2)} ms je Aufruf (Wegwerfablage, Buch mit ${(await L.loeschbuchGeprueft(laden())).eintraege.length} Einträgen)`);
    } finally { aus(); }
  });
});
