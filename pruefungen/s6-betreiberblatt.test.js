/* Opus-Review W51 zum Betreiberblatt docs/acc45/S6-WIDERRUFBUCH-BETREIBERSCHRITTE.md, Teil B (Smartphone, eine
   Zwischenablage). Die Befehlszeilen werden aus dem Blatt gelesen und mit synthetischen Werten in bash ausgeführt.
     S1  Reihenfolge: erst die Zeile abschicken (Prompt „>>> JETZT … einfügen“), dann kopieren; B1 schaltet die
         Historie ab (unset HISTFILE, HISTCONTROL=ignorespace), jede Geheimniszeile beginnt mit einem Leerzeichen.
     S2  B2/B3 prüfen Länge (40) und Zeichen vor dem Schreiben; sonst ABBRUCH und keine Datei; vorhandene Datei bleibt.
         W63: B2/B3 rufen geheimnis-anlegen.sh (eigenes Skript auf dem VPS, Auftrag W63 Punkt 2) statt Einzeiler; dessen
         Verhalten (40 Zeichen, 600, nie überschreiben, kein Echo, nur Terminal) prüft pruefungen/w63-widerrufbuch-sicherung.test.js
         im echten Pseudo-Terminal. Hier: das Blatt ruft genau dieses Skript, mit führendem Leerzeichen.
     S3  B4 ist wiederholungsfest (kein doppeltes S) und prüft das Format; B5 zählt S genau einmal.
     S4  B7 nennt das automatische Leeren der Zwischenablage im Passwortmanager und den Tastaturverlauf. */
import { describe, it, expect, afterAll } from "vitest";
import { mkdtempSync, mkdirSync, readFileSync, existsSync, statSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BLATT = readFileSync(path.join(WURZEL, "docs", "acc45", "S6-WIDERRUFBUCH-BETREIBERSCHRITTE.md"), "utf8");
const TEIL_B = BLATT.slice(BLATT.indexOf("## B."), BLATT.indexOf("## C."));
const zeilen = TEIL_B.split("\n").filter((z) => z.startsWith("     ")).map((z) => z.slice(4));
const zeile = (muster) => {
  const z = zeilen.filter((x) => muster.test(x));
  if (z.length !== 1) throw new Error(`Blatt: ${z.length} Zeilen für ${muster}`);
  return z[0];
};
const B1 = zeile(/unset HISTFILE/);
const B2 = zeile(/geheimnis-anlegen\.sh anlegen K$/);
const B3 = zeile(/geheimnis-anlegen\.sh anlegen W$/);
const SKRIPT = readFileSync(path.join(WURZEL, "deploy", "sicherung", "geheimnis-anlegen.sh"), "utf8");
const B4 = zeile(/>> ~\/\.config\/centric-sicherung\/widerrufbuch\.env/);   // W178: absoluter Pfad (Opus)

const tmp = mkdtempSync(path.join(tmpdir(), "s6-blatt-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
/** B1 und die Zeile in einer frischen bash im Ordner ~/.config/centric-sicherung; Eingabe über stdin. */
function lauf(befehl, eingabe, home) {
  const h = home ?? path.join(tmp, `h${n++}`);
  mkdirSync(path.join(h, ".config", "centric-sicherung"), { recursive: true });
  const r = spawnSync("bash", ["-c", `${B1} >/dev/null\n${befehl}`], { input: eingabe, encoding: "utf8", env: { PATH: process.env.PATH, HOME: h } });
  return { aus: `${r.stdout}${r.stderr}`, ort: path.join(h, ".config", "centric-sicherung"), home: h };
}

describe("S6-Betreiberblatt Teil B", () => {
  it("S1: Reihenfolge, Prompt, Historie aus, führendes Leerzeichen", () => {
    expect(TEIL_B).toMatch(/noch nicht kopieren/);
    expect(TEIL_B.indexOf("Befehlszeile aus diesem Blatt einfügen und abschicken")).toBeGreaterThan(0);
    expect(TEIL_B.indexOf("Befehlszeile aus diesem Blatt einfügen und abschicken")).toBeLessThan(TEIL_B.indexOf("erst jetzt in den Passwortmanager"));
    expect(B1).toMatch(/unset HISTFILE; HISTCONTROL=ignorespace; umask 077; set -o noclobber/);
    for (const z of [B2, B3, B4]) expect(z.startsWith(" "), z).toBe(true);
    expect(B4).toMatch(/>>> JETZT .*einfügen/);
    /* W63: den Prompt zeigt das Skript (B2/B3). */
    expect(SKRIPT).toMatch(/>>> JETZT \$was einfügen \(unsichtbar\), dann Enter: /);
  });

  it("S2: B2/B3 rufen das Skript; es prüft 40 Buchstaben/Ziffern vor dem Schreiben, Modus 600, nie überschreiben", () => {
    expect(B2.trim()).toBe("~/centric-sicherung/geheimnis-anlegen.sh anlegen K");
    expect(B3.trim()).toBe("~/centric-sicherung/geheimnis-anlegen.sh anlegen W");
    expect(SKRIPT).toMatch(/readonly LAENGE=40/);
    expect(SKRIPT).toMatch(/\^\[A-Za-z0-9\]\+\$/);
    expect(SKRIPT).toMatch(/umask 077/);
    expect(SKRIPT).toMatch(/set -o noclobber/);
    expect(SKRIPT).toMatch(/besteht schon — nichts geschrieben/);
    /* Gegenproben K und W ebenfalls über das Skript */
    expect(zeilen.filter((z) => /geheimnis-anlegen\.sh gegenprobe [KW]$/.test(z))).toHaveLength(2);
  });

  it("S3: B4 wiederholungsfest und formatgeprüft; B5 zählt einmal", () => {
    const ID = "AKIA0123456789ABCDEF", GEH = "abcDEF0123456789/+abcDEF0123456789xyz";
    const erst = lauf(B4, `${ID}\n${GEH}\n`);
    expect(erst.aus).toMatch(/GESCHRIEBEN/);
    const env = () => readFileSync(path.join(erst.ort, "widerrufbuch.env"), "utf8");
    expect(env()).toBe(`AWS_ACCESS_KEY_ID=${ID}\nAWS_SECRET_ACCESS_KEY=${GEH}\n`);
    expect(statSync(path.join(erst.ort, "widerrufbuch.env")).mode & 0o777).toBe(0o600);
    const wieder = lauf(B4, `${ID}\n${GEH}\n`, erst.home);
    expect(wieder.aus).toMatch(/SCHON VORHANDEN/);
    expect(env().match(/^AWS_SECRET_ACCESS_KEY=/gm)).toHaveLength(1);
    /* Vorhandene Konfiguration ohne S: angehängt, nichts davor verändert. */
    const h = path.join(tmp, "mitkonf");
    mkdirSync(path.join(h, ".config", "centric-sicherung"), { recursive: true });
    writeFileSync(path.join(h, ".config", "centric-sicherung", "widerrufbuch.env"), "RESTIC_REPOSITORY=s3:x/y\n", { mode: 0o600 });
    expect(lauf(B4, `${ID}\n${GEH}\n`, h).aus).toMatch(/GESCHRIEBEN/);
    expect(readFileSync(path.join(h, ".config", "centric-sicherung", "widerrufbuch.env"), "utf8")).toMatch(/^RESTIC_REPOSITORY=s3:x\/y\nAWS_ACCESS_KEY_ID=/);
    /* Falsches Format: nichts geschrieben. */
    const f = lauf(B4, `kurz\n${GEH}\n`);
    expect(f.aus).toMatch(/ABBRUCH/);
    expect(existsSync(path.join(f.ort, "widerrufbuch.env"))).toBe(false);
    expect(TEIL_B).toMatch(/grep -c '\^AWS_SECRET_ACCESS_KEY=' ~\/\.config\/centric-sicherung\/widerrufbuch\.env/);
    /* W178: keine Zeile in B nennt widerrufbuch.env relativ, B1 wechselt nicht das Verzeichnis. */
    expect(zeilen.filter((z) => /(^|[\s'(])widerrufbuch\.env(?!')/.test(z))).toEqual([]);
    expect(B1).not.toMatch(/\bcd\b/);
  });

  it("S4: B7 Zwischenablage automatisch leeren, Tastaturverlauf", () => {
    const b7 = TEIL_B.slice(TEIL_B.indexOf("**B7"));
    expect(b7).toMatch(/automatische Leeren der Zwischenablage/);
    expect(b7).toMatch(/Gboard/);
    expect(b7).toMatch(/Samsung/);
    expect(b7).not.toMatch(/anderen Text kopieren/);
  });
});
