#!/usr/bin/env node
/**
 * Erzeugt die beiden QA-Übergabedokumente als ehrliche Entwürfe ohne Geheimnisse:
 *   - `CENTRIC-QA-2026-12-20.md`
 *   - `CENTRIC-QA-PRUEFERGEBNISSE-2026-12-20.md`
 *
 * Platzhalter bleiben explizit markiert (<QA_URL>, <QA_TESTREVISION>, ...),
 * bis die finale QA-Instanz und das vollständige Tarifdokument vorliegen.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  MATRIX_DATEI,
  standardPfade,
  baueFunktionsmatrix,
  pruefeKeineGeheimnisse,
} from "./funktionsmatrix.mjs";

export const UEBERGABE_DATEI = "CENTRIC-QA-2026-12-20.md";
export const PRUEFERGEBNISSE_DATEI = "CENTRIC-QA-PRUEFERGEBNISSE-2026-12-20.md";

/** Reine Funktion: baut das Übergabedokument CENTRIC-QA-2026-12-20.md. */
export function baueUebergabeMd({ matrix, produktion }) {
  const q = matrix.quellen;
  const z = matrix.zusammenfassung;
  const k = z.basis_nach_klasse;
  const ns = z.neue_pakete_nach_status;
  const zeilenPakete = matrix.neue_funktionen_p1_bis_p4
    .map((p) => `| \`${p.id}\` | ${p.bereich} | ${p.name} | \`${p.status}\` | ${p.nachweis} | ${p.offen ?? "—"} |`)
    .join("\n");

  const md = [
    "# CENTRIC — QA-Übergabe (2026-12-20, Entwurf)",
    "",
    "> **Hinweis:** Automatisch erzeugt aus den gemessenen Bestandsdaten (keine Geheimnisse, keine Passwörter, keine Tokens, keine erfundenen Werte). Offene Zielangaben stehen als explizite Platzhalter.",
    "",
    "## 1. Umgebungsdaten & Platzhalter",
    "",
    "| Feld | Wert |",
    "|---|---|",
    "| Finale QA-URL | `<QA_URL>` |",
    "| Testrevision (QA-Build) | `<QA_TESTREVISION>` |",
    `| Aktive Produktionsrevision | \`${q.produktion_app_revision ?? "unbekannt"}\` (Deploy #${q.produktion_app_deploy_nr ?? "?"}) |`,
    `| Produktionsmesszeitpunkt | \`${q.produktion_gemessen_am ?? "unbekannt"}\` |`,
    `| Website-Produktivrevision | \`${q.produktion_website_revision ?? "unbekannt"}\` |`,
    `| Design | ${produktion?.app?.design ?? "CENTRIC Crystal 1.5"} |`,
    "| Tatsächliche Abweichungen Test vs. Produktion | `<TEST_VS_PROD_ABWEICHUNGEN>` |",
    "| Aktive Preisrechner-Version | `<PREISRECHNER_VERSION>` (aktuell gebundene Quelle: `2026-12-11` in `server/lib/preise.mjs`) |",
    "| Navigationswege / Zugangsdatenkanal | `<NAVIGATIONSWEGE_OFFEN>` (Zugangsdaten werden nie in diesem Dokument abgelegt) |",
    "",
    "## 2. Ehrliche Funktionsbilanz (getrennt nach Basis & neuen Paketen)",
    "",
    "### 2.1 Historische Inventarbasis (`INVENTAR-139-AKTUELL.json`)",
    "",
    `- Stand Inventar: \`${q.inventar_stand ?? "unbekannt"}\``,
    `- Gesamt: **${z.basis_gesamt}** (ohne verworfene H-Positionen: **${z.basis_ohne_h}**)`,
    `- Klassen: A=${k.A}, B=${k.B}, C=${k.C}, D=${k.D}, E=${k.E}, F=${k.F}, G=${k.G}, H=${k.H}`,
    `- Kanonischer Status: produktiv=${z.basis_nach_status.produktiv}, integriert=${z.basis_nach_status.integriert}, implementiert=${z.basis_nach_status.implementiert}, deaktiviert=${z.basis_nach_status.deaktiviert}, blockiert_extern=${z.basis_nach_status.blockiert_extern}`,
    "",
    "### 2.2 Neue Funktionen / Pakete P1–P4 (separat ausgewiesen)",
    "",
    `- Gesamt: **${z.neue_pakete_gesamt}** (produktiv=${ns.produktiv}, integriert=${ns.integriert}, implementiert=${ns.implementiert}, deaktiviert=${ns.deaktiviert}, blockiert_extern=${ns.blockiert_extern})`,
    "",
    "| Paket-ID | Bereich | Name | Status | Nachweis | Offen |",
    "|---|---|---|---|---|---|",
    zeilenPakete,
    "",
    "## 3. Preis- & Buchungsstand (ehrlich)",
    "",
    "- **Aktive Quelle (`server/lib/preise.mjs` / `website/preise.json`):** Version `2026-12-11` (Basis 69 €, Business 159 €, Enterprise 299 €).",
    "- **Vorbereitete Vorschau (`CENTRIC_TARIFVORSCHAU=1`, `website/tarife-vorschau.json`):** Basis 79 € netto/Monat (1 Standort, 100 aktive MA, 2 Planer, 1 zusätzlicher Betriebsleiter inklusive ohne Aufpreis), Enterprise 379 € netto/Monat (4 Standorte, 500 aktive MA, 6 Planer, 1 zusätzlicher Betriebsleiter inklusive ohne Aufpreis, 2 frei wählbare Inklusivpakete), Großkunden (> 500 MA oder > 4 Standorte) auf Anfrage.",
    "- **Offen bis vollständiges Tarif-/Drive-Dokument vorliegt:** Business/Pro-Preis & Grenzen (`159 €` nur Bestandswert) sowie Jahresvorauszahlungs-Rabatt in Prozent (kein Wert erfunden).",
    "- **Kostenpflichtige Online-Buchung:** ausdrücklich **deaktiviert** (`SELBSTBUCHUNG_FREIGEGEBEN=false`, B-03 offen).",
    "",
    "## 4. Bekannte Blocker & Schutzschalter",
    "",
    "- `FREIGEGEBENER_STAND=null`, `FREIGEGEBENE_UNTERLAGEN=null`, `SELBSTBUCHUNG_FREIGEGEBEN=false` (B-03 Rechts-/Betreiberfreigabe).",
    "- `LOESCHWIRKUNG_FREIGEGEBEN=false`, `CENTRIC_DATENSCHUTZLAUF=vorschau`, `GENEHMIGT_DURCH_ZEITABLAUF=false`.",
    "- Keine Geheimnisse, Passwörter oder API-Tokens in diesem Übergabepaket.",
    "",
  ].join("\n");

  pruefeKeineGeheimnisse(md, UEBERGABE_DATEI);
  return md;
}

/** Reine Funktion: baut das Prüfergebnis-Dokument CENTRIC-QA-PRUEFERGEBNISSE-2026-12-20.md. */
export function bauePruefergebnisseMd({ matrix, produktion }) {
  const q = matrix.quellen;
  const appCheck = produktion?.app?.live_check_crystal15 ?? "nicht gemessen";
  const w32 = produktion?.app?.live_check_w32 ?? "nicht gemessen";
  const md = [
    "# CENTRIC — QA-Prüfergebnisse (2026-12-20, Entwurf)",
    "",
    "> **Status:** Entwurf vor finaler Abnahme auf `<QA_URL>` (Revision `<QA_TESTREVISION>`). Enthält ausschließlich belegte Läufe und explizite Platzhalter für offene Prüfungen.",
    "",
    "## 1. Rahmen & Abweichungen",
    "",
    `- QA-URL: \`<QA_URL>\``,
    `- QA-Revision: \`<QA_TESTREVISION>\``,
    `- Produktiv-Referenz: \`${q.produktion_app_revision ?? "unbekannt"}\` (Deploy #${q.produktion_app_deploy_nr ?? "?"})`,
    "- Abweichungen Test vs. Produktion: `<TEST_VS_PROD_ABWEICHUNGEN>`",
    "- Preisrechner-Version im Lauf: `<PREISRECHNER_VERSION>`",
    "",
    "## 2. Bereits belegte Läufe (aus Produktionsmessung)",
    "",
    `- Crystal-1.5-Live-Check: ${appCheck}`,
    `- W32-Live-Check (Desktop + Mobil): ${w32}`,
    `- Restore-Probe: ${produktion?.app?.restore_probe ?? "nicht gemessen"}`,
    `- Rollbacks: ${produktion?.app?.rollbacks ?? "unbekannt"}`,
    "",
    "## 3. Offene Prüfpunkte für die finale QA-Instanz",
    "",
    "| Prüfbereich | Erwartung | Ergebnis | Navigationsweg / Beleg |",
    "|---|---|---|---|",
    "| Anmeldung & öffentlicher Hintergrund (Crystal 1.5) | Keine Kante unterhalb 100vh in `fullPage`, Light + Midnight, 1440×900 & 390×844 | `<OFFEN>` | `<NAVIGATIONSWEGE_OFFEN>` |",
    "| Website ohne `see-*.webp` | Reiner CSS-Verlauf, Geist lokal, axe 0 Verstöße auf 16 Seiten | `<OFFEN>` | `<NAVIGATIONSWEGE_OFFEN>` |",
    "| Preisrechner & Tarifvorschau | Aktive Quelle `2026-12-11`; Vorschau `79 € / 379 €` klar als Vorschau, Buchung deaktiviert | `<OFFEN>` | `<NAVIGATIONSWEGE_OFFEN>` |",
    "| 139er-Basis & P1–P4-Trennung | Abgleich gegen `CENTRIC-QA-FUNKTIONEN-2026-12-20.json` | `<OFFEN>` | `<NAVIGATIONSWEGE_OFFEN>` |",
    "| Geheimnisfreiheit der Übergabe | 0 Passwörter, Tokens, Schlüssel oder Cookies im Paket | `<OFFEN>` | Automatischer Scan aktiv |",
    "",
  ].join("\n");

  pruefeKeineGeheimnisse(md, PRUEFERGEBNISSE_DATEI);
  return md;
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
  const uebergabe = baueUebergabeMd({ matrix, produktion });
  const ergebnisse = bauePruefergebnisseMd({ matrix, produktion });

  mkdirSync(ziel, { recursive: true });
  writeFileSync(join(ziel, MATRIX_DATEI), `${JSON.stringify(matrix, null, 2)}\n`, "utf8");
  writeFileSync(join(ziel, UEBERGABE_DATEI), uebergabe, "utf8");
  writeFileSync(join(ziel, PRUEFERGEBNISSE_DATEI), ergebnisse, "utf8");
  console.log(`Geschrieben in ${ziel}: ${MATRIX_DATEI}, ${UEBERGABE_DATEI}, ${PRUEFERGEBNISSE_DATEI}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
