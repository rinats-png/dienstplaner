/* ==========================================================================
   ABLAGE — fremde Zwischendateien werden erst nach FREMDE_TMP_ALTER_MS entfernt

   Beim ersten Schreibzugriff eines Prozesses auf einen Store-Ordner räumt die
   Ablage .tmp-Dateien weg. Bis November 2026 löschte sie jede fremde (ohne
   die eigene Prozessnummer im Namen) — auch die eines gleichzeitig
   schreibenden Prozesses (Überlappung beim Ausrollen, Hilfswerkzeug ohne
   Prozesssperre). Dessen rename() scheiterte dann mit ENOENT. Ein
   Absturzrest ist dagegen alt. Jetzt zählt das Alter (mtime).

   Ohne Wanduhr: Die Systemzeit (nur Date) ist fest, die Änderungszeit der
   Dateien wird per utimes gesetzt. Nichts berührt eine echte Ablage; eigener
   Wegwerfordner im Temp-Verzeichnis.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, mkdir, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/* Ein Schalter lässt den nächsten Schreibvorgang scheitern, als hätte jemand
   den Ordner unter ihm weggeräumt (ENOENT) — und legt vorher die frische
   Zwischendatei eines anderen Prozesses hin. So ist der Wiederholungsweg
   (Ordner neu anlegen, Aufräumen, einmal wiederholen) ohne Wettlauf prüfbar. */
const sabotage = vi.hoisted(() => ({ aktiv: null }));
vi.mock("node:fs/promises", async (original) => {
  const echt = await original();
  return {
    ...echt,
    open: async (datei, ...rest) => {
      const s = sabotage.aktiv;
      if (s && String(datei).endsWith(".tmp") && String(datei).startsWith(s.dir)) {
        sabotage.aktiv = null;
        await s.vorher();
        const e = new Error("ENOENT: no such file or directory, open");
        e.code = "ENOENT";
        throw e;
      }
      return echt.open(datei, ...rest);
    },
  };
});

const T0 = Date.UTC(2026, 10, 29, 12, 0, 0);   // feste „Jetzt“-Zeit
const SEKUNDEN = (ms) => ms / 1000;
const FREMD_PID = 4_000_001;                     // keine laufende Prozessnummer dieses Tests

let wurzel, getStore, FREMDE_TMP_ALTER_MS, zaehler = 0;
const ordner = (name) => path.join(wurzel, name);
const fremd = (n = "k") => `${n}.json.${FREMD_PID}.0123456789ab.tmp`;
const tmps = async (dir) => (await readdir(dir)).filter((n) => n.endsWith(".tmp"));
const legeTmp = async (dir, name, alterMs) => {
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, name), "halb");
  await utimes(path.join(dir, name), SEKUNDEN(T0 - alterMs), SEKUNDEN(T0 - alterMs));
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-ablage-fremde-tmp-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  ({ getStore, FREMDE_TMP_ALTER_MS } = await import("../server/lib/ablage.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
});
afterEach(() => { sabotage.aktiv = null; });
afterAll(async () => {
  vi.useRealTimers();
  await rm(wurzel, { recursive: true, force: true });
});

describe("fremde Zwischendateien beim Aufräumen", () => {
  it("die Altersgrenze ist eine Minute", () => {
    expect(FREMDE_TMP_ALTER_MS).toBe(60_000);
  });

  it("(a) eine frische fremde .tmp bleibt nach dem Schreiben eines zweiten Schreibers liegen", async () => {
    const name = `frisch${++zaehler}`;
    await legeTmp(ordner(name), fremd(), 2_000);            // vor 2 s geändert: lebt noch
    await getStore(name).setJSON("neu", 1);
    expect(await tmps(ordner(name))).toEqual([fremd()]);
    expect(await getStore(name).get("neu", { type: "json" })).toBe(1);
  });

  it("(a) auch knapp unter der Grenze bleibt sie liegen", async () => {
    const name = `knapp${++zaehler}`;
    await legeTmp(ordner(name), fremd(), FREMDE_TMP_ALTER_MS - 1);
    await getStore(name).setJSON("neu", 1);
    expect(await tmps(ordner(name))).toEqual([fremd()]);
  });

  it("(b) eine alte fremde .tmp (Absturzrest) wird entfernt, die frische daneben nicht", async () => {
    const name = `alt${++zaehler}`;
    await legeTmp(ordner(name), fremd("alt"), FREMDE_TMP_ALTER_MS + 1);
    await legeTmp(ordner(name), fremd("jung"), 5_000);
    await getStore(name).setJSON("neu", 1);
    expect(await tmps(ordner(name))).toEqual([fremd("jung")]);
  });

  it("(b) genau auf der Grenze gilt sie als veraltet", async () => {
    const name = `grenze${++zaehler}`;
    await legeTmp(ordner(name), fremd(), FREMDE_TMP_ALTER_MS);
    await getStore(name).setJSON("neu", 1);
    expect(await tmps(ordner(name))).toEqual([]);
  });

  it("(c) die eigene .tmp bleibt auch dann liegen, wenn sie alt ist; Nicht-.tmp-Dateien bleiben unberührt", async () => {
    const name = `eigen${++zaehler}`;
    const eigene = `k.json.${process.pid}.0123456789ab.tmp`;
    await legeTmp(ordner(name), eigene, 10 * FREMDE_TMP_ALTER_MS);
    await legeTmp(ordner(name), "k.json.tmp.txt", 10 * FREMDE_TMP_ALTER_MS);
    await getStore(name).setJSON("neu", 1);
    const namen = await readdir(ordner(name));
    expect(namen).toContain(eigene);
    expect(namen).toContain("k.json.tmp.txt");
  });

  it("eine .tmp, die sich nicht löschen lässt, bricht das Aufräumen der übrigen nicht ab", async () => {
    const name = `weg${++zaehler}`;
    const dir = ordner(name);
    const alt = 10 * FREMDE_TMP_ALTER_MS;
    // Löschbare alte .tmp liegen vor UND nach den nicht löschbaren Einträgen (in jeder Listenreihenfolge ist
    // mindestens eine dahinter) — ein Abbruch der Schleife am ersten Fehler ließe also eine davon liegen.
    const dateien = ["0a", "1b", "2c", "x7", "y8", "z9"].map((k) => fremd(k));
    for (const d of dateien) await legeTmp(dir, d, alt);
    // Ordner namens „….tmp“, alt: stat gelingt, die Altersprüfung besteht, unlink scheitert (EISDIR/EPERM).
    const ordnerTmps = ["1ordner.tmp", "5ordner.tmp", "9ordner.tmp"];
    for (const o of ordnerTmps) {
      await mkdir(path.join(dir, o));
      await utimes(path.join(dir, o), SEKUNDEN(T0 - alt), SEKUNDEN(T0 - alt));
    }
    await getStore(name).setJSON("neu", 1);
    expect(await getStore(name).get("neu", { type: "json" })).toBe(1);
    expect(await tmps(dir)).toEqual(ordnerTmps);   // nur die unlöschbaren bleiben, alle löschbaren sind weg
  });
});

describe("Wiederholungsweg nach ENOENT", () => {
  it("(2) das zweite Aufräumen löscht die frische .tmp des anderen nicht; der Schreibvorgang gelingt", async () => {
    const name = `wdh${++zaehler}`;
    const dir = ordner(name);
    const s = getStore(name);
    await s.setJSON("eins", 1);                              // Ordner ist „angelegt“
    sabotage.aktiv = {
      dir,
      vorher: async () => {                                  // Ordner „unter uns weggeräumt“ …
        await rm(dir, { recursive: true, force: true });
        await legeTmp(dir, fremd("lebt"), 3_000);            // … und der andere Prozess schreibt schon wieder
        await legeTmp(dir, fremd("tot"), 2 * FREMDE_TMP_ALTER_MS);
      },
    };
    await s.setJSON("zwei", 2);                              // erster Versuch ENOENT, Wiederholung
    expect(sabotage.aktiv).toBeNull();                       // der Weg wurde wirklich genommen
    expect(await s.get("zwei", { type: "json" })).toBe(2);
    expect(await tmps(dir)).toEqual([fremd("lebt")]);        // Absturzrest weg, frische bleibt
  });
});
