/* ==========================================================================
   Crystal-QA-Werkzeug (werkzeug/crystal-qa/): reine Funktionen, ohne Browser, ohne Netz.
   Geprüft: Zuordnung Referenz-ID -> CENTRIC-Ansicht vollständig und gegen src/app/navigation.js gedeckt, Matrix (Größe, Dateinamen, Filter),
   Manifest und SHA-256, PNG lesen/schreiben (alle Filterarten), Pixelvergleich mit synthetischen Mini-PNGs, Vergleichsseite
   (keine externen Ressourcen, Maskierung), Isolation der Läufe (Quelltext-Wächter).
   Aufruf: npx vitest run pruefungen/crystal-qa-werkzeug.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync, existsSync, mkdtempSync, writeFileSync, mkdirSync, rmSync, readdirSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync, crc32 } from "node:zlib";
import { NAV_KUNDE } from "../src/app/navigation.js";
import { ZUORDNUNG, ANSICHTEN, THEMEN, VIEWPORTS, MODI, zellen, bildName, bildZerlegen, filterPruefen, argumente, sha256, manifestEintrag, manifestPruefen } from "../werkzeug/crystal-qa/matrix.mjs";
import { pngLesen, pngSchreiben, bilderVergleichen } from "../werkzeug/crystal-qa/png.mjs";
import { vergleichBauen, seiteErzeugen } from "../werkzeug/crystal-qa/vergleich-bauen.mjs";

const WURZEL = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const lies = (p) => readFileSync(join(WURZEL, p), "utf8");

/** Einfarbiges Bild; punkte: [[x, y, [r,g,b,a]], …] überschreiben einzelne Pixel. */
function bild(breite, hoehe, farbe = [255, 255, 255, 255], punkte = []) {
  const daten = Buffer.alloc(breite * hoehe * 4);
  for (let i = 0; i < breite * hoehe; i++) daten.set(farbe, i * 4);
  for (const [x, y, f] of punkte) daten.set(f, (y * breite + x) * 4);
  return { breite, hoehe, daten };
}
const png = (b) => pngSchreiben(b);

describe("Zuordnung", () => {
  const ids = new Set(NAV_KUNDE.map((v) => v[0]));
  it("jede Pilotansicht hat Referenz- und IST-Seite", () => {
    expect(ANSICHTEN).toEqual(["start", "monat", "woche", "antraege", "darstellung", "nav-ausgeklappt", "nav-eingeklappt", "kopf"]);
    for (const a of ANSICHTEN) {
      const z = ZUORDNUNG.ansichten[a];
      expect(z.titel, a).toBeTruthy();
      expect(z.referenz.katalogId, a).toMatch(/^[a-z]+$/);
      expect(z.referenz.hash, a).toMatch(/^[a-z]+$/);
      expect(z.ist.kennung, a).toBeTruthy();
      expect(z.bemerkung, a).toBeTruthy();
    }
  });
  it("IST-Kennungen gibt es in der Navigation der Anwendung", () => {
    for (const a of ANSICHTEN) expect(ids.has(ZUORDNUNG.ansichten[a].ist.kennung), a).toBe(true);
  });
  it("Katalog-IDs der Referenz stehen im Paketkatalog (falls das Paket lokal liegt)", () => {
    const tsv = join(homedir(), ".local/share/centric-vertraulich/stabil/crystal/paket/CENTRIC-Crystal-1.5/ansichten.tsv");
    if (!existsSync(tsv)) return;   // Paket nur lokal vorhanden
    const katalog = new Set(readFileSync(tsv, "utf8").trim().split("\n").slice(1).map((l) => l.split("\t")[0]));
    for (const a of ANSICHTEN) expect(katalog.has(ZUORDNUNG.ansichten[a].referenz.katalogId), a).toBe(true);
  });
  it("Themen, Viewports und Modi sind vollständig beschrieben", () => {
    expect(THEMEN).toEqual(["light", "midnight"]);
    expect(VIEWPORTS).toHaveLength(6);
    expect(MODI).toEqual(["normal", "kontrast", "bewegung", "dicht"]);
    for (const v of VIEWPORTS) { const x = ZUORDNUNG.viewports[v]; expect(x.breite * x.skala).toBeGreaterThan(0); expect(x.hoehe * x.skala).toBeGreaterThan(0); }
    expect(ZUORDNUNG.viewports["zoom200-1280x800"]).toMatchObject({ breite: 640, hoehe: 400, skala: 2 });
    expect(ZUORDNUNG.modi.dicht.referenzVorhanden).toBe(false);
    for (const t of THEMEN) { expect(ZUORDNUNG.themen[t].referenz).toBeTruthy(); expect(["hell", "dunkel"]).toContain(ZUORDNUNG.themen[t].ist); }
  });
});

describe("Matrix", () => {
  it("Größe: 8 Ansichten x 2 Themen x 6 Viewports x 4 Modi; Referenz ohne Dichte", () => {
    expect(zellen()).toHaveLength(8 * 2 * 6 * 4);
    expect(zellen({ nurMitReferenz: true })).toHaveLength(8 * 2 * 6 * 3);
  });
  it("Dateinamen sind eindeutig und umkehrbar", () => {
    const namen = zellen().map((z) => bildName(z.ansicht, z.thema, z.viewport, z.modus));
    expect(new Set(namen).size).toBe(namen.length);
    for (const z of zellen()) expect(bildZerlegen(bildName(z.ansicht, z.thema, z.viewport, z.modus))).toEqual(z);
    expect(bildZerlegen("start__light__desktop-1440x900__normal.png")).toBeTruthy();
    expect(bildZerlegen("start__rot__desktop-1440x900__normal.png")).toBeNull();
    expect(bildZerlegen("manifest.json")).toBeNull();
  });
  it("Filter wirken, Unbekanntes wird gemeldet", () => {
    expect(zellen({ ansichten: ["start"], themen: ["light"], modi: ["normal"] })).toHaveLength(6);
    expect(filterPruefen({ ansichten: ["start"], modi: ["normal"] })).toEqual([]);
    expect(filterPruefen({ ansichten: ["gibtesnicht"] })).toHaveLength(1);
    expect(filterPruefen({ viewports: ["x"], themen: ["y"], modi: ["z"] })).toHaveLength(3);
  });
  it("Kommandozeile", () => {
    const a = argumente(["pfad", "--ansichten", "a,b", "--hilfe", "--aus", "x"], { ansichten: "liste", hilfe: "schalter", aus: "wert" });
    expect(a).toMatchObject({ _: ["pfad"], ansichten: ["a", "b"], hilfe: true, aus: "x", fehler: [] });
    expect(argumente(["--nein"], {}).fehler).toHaveLength(1);
    expect(argumente(["--aus"], { aus: "wert" }).fehler).toHaveLength(1);
  });
});

describe("Manifest und Hash", () => {
  it("SHA-256 und Einträge", () => {
    expect(sha256(Buffer.from("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    const p = png(bild(2, 2));
    const e = manifestEintrag({ ansicht: "start", thema: "light", viewport: "phone-hoch-390x844", modus: "normal" }, p, 2, 2);
    expect(e).toMatchObject({ datei: "start__light__phone-hoch-390x844__normal.png", breite: 2, hoehe: 2, bytes: p.length, sha256: sha256(p) });
  });
  it("Prüfung erkennt Änderung und fehlende Datei", () => {
    const p = png(bild(2, 2)), q = png(bild(2, 2, [0, 0, 0, 255]));
    const z = { ansicht: "start", thema: "light", viewport: "phone-hoch-390x844", modus: "normal" };
    const m = { bilder: [manifestEintrag(z, p, 2, 2)] };
    expect(manifestPruefen(m, () => p)).toEqual([]);
    expect(manifestPruefen(m, () => q)).toEqual([expect.stringContaining("SHA-256 weicht ab")]);
    expect(manifestPruefen(m, () => { throw new Error("weg"); })).toEqual([expect.stringContaining("fehlt")]);
  });
});

describe("PNG", () => {
  it("Schreiben und Lesen sind umkehrbar", () => {
    const b = bild(5, 3, [10, 20, 30, 255], [[2, 1, [200, 100, 50, 128]]]);
    const r = pngLesen(png(b));
    expect([r.breite, r.hoehe]).toEqual([5, 3]);
    expect(Buffer.compare(r.daten, b.daten)).toBe(0);
  });
  it("liest alle fünf Zeilenfilter (RGB, wie Chromium)", () => {
    const breite = 4, hoehe = 5, rgb = Buffer.alloc(breite * hoehe * 3);
    for (let i = 0; i < rgb.length; i++) rgb[i] = (i * 37 + (i >> 3) * 11) & 255;
    const zeile = breite * 3, roh = Buffer.alloc((zeile + 1) * hoehe);
    for (let y = 0; y < hoehe; y++) {
      const f = y % 5; roh[y * (zeile + 1)] = f;
      for (let x = 0; x < zeile; x++) {
        const a = x >= 3 ? rgb[y * zeile + x - 3] : 0, b = y > 0 ? rgb[(y - 1) * zeile + x] : 0, c = x >= 3 && y > 0 ? rgb[(y - 1) * zeile + x - 3] : 0;
        let vorher = 0;
        if (f === 1) vorher = a; else if (f === 2) vorher = b; else if (f === 3) vorher = (a + b) >> 1;
        else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); vorher = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        roh[y * (zeile + 1) + 1 + x] = (rgb[y * zeile + x] - vorher) & 255;
      }
    }
    const block = (art, inhalt) => { const k = Buffer.alloc(8); k.writeUInt32BE(inhalt.length, 0); k.write(art, 4, "latin1"); const e = Buffer.alloc(4); e.writeUInt32BE(crc32(Buffer.concat([k.subarray(4), inhalt])) >>> 0, 0); return Buffer.concat([k, inhalt, e]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(breite, 0); ihdr.writeUInt32BE(hoehe, 4); ihdr[8] = 8; ihdr[9] = 2;
    const datei = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), block("IHDR", ihdr), block("IDAT", deflateSync(roh)), block("IEND", Buffer.alloc(0))]);
    const r = pngLesen(datei);
    for (let i = 0; i < breite * hoehe; i++) { expect([...r.daten.subarray(i * 4, i * 4 + 3)]).toEqual([...rgb.subarray(i * 3, i * 3 + 3)]); expect(r.daten[i * 4 + 3]).toBe(255); }
  });
  it("weist Unbrauchbares ab", () => {
    expect(() => pngLesen(Buffer.from("kein png"))).toThrow();
    expect(() => pngLesen(Buffer.alloc(0))).toThrow();
  });
});

describe("Pixelvergleich", () => {
  it("gleiche Bilder: 0 %", () => {
    const r = bilderVergleichen(bild(4, 4), bild(4, 4));
    expect(r).toMatchObject({ prozent: 0, abweichend: 0, gleicheMasse: true });
  });
  it("ein abweichender Pixel von 16 = 6,25 %, im Differenzbild rot", () => {
    const r = bilderVergleichen(bild(4, 4), bild(4, 4, [255, 255, 255, 255], [[1, 2, [0, 0, 0, 255]]]));
    expect(r.abweichend).toBe(1);
    expect(r.prozent).toBeCloseTo(6.25, 6);
    expect([...r.diff.daten.subarray((2 * 4 + 1) * 4, (2 * 4 + 1) * 4 + 4)]).toEqual([255, 0, 0, 255]);
    const p0 = [...r.diff.daten.subarray(0, 4)];   // übereinstimmender Pixel: abgeblendetes Grau, nicht rot
    expect(p0[0]).toBe(p0[1]); expect(p0[1]).toBe(p0[2]);
  });
  it("Schwelle: kleine Farbabweichung zählt erst bei Schwelle 0", () => {
    const a = bild(3, 3, [100, 100, 100, 255]), b = bild(3, 3, [102, 100, 100, 255]);
    expect(bilderVergleichen(a, b, { schwelle: 0.1 }).abweichend).toBe(0);
    expect(bilderVergleichen(a, b, { schwelle: 0 }).abweichend).toBe(9);
    const c = bild(3, 3, [200, 100, 100, 255]);
    expect(bilderVergleichen(a, c, { schwelle: 0.1 }).abweichend).toBe(9);
  });
  it("Alpha wird gegen Weiß gemischt", () => {
    expect(bilderVergleichen(bild(2, 2, [255, 0, 0, 0]), bild(2, 2, [0, 255, 0, 0])).abweichend).toBe(0);
  });
  it("verschiedene Maße: nur einseitige Fläche zählt als Abweichung", () => {
    const r = bilderVergleichen(bild(4, 4), bild(4, 2));
    expect(r).toMatchObject({ breite: 4, hoehe: 4, abweichend: 8, einseitig: 8, gleicheMasse: false });
    expect(r.prozent).toBeCloseTo(50, 6);
  });
  it("Symmetrie der Kennzahl", () => {
    const a = bild(6, 6, [255, 255, 255, 255], [[0, 0, [0, 0, 255, 255]], [5, 5, [0, 0, 0, 255]]]), b = bild(6, 6);
    expect(bilderVergleichen(a, b).prozent).toBe(bilderVergleichen(b, a).prozent);
  });
});

describe("Vergleichsseite", () => {
  const name = "start__light__desktop-1440x900__normal.png", name2 = "start__midnight__desktop-1440x900__dicht.png";
  function bauen(titel) {
    const w = mkdtempSync(join(tmpdir(), "crystal-qa-test-"));
    for (const u of ["ref", "ist"]) mkdirSync(join(w, u));
    writeFileSync(join(w, "ref", name), png(bild(4, 4)));
    writeFileSync(join(w, "ist", name), png(bild(4, 4, [255, 255, 255, 255], [[0, 0, [0, 0, 0, 255]]])));
    writeFileSync(join(w, "ist", name2), png(bild(4, 4)));   // ohne Referenz (Modus dicht)
    const z = vergleichBauen({ refOrdner: join(w, "ref"), istOrdner: join(w, "ist"), aus: join(w, "aus"), titel });
    return { w, z };
  }
  it("erzeugt Differenzbild, Kennzahl und Seite", () => {
    const { w, z } = bauen("Test");
    try {
      expect(z).toMatchObject({ zellen: 2, verglichen: 1, ohneReferenz: 1, ohneBild: 0, fehler: 0, ab5: 1 });
      expect(z.maximumProzent).toBeCloseTo(6.25, 6);
      expect(readdirSync(join(w, "aus", "diff"))).toEqual([name]);
      expect(pngLesen(readFileSync(join(w, "aus", "diff", name))).breite).toBe(4);
      const html = readFileSync(join(w, "aus", "index.html"), "utf8");
      expect(html).toContain(name); expect(html).toContain("Differenz");
      // keine externen Ressourcen: kein http(s):// in src/href/url(), kein Skript von außen
      expect(html).not.toMatch(/(src|href)\s*=\s*["']?(https?:)?\/\//i);
      expect(html).not.toMatch(/url\(\s*["']?https?:/i);
      expect(html).not.toMatch(/@import/);
    } finally { rmSync(w, { recursive: true, force: true }); }
  });
  it("maskiert den Titel (kein eingeschleustes Skript)", () => {
    const h = seiteErzeugen({ titel: "<script>alert(1)</script>", schwelle: 0.1, refManifest: null, istManifest: null, zellen: [] });
    expect(h).not.toContain("<script>alert(1)</script>");
    expect(h).toContain("&lt;script&gt;");
    const h2 = seiteErzeugen({ titel: "t", schwelle: 0.1, refManifest: null, istManifest: null, zellen: [{ id: 0, datei: "x</script><b>", ansicht: "start", thema: "light", viewport: "desktop-1440x900", modus: "normal", fehler: "</script>" }] });
    expect(h2.split("</script>").length).toBe(2);   // genau ein schließendes Skript-Tag der Seite selbst
  });
});

describe("Isolation der Werkzeuge (Quelltext-Wächter)", () => {
  it("Chromium nur mit Loopback-Auflösung; ist-bilder läuft über werkzeug/isoliert.sh unter flock/nice", () => {
    expect(lies("werkzeug/crystal-qa/gemeinsam.mjs")).toContain('"--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"');
    const ist = lies("werkzeug/crystal-qa/ist-bilder.mjs");
    expect(ist).toContain("werkzeug/isoliert.sh");
    expect(ist).toContain("unterSperre(");
    expect(lies("werkzeug/crystal-qa/gemeinsam.mjs")).toMatch(/flock.*-s.*SPERRDATEI.*nice.*-n.*19/s);
    for (const d of ["ist-lauf.mjs", "testumgebung.mjs", "referenz-bilder.mjs", "bedienung.mjs", "vorschau-einrichten.mjs", "vorschau-dienste.mjs"]) {
      const q = lies("werkzeug/crystal-qa/" + d);
      expect(q, d).not.toMatch(/\bchromium\.launch\(\s*\)/);
      expect(q, d).not.toMatch(/https?:\/\/(?!127\.0\.0\.1|\$\{)/);
    }
  });
  it("Server binden nur an 127.0.0.1", () => {
    expect(lies("werkzeug/crystal-qa/gemeinsam.mjs")).toContain('server.listen(port, "127.0.0.1"');
    expect(lies("werkzeug/crystal-qa/testumgebung.mjs")).toContain('CENTRIC_LAUSCHADRESSE: "127.0.0.1"');
  });
  it("Skripte sind ausführbar benannt und rühren keine geschützten Pfade an", () => {
    for (const d of ["vorschau-starten.sh", "vorschau-beenden.sh"]) {
      const q = lies("werkzeug/crystal-qa/" + d);
      expect(q, d).not.toMatch(/\b(docker|git push|ssh|scp|rsync)\b/);
      expect(q, d).not.toMatch(/\b(deploy\/|Dockerfile|\.github\/workflows|tor\/)/);
    }
  });
});
