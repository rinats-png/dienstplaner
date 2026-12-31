#!/usr/bin/env node
/* ==========================================================================
   PRE-PUSH-DIFF-PRUEFEN — diff-bewusste lokale Vorprüfung vor dem Push

     npm run pruefung:vor-push
     node werkzeug/ci/pre-push-diff-pruefen.mjs [--base <ref>] [--nur-listen] [--mit-e2e] [--voll]

   Wählt anhand der geänderten Dateien (git diff <base>...HEAD + staged +
   unstaged + neue Dateien) gezielt NUR die betroffenen vorhandenen
   Prüfwerkzeuge aus — ohne neue allgemeine Pflicht-Prüfkette und ohne
   irgendeine bestehende Prüfung abzuschwächen.

   Standard-Basis: origin/liefer/folge (Fallback: HEAD~1, falls nicht lokal
   vorhanden). Browser-Regressionsprüfungen (E2E) werden standardmäßig nur
   als konkreter Vorschlag ausgegeben, damit der schnelle Standardlauf unter
   30 s bleibt; mit --mit-e2e laufen sie direkt mit ihrer zugehörigen
   Playwright-Konfiguration.

   Wichtig: Diese lokale Vorprüfung ersetzt NICHT die verbindliche GitHub-CI
   (.github/workflows/pruefung.yml).

   Rückgabe: 0 bestanden (oder --nur-listen) · 1 mindestens eine Prüfung rot
             · 2 Aufruf- oder Git-Fehler.
   ========================================================================== */
import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EIGENSERVER_DATEIEN, EINZELCONFIG_EINTRAEGE } from "../../e2e/eigenserver.mjs";

const WURZEL_STANDARD = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DEFAULT_BASE = "origin/liefer/folge";
const FALLBACK_BASE = "HEAD~1";
const REF_RE = /^[\w./~^@{}-]+$/;
const LINTBAR_RE = /\.(?:m?js|cjs|jsx)$/;
const LINT_TEILMENGE = 40;

/* Wie BETRIEBSDATEIEN in werkzeug/inventur-konsole-bauen.mjs. */
const INVENTUR_BETRIEBSDATEIEN = new Set([
  "deploy/FREIGEGEBENE-IMAGES.md",
  "deploy/abschalten.sh",
  "deploy/compose.yml",
  "deploy/deploy-abgleich.mjs",
  "deploy/deploy-smoke.mjs",
  "deploy/deploy.sh",
  "deploy/digest-pruefen.sh",
  "deploy/freigabe-lib.sh",
  "deploy/ruecksprung.sh",
]);

const QUERSCHNITT_DATEIEN = new Set([
  "src/App.jsx",
  "src/ringregler.jsx",
  "src/ansichten/handbuch.jsx",
  "src/ansichten/kommandoleiste.jsx",
  "src/ansichten/tourleiste.jsx",
  "src/ansichten/schrittleiste.jsx",
  "src/ansichten/AltplanUploadPanel.jsx",
  "src/ansichten/BranchenregelwerkeEditor.jsx",
  "src/ansichten/rueckmeldungen.jsx",
  "src/ansichten/monatsklaerung.jsx",
  "src/ansichten/hilfe.jsx",
  "src/ansichten/hilfe-frage.jsx",
  "pruefungen/surge-w46-app-nachtrag.mjs",
  "pruefungen/v4-querschnitt-diagnose.mjs",
  "werkzeug/v4-inventar.mjs",
]);

const RELEASE_SCHALTER_TESTS = [
  "pruefungen/w68-auslieferung-schalter.test.js",
  "pruefungen/w113-auslieferung.test.js",
  "pruefungen/haertung-produktion-1112.test.js",
  "pruefungen/push-1-betriebszustaende.test.js",
  "pruefungen/w-inc-schalter.test.js",
  "pruefungen/w26-w01-schalter-matrix.test.js",
  "pruefungen/fb1-03-ausfallkette-schalter.test.js",
];

const RECHTSTEXT_TESTS = [
  "pruefungen/rechtstexte.test.js",
  "pruefungen/rechtstexte-entwurf.test.js",
  "pruefungen/rechtstexte-anzeige.test.js",
];

const DOKU_TESTS = [
  "pruefungen/doku.test.js",
  "pruefungen/drift-sicherheit.test.js",
  "pruefungen/drift-regelwerk.test.js",
  "pruefungen/drift-wiederherstellung.test.js",
  "pruefungen/oeffentliche-angaben.test.js",
];

const EINZELCONFIG_BY_DATEI = new Map(
  EINZELCONFIG_EINTRAEGE.map((e) => [`e2e/${e.datei}`, e]),
);
const EIGENSERVER_SET = new Set(EIGENSERVER_DATEIEN.map((d) => `e2e/${d}`));

const E2E_REGELN = [
  {
    name: "Crystal-Anträge",
    test: (f) => f.startsWith("src/crystal15/") || /Antragsglas/i.test(f),
    specs: ["e2e/crystal-antraege.spec.mjs", "e2e/crystal-antraege-dunkel.spec.mjs"],
  },
  {
    name: "App-Schale / Hauptansichten",
    test: (f) => f === "src/App.jsx" || f.startsWith("src/ui/rahmen") || f.startsWith("src/gestalt/rahmen"),
    specs: ["e2e/crystal-schale.spec.mjs", "e2e/a11y-hauptansichten.spec.mjs"],
  },
  {
    name: "Monatsplan / Personal",
    test: (f) => f.startsWith("src/ansichten/monatsplan") || f.startsWith("src/ansichten/personal"),
    specs: ["e2e/hauptfunktionen-personal-plan.spec.mjs"],
  },
  {
    name: "Zeiterfassung / Stempeln",
    test: (f) => f.startsWith("src/ansichten/stempel") || f.startsWith("server/lib/zeiterfassung") || f.startsWith("server/lib/stempel"),
    specs: ["e2e/hauptfunktionen-zeit-abrechnung.spec.mjs"],
  },
  {
    name: "Import / Altplan",
    test: (f) => f.startsWith("src/ansichten/import") || f === "src/ansichten/AltplanUploadPanel.jsx" || f.startsWith("server/lib/import"),
    specs: ["e2e/hauptfunktionen-import.spec.mjs", "e2e/import-datei.spec.mjs"],
  },
  {
    name: "Betreiberkonsole",
    test: (f) => f.startsWith("src/ansichten/betreiber"),
    specs: ["e2e/s24-21-betreiberkonsole-e2e.spec.mjs"],
  },
  {
    name: "Schnellsuche / Dialogfokus / Tastatur",
    test: (f) => f.startsWith("src/ansichten/kommandoleiste") || f === "src/ui/dialogfokus.js" || f.startsWith("src/ansichten/tourleiste"),
    specs: ["e2e/s24-23-a11y-tastatur-fokus.spec.mjs"],
  },
  {
    name: "Mobil / Geräte",
    test: (f) => f.startsWith("src/ansichten/mobil") || f === "src/ui/geraete.js",
    specs: ["e2e/s24-20-mobil-kernablaeufe.spec.mjs"],
  },
  {
    name: "Branchenmodule",
    test: (f) => f.startsWith("src/ansichten/branchen") || f === "src/ansichten/BranchenregelwerkeEditor.jsx" || f.startsWith("src/module/"),
    specs: ["e2e/branchenmodule-ablauf.spec.mjs"],
  },
  {
    name: "Ausfallkette (P0-C)",
    test: (f) => /ausfallkette/i.test(f),
    specs: ["e2e/p0c-ausfallkette-e2e.spec.mjs"],
  },
  {
    name: "Design-Tokens / WCAG / Dunkelmodus",
    test: (f) => f.startsWith("src/v4/") || f === "src/gestalt/stil.js",
    specs: ["e2e/wcag-matrix.spec.mjs", "e2e/wcag-textabstand.spec.mjs", "e2e/dunkel-flaechen.spec.mjs"],
  },
  {
    name: "Website",
    test: (f) => f.startsWith("website/"),
    specs: ["e2e/website-pruefsatz.spec.mjs"],
  },
];

/** Argumente strikt parsen; unbekannte Optionen brechen mit Fehler ab. */
export function parseArgs(argv) {
  const opts = { base: null, nurListen: false, mitE2e: false, voll: false, hilfe: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--base") {
      const wert = argv[i + 1];
      if (!wert || wert.startsWith("-")) throw new Error("--base erfordert eine Git-Referenz.");
      if (!REF_RE.test(wert)) throw new Error(`Ungültige Git-Referenz für --base: ${wert}`);
      opts.base = wert;
      i += 1;
    } else if (a === "--nur-listen") {
      opts.nurListen = true;
    } else if (a === "--mit-e2e") {
      opts.mitE2e = true;
    } else if (a === "--voll") {
      opts.voll = true;
    } else if (a === "--hilfe" || a === "-h") {
      opts.hilfe = true;
    } else {
      throw new Error(`Unbekannte Option: ${a}`);
    }
  }
  return opts;
}

/** Git-Befehl ausführen (immer mit gc.auto=0). */
function gitAusfuehren(args, cwd) {
  return execFileSync("git", ["-c", "gc.auto=0", ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
}

function refExistiert(ref, cwd) {
  try {
    execFileSync("git", ["-c", "gc.auto=0", "rev-parse", "--verify", "--quiet", `${ref}^{commit}`], {
      cwd,
      stdio: "ignore",
    });
    return true;
  } catch {
    return false;
  }
}

/** Ermittelt die Vergleichsbasis: explizites --base, sonst origin/liefer/folge, sonst HEAD~1. */
export function ermittleBasis(gewuenscht, { cwd = WURZEL_STANDARD, existiert = (r) => refExistiert(r, cwd) } = {}) {
  if (gewuenscht) {
    if (!existiert(gewuenscht)) throw new Error(`Basis-Referenz nicht gefunden: ${gewuenscht}`);
    return { ref: gewuenscht, hinweis: null };
  }
  if (existiert(DEFAULT_BASE)) return { ref: DEFAULT_BASE, hinweis: null };
  if (existiert(FALLBACK_BASE)) {
    return { ref: FALLBACK_BASE, hinweis: `${DEFAULT_BASE} lokal nicht vorhanden — Fallback auf ${FALLBACK_BASE}.` };
  }
  throw new Error(`Weder ${DEFAULT_BASE} noch ${FALLBACK_BASE} gefunden (git fetch origin?).`);
}

function nulListe(text) {
  return String(text || "")
    .split("\0")
    .map((x) => x.replace(/\\/g, "/").trim())
    .filter(Boolean);
}

/** Sammelt geänderte Dateien aus <base>...HEAD, staged, unstaged und neuen Dateien. */
export function geaenderteDateienSammeln(baseRef, cwd = WURZEL_STANDARD) {
  const ergebnis = new Set();
  const quellen = [
    ["diff", "--name-only", "-z", `${baseRef}...HEAD`],
    ["diff", "--name-only", "-z", "--cached"],
    ["diff", "--name-only", "-z"],
    ["ls-files", "--others", "--exclude-standard", "-z"],
  ];
  for (const args of quellen) {
    for (const d of nulListe(gitAusfuehren(args, cwd))) ergebnis.add(d);
  }
  return [...ergebnis].sort();
}

/** Baut den ausführbaren Playwright-Befehl für eine Spec-Datei. */
export function e2eBefehlFuerSpec(spec) {
  const einzel = EINZELCONFIG_BY_DATEI.get(spec);
  if (einzel) {
    return ["npx", "playwright", "test", "--config", einzel.config, "--workers=1"];
  }
  if (EIGENSERVER_SET.has(spec)) {
    return ["npx", "playwright", "test", "--config", "playwright.eigenserver.config.mjs", spec];
  }
  if (spec === "e2e/website-pruefsatz.spec.mjs" || spec === "e2e/website-kontakt-fachablauf.spec.mjs") {
    return ["npx", "playwright", "test", "--config", "playwright.website.config.mjs", spec];
  }
  if (spec === "e2e/hl07-einrichtungszugriff-sicherheit.spec.mjs") {
    return ["npx", "playwright", "test", "--config", "playwright.hl07.config.mjs", "--workers=1"];
  }
  if (spec === "e2e/wcag-matrix.spec.mjs") {
    return ["npx", "playwright", "test", "e2e/wcag-matrix.spec.mjs", "--project=1024x768"];
  }
  return ["npx", "playwright", "test", spec];
}

/** Ermittelt betroffene Playwright-E2E-Specs ohne Duplikate. */
export function ermittleE2eVorschlaege(dateien, existsFn = () => true) {
  const gruende = new Map();
  const merken = (spec, grund) => {
    if (!existsFn(spec)) return;
    if (!gruende.has(spec)) gruende.set(spec, new Set());
    gruende.get(spec).add(grund);
  };
  for (const d of dateien) {
    if (/^e2e\/.+\.spec\.mjs$/.test(d)) merken(d, "direkt geändert");
    for (const r of E2E_REGELN) {
      if (r.test(d)) {
        for (const s of r.specs) merken(s, r.name);
      }
    }
  }
  return [...gruende.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([spec, g]) => ({
      spec,
      grund: [...g].join(", "),
      befehl: e2eBefehlFuerSpec(spec),
    }));
}

/** Ordnet geänderte Pfade deterministisch den vorhandenen lokalen Prüfwerkzeugen zu. */
export function planePruefungen({
  dateien = [],
  voll = false,
  mitE2e = false,
  existsFn = (rel) => existsSync(path.join(WURZEL_STANDARD, rel)),
} = {}) {
  const liste = [...new Set(dateien.map((d) => String(d).replace(/\\/g, "/").trim()).filter(Boolean))].sort();
  const hat = (fn) => voll || liste.some(fn);
  const schritte = [];
  const hinweise = [];
  const abgedeckteVitest = new Set();

  const fuegeHinzu = (id, name, befehl, grund, vitestDateien = []) => {
    for (const v of vitestDateien) abgedeckteVitest.add(v);
    schritte.push({ id, name, befehl, grund, blockierend: true });
  };

  /* 1. ESLint */
  const lintDateien = liste.filter((f) => LINTBAR_RE.test(f) && existsFn(f));
  if (voll) {
    fuegeHinzu("lint", "ESLint (gesamt)", ["npm", "run", "lint"], "--voll");
  } else if (lintDateien.length > 0) {
    for (let i = 0; i < lintDateien.length; i += LINT_TEILMENGE) {
      const teil = lintDateien.slice(i, i + LINT_TEILMENGE);
      const suffix = lintDateien.length > LINT_TEILMENGE ? ` (Teil ${Math.floor(i / LINT_TEILMENGE) + 1})` : "";
      fuegeHinzu(`lint-${i}`, `ESLint (${teil.length} geänderte Datei(en))${suffix}`, ["npx", "eslint", ...teil], "geänderte JS/MJS/CJS/JSX-Dateien");
    }
  }

  /* 2. Typprüfung (tsc -p jsconfig.json) */
  if (hat((f) => /\.(?:m?js|cjs|jsx)$/.test(f) || f === "jsconfig.json" || f === "package.json")) {
    fuegeHinzu("typen", "Typprüfung (tsc)", ["npm", "run", "pruefung:typen"], voll ? "--voll" : "Quell-/Konfigurationsdateien geändert");
  }

  /* 3. inventur-konsole (generierte Datei + Test) */
  const trifftInventurKonsole = hat((f) =>
    f === "deploy/inventur-konsole.sh"
    || f === "deploy/inventur.sh"
    || f === ".env.example"
    || f === "docs/acc45/INVENTUR-KONSOLE.md"
    || f === "werkzeug/inventur-konsole-bauen.mjs"
    || f === "pruefungen/inventur-konsole.test.js"
    || INVENTUR_BETRIEBSDATEIEN.has(f),
  );
  if (trifftInventurKonsole) {
    fuegeHinzu(
      "inventur-konsole-bau",
      "Generierte Datei: inventur-konsole (--pruefen)",
      ["node", "werkzeug/inventur-konsole-bauen.mjs", "--pruefen"],
      voll ? "--voll" : "inventur-konsole / .env.example / Betriebsskript geändert",
    );
    fuegeHinzu(
      "inventur-konsole-test",
      "Prüfung: inventur-konsole",
      ["npx", "vitest", "run", "pruefungen/inventur-konsole.test.js"],
      voll ? "--voll" : "inventur-konsole / .env.example / Betriebsskript geändert",
      ["pruefungen/inventur-konsole.test.js"],
    );
  }

  /* 4. inventur-install (generierte Datei + Test) */
  const trifftInventurInstall = hat((f) =>
    f === "deploy/inventur-install.sh"
    || f === "deploy/inventur.sh"
    || f === "deploy/inventur-schluessel.pub"
    || f === "werkzeug/inventur-install-bauen.mjs"
    || f === "pruefungen/inventur-install.test.js",
  );
  if (trifftInventurInstall) {
    fuegeHinzu(
      "inventur-install-bau",
      "Generierte Datei: inventur-install (--pruefen)",
      ["node", "werkzeug/inventur-install-bauen.mjs", "--pruefen"],
      voll ? "--voll" : "inventur-install / inventur.sh geändert",
    );
    fuegeHinzu(
      "inventur-install-test",
      "Prüfung: inventur-install",
      ["npx", "vitest", "run", "pruefungen/inventur-install.test.js"],
      voll ? "--voll" : "inventur-install / inventur.sh geändert",
      ["pruefungen/inventur-install.test.js"],
    );
  }

  /* 5. RELEASE-SCHALTER / .env.example / haertung-soll */
  if (hat((f) =>
    f === "docs/acc45/RELEASE-SCHALTER.json"
    || f === "docs/acc45/RELEASE-UNFERTIG.json"
    || f === ".env.example"
    || f === "deploy/haertung-soll.json"
    || f === "server.mjs"
    || f.startsWith("server/lib/schalter")
    || f.startsWith("werkzeug/release-")
    || RELEASE_SCHALTER_TESTS.includes(f),
  )) {
    const tests = RELEASE_SCHALTER_TESTS.filter(existsFn);
    if (tests.length) {
      fuegeHinzu(
        "release-schalter",
        "RELEASE-SCHALTER / .env.example / haertung-soll",
        ["npx", "vitest", "run", ...tests, "--testTimeout=120000"],
        voll ? "--voll" : "Schalter-/Umgebungs-/Härtungsmanifest geändert",
        tests,
      );
    }
  }

  /* 6. V4-3b Querschnitt & NACHTRAG */
  const trifftQuerschnitt = hat((f) =>
    QUERSCHNITT_DATEIEN.has(f)
    || f.startsWith("src/ui/")
    || f.startsWith("src/gestalt/")
    || /^pruefungen\/.*-nachtrag.*\.m?js$/.test(f)
    || f === "pruefungen/v4-3b-querschnitt-1.test.js"
    || f === "pruefungen/v4-3b-querschnitt-2.test.js",
  );
  const trifftV4Bereich = hat((f) =>
    f.startsWith("src/v4/")
    || f === "werkzeug/v4-radiusstufen-basis.mjs"
    || f === "pruefungen/v4-radiusstufen.mjs"
    || f === "pruefungen/fixtures/v4-radiusstufen-basis.json"
    || /^pruefungen\/v4-3b-.*\.test\.js$/.test(f),
  );
  if (trifftV4Bereich && voll) {
    fuegeHinzu(
      "v4-3b-alle",
      "V4-3b (alle Schnitt-Prüfungen)",
      ["npx", "vitest", "run", "pruefungen/v4-3b-querschnitt-1.test.js", "pruefungen/v4-3b-querschnitt-2.test.js", "pruefungen/v4-3b-selbsttest.test.js"],
      "--voll",
      ["pruefungen/v4-3b-querschnitt-1.test.js", "pruefungen/v4-3b-querschnitt-2.test.js", "pruefungen/v4-3b-selbsttest.test.js"],
    );
  } else if (trifftQuerschnitt || (trifftV4Bereich && liste.some((f) => f.startsWith("src/v4/") || f === "pruefungen/v4-radiusstufen.mjs" || f === "pruefungen/fixtures/v4-radiusstufen-basis.json"))) {
    const qsTests = ["pruefungen/v4-3b-querschnitt-1.test.js", "pruefungen/v4-3b-querschnitt-2.test.js"].filter(existsFn);
    if (qsTests.length) {
      fuegeHinzu(
        "v4-3b-querschnitt",
        "V4-3b Querschnitt & NACHTRAG",
        ["npx", "vitest", "run", ...qsTests],
        "UI-/Querschnitts- oder NACHTRAG-Datei geändert",
        qsTests,
      );
    }
  }
  if (hat((f) =>
    f === "pruefungen/fixtures/v4-radiusstufen-basis.json"
    || f === "pruefungen/v4-radiusstufen.mjs"
    || f === "werkzeug/v4-radiusstufen-basis.mjs"
    || f === "werkzeug/v4-inventar.mjs",
  )) {
    fuegeHinzu(
      "v4-radiusbasis",
      "Generierte Datei: v4-radiusstufen-basis (--pruefen)",
      ["node", "werkzeug/v4-radiusstufen-basis.mjs", "--pruefen"],
      voll ? "--voll" : "Radiusstufen-Fixture oder Inventar-Werkzeug geändert",
    );
  }

  /* 7. Website-Preise (generierte Datei) */
  if (hat((f) =>
    f === "website/preise.json"
    || f === "werkzeug/website-preise.mjs"
    || f.startsWith("src/lib/preise")
    || f.startsWith("src/lib/tarif"),
  )) {
    fuegeHinzu(
      "website-preise",
      "Generierte Datei: website/preise.json (--pruefen)",
      ["node", "werkzeug/website-preise.mjs", "--pruefen"],
      voll ? "--voll" : "Preis-/Tarifquelle oder website/preise.json geändert",
    );
  }

  /* 8. CI-Abdeckung & Sammelprüfung */
  const trifftCi = hat((f) =>
    f === "package.json"
    || f === ".github/workflows/pruefung.yml"
    || f === "pruefungen/ci-abdeckung-ausnahmen.json"
    || f === "docs/acc45/CI-ABDECKUNG.md"
    || f === "werkzeug/ci-abdeckung.mjs"
    || f.startsWith("werkzeug/ci/")
    || f === "pruefungen/ci-abdeckung.test.js"
    || f === "pruefungen/ci-aufteilung.test.js"
    || f === "pruefungen/ci-paritaet-mutation.test.js"
    || f === "pruefungen/ci-sharding-paritaet.test.js"
    || f === "pruefungen/pre-push-diff-pruefen.test.js",
  );
  if (trifftCi) {
    fuegeHinzu(
      "ci-abdeckung",
      "CI-Abdeckung & Aufteilung",
      ["node", "werkzeug/ci-abdeckung.mjs"],
      voll ? "--voll" : "package.json, Workflow, CI-Werkzeug oder CI-Abdeckungsdoku geändert",
    );
    fuegeHinzu(
      "ci-abdeckung-tests",
      "Prüfungen: ci-abdeckung & ci-aufteilung",
      ["npx", "vitest", "run", "pruefungen/ci-abdeckung.test.js", "pruefungen/ci-aufteilung.test.js"],
      voll ? "--voll" : "package.json, Workflow, CI-Werkzeug oder CI-Abdeckungsdoku geändert",
      ["pruefungen/ci-abdeckung.test.js", "pruefungen/ci-aufteilung.test.js"],
    );
  }
  if (hat((f) =>
    f === "package.json"
    || f === ".github/workflows/pruefung.yml"
    || f === "pruefungen/sammelpruefung-bekannt.json"
    || f === "werkzeug/sammelpruefung.mjs",
  )) {
    fuegeHinzu(
      "sammelpruefung-trocken",
      "Sammelprüfung (trocken)",
      ["node", "werkzeug/sammelpruefung.mjs", "--trocken"],
      voll ? "--voll" : "package.json, pruefung.yml oder Sammelprüfung geändert",
    );
  }

  /* 9. Testverdrahtung */
  if (hat((f) =>
    f === "package.json"
    || f.startsWith(".github/workflows/")
    || /^pruefungen\/.+\.test\.js$/.test(f)
    || /^pruefungen\/[^/]+\.mjs$/.test(f)
    || f === "pruefungen/verdrahtung-ausnahmen.json"
    || f === "werkzeug/verdrahtung-pruefen.mjs",
  )) {
    fuegeHinzu(
      "verdrahtung",
      "Testverdrahtung (Skript)",
      ["node", "werkzeug/verdrahtung-pruefen.mjs"],
      voll ? "--voll" : "Prüfdatei, package.json oder Workflow geändert",
    );
    fuegeHinzu(
      "verdrahtung-test",
      "Testverdrahtung (Vitest)",
      ["npx", "vitest", "run", "pruefungen/verdrahtung.test.js", "--testTimeout=120000"],
      voll ? "--voll" : "Prüfdatei, package.json oder Workflow geändert",
      ["pruefungen/verdrahtung.test.js"],
    );
  }

  /* 10. Workflow-Sicherheit / Action-Pins */
  if (hat((f) =>
    f.startsWith(".github/workflows/")
    || f === "werkzeug/sicherheit/actions-pins.mjs"
    || f === "pruefungen/actions-pins.test.js"
    || f === "pruefungen/workflow-haertung.test.js",
  )) {
    fuegeHinzu(
      "actions-pins",
      "Action-Pins (Sicherheit)",
      ["node", "werkzeug/sicherheit/actions-pins.mjs"],
      voll ? "--voll" : "Workflow oder Action-Pin-Prüfung geändert",
    );
    fuegeHinzu(
      "workflow-haertung",
      "Workflow-Härtung (Vitest)",
      ["npx", "vitest", "run", "pruefungen/actions-pins.test.js", "pruefungen/workflow-haertung.test.js"],
      voll ? "--voll" : "Workflow oder Action-Pin-Prüfung geändert",
      ["pruefungen/actions-pins.test.js", "pruefungen/workflow-haertung.test.js"],
    );
  }

  /* 11. Dokumentationsverträge (Rechtstexte + Drift) */
  const trifftRechtstexte = hat((f) =>
    f.startsWith("rechtliches/")
    || f === "src/lib/rechtstext-stand.js"
    || f === "src/rechtstexte-anzeige.js"
    || f === "src/rechtstexte.jsx"
    || f === "server/lib/einwilligung.mjs"
    || f === "werkzeug/rechtstext-stand.mjs"
    || RECHTSTEXT_TESTS.includes(f),
  );
  if (trifftRechtstexte) {
    const tests = RECHTSTEXT_TESTS.filter(existsFn);
    if (tests.length) {
      fuegeHinzu(
        "rechtstexte",
        "Rechtstexte-Verträge (Prüfsumme, Entwurf, Anzeige)",
        ["npx", "vitest", "run", ...tests, "--testTimeout=120000"],
        voll ? "--voll" : "Rechtstext oder Rechtstext-Stand geändert",
        tests,
      );
    }
    hinweise.push({
      id: "rechtstext-stand",
      name: "Statusbericht rechtstext-stand (nur Hinweis; Exit 1 solange Rechtsfreigabe offen)",
      befehl: ["node", "werkzeug/rechtstext-stand.mjs"],
      grund: "prüft offene Entwurfsmarken und FREIGEGEBENER_STAND; blockierend sind pruefungen/rechtstexte*.test.js",
    });
  }
  if (hat((f) =>
    f.startsWith("docs/")
    || f === "README.md"
    || f === "deploy/haertung-soll.json"
    || f === ".env.example"
    || f.startsWith("rechtliches/")
    || DOKU_TESTS.includes(f),
  )) {
    const tests = DOKU_TESTS.filter(existsFn);
    if (tests.length) {
      fuegeHinzu(
        "doku",
        "Dokumentations- & Drift-Verträge",
        ["npx", "vitest", "run", ...tests, "--testTimeout=120000"],
        voll ? "--voll" : "Dokumentation, Rechtstext oder Härtungsmanifest geändert",
        tests,
      );
    }
  }

  /* 12. Direkt geänderte Testdateien (ohne Duplikate) */
  const direkteTests = liste.filter(
    (f) => /^pruefungen\/.+\.test\.js$/.test(f) && existsFn(f) && !abgedeckteVitest.has(f),
  );
  if (direkteTests.length > 0) {
    fuegeHinzu(
      "direkte-tests",
      `Direkt geänderte Prüfdatei(en) (${direkteTests.length})`,
      ["npx", "vitest", "run", ...direkteTests],
      "direkt im Diff geändert",
      direkteTests,
    );
  }

  /* 13. Browser-Regressionsprüfungen (Vorschlag, mit --mit-e2e ausführbar) */
  const e2eVorschlaege = ermittleE2eVorschlaege(liste, existsFn);
  if (mitE2e) {
    for (const v of e2eVorschlaege) {
      fuegeHinzu(
        `e2e:${v.spec}`,
        `E2E: ${v.spec}`,
        v.befehl,
        `--mit-e2e (${v.grund})`,
      );
    }
  }

  return { dateien: liste, schritte, hinweise, e2eVorschlaege };
}

/** Quotiert ein einzelnes Argument sicher für Windows `cmd.exe` / `CommandLineToArgvW`. */
export function win32ArgQuoten(arg) {
  const s = String(arg);
  if (/[\r\n\0]/.test(s)) {
    throw new Error("Steuerzeichen im Argument sind unter Windows nicht zulässig.");
  }
  if (s.length === 0) return '""';
  if (/^[A-Za-z0-9_./:=\\-]+$/.test(s)) return s;
  const msvc = s
    .replace(/(\\*)"/g, '$1$1\\"')
    .replace(/(\\+)$/, "$1$1");
  const zitiert = `"${msvc}"`;
  return /["%!]/.test(s)
    ? zitiert.replace(/([()%!^"<>&|])/g, "^$1")
    : zitiert;
}

/** Baut den plattformgerechten `spawn`-Aufruf (auf Windows mit sauber quotierten Argumenten). */
export function baueSpawnAufruf(befehl, platform = process.platform) {
  if (platform === "win32") {
    return {
      befehl: befehl.map(win32ArgQuoten).join(" "),
      args: [],
      optionen: { shell: true },
    };
  }
  return {
    befehl: befehl[0],
    args: befehl.slice(1),
    optionen: {},
  };
}

function befehlAusfuehren(befehl, cwd) {
  return new Promise((fertig) => {
    let aufruf;
    try {
      aufruf = baueSpawnAufruf(befehl);
    } catch (err) {
      console.error(`Startfehler (${befehl[0]}): ${err.message}`);
      fertig(127);
      return;
    }
    const kind = aufruf.optionen.shell
      ? spawn(aufruf.befehl, { cwd, stdio: "inherit", ...aufruf.optionen })
      : spawn(aufruf.befehl, aufruf.args, { cwd, stdio: "inherit", ...aufruf.optionen });
    kind.on("close", (code, signal) => fertig(code ?? (signal ? 1 : 0)));
    kind.on("error", (err) => {
      console.error(`Startfehler (${befehl[0]}): ${err.message}`);
      fertig(127);
    });
  });
}

function druckeHilfe(aus = console.log) {
  aus([
    "Aufruf: node werkzeug/ci/pre-push-diff-pruefen.mjs [Optionen]",
    "",
    "Optionen:",
    `  --base <ref>    Vergleichsbasis (Standard: ${DEFAULT_BASE}, Fallback: ${FALLBACK_BASE})`,
    "  --nur-listen    nur anzeigen, welche Prüfungen und E2E-Specs passen (nichts starten)",
    "  --mit-e2e       passende Playwright-Browserprüfungen ebenfalls ausführen",
    "  --voll          alle abgebildeten Prüfungen ausführen (E2E nur mit --mit-e2e)",
    "  --hilfe, -h     diese Hilfe anzeigen",
    "",
    "Hinweis: Die lokale Diff-Vorprüfung ersetzt NICHT die verbindliche GitHub-CI (pruefung.yml).",
  ].join("\n"));
}

/** Hauptfunktion (testbar über injizierte Runner/Logger). */
export async function haupt(argv, {
  cwd = WURZEL_STANDARD,
  aus = console.log,
  fehlerAus = console.error,
  ausfuehren = (befehl) => befehlAusfuehren(befehl, cwd),
  basisAufloeser = (ref) => ermittleBasis(ref, { cwd }),
  diffLeser = (ref) => geaenderteDateienSammeln(ref, cwd),
  existsFn = (rel) => existsSync(path.join(cwd, rel)),
} = {}) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    fehlerAus(`AUFRUFFEHLER: ${e.message}`);
    return 2;
  }
  if (opts.hilfe) {
    druckeHilfe(aus);
    return 0;
  }

  let basis;
  let dateien = [];
  if (!opts.voll) {
    try {
      basis = basisAufloeser(opts.base);
      dateien = diffLeser(basis.ref);
    } catch (e) {
      fehlerAus(`GIT-FEHLER: ${e.message}`);
      return 2;
    }
  } else {
    basis = { ref: opts.base || "(alle abgebildeten Prüfungen via --voll)", hinweis: null };
  }

  if (basis.hinweis) aus(`Hinweis: ${basis.hinweis}`);
  aus(`Vorprüfung vor Push — Basis: ${basis.ref} | Modus: ${opts.voll ? "voll" : "diff"}${opts.mitE2e ? " + e2e" : ""}${opts.nurListen ? " (nur listen)" : ""}`);
  if (!opts.voll) aus(`Geänderte Dateien: ${dateien.length}`);

  const plan = planePruefungen({ dateien, voll: opts.voll, mitE2e: opts.mitE2e, existsFn });

  if (plan.schritte.length === 0) {
    aus("Keine passenden lokalen Prüfungen für diese Änderungen.");
  } else {
    aus(`\nGeplante Prüfungen (${plan.schritte.length}):`);
    for (const s of plan.schritte) {
      aus(`  - ${s.name}: ${s.befehl.join(" ")}  [${s.grund}]`);
    }
  }

  if (plan.hinweise.length > 0) {
    aus(`\nStatusberichte (nicht blockierend):`);
    for (const h of plan.hinweise) {
      aus(`  - ${h.name}: ${h.befehl.join(" ")}`);
    }
  }

  if (!opts.mitE2e && plan.e2eVorschlaege.length > 0) {
    aus(`\nVorgeschlagene Browser-Regressionsprüfungen (nicht ausgeführt; mit --mit-e2e starten):`);
    for (const v of plan.e2eVorschlaege) {
      aus(`  - ${v.spec} [${v.grund}]: ${v.befehl.join(" ")}`);
    }
  }

  if (opts.nurListen) {
    aus("\nHinweis: Verbindlich bleibt weiterhin die volle GitHub-CI (.github/workflows/pruefung.yml).");
    return 0;
  }

  const ergebnisse = [];
  for (const s of plan.schritte) {
    const t0 = Date.now();
    aus(`\n=== ${s.name} ===`);
    const code = await ausfuehren(s.befehl);
    ergebnisse.push({ name: s.name, code, sek: (Date.now() - t0) / 1000 });
  }

  if (plan.hinweise.length > 0) {
    aus("\n--- Statusberichte (nicht blockierend) ---");
    for (const h of plan.hinweise) {
      const code = await ausfuehren(h.befehl);
      aus(`STATUSBERICHT (Exit ${code}, nicht blockierend): ${h.name}`);
    }
  }

  aus("\n--- Zusammenfassung Vorprüfung vor Push ---");
  for (const e of ergebnisse) {
    aus(`${e.code === 0 ? "ok    " : "FEHLER"} ${e.sek.toFixed(1).padStart(6)} s  ${e.name}${e.code === 0 ? "" : ` (Exit ${e.code})`}`);
  }
  const gesamtSek = ergebnisse.reduce((s, e) => s + e.sek, 0);
  const fehlgeschlagen = ergebnisse.filter((e) => e.code !== 0);
  aus(`Gesamt: ${ergebnisse.length} Prüfung(en), ${ergebnisse.length - fehlgeschlagen.length} bestanden, ${fehlgeschlagen.length} fehlgeschlagen (${gesamtSek.toFixed(1)} s).`);
  aus("Hinweis: Verbindlich bleibt weiterhin die volle GitHub-CI (.github/workflows/pruefung.yml).");
  return fehlgeschlagen.length > 0 ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  haupt(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err) => {
      console.error(`FEHLER: ${err.message}`);
      process.exit(1);
    },
  );
}
