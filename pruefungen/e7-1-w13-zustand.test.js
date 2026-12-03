/* ==========================================================================
   E7-1, Review W13 (b) und Info: Rücksprung des ZUSTANDS (Widerrufbücher aus einer Handkopie zurückgelegt) wird beim
   Start und in /gesund gegen die letzte Buchsicherung erkannt (dieselbe Logik wie `fehlendeEintraege` im Job) — dann
   ist das Ablösebuch nicht prüfbar (fail-closed). Nach `widerrufbuch-vereinen` wieder prüfbar. Außerdem: Warnung, wenn
   NODE_ENV=development/test auf einer produktiven Ablage läuft. Echte Dateiablage im Temp-Verzeichnis, synthetisch.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, mkdir, copyFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

let wurzel, zustand, status, laden, KB, WS, G;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w13z-"));
  zustand = `${wurzel}-zustand`;
  status = `${wurzel}-status`;
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w13-zustand-0123456789abcdef";
  process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS = path.join(status, "widerrufbuch-status.json");
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  KB = await import("../server/lib/kontowiderrufbuch.mjs");
  WS = await import("../server/lib/widerrufbuchsicherung.mjs");
  G = await import("../server/lib/gesund.mjs");
});
afterAll(async () => {
  delete process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS;
  KB.zustandRuecksprungSetzen(0);
  for (const d of [wurzel, zustand, status]) await rm(d, { recursive: true, force: true });
});

describe("W13 (b): Rücksprung des Zustands", () => {
  it("fehlt im Buch, was die letzte Buchsicherung kennt: Warnung in /gesund, Ablösebuch nicht prüfbar; vereinigt: wieder gut", async () => {
    const buch = path.join(zustand, KB.KONTOBUCH_DATEI);
    const letzte = path.join(status, WS.LETZTE_KOPIE);
    await mkdir(letzte, { recursive: true });
    await KB.kontobuchGeprueft(laden());
    await KB.abloesungVermerken(laden(), ["faktor|w13-a|g:1"], "probe");
    const handkopie = path.join(wurzel, "handkopie.json");
    await copyFile(buch, handkopie);                                   // Handkopie mit A
    await KB.abloesungVermerken(laden(), ["faktor|w13-b|g:1"], "probe");
    await copyFile(buch, path.join(letzte, KB.KONTOBUCH_DATEI));      // der Job sichert A und B

    /* Ohne Rücksprung: nichts fehlt. */
    expect(await WS.zustandRuecksprungPruefen()).toEqual({ fehlend: 0, buecher: [] });
    expect(await KB.abgeloestImBuch(laden(), ["faktor|w13-b|g:1"])).toBe(true);

    /* Zustand aus der Handkopie zurückgelegt: B fehlt. */
    await copyFile(handkopie, buch);
    const r = await WS.zustandRuecksprungPruefen();
    expect(r.fehlend).toBe(1);
    expect(r.buecher).toEqual([KB.KONTOBUCH_DATEI]);
    await expect(KB.abgeloestImBuch(laden(), ["faktor|w13-a|g:1"])).rejects.toThrow(/Rücksprung/);
    const g = await WS.widerrufbuchSicherungPruefen();
    expect(g.stufe).toBe("warnung");
    expect(g.text).toMatch(/Rücksprung des Zustands: 1 Einträge/);

    /* widerrufbuch-vereinen (hier: das gesicherte Buch zurückgeführt) — prüfbar wie zuvor. */
    await copyFile(path.join(letzte, KB.KONTOBUCH_DATEI), buch);
    expect((await WS.zustandRuecksprungPruefen()).fehlend).toBe(0);
    expect(await KB.abgeloestImBuch(laden(), ["faktor|w13-b|g:1"])).toBe(true);
  });
});

describe("W13 Info: NODE_ENV=development/test auf produktiver Ablage", () => {
  it("warnt, wenn die Ablage schon ein Konto-Widerrufbuch kennt; im Betrieb nicht", async () => {
    await KB.kontobuchGeprueft(laden());
    expect(await G.umgebungPruefen({ NODE_ENV: "development" })).toMatchObject({ stufe: "warnung" });
    expect(await G.umgebungPruefen({ NODE_ENV: "production" })).toEqual({ stufe: "ok" });
  });
});
