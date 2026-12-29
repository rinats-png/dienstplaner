// Crystal 1.6 W-C07: Website-Kundensprache, Hero-Schärfung, Zeit-Sprung-Tokens & Crystal-Wahrung.
import { describe, it, expect } from "vitest";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pythonFinden, bauModus, PYTHON_FEHLT_TEXT, websiteBauen, seitenDateien, WEBSITE_QUELLE } from "../e2e/website.mjs";

const MODUS = bauModus(pythonFinden());
const bauprobe = MODUS === "lauf" ? it
  : MODUS === "fehler" ? (name) => it(name, () => { throw new Error(PYTHON_FEHLT_TEXT); })
    : it.skip;

const ENTITAETEN = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " ", "&#x27;": "'" };
const dekodiere = (s) => s.replace(/&(amp|lt|gt|quot|nbsp|#39|#x27);/g, (m) => ENTITAETEN[m]);

function oeffentlicherText(html) {
  const ohneScript = html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  const attribute = [...ohneScript.matchAll(/\b(?:content|alt|title|aria-label)="([^"]+)"/gi)]
    .map((m) => m[1])
    .join(" ");
  const sichtbar = ohneScript.replace(/<[^>]+>/g, " ");
  return dekodiere(`${sichtbar} ${attribute}`).replace(/\s+/g, " ").trim();
}

const VERBOTENER_JARGON = [
  /Zustand\s*[0-9]+/i,
  /\bWP-\d+\b/i,
  /\bPB-\d+\b/i,
  /\bBE-\d+\b/i,
  /\bFC-[A-Z0-9-]+\b/i,
  /\bPR\s*#\d+\b/i,
  /\bWave\b/i,
  /\bWelle\b/i,
  /\bSprint\b/i,
  /\bS[1-7]\b/,
  /Standort-\/Paketklassifikation/i,
  /Bewusst grob geschnitten/i,
  /ehrlich in Vorbereitung/i,
];

const SPRUNG_SOLL = [
  ["-10j", "−10 Jahre"],
  ["-4w", "−4 Wochen"],
  ["jahreswechsel", "Zum Jahreswechsel"],
  ["+4w", "+4 Wochen"],
  ["+10j", "+10 Jahre"],
  ["heute", "Heute"],
];

describe("Crystal 1.6 W-C07: Website-Kundensprache & Hero", () => {
  bauprobe("Hero behält H1 wortgleich, schärft Unterzeile und bewahrt CTA, Preise & SEO", () => {
    const out = websiteBauen(pythonFinden(), WEBSITE_QUELLE, { CENTRIC_WEBSITE_KONTAKT: "server" });
    try {
      const index = readFileSync(join(out, "index.html"), "utf8");
      const indexText = oeffentlicherText(index);
      expect(index).toContain("<h1>Ihr Dienstplan endet nicht im Dezember.</h1>");
      expect(indexText).toContain(
        "Legen Sie die Schichtfolge einmal fest. CENTRIC führt sie über den Jahreswechsel fort und zeigt, wo im Team noch jemand fehlt.",
      );
      expect(index).toContain('<a class="btn btn-primary btn-gross" href="kontakt.html#demo">Vorführung anfragen</a>');
      expect(index).toContain("<title>CENTRIC — Dienstplanung für rotierende Schichtbetriebe</title>");
      expect(index).toContain('<link rel="canonical" href="https://centric-dienstplanung.de/">');
      expect(index).toContain('<meta property="og:title" content="CENTRIC — Dienstplanung für rotierende Schichtbetriebe">');
      expect(index).toContain("Online-Buchung");
      expect(index).toMatch(/Online-Buchung (?:ist )?(?:noch |derzeit |aktuell noch )?(?:deaktiviert|geschlossen)/i);
      for (const preis of ["89 €", "249 €", "599 €", "999 €", "1.299 €"]) {
        expect(index, `Preis ${preis} erhalten`).toContain(preis);
      }
      expect(index).toContain("Acht Pakete sind im Preisrechner wählbar.");
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  bauprobe("Alle 17 gebauten HTML-Seiten enthalten null Entwicklerjargon (Zustand 5, WP-/PB-, Wave, PR #, S1-S7, Sprint)", () => {
    const out = websiteBauen(pythonFinden(), WEBSITE_QUELLE, { CENTRIC_WEBSITE_KONTAKT: "server" });
    try {
      const dateien = seitenDateien(out);
      expect(dateien.length).toBe(17);
      for (const f of dateien) {
        const text = oeffentlicherText(readFileSync(join(out, f), "utf8"));
        for (const muster of VERBOTENER_JARGON) {
          expect(text, `${f} darf ${muster} nicht enthalten`).not.toMatch(muster);
        }
      }
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  bauprobe("Auch bei gemischter Paketverfügbarkeit (verfügbar + in Vorbereitung) erscheint kein Zustand 5", () => {
    const kopie = mkdtempSync(join(tmpdir(), "centric-w07-mix-"));
    let out = null;
    try {
      cpSync(WEBSITE_QUELLE, kopie, { recursive: true });
      const preisePfad = join(kopie, "preise.json");
      const preise = JSON.parse(readFileSync(preisePfad, "utf8"));
      const logistik = preise.pakete.liste.find((p) => p.id === "logistik");
      expect(logistik).toBeTruthy();
      logistik.stufe = "geplant";
      logistik.alsPreis = false;
      writeFileSync(preisePfad, JSON.stringify(preise, null, 2), "utf8");

      out = websiteBauen(pythonFinden(), kopie, { CENTRIC_WEBSITE_KONTAKT: "server" });
      for (const f of seitenDateien(out)) {
        const text = oeffentlicherText(readFileSync(join(out, f), "utf8"));
        expect(text, `${f} (gemischt) ohne Zustand 5`).not.toMatch(/Zustand\s*[0-9]+/i);
        expect(text, `${f} (gemischt) ohne ehrlich in Vorbereitung`).not.toMatch(/ehrlich in Vorbereitung/i);
      }
      const startText = oeffentlicherText(readFileSync(join(out, "index.html"), "utf8"));
      const branchenText = oeffentlicherText(readFileSync(join(out, "branchen.html"), "utf8"));
      expect(startText).toContain("Online-Buchung aktuell noch geschlossen");
      expect(startText).toContain("Sieben Pakete sind im Preisrechner wählbar, ein weiteres in Vorbereitung.");
      expect(branchenText).toContain("Sieben Branchenpakete in drei Kategorien");
      expect(branchenText).toContain("kostenpflichtige Online-Buchung aktuell noch geschlossen");
      expect(branchenText).toContain("ein weiteres Branchenpaket ist in Vorbereitung.");
      expect(branchenText).not.toContain("ehrlich als");
    } finally {
      if (out) rmSync(out, { recursive: true, force: true });
      rmSync(kopie, { recursive: true, force: true });
    }
  });

  bauprobe("Interaktive Zeit-Sprung-Buttons nutzen saubere Kalender-Tokens in .plan-sprung", () => {
    const out = websiteBauen(pythonFinden(), WEBSITE_QUELLE, { CENTRIC_WEBSITE_KONTAKT: "server" });
    try {
      for (const seite of ["index.html", "demo.html"]) {
        const html = readFileSync(join(out, seite), "utf8");
        const gruppe = html.match(/<div class="plan-sprung"[^>]*>([\s\S]*?)<\/div>/);
        expect(gruppe, `${seite}: .plan-sprung vorhanden`).not.toBeNull();
        const knoepfe = [...gruppe[1].matchAll(/data-sprung="([^"]+)">([^<]+)<\/button>/g)]
          .map((m) => [m[1], m[2]]);
        expect(knoepfe, `${seite}: data-sprung-Tokens & Beschriftungen`).toEqual(SPRUNG_SOLL);
      }
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  bauprobe("Crystal-Wahrung: 0 Alt-Petrol, 0 Farb-Literale in crystal/tablet.css, Geist zuerst, Marken-SVGs byte-gleich", () => {
    const out = websiteBauen(pythonFinden(), WEBSITE_QUELLE, { CENTRIC_WEBSITE_KONTAKT: "server" });
    try {
      const crystalRoh = readFileSync(join(WEBSITE_QUELLE, "quelle", "crystal.css"), "utf8");
      const tabletRoh = readFileSync(join(WEBSITE_QUELLE, "quelle", "tablet.css"), "utf8");
      for (const [name, css] of [["crystal.css", crystalRoh], ["tablet.css", tabletRoh]]) {
        const ohneKommentare = css.replace(/\/\*[\s\S]*?\*\//g, "");
        expect(ohneKommentare, `${name}: keine Hex-/rgb-/hsl-Literale`).not.toMatch(/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/i);
        expect(ohneKommentare, `${name}: keine externen URLs`).not.toMatch(/url\(\s*['"]?(?:https?:)?\/\//i);
      }
      const style = readFileSync(join(out, "assets", "style.css"), "utf8");
      const optik = readFileSync(join(out, "assets", "optik.css"), "utf8");
      const schriftMuster = new RegExp(`--schrift:([^;]+)|${"font"}-${"family"}:([^;]+)`, "i");
      const schriftTreffer = style.match(schriftMuster);
      expect(schriftTreffer, "Schriftdeklaration vorhanden").not.toBeNull();
      const schriftWert = (schriftTreffer[1] || schriftTreffer[2]).trim();
      expect(schriftWert, "Geist steht an erster Stelle").toMatch(/^['"]?Geist\b/);
      const altPetrol = new RegExp(["017070", "0f766e", "0b7c7c", "10222a", "2c4e5c", "3e6478"].map((h) => `#${h}`).join("|"), "i");
      expect(`${style}\n${optik}`).not.toMatch(altPetrol);
      expect(style).toContain(".plan-sprung{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))");
      expect(style).toMatch(/@media \(max-width:30rem\)\{[\s\S]*?\.plan-sprung\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}/);

      const svgs = ["centric15-logo.svg", "centric15-icon.svg", "centric15-inverse.svg", "amber-inverse.svg", "amber-icon.svg"];
      expect(readdirSync(join(out, "assets", "marke")).sort()).toEqual([...svgs].sort());
      for (const f of svgs) {
        expect(readFileSync(join(out, "assets", "marke", f))).toEqual(readFileSync(new URL(`../public/marke/${f}`, import.meta.url)));
      }
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
