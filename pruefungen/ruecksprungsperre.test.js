/* ==========================================================================
   RÜCKSPRUNGSPERRE (Stabilisierung S3, Betreiberentscheidung 15.12.2026, Punkt 4 Option B)

   deploy/ruecksprung.sh verweigert den Rücksprung auf ein Abbild ohne P0-Schutz des Widerrufstands (altes, ungeschütztes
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
  chmodSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEPLOY = path.join(WURZEL, "deploy");

const BASH = process.platform === "win32" ? null : "bash";
const ROOT = typeof process.getuid === "function" && process.getuid() === 0;

const A = "sha256:" + "a".repeat(64); // Ziel (vorherig): altes Abbild, ohne P0-Schutz
const B = "sha256:" + "b".repeat(64); // läuft (aktiv): der neuere Stand
const COMMIT_A = "1".repeat(40);
const COMMIT_B = "2".repeat(40);
const ID_A = "sha256:" + "1a".repeat(32);
const ID_B = "sha256:" + "1b".repeat(32);
const GEHEIM = "GEHEIMER-PROBEWERT-4711";
const RAUMNAME = "raum-kunde-zebra";
const R0_SATZ = "kein Abbild-Rückweg; Datenrückweg auf dem Kandidaten nach Anleitung, bei nicht behebbarem Defekt Dienst aus (R0)";

/* Attrappe für docker: derselbe lesende Umfang wie in deploy-skripte.test.js, dazu der Probelauf `docker run … test -f`.
   Der Probelauf antwortet 0, wenn bilder/<hex>/geschuetzt existiert, sonst 1; run_fehler lässt ihn scheitern (125). */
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
    [[ -f "$z/bilder/$hex/geschuetzt" ]] ;;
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

/** Ein Zustand, wie ihn das alte Abbild (006029bd) selbst erzeugt: Bücher ohne P0-Abschnitte, Epoche, gewöhnliche Ablage. */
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
      if (e.isSymbolicLink()) { m.set(rel, `link->${readlinkSync(f)}`); continue; }   // auch hängende Links: nicht auflösen
      const s = statSync(f);
      m.set(rel, `${createHash("sha256").update(readFileSync(f)).digest("hex")}|${s.size}|${s.mtimeMs}|${s.mode}`);
    }
  };
  geh(verz);
  return m;
}

/** Nur lesende Docker-Aufrufe: Prüfung, Härtung (config), Probelauf; nie up/stop/pull. */
const NUR_LESEND = (log) => !/^compose .* (up|stop|down|restart)\b/m.test(log) && !/^(pull|stop|rm|start|restart) /m.test(log);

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

    it("der Probelauf scheitert (Docker meldet Fehler) bei vorhandener Spur: das Ziel gilt als ungeschützt → verweigert", () => {
      schreibe(zu("widerrufstand-sperre.json"), "{}");
      writeFileSync(path.join(stubDir, "run_fehler"), "");
      verweigert(lauf(), abbild());
    });

    it("der Probelauf scheitert bei unklarem Zustand: ebenfalls verweigert, auch wenn das Ziel in Wahrheit geschützt wäre", () => {
      bild(A, ID_A, COMMIT_A, true);
      rmSync(path.join(verz, "zustand"), { recursive: true });
      writeFileSync(path.join(stubDir, "run_fehler"), "");
      verweigert(lauf(), abbild());
    });

    it("unklarer Zustand, Ziel ungeschützt: verweigert; unklarer Zustand, Ziel geschützt: das Ziel entscheidet selbst", () => {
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

    it("die Sperre steht in ruecksprung.sh selbst, deploy.sh und die gemeinsame Bibliothek sind unberührt", () => {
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
      const abschnitt = text.slice(von, bis).split("\n").filter((z) => !/^\s*#/.test(z)).join("\n");
      expect(abschnitt.length).toBeGreaterThan(500);
      expect(abschnitt).not.toMatch(/(^|[\s;|&(])(rm|mv|cp|touch|chmod|chown|tee|mkdir|ln|truncate|dd|install|sed\s+-i)\s/m);
      const ohneRechnung = abschnitt.replace(/\(\([^\n]*?\)\)/g, ""); // ((a > b)) ist ein Vergleich, keine Umleitung
      const ziele = [...ohneRechnung.matchAll(/(?<![<])>>?\s*([^\s;|)]*)/g)].map((m) => m[1]);
      expect(ziele.length).toBeGreaterThan(0);
      expect(ziele.filter((z) => z !== "/dev/null" && !z.startsWith("&"))).toEqual([]);
    });
  });
});

/* ==========================================================================
   (g) Dokumentation: Sperrlistenschritt und ehrliche Abgrenzung (K2-Nachbesserung B2, Review 15.12.2026)
   deploy.sh liefert auch einen „vorherig“-Digest aus und kennt die Sperre nicht. Die Lücke ist ohne Codeänderung an deploy.sh nur
   durch die Betriebsregel „Sperrliste“ zu schließen. Die Dokumentation muss den Schritt nennen und darf nicht „technisch erzwungen“
   für mehr behaupten als für ruecksprung.sh. Rein lesend, ohne Docker.
   ========================================================================== */
describe("(g) Dokumentation nennt den Sperrlistenschritt und behauptet keine Erzwingung außerhalb von ruecksprung.sh", () => {
  const doc = (n) => readFileSync(path.join(WURZEL, n), "utf8").replace(/\r\n/g, "\n");
  const BH = "docs/BETRIEBSHANDBUCH.md";
  const NENNEN = {
    [BH]: [/Verbindlicher Betriebsschritt VOR der Auslieferung des Kandidaten/, /FREIGEGEBENE-IMAGES\.md/, /\bgesperrt\b/, /Digest \| Commit \| Datum \| Abnahmebericht \| Status \| Grund/,
      /deploy\.sh sha256:<alt> --trocken/, /Exit 3/, /ausstehende\s+Betreiberentscheidung/, /006029bd/, /ad832920/],
    "docs/RESTORE-ANLEITUNG.md": [/Sperrlisteneintrag/, /\bgesperrt\b/, /006029bd/, /ad832920/, /ausstehende Betreiberentscheidung/],
    "docs/DEPLOY-AUTOMATISIERUNG.md": [/Sperrliste/, /\bgesperrt\b/, /keine\*\* eigene Spurenprüfung/, /ausstehende\nBetreiberentscheidung/],
    "docs/INCIDENT-RUNBOOK.md": [/\bgesperrt\b/, /deploy\.sh sha256:<altes Abbild>/, /Betriebsregel/],
    "BEREITSTELLUNG.md": [/Sperrliste/, /\bgesperrt\b/, /006029bd/],
  };
  for (const [datei, muster] of Object.entries(NENNEN)) {
    it(`${datei} nennt den Sperrlistenschritt`, () => {
      const t = doc(datei);
      const fehlend = muster.filter((m) => !m.test(t)).map(String);
      expect(fehlend, `${datei}: Aussage nicht mehr auffindbar (umformuliert?)`).toEqual([]);
    });
  }

  it("keine Dokumentation und kein Skriptkopf behauptet die Rücksprungsperre als technisch erzwungen, ohne sie auf ruecksprung.sh zu beschränken", () => {
    const dateien = [BH, "docs/RESTORE-ANLEITUNG.md", "docs/DEPLOY-AUTOMATISIERUNG.md", "docs/INCIDENT-RUNBOOK.md", "BEREITSTELLUNG.md", "deploy/ruecksprung.sh"];
    const schlecht = [];
    for (const d of dateien) {
      doc(d).split("\n").forEach((zeile, i) => {
        if (!/(technisch erzwungen|verweigert ihn technisch|Technisch erzwungen)/.test(zeile)) return;
        if (/nicht\s+(nur\s+)?(durch\s+)?(technisch\s+)?erzwungen|nicht technisch erzwungen/.test(zeile)) return;
        schlecht.push(`${d}:${i + 1}: ${zeile.trim().slice(0, 120)}`);
      });
    }
    expect(schlecht, schlecht.join("\n")).toEqual([]);
  });

  it("das Handbuch nimmt den Hinweis „bisher → vorherig“ aus deploy.sh bei der Auslieferung des Kandidaten ausdrücklich aus", () => {
    // deploy.sh gibt am Ende bedingungslos den Hinweis aus, das bisherige Abbild werde „vorherig“ (öffnet sonst die Lücke).
    expect(doc("deploy/deploy.sh")).toMatch(/bisher \$\{bisher:-<leer>\} → vorherig/);
    const bh = doc(BH);
    expect(bh).toMatch(/Ausnahme bei der Auslieferung des Kandidaten mit P0-Schutz/);
    expect(bh).toMatch(/„bisher → vorherig“[\s\S]{0,200}nicht\*\* befolgen/);
  });

  it("die Abgrenzung nennt, dass die Sperre nur in ruecksprung.sh erzwungen wird und deploy.sh sie nicht kennt", () => {
    const bh = doc(BH);
    expect(bh).toMatch(/Erzwungen ist die Sperre \*\*nur in `ruecksprung\.sh`\*\*/);
    expect(bh).toMatch(/`deploy\.sh sha256:<älteres Abbild>`/);
    const rs = doc("deploy/ruecksprung.sh");
    expect(rs).toMatch(/Erzwungen wird das nur HIER\. deploy\.sh/);
    // deploy.sh selbst bleibt unverändert: ohne Codeänderung an dem geschützten Pfad
    expect(doc("deploy/deploy.sh")).not.toMatch(/rücksprungsperre|sp_pruefen|zugangRuht/i);
  });
});
