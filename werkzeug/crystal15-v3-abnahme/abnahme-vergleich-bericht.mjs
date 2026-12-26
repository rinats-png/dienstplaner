/* ==========================================================================
   CRYSTAL-R7 (V3 § 15 & § 21) — Automatische Abweichungs- & Regelberichts-
   Auswertung

   Liest ein Capture-/Mess-Manifest (`ergebnisse.json` / `protokoll.json` von
   `aufnahme-runner.mjs`) und erzeugt fail-closed (0 Secrets, 0 lokale Pfade):
   - `15-RESTABWEICHUNGEN/RESTABWEICHUNGEN.json` & `.md` (alle 11 §-15-Spalten,
     strikt sortiert nach kritisch → hoch → mittel → niedrig)
   - `REGELBERICHT-V3-FELDER.json` (exakt 14 §-21-Pflichtfelder; fehlende
     Live-/Hardware-Werte ehrlich als "ausstehend" gekennzeichnet)
   ========================================================================== */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { pruefeSicherheit } from "./v3-zip-generator.mjs";

export const SCHWEREGRADE_SORTIERUNG = Object.freeze(["kritisch", "hoch", "mittel", "niedrig"]);
const SCHWEREGRAD_RANG = Object.fromEntries(SCHWEREGRADE_SORTIERUNG.map((s, i) => [s, i]));

/** Exakte 11 Pflichtspalten nach V3 § 15. */
export const PFLICHT_SPALTEN_S15 = Object.freeze([
  "komponente",
  "fundstelle",
  "bildschirmgroesse",
  "farbschema",
  "originalzustand",
  "tatsaechlicherZustand",
  "auswirkung",
  "schweregrad",
  "ursache",
  "korrektur",
  "vorherNachherNachweis",
]);

const SPALTEN_LABEL = Object.freeze({
  komponente: "Komponente",
  fundstelle: "Fundstelle",
  bildschirmgroesse: "Bildschirmgröße",
  farbschema: "Farbschema",
  originalzustand: "Originalzustand",
  tatsaechlicherZustand: "Tatsächlicher Zustand",
  auswirkung: "Auswirkung",
  schweregrad: "Schweregrad",
  ursache: "Ursache",
  korrektur: "Korrektur",
  vorherNachherNachweis: "Vorher-Nachher-Nachweis",
});

/** Exakte 14 Pflichtfelder nach V3 § 21. */
export const PFLICHT_FELDER_S21 = Object.freeze([
  "produktiveAppRevision",
  "produktiveWebsiteRevision",
  "gepruefteAnsichten",
  "korrigierteAbweichungen",
  "offeneBefundeNachSchweregrad",
  "viewportAbdeckung",
  "originaltreue",
  "preisparitaet",
  "performanceVorherNachher",
  "verifizierteWebglUmgebungen",
  "aktiveWorker",
  "kontingent",
  "restaufgaben",
  "prognose",
]);

function normSchweregrad(wert, fallback = "mittel") {
  const s = String(wert || "").toLowerCase().trim();
  return SCHWEREGRADE_SORTIERUNG.includes(s) ? s : fallback;
}

function zelleMd(wert) {
  return String(wert ?? "ausstehend").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

/** Normalisiert eine einzelne Abweichung exakt auf alle 11 §-15-Pflichtspalten. */
export function normalisiereAbweichung(roh = {}) {
  return {
    komponente: String(roh.komponente || "unbekannt"),
    fundstelle: String(roh.fundstelle || "ausstehend"),
    bildschirmgroesse: String(roh.bildschirmgroesse || "ausstehend"),
    farbschema: String(roh.farbschema || "ausstehend"),
    originalzustand: String(roh.originalzustand || "ausstehend"),
    tatsaechlicherZustand: String(roh.tatsaechlicherZustand || "ausstehend"),
    auswirkung: String(roh.auswirkung || "ausstehend"),
    schweregrad: normSchweregrad(roh.schweregrad),
    ursache: String(roh.ursache || "noch zu analysieren"),
    korrektur: String(roh.korrektur || "offen"),
    vorherNachherNachweis: String(roh.vorherNachherNachweis || "ausstehend"),
  };
}

/** Extrahiert aus einem Capture-Ergebnis-Manifest sämtliche strukturierten Befunde (§ 15). */
export function extrahiereAbweichungen(manifest = {}) {
  const liste = [];

  for (const explizit of Array.isArray(manifest.abweichungen) ? manifest.abweichungen : []) {
    liste.push(normalisiereAbweichung(explizit));
  }

  for (const erg of Array.isArray(manifest.ergebnisse) ? manifest.ergebnisse : []) {
    const id = erg.id || "aufnahme";
    const groesse = erg.groesse || (id.match(/(\d{3,4}x\d{3,4}(?:-quer)?)/)?.[1] ?? "ausstehend");
    const farbschema = erg.thema || (id.includes("midnight") ? "midnight" : id.includes("light") ? "light" : "ausstehend");
    const fundstelle = erg.relPfad || `${erg.ordner || "unbekannt"}/${id}.png`;

    if (erg.status === "FAIL") {
      const fehlerText = (erg.fehler || []).join("; ") || "Pre-Screenshot-Gate fehlgeschlagen";
      const kritisch = /splash|schwarzer|fehlerseite|login-gate|monatsplan-gate/i.test(fehlerText);
      liste.push(normalisiereAbweichung({
        komponente: erg.ansicht || id,
        fundstelle,
        bildschirmgroesse: groesse,
        farbschema,
        originalzustand: "Vollständig gerenderte, fehlerfreie Referenzansicht",
        tatsaechlicherZustand: `Gate-FAIL: ${fehlerText}`,
        auswirkung: kritisch ? "Aufnahme unbrauchbar / Freigabe blockiert" : "Qualitätsmangel vor Abnahme",
        schweregrad: kritisch ? "kritisch" : "hoch",
        ursache: "Gate-Prüfung nicht bestanden (noch zu analysieren)",
        korrektur: "Ursache beheben und Aufnahme unter Gate wiederholen",
        vorherNachherNachweis: fundstelle,
      }));
      continue;
    }

    const ueberlagerungen = erg.kennzahlen?.ueberlagerungen || [];
    if (ueberlagerungen.length > 0) {
      const maxFlaeche = Math.max(...ueberlagerungen.map((u) => Number(u.flaechePx2) || 0));
      liste.push(normalisiereAbweichung({
        komponente: erg.ansicht || id,
        fundstelle,
        bildschirmgroesse: groesse,
        farbschema,
        originalzustand: "Überlagerungsfreie Kacheln/Flächen",
        tatsaechlicherZustand: `${ueberlagerungen.length} Bounding-Box-Überlagerung(en) (max. ${maxFlaeche} px²)`,
        auswirkung: "Potenziell verdeckte Inhalte oder Bedienelemente",
        schweregrad: maxFlaeche >= 200 ? "hoch" : "mittel",
        ursache: "Layout-/Grid-Kollision bei dieser Bildschirmgröße",
        korrektur: "Abstände/Spaltenumbruch korrigieren und nachmessen",
        vorherNachherNachweis: fundstelle,
      }));
    }

    const mobTag = erg.kennzahlen?.mobilTagesbesetzung;
    if (mobTag && mobTag.status !== "vollstaendig") {
      liste.push(normalisiereAbweichung({
        komponente: "Tagesbesetzung (Mobil)",
        fundstelle,
        bildschirmgroesse: groesse,
        farbschema,
        originalzustand: "Tagesbesetzung vor erstem Scroll vollständig sichtbar",
        tatsaechlicherZustand: `Status "${mobTag.status}" (${mobTag.sichtbarPct ?? 0} % sichtbar)`,
        auswirkung: "Kerninformation mobil erst nach Scrollen erkennbar",
        schweregrad: "hoch",
        ursache: "Kopfbereich/Abstände über der Tagesbesetzung zu hoch",
        korrektur: "Vertikale Dichte über der Tagesbesetzung reduzieren",
        vorherNachherNachweis: fundstelle,
      }));
    }

    const arbeitsPct = erg.kennzahlen?.arbeitsflaeche?.anteilPct;
    if (typeof arbeitsPct === "number" && erg.ordner === "04-FINAL-DESKTOP" && arbeitsPct < 55) {
      liste.push(normalisiereAbweichung({
        komponente: "Arbeitsfläche (Desktop)",
        fundstelle,
        bildschirmgroesse: groesse,
        farbschema,
        originalzustand: "Kompaktes Chrom, hoher Nutzflächenanteil (≥ 55 %)",
        tatsaechlicherZustand: `Verfügbare Arbeitsfläche nur ${arbeitsPct} %`,
        auswirkung: "Eingeschränkte Planungsübersicht auf Desktop-Auflösung",
        schweregrad: "mittel",
        ursache: "Zu breite Seitenleiste oder zu hoher Kopf-/Fußbereich",
        korrektur: "Chrom-Abmessungen bei dieser Auflösung straffen",
        vorherNachherNachweis: fundstelle,
      }));
    }
  }

  liste.sort((a, b) => SCHWEREGRAD_RANG[a.schweregrad] - SCHWEREGRAD_RANG[b.schweregrad]);
  return liste;
}

/** Zählt offene Befunde nach allen 4 Schweregraden. */
export function zaehleNachSchweregrad(abweichungen) {
  const zaehler = { kritisch: 0, hoch: 0, mittel: 0, niedrig: 0 };
  for (const a of abweichungen) {
    if (a.schweregrad in zaehler) zaehler[a.schweregrad]++;
  }
  return zaehler;
}

/** Rendert die strukturierte §-15-Markdown-Tabelle nach Schweregrad. */
export function baueRestabweichungenMarkdown(abweichungen, meta = {}) {
  const zaehler = zaehleNachSchweregrad(abweichungen);
  const zeilen = [
    "# Crystal 1.5 — Restabweichungen (V3 § 15)",
    "",
    `- **Stand:** ${meta.stand || "ausstehend"}`,
    `- **Befunde gesamt:** ${abweichungen.length} (kritisch: ${zaehler.kritisch}, hoch: ${zaehler.hoch}, mittel: ${zaehler.mittel}, niedrig: ${zaehler.niedrig})`,
    "",
  ];
  if (abweichungen.length === 0) {
    zeilen.push("Keine offenen Restabweichungen im übergebenen Manifest erfasst.");
    zeilen.push("");
    return zeilen.join("\n");
  }
  const kopf = `| ${PFLICHT_SPALTEN_S15.map((k) => SPALTEN_LABEL[k]).join(" | ")} |`;
  const trenn = `| ${PFLICHT_SPALTEN_S15.map(() => "---").join(" | ")} |`;
  zeilen.push(kopf, trenn);
  for (const a of abweichungen) {
    zeilen.push(`| ${PFLICHT_SPALTEN_S15.map((k) => zelleMd(a[k])).join(" | ")} |`);
  }
  zeilen.push("");
  return zeilen.join("\n");
}

/** Erzeugt exakt die 14 §-21-Pflichtfelder — fehlende Live-/Hardware-Daten bleiben ehrlich "ausstehend". */
export function baueRegelberichtFelder(manifest = {}, abweichungen = []) {
  const ergebnisse = Array.isArray(manifest.ergebnisse) ? manifest.ergebnisse : [];
  const meta = manifest.meta || {};
  const zaehler = zaehleNachSchweregrad(abweichungen);

  const zaehleOrdner = (ordner) => {
    const gruppe = ergebnisse.filter((e) => e.ordner === ordner);
    return {
      gesamt: gruppe.length,
      ok: gruppe.filter((e) => e.status === "OK").length,
      fail: gruppe.filter((e) => e.status === "FAIL").length,
    };
  };

  const ssimGesamt = manifest.vergleichStart?.gesamt?.ssim;
  return {
    produktiveAppRevision: meta.produktiveAppRevision || "ausstehend",
    produktiveWebsiteRevision: meta.produktiveWebsiteRevision || "ausstehend",
    gepruefteAnsichten: ergebnisse.length > 0
      ? {
          gesamt: ergebnisse.length,
          ok: ergebnisse.filter((e) => e.status === "OK").length,
          fail: ergebnisse.filter((e) => e.status === "FAIL").length,
        }
      : "ausstehend",
    korrigierteAbweichungen: typeof meta.korrigierteAbweichungen === "number" ? meta.korrigierteAbweichungen : "ausstehend",
    offeneBefundeNachSchweregrad: zaehler,
    viewportAbdeckung: ergebnisse.length > 0
      ? {
          desktop: zaehleOrdner("04-FINAL-DESKTOP"),
          tablet: zaehleOrdner("05-FINAL-TABLET"),
          mobil: zaehleOrdner("06-FINAL-MOBIL"),
        }
      : "ausstehend",
    originaltreue: typeof meta.originaltreue === "string" || typeof meta.originaltreue === "number"
      ? meta.originaltreue
      : typeof ssimGesamt === "number"
        ? { ssimStartseite: ssimGesamt, menschlicheBewertung: "ausstehend" }
        : "ausstehend",
    preisparitaet: meta.preisparitaet ?? "ausstehend",
    performanceVorherNachher: meta.performanceVorherNachher ?? "ausstehend",
    verifizierteWebglUmgebungen: Array.isArray(meta.verifizierteWebglUmgebungen) && meta.verifizierteWebglUmgebungen.length > 0
      ? meta.verifizierteWebglUmgebungen
      : "ausstehend",
    aktiveWorker: typeof meta.aktiveWorker === "number" ? meta.aktiveWorker : "ausstehend",
    kontingent: meta.kontingent ?? "ausstehend",
    restaufgaben: Array.isArray(meta.restaufgaben) ? meta.restaufgaben : "ausstehend",
    prognose: meta.prognose ?? "ausstehend",
  };
}

/** Generiert und schreibt beide Berichtsartefakte nach Sicherheitsprüfung (fail-closed). */
export function erzeugeAbnahmeBerichte({ manifest, ausgabeOrdner }) {
  const abweichungen = extrahiereAbweichungen(manifest);
  const zaehler = zaehleNachSchweregrad(abweichungen);
  const restJsonObj = {
    schema: "crystal-15-v3-restabweichungen/1",
    stand: manifest.meta?.stand || "ausstehend",
    spalten: [...PFLICHT_SPALTEN_S15],
    summen: { gesamt: abweichungen.length, ...zaehler },
    eintraege: abweichungen,
  };
  const restJson = JSON.stringify(restJsonObj, null, 2) + "\n";
  const restMd = baueRestabweichungenMarkdown(abweichungen, manifest.meta || {});
  const regelFelder = baueRegelberichtFelder(manifest, abweichungen);
  const regelJson = JSON.stringify(regelFelder, null, 2) + "\n";

  pruefeSicherheit(restJson, "15-RESTABWEICHUNGEN/RESTABWEICHUNGEN.json");
  pruefeSicherheit(restMd, "15-RESTABWEICHUNGEN/RESTABWEICHUNGEN.md");
  pruefeSicherheit(regelJson, "REGELBERICHT-V3-FELDER.json");

  const restOrdner = path.join(ausgabeOrdner, "15-RESTABWEICHUNGEN");
  mkdirSync(restOrdner, { recursive: true });
  writeFileSync(path.join(restOrdner, "RESTABWEICHUNGEN.json"), restJson, "utf8");
  writeFileSync(path.join(restOrdner, "RESTABWEICHUNGEN.md"), restMd, "utf8");
  writeFileSync(path.join(ausgabeOrdner, "REGELBERICHT-V3-FELDER.json"), regelJson, "utf8");

  return {
    abweichungen: restJsonObj,
    regelbericht: regelFelder,
    dateien: [
      "15-RESTABWEICHUNGEN/RESTABWEICHUNGEN.json",
      "15-RESTABWEICHUNGEN/RESTABWEICHUNGEN.md",
      "REGELBERICHT-V3-FELDER.json",
    ],
  };
}

function parseArgs(argv = process.argv.slice(2)) {
  const opts = { input: null, out: null, dryRun: false };
  for (const arg of argv) {
    if (arg === "--dry-run") opts.dryRun = true;
    else if (arg.startsWith("--input=")) opts.input = arg.slice(8);
    else if (arg.startsWith("--out=")) opts.out = arg.slice(6);
    else throw new Error(`Unbekanntes CLI-Argument: ${arg}`);
  }
  return opts;
}

const istDirektAufruf = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (istDirektAufruf) {
  const opts = parseArgs();
  const manifest = opts.input
    ? JSON.parse(readFileSync(opts.input, "utf8"))
    : { meta: { stand: "dry-run" }, ergebnisse: [] };

  if (opts.dryRun || !opts.out) {
    const abweichungen = extrahiereAbweichungen(manifest);
    const regelbericht = baueRegelberichtFelder(manifest, abweichungen);
    process.stdout.write(`${JSON.stringify({
      modus: "dry-run",
      spaltenS15: PFLICHT_SPALTEN_S15.length,
      felderS21: Object.keys(regelbericht).length,
      befunde: abweichungen.length,
      regelbericht,
    }, null, 2)}\n`);
  } else {
    const erg = erzeugeAbnahmeBerichte({ manifest, ausgabeOrdner: opts.out });
    process.stdout.write(`${JSON.stringify({
      status: "OK",
      dateien: erg.dateien,
      befunde: erg.abweichungen.summen,
      felderS21: Object.keys(erg.regelbericht).length,
    }, null, 2)}\n`);
  }
}
