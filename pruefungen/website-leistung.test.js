// W7 (Stabilisierung): Leistungs- und Kopfangaben der gebauten Website, lokal gemessen, nichts veröffentlicht.
// Hält den heutigen guten Stand fest (Messung 15.12.2026: größte Seite 59 KB, Stil 48 KB, Skript 22 KB, Schrift 30 KB; die
// Startseite komprimiert rund 11 KB): ein einziges blockierendes Skript (thema.js, gegen das Aufblitzen des Themas), alle
// übrigen Skripte aufgeschoben, keine fremden Adressen für Unterressourcen, Schrift mit font-display, Bilder mit Größe,
// je Seite ein Titel, eine Beschreibung und genau eine h1. Die Grenzen liegen knapp über dem Ist, nicht darüber hinaus.
import { describe, it, expect } from "vitest";
import { readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { pythonFinden, bauModus, PYTHON_FEHLT_TEXT, websiteBauen, seitenDateien } from "../e2e/website.mjs";

const MODUS = bauModus(pythonFinden());
const bauprobe = MODUS === "lauf" ? it
  : MODUS === "fehler" ? (name) => it(name, () => { throw new Error(PYTHON_FEHLT_TEXT); })
    : it.skip;
const KB = 1024;
/* W-WEB-03: +danke.html (~9 KB), Consent-UI in crystal.css (~4 KB) und Datenschutzabgleich; Grenzen eng über dem Ist (69 KB / 429 KB). */
/* W-KI-02B: +0.7 KB durch ehrlichen Gemini-/55-Tage-/DPA-Hinweis auf 5 Seiten (443060 B = 432.68 KB); Grenze eng auf 440 KB. */
/* W26-08 (B-04): +0.6 KB (451126 B = 440.55 KB) durch Regelbesteuerung/19-%-USt-/netto-Hinweise auf 5 Seiten; Grenze eng auf 442 KB. */
const GRENZE = { seite: 80 * KB, stil: 70 * KB, skript: 32 * KB, schrift: 40 * KB, startseiteGz: 16 * KB, gesamt: 442 * KB };

describe("website-leistung: Gewicht und Kopfangaben im Bau", () => {
  bauprobe("Größen innerhalb der Grenzen; Startseite komprimiert klein", () => {
    const wurzel = websiteBauen(pythonFinden());
    try {
      let gesamt = 0;
      for (const f of seitenDateien(wurzel)) {
        const n = statSync(join(wurzel, f)).size;
        gesamt += n;
        expect(n, `${f} ${n} Byte`).toBeLessThan(GRENZE.seite);
      }
      const gross = (rel, grenze) => { const n = statSync(join(wurzel, rel)).size; gesamt += n; expect(n, `${rel} ${n} Byte`).toBeLessThan(grenze); };
      gross("assets/style.css", GRENZE.stil);
      gross("assets/optik.css", 12 * KB);
      gross("assets/site.js", GRENZE.skript);
      gross("assets/optik.js", 12 * KB);
      gross("assets/thema.js", 4 * KB);
      gross("assets/fonts/Geist.woff2", GRENZE.schrift);
      expect(gesamt, `gesamt ${gesamt} Byte`).toBeLessThan(GRENZE.gesamt);
      expect(gzipSync(readFileSync(join(wurzel, "index.html"))).length).toBeLessThan(GRENZE.startseiteGz);
    } finally {
      rmSync(wurzel, { recursive: true, force: true });
    }
  });

  bauprobe("je Seite: ein blockierendes Skript (thema.js), keine fremde Unterressource, Bilder mit Größe, Titel, Beschreibung, genau eine h1", () => {
    const wurzel = websiteBauen(pythonFinden());
    try {
      const titel = new Set();
      for (const f of seitenDateien(wurzel)) {
        const html = readFileSync(join(wurzel, f), "utf8");
        const skripte = [...html.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1]).filter((a) => /\bsrc="/.test(a));
        const blockierend = skripte.filter((a) => !/\b(defer|async)\b/.test(a) && !/type="module"/.test(a)).map((a) => /src="([^"]*)"/.exec(a)[1]);
        expect(blockierend, `${f}: blockierende Skripte`).toEqual([f === "404.html" ? "/assets/thema.js" : "assets/thema.js"]);
        for (const m of html.matchAll(/<(?:script|link|img|source)\b[^>]*?\b(?:src|href)="([^"]*)"/g)) {
          const ziel = m[1];
          if (/<link\b[^>]*rel="(?:canonical|alternate)"/.test(m[0])) continue;
          expect(/^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(ziel) && !/^data:/.test(ziel) ? ziel : "", `${f}: fremde Unterressource`).toBe("");
        }
        for (const m of html.matchAll(/<img\b[^>]*>/g)) {
          expect(m[0], `${f}: Bild ohne alt`).toMatch(/\balt="/);
          expect(m[0], `${f}: Bild ohne Breite und Höhe`).toMatch(/\bwidth="[\d.]+"[^>]*\bheight="[\d.]+"/);
        }
        const t = /<title>([^<]+)<\/title>/.exec(html);
        expect(t, `${f}: Titel`).not.toBeNull();
        expect(t[1].length, `${f}: Titel`).toBeLessThanOrEqual(70);
        expect(titel.has(t[1]), `${f}: Titel doppelt`).toBe(false);
        titel.add(t[1]);
        const d = /<meta name="description" content="([^"]*)">/.exec(html);
        expect(d, `${f}: Beschreibung`).not.toBeNull();
        expect(d[1].length, `${f}: Beschreibung`).toBeGreaterThan(20);
        expect(d[1].length, `${f}: Beschreibung`).toBeLessThanOrEqual(300);
        expect([...html.matchAll(/<h1[\s>]/g)].length, `${f}: h1`).toBe(1);
        expect(html, `${f}: Sprache`).toMatch(/<html lang="de"/);
        expect(html, `${f}: Viewport`).toContain('<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">');
      }
      const css = readFileSync(join(wurzel, "assets", "style.css"), "utf8");
      const faces = css.match(/@font-face\s*\{[^}]*\}/g) || [];
      expect(faces.length).toBeGreaterThan(0);
      for (const z of faces) expect(z).toMatch(/font-display:\s*swap/);
      expect(/url\(\s*['"]?(?:https?:)?\/\//.test(css), "Stil lädt nichts von fremden Adressen").toBe(false);
    } finally {
      rmSync(wurzel, { recursive: true, force: true });
    }
  });
});
