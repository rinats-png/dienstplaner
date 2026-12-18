/* ==========================================================================
   S-6: deploy/rueckweg-sichern.sh — der Rückwegsatz vor einem Deploy (data, zustand, .env, compose.override.yml)
   verschlüsselt als <name>.vor-<ST>.tar.gpg statt `cp -a`, je mit Gegenprobe (kopien-verschluesseln.sh).

     R1  sichern: vier Kopien (compose.override.yml nur, wenn vorhanden), Modus 600, kein Klartext; Originale unberührt.
     R2  entpacken: alle Teile eines Stempels in ein NEUES Verzeichnis, byte-gleich (Rückweg: entpacken, dann tauschen).
     R3  Fehler: fehlt data, zustand oder .env, oder liegt schon eine Kopie mit dem Stempel vor → Abbruch, von diesem Lauf
         bleibt nichts zurück; Stempel nur JJJJMMTTTHHMMSSZ.
     W51 (S-6 vorbereiten, Betreiberentscheidung 04.12. Nr. 10/11):
     R6  Ablageort des Schlüssels: nie im App-Verzeichnis (--verz) oder im Ablageort (--ziel) — Exit 78, nichts angelegt.
     R7  Ersatz der Klartext-Rückwegkopien: ein vorhandenes `.vor-<ST>/` (cp -a data zustand .env …) wird mit
         `--ziel` unter demselben Stempel verschlüsselt neben das App-Verzeichnis gelegt; der Klartext bleibt unberührt
         (gelöscht wird erst nach Freigabe, Nr. 11). --ziel muss existieren und darf nicht in --verz liegen.
     R8  pruefen: jeder Teil eines Stempels entschlüsselbar, mit --gegen byte-gleich zum Klartextsatz; ändert nichts,
         lässt keine Zwischendateien zurück; fehlender, veränderter oder abweichender Teil → Exit 1.
     R9  entpacken stellt Berechtigungen wieder her (.env 600, Verzeichnisse wie im Original).
     R10 (Opus-Review W51) pruefen legt keinen Klartext ab: gpg -d | tar --compare im Strom (kopien-verschluesseln.sh
         vergleichen), nie `entschluesseln`. Verglichen werden Inhalt, Modus und Eigentümer und die Liste der Einträge;
         ein abweichender Modus oder eine zusätzliche Datei im Klartextsatz ergibt Exit 1, nur die Änderungszeit nicht.
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, statSync, rmSync, existsSync, cpSync, chmodSync, renameSync } from "node:fs";
import { spawnSync, spawn } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";

const SKRIPT = path.resolve("deploy/rueckweg-sichern.sh");
const WERKZEUG = path.resolve("deploy/sicherung/kopien-verschluesseln.sh");
const GEHEIM = "Rueckweg-Klartext-0815";
const ST = "20261203T140000Z";
let tmp, app, schl, temp;
const lauf = (...a) => {
  const r = spawnSync("bash", [SKRIPT, ...a], { encoding: "utf8", env: { ...process.env, CENTRIC_KOPIEN_WERKZEUG: WERKZEUG, TMPDIR: temp } });
  return { code: r.status, aus: `${r.stdout}${r.stderr}` };
};
const baum = (d, pre = "") => {
  const out = {};
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const q = path.join(d, e.name);
    if (e.isDirectory()) Object.assign(out, baum(q, `${pre}${e.name}/`));
    else out[`${pre}${e.name}`] = readFileSync(q).toString("base64");
  }
  return out;
};

beforeEach(() => {
  tmp = mkdtempSync(path.join(tmpdir(), "centric-rueckweg-"));
  app = path.join(tmp, "app");
  temp = path.join(tmp, "tmp");
  mkdirSync(temp);
  mkdirSync(path.join(app, "data", "centric"), { recursive: true });
  mkdirSync(path.join(app, "zustand"), { recursive: true });
  writeFileSync(path.join(app, "data", "centric", "kern-x.json"), JSON.stringify({ nachname: GEHEIM }));
  writeFileSync(path.join(app, "zustand", "epoche.json"), "{\"e\":1}");
  writeFileSync(path.join(app, ".env"), `CENTRIC_PFEFFER=${GEHEIM}\n`, { mode: 0o600 });
  writeFileSync(path.join(app, "compose.override.yml"), "services: {}\n");
  mkdirSync(path.join(tmp, "cfg"), { mode: 0o700 });
  schl = path.join(tmp, "cfg", "kopien.schluessel");
  expect(spawnSync("bash", [WERKZEUG, "schluessel-anlegen", schl]).status).toBe(0);
});
afterEach(() => {
  /* W14 L-1 auch hier: kein GNUPGHOME bleibt liegen, kein gpg-agent läuft weiter. */
  expect(readdirSync(temp)).toEqual([]);
  expect(spawnSync("pgrep", ["-f", temp], { encoding: "utf8" }).stdout.trim()).toBe("");
  rmSync(tmp, { recursive: true, force: true });
});

describe("rueckweg-sichern.sh", { timeout: 120000 }, () => {
  it("R1/R2: vier verschlüsselte Teile, Originale unberührt; entpacken in ein neues Verzeichnis byte-gleich", () => {
    const vorher = baum(app);
    const r = lauf("sichern", "--verz", app, "--schluessel", schl, "--stempel", ST);
    expect(r.code, r.aus).toBe(0);
    const teile = readdirSync(app).filter((n) => n.endsWith(".tar.gpg")).sort();
    expect(teile).toEqual([`.env.vor-${ST}.tar.gpg`, `compose.override.yml.vor-${ST}.tar.gpg`, `data.vor-${ST}.tar.gpg`, `zustand.vor-${ST}.tar.gpg`]);
    for (const t of teile) {
      expect(statSync(path.join(app, t)).mode & 0o777).toBe(0o600);
      expect(readFileSync(path.join(app, t)).includes(Buffer.from(GEHEIM))).toBe(false);
    }
    const nachher = baum(app);
    for (const k of Object.keys(vorher)) expect(nachher[k]).toBe(vorher[k]);
    expect(r.aus).not.toContain(GEHEIM);

    const ziel = path.join(tmp, "rueckweg-neu");
    const e = lauf("entpacken", "--verz", app, "--schluessel", schl, "--stempel", ST, "--nach", ziel);
    expect(e.code, e.aus).toBe(0);
    expect(baum(path.join(ziel, "data"))).toEqual(baum(path.join(app, "data")));
    /* W14 M-1: zustand nie zurücktauschen — nur zum Ansehen, nie unter dem Namen zustand. */
    expect(existsSync(path.join(ziel, "zustand"))).toBe(false);
    expect(baum(path.join(ziel, "zustand.nur-ansehen"))).toEqual(baum(path.join(app, "zustand")));
    expect(readFileSync(path.join(ziel, ".env"), "utf8")).toContain(GEHEIM);
    expect(readFileSync(path.join(ziel, "compose.override.yml"), "utf8")).toBe("services: {}\n");
    /* Nur in ein neues Verzeichnis. */
    expect(lauf("entpacken", "--verz", app, "--schluessel", schl, "--stempel", ST, "--nach", ziel).code).not.toBe(0);
    expect(readdirSync(ziel).filter((n) => n.startsWith("."))).toEqual([".env"]);   // keine .teil-/.unfertig-Reste
  });

  it("R1: ohne compose.override.yml drei Teile", () => {
    rmSync(path.join(app, "compose.override.yml"));
    expect(lauf("sichern", "--verz", app, "--schluessel", schl, "--stempel", ST).code).toBe(0);
    expect(readdirSync(app).filter((n) => n.endsWith(".tar.gpg"))).toHaveLength(3);
    const ziel = path.join(tmp, "ohne-override");
    expect(lauf("entpacken", "--verz", app, "--schluessel", schl, "--stempel", ST, "--nach", ziel).code).toBe(0);
    expect(existsSync(path.join(ziel, "compose.override.yml"))).toBe(false);
  });

  it("R4 (W14 L-1): scheitert ein mittlerer Teil, bleibt von diesem Lauf nichts — auch kein .unfertig-Verzeichnis", () => {
    const gesperrt = path.join(app, "zustand", "gesperrt.json");
    writeFileSync(gesperrt, "{}", { mode: 0o000 });                  // tar kann sie nicht lesen → Teil zustand scheitert
    const r = lauf("sichern", "--verz", app, "--schluessel", schl, "--stempel", ST);
    expect(r.code, r.aus).not.toBe(0);
    expect(readdirSync(app).filter((n) => n.includes(".vor-") || n.startsWith(".unfertig"))).toEqual([]);
    rmSync(gesperrt, { force: true });
    expect(lauf("sichern", "--verz", app, "--schluessel", schl, "--stempel", ST).code).toBe(0);   // Stempel nicht blockiert
  });

  it("R5 (W14 L-1): SIGTERM mitten im Lauf → nichts bleibt, Stempel frei", async () => {
    for (let i = 0; i < 40; i++) writeFileSync(path.join(app, "data", "centric", `f${i}.json`), "x".repeat(20000));
    const kind = spawn("bash", [SKRIPT, "sichern", "--verz", app, "--schluessel", schl, "--stempel", ST],
      { env: { ...process.env, CENTRIC_KOPIEN_WERKZEUG: WERKZEUG, TMPDIR: temp }, stdio: "ignore" });
    const ende = new Promise((ok) => { kind.on("exit", ok); });
    for (let i = 0; i < 200 && !readdirSync(app).some((n) => n.startsWith(".unfertig")); i++) await new Promise((ok) => { setTimeout(ok, 25); });
    expect(readdirSync(app).some((n) => n.startsWith(".unfertig")), "Lauf war beim Kill unterwegs (sonst trivial grün)").toBe(true);   // W14 I-2
    kind.kill("SIGTERM");
    await ende;
    expect(readdirSync(app).filter((n) => n.includes(".vor-") || n.startsWith(".unfertig"))).toEqual([]);
    expect(lauf("sichern", "--verz", app, "--schluessel", schl, "--stempel", ST).code).toBe(0);
  });

  it("Doku (W14 M-1): die Tauschanweisung nennt zustand nicht; nach gescheitertem entpacken verwerfen", () => {
    const kopf = readFileSync(SKRIPT, "utf8").split("\n").filter((z) => /mv .*data\.defekt|tauschen/.test(z));
    const doku = readFileSync(path.resolve("docs/BETRIEB-SICHERUNG.md"), "utf8");
    const tausch = doku.split("\n").filter((z) => /^\s*mv data data\.defekt/.test(z) || /ebenso .*compose\.override/.test(z));
    expect(tausch.length).toBeGreaterThan(0);
    for (const z of [...kopf, ...tausch]) expect(z, z).not.toMatch(/zustand(?!\.nur-ansehen)/);
    expect(doku).toMatch(/zustand wird nie zurückgetauscht/);
    expect(doku).toMatch(/Scheitert `entpacken`, das neue Verzeichnis verwerfen/);
  });

  it("R3: fehlender Pflichtteil, vorhandener Stempel oder ungültiger Stempel → Abbruch ohne Reste", () => {
    rmSync(path.join(app, "zustand"), { recursive: true });
    expect(lauf("sichern", "--verz", app, "--schluessel", schl, "--stempel", ST).code).not.toBe(0);
    expect(readdirSync(app).filter((n) => n.endsWith(".tar.gpg") || n.startsWith(".unfertig"))).toEqual([]);
    mkdirSync(path.join(app, "zustand"));
    writeFileSync(path.join(app, `zustand.vor-${ST}.tar.gpg`), "alt");
    expect(lauf("sichern", "--verz", app, "--schluessel", schl, "--stempel", ST).code).not.toBe(0);
    expect(readdirSync(app).filter((n) => n.endsWith(".tar.gpg"))).toEqual([`zustand.vor-${ST}.tar.gpg`]);
    expect(readFileSync(path.join(app, `zustand.vor-${ST}.tar.gpg`), "utf8")).toBe("alt");
    expect(lauf("sichern", "--verz", app, "--schluessel", schl, "--stempel", "../x").code).toBe(2);
  });
  it("R6: Schlüssel im App-Verzeichnis oder im Ablageort → 78, nichts angelegt", () => {
    const imApp = path.join(app, "kopien.schluessel");
    writeFileSync(imApp, readFileSync(schl), { mode: 0o600 });
    const r = lauf("sichern", "--verz", app, "--schluessel", imApp, "--stempel", ST);
    expect(r.code, r.aus).toBe(78);
    expect(readdirSync(app).filter((n) => n.includes(".vor-") || n.startsWith(".unfertig"))).toEqual([]);
    rmSync(imApp);
    const ablage = path.join(tmp, "ablage");
    mkdirSync(path.join(ablage, "cfg"), { recursive: true, mode: 0o700 });
    const imZiel = path.join(ablage, "cfg", "kopien.schluessel");
    writeFileSync(imZiel, readFileSync(schl), { mode: 0o600 });
    const z = lauf("sichern", "--verz", app, "--ziel", ablage, "--schluessel", imZiel, "--stempel", ST);
    expect(z.code, z.aus).toBe(78);
    expect(readdirSync(ablage)).toEqual(["cfg"]);
  });

  it("R7: Klartextsatz .vor-<ST>/ verschlüsselt ersetzen (--ziel), Klartext unberührt; --ziel geprüft", () => {
    const klar = path.join(app, `.vor-${ST}`);
    mkdirSync(klar, { mode: 0o700 });
    for (const t of ["data", "zustand", ".env", "compose.override.yml"]) cpSync(path.join(app, t), path.join(klar, t), { recursive: true });
    const vorher = baum(klar);
    const r = lauf("sichern", "--verz", klar, "--ziel", app, "--schluessel", schl, "--stempel", ST);
    expect(r.code, r.aus).toBe(0);
    expect(readdirSync(app).filter((n) => n.endsWith(".tar.gpg")).sort())
      .toEqual([`.env.vor-${ST}.tar.gpg`, `compose.override.yml.vor-${ST}.tar.gpg`, `data.vor-${ST}.tar.gpg`, `zustand.vor-${ST}.tar.gpg`]);
    expect(readdirSync(klar).filter((n) => n.endsWith(".tar.gpg") || n.startsWith(".unfertig"))).toEqual([]);
    expect(baum(klar)).toEqual(vorher);
    expect(statSync(klar).mode & 0o777).toBe(0o700);
    const ziel = path.join(tmp, "aus-klartextsatz");
    expect(lauf("entpacken", "--verz", app, "--schluessel", schl, "--stempel", ST, "--nach", ziel).code).toBe(0);
    expect(baum(path.join(ziel, "data"))).toEqual(baum(path.join(klar, "data")));
    expect(baum(path.join(ziel, "zustand.nur-ansehen"))).toEqual(baum(path.join(klar, "zustand")));
    /* --ziel fehlt oder liegt im Quellverzeichnis → Aufruffehler, nichts angelegt. */
    expect(lauf("sichern", "--verz", klar, "--ziel", path.join(tmp, "gibtsnicht"), "--schluessel", schl, "--stempel", "20261203T150000Z").code).toBe(2);
    expect(lauf("sichern", "--verz", app, "--ziel", path.join(app, "data"), "--schluessel", schl, "--stempel", "20261203T150000Z").code).toBe(2);
    expect(readdirSync(path.join(app, "data"))).toEqual(["centric"]);
  });

  it("R8: pruefen — vollständig und entschlüsselbar, mit --gegen byte-gleich; ändert nichts, keine Reste", () => {
    const klar = path.join(tmp, `klar-${ST}`);
    mkdirSync(klar, { mode: 0o700 });
    for (const t of ["data", "zustand", ".env", "compose.override.yml"]) cpSync(path.join(app, t), path.join(klar, t), { recursive: true });
    expect(lauf("sichern", "--verz", app, "--schluessel", schl, "--stempel", ST).code).toBe(0);
    const vorher = baum(app);
    const ok = lauf("pruefen", "--verz", app, "--schluessel", schl, "--stempel", ST, "--gegen", klar);
    expect(ok.code, ok.aus).toBe(0);
    expect(ok.aus).toMatch(/Rückwegsatz 20261203T140000Z geprüft: 4 Teile entschlüsselbar, gleich in Inhalt, Modus und Eigentümer/);
    expect(ok.aus).not.toContain(GEHEIM);
    expect(lauf("pruefen", "--verz", app, "--schluessel", schl, "--stempel", ST).code).toBe(0);
    expect(baum(app)).toEqual(vorher);
    expect(readdirSync(app).filter((n) => n.startsWith(".pruef") || n.startsWith(".unfertig"))).toEqual([]);

    /* abweichender Klartext (Ersatz wäre nicht gleichwertig) → 1 */
    writeFileSync(path.join(klar, "zustand", "epoche.json"), "{\"e\":2}");
    const ab = lauf("pruefen", "--verz", app, "--schluessel", schl, "--stempel", ST, "--gegen", klar);
    expect(ab.code, ab.aus).toBe(1);
    expect(ab.aus).toMatch(/zustand.*weicht ab/);
    /* veränderte Kopie → 1 */
    const z = path.join(app, `zustand.vor-${ST}.tar.gpg`);
    const roh = readFileSync(z); roh[roh.length - 30] ^= 0xff; writeFileSync(z, roh);
    expect(lauf("pruefen", "--verz", app, "--schluessel", schl, "--stempel", ST).code).toBe(1);
    /* fehlender Pflichtteil → 1 */
    renameSync(path.join(app, `.env.vor-${ST}.tar.gpg`), path.join(tmp, "env-weg"));
    const f = lauf("pruefen", "--verz", app, "--schluessel", schl, "--stempel", ST);
    expect(f.code).toBe(1);
    expect(f.aus).toMatch(/Teil fehlt/);
  });

  it("R10: pruefen vergleicht im Strom (kein entschluesseln), auch Modus und Eintragsliste", () => {
    const klar = path.join(tmp, `klar-${ST}`);
    mkdirSync(klar, { mode: 0o700 });
    for (const t of ["data", "zustand", ".env", "compose.override.yml"]) cpSync(path.join(app, t), path.join(klar, t), { recursive: true, preserveTimestamps: false });
    expect(lauf("sichern", "--verz", app, "--schluessel", schl, "--stempel", ST).code).toBe(0);
    /* Werkzeug-Hülle: protokolliert die Unterbefehle, die rueckweg-sichern aufruft. */
    const protokoll = path.join(tmp, "aufrufe.txt");
    const huelle = path.join(tmp, "huelle.sh");
    writeFileSync(huelle, `#!/usr/bin/env bash\nprintf '%s\\n' "$1" >> "${protokoll}"\nexec bash "${WERKZEUG}" "$@"\n`, { mode: 0o700 });
    const mitHuelle = (...a) => {
      const r = spawnSync("bash", [SKRIPT, ...a], { encoding: "utf8", env: { ...process.env, CENTRIC_KOPIEN_WERKZEUG: huelle, TMPDIR: temp } });
      return { code: r.status, aus: `${r.stdout}${r.stderr}` };
    };
    const ok = mitHuelle("pruefen", "--verz", app, "--schluessel", schl, "--stempel", ST, "--gegen", klar);
    expect(ok.code, ok.aus).toBe(0);                                    // nur die Änderungszeit weicht ab
    expect(ok.aus).toMatch(/4 Teile entschlüsselbar, gleich in Inhalt, Modus und Eigentümer/);
    const aufrufe = readFileSync(protokoll, "utf8").trim().split("\n");
    expect(aufrufe).toContain("vergleichen");
    expect(aufrufe).not.toContain("entschluesseln");
    expect(mitHuelle("pruefen", "--verz", app, "--schluessel", schl, "--stempel", ST).code).toBe(0);
    expect(readFileSync(protokoll, "utf8")).not.toContain("entschluesseln");
    /* Modus weicht ab → 1 */
    chmodSync(path.join(klar, ".env"), 0o644);
    const m = lauf("pruefen", "--verz", app, "--schluessel", schl, "--stempel", ST, "--gegen", klar);
    expect(m.code, m.aus).toBe(1);
    expect(m.aus).toMatch(/\.env weicht ab/);
    chmodSync(path.join(klar, ".env"), 0o600);
    expect(lauf("pruefen", "--verz", app, "--schluessel", schl, "--stempel", ST, "--gegen", klar).code).toBe(0);
    /* zusätzliche Datei im Klartextsatz → 1 */
    writeFileSync(path.join(klar, "data", "centric", "nachher.json"), "{}");
    const z = lauf("pruefen", "--verz", app, "--schluessel", schl, "--stempel", ST, "--gegen", klar);
    expect(z.code, z.aus).toBe(1);
    expect(z.aus).toMatch(/data weicht ab/);
    expect(z.aus).not.toContain(GEHEIM);
  });

  it("R9: entpacken stellt Berechtigungen wieder her (.env 600, Verzeichnisse wie im Original)", () => {
    chmodSync(path.join(app, "data"), 0o700);
    chmodSync(path.join(app, "zustand"), 0o700);
    expect(lauf("sichern", "--verz", app, "--schluessel", schl, "--stempel", ST).code).toBe(0);
    const ziel = path.join(tmp, "rechte");
    expect(lauf("entpacken", "--verz", app, "--schluessel", schl, "--stempel", ST, "--nach", ziel).code).toBe(0);
    expect(statSync(ziel).mode & 0o777).toBe(0o700);
    expect(statSync(path.join(ziel, ".env")).mode & 0o777).toBe(0o600);
    expect(statSync(path.join(ziel, "data")).mode & 0o777).toBe(0o700);
    expect(statSync(path.join(ziel, "zustand.nur-ansehen")).mode & 0o777).toBe(0o700);
    expect(statSync(path.join(ziel, "data")).uid).toBe(process.getuid?.());
  });
});
