/* ==========================================================================
   CRYSTAL-R7 (V3 § 14, § 15 & § 19) — Vollständiger Aufnahmeplan

   Definiert alle Soll-Aufnahmen und Nachweis-Slots über exakt die 15
   Pflichtordner von CENTRIC-CRYSTAL-15-FINAL-ABNAHME-V3.zip:
   - 7 Desktop-Auflösungen (1280×720 … 3840×2160)
   - 8 Mobil-Pflichtgrößen (320×568 … 430×932) + Querformat + 200 %-Text
   - Tablet (Hoch- & Querformat)
   - Light & Midnight Amber · 3 Glasintensitäten (dezent/standard/intensiv)
   - Login (echte Anmeldemaske) & Monatsplan (31 Tagesköpfe + Zeilenmaß)
   - Alle 17 Website-Seiten · Betreiberkonsole · alle 12 Branchenmodule
   - Detail-Crops (Original vs. Final) & R1-Isolationsbilder (A/B/C/D)
   - Nachweis-Slots für 11-PERFORMANCE … 15-RESTABWEICHUNGEN
   ========================================================================== */
import { PFLICHT_ORDNER_15, pruefeSicherheit } from "./v3-zip-generator.mjs";

export const DESKTOP_AUFLOESUNGEN = Object.freeze([
  { breite: 1280, hoehe: 720, kurz: "1280x720" },
  { breite: 1366, hoehe: 768, kurz: "1366x768" },
  { breite: 1440, hoehe: 900, kurz: "1440x900" },
  { breite: 1536, hoehe: 864, kurz: "1536x864" },
  { breite: 1920, hoehe: 1080, kurz: "1920x1080" },
  { breite: 2560, hoehe: 1440, kurz: "2560x1440" },
  { breite: 3840, hoehe: 2160, kurz: "3840x2160" },
]);

export const MOBIL_AUFLOESUNGEN = Object.freeze([
  { breite: 320, hoehe: 568, kurz: "320x568" },
  { breite: 360, hoehe: 640, kurz: "360x640" },
  { breite: 360, hoehe: 800, kurz: "360x800" },
  { breite: 375, hoehe: 667, kurz: "375x667" },
  { breite: 390, hoehe: 844, kurz: "390x844" },
  { breite: 393, hoehe: 852, kurz: "393x852" },
  { breite: 412, hoehe: 915, kurz: "412x915" },
  { breite: 430, hoehe: 932, kurz: "430x932" },
]);

export const TABLET_AUFLOESUNGEN = Object.freeze([
  { breite: 768, hoehe: 1024, kurz: "768x1024" },
  { breite: 820, hoehe: 1180, kurz: "820x1180" },
  { breite: 1024, hoehe: 768, kurz: "1024x768" },
]);

export const QUERFORMAT_AUFLOESUNGEN = Object.freeze([
  { breite: 844, hoehe: 390, kurz: "844x390-quer" },
  { breite: 915, hoehe: 412, kurz: "915x412-quer" },
]);

export const THEMEN = Object.freeze(["light", "midnight"]);
export const GLAS_INTENSITAETEN = Object.freeze(["dezent", "standard", "intensiv"]);

/** Exakte 12 Branchenmodule aus `src/module/index.js`. */
export const BRANCHENMODULE_12 = Object.freeze([
  { id: "posten", ort: "tag", titel: "Posten je Objekt" },
  { id: "wachbuch", ort: "tag", titel: "Wachbuch" },
  { id: "objektbericht", ort: "betrieb", titel: "Objektbericht (Vorschau)" },
  { id: "bereitschaftsdienst", ort: "tag", titel: "Bereitschaft" },
  { id: "funktionsdienst", ort: "tag", titel: "Funktionsbereiche" },
  { id: "rotation", ort: "betrieb", titel: "Rotation" },
  { id: "pflegequal", ort: "tag", titel: "Pflegeniveaus im Dienst" },
  { id: "bereichsplan", ort: "tag", titel: "Bereiche" },
  { id: "anlagen", ort: "tag", titel: "Anlagen" },
  { id: "geteilterdienst", ort: "dienstart", titel: "Abschnitte des geteilten Dienstes" },
  { id: "maschinenqual", ort: "betrieb", titel: "Qualifikationen je Anlage" },
  { id: "kontimodelle", ort: "betrieb", titel: "Kontischicht-Assistent" },
]);

/** Exakte 17 Website-Seiten aus `website/build.py`. */
export const WEBSITE_SEITEN_17 = Object.freeze([
  "index.html",
  "funktionen.html",
  "branchen.html",
  "preise.html",
  "ueber-uns.html",
  "sicherheit.html",
  "wissen.html",
  "wissen-rotation.html",
  "faq.html",
  "kontakt.html",
  "demo.html",
  "impressum.html",
  "datenschutz.html",
  "agb.html",
  "barrierefreiheit.html",
  "404.html",
  "centric-website-einzeldatei.html",
]);

/** Kernansichten der Betreiberkonsole. */
export const BETREIBER_ANSICHTEN = Object.freeze([
  "mandanten",
  "selbststarts",
  "demos",
  "einrichtungszugriff",
  "rechnungen",
  "rabatte",
  "tarife",
  "rechner",
  "grosskunden",
  "pakete",
]);

/** Detail-Crops der bekannten Problemzonen (Original vs. Final). */
export const DETAIL_CROPS = Object.freeze([
  { id: "seitenleiste-kante", selektor: ".seitenleiste", titel: "Seitenleiste — Glas-Tönung & Kantenlicht" },
  { id: "kopfblock-ecke", selektor: ".kopfblock", titel: "Kopfblock — Eckrundung & Backdrop-Blur" },
  { id: "kpi-st-aktion", selektor: ".st-aktion", titel: "KPI-Karten (.st-aktion) — Durchscheinen" },
  { id: "erledigen-kachel", selektor: ".st-erledigen", titel: "Aufgaben-/Erledigen-Fläche — Innenkontrast" },
  { id: "offlineleiste-amber", selektor: ".offlineleiste", titel: "Offlineleiste — Dezente Amber-Tönung" },
  { id: "darstellung-glaswahl", selektor: ".c15-stufe", titel: "Glasintensitäts-Auswahl — 3 Stufen" },
  { id: "monatsplan-koepfe", selektor: "thead", titel: "Monatsplan — 31 Tagesköpfe & Ausrichtung" },
]);

/** R1-A/B/C/D-Isolationsdateien aus `v3-isolation-r1/`. */
export const R1_ISOLATION_SLOTS = Object.freeze([
  { id: "r1-a-hintergrund", datei: "r1-a-hintergrund.png", ordner: "10-DETAILVERGLEICHE", titel: "R1-A Isolation: Hintergrund/WebGL-Ebene" },
  { id: "r1-b-glas", datei: "r1-b-glas.png", ordner: "10-DETAILVERGLEICHE", titel: "R1-B Isolation: Primärglas-Material" },
  { id: "r1-c-kanten", datei: "r1-c-kanten.png", ordner: "10-DETAILVERGLEICHE", titel: "R1-C Isolation: Kantenlichter & Spekular-Linien" },
  { id: "r1-d-schatten", datei: "r1-d-schatten.png", ordner: "10-DETAILVERGLEICHE", titel: "R1-D Isolation: Tiefenschatten & Lesbarkeit" },
]);

/** Nachweis-Slots für die Ordner 11 bis 15 (keine Screenshots, sondern JSON/MD/PNG-Belege). */
export const NACHWEIS_SLOTS = Object.freeze([
  { id: "perf-referenz", ordner: "11-PERFORMANCE", datei: "perf-referenz.json", titel: "Module- & pruefen()-Referenzwerte" },
  { id: "perf-webgl-ruhe", ordner: "11-PERFORMANCE", datei: "webgl-ruhezustand.json", titel: "WebGL-Kontexte & 3-s-Ruhezustand (0 Dauer-rAF)" },
  { id: "perf-grossbestand", ordner: "11-PERFORMANCE", datei: "grossbestand-500ma.json", titel: "Großbestand 500 MA Lade-/Planzeit" },
  { id: "perf-website-budgets", ordner: "11-PERFORMANCE", datei: "website-budgets.md", titel: "Website Byte-Budgets (raw/gzip)" },
  { id: "a11y-axe", ordner: "12-BARRIEREFREIHEIT", datei: "axe-wcag22-aa.json", titel: "axe WCAG 2.2 AA Prüfergebnisse" },
  { id: "a11y-kontrast", ordner: "12-BARRIEREFREIHEIT", datei: "kontrast-bericht.md", titel: "Kontrast- & Kompositbefunde" },
  { id: "a11y-text-200", ordner: "12-BARRIEREFREIHEIT", datei: "text-200pct-report.json", titel: "200 %-Textskalierung & Überlaufcheck" },
  { id: "a11y-reduced-transparency", ordner: "12-BARRIEREFREIHEIT", datei: "reduced-transparency.png", titel: "Auto-Aus bei prefers-reduced-transparency" },
  { id: "a11y-feldmodus", ordner: "12-BARRIEREFREIHEIT", datei: "feldmodus-opak.png", titel: "Feldmodus opak (css-opak)" },
  { id: "preis-paritaet-json", ordner: "13-PREISPARITAET", datei: "preisparitaet-app-website.json", titel: "Preisparität App vs. Website" },
  { id: "preis-paritaet-md", ordner: "13-PREISPARITAET", datei: "preise-standard-vs-vorschau.md", titel: "Standard vs. Tarifvorschau" },
  { id: "live-manifest", ordner: "14-LIVE-NACHWEISE", datei: "live-check-manifest.json", titel: "Live-Status & Deploy-SHA-Abgleich" },
  { id: "live-headers", ordner: "14-LIVE-NACHWEISE", datei: "security-headers.json", titel: "TLS- & Sicherheitskopfzeilen" },
  { id: "rest-md", ordner: "15-RESTABWEICHUNGEN", datei: "restabweichungen.md", titel: "Offene Restabweichungen (ehrlicher Stand)" },
  { id: "rest-matrix", ordner: "15-RESTABWEICHUNGEN", datei: "abweichungen-matrix.json", titel: "Abweichungsmatrix mit Schweregraden" },
  { id: "rest-bewertung", ordner: "15-RESTABWEICHUNGEN", datei: "bewertung-14-kriterien.md", titel: "Finale Bewertung aller 14 Kriterien" },
]);

function eintrag({
  id,
  ordner,
  art = "app",
  ansicht,
  typ = "standard",
  thema = "light",
  glas = "standard",
  viewport = "desktop",
  groesse = { breite: 1440, hoehe: 900, kurz: "1440x900" },
  rolle = "leitung",
  textSkala = 1,
  route = null,
  modulId = null,
  cropSelektor = null,
  feldmodus = false,
  reducedTransparency = false,
  tagesKoepfe = null,
  schichtzeilenMessung = false,
  tagesbesetzungMessung = false,
  quelleHinweis = null,
  schweregrad = "info",
}) {
  const skalaSuffix = textSkala > 1 ? `-t${Math.round(textSkala * 100)}` : "";
  const datei = `${id}${skalaSuffix}.png`.replace(/[^a-zA-Z0-9._-]/g, "-");
  return {
    id,
    ordner,
    datei,
    relPfad: `${ordner}/${datei}`,
    art,
    ansicht,
    typ,
    thema,
    glas,
    viewport,
    groesse: groesse.kurz,
    breite: groesse.breite,
    hoehe: groesse.hoehe,
    rolle,
    textSkala,
    route,
    modulId,
    cropSelektor,
    feldmodus,
    reducedTransparency,
    tagesKoepfe,
    schichtzeilenMessung,
    tagesbesetzungMessung,
    quelleHinweis,
    schweregrad,
  };
}

/**
 * Erzeugt den vollständigen, deterministischen V3-Aufnahmeplan über alle 15 Pflichtordner.
 * @param {{ nurOrdner?: string[] | null }} [opts]
 */
export function baueAufnahmeplan({ nurOrdner = null } = {}) {
  const aufnahmen = [];
  const d1440 = DESKTOP_AUFLOESUNGEN[2]; // 1440x900
  const m390 = MOBIL_AUFLOESUNGEN[4]; // 390x844

  // 01-ORIGINAL: Referenz-Basislinien (Light & Midnight, Desktop + Mobil, standard/intensiv)
  for (const thema of THEMEN) {
    for (const glas of ["standard", "intensiv"]) {
      aufnahmen.push(eintrag({
        id: `orig-desktop-${thema}-start-${glas}`,
        ordner: "01-ORIGINAL", art: "original", ansicht: "start", thema, glas, viewport: "desktop", groesse: d1440,
      }));
    }
    aufnahmen.push(eintrag({
      id: `orig-desktop-${thema}-monatsplan`,
      ordner: "01-ORIGINAL", art: "original", ansicht: "monatsplan", typ: "monatsplan", tagesKoepfe: 31,
      thema, glas: "standard", viewport: "desktop", groesse: d1440,
    }));
    aufnahmen.push(eintrag({
      id: `orig-mobil-${thema}-start`,
      ordner: "01-ORIGINAL", art: "original", ansicht: "start", thema, glas: "standard", viewport: "mobil", groesse: m390,
    }));
  }

  // 02-AUSGANGSSTAND: Produktiver Ist-Stand vor Rekonstruktion
  for (const thema of THEMEN) {
    for (const ansicht of ["start", "monatsplan", "einstellungen", "login"]) {
      aufnahmen.push(eintrag({
        id: `ist-desktop-${thema}-${ansicht}`,
        ordner: "02-AUSGANGSSTAND", art: "ist", ansicht,
        typ: ansicht === "login" ? "login" : ansicht === "monatsplan" ? "monatsplan" : "standard",
        tagesKoepfe: ansicht === "monatsplan" ? 31 : null,
        rolle: ansicht === "login" ? "gast" : "leitung",
        thema, glas: "standard", viewport: "desktop", groesse: d1440,
      }));
    }
    aufnahmen.push(eintrag({
      id: `ist-mobil-${thema}-start`,
      ordner: "02-AUSGANGSSTAND", art: "ist", ansicht: "start", thema, glas: "standard", viewport: "mobil", groesse: m390,
    }));
  }

  // 03-WEBGL-HYBRID-BISHER: Bisheriger WebGL-Hybrid + Feldmodus/Isolation
  for (const thema of THEMEN) {
    for (const glas of GLAS_INTENSITAETEN) {
      aufnahmen.push(eintrag({
        id: `hybrid-desktop-${thema}-start-${glas}`,
        ordner: "03-WEBGL-HYBRID-BISHER", art: "hybrid", ansicht: "start", thema, glas, viewport: "desktop", groesse: d1440,
      }));
    }
    aufnahmen.push(eintrag({
      id: `hybrid-desktop-${thema}-feldmodus`,
      ordner: "03-WEBGL-HYBRID-BISHER", art: "hybrid", ansicht: "start", thema, glas: "standard",
      viewport: "desktop", groesse: d1440, feldmodus: true,
    }));
    aufnahmen.push(eintrag({
      id: `hybrid-mobil-${thema}-start`,
      ordner: "03-WEBGL-HYBRID-BISHER", art: "hybrid", ansicht: "start", thema, glas: "standard", viewport: "mobil", groesse: m390,
    }));
  }

  // 04-FINAL-DESKTOP: Alle 7 Auflösungen, 3 Glasstufen, Kernansichten, Login, Monatsplan, 200 %-Text
  for (const gr of DESKTOP_AUFLOESUNGEN) {
    for (const thema of THEMEN) {
      aufnahmen.push(eintrag({
        id: `final-d-${gr.kurz}-${thema}-start`,
        ordner: "04-FINAL-DESKTOP", ansicht: "start", thema, glas: "standard", viewport: "desktop", groesse: gr,
      }));
    }
  }
  for (const thema of THEMEN) {
    for (const glas of GLAS_INTENSITAETEN) {
      aufnahmen.push(eintrag({
        id: `final-d-1440x900-${thema}-start-${glas}`,
        ordner: "04-FINAL-DESKTOP", ansicht: "start", thema, glas, viewport: "desktop", groesse: d1440,
      }));
    }
    for (const ansicht of ["monatsplan", "einstellungen", "login", "antraege", "team", "zeiterfassung", "exporte"]) {
      aufnahmen.push(eintrag({
        id: `final-d-1440x900-${thema}-${ansicht}`,
        ordner: "04-FINAL-DESKTOP", ansicht,
        typ: ansicht === "login" ? "login" : ansicht === "monatsplan" ? "monatsplan" : "standard",
        tagesKoepfe: ansicht === "monatsplan" ? 31 : null,
        schichtzeilenMessung: ansicht === "monatsplan",
        rolle: ansicht === "login" ? "gast" : "leitung",
        thema, glas: "standard", viewport: "desktop", groesse: d1440,
      }));
    }
    // 200 %-Textskalierung
    for (const ansicht of ["start", "monatsplan"]) {
      aufnahmen.push(eintrag({
        id: `final-d-1440x900-${thema}-${ansicht}`,
        ordner: "04-FINAL-DESKTOP", ansicht,
        typ: ansicht === "monatsplan" ? "monatsplan" : "standard",
        tagesKoepfe: ansicht === "monatsplan" ? 31 : null,
        thema, glas: "standard", viewport: "desktop", groesse: d1440, textSkala: 2,
      }));
    }
  }

  // 05-FINAL-TABLET: Hoch- & Querformat
  for (const gr of TABLET_AUFLOESUNGEN) {
    for (const thema of THEMEN) {
      for (const ansicht of ["start", "monatsplan"]) {
        aufnahmen.push(eintrag({
          id: `final-t-${gr.kurz}-${thema}-${ansicht}`,
          ordner: "05-FINAL-TABLET", ansicht,
          typ: ansicht === "monatsplan" ? "monatsplan" : "standard",
          tagesKoepfe: ansicht === "monatsplan" ? 31 : null,
          thema, glas: "standard", viewport: "tablet", groesse: gr,
        }));
      }
    }
  }

  // 06-FINAL-MOBIL: Alle 8 Pflichtgrößen, 3 Glasstufen, Kernansichten, Querformat, 200 %-Text
  for (const gr of MOBIL_AUFLOESUNGEN) {
    for (const thema of THEMEN) {
      aufnahmen.push(eintrag({
        id: `final-m-${gr.kurz}-${thema}-start`,
        ordner: "06-FINAL-MOBIL", ansicht: "start", thema, glas: "standard",
        viewport: "mobil", groesse: gr,
        tagesbesetzungMessung: gr.kurz === "390x844",
      }));
    }
  }
  for (const thema of THEMEN) {
    for (const glas of GLAS_INTENSITAETEN) {
      aufnahmen.push(eintrag({
        id: `final-m-390x844-${thema}-start-${glas}`,
        ordner: "06-FINAL-MOBIL", ansicht: "start", thema, glas, viewport: "mobil", groesse: m390,
      }));
    }
    for (const ansicht of ["monatsplan", "einstellungen", "login"]) {
      aufnahmen.push(eintrag({
        id: `final-m-390x844-${thema}-${ansicht}`,
        ordner: "06-FINAL-MOBIL", ansicht,
        typ: ansicht === "login" ? "login" : ansicht === "monatsplan" ? "monatsplan" : "standard",
        tagesKoepfe: ansicht === "monatsplan" ? 31 : null,
        rolle: ansicht === "login" ? "gast" : "leitung",
        thema, glas: "standard", viewport: "mobil", groesse: m390,
      }));
    }
    for (const gr of QUERFORMAT_AUFLOESUNGEN) {
      for (const ansicht of ["start", "monatsplan"]) {
        aufnahmen.push(eintrag({
          id: `final-m-${gr.kurz}-${thema}-${ansicht}`,
          ordner: "06-FINAL-MOBIL", ansicht,
          typ: ansicht === "monatsplan" ? "monatsplan" : "standard",
          tagesKoepfe: ansicht === "monatsplan" ? 31 : null,
          thema, glas: "standard", viewport: "mobil", groesse: gr,
        }));
      }
    }
    aufnahmen.push(eintrag({
      id: `final-m-390x844-${thema}-start`,
      ordner: "06-FINAL-MOBIL", ansicht: "start", thema, glas: "standard",
      viewport: "mobil", groesse: m390, textSkala: 2,
    }));
  }

  // 07-FINAL-WEBSITE: Alle 17 Seiten (Desktop Light/Midnight + Mobil auf Kernseiten + Tarifvorschau)
  const webMobilKern = new Set(["index.html", "preise.html", "branchen.html", "funktionen.html"]);
  for (const seite of WEBSITE_SEITEN_17) {
    const slug = seite.replace(/\.html$/, "");
    for (const thema of THEMEN) {
      aufnahmen.push(eintrag({
        id: `web-d-${slug}-${thema}`,
        ordner: "07-FINAL-WEBSITE", art: "website", ansicht: `website:${seite}`, route: seite,
        rolle: "gast", thema, glas: "standard", viewport: "desktop", groesse: d1440,
      }));
      if (webMobilKern.has(seite)) {
        aufnahmen.push(eintrag({
          id: `web-m-${slug}-${thema}`,
          ordner: "07-FINAL-WEBSITE", art: "website", ansicht: `website:${seite}`, route: seite,
          rolle: "gast", thema, glas: "standard", viewport: "mobil", groesse: m390,
        }));
      }
    }
  }
  for (const thema of THEMEN) {
    aufnahmen.push(eintrag({
      id: `web-d-preise-tarifvorschau-${thema}`,
      ordner: "07-FINAL-WEBSITE", art: "website", ansicht: "website:preise.html?tarifvorschau",
      route: "preise.html", rolle: "gast", thema, glas: "standard", viewport: "desktop", groesse: d1440,
      quelleHinweis: "tarifvorschau",
    }));
  }

  // 08-FINAL-BETREIBER: 10 Kernansichten Desktop + Mandanten Mobil
  for (const view of BETREIBER_ANSICHTEN) {
    for (const thema of THEMEN) {
      aufnahmen.push(eintrag({
        id: `betr-d-${view}-${thema}`,
        ordner: "08-FINAL-BETREIBER", art: "betreiber", ansicht: `betreiber:${view}`,
        rolle: "betreiber", thema, glas: "standard", viewport: "desktop", groesse: d1440,
      }));
    }
  }
  for (const thema of THEMEN) {
    aufnahmen.push(eintrag({
      id: `betr-m-mandanten-${thema}`,
      ordner: "08-FINAL-BETREIBER", art: "betreiber", ansicht: "betreiber:mandanten",
      rolle: "betreiber", thema, glas: "standard", viewport: "mobil", groesse: m390,
    }));
  }

  // 09-FINAL-BRANCHENMODULE: Alle 12 Branchenmodule Desktop + Stichprobe Mobil
  for (const mod of BRANCHENMODULE_12) {
    for (const thema of THEMEN) {
      aufnahmen.push(eintrag({
        id: `mod-d-${mod.id}-${thema}`,
        ordner: "09-FINAL-BRANCHENMODULE", art: "modul", ansicht: `modul:${mod.id}`,
        modulId: mod.id, thema, glas: "standard", viewport: "desktop", groesse: d1440,
      }));
    }
  }
  for (const modId of ["posten", "pflegequal"]) {
    for (const thema of THEMEN) {
      aufnahmen.push(eintrag({
        id: `mod-m-${modId}-${thema}`,
        ordner: "09-FINAL-BRANCHENMODULE", art: "modul", ansicht: `modul:${modId}`,
        modulId: modId, thema, glas: "standard", viewport: "mobil", groesse: m390,
      }));
    }
  }

  // 10-DETAILVERGLEICHE: Detail-Crops + R1-A/B/C/D-Isolationsbilder
  for (const crop of DETAIL_CROPS) {
    for (const thema of THEMEN) {
      aufnahmen.push(eintrag({
        id: `crop-${crop.id}-${thema}`,
        ordner: "10-DETAILVERGLEICHE", art: "crop", ansicht: crop.id,
        cropSelektor: crop.selektor, thema, glas: "standard", viewport: "desktop", groesse: d1440,
        quelleHinweis: crop.titel,
      }));
    }
  }

  // Filterung bei --only=<ordner>
  const filterSet = Array.isArray(nurOrdner) && nurOrdner.length > 0 ? new Set(nurOrdner) : null;
  const gefilterteAufnahmen = filterSet ? aufnahmen.filter((a) => filterSet.has(a.ordner)) : aufnahmen;
  const gefilterteIsolation = filterSet ? R1_ISOLATION_SLOTS.filter((s) => filterSet.has(s.ordner)) : [...R1_ISOLATION_SLOTS];
  const gefilterteNachweise = filterSet ? NACHWEIS_SLOTS.filter((n) => filterSet.has(n.ordner)) : [...NACHWEIS_SLOTS];

  // Prüfe eindeutige IDs & Dateipfade (bei textSkala > 1 unterscheiden sich relPfad und effektiveId)
  const normalisierte = gefilterteAufnahmen.map((a) => (
    a.textSkala > 1 ? { ...a, id: `${a.id}-t${Math.round(a.textSkala * 100)}` } : a
  ));

  return {
    ordnerListe: filterSet ? PFLICHT_ORDNER_15.filter((o) => filterSet.has(o)) : [...PFLICHT_ORDNER_15],
    aufnahmen: normalisierte,
    isolationSlots: gefilterteIsolation,
    nachweisSlots: gefilterteNachweise,
  };
}

/** Zählt Einträge (Aufnahmen + Isolation + Nachweise) je Pflichtordner. */
export function zaehleJeOrdner(plan) {
  const map = Object.fromEntries(PFLICHT_ORDNER_15.map((o) => [o, { aufnahmen: 0, isolation: 0, nachweise: 0, gesamt: 0 }]));
  for (const a of plan.aufnahmen) {
    if (!map[a.ordner]) map[a.ordner] = { aufnahmen: 0, isolation: 0, nachweise: 0, gesamt: 0 };
    map[a.ordner].aufnahmen++;
    map[a.ordner].gesamt++;
  }
  for (const s of plan.isolationSlots) {
    map[s.ordner].isolation++;
    map[s.ordner].gesamt++;
  }
  for (const n of plan.nachweisSlots) {
    map[n.ordner].nachweise++;
    map[n.ordner].gesamt++;
  }
  return map;
}

/** Validiert die Vollständigkeit, Eindeutigkeit & Sicherheit des Aufnahmeplans (fail-closed). */
export function validiereAufnahmeplan(plan) {
  const fehler = [];
  if (!plan || !Array.isArray(plan.aufnahmen)) {
    return { ok: false, fehler: ["Aufnahmeplan fehlt oder ungültig"] };
  }

  // 1. Eindeutige IDs & relative Pfade
  const idSet = new Set();
  const pfadSet = new Set();
  for (const a of plan.aufnahmen) {
    if (idSet.has(a.id)) fehler.push(`Doppelte Aufnahme-ID: ${a.id}`);
    idSet.add(a.id);
    if (pfadSet.has(a.relPfad)) fehler.push(`Doppelter Zieldateipfad: ${a.relPfad}`);
    pfadSet.add(a.relPfad);
    if (!PFLICHT_ORDNER_15.includes(a.ordner)) fehler.push(`Unbekannter Zielordner: ${a.ordner}`);
    try {
      pruefeSicherheit(`${a.id} ${a.relPfad} ${a.ansicht} ${a.quelleHinweis || ""}`, a.id);
    } catch (err) {
      fehler.push(String(err.message || err));
    }
  }

  // 2. Alle 15 Pflichtordner abgedeckt (mind. 1 Eintrag je Ordner)
  const jeOrdner = zaehleJeOrdner(plan);
  for (const o of PFLICHT_ORDNER_15) {
    if (jeOrdner[o].gesamt === 0) fehler.push(`Pflichtordner ohne geplanten Eintrag: ${o}`);
  }

  // 3. Alle 7 Desktop-Auflösungen
  const desktopGroessen = new Set(plan.aufnahmen.filter((a) => a.ordner === "04-FINAL-DESKTOP").map((a) => a.groesse));
  for (const gr of DESKTOP_AUFLOESUNGEN) {
    if (!desktopGroessen.has(gr.kurz)) fehler.push(`Desktop-Auflösung fehlt: ${gr.kurz}`);
  }

  // 4. Alle 8 Mobil-Pflichtgrößen
  const mobilGroessen = new Set(plan.aufnahmen.filter((a) => a.ordner === "06-FINAL-MOBIL").map((a) => a.groesse));
  for (const gr of MOBIL_AUFLOESUNGEN) {
    if (!mobilGroessen.has(gr.kurz)) fehler.push(`Mobil-Pflichtgröße fehlt: ${gr.kurz}`);
  }

  // 5. Alle 3 Glasintensitäten + beide Themen
  const glas = new Set(plan.aufnahmen.filter((a) => a.ordner === "04-FINAL-DESKTOP").map((a) => a.glas));
  for (const g of GLAS_INTENSITAETEN) {
    if (!glas.has(g)) fehler.push(`Glasintensität fehlt: ${g}`);
  }
  const themen = new Set(plan.aufnahmen.map((a) => a.thema));
  for (const t of THEMEN) {
    if (!themen.has(t)) fehler.push(`Thema fehlt: ${t}`);
  }

  // 6. Alle 12 Branchenmodule
  const module = new Set(plan.aufnahmen.filter((a) => a.ordner === "09-FINAL-BRANCHENMODULE").map((a) => a.modulId));
  for (const m of BRANCHENMODULE_12) {
    if (!module.has(m.id)) fehler.push(`Branchenmodul fehlt: ${m.id}`);
  }

  // 7. Alle 17 Website-Seiten
  const webSeiten = new Set(plan.aufnahmen.filter((a) => a.ordner === "07-FINAL-WEBSITE").map((a) => a.route));
  for (const s of WEBSITE_SEITEN_17) {
    if (!webSeiten.has(s)) fehler.push(`Website-Seite fehlt: ${s}`);
  }

  // 8. Login & Monatsplan-Gate-Flags prüfen
  const loginShots = plan.aufnahmen.filter((a) => a.ansicht === "login");
  if (!loginShots.length || loginShots.some((a) => a.typ !== "login")) {
    fehler.push("Login-Aufnahmen müssen typ='login' erzwingen");
  }
  const mpShots = plan.aufnahmen.filter((a) => a.ansicht === "monatsplan");
  if (!mpShots.length || mpShots.some((a) => a.typ !== "monatsplan" || a.tagesKoepfe !== 31)) {
    fehler.push("Monatsplan-Aufnahmen müssen typ='monatsplan' und tagesKoepfe=31 erzwingen");
  }

  return {
    ok: fehler.length === 0,
    fehler,
    summen: {
      pflichtOrdner: PFLICHT_ORDNER_15.length,
      aufnahmen: plan.aufnahmen.length,
      isolation: plan.isolationSlots.length,
      nachweise: plan.nachweisSlots.length,
      gesamt: plan.aufnahmen.length + plan.isolationSlots.length + plan.nachweisSlots.length,
      jeOrdner,
    },
  };
}
