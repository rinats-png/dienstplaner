#!/usr/bin/env node
/**
 * Erzeugt die maschinenlesbare, ehrliche QA-Funktionsmatrix
 * `CENTRIC-QA-FUNKTIONEN-2026-12-20.json` aus dem aktuellen Bestandsinventar,
 * dem Statusbericht und dem gemessenen Produktionsstand.
 *
 * Strikt getrennt:
 *   1. `basis_inventar` (139 historische Inventareinträge aus INVENTAR-139-AKTUELL.json)
 *   2. `neue_funktionen_p1_bis_p4` (neue P1–P4-/Crystal-/W62-/W63-Pakete)
 *
 * Keine Geheimnisse, keine erfundenen Zahlen. Fail-closed bei Geheimnismustern.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const MATRIX_DATEI = "CENTRIC-QA-FUNKTIONEN-2026-12-20.json";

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

/**
 * Ehrliche Liste der nach dem 139er-Ausgangsstand hinzugekommenen P1–P4-,
 * Crystal-1.5-, W62- und W63-Pakete (getrennt von der 139er-Basis!).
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
      offen: "W61-Polish läuft getrennt in PR #752",
    },
    {
      id: "w60-b-ci-zeitlimits",
      bereich: "P2-CI",
      name: "CI-Zeitlimits (pruefen-b 75m / browser-abnahme 100m)",
      status: "implementiert",
      nachweis: "Branch ag/ci-zeitlimits (b13583e5f, 28/28 Vitest)",
      offen: "Merge in liefer/folge ausstehend",
    },
    {
      id: "w61-c15-polish",
      bereich: "P1-Design",
      name: "Crystal 1.5 Polish (6 W60-A-Befunde behoben)",
      status: "integriert",
      nachweis: c15.w60_w61_nachzug ? "PR #752 offen gegen liefer/folge (b71a1250e)" : "PR #752 offen",
      offen: "CI-Abschluss und App-Deploy #29 stehen noch aus",
    },
    {
      id: "w62-crystal-website",
      bereich: "P2-Website",
      name: "Crystal-1.5-Website ohne see-*.webp (reiner CSS-Verlauf) + Tarifvorschau-Umschalter",
      status: "implementiert",
      nachweis: "Branch ag/w62-crystal-website (4cf77b563): 226/226 Website-Vitest, 38/38 e2e:website, 0 Rasterbilder",
      offen: "Business/Pro-Preis & Jahresvorauszahlungs-% offen bis Drive-Dokument vorliegt; Online-Buchung deaktiviert",
    },
    {
      id: "w63-login-bg-polish",
      bereich: "P1-Design",
      name: "Crystal-1.5-Hintergrund (.c15-hintergrund) ohne Viewport-Kante auf langen Seiten",
      status: "implementiert",
      nachweis: "Branch ag/w63-qa-doks-und-bg (scroll + min-height 100vh + cover, 0 neue Farbwerte)",
      offen: "Noch nicht in liefer/folge gemerged / deployed",
    },
    {
      id: "w63-qa-doks-generator",
      bereich: "P3-QA",
      name: "Automatisierter QA-Übergabepaket-Generator (werkzeug/qa-doks/)",
      status: "implementiert",
      nachweis: "Branch ag/w63-qa-doks-und-bg (Unit-Test pruefungen/w63-qa-doks.test.js)",
      offen: "Finale QA-URL und Testrevision werden beim Lauf der QA-Instanz eingesetzt",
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
      offen: "Externe Rechts-/Betreiberfreigabe B-03 (FREIGEGEBENER_STAND, FREIGEGEBENE_UNTERLAGEN, Drive-Tarifdokument)",
    },
    {
      id: "p4-drive-tarifdokument-preise",
      bereich: "P4-Recht/Markt",
      name: "Neue Preisversion (Basis 79 € / Enterprise 379 € / Business & Jahresrabatt offen)",
      status: "blockiert_extern",
      nachweis: "website/tarife-vorschau.json vorbereitet; aktive Quelle weiter 2026-12-11 (server/lib/preise.mjs)",
      offen: "Business/Pro-Tarif und Jahresvorauszahlungs-Rabatt-% erst nach Vorlage des Drive-Dokuments",
    },
    {
      id: "p4-loeschwirkung-datenschutzlauf",
      bereich: "P4-Recht/DSGVO",
      name: "Aktive Löschwirkung & Datenschutzlauf-Vollzug",
      status: "deaktiviert",
      nachweis: "LOESCHWIRKUNG_FREIGEGEBEN=false, CENTRIC_DATENSCHUTZLAUF=vorschau",
      offen: "Bewusst als Schutzschalter deaktiviert bis Rechtsfreigabe",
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
  const matrix = {
    schema_version: "1.0.0",
    erzeugt_am: erzeugtAm,
    hinweis: "Ehrliche Trennung zwischen historischer Inventarbasis (INVENTAR-139-AKTUELL.json) und neuen P1–P4-Paketen. Keine erfundenen Werte, keine Geheimnisse.",
    erlaubte_status: [...ERLAUBTE_STATUS],
    quellen: {
      inventar_stand: inventar?.meta?.stand ?? null,
      inventar_gesamt: inventar?.meta?.gesamt_eintraege ?? basisEintraege.length,
      status_stand: status?.stand ?? null,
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
      neue_pakete_gesamt: neuePakete.length,
      neue_pakete_nach_status: zaehleStatus(neuePakete),
    },
    basis_inventar: basisEintraege,
    neue_funktionen_p1_bis_p4: neuePakete,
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
