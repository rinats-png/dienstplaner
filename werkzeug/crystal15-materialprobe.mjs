/* global document, getComputedStyle */
/* ==========================================================================
   CENTRIC Crystal 1.5 — Isoliertes Material-Transparenz-Testwerkzeug (§ 16)

   Misst anhand ECHTER gerenderter PNG-Pixel (reiner Node-zlib-PNG-Decoder,
   0 neue Abhängigkeiten):
   - Durchscheinen-Delta (MAE RGB zwischen Basis-Hintergrund und kontrast-
     reichem Muster hinter der Glasfläche; ~0 = deckender Blocker)
   - Unschärfe-Gradient (Kantenenergie hinter Glas / freie Referenzkante)
   - Kanten-Differenz (Abschwächung von Schachbrett-Kanten durch Blur)
   - Unterschied zwischen dezent, standard und intensiv (MAE RGB & SSIM-Proxy)
   - Automatische Erkennung deckender Blocker inkl. berechneter CSS-Werte

   Aufruf (einzelner Browser, --workers=1):
     node werkzeug/crystal15-materialprobe.mjs \
       --dist ./dist \
       --out ./pfad/zur/ausgabe \
       --themen hell,dunkel
   ========================================================================== */
import http from "node:http";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { inflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";

/* ── Minimaler, exakter PNG-Decoder (8-Bit RGB/RGBA, Filter 0–4) ────────── */

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/** Dekodiert einen PNG-Buffer (8-Bit RGB oder RGBA, nicht interlaced) in { breite, hoehe, daten: Uint8Array (RGBA) }. */
export function pngDekodieren(buf) {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < 8; i++) {
    if (buf[i] !== sig[i]) throw new Error("Ungültige PNG-Signatur");
  }
  let pos = 8;
  let breite = 0;
  let hoehe = 0;
  let bitTiefe = 0;
  let farbTyp = 0;
  const idat = [];
  while (pos < buf.length) {
    const laenge = buf.readUInt32BE(pos);
    const typ = buf.toString("ascii", pos + 4, pos + 8);
    const chunk = buf.subarray(pos + 8, pos + 8 + laenge);
    pos += 12 + laenge;
    if (typ === "IHDR") {
      breite = chunk.readUInt32BE(0);
      hoehe = chunk.readUInt32BE(4);
      bitTiefe = chunk[8];
      farbTyp = chunk[9];
      if (bitTiefe !== 8 || (farbTyp !== 2 && farbTyp !== 6)) {
        throw new Error(`Nicht unterstütztes PNG-Format: bit=${bitTiefe}, farbTyp=${farbTyp}`);
      }
      if (chunk[12] !== 0) throw new Error("Interlaced PNG wird nicht unterstützt");
    } else if (typ === "IDAT") {
      idat.push(chunk);
    } else if (typ === "IEND") {
      break;
    }
  }
  const bpp = farbTyp === 6 ? 4 : 3;
  const roh = inflateSync(Buffer.concat(idat));
  const zeilenBreite = breite * bpp;
  const entfiltert = new Uint8Array(hoehe * zeilenBreite);
  for (let y = 0; y < hoehe; y++) {
    const filter = roh[y * (zeilenBreite + 1)];
    const srcOff = y * (zeilenBreite + 1) + 1;
    const dstOff = y * zeilenBreite;
    for (let x = 0; x < zeilenBreite; x++) {
      const val = roh[srcOff + x];
      const left = x >= bpp ? entfiltert[dstOff + x - bpp] : 0;
      const up = y > 0 ? entfiltert[dstOff - zeilenBreite + x] : 0;
      const upLeft = y > 0 && x >= bpp ? entfiltert[dstOff - zeilenBreite + x - bpp] : 0;
      let out = val;
      if (filter === 1) out = (val + left) & 255;
      else if (filter === 2) out = (val + up) & 255;
      else if (filter === 3) out = (val + ((left + up) >> 1)) & 255;
      else if (filter === 4) out = (val + paeth(left, up, upLeft)) & 255;
      entfiltert[dstOff + x] = out;
    }
  }
  const rgba = new Uint8Array(breite * hoehe * 4);
  for (let i = 0, j = 0; i < entfiltert.length; i += bpp, j += 4) {
    rgba[j] = entfiltert[i];
    rgba[j + 1] = entfiltert[i + 1];
    rgba[j + 2] = entfiltert[i + 2];
    rgba[j + 3] = bpp === 4 ? entfiltert[i + 3] : 255;
  }
  return { breite, hoehe, daten: rgba };
}

/* ── Pixel-Metriken (MAE RGB, Gradient/Kantenenergie, SSIM-Proxy) ───────── */

const runde = (v, n = 2) => Number(v.toFixed(n));
const grau = (d, idx) => 0.299 * d[idx] + 0.587 * d[idx + 1] + 0.114 * d[idx + 2];

function beschneideRechteck(img, rect) {
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(img.breite, Math.floor(rect.x + rect.w));
  const y1 = Math.min(img.hoehe, Math.floor(rect.y + rect.h));
  return { x0, y0, x1, y1 };
}

/** Mittlere absolute RGB-Abweichung zweier PNG-Ausschnitte (0..255). */
export function maeRgb(imgA, imgB, rect) {
  const { x0, y0, x1, y1 } = beschneideRechteck(imgA, rect);
  let sum = 0;
  let count = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * imgA.breite + x) * 4;
      sum += Math.abs(imgA.daten[i] - imgB.daten[i])
        + Math.abs(imgA.daten[i + 1] - imgB.daten[i + 1])
        + Math.abs(imgA.daten[i + 2] - imgB.daten[i + 2]);
      count += 3;
    }
  }
  return count ? sum / count : 0;
}

/** Mittlerer Gradient (Unschärfe-/Kantenenergie) innerhalb eines Ausschnitts. */
export function kantenEnergie(img, rect) {
  const { x0, y0, x1, y1 } = beschneideRechteck(img, rect);
  let sum = 0;
  let count = 0;
  for (let y = y0; y < y1 - 1; y++) {
    for (let x = x0; x < x1 - 1; x++) {
      const i = (y * img.breite + x) * 4;
      const gx = Math.abs(grau(img.daten, i + 4) - grau(img.daten, i));
      const gy = Math.abs(grau(img.daten, i + img.breite * 4) - grau(img.daten, i));
      sum += gx + gy;
      count++;
    }
  }
  return count ? sum / count : 0;
}

/** Vereinfachter SSIM-Proxy über Luminanz-Mittelwert, Varianz und Kovarianz (0..1). */
export function ssimProxy(imgA, imgB, rect) {
  const { x0, y0, x1, y1 } = beschneideRechteck(imgA, rect);
  let n = 0;
  let sA = 0;
  let sB = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * imgA.breite + x) * 4;
      sA += grau(imgA.daten, i);
      sB += grau(imgB.daten, i);
      n++;
    }
  }
  if (!n) return 1;
  const muA = sA / n;
  const muB = sB / n;
  let varA = 0;
  let varB = 0;
  let cov = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * imgA.breite + x) * 4;
      const da = grau(imgA.daten, i) - muA;
      const db = grau(imgB.daten, i) - muB;
      varA += da * da;
      varB += db * db;
      cov += da * db;
    }
  }
  varA /= n;
  varB /= n;
  cov /= n;
  const c1 = (0.01 * 255) ** 2;
  const c2 = (0.03 * 255) ** 2;
  return ((2 * muA * muB + c1) * (2 * cov + c2)) / ((muA * muA + muB * muB + c1) * (varA + varB + c2));
}

/** Bewertet Durchscheinen & Blocker-Status einer gemessenen Glasfläche. */
export function bewerteFlaeche({ maeHintergrund, kantenVerhaeltnis, css }) {
  const bg = String((css && css.backgroundColor) || "");
  const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?\)/);
  const alpha = m ? (m[4] === undefined ? 1 : Number(m[4])) : 0;
  const bf = String((css && css.backdropFilter) || "none");
  const deckendDurchCss = alpha >= 0.99 || bf === "none";
  const deckendDurchPixel = maeHintergrund < 1.5;
  return {
    alpha: runde(alpha, 3),
    maeHintergrund: runde(maeHintergrund, 2),
    kantenVerhaeltnis: runde(kantenVerhaeltnis, 3),
    blocker: deckendDurchPixel,
    cssHinweis: deckendDurchCss ? (alpha >= 0.99 ? "alpha>=0.99" : "backdrop-filter:none") : "transparenter-wert",
  };
}

/* ── Statischer Server für isolierte Probe gegen dist/ ──────────────────── */

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".json": "application/json",
};

function starteStatikServer(wurzel) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const reqPfad = (req.url || "/").split("?")[0];
      const ziel = path.join(wurzel, reqPfad === "/" ? "index.html" : reqPfad);
      if (!ziel.startsWith(wurzel) || !existsSync(ziel)) {
        res.writeHead(404);
        res.end("nicht gefunden");
        return;
      }
      const ext = path.extname(ziel);
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      res.end(readFileSync(ziel));
    });
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      resolve({ srv, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function parseArgs(argv) {
  const out = { dist: path.resolve("dist"), out: "", themen: ["hell", "dunkel"] };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === "--dist" && argv[i + 1]) out.dist = path.resolve(argv[++i]);
    else if (argv[i] === "--out" && argv[i + 1]) out.out = path.resolve(argv[++i]);
    else if (argv[i] === "--themen" && argv[i + 1]) out.themen = argv[++i].split(",").filter(Boolean);
  }
  return out;
}

const PROBE_CSS = `
  .mp-muster {
    position: fixed; inset: 0; z-index: 0; pointer-events: none;
    background:
      linear-gradient(125deg, #ff4d00 0%, #ff4d00 22%, #0088ff 22%, #0088ff 44%, transparent 44%),
      repeating-conic-gradient(#111 0% 25%, #fff 0% 50%) 0 0 / 32px 32px;
  }
  .mp-ruhig { position: fixed; inset: 0; z-index: 0; pointer-events: none; background: var(--v4-bg, #f0ece5); }
  .mp-buehne { position: relative; z-index: 2; padding: 36px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; }
  .mp-probe { padding: 20px; border-radius: 18px; min-height: 110px; display: flex; flex-direction: column; justify-content: space-between; }
  .mp-probe-txt { font-size: 13px; font-weight: 600; }
`;

const PROBEN = [
  { id: "st-aktion", klasse: "st-aktion", hinweis: "Startseite Aktionskarte (.st-aktion)" },
  { id: "st-k", klasse: "st-k", hinweis: "Startseite Kachel (.st-k)" },
  { id: "st-held", klasse: "st-held", hinweis: "Startseite Hero (.st-held)" },
  { id: "st-erledigen", klasse: "st-erledigen", hinweis: "Startseite Erledigen (.st-erledigen)" },
  { id: "st-woche", klasse: "st-woche", hinweis: "Startseite Woche (.st-woche)" },
  { id: "st-pruefung", klasse: "st-pruefung", hinweis: "Startseite Prüfung (.st-pruefung)" },
  { id: "mk-k", klasse: "mk-k", hinweis: "Kachel (.mk-k)" },
  { id: "c15-stufe", klasse: "c15-stufe", hinweis: "Plan-Stufe (.c15-stufe)" },
  { id: "c15-glas", klasse: "c15-glas", hinweis: "Crystal-Glas-Basis (.c15-glas)" },
  { id: "seitenleiste", klasse: "seitenleiste", hinweis: "Seitenleiste (.seitenleiste)" },
  { id: "kopfblock", klasse: "kopfblock", hinweis: "Kopfblock (.kopfblock)" },
  { id: "karte", klasse: "karte", hinweis: "Standardkarte (.karte)" },
];

const STUFEN = ["dezent", "standard", "intensiv"];

async function lauf() {
  const args = parseArgs(process.argv);
  if (!args.out) throw new Error("Bitte --out <verzeichnis> angeben");
  mkdirSync(args.out, { recursive: true });
  if (!existsSync(path.join(args.dist, "index.html"))) {
    throw new Error(`dist/index.html fehlt unter ${args.dist}`);
  }
  const { chromium } = await import("playwright");
  const { srv, url } = await starteStatikServer(args.dist);
  const browser = await chromium.launch({
    headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const ergebnis = {
    stand: new Date().toISOString(),
    werkzeug: "werkzeug/crystal15-materialprobe.mjs",
    themen: {},
  };
  try {
    for (const thema of args.themen) {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      await page.goto(url, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(300);

      // Reales App-CSS bleibt geladen; nur Test-Bühne im DOM aufsetzen (ohne Kundendaten).
      await page.evaluate(({ css, proben, t }) => {
        document.documentElement.setAttribute("data-v4-app", "1");
        document.documentElement.setAttribute("data-thema", t);
        document.documentElement.setAttribute("data-c15-glas", "standard");
        document.body.innerHTML = "";
        const style = document.createElement("style");
        style.textContent = css;
        document.head.appendChild(style);
        const bg = document.createElement("div");
        bg.id = "mp-bg";
        bg.className = "mp-ruhig";
        document.body.appendChild(bg);
        const root = document.createElement("div");
        root.className = "sw-root";
        const buehne = document.createElement("div");
        buehne.className = "mp-buehne";
        for (const p of proben) {
          const el = document.createElement("div");
          el.id = `mp-${p.id}`;
          el.className = `mp-probe ${p.klasse}`;
          const sp = document.createElement("span");
          sp.className = "mp-probe-txt";
          sp.textContent = p.id;
          el.appendChild(sp);
          buehne.appendChild(el);
        }
        // Referenzfeld ohne Glas für Gradient-/Kanten-Vergleich
        const ref = document.createElement("div");
        ref.id = "mp-referenz-frei";
        ref.className = "mp-probe";
        ref.textContent = "";
        buehne.appendChild(ref);
        root.appendChild(buehne);
        document.body.appendChild(root);
      }, { css: PROBE_CSS, proben: PROBEN, t: thema });

      await page.waitForTimeout(150);
      const boxen = await page.evaluate((proben) => {
        const res = {};
        for (const p of proben) {
          const r = document.getElementById(`mp-${p.id}`).getBoundingClientRect();
          // Innenbereich ohne Text-Eck (rechte/mittlere Fläche)
          res[p.id] = { x: r.x + r.width * 0.45, y: r.y + 12, w: Math.max(24, r.width * 0.45), h: Math.max(24, r.height - 24) };
        }
        const rr = document.getElementById("mp-referenz-frei").getBoundingClientRect();
        res.__ref = { x: rr.x + rr.width * 0.45, y: rr.y + 12, w: Math.max(24, rr.width * 0.45), h: Math.max(24, rr.height - 24) };
        return res;
      }, PROBEN);

      // 1. Ruhiger Hintergrund (standard)
      const ruhigPng = pngDekodieren(await page.screenshot({ type: "png" }));
      // 2. Kontrastmuster für alle 3 Stufen
      await page.evaluate(() => { document.getElementById("mp-bg").className = "mp-muster"; });
      const musterPngs = {};
      const cssWerte = {};
      for (const stufe of STUFEN) {
        await page.evaluate((s) => {
          if (s === "standard") document.documentElement.removeAttribute("data-c15-glas");
          else document.documentElement.setAttribute("data-c15-glas", s);
        }, stufe);
        await page.waitForTimeout(120);
        const buf = await page.screenshot({ type: "png" });
        if (stufe === "intensiv") writeFileSync(path.join(args.out, `materialprobe-${thema}-intensiv.png`), buf);
        if (stufe === "standard") writeFileSync(path.join(args.out, `materialprobe-${thema}-standard.png`), buf);
        musterPngs[stufe] = pngDekodieren(buf);
        cssWerte[stufe] = await page.evaluate((proben) => {
          const out = {};
          for (const p of proben) {
            const cs = getComputedStyle(document.getElementById(`mp-${p.id}`));
            out[p.id] = {
              backgroundColor: cs.backgroundColor,
              backgroundImage: cs.backgroundImage,
              backdropFilter: cs.backdropFilter || cs.webkitBackdropFilter || "none",
              opacity: cs.opacity,
            };
          }
          return out;
        }, PROBEN);
      }

      const refKanten = kantenEnergie(musterPngs.standard, boxen.__ref) || 1;
      const flaechen = {};
      for (const p of PROBEN) {
        const rect = boxen[p.id];
        const maeHg = maeRgb(ruhigPng, musterPngs.standard, rect);
        const kanten = kantenEnergie(musterPngs.standard, rect);
        const verhaeltnis = kanten / refKanten;
        const cssStd = cssWerte.standard[p.id];
        const diffDezStd = runde(maeRgb(musterPngs.dezent, musterPngs.standard, rect), 2);
        const diffStdInt = runde(maeRgb(musterPngs.standard, musterPngs.intensiv, rect), 2);
        const ssimDezInt = runde(ssimProxy(musterPngs.dezent, musterPngs.intensiv, rect), 4);
        flaechen[p.id] = {
          hinweis: p.hinweis,
          css: cssStd,
          bewertung: bewerteFlaeche({ maeHintergrund: maeHg, kantenVerhaeltnis: verhaeltnis, css: cssStd }),
          kantenEnergie: runde(kanten, 2),
          referenzKantenEnergie: runde(refKanten, 2),
          diffDezentVsStandardMae: diffDezStd,
          diffStandardVsIntensivMae: diffStdInt,
          ssimDezentVsIntensiv: ssimDezInt,
        };
      }
      ergebnis.themen[thema] = { flaechen };
      await ctx.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
  const zielJson = path.join(args.out, "materialprobe-ergebnis.json");
  writeFileSync(zielJson, JSON.stringify(ergebnis, null, 2) + "\n", "utf8");
  console.log(`Materialprobe abgeschlossen: ${zielJson}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  lauf().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
