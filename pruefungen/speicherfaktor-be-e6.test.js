// zeit-ok: Rechnung ohne Uhr; die Größenablage von raumGroesse wird über je eigene Raumnamen umgangen.
/* ==========================================================================
   BE-E6 (Betreiberentscheidung 16.12.2026): Speicherfaktor 2,3 lokal gegen 2,1 vergleichen. Die Vorgabe bleibt 2,1.
   Geprüft: (1) die Vorgabe ist unverändert 2,1 und die Handler übergeben keinen Faktor; (2) im Fenster zwischen den Schwellen
   entscheiden 2,1 und 2,3 verschieden, außerhalb gleich; (3) werkzeug/speicherfaktor-vergleich.mjs rechnet dieselbe Entscheidung
   wie platzFuerGanzenStand; (4) Reserve und kleinster Faktor; (5) Aufruf des Werkzeugs. Synthetische Zahlen, keine Betriebsgrenzen.
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { readFile } from "node:fs/promises";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { GANZER_STAND_FAKTOR, platzFuerGanzenStand, KORREKTUR_SPEICHER } from "../server/lib/bestand.mjs";
import { LESEGRENZE } from "../server/lib/lesegrenze.mjs";
import { schwelle, angenommen, reserveAmRand, mindestFaktor, vergleichen, lauf, FAKTOREN_VORGABE } from "../werkzeug/speicherfaktor-vergleich.mjs";

const MB = 1024 * 1024;
let nr = 0;
afterEach(() => { LESEGRENZE.heap = null; });

/** Eine Ablage, die für den Raum genau `bytes` Bytes meldet (raumGroesse zählt vier Schlüsselgruppen). */
const ablage = (bytes) => ({ bytes: async ({ prefix }) => (String(prefix).startsWith("kern:") ? bytes : 0) });
const heap = (grenze) => { LESEGRENZE.heap = () => ({ heap_size_limit: grenze, used_heap_size: 0 }); };
async function antwort(bytes, grenze, o) {
  heap(grenze);
  try { await platzFuerGanzenStand(ablage(bytes), `e6-raum-${++nr}`, o); return "angenommen"; }
  catch (e) {
    expect(/** @type {any} */ (e).code).toBe(KORREKTUR_SPEICHER);
    expect(/** @type {any} */ (e).zuGross).toBe(true);
    return "503";
  }
}

describe("Vorgabe unverändert", () => {
  it("GANZER_STAND_FAKTOR bleibt 2,1; ohne Angabe gilt er; die Handler übergeben keinen Faktor", async () => {
    expect(GANZER_STAND_FAKTOR).toBe(2.1);
    expect(FAKTOREN_VORGABE).toEqual([2.1, 2.3]);
    const grenze = 1000 * MB, bestand = Math.floor((grenze / 2.1) * 0.999);
    expect(await antwort(bestand, grenze)).toBe("angenommen");
    expect(await antwort(Math.ceil((grenze / 2.1) * 1.001), grenze)).toBe("503");
    for (const f of ["daten", "kalender"]) {
      const q = await readFile(path.join(process.cwd(), "server/funktionen", `${f}.mjs`), "utf8");
      const aufrufe = [...q.matchAll(/platzFuerGanzenStand\([^;\n]*/g)].map((m) => m[0]);
      expect(aufrufe.length, f).toBeGreaterThan(0);
      /* Genau zwei Argumente (Ablage, Raum): direkt danach schließt die Klammer; kein dritter Parameter. */
      for (const z of aufrufe) expect(z, `${f}: ohne Faktor`).toMatch(/^platzFuerGanzenStand\((store\(\)|store), [\w.]+\)/);
    }
  });
});

describe("Fenster zwischen den Schwellen", () => {
  const grenze = 2000 * MB;
  const s21 = grenze / 2.1, s23 = grenze / 2.3;
  it("unter beiden Schwellen: beide nehmen an; über beiden: beide sagen 503", async () => {
    for (const b of [1, Math.floor(s23 * 0.5), Math.floor(s23 - 1)]) {
      expect(await antwort(b, grenze), String(b)).toBe("angenommen");
      expect(await antwort(b, grenze, { faktor: 2.3 }), String(b)).toBe("angenommen");
    }
    for (const b of [Math.ceil(s21 + 1), Math.ceil(s21 * 1.5)]) {
      expect(await antwort(b, grenze), String(b)).toBe("503");
      expect(await antwort(b, grenze, { faktor: 2.3 }), String(b)).toBe("503");
    }
  });
  it("im Fenster: 2,1 nimmt an, 2,3 sagt 503 (früher, statt eines möglichen Absturzes)", async () => {
    for (const b of [Math.ceil(s23 + 2), Math.floor((s21 + s23) / 2), Math.floor(s21 - 1)]) {
      expect(await antwort(b, grenze), String(b)).toBe("angenommen");
      expect(await antwort(b, grenze, { faktor: 2.3 }), String(b)).toBe("503");
    }
  });
  it("genau an der Schwelle wird angenommen (kleiner oder gleich), ein Byte mehr nicht; unbekannte Größe wird angenommen", async () => {
    const g = 2300; // Bytes; 1000 · 2,3 = 2300
    expect(await antwort(1000, g, { faktor: 2.3 })).toBe("angenommen");
    expect(await antwort(1001, g, { faktor: 2.3 })).toBe("503");
    heap(1);
    for (const b of [0, null, undefined]) await expect(platzFuerGanzenStand(ablage(/** @type {any} */ (b)), `e6-raum-${++nr}`, { faktor: 2.3 })).resolves.toBeUndefined();
  });
  it("das Werkzeug rechnet dieselbe Entscheidung wie die Anwendung (3000 Zufallsfälle, beide Faktoren)", async () => {
    let z = 42;
    const zufall = () => { z = (z * 1664525 + 1013904223) % 4294967296; return z / 4294967296; };
    for (let i = 0; i < 3000; i++) {
      const g = Math.floor(100 * MB + zufall() * 3000 * MB), b = Math.floor(zufall() * g / 1.9);
      for (const f of FAKTOREN_VORGABE) expect(await antwort(b, g, { faktor: f }), `${b} ${g} ${f}`).toBe(angenommen(b, g, f) ? "angenommen" : "503");
    }
  }, 60000);
});

describe("Rechnung des Vergleichs", () => {
  it("Schwellen: Heapgrenze geteilt durch Faktor; das Fenster liegt dazwischen", () => {
    const e = vergleichen({ heapBytes: 1000 * MB });
    expect(e.schwellen.map((s) => [s.faktor, Math.round(s.schwelleMB * 10) / 10])).toEqual([[2.1, 476.2], [2.3, 434.8]]);
    expect(e.fenster).toEqual({ vonMB: schwelle(1000 * MB, 2.3) / MB, bisMB: schwelle(1000 * MB, 2.1) / MB });
    expect(vergleichen({ heapBytes: 1000 * MB, faktoren: [2.1] }).fenster).toBeNull();
    /* Die Größen des Rasters zeigen den Unterschied genau im Fenster. */
    const g = e.groessen.filter((x) => x.entscheidung[2.1] !== x.entscheidung[2.3]);
    expect(g.length).toBeGreaterThan(0);
    for (const x of g) { expect(x.bestandMB).toBeGreaterThan(e.fenster.vonMB); expect(x.bestandMB).toBeLessThanOrEqual(e.fenster.bisMB + 1e-9); expect(x.entscheidung[2.1]).toBe("angenommen"); }
  });
  it("Reserve am Rand: 1 − v / Faktor; negativ heißt Absturz statt Absage; kleinster Faktor v / (1 − r)", () => {
    expect(reserveAmRand(2.0, 2.1)).toBeCloseTo(0.0476, 3);
    expect(reserveAmRand(2.0, 2.3)).toBeCloseTo(0.1304, 3);
    expect(reserveAmRand(2.2, 2.1)).toBeLessThan(0);
    expect(reserveAmRand(2.2, 2.3)).toBeGreaterThan(0);
    expect(mindestFaktor(2.2, 0.05)).toBeCloseTo(2.3158, 3);
    expect(mindestFaktor(2.0, 0)).toBe(2.0);
    for (const v of [1.5, 2.0, 2.2]) for (const r of [0.01, 0.05, 0.2]) expect(reserveAmRand(v, mindestFaktor(v, r))).toBeCloseTo(r, 9);
  });
  it("Messwerte: Reserve je Faktor, Kennzeichnung unter dem Ziel, größtes Verhältnis und kleinster Faktor", () => {
    const e = vergleichen({ heapBytes: 1000 * MB, messwerte: [{ aktion: "a", bestandMB: 100, spitzeMB: 200 }, { aktion: "b", bestandMB: 100, spitzeMB: 220 }] });
    expect(e.verhaeltnisMax).toBeCloseTo(2.2, 9);
    expect(e.mindestFaktorGesamt).toBeCloseTo(2.2 / 0.95, 9);
    const [a, b] = e.messungen;
    expect(a.jeFaktor[2.1].sicher).toBe(false);    // 1 − 2,0/2,1 = 4,76 %: knapp unter dem Ziel 5 %
    expect(a.jeFaktor[2.1].reserveAmRand).toBeCloseTo(1 - 2 / 2.1, 9);
    expect(b.jeFaktor[2.1].sicher).toBe(false);
    expect(b.jeFaktor[2.3].sicher).toBe(false);    // 1 − 2,2/2,3 = 4,3 %
    expect(a.jeFaktor[2.3].sicher).toBe(true);
    expect(a.jeFaktor[2.1].entscheidung).toBe("angenommen");
  });
});

describe("Aufruf des Werkzeugs", () => {
  it("Text: Schwellen, Fenster, Tabelle; mit Messwerten die Reserve; --json ist gültiges JSON; falsche Angaben scheitern mit Meldung", async () => {
    const t = lauf(["--heap-mb", "1000"]);
    expect(t).toContain("Faktor 2.1: 476.2 MB");
    expect(t).toContain("Faktor 2.3: 434.8 MB");
    expect(t).toMatch(/Fenster.*434\.8 bis 476\.2 MB/);
    const dir = await mkdtemp(path.join(tmpdir(), "centric-e6-"));
    try {
      const d = path.join(dir, "mess.json");
      await writeFile(d, JSON.stringify([{ aktion: "probe", bestandMB: 100, spitzeMB: 215 }]));
      const m = lauf(["--heap-mb", "1000", "--messwerte", d]);
      expect(m).toContain("probe");
      expect(m).toMatch(/kleinster Faktor mit Reserve 5\.0 %: 2\.26/);
      expect(m).toContain("(!)");
      expect(JSON.parse(lauf(["--heap-mb", "1000", "--json", "--messwerte", d])).mindestFaktorGesamt).toBeCloseTo(2.15 / 0.95, 9);
      const r = spawnSync(process.execPath, ["werkzeug/speicherfaktor-vergleich.mjs", "--heap-mb", "1000", "--faktoren", "2.1,2.3"], { encoding: "utf8" });
      expect(r.status).toBe(0);
      expect(r.stdout).toContain("Faktor 2.3: 434.8 MB");
      for (const falsch of [["--heap-mb"], ["--unbekannt", "1"], ["--heap-mb", "0"], ["--heap-mb", "abc"], ["--reserve", "1"], ["--faktoren", "2.1,x"]]) {
        const f = spawnSync(process.execPath, ["werkzeug/speicherfaktor-vergleich.mjs", ...falsch], { encoding: "utf8" });
        expect(f.status, falsch.join(" ")).toBe(1);
        expect(f.stderr).toMatch(/^FEHLER: /);
      }
      await writeFile(d, JSON.stringify([{ aktion: "x", bestandMB: 0, spitzeMB: 1 }]));
      expect(() => lauf(["--heap-mb", "10", "--messwerte", d])).toThrow(/Messwerte/);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
  it("ändert nichts an Dateien, Umgebung oder Netz: nur Rechnung (keine Importe außer v8, fs, path, url)", async () => {
    const q = await readFile(path.join(process.cwd(), "werkzeug/speicherfaktor-vergleich.mjs"), "utf8");
    const importe = [...q.matchAll(/^import .* from "([^"]+)";/gm)].map((m) => m[1]).sort();
    expect(importe).toEqual(["node:fs", "node:path", "node:url", "node:v8"]);
    expect(q).not.toMatch(/writeFile|appendFile|mkdir|unlink|fetch\(|node:(http|https|net|child_process)/);
  });
});
