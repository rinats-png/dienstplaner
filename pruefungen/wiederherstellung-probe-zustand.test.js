/* ==========================================================================
   WIEDERHERSTELLUNGSPROBE — eigenes, leeres Zustandsverzeichnis (WP-04)

   Befund (Koordinator, VPS, 2026-12-04 01:11 UTC): Die Probe scheiterte in
   Schritt `probe-container`. Restore und Manifest-Abgleich sauber, aber der
   Probecontainer (--read-only, nur /data und /hilfen eingebunden) meldete
   „KRITISCH Zustandsverzeichnis: … fehlt und lässt sich nicht anlegen“ und
   /gesund 503: Ohne CENTRIC_ZUSTAND gilt `${CENTRIC_DATEN}-zustand`, also
   /data-zustand im schreibgeschützten Wurzeldateisystem. Seit ad1aa526 ist
   das zu Recht kritisch (ohne Zustand gilt kein Zugang) — die Probe muss
   dem Container also ein eigenes Zustandsverzeichnis geben.

   Leitlinie: Die Probe liest und schreibt NIE das echte zustand/ (und spielt
   nie etwas dorthin zurück). Sie bekommt ein leeres, neues Verzeichnis unter
   ihrem Arbeitsordner, das beim Aufräumen mit verschwindet.

   Zugesagt wird hier:
     1. Vertrag des Skripts: Zustandsziel unter $ARBEIT (Modus 700), als
        /zustand eingebunden, CENTRIC_ZUSTAND=/zustand; der Container bleibt
        ohne Netz, read-only, cap-drop ALL; kein Bezug auf CENTRIC_ZUSTAND_PFAD.
     2. Verhalten: Der `docker run` der Probe wird aus dem Skript gelesen und
        mit dem echten server.mjs nachgestellt (Wurzel schreibgeschützt, nur
        die eingebundenen Ordner beschreibbar), auf Daten, die über das echte
        Werkzeug gesichert und in ein leeres Ziel zurückgespielt wurden.
        Erwartet: /gesund 200 („zustand“ ok), Bestände lesbar, das echte
        Zustandsverzeichnis der Quelle bleibt unverändert. Gegenprobe ohne
        Zustandseinbindung: 503 — genau der Befund vom VPS.

   Der echte Lauf mit Docker und restic steht in deploy/sicherung/ci/ende-zu-ende.sh (T5/T6, CI betrieb-sicherung.yml).

   Aufruf: npx vitest run pruefungen/wiederherstellung-probe-zustand.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { aufbauen } from "./hilfen/szenario.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKRIPT = readFileSync(path.join(WURZEL, "deploy", "sicherung", "wiederherstellung-probe.sh"), "utf8");
const LIMIT = 120000;
/* Als root greift chmod nicht (root darf trotzdem schreiben): die Nachstellung des schreibgeschützten Wurzelsystems
   wäre wirkungslos. Windows kennt die Modusbits nicht. */
const ohneModus = process.platform === "win32" || (typeof process.getuid === "function" && process.getuid() === 0);

/** Der `docker run` des Probe-Containers: von `docker_lauf run` bis zum Bild. */
function probeLauf() {
  const m = SKRIPT.match(/docker_lauf run -d --name "\$PROBE_NAME"[\s\S]*?"\$CENTRIC_PROD_IMAGE"/);
  expect(m, "docker run des Probe-Containers im Skript").not.toBeNull();
  const text = /** @type {RegExpMatchArray} */ (m)[0];
  const einbindungen = [...text.matchAll(/-v "\$([A-Z_]+):(\/[a-z]+)(:ro)?"/g)]
    .map(([, quelle, ziel, ro]) => ({ quelle, ziel, ro: !!ro }));
  const umgebung = Object.fromEntries([...text.matchAll(/(?:^|\s)-e ([A-Z_]+)=(\S+)/g)].map(([, n, w]) => [n, w]));
  return { text, einbindungen, umgebung };
}

describe("Vertrag: die Probe bekommt ein eigenes, leeres Zustandsverzeichnis", () => {
  it("Zustandsziel unter $ARBEIT, Modus 700, beim Anlegen leer", () => {
    expect(SKRIPT).toMatch(/^ZUSTAND_ZIEL="\$ARBEIT\/zustand"$/m);
    const anlegen = SKRIPT.split("\n").find((z) => /^mkdir -m 700 .*"\$ZUSTAND_ZIEL"/.test(z));
    expect(anlegen, "mkdir -m 700 … \"$ZUSTAND_ZIEL\"").toBeTruthy();
    /* Aufräumen entfernt $ARBEIT ganz — und damit das Zustandsziel. */
    expect(SKRIPT).toMatch(/aufraeumen\(\) \{[\s\S]*?rm -rf -- "\$ARBEIT"[\s\S]*?\n\}/);
  });

  it("docker run: /zustand eingebunden (beschreibbar), CENTRIC_ZUSTAND=/zustand, Härtung unverändert", () => {
    const { text, einbindungen, umgebung } = probeLauf();
    expect(einbindungen).toContainEqual({ quelle: "ZUSTAND_ZIEL", ziel: "/zustand", ro: false });
    expect(umgebung.CENTRIC_ZUSTAND).toBe("/zustand");
    expect(einbindungen).toContainEqual({ quelle: "DATEN_ZIEL", ziel: "/data", ro: false });
    for (const h of ["--network none", "--read-only", "--cap-drop ALL", "--security-opt no-new-privileges:true"])
      expect(text, h).toContain(h);
    /* Nur Arbeitsordner und Hilfen, nie etwas vom Dienst. */
    for (const e of einbindungen) expect(["DATEN_ZIEL", "ZUSTAND_ZIEL", "HILFEN_VERZ"]).toContain(e.quelle);
  });

  it("die Probe kennt das echte Zustandsverzeichnis nicht (weder lesen noch schreiben)", () => {
    expect(SKRIPT).not.toMatch(/CENTRIC_ZUSTAND_PFAD/);
    expect(SKRIPT).not.toMatch(/schluessel-erneuern|--zustand\b/);
  });
});

/* ---------------------------------------------------------------------------------------------------------------- */

const freierPort = () => new Promise((ok, nein) => {
  const s = createServer(); s.once("error", nein);
  s.listen(0, "127.0.0.1", () => { const { port } = /** @type {any} */ (s.address()); s.close(() => ok(port)); });
});

/** Inhalt eines Ordners als Prüfsumme (Pfade und Bytes), um „unverändert“ zu belegen. */
async function abdruck(verz) {
  const h = createHash("sha256");
  const gehen = async (d, rel) => {
    for (const e of (await readdir(d, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { h.update(`d:${rel}${e.name}\n`); await gehen(p, `${rel}${e.name}/`); }
      else { h.update(`f:${rel}${e.name}\n`); h.update(await readFile(p)); }
    }
  };
  await gehen(verz, "");
  return h.digest("hex");
}

describe.skipIf(ohneModus)("Verhalten: Probe-Container mit echtem server.mjs nachgestellt", () => {
  let Z, T, STATIK, sicherung, quelleZustand, abdruckVorher;
  const PFEFFER = "pfeffer-nur-zum-pruefen-0123456789"; // = szenario.mjs

  beforeAll(async () => {
    /* Quelle wie in Produktion: Konto, Betrieb, Sicherungsschlüssel (also Schlüsselepoche und Widerrufbücher im
       ECHTEN Zustandsverzeichnis `${quelle}-zustand`). */
    Z = await aufbauen("probezustand");
    const b = await Z.arbeitsbereich("probe");
    const a = await Z.bearer(Z.daten, "/api/sicherungsschluessel", b.token, { methode: "POST", rumpf: {} });
    expect(a.status, JSON.stringify(a.daten)).toBe(200);
    quelleZustand = `${Z.wurzel}-zustand`;
    expect((await readdir(quelleZustand)).length, "die Quelle hat einen echten Zustand").toBeGreaterThan(0);
    abdruckVorher = await abdruck(quelleZustand);

    T = await mkdtemp(path.join(tmpdir(), "centric-probezustand-"));
    STATIK = path.join(T, "statik");
    await mkdir(STATIK);
    const W = await import("../werkzeug/ablage-sicherung.mjs");
    sicherung = (await W.sichern({ quelle: Z.wurzel, ziel: path.join(T, "sicherungen") })).pfad;
  }, LIMIT);

  afterAll(async () => {
    if (T) {
      for (const d of await readdir(T)) await chmod(path.join(T, d), 0o700).catch(() => {});
      await rm(T, { recursive: true, force: true });
    }
    await Z?.abbauen();
  });

  /**
   * Eine Probe wie im Skript: Arbeitsordner, leeres Datenziel (Werkzeug spielt zurück, ohne --zustand), leeres
   * Zustandsziel, dann der Server mit genau den Einbindungen und der Umgebung aus dem `docker run` des Skripts.
   * Das Wurzeldateisystem des Containers (`--read-only`) ist ein schreibgeschützter Ordner: Was nicht eingebunden
   * ist, ist dort nicht anlegbar — so auch der Vorgabeort `${CENTRIC_DATEN}-zustand`.
   * @param {{lauf: ReturnType<typeof probeLauf>}} o
   */
  async function probe({ lauf }) {
    const arbeit = await mkdtemp(path.join(T, "probe-"));
    const ziele = { DATEN_ZIEL: path.join(arbeit, "daten"), ZUSTAND_ZIEL: path.join(arbeit, "zustand"),
      HILFEN_VERZ: path.join(WURZEL, "deploy", "sicherung", "hilfen") };
    await mkdir(ziele.DATEN_ZIEL, { mode: 0o700 });
    await mkdir(ziele.ZUSTAND_ZIEL, { mode: 0o700 });
    const W = await import("../werkzeug/ablage-sicherung.mjs");
    await W.wiederherstellen({ sicherung, ziel: ziele.DATEN_ZIEL, serverPruefen: false });

    /* Container-Pfad → Host-Pfad. Nicht eingebunden: unter der schreibgeschützten Wurzel. */
    const wurzelRo = path.join(arbeit, "wurzel");
    await mkdir(wurzelRo);
    const einb = lauf.einbindungen.map((e) => {
      expect(ziele, `unbekannte Einbindung $${e.quelle}`).toHaveProperty(e.quelle);
      return { ...e, host: ziele[e.quelle] };
    });
    const host = (p) => {
      const e = einb.find((x) => p === x.ziel || p.startsWith(`${x.ziel}/`));
      return e ? path.join(e.host, p.slice(e.ziel.length)) : path.join(wurzelRo, p);
    };
    const daten = host("/data");
    expect(daten, "/data ist eingebunden").toBe(ziele.DATEN_ZIEL);
    /* Der Vorgabeort ohne CENTRIC_ZUSTAND ist `${daten}-zustand` — im Container /data-zustand unter der Wurzel.
       Hier liegt das Datenziel im Arbeitsordner: Den Arbeitsordner schreibgeschützt machen bildet genau das nach. */
    const env = { ...process.env, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: "", CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER,
      CENTRIC_STATIK: STATIK, NODE_ENV: "production", NODE_OPTIONS: "", CENTRIC_AUFRAEUMEN: "aus",
      CENTRIC_UEBERWACHUNG: "aus", CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_GESUND_CACHE_MS: "0",
      CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: "", CENTRIC_SICHERUNG_STATUS: "" };
    delete env.CENTRIC_ZUSTAND;
    delete env.CENTRIC_ADMIN;
    for (const [n, w] of Object.entries(lauf.umgebung)) env[n] = n === "CENTRIC_ZUSTAND" ? host(w) : w;
    await chmod(wurzelRo, 0o555);
    await chmod(arbeit, 0o555);

    const port = await freierPort();
    env.PORT = String(port);
    const basis = `http://127.0.0.1:${port}`;
    let log = "";
    const p = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, env, stdio: ["ignore", "pipe", "pipe"] });
    p.stdout.on("data", (d) => { log += d; });
    p.stderr.on("data", (d) => { log += d; });
    try {
      for (let i = 0; i < 300; i++) {
        if (await fetch(`${basis}/gesund`).then(() => true, () => false)) break;
        if (p.exitCode !== null) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(p.exitCode, `Server beendet:\n${log}`).toBeNull();
      const oeffentlich = (await fetch(`${basis}/gesund`)).status;
      const detail = await (await fetch(`${basis}/gesund?detail=1`)).json();
      /* Bestände zählen wie `docker exec … bestaende-zaehlen.mjs` (dieselbe Leseschicht, gleiche Umgebung). */
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { bestandLesen } = await import("../server/lib/bestand.mjs");
      const vorher = process.env.CENTRIC_DATEN;
      process.env.CENTRIC_DATEN = daten;
      let lesbar = 0;
      try {
        const store = getStore({ name: "centric", consistency: "strong" });
        const { blobs } = await store.list({ prefix: "kern:" });
        for (const b of blobs) if ((await bestandLesen(store, b.key.slice(5)))?.bestand?.mandanten) lesbar++;
      } finally { process.env.CENTRIC_DATEN = vorher; }
      const zustandInhalt = await readdir(ziele.ZUSTAND_ZIEL);
      return { oeffentlich, detail, lesbar, log, zustandInhalt };
    } finally {
      await new Promise((ok) => {
        if (p.exitCode !== null) return ok(undefined);
        const not = setTimeout(() => p.kill("SIGKILL"), 5000);
        p.once("exit", () => { clearTimeout(not); ok(undefined); });
        p.kill("SIGTERM");
      });
      await chmod(arbeit, 0o700).catch(() => {});
    }
  }

  it("mit dem docker run des Skripts: healthy, Zustand ok, Bestände lesbar, echtes zustand/ unberührt", async () => {
    const r = await probe({ lauf: probeLauf() });
    expect(r.oeffentlich, `${JSON.stringify(r.detail)}\n${r.log}`).toBe(200);
    expect(r.detail.pruefungen.zustand, r.log).toMatchObject({ stufe: "ok" });
    expect(r.log).not.toMatch(/KRITISCH Zustandsverzeichnis/);
    expect(r.lesbar, "der wiederhergestellte Bestand ist lesbar").toBe(1);
    /* Gewollt: Der leere Zustand passt nicht zur Ablage. Schlüsselepoche: keine Epoche, keine Bindung (die Bindung ist
       nie in der Sicherung) → kein Sicherungsschlüssel gilt. Widerrufbücher: Die Ablage kennt eines (Anker), der Zustand
       nicht → fail-closed, kein Zugang, nur „warnung“. Die Probe meldet sich nicht an (kein Netz, keine Zugangsdaten);
       sie braucht keine Kennzeichnung und keinen Umgehungsschalter. */
    expect(r.detail.pruefungen.schluessel).toMatchObject({ stufe: "ok", text: "noch keine Epoche" });
    expect(r.detail.pruefungen.widerrufbuch.stufe).toBe("warnung");
    expect(r.detail.pruefungen.kontowiderrufbuch.stufe).toBe("warnung");
    expect(r.log).toMatch(/WARNUNG Widerrufbuch: Widerrufbuch fehlt, obwohl die Ablage eines kennt/);
    expect(r.log).toMatch(/WARNUNG Konto-Widerrufbuch: Konto-Widerrufbuch fehlt, obwohl die Ablage eines kennt/);
    /* Der Server schreibt in den eigenen, leeren Zustand (Schreib-Halt-Ordner) — dort, nirgends sonst. */
    expect(r.zustandInhalt, r.log).toContain("schreibhalt");
    expect(await abdruck(quelleZustand), "echtes Zustandsverzeichnis der Quelle unverändert").toBe(abdruckVorher);
  }, LIMIT);

  it("Gegenprobe (Stand vor der Änderung): ohne Zustandseinbindung 503 — der Befund vom VPS", async () => {
    const l = probeLauf();
    const ohne = { ...l, einbindungen: l.einbindungen.filter((e) => e.ziel !== "/zustand"),
      umgebung: Object.fromEntries(Object.entries(l.umgebung).filter(([n]) => n !== "CENTRIC_ZUSTAND")) };
    const r = await probe({ lauf: ohne });
    expect(r.oeffentlich).toBe(503);
    expect(r.detail.pruefungen.zustand).toMatchObject({ stufe: "kritisch", text: "Zustandsverzeichnis fehlt und lässt sich nicht anlegen" });
    expect(r.log).toMatch(/KRITISCH Zustandsverzeichnis: Zustandsverzeichnis fehlt und lässt sich nicht anlegen/);
    expect(await abdruck(quelleZustand)).toBe(abdruckVorher);
  }, LIMIT);
});
