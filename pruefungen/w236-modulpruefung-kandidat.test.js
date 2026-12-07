/* ==========================================================================
   W236 — Modulprüfung gegen den Kandidaten (werkzeug/modulpruefung-kandidat.mjs, E-DEPLOY-1 §5 Schritt 1)

   Auswertung fail-closed, kein fremdes Ziel, und ein echter Lauf (Bau, Server, zwölf Module) in der Netzsperre.
   Der echte Lauf braucht unprivilegierte Netzräume (unshare); wo es sie nicht gibt, wird nur er hier ausgelassen —
   das Werkzeug selbst ist dort rot. „quellstand“ hängt am Arbeitsbaum und wird getrennt betrachtet.
   zeit-ok: echte Prozesse; Fristen gelten für die Kindprozesse.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { bewerten, gruen, MODULE, SPALTEN, OHNE_DATEN, VORBEREITUNG, PFLICHT } from "../werkzeug/modulpruefung-kandidat.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const SKRIPT = path.join(WURZEL, "werkzeug", "modulpruefung-kandidat.mjs");

const zeile = (id, aendern = {}) => `${id.padEnd(19)}  ${SPALTEN.map((s) =>
  (aendern[s] || (s === "Daten" && OHNE_DATEN.includes(id) ? "übersprungen" : "bestanden")).padEnd(14)).join("  ")}`;
const gut = () => [
  `${"Modul".padEnd(19)}  ${SPALTEN.map((s) => s.padEnd(14)).join("  ")}`, ...MODULE.map((id) => zeile(id)),
  `Vorbereitung: ${VORBEREITUNG} bestanden · 0 fehlgeschlagen`, "  Betreiberzugang der Prüfung gesperrt (samt den Zugängen seines Raums).",
  `ERGEBNIS ${JSON.stringify({ bestanden: 106, fehlgeschlagen: 0, uebersprungen: 2, vorbereitungFehlgeschlagen: 0 })}`, ""].join("\n");

describe("W236 Auswertung ist fail-closed", () => {
  it("die fest hinterlegten Module sind die des Stands", () => {
    expect([...MODULE].sort()).toEqual(BRANCHENMODULE.map((x) => x.id).sort());
    expect(readFileSync(path.join(WURZEL, "werkzeug", "modulpruefung.mjs"), "utf8"))
      .toContain(`export const PRUEFUNGEN = Object.freeze(${JSON.stringify(SPALTEN).replaceAll(",", ", ")});`);
  });
  it("vollständige Tabelle ist grün", () => expect(bewerten(gut(), 0)).toMatchObject({ ok: true, maengel: [] }));
  it.each([
    ["Exitcode", gut(), 1],
    ["leere Ausgabe", "", 0],
    ["fehlende Modulzeile", gut().replace(`${zeile("rotation")}\n`, ""), 0],
    ["zusätzlich übersprungen", gut().replace(zeile("posten"), zeile("posten", { Daten: "übersprungen" })), 0],
    ["fehlgeschlagene Zelle", gut().replace(zeile("anlagen"), zeile("anlagen", { Sicht: "FEHLGESCHLAGEN" })), 0],
    ["fehlende Summenzeile", gut().replace(/ERGEBNIS .*/, ""), 0],
    ["weniger Vorbereitung", gut().replace(`${VORBEREITUNG} bestanden`, `${VORBEREITUNG - 1} bestanden`), 0],
    ["Zugang nicht gesperrt", gut().replace("Betreiberzugang der Prüfung gesperrt", "Zugang offen"), 0],
  ])("%s ist rot", (_n, aus, code) => expect(bewerten(aus, code).ok).toBe(false));
  it("jede fehlende oder nicht bestandene Pflichtprüfung ist rot", () => {
    const alle = Object.fromEntries(PFLICHT.map((n) => [n, { ok: true }]));
    expect(gruen(alle)).toBe(true);
    for (const n of PFLICHT) {
      const ohne = { ...alle }; delete ohne[n];
      expect(gruen(ohne), n).toBe(false);
      expect(gruen({ ...alle, [n]: { ok: null } }), n).toBe(false);
    }
  });
});

describe("W236 Aufruf", () => {
  it.each([[["--basis", "https://app.example.invalid"]], [["https://app.example.invalid"]], [["--ohne-netzsperre"]], [["--commit"]]])(
    "kein Ziel und kein Abschalter: %j → Exit 2, ohne Lauf", (args) => {
      const r = spawnSync(process.execPath, [SKRIPT, ...args], { encoding: "utf8", timeout: 30000 });
      expect(r.status).toBe(2);
      expect(r.stdout).toBe("");
      expect(r.stderr).not.toContain("example.invalid");
    });
});

const netzraum = spawnSync("unshare", ["--user", "--map-root-user", "--net", "--pid", "--fork", "true"], { timeout: 10000 }).status === 0;

describe.skipIf(!netzraum)("W236 echter Lauf gegen diesen Quellstand", () => {
  it("alle Prüfungen bestanden, Wegwerfverzeichnis weg, altes Ergebnis ersetzt; falscher Commit ist rot", () => {
    const ablage = mkdtempSync(path.join(tmpdir(), "centric-w236-"));
    try {
      const datei = path.join(ablage, "ergebnis.json");
      writeFileSync(datei, '{"gruen":true}');
      const r = spawnSync(process.execPath, [SKRIPT, "--ergebnis", datei, "--commit", "0000000000"], { cwd: WURZEL, encoding: "utf8",
        timeout: 900000, maxBuffer: 1 << 26, env: { PATH: process.env.PATH, TMPDIR: ablage, CENTRIC_ADMIN: "fremd-darf-nicht-wirken" } });
      const e = JSON.parse(readFileSync(datei, "utf8"));
      expect(r.status, r.stdout.slice(-4000)).toBe(1);
      expect(e.gruen).toBe(false);
      const { quellstand, ...rest } = e.pruefungen;
      expect(quellstand.ok).toBe(false);
      expect(Object.keys(rest).sort()).toEqual(PFLICHT.filter((n) => n !== "quellstand").sort());
      for (const [n, p] of Object.entries(rest)) expect(p, `${n}\n${r.stdout.slice(-4000)}`).toEqual({ ok: true });
      expect(e.modulpruefung.summe).toEqual({ bestanden: 106, fehlgeschlagen: 0, uebersprungen: 2, vorbereitungFehlgeschlagen: 0 });
      expect(readdirSync(ablage)).toEqual(["ergebnis.json"]);
    } finally { rmSync(ablage, { recursive: true, force: true }); }
  }, 960000);
});
