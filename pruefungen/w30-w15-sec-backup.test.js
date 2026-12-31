/* ==========================================================================
   W30-W15 — Datenschutz, Sicherungsprobe & technische Sicherheit (Regressionstests)

   Prüft:
   1. SSRF-Parität über alle drei ausgehenden URL-Wächter
      (basisUrlPruefen, pspBasisUrlPruefen, alarmWebhookUrlPruefen):
      obfuskierte IPv4-Literale, leeres Userinfo (`https://@host`), leere `?`/`#`,
      RFC-6666 Discard-Only (`0100::/64`), Teredo (`2001::/32`),
      Benchmarking (`2001:2::/48`) und Dokumentation (`2001:db8::/32`).
   2. CSV-Formelinjektionsschutz (CWE-1236):
      - `google-abgleich.mjs` `csvZelleSicher`: Fullwidth-Präfixe (＝, ＋, －, ＠) + Tab-Quoting
      - `import-planhistorie-ablauf.js` `modelltabelle`: schützt Formeln, bewahrt `FREI = "-"`
      - `src/pruefung.jsx`: `datevCSV` & `tabelleCSV` nutzen `csvText`/`csvFeld`
   3. `deploy/sicherung/widerrufbuch-probe.sh`:
      bezieht `lohnfreigabe-widerruf.json` (`JSON_SET_BUECHER`) in Prüfsummen,
      Stufenvergleich, Live-Rücksprungprüfung und Gegenprobe ein (echte Bash-Ausführung
      der Hilfsfunktion gegen temporäre JSON-Testdateien).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { basisUrlPruefen } from "../server/lib/intelligence/transport/url-pruefung.mjs";
import { pspBasisUrlPruefen } from "../server/lib/zahlungs-http-transport.mjs";
import { alarmWebhookUrlPruefen } from "../server/lib/gesund.mjs";
import { csvZelleSicher as googleCsvZelleSicher } from "../server/lib/intelligence/monitoring/google-abgleich.mjs";
import { modelltabelle } from "../src/lib/import-planhistorie-ablauf.js";
import { parseDatei } from "../server/lib/import/parser.mjs";
import { modelleLesen } from "../server/lib/import/schichtmodelle.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const PROBE_SH = path.join(WURZEL, "deploy", "sicherung", "widerrufbuch-probe.sh");
const PRUEFUNG_JSX = path.join(WURZEL, "src", "pruefung.jsx");

describe("W30-W15 (1): SSRF-Parität über basisUrlPruefen, pspBasisUrlPruefen, alarmWebhookUrlPruefen", () => {
  const gesperrteZiele = [
    ["https://@beispiel.example/v1", "ZUGANGSDATEN_IN_URL"],
    ["https://beispiel.example/v1?", "QUERY_ODER_HASH_VERBOTEN"],
    ["https://beispiel.example/v1#", "QUERY_ODER_HASH_VERBOTEN"],
    ["https://127.1/v1", "ZIEL_NICHT_ERLAUBT"],
    ["https://2130706433/v1", "ZIEL_NICHT_ERLAUBT"],
    ["https://0x7f000001/v1", "ZIEL_NICHT_ERLAUBT"],
    ["https://0177.0.0.1/v1", "ZIEL_NICHT_ERLAUBT"],
    ["https://[0100::1]/v1", "ZIEL_NICHT_ERLAUBT"],
    ["https://[2001::1]/v1", "ZIEL_NICHT_ERLAUBT"],
    ["https://[2001:0000:4136:e378:8000:63bf:3fff:fdd2]/v1", "ZIEL_NICHT_ERLAUBT"],
    ["https://[2001:2::1]/v1", "ZIEL_NICHT_ERLAUBT"],
    ["https://[2001:db8::1]/v1", "ZIEL_NICHT_ERLAUBT"],
  ];

  for (const [name, fn] of [
    ["basisUrlPruefen", basisUrlPruefen],
    ["pspBasisUrlPruefen", pspBasisUrlPruefen],
    ["alarmWebhookUrlPruefen", alarmWebhookUrlPruefen],
  ]) {
    it(`${name} weist alle obfuskierten, leeren Userinfo/Query/Hash- und Sonder-IPv6-Ziele ab`, () => {
      for (const [url, grund] of gesperrteZiele) {
        expect(fn(url), `${name}(${url})`).toEqual({ ok: false, grund });
      }
      expect(fn("https://api.example.org/v1")).toEqual({ ok: true, url: "https://api.example.org/v1" });
      expect(fn("https://[2001:4860:4860::8888]/v1")).toEqual({ ok: true, url: "https://[2001:4860:4860::8888]/v1" });
    });
  }
});

describe("W30-W15 (2): CSV-Formelinjektionsschutz", () => {
  it("google-abgleich.csvZelleSicher neutralisiert Unicode-Fullwidth-Präfixe und quotiert Tabulator", () => {
    for (const v of ["\uFF1D1+1", "\uFF0B1+1", "\uFF0D1+1", "\uFF20SUM(1)"]) {
      expect(googleCsvZelleSicher(v), v).toBe(`'${v}`);
    }
    expect(googleCsvZelleSicher("\tfoo")).toBe("\"'\tfoo\"");
    expect(googleCsvZelleSicher("a\tb")).toBe('"a\tb"');
  });

  it("modelltabelle entschärft Formelinjektionen und bewahrt FREI ('-') für den Schichtmodell-Import", async () => {
    const csv = modelltabelle([
      { nr: 1, modellFaehig: true, kuerzel: ["F", "-", "=cmd|'/C calc'!A0", "-2+2", "@SUM(1)", "\uFF1D1+1", "\tS"] },
    ]);
    const zeilen = csv.trim().split("\n");
    expect(zeilen[0]).toBe("Modell;Tag;Dienst");
    expect(zeilen[1]).toBe('"Muster 1";1;"F"');
    expect(zeilen[2]).toBe('"Muster 1";2;"-"');
    expect(zeilen[3]).toBe(`"Muster 1";3;"'=cmd|'/C calc'!A0"`);
    expect(zeilen[4]).toBe(`"Muster 1";4;"'-2+2"`);
    expect(zeilen[5]).toBe(`"Muster 1";5;"'@SUM(1)"`);
    expect(zeilen[6]).toBe(`"Muster 1";6;"'\uFF1D1+1"`);
    expect(zeilen[7]).toBe(`"Muster 1";7;"'\tS"`);

    const rundlauf = modelltabelle([{ nr: 1, modellFaehig: true, kuerzel: ["F", "F", "F", "F", "F", "-", "-"] }]);
    const datei = await parseDatei({ buffer: new TextEncoder().encode(rundlauf), name: "erkannte-muster.csv" });
    expect(datei.ok).toBe(true);
    const gelesen = modelleLesen({
      zeilen: datei.blaetter[0].zeilen,
      dienstarten: [{ id: "f", kurz: "F", start: "06:00", ende: "14:00" }],
    });
    expect(gelesen.ok).toBe(true);
    expect(gelesen.modelle).toHaveLength(1);
    expect(gelesen.modelle[0].tage ?? gelesen.modelle[0].zyklus).toHaveLength(7);
  });

  it("src/pruefung.jsx nutzt csvText/csvFeld in datevCSV und tabelleCSV", () => {
    const src = readFileSync(PRUEFUNG_JSX, "utf8");
    expect(src).toMatch(/import\s+\{\s*(?:csvFeld,\s*csvText|csvText,\s*csvFeld)\s*\}\s+from\s+"\.\/csvfeld\.js";/);
    const datev = src.slice(src.indexOf("function datevCSV("), src.indexOf("function datevCSV(") + 600);
    expect(datev).toContain("csvText(x.bezeichnung)");
    expect(datev).toContain("csvText(x.nachname)");
    expect(datev).toContain("csvFeld(n2(x.stunden))");
    const tab = src.slice(src.indexOf("function tabelleCSV("), src.indexOf("function tabelleCSV(") + 450);
    expect(tab).toContain("spalten.map(csvText)");
    expect(tab).toContain("csvText(v)");
  });
});

describe("W30-W15 (3): widerrufbuch-probe.sh prüft lohnfreigabe-widerruf.json (JSON_SET_BUECHER)", () => {
  it("deckt JSON_SET_BUECHER in Prüfsummen, Stufe, Live-Vergleich und Gegenprobe ab", () => {
    const sh = readFileSync(PROBE_SH, "utf8");
    expect(sh).toContain("readonly JSON_SET_BUECHER=(lohnfreigabe-widerruf.json)");
    expect(sh).toContain("json_set_ruecksprung_pruefen()");
    expect(sh).toContain('json_set_ruecksprung_pruefen "$NEU_ORDNER" "$ARBEIT/live"');
    expect(sh).toContain('json_set_ruecksprung_pruefen "$NEU_ORDNER" "$ALT_ORDNER"');
    expect(sh).toMatch(/for b in "\$\{BUECHER\[@\]\}" "\$\{ZUSATZ_BUECHER\[@\]\}" "\$\{JSON_SET_BUECHER\[@\]\}"; do/);
  });

  it("erkennt Verlust, Generationswechsel und Defekt von lohnfreigabe-widerruf.json über die echte Bash-Funktion", () => {
    const sh = readFileSync(PROBE_SH, "utf8");
    const start = sh.indexOf("json_set_ruecksprung_pruefen() {");
    expect(start).toBeGreaterThan(-1);
    const ende = sh.indexOf("\n}\n", start);
    expect(ende).toBeGreaterThan(start);
    const fnText = sh.slice(start, ende + 2);

    const dir = mkdtempSync(path.join(tmpdir(), "w30-w15-wb-probe-"));
    try {
      const prevDir = path.join(dir, "prev");
      const currDir = path.join(dir, "curr");
      const run = (prevJson, currJson) => {
        rmSync(prevDir, { recursive: true, force: true });
        rmSync(currDir, { recursive: true, force: true });
        spawnSync("mkdir", ["-p", prevDir, currDir]);
        if (prevJson !== null) writeFileSync(path.join(prevDir, "lohnfreigabe-widerruf.json"), prevJson);
        if (currJson !== null) writeFileSync(path.join(currDir, "lohnfreigabe-widerruf.json"), currJson);
        const script = `
set -euo pipefail
readonly JSON_SET_BUECHER=(lohnfreigabe-widerruf.json)
JSON_SET_FEHLEND=0
log() { printf '%s\n' "$*"; }
abbruch_konfig() { printf 'KONFIG: %s\n' "$*" >&2; exit 78; }
${fnText}
json_set_ruecksprung_pruefen "$1" "$2"
printf 'FEHLEND=%d\n' "$JSON_SET_FEHLEND"
`;
        return spawnSync("bash", ["-c", script, "_", prevDir, currDir], { encoding: "utf8" });
      };

      const genA = "g-0123456789abcdef";
      const genB = "g-fedcba9876543210";
      const basis = JSON.stringify({ fassung: 2, generation: genA, eintraege: ["a", "b"] });
      const erweitert = JSON.stringify({ fassung: 2, generation: genA, eintraege: ["b", "a", "c"] });
      const verkuerzt = JSON.stringify({ fassung: 2, generation: genA, eintraege: ["a"] });
      const andereGen = JSON.stringify({ fassung: 2, generation: genB, eintraege: ["a", "b"] });

      expect(run(null, null).stdout).toContain("FEHLEND=0");
      expect(run(basis, erweitert).stdout).toContain("FEHLEND=0");
      expect(run(basis, verkuerzt).stdout).toContain("FEHLEND=1");
      expect(run(basis, andereGen).stdout).toContain("FEHLEND=1");
      expect(run(basis, null).stdout).toContain("FEHLEND=1");
      expect(run(basis, "{kaputt").status).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
