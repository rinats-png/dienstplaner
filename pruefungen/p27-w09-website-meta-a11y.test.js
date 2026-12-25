// P27-W09 (ID 01.01/01.02/01.04): Jede Seite mit og:image trägt ein nicht-leeres og:image:alt.
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pythonFinden, bauModus, PYTHON_FEHLT_TEXT, WEBSITE_QUELLE } from "../e2e/website.mjs";

const WURZEL = resolve(import.meta.dirname, "..");
const PY = pythonFinden();
const MODUS = bauModus(PY);
const bauprobe = MODUS === "lauf" ? it
  : MODUS === "fehler" ? (name) => it(name, () => { throw new Error(PYTHON_FEHLT_TEXT); })
    : it.skip;

const SOLL_ALT = "CENTRIC — Dienstplanung für rotierende Schichtbetriebe";

function metaInhalte(html, attr, key) {
  const kopf = (html.match(/<head>([\s\S]*?)<\/head>/i) ?? ["", html])[1];
  const tags = [...kopf.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
  return tags
    .filter((tag) => new RegExp(`\\b${attr}="${key}"`, "i").test(tag))
    .map((tag) => {
      const m = tag.match(/\bcontent="([^"]*)"/i);
      return m ? m[1] : "";
    });
}

function baue(args = []) {
  const out = mkdtempSync(join(tmpdir(), "p27-w09-meta-"));
  const env = { ...process.env, CENTRIC_OUT: out, PYTHONDONTWRITEBYTECODE: "1" };
  delete env.CENTRIC_APP;
  delete env.CENTRIC_WEBSITE;
  const r = spawnSync(PY, ["-B", "-I", join(WEBSITE_QUELLE, "build.py"), ...args], { env, encoding: "utf8" });
  if (r.status !== 0) {
    rmSync(out, { recursive: true, force: true });
    throw new Error(`build.py fehlgeschlagen (rc=${r.status}): ${r.stderr}`);
  }
  return out;
}

describe("p27-w09: og:image:alt auf allen Seiten mit og:image", () => {
  it("Quell-Templates (website/build.py und index.html) setzen og:image:alt nicht mehr nur für index.html", () => {
    const buildPy = readFileSync(join(WEBSITE_QUELLE, "build.py"), "utf8");
    const layoutBlock = buildPy.match(/def layout\([\s\S]*?\n# Bausteine/);
    expect(layoutBlock, "layout() in website/build.py").not.toBeNull();
    const kopfExtra = layoutBlock[0].match(/kopf_meta_extra = \(([\s\S]*?)\)/);
    expect(kopfExtra, "kopf_meta_extra").not.toBeNull();
    expect(kopfExtra[1], "og:image:alt darf nicht an index.html gebunden sein").not.toContain("og:image:alt");
    const ogBlock = layoutBlock[0].match(/<meta property="og:image"[\s\S]*?<meta name="twitter:card"/);
    expect(ogBlock, "og:image-Block in layout()").not.toBeNull();
    expect(ogBlock[0]).toContain(`<meta property="og:image:alt" content="${SOLL_ALT}">`);

    const appIndex = readFileSync(join(WURZEL, "index.html"), "utf8");
    expect(metaInhalte(appIndex, "property", "og:image").length).toBeGreaterThan(0);
    const appAlts = metaInhalte(appIndex, "property", "og:image:alt");
    expect(appAlts.length).toBe(1);
    expect(appAlts[0].trim().length).toBeGreaterThan(0);
  });

  bauprobe("alle gebauten Seiten (Standard-Bau) mit og:image haben genau ein nicht-leeres og:image:alt", () => {
    const out = baue();
    try {
      const seiten = readdirSync(out).filter((f) => f.endsWith(".html")).sort();
      expect(seiten.length).toBe(17);
      let mitOgImage = 0;
      for (const f of seiten) {
        const html = readFileSync(join(out, f), "utf8");
        const ogImages = metaInhalte(html, "property", "og:image");
        if (ogImages.length === 0) continue;
        mitOgImage++;
        const ogAlts = metaInhalte(html, "property", "og:image:alt");
        expect(ogAlts.length, `${f}: genau ein og:image:alt`).toBe(1);
        expect(ogAlts[0].trim(), `${f}: nicht-leeres og:image:alt`).toBe(SOLL_ALT);
      }
      expect(mitOgImage).toBe(17);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  bauprobe("alle gebauten Seiten (--tarifvorschau) mit og:image haben genau ein nicht-leeres og:image:alt", () => {
    const out = baue(["--tarifvorschau"]);
    try {
      const seiten = readdirSync(out).filter((f) => f.endsWith(".html")).sort();
      expect(seiten.length).toBe(17);
      let mitOgImage = 0;
      for (const f of seiten) {
        const html = readFileSync(join(out, f), "utf8");
        const ogImages = metaInhalte(html, "property", "og:image");
        if (ogImages.length === 0) continue;
        mitOgImage++;
        const ogAlts = metaInhalte(html, "property", "og:image:alt");
        expect(ogAlts.length, `${f}: genau ein og:image:alt`).toBe(1);
        expect(ogAlts[0].trim(), `${f}: nicht-leeres og:image:alt`).toBe(SOLL_ALT);
      }
      expect(mitOgImage).toBe(17);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
