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
  const ab = z.altbasis_135_139_status_json;
  const zeilenPakete = matrix.neue_funktionen_p1_bis_p4
    .map((p) => `| \`${p.id}\` | ${p.bereich} | ${p.name} | \`${p.status}\` | ${p.nachweis} | ${p.offen ?? "—"} |`)
    .join("\n");
  const zeilenUi = (matrix.neue_ui_bereiche_w62_w68 ?? [])
    .map((u) => `| ${u.name} | ${u.rolle} | \`${u.ansicht}\` | ${u.dateien.map((d) => `\`${d}\``).join(", ")} | ${u.routen_anzahl} | \`${u.status}\` |`)
    .join("\n");
  const zeilenRouten = (matrix.neue_routen_w62_w68 ?? [])
    .map((r) => `| \`${r.pfad}\` | ${r.methoden.join(", ")} | ${r.bereich} | ${r.schutz} |`)
    .join("\n");
  const perf = matrix.performance_messwerte_w66_w67;
  const zeilenPerf = (perf?.module ?? [])
    .map((m) => `| \`${m.modul}\` | ${m.last} | ${m.baseline_ms} ms | ${m.nachher_ms} ms | **${m.faktor}×** | ${m.rss_mb} MB | ${m.paritaet} |`)
    .join("\n");
  const zeilenBlocker = (matrix.externe_blocker ?? [])
    .map((b) => `- **${b.titel}** (\`${b.status}\`): ${b.detail}`)
    .join("\n");

  const altbasisZeilen = ab
    ? [
        `- Fortgeschriebene 135/139-Altbasis laut \`STATUS.json\` (Stand \`${q.status_stand ?? "unbekannt"}\`, separat von P1–P4):`,
        `  - Vollständig live: ${ab.vollstaendig_live ?? "unbekannt"}`,
        `  - Kundenseitig nutzbar: ${ab.tatsaechlich_kundenseitig_nutzbar ?? "unbekannt"}`,
        `  - Teilweise nutzbar: ${ab.teilweise_nutzbar ?? "unbekannt"}`,
        `  - Deaktiviert: ${ab.deaktiviert ?? "unbekannt"}`,
        `  - Unvollständig: ${ab.unvollstaendig ?? "unbekannt"}`,
      ]
    : [];

  const md = [
    "# CENTRIC — QA-Übergabe (2026-12-20, Entwurf)",
    "",
    `> **Hinweis:** Automatisch erzeugt auf Basis des konsolidierten Stands \`${q.referenz_revision ?? "unbekannt"}\` und der gemessenen Bestandsdaten (keine Geheimnisse, keine Passwörter, keine Tokens, keine TOTP-Seeds, keine lokalen Pfade, keine erfundenen Werte). Offene Zielangaben stehen als explizite Platzhalter.`,
    "",
    "## 1. Umgebungsdaten & Platzhalter",
    "",
    "| Feld | Wert |",
    "|---|---|",
    "| Finale QA-URL | `<QA_URL>` |",
    "| Testrevision (QA-Build) | `<QA_TESTREVISION>` |",
    `| Konsolidierter Repo-Stand (PR #753) | \`${q.referenz_revision ?? "unbekannt"}\` (noch nicht produktiv deployed) |`,
    `| Aktive Produktionsrevision | \`${q.produktion_app_revision ?? "unbekannt"}\` (Deploy #${q.produktion_app_deploy_nr ?? "?"}) |`,
    `| Produktionsmesszeitpunkt | \`${q.produktion_gemessen_am ?? "unbekannt"}\` |`,
    `| Website-Produktivrevision | \`${q.produktion_website_revision ?? "unbekannt"}\` |`,
    `| Design | ${produktion?.app?.design ?? "CENTRIC Crystal 1.5"} |`,
    "| Tatsächliche Abweichungen Test vs. Produktion | `<TEST_VS_PROD_ABWEICHUNGEN>` |",
    "| Aktive Preisrechner-Version | `<PREISRECHNER_VERSION>` (aktuell gebundene Quelle: `2026-12-11` in `server/lib/preise.mjs`; opt-in `2026-12-19` integriert) |",
    "| Navigationswege / Zugangsdatenkanal | `<NAVIGATIONSWEGE_OFFEN>` (Zugangsdaten werden nie in diesem Dokument abgelegt) |",
    "",
    "## 2. Ehrliche Funktionsbilanz (Altbasis 135/139 strikt getrennt von P1–P4)",
    "",
    "### 2.1 Historische Inventarbasis (`INVENTAR-139-AKTUELL.json` / `STATUS.json`)",
    "",
    `- Stand Inventar: \`${q.inventar_stand ?? "unbekannt"}\``,
    `- Gesamt: **${z.basis_gesamt}** (ohne verworfene H-Positionen: **${z.basis_ohne_h}**)`,
    `- Klassen: A=${k.A}, B=${k.B}, C=${k.C}, D=${k.D}, E=${k.E}, F=${k.F}, G=${k.G}, H=${k.H}`,
    `- Kanonischer Status (\`INVENTAR-139-AKTUELL.json\`): produktiv=${z.basis_nach_status.produktiv}, integriert=${z.basis_nach_status.integriert}, implementiert=${z.basis_nach_status.implementiert}, deaktiviert=${z.basis_nach_status.deaktiviert}, blockiert_extern=${z.basis_nach_status.blockiert_extern}`,
    ...altbasisZeilen,
    "",
    "### 2.2 Neue Funktionen / Pakete P1–P4 & W60–W68 (separat ausgewiesen)",
    "",
    `- Gesamt: **${z.neue_pakete_gesamt}** (produktiv=${ns.produktiv}, integriert=${ns.integriert}, implementiert=${ns.implementiert}, deaktiviert=${ns.deaktiviert}, blockiert_extern=${ns.blockiert_extern})`,
    `- Neue HTTP-Routen aus W62–W68: **${z.neue_routen_w62_w68_gesamt ?? 0}**`,
    `- Neue UI-Bereiche aus W62–W68: **${z.neue_ui_bereiche_w62_w68_gesamt ?? 0}** (5 Fachbereiche + QA-Testausgang)`,
    "",
    "| Paket-ID | Bereich | Name | Status | Nachweis | Offen |",
    "|---|---|---|---|---|---|",
    zeilenPakete,
    "",
    "### 2.3 Die 5 neuen UI-Bereiche + QA-Testausgang (W62–W68)",
    "",
    "| Bereich | Rolle | Ansicht | Dateien | Routen | Status |",
    "|---|---|---|---|---:|---|",
    zeilenUi,
    "",
    `### 2.4 Alle ${z.neue_routen_w62_w68_gesamt ?? 0} neuen HTTP-Routen (W62–W68, Stand \`${q.referenz_revision ?? "unbekannt"}\`)`,
    "",
    "> Hinweis: Die bestehende Route `/api/tarifwechsel` bleibt unverändert erhalten und zählt nicht zu den 36 neuen Routen.",
    "",
    "| Pfad | Methoden | Bereich | Schutz / Freigabe |",
    "|---|---|---|---|",
    zeilenRouten,
    "",
    "## 3. Dreifacher Performance-Sprung (W66–W67, SHA-256-Parität belegt)",
    "",
    `- Baseline: \`${perf?.baseline_revision ?? "unbekannt"}\` → Stand: \`${perf?.ziel_revision ?? "unbekannt"}\` (\`${perf?.messwerkzeug ?? ""}\`)`,
    "",
    "| Modul | Last | Baseline | Nachher | Faktor | RSS | SHA-256-Parität |",
    "|---|---|---:|---:|---:|---:|---|",
    zeilenPerf,
    "",
    `- **Enterprise 499-MA Browser-Start** (\`${perf?.enterprise_499ma_browser_start?.messwerkzeug ?? ""}\`, Commit \`${perf?.enterprise_499ma_browser_start?.commit ?? ""}\`):`,
    `  - Warm: **${perf?.enterprise_499ma_browser_start?.warm_vorher_ms ?? "?"} ms → ${perf?.enterprise_499ma_browser_start?.warm_nachher_ms ?? "?"} ms** (**${perf?.enterprise_499ma_browser_start?.warm_faktor ?? "?"}×** schneller)`,
    `  - Cold: **${perf?.enterprise_499ma_browser_start?.cold_vorher_ms ?? "?"} ms → ${perf?.enterprise_499ma_browser_start?.cold_nachher_ms ?? "?"} ms**`,
    "",
    "## 4. Preis- & Buchungsstand (ehrlich)",
    "",
    "- **Aktive Quelle (`server/lib/preise.mjs` / `website/preise.json`):** Version `2026-12-11` (Basis 69 €, Business 159 €, Enterprise 299 €).",
    "- **Opt-in Preisversion `2026-12-19` & Vorschau (`CENTRIC_TARIFVORSCHAU=1`, `website/tarife-vorschau.json`):** Basis 79 € netto/Monat (1 Standort, 100 aktive MA, 2 Planer, 1 zusätzlicher Betriebsleiter inklusive ohne Aufpreis), Enterprise 379 € netto/Monat (4 Standorte, 500 aktive MA, 6 Planer, 1 zusätzlicher Betriebsleiter inklusive ohne Aufpreis, 2 frei wählbare Inklusivpakete), Großkunden (> 500 MA oder > 4 Standorte) auf Anfrage.",
    "- **Offen bis vollständiges Tarif-/Drive-Dokument vorliegt:** Business/Pro-Preis & Grenzen (`159 €` nur Bestandswert), Zusatz-Planer/-Standort sowie Jahresvorauszahlungs-Rabatt in Prozent (kein Wert erfunden).",
    "- **Kostenpflichtige Online-Buchung:** ausdrücklich **deaktiviert** (`SELBSTBUCHUNG_FREIGEGEBEN=false`, B-03 offen).",
    "",
    "## 5. Bekannte externe Blocker & Schutzschalter",
    "",
    zeilenBlocker,
    "- Schutzschalter bleiben bewusst fail-closed: `FREIGEGEBENER_STAND=null`, `FREIGEGEBENE_UNTERLAGEN=null`, `SELBSTBUCHUNG_FREIGEGEBEN=false`, `LOESCHWIRKUNG_FREIGEGEBEN=false`, `CENTRIC_DATENSCHUTZLAUF=vorschau`, `GENEHMIGT_DURCH_ZEITABLAUF=false`, QA-Testausgang ohne `CENTRIC_QA_MODUS=1` hart `404`.",
    "- Keine Geheimnisse, Passwörter, TOTP-Seeds, API-Tokens oder lokalen Pfade in diesem Übergabepaket.",
    "",
  ].join("\n");

  pruefeKeineGeheimnisse(md, UEBERGABE_DATEI);
  return md;
}

/** Reine Funktion: baut das Prüfergebnis-Dokument CENTRIC-QA-PRUEFERGEBNISSE-2026-12-20.md. */
export function bauePruefergebnisseMd({ matrix, produktion }) {
  const q = matrix.quellen;
  const perf = matrix.performance_messwerte_w66_w67;
  const appCheck = produktion?.app?.live_check_crystal15 ?? "nicht gemessen";
  const w32 = produktion?.app?.live_check_w32 ?? "nicht gemessen";
  const pflege = perf?.module?.find((m) => m.modul === "modul-pflegequal.mjs");
  const bereit = perf?.module?.find((m) => m.modul === "modul-bereitschaftsdienst.mjs");
  const start = perf?.enterprise_499ma_browser_start;
  const md = [
    "# CENTRIC — QA-Prüfergebnisse (2026-12-20, Entwurf)",
    "",
    `> **Status:** Entwurf vor finaler Abnahme auf \`<QA_URL>\` (Revision \`<QA_TESTREVISION>\`, konsolidierte Code-Referenz \`${q.referenz_revision ?? "unbekannt"}\`). Enthält ausschließlich belegte Läufe und explizite Platzhalter für offene Prüfungen.`,
    "",
    "## 1. Rahmen & Abweichungen",
    "",
    "- QA-URL: `<QA_URL>`",
    "- QA-Revision: `<QA_TESTREVISION>`",
    `- Konsolidierte Repo-Referenz (PR #753): \`${q.referenz_revision ?? "unbekannt"}\``,
    `- Produktiv-Referenz: \`${q.produktion_app_revision ?? "unbekannt"}\` (Deploy #${q.produktion_app_deploy_nr ?? "?"})`,
    "- Abweichungen Test vs. Produktion: `<TEST_VS_PROD_ABWEICHUNGEN>`",
    "- Preisrechner-Version im Lauf: `<PREISRECHNER_VERSION>`",
    "",
    "## 2. Bereits belegte Läufe (Produktion & W66–W68-Benchmarks)",
    "",
    `- Crystal-1.5-Live-Check: ${appCheck}`,
    `- W32-Live-Check (Desktop + Mobil): ${w32}`,
    `- Restore-Probe: ${produktion?.app?.restore_probe ?? "nicht gemessen"}`,
    `- Rollbacks: ${produktion?.app?.rollbacks ?? "unbekannt"}`,
    `- Performance \`modul-pflegequal.mjs\` (500 MA × 31 T): \`${pflege?.baseline_ms ?? "?"} ms\` → **\`${pflege?.nachher_ms ?? "?"} ms\`** (**${pflege?.faktor ?? "?"}×**, ${pflege?.paritaet ?? ""})`,
    `- Performance \`modul-bereitschaftsdienst.mjs\` (500 MA × 31 T): \`${bereit?.baseline_ms ?? "?"} ms\` → **\`${bereit?.nachher_ms ?? "?"} ms\`** (**${bereit?.faktor ?? "?"}×**, ${bereit?.paritaet ?? ""})`,
    `- Performance Enterprise 499-MA Browser-Start: Warm \`${start?.warm_vorher_ms ?? "?"} ms\` → **\`${start?.warm_nachher_ms ?? "?"} ms\`** (**${start?.warm_faktor ?? "?"}×**), Cold \`${start?.cold_vorher_ms ?? "?"} ms\` → **\`${start?.cold_nachher_ms ?? "?"} ms\`**`,
    "",
    "## 3. Offene Prüfpunkte für die finale QA-Instanz",
    "",
    "| Prüfbereich | Erwartung | Ergebnis | Navigationsweg / Beleg |",
    "|---|---|---|---|",
    "| Anmeldung & öffentlicher Hintergrund (Crystal 1.5) | Keine Kante unterhalb 100vh in `fullPage`, Light + Midnight, 1440×900 & 390×844 | `<OFFEN>` | `<NAVIGATIONSWEGE_OFFEN>` |",
    "| Website ohne `see-*.webp` | Reiner CSS-Verlauf, Geist lokal, axe 0 Verstöße auf 16 Seiten; Barrierefreiheits-Delta freigegeben | `<OFFEN>` | `<NAVIGATIONSWEGE_OFFEN>` |",
    "| 5 neue UI-Bereiche + QA-Testausgang (36 neue Routen) | Großkunden, Rabatte, Einrichtungszugriff, Tarifwechsel, Zahlungsstatus + QA-Testausgang (ohne `CENTRIC_QA_MODUS=1` hart `404`) | `<OFFEN>` | `<NAVIGATIONSWEGE_OFFEN>` |",
    "| Preisrechner & Tarifvorschau | Aktive Quelle `2026-12-11`; opt-in `2026-12-19` / Vorschau `79 € / 379 €` klar als Vorschau, Buchung deaktiviert | `<OFFEN>` | `<NAVIGATIONSWEGE_OFFEN>` |",
    "| 135/139-Altbasis & P1–P4-Trennung | Abgleich gegen `CENTRIC-QA-FUNKTIONEN-2026-12-20.json` | `<OFFEN>` | `<NAVIGATIONSWEGE_OFFEN>` |",
    "| Geheimnisfreiheit & keine lokalen Pfade | 0 Passwörter, Tokens, TOTP-Seeds, Schlüssel, Cookies oder lokale Pfade im Paket | `<OFFEN>` | Automatischer Scan (`pruefeKeineGeheimnisse`) aktiv |",
    "",
    "## 4. Externe Blocker vor finaler Abnahme",
    "",
    "- **Drive-Tarifdokument:** `CENTRIC-Betreiberauftrag-2026-12-19.md` (`HTTP/2 302 → ServiceLogin`, kein `rclone`/MCP/Plugin) — lokal ablegen oder freigeben.",
    "- **DNS-Freigabe:** A-Record `qa.centric-dienstplanung.de → 31.70.142.71` fehlt (Alternativoption: `staging.centric-dienstplanung.de`); Quell-IPs für `QA_ERLAUBT` offen.",
    "- **Persönliche Betreiber-Rechtsfreigaben (0 € interne Prüfung):** `B-03` (`FREIGEGEBENER_STAND`, `FREIGEGEBENE_UNTERLAGEN`, `SELBSTBUCHUNG_FREIGEGEBEN`), `P0-E1`, `erstleitung-streng`, 10 offene Aufbewahrungsregeln (+ `A32`).",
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
