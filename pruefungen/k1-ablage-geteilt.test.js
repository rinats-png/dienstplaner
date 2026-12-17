/* ==========================================================================
   Geteiltes Lesen der Ablage (server/lib/ablage.mjs, getGeteilt)

   - Derselbe Inhalt auf der Platte ergibt dasselbe (tief eingefrorene) Objekt, ohne es neu zu deuten; geprüft wird bei
     jedem Aufruf der Inhalt der Datei (SHA-256 der Bytes), nie Zeit oder Größe allein.
   - Jeder andere Inhalt — auch gleich lang, auch von einem anderen Prozess oder an der Ablage vorbei geschrieben — ergibt
     den neuen Wert. Eine gelöschte Datei ergibt null, eine beschädigte denselben Fehler wie get().
   - Daten, Metadaten und ETag sind dieselben wie bei getWithMetadata.
   - Der Speicher ist begrenzt; was nicht hineinpasst, wird gelesen wie bisher (nur nicht gemerkt).
   Nur synthetische Daten.
   Aufruf: npx vitest run pruefungen/k1-ablage-geteilt.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { mkdtemp, rm, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

let wurzel, A, store;
const datei = async (schluessel) => {
  const namen = await readdir(path.join(wurzel, "k1geteilt"));
  const n = namen.find((x) => decodeURIComponent(x.replace(/\.json$/, "")) === schluessel);
  return path.join(wurzel, "k1geteilt", n);
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "k1-geteilt-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  A = await import("../server/lib/ablage.mjs");
  store = A.getStore("k1geteilt");
});
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });
beforeEach(() => { A.geteiltLeeren(); A.GETEILT.grenzeBytes = null; });

describe("getGeteilt", () => {
  it("liefert Daten, Metadaten und ETag wie getWithMetadata, dazu den Abdruck des Inhalts", async () => {
    await store.setJSON("a:1", { x: [1, { y: "z" }] }, { metadata: { stand: 7 } });
    const g = await store.getGeteilt("a:1");
    const w = await store.getWithMetadata("a:1", { type: "json" });
    expect(g.data).toEqual(w.data);
    expect(g.metadata).toEqual(w.metadata);
    expect(g.etag).toBe(w.etag);
    expect(g.inhalt).toMatch(/^[0-9a-f]{64}$/);
  });

  it("gibt bei unverändertem Inhalt dasselbe Objekt zurück, tief eingefroren", async () => {
    await store.setJSON("a:2", { liste: [{ n: 1 }], tief: { a: { b: 1 } } });
    const eins = await store.getGeteilt("a:2");
    const zwei = await A.getStore("k1geteilt").getGeteilt("a:2");
    expect(zwei.data).toBe(eins.data);
    expect(Object.isFrozen(eins.data)).toBe(true);
    expect(Object.isFrozen(eins.data.liste[0])).toBe(true);
    expect(Object.isFrozen(eins.data.tief.a)).toBe(true);
    expect(Object.isFrozen(eins.metadata)).toBe(true);
    expect(() => { eins.data.tief.a.b = 2; }).toThrow(TypeError);
    expect(A.geteiltStand().treffer).toBe(1);
  });

  it("sieht jede Änderung des Inhalts, auch gleich lang und an der Ablage vorbei", async () => {
    await store.setJSON("a:3", { wert: "AAAA" });
    const eins = await store.getGeteilt("a:3");
    await store.setJSON("a:3", { wert: "BBBB" });
    const zwei = await store.getGeteilt("a:3");
    expect(zwei.data).toEqual({ wert: "BBBB" });
    expect(zwei.inhalt).not.toBe(eins.inhalt);
    /* An der Ablage vorbei, gleiche Länge: ohne Umbenennen in dieselbe Datei geschrieben. */
    const d = await datei("a:3");
    const text = await readFile(d, "utf8");
    await writeFile(d, text.replace(/BBBB/g, "CCCC"));
    const drei = await store.getGeteilt("a:3");
    expect(drei.data.wert).toBe("CCCC");
    expect(eins.data.wert).toBe("AAAA");
  });

  it("fehlende Datei: null; nach dem Löschen wird nichts Altes geliefert", async () => {
    expect(await store.getGeteilt("fehlt")).toBe(null);
    await store.setJSON("a:4", { da: true });
    expect((await store.getGeteilt("a:4")).data.da).toBe(true);
    await store.delete("a:4");
    expect(await store.getGeteilt("a:4")).toBe(null);
    expect(A.geteiltStand().eintraege).toBe(0);
  });

  it("beschädigte Datei: derselbe Fehler wie get(), nie der gemerkte Wert", async () => {
    await store.setJSON("a:5", { gut: 1 });
    await store.getGeteilt("a:5");
    await writeFile(await datei("a:5"), "{ kein json");
    await expect(store.getGeteilt("a:5")).rejects.toThrow(/kein gültiger Umschlag/);
    await expect(store.get("a:5", { type: "json" })).rejects.toThrow(/kein gültiger Umschlag/);
  });

  it("Textwerte werden gelesen, aber nicht geteilt", async () => {
    await store.set("t:1", JSON.stringify({ t: 1 }));
    const eins = await store.getGeteilt("t:1");
    const zwei = await store.getGeteilt("t:1");
    expect(eins.data).toEqual({ t: 1 });
    expect(zwei.data).not.toBe(eins.data);
  });

  it("begrenzt: zu Großes wird nicht gemerkt, Ältestes fällt heraus", async () => {
    const gross = { text: "x".repeat(4000) };
    for (const k of ["g:1", "g:2", "g:3"]) await store.setJSON(k, { ...gross, k });
    A.GETEILT.grenzeBytes = 10000;                       // zwei Einträge je rund 4,1 kB passen, der dritte verdrängt
    const eins = await store.getGeteilt("g:1");
    await store.getGeteilt("g:2");
    expect((await store.getGeteilt("g:1")).data).toBe(eins.data);   // Treffer frischt auf
    await store.getGeteilt("g:3");                       // verdrängt g:2 (am längsten unbenutzt)
    expect(A.geteiltStand().eintraege).toBe(2);
    expect((await store.getGeteilt("g:1")).data).toBe(eins.data);
    expect(A.geteiltStand().bytes).toBeLessThanOrEqual(10000);
    A.GETEILT.grenzeBytes = 6000;                        // ein Wert über der Hälfte der Grenze wird nie gemerkt
    A.geteiltLeeren();
    const a = await store.getGeteilt("g:1");
    const b = await store.getGeteilt("g:1");
    expect(b.data).not.toBe(a.data);
    expect(b.data).toEqual(a.data);
    expect(A.geteiltStand().eintraege).toBe(0);
  });
});
