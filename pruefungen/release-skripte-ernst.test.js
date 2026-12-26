/* ==========================================================================
   Skript-Ernstprüfung (Umgehungsschutz der Release-Schutzkette)

   Die Pflicht-Checks rufen `npm run ...`-Skripte aus package.json auf (ungeschützt). Ein entwertetes Skript
   (`... || true`, `echo vitest run`, geleerte Dateiliste) ließe Verdrahtung/CI-Abdeckung grün, obwohl nichts mehr
   prüfen kann. Dieser Test liest die aus den Workflows aufgerufenen Skripte (rekursiv) und verlangt:
   - jedes Segment (getrennt an `&&`) hat eine bekannte Form (vitest run, node pruefungen|werkzeug/..., npm run, tsc, ...),
   - keine Fehler-Schlucker (`||`, `;`, `|`, `&`, echo, exit, true, `>`), keine Abschwächung (--passWithNoTests, --bail,
     -t/--testNamePattern, --exclude),
   - mindestens eine Testdatei je vitest-Skript, jede genannte Datei existiert (bzw. der Präfix trifft eine Datei),
   - die Zahl der Dateien je Skript fällt nicht unter MINDEST (Erhöhung erlaubt, Senkung macht den Test rot).
   Die Tabelle steht bewusst HIER: das Muster /pruefungen/release-*.test.js liegt unter CODEOWNERS (Betreiber-Freigabe).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname, posix } from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = join(dirname(fileURLToPath(import.meta.url)), "..");
const WORKFLOWS = ["pruefung.yml", "deploy.yml", "sicherheit.yml", "staging-gate.yml"];

// Stand 2026-11-29 (aus dem damaligen package.json abgeleitet). Skripte mit nur einer Datei brauchen keinen Eintrag (Mindestwert 1).
const MINDEST = {
  "pruefung:abnahme-ab": 2,
  "pruefung:abnahme-c": 3,
  "pruefung:acc45-werkzeuge": 13,   // 2026-12-03 W8: kennzahlen.test.js
  "pruefung:be1-konto-widerrufbuch": 2,
  "pruefung:betreiber-zweifaktor": 4,
  "pruefung:branchenmodule": 7,   // 2026-12-03 W7: Ausnahmeweg lesbar (W7-1); modul-stil-v4 über den Präfix modul- (W7-2)
  "pruefung:bremse-wp47": 2,
  "pruefung:ci-abdeckung": 2,
  "pruefung:datenintegritaet": 12,
  "pruefung:doku": 4,
  "pruefung:durchsatz": 2,
  "pruefung:e2e-flaechen": 6,
  "pruefung:einladungen": 3,
  "pruefung:entwuerfe": 2,
  "pruefung:erstbefuellung": 2,
  "pruefung:erstleitung": 7,
  "pruefung:fachpruefung": 6,
  "pruefung:g9": 6,
  "pruefung:geo": 6,
  "pruefung:gesund": 2,   // 2026-12-03 W5 Schalterplan B8: Alarm über CENTRIC_ALARM_WEBHOOK Ende zu Ende (echter Server, lokaler HTTPS-Empfänger)
  "pruefung:hilfe-assistent": 3,
  "pruefung:imp6-mehrfachmodelle": 8,
  "pruefung:import-endpunkt": 3,
  "pruefung:import-oberflaeche": 8,   // 2026-12-03 W5: Importgrenze 10 MB vor dem Senden (I-1); Import-Recht aus einer Quelle
  "pruefung:import-parser": 2,
  "pruefung:intelligence-planer-kern": 3,
  "pruefung:intelligence-planer-rest": 44,
  "pruefung:intelligence-sonstige": 104,
  "pruefung:kalender": 3,   // 2026-12-03 W5: Exportwege (ICS RFC 5545, CSV-Zeichensatz/Dateinamen, Auskunft vom Server, Mandantengrenze)
  "pruefung:konto-faktor-pflicht": 3,   // 2026-12-03 W6b: E-16 (e16-zweifaktor-pflicht, e16-zweifaktor-oberflaeche)
  "pruefung:kontowiederherstellung-verlust": 6,   // 2026-12-03 W6b: Verlustbuch (O1); W6c: Benachrichtigung I.11, Faktoralter H1; E-7-Prüfung
  "pruefung:branchschutz": 1,
  "pruefung:mail-push-anbieter": 3,   // 2026-12-03 W5: jede Mail-Art einmal echt über einen lokalen TLS-SMTP-Empfänger (Live-Vorbereitung)
  "pruefung:mail-push-handler": 7,   // 2026-12-03 W5: Push-Schlüssel mit Sitzung, Schalterstand (P-1, P-2); Klickziel, Umschalten ohne Ganzspeichern; W1: Abfrage Mailbestätigung nur bei Schalter
  "pruefung:modulabnahme": 2,
  "pruefung:modulaktiv": 3,
  "pruefung:person-eintritt": 4,
  "pruefung:pwa": 3,
  "pruefung:qs-zeitbasis": 2,
  "pruefung:querschnitt": 48,   // 2026-12-03 W5 (D14): Ansicht 13 Sondereinsätze nach der Referenz; Mindestwert auf den Stand gehoben (47 + 1)
  "pruefung:rechtematrix": 3,
  "pruefung:rechtstexte": 4,
  "pruefung:registrierung-http": 12,   // Registrierung, Konto-Oberfläche, Konto-Testbetrieb, zweiter Faktor, Faktor-Selbstbedienung (W5), Passwort zurücksetzen, Herunterfahren (W6b); Missbrauch Mailweg, verwalter-erneuern.py (W6d); Anspruch je Postfach, Tagesgrenze, unbestätigte Konten (W6e); zugaenge-erneuern.py gegen production (W6g); Freischalt-Prüfung und Überwachung (W6f)
  "pruefung:render": 4,   // 2026-12-03 W5: Verwaltung ohne optionale Listen
  "pruefung:schichtverantwortung": 2,
  "pruefung:schreibhalt": 5,
  "pruefung:schutz-eine": 3,
  "pruefung:selbst": 2,
  "pruefung:selbstauskunft-ui": 3,
  "pruefung:selbstservice": 2,
  "pruefung:sicherheit-intern": 7,
  "pruefung:sicherungen": 3,
  "pruefung:sicherungsschluessel": 4,
  "pruefung:sitzungen": 2,
  "pruefung:smoke-tageswechsel": 6,
  "pruefung:staging-o2": 4,
  "pruefung:v4-tokens": 3,
  "pruefung:warnen": 3,
  "pruefung:wiederherstellen-ui": 2,
  "pruefung:wp-nachtraege": 14,
  "pruefung:wp48-abschluss": 2,
  "pruefung:wp48-gb-oeffnen": 7,
  "pruefung:wp48-loeschlauf": 2,
  "pruefung:zeit-e": 2,
  "pruefung:zeit-tagesformeln": 4,
  "pruefung:zeiterfassung": 26,
  "pruefung:zugaenge-faktor": 3,
};

const FORMEN = [
  /^vitest run\b/,
  /^node (--import \.\/werkzeug\/[\w.-]+\.mjs )?(pruefungen|werkzeug)\/[\w./-]+\.mjs\b/,
  /^npm run [\w:.-]+$/,
  /^tsc -p [\w./-]+$/,
  /^vite build$/,
  /^playwright test$/,
  // W50 (Betreiberentscheidung 04.12.2026 Nr. 9): genau die WCAG-Matrix als eigener CI-Job, ein Projekt; kein freier Filter.
  /^playwright test e2e\/wcag-matrix\.spec\.mjs --project=1024x768$/,
  /^eslint \.$/,
];
const VERBOTEN = [
  [/\|/, "Pipe/oder (|, ||)"],
  [/;/, "Semikolon"],
  [/(^|[^&])&([^&]|$)/, "Hintergrund (&)"],
  [/>/, "Umleitung"],
  [/\b(echo|exit|true|false)\b/, "echo/exit/true/false"],
  [/--passWithNoTests/, "--passWithNoTests"],
  [/--bail/, "--bail"],
  [/(^|\s)-t(\s|=)|--testNamePattern/, "Namensfilter -t"],
  [/--exclude/, "--exclude"],
  [/[\n\r`\\"'$]/, "Zeilenumbruch/Backtick/Backslash/Anführungszeichen/Dollar"],
];
// Strenge Token-Klassifikation für vitest- und node-Segmente: jedes Token ist Pfad, erlaubte Option oder (node) Skript-Argument.
const OPTION = /^(--(testTimeout|hookTimeout|maxWorkers)=\d+|--no-file-parallelism|--trocken|--pruefen)$/;
const PFAD = /^(pruefungen|werkzeug)\/[\w./-]+$/; // ganzes Token: kein ":" (Datei:Zeile-Filter), keine Anführungszeichen
const ARGWORT = /^[A-Za-z][\w:.=-]*$/; // Argument eines node-Skripts (z. B. "rechte")
const IMPORT_OK = ["./werkzeug/betreiber-faktor-vorlauf.mjs"]; // einzige erlaubte --import-Datei (Stand 2026-11-29)

/** Alle aus den Workflows aufgerufenen Skripte samt rekursiv verwiesenen (npm run X). */
export function aufgerufene(skripte, workflowTexte) {
  const gesehen = new Set();
  const ohneKommentar = (t) => t.split("\n").map((z) => z.replace(/(^|\s)#.*$/, "")).join("\n");
  const stapel = workflowTexte.map(ohneKommentar).flatMap((t) => [...t.matchAll(/npm run ([\w:.-]+)/g)].map((m) => m[1]));
  while (stapel.length) {
    const n = stapel.pop();
    if (gesehen.has(n)) continue;
    gesehen.add(n);
    for (const m of String(skripte[n] ?? "").matchAll(/npm run ([\w:.-]+)/g)) stapel.push(m[1]);
  }
  return [...gesehen].sort();
}

/** Verletzte Regeln als Textliste; leer = in Ordnung. `dateiDa(pfad)` prüft Datei bzw. Präfix. */
export function befunde(skripte, namen, mindest, dateiDa) {
  const b = [];
  for (const n of namen) {
    const v = skripte[n];
    if (typeof v !== "string" || !v.trim()) { b.push(n + ": Skript fehlt oder leer"); continue; }
    const ohneDateien = v.replace(/(pruefungen|werkzeug)\/[\w./-]+/g, "X").replace(/&&/g, " ");
    for (const [re, was] of VERBOTEN) if (re.test(ohneDateien)) b.push(n + ": verboten: " + was);
    const dateien = new Set();
    for (const seg of v.split("&&").map((s) => s.trim())) {
      if (!FORMEN.some((f) => f.test(seg))) { b.push(n + ": unbekannte Form: " + seg.slice(0, 40)); continue; }
      const rest = seg.replace(/^node --import (\S+) /, (_m, p) => {
        if (!IMPORT_OK.includes(p)) b.push(n + ": --import nicht in der Positivliste: " + p);
        return "node ";
      });
      if (/^(vitest run|node) /.test(rest)) {
        // vitest: ab dem dritten Wort; node: ab dem Skriptpfad (Argumente des Skripts). Jedes Token streng klassifiziert.
        for (const tok of rest.split(/\s+/).slice(2)) {
          const ok = PFAD.test(tok) || OPTION.test(tok) || (/^node /.test(rest) && ARGWORT.test(tok));
          if (!ok) b.push(n + ": Token nicht erlaubt: " + tok);
        }
      }
      const alle = seg.match(/(?:pruefungen|werkzeug)\/[\w./-]+/g) ?? [];
      for (const r of alle) {
        if (/\.\.|\/\/|\/\.\//.test(r) || posix.normalize(r) !== r) b.push(n + ": unnormalisierter Pfad: " + r);
        if (!dateiDa(r)) b.push(n + ": Datei fehlt: " + r);
      }
      const refs = alle.filter((r) => r.startsWith("pruefungen/"));
      if (/^vitest run/.test(seg) && refs.length === 0) b.push(n + ": vitest ohne Testdatei");
      for (const r of refs) dateien.add(r);
    }
    const soll = mindest[n] ?? 1;
    if (/vitest run/.test(v) && dateien.size < soll) b.push(n + ": nur " + dateien.size + " Testdateien, Mindestzahl " + soll);
  }
  for (const n of Object.keys(mindest)) if (!(n in skripte)) b.push(n + ": Mindestzahl ohne Skript");
  return b;
}

const SKRIPTE = JSON.parse(readFileSync(join(WURZEL, "package.json"), "utf8")).scripts;
const NAMEN = aufgerufene(SKRIPTE, WORKFLOWS.map((f) => readFileSync(join(WURZEL, ".github/workflows", f), "utf8")));
const dateiDa = (p) =>
  existsSync(join(WURZEL, p)) ||
  readdirSync(join(WURZEL, dirname(p))).some((f) => (dirname(p) + "/" + f).startsWith(p));

describe("Skript-Ernstprüfung", () => {
  it("echte package.json: kein entwertetes Pflicht-Skript", () => {
    expect(NAMEN.length).toBeGreaterThan(100);
    expect(befunde(SKRIPTE, NAMEN, MINDEST, dateiDa)).toEqual([]);
  });
  it("jede Mindestzahl gehört zu einem aufgerufenen Skript", () => {
    expect(Object.keys(MINDEST).filter((k) => !NAMEN.includes(k))).toEqual([]);
  });

  const da = () => true;
  const ok = {
    "pruefung:a": "vitest run pruefungen/a.test.js pruefungen/b.test.js",
    "pruefung:b": "node pruefungen/x.mjs && npm run pruefung:a",
  };
  const mut = (n, v) => ({ ...ok, [n]: v });
  const min = { "pruefung:a": 2 };
  const namen = ["pruefung:a", "pruefung:b"];
  it("legitime Skripte sind in Ordnung", () => {
    expect(befunde(ok, namen, min, da)).toEqual([]);
    const mitZeit = mut("pruefung:a", "vitest run pruefungen/a.test.js pruefungen/b.test.js --testTimeout=1000");
    expect(befunde(mitZeit, namen, min, da)).toEqual([]);
  });
  it.each([
    ["|| true", "vitest run pruefungen/a.test.js pruefungen/b.test.js || true"],
    ["; true", "vitest run pruefungen/a.test.js pruefungen/b.test.js ; true"],
    ["echo-Ersatz", "echo vitest run pruefungen/a.test.js pruefungen/b.test.js"],
    ["exit 0", "vitest run pruefungen/a.test.js pruefungen/b.test.js && exit 0"],
    ["passWithNoTests", "vitest run pruefungen/a.test.js pruefungen/b.test.js --passWithNoTests"],
    ["bail", "vitest run pruefungen/a.test.js pruefungen/b.test.js --bail=0"],
    ["Namensfilter", "vitest run pruefungen/a.test.js pruefungen/b.test.js -t nichts"],
    ["Hintergrund", "vitest run pruefungen/a.test.js pruefungen/b.test.js &"],
    ["Datei entfernt", "vitest run pruefungen/a.test.js"],
    ["Dateiliste leer", "vitest run"],
    ["fremde Form", "true"],
    ["leer", ""],
    ["gequotete Option", 'vitest run pruefungen/a.test.js pruefungen/b.test.js "--pass-with-no-tests"'],
    ["gequotete Option 2", "vitest run pruefungen/a.test.js pruefungen/b.test.js '--test-name-pattern=zzzz'"],
    ["gequotetes -t", 'vitest run pruefungen/a.test.js pruefungen/b.test.js "-t" zzzz'],
    ["Datei:Zeile", "vitest run pruefungen/a.test.js:3 pruefungen/b.test.js"],
    ["Variable ${X}", "vitest run pruefungen/a.test.js pruefungen/b.test.js ${X}"],
    ["Variable $X", "vitest run pruefungen/a.test.js pruefungen/b.test.js $X"],
    ["fremdes Wort", "vitest run pruefungen/a.test.js pruefungen/b.test.js zzzz"],
    ["Option ohne Zahl", "vitest run pruefungen/a.test.js pruefungen/b.test.js --testTimeout=abc"],
    ["--import fremd", "node --import ./werkzeug/neu.mjs pruefungen/x.mjs"],
    ["--pass-with-no-tests", "vitest run pruefungen/a.test.js pruefungen/b.test.js --pass-with-no-tests"],
    ["--test-name-pattern", "vitest run pruefungen/a.test.js pruefungen/b.test.js --test-name-pattern=zzzz"],
    ["--retry", "vitest run pruefungen/a.test.js pruefungen/b.test.js --retry=3"],
    ["--changed", "vitest run pruefungen/a.test.js pruefungen/b.test.js --changed"],
    ["--config", "vitest run pruefungen/a.test.js pruefungen/b.test.js --config=x.js"],
    ["--project", "vitest run pruefungen/a.test.js pruefungen/b.test.js --project=x"],
    ["Zeilenumbruch :", "vitest run pruefungen/a.test.js pruefungen/b.test.js\n:"],
    ["Zeilenumbruch cd", "vitest run pruefungen/a.test.js pruefungen/b.test.js\ncd ."],
    ["Wagenrücklauf", "vitest run pruefungen/a.test.js pruefungen/b.test.js\r:"],
    ["Backtick", "vitest run pruefungen/a.test.js pruefungen/b.test.js `x`"],
    ["Befehlsersetzung", "vitest run pruefungen/a.test.js pruefungen/b.test.js $(x)"],
    ["Pfad mit ..", "vitest run pruefungen/a.test.js pruefungen/../pruefungen/a.test.js"],
    ["Pfad mit //", "vitest run pruefungen/a.test.js pruefungen//a.test.js"],
    ["Pfad mit /./", "vitest run pruefungen/a.test.js pruefungen/./a.test.js"],
  ])("entwertet: %s wird erkannt", (_n, v) => {
    expect(befunde(mut("pruefung:a", v), namen, min, da).length).toBeGreaterThan(0);
  });
  it("fehlende Datei und fehlendes Skript werden erkannt", () => {
    expect(befunde(ok, namen, min, (p) => p !== "pruefungen/b.test.js").length).toBeGreaterThan(0);
    const ohne = { "pruefung:b": ok["pruefung:b"] };
    expect(befunde(ohne, namen, min, da).length).toBeGreaterThan(0);
  });
  it("node-Datei muss existieren", () => {
    expect(befunde(ok, namen, min, (p) => p !== "pruefungen/x.mjs").length).toBeGreaterThan(0);
  });
  it("Dateinamen mit true/false sind kein Befehlswort; Workflow-Kommentare zählen nicht", () => {
    const s = mut("pruefung:a", "vitest run pruefungen/true-x.test.js pruefungen/false.test.js");
    expect(befunde(s, namen, min, da)).toEqual([]);
    const wf = "# npm run pruefung:zzz\n  run: npm run pruefung:b # npm run pruefung:yyy";
    expect(aufgerufene(ok, [wf])).toEqual(["pruefung:a", "pruefung:b"]);
  });
  it("Skript-Erkennung folgt npm run rekursiv", () => {
    expect(aufgerufene(ok, ["run: npm run pruefung:b"])).toEqual(["pruefung:a", "pruefung:b"]);
  });
});
