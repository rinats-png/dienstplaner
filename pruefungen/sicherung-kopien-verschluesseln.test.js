// zeit-ok: Dateialter gegen die echte Uhr des Shell-Skripts (find -mmin/-mtime), eine Fake-Uhr in Node erreicht es nicht.
/* ==========================================================================
   S-6 (Betreiberentscheidung Datensicherung 2026-12-03): lokale Sicherungskopien und Rückwegkopien verschlüsselt,
   Schlüssel getrennt vom Inhalt (~/.config/centric-sicherung, Modus 600). deploy/sicherung/kopien-verschluesseln.sh.

     K1  Schlüssel: anlegen mit 600, nie überschreiben; Modus ≠ 600/400 oder fremder Besitzer → 78.
     K2  Verschlüsseln (Verzeichnis oder Datei) → <ziel>.tar.gpg mit 600; im Ergebnis kein Klartext; nur nach
         bestandener Gegenprobe (Entschlüsseln und Liste vergleichen) an seinem Platz; nie über ein vorhandenes Ziel.
     K3  Probe-Restore auf einer Kopie: entschlüsseln in ein neues, leeres Verzeichnis → byte-gleich.
     K4  Falscher Schlüssel oder veränderte Datei → Fehler, nichts entpackt.
     K5  Schlüssel liegt nie in Quelle oder Ziel; kein Geheimnis auf der Kommandozeile; keine Restdateien bei Fehlern.
     K6  Aufräumen (Rückwegkopien): Vorschau ist die Vorgabe; nur mit --ausfuehren; die jüngsten N bleiben immer,
         sonst fällt, was älter als D Tage ist; nur verschlüsselte Kopien des Musters.
     K7  sicherung-ausser-haus.sh: LOKAL_VERSCHLUESSELN=ja verschlüsselt die neue lokale Kopie nach dem restic-Lauf und
         entfernt dann ihren Klartext; Vorgabe nein (heutiges Verhalten); Altkopien bleiben bis zur Freigabe.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm, mkdir, writeFile, readFile, readdir, stat, chmod } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";

const SKRIPT = path.resolve("deploy/sicherung/kopien-verschluesseln.sh");
const GEHEIM = "Klartext-Marke-Personalnummer-4711";
let wurzel, konfig, temp, schluessel;
/* W14 L-1/I-2: jeder Lauf mit eigenem TMPDIR — danach leer, kein gpg-agent mehr. */
const lauf = (...args) => {
  const r = spawnSync("bash", [SKRIPT, ...args], { encoding: "utf8", env: { ...process.env, LC_ALL: "C", TMPDIR: temp } });
  return { code: r.status, aus: `${r.stdout}${r.stderr}` };
};
const quelle = async (name) => {
  const q = path.join(wurzel, name);
  await mkdir(path.join(q, "centric", "unter"), { recursive: true });
  await writeFile(path.join(q, "centric", "kern-raum.json"), JSON.stringify({ personen: [{ nachname: GEHEIM }] }));
  await writeFile(path.join(q, "centric", "unter", "b.bin"), Buffer.from([0, 1, 2, 255]));
  await writeFile(path.join(q, "FERTIG"), "ok\n");
  return q;
};
const baum = async (d, pre = "") => {
  const out = {};
  for (const e of await readdir(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) Object.assign(out, await baum(p, `${pre}${e.name}/`));
    else out[`${pre}${e.name}`] = (await readFile(p)).toString("base64");
  }
  return out;
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-kopien-"));
  konfig = await mkdtemp(path.join(tmpdir(), "centric-kopien-konfig-"));     // I-1: Schlüssel außerhalb jedes Zielverzeichnisses
  temp = await mkdtemp(path.join(tmpdir(), "centric-kopien-tmp-"));
  await mkdir(path.join(konfig, "config"), { mode: 0o700 });
  schluessel = path.join(konfig, "config", "kopien.schluessel");
});
afterEach(async () => {
  expect(await readdir(temp), "TMPDIR nach dem Lauf leer (L-1)").toEqual([]);
  const agent = spawnSync("pgrep", ["-f", temp], { encoding: "utf8" });
  expect(agent.stdout.trim(), "kein gpg-agent mehr (L-1)").toBe("");
});
afterAll(async () => { for (const d of [wurzel, konfig, temp]) await rm(d, { recursive: true, force: true }); });

describe("K1 — Schlüssel", () => {
  it("anlegen mit 600, nie überschreiben; falscher Modus → 78", async () => {
    expect(lauf("schluessel-anlegen", schluessel).code).toBe(0);
    expect((await stat(schluessel)).mode & 0o777).toBe(0o600);
    expect((await readFile(schluessel, "utf8")).trim().length).toBeGreaterThanOrEqual(43);
    const vorher = await readFile(schluessel, "utf8");
    expect(lauf("schluessel-anlegen", schluessel).code).not.toBe(0);
    expect(await readFile(schluessel, "utf8")).toBe(vorher);
    const offen = path.join(konfig, "config", "offen.schluessel");
    await writeFile(offen, "x".repeat(64), { mode: 0o644 });
    await chmod(offen, 0o644);   // writeFile maskiert den Modus mit der umask (0077 → 0600); der offene Modus ist hier Prüfgegenstand
    const q = await quelle("q-modus");
    expect(lauf("verschluesseln", "--schluessel", offen, q, path.join(wurzel, "m.tar.gpg")).code).toBe(78);
  });
});

describe("K2–K5 — verschlüsseln, Probe-Restore, Manipulation", () => {
  it("Verzeichnis → .tar.gpg (600, ohne Klartext); Probe-Restore byte-gleich", async () => {
    const q = await quelle("data.vor-deploy-20261203T120000Z");
    const ziel = path.join(wurzel, "data.vor-deploy-20261203T120000Z.tar.gpg");
    const r = lauf("verschluesseln", "--schluessel", schluessel, q, ziel);
    expect(r.code, r.aus).toBe(0);
    expect((await stat(ziel)).mode & 0o777).toBe(0o600);
    expect((await readFile(ziel)).includes(Buffer.from(GEHEIM))).toBe(false);
    expect(r.aus).not.toContain(GEHEIM);
    const zurueck = path.join(wurzel, "probe-1");
    const e = lauf("entschluesseln", "--schluessel", schluessel, ziel, zurueck);
    expect(e.code, e.aus).toBe(0);
    expect(await baum(path.join(zurueck, "data.vor-deploy-20261203T120000Z"))).toEqual(await baum(q));
    expect(lauf("pruefen", "--schluessel", schluessel, ziel).code).toBe(0);
    /* Die Quelle bleibt (Altkopien erst nach Freigabe entfernen); nie über ein vorhandenes Ziel. */
    expect((await readdir(q)).length).toBeGreaterThan(0);
    expect(lauf("verschluesseln", "--schluessel", schluessel, q, ziel).code).not.toBe(0);
    /* Entschlüsseln nur in ein neues Verzeichnis. */
    expect(lauf("entschluesseln", "--schluessel", schluessel, ziel, zurueck).code).not.toBe(0);
  });

  it("einzelne Datei (.env-Rückweg) ebenso", async () => {
    const d = path.join(wurzel, "env.vor-deploy-20261203T120000Z");
    await writeFile(d, `CENTRIC_PFEFFER=${GEHEIM}\n`, { mode: 0o600 });
    const ziel = `${d}.tar.gpg`;
    expect(lauf("verschluesseln", "--schluessel", schluessel, d, ziel).code).toBe(0);
    expect((await readFile(ziel)).includes(Buffer.from(GEHEIM))).toBe(false);
    const z = path.join(wurzel, "probe-env");
    expect(lauf("entschluesseln", "--schluessel", schluessel, ziel, z).code).toBe(0);
    expect(await readFile(path.join(z, path.basename(d)), "utf8")).toContain(GEHEIM);
  });

  it("falscher Schlüssel oder veränderte Datei → Fehler, nichts entpackt, keine Restdateien", async () => {
    const q = await quelle("q-manip");
    const ziel = path.join(wurzel, "manip.tar.gpg");
    expect(lauf("verschluesseln", "--schluessel", schluessel, q, ziel).code).toBe(0);
    const anders = path.join(konfig, "config", "anders.schluessel");
    expect(lauf("schluessel-anlegen", anders).code).toBe(0);
    const z1 = path.join(wurzel, "probe-falsch");
    expect(lauf("entschluesseln", "--schluessel", anders, ziel, z1).code).not.toBe(0);
    expect(await readdir(z1).catch(() => [])).toEqual([]);
    const roh = await readFile(ziel);
    roh[Math.floor(roh.length / 2)] ^= 0xff;
    const kaputt = path.join(wurzel, "kaputt.tar.gpg");
    await writeFile(kaputt, roh, { mode: 0o600 });
    const z2 = path.join(wurzel, "probe-kaputt");
    expect(lauf("entschluesseln", "--schluessel", schluessel, kaputt, z2).code).not.toBe(0);
    expect(await readdir(z2).catch(() => [])).toEqual([]);
    expect(lauf("pruefen", "--schluessel", schluessel, kaputt).code).not.toBe(0);
    expect((await readdir(wurzel)).filter((n) => n.includes(".unfertig"))).toEqual([]);
  });

  it("Schlüssel nie in Quelle oder Zielverzeichnis; kein Geheimnis als Argument", async () => {
    const q = await quelle("q-schl");
    await mkdir(path.join(q, "cfg"), { recursive: true });
    const drin = path.join(q, "cfg", "k.schluessel");
    expect(lauf("schluessel-anlegen", drin).code).toBe(0);
    expect(lauf("verschluesseln", "--schluessel", drin, q, path.join(wurzel, "s.tar.gpg")).code).toBe(78);
    const zielVerz = path.join(wurzel, "zv");
    await mkdir(zielVerz);
    const k2 = path.join(zielVerz, "k.schluessel");
    expect(lauf("schluessel-anlegen", k2).code).toBe(0);
    expect(lauf("verschluesseln", "--schluessel", k2, await quelle("q-schl2"), path.join(zielVerz, "s.tar.gpg")).code).toBe(78);
    /* I-1: auch in einem Unterverzeichnis des Zielverzeichnisses nicht. */
    await mkdir(path.join(zielVerz, "tief"), { mode: 0o700 });
    const k3 = path.join(zielVerz, "tief", "k.schluessel");
    expect(lauf("schluessel-anlegen", k3).code).toBe(0);
    expect(lauf("verschluesseln", "--schluessel", k3, await quelle("q-schl3"), path.join(zielVerz, "s3.tar.gpg")).code).toBe(78);
    const text = await readFile(SKRIPT, "utf8");
    expect(text).toMatch(/--passphrase-file/);
    expect(text).not.toMatch(/--passphrase[ =]"?\$/);
    expect(text).toMatch(/GNUPGHOME=/);                                // nie ~/.gnupg des Benutzers
    expect(text).toMatch(/--no-symkey-cache/);                         // kein Zwischenspeichern im Agenten
    expect(text).toMatch(/--cipher-algo AES256 --s2k-mode 3 --s2k-digest-algo SHA512 --s2k-count 65011712/);
    expect(text).toMatch(/mktemp -d "\$zielverz\/\.unfertig-XXXXXX"/);   // Zwischendateien nur in 0700-Verzeichnissen
    expect(text).toMatch(/mv -nT -- "\$zwischen" "\$ziel"/);              // L-2
    expect(text).toMatch(/\[\[ -f "\$ziel" && ! -L "\$ziel" \]\]/);
    /* I-2: der Klartext beim Entschlüsseln liegt neben dem Ziel (Sicherungsvolumen), nicht in TMPDIR. */
    expect(text).toMatch(/mktemp -d "\$\(dirname "\$ziel"\)\/\.unfertig-XXXXXX"/);
  });
});

describe("K6 — Aufräumen der Rückwegkopien", () => {
  it("Vorschau ist Vorgabe; --ausfuehren: jüngste N bleiben, Ältere als D Tage fallen; nur .tar.gpg des Musters", async () => {
    const v = path.join(wurzel, "rueckwege");
    await mkdir(v);
    const jetzt = Date.now();
    const namen = [];
    for (const [i, tage] of [[1, 1], [2, 5], [3, 20], [4, 40], [5, 90]]) {
      const n = `data.vor-deploy-2026120${i}T000000Z.tar.gpg`;
      namen.push(n);
      await writeFile(path.join(v, n), "x", { mode: 0o600 });
      const t = new Date(jetzt - tage * 86400000);
      spawnSync("touch", ["-d", t.toISOString(), path.join(v, n)]);
    }
    await writeFile(path.join(v, "data.vor-alt-klartext"), "x");
    spawnSync("touch", ["-d", new Date(jetzt - 200 * 86400000).toISOString(), path.join(v, "data.vor-alt-klartext")]);
    await writeFile(path.join(v, "anderes.tar.gpg"), "x");
    spawnSync("touch", ["-d", new Date(jetzt - 200 * 86400000).toISOString(), path.join(v, "anderes.tar.gpg")]);

    const vor = lauf("aufraeumen", "--verzeichnis", v, "--muster", "data.vor-*.tar.gpg", "--behalten", "2", "--hoechstalter-tage", "14");
    expect(vor.code, vor.aus).toBe(0);
    expect(vor.aus).toMatch(/Vorschau/);
    expect((await readdir(v)).length).toBe(7);
    for (const n of [namen[2], namen[3], namen[4]]) expect(vor.aus).toContain(n);

    const aus = lauf("aufraeumen", "--verzeichnis", v, "--muster", "data.vor-*.tar.gpg", "--behalten", "2", "--hoechstalter-tage", "14", "--ausfuehren");
    expect(aus.code, aus.aus).toBe(0);
    expect((await readdir(v)).sort()).toEqual([namen[0], namen[1], "anderes.tar.gpg", "data.vor-alt-klartext"].sort());
    /* Die jüngsten N bleiben auch dann, wenn sie älter als D sind. */
    const v2 = path.join(wurzel, "rueckwege2");
    await mkdir(v2);
    for (const i of [1, 2, 3]) {
      const p = path.join(v2, `env.vor-deploy-${i}.tar.gpg`);
      await writeFile(p, "x");
      spawnSync("touch", ["-d", new Date(jetzt - (100 + i) * 86400000).toISOString(), p]);
    }
    lauf("aufraeumen", "--verzeichnis", v2, "--muster", "env.vor-*.tar.gpg", "--behalten", "2", "--hoechstalter-tage", "14", "--ausfuehren");
    expect((await readdir(v2)).sort()).toEqual(["env.vor-deploy-1.tar.gpg", "env.vor-deploy-2.tar.gpg"]);
    expect(lauf("aufraeumen", "--verzeichnis", v2, "--muster", "*", "--behalten", "0", "--hoechstalter-tage", "14").code).toBe(78);
    /* L-3: Namen mit Zeilenumbruch → Abbruch, nichts entfernt. */
    const v3 = path.join(wurzel, "rueckwege3");
    await mkdir(v3);
    for (const n of ["data.vor-a.tar.gpg", "data.vor-b.tar.gpg", "data.vor-c\nx.tar.gpg", "data.vor-d.tar.gpg"]) {
      await writeFile(path.join(v3, n), "x");
      spawnSync("touch", ["-d", new Date(jetzt - 100 * 86400000).toISOString(), path.join(v3, n)]);
    }
    const nl = lauf("aufraeumen", "--verzeichnis", v3, "--muster", "data.vor-*.tar.gpg", "--behalten", "1", "--hoechstalter-tage", "14", "--ausfuehren");
    expect(nl.code).not.toBe(0);
    expect(nl.aus).toMatch(/Zeilenumbruch/);
    expect((await readdir(v3)).length).toBe(4);
  });

  it("K6b (W13 K-2): --juengste-hoechstens-tage X — hartes Höchstalter auch für die N neuesten; nur die jüngste bis X Tage", async () => {
    const jetzt = Date.now();
    const anlegen = async (verz, alter) => {
      await mkdir(verz);
      const namen = [];
      for (const [i, tage] of alter.entries()) {
        const n = `data.vor-${i}.tar.gpg`;
        namen.push(n);
        await writeFile(path.join(verz, n), "x");
        spawnSync("touch", ["-d", new Date(jetzt - tage * 86400000).toISOString(), path.join(verz, n)]);
      }
      return namen;
    };
    const hart = (verz, x, ...mehr) => lauf("aufraeumen", "--verzeichnis", verz, "--muster", "data.vor-*.tar.gpg", "--behalten", "3",
      "--hoechstalter-tage", "14", "--juengste-hoechstens-tage", x, ...mehr);
    /* Drei Kopien, alle unter den N=3 neuesten: 10, 20, 30 Tage. Hart: 20 und 30 fallen (älter als D), 10 bleibt. */
    const a = path.join(wurzel, "hart-a");
    const na = await anlegen(a, [10, 20, 30]);
    const vor = hart(a, "21");
    expect(vor.code, vor.aus).toBe(0);
    expect((await readdir(a)).length).toBe(3);                           // Vorschau ändert nichts
    expect(hart(a, "21", "--ausfuehren").code).toBe(0);
    expect(await readdir(a)).toEqual([na[0]]);
    /* Nur noch alte Kopien (18, 25 Tage): die jüngste bleibt, solange sie höchstens X alt ist … */
    const b = path.join(wurzel, "hart-b");
    const nb = await anlegen(b, [18, 25]);
    expect(hart(b, "21", "--ausfuehren").code).toBe(0);
    expect(await readdir(b)).toEqual([nb[0]]);
    /* … danach fällt auch sie. */
    const c = path.join(wurzel, "hart-c");
    await anlegen(c, [22, 25]);
    expect(hart(c, "21", "--ausfuehren").code).toBe(0);
    expect(await readdir(c)).toEqual([]);
    /* Mehr als N junge Kopien: auch hart höchstens N. */
    const d = path.join(wurzel, "hart-d");
    const nd = await anlegen(d, [1, 2, 3, 4]);
    expect(hart(d, "21", "--ausfuehren").code).toBe(0);
    expect((await readdir(d)).sort()).toEqual(nd.slice(0, 3).sort());
    /* X < D, kein Wert oder über drei Ziffern → 78. */
    for (const x of ["13", "0", "x", "1000"]) expect(hart(d, x).code, x).toBe(78);
  });
});

describe("K7 — Einbindung in sicherung-ausser-haus.sh", () => {
  it("Schalter LOKAL_VERSCHLUESSELN (Vorgabe nein), nach restic und vor dem Ausdünnen, Klartext erst nach Gegenprobe weg", async () => {
    const s = await readFile("deploy/sicherung/sicherung-ausser-haus.sh", "utf8");
    const g = await readFile("deploy/sicherung/gemeinsam.sh", "utf8");
    expect(g).toMatch(/LOKAL_VERSCHLUESSELN\|KOPIEN_SCHLUESSEL/);
    expect(g).toMatch(/LOKAL_VERSCHLUESSELN:=nein/);
    const i = s.indexOf('SCHRITT="lokal-verschluesseln"');
    expect(i).toBeGreaterThan(s.indexOf('SCHRITT="restic-check"'));
    expect(i).toBeLessThan(s.indexOf('SCHRITT="lokal-ausduennen"'));
    expect(s).toMatch(/kopien-verschluesseln\.sh" verschluesseln --schluessel "\$KOPIEN_SCHLUESSEL"/);
    /* Verschlüsselte Kopien werden wie die Verzeichnisse auf LOKAL_BEHALTEN ausgedünnt. */
    expect(s).toMatch(/centric-sicherung-\*\.tar\.gpg/);
    await chmod(SKRIPT, 0o755).catch(() => {});
  });
  it("K8 (W14 L-2): schluessel-pruefen — Modus, Eigentümer, Länge, Lage zum Zielverzeichnis, gpg; ändert nichts", async () => {
    expect(lauf("schluessel-pruefen", "--schluessel", schluessel, "--ziel", wurzel).code).toBe(0);
    const offen = path.join(konfig, "config", "k8-offen.schluessel");
    expect(lauf("schluessel-anlegen", offen).code).toBe(0);
    await chmod(offen, 0o644);
    expect(lauf("schluessel-pruefen", "--schluessel", offen, "--ziel", wurzel).code).toBe(78);
    const zv = path.join(wurzel, "k8-ziel");
    await mkdir(zv, { mode: 0o700 });
    const drin = path.join(zv, "k.schluessel");
    expect(lauf("schluessel-anlegen", drin).code).toBe(0);
    expect(lauf("schluessel-pruefen", "--schluessel", drin, "--ziel", zv).code).toBe(78);
    expect(lauf("schluessel-pruefen", "--schluessel", path.join(konfig, "fehlt"), "--ziel", wurzel).code).toBe(78);
  });
});
