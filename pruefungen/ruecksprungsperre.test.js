/* ==========================================================================
   RÜCKSPRUNGSPERRE (Stabilisierung S3, Betreiberentscheidung 15.12.2026, Punkt 4 Option B)

   deploy/ruecksprung.sh verweigert den Rücksprung auf ein Abbild vor dem Rücksprungschutz des Widerrufstands (altes
   Abbild), sobald der neuere Stand in data/ oder zustand/ Spuren hinterlassen hat oder der Zustand nicht eindeutig lesbar
   ist. Die Sperre sitzt im Skript selbst und gilt damit für den manuellen Aufruf ebenso wie für deploy.sh.

   Geprüft wird ausschließlich gegen Attrappen: ein falsches `docker` im PATH (protokolliert jeden Aufruf, kennt nur
   lesende Antworten und den Probelauf `docker run … test -f`), Wegwerf-Verzeichnisse unter dem Systemtemp, synthetische
   Dateien. Es läuft kein echter Container, kein Skript gegen die Produktion.

   Fälle: (a) keine Spur → Rücksprung wie bisher; (b) Spuren je Art → verweigert; (c) nicht lesbar/uneindeutig → verweigert;
   (d) manueller Aufruf ohne deploy.sh, kein Notausstieg; (e) deploy.sh --bei-fehler=ruecksprung bleibt konsistent
   (pruefungen/deploy-automatik.test.js); (f) keine Schreibzugriffe außer der einen Protokollzeile der Verweigerung.
   ========================================================================== */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync, existsSync, lstatSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEPLOY = path.join(WURZEL, "deploy");

const BASH = process.platform === "win32" ? null : "bash";
const ROOT = typeof process.getuid === "function" && process.getuid() === 0;

const A = "sha256:" + "a".repeat(64); // Ziel (vorherig): altes Abbild vor dem Rücksprungschutz
const B = "sha256:" + "b".repeat(64); // läuft (aktiv): der neuere Stand
const COMMIT_A = "1".repeat(40);
const COMMIT_B = "2".repeat(40);
const ID_A = "sha256:" + "1a".repeat(32);
const ID_B = "sha256:" + "1b".repeat(32);
const GEHEIM = "GEHEIMER-PROBEWERT-4711";
const RAUMNAME = "raum-kunde-zebra";
const R0_SATZ = "kein Abbild-Rückweg; Datenrückweg auf dem Kandidaten nach Anleitung, bei nicht behebbarem Defekt Dienst aus (R0)";

/* Attrappe für docker: derselbe lesende Umfang wie in deploy-skripte.test.js, dazu der Probelauf `docker run … test -f`.
   Der Probelauf prüft wie `test -f A -a -f B` nur die Dateien, die der Aufruf nennt (Auflage A1: ein gestrichener Dateiname ändert das Ergebnis).
   Im Abbild liegen: bilder/<hex>/geschuetzt = beide Module, nur_basis = nur widerrufstand.mjs, nur_tor = nur widerrufstand-tor.mjs.
   run_fehler lässt ihn scheitern (125). cp prüft ebenso die genannte Datei. */
const STUB = `#!/usr/bin/env bash
z="$STUB_DIR"
printf '%s\\n' "$*" >>"$z/aufrufe.log"
case "$1" in
  info) echo "stub-info" ;;
  image)
    fmt="$4"; ref="$5"; hex="\${ref##*@sha256:}"; d="$z/bilder/$hex"
    if [[ ! -d "$d" ]]; then echo "Error: No such image: $ref" >&2; exit 1; fi
    case "$fmt" in
      *revision*) if [[ -f "$d/label" ]]; then cat "$d/label"; else echo "<no value>"; fi ;;
      *.Id*) cat "$d/id" ;;
      *) echo "stub: unbekanntes Format $fmt" >&2; exit 9 ;;
    esac ;;
  inspect)
    if [[ "$2" != --format ]]; then
      printf '[{"Name":"/centric-dp-web","State":{"Running":true},"Config":{"User":"1000:1000","Env":["NODE_ENV=production"]},''"HostConfig":{"ReadonlyRootfs":true,"CapDrop":["ALL"],"CapAdd":null,"Privileged":false,"SecurityOpt":["no-new-privileges:true"],''"Tmpfs":{"/tmp":""},"PortBindings":{}},"Mounts":[{"Type":"bind","Source":"%s/data","Destination":"/data","RW":true},''{"Type":"bind","Source":"%s/zustand","Destination":"/zustand","RW":true}]}]' "$CENTRIC_VERZ" "$CENTRIC_VERZ"
      exit 0
    fi
    fmt="$3"; c="$z/container"
    case "$fmt" in
      *Health*) cat "$c/health" ;;
      *.Image*) cat "$c/image" ;;
      *) echo "stub: unbekanntes Format $fmt" >&2; exit 9 ;;
    esac ;;
  compose)
    shift; proj=""
    while [[ $# -gt 0 ]]; do
      case "$1" in
        --project-directory) proj="$2"; shift 2 ;;
        -f) shift 2 ;;
        *) break ;;
      esac
    done
    c="$z/container"; mkdir -p "$c"
    case "$1" in
      up)
        if [[ -n "\${IMAGE_DIGEST:-}" ]]; then dg="$IMAGE_DIGEST"; else dg="$(grep '^IMAGE_DIGEST=' "$proj/.env" | tail -n1 | cut -d= -f2)"; fi
        hex="\${dg#sha256:}"
        cat "$z/bilder/$hex/id" >"$c/image"
        echo running >"$c/status"; echo healthy >"$c/health" ;;
      stop) echo exited >"$c/status" ;;
      config)
        printf '{"services":{"centric-dp-web":{"user":"1000:1000","read_only":true,"tmpfs":["/tmp"],"cap_drop":["ALL"],''"security_opt":["no-new-privileges:true"],"environment":{"NODE_ENV":"production"},"volumes":[''{"type":"bind","source":"%s/data","target":"/data"},{"type":"bind","source":"%s/zustand","target":"/zustand"}]}}}' "$CENTRIC_VERZ" "$CENTRIC_VERZ" ;;
      *) echo "stub: compose $1 nicht nachgebildet" >&2; exit 9 ;;
    esac ;;
  run)
    ref=""; for a in "$@"; do case "$a" in *@sha256:*) ref="$a" ;; esac; done
    hex="\${ref##*@sha256:}"
    printf '%s\\n' "$*" >>"$z/probe.log"
    [[ -f "$z/run_fehler" ]] && { echo "stub: docker run scheitert" >&2; exit 125; }
    [[ -f "$z/test_technisch" ]] && { echo "stub: test nicht ausfuehrbar" >&2; exit 126; }
    ok=1; n=0
    for a in "$@"; do
      case "$a" in
        /app/server/lib/*)
          n=$((n + 1)); f="\${a##*/}"
          if [[ -f "$z/bilder/$hex/geschuetzt" ]] || { [[ "$f" == widerrufstand.mjs && -f "$z/bilder/$hex/nur_basis" ]]; } || { [[ "$f" == widerrufstand-tor.mjs && -f "$z/bilder/$hex/nur_tor" ]]; }; then :; else ok=0; fi ;;
      esac
    done
    ((n > 0 && ok)) ;;
  # Rückfall der Schutzprobe ohne Ausführung im Abbild (create, cp, rm); technische Fehler per Flagdatei
  create)
    [[ -f "$z/create_fehler" ]] && { echo "stub: create scheitert" >&2; exit 1; }
    [[ -f "$z/create_unsinn" ]] && { echo "Fehlertext statt einer Behälter-Kennung"; exit 0; }
    for a in "$@"; do ref="$a"; done; echo "\${ref##*@sha256:}" >"$z/probe_behaelter"; echo probe0123456789 ;;
  cp)
    hex="$(cat "$z/probe_behaelter" 2>/dev/null)"
    f="\${2##*/}"
    if [[ -f "$z/bilder/$hex/geschuetzt" ]] || { [[ "$f" == widerrufstand.mjs && -f "$z/bilder/$hex/nur_basis" ]]; } || { [[ "$f" == widerrufstand-tor.mjs && -f "$z/bilder/$hex/nur_tor" ]]; }; then :; else echo "stub: Could not find the file" >&2; exit 1; fi ;;
  rm) : ;;
  pull) echo "stub: pull ist verboten" >&2; exit 99 ;;
  *) echo "stub: docker $1 nicht nachgebildet" >&2; exit 9 ;;
esac
`;

function liste(zeilen) {
  return [
    "# Probeliste", "",
    "| Digest | Commit | Datum | Abnahmebericht | Status | Grund |",
    "|---|---|---|---|---|---|",
    ...zeilen.map(([d, c, s, g = ""]) => `| \`${d}\` | \`${c}\` | 2026-11-01 | docs/probe.md | ${s} | ${g} |`),
    "",
  ].join("\n");
}

let tmp, stubDir, verz, bin, zuruecksetzen;
const p = (x) => x.replace(/\\/g, "/");
const hex32 = (s) => createHash("sha256").update(s).digest("hex").slice(0, 32);

function bild(digest, id, label, geschuetzt = false) {
  const d = path.join(stubDir, "bilder", digest.slice(7));
  mkdirSync(d, { recursive: true });
  writeFileSync(path.join(d, "id"), id + "\n");
  writeFileSync(path.join(d, "label"), label + "\n");
  if (geschuetzt) writeFileSync(path.join(d, "geschuetzt"), "");
}
function container(image) {
  const c = path.join(stubDir, "container");
  mkdirSync(c, { recursive: true });
  writeFileSync(path.join(c, "status"), "running\n");
  writeFileSync(path.join(c, "health"), "healthy\n");
  writeFileSync(path.join(c, "image"), image + "\n");
}
const zu = (...teile) => path.join(verz, "zustand", ...teile);
const da = (...teile) => path.join(verz, "data", ...teile);
function schreibe(datei, inhalt = "") {
  mkdirSync(path.dirname(datei), { recursive: true });
  writeFileSync(datei, inhalt);
}

/** Ein Zustand, wie ihn ein Abbild vor dem Rücksprungschutz selbst erzeugt: Bücher ohne P0-Abschnitte, Epoche, gewöhnliche Ablage. */
function alterZustand() {
  schreibe(zu("schluessel-epoche.json"), JSON.stringify({ epoche: hex32("e"), bindung: hex32("b"), seit: "2026-11-07T00:00:00.000Z", grund: "start" }));
  schreibe(zu("zugang-widerrufe.json"), JSON.stringify({ fassung: 1, id: hex32("w"), ids: [], eintraege: [], siegel: "s", hinweis: GEHEIM }));
  schreibe(zu("konto-widerrufe.json"), JSON.stringify({ fassung: 1, id: hex32("k"), ids: [], konten: {}, mitglieder: {}, siegel: "s", hinweis: GEHEIM }));
  schreibe(da("centric", "scherbe%3A" + RAUMNAME + "%3A2026-08.json"),
    JSON.stringify({ fassung: 1, typ: "json", daten: { personen: [{ id: 1, name: "Probe", zugang: true }], hinweis: GEHEIM } }));
  schreibe(da("centric-sitzungen", "skbindung.json"), JSON.stringify({ fassung: 1, typ: "json", daten: { bindung: hex32("b") } }));
}

function lauf(args = [], { env = {}, verzeichnis = verz } = {}) {
  const umgebung = {
    ...process.env,
    PATH: bin + path.delimiter + process.env.PATH,
    STUB_DIR: p(stubDir),
    CENTRIC_VERZ: p(verzeichnis),
    CENTRIC_FREIGABEN: p(path.join(verzeichnis, "FREIGEGEBENE-IMAGES.md")),
    CENTRIC_WARTEZEIT: "4",
    CENTRIC_TAKT: "1",
    ...env,
  };
  for (const n of ["IMAGE_DIGEST", "IMAGE_TAG"]) if (!(n in env)) delete umgebung[n];
  const r = spawnSync(BASH, [p(path.join(DEPLOY, "ruecksprung.sh")), ...args], { encoding: "utf8", env: umgebung, timeout: 60000 });
  return { code: r.status, out: r.stdout, err: r.stderr, alles: r.stdout + r.stderr };
}
const aufrufe = () => (existsSync(path.join(stubDir, "aufrufe.log")) ? readFileSync(path.join(stubDir, "aufrufe.log"), "utf8") : "");
const sonden = () => (existsSync(path.join(stubDir, "probe.log")) ? readFileSync(path.join(stubDir, "probe.log"), "utf8") : "");
const protokoll = () => (existsSync(path.join(verz, "betrieb-protokoll.log")) ? readFileSync(path.join(verz, "betrieb-protokoll.log"), "utf8") : "");
const envText = () => readFileSync(path.join(verz, ".env"), "utf8");

/** Alle Dateien (relativer Pfad → Inhaltshash, Größe, Änderungszeit, Modus) unterhalb von verz, ohne das Betriebsprotokoll. */
function abbild() {
  const m = new Map();
  const geh = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      const rel = path.relative(verz, f);
      if (e.isDirectory()) { m.set(rel + "/", statSync(f).mode); geh(f); continue; }
      if (rel === "betrieb-protokoll.log") continue;
      if (rel === ".deploy.lock") {
        const ls = lstatSync(f);
        if (!ls.isFile() || ls.isSymbolicLink() || ls.size !== 0) {
          throw new Error(`.deploy.lock muss regulär und leer sein (file=${ls.isFile()}, link=${ls.isSymbolicLink()}, size=${ls.size})`);
        }
        continue;
      }
      if (e.isSymbolicLink()) { m.set(rel, `link->${readlinkSync(f)}`); continue; }   // auch hängende Links: nicht auflösen
      const s = statSync(f);
      m.set(rel, `${createHash("sha256").update(readFileSync(f)).digest("hex")}|${s.size}|${s.mtimeMs}|${s.mode}`);
    }
  };
  geh(verz);
  return m;
}

/** Nur lesende Docker-Aufrufe: Prüfung, Härtung (config), Probelauf; nie up/stop/pull. */
const NUR_LESEND = (log) => !/^compose .* (up|stop|down|restart)\b/m.test(log) && !/^(pull|stop|start|restart) /m.test(log) && !/^rm (?!-f probe0123456789$)/m.test(log);

beforeEach(() => {
  tmp = mkdtempSync(path.join(tmpdir(), "centric-rsperre-"));
  stubDir = path.join(tmp, "stub");
  verz = path.join(tmp, "app");
  bin = path.join(tmp, "bin");
  zuruecksetzen = [];
  for (const d of [stubDir, verz, bin, path.join(verz, "data"), path.join(verz, "zustand")]) mkdirSync(d, { recursive: true });
  writeFileSync(path.join(bin, "docker"), STUB);
  chmodSync(path.join(bin, "docker"), 0o755);
  writeFileSync(path.join(verz, "compose.yml"), "# Attrappe liest diese Datei nicht\n");
  writeFileSync(path.join(verz, ".env"), `CENTRIC_PFEFFER=nur-probe\nIMAGE_DIGEST=${B}\nCENTRIC_AUFRAEUMEN=aus\n`);
  // aktiv = B (läuft, der neuere Stand), vorherig = A (Ziel)
  writeFileSync(path.join(verz, "FREIGEGEBENE-IMAGES.md"), liste([[B, COMMIT_B, "aktiv"], [A, COMMIT_A, "vorherig"]]));
  bild(A, ID_A, COMMIT_A);
  bild(B, ID_B, COMMIT_B, true);
  container(ID_B);
  alterZustand();
});
afterEach(() => {
  for (const f of zuruecksetzen) { try { chmodSync(f, statSync(f).isDirectory() ? 0o755 : 0o644); } catch { /* weg */ } }
  rmSync(tmp, { recursive: true, force: true });
});

/** Erwartung einer Verweigerung: Exit 3, die Meldung, keine Seiteneffekte (f). */
function verweigert(r, vorher, { trocken = false } = {}) {
  expect(r.code, r.alles).toBe(3);
  expect(r.err).toMatch(/Rücksprung VERWEIGERT/);
  expect(r.err).toContain(R0_SATZ);
  expect(r.alles).not.toContain(GEHEIM);
  expect(r.alles).not.toContain(RAUMNAME);
  expect(r.alles).not.toContain("nur-probe");
  // (f) kein Schreiben: .env, data/, zustand/, keine Sicherungskopie der .env, kein compose up/stop
  expect(abbild()).toEqual(vorher);
  expect(readdirSync(verz).filter((f) => f.includes("vor-ruecksprung"))).toEqual([]);
  expect(envText()).toContain(`IMAGE_DIGEST=${B}`);
  expect(NUR_LESEND(aufrufe())).toBe(true);
  expect(readFileSync(path.join(stubDir, "container", "image"), "utf8").trim()).toBe(ID_B);
  // das Betriebsprotokoll bekommt höchstens die eine Zeile der Verweigerung (nicht im Trockenlauf)
  const zeilen = protokoll().split("\n").filter(Boolean);
  if (trocken) expect(zeilen).toEqual([]);
  else { expect(zeilen).toHaveLength(1); expect(zeilen[0]).toMatch(/ruecksprung\.sh verweigert: .*rücksprungsperre/i); expect(zeilen[0]).not.toContain(GEHEIM); }
}

describe.skipIf(!BASH)("Rücksprungsperre in deploy/ruecksprung.sh", { timeout: 120_000 }, () => {
  /* ------------------------------------------------------------------ (a) */
  describe("(a) keine Spur des neueren Stands: Rücksprung wie bisher", () => {
    it("springt auf vorherig; kein Probelauf nötig; Ausgabe nennt die geprüfte Lage", () => {
      const r = lauf();
      expect(r.code, r.alles).toBe(0);
      expect(envText()).toBe(`CENTRIC_PFEFFER=nur-probe\nIMAGE_DIGEST=${A}\nCENTRIC_AUFRAEUMEN=aus\n`);
      expect(readdirSync(verz).filter((f) => f.startsWith(".env.vor-ruecksprung-"))).toHaveLength(1);
      expect(aufrufe()).toMatch(/^compose --project-directory \S+ -f \S+\/compose\.yml up -d --pull never centric-dp-web$/m);
      expect(sonden()).toBe("");
      expect(r.alles).toMatch(/Rücksprungsperre: keine Spur/);
      expect(protokoll()).toMatch(/erfolgreich/);
    });

    it("Trockenlauf: Exit 0, nichts verändert, kein Protokoll", () => {
      const vorher = abbild();
      const r = lauf(["--trocken"]);
      expect(r.code, r.alles).toBe(0);
      expect(abbild()).toEqual(vorher);
      expect(protokoll()).toBe("");
      expect(aufrufe()).not.toMatch(/ up -d /);
    });

    it("leeres zustand/ bei vorhandener Ablage (alter Stand ohne Bücher, ohne Sicherungsschlüssel): zulässig", () => {
      rmSync(path.join(verz, "zustand"), { recursive: true });
      mkdirSync(path.join(verz, "zustand"));
      rmSync(da("centric-sitzungen"), { recursive: true });      // ohne Sicherungsschlüssel gibt es weder Epoche noch Bindung
      expect(lauf(["--trocken"]).code).toBe(0);
    });

    it("andere Dateien in zustand/ und data/ (Epoche, Bücher ohne P0-Abschnitte, Ablage) sind keine Spur", () => {
      schreibe(zu("betreiber-wiedererteilungen.jsonl"), "{}\n");
      schreibe(da("centric", "widerrufbuch%3Aanker.json"), "{}");
      schreibe(da("centric", "notiz.json"), JSON.stringify({ text: "personen sperren ist ein Wort, kein Schlüssel" }));
      expect(lauf(["--trocken"]).code).toBe(0);
    });
  });

  /* ------------------------------------------------------------------ (b) */
  describe("(b) Spuren des neueren Stands: verweigert", () => {
    const BUCH_MIT = (abschnitt) => JSON.stringify({ fassung: 1, id: hex32("k"), ids: [], konten: {}, mitglieder: {}, [abschnitt]: { x: { am: "2026-12-15" } }, siegel: "s", hinweis: GEHEIM });
    const SPUREN = {
      "Sperrdatei (zustand/widerrufstand-sperre.json)": () => schreibe(zu("widerrufstand-sperre.json"), JSON.stringify({ fassung: 1, art: "widerrufstand-sperre", erkennungen: [], freigabe: { zeit: "x" } })),
      "Sperrdatei, auch freigegeben und leer": () => schreibe(zu("widerrufstand-sperre.json"), ""),
      "Sperr-Referenzbücher (zustand/widerrufstand-sperre-referenz/)": () => schreibe(zu("widerrufstand-sperre-referenz", "2026-12-15T10-00-00-000Z", "zugang-widerrufe.json"), "{}"),
      "Höchststand-Spiegel (zustand/widerrufstand-hoechststand.json)": () => schreibe(zu("widerrufstand-hoechststand.json"), JSON.stringify({ buch: {} })),
      "Protokoll (zustand/widerrufstand-protokoll.jsonl)": () => schreibe(zu("widerrufstand-protokoll.jsonl"), ""),
      "isoliertes Protokoll (zustand/widerrufprotokoll-isoliert/)": () => schreibe(zu("widerrufprotokoll-isoliert", "alt.jsonl"), "x"),
      "Zwischendatei einer Sperrdatei (.tmp)": () => schreibe(zu("widerrufstand-sperre.json.123.abcdef.tmp"), "{"),
      "Höchststand in der Ablage (widerrufbuch:hoechststand)": () => schreibe(da("centric", "widerrufbuch%3Ahoechststand.json"), JSON.stringify({ fassung: 1, typ: "json", daten: { buch: {} } })),
      "Sperrvermerk in der Ablage (widerrufstand:sperre)": () => schreibe(da("centric", "widerrufstand%3Asperre.json"), JSON.stringify({ fassung: 1, typ: "json", daten: { id: "x" } })),
      "Ablage-Schlüssel in tieferem Verzeichnis": () => schreibe(da("a", "b", "widerrufbuch%3Ahoechststand.json"), "{}"),
      "Person mit zugangRuht in data/": () => schreibe(da("centric", "scherbe%3Aandererraum%3A2026-09.json"), JSON.stringify({ fassung: 1, daten: { personen: [{ id: 7, zugangRuht: true }] } })),
      "zugangRuht als Zeichenkette in einem Text-Umschlag": () => schreibe(da("centric", "text.json"), JSON.stringify({ fassung: 1, typ: "text", daten: JSON.stringify({ personen: [{ id: 7, zugangRuht: true }] }) })),
      "personsperre im Kontobuch": () => schreibe(zu("konto-widerrufe.json"), BUCH_MIT("personsperre")),
      "personfrei im Kontobuch": () => schreibe(zu("konto-widerrufe.json"), BUCH_MIT("personfrei")),
      "personsperre im Zugangsbuch": () => schreibe(zu("zugang-widerrufe.json"), BUCH_MIT("personsperre")),
    };

    for (const [name, setzen] of Object.entries(SPUREN)) {
      it(`${name} → verweigert (R0-Meldung, Exit 3, nichts geschrieben)`, () => {
        setzen();
        const vorher = abbild();
        const r = lauf();
        verweigert(r, vorher);
        expect(r.err).toMatch(/Spur/);
        expect(sonden()).toMatch(/--entrypoint test/);   // das Ziel wurde auf den P0-Schutz geprüft: ungeschützt → Sperre greift
      });
    }

    it("data/ und zustand/ als symbolische Links (Volume an anderem Ort): die Spuren hinter dem Link werden gefunden", () => {
      const echtD = path.join(tmp, "volumen", "data");
      const echtZ = path.join(tmp, "volumen", "zustand");
      mkdirSync(echtD, { recursive: true });
      mkdirSync(echtZ, { recursive: true });
      for (const [link, ziel] of [["data", echtD], ["zustand", echtZ]]) {
        rmSync(path.join(verz, link), { recursive: true });
        symlinkSync(ziel, path.join(verz, link));
      }
      alterZustand();
      expect(lauf(["--trocken"]).code).toBe(0);                    // ohne Spur: zulässig, der Link wird aufgelöst
      schreibe(path.join(echtZ, "widerrufstand-sperre.json"), "{}");
      let r = lauf(["--trocken"]);
      expect(r.code, r.alles).toBe(3);
      expect(r.err).toMatch(/Sperrdatei/);
      rmSync(path.join(echtZ, "widerrufstand-sperre.json"));
      schreibe(path.join(echtD, "centric", "widerrufbuch%3Ahoechststand.json"), "{}");
      r = lauf(["--trocken"]);
      expect(r.code, r.alles).toBe(3);
      expect(r.err).toMatch(/Höchststand in der Ablage/);
      rmSync(path.join(echtD, "centric", "widerrufbuch%3Ahoechststand.json"));
      schreibe(path.join(echtD, "centric", "x.json"), JSON.stringify({ personen: [{ zugangRuht: true }] }));
      r = lauf(["--trocken"]);
      expect(r.code, r.alles).toBe(3);
      expect(r.err).toMatch(/zugangRuht/);
    });

    it("Trockenlauf verweigert ebenso, ohne Protokollzeile", () => {
      schreibe(zu("widerrufstand-sperre.json"), "{}");
      const vorher = abbild();
      verweigert(lauf(["--trocken"]), vorher, { trocken: true });
    });

    it("mehrere Spuren: alle Arten werden genannt, nie Dateinamen aus data/ oder Inhalte", () => {
      schreibe(zu("widerrufstand-sperre.json"), "{}");
      schreibe(zu("konto-widerrufe.json"), BUCH_MIT("personsperre"));
      schreibe(da("centric", "scherbe%3A" + RAUMNAME + "%3A2026-09.json"), JSON.stringify({ personen: [{ zugangRuht: true }] }));
      const r = lauf();
      verweigert(r, abbild());
      expect(r.err).toMatch(/Sperrdatei/);
      expect(r.err).toMatch(/personsperre|Kontobuch/);
      expect(r.err).toMatch(/zugangRuht/);
    });

    it("das Ziel TRÄGT den P0-Schutz (Abbild mit widerrufstand*.mjs): die Spuren sperren nicht, das Ziel prüft selbst", () => {
      bild(A, ID_A, COMMIT_A, true);
      schreibe(zu("widerrufstand-sperre.json"), "{}");
      schreibe(da("centric", "widerrufbuch%3Ahoechststand.json"), "{}");
      const r = lauf();
      expect(r.code, r.alles).toBe(0);
      expect(r.alles).toMatch(/trägt den P0-Schutz/);
      expect(sonden()).toMatch(/-f \/app\/server\/lib\/widerrufstand\.mjs/);
      expect(envText()).toContain(`IMAGE_DIGEST=${A}`);
    });

    it("der Probelauf ist abgeschottet und liest nur: kein Netz, kein Volume, schreibgeschützt, ohne Rechte, nie ein Pull", () => {
      schreibe(zu("widerrufstand-sperre.json"), "{}");
      lauf();
      const s = sonden().trim();
      expect(s).toMatch(/--rm\b/);
      expect(s).toMatch(/--pull never\b/);
      expect(s).toMatch(/--network none\b/);
      expect(s).toMatch(/--read-only\b/);
      expect(s).toMatch(/--cap-drop ALL\b/);
      expect(s).toMatch(/--security-opt no-new-privileges\b/);
      expect(s).toMatch(/--entrypoint test\b/);
      expect(s).not.toMatch(/(^| )(-v|--volume|--mount|-p|--publish|--privileged)( |=|$)/);
      expect(s).toContain(`ghcr.io/rinats-png/dienstplaner@${A}`);
    });
  });

  /* ------------------------------------------------------------------ (c) */
  describe("(c) Zustand nicht lesbar oder nicht eindeutig: verweigert (fail-closed)", () => {
    it("Datenverzeichnis fehlt", () => {
      rmSync(path.join(verz, "data"), { recursive: true });
      const vorher = abbild();
      const r = lauf();
      verweigert(r, vorher);
      expect(r.err).toMatch(/nicht eindeutig|nicht lesbar/);
    });

    it("Zustandsverzeichnis fehlt", () => {
      rmSync(path.join(verz, "zustand"), { recursive: true });
      verweigert(lauf(), abbild());
    });

    it("Zustandsverzeichnis ist eine Datei", () => {
      rmSync(path.join(verz, "zustand"), { recursive: true });
      writeFileSync(path.join(verz, "zustand"), "keine Verzeichnis");
      verweigert(lauf(), abbild());
    });

    it("beide Pfade zeigen auf Nichtvorhandenes (falsch gesetzte Umgebung)", () => {
      const vorher = abbild();
      const r = lauf([], { env: { CENTRIC_DATEN_PFAD: p(path.join(tmp, "gibtsnicht")), CENTRIC_ZUSTAND_PFAD: p(path.join(tmp, "gibtsauchnicht")) } });
      verweigert(r, vorher);
    });

    it("Pfad beginnt mit '-' (kein Optionsangriff auf find/grep)", () => {
      const r = lauf([], { env: { CENTRIC_DATEN_PFAD: "-name" } });
      expect(r.code, r.alles).toBe(3);
    });

    it.skipIf(ROOT)("Zustandsverzeichnis nicht lesbar (Rechte entzogen)", () => {
      const z = path.join(verz, "zustand");
      zuruecksetzen.push(z);
      chmodSync(z, 0o000);
      const r = lauf();
      chmodSync(z, 0o755);
      verweigert(r, abbild());
      expect(r.err).toMatch(/nicht lesbar|nicht eindeutig/);
    });

    it.skipIf(ROOT)("ein Unterverzeichnis von data/ nicht lesbar: kein Befund möglich → verweigert", () => {
      const d = da("centric-gesperrt");
      mkdirSync(d);
      schreibe(path.join(d, "x.json"), "{}");
      zuruecksetzen.push(d);
      chmodSync(d, 0o000);
      const r = lauf();
      chmodSync(d, 0o755);
      verweigert(r, abbild());
    });

    it.skipIf(ROOT)("Kontobuch nicht lesbar: verweigert", () => {
      const f = zu("konto-widerrufe.json");
      zuruecksetzen.push(f);
      chmodSync(f, 0o000);
      const r = lauf();
      chmodSync(f, 0o644);
      verweigert(r, abbild());
    });

    it.skipIf(ROOT)("Zugangsbuch nicht lesbar: verweigert", () => {
      const f = zu("zugang-widerrufe.json");
      zuruecksetzen.push(f);
      chmodSync(f, 0o000);
      const r = lauf();
      chmodSync(f, 0o644);
      verweigert(r, abbild());
    });

    it.skipIf(ROOT)("eine Datei in data/ nicht lesbar: grep meldet Fehler → verweigert", () => {
      const f = da("centric", "scherbe%3A" + RAUMNAME + "%3A2026-08.json");
      zuruecksetzen.push(f);
      chmodSync(f, 0o000);
      const r = lauf();
      chmodSync(f, 0o644);
      verweigert(r, abbild());
    });

    it("Schlüsselepoche vorhanden, aber beschädigt: verweigert", () => {
      schreibe(zu("schluessel-epoche.json"), "{ halb");
      verweigert(lauf(), abbild());
    });

    it("Schlüsselepoche vorhanden, aber leer: verweigert", () => {
      schreibe(zu("schluessel-epoche.json"), "");
      verweigert(lauf(), abbild());
    });

    it("Schlüsselepoche ohne gültige Form (Epoche nicht 32 Hex): verweigert", () => {
      schreibe(zu("schluessel-epoche.json"), JSON.stringify({ epoche: "kurz", bindung: hex32("b") }));
      verweigert(lauf(), abbild());
    });

    it("die Epoche fehlt ganz und die Ablage hat auch keine Bindung (nie ein Sicherungsschlüssel): keine Spur, kein Grund zur Verweigerung", () => {
      /* Die Epoche entsteht erst mit dem ersten Sicherungsschlüssel (schluesselepoche.mjs, „erstmals“); ein betriebener alter Stand
         ohne Schlüssel hat sie nicht. Das darf einen normalen Rücksprung nicht verweigern. */
      rmSync(zu("schluessel-epoche.json"));
      rmSync(da("centric-sitzungen", "skbindung.json"));
      expect(lauf(["--trocken"]).code).toBe(0);
    });

    it("A2: die Epoche fehlt, aber die Ablage trägt die Bindung dazu (Zustandsverzeichnis ersetzt oder falsch eingehängt): unklar → verweigert", () => {
      rmSync(zu("schluessel-epoche.json"));
      const r = lauf();
      verweigert(r, abbild());
      expect(r.err).toContain("Schlüsselepoche fehlt trotz Bindung in der Ablage");
      rmSync(path.join(verz, "betrieb-protokoll.log"));
      verweigert(lauf(["--trocken"]), abbild(), { trocken: true });
    });

    it("A2: dasselbe bei leerem zustand/ (falscher Zustandspfad bei vorhandener Ablage) → verweigert; ein Ziel mit P0-Schutz prüft selbst", () => {
      rmSync(path.join(verz, "zustand"), { recursive: true });
      mkdirSync(path.join(verz, "zustand"));
      const r = lauf();
      verweigert(r, abbild());
      expect(r.err).toContain("Schlüsselepoche fehlt trotz Bindung in der Ablage");
      bild(A, ID_A, COMMIT_A, true);
      expect(lauf(["--trocken"]).code).toBe(0);
    });

    it("A2: Datenverzeichnis ohne jeden Eintrag (falsch gesetzter Pfad, frischer Host) → verweigert, auch wenn zustand/ gefüllt ist", () => {
      rmSync(path.join(verz, "data"), { recursive: true });
      mkdirSync(path.join(verz, "data"));
      const r = lauf();
      verweigert(r, abbild());
      expect(r.err).toContain("Datenverzeichnis leer");
    });

    it("A2: beide Verzeichnisse leer → verweigert; ein Ziel mit P0-Schutz prüft selbst", () => {
      for (const v of ["data", "zustand"]) { rmSync(path.join(verz, v), { recursive: true }); mkdirSync(path.join(verz, v)); }
      verweigert(lauf(), abbild());
      bild(A, ID_A, COMMIT_A, true);
      expect(lauf(["--trocken"]).code).toBe(0);
    });

    it("A2: nur ein versteckter Eintrag (z. B. .prozess) zählt als Inhalt: zulässig", () => {
      rmSync(path.join(verz, "data"), { recursive: true });
      mkdirSync(path.join(verz, "data"));
      writeFileSync(da(".prozess"), "{}");
      rmSync(zu("schluessel-epoche.json"));
      expect(lauf(["--trocken"]).code).toBe(0);
    });

    /* ---- A2: symbolische Links unter data/ (grep -r folgt ihnen nicht) → unklar, fail-closed ---- */
    it("A2: Link auf eine Personendatei mit zugangRuht außerhalb von data/ → unklar → verweigert (grep -r würde sie übersehen)", () => {
      const aussen = path.join(tmp, "aussen", "person.json");
      schreibe(aussen, JSON.stringify({ personen: [{ id: 7, zugangRuht: true }] }));
      mkdirSync(da("centric", "unter"), { recursive: true });
      symlinkSync(aussen, da("centric", "unter", "link.json"));
      const r = lauf();
      verweigert(r, abbild());
      expect(r.err).toContain("symbolischer Link in der Ablage");
      expect(r.alles).not.toContain("link.json");
    });

    it("A2: Link auf ein Verzeichnis, ein hängender Link und ein Link im Kreis → je unklar → verweigert", () => {
      const faelle = {
        verzeichnis: (l) => { mkdirSync(path.join(tmp, "fremd"), { recursive: true }); symlinkSync(path.join(tmp, "fremd"), l); },
        haengend: (l) => symlinkSync(path.join(tmp, "gibtsnicht"), l),
        kreis: (l) => symlinkSync(".", l),
      };
      for (const [name, anlegen] of Object.entries(faelle)) {
        const l = da("centric", `link-${name}`);
        anlegen(l);
        const r = lauf(["--trocken"]);
        expect(r.code, `${name}: ${r.alles}`).toBe(3);
        expect(r.err, name).toContain("symbolischer Link in der Ablage");
        rmSync(l);
      }
    });

    it("A2: ein Ziel mit P0-Schutz wird durch einen Link nicht verweigert (das Ziel prüft selbst); der Pfad data/ selbst darf ein Link sein", () => {
      mkdirSync(da("centric", "unter"), { recursive: true });
      symlinkSync(path.join(tmp, "irgendwo"), da("centric", "unter", "link.json"));
      verweigert(lauf(), abbild());
      bild(A, ID_A, COMMIT_A, true);
      const r = lauf(["--trocken"]);
      expect(r.code, r.alles).toBe(0);
      expect(r.alles).toMatch(/trägt den P0-Schutz/);
    });

    /* ---- A2: Fehler der Suchwerkzeuge selbst (Gegenproben zu drei Mutanten des Reviews): PATH-Attrappen für find und grep ---- */
    const echt = (n) => spawnSync(BASH, ["-c", `command -v ${n}`], { encoding: "utf8" }).stdout.trim();
    /** Ein Werkzeug im Attrappen-PATH, das scheitert (Exit 2, ohne Ausgabe), wenn die Bedingung (bash) zutrifft; sonst das echte. */
    const werkzeugScheitertWenn = (name, bedingung, ausgabe = "") => {
      writeFileSync(path.join(bin, name), `#!/usr/bin/env bash\nfor a in "$@"; do letzt="$a"; done\nif ${bedingung}; then ${ausgabe ? `printf '%s\\n' ${JSON.stringify(ausgabe)}; ` : ""}echo "attrappe: ${name} scheitert" >&2; exit 2; fi\nexec ${echt(name)} "$@"\n`);
      chmodSync(path.join(bin, name), 0o755);
    };

    it("A2 (Mutant Z.120): find im Zustandsverzeichnis scheitert → „Zustandsverzeichnis nicht durchsuchbar“ → verweigert", () => {
      werkzeugScheitertWenn("find", '[[ " $* " == *" -maxdepth "* ]]');
      const r = lauf();
      verweigert(r, abbild());
      expect(r.err).toContain("Zustandsverzeichnis nicht durchsuchbar");
    });

    it("A2 (Mutant Z.162): find nach Ablage-Schlüsseln in data/ scheitert → „Ablage nicht durchsuchbar“ → verweigert", () => {
      werkzeugScheitertWenn("find", '[[ " $* " == *" -name "* ]]');
      const r = lauf();
      verweigert(r, abbild());
      expect(r.err).toContain("Ablage nicht durchsuchbar");
    });

    for (const buch of ["konto-widerrufe.json", "zugang-widerrufe.json"]) {
      it(`A2 (Mutant Z.146): grep scheitert (Status 2) beim Widerrufbuch ${buch} trotz lesbarer Datei → „Widerrufbuch nicht lesbar“ → verweigert`, () => {
        werkzeugScheitertWenn("grep", `[[ "$letzt" == */${buch} ]]`);
        const r = lauf();
        verweigert(r, abbild());
        expect(r.err).toContain("Widerrufbuch nicht lesbar");
      });
    }

    it("A2: grep über data/ scheitert (Status 2) → „Ablage nicht lesbar“ → verweigert, auch ohne Rechteentzug (also als root)", () => {
      werkzeugScheitertWenn("grep", '[[ " $* " == *" -rlsF "* ]]');
      const r = lauf();
      verweigert(r, abbild());
      expect(r.err).toContain("Ablage nicht lesbar");
    });

    it("A2: find nach Links bzw. nach Inhalt von data/ scheitert → je eigene Meldung → verweigert", () => {
      werkzeugScheitertWenn("find", '[[ " $* " == *" -type l "* ]]');
      let r = lauf();
      verweigert(r, abbild());
      expect(r.err).toContain("Ablage nicht auf Links durchsuchbar");
      rmSync(path.join(verz, "betrieb-protokoll.log"));
      werkzeugScheitertWenn("find", '[[ " $* " == *" -mindepth "* ]]');
      r = lauf();
      verweigert(r, abbild());
      expect(r.err).toContain("Ablage nicht auf Inhalt durchsuchbar");
    });

    it("der Probelauf scheitert (Docker meldet Fehler) bei vorhandener Spur: das Ziel gilt als Abbild vor dem Rücksprungschutz → verweigert", () => {
      schreibe(zu("widerrufstand-sperre.json"), "{}");
      writeFileSync(path.join(stubDir, "run_fehler"), "");
      verweigert(lauf(), abbild());
    });

    it("Probelauf UND Rückfall scheitern bei unklarem Zustand: verweigert, auch wenn das Ziel in Wahrheit geschützt wäre (nicht feststellbar)", () => {
      bild(A, ID_A, COMMIT_A, true);
      rmSync(path.join(verz, "zustand"), { recursive: true });
      writeFileSync(path.join(stubDir, "run_fehler"), "");
      writeFileSync(path.join(stubDir, "create_fehler"), "");
      verweigert(lauf(), abbild());
    });

    it("unklarer Zustand, Ziel vor dem Rücksprungschutz: verweigert; unklarer Zustand, Ziel mit Schutz: das Ziel entscheidet selbst", () => {
      rmSync(path.join(verz, "zustand"), { recursive: true });
      verweigert(lauf(), abbild());
      bild(A, ID_A, COMMIT_A, true);
      const r = lauf(["--trocken"]);
      expect(r.code, r.alles).toBe(0);
    });
  });

  /* ------------------------------------------------------------------ (d) */
  describe("(d) manueller Aufruf ohne deploy.sh: dieselbe Sperre, kein Notausstieg", () => {
    it("jeder Aufruf von Hand (mit und ohne Schalter) wird gleich verweigert", () => {
      schreibe(zu("widerrufstand-hoechststand.json"), "{}");
      for (const args of [[], ["--trocken"], ["--ohne-label"], ["--ohne-label", "--trocken"]]) {
        const r = lauf(args);
        expect(r.code, `${args.join(" ")}: ${r.alles}`).toBe(3);
        expect(r.err).toContain(R0_SATZ);
      }
      expect(envText()).toContain(`IMAGE_DIGEST=${B}`);
    });

    it("die Sperre steht in ruecksprung.sh selbst (eine Quelle); die gemeinsame Bibliothek ist unberührt", () => {
      const r = readFileSync(path.join(DEPLOY, "ruecksprung.sh"), "utf8");
      expect(r).toMatch(/widerrufstand-sperre|widerrufstand-\*/);
      const lib = readFileSync(path.join(DEPLOY, "freigabe-lib.sh"), "utf8");
      expect(lib).not.toMatch(/zugangRuht|widerrufstand/);
    });

    it("kein Notausstieg: keine Umgebungsvariable (auch nicht eine laute) hebt die Sperre auf", () => {
      schreibe(zu("widerrufstand-sperre.json"), "{}");
      const env = {
        CENTRIC_RUECKSPRUNG_ERZWINGEN: "1", CENTRIC_RUECKSPRUNG_NOTAUSSTIEG: "1", CENTRIC_RUECKSPRUNGSPERRE_AUS: "1",
        CENTRIC_NOTAUSSTIEG: "1", CENTRIC_NOTAUSSTIEG_GRUND: "Test", FORCE: "1", CENTRIC_OHNE_SPERRE: "1",
      };
      const r = lauf([], { env });
      expect(r.code, r.alles).toBe(3);
      expect(readFileSync(path.join(DEPLOY, "ruecksprung.sh"), "utf8")).not.toMatch(/NOTAUSSTIEG|ERZWINGEN|SPERRE_AUS/);
    });

    it("Digest-Prüfungen bleiben davor: ein gesperrtes oder fehlendes Ziel wird weiter zuerst verweigert", () => {
      writeFileSync(path.join(verz, "FREIGEGEBENE-IMAGES.md"), liste([[B, COMMIT_B, "aktiv"]]));
      const r = lauf();
      expect(r.code, r.alles).toBe(3);
      expect(r.err).toMatch(/kein Eintrag mit Status vorherig/);
    });
  });

  /* ------------------------------------------------------------------ (f) */
  describe("(f) keine Schreibzugriffe durch die Prüfung", () => {
    it("auch bei zulässigem Trockenlauf bleibt jede Datei samt Änderungszeit gleich", () => {
      const vorher = abbild();
      expect(lauf(["--trocken"]).code).toBe(0);
      expect(abbild()).toEqual(vorher);
    });

    it("die Prüfung benutzt nur lesende Werkzeuge: kein Schreibbefehl und keine Umleitung außer nach /dev/null im Abschnitt der Sperre", () => {
      const text = readFileSync(path.join(DEPLOY, "ruecksprung.sh"), "utf8");
      const von = text.indexOf("# --- Rücksprungsperre (S3");
      const bis = text.indexOf("# 3. .env");
      expect(von).toBeGreaterThan(0);
      expect(bis).toBeGreaterThan(von);
      let abschnitt = text.slice(von, bis).split("\n").filter((z) => !/^\s*#/.test(z)).join("\n");
      expect(abschnitt.length).toBeGreaterThan(500);
      /* Der Rückfall der Schutzprobe legt einen Behälter an (nie gestartet) und entfernt ihn wieder: die einzigen zulässigen Ausnahmen,
         je genau einmal und nur in sp_ziel_traegt_p0. */
      for (const erlaubt of ['docker create --pull never --network none "$ref"', 'docker cp "$cid:/app/server/lib/$f" -', 'docker rm -f "$cid"']) {
        expect(abschnitt.split(erlaubt).length - 1, erlaubt).toBe(1);
        expect(abschnitt.slice(abschnitt.indexOf("sp_ziel_traegt_p0() {"), abschnitt.indexOf("sp_verweigern() {"))).toContain(erlaubt);
        abschnitt = abschnitt.replace(erlaubt, "docker AUSNAHME");
      }
      expect(abschnitt).not.toMatch(/(^|[\s;|&(])(rm|mv|cp|touch|chmod|chown|tee|mkdir|ln|truncate|dd|install|sed\s+-i)\s/m);
      const ohneRechnung = abschnitt.replace(/\(\([^\n]*?\)\)/g, ""); // ((a > b)) ist ein Vergleich, keine Umleitung
      const ziele = [...ohneRechnung.matchAll(/(?<![<])>>?\s*([^\s;|)]*)/g)].map((m) => m[1]);
      expect(ziele.length).toBeGreaterThan(0);
      expect(ziele.filter((z) => z !== "/dev/null" && !z.startsWith("&"))).toEqual([]);
    });
  });
});

/* ==========================================================================
   K3-R (Betreiberfreigabe 15.12.2026 abends): eingebaute Sperre, interner Aufruf --pruefen und Wächter
   ========================================================================== */
const SPERREN = [
  { nr: 1, id: "sha256:5ca21efd5cdc6d8de2dff1f9050823196c359590a53d06703818f67efbacdd1b", commit: "006029bdf15e0d3a8973c8fc7c6c1c7fce4d3825" },
  { nr: 2, id: "sha256:1b51901acbd7b4194cdd889269d6c2f5668feb00482594d368ba352297b69e9a", commit: "ad83292074b69056bc1ae2661433106a249c5b4a" },
];
const pruefe = (art, digest, opt) => lauf([`--pruefen=${art}`, digest], opt);
const SPUR_ARTEN = [
  ["Sperrdatei", () => schreibe(zu("widerrufstand-sperre.json"), "{}")],
  ["Höchststand-Spiegel", () => schreibe(zu("widerrufstand-hoechststand.json"), "{}")],
  ["Höchststand in der Ablage", () => schreibe(da("centric", "widerrufbuch%3Ahoechststand.json"), "{}")],
  ["Sperrvermerk in der Ablage", () => schreibe(da("centric", "widerrufstand%3Asperre.json"), "{}")],
  ["zugangRuht", () => schreibe(da("centric", "person.json"), JSON.stringify({ personen: [{ zugangRuht: true }] }))],
  ["personsperre", () => schreibe(zu("konto-widerrufe.json"), JSON.stringify({ konten: {}, eintraege: [{ art: "personsperre" }] }))],
];

describe.skipIf(!BASH)("K3-R: eingebaute Sperre als Rücksprungziel (ohne Liste, ohne Spur, vor dem ersten Schreibvorgang)", { timeout: 120_000 }, () => {
  for (const sp of SPERREN) {
    it(`Sperre ${sp.nr}: Bild-ID im Rücksprung, auch wenn das Ziel den Schutz trägt und der Zustand sauber ist (scharf und Trockenlauf)`, () => {
      bild(A, sp.id, COMMIT_A, true);
      const vorher = abbild();
      for (const args of [[], ["--trocken"]]) {
        const r = lauf(args);
        expect(r.code, r.alles).toBe(3);
        expect(r.err).toMatch(/Rücksprung VERWEIGERT: Ziel sha256:a{64} ist gesperrt: Rücksprungziel gesperrt \(Rücksprungschutz\)/);
      }
      expect(abbild()).toEqual(vorher);
      expect(NUR_LESEND(aufrufe())).toBe(true);
      expect(protokoll().split("\n").filter(Boolean)).toHaveLength(1);   // nur der scharfe Lauf protokolliert
      expect(envText()).toContain(`IMAGE_DIGEST=${B}`);
    });
    it(`Sperre ${sp.nr}: Commit der Listenzeile sperrt vor jedem Docker-Aufruf`, () => {
      writeFileSync(path.join(verz, "FREIGEGEBENE-IMAGES.md"), liste([[B, COMMIT_B, "aktiv"], [A, sp.commit, "vorherig"]]));
      const r = lauf();
      expect(r.code, r.alles).toBe(3);
      expect(aufrufe()).toBe("");
    });
    it(`Sperre ${sp.nr}: steht die Bild-ID als Digest in der Liste, sperrt sie ebenfalls ohne Docker`, () => {
      writeFileSync(path.join(verz, "FREIGEGEBENE-IMAGES.md"), liste([[B, COMMIT_B, "aktiv"], [sp.id, COMMIT_A, "vorherig"]]));
      const r = lauf();
      expect(r.code, r.alles).toBe(3);
      expect(aufrufe()).toBe("");
    });
    it(`Sperre ${sp.nr}: Label des lokalen Abbilds (Listenzeile unverdächtig) im internen Aufruf`, () => {
      bild(A, ID_A, sp.commit, true);
      const r = pruefe("ausliefern", A);
      expect(r.code, r.alles).toBe(3);
      expect(r.err).toMatch(/Auslieferung VERWEIGERT: Ziel .* ist gesperrt/);
      expect(pruefe("schutz", A).code).toBe(3);
      expect(pruefe("neustart", A).code).toBe(0);   // R3: der Neustart des bisherigen Stands unterliegt der Namenssperre nicht
    });
    for (const laenge of [7, 12]) {
      it(`Sperre ${sp.nr}: auch ein gekürztes Label (${laenge} Zeichen) sperrt`, () => {
        bild(A, ID_A, sp.commit.slice(0, laenge), true);
        const r = pruefe("ausliefern", A);
        expect(r.code, r.alles).toBe(3);
        expect(r.err).toMatch(/Auslieferung VERWEIGERT: Ziel .* ist gesperrt/);
      });
    }
  }
  it("andere Abbilder (auch vor dem Rücksprungschutz) werden von der Namenssperre nicht berührt", () => {
    const r = lauf();
    expect(r.code, r.alles).toBe(0);
  });
});

describe.skipIf(!BASH)("K3-R: interner Aufruf ruecksprung.sh --pruefen=vorab|ausliefern|neustart|schutz (von deploy.sh)", { timeout: 120_000 }, () => {
  it("Aufruf: Art ohne Digest, Digest ohne Art, kein Digest-Format: Exit 2", () => {
    expect(lauf(["--pruefen=ausliefern"]).code).toBe(2);
    expect(lauf(["--pruefen=ausliefern", "latest"]).code).toBe(2);
    expect(lauf(["--pruefen=gibtesnicht", A]).code).toBe(2);
    expect(lauf([A]).code).toBe(2);
  });

  it("vorab: ohne Docker; Digest und Commit der Liste", () => {
    let r = pruefe("vorab", A);
    expect(r.code, r.alles).toBe(0);
    expect(aufrufe()).toBe("");
    writeFileSync(path.join(verz, "FREIGEGEBENE-IMAGES.md"), liste([[A, SPERREN[0].commit, "aktiv"]]));
    r = pruefe("vorab", A);
    expect(r.code, r.alles).toBe(3);
    expect(aufrufe()).toBe("");
    writeFileSync(path.join(verz, "FREIGEGEBENE-IMAGES.md"), "# kaputt\n| `sha256:zz` | kaputt |\n");
    expect(pruefe("vorab", A).code).toBe(3);   // fehlerhafte Liste: verweigert
  });

  it("ausliefern, sauberer Zustand: Exit 0 nur für das Ziel mit Schutz; ohne Schutz Exit 3 auch ohne jede Spur (ZM-E2 B)", () => {
    const r = pruefe("ausliefern", B);
    expect(r.code, r.alles).toBe(0);
    expect(r.alles).toMatch(/keine Spur des neueren Stands.*trägt den P0-Schutz/);
    const o = pruefe("ausliefern", A);
    expect(o.code, o.alles).toBe(3);
    expect(o.err).toMatch(/Auslieferung verlangt den P0-Schutz für jedes Ziel/);
    expect(o.err).toMatch(/trägt den P0-Schutz des Widerrufstands nicht/);
    expect(sonden()).toMatch(/a{64}/);   // das Ziel ohne Schutz wurde geprüft, nicht übergangen
    expect(sonden()).toMatch(/b{64}/);
  });

  it("neustart und schutz bei sauberem Zustand: neustart bleibt ohne Schutzprobe zulässig, schutz verlangt den Schutz", () => {
    for (const d of [A, B]) {
      const r = pruefe("neustart", d);
      expect(r.code, r.alles).toBe(0);
    }
    expect(sonden()).toBe("");
    expect(pruefe("schutz", A).code).toBe(3);
    expect(pruefe("schutz", B).code).toBe(0);
  });

  for (const [name, spur] of SPUR_ARTEN) {
    it(`ausliefern, Spur „${name}“: Ziel ohne Schutz Exit 3, Ziel mit Schutz Exit 0; neustart ebenso`, () => {
      spur();
      const vorher = abbild();
      let r = pruefe("ausliefern", A);
      expect(r.code, r.alles).toBe(3);
      expect(r.err).toMatch(/Auslieferung VERWEIGERT \(Rücksprungsperre\)/);
      expect(r.err).not.toMatch(/Rücksprung VERWEIGERT/);
      expect(r.alles).not.toContain(GEHEIM);
      expect(pruefe("neustart", A).code).toBe(3);
      expect(pruefe("ausliefern", B).code).toBe(0);
      expect(pruefe("neustart", B).code).toBe(0);
      expect(abbild()).toEqual(vorher);                                  // nichts geschrieben
      expect(protokoll()).toBe("");                                      // auch kein Protokoll, nicht einmal bei Verweigerung
      expect(NUR_LESEND(aufrufe())).toBe(true);
    });
  }

  it("ausliefern, Wiederherstellung auf einem neuen Host (Ablage mit Höchststand und Sperrvermerk, leeres zustand/): Ziel mit Schutz Exit 0, ohne Schutz Exit 3", () => {
    rmSync(path.join(verz, "zustand"), { recursive: true }); mkdirSync(path.join(verz, "zustand"));
    schreibe(da("centric", "widerrufbuch%3Ahoechststand.json"), "{}");
    schreibe(da("centric", "widerrufstand%3Asperre.json"), "{}");
    rmSync(da("centric-sitzungen"), { recursive: true });    // kein Sicherungsschlüssel, daher keine Bindung ohne Epoche
    expect(pruefe("ausliefern", B).code).toBe(0);
    expect(pruefe("ausliefern", A).code).toBe(3);
    for (const n of ["widerrufstand-sperre.json", "widerrufstand-hoechststand.json", "widerrufstand-protokoll.jsonl"]) schreibe(zu(n), "{}");   // nach widerrufstand-freigeben
    expect(pruefe("ausliefern", B).code).toBe(0);
  });

  it("ausliefern, Erstinstallation (data/ und zustand/ leer): Ziel mit Schutz Exit 0; Ziel ohne Schutz Exit 3 (unklar)", () => {
    for (const v of ["data", "zustand"]) { rmSync(path.join(verz, v), { recursive: true }); mkdirSync(path.join(verz, v)); }
    expect(pruefe("ausliefern", B).code).toBe(0);
    expect(pruefe("ausliefern", A).code).toBe(3);
    rmSync(path.join(verz, "zustand"), { recursive: true });   // zustand/ fehlt ganz
    expect(pruefe("ausliefern", B).code).toBe(0);
    expect(pruefe("ausliefern", A).code).toBe(3);
  });

  it("ausliefern: unklarer Zustand (nicht lesbar, Link) verweigert ein Ziel ohne Schutz, ein Ziel mit Schutz nicht", () => {
    rmSync(path.join(verz, "zustand"), { recursive: true });
    expect(pruefe("ausliefern", A).code).toBe(3);
    expect(pruefe("neustart", A).code).toBe(3);
    expect(pruefe("ausliefern", B).code).toBe(0);
    mkdirSync(path.join(verz, "zustand"));
    schreibe(path.join(tmp, "aussen.json"), "{}");
    symlinkSync(path.join(tmp, "aussen.json"), da("centric", "link.json"));
    expect(pruefe("ausliefern", A).code).toBe(3);
    expect(pruefe("ausliefern", B).code).toBe(0);
  });

  it("ausliefern: Abbild lokal nicht vorhanden: mit und ohne Spur Exit 3 mit Aufforderung zum bewussten Holen (nie ein Pull); neustart ohne Spur Exit 0", () => {
    const X = "sha256:" + "c".repeat(64);
    const o = pruefe("ausliefern", X);
    expect(o.code, o.alles).toBe(3);
    expect(o.err).toMatch(/liegt lokal nicht vor/);
    expect(pruefe("neustart", X).code).toBe(0);
    schreibe(zu("widerrufstand-sperre.json"), "{}");
    const r = pruefe("ausliefern", X);
    expect(r.code, r.alles).toBe(3);
    expect(r.err).toMatch(/liegt lokal nicht vor/);
    expect(aufrufe()).not.toMatch(/^pull /m);
  });

  it("schutz: ein Abbild, das der Probelauf als geschützt meldet, aber nicht lokal eingetragen ist (keine Bild-ID), gilt nicht als geschützt", () => {
    const X = "sha256:" + "d".repeat(64);
    mkdirSync(path.join(stubDir, "bilder", X.slice(7)), { recursive: true });   // Verzeichnis ohne Bild-ID: image inspect liefert nichts
    writeFileSync(path.join(stubDir, "bilder", X.slice(7), "geschuetzt"), "");
    expect(pruefe("schutz", X).code).toBe(3);
  });

  it("neustart: auch ein Abbild, dessen Listenzeile einen eingebauten Commit trägt, wird bei sauberem Zustand nicht verweigert (nur Spuren und Zustand zählen)", () => {
    writeFileSync(path.join(verz, "FREIGEGEBENE-IMAGES.md"), liste([[A, SPERREN[0].commit, "vorherig"]]));
    expect(pruefe("neustart", A).code).toBe(0);
    expect(pruefe("ausliefern", A).code).toBe(3);
    expect(pruefe("vorab", A).code).toBe(3);
  });

  it("schutz: Exit 0 nur für ein lokal vorhandenes Abbild mit Schutz; sonst Exit 3 (vor dem Rücksprungschutz, nicht lokal, Docker fehlt)", () => {
    expect(pruefe("schutz", B).code).toBe(0);
    expect(pruefe("schutz", A).code).toBe(3);
    expect(pruefe("schutz", "sha256:" + "c".repeat(64)).code).toBe(3);
    writeFileSync(path.join(bin, "docker"), "#!/usr/bin/env bash\nexit 1\n");
    expect(pruefe("schutz", B).code).toBe(3);
  });

  describe("der Probelauf ist keine einzelne Fehlerquelle: Rückfall ohne Ausführung im Abbild", () => {
    beforeEach(() => { schreibe(zu("widerrufstand-sperre.json"), "{}"); });
    it("Datei fehlt (Ausgang 1): endgültig ‚nicht geschützt‘, kein Rückfall", () => {
      const r = pruefe("ausliefern", A);
      expect(r.code, r.alles).toBe(3);
      expect(r.err).toMatch(/trägt den P0-Schutz des Widerrufstands nicht/);
      expect(aufrufe()).not.toMatch(/^create /m);
    });
    // Auflage A1 (Opus-Review): Beide Module müssen im Aufruf stehen; die Attrappe wertet nur die genannten Dateien aus, wie `test -f`.
    describe("Abbild mit nur EINEM der beiden Module gilt als nicht geschützt (beide Wege, Auflage A1)", () => {
      const nurEines = (hexziel, marke) => { writeFileSync(path.join(stubDir, "bilder", hexziel.slice(7), marke), ""); };
      for (const [marke, name] of [["nur_basis", "nur widerrufstand.mjs"], ["nur_tor", "nur widerrufstand-tor.mjs"]]) {
        it(`Probelauf: ${name} im Abbild: Exit 3, ‚trägt nicht‘, beide Dateinamen im Aufruf`, () => {
          nurEines(A, marke);
          const r = pruefe("ausliefern", A);
          expect(r.code, r.alles).toBe(3);
          expect(r.err).toMatch(/trägt den P0-Schutz des Widerrufstands nicht/);
          const probe = sonden();
          expect(probe).toMatch(/-f \/app\/server\/lib\/widerrufstand\.mjs -a -f \/app\/server\/lib\/widerrufstand-tor\.mjs/);
          expect(aufrufe()).not.toMatch(/^create /m);
        });
        it(`Rückfall create/cp: ${name} im Abbild: Exit 3, beide Dateien werden abgefragt`, () => {
          writeFileSync(path.join(stubDir, "test_technisch"), "");
          nurEines(A, marke);
          const r = pruefe("ausliefern", A);
          expect(r.code, r.alles).toBe(3);
          expect(r.err).toMatch(/trägt den P0-Schutz des Widerrufstands nicht/);
          expect(aufrufe()).toMatch(/^cp probe0123456789:\/app\/server\/lib\/widerrufstand\.mjs -$/m);
          expect(aufrufe()).toMatch(/^cp probe0123456789:\/app\/server\/lib\/widerrufstand-tor\.mjs -$/m);
        });
        it(`schutz: ${name} im Abbild gilt nicht als geschützt`, () => {
          nurEines(A, marke);
          expect(pruefe("schutz", A).code).toBe(3);
        });
      }
      it("Kontrolle: beide Module im Abbild: Probelauf und Rückfall Exit 0", () => {
        expect(pruefe("ausliefern", B).code).toBe(0);
        writeFileSync(path.join(stubDir, "test_technisch"), "");
        expect(pruefe("ausliefern", B).code).toBe(0);
      });
    });
    it("test nicht ausführbar, Rückfall findet die Module: Exit 0", () => {
      writeFileSync(path.join(stubDir, "test_technisch"), "");
      const r = pruefe("ausliefern", B);
      expect(r.code, r.alles).toBe(0);
      expect(aufrufe()).toMatch(/^create --pull never --network none /m);
      expect(aufrufe()).toMatch(/^cp probe0123456789:\/app\/server\/lib\/widerrufstand\.mjs -$/m);
      expect(aufrufe()).toMatch(/^cp probe0123456789:\/app\/server\/lib\/widerrufstand-tor\.mjs -$/m);
      expect(aufrufe()).toMatch(/^rm -f probe0123456789$/m);
      expect(aufrufe()).not.toMatch(/^start /m);
    });
    it("test nicht ausführbar, Rückfall findet die Module nicht: Exit 3, ‚trägt nicht‘", () => {
      writeFileSync(path.join(stubDir, "test_technisch"), "");
      const r = pruefe("ausliefern", A);
      expect(r.code, r.alles).toBe(3);
      expect(r.err).toMatch(/trägt den P0-Schutz des Widerrufstands nicht/);
    });
    it("create liefert keine Behälter-Kennung (Fehlertext bei Exit 0): nicht feststellbar, nie ‚trägt nicht‘ oder ‚ja‘", () => {
      writeFileSync(path.join(stubDir, "test_technisch"), "");
      writeFileSync(path.join(stubDir, "create_unsinn"), "");
      const r = pruefe("ausliefern", B);
      expect(r.code, r.alles).toBe(3);
      expect(r.err).toMatch(/nicht feststellbar/);
      expect(aufrufe()).not.toMatch(/^cp /m);
    });
    it("Docker-Fehler beim Probelauf (Ausgang 125), Rückfall gelingt: Exit 0", () => {
      writeFileSync(path.join(stubDir, "run_fehler"), "");
      expect(pruefe("ausliefern", B).code).toBe(0);
    });
    it("beides scheitert technisch: Exit 3 mit der eigenen Meldung ‚nicht feststellbar‘", () => {
      writeFileSync(path.join(stubDir, "run_fehler"), "");
      writeFileSync(path.join(stubDir, "create_fehler"), "");
      const r = pruefe("ausliefern", B);
      expect(r.code, r.alles).toBe(3);
      expect(r.err).toMatch(/nicht feststellbar/);
      expect(r.err).not.toMatch(/trägt den P0-Schutz des Widerrufstands nicht/);
    });
  });
});

describe("K3-R: deploy.sh fragt die Prüfung vor jeder Handlung ab (Reihenfolge und Auswertung)", () => {
  const ds = readFileSync(path.join(DEPLOY, "deploy.sh"), "utf8").replace(/\r\n/g, "\n");
  const pos = (t) => { const i = ds.indexOf(t); expect(i, `nicht gefunden: ${t}`).toBeGreaterThan(0); return i; };
  it("vorab vor Docker und Pull; ausliefern vor dem Anlegen von Verzeichnissen, dem Anhalten und der .env", () => {
    const vorab = pos('--pruefen=vorab "$digest"');
    const docker = pos("docker_erreichbar || abbruch 7");
    const pull = pos('docker pull "$ref"');
    const ausl = pos('--pruefen=ausliefern "$digest"');
    const mkdirS = pos('mkdir -p "$SICHERUNGEN"');
    const mkdirZ = pos('mkdir -p "$ZUSTAND_PFAD"');
    const stop = pos('compose stop "$CENTRIC_DIENST"');
    const env = pos('mv -f "$neu" "$envdatei"');
    expect(vorab).toBeLessThan(docker);
    expect(vorab).toBeLessThan(pull);
    expect(pull).toBeLessThan(ausl);
    expect(ausl).toBeLessThan(mkdirS);
    expect(ausl).toBeLessThan(mkdirZ);
    expect(ausl).toBeLessThan(stop);
    expect(stop).toBeLessThan(env);
  });
  it("jede Abfrage verweigert bei jedem Exit außer 0 (kein Vergleich mit einer bestimmten Zahl)", () => {
    expect(ds).toMatch(/"\$RUECKSPRUNG" --pruefen=vorab "\$digest" \|\| abbruch 3/);
    expect(ds).toMatch(/"\$RUECKSPRUNG" --pruefen=ausliefern "\$digest" \|\|\n\s+abbruch 3/);
    expect(ds).toMatch(/\[\[ -f "\$RUECKSPRUNG" \]\] \|\| abbruch 4/);
    expect(ds).not.toMatch(/--pruefen=[a-z]+ [^\n]*(-eq|==|!=) *[0-9]/);
  });
  it("der Neustart des bisherigen Stands fragt neustart ab (Spuren und Zustand, ohne Namenssperre), der Hinweis am Ende schutz", () => {
    const f = ds.slice(ds.indexOf("bisher_startbar() {"), ds.indexOf("# --- 3b."));
    expect(f).toMatch(/--pruefen=neustart "\$bisher"/);
    expect(f).not.toMatch(/--pruefen=(ausliefern|vorab)/);
    expect(ds.slice(ds.lastIndexOf("Ausgeliefert:"))).toMatch(/--pruefen=schutz "\$bisher"/);
  });
  it("deploy.sh führt die Sperre und die Spurenprüfung ausdrücklich aus (statt unverändert zu bleiben): positive Aussagen im Skriptkopf", () => {
    expect(ds).toMatch(/Rücksprungschutz \(K3, 15\.12\.2026\)/);
    expect(ds).toMatch(/--pruefen=ausliefern/);
    expect(ds).not.toMatch(/→ vorherig \(falls nicht schon so\)\."\n$/);   // die Hinweiszeile steht nur noch bedingt
  });
});

describe("K3-R: Wächter am Inhalt: die Erklärung der Rückweg-Datenverträglichkeit führt nie auf ein Abbild vor dem Rücksprungschutz", () => {
  const git = (...a) => spawnSync("git", a, { cwd: WURZEL, encoding: "utf8" });
  const datenstand = readFileSync(path.join(DEPLOY, "rueckweg-datenstand"), "utf8");
  const gegen = (datenstand.match(/^gegenueber=([0-9a-f]{40})$/m) || [])[1];
  const hat = (rev) => git("cat-file", "-e", `${rev}:server/lib/widerrufstand.mjs`).status === 0;
  const da_ = (rev) => git("cat-file", "-t", rev).status === 0;
  const PYTHON = spawnSync("python3", ["--version"]).status === 0;
  /* Revisionen, die den Schutz nicht tragen (aus dem Git-Baum geprüft, nicht angenommen). */
  const OHNE_SCHUTZ = [SPERREN[0].commit, SPERREN[1].commit, "274bfa0baca5681f383eea334aab69875f31d5c1", "73c41fed449283bd375f2173657053a5ed059700", "b698166bc6e776e4c8c4a489087b3453c57eb01a"];
  /* Bekannte Abweichung: Die Datei nennt b698166b als Basis. Das ist ungefährlich nur, solange das laufende Abbild eine andere
     Revision hat (rueckweg-daten.py meldet dann „andere-basis“). Die Datei zu ändern ist nicht Teil der Freigabe (Betreiberentscheidung). */
  const BEKANNT = new Set(["b698166bc6e776e4c8c4a489087b3453c57eb01a"]);

  it("die Datei nennt eine Basis (40 Hex)", () => { expect(gegen).toMatch(/^[0-9a-f]{40}$/); });

  it.skipIf(!da_(gegen || "0".repeat(40)))("die Basis trägt server/lib/widerrufstand.mjs im Git-Baum, oder sie ist als bekannte Abweichung geführt", () => {
    expect(hat(gegen) || BEKANNT.has(gegen), `rueckweg-datenstand: gegenueber=${gegen} trägt keinen Schutz und ist nicht als bekannte Abweichung geführt`).toBe(true);
  });

  it.skipIf(!PYTHON)("für jede Revision ohne Schutz liefert rueckweg-daten.py ‚nein‘ (kein automatischer Rückweg), außer der bekannten Abweichung", () => {
    for (const rev of OHNE_SCHUTZ) {
      if (!da_(rev)) continue;
      expect(hat(rev), `${rev} trägt unerwartet den Schutz: Liste OHNE_SCHUTZ prüfen`).toBe(false);
      const r = spawnSync("python3", ["-I", path.join(DEPLOY, "rueckweg-daten.py"), "pruefen", "--gegen", rev], { input: datenstand, encoding: "utf8" });
      if (BEKANNT.has(rev)) { expect(r.status, `${rev}: bekannte Abweichung ändert sich`).toBe(0); continue; }
      expect(r.status, `${rev}: ${r.stdout}`).toBe(1);
      expect(r.stdout).toMatch(/RUECKWEG-AUTO nein/);
    }
  });

  /* Gegenprobe: die jüngste Revision, die die Datei verändert hat, trägt sie im Git-Baum (aus dem Verlauf ermittelt, keine feste Kennung). */
  const MIT_SCHUTZ = (git("log", "-1", "--format=%H", "--", "server/lib/widerrufstand.mjs").stdout || "").trim();
  it.skipIf(!MIT_SCHUTZ || !da_(MIT_SCHUTZ))("Gegenprobe: eine Revision mit Schutz trägt die Datei im Git-Baum", () => {
    expect(hat(MIT_SCHUTZ)).toBe(true);
  });
});

/* ==========================================================================
   (g) Dokumentation und öffentliche Texte (K3-R, Betreiberfreigabe 15.12.2026 für deploy/deploy.sh, deploy/ruecksprung.sh,
   deploy/FREIGEGEBENE-IMAGES.md)
   Frühere Fassung dieses Abschnitts (K2-Nachbesserung B2): deploy.sh kenne die Sperre nicht und bleibe unverändert
   (`expect(deploy.sh).not.toMatch(/rücksprungsperre|sp_pruefen|zugangRuht/i)`). Diese Erwartung ist durch die Betreiberfreigabe
   überholt und ersetzt: deploy.sh prüft jetzt selbst (positive Tests in „K3-R: deploy.sh fragt die Prüfung vor jeder Handlung ab“ und in
   deploy-automatik.test.js), enthält aber weiterhin keine zweite Kopie der Spurenprüfung (Test unten). Rein lesend, ohne Docker.
   ========================================================================== */
describe("(g) Dokumentation nennt Rücksprungschutz und Sperrliste und behauptet Erzwingung nur für deploy.sh und ruecksprung.sh", () => {
  const doc = (n) => readFileSync(path.join(WURZEL, n), "utf8").replace(/\r\n/g, "\n");
  const BH = "docs/BETRIEBSHANDBUCH.md";
  const NENNEN = {
    [BH]: [/Rücksprungschutz/, /FREIGEGEBENE-IMAGES\.md/, /\bgesperrt\b/, /Digest \| Commit \| Datum \| Abnahmebericht \| Status \| Grund/,
      /deploy\.sh sha256:<alt> --trocken/, /Exit 3/, /--pruefen=ausliefern/, /nicht gesperrtes Rückwegbild/, /Bild-ID/, /Schutzprobe/, /nicht feststellbar/,
      /Neustart des bisherigen Stands/, /Technisch erzwungen wird die Prüfung nur in `deploy\.sh` und `ruecksprung\.sh`/],
    "docs/RESTORE-ANLEITUNG.md": [/Rücksprungschutz/, /\bgesperrt\b/, /--pruefen=ausliefern/, /neuen Host/],
    "docs/DEPLOY-AUTOMATISIERUNG.md": [/Prüfung vor der Auslieferung/, /Sperrliste/, /\bgesperrt\b/, /--pruefen=vorab\|ausliefern/, /nie aufgehalten/],
    "docs/INCIDENT-RUNBOOK.md": [/\bgesperrt\b/, /--pruefen=ausliefern/, /Betriebsregel/, /Rücksprungschutz/],
    "BEREITSTELLUNG.md": [/Sperrliste/, /\bgesperrt\b/, /--pruefen=ausliefern/],
  };
  for (const [datei, muster] of Object.entries(NENNEN)) {
    it(`${datei} nennt die Prüfung und die Sperrliste`, () => {
      const t = doc(datei);
      const fehlend = muster.filter((m) => !m.test(t)).map(String);
      expect(fehlend, `${datei}: Aussage nicht mehr auffindbar (umformuliert?)`).toEqual([]);
    });
  }

  it("keine Dokumentation und kein Skriptkopf behauptet technische Erzwingung außerhalb von deploy.sh und ruecksprung.sh", () => {
    const dateien = [BH, "docs/RESTORE-ANLEITUNG.md", "docs/DEPLOY-AUTOMATISIERUNG.md", "docs/INCIDENT-RUNBOOK.md", "BEREITSTELLUNG.md", "deploy/ruecksprung.sh", "deploy/deploy.sh"];
    const schlecht = [];
    for (const d of dateien) {
      doc(d).split("\n").forEach((zeile, i) => {
        if (!/(technisch erzwungen|verweigert ihn technisch|Technisch erzwungen)/.test(zeile)) return;
        if (/nicht\s+(nur\s+)?(durch\s+)?(technisch\s+)?erzwungen|nicht technisch erzwungen/.test(zeile)) return;
        if (/`deploy\.sh` und `ruecksprung\.sh`/.test(zeile)) return;
        schlecht.push(`${d}:${i + 1}: ${zeile.trim().slice(0, 120)}`);
      });
    }
    expect(schlecht, schlecht.join("\n")).toEqual([]);
  });

  it("die Hinweiszeile am Ende von deploy.sh empfiehlt ein Abbild vor dem Rücksprungschutz nie als vorherig; das Handbuch beschreibt das", () => {
    const ds = doc("deploy/deploy.sh");
    expect(ds).toMatch(/nie vorherig/);
    expect(ds).toMatch(/--pruefen=schutz "\$bisher"/);
    expect(ds).not.toMatch(/bisher \$\{bisher:-<leer>\} → vorherig/);
    expect(doc(BH)).toMatch(/„→ vorherig“ steht nur\s+da, wenn es den Rücksprungschutz trägt/);
  });

  it("die Spurenprüfung steht nur in ruecksprung.sh: deploy.sh trägt keine zweite Kopie, die gemeinsame Bibliothek und digest-pruefen.sh sind unberührt", () => {
    const rs = doc("deploy/ruecksprung.sh");
    expect(rs).toMatch(/Dieselbe Prüfung nutzt deploy\.sh vor jeder Auslieferung/);
    expect(rs).toMatch(/sp_pruefen\(\)/);
    const DS_SPERR_VERBOT = /sp_pruefen|sp_zustand|zugangRuht|widerrufstand-sperre|hoechststand/;
    // Ausschließlich die zwei Delegations-/Ausschlusszeilen in neu_geschrieben() (deploy.sh:360,380) ausnehmen;
    // jede echte sp_pruefen-/hoechststand-Logik in deploy.sh schlägt weiter fehl.
    const DS_DELEGATION_ZEILEN = [
      /^# schreibhalt\/ zählen nicht\. widerrufstand-hoechststand\.json allein bleibt an ruecksprung\.sh \(S3-Rücksprungsperre\)$/,
      /^\s*! -path "\$z_such\/widerrufstand-hoechststand\.json" -print -quit 2>\/dev\/null\)" \|\| rc=\$\?$/,
    ];
    const dsZeilen = doc("deploy/deploy.sh").split("\n");
    expect(dsZeilen.filter((z) => DS_DELEGATION_ZEILEN.some((r) => r.test(z)))).toHaveLength(2);
    const dsOhneDelegation = dsZeilen.filter((z) => !DS_DELEGATION_ZEILEN.some((r) => r.test(z))).join("\n");
    expect(dsOhneDelegation).not.toMatch(DS_SPERR_VERBOT);
    expect(`${dsOhneDelegation}\nsp_pruefen`).toMatch(DS_SPERR_VERBOT);
    expect(`${dsOhneDelegation}\nwiderrufstand-hoechststand`).toMatch(DS_SPERR_VERBOT);
    expect(doc("deploy/freigabe-lib.sh")).not.toMatch(/zugangRuht|widerrufstand|RS_GESPERRT/);
    expect(doc("deploy/digest-pruefen.sh")).not.toMatch(/zugangRuht|widerrufstand|RS_GESPERRT/);
  });

  it("Regeln für öffentliche Texte: keine Nennung bestimmter Abbilder in Prosa, keine Beschreibung von Lücken, keine Pfade der vertraulichen Ablage", () => {
    const NAMEN = /006029bd|ad832920/;
    const t = (...teile) => teile.join("");   // zerlegt, damit diese Datei die Wörter nicht selbst enthält
    const verboten = [new RegExp(t("ungesch", "ützt")), new RegExp(t("\\bL", "ücke\\b"), "i"), new RegExp(t("offene L", "ücke")), new RegExp(t("kennen die Sperre ", "nicht")),
      new RegExp(t("kennt die Sperre ", "nicht")), new RegExp(t("centric", "-vertraulich")), new RegExp(t("\\/home\\/", "p15"))];
    const befund = [];
    const pruefe = (name, text) => {
      text.split("\n").forEach((z, i) => {
        if (NAMEN.test(z) && !/^\s*(\$'sha256:|\|\s*`sha256:)/.test(z)) befund.push(`${name}:${i + 1}: Abbildname in Prosa`);
        for (const v of verboten) if (v.test(z)) befund.push(`${name}:${i + 1}: ${v}`);
      });
    };
    for (const d of ["deploy/deploy.sh", "deploy/ruecksprung.sh", "deploy/FREIGEGEBENE-IMAGES.md"]) pruefe(d, doc(d));
    // die Handbuch-Passagen dieses Strangs
    const bh = doc(BH); pruefe(`${BH}#4`, bh.slice(bh.indexOf("- **Rücksprung:** `./ruecksprung.sh`"), bh.indexOf("## 5. Schlüssel und Codes")));
    const rs = doc("docs/RESTORE-ANLEITUNG.md"); pruefe("RESTORE#3b", rs.slice(rs.indexOf("## 3b."), rs.indexOf("## 4. Probe-Restore")));
    const ir = doc("docs/INCIDENT-RUNBOOK.md"); pruefe("INCIDENT#11", ir.slice(ir.indexOf("## 11."), ir.indexOf("## 12.")));
    const da_ = doc("docs/DEPLOY-AUTOMATISIERUNG.md"); pruefe("DEPLOY-AUTOMATISIERUNG#Fehlerstrategie", da_.slice(da_.indexOf("**Fehlerstrategie:**"), da_.indexOf("**Trockenlauf**")));
    expect(befund, befund.join("\n")).toEqual([]);
  });

  it("FREIGEGEBENE-IMAGES.md: Abbilder vor dem Rücksprungschutz stehen auf gesperrt (Bild-ID und voller Commit), kein Eintrag aktiv oder vorherig mit ihrem Digest oder Commit", () => {
    const t = doc("deploy/FREIGEGEBENE-IMAGES.md");
    const zeilen = t.split("\n").filter((z) => /^\|\s*`sha256:/.test(z)).map((z) => z.split("|").slice(1, 7).map((f) => f.replace(/`/g, "").trim()));
    const nach = Object.fromEntries(zeilen.map((z) => [z[0], z]));
    expect(nach["sha256:0b1929273a79d6c010c9a0303b0d624a8e61e3555df77c08773bd573dd3e452f"][4]).toBe("gesperrt");   // früher aktiv
    expect(nach[SPERREN[1].id]).toBeTruthy();
    expect(nach[SPERREN[1].id][1]).toBe(SPERREN[1].commit);
    expect(nach[SPERREN[1].id][4]).toBe("gesperrt");
    for (const z of zeilen) if (z[4] !== "gesperrt") for (const sp of SPERREN) { expect(z[0]).not.toBe(sp.id); expect(z[1]).not.toBe(sp.commit); }
  });

  it("die eingebaute Tabelle in ruecksprung.sh trägt genau die Einträge, die die Tests (Bild-ID und Commit, voll) benennen", () => {
    const rs = doc("deploy/ruecksprung.sh");
    const zeilen = rs.split("\n").filter((z) => /^\s*\$'sha256:/.test(z));
    expect(zeilen).toHaveLength(SPERREN.length);
    for (const sp of SPERREN) expect(zeilen.some((z) => z.includes(sp.id) && z.includes(sp.commit))).toBe(true);
  });
});
