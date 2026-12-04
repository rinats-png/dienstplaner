/* ==========================================================================
   W118: Bremse an der Fenstergrenze

   Befund (W116): Die Bremse zählte in festen Fenstern und gewichtete das vorige gleitend mit (1 − Anteil). Direkt nach
   einer vollen Stunde zählten drei Anfragen von 10:59 nur noch als 2,99; die vierte Mail an dieselbe Adresse ging durch,
   obwohl die dokumentierte Grenze „3 Mails je Stunde und Adresse“ lautet (WEITERE["passwort-vergessen"].ziel).
   Umgekehrt zählten Versuche, die älter als ein Fenster waren, noch anteilig und sperrten strenger als dokumentiert.

   Jetzt gilt die Grenze in jedem gleitenden Fenster genau: Gezählt werden die Versuche der letzten `fenster` Sekunden,
   nach dem Zeitstempel im Vermerk. Das gilt für Herkunft, Ziel und Gesamt sowie für gesamtGrenze().
   Fester Zeitpunkt, nur `Date` wird ersetzt.

   Aufruf: npx vitest run pruefungen/w118-bremse-fenstergrenze.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 60000 });

let wurzel, S;
let zaehler = 0;
const neu = (was) => `w118-${was}-${++zaehler}`;
const uhr = (iso) => vi.setSystemTime(Date.parse(iso));

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w118-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  delete process.env.REDIS_REST_URL;
  delete process.env.REDIS_REST_TOKEN;
  S = await import("../server/lib/schutz.mjs");
});
afterEach(() => { vi.useRealTimers(); });
afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

/** Grenzen vorübergehend ändern (wie bremse-wp47). */
function aendern(objekt, werte) {
  const alt = {};
  for (const k of Object.keys(werte)) { alt[k] = objekt[k]; objekt[k] = werte[k]; }
  return () => { for (const k of Object.keys(alt)) objekt[k] = alt[k]; };
}

describe("Ziel: passwort-vergessen, 3 je Stunde und Adresse", () => {
  it("drei kurz vor der vollen Stunde, die vierte direkt danach: abgewiesen, Wartezeit bis der älteste Versuch herausfällt", async () => {
    expect(S.WEITERE["passwort-vergessen"].ziel).toEqual({ versuche: 3, fenster: 3600 });
    vi.useFakeTimers({ toFake: ["Date"] });
    const ziel = neu("adresse");
    for (const t of ["10:59:00", "10:59:20", "10:59:40"]) {
      uhr(`2026-12-04T${t}.000Z`);
      expect((await S.bremse("passwort-vergessen", neu("herkunft"), ziel)).frei, t).toBe(true);
    }
    uhr("2026-12-04T11:00:01.000Z");
    const b = await S.bremse("passwort-vergessen", neu("herkunft"), ziel);
    expect(b.frei).toBe(false);
    expect(b.dimension).toBe("ziel");
    expect(b.wartet).toBe(3539);   // 10:59:00 + 60 min − 11:00:01
  });

  it("nicht strenger als dokumentiert: nach 60 Minuten fällt der älteste Versuch heraus, der nächste geht durch", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const ziel = neu("adresse");
    for (const t of ["10:59:00", "10:59:20", "10:59:40"]) {
      uhr(`2026-12-04T${t}.000Z`);
      expect((await S.bremse("passwort-vergessen", neu("herkunft"), ziel)).frei, t).toBe(true);
    }
    uhr("2026-12-04T11:59:00.500Z");
    expect((await S.bremse("passwort-vergessen", neu("herkunft"), ziel)).frei).toBe(true);
    uhr("2026-12-04T11:59:10.000Z");
    expect((await S.bremse("passwort-vergessen", neu("herkunft"), ziel)).frei).toBe(false);
  });
});

describe("Herkunft: passwort-vergessen, 5 je Stunde", () => {
  it("fünf kurz vor der vollen Stunde, der sechste eine Viertelstunde danach: abgewiesen", async () => {
    expect(S.GRENZEN["passwort-vergessen"]).toMatchObject({ versuche: 5, fenster: 3600 });
    vi.useFakeTimers({ toFake: ["Date"] });
    const herkunft = neu("herkunft");
    for (const t of ["10:59:00", "10:59:10", "10:59:20", "10:59:30", "10:59:40"]) {
      uhr(`2026-12-04T${t}.000Z`);
      expect((await S.bremse("passwort-vergessen", herkunft, neu("adresse"))).frei, t).toBe(true);
    }
    uhr("2026-12-04T11:15:00.000Z");
    const b = await S.bremse("passwort-vergessen", herkunft, neu("adresse"));
    expect(b.frei).toBe(false);
    expect(b.grund).toBe("zu viele Versuche");
  });

  it("nicht strenger als dokumentiert: fünf um 10:00, der sechste um 11:00:30 geht durch", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const herkunft = neu("herkunft");
    for (const t of ["10:00:10", "10:00:15", "10:00:20", "10:00:25", "10:00:29"]) {
      uhr(`2026-12-04T${t}.000Z`);
      expect((await S.bremse("passwort-vergessen", herkunft, neu("adresse"))).frei, t).toBe(true);
    }
    uhr("2026-12-04T11:00:30.000Z");
    expect((await S.bremse("passwort-vergessen", herkunft, neu("adresse"))).frei).toBe(true);
  });
});

describe("W119: Kappung der gemerkten Zeitstempel im Prozessspeicher", () => {
  it("abgeleitet aus GRENZEN: höchste Grenze plus Puffer, mindestens 1024", () => {
    expect(S.lokalZeitenMax({ klein: { versuche: 5 } })).toBe(1024);
    expect(S.lokalZeitenMax({ gross: { versuche: 5000 }, klein: { versuche: 5 } })).toBeGreaterThan(5000);
    expect(S.LOKAL_ZEITEN_MAX).toBe(S.lokalZeitenMax(S.GRENZEN));
  });

  it("keine Grenze je Herkunft übersteigt die Kappung (sonst zählte der Speicher nicht mehr bis über die Grenze)", () => {
    for (const [art, g] of Object.entries(S.GRENZEN)) expect(g.versuche, art).toBeLessThan(S.LOKAL_ZEITEN_MAX);
    /* Die Lesebremse setzt je Aufruf eine eigene Grenze, höchstens GRENZEN.lesen. */
    expect(S.lesenGrenze(1)).toBeLessThan(S.LOKAL_ZEITEN_MAX);
  });
});

describe("Andere Wege mit derselben Rechnung", () => {
  it("Anmeldung mit Code (anmelden, Ziel je Betrieb): an der Fünf-Minuten-Grenze kein Durchschlupf", async () => {
    const zurueck = aendern(S.WEITERE.anmelden.ziel, { versuche: 3 });
    try {
      vi.useFakeTimers({ toFake: ["Date"] });
      const betrieb = neu("betrieb");
      for (const t of ["10:59:50", "10:59:55", "10:59:58"]) {
        uhr(`2026-12-04T${t}.000Z`);
        expect((await S.bremse("anmelden", neu("herkunft"), betrieb)).frei, t).toBe(true);
      }
      uhr("2026-12-04T11:00:01.000Z");
      const b = await S.bremse("anmelden", neu("herkunft"), betrieb);
      expect(b.frei).toBe(false);
      expect(b.dimension).toBe("ziel");
    } finally { zurueck(); }
  });

  it("Einladung annehmen (F5, Gesamtgrenze): an der Fünf-Minuten-Grenze kein Durchschlupf", async () => {
    const zurueck = aendern(S.WEITERE["einladung-annehmen"], { gesamt: { versuche: 3, fenster: 300 } });
    try {
      vi.useFakeTimers({ toFake: ["Date"] });
      for (const t of ["10:59:50", "10:59:55", "10:59:58"]) {
        uhr(`2026-12-04T${t}.000Z`);
        expect((await S.bremse("einladung-annehmen", neu("herkunft"))).frei, t).toBe(true);
      }
      uhr("2026-12-04T11:00:01.000Z");
      const b = await S.bremse("einladung-annehmen", neu("herkunft"));
      expect(b.frei).toBe(false);
      expect(b.dimension).toBe("gesamt");
    } finally { zurueck(); }
  });

  it("gesamtGrenze (Kontaktformular): an der Stundengrenze kein Durchschlupf", async () => {
    const zurueck = aendern(S.WEITERE.kontakt.gesamt, { versuche: 3 });
    try {
      vi.useFakeTimers({ toFake: ["Date"] });
      for (const t of ["11:59:00", "11:59:20", "11:59:40"]) {
        uhr(`2026-12-04T${t}.000Z`);
        expect((await S.gesamtGrenze("kontakt")).frei, t).toBe(true);
      }
      uhr("2026-12-04T12:00:01.000Z");
      const b = await S.gesamtGrenze("kontakt");
      expect(b.frei).toBe(false);
      expect(b.dimension).toBe("gesamt");
      uhr("2026-12-04T12:59:00.500Z");
      expect((await S.gesamtGrenze("kontakt")).frei).toBe(true);
    } finally { zurueck(); }
  });
});
