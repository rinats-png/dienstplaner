/* W179 (F23, S0): Schalter CENTRIC_LOESCHWEG_KONTROLLIERT — Vorgabe aus, nur genau „true“, an allen Stellen registriert.
   CENTRIC_DATENSCHUTZLAUF bleibt davon unberührt (Vorgabe vorschau). */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loeschwegKontrolliertAn } from "../server/lib/schalter.mjs";
import { datenschutzModus } from "../server/lib/aufbewahrung.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (...t) => readFileSync(path.join(WURZEL, ...t), "utf8");
const N = "CENTRIC_LOESCHWEG_KONTROLLIERT";

afterEach(() => { delete process.env[N]; });

describe("W179 S0: Schalter des kontrollierten Löschwegs", () => {
  it("aus ohne Angabe und bei jedem Wert außer genau „true“", () => {
    delete process.env[N];
    expect(loeschwegKontrolliertAn()).toBe(false);
    for (const w of ["", "1", "TRUE", "True", " true", "true ", "ja", "an", "on", "false", "vorschau"]) {
      process.env[N] = w;
      expect(loeschwegKontrolliertAn(), JSON.stringify(w)).toBe(false);
    }
    process.env[N] = "true";
    expect(loeschwegKontrolliertAn()).toBe(true);
  });

  it("schaltet den Datenschutzlauf nicht um", () => {
    process.env[N] = "true";
    expect(datenschutzModus(undefined)).toBe("vorschau");
  });

  it("registriert: Register (schalter-aus), Betriebshandbuch (aus), .env.example (auskommentiert), Härtungs-Soll, Inventur-Konsole", () => {
    const reg = JSON.parse(lies("docs", "acc45", "RELEASE-SCHALTER.json")).variablen;
    expect(reg[N] && reg[N].klasse).toBe("schalter-aus");
    const zeile = lies("docs", "BETRIEBSHANDBUCH.md").split("\n").find((z) => z.startsWith(`| \`${N}\` |`));
    expect(zeile).toBeTruthy();
    expect(zeile).toMatch(/\| aus \| ja \(auskommentiert\) \|$/);
    const env = lies(".env.example").split("\n");
    expect(env).toContain(`# ${N}=true`);
    expect(env.some((z) => z.startsWith(`${N}=`))).toBe(false);
    expect(lies("deploy", "haertung-soll.json")).toContain(`"${N}"`);
    expect(lies("deploy", "inventur-konsole.sh").split("\n")).toContain(N);
  });
});
