/* ==========================================================================
   SCHREIBHALT — fremde Zwischendateien werden beim Start erst nach FREMDE_TMP_ALTER_MS entfernt

   Der Kanal des Schreibhalts räumt beim Start seinen Steuerordner auf. Bis
   November 2026 löschte er jede .tmp-Datei darin — auch die frische des
   Sicherungswerkzeugs (haltAnfordern schreibt seine Anfrage über dieselbe
   Zwischendatei, ohne Prozesssperre), dessen rename() dann mit ENOENT
   scheiterte. Gleiches Fehlermuster wie in ablage.mjs (pruefungen/ablage-fremde-tmp.test.js).
   Jetzt zählt das Alter (mtime) für alle .tmp, auch mit der Prozessnummer des Servers im Namen
   (im Container sind Server und Werkzeug beide PID 1).

   Ohne Wanduhr: Die Systemzeit (nur Date) ist fest, die Änderungszeit der
   Dateien wird per utimes gesetzt. Eigener Wegwerfordner im Temp-Verzeichnis.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, mkdir, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/* Der Test legt fest, in welcher Reihenfolge der Kanal die Einträge sieht: Dateien VOR und NACH dem
   nicht entfernbaren Eintrag (die Reihenfolge von readdir ist je Dateisystem anders). */
const ordnung = vi.hoisted(() => ({ liste: null }));
vi.mock("node:fs/promises", async (original) => {
  const echt = await original();
  return {
    ...echt,
    readdir: async (...a) => {
      const l = await echt.readdir(...a);
      return ordnung.liste && Array.isArray(l) ? ordnung.liste(l) : l;
    },
  };
});

const T0 = Date.UTC(2026, 10, 29, 12, 0, 0);   // feste „Jetzt“-Zeit
const SEKUNDEN = (ms) => ms / 1000;
const FREMD_PID = 4_000_001;                     // keine laufende Prozessnummer dieses Tests

let basis, H, zaehler = 0;
const verz = () => path.join(basis, `kanal${zaehler}`);
const fremd = (n) => `${n}.json.${FREMD_PID}.0123456789ab.tmp`;
const legeTmp = async (name, alterMs) => {
  await writeFile(path.join(verz(), name), "halb");
  await utimes(path.join(verz(), name), SEKUNDEN(T0 - alterMs), SEKUNDEN(T0 - alterMs));
};
const tmps = async () => (await readdir(verz())).filter((n) => n.endsWith(".tmp")).sort();
const starten = async () => {
  const r = await H.kanalStarten({ verzeichnis: verz(), taktMs: 10, protokoll: () => {} });
  expect(r.ok).toBe(true);
};

beforeAll(async () => {
  basis = await mkdtemp(path.join(tmpdir(), "centric-schreibhalt-tmp-"));
  process.env.CENTRIC_ZUSTAND = path.join(basis, "zustand");
  delete process.env.CENTRIC_SCHREIBHALT_MAX_MS;
  H = await import("../server/lib/schreibhalt.mjs");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
});
afterEach(async () => {
  ordnung.liste = null;
  await H.kanalStoppen();
  H._zuruecksetzen();
});
afterAll(async () => {
  vi.useRealTimers();
  await rm(basis, { recursive: true, force: true });
});

describe("fremde Zwischendateien im Steuerordner des Schreibhalts", () => {
  it("die Altersgrenze ist eine Minute und dieselbe wie in der Ablage", async () => {
    expect(H.FREMDE_TMP_ALTER_MS).toBe(60_000);
    process.env.CENTRIC_DATEN = path.join(basis, "daten");
    const A = await import("../server/lib/ablage.mjs");
    expect(A.FREMDE_TMP_ALTER_MS).toBe(H.FREMDE_TMP_ALTER_MS);
  });

  it("(a) eine frische fremde .tmp (Anfrage des Werkzeugs im Gang) bleibt beim Start liegen", async () => {
    zaehler++;
    await mkdir(verz(), { recursive: true, mode: 0o700 });
    await legeTmp(fremd("anfrage"), 2_000);                  // vor 2 s geändert: lebt noch
    await starten();
    expect(await tmps()).toEqual([fremd("anfrage")]);
  });

  it("(b) eine veraltete fremde .tmp (Absturzrest) verschwindet beim Start", async () => {
    zaehler++;
    await mkdir(verz(), { recursive: true, mode: 0o700 });
    await legeTmp(fremd("alt"), H.FREMDE_TMP_ALTER_MS + 1_000);
    await legeTmp(fremd("frisch"), 1_000);
    await starten();
    expect(await tmps()).toEqual([fremd("frisch")]);
  });

  it("(c) die Grenze liegt bei FREMDE_TMP_ALTER_MS: knapp darunter bleibt, ab Grenze weg", async () => {
    zaehler++;
    await mkdir(verz(), { recursive: true, mode: 0o700 });
    await legeTmp(fremd("knapp"), H.FREMDE_TMP_ALTER_MS - 1_000);
    await legeTmp(fremd("genau"), H.FREMDE_TMP_ALTER_MS);
    await starten();
    expect(await tmps()).toEqual([fremd("knapp")]);
  });

  it("(d) die Prozessnummer im Namen ändert nichts: frische .tmp mit eigener PID bleibt, alte verschwindet", async () => {
    zaehler++;
    await mkdir(verz(), { recursive: true, mode: 0o700 });
    await legeTmp(`anfrage.json.${process.pid}.0123456789ab.tmp`, 1_000);
    await legeTmp(`alt.json.${process.pid}.0123456789ab.tmp`, H.FREMDE_TMP_ALTER_MS + 1_000);
    await starten();
    expect(await tmps()).toEqual([`anfrage.json.${process.pid}.0123456789ab.tmp`]);
  });

  it("(d2) PID 1 in Server und Werkzeug (Container): die frische Anfrage des Werkzeugs (.1.) bleibt", async () => {
    zaehler++;
    await mkdir(verz(), { recursive: true, mode: 0o700 });
    const pid = vi.spyOn(process, "pid", "get").mockReturnValue(1);
    try {
      await legeTmp("anfrage.json.1.0123456789ab.tmp", 1_000);
      await legeTmp("alt.json.1.0123456789ab.tmp", H.FREMDE_TMP_ALTER_MS + 1_000);
      await starten();
    } finally { pid.mockRestore(); }
    expect(await tmps()).toEqual(["anfrage.json.1.0123456789ab.tmp"]);
  });

  it("(e) Anfrage und Antwort eines früheren Laufs verschwinden weiterhin; Fremdes ohne .tmp bleibt", async () => {
    zaehler++;
    await mkdir(verz(), { recursive: true, mode: 0o700 });
    await writeFile(path.join(verz(), H.ANFRAGE), "{}");
    await writeFile(path.join(verz(), H.ANTWORT), "{}");
    await writeFile(path.join(verz(), "notiz.txt"), "bleibt");
    await starten();
    const rest = (await readdir(verz())).sort();
    expect(rest).toEqual(["notiz.txt"]);   // anfrage.json: ohne Halt gibt es auch keine neue Antwort
  });

  it("(f) ein nicht entfernbarer Eintrag bricht die Schleife nicht ab: veraltete Dateien davor UND danach verschwinden", async () => {
    zaehler++;
    await mkdir(verz(), { recursive: true, mode: 0o700 });
    const alt = H.FREMDE_TMP_ALTER_MS + 5_000;
    await legeTmp(fremd("a-vor1"), alt);
    await legeTmp(fremd("a-vor2"), alt);
    /* Ein Ordner mit .tmp-Endung lässt sich nicht mit unlink entfernen (EISDIR/EPERM) — und ist veraltet. */
    const sperre = path.join(verz(), fremd("m-ordner"));
    await mkdir(sperre);
    await utimes(sperre, SEKUNDEN(T0 - alt), SEKUNDEN(T0 - alt));
    await legeTmp(fremd("z-nach1"), alt);
    await legeTmp(fremd("z-nach2"), alt);
    const vorgabe = [fremd("a-vor1"), fremd("a-vor2"), fremd("m-ordner"), fremd("z-nach1"), fremd("z-nach2")];
    ordnung.liste = (l) => [...vorgabe.filter((n) => l.includes(n)), ...l.filter((n) => !vorgabe.includes(n))];
    await starten();
    expect(await tmps()).toEqual([fremd("m-ordner")]);       // nur der nicht entfernbare Eintrag steht noch
  });
});
