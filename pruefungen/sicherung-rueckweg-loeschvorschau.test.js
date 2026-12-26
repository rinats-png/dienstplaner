/* ==========================================================================
   S-6 / Nr. 11: deploy/sicherung/rueckweg-loeschvorschau.sh — gebündelte Löschvorschau der Rückwegkopien `.vor-*`

   Betreiberentscheidung 04.12. Nr. 11: „Noch nichts löschen. Begrenzung auf die drei jüngsten vorbereiten, zusätzlich
   mit nachvollziehbarer Altersregel … Danach eine gebündelte Löschvorschau vorlegen (Anzahl, Alter, Umfang,
   verbleibende Wiederherstellung). Die erste Bereinigung erst nach ausdrücklicher Freigabe.“

   Zugesagt wird hier, an einem synthetischen Verzeichnis:
     V1  Erkannt werden Klartextsätze `.vor-<ST>/` (cp -a data zustand .env …), Klartext-Einzelkopien `<teil>.vor-<ST>`
         und verschlüsselte Teile `<teil>.vor-<ST>.tar.gpg` (rueckweg-sichern.sh, deploy.sh `.env.vor-deploy-<ST>`);
         je Stempel ein Rückwegsatz, vollständig nur mit data, zustand und .env. Anderes `.vor-*` bleibt, wird gemeldet.
     V2  Regel: Die drei jüngsten VOLLSTÄNDIGEN Sätze bleiben immer. Jeder andere Satz fällt erst, wenn er älter als
         --hoechstalter-tage (Vorgabe 14) ist; jüngere bleiben. Alter aus dem Stempel, nicht aus der Änderungszeit.
     V3  Ausgabe: Anzahl, Alter, Umfang (Bytes) je Satz, Summe des Fälligen, verbleibende Wiederherstellung
         (vollständige Sätze, ältester verbleibender) — letzte Zeile JSON.
     V4  Nur lesen: Verzeichnisbaum, Inhalte und Zeiten unverändert; kein Lösch- oder Verschiebebefehl im Skript;
         --ausfuehren gibt es nicht (Exit 2).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, lstatSync, rmSync, utimesSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";

const SKRIPT = path.resolve("deploy/sicherung/rueckweg-loeschvorschau.sh");
const JETZT = "2026-12-04T12:00:00Z";
let tmp, app;

const lauf = (...a) => {
  const r = spawnSync("bash", [SKRIPT, ...a], { encoding: "utf8" });
  return { code: r.status, aus: r.stdout, fehler: r.stderr, json: (() => { try { return JSON.parse(r.stdout.trim().split("\n").pop() || ""); } catch { return null; } })() };
};
/** Abdruck: Pfad, Art, Größe, Modus, Änderungszeit und Inhalt jeder Datei. */
const abdruck = (d, pre = "") => {
  const out = [];
  for (const n of readdirSync(d).sort()) {
    const q = path.join(d, n);
    const s = lstatSync(q);
    out.push(`${pre}${n} ${s.isDirectory() ? "d" : "f"} ${s.size} ${s.mode} ${s.mtimeMs}`);
    if (s.isDirectory()) out.push(...abdruck(q, `${pre}${n}/`));
    else out.push(readFileSync(q).toString("base64"));
  }
  return out;
};
const klartextsatz = (st, { ohne = [], groesse = 1000 } = {}) => {
  const d = path.join(app, `.vor-${st}`);
  mkdirSync(d, { mode: 0o700 });
  if (!ohne.includes("data")) { mkdirSync(path.join(d, "data", "centric"), { recursive: true }); writeFileSync(path.join(d, "data", "centric", "k.json"), "x".repeat(groesse)); }
  if (!ohne.includes("zustand")) { mkdirSync(path.join(d, "zustand")); writeFileSync(path.join(d, "zustand", "schluessel-epoche.json"), "{}"); }
  if (!ohne.includes(".env")) writeFileSync(path.join(d, ".env"), "CENTRIC_BASIS=x\n", { mode: 0o600 });
  writeFileSync(path.join(d, "compose.override.yml"), "services: {}\n");
  /* Änderungszeit absichtlich „jetzt“: das Alter muss aus dem Stempel kommen. */
};
const gpgsatz = (st, teile = ["data", "zustand", ".env", "compose.override.yml"]) => {
  for (const t of teile) writeFileSync(path.join(app, `${t}.vor-${st}.tar.gpg`), "g".repeat(500), { mode: 0o600 });
};

beforeAll(() => {
  tmp = mkdtempSync(path.join(tmpdir(), "centric-loeschvorschau-"));
  app = path.join(tmp, "app");
  mkdirSync(app);
  /* der laufende Dienst — gehört nie dazu */
  mkdirSync(path.join(app, "data")); writeFileSync(path.join(app, "data", "x"), "1");
  mkdirSync(path.join(app, "zustand")); writeFileSync(path.join(app, ".env"), "A=1\n");
  writeFileSync(path.join(app, "compose.yml"), "services: {}\n");

  gpgsatz("20261203T090000Z");                         // vollständig, verschlüsselt, 1 Tag
  klartextsatz("20261201T100000Z");                    // vollständig, Klartext, 3 Tage
  gpgsatz("deploy-20261201T095500Z", [".env"]);        // deploy.sh: nur .env, 3 Tage → bleibt (jung)
  klartextsatz("20261120T100000Z", { groesse: 2000 }); // vollständig, 14 Tage + 2 h → geschützt (3. jüngster)
  klartextsatz("20261020T100000Z", { groesse: 3000 }); // vollständig, 45 Tage → fällig
  klartextsatz("20261002T100000Z", { ohne: ["zustand"] }); // unvollständig, 63 Tage → fällig
  writeFileSync(path.join(app, ".env.vor-20260915T080000Z"), "B=2\n");        // Einzelkopie, 80 Tage → fällig
  mkdirSync(path.join(app, ".vor-kaputt"));                                  // nicht erkannt → bleibt
  /* Änderungszeit = feste Referenzzeit JETZT (jünger als der Stempel): das Alter muss aus dem Stempel kommen. */
  utimesSync(path.join(app, ".env.vor-20260915T080000Z"), new Date(JETZT), new Date(JETZT));
});
afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });

describe("rueckweg-loeschvorschau.sh", { timeout: 60000 }, () => {
  it("V1–V3: drei jüngste vollständige Sätze bleiben, Altersregel 14 Tage, Umfang und verbleibende Wiederherstellung", () => {
    const r = lauf("--verzeichnis", app, "--jetzt", JETZT);
    expect(r.code, r.aus + r.fehler).toBe(0);
    const j = r.json;
    expect(j, r.aus).not.toBeNull();
    expect(j).toMatchObject({
      art: "rueckweg-loeschvorschau", geloescht: 0, behalten: 3, hoechstalter_tage: 14,
      saetze: 7, vollstaendig: 4, faellig: 3, bleiben: 4, bleiben_vollstaendig: 3,
      juengster_verbleibender: "20261203T090000Z", aeltester_verbleibender: "20261120T100000Z", nicht_erkannt: 1,
    });
    expect(j.faellig_stempel).toEqual(["20261020T100000Z", "20261002T100000Z", "20260915T080000Z"]);
    expect(j.faellig_bytes).toBeGreaterThan(3000);
    expect(j.bytes_gesamt).toBeGreaterThan(j.faellig_bytes);
    /* je Satz eine Zeile: Entscheidung, Stempel, Art, Alter, Umfang */
    expect(r.aus).toMatch(/^BLEIBT\s+20261203T090000Z\s+verschluesselt\s+vollstaendig\s+1 Tage\s+\d+ B\s+\(eine der 3 jüngsten\)/m);
    expect(r.aus).toMatch(/^BLEIBT\s+20261201T095500Z\s+verschluesselt\s+teilweise\s+3 Tage\s+\d+ B\s+\(jünger als 14 Tage\)/m);
    expect(r.aus).toMatch(/^BLEIBT\s+20261120T100000Z\s+klartext\s+vollstaendig\s+14 Tage/m);
    expect(r.aus).toMatch(/^FÄLLIG\s+20261020T100000Z\s+klartext\s+vollstaendig\s+45 Tage\s+\d+ B/m);
    expect(r.aus).toMatch(/^FÄLLIG\s+20261002T100000Z\s+klartext\s+teilweise\s+63 Tage/m);
    expect(r.aus).toMatch(/^FÄLLIG\s+20260915T080000Z\s+klartext\s+teilweise\s+80 Tage/m);
    expect(r.aus).toMatch(/^NICHT ERKANNT\s+\.vor-kaputt/m);
    expect(r.aus).toMatch(/Verbleibende Wiederherstellung: 3 vollständige Rückwegsätze, 20261120T100000Z bis 20261203T090000Z/);
    expect(r.aus).toMatch(/Nichts gelöscht/);
    /* der laufende Dienst taucht nicht auf */
    expect(r.aus).not.toMatch(/\s(data|zustand|compose\.yml|\.env)$/m);
  });

  it("V2: andere Werte — behalten 1, 60 Tage; Altersregel bindet auch Sätze außerhalb der jüngsten", () => {
    const j = lauf("--verzeichnis", app, "--jetzt", JETZT, "--behalten", "1", "--hoechstalter-tage", "60").json;
    expect(j).toMatchObject({ faellig: 2, bleiben_vollstaendig: 4, aeltester_verbleibender: "20261020T100000Z" });
    expect(j.faellig_stempel).toEqual(["20261002T100000Z", "20260915T080000Z"]);
  });

  it("V3: leeres Verzeichnis: 0 Sätze, nichts fällig, keine verbleibende Wiederherstellung", () => {
    const leer = path.join(tmp, "leer");
    mkdirSync(leer);
    const j = lauf("--verzeichnis", leer, "--jetzt", JETZT).json;
    expect(j).toMatchObject({ saetze: 0, faellig: 0, bleiben_vollstaendig: 0, aeltester_verbleibender: "" });
  });

  it("V4: nur lesen — Baum, Inhalte, Modi und Zeiten unverändert; kein Lösch- oder Verschiebebefehl; --ausfuehren → 2", () => {
    const vorher = abdruck(app);
    expect(lauf("--verzeichnis", app, "--jetzt", JETZT).code).toBe(0);
    expect(abdruck(app)).toEqual(vorher);
    const text = readFileSync(SKRIPT, "utf8").split("\n").filter((z) => !/^\s*#/.test(z)).join("\n");
    for (const verboten of [/\brm\b/, /\bmv\b/, /\bunlink\b/, /\bshred\b/, /\btruncate\b/, /-delete\b/, /\brmdir\b/, /\bchmod\b/, /\btouch\b/])
      expect(text, String(verboten)).not.toMatch(verboten);
    expect(text).not.toMatch(/[^2&]>\s*"\$/);            // keine Umleitung in eine Datei des Verzeichnisses
    const a = lauf("--verzeichnis", app, "--ausfuehren");
    expect(a.code).toBe(2);
    expect(abdruck(app)).toEqual(vorher);
  });

  it("Aufruf: fehlendes Verzeichnis, ungültige Zahlen oder Zeit → 2", () => {
    expect(lauf().code).toBe(2);
    expect(lauf("--verzeichnis", path.join(tmp, "fehlt")).code).toBe(2);
    expect(lauf("--verzeichnis", app, "--behalten", "0").code).toBe(2);
    expect(lauf("--verzeichnis", app, "--hoechstalter-tage", "x").code).toBe(2);
    expect(lauf("--verzeichnis", app, "--jetzt", "gestern").code).toBe(2);
  });
});
