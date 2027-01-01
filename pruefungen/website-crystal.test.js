// Website Crystal 1.5 (Betreiberauftrag 16.12.2026), lokal, nichts veröffentlicht. Hält fest, was beim Wechsel der Gestaltung
// gleich bleiben muss und was die neue Gestaltung zusagt:
//  - Preisrechner rechnet logisch identisch (144 000 Eingaben, Hash aus dem unveränderten Stand 09b7ec13) und alle Beträge
//    kommen aus website/preise.json (kein Hardcode: geänderte Quelle ändert Seite und Rechner);
//  - je Seite gleiche SEO-Merkmale, Linkziele und Bild-Alternativtexte wie im eingefrorenen Kandidaten; Rechtstexte und alle
//    nicht umgestalteten Seiten haben denselben sichtbaren Text (Hash);
//  - keine fremden Adressen, keine selbstlaufenden Animationen, keine Farbwerte in crystal.css (alle über Variablen aus der
//    einen Tabelle CRYSTAL in build.py), Kontraste beider Themen, Geist lokal.
import { describe, it, expect } from "vitest";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pythonFinden, bauModus, PYTHON_FEHLT_TEXT, websiteBauen, seitenDateien, WEBSITE_QUELLE } from "../e2e/website.mjs";
import { V4_FARBEN, V4_CRYSTAL } from "../src/v4/tokens.js";
import { passenderTarif, preisRechnen } from "../server/lib/preise.mjs";

const entitaeten = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " ", "&#x27;": "'" };
const ent = (s) => s.replace(/&(amp|lt|gt|quot|nbsp|#39|#x27);/g, (m) => entitaeten[m]);
const sha = (s) => createHash("sha256").update(s).digest("hex");
function sichtbarText(html) {
  let t = html.replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/g, "").replace(/<head>[\s\S]*?<\/head>/, "");
  t = t.replace(/<\/?(p|div|section|li|h[1-6]|tr|header|footer|article|details|summary|table|ul|ol|form|aside|figure|figcaption|nav|main|label|dt|dd|br)\b[^>]*>/g, "\n");
  t = ent(t.replace(/<[^>]+>/g, " "));
  return t.split("\n").map((z) => z.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
}
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\b${name}="([^"]*)"`)); return m ? ent(m[1]) : null; };
function seitenInventar(html) {
  const kopf = (html.match(/<head>([\s\S]*?)<\/head>/) ?? ["", ""])[1];
  const m = [...kopf.matchAll(/<meta\b[^>]*>/g)].map((x) => x[0]);
  const nach = (s, w) => m.filter((t) => attr(t, s) === w).map((t) => attr(t, "content"));
  const og = {}; const tw = {};
  for (const t of m) {
    const p = attr(t, "property") ?? "";
    const n = attr(t, "name") ?? "";
    if (p.startsWith("og:")) og[p] = attr(t, "content");
    if (n.startsWith("twitter:")) tw[n] = attr(t, "content");
  }
  const kanonisch = [...kopf.matchAll(/<link\b[^>]*>/g)].map((x) => x[0]).filter((t) => attr(t, "rel") === "canonical").map((t) => attr(t, "href"));
  const jsonld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((x) => sha(JSON.stringify(JSON.parse(x[1]))));
  const h1 = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g)].map((x) => ent(x[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim()));
  const bilder = [...html.matchAll(/<img\b[^>]*>/g)].map((x) => `${attr(x[0], "src")}|${attr(x[0], "alt")}`).sort();
  const links = [...new Set([...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((x) => ent(x[1])))].sort();
  return {
    lang: (html.match(/<html[^>]*\blang="([^"]*)"/) || [])[1] ?? null,
    title: ent((kopf.match(/<title>([\s\S]*?)<\/title>/) ?? ["", ""])[1]),
    description: nach("name", "description"),
    robots: nach("name", "robots"),
    kanonisch, og, twitter: tw, jsonld, h1, bilder, links,
    textSha: sha(sichtbarText(html)),
  };
}

const MODUS = bauModus(pythonFinden());
const bauprobe = MODUS === "lauf" ? it
  : MODUS === "fehler" ? (name) => it(name, () => { throw new Error(PYTHON_FEHLT_TEXT); })
    : it.skip;
/* Live-Z5-Stand (Basis c4c45830e): unveränderte sichtbare Texte der 11 nicht ergänzten Seiten (inkl. Rechtstexte).
   Pin-Neubasierung 2026-12-20 (EXT-W4-TEXTE-WIDERSPRUECHE): agb.html §§ 4/5/9/10, barrierefreiheit.html, faq.html, preise.html.
   Pin-Neubasierung 2026-12-20 (FC-FIX-WEB-PREISRECHNER): faq.html (Zeiterfassung/Mobile Ansicht „in Vorbereitung“).
   Pin-Neubasierung 2026-12-20 (W-PREWORK-B23): seitenweiter Footer „Vorführung buchen“ -> „Vorführung anfragen“ (FC-WEB-11),
   kontakt.html Anliegen-Option (FC-WEB-11), branchen.html Modulstatus „vorläufig“ (FC-WEB-02), datenschutz.html & sicherheit.html
   CENTRIC_LOHN_FREIGABE_PERSON=true sowie sicherheit.html 3 Monate Abwesenheitsgründe / automatische Löschung aus (FC-WEB-04).
   Pin-Nachzug 2026-12-20 (PR #767): sicherheit.html Wortlaut „voreingestellt sind 6 Monate für Stammdaten nach Austritt,
   24 Monate für Plan- und Zeitdaten und 3 Monate für Abwesenheitsgründe“ (erfüllt website-fristen.test.js:70).
   Pin-Nachzug 2026-12-22 (L-P2-07): preise.html ergänzt optionale Add-ons (Branding, Spezialberichte, SSO).
   Pin-Neubasierung 2026-12-22 (W3-Sync): datenschutz.html, agb.html (§§ 1–13, 30 T. Test vs. 60 T. Pilot),
   kontakt.html (DSGVO-Hinweistext, IONOS-AVV), sicherheit.html (IONOS-AVV/restic/Acronis), preise.html & faq.html (Pilot 60 T.).
   Pin-Nachzug 2026-12-23 (W-OP-19): barrierefreiheit.html V3/V4-Kontrasttext (1,1:1 Weiß auf Grundfläche) auf Crystal 1.5
   (Soft Apricot und Midnight Amber) aktualisiert.
   Pin-Neubasierung 2026-12-24 (W-WEB-03): Footer-Link „Datenschutzeinstellungen“ & präzisierte Trackingfreiheit
   (App vs. Website) auf allen Seiten; datenschutz.html (§ 3, § 8) und sicherheit.html (EU-Karte, Tracking-FAQ) angepasst.
   Pin-Nachzug 2026-12-24 (Bundle-T): datenschutz.html (§ 5 Testzugang an reale Laufzeitschalter angeglichen),
   branchen.html (ambulante_pflege: Tourenplanung technisch im Pilotbetrieb; noch nicht regulär buchbar — historisch, seit Bundle-Y Z5 „buchbar“).
   Pin-Nachzug 2026-12-24 (Bundle-V): datenschutz.html (§ 2 Caddy-Vorlage/Hosting-Protokolle, § 6 reale Speicher-Schlüssel).
   Pin-Nachzug 2026-12-24 (Bundle-Y): preise.html, branchen.html, faq.html (4 neue aktive Pakete ambulante_pflege, logistik,
   werk_objektschutz, komplexe_wechselschicht von Z3 auf Z5 „buchbar“; alle 4 Rechtstexte unverändert).
   Pin-Nachzug 2026-12-25 (P31-W09): datenschutz.html (§ 2 Caddy-/Zugriffsdaten-Abgleich, § 3 Consent Mode V2 Basic Signale & Speicher-Typen).
   Pin-Nachzug 2026-12-26 (SURGE-W133): seitenweiter Footer Rechtliches „AV-Vertrag (AVV)“ / Hilfe „AV-Unterlagen“ & branchen.html Einleitung („Acht Branchenpakete …; 13 weitere Branchenpakete“).
   Pin-Nachzug 2026-12-27 (W30): Scope-/Entwurfshinweis-Abgleich in agb.html (§ 5 Entwurfshinweis ohne interne Kennung B-17), branchen.html und preise.html (ambulante_pflege: Schicht-/Tourenrahmenplanung ohne Patienten-Klardaten, Fachkraftquote betrieblich konfigurierbar; logistik: Tachograf-Prüfung im Kern ohne automatische > 2,5 t-Geltungsbereichsprüfung).
   Pin-Nachzug 2026-12-27 (W11 Website #45): Z04 (13 zurückgestellte Branchen vollständig entfernt aus PAKETE, branchen.html, preise.html, faq.html, index.html), K01/K02 (laufendes Zusatzpaket getrennt von dynamischen Einmal-Nachbuchungen), B05 (agb.html § 5 Laufzeit/Kündigung mit erhaltenem Entwurfshinweis).
   Pin-Nachzug 2026-12-28 (W-KI-02B): Google Gemini Developer API (Paid Services) ehrlich in datenschutz.html (#ki), sicherheit.html (#av/EU-Karte/FAQ), agb.html (§§ 2, 9), preise.html & faq.html (55 Tage Missbrauchsprüfung, optionales API-Logging aus, kein Modelltraining, keine ZDR-/EU-only-Zusage, DPF/SCCs/Google DPA, Pseudonymisierung, Trennung Entwicklungswerkzeuge) sowie durchgängige Bezeichnung „Credits“ statt „KI-Einheiten“/„Einh.“.
   Pin-Nachzug 2026-12-29 (Datenschutz/AGB-Bereinigung): 8 rohe Env-Bezeichner in datenschutz.html sowie Muster-/Vorlagen-Hinweis in agb.html kundengerecht formuliert (keine behauptete Anwaltsfreigabe).
   Pin-Nachzug 2026-12-30 (W10-06 OP-08 Einzelunternehmen): seitenweiter Footer (CENTRIC Dienstplanung / Einzelunternehmen) auf allen 11 Seiten, Kontakt-Anschriftkarte (kontakt.html) sowie UG-Bereinigung in impressum.html, datenschutz.html (§ 1) und agb.html (§ 1).
   Pin-Nachzug 2026-12-30 (W13B Parity-Fixes): agb.html (§ 4 Satzstellung Zusatz-Planer), preise.html (Vor-Ort-Schulung nach Angebot), datenschutz.html (§ 2 Caddy 11.12.2026, § 9 HBDI).
   Pin-Nachzug 2026-12-31 (W26-08 B-04): branchen.html, preise.html, faq.html, agb.html (§ 4) — alle B2B-Preise netto zzgl. gesetzl. USt (Regelbesteuerung, derzeit 19 % im Inland); Rechner-Hinweis zu einmaliger Einrichtung ergänzt.
   Pin-Nachzug 2026-12-31 (W30 Website #57 / W16): impressum.html (B-04: USt-IdNr. noch nicht zugeteilt / in Beantragung, Regelbesteuerung 19 %, kein § 19 UStG), datenschutz.html (Abschnitt 8: OP-10 IONOS AVV V1.4 / offene Anbieterantwort; #ki: OP-11 Google Cloud EMEA Limited & Logging 7/14/28/55 Tage), sicherheit.html & preise.html (OP-11 Google Cloud EMEA Limited & Logging 7/14/28/55 Tage).
   Pin-Nachzug 2026-12-31 (W34 Impressum & Rechnungen): impressum.html bereinigt („in Beantragung“, interne Datums-/Entscheidungsvermerke entfernt; optionale bestätigte Kennungen über Env-Positivliste).
   Pin-Nachzug 2027-01-01 (App #225 Branchen/Tarife): branchen.html (tourenplan-Beschreibung aus server/lib/branchenmodule.mjs auf „Tourenrahmenplanung … ohne patientenbezogene Routenoptimierung“ harmonisiert). */
const Z5_TEXT_SHA = {
  "impressum.html": "ad62b2bddb16f0ae507dbbf39a9bd3c0017bed3155eb5f90db8532f6bd6ea12a",
  "datenschutz.html": "c10956d901f483b62b9087722b3b5c41b116a89eb7646a65ae8a116514294ec4",
  "agb.html": "87d6f816fa7a0a2aae826d64fb88344f4e1a4d062f14af79d48a3f021d030414",
  "barrierefreiheit.html": "f0e7861727848b2b0afd723d2d77f94d935185ce607342430067b590602747be",
  "kontakt.html": "9b86979b259a10df577aba9a97e10a3c6cb088a7d13967c3b5ef5568c7603364",
  "sicherheit.html": "94a79f1e9b18f2925e06ff29fcbcc0f9748595da6cb6727baf242f5f49880d48",
  "wissen.html": "eea4cc0d2cf052d24c0d11ebe5232e534b55566dbdda76fe6c026b41d722cb2f",
  /* PR #963 (R-6): Paket-Kennzeichnung bei BUCHUNG_FREIGABE=0 sichtbar. */
  "preise.html": "c53acd42520acc7182f109d5f001fa27c08f23b189d5976376c11cf90f9a6732",
  /* NEU-3A/§6 (Bundle-Y, 2026-12-24) + SURGE-W133 + W30 + W11 (Z04: nur die 8 aktiven Z03-Pakete, MODUL_ZUSATZ neutralisiert) + PR #963 (R-6: BUCHUNG_FREIGABE=0). */
  "branchen.html": "37958a7d1727e464f3e71cc66062d555b010b3f30c064db8fbcf6b14409ecc45",
  "faq.html": "8c442afcb72457e329e41e246a62532414e6ffd010242fe10fae766b48d35ac9",
  "404.html": "8e6e728abda66d4684c495974eb2d3cf3b1c722db3f54b11d4230b3c8e38909e",
};
const RECHNER = {
  anzahl: 144000,
  /* Pin-Neubasierung 2026-12-24 (W-OP-93 EX-05: individuellAb.planer = 16).
     Pin-Neubasierung 2026-12-31 (W27-06): kaufmännische half-up Rundung in cent() via toPrecision(12);
     über alle 144 000 Eingaben totalDiff=0, ausschließlich 47 exakte .xx5-IEEE-754-Rundungsfälle in jeMa korrigiert (z. B. 398/80 = 4,98 €, 138/240 = 0,58 €).
     Pin-Nachzug 2027-01-01 (BE27): wachstumTage 69 -> 14 in Preisversion 2026-12-24 (sha256 unverändert). */
  sha256: "3c42d286c69c7813de7e7289cf9da17fb754983c474799959c3b6846bdee859e",
  stufen: [
    { id: "basis", name: "Basis", grund: 89, planerInkl: 2, standorteInkl: 1, paketeFrei: 0, maxMA: 50, wachstumMax: 55, wachstumTage: 14, blInkl: 1 },
    { id: "pro", name: "Business", grund: 249, planerInkl: 3, standorteInkl: 2, paketeFrei: 0, maxMA: 150, wachstumMax: 165, wachstumTage: 14, blInkl: 1 },
    { id: "enterprise", name: "Enterprise", grund: 599, planerInkl: 6, standorteInkl: 4, paketeFrei: 2, maxMA: 300, wachstumMax: 330, wachstumTage: 14, blInkl: 1 },
    { id: "corporate", name: "Corporate", grund: 999, planerInkl: 10, standorteInkl: 6, paketeFrei: 3, maxMA: 500, wachstumMax: 550, wachstumTage: 14, blInkl: 1 },
  ],
  baender: [],
};

const RECHTSSEITEN = ["impressum.html", "datenschutz.html", "agb.html", "barrierefreiheit.html"];
/* Q3 D-02: SHA-256 des reinen Rechtstextkörpers (Basis e70b56474) ohne das seitenweite <aside class="hinweis-band">.
   Pin-Neubasierung 2026-12-20 (EXT-W4-TEXTE-WIDERSPRUECHE): agb.html und barrierefreiheit.html.
   Pin-Neubasierung 2026-12-20 (W-PREWORK-B23): Footer „Vorführung buchen“ -> „Vorführung anfragen“ (FC-WEB-11) auf allen 4 Seiten
   sowie datenschutz.html CENTRIC_LOHN_FREIGABE_PERSON=true (FC-WEB-04).
   Pin-Neubasierung 2026-12-22 (W3-Sync): datenschutz.html und agb.html.
   Pin-Nachzug 2026-12-23 (W-OP-19): barrierefreiheit.html Crystal-1.5-Text (Soft Apricot / Midnight Amber).
   Pin-Neubasierung 2026-12-24 (W-WEB-03): Footer-Link „Datenschutzeinstellungen“ & datenschutz.html (§ 3, § 8).
   Pin-Nachzug 2026-12-24 (Bundle-T): datenschutz.html (§ 5 Testzugang an reale Laufzeitschalter angeglichen).
   Pin-Nachzug 2026-12-24 (Bundle-V): datenschutz.html (§ 2 Caddy-Vorlage/Hosting-Protokolle, § 6 reale Speicher-Schlüssel).
   Pin-Nachzug 2026-12-25 (P31-W09): datenschutz.html (§ 2 Caddy-/Zugriffsdaten-Abgleich, § 3 Consent Mode V2 Basic Signale & Speicher-Typen).
   Pin-Nachzug 2026-12-26 (SURGE-W133): Footer Rechtliches „AV-Vertrag (AVV)“ / Hilfe „AV-Unterlagen“ & AVV-Verlinkung in datenschutz.html (§§ 5, 6; Rechtstextwortlaut unverändert).
   Pin-Nachzug 2026-12-27 (W30): agb.html § 5 ergänzt um Entwurfshinweis zu Laufzeit/Kündigungsfrist (ohne interne Kennung B-17).
   Pin-Nachzug 2026-12-27 (W11 Website #45): agb.html § 5 an B05 angeglichen (Monatsvertrag zum Monatsende; Jahresvorauszahlung 12 Monate, danach monatliche Fortsetzung; Entwurfshinweis erhalten).
   Pin-Nachzug 2026-12-28 (W-KI-02B): datenschutz.html (#ki) und agb.html (§§ 2, 9) an Google Gemini Developer API (Paid Services) angeglichen.
   Pin-Nachzug 2026-12-29 (Datenschutz/AGB-Bereinigung): Env-Bezeichner in datenschutz.html und Vorlagen-Hinweis in agb.html kundengerecht formuliert.
   Pin-Nachzug 2026-12-30 (W10-06 OP-08 Einzelunternehmen): Footer (CENTRIC Dienstplanung / Einzelunternehmen) auf allen 4 Rechtsseiten sowie UG-Bereinigung in impressum.html, datenschutz.html (§ 1) und agb.html (§ 1).
   Pin-Nachzug 2026-12-30 (W13B Parity-Fixes): agb.html (§ 4 Satzstellung Zusatz-Planer), datenschutz.html (§ 2 Caddy 11.12.2026, § 9 HBDI).
   Pin-Nachzug 2026-12-31 (W26-08 B-04): agb.html (§ 4 netto zzgl. gesetzl. USt, Regelbesteuerung, derzeit 19 % im Inland).
   Pin-Nachzug 2026-12-31 (W30 Website #57 / W16): impressum.html (B-04 Regelbesteuerung / USt-IdNr. in Beantragung) und datenschutz.html (Abschnitt 8: OP-10 IONOS AVV V1.4; #ki: OP-11 Google Cloud EMEA Limited & Logging 7/14/28/55 Tage).
   Pin-Nachzug 2026-12-31 (W34 Impressum & Rechnungen): impressum.html bereinigt („in Beantragung“ und interne Entscheidungsvermerke entfernt). */
const RECHTS_TEXT_SHA_OHNE_BANNER = {
  "impressum.html": "9328cc962a256fd5c7c75101a0265da8b5bbfb59293ba7a312df3e13af7909e7",
  "datenschutz.html": "1edc5e1cbe8898d36db9a2ecc32854d7389b36eb8e0a586940857e54acb13290",
  "agb.html": "b7f2cbaa60bc1aa20bec17d7bd1f9d4ad9bb3654edb33a0bf1f58d3fdd198f0e",
  "barrierefreiheit.html": "0ae6bd0012499a164dc5999aff689a65235ac4d617baf2a79cdf170f79b3b23e",
};
const ohneHinweisBand = (html) => html.replace(/<aside\b[^>]*class="hinweis-band"[^>]*>[\s\S]*?<\/aside>/gi, "");
/* Diese Seiten sind umgestaltet UND inhaltlich ergänzt (Beispielansichten, Wochenplan, Zyklusleiste); alle anderen behalten
   den sichtbaren Text Zeichen für Zeichen. */
const ERGAENZT = ["index.html", "funktionen.html", "ueber-uns.html", "wissen-rotation.html"];

const lesen = (wurzel, rel) => readFileSync(join(wurzel, rel), "utf8");

/** Rechenfunktionen aus site.js (Block von STUFEN bis zum Formular) und das Raster der Basis. */
export function rechnerHash(js) {
  const a = js.indexOf("  var STUFEN = ");
  const b = js.indexOf('  var form = document.getElementById("preisrechner");');
  if (a < 0 || b < 0) throw new Error("Rechenblock in site.js nicht gefunden");
  const R = new Function(`${js.slice(a, b)}\nreturn {STUFEN, BAENDER, ZUSATZ_PLANER, preisFuer, passendeStufe, eur, standortZuschlag};`)();
  const pakete = [[], [{ id: "sicherheit", preis: 79 }], [{ id: "pflege", preis: 39 }, { id: "klinik", preis: 129 }],
    [{ id: "sicherheit", preis: 79 }, { id: "pflege", preis: 39 }, { id: "klinik", preis: 129 }, { id: "industrie", preis: 59 }]];
  const h = createHash("sha256"); let n = 0;
  for (let planer = 1; planer <= 20; planer++) for (let st = 1; st <= 30; st++) for (let p = 5; p <= 300; p += 5) for (let pi = 0; pi < pakete.length; pi++) {
    const stufe = R.passendeStufe(planer);
    const r = R.preisFuer(stufe, planer, Array(st).fill(p), pakete[pi]);
    h.update(`${JSON.stringify([stufe.id, r.zusatzPlaner, r.summePlaner, r.posten.length, r.summeStandorte, r.pakete.summe, r.pakete.frei.length, r.gesamt, r.kontakt, R.eur(r.gesamt), r.kontakt ? null : R.eur(r.gesamt / (st * p))])}\n`);
    n++;
  }
  return { n, sha256: h.digest("hex"), stufen: R.STUFEN, baender: R.BAENDER };
}

/* Kontrast nach WCAG 2.x */
const lin = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const lum = (h) => { const v = [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16))); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
export const kontrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

describe("website-crystal: Preisrechner und Preisquelle", () => {
  it("Basis-Fixture ist stimmig (Stufen aus der Preisquelle der Website)", () => {
    const preise = JSON.parse(readFileSync(join(WEBSITE_QUELLE, "preise.json"), "utf8"));
    expect(RECHNER.anzahl).toBe(144000);
    expect(JSON.stringify(RECHNER.stufen.map((s) => s.grund))).toBe(JSON.stringify(preise.tarife.liste.map((t) => t.grund)));
  });

  bauprobe("Rechner: 144 000 Eingaben rechnen wie im eingefrorenen Kandidaten (Hash), Stufen und Bänder gleich", { timeout: 60000 }, () => {
    const w = websiteBauen(pythonFinden());
    try {
      const r = rechnerHash(lesen(w, "assets/site.js"));
      expect(r.n).toBe(RECHNER.anzahl);
      expect(r.sha256).toBe(RECHNER.sha256);
      expect(r.stufen).toEqual(RECHNER.stufen);
      expect(r.baender).toEqual(RECHNER.baender);
    } finally { rmSync(w, { recursive: true, force: true }); }
  });

  bauprobe("P27-3: Website-Rechner paritätisch zu server/lib/preise.mjs (2026-12-21) inkl. 20→35 MA, 50/51/55/56, 500/501, Anrechnung & Intelligence", { timeout: 60000 }, () => {
    const w = websiteBauen(pythonFinden());
    try {
      const js = lesen(w, "assets/site.js");
      const a = js.indexOf("  var STUFEN = ");
      const b = js.indexOf('  var form = document.getElementById("preisrechner");');
      const R = new Function(`${js.slice(a, b)}\nreturn {STUFEN, passendeStufe, preisFuer};`)();
      const faelle = [
        { name: "basis-20", planer: 2, betriebsleiter: 1, standortPersonen: [20] },
        { name: "basis-35", planer: 2, betriebsleiter: 1, standortPersonen: [35] },
        { name: "basis-50", planer: 2, betriebsleiter: 1, standortPersonen: [50] },
        { name: "pro-150", planer: 3, betriebsleiter: 1, standortPersonen: [80, 70] },
        { name: "enterprise-300", planer: 6, betriebsleiter: 1, standortPersonen: [100, 100, 100] },
        { name: "corporate-500", planer: 10, betriebsleiter: 1, standortPersonen: [250, 250] },
        { name: "individual-501", planer: 2, betriebsleiter: 1, standortPersonen: [501] },
      ];
      for (const f of faelle) {
        const stufe = R.passendeStufe(f.planer, f.standortPersonen);
        const r = R.preisFuer(stufe, f.planer, f.standortPersonen, [], [], f.betriebsleiter);
        const srv = passenderTarif("2026-12-21", f);
        expect(r.kontakt, `${f.name}: kontakt`).toBe(srv.individuellesAngebot);
        expect(stufe.id, `${f.name}: stufe`).toBe(srv.individuellesAngebot ? "corporate" : srv.tarif);
      }
      expect(R.preisFuer(R.passendeStufe(2, [20]), 2, [20], []).gesamt).toBe(89);
      expect(R.preisFuer(R.passendeStufe(2, [35]), 2, [35], []).gesamt).toBe(89);
      expect(R.preisFuer(R.passendeStufe(2, [20, 0]), 2, [20, 0], []).gesamt).toBe(138);
      expect(R.preisFuer(R.passendeStufe(2, [20, 0]), 2, [20, 0], [{ id: "ambulante_pflege", preis: 49 }]).gesamt).toBe(187);
      expect(R.preisFuer(R.passendeStufe(4, [200]), 4, [200], [{ id: "sicherheit", preis: 99 }, { id: "industrie", preis: 99 }]).gesamt).toBe(599);
      expect(R.preisFuer(R.passendeStufe(4, [200]), 4, [200], [{ id: "rettungsdienst", preis: 199 }]).gesamt).toBe(699);
      expect(R.preisFuer(R.passendeStufe(6, [400]), 6, [400], [{ id: "rettungsdienst", preis: 199 }, { id: "krankentransport", preis: 149 }]).gesamt).toBe(1149);
      expect(R.preisFuer(R.passendeStufe(2, [20]), 2, [20], [], [], 1, { intelPreis: 19 }).gesamt).toBe(108);
      expect(R.preisFuer(R.passendeStufe(2, [20]), 2, [20], [], [], 1, { intelPreis: 199 }).gesamt).toBe(288);
      expect(R.preisFuer(R.passendeStufe(2, [20]), 2, [20], [], [], 1, { zahlweise: "jahr" }).jahresGesamt).toBe(961.2);
      expect(R.preisFuer(R.passendeStufe(2, [20]), 2, [20], [], [], 1, { zahlweise: "jahr", intelPreis: 19 }).gesamt).toBe(99.1);
      /* 50/51/55/56 Wachstumsschutz-/Klärungsgrenzen auf Basis + 501 auf Corporate (wachstum === false && kontakt === true) */
      const basisStufe = R.STUFEN.find((s) => s.id === "basis");
      const b50 = R.preisFuer(basisStufe, 2, [50], [], [], 1);
      const b51 = R.preisFuer(basisStufe, 2, [51], [], [], 1);
      const b55 = R.preisFuer(basisStufe, 2, [55], [], [], 1);
      const b56 = R.preisFuer(basisStufe, 2, [56], [], [], 1);
      expect([b50.freiMA, b50.wachstum, b50.klaerung, b50.kontakt]).toEqual([0, false, false, false]);
      expect([b51.freiMA, b51.wachstum, b51.klaerung, b51.kontakt]).toEqual([0, true, false, false]);
      expect([b55.freiMA, b55.wachstum, b55.klaerung, b55.kontakt]).toEqual([0, true, false, false]);
      expect([b56.freiMA, b56.wachstum, b56.klaerung, b56.kontakt]).toEqual([0, false, true, false]);
      const c501 = R.preisFuer(R.passendeStufe(2, [501]), 2, [501], [], [], 1);
      expect([c501.wachstum, c501.klaerung, c501.kontakt]).toEqual([false, false, true]);
      /* Zusatz-Planer & Zusatz-BL Parität zu preisRechnen("2026-12-21", ...) */
      const webPlBl = R.preisFuer(basisStufe, 4, [20], [], [], 3);
      const srvPlBl = preisRechnen("2026-12-21", { tarif: "basis", planer: 4, betriebsleiter: 3, standortPersonen: [20] });
      expect([webPlBl.zusatzPlaner, webPlBl.zusatzBL, webPlBl.gesamt]).toEqual([2, 2, srvPlBl.gesamt]);
      /* Premium-Support (149 €) ist bei Jahresvorauszahlung rabattfähig (14,90 €/Mon.), Einrichtung (199 €) nicht */
      const webSupJahr = R.preisFuer(basisStufe, 2, [20], [], [], 1, { supportPreis: 149, einrichtungPreis: 199, zahlweise: "jahr" });
      const srvSupJahr = preisRechnen("2026-12-21", {
        tarif: "basis", planer: 2, betriebsleiter: 1, standortPersonen: [20],
        support: "premium", einmalig: [{ art: "einrichtung", betrag: 199 }], zahlweise: "jahr",
      });
      expect(webSupJahr.support).toBe(149);
      expect(webSupJahr.einrichtung).toBe(199);
      expect(webSupJahr.rabatt).toBe(23.8);
      expect(webSupJahr.rabatt).toBe(srvSupJahr.rabatt.betrag);
      expect(webSupJahr.gesamt).toBe(214.2);
      expect(webSupJahr.gesamt).toBe(srvSupJahr.gesamt - srvSupJahr.festbetrag);
      /* Klinik + Pflege Doppelzählungs-Schutz gegen preisRechnen("2026-12-21", ...) */
      const entStufe = R.passendeStufe(4, [200]);
      const webKp = R.preisFuer(entStufe, 4, [200], [{ id: "klinik", preis: 149 }, { id: "pflege", preis: 49 }], [], 1);
      const srvKp = preisRechnen("2026-12-21", { tarif: "enterprise", planer: 4, betriebsleiter: 1, standortPersonen: [200], pakete: ["klinik", "pflege"] });
      expect(webKp.pakete.enthalten.map((x) => x.id)).toEqual(["pflege"]);
      expect(webKp.gesamt).toBe(srvKp.gesamt);
      const webKps = R.preisFuer(entStufe, 4, [200], [{ id: "klinik", preis: 149 }, { id: "pflege", preis: 49 }, { id: "sicherheit", preis: 99 }], [], 1);
      const srvKps = preisRechnen("2026-12-21", { tarif: "enterprise", planer: 4, betriebsleiter: 1, standortPersonen: [200], pakete: ["klinik", "pflege", "sicherheit"] });
      expect(webKps.pakete.enthalten.map((x) => x.id)).toEqual(["pflege"]);
      expect(webKps.gesamt).toBe(srvKps.gesamt);
      expect(js).toMatch(/if \(r\.kontakt\) \{\s*elZeilen\.innerHTML = "";\s*elZeilen\.hidden = true;/);
      expect(js).toContain('elStufePraefix.textContent = r.kontakt ? "" : "Stufe ";');
      const funkt = lesen(w, "funktionen.html");
      expect(funkt).toContain("Sechs Rollen, gestaffelte Tiefe");
      expect(funkt).toContain("<td><strong>Betreiber</strong></td>");
      expect(funkt.match(/<tr><td><strong>/g)?.length).toBe(6);
    } finally { rmSync(w, { recursive: true, force: true }); }
  });

  bauprobe("Beträge nur aus preise.json: geänderter Grundpreis ändert Seite und Rechner (kein Hardcode)", { timeout: 60000 }, () => {
    const q = mkdtempSync(join(tmpdir(), "web-crystal-q-"));
    let w;
    try {
      cpSync(WEBSITE_QUELLE, join(q, "website"), { recursive: true, filter: (s) => !/[\\/]website[\\/]dist(?:[\\/]|$)/.test(s) });
      const pj = join(q, "website", "preise.json");
      const j = JSON.parse(readFileSync(pj, "utf8"));
      const alt = j.tarife.liste[0].grund;
      j.tarife.liste[0].grund = 777;
      writeFileSync(pj, JSON.stringify(j, null, 2));
      w = websiteBauen(pythonFinden(), join(q, "website"));
      expect(lesen(w, "preise.html")).toContain("777");
      expect(lesen(w, "assets/site.js")).toContain("777");
      expect(rechnerHash(lesen(w, "assets/site.js")).sha256).not.toBe(RECHNER.sha256);
      expect(alt).toBe(RECHNER.stufen[0].grund);
    } finally { rmSync(q, { recursive: true, force: true }); if (w) rmSync(w, { recursive: true, force: true }); }
  });
});

describe("website-crystal: SEO, Linkziele, Rechtstexte und Z5-Inhalt gleich wie im Live-Z5-Stand (c4c45830e)", () => {
  bauprobe("11 nicht ergänzte Seiten (inkl. aller 4 Rechtstexte) behalten denselben sichtbaren Text; Sitemap/Seitenanzahl stimmen", () => {
    const w = websiteBauen(pythonFinden());
    try {
      const alle = seitenDateien(w).filter((f) => f.endsWith(".html")).sort();
      const jetzt = alle.filter((f) => f !== "demo.html" && f !== "danke.html");
      expect(jetzt).toEqual([...Object.keys(Z5_TEXT_SHA), ...ERGAENZT].sort());
      for (const [f, erwartSha] of Object.entries(Z5_TEXT_SHA)) {
        expect(seitenInventar(lesen(w, f)).textSha, `${f}: sichtbarer Text (Z5)`).toBe(erwartSha);
      }
      for (const f of RECHTSSEITEN) {
        const html = lesen(w, f);
        expect(seitenInventar(html).textSha, `${f}: Rechtstext unverändert (Z5)`).toBe(Z5_TEXT_SHA[f]);
        expect(seitenInventar(ohneHinweisBand(html)).textSha, `${f}: Rechtstextkörper ohne hinweis-band unverändert (e70b56474)`).toBe(RECHTS_TEXT_SHA_OHNE_BANNER[f]);
      }
      /* Sitemap unverändert (demo.html und danke.html sind noindex und nicht in sitemap.xml) */
      expect(readdirSync(w).filter((x) => x.endsWith(".html")).length).toBe(17);
      const sm = lesen(w, "sitemap.xml");
      expect([...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].length).toBe(14);
      /* Nicht-Regressions-Stichprobe PREISARCHITEKTUR 2027 (P27-3) */
      const preise = lesen(w, "preise.html");
      for (const re of [/Basis[\s\S]*?89\s*€/, /Business[\s\S]*?249\s*€/, /Enterprise[\s\S]*?599\s*€/, /Corporate[\s\S]*?999\s*€/, /Individual[\s\S]*?1\.299\s*€/,
        /Sicherheitsdienst[\s\S]*?\+\s*99\s*€/, /Pflege[\s\S]*?\+\s*49\s*€/, /Klinik[\s\S]*?\+\s*149\s*€/, /Industrie[\s\S]*?\+\s*99\s*€/]) {
        expect(preise, `preise.html enthält ${re}`).toMatch(re);
      }
      expect(preise).toContain("Zwei Branchenpakete nach Wahl inklusive");
      expect(preise).toContain("Drei Branchenpakete nach Wahl inklusive");
      expect(preise).toContain("Vor-Ort-Schulung");
      expect(preise).toContain("nach Angebot (zzgl. Reisekosten)");
      expect(preise).toContain("?anliegen=angebot");
      expect(sichtbarText(lesen(w, "agb.html")).replace(/\s+/g, " ")).toContain("Zusatz-Planer 29 € und Pakete getrennt (Technisch verfügbar – noch nicht buchbar).");
      const dsText = sichtbarText(lesen(w, "datenschutz.html")).replace(/\s+/g, " ");
      expect(dsText).toContain("laut geprüfter Serverkonfiguration (11.12.2026)");
      expect(dsText).not.toContain("laut Vorlage");
      expect(dsText).toContain("Hessischer Beauftragter für Datenschutz und Informationsfreiheit, Wiesbaden.");
      expect(lesen(w, "branchen.html")).toContain("Geplantes Angebot");
      expect(lesen(w, "branchen.html")).toContain("Modulstatus: vorläufig — fachliche Abnahme offen");
      expect(seitenInventar(lesen(w, "index.html")).description[0].length).toBeLessThanOrEqual(160);
      for (const f of alle) expect(lesen(w, f), `${f}: kein Vorführung buchen`).not.toContain("Vorführung buchen");
      expect(lesen(w, "index.html")).toContain("Echtgeräte-Abnahme");
      expect(lesen(w, "faq.html")).toContain("Echtgeräte-Abnahme");
      expect(lesen(w, "impressum.html")).toContain("vorläufig");
      expect(lesen(w, "assets/style.css")).not.toMatch(/see-(hell|dunkel)\.webp|url\(bild\//);
      expect(lesen(w, "assets/style.css")).toContain("radial-gradient(ellipse 38% 46% at 24% 18%");
      expect(lesen(w, "assets/style.css")).toContain("data-thema=\"dunkel\"");
    } finally { rmSync(w, { recursive: true, force: true }); }
  });

  bauprobe("demo.html: noindex, ohne canonical/Open Graph/Daten, nicht in sitemap.xml und robots.txt, als Beispiel gekennzeichnet, ohne Anmeldung und Buchung", () => {
    const w = websiteBauen(pythonFinden());
    try {
      const html = lesen(w, "demo.html");
      expect(html).toContain('<meta name="robots" content="noindex">');
      expect(html).not.toMatch(/rel="canonical"|og:url|application\/ld\+json/);
      expect(lesen(w, "sitemap.xml")).not.toContain("demo");
      expect(lesen(w, "robots.txt")).not.toContain("demo");
      const inv = seitenInventar(html);
      expect(inv.h1.length).toBe(1);
      expect(sichtbarText(html)).toMatch(/Beispiel, keine Anwendung/);
      expect(sichtbarText(html)).toMatch(/erfunden/);
      /* kein Weg zu Anmeldung, Registrierung oder Buchung außer den Kopf- und Fußverweisen aller Seiten */
      expect(sichtbarText(html)).not.toMatch(/Jetzt (buchen|registrieren)|Konto anlegen|Kostenlos testen/i);
      expect(inv.links).toContain("funktionen.html");
      /* Verweis von der Funktionsseite; sonst keine Verlinkung im Bestand (Navigation, Fußzeile) */
      expect(seitenInventar(lesen(w, "funktionen.html")).links).toContain("demo.html");
      for (const f of seitenDateien(w).filter((x) => x.endsWith(".html") && x !== "funktionen.html")) {
        expect(seitenInventar(lesen(w, f)).links, `${f} verlinkt demo.html nicht`).not.toContain("demo.html");
      }
    } finally { rmSync(w, { recursive: true, force: true }); }
  });

  bauprobe("Linkziele: jede interne Adresse und jeder Anker existiert", () => {
    const w = websiteBauen(pythonFinden());
    try {
      const seiten = seitenDateien(w).filter((f) => f.endsWith(".html"));
      const ids = Object.fromEntries(seiten.map((f) => [f, new Set([...lesen(w, f).matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]))]));
      for (const f of seiten) {
        for (const l of seitenInventar(lesen(w, f)).links) {
          if (/^(https?:|mailto:|tel:)/.test(l)) continue;
          const [pfad0, anker] = l.split("#");
          const pfadRoh = pfad0.split("?")[0];
          const pfad = f === "404.html" ? pfadRoh.replace(/^\/+/, "") : pfadRoh;
          const ziel = pfad === "" ? f : pfad;
          if (ziel === "" || ziel === "/") continue;
          expect(existsSync(join(w, ziel)), `${f}: ${l}`).toBe(true);
          if (anker) expect(ids[ziel]?.has(anker), `${f}: Anker ${l}`).toBe(true);
        }
      }
    } finally { rmSync(w, { recursive: true, force: true }); }
  });
});

describe("website-crystal: Farbtabelle folgt den Werten der Anwendung", () => {
  /* Die Anwendung (src/v4/tokens.js) ist die verbindliche Referenz; die Website führt die Werte in der EINEN Tabelle CRYSTAL
     (build.py). Ändert die App ihre Palette, wird dieser Test rot, bis die Tabelle nachgezogen ist. */
  bauprobe("CRYSTAL (hell, dunkel) = V4_FARBEN und V4_CRYSTAL der Anwendung für alle gemeinsamen Schlüssel", () => {
    const w = websiteBauen(pythonFinden());
    try {
      const roh = lesen(w, "assets/style.css").match(/:root\{([\s\S]*?)\n\}/)[1];
      const tok = { h: {}, d: {} };
      for (const m of roh.matchAll(/--([hd])-([a-z-]+):([^;]+);/g)) tok[m[1]][m[2]] = m[3].trim();
      const eins = (v) => v.replace(/, /g, ",");
      for (const [t, n] of [["h", "hell"], ["d", "dunkel"]]) {
        const f = V4_FARBEN[n], c = V4_CRYSTAL[n], d = tok[t];
        const erwartet = {
          grund: f.bg, flaeche: f.flaeche, still: f.flaecheStill, text: f.text, "text-dim": f.dim, "text-schwach": f.aus,
          "linie-weich": f.line, steuer: f.steuer, akzent: f.accent, "akzent-hell": f.accentHi, "akzent-tief": f.accentDeep,
          "akzent-flaeche": f.accentLight, "auf-akzent": f.aufAkzent, warn: f.warn, "warn-flaeche": f.warnLight, fokus: f.focus,
          "fokus-innen": f.focusInnen, ok: f.ok, "ok-flaeche": f.okLight, kritisch: f.danger, "kritisch-flaeche": f.dangerLight,
          fruh: f.frueh, spat: f.spaet, nachtm: f.nacht, "fruh-flaeche": f.fruehFlaeche, "spat-flaeche": f.spaetFlaeche,
          "nacht-flaeche": f.nachtFlaeche, glas: eins(c.glasLeicht), "glas-karte": eins(c.glas), "glas-stark": eins(c.glasStark),
          kante: c.licht, "kante-innen": eins(c.kante), tiefe: eins(c.tiefe), knopf: eins(c.akzentFlaeche), "knopf-text": c.knopf,
          "glanz-a": c.glanzHell, "glanz-c": c.glanz,
        };
        for (const [k, v] of Object.entries(erwartet)) expect(d[k], `${n}: ${k}`).toBe(v);
      }
    } finally { rmSync(w, { recursive: true, force: true }); }
  });
});

describe("website-crystal: nur lokal, ohne Animation, Farben aus einer Tabelle", () => {
  bauprobe("keine fremden Adressen in Seiten, Stil und Skripten; Schrift und Bilder lokal", () => {
    const w = websiteBauen(pythonFinden());
    try {
      for (const f of ["assets/style.css", "assets/optik.css", "assets/site.js", "assets/optik.js", "assets/thema.js"]) {
        expect(lesen(w, f), `${f}: Adressen`).not.toMatch(/https?:\/\/(?!app\.centric-dienstplanung\.de|centric-dienstplanung\.de|www\.w3\.org\/2000\/svg)/);
        expect(lesen(w, f), `${f}: @import`).not.toMatch(/@import/);
      }
      for (const f of seitenDateien(w).filter((x) => x.endsWith(".html"))) {
        const html = lesen(w, f);
        for (const m of html.matchAll(/\b(?:src|srcset|data|poster)="(https?:)?\/\/[^"]*"/g)) throw new Error(`${f}: fremde Unterressource ${m[0]}`);
        const fremdLink = [...html.matchAll(/<link\b[^>]*>/g)].map((m) => m[0]).filter((t) => /href="https?:/.test(t) && !/rel="canonical"/.test(t));
        expect(fremdLink, `${f}: link-Elemente (außer canonical) lokal`).toEqual([]);
      }
      expect(existsSync(join(w, "assets/fonts/Geist.woff2"))).toBe(true);
      expect(existsSync(join(w, "assets/bild"))).toBe(false);
      expect(lesen(w, "assets/style.css")).not.toMatch(/see-(hell|dunkel)\.webp|url\(bild\//);
      expect(lesen(w, "assets/style.css")).toContain("--h-bild:radial-gradient(");
      expect(lesen(w, "assets/style.css")).toContain("--d-bild:radial-gradient(");
    } finally { rmSync(w, { recursive: true, force: true }); }
  });

  bauprobe("keine selbstlaufende Animation: kein @keyframes, keine unendliche Animation, Übergänge nur mit Bewegungsvorbehalt", () => {
    const w = websiteBauen(pythonFinden());
    try {
      const css = lesen(w, "assets/style.css");
      const optikCss = lesen(w, "assets/optik.css");
      expect(css).not.toMatch(/@keyframes/);
      expect(optikCss).not.toMatch(/@keyframes/);
      expect(css).not.toMatch(/animation(-iteration-count)?\s*:[^;}]*infinite/);
      expect(optikCss).not.toMatch(/animation(-iteration-count)?\s*:[^;}]*infinite/);
      expect(css).toMatch(/@media \(prefers-reduced-motion:reduce\)\{\s*html\{scroll-behavior:auto\}\s*\*,\*::before,\*::after\{animation:none!important; transition:none!important\}/);
      const js = lesen(w, "assets/site.js");
      expect(js, "kein setInterval (selbstlaufend)").not.toMatch(/\bsetInterval\b/);
      expect(js, "kein requestAnimationFrame-Lauf").not.toMatch(/\brequestAnimationFrame\b/);
      const optikJs = lesen(w, "assets/optik.js");
      expect(optikJs, "optik.js: kein setInterval").not.toMatch(/\bsetInterval\b/);
      expect(optikJs, "optik.js: kein setTimeout").not.toMatch(/\bsetTimeout\b/);
    } finally { rmSync(w, { recursive: true, force: true }); }
  });

  it("crystal.css enthält keinen Farbwert (alle Farben über Variablen aus der Tabelle CRYSTAL in build.py)", () => {
    const css = readFileSync(join(WEBSITE_QUELLE, "quelle", "crystal.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [], "Hexwerte").toEqual([]);
    expect(css.match(/\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch)\(/g) ?? [], "Farbfunktionen").toEqual([]);
  });

  bauprobe("Farbtabelle: beide Themen vollständig, Kontrast Text ≥ 4,5, Grafik ≥ 3, Chips und Knopf lesbar", () => {
    const w = websiteBauen(pythonFinden());
    try {
      const css = lesen(w, "assets/style.css");
      const roh = css.match(/:root\{([\s\S]*?)\n\}/)[1];
      const tok = { h: {}, d: {} };
      for (const m of roh.matchAll(/--([hd])-([a-z-]+):([^;]+);/g)) tok[m[1]][m[2]] = m[3].trim();
      const hex = (v) => /^#[0-9a-f]{6}$/.test(v);
      expect(Object.keys(tok.h).sort(), "gleiche Schlüssel in Hell und Dunkel").toEqual(Object.keys(tok.d).sort());
      expect(tok.h.grund).toBe("#f0ece5");
      expect(tok.h.akzent).toBe("#8f412b");
      for (const [t, n] of [["h", "hell"], ["d", "dunkel"]]) {
        const d = tok[t];
        for (const f of [d.flaeche, d.grund]) {
          for (const k of ["text", "text-dim", "text-schwach", "akzent", "warn", "ok", "kritisch", "fokus"]) {
            expect(hex(d[k]), `${n}.${k} ist Volltonfarbe`).toBe(true);
            expect(kontrast(d[k], f), `${n}: ${k} auf ${f}`).toBeGreaterThanOrEqual(4.5);
          }
          for (const k of ["fruh", "spat", "nachtm", "frei", "steuer"]) expect(kontrast(d[k], f), `${n}: ${k} auf ${f}`).toBeGreaterThanOrEqual(3);
        }
        for (const s of ["fruh", "spat", "nacht"]) expect(kontrast(d[`${s}-text`], d[`${s}-flaeche`]), `${n}: Chip ${s}`).toBeGreaterThanOrEqual(4.5);
        for (const [a, b] of [["warn", "warn-flaeche"], ["ok", "ok-flaeche"], ["kritisch", "kritisch-flaeche"]]) expect(kontrast(d[a], d[b]), `${n}: ${a} auf ${b}`).toBeGreaterThanOrEqual(4.5);
        expect(kontrast(d.fokus, d["fokus-innen"]), `${n}: Fokus gegen Innenring`).toBeGreaterThanOrEqual(3);
        for (const k of ["akzent-hell", "akzent-tief"]) expect(kontrast(d[k], d.flaeche), `${n}: ${k} auf Fläche`).toBeGreaterThanOrEqual(4.5);
        const stuetzen = (d.knopf.match(/#[0-9a-f]{6}(?![0-9a-f])/g) ?? []);
        expect(stuetzen.length, `${n}: Knopf hat Stützpunkte`).toBeGreaterThan(1);
        for (const st of stuetzen) expect(kontrast(d["knopf-text"], st), `${n}: Knopftext auf ${st}`).toBeGreaterThanOrEqual(4.5);
      }
    } finally { rmSync(w, { recursive: true, force: true }); }
  });
});

// Auflagen der Prüfung (QS 16.12.2026): Quelltextwächter, die Gestaltungsabweichungen festhalten, die axe nicht sieht.
describe("website-crystal: Wächter (Zeitgeber, Speicher, Fokus, Lesefläche, erzwungene Farben, Marke)", () => {
  const demoQuelle = () => readFileSync(join(WEBSITE_QUELLE, "quelle", "demo.js"), "utf8");
  const buildQuelle = () => readFileSync(join(WEBSITE_QUELLE, "build.py"), "utf8");

  it("M1: kein Zeitgeber in der Beispielansicht und im Seitenskript; im Formular genau einer, ausgelöst durch das Absenden", () => {
    expect(demoQuelle(), "demo.js: Wechsel und Zustandsänderung nur durch Eingabe").not.toMatch(/\b(setTimeout|setInterval|requestAnimationFrame|requestIdleCallback)\b/);
    const b = buildQuelle();
    expect(b.match(/\b(setInterval|requestAnimationFrame|requestIdleCallback)\b/g) ?? [], "build.py: keine Dauerläufer").toEqual([]);
    const treffer = [...b.matchAll(/\bsetTimeout\(/g)].map((m) => b.slice(Math.max(0, m.index - 220), m.index));
    expect(treffer.length, "setTimeout nur im Formular (Wartezeit der Marke)").toBeLessThanOrEqual(1);
    for (const v of treffer) expect(v, "setTimeout nur nach dem Absenden").toMatch(/Marke gilt erst nach wenigen Sekunden/);
  });
  bauprobe("M1: gebaute Skripte ohne Zeitgeber", () => {
    const w = websiteBauen(pythonFinden());
    try {
      for (const f of ["assets/site.js", "assets/thema.js"]) expect(lesen(w, f), f).not.toMatch(/\b(setTimeout|setInterval|requestAnimationFrame)\b/);
    } finally { rmSync(w, { recursive: true, force: true }); }
  });

  bauprobe("M2: Speicher im Browser nur für centric.thema; keine Cookies, kein sessionStorage, kein IndexedDB", () => {
    const w = websiteBauen(pythonFinden());
    try {
      const js = ["assets/site.js", "assets/thema.js"].map((f) => lesen(w, f)).join("\n");
      expect(js.match(/\bsessionStorage\b|\bindexedDB\b|document\.cookie|\bcaches\b|serviceWorker/g) ?? []).toEqual([]);
      const schluessel = new Set(js.match(/["']centric\.[a-z0-9.\-_]+["']/gi) ?? []);
      expect([...schluessel], "Positivliste der Schlüssel").toEqual(["\"centric.thema\""]);
      /* Jeder Zugriff auf localStorage geht über diese eine Konstante. */
      for (const m of js.matchAll(/localStorage\.(getItem|setItem|removeItem)\(([^)]*)\)/g)) expect(m[2].trim().split(",")[0], m[0]).toBe("SCHLUESSEL");
      expect(demoQuelle()).not.toMatch(/localStorage|sessionStorage|cookie|indexedDB/);
    } finally { rmSync(w, { recursive: true, force: true }); }
  });

  bauprobe("M3: Fokusring bleibt: kein outline:none/0 außer der Rückfallregel, Breite ≥ 2 px, Innenring", () => {
    const w = websiteBauen(pythonFinden());
    try {
      const css = lesen(w, "assets/style.css");
      expect(css.match(/outline(-style|-width)?\s*:\s*(none|0|0px|hidden)\b[^;}]*/g) ?? [], "Fokus nie abschalten").toEqual([]);
      for (const m of css.matchAll(/([^{}]*:focus-visible[^{}]*)\{([^{}]*outline\s*:[^{}]*)\}/g)) {
        const breite = m[2].match(/outline\s*:\s*(\d+(?:\.\d+)?)px\s+solid/);
        if (breite) expect(Number(breite[1]), m[1]).toBeGreaterThanOrEqual(2);
      }
      expect(css).toMatch(/:focus-visible\{outline:3px solid var\(--fokus\); outline-offset:2px; box-shadow:0 0 0 2px var\(--fokus-innen\)\}/);
      expect(css, "keine !important-Regel auf dem Fokus").not.toMatch(/:focus(-visible)?[^{}]*\{[^{}]*!important/);
    } finally { rmSync(w, { recursive: true, force: true }); }
  });

  bauprobe("M4: Atmosphärische Lesefläche über dem Bild (Crystal 1.5 statt 92–95-%-Wand): weicher Scrim + WCAG-AA-Kontrast + opaker Rückfall", () => {
    const w = websiteBauen(pythonFinden());
    try {
      const css = lesen(w, "assets/style.css");
      const roh = css.match(/:root\{([\s\S]*?)\n\}/)[1];
      const tok = { h: {}, d: {} };
      for (const m of roh.matchAll(/--([hd])-([a-z-]+):([^;]+);/g)) tok[m[1]][m[2]] = m[3].trim();
      const regel = css.match(/\.horizont::after\{([^{}]*)\}/);
      expect(regel, "Regel .horizont::after").not.toBeNull();
      expect(regel[1]).toMatch(/content:""/);
      expect(regel[1]).toContain("background:var(--web-scrim)");
      expect(css).toContain("@media (max-width:1023.98px){.horizont::after{background:var(--web-scrim-mobil)}}");
      expect(css).toContain("body:not(.start) .horizont::after{background:var(--web-scrim-unter)}");
      expect(css, "die Unterseiten dimmen das Bild nicht über opacity").not.toMatch(/body:not\(\.start\) \.horizont\{[^}]*opacity/);
      const parseRgba = (hex) => {
        const h = hex.slice(1);
        return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16),
          a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 };
      };
      const ueber = (fg, bg) => {
        const a = fg.a + bg.a * (1 - fg.a);
        return { r: (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / a,
          g: (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / a,
          b: (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / a, a };
      };
      const alsHex = (c) => "#" + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
      const avgAlpha = (s) => {
        const hs = s.match(/#[0-9a-f]{8}/g) ?? [];
        expect(hs.length, `Hex8-Stützpunkte in ${s}`).toBeGreaterThanOrEqual(2);
        return hs.reduce((sum, x) => sum + parseRgba(x).a, 0) / hs.length;
      };
      /* Crystal-1.5-Transparenz (25–55 % Scrim, abnehmend nach 0), mehrschichtiger Aurora-Grund, echte Glas-Differenzierung und WCAG 2.2 AA (>= 4,5:1). */
      for (const [t, n] of [["h", "hell"], ["d", "dunkel"]]) {
        const d = tok[t];
        expect(d.bild.match(/radial-gradient\(/g)?.length ?? 0, `${n}: Aurora radial-gradient-Schichten`).toBeGreaterThanOrEqual(4);
        expect(d.bild, `${n}: Aurora Basis linear-gradient`).toContain("linear-gradient(");
        expect(d["web-scrim"], `${n}: web-scrim waagrechter Verlauf`).toMatch(/^linear-gradient\(90deg,/);
        const scrimStops = (d["web-scrim"].match(/#[0-9a-f]{8}/g) ?? []).map(parseRgba);
        expect(scrimStops.length, `${n}: web-scrim Stützpunkte`).toBeGreaterThanOrEqual(3);
        expect(scrimStops[0].a, `${n}: web-scrim Start-Alpha`).toBeGreaterThanOrEqual(0.25);
        expect(scrimStops[0].a, `${n}: web-scrim Start-Alpha`).toBeLessThanOrEqual(0.55);
        for (let i = 1; i < scrimStops.length; i += 1) {
          expect(scrimStops[i].a, `${n}: web-scrim monoton abfallend (${i})`).toBeLessThan(scrimStops[i - 1].a);
        }
        expect(scrimStops.at(-1).a, `${n}: web-scrim endet transparent`).toBe(0);
        const mobilScrim = parseRgba(d["web-scrim-mobil"]);
        const unterScrim = parseRgba(d["web-scrim-unter"]);
        expect(mobilScrim.a, `${n}: web-scrim-mobil Alpha`).toBeGreaterThanOrEqual(0.25);
        expect(mobilScrim.a, `${n}: web-scrim-mobil Alpha`).toBeLessThanOrEqual(0.55);
        expect(unterScrim.a, `${n}: web-scrim-unter Alpha`).toBeGreaterThanOrEqual(0.25);
        expect(unterScrim.a, `${n}: web-scrim-unter Alpha`).toBeLessThanOrEqual(0.55);
        const grund = parseRgba(d.grund);
        const bildFlaechen = (d.bild.match(/#[0-9a-f]{6,8}/g) ?? []).map((h) => ueber(parseRgba(h), grund));
        expect(bildFlaechen.length, `${n}: Bild-Stützpunkte`).toBeGreaterThanOrEqual(5);
        for (const [sn, sc] of [["web-scrim", scrimStops[0]], ["web-scrim-mobil", mobilScrim], ["web-scrim-unter", unterScrim]]) {
          for (const bf of bildFlaechen) {
            const kGrund = alsHex(ueber(sc, bf));
            expect(kontrast(d.text, kGrund), `${n}: text über ${sn}`).toBeGreaterThanOrEqual(4.5);
            expect(kontrast(d["text-dim"], kGrund), `${n}: text-dim über ${sn}`).toBeGreaterThanOrEqual(4.5);
          }
        }
        const aKarte = avgAlpha(d["web-glas-karte"]);
        const aStark = avgAlpha(d["web-glas-stark"]);
        const aKopf = avgAlpha(d["web-glas-kopf"]);
        for (const [gn, ga] of [["web-glas-karte", aKarte], ["web-glas-stark", aStark], ["web-glas-kopf", aKopf]]) {
          expect(ga, `${n}: ${gn} durchscheinend`).toBeGreaterThanOrEqual(0.2);
          expect(ga, `${n}: ${gn} durchscheinend`).toBeLessThanOrEqual(0.75);
        }
        expect(aStark, `${n}: web-glas-stark dichter als web-glas-karte`).toBeGreaterThan(aKarte);
      }
      expect(css).toMatch(/@media \(prefers-reduced-transparency:reduce\)\{[\s\S]*\.horizont::after\{background:var\(--grund\)\}/);
      expect(css).toMatch(/@media \(prefers-contrast:more\)\{[\s\S]*\.horizont\{display:none\}/);
      expect(css).toMatch(/@media \(forced-colors:active\)\{[\s\S]*\.horizont\{display:none\}/);
    } finally { rmSync(w, { recursive: true, force: true }); }
  });

  it("M5: Aussparung und Absatz fallen unter erzwungenen Farben weg (Quelltext)", () => {
    const d = demoQuelle();
    expect(d).toMatch(/function kerbeErlaubt[\s\S]*?\(forced-colors: active\)[\s\S]*?return false/);
    expect(d, "Plan: kein Absatz unter erzwungenen Farben").toMatch(/istPlan && medium\("\(forced-colors: active\)"\)\) \{ platte\.style\.clipPath = ""/);
    expect(d, "Änderungen der Einstellung zeichnen neu").toMatch(/"\(forced-colors: active\)"[^\]]*\]\.forEach/);
  });

  bauprobe("B6: 5 Crystal-1.5-Marken-SVGs im Bau byte-gleich zu public/marke/, ohne Alt-Farben und ohne CSS-Filter", () => {
    const w = websiteBauen(pythonFinden());
    try {
      const optikCss = lesen(w, "assets/optik.css");
      expect(optikCss, "kein CSS-Filter auf Marke").not.toMatch(/\.wortmarke[^{]*\{[^}]*filter:/);
      const css = lesen(w, "assets/style.css");
      expect(css, "kein Zusatzrahmen auf Crystal-1.5-Marke").not.toMatch(/\.wortmarke \.bildmarke\{[^}]*box-shadow:0 0 0 1px/);
      const soll = ["centric15-logo.svg", "centric15-icon.svg", "centric15-inverse.svg", "amber-inverse.svg", "amber-icon.svg"];
      expect(readdirSync(join(w, "assets/marke")).sort()).toEqual([...soll].sort());
      for (const f of soll) {
        const inh = readFileSync(join(w, "assets/marke", f));
        expect(inh.toString("utf8"), f).not.toMatch(/#0B7C7C|#10222A/i);
        expect(inh, `${f}: byte-gleich zu public/marke/`).toEqual(readFileSync(new URL(`../public/marke/${f}`, import.meta.url)));
      }
    } finally { rmSync(w, { recursive: true, force: true }); }
  });

  bauprobe("CR15-A: Mobilmenü deckend ohne light-dark()-Zwang, Glas-Fallback und Primärknopf-Schutz", () => {
    const w = websiteBauen(pythonFinden());
    try {
      const optikCss = lesen(w, "assets/optik.css");
      expect(optikCss, "Hell-Mobilmenü opak").toContain("linear-gradient(145deg,#fffefa,#f8f6f1)");
      expect(optikCss, "Midnight-Mobilmenü opak").toContain("linear-gradient(145deg,#19283b,#0e1929)");
      expect(optikCss, "kein light-dark()-Zwang").not.toContain("light-dark(");
      expect(optikCss, "Mindestziel >= 48px").toContain("min-height:48px");
      expect(optikCss, "Scroll-Eindämmung").toContain("overscroll-behavior:contain");
      expect(optikCss, "forced-colors Rückfall").toMatch(/@media \(max-width:900px\) and \(forced-colors:active\)\{[\s\S]*\.nav\.offen\{background:Canvas/);
      expect(optikCss, "ohne backdrop-filter Rückfall").toMatch(/@supports not \(\(backdrop-filter:blur\(1px\)\) or \(-webkit-backdrop-filter:blur\(1px\)\)\)/);
      const css = lesen(w, "assets/style.css");
      for (const re of [/@supports not \(\(backdrop-filter:blur\(1px\)\)[^}]*\{[\s\S]*?\.btn-primary,\.btn-voll-akzent\{background:var\(--akzent\)/,
        /@media \(prefers-reduced-transparency:reduce\)\{[\s\S]*?\.btn-primary,\.btn-voll-akzent\{background:var\(--akzent\)/,
        /@media \(prefers-contrast:more\)\{[\s\S]*?\.btn-primary,\.btn-voll-akzent\{background:var\(--akzent\)/]) {
        expect(css, "Primärknopf bleibt kontrastreich im Rückfall").toMatch(re);
      }
      const optikJs = lesen(w, "assets/optik.js");
      expect(optikJs).toContain("IntersectionObserver");
      expect(optikJs).toContain("ResizeObserver");
      expect(optikJs).toMatch(/pointerType\s*===\s*"touch"/);
      expect(optikJs).toContain("blur(11px) saturate(109%) url(#cGlass");
      expect(optikJs).toMatch(/\(min-width:\s*901px\)/);
      expect(optikJs).toContain("orientationchange");
    } finally { rmSync(w, { recursive: true, force: true }); }
  });

  /* Auflage Zielgrößen (WCAG 2.5.8, 24 x 24 px): die Quelltextseite der Messung im Browser (e2e/website-pruefsatz.spec.mjs). */
  bauprobe("Z1: Zielgrößen im Quelltext: Auswahlfelder mindestens 24 px, Karten-Verweis und E-Mail/Telefon-Verweise mit Klickfläche (Auffüllung 2 px, Außenabstand -2 px)", () => {
    const w = websiteBauen(pythonFinden());
    try {
      const css = lesen(w, "assets/style.css");
      const m = css.match(/(?:^|[}\n])\.check input\{[^}]*\}/);
      expect(m, "Regel .check input").not.toBeNull();
      expect(Number(m[0].match(/width:(\d+)px/)[1]), "Breite des Auswahlfelds").toBeGreaterThanOrEqual(24);
      expect(Number(m[0].match(/height:(\d+)px/)[1]), "Höhe des Auswahlfelds").toBeGreaterThanOrEqual(24);
      const r = css.match(/\.karte>a\.paket-verweis,main p>a\[href\^="mailto:"\],main p>a\[href\^="tel:"\]\{([^}]*)\}/);
      expect(r, "Regel für Karten-Verweis, E-Mail und Telefon").not.toBeNull();
      expect(r[1]).toMatch(/display:inline-block/);
      expect(r[1]).toMatch(/padding-block:2px/);
      expect(r[1], "die Auffüllung verschiebt das Layout nicht").toMatch(/margin-block:-2px/);
      expect(lesen(w, "preise.html"), "Verweis „Zum Paket“ trägt die Klasse und aria-label").toMatch(/<a class="paket-verweis" href="branchen\.html#[^"]+" aria-label="Zum Paket [^"]+">Zum Paket<\/a>/);
    } finally { rmSync(w, { recursive: true, force: true }); }
  });

  bauprobe("Tarifstruktur-Vorschau (CENTRIC_TARIFVORSCHAU=1): Basis 89 €, Business 249 €, Enterprise 599 €, Corporate 999 €, Individual ab 1.299 €, Online-Buchung deaktiviert", () => {
    const out = mkdtempSync(join(tmpdir(), "web-crystal-tv-"));
    try {
      const r = spawnSync(pythonFinden(), ["-B", "-I", join(WEBSITE_QUELLE, "build.py")], {
        env: { ...process.env, CENTRIC_OUT: out, CENTRIC_TARIFVORSCHAU: "1", PYTHONDONTWRITEBYTECODE: "1" },
        encoding: "utf8",
      });
      expect(r.status, r.stderr).toBe(0);
      const html = readFileSync(join(out, "preise.html"), "utf8");
      expect(html).toContain('id="tarifstruktur-vorschau"');
      expect(html).toContain("89 €");
      expect(html).toContain("50 aktive Mitarbeitende");
      expect(html).toContain("2 Planer inklusive");
      expect(html).toContain("1. Betriebsleiter inklusive");
      expect(html).toContain("249 €");
      expect(html).toContain("150 aktive Mitarbeitende");
      expect(html).toContain("599 €");
      expect(html).toContain("300 aktive Mitarbeitende");
      expect(html).toContain("6 Planer inklusive");
      expect(html).toContain("2 frei wählbare Inklusivpakete");
      expect(html).toContain("999 €");
      expect(html).toContain("500 aktive Mitarbeitende");
      expect(html).toContain("3 frei wählbare Inklusivpakete");
      expect(html).toContain("1.299 €");
      expect(html).toContain("10 % Nachlass bei Jahresvorauszahlung");
      expect(html).toContain("kostenpflichtige Online-Buchung ist deaktiviert");
      expect(html).toContain("Ab 501 aktiven Mitarbeitenden");
    } finally { rmSync(out, { recursive: true, force: true }); }
  });

  bauprobe("W-OP-19 (FC-WEB-13 / Typografie / Crystal-1.5-Text): Mobil-Stepper mit Einheit, .zelle h2, barrierefreiheit.html ohne V3/V4-Alttext", () => {
    const w = websiteBauen(pythonFinden());
    try {
      const css = lesen(w, "assets/style.css");
      const js = lesen(w, "assets/site.js");
      expect(js).toContain('scheibe.setAttribute("aria-valuetext"');
      expect(js).toContain('scheibe.setAttribute("data-einheit"');
      expect(css).toContain(".rr-scheibe::before{content:attr(aria-valuenow)");
      expect(css).toContain(".rr-scheibe[data-einheit]::after{content:attr(data-einheit)");
      expect(css).toContain("h3,.artikel-eintrag h2,h2.tf-name,.zelle h2{font-size:1.1875rem");
      const bf = lesen(w, "barrierefreiheit.html");
      expect(bf).toContain("Soft Apricot");
      expect(bf).toContain("Midnight Amber");
      expect(bf).not.toContain("1,1:1");
      expect(bf).not.toContain("Weiß auf der Grundfläche");
    } finally { rmSync(w, { recursive: true, force: true }); }
  });

  bauprobe("W08 (ID 78 / ID 81): 390-px-Wochenplan-Kerbe ohne Pfeil-Streifen, Safe-Area & button.on/Primärknopf-Kontrast (>= 4,5:1 Text, >= 3:1 UI)", () => {
    const w = websiteBauen(pythonFinden());
    try {
      const css = lesen(w, "assets/style.css");
      const js = lesen(w, "assets/site.js");
      expect(css).toMatch(/\.wrap\{padding-inline:max\(var\(--pad\),env\(safe-area-inset-left\)\)\s*max\(var\(--pad\),env\(safe-area-inset-right\)\)\}/);
      expect(css).toContain(".plan-kopf{display:flex;justify-content:flex-start;align-items:center;");
      expect(css).toMatch(/@media \(max-width:30rem\)\{[\s\S]*?\.plan-wechsel\{top:6px;right:4px;gap:8px\}/);
      expect(js).toMatch(/tief\s*=\s*w\s*<\s*480\s*\?\s*66\s*:\s*63,\s*a\s*=\s*w\s*<\s*480\s*\?\s*w\s*-\s*168\s*:\s*w\s*-\s*153/);
      for (const planW of [296, 358]) {
        const a = planW - 168, notchEndX = a + 66, prevLeft = planW - 4 - 44 - 8 - 44;
        expect(notchEndX, `planW=${planW}: Kerbenende links vom '<'-Pfeil`).toBeLessThanOrEqual(prevLeft);
        expect(66 - 50 - 1.5, `planW=${planW}: vertikaler Abstand zur 3px-SVG-Kante`).toBeGreaterThanOrEqual(14);
      }
      expect(css).toContain(".btn-primary,.btn-voll-akzent,button.on,.btn.on{background:var(--knopf) var(--knopf-grund);");
      expect(css).toContain("button.on,.btn.on,.btn-primary,.btn-voll-akzent{background:var(--akzent);color:var(--auf-akzent);border-color:var(--akzent)}");
      const roh = css.match(/:root\{([\s\S]*?)\n\}/)[1];
      const tok = { h: {}, d: {} };
      for (const m of roh.matchAll(/--([hd])-([a-z-]+):([^;]+);/g)) tok[m[1]][m[2]] = m[3].trim();
      for (const [t, n, grundKey] of [["h", "hell", "akzent-tief"], ["d", "dunkel", "still"]]) {
        const d = tok[t];
        expect(kontrast(d["knopf-text"], d[grundKey]), `${n}: knopf-text auf ${grundKey}`).toBeGreaterThanOrEqual(4.5);
        expect(kontrast(d["auf-akzent"], d.akzent), `${n}: auf-akzent auf akzent`).toBeGreaterThanOrEqual(4.5);
        for (const fl of [d.grund, d.flaeche]) {
          expect(Math.max(kontrast(d[grundKey], fl), kontrast(d.akzent, fl)), `${n}: button.on UI >= 3:1 auf ${fl}`).toBeGreaterThanOrEqual(3);
        }
      }
    } finally { rmSync(w, { recursive: true, force: true }); }
  });
});
