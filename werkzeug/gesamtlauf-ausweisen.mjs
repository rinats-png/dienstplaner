#!/usr/bin/env node
// Gesamtlauf ausweisen: trennt die bekannten Testisolierungsfälle (Freigabetor-Prüfungen edeploy1*, die im
// Benutzernamensraum von werkzeug/isoliert.sh zwangsläufig rot sind) von echten Fehlschlägen, fährt die Isolierungsdateien
// über werkzeug/tor-pruefungen.sh nach und führt beide Zahlen in einem Ausweisblatt (Markdown) zusammen.
//
//   node werkzeug/gesamtlauf-ausweisen.mjs --log <vitest-log> [--repo <worktree>] [--ausgabe <blatt.md>]
//        --stand <commit> [--nachlauf-log <datei> --nachlauf-stand <commit> | --ohne-nachlauf]
//        [--gegenprobe-log <datei> --gegenprobe-stand <commit> | --ohne-gegenprobe]
//
//   --stand           Commit, auf dem der Gesamtlauf lief (Angabe des Aufrufers; das Log enthält ihn nicht). Fehlt er oder
//                     weichen die Eingaben der Tor-Prüfungen (tor/, deploy/, .github/, edeploy1*, tor-pruefungen.sh,
//                     isoliert.sh) zwischen diesem Stand und dem Nachlauf ab, ist das Urteil höchstens NICHT_NACHGEWIESEN.
//                     Ebenso bei unsauberem Arbeitsbaum des Nachlaufs oder übernommenen Logs ohne Standangabe.
//   --log             Textausgabe des Gesamtlaufs (vitest, Standard-Reporter; z. B. /tmp/rel4/ci-lokal-__vitest__.log).
//   --repo            Worktree, in dem nachgefahren wird (Vorgabe: dieses Repository). Sollte der Worktree des Gesamtlaufs sein.
//   --nachlauf-log    Ausgabe eines früheren Laufs von werkzeug/tor-pruefungen.sh statt eines neuen Laufs; mit --nachlauf-stand
//                     (Commit, auf dem er lief), sonst nie AUSGEWIESEN. Im Blatt als „übernommen“ gekennzeichnet.
//   --ohne-nachlauf   Nichts nachfahren; das Blatt meldet dann „nicht nachgewiesen“ (nie grün).
//   --gegenprobe-log  Ausgabe eines früheren Laufs der drei Isolierungsdateien in werkzeug/isoliert.sh (mit --gegenprobe-stand).
//                     Hinweis: isoliert.sh verweigert Worktrees unter /tmp (Exit 97); der Grund steht dann im Blatt.
//   --ohne-gegenprobe Keine Gegenprobe; Fehlschläge ohne eigenen Namensraum-Hinweis gelten dann als echt.
//
// Einordnung je Fehlschlag (Test mit Datei und vollem Namen):
//   bekannter Isolierungsfall  Datei ist eine der drei ISOLIERUNGSDATEIEN UND
//       (a) die Meldung nennt den Namensraum-Grund selbst („TOR … FEHLER wurzel“, „Klon …: gehört nicht root …“), oder
//       (b) der Test (Folgefehler eines abgebrochenen Tor-Laufs, Meldung ohne eigenen Hinweis) scheitert auch in der
//           Gegenprobe, d. h. beim Lauf derselben drei Dateien in isoliert.sh. Die Gegenprobe läuft nur, wenn (b) vorkommt.
//   echt               alles andere: andere Dateien, Suite-/Importfehler, unbehandelte Fehler, edeploy-Fehlschläge mit anderem
//                      Grund, die in der Gegenprobe nicht auftreten.
// Die Isolierungsfälle gelten erst dann als ausgewiesen, wenn der Nachlauf (tor-pruefungen.sh: ohne Namensraum, Netz per
// seccomp gesperrt) n/n grün ist, ohne Übersprungene, und die Dateien dieselbe Testzahl haben wie im Gesamtlauf.
//
// Urteil und Exitcode:
//   GRUEN                  0   Gesamtlauf ohne Fehlschlag, mindestens ein bestandener Test, keine unbehandelten Fehler.
//   AUSGEWIESEN           10   Z = 0, alle Fehlschläge sind Isolierungsfälle, Nachlauf n/n grün, Stand belegt und sauber. Der
//                              Gesamtlauf ist NICHT bestanden und wird nicht so ausgewiesen.
//   ROT                    1   Z > 0 (echte Fehlschläge).
//   NICHT_NACHGEWIESEN     1   Z = 0, aber Nachlauf fehlt, nicht n/n grün oder nicht vergleichbar.
//   UNKLAR                 2   Log unlesbar oder in sich widersprüchlich (keine Zahl wird behauptet).
//   Aufruffehler 64 · Voraussetzung fehlt 97.
// Das Blatt enthält nur Zahlen, Test- und Dateinamen und je echtem Fehlschlag die gekürzte, geschwärzte erste Meldungszeile.
// Der Aufruf verändert keine Prüfungen; mit mehreren Arbeitern: flock -s /tmp/stabil-messung.lock nice -n 19 node …
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { basename, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** Dateien, deren Prüfungen das Freigabetor in einem Benutzernamensraum zu Recht verweigert (Wurzel gehört dort „nobody“). */
export const ISOLIERUNGSDATEIEN = [
  "pruefungen/edeploy1-freigabetor.test.js",
  "pruefungen/edeploy1a-ausfuehrer.test.js",
  "pruefungen/edeploy1a-installieren.test.js",
];

/** Zahlen des Betreiberstands vom 14.12.2026 (nur Bezug im Blatt, kein Maßstab). */
export const BEZUG_1214 = {
  "pruefungen/edeploy1-freigabetor.test.js": 147,
  "pruefungen/edeploy1a-ausfuehrer.test.js": 218,
  "pruefungen/edeploy1a-installieren.test.js": 76,
};

/** Die sieben Dateien, die werkzeug/tor-pruefungen.sh ausführt. */
export const TOR_DATEIEN = [
  "pruefungen/edeploy1-freigabetor.test.js",
  "pruefungen/edeploy1a-ausfuehrer.test.js",
  "pruefungen/edeploy1a-installieren.test.js",
  "pruefungen/edeploy1a-tor-ssh.test.js",
  "pruefungen/edeploy1a-workflows.test.js",
  "pruefungen/edeploy1a-rueckweg-daten.test.js",
  "pruefungen/edeploy1a-codeowners.test.js",
];

/** Namensraum-Gründe, die die Meldung selbst nennt (erste Meldungszeile). */
export const GRUND_MERKMALE = [
  {
    id: "tor-wurzel",
    muster: /^AssertionError: (?:expected 'TOR \S+ FEHLER wurzel\\n' (?:to |not to )|TOR \S+ FEHLER wurzel\s*$)/,
    text: "Tor meldet „FEHLER wurzel“ (Wurzel gehört im Namensraum nicht root)",
  },
  {
    id: "klon-nicht-root",
    muster: /^AssertionError: PRUEFUNG NICHT BESTANDEN: Klon \S+: gehört nicht root, ist für andere schreibbar/,
    text: "Installer: „Klon …: gehört nicht root“ (Eigentümer im Namensraum „nobody“)",
  },
];

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[A-Za-z]`, "g");
export const ansiEntfernen = (t) => String(t).replace(ANSI, "");

const zahl = (s) => Number.parseInt(s, 10);

/** Zerlegt eine vitest-Zusammenfassung („443 failed | 26921 passed | 24 skipped (27420)“). */
export function zusammenfassungZeile(rest) {
  const r = { failed: 0, passed: 0, skipped: 0, todo: 0, expectedFail: 0, gesamt: null };
  const m = /\((\d+)\)\s*$/.exec(rest);
  if (m) r.gesamt = zahl(m[1]);
  for (const teil of rest.split("|")) {
    const t = /(\d+)\s+(failed|passed|skipped|todo|expected fail)\b/.exec(teil);
    if (!t) continue;
    r[t[2] === "expected fail" ? "expectedFail" : t[2]] = zahl(t[1]);
  }
  return r;
}

/** Je Datei Gesamtzahl und rote Fälle aus den Dateizeilen („✓ pruefungen/x.test.js (194 tests | 147 failed) 12ms“). */
export function dateizeilen(text) {
  const d = {};
  const re = /^\s*[✓❯×↓]\s+(\S+\.test\.[cm]?[jt]sx?)\s+\((\d+) tests?((?: \| \d+ (?:failed|skipped|todo))*)\)/gm;
  for (const m of text.matchAll(re)) {
    const f = /(\d+) failed/.exec(m[3]);
    const s = /(\d+) skipped/.exec(m[3]);
    d[m[1]] = { tests: zahl(m[2]), failed: f ? zahl(f[1]) : 0, skipped: s ? zahl(s[1]) : 0 };
  }
  return d;
}

/** Zusammenfassungsblock: die Zeilen unmittelbar vor der letzten „Duration“-Zeile (Anker am Logende des Berichts). */
export function zusammenfassungBereich(text) {
  const z = text.split("\n");
  let d = -1;
  for (let i = z.length - 1; i >= 0; i--) {
    if (/^\s*Duration\s{2,}\S/.test(z[i])) {
      d = i;
      break;
    }
  }
  return d < 0 ? null : z.slice(Math.max(0, d - 12), d + 1).join("\n");
}

/** Liest die Textausgabe eines vitest-Gesamtlaufs. Widersprüche stehen in `probleme`; dann keine Zahl behaupten. */
export function gesamtlaufLesen(roh) {
  const text = ansiEntfernen(roh).replace(/\r\n/g, "\n");
  const probleme = [];
  const bereich = zusammenfassungBereich(text);
  if (bereich === null) probleme.push("Zeile „Duration“ fehlt: Zusammenfassung nicht am Logende verankert (Lauf abgebrochen oder Log abgeschnitten)");
  const tz = bereich && /^\s*Tests\s{2,}(.+)$/m.exec(bereich);
  const fz = bereich && /^\s*Test Files\s{2,}(.+)$/m.exec(bereich);
  const ez = bereich && /^\s*Errors\s{2,}(\d+) errors?/m.exec(bereich);
  if (!tz) probleme.push("Zusammenfassungszeile „Tests …“ fehlt (Lauf abgebrochen oder Log abgeschnitten)");
  if (!fz) probleme.push("Zusammenfassungszeile „Test Files …“ fehlt");
  const tests = tz ? zusammenfassungZeile(tz[1]) : null;
  const dateien = fz ? zusammenfassungZeile(fz[1]) : null;
  if (tests && tests.gesamt === null) probleme.push("Gesamtzahl der Tests in Klammern fehlt");
  // „Unhandled Errors“ gilt auch ohne Zeile „Errors N“ als Fehler (mindestens einer).
  const unbehandelt = Math.max(ez ? zahl(ez[1]) : 0, /^⎯+ Unhandled (?:Errors?|Rejections?)\b/m.test(text) ? 1 : 0);

  // Fehlschlagblöcke: aufeinanderfolgende „ FAIL  …“-Zeilen teilen sich die darauffolgende Meldung.
  const zeilen = text.split("\n");
  const fehlschlaege = [];
  let start = zeilen.findIndex((z) => /^⎯+ (?:Failed Tests|Failed Suites)\b/.test(z));
  let kopf = [];
  let koerper = [];
  const leeren = () => {
    for (const k of kopf) fehlschlaege.push({ kopf: k, meldung: koerper.join("\n").trim() });
    kopf = [];
    koerper = [];
  };
  if (start >= 0) {
    for (const z of zeilen.slice(start)) {
      if (/^⎯{3,}\[\d+\/\d+\]⎯*\s*$/.test(z) || /^⎯+ .+ ⎯+\s*$/.test(z)) {
        leeren();
        continue;
      }
      const m = /^ FAIL {2}(.+?)\s*$/.exec(z);
      if (m) {
        if (koerper.length) leeren();
        kopf.push(m[1]);
        continue;
      }
      if (kopf.length) koerper.push(z);
    }
    leeren();
  }
  for (const f of fehlschlaege) {
    const i = f.kopf.indexOf(" > ");
    f.suite = i < 0;
    f.datei = i < 0 ? f.kopf.split(/\s+/)[0] : f.kopf.slice(0, i);
    f.erste = (f.meldung.split("\n").find((l) => l.trim() !== "") || "").trim();
  }
  const testFehl = fehlschlaege.filter((f) => !f.suite);
  if (tests) {
    if (testFehl.length !== tests.failed)
      probleme.push(`Fehlschlagblöcke (${testFehl.length}) stimmen nicht mit „${tests.failed} failed“ überein`);
    if (tests.passed === 0) probleme.push("kein einziger Test bestanden (leere oder vollständig übersprungene Suite)");
    const sumTeile = tests.failed + tests.passed + tests.skipped + tests.todo + tests.expectedFail;
    if (tests.gesamt !== null && sumTeile !== tests.gesamt)
      probleme.push(`Teilzahlen (${sumTeile}) ergeben nicht die Gesamtzahl (${tests.gesamt})`);
  }
  if (dateien && unbehandelt === 0) {
    const verschieden = new Set(fehlschlaege.map((f) => f.datei)).size;
    if (verschieden !== dateien.failed)
      probleme.push(`Dateien mit Fehlschlägen (${verschieden}) stimmen nicht mit „${dateien.failed} failed“ bei Test Files überein`);
  }
  return {
    probleme,
    tests,
    dateienZusammenfassung: dateien,
    unbehandelt,
    fehlschlaege,
    dateien: dateizeilen(text),
    wurzel: (/^\s*RUN\s+v\S+\s+(\S+)/m.exec(text) || [])[1] || null,
  };
}

/** Ordnet jeden Fehlschlag ein. `gegenprobe`: Menge der Köpfe, die in der Gegenprobe rot waren (oder null). */
export function klassifizieren(fehlschlaege, gegenprobe = null) {
  const isolierung = [];
  const echt = [];
  for (const f of fehlschlaege) {
    if (f.suite) {
      echt.push({ ...f, grund: "Datei- oder Suitefehler (nicht auf Einzelfälle zurückführbar)" });
    } else if (!ISOLIERUNGSDATEIEN.includes(f.datei)) {
      echt.push({ ...f, grund: "Datei gehört nicht zu den Isolierungsdateien" });
    } else {
      const g = GRUND_MERKMALE.find((x) => x.muster.test(f.erste));
      if (g) isolierung.push({ ...f, art: "direkt", merkmal: g.id });
      else if (gegenprobe && gegenprobe.has(f.kopf) && /timed out|timeout|Zeitüberschreitung/i.test(f.erste))
        echt.push({ ...f, grund: "Zeitüberschreitung (kann Last statt Namensraum sein), nie ohne Weiteres Isolierungsfall" });
      else if (gegenprobe && gegenprobe.has(f.kopf)) isolierung.push({ ...f, art: "folge", merkmal: "gegenprobe" });
      else
        echt.push({
          ...f,
          grund: gegenprobe
            ? "edeploy-Datei, aber weder Namensraum-Grund in der Meldung noch in der Gegenprobe rot"
            : "edeploy-Datei, aber ohne Namensraum-Grund in der Meldung und ohne Gegenprobe",
        });
    }
  }
  return { isolierung, echt };
}

/** Liest die Ausgabe von werkzeug/tor-pruefungen.sh. Die Schlusszeile gibt das Skript nur bei Erfolg aus (set -e). */
export function nachlaufLesen(roh, exitCode = null) {
  const text = ansiEntfernen(roh).replace(/\r\n/g, "\n");
  const probleme = [];
  const sz = /^Tor-Prüfungen: (\d+) gesamt, (\d+) grün, (\d+) rot, (\d+) übersprungen, (\d+) offen\s*$/m.exec(text);
  const bereich = zusammenfassungBereich(text);
  const tz = bereich && /^\s*Tests\s{2,}(.+)$/m.exec(bereich);
  const dateien = dateizeilen(text);
  const r = { exit: exitCode, dateien, probleme, schluss: null, gesamt: null, gruen: null, bestanden: false };
  if (exitCode === 97) {
    const grund = text.split("\n").find((l) => l.trim() !== "");
    probleme.push(`Voraussetzung fehlt (Exitcode 97): nichts ausgeführt${grund ? `; ${schwaerzen(grund, 160)}` : ""}`);
  }
  if (!sz) {
    probleme.push("Schlusszeile „Tor-Prüfungen: …“ fehlt: der Lauf ist nicht grün durchgelaufen");
    if (tz) {
      const t = zusammenfassungZeile(tz[1]);
      r.gesamt = t.gesamt;
      r.gruen = t.passed;
    }
    return r;
  }
  const [gesamt, gruen, rot, uebersprungen, offen] = sz.slice(1).map(zahl);
  r.schluss = { gesamt, gruen, rot, uebersprungen, offen };
  r.gesamt = gesamt;
  r.gruen = gruen;
  if (exitCode !== null && exitCode !== 0) probleme.push(`Exitcode ${exitCode} statt 0`);
  if (!(gesamt > 0)) probleme.push("keine Tests ausgeführt");
  if (gruen !== gesamt) probleme.push(`nur ${gruen} von ${gesamt} grün`);
  if (rot || uebersprungen || offen) probleme.push(`${rot} rot, ${uebersprungen} übersprungen, ${offen} offen`);
  if (!tz) probleme.push("vitest-Zusammenfassung („Tests …“ vor „Duration“) fehlt neben der Schlusszeile");
  else {
    const t = zusammenfassungZeile(tz[1]);
    if (t.passed !== gruen || t.failed !== 0 || t.skipped !== 0) probleme.push("Schlusszeile widerspricht der vitest-Zusammenfassung");
  }
  for (const f of TOR_DATEIEN) {
    const d = dateien[f];
    if (!d) probleme.push(`Datei ${f} fehlt im Nachlauf`);
    else if (d.failed || d.skipped) probleme.push(`Datei ${f}: ${d.failed} rot, ${d.skipped} übersprungen`);
  }
  // Hinweis: „gruen !== gesamt“ und „rot/übersprungen/offen“ decken sich gegenseitig; beides bleibt als doppelte Absicherung.
  r.bestanden = probleme.length === 0;
  return r;
}

const GEHEIM = /\b(passwor\w*|token\w*|secret\w*|schluessel\w*|geheim\w*|cookie|authorization|bearer)\b(\s*[:=]\s*|\s+)\S+/gi;

/** Kürzt und schwärzt eine Meldungszeile für das Blatt (kein Geheimnis, keine langen Hex-/Base64-Folgen). */
export function schwaerzen(s, max = 200) {
  let t = String(s).replace(GEHEIM, "$1$2<geschwärzt>").replace(/[0-9a-fA-F]{24,}/g, "<hex>").replace(/[A-Za-z0-9+/=_-]{40,}/g, "<lang>");
  t = t.replace(/\|/g, "\\|").replace(/`/g, "'");
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

const kurz = (p) => p.replace(/^pruefungen\//, "");

/**
 * Führt Gesamtlauf, Einordnung und Nachlauf zusammen.
 * @returns {{urteil:string, exit:number, zahlen:object, markdown:string}}
 */
export function ausweisBilden({ gesamt, klasse, nachlauf, gegenprobe = null, meta = {} }) {
  const probleme = [...gesamt.probleme];
  const iso = klasse.isolierung;
  const echt = klasse.echt;
  const X = gesamt.tests ? gesamt.tests.passed : null;
  const Y = gesamt.tests ? gesamt.tests.failed : null;
  const I = iso.length;
  const Z = echt.length + gesamt.unbehandelt;
  const nachProbleme = [];
  if (I > 0) {
    if (!nachlauf) nachProbleme.push("Nachprüfung nicht ausgeführt");
    else {
      nachProbleme.push(...nachlauf.probleme);
      for (const f of [...new Set(iso.map((x) => x.datei))]) {
        const g = gesamt.dateien[f];
        const n = nachlauf.dateien[f];
        if (!g) nachProbleme.push(`${f}: Testzahl im Gesamtlauf nicht ermittelbar`);
        else if (n && g.tests !== n.tests) nachProbleme.push(`${f}: ${g.tests} Tests im Gesamtlauf, ${n.tests} im Nachlauf (anderer Stand?)`);
      }
    }
    // Fail-closed: ohne ausdrücklich übergebene (leere) Liste gilt der Stand als ungeprüft.
    if (Array.isArray(meta.begrenzungen)) nachProbleme.push(...meta.begrenzungen);
    else nachProbleme.push("Stand von Gesamtlauf und Nachlauf nicht geprüft");
  }
  const nachlaufOk = I > 0 && nachProbleme.length === 0 && !!nachlauf && nachlauf.bestanden;

  let urteil;
  if (probleme.length) urteil = "UNKLAR";
  else if (Z > 0) urteil = "ROT";
  else if (I === 0) urteil = "GRUEN";
  else if (!nachlaufOk) urteil = "NICHT_NACHGEWIESEN";
  else urteil = "AUSGEWIESEN";
  const exit = { GRUEN: 0, AUSGEWIESEN: 10, ROT: 1, NICHT_NACHGEWIESEN: 1, UNKLAR: 2 }[urteil];

  const jeDatei = {};
  for (const f of ISOLIERUNGSDATEIEN) jeDatei[f] = { direkt: 0, folge: 0 };
  for (const x of iso) jeDatei[x.datei][x.art === "direkt" ? "direkt" : "folge"]++;

  const nachText = nachlauf && nachlauf.gesamt !== null && nachlauf.gruen !== null ? `${nachlauf.gruen}/${nachlauf.gesamt} grün` : "kein Ergebnis";
  const teilSumme = (fn) => ISOLIERUNGSDATEIEN.reduce((s, f) => s + fn(f), 0);
  const nachIso = nachlaufOk ? `${teilSumme((f) => nachlauf.dateien[f].tests)}/${teilSumme((f) => nachlauf.dateien[f].tests)}` : null;

  const sicherSkip = gesamt.tests && (gesamt.tests.skipped || gesamt.tests.todo) ? ` (${gesamt.tests.skipped} übersprungen und ${gesamt.tests.todo} offene Fälle sind nicht mitgezählt)` : "";
  const kopfzeile =
    urteil === "UNKLAR"
      ? "Gesamtlauf nicht auswertbar; es wird keine Zahl behauptet."
      : `Gesamt ${X} bestanden / ${Y} fehlgeschlagen = ${I} bekannte Isolierungsfälle (separat nachgewiesen: ${
          I === 0 ? "nicht erforderlich" : nachlaufOk ? `${nachText} in ${TOR_DATEIEN.length} Dateien, davon ${nachIso} in den ${ISOLIERUNGSDATEIEN.length} Dateien der Isolierungsfälle` : "NEIN"
        }) + ${Z} echte`;
  const urteilText = {
    GRUEN: `Vollständig grün: der Gesamtlauf hat keinen Fehlschlag${sicherSkip}.`,
    AUSGEWIESEN:
      "Gesamtlauf NICHT bestanden. Alle Fehlschläge sind bekannte Isolierungsfälle (Umgebungsgrenze), keiner ist ein echter Fehlschlag; die Isolierungsfälle sind getrennt nachgewiesen (Abschnitt Nachprüfung) und gelten im Gesamtlauf weiterhin als nicht bestanden.",
    ROT: `${Z} echte Fehlschläge.`,
    NICHT_NACHGEWIESEN: "Es gibt Isolierungsfälle, aber ihre Nachprüfung fehlt, ist unvollständig, nicht belegt oder nicht vergleichbar (Abschnitt Nachprüfung). Kein positiver Befund.",
    UNKLAR: "Der Gesamtlauf ist nicht eindeutig auswertbar.",
  }[urteil];

  const md = [];
  md.push("# Ausweisblatt Gesamtlauf", "");
  md.push(`- Erstellt: ${meta.zeit || "-"}`);
  md.push(`- Gesamtlauf-Log: ${meta.logName || "-"} (sha256 ${meta.logSha || "-"}); Worktree laut Log: ${gesamt.wurzel ? basename(gesamt.wurzel) : "unbekannt"}`);
  md.push(`- Stand des Gesamtlaufs: ${meta.standGesamt ? `${meta.standGesamt} (Angabe des Aufrufers, nicht aus dem Log belegt)` : "NICHT BELEGT"}; Stand des Nachlaufs: ${meta.standNach || "unbekannt"}`);
  md.push("", "## Ergebnis", "", `**${urteil}** – ${urteilText}`, "", kopfzeile, "");
  if (gesamt.tests) {
    const t = gesamt.tests;
    md.push(`Gesamtlauf (vitest): ${t.passed} bestanden, ${t.failed} fehlgeschlagen, ${t.skipped} übersprungen, ${t.todo} offen (todo), ${t.expectedFail} erwartet fehlgeschlagen, ${t.gesamt ?? "?"} insgesamt.`, "");
  }
  if (probleme.length) {
    md.push("Widersprüche im Gesamtlauf-Log:", "", ...probleme.map((p) => `- ${p}`), "");
  }
  md.push("## Bekannte Isolierungsfälle", "");
  md.push("| Datei | Fälle | davon mit Grund in der Meldung | davon Folgefehler (Gegenprobe) | Bezug 14.12. |", "|---|---:|---:|---:|---:|");
  for (const f of ISOLIERUNGSDATEIEN) {
    const j = jeDatei[f];
    md.push(`| ${kurz(f)} | ${j.direkt + j.folge} | ${j.direkt} | ${j.folge} | ${BEZUG_1214[f]} |`);
  }
  md.push(`| **Summe** | **${I}** | ${iso.filter((x) => x.art === "direkt").length} | ${iso.filter((x) => x.art === "folge").length} | ${Object.values(BEZUG_1214).reduce((a, b) => a + b, 0)} |`, "");
  const folgen = iso.filter((x) => x.art === "folge");
  if (folgen.length) {
    const gruppen = new Map();
    for (const x of folgen) {
      const k = schwaerzen(x.erste.replace(/\/tmp\/[^\s'"]+/g, "/tmp/…").replace(/\d+/g, "N"), 110);
      gruppen.set(k, (gruppen.get(k) || 0) + 1);
    }
    md.push("Folgefehler nach Meldungsform (ein abweichender Text fällt hier auf):", "");
    md.push("| Anzahl | Meldung (Zahlen und Pfade normiert) |", "|---:|---|");
    for (const [k, n] of [...gruppen].sort((a, b) => b[1] - a[1]).slice(0, 20)) md.push(`| ${n} | ${k || "(leer)"} |`);
    if (gruppen.size > 20) md.push(`| … | ${gruppen.size - 20} weitere Formen |`);
    md.push("");
  }
  if (gegenprobe) {
    md.push(`Gegenprobe (isoliert.sh, drei Dateien): ${gegenprobe.ausgefuehrt ? `${gegenprobe.rot} Fälle rot` : `nicht ausgeführt (${gegenprobe.grund})`}.`, "");
  }
  md.push("## Echte Fehlschläge", "");
  if (Z === 0) md.push("Keine.", "");
  else {
    md.push(`${Z} Fälle${gesamt.unbehandelt ? ` (davon ${gesamt.unbehandelt} unbehandelte Fehler außerhalb von Testfällen)` : ""}:`, "");
    for (const e of echt.slice(0, 60)) md.push(`- \`${schwaerzen(e.kopf, 220)}\` – ${e.grund}${e.erste ? `; Meldung: ${schwaerzen(e.erste)}` : ""}`);
    if (echt.length > 60) md.push(`- … und ${echt.length - 60} weitere`);
    md.push("");
  }
  md.push("## Nachprüfung der Isolierungsfälle", "");
  if (!nachlauf) md.push(`Nicht ausgeführt${meta.nachlaufGrund ? ` (${meta.nachlaufGrund})` : ""}.`, "");
  else {
    md.push(`- Quelle: ${meta.nachlaufQuelle || "-"}${meta.nachlaufSha ? ` (sha256 ${meta.nachlaufSha})` : ""}`);
    md.push(`- Ergebnis: ${nachText}${nachlauf.schluss ? `, ${nachlauf.schluss.rot} rot, ${nachlauf.schluss.uebersprungen} übersprungen, ${nachlauf.schluss.offen} offen` : ""}; Exitcode ${nachlauf.exit ?? "unbekannt (übernommenes Log)"}`);
    md.push("", "| Datei | Tests Nachlauf | rot | Tests Gesamtlauf |", "|---|---:|---:|---:|");
    for (const f of TOR_DATEIEN) {
      const n = nachlauf.dateien[f];
      const g = gesamt.dateien[f];
      md.push(`| ${kurz(f)} | ${n ? n.tests : "-"} | ${n ? n.failed : "-"} | ${g ? g.tests : "-"} |`);
    }
    md.push("");
  }
  if (nachProbleme.length) md.push("Mängel der Nachprüfung:", "", ...nachProbleme.map((p) => `- ${p}`), "");
  md.push("## Grundlage und Grenzen", "");
  md.push(
    "- Ursache: Der Gesamtlauf läuft in werkzeug/isoliert.sh, also in einem unprivilegierten Benutzernamensraum. Darin ist nur die eigene UID abgebildet; Wurzel und Systemwerkzeuge (`/`, `/usr/bin/git`, `/usr/bin/ssh-keygen`) gehören dort „nobody“. Das Freigabetor verlangt Eigentümer root oder den Ausführenden und bricht fail-closed ab (richtiges Verhalten). Ein Namensraum mit abgebildeter UID 0 des Rechners ist ohne Rechte nicht herstellbar.",
    "- Nachlauf: werkzeug/tor-pruefungen.sh (ohne Namensraum, Netz per seccomp gesperrt, geleerte Umgebung). Schwächere Abschottung als isoliert.sh (Dateisystem, Prozesse und Pfad-Sockets bleiben erreichbar); nur für diese sieben Prüfdateien, die die CI ebenso ausführt.",
    "- Die Zuordnung „Isolierungsfall“ beruht auf der Meldung (Grund genannt) oder der Gegenprobe (Folgefehler); sie ist kein Beweis, dass nie ein echter Fehler im Namensraum verdeckt bleibt. Der Nachlauf zeigt nur, dass diese Prüfungen ohne Namensraum bestehen.",
    "- Nicht Gegenstand: Browser/e2e, Docker/VPS, die übrigen Auslieferungsbedingungen.",
    "",
  );
  return {
    urteil,
    exit,
    zahlen: { bestanden: X, fehlgeschlagen: Y, isolierung: I, echt: Z, jeDatei, nachlaufOk, nachProbleme },
    markdown: md.join("\n"),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Aufruf

const sha = (t) => createHash("sha256").update(t).digest("hex").slice(0, 16);

function git(repo, ...args) {
  const r = spawnSync("git", ["-C", repo, ...args], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

function aufruf(argv) {
  const o = {
    log: null,
    repo: resolve(fileURLToPath(new URL("..", import.meta.url))),
    ausgabe: null,
    stand: null,
    nachlaufLog: null,
    nachlaufStand: null,
    ohneNachlauf: false,
    gegenprobeLog: null,
    gegenprobeStand: null,
    ohneGegenprobe: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const wert = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} braucht einen Wert`);
      return argv[++i];
    };
    if (a === "--log") o.log = wert();
    else if (a === "--repo") o.repo = resolve(wert());
    else if (a === "--ausgabe") o.ausgabe = wert();
    else if (a === "--stand") o.stand = wert();
    else if (a === "--nachlauf-log") o.nachlaufLog = wert();
    else if (a === "--nachlauf-stand") o.nachlaufStand = wert();
    else if (a === "--gegenprobe-stand") o.gegenprobeStand = wert();
    else if (a === "--ohne-nachlauf") o.ohneNachlauf = true;
    else if (a === "--gegenprobe-log") o.gegenprobeLog = wert();
    else if (a === "--ohne-gegenprobe") o.ohneGegenprobe = true;
    else throw new Error(`unbekannte Option ${a}`);
  }
  if (!o.log) throw new Error("--log fehlt");
  for (const [n, v] of [["--stand", o.stand], ["--nachlauf-stand", o.nachlaufStand], ["--gegenprobe-stand", o.gegenprobeStand]])
    if (v !== null && !/^[0-9a-f]{7,40}$/.test(v)) throw new Error(`${n} erwartet einen Commit (7 bis 40 Hexzeichen)`);
  if (o.nachlaufLog && o.ohneNachlauf) throw new Error("--nachlauf-log und --ohne-nachlauf schließen sich aus");
  if (o.gegenprobeLog && o.ohneGegenprobe) throw new Error("--gegenprobe-log und --ohne-gegenprobe schließen sich aus");
  return o;
}

/** Fährt tor-pruefungen.sh nach; liefert { text, exit } oder { grund }. */
export function nachlaufAusfuehren(repo, zeitS = 1500) {
  const skript = join(repo, "werkzeug", "tor-pruefungen.sh");
  if (!existsSync(skript)) return { grund: "werkzeug/tor-pruefungen.sh fehlt" };
  const r = spawnSync(skript, [], { cwd: repo, encoding: "utf8", maxBuffer: 512 * 1024 * 1024, timeout: zeitS * 1000 });
  if (r.error || r.status === null) return { grund: `Lauf nicht beendet (${r.error ? r.error.code || r.error.message : r.signal})` };
  return { text: `${r.stdout}\n${r.stderr}`, exit: r.status };
}

/** Fährt die drei Isolierungsdateien in isoliert.sh (Umgebung des Gesamtlaufs); liefert { text, exit } oder { grund }. */
export function gegenprobeAusfuehren(repo, zeitS = 1300) {
  const skript = join(repo, "werkzeug", "isoliert.sh");
  if (!existsSync(skript)) return { grund: "werkzeug/isoliert.sh fehlt" };
  const args = ["--zeit", String(zeitS - 60), "--", "node", "node_modules/vitest/vitest.mjs", "run", ...ISOLIERUNGSDATEIEN, "--testTimeout=60000"];
  const r = spawnSync(skript, args, { cwd: repo, encoding: "utf8", maxBuffer: 512 * 1024 * 1024, timeout: zeitS * 1000 });
  if (r.error || r.status === null) return { grund: `Lauf nicht beendet (${r.error ? r.error.code || r.error.message : r.signal})` };
  if (r.status === 97 || r.status === 124) {
    const z = String(r.stderr || "").split("\n").find((l) => l.trim() !== "");
    return { grund: `isoliert.sh Exitcode ${r.status}${z ? `: ${schwaerzen(z, 200)}` : ""}` };
  }
  return { text: `${r.stdout}\n${r.stderr}`, exit: r.status };
}

/** Eingaben der sieben Tor-Dateien: Änderungen daran machen einen Nachlauf auf anderem Stand unvergleichbar. */
export const EINGABEN = ["tor", "deploy", ".github", "werkzeug/release-pruefung.mjs", "werkzeug/tor-pruefungen.sh", "werkzeug/isoliert.sh", "pruefungen/edeploy1*"];

const vollerStand = (repo, ref) => git(repo, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`);

/** Sind die Eingaben der Tor-Prüfungen in beiden Ständen gleich? { ok, grund } */
export function eingabenGleich(repo, a, b) {
  const va = vollerStand(repo, a);
  const vb = vollerStand(repo, b);
  if (!va) return { ok: false, grund: `Stand ${a} im Repository nicht auffindbar` };
  if (!vb) return { ok: false, grund: `Stand ${b} im Repository nicht auffindbar` };
  if (va === vb) return { ok: true };
  const r = spawnSync("git", ["-C", repo, "diff", "--quiet", va, vb, "--", ...EINGABEN], { encoding: "utf8" });
  if (r.status === 0) return { ok: true };
  if (r.status === 1) return { ok: false, grund: `Stand ${a.slice(0, 8)} und ${b.slice(0, 8)} unterscheiden sich in den Eingaben der Tor-Prüfungen (tor/, deploy/, .github/, edeploy-Prüfungen, tor-pruefungen.sh, isoliert.sh)` };
  return { ok: false, grund: "Standvergleich nicht möglich (git-Fehler)" };
}

/** Arbeitsbaum des Nachlaufs: keine Änderung an verfolgten Dateien, nichts Unverfolgtes in den Eingaben. */
export function sauberProbleme(repo) {
  const a = git(repo, "status", "--porcelain", "--untracked-files=no");
  const b = git(repo, "status", "--porcelain", "--untracked-files=all", "--", ...EINGABEN);
  if (a === null || b === null) return ["Zustand des Arbeitsbaums nicht ermittelbar (kein Git-Repository?)"];
  const p = [];
  if (a !== "") p.push("Arbeitsbaum des Nachlaufs nicht sauber (geänderte verfolgte Dateien)");
  if (b !== "") p.push("Unverfolgte Dateien in den Eingaben der Tor-Prüfungen (tor/, deploy/, .github/, edeploy1*)");
  return p;
}

export function hauptlauf(argv, { jetzt = () => new Date().toISOString() } = {}) {
  let o;
  try {
    o = aufruf(argv);
  } catch (e) {
    process.stderr.write(`gesamtlauf-ausweisen: ${e.message}\n`);
    return 64;
  }
  if (!existsSync(o.log)) {
    process.stderr.write(`gesamtlauf-ausweisen: Log ${o.log} nicht gefunden\n`);
    return 97;
  }
  const logText = readFileSync(o.log, "utf8");
  const gesamt = gesamtlaufLesen(logText);
  const meta = { zeit: jetzt(), logName: basename(o.log), logSha: sha(logText), standGesamt: o.stand, begrenzungen: [] };
  const begr = new Set();
  if (!o.stand) begr.add("Stand des Gesamtlaufs nicht belegt (--stand fehlt)");
  // Bindung eines Laufs (frisch im Repository oder übernommen) an den Stand des Gesamtlaufs.
  const frischBinden = (name) => {
    if (o.stand) {
      const g = eingabenGleich(o.repo, o.stand, "HEAD");
      if (!g.ok) begr.add(`${name}: ${g.grund}`);
    }
    for (const p of sauberProbleme(o.repo)) begr.add(`${name}: ${p}`);
    meta.standNach = git(o.repo, "rev-parse", "--short=8", "HEAD") || "unbekannt";
  };
  const uebernommenBinden = (name, flag, st) => {
    if (!st) begr.add(`${name} übernommen, aber ohne Standangabe (${flag} fehlt)`);
    else if (o.stand) {
      const g = eingabenGleich(o.repo, o.stand, st);
      if (!g.ok) begr.add(`${name}: ${g.grund}`);
    }
  };

  // Gegenprobe nur, wenn Folgefehler vorkommen (edeploy-Fehlschläge ohne eigenen Grund in der Meldung).
  const ohne = klassifizieren(gesamt.fehlschlaege, null);
  const offen = ohne.echt.some((e) => !e.suite && ISOLIERUNGSDATEIEN.includes(e.datei));
  let gegenprobe = null;
  let menge = null;
  if (offen && !o.ohneGegenprobe && !gesamt.probleme.length) {
    let g;
    if (o.gegenprobeLog) {
      g = { text: readFileSync(o.gegenprobeLog, "utf8") };
      uebernommenBinden("Gegenprobe", "--gegenprobe-stand", o.gegenprobeStand);
    } else {
      g = gegenprobeAusfuehren(o.repo);
      frischBinden("Gegenprobe");
    }
    if (g.text === undefined) gegenprobe = { ausgefuehrt: false, grund: g.grund };
    else {
      const gl = gesamtlaufLesen(g.text);
      if (gl.probleme.length) gegenprobe = { ausgefuehrt: false, grund: `Gegenprobe nicht auswertbar: ${gl.probleme[0]}` };
      else {
        menge = new Set(gl.fehlschlaege.filter((f) => !f.suite).map((f) => f.kopf));
        gegenprobe = { ausgefuehrt: true, rot: menge.size };
      }
    }
  }
  const klasse = klassifizieren(gesamt.fehlschlaege, menge);

  // Nachlauf nur, wenn es etwas nachzuweisen gibt.
  let nachlauf = null;
  if (klasse.isolierung.length > 0) {
    if (o.ohneNachlauf) meta.nachlaufGrund = "--ohne-nachlauf";
    else if (o.nachlaufLog) {
      const t = readFileSync(o.nachlaufLog, "utf8");
      nachlauf = nachlaufLesen(t, null);
      meta.nachlaufQuelle = `übernommen aus ${basename(o.nachlaufLog)}`;
      meta.nachlaufSha = sha(t);
      meta.standNach = o.nachlaufStand || "unbekannt";
      uebernommenBinden("Nachlauf", "--nachlauf-stand", o.nachlaufStand);
    } else {
      const n = nachlaufAusfuehren(o.repo);
      frischBinden("Nachlauf");
      if (n.text === undefined) meta.nachlaufGrund = n.grund;
      else {
        nachlauf = nachlaufLesen(n.text, n.exit);
        meta.nachlaufQuelle = "neu ausgeführt: werkzeug/tor-pruefungen.sh";
        meta.nachlaufSha = sha(n.text);
      }
    }
  }
  meta.begrenzungen = [...begr];
  const a = ausweisBilden({ gesamt, klasse, nachlauf, gegenprobe, meta });
  if (o.ausgabe) writeFileSync(o.ausgabe, `${a.markdown}\n`);
  else process.stdout.write(`${a.markdown}\n`);
  const z = a.zahlen;
  process.stderr.write(`gesamtlauf-ausweisen: ${a.urteil} (bestanden ${z.bestanden}, fehlgeschlagen ${z.fehlgeschlagen} = Isolierung ${z.isolierung} + echt ${z.echt})\n`);
  return a.exit;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = hauptlauf(process.argv.slice(2));
}
