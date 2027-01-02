#!/usr/bin/env node
/* ==========================================================================
   WEBSITE-TARIF-AKTUALISIEREN — Validierte Übergabe von Betreiberauftrag-Werten
   in website/tarife-vorschau.json + website/DIST-SHA256 (mit Dry-Run).

   Erfindet KEINE Werte. Offene Felder aus CENTRIC-Betreiberauftrag-2026-12-19.md
   (Business/Pro, Zusatz-Planer, Standortstaffel, Jahresvorauszahlung-%) werden
   fail-closed abgewiesen, solange sie fehlen, null sind oder Platzhalter tragen.

   Hinweis: website/preise.json bleibt an server/lib/preise.mjs gebunden und wird
   von diesem Skript NICHT umgangen. Nach Übernahme in server/lib/preise.mjs
   separat `node werkzeug/website-preise.mjs` ausführen.

   Aufruf:
     node werkzeug/website-tarif-aktualisieren.mjs --pruefen
     node werkzeug/website-tarif-aktualisieren.mjs --eingabe <pfad.json> [--dry-run]
     node werkzeug/website-tarif-aktualisieren.mjs --eingabe <pfad.json> --anwenden [--dist-modus=standard|vorschau]
   Optionen:
     --ziel-website <pfad>              Abweichender website/-Ordner (z. B. für Tests)
     --dist-modus=standard|vorschau     Modus für DIST-SHA256 bei --anwenden (Standard: standard)
     --basis-enterprise-ueberschreiben  Erlaubt Abweichung von bestätigtem Basis/Enterprise-Kern
     --json                             Maschinenlesbare JSON-Ausgabe
   ========================================================================== */
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HIER = path.dirname(fileURLToPath(import.meta.url));
export const STANDARD_WEBSITE = path.join(HIER, "..", "website");

/** Verbindlich bestätigter Kern aus der PREISARCHITEKTUR 2027 (Preisversion 2026-12-21). */
export const BESTAETIGT_KERN = Object.freeze({
  basis: Object.freeze({
    id: "basis", name: "Basis", grund: 89, standorte: 1, aktiveMaMax: 50,
    planerInklusive: 2, betriebsleiterInklusive: 1, paketeInklusive: 0,
  }),
  enterprise: Object.freeze({
    id: "enterprise", name: "Enterprise", grund: 599, standorte: 4, aktiveMaMax: 300,
    planerInklusive: 6, betriebsleiterInklusive: 1, paketeInklusive: 2,
  }),
});

export const OFFENE_DRIVE_FELDER = Object.freeze([
  "pro.grund",
  "pro.standorte",
  "pro.aktiveMaMax",
  "pro.planerInklusive",
  "pro.betriebsleiterInklusive",
  "zusatzPlanerNetto",
  "standortStaffel",
  "jahresvorauszahlungProzent",
]);

const PLATZHALTER_MUSTER = /(?:^|[^a-z0-9äöüß])(todo|tbd|platzhalter|placeholder|offen|entwurf|dummy|example|beispiel|muster|xxx)(?:$|[^a-z0-9äöüß])/i;
const ISO_DATUM = /^\d{4}-\d{2}-\d{2}$/;
const SECRET_MUSTER = [
  { name: "see-webp", re: /see-[a-z0-9_-]*\.webp/i },
  { name: "lokaler-pfad-unix", re: /\/home\/[^\s"'<>]+/ },
  { name: "lokaler-pfad-win", re: /[A-Za-z]:\\\\[^\s"'<>]+/ },
  { name: "github-token", re: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/ },
  { name: "api-key", re: /\bsk-[A-Za-z0-9_-]{16,}\b/ },
  { name: "google-api-key", re: /\bAIza[0-9A-Za-z_-]{20,}\b/ },
  { name: "aws-key", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: "bearer-token", re: /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/i },
  { name: "private-key", re: /BEGIN [A-Z0-9 ]*PRIVATE KEY/ },
];

const istEchteZahl = (v) => typeof v === "number" && Number.isFinite(v);
const istPosZahl = (v) => istEchteZahl(v) && v > 0;
const istNichtNegZahl = (v) => istEchteZahl(v) && v >= 0;
const istPosGanz = (v) => Number.isInteger(v) && v > 0;
const istNichtNegGanz = (v) => Number.isInteger(v) && v >= 0;

function istSaubererText(v) {
  return typeof v === "string" && v.trim().length > 0 && !PLATZHALTER_MUSTER.test(v);
}

function pruefeTarif(obj, feld, fehler) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    fehler.push(`${feld}: Objekt fehlt`);
    return;
  }
  if (!istPosZahl(obj.grund)) fehler.push(`${feld}.grund: positive endliche Zahl erforderlich`);
  if (!istPosGanz(obj.standorte)) fehler.push(`${feld}.standorte: positive Ganzzahl erforderlich`);
  if (!istPosGanz(obj.aktiveMaMax)) fehler.push(`${feld}.aktiveMaMax: positive Ganzzahl erforderlich`);
  if (!istPosGanz(obj.planerInklusive)) fehler.push(`${feld}.planerInklusive: positive Ganzzahl erforderlich`);
  if (!istNichtNegGanz(obj.betriebsleiterInklusive)) {
    fehler.push(`${feld}.betriebsleiterInklusive: Ganzzahl >= 0 erforderlich`);
  }
  if (!istNichtNegGanz(obj.paketeInklusive)) {
    fehler.push(`${feld}.paketeInklusive: Ganzzahl >= 0 erforderlich`);
  }
  if (obj.hinweis !== undefined && obj.hinweis !== "" && PLATZHALTER_MUSTER.test(String(obj.hinweis))) {
    fehler.push(`${feld}.hinweis: enthält Platzhalter/Offen-Markierung`);
  }
}

/** Validiert die Übergabe-Daten (streng, fail-closed). Gibt { ok, fehler, normalisiert } zurück. */
export function validiereTarifUebergabe(eingabe, { basisEnterpriseUeberschreiben = false } = {}) {
  const fehler = [];
  if (!eingabe || typeof eingabe !== "object" || Array.isArray(eingabe)) {
    return { ok: false, fehler: ["Eingabe muss ein JSON-Objekt sein"], normalisiert: null };
  }

  if (!istSaubererText(eingabe.quelle)) {
    fehler.push("quelle: eindeutige Quellenangabe ohne Platzhalter erforderlich (z. B. CENTRIC-Betreiberauftrag-2026-12-19.md)");
  }
  if (typeof eingabe.bestaetigtAm !== "string" || !ISO_DATUM.test(eingabe.bestaetigtAm)) {
    fehler.push("bestaetigtAm: ISO-Datum YYYY-MM-DD erforderlich");
  }
  if (eingabe.buchungAktiv !== false || (eingabe.buchung_aktiv !== undefined && eingabe.buchung_aktiv !== false)) {
    fehler.push("buchungAktiv/buchung_aktiv: muss explizit false sein (kostenpflichtige Online-Buchung ist deaktiviert)");
  }

  const basis = eingabe.basis ? { ...BESTAETIGT_KERN.basis, ...eingabe.basis } : { ...BESTAETIGT_KERN.basis };
  const enterprise = eingabe.enterprise ? { ...BESTAETIGT_KERN.enterprise, ...eingabe.enterprise } : { ...BESTAETIGT_KERN.enterprise };
  const pro = eingabe.pro;

  pruefeTarif(basis, "basis", fehler);
  pruefeTarif(pro, "pro", fehler);
  pruefeTarif(enterprise, "enterprise", fehler);

  if (!basisEnterpriseUeberschreiben) {
    for (const [k, soll] of Object.entries(BESTAETIGT_KERN.basis)) {
      if (k !== "id" && k !== "name" && basis[k] !== soll) {
        fehler.push(`basis.${k}: weicht vom bestätigten Wert (${soll}) ab (nur mit --basis-enterprise-ueberschreiben)`);
      }
    }
    for (const [k, soll] of Object.entries(BESTAETIGT_KERN.enterprise)) {
      if (k !== "id" && k !== "name" && enterprise[k] !== soll) {
        fehler.push(`enterprise.${k}: weicht vom bestätigten Wert (${soll}) ab (nur mit --basis-enterprise-ueberschreiben)`);
      }
    }
  }

  if (pro && typeof pro === "object") {
    if (istPosZahl(basis.grund) && istPosZahl(pro.grund) && istPosZahl(enterprise.grund)) {
      if (!(basis.grund < pro.grund && pro.grund < enterprise.grund)) {
        fehler.push("tarife: Monotonie verletzt (erwartet basis.grund < pro.grund < enterprise.grund)");
      }
    }
    if (istPosGanz(basis.aktiveMaMax) && istPosGanz(pro.aktiveMaMax) && istPosGanz(enterprise.aktiveMaMax)) {
      if (!(basis.aktiveMaMax < pro.aktiveMaMax && pro.aktiveMaMax < enterprise.aktiveMaMax)) {
        fehler.push("tarife: Monotonie verletzt (erwartet basis.aktiveMaMax < pro.aktiveMaMax < enterprise.aktiveMaMax)");
      }
    }
    if (istPosGanz(basis.standorte) && istPosGanz(pro.standorte) && istPosGanz(enterprise.standorte)) {
      if (!(basis.standorte <= pro.standorte && pro.standorte <= enterprise.standorte)) {
        fehler.push("tarife: Monotonie verletzt (erwartet basis.standorte <= pro.standorte <= enterprise.standorte)");
      }
    }
    if (istPosGanz(basis.planerInklusive) && istPosGanz(pro.planerInklusive) && istPosGanz(enterprise.planerInklusive)) {
      if (!(basis.planerInklusive <= pro.planerInklusive && pro.planerInklusive <= enterprise.planerInklusive)) {
        fehler.push("tarife: Monotonie verletzt (erwartet basis.planerInklusive <= pro.planerInklusive <= enterprise.planerInklusive)");
      }
    }
  }

  if (!istPosZahl(eingabe.zusatzPlanerNetto)) {
    fehler.push("zusatzPlanerNetto: positive endliche Zahl erforderlich");
  }

  if (!Array.isArray(eingabe.standortStaffel)) {
    fehler.push("standortStaffel: Array erforderlich (leeres Array [] = flacher Zusatzstandort ab 2026-12-21 / keine Standortpauschalen in 2026-12-19)");
  } else if (eingabe.standortStaffel.length === 0 && !["2026-12-19", "2026-12-21", "2026-12-24"].includes(eingabe.preisversion)) {
    fehler.push("standortStaffel: nicht-leeres Array erforderlich (außer in Preisversion 2026-12-19, 2026-12-21 oder 2026-12-24)");
  } else {
    let letztesBis = 0;
    for (let i = 0; i < eingabe.standortStaffel.length; i++) {
      const s = eingabe.standortStaffel[i];
      const istLetzter = i === eingabe.standortStaffel.length - 1;
      if (!s || typeof s !== "object" || Array.isArray(s)) {
        fehler.push(`standortStaffel[${i}]: Objekt erforderlich`);
        continue;
      }
      if (istLetzter) {
        if (s.bis !== null) fehler.push(`standortStaffel[${i}].bis: letzter Eintrag muss null sein`);
      } else {
        if (!istPosGanz(s.bis)) {
          fehler.push(`standortStaffel[${i}].bis: positive Ganzzahl erforderlich`);
        } else if (s.bis <= letztesBis) {
          fehler.push(`standortStaffel[${i}].bis: muss streng aufsteigend sein (> ${letztesBis})`);
        } else {
          letztesBis = s.bis;
        }
      }
      if (!istNichtNegZahl(s.zuschlag)) {
        fehler.push(`standortStaffel[${i}].zuschlag: Zahl >= 0 erforderlich`);
      }
      if (!istSaubererText(s.label)) {
        fehler.push(`standortStaffel[${i}].label: sauberer Text erforderlich`);
      }
    }
  }

  if (!istEchteZahl(eingabe.jahresvorauszahlungProzent)
    || eingabe.jahresvorauszahlungProzent < 0
    || eingabe.jahresvorauszahlungProzent > 50) {
    fehler.push("jahresvorauszahlungProzent: endliche Zahl zwischen 0 und 50 erforderlich (nicht null/fehlend)");
  }

  const buchungHinweis = eingabe.buchungHinweis === undefined
    ? "Kostenpflichtige Online-Buchung ist deaktiviert. Es erfolgt keine verbindliche Online-Bestellung; die Preisangaben dienen der Vorabinformation vor Vertragsschluss."
    : eingabe.buchungHinweis;
  if (!istSaubererText(buchungHinweis)) {
    fehler.push("buchungHinweis: sauberer Text erforderlich");
  }

  const grosskundenHinweis = eingabe.grosskundenHinweis === undefined
    ? `Ab mehr als ${enterprise.aktiveMaMax} aktiven Mitarbeitenden oder mehr als ${enterprise.standorte} Standorten: individuelles Angebot auf Anfrage.`
    : eingabe.grosskundenHinweis;
  if (!istSaubererText(grosskundenHinweis)) {
    fehler.push("grosskundenHinweis: sauberer Text erforderlich");
  }

  if (fehler.length > 0) return { ok: false, fehler, normalisiert: null };

  const jvPct = eingabe.jahresvorauszahlungProzent;
  const jvHinweis = jvPct === 0
    ? "Jahresvorauszahlung: kein pauschaler Nachlass (0 %, bestätigt)."
    : `${String(jvPct).replace(".", ",")} % Nachlass bei Jahresvorauszahlung (bestätigt).`;

  const normalisiert = {
    _hinweis: `Bestätigte Tarifstruktur-Vorschau aus ${eingabe.quelle.trim()} (Stand ${eingabe.bestaetigtAm}). `
      + "Aktiv mit CENTRIC_TARIFVORSCHAU=1 bzw. --tarifvorschau. "
      + "Die aktive Preisquelle website/preise.json wird über server/lib/preise.mjs und node werkzeug/website-preise.mjs gepflegt.",
    status: "bestaetigt",
    quelle: eingabe.quelle.trim(),
    bestaetigtAm: eingabe.bestaetigtAm,
    buchungAktiv: false,
    buchungHinweis: buchungHinweis.trim(),
    tarife: [
      {
        id: "basis",
        name: "Basis",
        grund: basis.grund,
        preisStatus: "bestaetigt",
        standorte: basis.standorte,
        aktiveMaMax: basis.aktiveMaMax,
        planerInklusive: basis.planerInklusive,
        betriebsleiterInklusive: basis.betriebsleiterInklusive,
        paketeInklusive: basis.paketeInklusive,
        hinweis: basis.hinweis ? String(basis.hinweis).trim() : "",
      },
      {
        id: "pro",
        name: "Business",
        grund: pro.grund,
        preisStatus: "bestaetigt",
        standorte: pro.standorte,
        aktiveMaMax: pro.aktiveMaMax,
        planerInklusive: pro.planerInklusive,
        betriebsleiterInklusive: pro.betriebsleiterInklusive,
        paketeInklusive: pro.paketeInklusive,
        hinweis: pro.hinweis ? String(pro.hinweis).trim() : "",
      },
      {
        id: "enterprise",
        name: "Enterprise",
        grund: enterprise.grund,
        preisStatus: "bestaetigt",
        standorte: enterprise.standorte,
        aktiveMaMax: enterprise.aktiveMaMax,
        planerInklusive: enterprise.planerInklusive,
        betriebsleiterInklusive: enterprise.betriebsleiterInklusive,
        paketeInklusive: enterprise.paketeInklusive,
        hinweis: enterprise.hinweis ? String(enterprise.hinweis).trim() : "",
      },
    ],
    zusatzPlanerNetto: eingabe.zusatzPlanerNetto,
    standortStaffel: eingabe.standortStaffel.map((s) => ({
      bis: s.bis,
      zuschlag: s.zuschlag,
      label: s.label.trim(),
    })),
    jahresvorauszahlungProzent: jvPct,
    jahresvorauszahlungHinweis: jvHinweis,
    grosskundenHinweis: grosskundenHinweis.trim(),
  };

  return { ok: true, fehler: [], normalisiert };
}

function findePython() {
  for (const k of [process.env.WEBSITE_PYTHON, "python3", "python"].filter(Boolean)) {
    const r = spawnSync(k, ["-c", "import sys; sys.exit(0 if sys.version_info[0] == 3 else 1)"], { encoding: "utf8" });
    if (r.status === 0) return k;
  }
  throw new Error("Python 3 nicht gefunden (WEBSITE_PYTHON setzen).");
}

function alleDateien(wurzel) {
  const aus = [];
  const geh = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) geh(p);
      else aus.push(p);
    }
  };
  geh(wurzel);
  return aus.map((p) => path.relative(wurzel, p).split(path.sep).join("/")).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function sha256Datei(pfad) {
  return createHash("sha256").update(readFileSync(pfad)).digest("hex");
}

export function berechneDistShaText(distDir) {
  return `${alleDateien(distDir).map((rel) => `${sha256Datei(path.join(distDir, rel))}  ${rel}`).join("\n")}\n`;
}

export function pruefeDistSauber(distDir) {
  const funde = [];
  const dateien = alleDateien(distDir);
  for (const rel of dateien) {
    if (/see-[a-z0-9_-]*\.webp/i.test(rel)) funde.push(`${rel}: unerlaubte Datei (see-webp)`);
    const voll = path.join(distDir, rel);
    if (/\.(html|css|js|xml|txt|svg|json)$/i.test(rel)) {
      const txt = readFileSync(voll, "utf8");
      for (const m of SECRET_MUSTER) {
        if (m.re.test(txt)) funde.push(`${rel}: unerlaubtes Muster (${m.name})`);
      }
    }
  }
  return { dateien: dateien.length, funde };
}

function baueWebsite(websiteDir, outDir, { vorschau = false } = {}) {
  const py = findePython();
  const env = { ...process.env, CENTRIC_OUT: outDir, PYTHONDONTWRITEBYTECODE: "1" };
  delete env.CENTRIC_APP;
  delete env.CENTRIC_WEBSITE;
  if (vorschau) env.CENTRIC_TARIFVORSCHAU = "1";
  else delete env.CENTRIC_TARIFVORSCHAU;
  const r = spawnSync(py, ["-B", "-I", path.join(websiteDir, "build.py")], { env, cwd: tmpdir(), encoding: "utf8" });
  if (r.status !== 0) {
    throw new Error(`website/build.py fehlgeschlagen (rc=${r.status}): ${r.stderr || r.stdout}`);
  }
}

export function ermittleOffeneFelder(tarifeVorschau) {
  const offen = [];
  const pro = (tarifeVorschau?.tarife || []).find((t) => t.id === "pro");
  if (!pro || pro.preisStatus !== "bestaetigt") offen.push("pro.grund");
  for (const f of ["standorte", "aktiveMaMax", "planerInklusive", "betriebsleiterInklusive"]) {
    if (!pro || pro[f] === null || pro[f] === undefined) offen.push(`pro.${f}`);
  }
  if (!istPosZahl(tarifeVorschau?.zusatzPlanerNetto)) offen.push("zusatzPlanerNetto");
  const ohneStaffelGueltig = ["2026-12-19", "2026-12-21", "2026-12-24"].includes(tarifeVorschau?.preisversion)
    && Array.isArray(tarifeVorschau?.standortStaffel) && tarifeVorschau.standortStaffel.length === 0;
  if (!Array.isArray(tarifeVorschau?.standortStaffel) || (tarifeVorschau.standortStaffel.length === 0 && !ohneStaffelGueltig)) {
    offen.push("standortStaffel");
  }
  if (!istEchteZahl(tarifeVorschau?.jahresvorauszahlungProzent)) offen.push("jahresvorauszahlungProzent");
  return offen;
}

/** Führt einen isolierten Dry-Run (standard + vorschau) in Temp-Verzeichnissen durch. */
export function trockenePruefung({ websiteDir = STANDARD_WEBSITE, kandidatVorschau = null } = {}) {
  const arbeits = mkdtempSync(path.join(tmpdir(), "centric-tarif-dry-"));
  try {
    const qDir = path.join(arbeits, "website");
    cpSync(websiteDir, qDir, { recursive: true });
    if (kandidatVorschau) {
      writeFileSync(path.join(qDir, "tarife-vorschau.json"), `${JSON.stringify(kandidatVorschau, null, 2)}\n`, "utf8");
    }
    const distStd = path.join(arbeits, "dist-std");
    const distVor = path.join(arbeits, "dist-vor");
    baueWebsite(qDir, distStd, { vorschau: false });
    baueWebsite(qDir, distVor, { vorschau: true });

    const sauberStd = pruefeDistSauber(distStd);
    const sauberVor = pruefeDistSauber(distVor);
    const distShaStd = berechneDistShaText(distStd);
    const distShaVor = berechneDistShaText(distVor);
    const istListePfad = path.join(websiteDir, "DIST-SHA256");
    const istListe = existsSync(istListePfad) ? readFileSync(istListePfad, "utf8") : "";
    const preiseHtmlVor = readFileSync(path.join(distVor, "preise.html"), "utf8");

    const vorschauJson = kandidatVorschau || JSON.parse(readFileSync(path.join(qDir, "tarife-vorschau.json"), "utf8"));
    const offen = ermittleOffeneFelder(vorschauJson);
    const funde = [...sauberStd.funde, ...sauberVor.funde];

    return {
      ok: funde.length === 0 && (kandidatVorschau ? true : distShaStd === istListe),
      dateienStd: sauberStd.dateien,
      dateienVor: sauberVor.dateien,
      distShaStdGleich: distShaStd === istListe,
      distShaStd,
      distShaVor,
      vorschauAktivImHtml: preiseHtmlVor.includes('id="tarifstruktur-vorschau"'),
      buchungAktiv: vorschauJson.buchungAktiv !== false
        || (vorschauJson.buchung_aktiv !== undefined && vorschauJson.buchung_aktiv !== false),
      offeneFelder: offen,
      funde,
    };
  } finally {
    rmSync(arbeits, { recursive: true, force: true });
  }
}

function parseArgs(argv) {
  const opts = {
    pruefen: false,
    anwenden: false,
    dryRun: false,
    eingabe: null,
    zielWebsite: STANDARD_WEBSITE,
    distModus: "standard",
    basisEnterpriseUeberschreiben: false,
    json: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--pruefen") opts.pruefen = true;
    else if (a === "--anwenden") opts.anwenden = true;
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--json") opts.json = true;
    else if (a === "--basis-enterprise-ueberschreiben") opts.basisEnterpriseUeberschreiben = true;
    else if (a === "--eingabe") opts.eingabe = argv[++i] ?? null;
    else if (a.startsWith("--eingabe=")) opts.eingabe = a.slice("--eingabe=".length);
    else if (a === "--ziel-website") opts.zielWebsite = path.resolve(argv[++i] ?? "");
    else if (a.startsWith("--ziel-website=")) opts.zielWebsite = path.resolve(a.slice("--ziel-website=".length));
    else if (a.startsWith("--dist-modus=")) opts.distModus = a.slice("--dist-modus=".length);
    else throw new Error(`Unbekannte Option: ${a}`);
  }
  if (!["standard", "vorschau"].includes(opts.distModus)) {
    throw new Error(`Ungültiger --dist-modus: ${opts.distModus} (erlaubt: standard, vorschau)`);
  }
  if (opts.anwenden && opts.dryRun) {
    throw new Error("--anwenden und --dry-run schließen sich aus.");
  }
  if (opts.anwenden && !opts.eingabe) {
    throw new Error("--anwenden erfordert --eingabe <pfad.json>.");
  }
  return opts;
}

function druckeErgebnis(obj, alsJson) {
  if (alsJson) console.log(JSON.stringify(obj, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.pruefen && !opts.eingabe) {
      const r = trockenePruefung({ websiteDir: opts.zielWebsite });
      if (opts.json) {
        druckeErgebnis({ modus: "pruefen", ...r }, true);
      } else {
        console.log(`Dry-Run Website: ${r.ok ? "OK" : "FEHLER"} (std=${r.dateienStd}, vorschau=${r.dateienVor})`);
        console.log(`DIST-SHA256 (standard): ${r.distShaStdGleich ? "stimmt überein" : "WEICHT AB"}`);
        console.log(`Tarifvorschau im HTML: ${r.vorschauAktivImHtml ? "aktiv" : "FEHLT"}`);
        console.log(`Online-Buchung aktiv: ${r.buchungAktiv ? "JA (UNZULÄSSIG)" : "nein (deaktiviert)"}`);
        console.log(`Funde (see-webp/Secrets/lokale Pfade): ${r.funde.length}`);
        console.log(`Offene Drive-Felder (${r.offeneFelder.length}): ${r.offeneFelder.join(", ") || "keine"}`);
      }
      if (!r.ok || r.buchungAktiv || !r.vorschauAktivImHtml) process.exit(1);
      process.exit(0);
    }

    if (!opts.eingabe) {
      throw new Error("Bitte --pruefen oder --eingabe <pfad.json> angeben.");
    }

    const roh = JSON.parse(readFileSync(path.resolve(opts.eingabe), "utf8"));
    const v = validiereTarifUebergabe(roh, {
      basisEnterpriseUeberschreiben: opts.basisEnterpriseUeberschreiben,
    });
    if (!v.ok) {
      if (opts.json) druckeErgebnis({ ok: false, fehler: v.fehler }, true);
      else {
        console.error("Validierung fehlgeschlagen (fail-closed):");
        for (const f of v.fehler) console.error(`  - ${f}`);
      }
      process.exit(1);
    }

    const probe = trockenePruefung({ websiteDir: opts.zielWebsite, kandidatVorschau: v.normalisiert });
    if (!probe.ok || probe.buchungAktiv || !probe.vorschauAktivImHtml) {
      if (opts.json) druckeErgebnis({ ok: false, probe }, true);
      else console.error("Dry-Run fehlgeschlagen:", probe.funde.join("; ") || "Vorschau fehlt oder Buchung aktiv");
      process.exit(1);
    }

    if (!opts.anwenden) {
      if (opts.json) {
        druckeErgebnis({ modus: "dry-run", ...probe }, true);
      } else {
        console.log(`Dry-Run OK (keine Repo-Dateien geändert): std=${probe.dateienStd}, vorschau=${probe.dateienVor}, Funde=0`);
        console.log(`DIST-SHA256 Kandidat (${opts.distModus}) bereit.`);
        console.log("Zum Übernehmen erneut mit --anwenden ausführen.");
      }
      process.exit(0);
    }

    const vorschauZiel = path.join(opts.zielWebsite, "tarife-vorschau.json");
    const distZiel = path.join(opts.zielWebsite, "DIST-SHA256");
    writeFileSync(vorschauZiel, `${JSON.stringify(v.normalisiert, null, 2)}\n`, "utf8");
    const neuerDistSha = opts.distModus === "vorschau" ? probe.distShaVor : probe.distShaStd;
    writeFileSync(distZiel, neuerDistSha, "utf8");

    if (opts.json) {
      druckeErgebnis({
        modus: "anwenden",
        ok: true,
        distModus: opts.distModus,
        tarifeVorschau: vorschauZiel,
        distSha256: distZiel,
        dateien: opts.distModus === "vorschau" ? probe.dateienVor : probe.dateienStd,
        hinweis: "Jetzt server/lib/preise.mjs (PREISVERSION_2027) nachziehen und `node werkzeug/website-preise.mjs` ausführen.",
      }, true);
    } else {
      console.log(`Übernommen: ${path.relative(process.cwd(), vorschauZiel)} + ${path.relative(process.cwd(), distZiel)} (${opts.distModus})`);
      console.log("Nächster Schritt: server/lib/preise.mjs aktualisieren und `node werkzeug/website-preise.mjs` ausführen.");
    }
  } catch (err) {
    console.error(`FEHLER: ${err.message}`);
    process.exit(1);
  }
}
