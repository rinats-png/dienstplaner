// WEBSITE-SEO: canonical, og:url, sitemap, noindex der Fehlerseite und Datenauszeichnung im gebauten Ergebnis.
import { describe, it, expect } from "vitest";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pythonFinden, bauModus, PYTHON_FEHLT_TEXT, websiteBauen, seitenDateien, sitemapSeiten } from "../e2e/website.mjs";

const MODUS = bauModus(pythonFinden());
const bauprobe = MODUS === "lauf" ? it
  : MODUS === "fehler" ? (name) => it(name, () => { throw new Error(PYTHON_FEHLT_TEXT); })
    : it.skip;
const BASIS = "https://centric-dienstplanung.de";
const adresse = (f) => (f === "index.html" ? `${BASIS}/` : `${BASIS}/${f}`);

describe("website-seo: Kopfangaben im Bau", () => {
  bauprobe("canonical = og:url = Sitemap-Adresse je Seite; 404 und Beispielseite mit noindex, ohne Sitemap-Eintrag; WebSite-Auszeichnung nur auf der Startseite", () => {
    const wurzel = websiteBauen(pythonFinden());
    try {
      const karte = readFileSync(join(wurzel, "sitemap.xml"), "utf8");
      expect(sitemapSeiten(wurzel)).toEqual(seitenDateien(wurzel).filter((f) => f !== "404.html" && f !== "demo.html"));
      for (const f of seitenDateien(wurzel)) {
        const html = readFileSync(join(wurzel, f), "utf8");
        const canonical = [...html.matchAll(/<link rel="canonical" href="([^"]*)">/g)].map((m) => m[1]);
        const og = [...html.matchAll(/<meta property="og:url" content="([^"]*)">/g)].map((m) => m[1]);
        const daten = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
        const noindex = html.includes('<meta name="robots" content="noindex">');
        if (f === "404.html" || f === "demo.html") {
          expect(karte, `${f} steht nicht in der Sitemap`).not.toContain(f);
          expect([canonical, og, noindex]).toEqual([[], [], true]);
        } else {
          expect([canonical, og, noindex], f).toEqual([[adresse(f)], [adresse(f)], false]);
          expect(karte, f).toContain(`<loc>${adresse(f)}</loc>`);
        }
        expect(daten, f).toEqual(f === "index.html"
          ? [{ "@context": "https://schema.org", "@type": "WebSite", name: "CENTRIC", url: `${BASIS}/`, inLanguage: "de" }]
          : []);
      }
    } finally {
      rmSync(wurzel, { recursive: true, force: true });
    }
  });
});
