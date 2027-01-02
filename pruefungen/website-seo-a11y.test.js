// W69-WEBSITE-SEO-UND-A11Y: Technische Produktionsreife (SEO, Social, Links, A11y, Kontaktformular, CSP)
// auf allen 17 gebauten Seiten (Standard & --tarifvorschau) ohne Browser/Playwright.
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pythonFinden, bauModus, PYTHON_FEHLT_TEXT } from "../e2e/website.mjs";

const WURZEL = resolve(import.meta.dirname, "..");
const WEBSITE = join(WURZEL, "website");
const PY = pythonFinden();
const MODUS = bauModus(PY);
const bauprobe = MODUS === "lauf" ? it
  : MODUS === "fehler" ? (name) => it(name, () => { throw new Error(PYTHON_FEHLT_TEXT); })
    : it.skip;

const BASIS = "https://centric-dienstplanung.de";

function baue(args = [], extraEnv = {}) {
  const out = mkdtempSync(join(tmpdir(), "web-seo-a11y-"));
  const env = { ...process.env, CENTRIC_OUT: out, PYTHONDONTWRITEBYTECODE: "1", ...extraEnv };
  delete env.CENTRIC_APP;
  delete env.CENTRIC_WEBSITE;
  const r = spawnSync(PY, ["-B", "-I", join(WEBSITE, "build.py"), ...args], { env, encoding: "utf8" });
  if (r.status !== 0) {
    rmSync(out, { recursive: true, force: true });
    throw new Error(`build.py fehlgeschlagen (rc=${r.status}): ${r.stderr}`);
  }
  return out;
}

function htmlDateien(dir) {
  return readdirSync(dir).filter((f) => f.endsWith(".html")).sort();
}

function metaInhalt(html, attr, key) {
  const re = new RegExp(`<meta\\s+[^>]*${attr}="${key}"[^>]*content="([^"]*)"`, "i");
  const m = re.exec(html);
  return m ? m[1] : null;
}

function pruefeBau(dir, { vorschauErwartet = false } = {}) {
  const seiten = htmlDateien(dir);
  expect(seiten.length).toBe(17);

  const idsJeSeite = new Map();
  for (const f of seiten) {
    const html = readFileSync(join(dir, f), "utf8");
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
    idsJeSeite.set(f, new Set(ids));
  }

  const sitemap = readFileSync(join(dir, "sitemap.xml"), "utf8");
  const robots = readFileSync(join(dir, "robots.txt"), "utf8");
  expect(robots).toContain("Allow: /");
  expect(robots).toContain(`Sitemap: ${BASIS}/sitemap.xml`);

  for (const f of seiten) {
    const html = readFileSync(join(dir, f), "utf8");
    const noindex = f === "404.html" || f === "demo.html" || f === "danke.html";

    // Sprache, Viewport, Titel, Beschreibung
    expect(html, `${f}: lang=de`).toContain('<html lang="de">');
    expect(metaInhalt(html, "name", "viewport"), `${f}: viewport`).toContain("width=device-width");
    const title = (/<title>([^<]+)<\/title>/.exec(html) || [])[1]?.trim() || "";
    expect(title.length, `${f}: title`).toBeGreaterThanOrEqual(10);
    const desc = metaInhalt(html, "name", "description") || "";
    expect(desc.length, `${f}: description`).toBeGreaterThanOrEqual(20);

    // OpenGraph & Twitter Card (keine erfundenen Bilder/Handles)
    expect(metaInhalt(html, "property", "og:title"), `${f}: og:title`).toBe(title);
    expect(metaInhalt(html, "property", "og:description"), `${f}: og:description`).toBe(desc);
    expect(metaInhalt(html, "property", "og:type"), `${f}: og:type`).toBe("website");
    expect(metaInhalt(html, "property", "og:locale"), `${f}: og:locale`).toBe("de_DE");
    expect(metaInhalt(html, "property", "og:site_name"), `${f}: og:site_name`).toBe("CENTRIC");
    expect(metaInhalt(html, "name", "twitter:card"), `${f}: twitter:card`).toBe("summary_large_image");
    expect(metaInhalt(html, "property", "og:image"), `${f}: og:image`).toBe(`${BASIS}/assets/vorschau.png`);
    expect(metaInhalt(html, "property", "og:image:width"), `${f}: og:image:width`).toBe("1200");
    expect(metaInhalt(html, "property", "og:image:height"), `${f}: og:image:height`).toBe("630");
    expect(metaInhalt(html, "property", "og:image:alt"), `${f}: og:image:alt`).toBe("CENTRIC — Dienstplanung für rotierende Schichtbetriebe");
    expect(metaInhalt(html, "name", "twitter:image"), `${f}: twitter:image`).toBe(`${BASIS}/assets/vorschau.png`);
    expect(metaInhalt(html, "name", "twitter:image:alt"), `${f}: twitter:image:alt`).toBe("CENTRIC — Dienstplanung für rotierende Schichtbetriebe");
    expect(metaInhalt(html, "name", "twitter:title"), `${f}: twitter:title`).toBe(title);
    expect(metaInhalt(html, "name", "twitter:description"), `${f}: twitter:description`).toBe(desc);

    // Canonical / Sitemap / noindex
    const sollUrl = f === "index.html" ? `${BASIS}/` : `${BASIS}/${f}`;
    if (noindex) {
      expect(metaInhalt(html, "name", "robots"), `${f}: noindex`).toBe(f === "danke.html" ? "noindex, follow" : "noindex");
      expect(sitemap, `${f}: nicht in sitemap`).not.toContain(f);
    } else {
      expect(html, `${f}: canonical`).toContain(`<link rel="canonical" href="${sollUrl}">`);
      expect(metaInhalt(html, "property", "og:url"), `${f}: og:url`).toBe(sollUrl);
      expect(sitemap, `${f}: in sitemap`).toContain(`<loc>${sollUrl}</loc>`);
    }

    // JSON-LD: nur belegtes WebSite-Schema auf index.html, keine erfundenen Bewertungen/Preise
    const ldMatches = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    if (f === "index.html") {
      expect(ldMatches.length).toBe(1);
      const ld = JSON.parse(ldMatches[0][1]);
      expect(ld).toEqual({
        "@context": "https://schema.org", "@type": "WebSite", name: "CENTRIC", url: `${BASIS}/`, inLanguage: "de",
      });
    } else {
      expect(ldMatches.length, `${f}: unerwartetes JSON-LD`).toBe(0);
    }

    // Doppelte IDs & ARIA-Referenzen
    const idList = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
    const idSet = idsJeSeite.get(f);
    expect(idList.length, `${f}: doppelte IDs`).toBe(idSet.size);
    for (const m of html.matchAll(/\b(aria-labelledby|aria-describedby|aria-controls)="([^"]+)"/g)) {
      for (const ref of m[2].split(/\s+/).filter(Boolean)) {
        expect(idSet.has(ref), `${f}: ${m[1]} verweist auf fehlende ID ${ref}`).toBe(true);
      }
    }

    // Landmarks, Skip-Link, eindeutige Regions-/Nav-Namen
    expect(html, `${f}: skip-link`).toContain('href="#inhalt"');
    expect(html, `${f}: main`).toContain('<main id="inhalt" tabindex="-1">');
    expect(html, `${f}: header`).toContain("<header");
    expect(html, `${f}: footer`).toContain("<footer");
    const regionLabels = [...html.matchAll(/<[^>]+role="region"[^>]*aria-label="([^"]+)"/g)].map((m) => m[1]);
    expect(regionLabels.length, `${f}: doppelte region aria-labels`).toBe(new Set(regionLabels).size);
    const navLabels = [...html.matchAll(/<nav[^>]*aria-label="([^"]+)"/g)].map((m) => m[1]);
    expect(navLabels.length, `${f}: doppelte nav aria-labels`).toBe(new Set(navLabels).size);

    // Überschriften-Hierarchie (genau ein h1, keine Sprünge, keine leeren Überschriften)
    const hs = [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/g)].map((m) => ({
      lvl: Number(m[1]), txt: m[2].replace(/<[^>]+>/g, "").trim(),
    }));
    expect(hs.filter((h) => h.lvl === 1).length, `${f}: h1-Anzahl`).toBe(1);
    for (const h of hs) expect(h.txt.length, `${f}: leere Überschrift h${h.lvl}`).toBeGreaterThan(0);
    for (let i = 1; i < hs.length; i++) {
      expect(hs[i].lvl, `${f}: Überschriftensprung h${hs[i - 1].lvl}->h${hs[i].lvl}`).toBeLessThanOrEqual(hs[i - 1].lvl + 1);
    }

    // Bilder alt & keine unbeschrifteten SVGs
    for (const m of html.matchAll(/<img\b[^>]*>/g)) {
      expect(/\balt="/.test(m[0]), `${f}: img ohne alt`).toBe(true);
    }
    for (const m of html.matchAll(/<svg\b[^>]*>([\s\S]*?)<\/svg>/g)) {
      const open = m[0].slice(0, m[0].indexOf(">") + 1);
      const ok = /aria-hidden="true"/.test(open) || /aria-label="/.test(open)
        || /aria-labelledby="/.test(open) || /<title>/.test(m[1]);
      expect(ok, `${f}: SVG ohne Zugänglichkeitsangabe`).toBe(true);
    }

    // Interne Links & Anker
    for (const m of html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>/g)) {
      const href = m[1];
      if (/^(https?:|mailto:|tel:)/.test(href)) continue;
      const [rawBase, frag] = href.split("#");
      const baseRoh = rawBase.split("?")[0];
      const base = f === "404.html" ? baseRoh.replace(/^\/+/, "") : baseRoh;
      const target = base || f;
      expect(idsJeSeite.has(target), `${f}: toter interner Link ${href}`).toBe(true);
      if (frag) expect(idsJeSeite.get(target).has(frag), `${f}: toter Anker ${href}`).toBe(true);
    }

    // CSP-Kompatibilität: keine Inline-Skripte, keine Inline-Events, keine Inline-Styles, keine see-*.webp
    const inlineScripts = [...html.matchAll(/<script\b([^>]*)>/g)]
      .filter((m) => !/\bsrc=/.test(m[1]) && !/application\/ld\+json/.test(m[1]));
    expect(inlineScripts.length, `${f}: Inline-Script`).toBe(0);
    expect(/\son[a-z]+="/i.test(html), `${f}: Inline-Event`).toBe(false);
    expect(/\sstyle="/i.test(html), `${f}: Inline-Style`).toBe(false);
    expect(/see-[a-z0-9_-]*\.webp/i.test(html), `${f}: see-webp`).toBe(false);
  }

  const impressum = readFileSync(join(dir, "impressum.html"), "utf8");
  expect(impressum).not.toContain("Umsatzsteuer-Identifikationsnummer (§ 27a UStG):");
  expect(impressum).not.toContain("Wirtschafts-Identifikationsnummer (§ 139c AO):");
  for (const verboten of [
    /in\s+Beantragung/i,
    /Betreiberentscheidung/i,
    /noch\s+nicht\s+zugeteilt/i,
    /Steuernummer/i,
    /Steuer-ID/i,
    /Gläubiger-ID/i,
    /Platzhalter/i,
    /\bTODO\b/i,
    /XXX/i,
  ]) {
    expect(impressum, `impressum.html verbotenes B-04-Muster ${verboten}`).not.toMatch(verboten);
  }

  const preise = readFileSync(join(dir, "preise.html"), "utf8");
  expect(preise.includes('id="tarifstruktur-vorschau"')).toBe(vorschauErwartet);
  const css = readFileSync(join(dir, "assets", "style.css"), "utf8");
  expect(css).toContain("@media (min-width:601px){.rechner-ein{padding:24px 0}}");
  expect(css).toContain(".feld{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;min-width:0}");
  expect(css).toContain("fieldset.feld{border:0;margin:0;padding:0;min-width:0}");
  expect(css).toContain(".rechner-ein{grid-template-columns:minmax(0,1fr);padding:8px 0 24px;gap:0}");
  expect(css).toContain(".ra-zeilen dt{color:var(--text-dim);min-width:0;overflow-wrap:anywhere}");
  expect(css).toContain(".rechner-aus .btn,.individual-band .btn,.tf-sp .btn,.vorschau-karte .btn{white-space:normal;padding-block:8px;max-width:100%}");
  expect(css).toContain(".ring-lab{grid-column:1;grid-row:1;min-height:0;min-width:0;overflow-wrap:break-word}");
  expect(css).toContain(".rechner-ein>.feld:not(.ringfeld):not(.feld-voll){padding-top:16px}");
  const optikCss = readFileSync(join(dir, "assets", "optik.css"), "utf8");
  expect(optikCss).toContain("@media (min-width:601px) and (max-width:900px){.rechner-ein{");
}

describe("website-seo-a11y: Produktionsreife über alle 17 Seiten", () => {
  bauprobe("Standard-Bau erfüllt SEO-, Social-, Link-, A11y- und strikte CSP-Regeln", () => {
    const dir = baue();
    try {
      pruefeBau(dir, { vorschauErwartet: false });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  bauprobe("Tarifvorschau-Bau (--tarifvorschau) erfüllt SEO-, Social-, Link-, A11y- und strikte CSP-Regeln", () => {
    const dir = baue(["--tarifvorschau"]);
    try {
      pruefeBau(dir, { vorschauErwartet: true });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  bauprobe("Kontaktformular (mailto & server) bietet Validierung, DSGVO-Hinweis, Label und Live-Status", () => {
    for (const weg of ["mailto", "server"]) {
      const dir = baue([], { CENTRIC_WEBSITE_KONTAKT: weg });
      try {
        const html = readFileSync(join(dir, "kontakt.html"), "utf8");
        const mForm = /<form\b[\s\S]*?<\/form>/.exec(html);
        expect(mForm, `${weg}: form`).not.toBeNull();
        const form = mForm[0];
        expect(form, `${weg}: novalidate`).toContain("novalidate");
        expect(form, `${weg}: datenschutz`).toMatch(/href="datenschutz\.html(?:#kontakt)?"/);
        if (form.includes('href="datenschutz.html#kontakt"')) {
          expect(readFileSync(join(dir, "datenschutz.html"), "utf8"), `${weg}: Anker #kontakt`).toContain('id="kontakt"');
        }
        expect(form, `${weg}: role=status`).toContain('role="status"');
        expect(form, `${weg}: required`).toContain("required");
        expect(form, `${weg}: noscript`).toContain("<noscript>");
        if (weg === "mailto") {
          for (const art of ["vorfuehrung", "testzugang", "angebot", "av", "support"]) {
            expect(form, `mailto: data-anliegen="${art}"`).toContain(`data-anliegen="${art}"`);
          }
          const siteJs = readFileSync(join(dir, "assets", "site.js"), "utf8");
          expect(siteJs, "mailto: hashchange").toMatch(/addEventListener\("hashchange",\s*anliegenWaehlen\)/);
          for (const h of ["#av", "#support", "#demo"]) {
            expect(siteJs, `mailto: ${h}`).toContain(`"${h}"`);
          }
        }
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  bauprobe("B-04 Impressum-Parität weist alle 9 verbotenen Platzhalter-/Kennungsmuster fail-closed ab", () => {
    const tmpJson = mkdtempSync(join(tmpdir(), "web-b04-imp-"));
    const out = mkdtempSync(join(tmpdir(), "web-b04-out-"));
    try {
      const env = { ...process.env, CENTRIC_OUT: out, PYTHONDONTWRITEBYTECODE: "1" };
      delete env.CENTRIC_APP;
      delete env.CENTRIC_WEBSITE;
      for (const verbotenWert of [
        "in Beantragung",
        "Betreiberentscheidung offen",
        "noch nicht zugeteilt",
        "Steuernummer folgt",
        "Steuer-ID folgt",
        "Gläubiger-ID folgt",
        "Platzhalter",
        "TODO",
        "CENTRIC XXX",
      ]) {
        const badPfad = join(tmpJson, "bad.json");
        writeFileSync(badPfad, JSON.stringify({
          ok: true,
          impressum: {
            rechtsform: verbotenWert,
          },
        }), "utf8");
        const rBad = spawnSync(PY, ["-B", "-I", join(WEBSITE, "build.py"), "--impressum-api-json", badPfad], {
          env,
          cwd: tmpdir(),
          encoding: "utf8",
        });
        expect(rBad.status, `Muster muss abgewiesen werden: ${verbotenWert}`).not.toBe(0);
        expect(rBad.stderr).toContain("rechtsform");
      }
    } finally {
      rmSync(tmpJson, { recursive: true, force: true });
      rmSync(out, { recursive: true, force: true });
    }
  });
});
