/* P29-W01 (WP-48.9): Regressionstest für den RSS-Spike im gleichwertig-Pfad
   (werkzeug/wp48-lastdaten.mjs und werkzeug/wp48-gleichwertig.mjs).
   Stellt sicher, dass das Hashing/Längenmessen kanonisch ohne Gesamtstring im
   Speicher streamt und gleichwertigMessen keine überflüssigen Vollkopien hält. */
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";

const D = await import("../werkzeug/wp48-lastdaten.mjs");
const G = await import("../werkzeug/wp48-gleichwertig.mjs");

const wurzel = path.resolve(process.cwd());
const lastdatenUrl = pathToFileURL(path.join(wurzel, "werkzeug/wp48-lastdaten.mjs")).href;
const gleichUrl = pathToFileURL(path.join(wurzel, "werkzeug/wp48-gleichwertig.mjs")).href;

const runNodeJson = (code) => {
  const out = execFileSync(process.execPath, ["--max-old-space-size=1500", "--input-type=module", "-e", code], {
    cwd: wurzel,
    encoding: "utf8",
    timeout: 120000,
    maxBuffer: 2 * 1024 * 1024,
  });
  return JSON.parse(out.trim().split("\n").pop());
};

describe("P29-W01 WP-48.9 RSS-Optimierung im gleichwertig-Pfad", () => {
  it("bestandHashUndLaenge ist bytegleich zu kanonisch (Hash + UTF-16-Länge)", () => {
    const faelle = [
      null,
      true,
      false,
      0,
      42,
      "Hallo äöü 𝄞",
      [],
      {},
      [1, undefined, null, { b: 2, a: 1, weg: undefined }],
      { z: "x", a: [3, { d: true, c: "y" }], leer: {} },
    ];
    for (const f of faelle) {
      const k = D.kanonisch(f);
      const erwartetHash = createHash("sha256").update(k).digest("hex");
      expect(D.bestandHashUndLaenge(f)).toEqual({ hash: erwartetHash, laenge: k.length });
      expect(D.bestandHash(f)).toBe(erwartetHash);
    }
    const klein = D.lastBestand(60, 12);
    const kKlein = D.kanonisch(klein);
    expect(D.bestandHashUndLaenge(klein)).toEqual({
      hash: "677a4a5d42108b5c30317b76db5c98d6d1abef1c93e00332dad7f1d5cf842a43",
      laenge: kKlein.length,
    });
    expect(() => D.bestandHashUndLaenge(undefined)).toThrow(TypeError);
  });

  it("bestandHash streamt auf 200x12 ohne Vollstring-RSS-Spike (< 35 MB HWM-Zuwachs)", () => {
    const res = runNodeJson(`
      import { readFileSync } from "node:fs";
      const D = await import(${JSON.stringify(lastdatenUrl)});
      const hwm = () => Math.round(Number(/^VmHWM:\\s+(\\d+)/m.exec(readFileSync("/proc/self/status", "utf8"))[1]) / 1024);
      const b = D.lastBestand(200, 12);
      const h0 = hwm();
      const hash = D.bestandHash(b);
      const h1 = hwm();
      console.log(JSON.stringify({ hashPrefix: hash.slice(0, 12), h0, h1, deltaMB: h1 - h0 }));
    `);
    expect(res.hashPrefix).toBe("48dad89bb835");
    expect(res.deltaMB).toBeLessThan(35);
  }, 60000);

  it("gleichwertigMessen(200, 12) vermeidet Vollkopien (< 420 MB Peak-HWM) und bleibt exakt gleichwertig", () => {
    const res = runNodeJson(`
      import { readFileSync } from "node:fs";
      const G = await import(${JSON.stringify(gleichUrl)});
      const hwm = () => Math.round(Number(/^VmHWM:\\s+(\\d+)/m.exec(readFileSync("/proc/self/status", "utf8"))[1]) / 1024);
      const g = await G.gleichwertigMessen(200, 12, { schritte: 6 });
      console.log(JSON.stringify({ ...g, peakHwmMB: hwm() }));
    `);
    expect(res.gleichwertig).toBe(true);
    expect(res.geaendertGegenStart).toBe(true);
    expect(res.ersterUnterschied).toBeNull();
    expect(res.hashTeilweg).toBe(res.hashVollweg);
    expect(res.laengeTeilweg).toBe(17835354);
    expect(res.laengeVollweg).toBe(17835354);
    expect(res.schritte).toBeGreaterThanOrEqual(4);
    expect(res.peakHwmMB).toBeLessThan(420);
  }, 120000);

  it("ersterUnterschied meldet Abweichungspfad weiterhin korrekt", () => {
    expect(G.ersterUnterschied({ mandanten: [{ abweichungen: { a: "F" } }] }, { mandanten: [{ abweichungen: { a: "S" } }] }))
      .toBe("/mandanten/0/abweichungen/a");
    expect(G.ersterUnterschied({ a: 1, b: 2 }, { b: 2, a: 1 })).toBeNull();
  });
});
