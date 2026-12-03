// WEBSITE-W1: Die Quelle der oeffentlichen Website (website/) baut ohne Netz,
// deterministisch und byte-gleich zur Pruefsummenliste website/DIST-SHA256.
// Gebaut wird nur in Temp-Verzeichnisse (CENTRIC_OUT), nie in den Repo-Baum.
// Ohne Python 3 laufen die Bauproben lokal als skip (Hinweis: WEBSITE_PYTHON); in der CI
// (Umgebungsvariable CI gesetzt) ist fehlendes Python ein Fehler, kein stilles Ueberspringen
// (e2e/website.mjs, bauModus). Die Dateiproben laufen immer.
import { describe, it, expect } from "vitest";
import { pythonFinden, bauModus, PYTHON_FEHLT_TEXT, klartext } from "../e2e/website.mjs";
import { spawnSync } from "node:child_process";
import {
  cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve, relative, sep } from "node:path";

const WURZEL = resolve(import.meta.dirname, "..");
const WEB = join(WURZEL, "website");
const LISTE = join(WEB, "DIST-SHA256");

const PY = pythonFinden();
const MODUS = bauModus(PY);
/* lauf: normal; fehler (kein Python in der CI): jede Bauprobe schlägt mit klarem Text fehl; skip: lokal übersprungen. */
const bauprobe = MODUS === "lauf" ? it
  : MODUS === "fehler" ? (name) => it(name, () => { throw new Error(PYTHON_FEHLT_TEXT); })
    : it.skip;

function dateien(wurzel) {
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
function sha(p) {
  return createHash("sha256").update(readFileSync(p)).digest("hex");
}
function summen(wurzel) {
  return Object.fromEntries(dateien(wurzel).map((f) => [f, sha(join(wurzel, f))]));
}
function liste() {
  const m = {};
  for (const z of readFileSync(LISTE, "utf8").split("\n").filter(Boolean)) {
    const t = /^([0-9a-f]{64}) {2}(\S.*)$/.exec(z);
    if (!t) throw new Error(`Zeile in DIST-SHA256 ist falsch: ${z}`);
    m[t[2]] = t[1];
  }
  return m;
}
function bauen(quelle, ziel) {
  const env = { ...process.env, CENTRIC_OUT: ziel, PYTHONDONTWRITEBYTECODE: "1" };
  delete env.CENTRIC_APP;
  delete env.CENTRIC_WEBSITE;
  const r = spawnSync(PY, ["-B", "-I", join(quelle, "build.py")], { env, cwd: tmpdir(), encoding: "utf8" });
  expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
}
function abzug() {
  // Dateiname, Groesse und Aenderungszeit unter website/ plus die Namen im Repo-Wurzelordner.
  const web = dateien(WEB).map((f) => {
    const s = statSync(join(WEB, f));
    return `${f}|${s.size}|${s.mtimeMs}`;
  });
  return { web, wurzel: readdirSync(WURZEL).sort() };
}
function tmp(pre) {
  return mkdtempSync(join(tmpdir(), pre));
}

describe("website-quelle: Dateien", () => {
  it("website/ ist da und enthaelt Generator, Schrift, Marke und Pruefsummenliste", () => {
    /* Seit 2026-12-03 (V4-Tokens Version 2, Designreferenz): Instrument Sans statt Inter. */
    for (const f of ["build.py", "README.md", "README-QUELLE.md", "DIST-SHA256", "assets/fonts/instrument-sans-latin-wght-normal.woff2",
      "assets/fonts/InstrumentSans-OFL.txt", "assets/marke/centric-bildmarke.svg"]) {
      expect(existsSync(join(WEB, f)), f).toBe(true);
    }
  });

  it("kein Bauergebnis und keine Datei ueber 5 MB in website/", () => {
    const alle = dateien(WEB);
    expect(alle.filter((f) => f.startsWith("dist/") || f.includes("__pycache__"))).toEqual([]);
    for (const f of alle) expect(statSync(join(WEB, f)).size, f).toBeLessThan(5 * 1024 * 1024);
  });

  it("DIST-SHA256 ist gueltig: 26 Dateien (V4, W5), sortiert, LF, keine Pfade nach draussen", () => {
    const roh = readFileSync(LISTE, "utf8");
    expect(roh.includes("\r")).toBe(false);
    const m = liste();
    const namen = Object.keys(m);
    expect(namen.length).toBe(26);
    expect(namen).toEqual([...namen].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
    for (const n of namen) expect(n.startsWith("/") || n.includes("..")).toBe(false);
  });

  it("build.py importiert nur Standardmodule ohne Netzzugriff", () => {
    const q = readFileSync(join(WEB, "build.py"), "utf8");
    const module = [...q.matchAll(/^\s*(?:import|from)\s+([A-Za-z0-9_., ]+?)(?:\s+import\b.*)?$/gm)]
      .flatMap((t) => t[1].split(",").map((s) => s.trim().split(".")[0]));
    const erlaubt = new Set(["base64", "datetime", "json", "math", "os", "re", "shutil", "sys"]);
    expect(module.filter((x) => !erlaubt.has(x))).toEqual([]);
    expect(/urllib|socket|http\.client|requests|subprocess/.test(q)).toBe(false);
  });
});

describe("website-quelle: Bau", () => {
  bauprobe("baut zweimal gleich und byte-gleich zur Liste, ohne in den Repo-Baum zu schreiben", () => {
    const vorher = abzug();
    const a = tmp("web-a-");
    const b = tmp("web-b-");
    try {
      bauen(WEB, a);
      bauen(WEB, b);
      const sa = summen(a);
      expect(summen(b)).toEqual(sa);
      expect(sa).toEqual(liste());
    } finally {
      rmSync(a, { recursive: true, force: true });
      rmSync(b, { recursive: true, force: true });
    }
    expect(abzug()).toEqual(vorher);
    expect(existsSync(join(WEB, "dist"))).toBe(false);
    expect(existsSync(join(WEB, "__pycache__"))).toBe(false);
  });

  bauprobe("Mutation: geaenderte Quelle (build.py oder Asset) wird von der Liste erkannt", () => {
    const q = tmp("web-q-");
    const o1 = tmp("web-o1-");
    const o2 = tmp("web-o2-");
    try {
      cpSync(WEB, q, { recursive: true });
      const bp = join(q, "build.py");
      const roh = readFileSync(bp, "utf8");
      const neu = roh.replace("Dienstplanung für rotierende Schichtbetriebe", "Dienstplanung für rotierende Schichtbetriebe!");
      expect(neu).not.toBe(roh);
      writeFileSync(bp, neu);
      bauen(q, o1);
      const s1 = summen(o1);
      const l = liste();
      expect(Object.keys(s1).filter((f) => s1[f] !== l[f]).length).toBeGreaterThan(0);

      writeFileSync(bp, roh);
      const lic = join(q, "assets", "fonts", "InstrumentSans-OFL.txt");
      writeFileSync(lic, `${readFileSync(lic, "utf8")}x`);
      bauen(q, o2);
      const s2 = summen(o2);
      expect(s2["assets/fonts/InstrumentSans-OFL.txt"]).not.toBe(l["assets/fonts/InstrumentSans-OFL.txt"]);
    } finally {
      for (const d of [q, o1, o2]) rmSync(d, { recursive: true, force: true });
    }
  });
});

/* ---------------------------------------------------------------------------------------------------------------------
   WEBSITE-W4 (Betreiberentscheidung 2026-11-24, P2-39 Option A; Modul-Audit L-1, Prüfpunkt P14):
   Kein Preis, kein Schalter und keine „enthalten“-Aussage für ein Branchenpaket unter Zustand 5. Die Tabelle PAKET_ZUSTAND in
   website/build.py ist die eine Quelle; ein Paket ohne Eintrag ist fail-closed „In Vorbereitung“. Der Zustand 5 ist heute für
   kein Paket erreicht (server/lib/paketstand.mjs, PAKET_FREIGABEN leer); der Gegenversuch mit Zustand 5 beweist, dass die
   Prüfung rot werden kann.
   --------------------------------------------------------------------------------------------------------------------- */
const VORB = /in vorbereitung/i;
const htmlSeiten = (wurzel) => Object.fromEntries(dateien(wurzel).filter((f) => f.endsWith(".html"))
  .map((f) => [f, readFileSync(join(wurzel, f), "utf8")]));
/** Alle Preis- und Schalterspuren eines Pakets (Name, Id) in den gebauten Seiten. */
function paketSpuren(wurzel, { id, name }) {
  const gefunden = [];
  const n = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const kurz = n.split(" und ")[0];
  for (const [f, html] of Object.entries(htmlSeiten(wurzel))) {
    if (new RegExp(`${n} \\+ ?\\d+ €`).test(klartext(html))) gefunden.push(`${f}: Preis neben „${name}“`);
    if (new RegExp(`<li><b>${kurz}</b><span>[^<]*</span><em>\\+\\d+ €</em>`).test(html)) gefunden.push(`${f}: Preis im Band`);
    if (html.includes(`value="${id}"`)) gefunden.push(`${f}: Schalter ${id}`);
  }
  return gefunden;
}
/** Inhaltliche Prüfung: Sätze (Blockgrenze oder Satzende) und Meta-Beschreibungen, in denen „Paket…“ zusammen mit „€“ oder „Euro“ steht. */
function paketPreisSaetze(wurzel) {
  const aus = [];
  for (const [f, html] of Object.entries(htmlSeiten(wurzel))) {
    const metas = [...html.matchAll(/<meta[^>]*\bcontent="([^"]*)"/g)].map((m) => m[1]);
    const text = html.replace(/<(script|style)[\s\S]*?<\/\1>/g, " ")
      .replace(/<\/?(p|li|h[1-6]|div|article|section|td|th|tr|dd|dt|br|figcaption|blockquote|label|legend|summary|details)\b[^>]*>/g, "\n")
      .replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;|&#8239;/g, " ").replace(/&amp;/g, "&");
    const saetze = [...text.split("\n"), ...metas].flatMap((z) => z.split(/(?<=[.!?])\s+/)).map((z) => z.replace(/\s+/g, " ").trim());
    for (const z of saetze) if (/paket/i.test(z) && /€|euro/i.test(z)) aus.push(`${f}: ${z}`);
  }
  return aus;
}
function bauenMitQuelle(aenderung) {
  const q = tmp("web-w4q-");
  const o = tmp("web-w4o-");
  try {
    cpSync(WEB, q, { recursive: true });
    const bp = join(q, "build.py");
    const roh = readFileSync(bp, "utf8");
    const neu = aenderung(roh);
    if (neu !== roh) writeFileSync(bp, neu);
    bauen(q, o);
    return { seiten: htmlSeiten(o), wurzel: o, aufraeumen: () => rmSync(o, { recursive: true, force: true }) };
  } catch (e) {
    rmSync(o, { recursive: true, force: true });
    throw e;
  } finally {
    rmSync(q, { recursive: true, force: true });
  }
}

describe("website-quelle W4: Pakete unter Zustand 5 ohne Preis und Schalter, fail-closed", () => {
  it("PAKET_ZUSTAND in build.py = paketZustand der Anwendung (keine zweite Liste, die driftet)", async () => {
    const { paketZustand } = await import("../server/lib/paketstand.mjs");
    const { PAKETE_ROH } = await import("../server/lib/paketliste.mjs");
    const q = readFileSync(join(WEB, "build.py"), "utf8");
    const block = /PAKET_ZUSTAND = \{([^}]*)\}/.exec(q);
    expect(block, "PAKET_ZUSTAND fehlt in build.py").not.toBeNull();
    const web = Object.fromEntries([...block[1].matchAll(/"(\w+)":\s*(\d+)/g)].map((m) => [m[1], Number(m[2])]));
    const app = Object.fromEntries(PAKETE_ROH.filter((p) => !p.pflicht).map((p) => [p.id, paketZustand(p.id)]));
    expect(web).toEqual(app);
    for (const z of Object.values(app)) expect(z, "heute ist kein Paket buchbar").toBeLessThan(5);
  });

  it("jedes Paket der Quelle steht in PAKET_ZUSTAND; der rohe Zielpreis wird nur in paket_preis() gelesen", () => {
    const q = readFileSync(join(WEB, "build.py"), "utf8");
    const ids = [...q.matchAll(/dict\(id="(\w+)", name="[^"]+", zielpreis=\d+/g)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThanOrEqual(4);
    const block = /PAKET_ZUSTAND = \{([^}]*)\}/.exec(q)[1];
    for (const id of ids) expect(block, id).toContain(`"${id}"`);
    expect(q.includes('["aufpreis"]'), "kein Zugriff auf den rohen Preis").toBe(false);
    const fremd = q.split("\n").filter((z) => /zielpreis/.test(z) && !/^\s*#/.test(z) && !/^\s*dict\(id="\w+", name="[^"]+", zielpreis=\d+/.test(z)
      && !/return p\["zielpreis"\] if paket_buchbar\(p\) else None/.test(z) && !/^\s*"""/.test(z));
    expect(fremd, "zielpreis nur in PAKETE und paket_preis()").toEqual([]);
  });

  /* Sentinel: eindeutige Zielpreise, unabhängig von Schreibweise, Namen und Markup. Zustand 1: keine Ziffernfolge in irgendeiner dist-Datei
     (HTML samt Attributen, JS, XML, Text). Zustand 5 für Sicherheitsdienst: die Folge steht auf Startseite (Band und Karte), Branchen
     und Preise (Karte und Rechner-Schalter); die Prüfung kann also rot werden. */
  const SENTINEL = { sicherheit: "97301", pflege: "97302", klinik: "97303", industrie: "97304", neumodul: "97349" };
  const sentinelQuelle = (roh) => {
    let q = roh.replace("\nROLLEN = [", '\nPAKETE.append(dict(id="neumodul", name="Neues Modul", zielpreis=49, band="x", kurz="Kurz", punkte=["P"]))\n\nROLLEN = [');
    for (const [id, s] of Object.entries(SENTINEL)) q = q.replace(new RegExp(`(id="${id}", name="[^"]+", zielpreis=)\\d+`), `$1${s}`);
    return q;
  };
  const rohDateien = (wurzel) => dateien(wurzel).map((f) => [f, readFileSync(join(wurzel, f), "latin1")]).filter(([f]) => !/\.(ttf|woff2?)$/.test(f));
  const treffer = (wurzel, zahl) => rohDateien(wurzel).filter(([, t]) => t.includes(zahl)).map(([f]) => f);

  bauprobe("Sentinel: Zustand 1 für alle Pakete, kein Zielpreis in irgendeiner dist-Datei (Text, Attribut, Skript)", () => {
    const r = bauenMitQuelle(sentinelQuelle);
    try {
      for (const [id, s] of Object.entries(SENTINEL)) expect(treffer(r.wurzel, s), `${id} (${s})`).toEqual([]);
    } finally {
      r.aufraeumen();
    }
  });

  bauprobe("Sentinel-Gegenprobe: Zustand 5 für Sicherheitsdienst zeigt den Zielpreis an allen Ausgabestellen, andere Pakete nicht", () => {
    const r = bauenMitQuelle((roh) => sentinelQuelle(roh).replace('"sicherheit": 3,', '"sicherheit": 5,'));
    try {
      const n = (f) => (r.seiten[f].match(/97301/g) || []).length;
      expect(n("index.html"), "Startseite: Band und Karte").toBeGreaterThanOrEqual(2);
      expect(n("branchen.html"), "Branchen: Eyebrow").toBeGreaterThanOrEqual(1);
      expect(n("preise.html"), "Preise: Karte, Schalter-Anzeige und data-preis").toBeGreaterThanOrEqual(3);
      for (const id of ["pflege", "klinik", "industrie", "neumodul"]) expect(treffer(r.wurzel, SENTINEL[id]), id).toEqual([]);
    } finally {
      r.aufraeumen();
    }
  });

  bauprobe("P14: dist ohne Preis oder Schalter für Pakete unter Zustand 5, mit „In Vorbereitung“, ohne „enthalten“", async () => {
    const { paketZustand } = await import("../server/lib/paketstand.mjs");
    const { PAKETE_ROH } = await import("../server/lib/paketliste.mjs");
    const a = tmp("web-w4-");
    try {
      bauen(WEB, a);
      const seiten = htmlSeiten(a);
      /* Namen so, wie die Website sie druckt (nicht die App-Namen "Pflege und Rettungsdienst" usw.). */
      const WEBNAMEN = { sicherheit: "Sicherheitsdienst", pflege: "Pflege", klinik: "Klinik", industrie: "Industrie und Anlagen" };
      for (const p of PAKETE_ROH.filter((x) => !x.pflicht && paketZustand(x.id) < 5)) {
        expect(paketSpuren(a, { id: p.id, name: WEBNAMEN[p.id] }), `${p.id}: Preis oder Schalter`).toEqual([]);
      }
      for (const [f, html] of Object.entries(seiten)) {
        expect(html.includes("data-preis"), `${f}: data-preis`).toBe(false);
        expect(html.includes('name="paket"'), `${f}: Paketschalter`).toBe(false);
        expect(/Zwei Branchenpakete enthalten/.test(html), `${f}: „Zwei Branchenpakete enthalten“`).toBe(false);
        expect(/Branchenpakete ab \d+ €/.test(html), `${f}: „Branchenpakete ab N €“`).toBe(false);
        expect(/Branchenpaket · \+/.test(html), `${f}: „Branchenpaket · + N €“`).toBe(false);
        expect(/fünf Pakete|<strong>5<\/strong><span>Branchenpakete/.test(html), `${f}: „5 Branchenpakete“`).toBe(false);
      }
      for (const f of ["index.html", "branchen.html", "preise.html"]) expect(VORB.test(klartext(seiten[f])), `${f}: In Vorbereitung`).toBe(true);
      expect(klartext(seiten["preise.html"])).toContain("Branchenpakete: In Vorbereitung – noch nicht buchbar");
      expect(paketPreisSaetze(a), "kein Satz mit „Paket“ und „€“ oder „Euro“").toEqual([]);
    } finally {
      rmSync(a, { recursive: true, force: true });
    }
  });

  /* Mutanten der INHALTLICHEN Prüfung (nicht nur des Byte-Pins): ein frei getippter Preissatz zu Paketen wird gefunden. */
  bauprobe("Mutation: frei getippte Paketpreise in Fließtext oder Meta-Beschreibung machen die inhaltliche Prüfung rot", () => {
    const faelle = [
      ["Branchenpakete sind in Vorbereitung und noch nicht Teil der Rechnung.", "Branchenpakete kosten 59 bis 129 Euro im Monat."],
      ["else \"Die Branchenpakete sind in Vorbereitung und noch nicht buchbar. \"", "else \"Es kommt als Paket ab 59 € im Monat. \""],
      ['desc="Branchenpakete für Sicherheitsdienst, Pflege, Klinik sowie Industrie und Anlagen "', 'desc="Branchenpakete ab 59 € für Sicherheitsdienst, Pflege, Klinik sowie Industrie und Anlagen "'],
    ];
    for (const [alt, neu] of faelle) {
      const r = bauenMitQuelle((roh) => {
        const q = roh.replace(alt, neu);
        expect(q, `Mutationsstelle fehlt: ${alt.slice(0, 40)}`).not.toBe(roh);
        return q;
      });
      try {
        expect(paketPreisSaetze(r.wurzel).length, neu).toBeGreaterThan(0);
      } finally {
        r.aufraeumen();
      }
    }
  });

  bauprobe("fail-closed: ein neues Paket ohne Eintrag und ungültige Zustandswerte (9, „5“, 5.0) bleiben ohne Preis und Schalter", () => {
    const r = bauenMitQuelle((roh) => {
      let q = roh.replace("\nROLLEN = [", '\nPAKETE.append(dict(id="neumodul", name="Neues Modul", zielpreis=49, band="x", kurz="Kurz", punkte=["P"]))\n\nROLLEN = [');
      q = q.replace('"sicherheit": 3,', '"sicherheit": 9,').replace('"pflege": 3,', '"pflege": "5",').replace('"industrie": 3,', '"industrie": 5.0,');
      expect(q).not.toBe(roh);
      return q;
    });
    try {
      expect(Object.values(r.seiten).some((h) => h.includes("Neues Modul")), "das neue Modul wird gezeigt (Karten)").toBe(true);
      for (const p of [{ id: "neumodul", name: "Neues Modul" }, { id: "sicherheit", name: "Sicherheitsdienst" }, { id: "pflege", name: "Pflege" },
        { id: "industrie", name: "Industrie und Anlagen" }, { id: "klinik", name: "Klinik" }]) {
        expect(paketSpuren(r.wurzel, p), p.id).toEqual([]);
      }
      for (const [f, h] of Object.entries(r.seiten)) expect(h.includes("data-preis") || h.includes('name="paket"'), f).toBe(false);
      expect(klartext(r.seiten["preise.html"])).toContain("Branchenpakete: In Vorbereitung – noch nicht buchbar");
    } finally {
      r.aufraeumen();
    }
  });

  bauprobe("Gegenprobe: Zustand 5 für ein Paket zeigt Preis, Schalter und die Enterprise-Aussage (die Prüfung kann also rot werden)", () => {
    const r = bauenMitQuelle((roh) => {
      const q = roh.replace('"sicherheit": 3,', '"sicherheit": 5,');
      expect(q).not.toBe(roh);
      return q;
    });
    try {
      expect(paketSpuren(r.wurzel, { id: "sicherheit", name: "Sicherheitsdienst" }).length).toBeGreaterThan(0);
      expect(r.seiten["preise.html"]).toContain('value="sicherheit" data-preis="79"');
      expect(klartext(r.seiten["preise.html"])).toContain("Zwei Branchenpakete enthalten");
      for (const p of [{ id: "pflege", name: "Pflege" }, { id: "klinik", name: "Klinik" }, { id: "industrie", name: "Industrie und Anlagen" }]) {
        expect(paketSpuren(r.wurzel, p), p.id).toEqual([]);
      }
    } finally {
      r.aufraeumen();
    }
  });
});

/* ---------------------------------------------------------------------------------------------------------------------
   WEBSITE-W5 (V4-Gestaltung der Website, SSOT V4-5; Betreiberentscheidung 2026-11-04: V4-Logo verbindlich, Hell/Dunkel):
   Die Website trägt dieselbe Marke, Schrift und dieselben Farbtöne wie die Anwendung. Diese Proben halten die zweite
   Fassung in website/build.py gegen die eine Quelle (src/v4/tokens.js, public/*.svg, src/schrift/ — seit 2026-12-03 Instrument
   Sans aus der Designreferenz, vorher @fontsource-variable/inter) und prüfen
   im Bauergebnis den Weg in die Anwendung (ohne toten Anker, ohne Testen-Knopf) und den Hinweis vor der Markteinführung.
   --------------------------------------------------------------------------------------------------------------------- */
describe("website-quelle W5: V4-Marke, Tokens und Schrift = Anwendung", () => {
  const q = () => readFileSync(join(WEB, "build.py"), "utf8");

  /* V4-Tokens Version 3 (Designreferenz 2026-12-03): Früh/Spät/Nacht der Website in den Schichttönen der Referenz wie die
     Anwendung; als nicht-textliche Grafik (Punkte, Balken, Ring) >= 3:1 auf Kachel, Kachelgrund, Seitengrund und dem
     dunklen Band (WCAG 1.4.11). */
  it("Schichttöne der Website: frueh/spaet/nacht aus den Tokens, >= 3:1 auf allen Flächen", async () => {
    const T = await import("../src/v4/tokens.js");
    const { kontrastVon } = await import("../src/gestalt/lesbar.js");
    expect(q()).toContain('"hell": {"fruh": "frueh", "spat": "spaet", "nachtm": "nacht", "frei": "lineStark"}');
    expect(q()).toContain('"dunkel": {"fruh": "frueh", "spat": "spaet", "nachtm": "nacht", "frei": "lineStark"}');
    for (const thema of ["hell", "dunkel"]) {
      const f = T.V4_FARBEN[thema];
      const flaechen = thema === "hell" ? [f.flaeche, f.flaecheStill, f.bg] : [f.flaeche, f.flaecheStill, f.bg, f.sidebar, f.sidebarTief];
      for (const s of ["frueh", "spaet", "nacht"]) {
        for (const g of flaechen) expect(kontrastVon(f[s], g), `${thema} ${s} auf ${g}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("V4_FARBEN, V4_GLAS und V4_VERLAUF in build.py = src/v4/tokens.js (jeder Schlüssel, beide Erscheinungsbilder)", async () => {
    const T = await import("../src/v4/tokens.js");
    const block = /\nV4_FARBEN = \{\n([\s\S]*?)\n\}\n/.exec(q());
    expect(block, "V4_FARBEN fehlt in build.py").not.toBeNull();
    const [, hellTeil, dunkelTeil] = /"hell": \{([\s\S]*?)\},\s*"dunkel": \{([\s\S]*?)\},/.exec(block[1]) || [];
    const lesen = (t) => Object.fromEntries([...t.matchAll(/"(\w+)": "(#[0-9a-f]{6})"/g)].map((m) => [m[1], m[2]]));
    for (const [thema, teil] of [["hell", hellTeil], ["dunkel", dunkelTeil]]) {
      const web = lesen(teil || "");
      expect(Object.keys(web).length, thema).toBeGreaterThanOrEqual(20);
      for (const [k, v] of Object.entries(web)) expect(v, `${thema}.${k}`).toBe(T.V4_FARBEN[thema][k]);
    }
    const glas = /\nV4_GLAS = \{"hell": "([^"]+)", "dunkel": "([^"]+)"\}/.exec(q());
    expect([glas[1], glas[2]]).toEqual([T.V4_GLAS.hell.flaeche, T.V4_GLAS.dunkel.flaeche]);
    for (const thema of ["hell", "dunkel"]) {
      const verlauf = /\nV4_VERLAUF = \{([\s\S]*?)\n\}/.exec(q())[1];
      const m = new RegExp(`"${thema}": [{]"a": "([^"]+)", "b": "([^"]+)", "c": "([^"]+)"[}]`).exec(verlauf);
      expect({ a: m[1], b: m[2], c: m[3] }, `Verlauf ${thema}`).toEqual(T.V4_VERLAUF[thema]);
    }
  });

  it("Marke: assets/marke/* byte-gleich zu public/* (C-Bildmarke, Wortmarke hell/dunkel); kein Dreiband-Logo im Generator", () => {
    for (const f of ["centric-bildmarke.svg", "centric-wortmarke.svg", "centric-wortmarke-hell.svg"]) {
      expect(sha(join(WEB, "assets", "marke", f)), f).toBe(sha(join(WURZEL, "public", f)));
    }
    expect(q()).not.toMatch(/class="logo"|class="lb"|wortmarke-text/);
  });

  /* V4-Tokens Version 2 (Designreferenz 2026-12-03): Instrument Sans statt Inter; Quelle der Anwendung ist src/schrift/. */
  it("Schrift: Instrument-Sans-Dateien byte-gleich zur Anwendung (src/schrift/), mit Lizenztext (OFL 1.1)", () => {
    const anw = join(WURZEL, "src", "schrift");
    for (const f of ["instrument-sans-latin-wght-normal.woff2", "instrument-sans-latin-ext-wght-normal.woff2", "InstrumentSans-OFL.txt"]) {
      expect(sha(join(WEB, "assets", "fonts", f)), f).toBe(sha(join(anw, f)));
    }
    expect(readFileSync(join(anw, "InstrumentSans-OFL.txt"), "utf8")).toMatch(/^Copyright 2022 The Instrument Sans Project Authors[\s\S]*SIL OPEN FONT LICENSE Version 1\.1/);
    expect(existsSync(join(WEB, "assets", "fonts", "Inter-OFL.txt")), "Inter entfernt").toBe(false);
    expect(existsSync(join(WEB, "assets", "vendor")), "kein Drei.js mehr").toBe(false);
  });

  bauprobe("Bauergebnis: Weg in die Anwendung ohne Anker, kein Testen-Knopf, Hinweis vor Markteinführung, Hell/Dunkel, kein V3-Rest", () => {
    const a = tmp("web-w5-");
    try {
      bauen(WEB, a);
      const seiten = htmlSeiten(a);
      const APP = "https://app.centric-dienstplanung.de";
      const css = readFileSync(join(a, "assets", "style.css"), "utf8");
      expect(css).toMatch(/@media \(prefers-color-scheme:dark\)\{\s*:root:not\(\[data-thema="hell"\]\)/);
      expect(css).toContain(':root[data-thema="dunkel"]');
      /* Seit 2026-12-03 (Designreferenz) ist Instrument Sans wieder die Schrift; Jura, Geist, Halle, Drei.js bleiben weg. */
      expect(css).not.toMatch(/Jura|Geist|\.halle|three/i);
      expect(css).toContain("font-family:'Instrument Sans'");
      for (const [f, html] of Object.entries(seiten)) {
        const appZiele = [...html.matchAll(/href="(https:\/\/app\.[^"]*)"/g)].map((m) => m[1]);
        expect(appZiele.length, `${f}: Verweis zur Anmeldung`).toBeGreaterThan(0);
        expect([...new Set(appZiele)], `${f}: nur die Startadresse der Anwendung`).toEqual([`${APP}/`]);
        expect(/#(testen|anmelden)"/.test(html.replace(/id="anmelden"/g, "")), `${f}: toter Anker`).toBe(false);
        const knoepfe = [...html.matchAll(/<(a|button)\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => klartext(m[2]));
        expect(knoepfe.filter((t) => /testen/i.test(t)), `${f}: Knopf mit „testen“`).toEqual([]);
        expect(html, `${f}: Hinweis vor der Markteinführung`).toContain("Vor der Markteinführung:");
        expect(html, `${f}: Erscheinungsbild im Kopf`).toContain('<script src="assets/thema.js"></script>');
        expect(html, `${f}: Favicon = C-Bildmarke`).toContain('href="assets/marke/centric-bildmarke.svg"');
        expect(html, `${f}: keine Kundenstimmen`).not.toMatch(/<blockquote|class="stimmen"/);
        expect(html, `${f}: keine Halle`).not.toMatch(/halle|three\.min/);
      }
      expect(readFileSync(join(a, "assets", "thema.js"), "utf8")).toContain('"centric.thema"');
    } finally {
      rmSync(a, { recursive: true, force: true });
    }
  });
});

/* ---------------------------------------------------------------------------------------------------------------------
   Betreiberentscheidung CP-717-C2 (2026-12-01): Vor der Markteinführung nennt die Website keine unbelegten kommerziellen
   Zusagen — keine zugesicherte Verfügbarkeit, keine Supportzeiten oder Rückrufzusagen, keine kostenlose Einrichtung,
   Datenübernahme oder Schulung, keine Testzeit oder Kündigungsfrist, keinen „unabhängigen“ Kalender-Feed, keine Gratis-
   Zusage für Datenmitnahme oder den Betriebsrats-Zugang. Statt dessen der neutrale Satz. Muster sind lang und eindeutig
   (QS-5); die Mutationsprobe zeigt, dass jede Zusage wieder auffällt.
   --------------------------------------------------------------------------------------------------------------------- */
const NEUTRAL_SATZ = "Konditionen, Supportzeiten und Leistungsumfang werden individuell vereinbart; für die Vorveröffentlichung gelten keine Zusagen.";
const ZUSAGE_MUSTER = [
  ["Verfügbarkeit in Prozent", /\d+(?:,\d+)?\s?%\s+im\s+Monatsmittel|Verfügbarkeit\s+von\s+\d+(?:,\d+)?\s?%/],
  ["Supportzeiten", /[Ww]erktags?\s+(?:zwischen\s+)?\d{1,2}(?:[.:]\d{2})?\s*(?:und|–|-|bis)\s*\d{1,2}(?:[.:]\d{2})?\s*Uhr/],
  ["Rückrufzusage", /[Bb]evorzugte[rn]?\s+Rückruf/],
  ["Testzeit", /\d+\s+Tage\s+testen|Testphase\s+läuft\s+\d+\s+Tage/],
  ["Kündigungsfrist", /monatlich\s+kündbar|keine\s+Mindestlaufzeit/],
  ["kostenlose Einrichtung", /gehören\s+zum\s+Einstieg|sind\s+Teil\s+des\s+Einstiegs|Was\s+kostet\s+die\s+Einrichtung\?\s+Nichts/],
  ["Datenmitnahme gratis", /ohne\s+Zusatzkosten|in\s+jeder\s+Stufe\s+enthalten/],
  ["Betriebsrats-Zugang gratis", /Prüfzugang[^.]{0,80}kostenfrei|[Kk]ostenfreie[rn]?,?\s+rein\s+lesende[rn]?\s+Zugang|Zugänge\s+für\s+den\s+Betriebsrat\s+sind\s+kostenfrei|Kostenfrei,\s+in\s+jedem\s+Tarif/],
  ["unabhängiger Kalender-Feed", /Kalender-Feed[^.]{0,60}unabhängig\s+von\s+der\s+Anwendung/],
  ["Jahresrechnung", /Jahresrechnung\s+ist\s+möglich/],
  /* Review #729 A1/A2: Gratis- und Export-Zusagen auch im Preismodell und in den Seitenbeschreibungen. */
  ["Gratis-Zugänge", /unbegrenzt\s+und\s+kostenfrei|kostet\s+Einstellen\s+nichts|[Ww]er\s+geplant\s+wird,\s+kostet\s+nichts|Betriebsrat\s+kosten\s+nichts/],
  ["Export-Zusage", /[Dd]atenmitnahme\s+jederzeit|[Vv]ollständige[rn]?\s+Export|Teil\s+jedes\s+Tarifs|Funktionsumfang\s+aller\s+Tarife|exportieren\s+vollständig/],
  /* A3: in den AGB (Rechtstext, Klauseln unverändert) nur unter dem Entwurfshinweis erlaubt, sonst nirgends. */
  ["Testphase gratis", /Testphase\s+beträgt\s+\d+\s+Tage|ist\s+unentgeltlich/, "agb-entwurf"],
  ["Zugänge unentgeltlich", /sind\s+unentgeltlich\s+und\s+in\s+der\s+Zahl\s+nicht\s+begrenzt/, "agb-entwurf"],
  ["Export jederzeit vollständig", /jederzeit\s+vollständig/, "agb-entwurf"],
];
const ENTWURF_HINWEIS = "Vertragsentwurf. In der Vorveröffentlichung gelten keine Zusagen; Konditionen, Testphase, Laufzeit, Abrechnung und Datenmitnahme werden im Einzelvertrag vereinbart.";
function zusagen(seiten) {
  const aus = [];
  for (const [f, html] of Object.entries(seiten)) {
    const t = klartext(html);
    const entwurf = f === "agb.html" && t.includes(ENTWURF_HINWEIS);
    for (const [was, re, ausnahme] of ZUSAGE_MUSTER) {
      if (ausnahme === "agb-entwurf" && entwurf) continue;
      const m = re.exec(t);
      if (m) aus.push(`${f}: ${was}: „${m[0]}“`);
    }
  }
  return aus;
}
/** Alle Texte, die Besucher sehen: die HTML-Seiten und das Skript des Preisrechners (assets/site.js schreibt Sätze in die Seite). */
function sichtbareTexte(wurzel) {
  return { ...htmlSeiten(wurzel), "assets/site.js": readFileSync(join(wurzel, "assets", "site.js"), "utf8") };
}

describe("website-quelle CP-717-C2: keine unbelegten kommerziellen Zusagen", () => {
  bauprobe("gebauter Text ohne Verfügbarkeits-, Support-, Test-, Kündigungs- und Gratis-Zusagen; neutraler Satz auf Kontakt und Preise", () => {
    const a = tmp("web-c2-");
    try {
      bauen(WEB, a);
      const seiten = htmlSeiten(a);
      expect(zusagen(sichtbareTexte(a))).toEqual([]);
      for (const f of ["kontakt.html", "preise.html"]) expect(klartext(seiten[f]), f).toContain(NEUTRAL_SATZ);
      expect(klartext(seiten["agb.html"]), "AGB § 7 ohne zugesicherte Verfügbarkeit").toContain("Ohne eine solche Vereinbarung wird keine bestimmte Verfügbarkeit geschuldet.");
      expect(klartext(seiten["agb.html"]), "AGB: Entwurfshinweis am Kopf").toContain(ENTWURF_HINWEIS);
      const agb = klartext(seiten["agb.html"]);
      expect(agb.indexOf(ENTWURF_HINWEIS), "Entwurfshinweis vor § 1").toBeLessThan(agb.indexOf("§ 1 Geltungsbereich"));
    } finally {
      rmSync(a, { recursive: true, force: true });
    }
  });

  bauprobe("Mutation: jede frühere Zusage, wieder eingesetzt, macht die Prüfung rot", () => {
    const faelle = [
      ["Ohne eine solche Vereinbarung wird keine bestimmte Verfügbarkeit geschuldet.", "Wir schulden eine Verfügbarkeit von 99 % im Monatsmittel."],
      ["Supportzeiten und Supportleistungen werden individuell vereinbart.", "Werktags 7 – 18 Uhr. Für Enterprise ein bevorzugter Rückruf."],
      ["Umfang nach individueller\n        Vereinbarung.", "Ersteinrichtung und eine Planerschulung sind Teil des Einstiegs."],
      ["Die Anwendung exportiert in offenen Formaten.", "Jederzeit, vollständig, in offenen Formaten — in jeder Stufe enthalten. Monatlich kündbar, 30 Tage testen."],
      /* Mutationsstelle nachgezogen (W4, 2026-12-03): „Protokoll“ → „Modulprotokoll“, weil der Server dem Betriebsrat
         nur das Modulprotokoll (Positivkatalog) liefert, kein Betriebsprotokoll (docs/handbuch/betriebsrat.md). */
      ["Rein lesender Prüfzugang auf\n        Pläne und Modulprotokoll.", "Rein lesender Prüfzugang auf Pläne und Modulprotokoll. Kostenfrei, in jedem Tarif."],
      ["Exportierte Pläne liegen als Datei vor und bleiben ohne Verbindung lesbar.", "Der Kalender-Feed und exportierte Pläne funktionieren unabhängig von der Anwendung."],
      ["Im vorläufigen Preismodell bestimmen zwei Entscheidungen den Preis:", "Beschäftigte, Sub-Planer und Betriebsrat sind unbegrenzt und kostenfrei. Den Preis bestimmen:"],
      ["Bezahlt wird, wer plant — im vorläufigen Preismodell zählen Planer-Zugänge und Standorte. ", "Der vollständige Export ist Teil jedes Tarifs. "],
      /* Ohne Entwurfshinweis fallen die unveränderten AGB-Klauseln (§ 3, § 4, § 9) wieder auf. */
      ['<p class="muster" id="entwurf"><strong>Vertragsentwurf.</strong>', '<p class="muster" id="entwurf"><strong>Fassung.</strong>'],
      /* Review #729 B-1: der Satz im Preisrechner (assets/site.js) wird ebenso geprüft. */
      ['"zehn weitere einstellen. Im vorl', '"zehn weitere einstellen. Wer geplant wird, kostet nichts. Im vorl'],
    ];
    for (const [alt, neu] of faelle) {
      const r = bauenMitQuelle((roh) => {
        const q = roh.replace(alt, neu);
        expect(q, `Mutationsstelle fehlt: ${alt.slice(0, 40)}`).not.toBe(roh);
        return q;
      });
      try {
        expect(zusagen(sichtbareTexte(r.wurzel)).length, neu).toBeGreaterThan(0);
      } finally {
        r.aufraeumen();
      }
    }
  });
});
