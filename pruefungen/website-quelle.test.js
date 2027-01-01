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
    /* Crystal 1.5 (CR15-A): Geist (OFL 1.1) und alle 5 kanonischen Original-SVGs unter assets/marke/. */
    for (const f of ["build.py", "README.md", "README-QUELLE.md", "DIST-SHA256", "assets/fonts/Geist.woff2",
      "assets/fonts/Geist-OFL.txt", "assets/marke/centric15-logo.svg", "assets/marke/centric15-icon.svg",
      "assets/marke/centric15-inverse.svg", "assets/marke/amber-inverse.svg", "assets/marke/amber-icon.svg"]) {
      expect(existsSync(join(WEB, f)), f).toBe(true);
    }
  });

  it("kein Bauergebnis und keine Datei ueber 5 MB in website/", () => {
    const alle = dateien(WEB);
    expect(alle.filter((f) => f.startsWith("dist/") || f.includes("__pycache__"))).toEqual([]);
    for (const f of alle) expect(statSync(join(WEB, f)).size, f).toBeLessThan(5 * 1024 * 1024);
  });

  it("DIST-SHA256 ist gueltig: 39 Dateien (W-WEB-03: +danke.html, +assets/ads-config.js, +assets/consent-ads.js; 17 Seiten), sortiert, LF, keine Pfade nach draussen", () => {
    const roh = readFileSync(LISTE, "utf8");
    expect(roh.includes("\r")).toBe(false);
    const m = liste();
    const namen = Object.keys(m);
    expect(namen.length).toBe(39);
    expect(namen).toEqual([...namen].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
    for (const n of namen) expect(n.startsWith("/") || n.includes("..")).toBe(false);
  });

  it("build.py importiert nur Standardmodule ohne Netzzugriff", () => {
    const q = readFileSync(join(WEB, "build.py"), "utf8");
    const module = [...q.matchAll(/^\s*(?:import|from)\s+([A-Za-z0-9_., ]+?)(?:\s+import\b.*)?$/gm)]
      .flatMap((t) => t[1].split(",").map((s) => s.trim().split(".")[0]));
    const erlaubt = new Set(["base64", "datetime", "hashlib", "json", "math", "os", "re", "shutil", "sys"]);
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
      const lic = join(q, "assets", "fonts", "Geist-OFL.txt");
      writeFileSync(lic, `${readFileSync(lic, "utf8")}x`);
      bauen(q, o2);
      const s2 = summen(o2);
      expect(s2["assets/fonts/Geist-OFL.txt"]).not.toBe(l["assets/fonts/Geist-OFL.txt"]);
    } finally {
      for (const d of [q, o1, o2]) rmSync(d, { recursive: true, force: true });
    }
  });
});

/* ---------------------------------------------------------------------------------------------------------------------
   WEBSITE-W4 Preise aus der Preisquelle (Koordinator 03.12.2026; ENTSCHEIDUNG-PREISE-INTELLIGENCE-2026-12-03,
   „Grenzen der Umsetzung“): build.py nennt keine eigene Zahl. Es liest website/preise.json = websitePreise() aus
   server/lib/preise.mjs (Freigabestand FREIGABE_STAND, Paketzustand, Leistungszeilen), erzeugt von
   werkzeug/website-preise.mjs; Intelligence und das Credit-Zusatzpaket stehen nicht darin und erscheinen nicht.
   Beträge erscheinen mit ihrem Stufenhinweis: Solange ein Block nicht „buchbar“ ist, steht nahe jedem Betrag die
   Kennzeichnung „<Stufe> – noch nicht buchbar“, damit nichts wie ein buchbares Angebot wirkt. Schalter im Rechner und
   „inklusive“ nur für ein buchbares Paket (P2-39, G9). Fail-closed: fehlender Block oder unbekannte Stufe bricht den Bau ab (W14);
   ein Betrag, der keine Zahl ist, erscheint nicht; ein Paket ohne Eintrag hat keinen Preis.
   --------------------------------------------------------------------------------------------------------------------- */
const VORB = /in vorbereitung/i;
const KENNZ = /(Geplant|Technisch verfügbar|Freigegeben) – noch nicht buchbar/;
const htmlSeiten = (wurzel) => Object.fromEntries(dateien(wurzel).filter((f) => f.endsWith(".html"))
  .map((f) => [f, readFileSync(join(wurzel, f), "utf8")]));
/** Schalter eines Pakets im Rechner (nur für buchbare Pakete erlaubt). */
function paketSchalter(wurzel, id) {
  return Object.entries(htmlSeiten(wurzel)).filter(([, html]) => html.includes(`value="${id}"`)).map(([f]) => f);
}
/** Inhaltliche Prüfung: Sätze (Blockgrenze oder Satzende) und Meta-Beschreibungen mit „Paket…“ und „€“/„Euro“, die
 *  keine Stufenkennzeichnung tragen. Ein Paketbetrag ohne „noch nicht buchbar“ wirkt wie ein Angebot. */
function paketPreisSaetze(wurzel) {
  const aus = [];
  for (const [f, html] of Object.entries(htmlSeiten(wurzel))) {
    const metas = [...html.matchAll(/<meta[^>]*\bcontent="([^"]*)"/g)].map((m) => m[1]);
    const text = html.replace(/<(script|style)[\s\S]*?<\/\1>/g, " ")
      .replace(/<\/?(p|li|h[1-6]|div|article|section|td|th|tr|dd|dt|br|figcaption|blockquote|label|legend|summary|details)\b[^>]*>/g, "\n")
      .replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;|&#8239;/g, " ").replace(/&amp;/g, "&");
    const saetze = [...text.split("\n"), ...metas].flatMap((z) => z.split(/(?<=[.!?])\s+/)).map((z) => z.replace(/\s+/g, " ").trim());
    for (const z of saetze) if (/paket/i.test(z) && /€|euro/i.test(z) && !KENNZ.test(z)) aus.push(`${f}: ${z}`);
  }
  return aus;
}
/** Jede Stelle, an der `zahl` im Klartext einer Seite steht, ohne Kennzeichnung in den folgenden `weite` Zeichen. */
function ohneKennzeichnung(seiten, zahl, weite = 400) {
  const aus = [];
  for (const [f, html] of Object.entries(seiten)) {
    const t = klartext(html);
    for (let i = t.indexOf(zahl); i >= 0; i = t.indexOf(zahl, i + 1)) {
      if (!KENNZ.test(t.slice(i, i + weite))) aus.push(`${f}: „${t.slice(Math.max(0, i - 40), i + 60)}“`);
    }
  }
  return aus;
}
/** Baut eine Kopie der Quelle; `aenderung` ändert build.py, `preisAenderung` die Daten aus preise.json (Objekt). */
function bauenMitQuelle(aenderung, preisAenderung) {
  const q = tmp("web-w4q-");
  const o = tmp("web-w4o-");
  try {
    cpSync(WEB, q, { recursive: true });
    const bp = join(q, "build.py");
    const roh = readFileSync(bp, "utf8");
    const neu = aenderung ? aenderung(roh) : roh;
    if (neu !== roh) writeFileSync(bp, neu);
    if (preisAenderung) {
      const pj = join(q, "preise.json");
      const d = JSON.parse(readFileSync(pj, "utf8"));
      writeFileSync(pj, JSON.stringify(preisAenderung(d) || d));
    }
    bauen(q, o);
    return { seiten: htmlSeiten(o), wurzel: o, aufraeumen: () => rmSync(o, { recursive: true, force: true }) };
  } catch (e) {
    rmSync(o, { recursive: true, force: true });
    throw e;
  } finally {
    rmSync(q, { recursive: true, force: true });
  }
}
const rohDateien = (wurzel) => dateien(wurzel).map((f) => [f, readFileSync(join(wurzel, f), "latin1")]).filter(([f]) => !/\.(ttf|woff2?)$/.test(f));
const treffer = (wurzel, zahl) => rohDateien(wurzel).filter(([, t]) => t.includes(zahl)).map(([f]) => f);

/* Sentinel: eindeutige Beträge in preise.json, unabhängig von Schreibweise, Namen und Markup. */
const SENT = { basis: 97311, pro: 97312, enterprise: 97313, corporate: 97314, planer: 97321, band: [0, 97331, 97332, 97333, 97334],
  sicherheit: 97301, pflege: 97302, klinik: 97303, industrie: 97304, persoenlich: 97341 };
const de = (n) => (n >= 1000 && Number.isInteger(n) ? `${Math.floor(n / 1000)}.${String(n % 1000).padStart(3, "0")}` : String(n));
/* Proben nehmen die echte Ableitung mit einem anderen Freigabestand bzw. Paketzustand, keine von Hand gesetzten Stufen. */
const ZUSTAND_NR = { buchbar: 5, freigegeben: 4, "technisch verfügbar": 3, geplant: 1 };
async function quelleMit({ grundtarife, paket = {} } = {}) {
  const { websitePreisDaten } = await import("../werkzeug/website-preise.mjs");
  const { FREIGABE_STAND } = await import("../server/lib/preise.mjs");
  const { paketZustand } = await import("../server/lib/paketstand.mjs");
  return websitePreisDaten(grundtarife ? { ...FREIGABE_STAND, grundtarife } : FREIGABE_STAND,
    (id) => ZUSTAND_NR[paket[id]] ?? paketZustand(id));
}
function sentinel(d) {
  for (const t of d.tarife.liste) t.grund = SENT[t.id];
  d.zusatzPlaner.preis = SENT.planer;
  d.standortStaffel.liste.forEach((z, i) => { z.zuschlag = SENT.band[i]; });
  for (const p of d.pakete.liste) if (Object.hasOwn(SENT, p.id)) p.preis = SENT[p.id];
  d.einrichtung.basis = SENT.persoenlich;
  d.einrichtung.persoenlichAb = SENT.persoenlich;
  return d;
}

describe("website-quelle W4: Preise nur aus der Preisquelle, mit Stufenkennzeichnung", () => {
  it("website/preise.json = Ableitung der Preisquelle (node werkzeug/website-preise.mjs), Allowlist ohne interne Budgets/Staffeln", async () => {
    const { websitePreisDaten, alsText } = await import("../werkzeug/website-preise.mjs");
    const roh = readFileSync(join(WEB, "preise.json"), "utf8");
    expect(roh, "preise.json veraltet: node werkzeug/website-preise.mjs").toBe(alsText(websitePreisDaten()));
    const d = JSON.parse(roh);
    expect(Object.keys(d)).toContain("intelligence");
    expect(Object.keys(d)).toContain("creditNachbuchungen");
    expect(roh).not.toMatch(/"(?:apiBudget|apiBudgetErhoehung|gilt|hoechstKunden|staffeln|individualStaffeln|bisMitarbeiter|kostenloseTage)"/);
  });

  it("build.py führt keine eigene Preisliste: keine Beträge, keine Zustandstabelle, keine Zielpreise", () => {
    const q = readFileSync(join(WEB, "build.py"), "utf8");
    expect(q).not.toMatch(/PAKET_ZUSTAND\s*=|zielpreis|\bgrund=\d|ZUSATZ_PLANER\s*=\s*\d|KONTAKT_AB_\w+\s*=\s*\d/);
    expect(q, "kein Betrag mit Eurozeichen im Quelltext").not.toMatch(/\d\s?(€|\\u20ac|Euro)/);
    expect(q, "Standortstaffel nicht als Zahlentabelle").not.toMatch(/\(\s*\d+\s*,\s*\d+\s*,\s*"[^"]*Personen"\s*\)/);
    expect(q).toContain('open(os.path.join(QUELLE, "preise.json")');
  });

  bauprobe("Sentinel heute: jeder Betrag der Quelle erscheint; nicht buchbare (Tarife, sicherheit, klinik) gekennzeichnet; buchbare (pflege, industrie) als Schalter", async () => {
    const d = sentinel(await quelleMit());
    const r = bauenMitQuelle(null, () => d);
    try {
      const preise = r.seiten["preise.html"];
      for (const id of ["basis", "pro", "enterprise", "corporate"]) {
        expect(treffer(r.wurzel, de(SENT[id])), `Tarif ${id} HTML`).toEqual(expect.arrayContaining(["index.html", "preise.html"]));
        expect(treffer(r.wurzel, String(SENT[id])), `Tarif ${id} JS`).toEqual(expect.arrayContaining(["assets/site.js"]));
      }
      for (const z of [SENT.planer, SENT.persoenlich, SENT.sicherheit, SENT.pflege, SENT.klinik, SENT.industrie]) {
        expect(preise, `Betrag ${z} auf preise.html`).toContain(de(z));
      }
      for (const z of [SENT.basis, SENT.pro, SENT.enterprise, SENT.corporate, SENT.planer, SENT.persoenlich]) {
        expect(ohneKennzeichnung(r.seiten, de(z)), `Betrag ${z} ohne Kennzeichnung`).toEqual([]);
      }
      expect(preise).toContain('id="preisrechner"');
      expect(klartext(preise)).toContain("Geplantes Angebot (Monatsnetto)");
      for (const id of ["sicherheit", "pflege", "klinik", "industrie"]) {
        expect(paketSchalter(r.wurzel, id), id).toEqual(["preise.html"]);
        expect(preise).toContain(`value="${id}" data-preis="${SENT[id]}"`);
      }
      expect(klartext(preise)).toMatch(/Technisch verfügbar – noch nicht buchbar/);
      expect(preise).not.toMatch(/"(?:apiBudget|gilt|hoechstKunden|staffeln)"/);
    } finally {
      r.aufraeumen();
    }
  });

  bauprobe("Gegenprobe: Tarife buchbar und klinik explizit nicht buchbar — Beträge ohne Kennzeichnung; klinik bleibt gekennzeichnet", async () => {
    const d = sentinel(await quelleMit({ grundtarife: "buchbar", paket: { sicherheit: "buchbar", klinik: "technisch verfügbar" } }));
    const r = bauenMitQuelle(null, () => d);
    try {
      const t = klartext(r.seiten["preise.html"]);
      expect(t).toContain(de(SENT.basis));
      expect(ohneKennzeichnung({ "preise.html": r.seiten["preise.html"] }, de(SENT.basis), 60).length, "buchbar: ohne Kennzeichnung").toBeGreaterThan(0);
      expect(t).not.toContain("Geplanter Monatsbetrag");
      for (const id of ["sicherheit", "pflege", "industrie"]) {
        expect(r.seiten["preise.html"]).toContain(`value="${id}" data-preis="${SENT[id]}"`);
      }
      expect(t).toMatch(/Im Tarif Enterprise sind 2 Branchenpakete, im Tarif Corporate 3 nach Wahl enthalten/);
      expect(paketSchalter(r.wurzel, "klinik"), "klinik").toEqual([]);
      expect(ohneKennzeichnung(r.seiten, de(SENT.klinik)), "Klinik bleibt gekennzeichnet").toEqual([]);
    } finally {
      r.aufraeumen();
    }
  });

  bauprobe("P14 (2026-12-19): Schalter für alle 4 buchbaren Branchenpakete (industrie, klinik, pflege, sicherheit); Grundtarife weiter gekennzeichnet", () => {
    const a = tmp("web-w4-");
    try {
      bauen(WEB, a);
      const seiten = htmlSeiten(a);
      for (const id of ["sicherheit", "pflege", "klinik", "industrie"]) expect(paketSchalter(a, id), `${id}: Schalter`).toEqual(["preise.html"]);
      for (const [f, html] of Object.entries(seiten)) {
        expect(/Branchenpakete ab \d+ €/.test(html), `${f}: „Branchenpakete ab N €“`).toBe(false);
      }
      for (const f of ["index.html", "branchen.html", "preise.html"]) {
        expect(klartext(seiten[f]), `${f}: Geplantes Angebot`).toContain("Geplantes Angebot");
      }
      for (const f of ["index.html", "preise.html"]) {
        expect(klartext(seiten[f]), `${f}: Grundtarife noch nicht buchbar`).toMatch(/Technisch verfügbar – noch nicht buchbar/);
      }
      expect(klartext(seiten["index.html"])).toContain("Geplantes Angebot zum Kundenstart");
      expect(klartext(seiten["branchen.html"])).toContain("Geplantes Angebot zum Kundenstart");
      expect(klartext(seiten["preise.html"])).toContain("Branchenpakete sind als geplantes Angebot im Rechner wählbar");
      expect(klartext(seiten["preise.html"]), "Leistungszeilen in Vorbereitung gekennzeichnet").toMatch(/Kalender-Feed und Weckzeiten – in Vorbereitung/);
    } finally {
      rmSync(a, { recursive: true, force: true });
    }
  });

  /* Mutanten der INHALTLICHEN Prüfung (nicht nur des Byte-Pins): ein frei getippter, ungekennzeichneter Paketpreis wird gefunden. */
  bauprobe("Mutation: frei getippte Paketpreise in Fließtext oder Meta-Beschreibung machen die inhaltliche Prüfung rot", () => {
    const faelle = [
      ['"und Specialized. " + paket_status_kurz() + " "', '"und Specialized. kosten 59 bis 129 Euro im Monat. "'],
      ['desc=paket_branchen_desc(),', 'desc="Branchenpakete ab 59 € für Sicherheitsdienst, Pflege, Klinik sowie Industrie und Anlagen",'],
      ['return f"+ {euro(pr)} netto je Monat und Betrieb" + (f" · {k}" if k else "")', 'return f"+ {euro(pr)} netto je Monat und Betrieb"'],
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

  /* W14 (Koordinator 03.12.): fehlender Block und unbekannte Stufe brechen den Bau jetzt ab — geprüft unten in
     „website-quelle W14“ (auch „Buchbar“ statt „buchbar“). Hier bleiben die Fälle, die der Bau übersteht. */
  bauprobe("fail-closed: Paket ohne Eintrag, unechte Werte („true“, „79“), „buchbar“ ohne echtes alsPreis, fehlender Betrag", () => {
    const r = bauenMitQuelle(
      (roh) => roh.replace("\nROLLEN = [", '\nPAKETE.append(dict(id="neumodul", name="Neues Modul", band="x", kurz="Kurz", punkte=["P"]))\n\nROLLEN = ['),
      (d) => {
        const p = (id) => d.pakete.liste.find((x) => x.id === id);
        Object.assign(p("sicherheit"), { stufe: "buchbar", alsPreis: "true", preis: 97301 });
        Object.assign(p("pflege"), { stufe: "buchbar", alsPreis: true, preis: "97302" });
        Object.assign(p("industrie"), { stufe: "buchbar", alsPreis: 1, preis: 97304 });
        d.tarife.stufe = "buchbar";
        d.tarife.alsPreis = "true";
        delete d.zusatzPlaner.preis;
        return d;
      });
    try {
      expect(Object.values(r.seiten).some((h) => h.includes("Neues Modul")), "das neue Modul wird gezeigt (Karten)").toBe(true);
      for (const id of ["neumodul", "sicherheit", "pflege", "industrie", "klinik"]) expect(paketSchalter(r.wurzel, id), id).toEqual([]);
      expect(treffer(r.wurzel, "97302"), "Preis, der keine Zahl ist").toEqual([]);
      for (const z of ["97301", "97304"]) expect(ohneKennzeichnung(r.seiten, z), z).toEqual([]);
      expect(klartext(r.seiten["preise.html"]), "buchbar ohne echtes alsPreis = geplant").toMatch(/Geplant – noch nicht buchbar/);
      expect(r.seiten["preise.html"].includes('id="preisrechner"'), "ohne Planerpauschale kein Rechner").toBe(false);
      expect(r.seiten["preise.html"].includes("data-preis")).toBe(false);
    } finally {
      r.aufraeumen();
    }
  });
});

/* ---------------------------------------------------------------------------------------------------------------------
   E6-4 (Q-D, docs/acc45/E6-MODULSTAND.md): Die Paketabschnitte der Branchen-Seite nennen den tatsächlichen Umfang aus der
   Registry (server/lib/branchenmodule.mjs, paketliste.mjs), nicht mehr einen „Geplanten Umfang“. Der Umfang steht mit in
   website/preise.json (werkzeug/website-preise.mjs, je Paket `umfang`). Status eines Pakets mit Stufe „technisch verfügbar“
   und nur vorläufigen Modulen: „Technisch fertig, im Testbetrieb freischaltbar – noch nicht buchbar, fachliche Abnahme
   offen“. Die Preis-Stufenkennzeichnung bleibt; fail-closed: unbekannter Modulstatus bricht den Bau ab, ein Paket ohne
   Umfang oder mit Stufe „geplant“ bleibt „In Vorbereitung“. Keine Werbeaussage über Abnahme oder Kompatibilität.
   --------------------------------------------------------------------------------------------------------------------- */
const TESTBETRIEB = "Nur im Pilotbetrieb nach Freischaltung durch den Betreiber – noch nicht buchbar, fachliche Abnahme offen";
/** Klartext des Paketabschnitts `id` einer Seite. */
function abschnitt(html, id) {
  const m = new RegExp(`<(section|article)[^>]*\\bid="${id}"[^>]*>([\\s\\S]*?)</\\1>`).exec(html);
  return m ? klartext(m[2]) : "";
}

describe("website-quelle E6-4: Paketumfang aus der Registry", () => {
  it("preise.json trägt je Paket mit Registry-Eintrag den Umfang der Registry (Module mit Name, Beschreibung, Status; verfuegbar)", async () => {
    const { BRANCHENMODULE } = await import("../server/lib/branchenmodule.mjs");
    const { PAKETE } = await import("../server/lib/paketliste.mjs");
    const d = JSON.parse(readFileSync(join(WEB, "preise.json"), "utf8"));
    for (const p of d.pakete.liste) {
      const quellId = PAKETE.some((x) => x.id === p.id) ? p.id : (p.aliasVon || null);
      const app = quellId ? PAKETE.find((x) => x.id === quellId) : null;
      if (!app) {
        expect(p.stufe, p.id).toBe("geplant");
        expect(p.umfang, p.id).toBeUndefined();
        continue;
      }
      const soll = BRANCHENMODULE.filter((m) => m.pakete.includes(app.id) && app.merkmale.includes(m.merkmal))
        .map((m) => ({ id: m.id, name: m.name, beschreibung: m.beschreibung, status: m.status }));
      expect(p.umfang, p.id).toEqual({ verfuegbar: app.verfuegbar, module: soll });
      expect(soll.length, p.id).toBeGreaterThan(0);
    }
  });

  bauprobe("Branchen-Seite: alle 4 Branchenpakete Buchbar (Zustand 5); Registry-Module, kein „Geplanter Umfang“", async () => {
    const { BRANCHENMODULE } = await import("../server/lib/branchenmodule.mjs");
    const a = tmp("web-e64-");
    try {
      bauen(WEB, a);
      const seiten = htmlSeiten(a);
      const br = seiten["branchen.html"];
      expect(klartext(br)).not.toContain("Geplanter Umfang");
      for (const id of ["sicherheit", "pflege", "klinik", "industrie"]) {
        const t = abschnitt(br, id);
        expect(t, `${id}: Abschnitt`).not.toBe("");
        expect(t, `${id}: Status`).toContain("Geplantes Angebot (Online-Buchung deaktiviert)");
        expect(t, `${id}: nicht Testbetrieb`).not.toContain(TESTBETRIEB);
        expect(t, `${id}: nicht „In Vorbereitung“`).not.toMatch(VORB);
        for (const m of BRANCHENMODULE.filter((x) => x.pakete.includes(id))) {
          expect(t, `${id}: Modul ${m.name}`).toContain(m.name);
          expect(t, `${id}: Beschreibung ${m.id}`).toContain(m.beschreibung);
        }
      }
      for (const falsch of ["Pflegequalifikationen mit Ablaufdatum", "mit eigener Anrechnung", "Wachbuch mit Übergabe und Vorkommnissen",
        "§ 34a-Sachkunde: Warnung"]) {
        for (const [f, html] of Object.entries(seiten)) expect(klartext(html), `${f}: ${falsch}`).not.toContain(falsch);
      }
      for (const f of ["index.html", "branchen.html", "preise.html"]) {
        expect(klartext(seiten[f]), `${f}: Status`).toContain("Geplantes Angebot");
        expect(klartext(seiten[f]), `${f}: keine Werbeaussage`).not.toMatch(/abgenommen|kompatib|zertifiziert|einsatzbereit/i);
      }
      for (const id of ["sicherheit", "pflege", "klinik", "industrie"]) {
        expect(abschnitt(br, id), `${id}: nicht in Vorbereitung`).not.toMatch(/in Vorbereitung/i);
      }
    } finally {
      rmSync(a, { recursive: true, force: true });
    }
  });

  bauprobe("fail-closed: unbekannter Modulstatus bricht den Bau ab", () => {
    expect(() => bauenMitQuelle(null, (d) => { d.pakete.liste.find((x) => x.umfang).umfang.module[0].status = "Freigegeben"; return d; }))
      .toThrow(/unbekannter Modulstatus 'Freigegeben'/);
  });

  bauprobe("fail-closed: Paket ohne Umfang oder mit Stufe „geplant“ bleibt „In Vorbereitung“, ohne Testbetrieb-Status", () => {
    const r = bauenMitQuelle(null, (d) => {
      const p = (id) => d.pakete.liste.find((x) => x.id === id);
      delete p("pflege").umfang;
      p("klinik").stufe = "geplant";
      p("industrie").umfang.module = [];
      p("sicherheit").stufe = "technisch verfügbar";
      p("sicherheit").alsPreis = false;
      return d;
    });
    try {
      const br = r.seiten["branchen.html"];
      for (const id of ["pflege", "klinik", "industrie"]) {
        const t = abschnitt(br, id);
        expect(t, id).toMatch(VORB);
        expect(t, id).not.toContain(TESTBETRIEB);
      }
      expect(abschnitt(br, "sicherheit")).toContain(TESTBETRIEB);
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

  it("Marke: 5 Crystal-1.5-Original-SVGs in website/assets/marke/ byte-gleich zu public/marke/, keine Alt-SVGs/#0B7C7C/#10222A", () => {
    const soll = ["centric15-logo.svg", "centric15-icon.svg", "centric15-inverse.svg", "amber-inverse.svg", "amber-icon.svg"];
    const ist = readdirSync(join(WEB, "assets", "marke")).filter((f) => f.endsWith(".svg")).sort();
    expect(ist).toEqual([...soll].sort());
    for (const f of soll) {
      const inh = readFileSync(join(WEB, "assets", "marke", f), "utf8");
      expect(inh, `${f}: keine Alt-Markenfarben`).not.toMatch(/#0B7C7C|#10222A/i);
      expect(inh, `${f}: SVG-Wurzel`).toContain("<svg ");
      expect(sha(join(WEB, "assets", "marke", f)), `${f}: byte-gleich zu public/marke/`).toBe(sha(join(WURZEL, "public", "marke", f)));
    }
    for (const alt of ["centric-bildmarke.svg", "centric-wortmarke.svg", "centric-wortmarke-hell.svg"]) {
      expect(existsSync(join(WURZEL, "public", alt)), `${alt} entfernt`).toBe(false);
    }
    expect(q()).not.toMatch(/centric-(bildmarke|wortmarke)|class="logo"|class="lb"|wortmarke-text/);
  });

  /* Crystal 1.5: Geist als einzige Schrift der Website, selbst gehostet, byte-gleich zu src/crystal15/Geist.woff2. */
  it("Schrift: Geist byte-gleich zur Anwendung (src/crystal15/), mit Lizenztext (OFL 1.1); keine alte Schrift", () => {
    expect(sha(join(WEB, "assets", "fonts", "Geist.woff2"))).toBe("19f9c92546aa300c312235e3125af1b81394d8db9a4bc4a425cd5b641d2d54e1");
    expect(readFileSync(join(WEB, "assets", "fonts", "Geist-OFL.txt"), "utf8")).toMatch(/^Copyright 2024 The Geist Project Authors[\s\S]*SIL Open Font License, Version 1\.1/);
    for (const alt of ["Inter-OFL.txt", "InstrumentSans-OFL.txt", "instrument-sans-latin-wght-normal.woff2", "instrument-sans-latin-ext-wght-normal.woff2"]) {
      expect(existsSync(join(WEB, "assets", "fonts", alt)), `${alt} entfernt`).toBe(false);
    }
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
      /* Crystal 1.5: Geist ist die Schrift; Jura, Instrument Sans, Halle, Drei.js bleiben weg. */
      expect(css).not.toMatch(/Jura|Instrument|\.halle|three/i);
      expect(css).toContain("font-family:Geist");
      for (const [f, html] of Object.entries(seiten)) {
        const appZiele = [...html.matchAll(/href="(https:\/\/app\.[^"]*)"/g)].map((m) => m[1]);
        expect(appZiele.length, `${f}: Verweis zur Anmeldung`).toBeGreaterThan(0);
        expect([...new Set(appZiele)], `${f}: nur die Startadresse der Anwendung`).toEqual([`${APP}/`]);
        expect(/#(testen|anmelden)"/.test(html.replace(/id="anmelden"/g, "")), `${f}: toter Anker`).toBe(false);
        const knoepfe = [...html.matchAll(/<(a|button)\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => klartext(m[2]));
        expect(knoepfe.filter((t) => /testen/i.test(t)), `${f}: Knopf mit „testen“`).toEqual([]);
        expect(html, `${f}: Hinweis vor der Markteinführung`).toContain("Geplantes Angebot zum Kundenstart:");
        const pfx = f === "404.html" ? "/" : "";
        expect(html, `${f}: Erscheinungsbild im Kopf`).toContain(`<script src="${pfx}assets/thema.js"></script>`);
        expect(html, `${f}: Favicon hell = centric15-icon`).toContain(`href="${pfx}assets/marke/centric15-icon.svg"`);
        expect(html, `${f}: Favicon dunkel = amber-icon`).toContain(`href="${pfx}assets/marke/amber-icon.svg"`);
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
      ["Einrichtung und Datenübernahme\n        nach der Konditionentabelle; Umfang der Schulung nach individueller\n        Vereinbarung.", "Ersteinrichtung und eine Planerschulung sind Teil des Einstiegs."],
      ["Die Anwendung exportiert in offenen Formaten.", "Jederzeit, vollständig, in offenen Formaten — in jeder Stufe enthalten. Monatlich kündbar, 30 Tage testen."],
      /* Mutationsstelle nachgezogen (W4, 2026-12-03): „Protokoll“ → „Modulprotokoll“, weil der Server dem Betriebsrat
         nur das Modulprotokoll (Positivkatalog) liefert, kein Betriebsprotokoll (docs/handbuch/betriebsrat.md). */
      ["Rein lesender Prüfzugang auf\n        Pläne und Modulprotokoll.", "Rein lesender Prüfzugang auf Pläne und Modulprotokoll. Kostenfrei, in jedem Tarif."],
      ["Exportierte Pläne liegen als Datei vor und bleiben ohne Verbindung lesbar.", "Der Kalender-Feed und exportierte Pläne funktionieren unabhängig von der Anwendung."],
      ["CENTRIC wächst mit Ihrem Unternehmen. Innerhalb Ihres Tarifs zahlen Sie", "Beschäftigte, Sub-Planer und Betriebsrat sind unbegrenzt und kostenfrei. Den Preis bestimmen:"],
      ["einen festen Preis — unabhängig davon, wie viele Ihrer verfügbaren Mitarbeiterplätze", "Der vollständige Export ist Teil jedes Tarifs. "],
      /* Ohne Entwurfshinweis fallen die unveränderten AGB-Klauseln (§ 3, § 4, § 9) wieder auf. */
      ['<p class="muster" id="entwurf"><strong>Vertragsentwurf.</strong>', '<p class="muster" id="entwurf"><strong>Fassung.</strong>'],
      /* Review #729 B-1: der Satz im Preisrechner (assets/site.js) wird ebenso geprüft. */
      ['" Standorte") + "). " + kap;', '" Standorte") + "). Wer geplant wird, kostet nichts.";'],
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

/* W14 Website-Low (Koordinator 03.12.): fail-closed im Bau, Kennzeichnung direkt am Betrag in Teaser und Staffel,
   FAQ zum Testbetrieb wie die Konditionen-Tabelle. */
function bauRc(preisAenderung) {
  const q = tmp("web-fc-q-");
  const o = tmp("web-fc-o-");
  try {
    cpSync(WEB, q, { recursive: true });
    const pj = join(q, "preise.json");
    const d = JSON.parse(readFileSync(pj, "utf8"));
    writeFileSync(pj, JSON.stringify(preisAenderung(d) || d));
    const env = { ...process.env, CENTRIC_OUT: o, PYTHONDONTWRITEBYTECODE: "1" };
    const r = spawnSync(PY, ["-B", "-I", join(q, "build.py")], { env, cwd: tmpdir(), encoding: "utf8" });
    return { status: r.status, text: `${r.stdout}\n${r.stderr}` };
  } finally {
    rmSync(q, { recursive: true, force: true });
    rmSync(o, { recursive: true, force: true });
  }
}

describe("website-quelle W14: fail-closed, Kennzeichnung am Betrag, FAQ Testbetrieb", () => {
  bauprobe("fail-closed: fehlender Block oder unbekannte Stufe bricht den Bau ab (rc ≠ 0), Gegenprobe rc 0", () => {
    const faelle = [
      ["Block tarife fehlt", (d) => { delete d.tarife; }],
      ["Block testbetrieb fehlt", (d) => { delete d.testbetrieb; }],
      ["Block pakete fehlt", (d) => { delete d.pakete; }],
      ["unbekannte Stufe Tarife", (d) => { d.tarife.stufe = "fast fertig"; }],
      ["Stufe fehlt Staffel", (d) => { delete d.standortStaffel.stufe; }],
      ["unbekannte Stufe Paket", (d) => { d.pakete.liste[0].stufe = "bald"; }],
      ["Schreibweise „Buchbar“", (d) => { d.pakete.liste.at(-1).stufe = "Buchbar"; }],
      ["Block zusatzPlaner fehlt", (d) => { delete d.zusatzPlaner; }],
    ];
    for (const [was, f] of faelle) {
      const r = bauRc(f);
      expect(r.status, `${was}: ${r.text.slice(-300)}`).not.toBe(0);
      expect(r.text, was).toMatch(/preise\.json: /);
    }
    expect(bauRc(() => {}).status, "unverändert").toBe(0);
  });

  bauprobe("Teaser (index.html) und Staffeltabelle (preise.html): jeder Betrag trägt die Kennzeichnung direkt daneben", () => {
    const a = tmp("web-w14-");
    try {
      bauen(WEB, a);
      const idx = readFileSync(join(a, "index.html"), "utf8");
      const teaser = [...idx.matchAll(/<span class="pt-preis">([^<]*)(<small class="pt-kennz">([^<]*)<\/small>)?<\/span>/g)];
      expect(teaser.length).toBe(5);
      for (const m of teaser.slice(0, 4)) expect(m[3], `Teaser ${m[1]}`).toMatch(KENNZ);
      expect(teaser[4][3]).toMatch(/^Preis auf Anfrage · (Geplant|Technisch verfügbar|Freigegeben) – noch nicht buchbar$/);
      const pr = readFileSync(join(a, "preise.html"), "utf8");
      expect(pr).toContain("Mehr Mitarbeiter. Gleicher Preis.");
      expect(pr).toContain("<th>Aktive MA</th>");
      expect(pr).toContain("ab 501");
    } finally {
      rmSync(a, { recursive: true, force: true });
    }
  });

  bauprobe("FAQ (preise.html, faq.html): Testbetrieb wie die Konditionen-Tabelle, nicht „individuell vereinbart“", () => {
    const a = tmp("web-w14f-");
    try {
      bauen(WEB, a);
      for (const f of ["preise.html", "faq.html"]) {
        const t = klartext(readFileSync(join(a, f), "utf8"));
        expect(t, f).not.toMatch(/mögliche Testphase werden individuell vereinbart/);
        expect(t, f).toMatch(/Der Testbetrieb: 30 Tage, 0 €, ohne Zahlungsdaten, endet ohne automatische Verlängerung \((Geplant|Technisch verfügbar|Freigegeben) – noch nicht buchbar\)\./);
      }
      expect(klartext(readFileSync(join(a, "preise.html"), "utf8"))).toMatch(/Testbetrieb 30 Tage, 0 €, ohne Zahlungsdaten/);
    } finally {
      rmSync(a, { recursive: true, force: true });
    }
  });

  /* Textabgleich 11.12.2026 (Beschluss 03.12. P-6): Einrichtung wie in der Konditionentabelle, kein „vorläufiges Preismodell“. */
  bauprobe("Einrichtung (FAQ, Leistungsumfang) wie die Konditionentabelle; kein „vorläufiges Preismodell“, Einrichtung nicht „individuell vereinbart“", () => {
    const a = tmp("web-einr-");
    try {
      bauen(WEB, a);
      const seiten = htmlSeiten(a);
      const pr = klartext(seiten["preise.html"]);
      expect(pr).toMatch(/Selbsteinrichtung 0 €; Basis 199 €; Business 499 €; Enterprise ab 1\.499 €; Corporate ab 2\.499 €; Individual ab 3\.999 €; Konzern nach Angebot; CSV-Selbstimport 0 € \((Geplant|Technisch verfügbar|Freigegeben) – noch nicht buchbar\)\./);
      expect(pr).toMatch(/Einrichtung Basis\s+199 € einmalig/);
      expect(pr).not.toMatch(/Konditionen von Einrichtung, Datenübernahme und Schulung werden individuell vereinbart/);
      for (const [f, html] of Object.entries(seiten)) {
        const t = klartext(html);
        expect(t, f).not.toMatch(/vorläufigen?\s+Preismodell/);
      }
      expect(readFileSync(join(a, "assets", "site.js"), "utf8")).not.toMatch(/vorl\\u00e4ufigen Preismodell/);
    } finally {
      rmSync(a, { recursive: true, force: true });
    }
  });
});

describe("website-quelle: Anfrageweg und Menü ohne Skript (13.12.)", () => {
  const q = () => readFileSync(join(WEB, "build.py"), "utf8");
  it("„Angebot anfragen“ wählt im Kontaktformular das Anliegen Angebot vor", () => {
    expect(q()).not.toMatch(/href="kontakt\.html#demo">Angebot anfragen/);
    expect(q().match(/href="kontakt\.html\?anliegen=angebot#demo">Angebot anfragen/g)).toHaveLength(3);
    expect(q()).toContain('<option data-anliegen="angebot">Angebot anfordern</option>');
    expect(q()).toContain("if (wunsch) wunsch.selected = true;");
  });
  it("ohne Skript kein toter Menüknopf, die Navigation ist sichtbar", () => {
    expect(q()).toContain('wurzel.classList.add("js");');
    expect(q()).toContain("html:not(.js) .burger{display:none}");
    expect(q()).toMatch(/html:not\(\.js\) \.nav\{display:flex;/);
  });
});

describe("website-quelle: Referenzbereich (Beschluss 102)", () => {
  it("die Liste ist leer: nichts Erfundenes in der Quelle", () => {
    expect(readFileSync(join(WEB, "build.py"), "utf8")).toContain("\nREFERENZEN = []\n");
  });

  bauprobe("ausgeblendet ohne Einträge; mit Zustimmung sichtbar und maskiert; ohne Zustimmung bricht der Bau ab", () => {
    const q = tmp("web-r-");
    const o = tmp("web-ro-");
    try {
      cpSync(WEB, q, { recursive: true });
      const bp = join(q, "build.py");
      const roh = readFileSync(bp, "utf8");
      const start = () => readFileSync(join(o, "index.html"), "utf8");
      bauen(q, o);
      expect(start()).not.toContain('id="referenzen"');
      const mit = (eintrag) => writeFileSync(bp, roh.replace("\nREFERENZEN = []\n", `\nREFERENZEN = [${eintrag}]\n`));
      const basis = '"art": "bewertung", "von": "Synthetischer Prüfbetrieb", "text": "<b>Probe</b>"';
      mit(`{${basis}, "zustimmung": {"am": "2026-12-13", "beleg": "Probe"}}`);
      bauen(q, o);
      expect(start()).toContain('id="referenzen"');
      expect(start()).toContain("&lt;b&gt;Probe&lt;/b&gt;");
      mit(`{${basis}}`);
      const r = spawnSync(PY, ["-B", "-I", bp], { env: { ...process.env, CENTRIC_OUT: o, PYTHONDONTWRITEBYTECODE: "1" }, cwd: tmpdir(), encoding: "utf8" });
      expect(r.status).not.toBe(0);
      expect(r.stderr).toContain("Zustimmung");
    } finally {
      rmSync(q, { recursive: true, force: true });
      rmSync(o, { recursive: true, force: true });
    }
  });
});

describe("website-quelle S3-06/S3-07/S3-08: tarife-vorschau, APP_EINSTIEG-Allowlist & Impressum-Parität", () => {
  it("S3-07: website/tarife-vorschau.json entspricht websiteTarifVorschauDaten() inkl. pakete & support, buchungAktiv=false", async () => {
    const { websiteTarifVorschauDaten, alsText } = await import("../werkzeug/website-preise.mjs");
    const roh = readFileSync(join(WEB, "tarife-vorschau.json"), "utf8");
    expect(roh, "tarife-vorschau.json veraltet: node werkzeug/website-preise.mjs").toBe(alsText(websiteTarifVorschauDaten()));
    const d = JSON.parse(roh);
    expect(d.buchungAktiv).toBe(false);
    expect(Array.isArray(d.pakete)).toBe(true);
    expect(d.pakete.length).toBeGreaterThan(0);
    expect(Array.isArray(d.support)).toBe(true);
    expect(d.support.find((s) => s.id === "priority")?.aktiv).toBe(false);
    expect(roh).not.toMatch(/"(?:apiBudget|apiBudgetErhoehung|gilt|hoechstKunden|staffeln|individualStaffeln|bisMitarbeiter|kostenloseTage)"/);
  });

  bauprobe("S3-08: app_einstieg_url erlaubt nur ?anliegen=/?tarif=/?demo=1 und ist opt-in (--app-uebergabe)", () => {
    const q = readFileSync(join(WEB, "build.py"), "utf8");
    expect(q).toContain("APP_EINSTIEG_ANLIEGEN_ALLOWLIST");
    expect(q).toContain("APP_EINSTIEG_TARIF_ALLOWLIST");
    const o = tmp("web-s308-");
    try {
      const env = { ...process.env, CENTRIC_OUT: o, PYTHONDONTWRITEBYTECODE: "1" };
      delete env.CENTRIC_APP;
      delete env.CENTRIC_WEBSITE;
      const r = spawnSync(PY, ["-B", "-I", join(WEB, "build.py"), "--app-uebergabe"], { env, cwd: tmpdir(), encoding: "utf8" });
      expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
      const preise = readFileSync(join(o, "preise.html"), "utf8");
      const demo = readFileSync(join(o, "demo.html"), "utf8");
      expect(preise).toContain("https://app.centric-dienstplanung.de/?anliegen=angebot&amp;tarif=basis");
      expect(preise).toContain("https://app.centric-dienstplanung.de/?anliegen=angebot&amp;tarif=individual");
      expect(demo).toContain("https://app.centric-dienstplanung.de/?anliegen=vorfuehrung&amp;demo=1");
    } finally {
      rmSync(o, { recursive: true, force: true });
    }
  });

  bauprobe("S3-06: --impressum-api-json prüft offline gegen Allowlist-Schema ohne vertrauliche IDs oder Werte-Leaks", () => {
    const d = tmp("web-s306-");
    const o = tmp("web-s306o-");
    try {
      const okPfad = join(d, "ok.json");
      writeFileSync(okPfad, JSON.stringify({
        ok: true,
        impressum: {
          firma: "CENTRIC Dienstplanung",
          anschrift: "Berliner Straße 49\n64839 Münster",
          email: "info@centric-dienstplanung.de",
          telefon: "+49 176 63872955",
        },
      }), "utf8");
      const env = { ...process.env, CENTRIC_OUT: o, PYTHONDONTWRITEBYTECODE: "1" };
      const rOk = spawnSync(PY, ["-B", "-I", join(WEB, "build.py"), "--impressum-api-json", okPfad], { env, cwd: tmpdir(), encoding: "utf8" });
      expect(rOk.status, `${rOk.stdout}\n${rOk.stderr}`).toBe(0);
      expect(rOk.stdout).toContain("Impressum-Parität OK");

      // Vertrauliche Felder werden fail-closed abgewiesen, ohne den Wert auszugeben
      const leakPfad = join(d, "leak.json");
      const geheimWert = "99/888/77777";
      writeFileSync(leakPfad, JSON.stringify({
        ok: true,
        impressum: {
          firma: "CENTRIC Dienstplanung",
          steuernummer: geheimWert,
        },
      }), "utf8");
      const rLeak = spawnSync(PY, ["-B", "-I", join(WEB, "build.py"), "--impressum-api-json", leakPfad], { env, cwd: tmpdir(), encoding: "utf8" });
      expect(rLeak.status).not.toBe(0);
      expect(rLeak.stderr).toContain("steuernummer");
      expect(rLeak.stderr).not.toContain(geheimWert);

      // „in Beantragung“ und Paritätsabweichung werden abgewiesen
      const beantragPfad = join(d, "beantrag.json");
      writeFileSync(beantragPfad, JSON.stringify({
        ok: true,
        impressum: {
          ustId: "in Beantragung",
        },
      }), "utf8");
      const rBeantrag = spawnSync(PY, ["-B", "-I", join(WEB, "build.py"), "--impressum-api-json", beantragPfad], { env, cwd: tmpdir(), encoding: "utf8" });
      expect(rBeantrag.status).not.toBe(0);
      expect(rBeantrag.stderr).toContain("ustId");
    } finally {
      rmSync(d, { recursive: true, force: true });
      rmSync(o, { recursive: true, force: true });
    }
  });
});
