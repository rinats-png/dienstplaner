#!/usr/bin/env node
// Lokaler Gesamtlauf in zwei getrennten Vitest-Schritten plus den übrigen Prüfschritten der CI-Liste.
//
//   node werkzeug/gesamtlauf-lokal.mjs --repo . [--nur-vitest-und-tor] [--ausgabe <blatt.md>] [--logs <verzeichnis>]
//        [--schritt-vitest-nur <datei> …]
//
// Mit mehreren Arbeitern: flock -x /tmp/stabil-messung.lock node werkzeug/gesamtlauf-lokal.mjs …   (Gesamtlauf exklusiv).
// Beschreibung, Begründung der Trennung und Grenzen: docs/LOKALER-GESAMTLAUF.md.
//
// Schritte
//   1  Vitest über alle Testdateien AUSSER pruefungen/edeploy1*.test.js, ausschließlich in werkzeug/isoliert.sh
//      (eigener Netz-, Prozess- und Dateisystem-Raum).
//   2  Genau die Testdateien, die werkzeug/tor-pruefungen.sh nennt (heute sieben edeploy1*-Dateien), ausschließlich über
//      werkzeug/tor-pruefungen.sh (ohne Namensraum, Netz per seccomp gesperrt, geleerte Umgebung, Wegwerf-HOME). Das Tor
//      verlangt eine root-eigene Wurzel, die ein Benutzernamensraum nicht abbildet; deshalb nicht in isoliert.sh.
//   3  Die übrigen npm-Schritte der CI-Liste (.github/workflows/pruefung.yml, Jobs pruefen-a/b/c sowie transitiv über
//      `needs:` eingebundene Jobs), soweit sie nicht reine Vitest-Läufe sind (die deckt Schritt 1 ab); wie bisher in
//      isoliert.sh. Entfällt mit --nur-vitest-und-tor.
//
// Das Werkzeug ersetzt oder umgeht keine der beiden Abschottungen: Jeder Teilbefehl beginnt mit werkzeug/isoliert.sh oder
// werkzeug/tor-pruefungen.sh (Befehlszeilen: befehlSchritt1/2/Npm; geprüft in pruefungen/gesamtlauf-lokal.test.js).
//
// Automatische Prüfungen (jede Abweichung ist rot, nichts wird stillschweigend ausgelassen)
//   a) Mengen: Schritt 1 = alle Testdateien ohne edeploy1*; Schritt 2 = Liste in tor-pruefungen.sh. Die Vereinigung muss
//      genau alle Testdateien sein, die Schnittmenge leer. Eine NEUE edeploy1*-Datei, die nicht in der Tor-Liste steht,
//      oder eine Datei, die in keinem Schritt läuft, macht das Ergebnis rot, bevor irgendetwas läuft.
//   b) Ausgeführte Dateien: Die Dateizeilen der Vitest-Ausgaben beider Schritte müssen genau die erwarteten Mengen sein,
//      die Summe der Testzahlen je Datei die Gesamtzahl der Zusammenfassung.
//   c) Schritt 2: mindestens MINDEST_TESTS_SCHRITT2 erfolgreiche Tests, 0 rot, 0 übersprungen, 0 offen.
//   d) Beide Schritte müssen erfolgreich sein, sonst „NICHT BESTANDEN“.
//   e) Stand: HEAD, Baum-Hash, Arbeitsbaum vor und nach dem Lauf. Unsauber oder während des Laufs verändert ⇒
//      „NICHT NACHGEWIESEN“ (nie grün).
//
// Ergebnis und Exitcodes
//   0  beide Vitest-Schritte (und, ohne --nur-vitest-und-tor, alle übrigen Schritte) grün, Mengen stimmen, Stand sauber
//   1  sonst (rot, Mengenabweichung, nicht nachgewiesen)
//   2  Voraussetzung fehlt (Skript, Abhängigkeiten oder Git fehlen; ein Teilschritt meldete 97/126/127): nichts nachgewiesen
//   3  nur bei --schritt-vitest-nur: Kurzprobe grün. Das ist KEIN Gesamtergebnis und wird nie mit 0 gemeldet.
//   64 Aufruffehler
//
// Das Blatt (Markdown) sagt ausdrücklich: LOKALES Gesamtergebnis; die GitHub-CI ist nicht gelaufen und nicht Gegenstand.
// Es enthält nur Zahlen, Datei-/Testnamen und gekürzte, geschwärzte Fehlerzeilen.
import { mkdirSync, readFileSync, readdirSync, writeFileSync, accessSync, constants } from "node:fs";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ansiEntfernen, dateizeilen, gesamtlaufLesen, schwaerzen, zusammenfassungBereich, zusammenfassungZeile } from "./gesamtlauf-ausweisen.mjs";

/**
 * Mindestzahl erfolgreicher Tests in Schritt 2 (die sieben Tor-Dateien, Lauf 15.12.2026: 793 von 793).
 * Zweck: Eine Datei, die plötzlich keine oder kaum Tests mehr ausführt (leere Suite, überall übersprungen), darf nicht als
 * grün durchgehen. Nachführungsregel: Die Konstante gehört auf die Zahl des letzten vollständig grünen, geprüften Laufs
 * von Schritt 2. Sie wird NUR erhöht, wenn Tests der Tor-Dateien dazukommen (das Blatt meldet „Mindestzahl kann angehoben
 * werden“, sobald der Lauf mehr Tests hat). Eine Senkung ist eine Abschwächung der Prüfung und braucht eine dokumentierte
 * Entscheidung (docs/LOKALER-GESAMTLAUF.md), keine stille Änderung.
 */
export const MINDEST_TESTS_SCHRITT2 = 793;

/** Muster, das Schritt 1 ausschließt und Schritt 2 vorbehalten ist (Vitest-Glob und gleichwertiger regulärer Ausdruck). */
export const AUSSCHLUSS_GLOB = "pruefungen/edeploy1*.test.js";
export const AUSSCHLUSS_MUSTER = /^pruefungen\/edeploy1[^/]*\.test\.js$/;

/** Zeitgrenzen je Teilschritt (Sekunden): äußere Grenze für `timeout`, innere für isoliert.sh. */
export const ZEIT_AUSSEN_S = 1500;
export const ZEIT_ISOLIERT_S = 1450;

/** Skripte, über die jeder Teilbefehl laufen muss (Abschottung). */
export const ISOLIERT_SKRIPT = "werkzeug/isoliert.sh";
export const TOR_SKRIPT = "werkzeug/tor-pruefungen.sh";

// ---------------------------------------------------------------------------------------------------------------------
// Befehlszeilen der Teilschritte (als Feldliste, ohne Shell)

const aussen = (...befehl) => ["timeout", "-k", "30", String(ZEIT_AUSSEN_S), ...befehl];
const isoliert = (...befehl) => aussen(ISOLIERT_SKRIPT, "--zeit", String(ZEIT_ISOLIERT_S), "--", ...befehl);

/** Schritt 1: Vitest in isoliert.sh. `dateien` (Kurzprobe) ersetzt den Ausschluss durch eine ausdrückliche Dateiliste. */
export function befehlSchritt1(dateien = null) {
  if (dateien) {
    for (const d of dateien) if (AUSSCHLUSS_MUSTER.test(d)) throw new Error(`${d} gehört zu Schritt 2 (tor-pruefungen.sh), nicht in isoliert.sh`);
    return isoliert("npx", "--no-install", "vitest", "run", ...dateien);
  }
  return isoliert("npx", "--no-install", "vitest", "run", "--exclude", AUSSCHLUSS_GLOB);
}

/** Schritt 2: tor-pruefungen.sh, ohne Argumente (das Skript nennt seine Dateien selbst und verweigert Argumente). */
export function befehlSchritt2() {
  return aussen(TOR_SKRIPT);
}

/** Übriger npm-Schritt (Schritt 3): in isoliert.sh. */
export function befehlNpm(schritt) {
  return isoliert(...schritt.befehl);
}

// ---------------------------------------------------------------------------------------------------------------------
// Mengen

/** Alle Testdateien, die Vitest nach der Konfiguration (vite.config.js) erfasst: *.test|spec.* außerhalb von node_modules, .git, e2e/, .claude/. */
const VITEST_MUSTER = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
export function testdateienSammeln(repo) {
  const gefunden = [];
  const gehe = (rel) => {
    for (const e of readdirSync(join(repo, rel), { withFileTypes: true })) {
      const name = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (e.name === "node_modules" || e.name === ".git") continue;
        if (rel === "" && (e.name === "e2e" || e.name === ".claude")) continue;
        gehe(name);
      } else if (e.isFile() && VITEST_MUSTER.test(e.name)) gefunden.push(name);
    }
  };
  gehe("");
  return gefunden.sort();
}

/**
 * Liest die Dateiliste aus werkzeug/tor-pruefungen.sh: die Argumente hinter `vitest.mjs run` (Fortsetzungszeilen mit `\`
 * eingerechnet). Optionen (`--…`) werden übergangen; alles andere muss ein Pfad `pruefungen/….test.js` sein.
 * Liefert { dateien, probleme }.
 */
export function torListeLesen(text) {
  const probleme = [];
  const zeilen = text.replace(/\r\n/g, "\n").split("\n").filter((z) => !/^\s*#/.test(z));
  let i = zeilen.findIndex((z) => /vitest\.mjs\s+run\b/.test(z));
  if (i < 0) return { dateien: [], probleme: ["„vitest.mjs run“ in tor-pruefungen.sh nicht gefunden: Liste nicht lesbar"] };
  let befehl = zeilen[i];
  while (/\\\s*$/.test(befehl) && i + 1 < zeilen.length) befehl = `${befehl.replace(/\\\s*$/, " ")}${zeilen[++i]}`;
  const dateien = [];
  for (const t of befehl.slice(befehl.search(/vitest\.mjs\s+run\b/)).split(/\s+/).slice(2)) {
    if (t === "" || t.startsWith("--")) continue;
    if (/^pruefungen\/[A-Za-z0-9_.-]+\.test\.js$/.test(t)) dateien.push(t);
    else probleme.push(`unerwartetes Argument in der Tor-Liste: ${schwaerzen(t, 80)}`);
  }
  if (dateien.length === 0) probleme.push("Tor-Liste leer");
  return { dateien, probleme };
}

/**
 * Mengenprüfung: Schritt 1 = alle ohne edeploy1*, Schritt 2 = Tor-Liste. Vereinigung muss alle ergeben, Schnitt leer.
 * Liefert { ok, schritt1, schritt2, probleme }.
 */
export function mengenPruefen(alle, torListe) {
  const probleme = [];
  const vorhanden = new Set(alle);
  const schritt1 = alle.filter((d) => !AUSSCHLUSS_MUSTER.test(d));
  const doppelt = torListe.filter((d, i) => torListe.indexOf(d) !== i);
  if (doppelt.length) probleme.push(`Datei mehrfach in der Tor-Liste: ${[...new Set(doppelt)].join(", ")}`);
  const schritt2 = [...new Set(torListe)].sort();
  for (const d of schritt2) if (!vorhanden.has(d)) probleme.push(`Tor-Liste nennt eine nicht vorhandene Datei: ${d}`);
  const s1 = new Set(schritt1);
  const schnitt = schritt2.filter((d) => s1.has(d));
  if (schnitt.length) probleme.push(`Datei läuft in BEIDEN Schritten (Schnittmenge nicht leer): ${schnitt.join(", ")}`);
  const s2 = new Set(schritt2);
  const keiner = alle.filter((d) => !s1.has(d) && !s2.has(d));
  if (keiner.length) probleme.push(`Datei läuft in KEINEM Schritt (nicht in der Tor-Liste, aber von Schritt 1 ausgeschlossen): ${keiner.join(", ")}`);
  if (schritt1.length === 0) probleme.push("Schritt 1 hat keine Testdateien");
  return { ok: probleme.length === 0, schritt1, schritt2, probleme };
}

const mengenUnterschied = (erwartet, ist) => {
  const e = new Set(erwartet);
  const s = new Set(ist);
  return { fehlend: [...e].filter((d) => !s.has(d)).sort(), zusaetzlich: [...s].filter((d) => !e.has(d)).sort() };
};

// ---------------------------------------------------------------------------------------------------------------------
// Auswertung der Ausgaben (ausschließlich stdout: dort stehen Dateizeilen und Zusammenfassung; stderr führt Testausgaben)

const VORAUSSETZUNG_EXIT = new Set([97, 126, 127]);

function dateienAbgleich(text, erwartet, probleme) {
  const dz = dateizeilen(text);
  const u = mengenUnterschied(erwartet, Object.keys(dz));
  const kurz = (l) => `${l.slice(0, 5).join(", ")}${l.length > 5 ? ` … (+${l.length - 5})` : ""}`;
  if (u.fehlend.length) probleme.push(`${u.fehlend.length} erwartete Datei(en) fehlen in der Ausgabe: ${kurz(u.fehlend)}`);
  if (u.zusaetzlich.length) probleme.push(`${u.zusaetzlich.length} unerwartete Datei(en) in der Ausgabe: ${kurz(u.zusaetzlich)}`);
  return dz;
}

const summeTests = (dz) => Object.values(dz).reduce((s, d) => s + d.tests, 0);

/** Schritt 1 (Vitest ohne edeploy1*). */
export function schritt1Auswerten({ stdout, exit, erwartet }) {
  const text = ansiEntfernen(stdout).replace(/\r\n/g, "\n");
  const g = gesamtlaufLesen(text);
  const probleme = [];
  const voraussetzung = VORAUSSETZUNG_EXIT.has(exit);
  if (voraussetzung) probleme.push(`Voraussetzung fehlt (Exitcode ${exit}): nichts ausgeführt`);
  else if (exit === 124) probleme.push("Zeitgrenze überschritten (Exitcode 124)");
  else if (exit !== 0) probleme.push(`Exitcode ${exit} statt 0`);
  if (!voraussetzung) {
    probleme.push(...g.probleme);
    if (g.tests) {
      if (g.tests.failed) probleme.push(`${g.tests.failed} Test(s) rot`);
      if (g.tests.passed === 0) probleme.push("kein Test bestanden");
    }
    if (g.dateienZusammenfassung) {
      if (g.dateienZusammenfassung.failed) probleme.push(`${g.dateienZusammenfassung.failed} Datei(en) rot`);
      if (g.dateienZusammenfassung.gesamt !== erwartet.length)
        probleme.push(`Zusammenfassung nennt ${g.dateienZusammenfassung.gesamt} Dateien, erwartet ${erwartet.length}`);
    }
    if (g.unbehandelt) probleme.push(`${g.unbehandelt} unbehandelte Fehler`);
    if (g.tests && summeTests(g.dateien) !== g.tests.gesamt)
      probleme.push(`Summe der Tests je Datei (${summeTests(g.dateien)}) weicht von der Gesamtzahl (${g.tests.gesamt}) ab`);
    dateienAbgleich(text, erwartet, probleme);
  }
  return {
    exit,
    voraussetzung,
    bestanden: probleme.length === 0,
    probleme,
    dateien: g.dateienZusammenfassung,
    tests: g.tests,
    rot: g.fehlschlaege.filter((f) => !f.suite).map((f) => f.kopf),
  };
}

/** Schritt 2 (tor-pruefungen.sh). */
export function schritt2Auswerten({ stdout, exit, erwartet, mindest = MINDEST_TESTS_SCHRITT2 }) {
  const text = ansiEntfernen(stdout).replace(/\r\n/g, "\n");
  const probleme = [];
  const voraussetzung = VORAUSSETZUNG_EXIT.has(exit);
  const r = { exit, voraussetzung, bestanden: false, probleme, schluss: null, tests: null, dateien: null, mindest };
  if (voraussetzung) {
    probleme.push(`Voraussetzung fehlt (Exitcode ${exit}): nichts ausgeführt`);
    return r;
  }
  if (exit === 124) probleme.push("Zeitgrenze überschritten (Exitcode 124)");
  else if (exit !== 0) probleme.push(`Exitcode ${exit} statt 0`);
  const sz = /^Tor-Prüfungen: (\d+) gesamt, (\d+) grün, (\d+) rot, (\d+) übersprungen, (\d+) offen\s*$/m.exec(text);
  const bereich = zusammenfassungBereich(text);
  const tz = bereich && /^\s*Tests\s{2,}(.+)$/m.exec(bereich);
  const fz = bereich && /^\s*Test Files\s{2,}(.+)$/m.exec(bereich);
  if (!sz) probleme.push("Schlusszeile „Tor-Prüfungen: …“ fehlt: der Lauf ist nicht grün durchgelaufen");
  else {
    const [gesamt, gruen, rot, uebersprungen, offen] = sz.slice(1).map((x) => Number.parseInt(x, 10));
    r.schluss = { gesamt, gruen, rot, uebersprungen, offen };
    if (rot || uebersprungen || offen) probleme.push(`${rot} rot, ${uebersprungen} übersprungen, ${offen} offen (verlangt: 0)`);
    if (gruen !== gesamt) probleme.push(`nur ${gruen} von ${gesamt} grün`);
  }
  if (!tz) probleme.push("vitest-Zusammenfassung „Tests …“ fehlt");
  else {
    const t = zusammenfassungZeile(tz[1]);
    r.tests = t;
    if (t.failed || t.skipped || t.todo || t.expectedFail) probleme.push(`vitest: ${t.failed} rot, ${t.skipped} übersprungen, ${t.todo} offen, ${t.expectedFail} erwartet fehlgeschlagen (verlangt: je 0)`);
    if (r.schluss && t.passed !== r.schluss.gruen) probleme.push(`vitest (${t.passed} bestanden) widerspricht der Schlusszeile (${r.schluss.gruen} grün)`);
    if (t.passed < mindest) probleme.push(`nur ${t.passed} erfolgreiche Tests, verlangt sind mindestens ${mindest}`);
  }
  if (!fz) probleme.push("vitest-Zusammenfassung „Test Files …“ fehlt");
  else {
    const f = zusammenfassungZeile(fz[1]);
    r.dateien = f;
    if (f.failed || f.skipped) probleme.push(`${f.failed} Datei(en) rot, ${f.skipped} übersprungen`);
    if (f.gesamt !== erwartet.length) probleme.push(`Zusammenfassung nennt ${f.gesamt} Dateien, erwartet ${erwartet.length}`);
  }
  const dz = dateienAbgleich(text, erwartet, probleme);
  for (const [d, z] of Object.entries(dz)) if (z.failed || z.skipped) probleme.push(`Datei ${d}: ${z.failed} rot, ${z.skipped} übersprungen`);
  if (tz && summeTests(dz) !== r.tests.gesamt) probleme.push(`Summe der Tests je Datei (${summeTests(dz)}) weicht von der Gesamtzahl (${r.tests.gesamt}) ab`);
  r.bestanden = probleme.length === 0;
  return r;
}

// ---------------------------------------------------------------------------------------------------------------------
// Übrige npm-Schritte (aus der CI-Liste)

const WURZEL_JOBS = ["pruefen-a", "pruefen-b", "pruefen-c"];

/**
 * Ermittelt die Ziel-Jobs ausgehend von WURZEL_JOBS (pruefen-a/b/c) inklusive aller transitiv über `needs:` eingebundenen
 * Jobs. Dadurch funktionieren sowohl direkte Jobs (Altlayout) als auch reine Aggregatoren (CI-V3: gruppe-a-fastfail,
 * vitest-1..8, pruefen-c-container). Unterstützt Inline-, Flow-Array- und Blocklisten-Syntax für `needs:`.
 */
function zielJobsAusWorkflow(zeilen) {
  const abhaengigkeiten = new Map();
  let inJobs = false;
  let job = null;
  let inNeeds = false;
  const eintrag = (roh) => roh.replace(/#.*$/, "").trim().replace(/^["']|["']$/g, "");
  const hinzufuegen = (name, liste) => {
    const ziel = abhaengigkeiten.get(name) || [];
    for (const r of liste) {
      const id = eintrag(r);
      if (/^[a-z0-9-]+$/.test(id)) ziel.push(id);
    }
    abhaengigkeiten.set(name, ziel);
  };
  for (const l of zeilen) {
    if (/^jobs:\s*(?:#.*)?$/.test(l)) {
      inJobs = true;
      job = null;
      inNeeds = false;
      continue;
    }
    if (inJobs && /^(?!#)\S/.test(l)) {
      inJobs = false;
      job = null;
      inNeeds = false;
      continue;
    }
    if (!inJobs) continue;
    const m = /^ {2}([a-z0-9-]+):\s*(?:#.*)?$/.exec(l);
    if (m) {
      job = m[1];
      inNeeds = false;
      continue;
    }
    if (!job) continue;
    if (inNeeds) {
      const b = /^ {4,}-\s+(.+)$/.exec(l);
      if (b) {
        hinzufuegen(job, [b[1]]);
        continue;
      }
      if (/^\s*(?:#.*)?$/.test(l)) continue;
      inNeeds = false;
    }
    const n = /^ {4}needs:\s*(.*)$/.exec(l);
    if (n) {
      const wert = n[1].replace(/#.*$/, "").trim();
      if (wert === "") inNeeds = true;
      else if (wert.startsWith("[") && wert.endsWith("]")) hinzufuegen(job, wert.slice(1, -1).split(","));
      else hinzufuegen(job, [wert]);
    }
  }
  const ziel = new Set(WURZEL_JOBS);
  const warteschlange = [...WURZEL_JOBS];
  while (warteschlange.length) {
    const aktuell = warteschlange.pop();
    for (const abh of abhaengigkeiten.get(aktuell) || []) {
      if (!ziel.has(abh)) {
        ziel.add(abh);
        warteschlange.push(abh);
      }
    }
  }
  return ziel;
}

/**
 * Die Schritte der CI-Liste (Jobs pruefen-a/b/c in pruefung.yml sowie transitiv über `needs:` eingebundene Jobs),
 * die nicht reine Vitest-Läufe sind (diese deckt Schritt 1).
 * Serverbasierte Skripte (`node --import …betreiber-faktor-vorlauf.mjs pruefungen/<x>.mjs`) laufen wie bisher über
 * pruefungen/serverlauf.mjs mit frischem Server auf Loopback (die Bremse der Einrichtung zählt sonst über Prüfungen hinweg).
 * Liefert [{ name, befehl }] und die Zahl aller Namen der CI-Liste.
 */
export function npmSchritte(packageJson, workflowText) {
  const skripte = JSON.parse(packageJson).scripts || {};
  const zeilen = workflowText.replace(/\r\n/g, "\n").split("\n");
  const zielJobs = zielJobsAusWorkflow(zeilen);
  const namen = [];
  let inJobs = false;
  let job = null;
  for (const l of zeilen) {
    if (/^jobs:\s*(?:#.*)?$/.test(l)) {
      inJobs = true;
      job = null;
      continue;
    }
    if (inJobs && /^(?!#)\S/.test(l)) {
      inJobs = false;
      job = null;
      continue;
    }
    if (!inJobs) continue;
    const m = /^ {2}([a-z0-9-]+):\s*(?:#.*)?$/.exec(l);
    if (m) {
      job = m[1];
      continue;
    }
    if (!zielJobs.has(job)) continue;
    if (/^\s+(?:- )?run:/.test(l) || (!l.includes("container-neu") && /^\s+npm run/.test(l)))
      for (const x of l.matchAll(/npm run (pruefung:[a-z0-9-]+)/g)) namen.push(x[1]);
  }
  const eindeutig = [...new Set(namen)];
  const nurVitest = (n) => skripte[n].split("&&").every((t) => t.trim().startsWith("vitest "));
  const server = /^node --import \.\/werkzeug\/betreiber-faktor-vorlauf\.mjs pruefungen\/([a-z0-9-]+)\.mjs$/;
  const schritte = [];
  for (const n of eindeutig) {
    if (!(n in skripte) || nurVitest(n)) continue;
    const s = server.exec(skripte[n]);
    schritte.push({ name: n, befehl: s ? ["node", "pruefungen/serverlauf.mjs", s[1]] : ["npm", "run", "-s", n] });
  }
  return { schritte, namenGesamt: eindeutig.length };
}

// ---------------------------------------------------------------------------------------------------------------------
// Ausführung und Git

const sha = (t) => createHash("sha256").update(t).digest("hex").slice(0, 16);

/** Führt einen Teilbefehl aus. Liefert { exit, stdout, stderr } (exit 127, wenn der Start scheitert; 124 bei Zeitgrenze). */
export function ausfuehrenEcht(befehl, cwd) {
  const r = spawnSync(befehl[0], befehl.slice(1), { cwd, encoding: "utf8", maxBuffer: 1024 * 1024 * 1024 });
  if (r.error) return { exit: 127, stdout: "", stderr: `Start nicht möglich: ${r.error.code || r.error.message}` };
  return { exit: r.status === null ? 143 : r.status, stdout: r.stdout || "", stderr: r.stderr || "" };
}

function gitEcht(repo, ...args) {
  const r = spawnSync("git", ["-C", repo, ...args], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.replace(/\n$/, "") : null;
}

function versionEcht(befehl) {
  const r = spawnSync(befehl[0], befehl.slice(1), { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : "nicht ermittelbar";
}

/**
 * Node-Version, die tor-pruefungen.sh für Schritt 2 wählt (Nachbildung seiner Regel): die in der Reihenfolge der Shell-Erweiterung
 * letzte Installation `$HOME/.nvm/versions/node/v22.*`, sonst das Node im PATH (das Skript verlangt dann ebenfalls Node 22).
 */
export function torNodeVersion(home = process.env.HOME || "", pfad = null) {
  const ordner = join(home, ".nvm", "versions", "node");
  let namen = [];
  try {
    namen = readdirSync(ordner).filter((n) => /^v22\./.test(n)).sort();
  } catch {
    // keine nvm-Installation
  }
  for (const n of namen.reverse()) {
    const v = versionEcht([join(ordner, n, "bin", "node"), "-v"]);
    if (v !== "nicht ermittelbar") return v;
  }
  return pfad === null ? versionEcht(["node", "-v"]) : pfad;
}

/** HEAD, Baum-Hash, Zweig und Arbeitsbaum (verfolgt und unverfolgt, ohne Ignoriertes). */
export function stand(repo, git = gitEcht) {
  const head = git(repo, "rev-parse", "HEAD");
  const tree = git(repo, "rev-parse", "HEAD^{tree}");
  const status = git(repo, "status", "--porcelain", "--untracked-files=all");
  return {
    head,
    tree,
    zweig: git(repo, "rev-parse", "--abbrev-ref", "HEAD"),
    sauber: head !== null && status !== null && status === "",
    statusZeilen: status === null ? null : status === "" ? 0 : status.split("\n").length,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Ablauf

const lesbar = (p) => {
  try {
    accessSync(p, constants.R_OK);
    return true;
  } catch {
    return false;
  }
};
const ausfuehrbar = (p) => {
  try {
    accessSync(p, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

/** Fehlende Voraussetzungen (Exit 2), bevor irgendetwas läuft. */
export function voraussetzungen(repo, o, st) {
  const p = [];
  if (st.head === null) p.push("kein Git-Repository oder HEAD nicht lesbar");
  for (const s of [ISOLIERT_SKRIPT, TOR_SKRIPT]) if (!ausfuehrbar(join(repo, s))) p.push(`${s} fehlt oder ist nicht ausführbar`);
  if (!lesbar(join(repo, "node_modules", "vitest", "vitest.mjs"))) p.push("node_modules/vitest fehlt (npm ci)");
  if (!lesbar(join(repo, "package.json"))) p.push("package.json fehlt");
  if (!o.nurVitestUndTor && !o.kurzprobe && !lesbar(join(repo, ".github", "workflows", "pruefung.yml"))) p.push(".github/workflows/pruefung.yml fehlt (Liste der übrigen Schritte)");
  return p;
}

/**
 * Der Gesamtlauf. o: { repo, nurVitestUndTor, kurzprobe: [Dateien] | null, logs }.
 * deps: { ausfuehren(befehl, cwd), git, versionen(), jetzt(), melden(text), logSchreiben(name, text) } (für Prüfungen ersetzbar).
 * Liefert { urteil, exit, kopf, mengen, schritt1, schritt2, weitere, markdown }.
 */
export function gesamtlauf(o, deps = {}) {
  const d = {
    ausfuehren: ausfuehrenEcht,
    git: gitEcht,
    versionen: () => ({ node: versionEcht(["node", "-v"]), npx: versionEcht(["npx", "--no-install", "node", "-v"]), nodeTor: torNodeVersion() }),
    jetzt: () => new Date().toISOString(),
    melden: (t) => process.stderr.write(`gesamtlauf-lokal: ${t}\n`),
    logSchreiben: () => {},
    ...deps,
  };
  const repo = o.repo;
  const kurzprobe = o.kurzprobe && o.kurzprobe.length ? o.kurzprobe : null;
  const kopf = { zeit: d.jetzt(), ...d.versionen(), vorher: stand(repo, d.git), nachher: null };
  const erg = { kopf, kurzprobe, nurVitestUndTor: Boolean(o.nurVitestUndTor), mengen: null, schritt1: null, schritt2: null, weitere: [], voraussetzungen: [] };
  const fertig = (urteil, exit) => {
    erg.urteil = urteil;
    erg.exit = exit;
    erg.markdown = blattBilden(erg);
    return erg;
  };

  erg.voraussetzungen = voraussetzungen(repo, { ...o, kurzprobe }, kopf.vorher);
  if (erg.voraussetzungen.length) return fertig("NICHT AUSGEFÜHRT (Voraussetzung fehlt)", 2);

  // a) Mengen, bevor etwas läuft
  const alle = testdateienSammeln(repo);
  const tor = torListeLesen(readFileSync(join(repo, TOR_SKRIPT), "utf8"));
  const mengen = mengenPruefen(alle, tor.dateien);
  mengen.probleme.unshift(...tor.probleme);
  mengen.ok = mengen.probleme.length === 0;
  mengen.alle = alle.length;
  erg.mengen = mengen;
  if (!mengen.ok) return fertig("NICHT BESTANDEN (Mengenprüfung rot, nichts ausgeführt)", 1);

  let erwartet1 = mengen.schritt1;
  if (kurzprobe) {
    const s1 = new Set(mengen.schritt1);
    const falsch = kurzprobe.filter((f) => !s1.has(f));
    if (falsch.length) {
      erg.voraussetzungen = falsch.map((f) => `--schritt-vitest-nur: ${f} gehört nicht zu Schritt 1 (nicht vorhanden oder edeploy1*)`);
      return fertig("NICHT AUSGEFÜHRT (Aufruf ungültig)", 64);
    }
    erwartet1 = [...new Set(kurzprobe)].sort();
  }
  let weitereListe = [];
  if (!o.nurVitestUndTor && !kurzprobe) {
    const n = npmSchritte(readFileSync(join(repo, "package.json"), "utf8"), readFileSync(join(repo, ".github", "workflows", "pruefung.yml"), "utf8"));
    weitereListe = n.schritte;
    erg.namenCiListe = n.namenGesamt;
  }

  // Schritt 1
  const lauf = (name, befehl) => {
    const t0 = Date.now();
    const r = d.ausfuehren(befehl, repo);
    const dauerS = Math.round((Date.now() - t0) / 1000);
    d.logSchreiben(name, `${r.stdout}\n--- stderr ---\n${r.stderr}`);
    return { ...r, dauerS, befehl, logSha: sha(`${r.stdout}\n${r.stderr}`) };
  };
  d.melden(`Schritt 1: Vitest in isoliert.sh (${erwartet1.length} Dateien)`);
  const l1 = lauf("schritt1-vitest", befehlSchritt1(kurzprobe));
  erg.schritt1 = { ...schritt1Auswerten({ stdout: l1.stdout, exit: l1.exit, erwartet: erwartet1 }), erwartetDateien: erwartet1.length, dauerS: l1.dauerS, befehl: l1.befehl, logSha: l1.logSha };
  d.melden(`Schritt 1: ${erg.schritt1.bestanden ? "grün" : "ROT"} (${l1.dauerS} s)`);

  // Schritt 2
  d.melden(`Schritt 2: ${mengen.schritt2.length} Tor-Dateien über tor-pruefungen.sh`);
  const l2 = lauf("schritt2-tor", befehlSchritt2());
  erg.schritt2 = { ...schritt2Auswerten({ stdout: l2.stdout, exit: l2.exit, erwartet: mengen.schritt2 }), erwartetDateien: mengen.schritt2.length, dauerS: l2.dauerS, befehl: l2.befehl, logSha: l2.logSha };
  d.melden(`Schritt 2: ${erg.schritt2.bestanden ? "grün" : "ROT"} (${l2.dauerS} s)`);

  // Übrige Schritte
  for (const s of weitereListe) {
    const l = lauf(`npm-${s.name.replace(/[^a-z0-9-]/g, "_")}`, befehlNpm(s));
    const voraus = VORAUSSETZUNG_EXIT.has(l.exit);
    const zeilen = ansiEntfernen(`${l.stdout}\n${l.stderr}`).split("\n").filter((z) => z.trim() !== "");
    erg.weitere.push({ name: s.name, exit: l.exit, voraussetzung: voraus, bestanden: l.exit === 0, dauerS: l.dauerS, befehl: l.befehl, ende: l.exit === 0 ? [] : zeilen.slice(-6).map((z) => schwaerzen(z, 200)) });
    d.melden(`${s.name}: ${l.exit === 0 ? "grün" : `ROT (Exit ${l.exit})`}`);
  }

  kopf.nachher = stand(repo, d.git);
  const stabil = kopf.vorher.sauber && kopf.nachher.sauber && kopf.vorher.head === kopf.nachher.head && kopf.vorher.tree === kopf.nachher.tree;
  erg.standBelegt = stabil;
  const teile = [erg.schritt1, erg.schritt2, ...erg.weitere];
  const voraus = teile.some((t) => t.voraussetzung);
  const rot = teile.some((t) => !t.bestanden);
  if (voraus) return fertig("NICHT AUSGEFÜHRT (Voraussetzung eines Schritts fehlt)", 2);
  if (rot) return fertig("NICHT BESTANDEN", 1);
  if (!stabil) return fertig("NICHT NACHGEWIESEN (Arbeitsbaum unsauber oder während des Laufs verändert)", 1);
  if (kurzprobe) return fertig("KURZPROBE GRÜN (kein Gesamtergebnis: nur ausgewählte Dateien in Schritt 1)", 3);
  if (o.nurVitestUndTor) return fertig("BESTANDEN (nur Vitest und Tor; übrige Schritte nicht ausgeführt)", 0);
  return fertig("BESTANDEN", 0);
}

// ---------------------------------------------------------------------------------------------------------------------
// Ausweisblatt

const z = (n) => (n === null || n === undefined ? "–" : String(n));
const kette = (b) => b.join(" ");

function zahlenZeilen(t) {
  if (!t) return ["- Zusammenfassung nicht auswertbar"];
  return [`- Tests: ${t.passed} bestanden, ${t.failed} rot, ${t.skipped} übersprungen, ${t.todo} offen, ${t.expectedFail} erwartet fehlgeschlagen (gesamt ${z(t.gesamt)})`];
}

export function blattBilden(e) {
  const k = e.kopf;
  const v = k.vorher;
  const L = [];
  L.push("# Lokaler Gesamtlauf (werkzeug/gesamtlauf-lokal.mjs)", "");
  L.push(`**LOKALES Gesamtergebnis: ${e.urteil}**`, "");
  L.push("**GitHub-CI: NICHT gelaufen / nicht Gegenstand dieses Blatts.** Dieses Blatt belegt nur einen lokalen Lauf auf dem angegebenen Stand. Es ist kein Ergebnis der GitHub-CI und ersetzt keines.", "");
  if (e.kurzprobe) L.push(`**Kurzprobe:** Schritt 1 lief nur über ${e.kurzprobe.length} ausgewählte Datei(en). Das ist kein Gesamtlauf.`, "");
  if (e.nurVitestUndTor) L.push("**Teilumfang:** nur Vitest (Schritt 1) und Tor (Schritt 2); die übrigen npm-Schritte der CI-Liste wurden nicht ausgeführt.", "");
  L.push("## Kopf", "");
  L.push("| | |", "|---|---|");
  L.push(`| Datum (UTC) | ${k.zeit} |`);
  L.push(`| Commit (HEAD) | ${v.head || "nicht ermittelbar"} |`);
  L.push(`| Baum-Hash (HEAD^{tree}) | ${v.tree || "nicht ermittelbar"} |`);
  L.push(`| Zweig | ${v.zweig || "nicht ermittelbar"} |`);
  const nach = k.nachher;
  const sauberText = (s) => (s.sauber ? "sauber" : `UNSAUBER (${z(s.statusZeilen)} Zeile(n) in git status)`);
  L.push(`| Arbeitsbaum vor dem Lauf | ${sauberText(v)} |`);
  if (nach) L.push(`| Arbeitsbaum nach dem Lauf | ${sauberText(nach)}${nach.head === v.head && nach.tree === v.tree ? "" : "; HEAD oder Baum-Hash hat sich während des Laufs geändert"} |`);
  L.push(`| Node (PATH) | ${k.node} |`, `| Node (npx, Schritt 1 und übrige Schritte) | ${k.npx} |`);
  if (k.nodeTor) L.push(`| Node (Schritt 2, Auswahl wie in tor-pruefungen.sh) | ${k.nodeTor} |`);
  if (e.mengen) L.push(`| Testdateien gesamt | ${e.mengen.alle} (Schritt 1: ${e.mengen.schritt1.length}, Schritt 2: ${e.mengen.schritt2.length}) |`);
  if (e.namenCiListe !== undefined) L.push(`| Weitere npm-Schritte | ${e.weitere.length} (aus ${e.namenCiListe} Schritten der CI-Liste; die übrigen sind reine Vitest-Läufe und gehören zu Schritt 1) |`);
  L.push("");
  if (!v.sauber || (nach && !nach.sauber) || (nach && (nach.head !== v.head || nach.tree !== v.tree)))
    L.push("**Stand nicht belegt:** Das Ergebnis gilt nur für einen sauberen, während des Laufs unveränderten Stand. Es ist nicht nachgewiesen.", "");

  if (e.voraussetzungen.length) {
    L.push("## Voraussetzung fehlt oder Aufruf ungültig", "", ...e.voraussetzungen.map((p) => `- ${p}`), "");
    return L.join("\n");
  }
  L.push("## Mengenprüfung", "");
  L.push(`- Ergebnis: **${e.mengen.ok ? "grün" : "ROT"}** (Vereinigung beider Schritte == alle Testdateien, Schnittmenge leer)`);
  L.push(`- Testdateien: ${e.mengen.alle}; Schritt 1 (ohne ${AUSSCHLUSS_GLOB}): ${e.mengen.schritt1.length}; Schritt 2 (Liste in ${TOR_SKRIPT}): ${e.mengen.schritt2.length}`);
  for (const p of e.mengen.probleme) L.push(`- ROT: ${p}`);
  L.push("");
  if (!e.schritt1) return L.join("\n");

  const s1 = e.schritt1;
  L.push("## Schritt 1: Vitest ohne edeploy1* in werkzeug/isoliert.sh", "");
  L.push(`- Ergebnis: **${s1.bestanden ? "grün" : "ROT"}**; Exitcode ${s1.exit}; ${s1.dauerS} s; erwartete Dateien ${s1.erwartetDateien}`);
  L.push(`- Befehl: \`${kette(s1.befehl)}\``);
  if (s1.dateien) L.push(`- Dateien: ${s1.dateien.passed} bestanden, ${s1.dateien.failed} rot, ${s1.dateien.skipped} übersprungen (gesamt ${z(s1.dateien.gesamt)})`);
  L.push(...zahlenZeilen(s1.tests));
  for (const p of s1.probleme) L.push(`- ROT: ${p}`);
  for (const r of s1.rot.slice(0, 10)) L.push(`  - rot: ${schwaerzen(r, 200)}`);
  L.push(`- Prüfsumme der Ausgabe: ${s1.logSha}`, "");

  const s2 = e.schritt2;
  L.push("## Schritt 2: Tor-Dateien über werkzeug/tor-pruefungen.sh", "");
  L.push(`- Ergebnis: **${s2.bestanden ? "grün" : "ROT"}**; Exitcode ${s2.exit}; ${s2.dauerS} s; erwartete Dateien ${s2.erwartetDateien}`);
  L.push(`- Befehl: \`${kette(s2.befehl)}\``);
  if (s2.dateien) L.push(`- Dateien: ${s2.dateien.passed} bestanden, ${s2.dateien.failed} rot, ${s2.dateien.skipped} übersprungen (gesamt ${z(s2.dateien.gesamt)})`);
  L.push(...zahlenZeilen(s2.tests));
  L.push(`- Mindestzahl erfolgreicher Tests: ${s2.mindest}; erreicht: ${s2.tests ? s2.tests.passed : "–"}`);
  if (s2.tests && s2.tests.passed > s2.mindest && s2.bestanden) L.push(`- Hinweis: Mindestzahl kann angehoben werden (Nachführungsregel in docs/LOKALER-GESAMTLAUF.md): ${s2.mindest} → ${s2.tests.passed}`);
  for (const p of s2.probleme) L.push(`- ROT: ${p}`);
  L.push("- Abschottung: Netz per seccomp gesperrt, geleerte Umgebung, Wegwerf-HOME; Dateisystem und Prozesse NICHT abgeschottet (schwächer als Schritt 1).");
  L.push(`- Prüfsumme der Ausgabe: ${s2.logSha}`, "");

  if (e.weitere.length) {
    const rote = e.weitere.filter((w) => !w.bestanden);
    L.push("## Übrige npm-Schritte der CI-Liste (in isoliert.sh)", "");
    L.push(`- ${e.weitere.length - rote.length} von ${e.weitere.length} grün; ${rote.length} rot`);
    L.push("", "| Schritt | Ergebnis | Exitcode | Dauer |", "|---|---|---|---|");
    for (const w of e.weitere) L.push(`| ${w.name} | ${w.bestanden ? "grün" : "ROT"} | ${w.exit} | ${w.dauerS} s |`);
    for (const w of rote) L.push("", `${w.name}, letzte Zeilen:`, ...w.ende.map((x) => `    ${x}`));
    L.push("");
  }

  L.push("## Grenzen", "");
  L.push("- Lokaler Lauf auf diesem Rechner; die GitHub-CI (anderes Betriebssystem-Abbild, eigene Schrittfolge) ist nicht gelaufen und wird hier nicht ersetzt.");
  L.push("- Schritt 2 ist schwächer abgeschottet als Schritt 1; Begründung und Messlauf: docs/LOKALER-GESAMTLAUF.md.");
  L.push("- Reine Vitest-Skripte der CI-Liste laufen nicht einzeln, sondern als Teil von Schritt 1 (ohne deren Sonderoptionen).");
  if (k.node && !/^v22\./.test(k.node)) L.push(`- Node (PATH) ist ${k.node}, nicht 22 (CI-Stand): nicht als Node-22-Nachweis verwenden.`);
  return L.join("\n");
}

// ---------------------------------------------------------------------------------------------------------------------
// Aufruf

export function aufruf(argv) {
  const o = { repo: resolve(fileURLToPath(new URL("..", import.meta.url))), ausgabe: null, logs: null, nurVitestUndTor: false, kurzprobe: [], hilfe: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const wert = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} braucht einen Wert`);
      return argv[++i];
    };
    if (a === "--repo") o.repo = resolve(wert());
    else if (a === "--ausgabe") o.ausgabe = wert();
    else if (a === "--logs") o.logs = resolve(wert());
    else if (a === "--nur-vitest-und-tor") o.nurVitestUndTor = true;
    else if (a === "--schritt-vitest-nur") o.kurzprobe.push(wert());
    else if (a === "--hilfe" || a === "-h") o.hilfe = true;
    else throw new Error(`unbekannte Option ${a}`);
  }
  return o;
}

export function hauptlauf(argv, deps = {}) {
  let o;
  try {
    o = aufruf(argv);
  } catch (e) {
    process.stderr.write(`gesamtlauf-lokal: ${e.message}\n`);
    return 64;
  }
  if (o.hilfe) {
    process.stdout.write("node werkzeug/gesamtlauf-lokal.mjs --repo . [--nur-vitest-und-tor] [--ausgabe <blatt.md>] [--logs <verzeichnis>] [--schritt-vitest-nur <datei> …]\nBeschreibung: docs/LOKALER-GESAMTLAUF.md\n");
    return 0;
  }
  if (o.logs) mkdirSync(o.logs, { recursive: true });
  const logSchreiben = o.logs ? (name, text) => writeFileSync(join(o.logs, `${name}.log`), text) : undefined;
  const r = gesamtlauf(o, { ...(logSchreiben ? { logSchreiben } : {}), ...deps });
  if (o.ausgabe) writeFileSync(o.ausgabe, `${r.markdown}\n`);
  else process.stdout.write(`${r.markdown}\n`);
  process.stderr.write(`gesamtlauf-lokal: LOKALES Gesamtergebnis: ${r.urteil} (Exitcode ${r.exit}); GitHub-CI: nicht gelaufen\n`);
  return r.exit;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = hauptlauf(process.argv.slice(2));
}
