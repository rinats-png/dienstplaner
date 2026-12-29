/* ==========================================================================
   WIEDERHERSTELLUNGSPROBE — Konten und Zugänge zählen (W40)

   Befund (Koordinator, VPS): Die Probe meldet „Konten: 0“. `bestaende-zaehlen.mjs` zählte nur `account:*`
   (E-Mail-Konten, server/lib/accounts.mjs). Die Zugänge über Zugangscode liegen aber unter `konto:*` und im alten
   Sammelblob `konten` (server/lib/konten.mjs) — die zählte die Probe nie. Eine Ablage nur mit Codezugängen (der
   Stand auf dem VPS) ergab also immer 0, und 0 galt nie als Fehler.

   Zugesagt wird hier:
     1. Die Hilfe zählt mit dem echten Server-Code: Konten (`account:*`, jeder Datensatz gelesen) und Zugänge
        (alleKontenStreng aus konten.mjs: Einzelschlüssel und Sammelblob). Das Präfix der Zugänge kommt aus
        konten.mjs, das der Konten ist gegen accounts.mjs gepinnt — eine Umbenennung bricht diesen Test.
     2. Der Manifest-Abgleich weiß, wie viele Konto- und Zugangsdateien die Sicherung enthält.
     3. Die Probe scheitert, wenn das Manifest Konten oder Zugänge enthält, die Zählung sie aber nicht findet.
        Eine Ablage ohne Konten (frische Installation) scheitert nicht.

   Aufruf: npx vitest run pruefungen/wiederherstellung-probe-konten.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HILFEN = path.join(WURZEL, "deploy", "sicherung", "hilfen");
const lies = (...p) => readFileSync(path.join(WURZEL, ...p), "utf8");
const SKRIPT = lies("deploy", "sicherung", "wiederherstellung-probe.sh");
const ZAEHLEN = lies("deploy", "sicherung", "hilfen", "bestaende-zaehlen.mjs");
const PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
const LIMIT = 60000;

let T;
const umgebung = (daten) => ({ ...process.env, CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER,
  CENTRIC_ZUSTAND: `${daten}-zustand`, NODE_OPTIONS: "" });

/**
 * bestaende-zaehlen.mjs so ausführen, wie `docker exec` es im Bild tut — nur dass /app hier das Repository ist.
 * Die Hilfe wird dafür unverändert kopiert; ersetzt wird allein die Bildwurzel `/app/`.
 */
async function zaehlen(daten) {
  const kopie = path.join(T, `zaehlen-${Math.random().toString(36).slice(2)}.mjs`);
  expect(ZAEHLEN, "die Hilfe lädt den Server-Code aus dem Bild").toContain('"/app/server/lib/');
  await writeFile(kopie, ZAEHLEN.replaceAll('"/app/server/lib/', `"${path.join(WURZEL, "server", "lib")}/`));
  const r = spawnSync(process.execPath, [kopie], { env: umgebung(daten), encoding: "utf8", timeout: LIMIT });
  const zeile = r.stdout.trim().split("\n").pop() || "";
  let json = null;
  try { json = JSON.parse(zeile); } catch { /* bleibt null */ }
  return { code: r.status, json, log: `${r.stdout}\n${r.stderr}` };
}

/** Synthetische Ablage über den echten Server-Code: E-Mail-Konten, Codezugänge (einzeln und im Sammelblob). */
async function ablageAnlegen(daten, { accounts = 0, zugaenge = 0, sammel = 0 }) {
  await mkdir(daten, { recursive: true });
  const vorher = { ...process.env };
  Object.assign(process.env, umgebung(daten));
  try {
    const { getStore } = await import("../server/lib/ablage.mjs");
    const A = await import("../server/lib/accounts.mjs");
    const K = await import("../server/lib/konten.mjs");
    const store = getStore({ name: "centric", consistency: "strong" });
    for (let i = 1; i <= accounts; i++) {
      const e = await A.accountAnlegen(store, { email: `probe-konto-${i}@example.org` });
      expect(e.ok, JSON.stringify(e)).toBe(true);
    }
    for (let i = 1; i <= zugaenge; i++)
      await K.kontoSchreiben(store, `zugang-einzeln-${i}`, { raum: "probe-nord", rolle: "leitung", name: `Zugang ${i}` });
    if (sammel) {
      const s = {};
      for (let i = 1; i <= sammel; i++) s[`zugang-sammel-${i}`] = { raum: "probe-nord", rolle: "mitarbeitend" };
      await store.setJSON("konten", s);
    }
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in vorher)) delete process.env[k];
    Object.assign(process.env, vorher);
  }
}

beforeAll(async () => { T = await mkdtemp(path.join(tmpdir(), "centric-probekonten-")); });
afterAll(async () => { if (T) await rm(T, { recursive: true, force: true }); });

describe("Vertrag: Präfixe kommen aus dem Server-Code", () => {
  it("Zugänge über alleKontenStreng aus konten.mjs (kein eigenes Präfix in der Hilfe)", () => {
    expect(lies("server", "lib", "konten.mjs")).toMatch(/^const PRAEFIX = "konto:";$/m);
    expect(ZAEHLEN).toMatch(/import\("\/app\/server\/lib\/konten\.mjs"\)/);
    expect(ZAEHLEN).toMatch(/alleKontenStreng\(store\)/);
    const code = ZAEHLEN.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(code, "kein eigenes konto:-Präfix").not.toMatch(/["'`]konto:/);
  });

  it("das Konten-Präfix der Hilfe ist das aus accounts.mjs", () => {
    const m = lies("server", "lib", "accounts.mjs").match(/^const ACCOUNT = "([^"]+)";$/m);
    expect(m, "const ACCOUNT in accounts.mjs").not.toBeNull();
    expect(ZAEHLEN).toContain(`prefix: "${/** @type {RegExpMatchArray} */ (m)[1]}"`);
  });
});

describe("Verhalten: bestaende-zaehlen.mjs mit dem echten Server-Code", () => {
  it("nur Codezugänge (Stand VPS): Zugänge werden gezählt, nicht 0", async () => {
    const daten = path.join(T, "nur-zugaenge");
    await ablageAnlegen(daten, { zugaenge: 2, sammel: 1 });
    const r = await zaehlen(daten);
    expect(r.code, r.log).toBe(0);
    expect(r.json, r.log).toMatchObject({ fehler: 0, konten: 0, zugaenge: 3 });
  }, LIMIT);

  it("Konten und Zugänge gemischt: beide getrennt gezählt", async () => {
    const daten = path.join(T, "gemischt");
    await ablageAnlegen(daten, { accounts: 3, zugaenge: 2 });
    const r = await zaehlen(daten);
    expect(r.code, r.log).toBe(0);
    expect(r.json, r.log).toMatchObject({ fehler: 0, konten: 3, zugaenge: 2 });
  }, LIMIT);

  it("frische Installation: 0 und 0, kein Fehler", async () => {
    const daten = path.join(T, "frisch");
    await mkdir(path.join(daten, "centric"), { recursive: true });
    const r = await zaehlen(daten);
    expect(r.code, r.log).toBe(0);
    expect(r.json, r.log).toMatchObject({ bestaende: 0, fehler: 0, konten: 0, zugaenge: 0 });
  }, LIMIT);

  it("ein unlesbarer Zugang ist ein Lesefehler (Exit 1), keine stille 0", async () => {
    const daten = path.join(T, "kaputt");
    await ablageAnlegen(daten, { zugaenge: 1 });
    await writeFile(path.join(daten, "centric", `${encodeURIComponent("konto:zugang-einzeln-1")}.json`), "{kaputt");
    const r = await zaehlen(daten);
    expect(r.code, r.log).toBe(1);
    expect(r.json?.fehler, r.log).toBeGreaterThan(0);
  }, LIMIT);
});

describe("Manifest-Abgleich kennt Konto- und Zugangsdateien", () => {
  it("abgleich.mjs zählt account:*, konto:* und den Sammelblob aus dem Manifest", async () => {
    const quelle = path.join(T, "abgleich-quelle");
    await ablageAnlegen(quelle, { accounts: 2, zugaenge: 3, sammel: 1 });
    const W = await import("../werkzeug/ablage-sicherung.mjs");
    const { pfad } = await W.sichern({ quelle, ziel: path.join(T, "abgleich-sicherungen") });
    const ziel = path.join(T, "abgleich-ziel");
    await mkdir(ziel);
    const vorher = process.env.CENTRIC_PFEFFER;
    process.env.CENTRIC_PFEFFER = PFEFFER;
    try { await W.wiederherstellen({ sicherung: pfad, ziel, serverPruefen: false }); }
    finally { if (vorher === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = vorher; }
    const r = spawnSync(process.execPath, [path.join(HILFEN, "abgleich.mjs"), pfad, ziel], { encoding: "utf8" });
    expect(r.status, r.stderr).toBe(0);
    const erg = JSON.parse(r.stdout.trim().split("\n").pop() || "{}");
    expect(erg).toMatchObject({ konten_dateien: 2, zugaenge_dateien: 3, zugaenge_sammel: 1, abweichend: 0, fehlend: 0 });
    /* Gegenstück: die Zählung über dieselbe wiederhergestellte Ablage. */
    const z = await zaehlen(ziel);
    expect(z.json, z.log).toMatchObject({ konten: 2, zugaenge: 4 });
    expect(JSON.parse(await readFile(path.join(pfad, "MANIFEST.json"), "utf8")).dateien.length).toBe(erg.manifest);
  }, LIMIT);
});

/* ---------------------------------------------------------------------------------------------------------------- */

/** Die Entscheidungsfunktion aus dem Skript, in einer eigenen Bash ausgeführt. */
function kontenStimmen(...zahlen) {
  const m = SKRIPT.match(/^konten_stimmen\(\) \{[\s\S]*?^\}$/m);
  expect(m, "konten_stimmen() im Skript").not.toBeNull();
  const r = spawnSync("bash", ["-c", `${/** @type {RegExpMatchArray} */ (m)[0]}\nkonten_stimmen "$@"`, "x", ...zahlen.map(String)],
    { encoding: "utf8" });
  return r.status;
}

describe("Probe: Konten = 0 bei Konten im Manifest ist ein Fehler", () => {
  /* Reihenfolge: Konten, Kontodateien im Manifest, Zugänge, Zugangsdateien im Manifest. */
  it("frische Installation (nichts im Manifest, nichts gezählt): bestanden", () => {
    expect(kontenStimmen(0, 0, 0, 0)).toBe(0);
  });
  it("Stand VPS vorher: Zugänge im Manifest, Zählung 0 → Fehler", () => {
    expect(kontenStimmen(0, 0, 0, 2)).not.toBe(0);
  });
  it("Konten im Manifest, Zählung 0 → Fehler; Zählung kleiner → Fehler", () => {
    expect(kontenStimmen(0, 4, 0, 0)).not.toBe(0);
    expect(kontenStimmen(3, 4, 0, 0)).not.toBe(0);
  });
  it("alles gefunden (Zugänge dürfen über den Einzeldateien liegen: Sammelblob): bestanden", () => {
    expect(kontenStimmen(4, 4, 0, 0)).toBe(0);
    expect(kontenStimmen(2, 2, 3, 2)).toBe(0);
  });
  it("Zugänge unter den Einzeldateien → Fehler", () => {
    expect(kontenStimmen(2, 2, 1, 2)).not.toBe(0);
  });

  it("das Skript liest die Felder, prüft nach dem Zählen und schreibt Zugänge in den Status", () => {
    for (const f of ["konten_dateien", "zugaenge_dateien"]) expect(SKRIPT).toContain(`json_zahl ${f}`);
    expect(SKRIPT).toContain('ZUGAENGE="$(printf \'%s\' "$ZAEHLUNG" | json_zahl zugaenge)"');
    expect(SKRIPT).toMatch(/konten_stimmen "\$KONTEN" "\$KONTEN_DATEIEN" "\$ZUGAENGE" "\$ZUGAENGE_DATEIEN" \|\|/);
    expect(SKRIPT).toMatch(/"zugaenge":%d/);
  });

  it("Snapshot-Auswahl prüft JSON streng nach Zeitstempel und setzt ERGEBNIS=ok erst nach status_schreiben", () => {
    const m = SKRIPT.match(/if \[\[ "\$SNAPSHOT" == "latest" \]\]; then[\s\S]*?\nfi/);
    expect(m, "Snapshot-Auswahlblock vorhanden").toBeTruthy();
    const run = (jsonAusgabe) => spawnSync("bash", ["-c", `
      set -euo pipefail
      SNAPSHOT=latest
      RESTIC_HOST=centric
      log() { echo "$*" >&2; }
      restic_lauf() { printf '%s' "$STUB_JSON"; }
      ${m[0]}
      printf '%s' "$SNAPSHOT_ID"
    `], { env: { ...process.env, STUB_JSON: jsonAusgabe }, encoding: "utf8" });

    const a = "a".repeat(64);
    const b = "b".repeat(64);
    // Unsortierte Ausgabe + Nanosekunden: wählt den jüngeren Zeitstempel, nicht tail -n1.
    expect(run(`[{"id":"${b}","time":"2026-12-27T10:00:00.123456789Z"},{"id":"${a}","time":"2026-12-26T10:00:00Z"}]`).stdout).toBe(b);
    expect(run(`[{"id":"${a}","time":"2026-12-26T10:00:00+02:00"},{"id":"${b}","time":"2026-12-26T09:00:00Z"}]`).stdout).toBe(b);
    // Gruppierte Ausgabe von restic >= 0.17 mit --group-by host --latest 1.
    expect(run(`[{"group_key":{"hostname":"centric","paths":null,"tags":null},"snapshots":[{"id":"${b}","time":"2026-12-29T21:51:16.123456789Z"}]}]`).stdout).toBe(b);
    expect(run(`[{"group_key":{"hostname":"a"},"snapshots":[{"id":"${a}","time":"2026-12-26T10:00:00Z"}]},{"group_key":{"hostname":"b"},"snapshots":[{"id":"${b}","time":"2026-12-27T10:00:00Z"}]}]`).stdout).toBe(b);
    const leerGruppe = run(`[{"group_key":{"hostname":"centric"},"snapshots":null}]`);
    expect(leerGruppe.status).toBe(1);
    expect(leerGruppe.stderr).toContain("Kein Snapshot");
    for (const bad of [
      "", "null", "[]", "{", `{"id":"${a}","time":"2026-12-26T10:00:00Z"}`,
      "[123]", '[{"id":"kurz","time":"2026-12-26T10:00:00Z"}]',
      `[{"id":"${a}"}]`, `[{"id":"${a}","time":"kein-datum"}]`,
      `[{"id":"${a}","time":"2026-12-26T10:00:00Z"},{"id":"${b}","time":"2026-12-26T10:00:00Z"}]`,
      `[{"group_key":"kaputt","snapshots":[{"id":"${a}","time":"2026-12-26T10:00:00Z"}]}]`,
      `[{"group_key":{"hostname":"centric"},"snapshots":"kaputt"}]`,
      `[{"snapshots":[{"id":"${a}","time":"2026-12-26T10:00:00Z"}]}]`,
      `[{"group_key":{"hostname":"centric"},"snapshots":[{"id":"${a}","time":"2026-12-26T10:00:00Z"}]},{"id":"${b}","time":"2026-12-27T10:00:00Z"}]`,
      `[{"group_key":{"hostname":"centric"},"snapshots":[{"id":"${a}","time":"2026-12-26T10:00:00Z"},{"id":"${b}","time":"2026-12-26T10:00:00Z"}]}]`,
    ]) {
      expect(run(bad).status, `bad=${bad}`).toBe(1);
    }
    expect(SKRIPT).toMatch(/status_schreiben "ok"\nERGEBNIS="ok"/);
  });
});
