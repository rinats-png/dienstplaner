#!/usr/bin/env node
/**
 * Erzeugt die maschinenlesbare, ehrliche QA-Funktionsmatrix
 * `CENTRIC-QA-FUNKTIONEN-2026-12-20.json` aus dem aktuellen Bestandsinventar,
 * dem Statusbericht und dem gemessenen Produktionsstand.
 *
 * Strikt getrennt:
 *   1. `basis_inventar` (139 historische Inventareinträge aus INVENTAR-139-AKTUELL.json)
 *   2. `neue_funktionen_p1_bis_p4` (neue P1–P4-/Crystal-/W60–W68-Pakete, konsolidierter Stand 2d8f6051d)
 *
 * Zusätzlich ausgewiesen:
 *   - `neue_routen_w62_w68` (36 neue HTTP-Routen aus W62–W68 inkl. Methoden)
 *   - `neue_ui_bereiche_w62_w68` (5 neue UI-Bereiche + QA-Testausgang)
 *   - `performance_messwerte_w66_w67` (pflegequal, bereitschaft, geteilterdienst, Enterprise 499-MA)
 *   - `externe_blocker` (Drive-Tarifdokument, DNS qa.centric-dienstplanung.de, B-03)
 *
 * Keine Geheimnisse, keine lokalen Pfade, keine erfundenen Zahlen. Fail-closed bei Geheimnismustern.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const MATRIX_DATEI = "CENTRIC-QA-FUNKTIONEN-2026-12-20.json";
export const KONSOLIDIERTE_REVISION = "2d8f6051d";

/** Standard-Pfad nur aus Umgebungsvariablen (keine harten Heimat-/Ablagepfade im öffentlichen Repo). */
export function standardPfade() {
  return {
    quelle: process.env.CENTRIC_QA_QUELLE ? resolve(process.env.CENTRIC_QA_QUELLE) : null,
    ziel: process.env.CENTRIC_QA_ZIEL ? resolve(process.env.CENTRIC_QA_ZIEL) : null,
  };
}

export const ERLAUBTE_STATUS = Object.freeze([
  "implementiert",
  "integriert",
  "produktiv",
  "deaktiviert",
  "blockiert_extern",
]);

const GEHEIMNIS_MUSTER = [
  ["bearer-token", /\bBearer\s+[A-Za-z0-9._-]{16,}/i],
  ["openai-key", /\bsk-[A-Za-z0-9_-]{16,}/],
  ["github-token", /\bgh[pousr]_[A-Za-z0-9]{20,}/],
  ["private-key", /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/],
  ["hardcoded-secret", /\b(?:password|passwort|api[_-]?key|access[_-]?token|secret)\s*[:=]\s*["']?[^\s"'<>{},;]{8,}/i],
  ["jwt", /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ["totp-seed", /\b(?:totp[_-]?seed|otpauth:\/\/totp\/)\s*[:=]?\s*["']?[A-Z2-7]{16,}/i],
  ["lokaler-pfad", /(?:^|[\s"'`(])\/(?:home|Users)\/[A-Za-z0-9._-]+\//],
];

/** Prüft einen Text auf bekannte Geheimnismuster; wirft bei Treffer (fail-closed). */
export function pruefeKeineGeheimnisse(text, wo = "Dokument") {
  const s = String(text ?? "");
  for (const [art, re] of GEHEIMNIS_MUSTER) {
    if (re.test(s)) {
      throw new Error(`Geheimnismuster (${art}) in ${wo} erkannt — Ausgabe abgebrochen.`);
    }
  }
  return true;
}

/** Mappt eine Inventarklasse (A–H) ehrlich auf einen kanonischen QA-Status. */
export function klasseZuStatus(klasse) {
  switch (klasse) {
    case "A": return "produktiv";
    case "B": return "deaktiviert";
    case "C": return "produktiv";
    case "D": return "integriert";
    case "E": return "blockiert_extern";
    case "F": return "implementiert";
    case "G": return "blockiert_extern";
    case "H": return "deaktiviert";
    default: throw new Error(`Unbekannte Inventarklasse: ${String(klasse)}`);
  }
}

/** Extrahiert alle Einträge der 139er-Basis ohne Umdeutung oder Zusammenführung. */
function extrahiereBasis(inventar) {
  if (!inventar || typeof inventar !== "object" || !inventar.einteilung) {
    throw new Error("INVENTAR-139-AKTUELL.json: Feld 'einteilung' fehlt.");
  }
  const eintraege = [];
  for (const klasse of ["A", "B", "C", "D", "E", "F", "G", "H"]) {
    const liste = Array.isArray(inventar.einteilung[klasse]) ? inventar.einteilung[klasse] : [];
    for (const item of liste) {
      eintraege.push({
        id: String(item.id ?? ""),
        name: String(item.name ?? ""),
        kategorie: String(item.kategorie ?? "unbekannt"),
        quelle_inventar: "INVENTAR-139-AKTUELL.json",
        klasse_1217: item.klasse_1217 ?? null,
        klasse_aktuell: klasse,
        status: klasseZuStatus(klasse),
        teilweise_nutzbar: klasse === "C",
        verworfen: klasse === "H",
        deploy: item.deploy ?? null,
        begruendung: String(item.grund ?? ""),
      });
    }
  }
  return eintraege;
}

/** Alle 36 neuen HTTP-Routen aus W62–W68 (konsolidierter Stand 2d8f6051d, abgeglichen gegen RECHTEMATRIX.md). */
export const NEUE_ROUTEN_W62_W68 = Object.freeze([
  // W62-RABATTE-AKTIONEN (5)
  { pfad: "/api/rabatte", methoden: ["GET", "POST", "PATCH"], paket_id: "w62-rabatte-aktionen", bereich: "Rabatte & Aktionen", schutz: "GET: Betreiber/eigener Mandant; POST/PATCH: Betreiber" },
  { pfad: "/api/rabatte/beenden", methoden: ["POST"], paket_id: "w62-rabatte-aktionen", bereich: "Rabatte & Aktionen", schutz: "Betreiber" },
  { pfad: "/api/rabatte/ki-verbrauch", methoden: ["POST"], paket_id: "w62-rabatte-aktionen", bereich: "Rabatte & Aktionen", schutz: "Betreiber" },
  { pfad: "/api/rabatte/ablauf-pruefen", methoden: ["POST"], paket_id: "w62-rabatte-aktionen", bereich: "Rabatte & Aktionen", schutz: "Betreiber" },
  { pfad: "/api/rabatte/vorschau", methoden: ["POST"], paket_id: "w62-rabatte-aktionen", bereich: "Rabatte & Aktionen", schutz: "Betreiber" },
  // W62-EINRICHTUNGSZUGRIFF (13)
  { pfad: "/api/einrichtungszugriff/anfragen", methoden: ["POST"], paket_id: "w62-einrichtungszugriff", bereich: "Einrichtungszugriff", schutz: "Betreiber (herkunftErlaubt)" },
  { pfad: "/api/einrichtungszugriff/liste", methoden: ["GET"], paket_id: "w62-einrichtungszugriff", bereich: "Einrichtungszugriff", schutz: "Betreiber oder Kunde (org.edit, eigener Mandant)" },
  { pfad: "/api/einrichtungszugriff/detail", methoden: ["GET"], paket_id: "w62-einrichtungszugriff", bereich: "Einrichtungszugriff", schutz: "Betreiber oder Kunde (org.edit, eigener Mandant)" },
  { pfad: "/api/einrichtungszugriff/entscheiden", methoden: ["POST"], paket_id: "w62-einrichtungszugriff", bereich: "Einrichtungszugriff", schutz: "Kunde (org.edit, eigener Mandant)" },
  { pfad: "/api/einrichtungszugriff/personal", methoden: ["POST"], paket_id: "w62-einrichtungszugriff", bereich: "Einrichtungszugriff", schutz: "Betreiber mit aktiver Genehmigung (4h-Limit)" },
  { pfad: "/api/einrichtungszugriff/schichtplan", methoden: ["POST"], paket_id: "w62-einrichtungszugriff", bereich: "Einrichtungszugriff", schutz: "Betreiber mit aktiver Genehmigung (4h-Limit)" },
  { pfad: "/api/einrichtungszugriff/rollen", methoden: ["POST"], paket_id: "w62-einrichtungszugriff", bereich: "Einrichtungszugriff", schutz: "Betreiber mit aktiver Genehmigung (4h-Limit)" },
  { pfad: "/api/einrichtungszugriff/uebergeben", methoden: ["POST"], paket_id: "w62-einrichtungszugriff", bereich: "Einrichtungszugriff", schutz: "Betreiber" },
  { pfad: "/api/einrichtungszugriff/bearbeiten", methoden: ["POST"], paket_id: "w62-einrichtungszugriff", bereich: "Einrichtungszugriff", schutz: "Kunde (org.edit, eigener Mandant)" },
  { pfad: "/api/einrichtungszugriff/preise", methoden: ["GET"], paket_id: "w62-einrichtungszugriff", bereich: "Einrichtungszugriff", schutz: "Betreiber oder Kunde (org.edit, eigener Mandant)" },
  { pfad: "/api/einrichtungszugriff/uebernehmen", methoden: ["POST"], paket_id: "w62-einrichtungszugriff", bereich: "Einrichtungszugriff", schutz: "Kunde (org.edit, eigener Mandant)" },
  { pfad: "/api/einrichtungszugriff/widerrufen", methoden: ["POST"], paket_id: "w62-einrichtungszugriff", bereich: "Einrichtungszugriff", schutz: "Kunde (org.edit) oder Betreiber" },
  { pfad: "/api/einrichtungszugriff/audit", methoden: ["GET"], paket_id: "w62-einrichtungszugriff", bereich: "Einrichtungszugriff", schutz: "Betreiber oder Kunde (org.edit, eigener Mandant)" },
  // W63-ZAHLUNG-RECHNUNG (3)
  { pfad: "/api/zahlungsstatus", methoden: ["GET", "POST"], paket_id: "w63-zahlung-rechnung", bereich: "Zahlungsstatus & Testrechnung", schutz: "GET: Betreiber/eigener Mandant; POST: Betreiber" },
  { pfad: "/api/zahlungsstatus/ruecklastschrift", methoden: ["POST"], paket_id: "w63-zahlung-rechnung", bereich: "Zahlungsstatus & Testrechnung", schutz: "Betreiber" },
  { pfad: "/api/zahlungsstatus/rechnung-html", methoden: ["GET"], paket_id: "w63-zahlung-rechnung", bereich: "Zahlungsstatus & Testrechnung", schutz: "Betreiber oder eigener Mandant (XSS-sicher)" },
  // W64-TARIFWECHSEL-SERVER (5 neue; /api/tarifwechsel bleibt erhalten)
  { pfad: "/api/tarifwechsel/status", methoden: ["GET"], paket_id: "w63-w64-tarifwechsel", bereich: "Tarifwechsel", schutz: "Betreiber oder Kunde (org.edit, eigener Mandant)" },
  { pfad: "/api/tarifwechsel/vorschau", methoden: ["POST"], paket_id: "w63-w64-tarifwechsel", bereich: "Tarifwechsel", schutz: "Betreiber oder Kunde (org.edit, eigener Mandant)" },
  { pfad: "/api/tarifwechsel/vormerken", methoden: ["POST"], paket_id: "w63-w64-tarifwechsel", bereich: "Tarifwechsel", schutz: "Betreiber oder Kunde (org.edit, eigener Mandant)" },
  { pfad: "/api/tarifwechsel/zuruecknehmen", methoden: ["POST"], paket_id: "w63-w64-tarifwechsel", bereich: "Tarifwechsel", schutz: "Betreiber oder Kunde (org.edit, eigener Mandant)" },
  { pfad: "/api/tarifwechsel/stichtag-pruefen", methoden: ["POST"], paket_id: "w63-w64-tarifwechsel", bereich: "Tarifwechsel", schutz: "Betreiber" },
  // W62-GROSSKUNDEN-ANGEBOT (7)
  { pfad: "/api/grosskunden", methoden: ["GET"], paket_id: "w62-grosskunden-angebot", bereich: "Großkunden", schutz: "Betreiber" },
  { pfad: "/api/grosskunden/status", methoden: ["POST"], paket_id: "w62-grosskunden-angebot", bereich: "Großkunden", schutz: "Betreiber" },
  { pfad: "/api/grosskunden/preisliste", methoden: ["GET", "POST", "PUT", "DELETE"], paket_id: "w62-grosskunden-angebot", bereich: "Großkunden", schutz: "Betreiber" },
  { pfad: "/api/grosskunden/rechner", methoden: ["POST"], paket_id: "w62-grosskunden-angebot", bereich: "Großkunden", schutz: "Betreiber" },
  { pfad: "/api/grosskunden/angebote", methoden: ["GET", "POST", "PUT"], paket_id: "w62-grosskunden-angebot", bereich: "Großkunden", schutz: "Betreiber" },
  { pfad: "/api/grosskunden/angebote/druck", methoden: ["GET"], paket_id: "w62-grosskunden-angebot", bereich: "Großkunden", schutz: "Betreiber" },
  { pfad: "/api/grosskunden/wiedervorlagen", methoden: ["GET", "POST", "PUT", "DELETE"], paket_id: "w62-grosskunden-angebot", bereich: "Großkunden", schutz: "Betreiber" },
  // W67-QA-TESTAUSGANG (3, hart fail-closed 404 ohne CENTRIC_QA_MODUS=1)
  { pfad: "/api/qa/testausgang", methoden: ["GET"], paket_id: "w67-w68-qa-testausgang", bereich: "QA-Testausgang", schutz: "hart 404 ohne CENTRIC_QA_MODUS=1; sonst Betreiber/org.edit" },
  { pfad: "/api/qa/testausgang/test-eintrag", methoden: ["POST"], paket_id: "w67-w68-qa-testausgang", bereich: "QA-Testausgang", schutz: "hart 404 ohne CENTRIC_QA_MODUS=1; sonst Betreiber/org.edit" },
  { pfad: "/api/qa/testausgang/leeren", methoden: ["POST"], paket_id: "w67-w68-qa-testausgang", bereich: "QA-Testausgang", schutz: "hart 404 ohne CENTRIC_QA_MODUS=1; sonst Betreiber/org.edit" },
]);

/** Die 5 neuen UI-Bereiche + QA-Testausgang aus W62–W68 (konsolidierter Stand 2d8f6051d). */
export const NEUE_UI_BEREICHE_W62_W68 = Object.freeze([
  { id: "ui-grosskunden", name: "Großkunden", rolle: "Betreiber", ansicht: "grosskunden", dateien: ["src/ansichten/betreibergrosskunden.jsx"], routen_anzahl: 7, status: "integriert" },
  { id: "ui-rabatte", name: "Rabatte & Aktionen", rolle: "Betreiber + Kunde (Lesesicht)", ansicht: "rabatte", dateien: ["src/ansichten/betreiberrabatte.jsx", "src/komponenten/kundenkonditionen-karte.jsx"], routen_anzahl: 5, status: "integriert" },
  { id: "ui-einrichtungszugriff", name: "Einrichtungszugriff", rolle: "Betreiber + Kunde (org.edit)", ansicht: "einrichtungszugriff / einrichtung", dateien: ["src/ansichten/einrichtungszugriff.jsx"], routen_anzahl: 13, status: "integriert" },
  { id: "ui-tarifwechsel", name: "Tarifwechsel (Preisversion 2026-12-19 opt-in)", rolle: "Betreiber + Kunde (org.edit)", ansicht: "komponente", dateien: ["src/komponenten/tarifwechsel-karte.jsx"], routen_anzahl: 5, status: "integriert" },
  { id: "ui-zahlungsstatus", name: "Zahlungsstatus & Testrechnung", rolle: "Betreiber + Kunde", ansicht: "komponente", dateien: ["src/komponenten/zahlungsstatus-karte.jsx", "src/lib/testrechnung-html.js"], routen_anzahl: 3, status: "integriert" },
  { id: "ui-qa-testausgang", name: "QA-Testausgang (opt-in)", rolle: "Nur bei CENTRIC_QA_MODUS=1 (sonst 404/null)", ansicht: "komponente", dateien: ["src/komponenten/qa-testausgang-karte.jsx"], routen_anzahl: 3, status: "integriert" },
]);

/** Reproduzierbar gemessener dreifacher Performance-Sprung (Stand 2d8f6051d / fa7e597ae, 500 MA × 31 Tage bzw. 499-MA Browser-Start). */
export const PERFORMANCE_MESSWERTE_W66_W67 = Object.freeze({
  baseline_revision: "fa46c8173",
  ziel_revision: "fa7e597ae",
  messwerkzeug: "werkzeug/perf-referenz/pflegequal-bench.mjs",
  module: [
    {
      modul: "modul-pflegequal.mjs",
      last: "500 MA × 31 Tage",
      baseline_ms: 31944.415,
      baseline_hinweis: "Lineare Hochrechnung × 31 (> 25000 ms Budget)",
      zwischenstand_w66_ms: 457.397,
      zwischenstand_w66_faktor: 69.84,
      nachher_ms: 317.511,
      faktor: 100.61,
      rss_mb: 116.75,
      paritaet: "exakt (bd21c4022aa3)",
      commit: "fa7e597ae",
    },
    {
      modul: "modul-bereitschaftsdienst.mjs",
      last: "500 MA × 31 Tage",
      baseline_ms: 1207.215,
      nachher_ms: 31.81,
      faktor: 37.95,
      rss_mb: 88.09,
      paritaet: "exakt (29c1bc75f109)",
      commit: "9c22a967c",
    },
    {
      modul: "modul-geteilterdienst.mjs",
      last: "500 MA × 31 Tage",
      baseline_ms: 27.126,
      nachher_ms: 26.944,
      faktor: 1.01,
      hinweis: "1.52× bei 250 MA × 31 Tage",
      rss_mb: 94.75,
      paritaet: "exakt (d8fc77923456)",
      commit: "9709504bf",
    },
  ],
  enterprise_499ma_browser_start: {
    messwerkzeug: "werkzeug/qa-abnahme/verify-realboot.mjs",
    warm_vorher_ms: 15967,
    warm_nachher_ms: 5592,
    warm_faktor: 2.86,
    cold_vorher_ms: 37395,
    cold_nachher_ms: 15434,
    commit: "fa7e597ae",
  },
});

/** Explizit markierte externe Blocker (kein Wert erfunden, keine Freigabe vorab gesetzt). */
export const EXTERNE_BLOCKER = Object.freeze([
  {
    id: "drive-tarifdokument",
    titel: "Drive-Tarifdokument CENTRIC-Betreiberauftrag-2026-12-19.md",
    status: "blockiert_extern",
    detail: "HTTP/2 302 → ServiceLogin (kein rclone/MCP/Plugin verfügbar). Bestätigt: Basis 79 € / Enterprise 379 €; offen: Business/Pro-Preis & Grenzen (159 € nur Bestandswert), Zusatz-Planer/-Standort, Jahresvorauszahlungs-Rabatt (%).",
  },
  {
    id: "dns-qa-subdomain",
    titel: "DNS qa.centric-dienstplanung.de",
    status: "blockiert_extern",
    detail: "A-Record qa.centric-dienstplanung.de → 31.70.142.71 fehlt noch (staging.centric-dienstplanung.de löst bereits auf 31.70.142.71 auf); erlaubte Quell-IPs für QA_ERLAUBT stehen noch aus.",
  },
  {
    id: "b03-rechtsfreigabe",
    titel: "Rechts-/Betreiberfreigabe B-03 & Rechtstexte",
    status: "blockiert_extern",
    detail: "FREIGEGEBENER_STAND=null, FREIGEGEBENE_UNTERLAGEN=null, SELBSTBUCHUNG_FREIGEGEBEN=false; rechtliches/*.md Drifts (agb.md, Business vs. pro, R3 vs. R3.2, T-24) und Barrierefreiheit-Textdelta/B7.1–B7.5 offen.",
  },
  {
    id: "p0-e1-und-aufbewahrung",
    titel: "P0-E1 (.env), erstleitung-streng & 10 offene Aufbewahrungsregeln (+ A32)",
    status: "blockiert_extern",
    detail: "Doppelzeile CENTRIC_SCHICHTMODELL_WIRKUNG (Zielwert aus/an; =false schaltet default-ON nicht ab), Offline-Scan erstleitung-streng sowie 10 offene Aufbewahrungsregeln inkl. A32 und externer Hashketten-Anker.",
  },
]);

/**
 * Ehrliche Liste der nach dem 139er-Ausgangsstand hinzugekommenen P1–P4-,
 * Crystal-1.5- und W60–W68-Pakete (konsolidierter Stand 2d8f6051d, strikt getrennt von der Altbasis!).
 */
function baueNeuePakete(status, produktion) {
  const prodRev = produktion?.app?.revision ?? null;
  const prodDeploy = produktion?.app?.deploy_nr ?? null;
  const c15 = status?.crystal_1_5 ?? {};
  const pakete = [
    {
      id: "crystal-1-5-app-deploy-28",
      bereich: "P1-Design",
      name: "Crystal 1.5 App (Crystal Light & Midnight Amber)",
      status: prodRev && String(prodRev).startsWith("354a2f67") ? "produktiv" : "integriert",
      nachweis: prodDeploy ? `App-Deploy #${prodDeploy} (${String(prodRev ?? "").slice(0, 8)})` : "Status unbekannt",
      offen: "W61-Polish in Sammel-PR #753 konsolidiert (Stand 2d8f6051d)",
    },
    {
      id: "w60-b-ci-zeitlimits",
      bereich: "P2-CI",
      name: "CI-Zeitlimits (pruefen-b 75m / browser-abnahme 100m)",
      status: "integriert",
      nachweis: "In 2d8f6051d / PR #753 integriert (b13583e5f)",
      offen: "PR-#753-CI-Abschluss & Merge in liefer/folge stehen aus",
    },
    {
      id: "w61-c15-polish",
      bereich: "P1-Design",
      name: "Crystal 1.5 Polish (6 W60-A-Befunde behoben)",
      status: "integriert",
      nachweis: c15.w60_w61_nachzug ? "In 2d8f6051d / Sammel-PR #753 konsolidiert (b71a1250e; PR #752 ersetzt/geschlossen)" : "In PR #753 konsolidiert (b71a1250e)",
      offen: "PR-#753-CI-Abschluss und App-Deploy #29 stehen aus",
    },
    {
      id: "w62-crystal-website",
      bereich: "P2-Website",
      name: "Crystal-1.5-Website ohne see-*.webp (reiner CSS-Verlauf) + Tarifvorschau-Umschalter",
      status: "integriert",
      nachweis: "In 2d8f6051d / PR #753 integriert (4cf77b563): 226/226 Website-Vitest, 38/38 e2e:website, 0 Rasterbilder",
      offen: "Business/Pro-Preis & Jahresvorauszahlungs-% offen bis Drive-Dokument vorliegt; Online-Buchung deaktiviert",
    },
    {
      id: "w63-login-bg-polish",
      bereich: "P1-Design",
      name: "Crystal-1.5-Hintergrund (.c15-hintergrund) ohne Viewport-Kante auf langen Seiten",
      status: "integriert",
      nachweis: "In 2d8f6051d / PR #753 integriert (a1355cc8e: scroll + min-height 100vh + cover, 0 neue Farbwerte)",
      offen: "Noch nicht produktiv deployed (wartet auf PR #753 / Deploy #29)",
    },
    {
      id: "w63-qa-doks-generator",
      bereich: "P3-QA",
      name: "Automatisierter QA-Übergabepaket-Generator (werkzeug/qa-doks/)",
      status: "integriert",
      nachweis: "In 2d8f6051d integriert (a1355cc8e / 4028ef806), aktualisiert in ag/w69-qa-doks-refresh",
      offen: "Finale QA-URL und Testrevision werden beim Lauf der QA-Instanz eingesetzt",
    },
    {
      id: "w62-tarif-engine",
      bereich: "P2-Abrechnung",
      name: "Opt-in Preisversion 2026-12-19, 2 Inklusivpakete & Tarifwechsel-Motor",
      status: "integriert",
      nachweis: "In 2d8f6051d / PR #753 integriert (ad6e24d3d); aktive Quelle bleibt 2026-12-11",
      offen: "Drive-Tarifdokument für fehlende Business/Pro- & Jahresrabatt-Werte offen",
    },
    {
      id: "w62-grosskunden-angebot",
      bereich: "P2-Betreiber",
      name: "Großkundenverwaltung, Preisliste, Angebotsrechner & Wiedervorlagen (7 Routen + UI)",
      status: "integriert",
      nachweis: "In 2d8f6051d / PR #753 integriert (e55b70dab, ec4f613c1, 12c995811); UI betreibergrosskunden.jsx",
      offen: "11-Viewport-Lauf in WP-21-GERAETEMATRIX offen; noch nicht produktiv deployed",
    },
    {
      id: "w62-rabatte-aktionen",
      bereich: "P2-Abrechnung",
      name: "Individuelle Rabattverwaltung, Aktionen, KI-Guthaben & Ablaufprüfung (5 Routen + UI)",
      status: "integriert",
      nachweis: "In 2d8f6051d / PR #753 integriert (fd588dfa1); UI betreiberrabatte.jsx + kundenkonditionen-karte.jsx",
      offen: "11-Viewport-Lauf in WP-21-GERAETEMATRIX offen; kein externer E-Mail-Versand",
    },
    {
      id: "w62-einrichtungszugriff",
      bereich: "P2-Betreiber",
      name: "Kundengenehmigter Einrichtungszugriff (16 Schritte, 4h-Limit, Atomik & Audit, 13 Routen + UI)",
      status: "integriert",
      nachweis: "In 2d8f6051d / PR #753 integriert (c9bcf8d05, 21944a9d1); UI einrichtungszugriff.jsx",
      offen: "11-Viewport-Lauf in WP-21-GERAETEMATRIX offen; noch nicht produktiv deployed",
    },
    {
      id: "w63-zahlung-rechnung",
      bereich: "P2-Abrechnung",
      name: "Zahlungsstatus, Rücklastschrift-Erfassung & XSS-sicherer Testrechnungs-Download (3 Routen + UI)",
      status: "integriert",
      nachweis: "In 2d8f6051d / PR #753 integriert (98b6c1b73, 901af1d11, f19e72435); UI zahlungsstatus-karte.jsx",
      offen: "Noch nicht produktiv deployed (wartet auf PR #753)",
    },
    {
      id: "w63-w64-tarifwechsel",
      bereich: "P2-Abrechnung",
      name: "Persistente Tarifwechsel-HTTP-Endpunkte & TarifwechselKarte (5 neue Routen + UI)",
      status: "integriert",
      nachweis: "In 2d8f6051d / PR #753 integriert (17284a109, 8463a117a, c1fb3b5c2, d31758800); UI tarifwechsel-karte.jsx",
      offen: "Noch nicht produktiv deployed; /api/tarifwechsel bleibt erhalten",
    },
    {
      id: "w67-w68-qa-testausgang",
      bereich: "P3-QA",
      name: "Streng opt-in QA-Testausgang & QaTestausgangKarte (3 Routen, Ringpuffer 200)",
      status: "integriert",
      nachweis: "In 2d8f6051d / PR #753 integriert (d541f3fb1, 3c83631c7, 432c7773d, 28b332b74); hart 404 ohne CENTRIC_QA_MODUS=1",
      offen: "Niemals in Produktion aktiv; nur für isolierte QA-Instanzen",
    },
    {
      id: "w62-w63-qa-umgebung",
      bereich: "P3-QA",
      name: "Isolierte QA-Abnahmeumgebung, Seeder, Realboot-Check & Screenshot-Sammler",
      status: "integriert",
      nachweis: "In 2d8f6051d / PR #753 integriert (21906f849, fa46c8173)",
      offen: "DNS qa.centric-dienstplanung.de & QA_ERLAUBT stehen noch aus",
    },
    {
      id: "w66-w67-performance",
      bereich: "P2-Performance",
      name: "Dreifacher Performance-Sprung (pflegequal 100.61× / bereitschaft 37.95× / Enterprise 499-MA warm 5.592 ms)",
      status: "integriert",
      nachweis: "In 2d8f6051d integriert (9709504bf, 9c22a967c, fa7e597ae); SHA-256-Parität exakt",
      offen: "Noch nicht produktiv deployed (wartet auf PR #753 / Nachzug)",
    },
    {
      id: "w64-w66-rust-pilot-konzept",
      bereich: "P5-Planung",
      name: "P5-Pilotkonzept Rust + PostgreSQL & deterministische Pilot-Fixtures (100–5000 MA)",
      status: "implementiert",
      nachweis: "In 2d8f6051d enthalten (cb88b762a, 89b7db550); docs/betrieb/RUST-POSTGRES-PILOT-PLAN.md",
      offen: "Nur Konzept/Fixtures — kein produktiver Umbau ohne separate Freigabe",
    },
    {
      id: "w67-website-barrierefreiheit",
      bereich: "P2-Website",
      name: "Entwurf Barrierefreiheitserklärung Crystal 1.5 & B7.1–B7.5-Entscheidungsvorlage",
      status: "implementiert",
      nachweis: "In 2d8f6051d enthalten (ddaeca86c); docs/betrieb/BARRIEREFREIHEIT-CRYSTAL15-ENTWURF.md",
      offen: "Freigabe durch Betreiber + [FREIGABEDATUM] + B7.1–B7.5 offen (website/build.py unangetastet)",
    },
    {
      id: "w68-ci-fix",
      bereich: "P2-CI",
      name: "W68-CI-Fix: PR-#753-CI-Befunde, BE-E7b-Tore & zentraler Speicher-Helfer",
      status: "integriert",
      nachweis: "In 2d8f6051d (22 Dateien, src/speicher.js)",
      offen: "Abschlusslauf PR #753 & Merge stehen aus",
    },
    {
      id: "p1-enterprise-inklusivpaket-ui",
      bereich: "P1-Abrechnung",
      name: "Enterprise-Inklusivpaket-UI & 6 Abrechnungsregeln (inkl. inklusivPaketVon)",
      status: "produktiv",
      nachweis: "Live seit App-Deploy #16–#19 (W35/W38/W39)",
      offen: null,
    },
    {
      id: "p1-a32-kalendervalidierung",
      bereich: "P1-Datenschutz",
      name: "A32-Kalendervalidierung (bestaetigungTag, bestaetigungenFaellig fail-closed)",
      status: "produktiv",
      nachweis: "Live seit App-Deploy #19 (W40)",
      offen: null,
    },
    {
      id: "p2-br-rechte-ki-br-pause-klaerung",
      bereich: "P2-Governance",
      name: "BR-Vorgaben-Lesesicht, ki-br-pause, klaerung-zeitablauf, bestand-fenster",
      status: "produktiv",
      nachweis: "Live seit App-Deploy #23/#24",
      offen: "GENEHMIGT_DURCH_ZEITABLAUF bleibt dauerhaft false",
    },
    {
      id: "p2-hilfe-antwortdienst-lokal",
      bereich: "P2-Hilfe",
      name: "Lokaler Hilfe-Antwortdienst (CENTRIC_HILFE_ASSISTENT=suche)",
      status: "produktiv",
      nachweis: "Live seit App-Deploy #24 (37/37 Handbuchwege)",
      offen: "KI-Antwortmodus nicht aktiviert",
    },
    {
      id: "p4-selbststart-online-buchung",
      bereich: "P4-Recht/Markt",
      name: "Öffentlicher Selbststart & kostenpflichtige Online-Selbstbuchung",
      status: "blockiert_extern",
      nachweis: "GET/POST /starten 403, /api/registrierung 404, SELBSTBUCHUNG_FREIGEGEBEN=false",
      offen: "Persönliche Betreiber-Rechtsfreigabe B-03 (0 € interne Prüfung; FREIGEGEBENER_STAND, FREIGEGEBENE_UNTERLAGEN, Drive-Tarifdokument)",
    },
    {
      id: "p4-drive-tarifdokument-preise",
      bereich: "P4-Recht/Markt",
      name: "Neue Preisversion (Basis 79 € / Enterprise 379 € / Business & Jahresrabatt offen)",
      status: "blockiert_extern",
      nachweis: "Drive-Link HTTP/2 302 → ServiceLogin; website/tarife-vorschau.json vorbereitet; aktive Quelle weiter 2026-12-11 (server/lib/preise.mjs)",
      offen: "Drive-Tarifdokument lokal ablegen/freigeben für Business/Pro-Tarif, Zusatz-Planer/-Standort & Jahresvorauszahlungs-Rabatt-%",
    },
    {
      id: "p4-qa-dns-freigabe",
      bereich: "P4-Infrastruktur",
      name: "DNS-Freigabe qa.centric-dienstplanung.de & QA_ERLAUBT",
      status: "blockiert_extern",
      nachweis: "A-Record qa.centric-dienstplanung.de → 31.70.142.71 fehlt (staging.centric-dienstplanung.de löst bereits auf 31.70.142.71 auf)",
      offen: "A-Record qa. setzen (oder staging. nutzen) + erlaubte Quell-IPs für QA_ERLAUBT mitteilen",
    },
    {
      id: "p4-loeschwirkung-datenschutzlauf",
      bereich: "P4-Recht/DSGVO",
      name: "Aktive Löschwirkung & Datenschutzlauf-Vollzug",
      status: "deaktiviert",
      nachweis: "LOESCHWIRKUNG_FREIGEGEBEN=false, CENTRIC_DATENSCHUTZLAUF=vorschau",
      offen: "Bewusst als Schutzschalter deaktiviert bis Rechtsfreigabe & 10 offene Aufbewahrungsregeln (+ A32) geklärt sind",
    },
  ];
  for (const p of pakete) {
    if (!ERLAUBTE_STATUS.includes(p.status)) {
      throw new Error(`Ungültiger Status ${p.status} für Paket ${p.id}`);
    }
  }
  return pakete;
}

/** Zählt Einträge pro Statuswert. */
function zaehleStatus(liste) {
  const aus = Object.fromEntries(ERLAUBTE_STATUS.map((s) => [s, 0]));
  for (const e of liste) {
    if (!ERLAUBTE_STATUS.includes(e.status)) {
      throw new Error(`Ungültiger Status: ${String(e.status)}`);
    }
    aus[e.status] += 1;
  }
  return aus;
}

/** Reine Funktion: baut die vollständige Matrix ohne Dateisystem-Seiteneffekte. */
export function baueFunktionsmatrix({ inventar, status, produktion, erzeugtAm = new Date().toISOString() }) {
  const basisEintraege = extrahiereBasis(inventar);
  const neuePakete = baueNeuePakete(status, produktion);
  const nachKlasse = {};
  for (const k of ["A", "B", "C", "D", "E", "F", "G", "H"]) {
    nachKlasse[k] = basisEintraege.filter((e) => e.klasse_aktuell === k).length;
  }
  const statusKennzahlen = status?.qualitaetssteuerung?.inventar_139_sechs_kennzahlen ?? null;
  const matrix = {
    schema_version: "1.0.0",
    erzeugt_am: erzeugtAm,
    hinweis: "Ehrliche Trennung zwischen historischer Inventarbasis (INVENTAR-139-AKTUELL.json bzw. fortgeschriebener 135/139-Altbasis aus STATUS.json) und neuen P1–P4-/W60–W68-Paketen (konsolidierter Stand 2d8f6051d). Keine erfundenen Werte, keine Geheimnisse, keine lokalen Pfade.",
    erlaubte_status: [...ERLAUBTE_STATUS],
    quellen: {
      referenz_revision: KONSOLIDIERTE_REVISION,
      inventar_stand: inventar?.meta?.stand ?? null,
      inventar_gesamt: inventar?.meta?.gesamt_eintraege ?? basisEintraege.length,
      status_stand: status?.stand ?? status?.aktualisiert ?? null,
      produktion_gemessen_am: produktion?.gemessen_am ?? null,
      produktion_app_revision: produktion?.app?.revision ?? null,
      produktion_app_deploy_nr: produktion?.app?.deploy_nr ?? null,
      produktion_website_revision: produktion?.website?.revision ?? null,
    },
    zusammenfassung: {
      basis_gesamt: basisEintraege.length,
      basis_ohne_h: basisEintraege.length - nachKlasse.H,
      basis_nach_klasse: nachKlasse,
      basis_nach_status: zaehleStatus(basisEintraege),
      altbasis_135_139_status_json: statusKennzahlen
        ? {
            vollstaendig_live: statusKennzahlen.vollstaendig_live ?? null,
            tatsaechlich_kundenseitig_nutzbar: statusKennzahlen.tatsaechlich_kundenseitig_nutzbar ?? null,
            teilweise_nutzbar: statusKennzahlen.teilweise_nutzbar ?? null,
            deaktiviert: statusKennzahlen.deaktiviert ?? null,
            unvollstaendig: statusKennzahlen.unvollstaendig ?? null,
            seit_uebernahme_zusaetzlich_produktiv_nutzbar: statusKennzahlen.seit_uebernahme_zusaetzlich_produktiv_nutzbar ?? null,
          }
        : null,
      neue_pakete_gesamt: neuePakete.length,
      neue_pakete_nach_status: zaehleStatus(neuePakete),
      neue_routen_w62_w68_gesamt: NEUE_ROUTEN_W62_W68.length,
      neue_ui_bereiche_w62_w68_gesamt: NEUE_UI_BEREICHE_W62_W68.length,
      externe_blocker_gesamt: EXTERNE_BLOCKER.length,
    },
    basis_inventar: basisEintraege,
    neue_funktionen_p1_bis_p4: neuePakete,
    neue_routen_w62_w68: [...NEUE_ROUTEN_W62_W68],
    neue_ui_bereiche_w62_w68: [...NEUE_UI_BEREICHE_W62_W68],
    performance_messwerte_w66_w67: PERFORMANCE_MESSWERTE_W66_W67,
    externe_blocker: [...EXTERNE_BLOCKER],
  };
  pruefeKeineGeheimnisse(JSON.stringify(matrix), MATRIX_DATEI);
  return matrix;
}

function parseArgs(argv) {
  const opts = standardPfade();
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--quelle" && argv[i + 1]) opts.quelle = resolve(argv[++i]);
    else if (argv[i] === "--ziel" && argv[i + 1]) opts.ziel = resolve(argv[++i]);
  }
  if (!opts.quelle || !opts.ziel) {
    throw new Error("Bitte --quelle <ordner> und --ziel <ordner> angeben (oder CENTRIC_QA_QUELLE / CENTRIC_QA_ZIEL setzen).");
  }
  return opts;
}

function main() {
  const { quelle, ziel } = parseArgs(process.argv.slice(2));
  const inventar = JSON.parse(readFileSync(join(quelle, "INVENTAR-139-AKTUELL.json"), "utf8"));
  const status = JSON.parse(readFileSync(join(quelle, "STATUS.json"), "utf8"));
  const produktion = JSON.parse(readFileSync(join(quelle, "PRODUKTION.json"), "utf8"));
  const matrix = baueFunktionsmatrix({ inventar, status, produktion });
  const text = `${JSON.stringify(matrix, null, 2)}\n`;
  pruefeKeineGeheimnisse(text, MATRIX_DATEI);
  mkdirSync(ziel, { recursive: true });
  const ausgabePfad = join(ziel, MATRIX_DATEI);
  writeFileSync(ausgabePfad, text, "utf8");
  console.log(`Geschrieben: ${ausgabePfad} (Basis=${matrix.zusammenfassung.basis_gesamt}, Neu=${matrix.zusammenfassung.neue_pakete_gesamt})`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
