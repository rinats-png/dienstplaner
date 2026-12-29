// SURGE-W47: Website .br-Vorkomprimierung (W23 P2-1), WCAG 2.2 AA Härtungen (W17 P2-02/P3-01/P3-02, W59 P1/P3)
// sowie Hero-Branchenpaket-Zahl (W61 P2-1).
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { pythonFinden, bauModus, PYTHON_FEHLT_TEXT, WEBSITE_QUELLE } from "../e2e/website.mjs";
import { Z04_ZURUECKGESTELLT, z04Filtern, websitePreisDaten, websitePreisDatenAusSnapshot } from "../werkzeug/website-preise.mjs";
import { AKTUELLE_PREISVERSION, preisversion } from "../server/lib/preise.mjs";
import { oeffentlichenSnapshotErstellen } from "../server/lib/preisverwaltung.mjs";

const lin = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const lum = (h) => { const v = [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16))); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
const kontrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const WURZEL = resolve(import.meta.dirname, "..");
const PY = pythonFinden();
const MODUS = bauModus(PY);
const bauprobe = MODUS === "lauf" ? it
  : MODUS === "fehler" ? (name) => it(name, () => { throw new Error(PYTHON_FEHLT_TEXT); })
    : it.skip;

function alleDateien(wurzel) {
  const aus = [];
  const geh = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) geh(p);
      else aus.push(p);
    }
  };
  geh(wurzel);
  return aus.map((p) => relative(wurzel, p).split(sep).join("/")).sort();
}

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function baue(args = [], extraEnv = {}, pythonArgs = ["-B", "-I"]) {
  const out = mkdtempSync(join(tmpdir(), "surge-w47-"));
  const env = { ...process.env, CENTRIC_OUT: out, PYTHONDONTWRITEBYTECODE: "1" };
  delete env.CENTRIC_APP;
  delete env.CENTRIC_WEBSITE;
  delete env.CENTRIC_WEBSITE_KONTAKT;
  delete env.CENTRIC_WEBSITE_KONTAKT_ZIEL;
  delete env.CENTRIC_WEBSITE_BROTLI;
  Object.assign(env, extraEnv);
  const r = spawnSync(PY, [...pythonArgs, join(WEBSITE_QUELLE, "build.py"), ...args], {
    env,
    cwd: tmpdir(),
    encoding: "utf8",
  });
  return { out, status: r.status, stdout: r.stdout, stderr: r.stderr };
}

describe("SURGE-W47: W23 P2-1 optionale & deterministische Brotli-Vorkomprimierung (.br)", () => {
  bauprobe("Standardbau (ohne --brotli) erzeugt exakt die 39 DIST-SHA256-Dateien ohne .br-Zwillinge", () => {
    const r = baue();
    try {
      expect(r.status, r.stderr).toBe(0);
      const liste = alleDateien(r.out);
      expect(liste.filter((f) => f.endsWith(".br"))).toEqual([]);
      expect(liste.length).toBe(39);
    } finally {
      rmSync(r.out, { recursive: true, force: true });
    }
  });

  bauprobe("--brotli und CENTRIC_WEBSITE_BROTLI=1 erzeugen byte-gleiche, valide .br-Zwillinge (Q11) für Text-Assets", () => {
    const rFlag = baue(["--brotli"], { CENTRIC_BROTLI_OHNE_PYTHON: "1", CENTRIC_BROTLI_NODE: process.execPath });
    const rEnv = baue([], { CENTRIC_WEBSITE_BROTLI: "1", CENTRIC_BROTLI_OHNE_PYTHON: "1", CENTRIC_BROTLI_NODE: process.execPath });
    try {
      expect(rFlag.status, rFlag.stderr).toBe(0);
      expect(rEnv.status, rEnv.stderr).toBe(0);
      expect(rFlag.stdout).toContain("Brotli-Vorkomprimierung (node:zlib):");

      const dateienFlag = alleDateien(rFlag.out);
      const dateienEnv = alleDateien(rEnv.out);
      expect(dateienEnv).toEqual(dateienFlag);

      const brDateien = dateienFlag.filter((f) => f.endsWith(".br"));
      expect(brDateien.length).toBeGreaterThanOrEqual(25);

      // Wichtige HTML-, CSS-, JS- und SVG-Assets tragen komprimierte .br-Zwillinge
      for (const kern of [
        "index.html.br",
        "preise.html.br",
        "kontakt.html.br",
        "assets/style.css.br",
        "assets/optik.css.br",
        "assets/site.js.br",
        "assets/consent-ads.js.br",
        "assets/marke/centric15-logo.svg.br",
      ]) {
        expect(brDateien, kern).toContain(kern);
      }

      // Binärdateien (.woff2, .png) erhalten keine .br-Zwillinge
      for (const binaer of [
        "assets/fonts/Geist.woff2.br",
        "assets/apple-touch-icon.png.br",
        "assets/favicon-16.png.br",
        "assets/favicon-32.png.br",
        "assets/vorschau.png.br",
      ]) {
        expect(brDateien).not.toContain(binaer);
      }

      // Jeder .br-Zwilling ist kleiner als das Original, deterministisch und entpackt byte-gleich
      for (const brRel of brDateien) {
        const origRel = brRel.slice(0, -3);
        const origBuf = readFileSync(join(rFlag.out, origRel));
        const brBuf1 = readFileSync(join(rFlag.out, brRel));
        const brBuf2 = readFileSync(join(rEnv.out, brRel));
        expect(brBuf1.length, `${brRel} kleiner als ${origRel}`).toBeLessThan(origBuf.length);
        expect(sha256(brBuf2), `${brRel} deterministisch`).toBe(sha256(brBuf1));
        expect(brotliDecompressSync(brBuf1).equals(origBuf), `${brRel} entpackt exakt`).toBe(true);
      }
    } finally {
      rmSync(rFlag.out, { recursive: true, force: true });
      rmSync(rEnv.out, { recursive: true, force: true });
    }
  });

  bauprobe("Python-brotli-Pfad wird bevorzugt genutzt, wenn das Modul brotli verfügbar ist", () => {
    const stubDir = mkdtempSync(join(tmpdir(), "surge-w47-pystub-"));
    // Synthetisches brotli-Modul delegiert an Node brotliCompressSync, um den Python-Modulzweig deterministisch zu prüfen
    writeFileSync(
      join(stubDir, "brotli.py"),
      [
        "import os, tempfile",
        `NODE = ${JSON.stringify(process.execPath)}`,
        "JS = 'const fs=require(\"node:fs\"),z=require(\"node:zlib\");const b=fs.readFileSync(process.argv[1]);fs.writeFileSync(process.argv[2],z.brotliCompressSync(b,{params:{[z.constants.BROTLI_PARAM_QUALITY]:Number(process.argv[3])}}));'",
        "def compress(data, quality=11):",
        "    fd1, p1 = tempfile.mkstemp()",
        "    fd2, p2 = tempfile.mkstemp()",
        "    os.close(fd1); os.close(fd2)",
        "    try:",
        "        open(p1, 'wb').write(data)",
        "        rc = os.spawnv(os.P_WAIT, NODE, [NODE, '-e', JS, p1, p2, str(quality)])",
        "        if rc != 0: raise RuntimeError('stub failed')",
        "        return open(p2, 'rb').read()",
        "    finally:",
        "        for p in (p1, p2):",
        "            if os.path.exists(p): os.remove(p)",
      ].join("\n"),
      "utf8",
    );
    const r = baue(["--brotli"], { PYTHONPATH: stubDir, CENTRIC_BROTLI_NODE: "/nonexistent/node-missing" }, ["-B"]);
    try {
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toContain("Brotli-Vorkomprimierung (python-brotli):");
      expect(existsSync(join(r.out, "assets/style.css.br"))).toBe(true);
      const orig = readFileSync(join(r.out, "assets/style.css"));
      const entpackt = brotliDecompressSync(readFileSync(join(r.out, "assets/style.css.br")));
      expect(entpackt.equals(orig)).toBe(true);
    } finally {
      rmSync(r.out, { recursive: true, force: true });
      rmSync(stubDir, { recursive: true, force: true });
    }
  });

  bauprobe("Graceful Fallback: ohne Python-Modul brotli und ohne Node endet build.py --brotli sauber (rc=0) mit klarer Log-Zeile", () => {
    const leerBin = mkdtempSync(join(tmpdir(), "surge-w47-nobin-"));
    const pyAbs = spawnSync("bash", ["-c", 'command -v "$1"', "_", PY], { encoding: "utf8" }).stdout.trim() || PY;
    if (pyAbs.startsWith("/")) symlinkSync(pyAbs, join(leerBin, "python3"));
    const r = baue(["--brotli"], {
      CENTRIC_BROTLI_OHNE_PYTHON: "1",
      CENTRIC_BROTLI_NODE: "",
      PATH: leerBin,
    });
    try {
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toContain("Brotli-Vorkomprimierung übersprungen: weder Python-Modul brotli noch Node zlib.brotliCompressSync verfügbar.");
      expect(alleDateien(r.out).filter((f) => f.endsWith(".br"))).toEqual([]);
      expect(existsSync(join(r.out, "index.html"))).toBe(true);
    } finally {
      rmSync(r.out, { recursive: true, force: true });
      rmSync(leerBin, { recursive: true, force: true });
    }
  });

  bauprobe("Auslieferungs-Kompatibilität: tor/lib/website-tar.py akzeptiert und entpackt ein Archiv inklusive .br-Zwillingen", () => {
    const hatTar = spawnSync("bash", ["-c", "command -v tar && command -v gzip"], { encoding: "utf8" }).status === 0;
    if (!hatTar) return;
    const r = baue(["--brotli"], { CENTRIC_BROTLI_OHNE_PYTHON: "1", CENTRIC_BROTLI_NODE: process.execPath });
    const tmp = mkdtempSync(join(tmpdir(), "surge-w47-tar-"));
    try {
      expect(r.status, r.stderr).toBe(0);
      const tgz = join(tmp, "website-br.tgz");
      const ziel = join(tmp, "entpackt");
      mkdirSync(ziel);
      const pack = spawnSync("bash", ["-c", 'cd "$1" && tar -czf "$2" .', "_", r.out, tgz], { encoding: "utf8" });
      expect(pack.status, pack.stderr).toBe(0);
      const unpack = spawnSync(PY, ["-I", "-S", join(WURZEL, "tor/lib/website-tar.py"), tgz, ziel], { encoding: "utf8" });
      expect(unpack.status, unpack.stderr).toBe(0);
      expect(existsSync(join(ziel, "assets/style.css.br"))).toBe(true);
      expect(statSync(join(ziel, "assets/style.css.br")).size).toBe(statSync(join(r.out, "assets/style.css.br")).size);
    } finally {
      rmSync(r.out, { recursive: true, force: true });
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("SURGE-W47: WCAG 2.2 AA Härtungen (W17 P2-02/P3-01/P3-02, W59 P1/P3) & Hero-Zahl (W61 P2-1)", () => {
  bauprobe("W17 P2-02: .nav a[aria-current=\"page\"] trägt inset 1.5px var(--akzent) (>= 3:1 in Light & Midnight, Fokus-Doppelring erhalten)", () => {
    const r = baue();
    try {
      expect(r.status, r.stderr).toBe(0);
      const css = readFileSync(join(r.out, "assets/style.css"), "utf8");
      expect(css).toContain(".nav a[aria-current]{box-shadow:inset 0 0 0 1.5px var(--akzent);");
      expect(css).toContain(".nav a[aria-current]:focus-visible{box-shadow:inset 0 0 0 1.5px var(--akzent),0 0 0 2px var(--fokus-innen)}");
      expect(css).toMatch(/@media \(max-width:900px\)\{[\s\S]*?\.nav a\[aria-current\]\{box-shadow:inset 0 0 0 1\.5px var\(--akzent\)\}/);

      const roh = css.match(/:root\{([\s\S]*?)\n\}/)[1];
      const tok = { h: {}, d: {} };
      for (const m of roh.matchAll(/--([hd])-([a-z-]+):([^;]+);/g)) tok[m[1]][m[2]] = m[3].trim();

      const parseRgba = (hex) => {
        const h = hex.slice(1);
        return {
          r: parseInt(h.slice(0, 2), 16),
          g: parseInt(h.slice(2, 4), 16),
          b: parseInt(h.slice(4, 6), 16),
          a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
        };
      };
      const ueber = (fg, bg) => {
        const a = fg.a + bg.a * (1 - fg.a);
        return {
          r: (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / a,
          g: (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / a,
          b: (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / a,
          a,
        };
      };
      const alsHex = (c) => "#" + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

      for (const [t, modus] of [["h", "hell"], ["d", "dunkel"]]) {
        const d = tok[t];
        expect(kontrast(d.akzent, d["akzent-flaeche"]), `${modus}: akzent gegen akzent-flaeche`).toBeGreaterThanOrEqual(3);
        expect(kontrast(d.akzent, d.flaeche), `${modus}: akzent gegen flaeche`).toBeGreaterThanOrEqual(3);
        expect(kontrast(d.akzent, d.grund), `${modus}: akzent gegen grund`).toBeGreaterThanOrEqual(3);
        const kopfStops = (d["web-glas-kopf"].match(/#[0-9a-f]{8}/g) ?? []).map(parseRgba);
        expect(kopfStops.length).toBeGreaterThanOrEqual(2);
        for (const stop of kopfStops) {
          const kopfHex = alsHex(ueber(stop, parseRgba(d.grund)));
          expect(kontrast(d.akzent, kopfHex), `${modus}: akzent gegen web-glas-kopf (${kopfHex})`).toBeGreaterThanOrEqual(3);
        }
      }
    } finally {
      rmSync(r.out, { recursive: true, force: true });
    }
  });

  bauprobe("W17 P3-01: /kontakt.html (mailto & server) trennt #k-ds und Datenschutz-Link semantisch verknüpft ohne Link im <label>", () => {
    for (const weg of ["mailto", "server"]) {
      const r = baue([], { CENTRIC_WEBSITE_KONTAKT: weg });
      try {
        expect(r.status, r.stderr).toBe(0);
        const html = readFileSync(join(r.out, "kontakt.html"), "utf8");
        const css = readFileSync(join(r.out, "assets/style.css"), "utf8");

        // Kein <a> liegt innerhalb eines <label>, das #k-ds umschließt oder referenziert
        const labels = [...html.matchAll(/<label\b[^>]*>[\s\S]*?<\/label>/g)].map((m) => m[0]);
        const dsLabels = labels.filter((l) => l.includes('id="k-ds"') || l.includes('for="k-ds"'));
        expect(dsLabels.length, `${weg}: genau ein Label für #k-ds`).toBe(1);
        expect(dsLabels[0], `${weg}: kein Link im Checkbox-Label`).not.toContain("<a href=");

        // #k-ds ist required, liegt in <label class="check-box" for="k-ds"> und verweist per aria-labelledby auf #k-ds-text
        expect(dsLabels[0]).toContain('for="k-ds"');
        expect(dsLabels[0]).toMatch(/<input type="checkbox" id="k-ds"[^>]*\brequired\b[^>]*\baria-labelledby="k-ds-text"/);

        // #k-ds-text existiert außerhalb von <label> und enthält den Datenschutz-Link samt Pflichttext
        const spanMatch = html.match(/<span class="check-text" id="k-ds-text">([\s\S]*?)<\/span>/);
        expect(spanMatch, `${weg}: #k-ds-text vorhanden`).not.toBeNull();
        expect(spanMatch[1]).toMatch(/<a href="datenschutz\.html(?:#kontakt)?">Datenschutzerklärung<\/a>/);
        expect(spanMatch[1]).toContain("zur Kenntnis genommen");

        // Touch-Ziel >= 44x44 px auf .check-box und Unterstreichung auf main .check a
        expect(css).toContain(".check-box{display:inline-grid;place-items:center;min-width:44px;min-height:44px;");
        expect(css).toContain("main .check a{text-decoration:underline;");
      } finally {
        rmSync(r.out, { recursive: true, force: true });
      }
    }
  });

  bauprobe("W17 P3-02: /preise.html .paket-verweis trägt eindeutiges aria-label=\"Zum Paket {Branche}\" und min-height: 44px", () => {
    const r = baue();
    try {
      expect(r.status, r.stderr).toBe(0);
      const html = readFileSync(join(r.out, "preise.html"), "utf8");
      const css = readFileSync(join(r.out, "assets/style.css"), "utf8");
      const preiseJson = JSON.parse(readFileSync(join(WEBSITE_QUELLE, "preise.json"), "utf8"));
      const erwarteteBuchbare = preiseJson.pakete.liste.filter((p) => p.stufe === "buchbar" && p.alsPreis === true && !p.aliasVon);

      const verweise = [...html.matchAll(/<a class="paket-verweis" href="branchen\.html#([^"]+)" aria-label="([^"]+)">Zum Paket<\/a>/g)];
      expect(verweise.length).toBe(erwarteteBuchbare.length);
      expect(verweise.length).toBe(8);

      const labels = verweise.map((m) => m[2]);
      expect(new Set(labels).size, "alle Paket-Verweise eindeutig benannt").toBe(verweise.length);
      for (const [, id, ariaLabel] of verweise) {
        expect(ariaLabel.startsWith("Zum Paket "), `${id}: Label beginnt mit sichtbarem Text (WCAG 2.5.3)`).toBe(true);
        expect(ariaLabel.length).toBeGreaterThan("Zum Paket ".length);
      }

      expect(css).toContain(".karte>a.paket-verweis,.paket-verweis{display:inline-flex;align-items:center;min-height:44px}");
    } finally {
      rmSync(r.out, { recursive: true, force: true });
    }
  });

  bauprobe("W59 P1/P3 & W61 P2-1: scroll-padding-top >= 84px (WCAG 2.4.11), <main id=\"inhalt\" tabindex=\"-1\"> & Hero „acht Branchenpakete“", () => {
    const r = baue(["--einzeldatei"]);
    try {
      expect(r.status, r.stderr).toBe(0);
      const css = readFileSync(join(r.out, "assets/style.css"), "utf8");
      expect(css).toContain("html{background:var(--grund);scroll-padding-top:84px}");
      expect(css).toContain('a,button,input,select,textarea,summary,[tabindex]:not([tabindex="-1"]){scroll-margin-top:84px}');

      const seiten = readdirSync(r.out).filter((f) => f.endsWith(".html")).sort();
      expect(seiten.length).toBe(18); // 17 Seiten + einzeldatei
      for (const f of seiten) {
        const html = readFileSync(join(r.out, f), "utf8");
        expect(html, `${f}: Skip-Link`).toContain('<a class="skip" href="#inhalt">Zum Inhalt springen</a>');
        expect(html, `${f}: main fokussierbar für Skip-Link`).toContain('<main id="inhalt" tabindex="-1">');
      }

      const start = readFileSync(join(r.out, "index.html"), "utf8");
      expect(start).toContain('<p class="hb-titel">Ein Rechenkern, acht Branchenpakete</p>');
      const heroBranchen = start.match(/<div class="hero-branchen">([\s\S]*?)<\/div>/)?.[1] ?? "";
      expect([...heroBranchen.matchAll(/<li>/g)].length, "Hero-Liste enthält exakt die 8 Z5-Branchenpakete").toBe(8);
      expect(heroBranchen).not.toContain("Geplantes Branchenpaket für");
      expect(start).toContain("Acht Pakete sind im Preisrechner wählbar.");
      expect(start).not.toContain("Zustand 5");
      expect(start).not.toContain("13 weitere Branchenpakete");
      expect(start).not.toContain("Ein Rechenkern, vier Branchenpakete");
      expect(start).not.toContain("vier Pakete mit Zustand 5 im Rechner");

      const branchen = readFileSync(join(r.out, "branchen.html"), "utf8");
      expect(branchen).toContain("Die acht Branchenpakete sind Teil des geplanten Angebots zum Kundenstart");
      expect(branchen).not.toContain("weitere-branchen");
      expect(branchen).not.toContain("13 weitere");
      const z04Begriffe = [
        "Gastronomie", "Hotellerie", "Einzelhandel", "Reinigung", "Veranstaltung",
        "Freizeit und Sport", "Transport und Verkehr", "Feuerwehr", "Krankentransport",
        "Leitstellen", "Rettungsdienst", "Luftrettung", "Komplexe BOS",
      ];
      for (const seite of ["index.html", "branchen.html", "preise.html", "faq.html"]) {
        const html = readFileSync(join(r.out, seite), "utf8");
        expect(html, `${seite}: kein Link auf #weitere-branchen`).not.toContain("weitere-branchen");
        expect(html, `${seite}: keine 13-weitere-Zählung`).not.toContain("13 weitere");
        for (const z04 of z04Begriffe) {
          expect(html, `${seite}: Z04 ${z04} darf nicht beworben werden`).not.toContain(z04);
        }
      }

      const ds = readFileSync(join(r.out, "datenschutz.html"), "utf8");
      expect(ds).toContain('<h2 id="avv">6. Die Anwendung CENTRIC</h2>');
      expect(ds).toContain('<a href="sicherheit.html#av">Vertrag zur Auftragsverarbeitung</a>');
      expect(ds).not.toContain("[ZU_KLAEREN");
      for (const f of seiten.filter((x) => x !== "centric-website-einzeldatei.html")) {
        const html = readFileSync(join(r.out, f), "utf8");
        expect(html, `${f}: AVV-Link im Footer unter Rechtliches`).toMatch(
          f === "404.html"
            ? /<h2>Rechtliches<\/h2><ul>[\s\S]*?<a href="\/sicherheit\.html#av">AV-Vertrag \(AVV\)<\/a>/
            : /<h2>Rechtliches<\/h2><ul>[\s\S]*?<a href="sicherheit\.html#av">AV-Vertrag \(AVV\)<\/a>/,
        );
      }
    } finally {
      rmSync(r.out, { recursive: true, force: true });
    }
  });

  it("W11 Z04: websitePreisDaten, websitePreisDatenAusSnapshot und z04Filtern filtern alle 13 Z04-Positionen inkl. Normalisierung & Alias", () => {
    expect(Z04_ZURUECKGESTELLT.size).toBe(13);
    const live = websitePreisDaten();
    expect(live.pakete.liste.some((p) => Z04_ZURUECKGESTELLT.has(String(p.id).toLowerCase()))).toBe(false);
    expect(live.pakete.liste.filter((p) => !p.aliasVon).map((p) => p.id).sort()).toEqual([
      "ambulante_pflege", "industrie", "klinik", "komplexe_wechselschicht",
      "logistik", "pflege", "sicherheit", "werk_objektschutz",
    ]);

    const pubSnap = oeffentlichenSnapshotErstellen(preisversion(AKTUELLE_PREISVERSION));
    const mitZ04 = {
      ...pubSnap,
      pakete: [
        ...pubSnap.pakete,
        { id: "  Feuerwehr  ", name: "Feuerwehr", preis: 149, kategorie: "specialized" },
        { id: "FREIZEIT_SPORT", name: "Freizeit und Sport", preis: 49, kategorie: "standard" },
      ],
    };
    const ausSnap = websitePreisDatenAusSnapshot(mitZ04);
    expect(ausSnap.buchungAktiv).toBe(false);
    expect(ausSnap.pakete.liste.some((p) => Z04_ZURUECKGESTELLT.has(String(p.id).trim().toLowerCase()))).toBe(false);
    expect(ausSnap.pakete.liste.length).toBeGreaterThanOrEqual(8);

    const gefiltert = z04Filtern({
      liste: [
        { id: "pflege" },
        { id: "  Gastronomie " },
        { id: "alias_a", aliasVon: "RETTUNGSDIENST" },
        { id: "alias_b", aliasFuer: " komplexe_bos " },
        { id: "sicherheit" },
        null,
      ],
    });
    expect(gefiltert.liste.map((p) => p.id)).toEqual(["pflege", "sicherheit"]);
  });
});
