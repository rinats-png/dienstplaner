/* W21-05: Regressionstests für iOS-Auto-Zoom-Schutz (rahmenStil + v4Stil)
   und leseAnteil-Schutz in server/funktionen/einrichten.mjs. */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { rahmenStil } from "../src/app/rahmen-stil.js";
import { v4Stil } from "../src/v4/stil.js";

const RE_AUTO_ZOOM_MEDIA = /@media \(max-width: 560px\), \(max-height: 500px\) and \(orientation: landscape\), \(pointer: coarse\)\{\s*([\s\S]*?)\n\}/;

describe("W21-05: iOS-Safari-Auto-Zoom-Regeln auf Touch inkl. >= 1200 px und im Einstieg", () => {
  it("rahmenStil erzwingt 16 px auf allen (pointer: coarse)-Geräten ohne max-width: 1199px", () => {
    const css = rahmenStil();
    const m = css.match(RE_AUTO_ZOOM_MEDIA);
    expect(m).toBeTruthy();
    expect(m[1]).toContain("select, textarea, input:");
    expect(m[1]).toContain("font-size:16px !important;");
    expect(css).not.toContain("(pointer: coarse) and (max-width: 1199px)");
  });

  it("v4Stil erzwingt 16 px im Einstieg (html[data-v4-aktiv], z. B. ZInp in betreiber-2fa.jsx)", () => {
    const css = v4Stil();
    const m = css.match(RE_AUTO_ZOOM_MEDIA);
    expect(m).toBeTruthy();
    expect(m[1]).toContain("html[data-v4-aktiv] :is(");
    expect(m[1]).toContain("select, textarea, input:");
    expect(m[1]).toContain("font-size:16px !important;");
  });
});

describe("W21-05: einrichten.mjs schützt bestandLesen mit leseAnteil nach entlasten", () => {
  const ADMIN = "test-admin-w21-05-nur-pruefung-012345";
  const RAUM = "w2105-raum";
  const envBackup = {};
  let wurzel;
  let zustandDir;
  let einrichten;
  let L;
  let S;
  let lesegrenzeBackup;

  beforeAll(async () => {
    for (const k of ["CENTRIC_DATEN", "CENTRIC_ZUSTAND", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_ADMIN", "CENTRIC_ZWEIFAKTOR_PFLICHT", "NODE_ENV"]) {
      envBackup[k] = process.env[k];
    }
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w2105-"));
    zustandDir = await mkdtemp(path.join(tmpdir(), "centric-w2105-z-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ZUSTAND = zustandDir;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-w2105-nur-fuer-pruefung-0123456789";
    process.env.CENTRIC_ADMIN = ADMIN;
    delete process.env.CENTRIC_ZWEIFAKTOR_PFLICHT;
    process.env.NODE_ENV = "test";

    const { getStore } = await import("../server/lib/ablage.mjs");
    const B = await import("../server/lib/bestand.mjs");
    L = await import("../server/lib/lesegrenze.mjs");
    S = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(S.GRENZEN)) S.GRENZEN[art] = { ...S.GRENZEN[art], versuche: 1000 };
    einrichten = (await import("../server/funktionen/einrichten.mjs")).default;
    lesegrenzeBackup = { heap: L.LESEGRENZE.heap, reiheMax: L.LESEGRENZE.reiheMax, warteMs: L.LESEGRENZE.warteMs };

    const store = getStore({ name: "centric", consistency: "strong" });
    await B.bestandSchreiben(store, RAUM, {
      version: 9,
      mandanten: [{ id: "m-1", name: "Testbetrieb W21-05", personen: [], einheiten: [], dienstarten: [], plan: {}, abwesenheiten: [], anfragen: [], nachrichten: [], protokoll: [] }],
    }, { durch: "Pruefung" });
  });

  afterAll(async () => {
    if (L && lesegrenzeBackup) {
      L.LESEGRENZE.heap = lesegrenzeBackup.heap;
      L.LESEGRENZE.reiheMax = lesegrenzeBackup.reiheMax;
      L.LESEGRENZE.warteMs = lesegrenzeBackup.warteMs;
      L.lesegrenzeZuruecksetzen();
    }
    for (const [k, v] of Object.entries(envBackup)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
    if (zustandDir) await rm(zustandDir, { recursive: true, force: true });
  });

  const anfrage = (token) => new Request(`https://app.test/einrichten/wirkungsbeginn?bestand=${RAUM}`, {
    method: "GET",
    headers: {
      origin: "https://app.test",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
  });

  it("ohne gültigen Schlüssel 401 vor leseAnteil; bei vollem Budget 503 LESEN_BELEGT; danach 200 ohne Leak", async () => {
    L.lesegrenzeZuruecksetzen();
    const MB = 1024 * 1024;
    L.LESEGRENZE.heap = () => ({ heap_size_limit: 100 * MB, used_heap_size: 85 * MB });
    L.LESEGRENZE.reiheMax = 0;
    L.LESEGRENZE.warteMs = 50;

    const frei = await L.lesenBelegen(10 * MB, { sitzung: "block" });
    try {
      const unauth = await einrichten(anfrage("falsch"));
      expect(unauth.status).toBe(401);

      const belegt = await einrichten(anfrage(ADMIN));
      expect(belegt.status).toBe(503);
      expect(belegt.headers.get("retry-after")).toBeTruthy();
      expect((await belegt.json()).code).toBe("LESEN_BELEGT");
    } finally {
      frei();
    }

    expect(L.lesegrenzeStand()).toEqual({ laufend: 0, belegt: 0, wartend: 0 });
    L.LESEGRENZE.heap = lesegrenzeBackup.heap;
    L.LESEGRENZE.reiheMax = lesegrenzeBackup.reiheMax;
    L.LESEGRENZE.warteMs = lesegrenzeBackup.warteMs;

    const ok = await einrichten(anfrage(ADMIN));
    expect(ok.status).toBe(200);
    expect((await ok.json()).bestand).toBe(RAUM);
    expect(L.lesegrenzeStand()).toEqual({ laufend: 0, belegt: 0, wartend: 0 });
  });
});
