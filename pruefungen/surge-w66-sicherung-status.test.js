/* ==========================================================================
   SURGE-W66 (W57 P2-3) — Atomare Statusprojektion für CENTRIC_SICHERUNG_STATUS
   ohne Verstoß gegen deploy/haertung-soll.json (exakt 2 Bind-Mounts: data & zustand)

   Geprüft:
     1. Minimales Projektionsschema (`zeit`, `ok`, `dateien`, `snapshotKurz`),
        strenge UTC-ISO-8601-Kalendervalidierung, Größenlimits, Abweisung von
        Geheimnissen/PII und Nicht-Überschreiben bei Fehlläufen (`ok: false`).
     2. Atomarer Schreiber (`tmp + fsync + rename`, Dateimodus `0600`, Ordner
        `0700`), strikte Verweigerung von Pfadtraversale und Symlinks auf jeder
        Pfadkomponente (Zustandsverzeichnis, Elternpfad, Unterordner, Zieldatei,
        Eingabedatei) sowie geheimnisfreies CLI-Protokoll.
     3. Vertrag mit `server/lib/gesund.mjs` (lesend): frische Projektion → `ok`,
        veraltete Projektion (> 26 h) → `warnung`, abgelehnter Fehllauf lässt
        bestehenden Zeitstempel unangetastet.
     4. Vertrag `deploy/compose.yml` ↔ `deploy/haertung-soll.json` ↔
        `deploy/haertung-pruefen.py` ↔ `werkzeug/release-pruefung.mjs`: exakt
        zwei Bind-Mounts (`./data:/data`, `./zustand:/zustand`), kein dritter
        Mount, `CENTRIC_SICHERUNG_STATUS` zeigt auf
        `/zustand/sicherung-status/letzte-erfolgreiche.json`.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { spawnSync } from "node:child_process";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  CONTAINER_STATUS_PFAD,
  MAX_EINGABE_BYTES,
  MAX_PROJEKTION_BYTES,
  ProjektionsFehler,
  STATUS_DATEINAME,
  STATUS_UNTERORDNER,
  baueSicherungStatusProjektion,
  cliLauf,
  enthaeltGeheimnisOderPii,
  hatPfadTraversale,
  istGueltigeIsoZeit,
  schreibeSicherungStatusProjektion,
} from "../werkzeug/sicherung-status-projektion.mjs";
import { vorlageAuswerten } from "../werkzeug/release-pruefung.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEPLOY = path.join(WURZEL, "deploy");
const WERKZEUG_PFAD = path.join(WURZEL, "werkzeug", "sicherung-status-projektion.mjs");
const HAERTUNG_PRUEFER = path.join(DEPLOY, "haertung-pruefen.py");
const HAERTUNG_SOLL = path.join(DEPLOY, "haertung-soll.json");

const SYNTH_GEHEIM = "w66-synthetisch-geheim-pfeffer-9f4c2a8e1b";
const SYNTH_MAIL = "betreiber-geheim@example.invalid";
const SNAP_VOLL = "90bba4a3c1d2e3f405162738495a6b7c8d9e0f1a2b3c4d5e6f708192a3b4c5d6";
const SNAP_KURZ = "90bba4a3";
const FESTE_ZEIT = "2026-12-26T13:13:24Z";
const JETZT_OK = "2026-12-26T15:13:24Z";
const JETZT_ALT = "2026-12-27T19:13:24Z";

let ablageWurzel;
let temp;
let G;

beforeAll(async () => {
  ablageWurzel = await mkdtemp(path.join(tmpdir(), "centric-w66-ablage-"));
  process.env.CENTRIC_DATEN = ablageWurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_GESUND_PLATZ_KRITISCH_MB = "0";
  G = await import("../server/lib/gesund.mjs");
});

afterAll(async () => {
  await rm(ablageWurzel, { recursive: true, force: true });
});

beforeEach(async () => {
  temp = await mkdtemp(path.join(tmpdir(), "centric-w66-t-"));
});

afterEach(async () => {
  vi.useRealTimers();
  delete process.env.CENTRIC_SICHERUNG_STATUS;
  G.zustandVergessen();
  await rm(temp, { recursive: true, force: true });
});

describe("SURGE-W66: Validierung, Schema, Größenlimits und Geheimnisschutz", () => {
  it("erzeugt exakt die vier Allowlist-Felder (zeit, ok, dateien, snapshotKurz) und verwirft Zusatzfelder", () => {
    const rohAusHostJob = {
      art: "sicherung",
      zeit: FESTE_ZEIT,
      ergebnis: "ok",
      schritt: "fertig",
      sicherung: "centric-sicherung-20261226T131324Z",
      dateien: 2933,
      bytes: 2165109,
      snapshot_id: SNAP_VOLL,
      dauer_s: 12,
      bild: "ghcr.io/rinats-png/dienstplaner@sha256:" + "6".repeat(64),
      lokal: "verschluesselt",
    };
    const p = baueSicherungStatusProjektion(rohAusHostJob);
    expect(p).toEqual({
      zeit: FESTE_ZEIT,
      ok: true,
      dateien: 2933,
      snapshotKurz: SNAP_KURZ,
    });
    expect(Object.keys(p)).toEqual(["zeit", "ok", "dateien", "snapshotKurz"]);
    expect(Buffer.byteLength(JSON.stringify(p) + "\n", "utf8")).toBeLessThanOrEqual(MAX_PROJEKTION_BYTES);
  });

  it("akzeptiert direkte Projektionsfelder mit 8–16 Zeichen snapshotKurz", () => {
    const p = baueSicherungStatusProjektion({
      zeit: "2026-12-26T02:30:00.250Z",
      ok: true,
      dateien: 0,
      snapshotKurz: "90bba4a3c1d2",
    });
    expect(p).toEqual({
      zeit: "2026-12-26T02:30:00.250Z",
      ok: true,
      dateien: 0,
      snapshotKurz: "90bba4a3c1d2",
    });
  });

  it("prüft UTC-ISO-8601-Zeitstempel samt Kalenderlogik strikt", () => {
    expect(istGueltigeIsoZeit("2026-12-26T13:13:24Z")).toBe(true);
    expect(istGueltigeIsoZeit("2024-02-29T23:59:59.999Z")).toBe(true);

    for (const ungueltig of [
      "",
      "gestern",
      "2026-12-26",
      "2026-12-26 13:13:24Z",
      "2026-12-26T13:13:24+01:00",
      "2026-12-26T13:13:24",
      "2026-02-29T00:00:00Z", // 2026 ist kein Schaltjahr
      "2026-02-30T12:00:00Z",
      "2026-13-01T00:00:00Z",
      "2026-00-10T00:00:00Z",
      "2026-12-32T00:00:00Z",
      "2026-12-26T24:00:00Z",
      "2026-12-26T12:60:00Z",
      "2026-12-26T12:00:60Z",
      "1999-12-31T23:59:59Z",
      1766754804000,
      null,
      undefined,
    ]) {
      expect(istGueltigeIsoZeit(ungueltig), String(ungueltig)).toBe(false);
      expect(() =>
        baueSicherungStatusProjektion({ zeit: ungueltig, ok: true, dateien: 10, snapshotKurz: SNAP_KURZ }),
      ).toThrow(ProjektionsFehler);
    }
  });

  it("verweigert ok=false, ergebnis!=ok sowie ungültige dateien- und snapshot-Werte fail-closed", () => {
    expect(() =>
      baueSicherungStatusProjektion({ zeit: FESTE_ZEIT, ok: false, dateien: 10, snapshotKurz: SNAP_KURZ }),
    ).toThrow(/letzte-erfolgreiche/);
    expect(() =>
      baueSicherungStatusProjektion({ zeit: FESTE_ZEIT, ergebnis: "fehler", dateien: 10, snapshot_id: SNAP_VOLL }),
    ).toThrow(/ergebnis=ok/);
    expect(() =>
      baueSicherungStatusProjektion({ zeit: FESTE_ZEIT, ok: "true", dateien: 10, snapshotKurz: SNAP_KURZ }),
    ).toThrow(ProjektionsFehler);

    for (const badDateien of [-1, 1.5, "10", NaN, Infinity, 1_000_000_001, null]) {
      expect(() =>
        baueSicherungStatusProjektion({ zeit: FESTE_ZEIT, ok: true, dateien: badDateien, snapshotKurz: SNAP_KURZ }),
      ).toThrow(ProjektionsFehler);
    }

    for (const badSnap of ["", "abc123", "90BBA4A3", "../etc/passwd", "90bba4a3-zzzz", "g".repeat(8), "a".repeat(17)]) {
      expect(() =>
        baueSicherungStatusProjektion({ zeit: FESTE_ZEIT, ok: true, dateien: 10, snapshotKurz: badSnap }),
      ).toThrow(ProjektionsFehler);
    }

    expect(() =>
      baueSicherungStatusProjektion({
        zeit: FESTE_ZEIT,
        ok: true,
        dateien: 10,
        snapshotKurz: "deadbeef",
        snapshot_id: SNAP_VOLL,
      }),
    ).toThrow(/widerspricht/);
  });

  it("weist übermäßig große Eingaben sowie Geheimnis- und PII-Merkmale ab und leakt keine Werte im Fehler", () => {
    const riesig = {
      zeit: FESTE_ZEIT,
      ok: true,
      dateien: 10,
      snapshotKurz: SNAP_KURZ,
      ballast: "x".repeat(MAX_EINGABE_BYTES + 100),
    };
    expect(() => baueSicherungStatusProjektion(riesig)).toThrow(/Größe/);

    const verboteneEingaben = [
      { zeit: FESTE_ZEIT, dateien: 10, snapshotKurz: SNAP_KURZ, pfeffer: SYNTH_GEHEIM },
      { zeit: FESTE_ZEIT, dateien: 10, snapshotKurz: SNAP_KURZ, RESTIC_PASSWORD: SYNTH_GEHEIM },
      { zeit: FESTE_ZEIT, dateien: 10, snapshotKurz: SNAP_KURZ, aws_secret_access_key: SYNTH_GEHEIM },
      { zeit: FESTE_ZEIT, dateien: 10, snapshotKurz: SNAP_KURZ, iban: "DE89370400440532013000" },
      { zeit: FESTE_ZEIT, dateien: 10, snapshotKurz: SNAP_KURZ, kontakt: SYNTH_MAIL },
      { zeit: FESTE_ZEIT, dateien: 10, snapshotKurz: SNAP_KURZ, ziel: ["https://admin", `${SYNTH_GEHEIM}@backup.internal/repo`].join(":") },
      { zeit: FESTE_ZEIT, dateien: 10, snapshotKurz: SNAP_KURZ, auth: `Bearer ${SYNTH_GEHEIM}` },
      { zeit: FESTE_ZEIT, dateien: 10, snapshotKurz: SNAP_KURZ, pem: ["-----BEGIN", "PRIVATE KEY-----\nMIIE..."].join(" ") },
    ];

    for (const fall of verboteneEingaben) {
      expect(enthaeltGeheimnisOderPii(fall)).toBe(true);
      let gefangen = null;
      try {
        baueSicherungStatusProjektion(fall);
      } catch (e) {
        gefangen = e;
      }
      expect(gefangen).toBeInstanceOf(ProjektionsFehler);
      expect(gefangen.code).toBe("GEHEIMNIS_ODER_PII");
      expect(String(gefangen.message)).not.toContain(SYNTH_GEHEIM);
      expect(String(gefangen.message)).not.toContain(SYNTH_MAIL);
    }
  });
});

describe("SURGE-W66: Atomarer Schreiber (0600), Symlink- & Pfadtraversale-Schutz, CLI", () => {
  it("schreibt atomar mit Modus 0600 in <zustandDir>/sicherung-status/letzte-erfolgreiche.json ohne .tmp-Reste", async () => {
    const zustandDir = path.join(temp, "zustand");
    await mkdir(zustandDir, { mode: 0o700 });

    const erg = await schreibeSicherungStatusProjektion({
      zustandDir,
      status: { zeit: FESTE_ZEIT, dateien: 2933, bytes: 2165109, snapshot_id: SNAP_VOLL },
    });

    const erwartetPfad = path.join(zustandDir, STATUS_UNTERORDNER, STATUS_DATEINAME);
    expect(erg.zielPfad).toBe(erwartetPfad);
    expect(erg.bytes).toBeGreaterThan(20);
    expect(erg.bytes).toBeLessThanOrEqual(MAX_PROJEKTION_BYTES);

    const dateiStat = await stat(erwartetPfad);
    expect(dateiStat.mode & 0o777).toBe(0o600);

    const ordnerStat = await stat(path.join(zustandDir, STATUS_UNTERORDNER));
    expect(ordnerStat.mode & 0o077).toBe(0);

    const eintraege = await readdir(path.join(zustandDir, STATUS_UNTERORDNER));
    expect(eintraege).toEqual([STATUS_DATEINAME]);

    const gelesen = JSON.parse(await readFile(erwartetPfad, "utf8"));
    expect(gelesen).toEqual({
      zeit: FESTE_ZEIT,
      ok: true,
      dateien: 2933,
      snapshotKurz: SNAP_KURZ,
    });

    /* Fehlgeschlagener Folgelauf darf die bestehende gültige Projektion nicht überschreiben. */
    await expect(
      schreibeSicherungStatusProjektion({
        zustandDir,
        status: { zeit: "2026-12-27T02:30:00Z", ok: false, dateien: 0, snapshotKurz: "deadbeef" },
      }),
    ).rejects.toThrow(ProjektionsFehler);

    expect(JSON.parse(await readFile(erwartetPfad, "utf8"))).toEqual(gelesen);
    expect(await readdir(path.join(zustandDir, STATUS_UNTERORDNER))).toEqual([STATUS_DATEINAME]);
  });

  it("erzwingt Modus 0600 auch beim Überschreiben einer zuvor weiter geöffneten Datei", async () => {
    const zustandDir = path.join(temp, "zustand");
    const statusVerz = path.join(zustandDir, STATUS_UNTERORDNER);
    const ziel = path.join(statusVerz, STATUS_DATEINAME);
    await mkdir(statusVerz, { recursive: true, mode: 0o700 });
    await writeFile(ziel, '{"zeit":"2026-12-25T02:30:00Z","ok":true,"dateien":1,"snapshotKurz":"11112222"}\n', { mode: 0o644 });
    await chmod(ziel, 0o644);

    await schreibeSicherungStatusProjektion({
      zustandDir,
      status: { zeit: FESTE_ZEIT, ok: true, dateien: 42, snapshotKurz: SNAP_KURZ },
    });

    const st = await stat(ziel);
    expect(st.mode & 0o777).toBe(0o600);
    expect(JSON.parse(await readFile(ziel, "utf8")).dateien).toBe(42);
  });

  it("verweigert Pfadtraversale in zustandDir, eingabeDatei und dateiname", async () => {
    const zustandDir = path.join(temp, "zustand");
    await mkdir(zustandDir, { mode: 0o700 });

    for (const boeserPfad of ["", "../ausbruch", `${zustandDir}/../ausbruch`, `${zustandDir}\0rest`, `${zustandDir}/%2e%2e/x`]) {
      expect(hatPfadTraversale(boeserPfad), String(boeserPfad)).toBe(true);
      await expect(
        schreibeSicherungStatusProjektion({
          zustandDir: boeserPfad,
          status: { zeit: FESTE_ZEIT, ok: true, dateien: 5, snapshotKurz: SNAP_KURZ },
        }),
      ).rejects.toMatchObject({ code: "PFADTRAVERSALE" });
    }

    await expect(
      schreibeSicherungStatusProjektion({
        zustandDir,
        eingabeDatei: `${temp}/../etc/passwd`,
      }),
    ).rejects.toMatchObject({ code: "PFADTRAVERSALE" });

    await expect(
      schreibeSicherungStatusProjektion({
        zustandDir,
        dateiname: "../schluessel.json",
        status: { zeit: FESTE_ZEIT, ok: true, dateien: 5, snapshotKurz: SNAP_KURZ },
      }),
    ).rejects.toMatchObject({ code: "PFADTRAVERSALE" });
  });

  it("verweigert Symlinks auf Zustandsverzeichnis, Elternpfad, sicherung-status-Ordner, Zieldatei und Eingabedatei", async () => {
    const echtZustand = path.join(temp, "echt", "zustand");
    const fremdOrdner = path.join(temp, "fremd");
    const opferDatei = path.join(fremdOrdner, "opfer.json");
    await mkdir(echtZustand, { recursive: true, mode: 0o700 });
    await mkdir(fremdOrdner, { recursive: true, mode: 0o700 });
    await writeFile(opferDatei, "UNVERAENDERT\n", { mode: 0o600 });

    const gueltig = { zeit: FESTE_ZEIT, ok: true, dateien: 12, snapshotKurz: SNAP_KURZ };

    /* 1. zustandDir selbst ist ein Symlink */
    const linkZustand = path.join(temp, "zustand-link");
    await symlink(echtZustand, linkZustand);
    await expect(schreibeSicherungStatusProjektion({ zustandDir: linkZustand, status: gueltig })).rejects.toMatchObject({
      code: "SYMLINK_VERWEIGERT",
    });

    /* 2. Elternkomponente von zustandDir ist ein Symlink */
    const linkEltern = path.join(temp, "eltern-link");
    await symlink(path.join(temp, "echt"), linkEltern);
    await expect(
      schreibeSicherungStatusProjektion({ zustandDir: path.join(linkEltern, "zustand"), status: gueltig }),
    ).rejects.toMatchObject({ code: "SYMLINK_VERWEIGERT" });

    /* 3. <zustandDir>/sicherung-status ist ein Symlink nach außen */
    const statusOrdner = path.join(echtZustand, STATUS_UNTERORDNER);
    await symlink(fremdOrdner, statusOrdner);
    await expect(schreibeSicherungStatusProjektion({ zustandDir: echtZustand, status: gueltig })).rejects.toMatchObject({
      code: "SYMLINK_VERWEIGERT",
    });
    expect(await readdir(fremdOrdner)).toEqual(["opfer.json"]);
    await rm(statusOrdner, { force: true });

    /* 4. Zieldatei letzte-erfolgreiche.json ist ein Symlink auf opfer.json */
    await mkdir(statusOrdner, { mode: 0o700 });
    const zielLink = path.join(statusOrdner, STATUS_DATEINAME);
    await symlink(opferDatei, zielLink);
    await expect(schreibeSicherungStatusProjektion({ zustandDir: echtZustand, status: gueltig })).rejects.toMatchObject({
      code: "SYMLINK_VERWEIGERT",
    });
    expect(await readFile(opferDatei, "utf8")).toBe("UNVERAENDERT\n");
    expect((await lstat(zielLink)).isSymbolicLink()).toBe(true);
    await rm(zielLink, { force: true });

    /* 5. Eingabedatei ist ein Symlink */
    const echteEingabe = path.join(temp, "quelle.json");
    const linkEingabe = path.join(temp, "quelle-link.json");
    await writeFile(echteEingabe, JSON.stringify({ zeit: FESTE_ZEIT, dateien: 12, snapshot_id: SNAP_VOLL }), { mode: 0o600 });
    await symlink(echteEingabe, linkEingabe);
    await expect(
      schreibeSicherungStatusProjektion({ zustandDir: echtZustand, eingabeDatei: linkEingabe }),
    ).rejects.toMatchObject({ code: "SYMLINK_VERWEIGERT" });
  });

  it("CLI schreibt valide Projektion (0600) und loggt weder Pfade noch Geheimnisse bei Erfolg oder Fehler", async () => {
    const zustandDir = path.join(temp, "cli-zustand");
    await mkdir(zustandDir, { mode: 0o700 });
    const eingabe = path.join(temp, "host-letzte.json");
    await writeFile(
      eingabe,
      JSON.stringify({ zeit: FESTE_ZEIT, dateien: 777, bytes: 987654, snapshot_id: SNAP_VOLL }),
      { mode: 0o600 },
    );

    const okLauf = spawnSync(process.execPath, [WERKZEUG_PFAD, "--zustand", zustandDir, "--eingabe", eingabe], {
      cwd: WURZEL,
      encoding: "utf8",
      env: { ...process.env, NODE_OPTIONS: "", CENTRIC_PFEFFER: SYNTH_GEHEIM },
    });
    expect(okLauf.status, okLauf.stdout + okLauf.stderr).toBe(0);
    expect(okLauf.stdout).toContain(`SICHERUNG-STATUS-PROJEKTION datei=${STATUS_DATEINAME} ok=ja dateien=777 snapshot=${SNAP_KURZ}`);
    expect(okLauf.stdout + okLauf.stderr).not.toContain(SYNTH_GEHEIM);
    expect(okLauf.stdout + okLauf.stderr).not.toContain(zustandDir);

    const ziel = path.join(zustandDir, STATUS_UNTERORDNER, STATUS_DATEINAME);
    expect((await stat(ziel)).mode & 0o777).toBe(0o600);
    expect(JSON.parse(await readFile(ziel, "utf8"))).toEqual({
      zeit: FESTE_ZEIT,
      ok: true,
      dateien: 777,
      snapshotKurz: SNAP_KURZ,
    });

    /* Fehlerfall mit Geheimnis in unbekanntem Flag und in vergifteter Eingabedatei: kein Leak */
    const aus = [];
    const err = [];
    const codeUnbekannt = await cliLauf({
      argv: ["--zustand", zustandDir, `--geheim=${SYNTH_GEHEIM}`],
      stdout: (z) => aus.push(z),
      stderr: (z) => err.push(z),
    });
    expect(codeUnbekannt).toBe(2);
    expect(aus.join("\n") + err.join("\n")).not.toContain(SYNTH_GEHEIM);

    const vergiftet = path.join(temp, "vergiftet.json");
    await writeFile(
      vergiftet,
      JSON.stringify({ zeit: FESTE_ZEIT, dateien: 10, snapshot_id: SNAP_VOLL, secret: SYNTH_GEHEIM }),
      { mode: 0o600 },
    );
    const err2 = [];
    const codeVergiftet = await cliLauf({
      argv: ["--zustand", zustandDir, "--eingabe", vergiftet],
      stdout: (z) => aus.push(z),
      stderr: (z) => err2.push(z),
    });
    expect(codeVergiftet).toBe(1);
    expect(err2.join("\n")).toContain("fehler=GEHEIMNIS_ODER_PII");
    expect(err2.join("\n")).not.toContain(SYNTH_GEHEIM);
  });
});

describe("SURGE-W66: Vertrag mit server/lib/gesund.mjs (nur lesend, feste Uhr)", () => {
  it("meldet mit projizierter Datei bei frischem Lauf ok und nach >26h warnung", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const zustandDir = path.join(temp, "gesund-zustand");
    await mkdir(zustandDir, { mode: 0o700 });

    const { zielPfad } = await schreibeSicherungStatusProjektion({
      zustandDir,
      status: { zeit: FESTE_ZEIT, dateien: 2933, bytes: 2165109, snapshot_id: SNAP_VOLL },
    });
    process.env.CENTRIC_SICHERUNG_STATUS = zielPfad;

    vi.setSystemTime(new Date(JETZT_OK));
    const frischErg = await G.zustand({ frisch: true });
    expect(frischErg.pruefungen.sicherung).toEqual({ stufe: "ok", alterStunden: 2 });

    vi.setSystemTime(new Date(JETZT_ALT));
    const altErg = await G.zustand({ frisch: true });
    expect(altErg.pruefungen.sicherung).toEqual({ stufe: "warnung", alterStunden: 30 });
  });
});

describe("SURGE-W66: deploy/compose.yml und deploy/haertung-soll.json (kein 3. Bind-Mount)", () => {
  it("hält exakt zwei Bind-Mounts (data und zustand) in compose.yml und dokumentiert den Projektionspfad unter /zustand", async () => {
    const compose = await readFile(path.join(DEPLOY, "compose.yml"), "utf8");
    const soll = JSON.parse(await readFile(HAERTUNG_SOLL, "utf8"));

    expect(soll.mounts).toEqual([
      { quelle: "data", ziel: "/data", schreibbar: true },
      { quelle: "zustand", ziel: "/zustand", schreibbar: true },
    ]);
    expect(soll.umgebung).toContain("CENTRIC_SICHERUNG_STATUS");

    expect(compose).toContain(`CENTRIC_SICHERUNG_STATUS: ${CONTAINER_STATUS_PFAD}`);
    expect(compose).not.toMatch(/CENTRIC_SICHERUNG_STATUS:\s*\/sicherung-status\/letzte-erfolgreiche\.json/);
    expect(compose).not.toContain("/home/admin/sicherung:/sicherung-status");

    const volBlock = compose.split(/^ {4}volumes:\n/m)[1].split(/^\n/m)[0];
    const aktiveMounts = volBlock
      .split("\n")
      .map((z) => z.replace(/#.*$/, "").trim())
      .filter(Boolean);
    expect(aktiveMounts).toEqual(["- ./data:/data", "- ./zustand:/zustand"]);

    /* G3-Vorlagengrammatik bleibt sowohl kommentiert als auch aktiviert ohne unlesbare Zeile. */
    expect(vorlageAuswerten(compose, "compose").unlesbar).toEqual([]);
    const aktiviert = compose.replace(
      `# CENTRIC_SICHERUNG_STATUS: ${CONTAINER_STATUS_PFAD}`,
      `CENTRIC_SICHERUNG_STATUS: ${CONTAINER_STATUS_PFAD}`,
    );
    expect(aktiviert).not.toBe(compose);
    const ausgewertet = vorlageAuswerten(aktiviert, "compose");
    expect(ausgewertet.unlesbar).toEqual([]);
    expect(ausgewertet.funde).toContainEqual(["CENTRIC_SICHERUNG_STATUS", CONTAINER_STATUS_PFAD]);
  });

  it("besteht deploy/haertung-pruefen.py mit aktivem CENTRIC_SICHERUNG_STATUS=/zustand/... und lehnt einen 3. Mount ab", () => {
    const verz = "/opt/apps/centric-dienstplanung";
    const basisDienst = {
      user: "1000:1000",
      read_only: true,
      tmpfs: ["/tmp"],
      cap_drop: ["ALL"],
      security_opt: ["no-new-privileges:true"],
      environment: {
        NODE_ENV: "production",
        PORT: "3000",
        CENTRIC_DATEN: "/data",
        CENTRIC_ABLAGE: "dateien",
        CENTRIC_ZUSTAND: "/zustand",
        CENTRIC_SICHERUNG_STATUS: CONTAINER_STATUS_PFAD,
      },
      volumes: [
        { type: "bind", source: `${verz}/data`, target: "/data" },
        { type: "bind", source: `${verz}/zustand`, target: "/zustand" },
      ],
    };

    const okConfig = spawnSync(
      "python3",
      ["-I", HAERTUNG_PRUEFER, "config", "--soll", HAERTUNG_SOLL, "--verz", verz, "--dienst", "centric-dp-web"],
      {
        input: JSON.stringify({ services: { "centric-dp-web": basisDienst } }),
        encoding: "utf8",
      },
    );
    expect(okConfig.status, okConfig.stdout + okConfig.stderr).toBe(0);
    expect(okConfig.stdout + okConfig.stderr).toContain("HAERTUNG OK");

    const dritterMount = spawnSync(
      "python3",
      ["-I", HAERTUNG_PRUEFER, "config", "--soll", HAERTUNG_SOLL, "--verz", verz, "--dienst", "centric-dp-web"],
      {
        input: JSON.stringify({
          services: {
            "centric-dp-web": {
              ...basisDienst,
              volumes: [
                ...basisDienst.volumes,
                { type: "bind", source: "/home/admin/sicherung", target: "/sicherung-status", read_only: true },
              ],
            },
          },
        }),
        encoding: "utf8",
      },
    );
    expect(dritterMount.status).toBe(1);
    expect(dritterMount.stdout + dritterMount.stderr).toMatch(/ABWEICHUNG\s+Mounts/);
  });
});
