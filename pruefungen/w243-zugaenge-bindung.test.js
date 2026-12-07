/* ==========================================================================
   W243 — Verwaltungswege der Leitung ordnen Zugänge wie die Anmeldung zu (codeBindung)

   Zwei Arten nicht (mehr) bindender Zugänge, beide für die Leitung von m-a unsichtbar und unantastbar:
     alt  — ohne Betriebskennung in einem Raum mit mehreren Betrieben (Stelle 0 wäre geraten)
     weg  — mit Kennung m-a, aber vor dem Entfernen und Wiedereinfügen von m-a angelegt
   Betreiber und Verwalter sehen und sperren beide weiter. Ein Raum mit genau einem Betrieb bleibt unverändert.
   ========================================================================== */
// zeit-ok: Der Server stempelt Verlauf, Codes und Sitzungen mit der echten Uhr; geprüft wird die Reihenfolge dieser Zeitpunkte.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const ADMIN = "w243-verwaltung-0123456789abcdef";
const SCHALTER = ["CENTRIC_BR_GELTUNG_SERVER", "CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG"];
const ALT = "2026-01-01T00:00:00.000Z";
const umgebung = {};
let wurzel, laden, daten, einrichten, sitzungAnlegen, kontoSchreiben, kontoLesenStreng, ablageSchluessel, B, E, U;
let nr = 0;

const anfrage = async (pfad, { methode = "GET", rumpf, token, handler = daten } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.243.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const roh = await a.text();
  let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, roh, ...d };
};

const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = (id, einstellungen = {}) => ({ id, name: `Betrieb ${id} (synthetisch)`, status: "aktiv", tarif: "pro",
  einheiten: [{ id: "e1", name: "E1" }, { id: "e2", name: "E2" }], dienstarten: [],
  personen: [person("l1", "leitung"), person("p1", "mitarbeiter"), person("p2", "mitarbeiter")],
  einstellungen, abweichungen: {}, anfragen: [], nachrichten: [], abwesenheiten: [] });

const schreiben = async (raum, mandanten) => {
  const g = await B.bestandLesenStreng(laden(), raum).catch(() => null);
  const e = await B.bestandSchreiben(laden(), raum, { ...(g && g.bestand ? g.bestand : { version: 9 }), mandanten }, { durch: "Pruefung" });
  expect(e.ok, JSON.stringify(e)).toBe(true);
};

let lauf = 0;
const neuerCode = (art) => `W243-${art}-${String(++lauf).padStart(4, "0")}`;
const konto = async (raum, art, felder) => {
  const code = neuerCode(art);
  await kontoSchreiben(laden(), ablageSchluessel(code), { name: code, bestand: raum, rolle: "betriebsrat", person: null,
    betrieb: 0, demo: false, angelegt: ALT, ...felder });
  return { code, h: ablageSchluessel(code), kurz: ablageSchluessel(code).slice(-8) };
};
const gesperrt = async (z) => !!(await kontoLesenStreng(laden(), z.h)).gesperrt;

/** Raum mit [m-a, m-b], darin ein Altcode, ein entwerteter Code und ein gültiger Code von m-a samt Leitungssitzung. */
const aufbau = async (raum, einstellungen = {}) => {
  const a = betrieb("m-a", einstellungen), b = betrieb("m-b", einstellungen);
  await schreiben(raum, [a, b]);
  const weg = await konto(raum, "WEGG", { mandantId: "m-a" });
  await schreiben(raum, [b]);
  await schreiben(raum, [a, b]);
  await new Promise((r) => setTimeout(r, 5));
  const neu = new Date().toISOString();
  const alt = await konto(raum, "ALTT", {});
  const gut = await konto(raum, "GUTT", { mandantId: "m-a", angelegt: neu });
  const leitung = await konto(raum, "LEIT", { mandantId: "m-a", rolle: "leitung", person: "l1", angelegt: neu });
  const sitz = async () => (await sitzungAnlegen({ bestand: raum, name: "Lea", rolle: "leitung", person: "l1", betrieb: 0,
    mandantId: "m-a", konto: leitung.h, zweifaktor: true }, 3600000)).token;
  return { raum, alt, weg, gut, token: await sitz() };
};
const betreiberToken = async () => (await sitzungAnlegen({ bestand: "w243-betreiber", name: "Betreiber", rolle: "betreiber",
  person: null, betrieb: 0, mandantId: null, zweifaktor: true }, 3600000)).token;
const sperren = (token, rumpf) => anfrage("/api/zugang-sperren", { methode: "POST", token, rumpf });

beforeAll(async () => {
  for (const k of ["CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_ADMIN", ...SCHALTER]) umgebung[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w243-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w243-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_ADMIN = ADMIN;
  for (const k of SCHALTER) process.env[k] = "true";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  einrichten = (await import("../server/funktionen/einrichten.mjs")).default;
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  ({ kontoSchreiben, kontoLesenStreng } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  E = await import("../server/lib/einladungen.mjs");
  U = await import("../server/lib/b3-uebergang.mjs");
}, 120000);
afterAll(async () => {
  for (const [k, v] of Object.entries(umgebung)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("Leitung: nicht bindende Zugänge sind weder sichtbar noch änderbar", () => {
  let A;
  beforeAll(async () => { A = await aufbau("w243-lesen"); });
  const inventur = async () => {
    const r = await anfrage("/api/zugaenge-gemeinsam", { token: A.token });
    expect(r.status, r.roh).toBe(200);
    return r;
  };

  it.each([["gemeinsame Codes", (r) => r.codes], ["BR-Inventur", (r) => r.brGeltung.codes],
    ["Vertretungsinventur", (r) => r.vertretung.zugaenge]])("%s", async (_n, liste) => {
    const kurz = liste(await inventur()).map((z) => z.kennung);
    expect(kurz).toContain(A.gut.kurz);
    expect(kurz).not.toContain(A.alt.kurz);
    expect(kurz).not.toContain(A.weg.kurz);
  });

  it.each(["zugang-br-einheit", "zugang-br-zustaendigkeit"])("%s", async (weg) => {
    for (const z of [A.alt, A.weg]) {
      const vorher = await kontoLesenStreng(laden(), z.h);
      const r = await anfrage(`/api/${weg}`, { methode: "POST", token: A.token, rumpf: { kennung: z.kurz, einheit: "e1" } });
      expect(r.status, r.roh).toBe(404);
      expect(await kontoLesenStreng(laden(), z.h)).toEqual(vorher);
    }
  });
});

describe("zugang-sperren der Leitung", () => {
  it.each([["kennung", (z) => ({ kennung: z.kurz })], ["Prüfsumme", (z) => ({ pruefsumme: z.h })],
    ["Code", (z) => ({ code: z.code })]])("über %s: Altcode und entwerteter Code bleiben", async (n, rumpf) => {
    const A = await aufbau(`w243-sperren-${n === "kennung" ? "k" : n === "Code" ? "c" : "p"}`);
    for (const z of [A.alt, A.weg]) {
      const r = await sperren(A.token, rumpf(z));
      expect(r.status, r.roh).toBe(200);
      expect(r.gesperrt).toBe(0);
      expect(await gesperrt(z)).toBe(false);
    }
    expect((await sperren(A.token, rumpf(A.gut))).gesperrt).toBe(1);
  });

  it("alle des Betriebs: nur die bindenden", async () => {
    const A = await aufbau("w243-alle");
    const r = await sperren(A.token, { alleDesBetriebs: true });
    expect(r.status, r.roh).toBe(200);
    expect([await gesperrt(A.alt), await gesperrt(A.weg), await gesperrt(A.gut)]).toEqual([false, false, true]);
  });
});

describe("Betreiber und Verwalter: nicht Zuordenbares bleibt sichtbar und sperrbar", () => {
  it("Übersicht beider Türen; Sperren über die Kennung", async () => {
    const A = await aufbau("w243-betrieb");
    const token = await betreiberToken();
    const u = await anfrage(`/api/zugaenge-uebersicht?bestand=${A.raum}`, { token });
    expect(u.status, u.roh).toBe(200);
    const v = await anfrage(`/einrichten/uebersicht?bestand=${A.raum}`, { handler: einrichten, token: ADMIN });
    expect(v.status, v.roh).toBe(200);
    for (const z of [A.alt, A.weg]) {
      expect(u.zugaenge.map((x) => x.kennung)).toContain(z.kurz);
      expect(v.zugaenge.map((x) => x.kennung)).toContain(z.kurz);
      const r = await sperren(token, { kennung: z.kurz });
      expect(r.status, r.roh).toBe(200);
      expect(await gesperrt(z)).toBe(true);
    }
  });
});

describe("Raum mit genau einem Betrieb: Altcode wie bisher", () => {
  it("sichtbar, Einheit setzbar, sperrbar", async () => {
    const raum = "w243-einzeln";
    await schreiben(raum, [betrieb("m-a")]);
    const alt = await konto(raum, "EINS", {});
    const leitung = await konto(raum, "LEIT", { mandantId: "m-a", rolle: "leitung", person: "l1" });
    const { token } = await sitzungAnlegen({ bestand: raum, name: "Lea", rolle: "leitung", person: "l1", betrieb: 0,
      mandantId: "m-a", konto: leitung.h, zweifaktor: true }, 3600000);
    const r = await anfrage("/api/zugaenge-gemeinsam", { token });
    expect(r.codes.map((z) => z.kennung)).toContain(alt.kurz);
    expect(r.brGeltung.codes.map((z) => z.kennung)).toContain(alt.kurz);
    const s = await anfrage("/api/zugang-br-einheit", { methode: "POST", token, rumpf: { kennung: alt.kurz, einheit: "e1" } });
    expect(s.status, s.roh).toBe(200);
    expect((await sperren(token, { kennung: alt.kurz })).gesperrt).toBe(1);
  });
});

describe("Einladung: ein nicht bindender Code ist kein vorhandener Zugang", () => {
  it("Altcode und entwerteter Code mit der Person blockieren nicht; ein bindender weiterhin", async () => {
    const A = await aufbau("w243-einladung");
    await konto(A.raum, "PALT", { rolle: "mitarbeiter", person: "p1" });
    await schreiben(A.raum, [betrieb("m-a"), betrieb("m-b")]);
    const bestand = (await B.bestandLesenStreng(laden(), A.raum)).bestand;
    const ziel = { raum: A.raum, bestand, mandantId: "m-a" };
    await konto(A.raum, "PWEG", { rolle: "mitarbeiter", person: "p2", mandantId: "m-a" });
    const sitz = { bestand: A.raum, rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m-a" };
    for (const personId of ["p1", "p2"]) {
      const r = await E.einladungAusstellen(laden(), { sitzung: sitz, bestand, personId });
      expect(r.ok, JSON.stringify(r)).toBe(true);
      const z = await E.einladungEinloesen(laden(), { einladung: r.einladung,
        bestandLesen: (x) => B.bestandLesenStreng(laden(), x) });
      expect(z.ok, JSON.stringify(z)).toBe(true);
      expect(await E.aktiverZugangVorhanden(laden(), { ...ziel, person: personId })).toBe(true);
    }
    const nochmal = await E.einladungAusstellen(laden(), { sitzung: sitz, bestand, personId: "p1" });
    expect(nochmal.status).toBe(409);
  });
});

describe("Übergangsmitteilung (B-3)", () => {
  it("nicht bindende Codes melden nichts in einen Betrieb; ein bindender meldet", async () => {
    const faellig = { entwurfsmodell: { aktiv: true, am: "2026-01-01T00:00:00.000Z" } };
    const A = await aufbau("w243-uebergang", faellig);
    const nachrichten = async () => (await B.bestandLesenStreng(laden(), A.raum)).bestand.mandanten.map((m) => m.nachrichten.length);
    /* Nur der Altcode (Stelle 0) und der entwertete Code bleiben gemeinsam nutzbar. */
    await sperren(A.token, { kennung: A.gut.kurz });
    await U.uebergangLauf(laden());
    expect(await nachrichten()).toEqual([0, 0]);
    await konto(A.raum, "UGUT", { mandantId: "m-b", betrieb: 1, rolle: "planer", angelegt: new Date().toISOString() });
    await U.uebergangLauf(laden());
    expect(await nachrichten()).toEqual([0, 1]);
  });
});
