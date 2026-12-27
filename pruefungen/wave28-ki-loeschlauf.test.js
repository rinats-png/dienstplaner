/* ==========================================================================
   W28 — KI-LÖSCHLAUF, DATENSCHUTZLAUF, STARTUP/SHUTDOWN & KOSTENFENSTER-AUDIT

   Prüft:
   1. `kiEintraegeAufraeumen` / `kiFristenAufraeumen`: Fristenlauf für ki:erg:/ki:ktx:
      ohne Schlüsselbund (E7/E9), fail-closed bei fehlendem Store, `abbruch`-Haken.
   2. `kiLoeschungNachholen` & `kiDatenschutzlauf`: fehlender/defekter Store,
      `abbruch`-Haken zwischen Räumen bzw. Phasen, kein Werfen.
   3. `daten.mjs`-Haken (`kiLoeschungNachholenHaken`, `kiDatenschutzlaufHaken`)
      auf echter Dateiablage (`CENTRIC_DATEN`), auch bei fehlendem `centric-ki-lauf/`.
   4. `server.mjs`: statische Verdrahtung (kein direkter gateway-Import, Tracking
      über `jobVerfolgen`, `unref()`, `abbruch: () => beendet`, keine PII in Logs)
      + echter Kindprozess-Start (Nachholen vorgemerkter Löschungen, unlesbarer
      KI-Store stürzt den Server nicht ab, sauberes SIGTERM Exit 0).
   5. `limits/kostenfenster.mjs`: bleibt bewusst synchron, rein funktional und
      RAM-only (ohne process.env / gateway/), während `zaehlerspeicher.mjs` die
      dauerhaften Tages-/Monatszähler führt.
   ========================================================================== */
// zeit-ok: Echte Kindprozess-Laufzeitprüfung (node server.mjs) und relative Ablauf-TTLs; kein Kalender-/Stichtagsbezug.
import { describe, it, expect, afterEach } from "vitest";
import { mkdtemp, mkdir, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  kiEintraegeAufraeumen,
  ergebnisSchluessel,
  kontextSchluessel,
} from "../server/lib/intelligence/gateway/ergebnis.mjs";
import {
  kiRaumBereinigen,
  kiLoeschungNachholen,
  kiDatenschutzlauf,
  kiFristenAufraeumen,
  VORMERKUNG_PRAEFIX,
} from "../server/lib/intelligence/gateway/loeschlauf.mjs";
import { erzeugeKostenfenster } from "../server/lib/intelligence/limits/kostenfenster.mjs";
import { serverStarten } from "./hilfen/port.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PFEFFER = "pfeffer-nur-zum-pruefen-w28-ki-loeschlauf-0123456789";
const TAG = 86_400_000;
const FP = (c) => c.repeat(64);

function memStore() {
  const m = new Map();
  return {
    m,
    ausfallList: false,
    ausfallGet: new Set(),
    ausfallDelete: new Set(),
    async get(k) {
      if (this.ausfallGet.has(k)) throw new Error("Lesefehler");
      return m.has(k) ? structuredClone(m.get(k)) : null;
    },
    async setJSON(k, v) { m.set(k, structuredClone(v)); },
    async delete(k) {
      if (this.ausfallDelete.has(k)) throw new Error("Loeschfehler");
      m.delete(k);
    },
    async list({ prefix = "" } = {}) {
      if (this.ausfallList) throw new Error("Listenfehler");
      return {
        blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })),
        directories: [],
      };
    },
  };
}

const tempDirs = [];
async function neuesTemp(praefix) {
  const d = await mkdtemp(path.join(tmpdir(), `${praefix}-`));
  tempDirs.push(d);
  return d;
}

async function dateiUmschlagSchreiben(storeDir, schluessel, daten) {
  await mkdir(storeDir, { recursive: true, mode: 0o700 });
  let encoded = "";
  for (const byte of Buffer.from(schluessel, "utf8")) {
    const ch = String.fromCharCode(byte);
    encoded += /[A-Za-z0-9_-]/.test(ch) ? ch : "%" + byte.toString(16).toUpperCase().padStart(2, "0");
  }
  const umschlag = { fassung: 1, etag: '"1"', typ: "json", metadata: {}, daten };
  await writeFile(path.join(storeDir, `${encoded}.json`), JSON.stringify(umschlag));
}

async function kindStoppen(s) {
  if (!s || !s.kind || s.kind.exitCode !== null) return null;
  const code = await new Promise((resolve) => {
    const timer = setTimeout(() => { s.kind.kill("SIGKILL"); }, 5_000);
    s.kind.once("exit", (c) => { clearTimeout(timer); resolve(c); });
    s.kind.kill("SIGTERM");
  });
  return code;
}

afterEach(async () => {
  while (tempDirs.length) {
    const d = tempDirs.pop();
    await rm(d, { recursive: true, force: true }).catch(() => {});
  }
});

describe("kiEintraegeAufraeumen / kiFristenAufraeumen (ohne Schlüsselbund)", () => {
  it("löscht fällige und beschädigte ki:erg:/ki:ktx:-Einträge, erhält frische und fremde Schlüssel", async () => {
    const st = memStore();
    const t = Date.UTC(2026, 11, 27, 10, 0, 0);
    const kErgAlt = ergebnisSchluessel("raum-a", FP("1"));
    const kErgKaputt = ergebnisSchluessel("raum-a", FP("2"));
    const kErgNeu = ergebnisSchluessel("raum-a", FP("3"));
    const kKtxAlt = kontextSchluessel("raum-b", "ctx-00000001");
    const kKtxNeu = kontextSchluessel("raum-b", "ctx-00000002");

    st.m.set(kErgAlt, { art: "erg", ablauf: t - 1 });
    st.m.set(kErgKaputt, "kaputt");
    st.m.set(kErgNeu, { art: "erg", ablauf: t + TAG });
    st.m.set(kKtxAlt, { art: "ktx", ablauf: t });
    st.m.set(kKtxNeu, { art: "ktx", ablauf: t + TAG });
    st.m.set("ki:zaehler:roll", { v: 2, betriebe: {}, gesamt: { tag: "", cr: 0, kTag: 0 }, gefaltet: [] });
    st.m.set("ki:fremd:x", { ok: true });

    const r = await kiFristenAufraeumen(st, { jetzt: () => t });
    expect(r).toEqual({ modus: "an", geprueft: 5, faellig: 3, geloescht: 3, fehler: 0 });
    expect(st.m.has(kErgAlt)).toBe(false);
    expect(st.m.has(kErgKaputt)).toBe(false);
    expect(st.m.has(kKtxAlt)).toBe(false);
    expect(st.m.has(kErgNeu)).toBe(true);
    expect(st.m.has(kKtxNeu)).toBe(true);
    expect(st.m.has("ki:zaehler:roll")).toBe(true);
    expect(st.m.has("ki:fremd:x")).toBe(true);
  });

  it("respektiert vorschau/aus, löscht nie bei Lesefehler (E9) und schluckt defekte Uhr", async () => {
    const st = memStore();
    const t = Date.UTC(2026, 11, 27, 10, 0, 0);
    const kAlt = ergebnisSchluessel("raum-a", FP("4"));
    const kLesefehler = ergebnisSchluessel("raum-a", FP("5"));
    st.m.set(kAlt, { art: "erg", ablauf: t - 10 });
    st.m.set(kLesefehler, { art: "erg", ablauf: t - 10 });
    st.ausfallGet.add(kLesefehler);

    expect(await kiEintraegeAufraeumen(st, { jetzt: () => t, modus: "aus" }))
      .toEqual({ modus: "aus", geprueft: 0, faellig: 0, geloescht: 0, fehler: 0 });
    expect(await kiEintraegeAufraeumen(st, { jetzt: () => t, modus: "vorschau" }))
      .toEqual({ modus: "vorschau", geprueft: 2, faellig: 1, geloescht: 0, fehler: 1 });
    expect(st.m.has(kAlt)).toBe(true);
    expect(st.m.has(kLesefehler)).toBe(true);

    expect(await kiEintraegeAufraeumen(st, { jetzt: () => { throw new Error("uhr"); } }))
      .toEqual({ modus: "an", geprueft: 2, faellig: 0, geloescht: 0, fehler: 2 });
    expect(st.m.has(kAlt)).toBe(true);
    expect(st.m.has(kLesefehler)).toBe(true);
  });

  it("bleibt bei fehlendem/unvollständigem Store fail-closed ohne zu werfen", async () => {
    for (const bad of [null, undefined, {}, { list: async () => ({ blobs: [] }) }]) {
      expect(await kiEintraegeAufraeumen(bad)).toEqual({ modus: "an", geprueft: 0, faellig: 0, geloescht: 0, fehler: 1 });
      expect(await kiFristenAufraeumen(bad)).toEqual({ modus: "an", geprueft: 0, faellig: 0, geloescht: 0, fehler: 1 });
    }
  });

  it("bricht bei abbruch() sauber zwischen Einträgen ab", async () => {
    const st = memStore();
    const t = Date.UTC(2026, 11, 27, 10, 0, 0);
    st.m.set(ergebnisSchluessel("raum-a", FP("6")), { art: "erg", ablauf: t - 1 });
    st.m.set(ergebnisSchluessel("raum-a", FP("7")), { art: "erg", ablauf: t - 1 });
    let aufrufe = 0;
    const r = await kiEintraegeAufraeumen(st, { jetzt: () => t, abbruch: () => ++aufrufe > 2 });
    expect(r.geprueft).toBe(1);
    expect(r.geloescht).toBe(1);
  });
});

describe("kiLoeschungNachholen & kiDatenschutzlauf (Store-Fehler & Shutdown-Abbruch)", () => {
  it("fängt fehlenden/deaktivierten kiStore und defekten speicher ab, ohne zu werfen", async () => {
    for (const bad of [null, undefined, {}]) {
      expect(await kiLoeschungNachholen(bad)).toEqual({ geprueft: 0, vollstaendig: 0, offen: 0, fehler: 1 });
      const b = await kiDatenschutzlauf(null, bad);
      expect(b.aufraeumen.fehler).toBe(1);
      expect(b.nachholen.fehler).toBe(1);
    }
  });

  it("respektiert abbruch() zwischen Räumen und vor Nachholen (Marker bleiben erhalten)", async () => {
    const st = memStore();
    const t = Date.UTC(2026, 11, 27, 10, 0, 0);
    const k1 = ergebnisSchluessel("raum-1", FP("8"));
    const k2 = ergebnisSchluessel("raum-2", FP("9"));
    st.m.set(k1, { art: "erg", ablauf: t + TAG });
    st.m.set(k2, { art: "erg", ablauf: t + TAG });
    st.m.set(`${VORMERKUNG_PRAEFIX}raum-1`, { v: 1, raum: "raum-1", vorgemerkt: t });
    st.m.set(`${VORMERKUNG_PRAEFIX}raum-2`, { v: 1, raum: "raum-2", vorgemerkt: t });

    let n = 0;
    const rNachholen = await kiLoeschungNachholen(st, { abbruch: () => ++n > 1 });
    expect(rNachholen).toEqual({ geprueft: 1, vollstaendig: 1, offen: 0, fehler: 0 });
    expect(st.m.has(k1)).toBe(false);
    expect(st.m.has(`${VORMERKUNG_PRAEFIX}raum-1`)).toBe(false);
    expect(st.m.has(k2)).toBe(true);
    expect(st.m.has(`${VORMERKUNG_PRAEFIX}raum-2`)).toBe(true);

    let gestoppt = false;
    const rDatenschutz = await kiDatenschutzlauf(
      { aufraeumen: async () => { gestoppt = true; return { modus: "an", geprueft: 0, faellig: 0, geloescht: 0, fehler: 0 }; } },
      st,
      { abbruch: () => gestoppt },
    );
    expect(rDatenschutz.nachholen).toEqual({ geprueft: 0, vollstaendig: 0, offen: 0, fehler: 0 });
    expect(st.m.has(`${VORMERKUNG_PRAEFIX}raum-2`)).toBe(true);
  });

  it("daten.mjs-Haken funktionieren auf echter Dateiablage auch ohne KI-Schlüssel und ohne centric-ki-lauf/", async () => {
    const tmpDaten = await neuesTemp("w28-daten-haken");
    const prev = {
      CENTRIC_DATEN: process.env.CENTRIC_DATEN,
      CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
      CENTRIC_KI_ALIAS_SCHLUESSEL: process.env.CENTRIC_KI_ALIAS_SCHLUESSEL,
      CENTRIC_KI_MAC_SCHLUESSEL: process.env.CENTRIC_KI_MAC_SCHLUESSEL,
    };
    process.env.CENTRIC_DATEN = tmpDaten;
    process.env.CENTRIC_ABLAGE = "dateien";
    delete process.env.CENTRIC_KI_ALIAS_SCHLUESSEL;
    delete process.env.CENTRIC_KI_MAC_SCHLUESSEL;
    try {
      const { kiLoeschungNachholenHaken, kiDatenschutzlaufHaken } = await import("../server/funktionen/daten.mjs");
      const { getStore } = await import("../server/lib/ablage.mjs");

      // Fehlendes Verzeichnis centric-ki-lauf/ bleibt sauber ohne Fehler.
      expect(await kiLoeschungNachholenHaken()).toEqual({ geprueft: 0, vollstaendig: 0, offen: 0, fehler: 0 });
      expect(await kiDatenschutzlaufHaken()).toEqual({
        aufraeumen: { modus: "an", geprueft: 0, faellig: 0, geloescht: 0, fehler: 0 },
        nachholen: { geprueft: 0, vollstaendig: 0, offen: 0, fehler: 0 },
      });

      // Abgelaufene Einträge + vorgemerkter Raum werden bereinigt; Nachbarraum und Zähler bleiben.
      const kiStore = getStore({ name: "centric-ki-lauf", consistency: "strong" });
      const jetzt = Date.now();
      await kiStore.setJSON(ergebnisSchluessel("raum-alt", FP("a")), { art: "erg", ablauf: jetzt + TAG });
      await kiStore.setJSON(kontextSchluessel("raum-alt", "ctx-00000001"), { art: "ktx", ablauf: jetzt + TAG });
      await kiStore.setJSON(`${VORMERKUNG_PRAEFIX}raum-alt`, { v: 1, raum: "raum-alt", vorgemerkt: jetzt - 1000 });
      await kiStore.setJSON(ergebnisSchluessel("raum-neu", FP("b")), { art: "erg", ablauf: jetzt - 1000 });
      await kiStore.setJSON(ergebnisSchluessel("raum-neu", FP("c")), { art: "erg", ablauf: jetzt + TAG });
      await kiStore.setJSON("ki:zaehler:roll", { v: 2, betriebe: {}, gesamt: { tag: "", cr: 0, kTag: 0 }, gefaltet: [] });

      const d = await kiDatenschutzlaufHaken();
      expect(d.aufraeumen).toMatchObject({ modus: "an", faellig: 1, geloescht: 1, fehler: 0 });
      expect(d.nachholen).toEqual({ geprueft: 1, vollstaendig: 1, offen: 0, fehler: 0 });
      expect(await kiStore.get(ergebnisSchluessel("raum-alt", FP("a")))).toBeNull();
      expect(await kiStore.get(kontextSchluessel("raum-alt", "ctx-00000001"))).toBeNull();
      expect(await kiStore.get(`${VORMERKUNG_PRAEFIX}raum-alt`)).toBeNull();
      expect(await kiStore.get(ergebnisSchluessel("raum-neu", FP("b")))).toBeNull();
      expect(await kiStore.get(ergebnisSchluessel("raum-neu", FP("c")))).not.toBeNull();
      expect(await kiStore.get("ki:zaehler:roll")).not.toBeNull();

      // Direkter Nachhol-Haken auf weiterer Vormerkung.
      await kiStore.setJSON(ergebnisSchluessel("raum-noch", FP("d")), { art: "erg", ablauf: jetzt + TAG });
      await kiStore.setJSON(`${VORMERKUNG_PRAEFIX}raum-noch`, { v: 1, raum: "raum-noch", vorgemerkt: jetzt });
      expect(await kiLoeschungNachholenHaken()).toEqual({ geprueft: 1, vollstaendig: 1, offen: 0, fehler: 0 });
      expect(await kiStore.get(ergebnisSchluessel("raum-noch", FP("d")))).toBeNull();
      expect(await kiRaumBereinigen(kiStore, "raum-noch")).toMatchObject({ geloescht: 0, vollstaendig: true });
    } finally {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});

describe("server.mjs Verdrahtung, Start-Nachholen, Fehlerisolation & Shutdown", { timeout: 60_000 }, () => {
  it("statisch: bindet Haken über funktionenLaden(), verfolgt Jobs, hält Grenzen & keine PII in Logs", async () => {
    const serverSrc = await readFile(path.join(WURZEL, "server.mjs"), "utf8");
    expect(serverSrc).toContain("kiLoeschungNachholenHaken");
    expect(serverSrc).toContain("kiDatenschutzlaufHaken");
    expect(serverSrc).toContain("kiLoeschungNachholenQuelle");
    expect(serverSrc).toContain("kiDatenschutzlaufQuelle");
    expect(serverSrc).not.toMatch(/intelligence\/gateway|erzeugeGateway|erzeugeLiveAnbieter/);
    expect(serverSrc).toMatch(/if\s*\(kiLoeschungNachholenQuelle\s*&&\s*!beendet\)\s*\{\s*jobVerfolgen\(kiLoeschungNachholenQuelle\(\{\s*abbruch:\s*\(\)\s*=>\s*beendet\s*\}\)/);
    expect(serverSrc).toMatch(/await kiDatenschutzlaufQuelle\(\{\s*abbruch:\s*\(\)\s*=>\s*beendet\s*\}\)/);
    const laufBlock = serverSrc.slice(serverSrc.indexOf("const AUFRAEUMEN_TAKT_MS"), serverSrc.indexOf("setInterval(lauf, AUFRAEUMEN_TAKT_MS)"));
    expect(laufBlock).toContain("kiDatenschutzlaufQuelle");
    expect(serverSrc).toMatch(/AUFRAEUMEN_START_TIMER\.unref\(\)/);
    expect(serverSrc).toMatch(/AUFRAEUMEN_INTERVALL_TIMER\.unref\(\)/);
    // Keine Fehlertext- oder Raum-Interpolation in KI-Logzeilen.
    expect(serverSrc).not.toMatch(/KI-Löschung nachholen:.*e\.message|KI-Datenschutzlauf.*e\.message/);
  });

  it("echter Server: holt vorgemerkte Löschung beim Start nach (ohne PII im Log) und beendet sauber mit SIGTERM", async () => {
    const daten = await neuesTemp("w28-srv-daten");
    const zustand = await neuesTemp("w28-srv-zustand");
    const statik = await neuesTemp("w28-srv-statik");
    await writeFile(path.join(statik, "index.html"), "<!doctype html><title>W28</title>");

    const kiDir = path.join(daten, "centric-ki-lauf");
    const geheimRaum = "raum-geheim-w28-alpha";
    const nachbarRaum = "raum-nachbar-w28-beta";
    const jetzt = Date.now();
    await dateiUmschlagSchreiben(kiDir, ergebnisSchluessel(geheimRaum, FP("1")), { art: "erg", ablauf: jetzt + TAG });
    await dateiUmschlagSchreiben(kiDir, kontextSchluessel(geheimRaum, "ctx-00000009"), { art: "ktx", ablauf: jetzt + TAG });
    await dateiUmschlagSchreiben(kiDir, `${VORMERKUNG_PRAEFIX}${geheimRaum}`, { v: 1, raum: geheimRaum, vorgemerkt: jetzt - 1000 });
    await dateiUmschlagSchreiben(kiDir, ergebnisSchluessel(nachbarRaum, FP("2")), { art: "erg", ablauf: jetzt + TAG });
    await dateiUmschlagSchreiben(kiDir, "ki:zaehler:roll", { v: 2, betriebe: {}, gesamt: { tag: "", cr: 0, kTag: 0 }, gefaltet: [] });

    const s = await serverStarten({
      cwd: WURZEL,
      env: {
        NODE_ENV: "production",
        CENTRIC_DATEN: daten,
        CENTRIC_ZUSTAND: zustand,
        CENTRIC_STATIK: statik,
        CENTRIC_ABLAGE: "dateien",
        CENTRIC_PFEFFER: PFEFFER,
        CENTRIC_AUFRAEUMEN: "aus",
        CENTRIC_UEBERWACHUNG: "aus",
        CENTRIC_ZUSTELL_TAKT: "aus",
        CENTRIC_KI_ANBIETER_LIVE: "aus",
        CENTRIC_GEMINI_GLOBAL_FREIGABE: "aus",
        CENTRIC_KI_ALIAS_SCHLUESSEL: undefined,
        CENTRIC_KI_MAC_SCHLUESSEL: undefined,
      },
    });
    try {
      const gesund = await fetch(`${s.basis}/gesund`);
      expect(gesund.status).toBe(200);

      // Warten auf nicht-blockierendes Nachholen beim Start.
      const bis = Date.now() + 5_000;
      while (Date.now() < bis && !s.log().includes("KI-Löschung nachholen:")) {
        await new Promise((r) => setTimeout(r, 50));
      }
      const logs = s.log();
      expect(logs).toContain("KI-Löschung nachholen: 1 geprüft, 1 vollständig, 0 offen, 0 Fehler");
      expect(logs).not.toContain(geheimRaum);
      expect(logs).not.toContain(nachbarRaum);
      expect(logs).not.toContain("ctx-00000009");

      const { readdir: readdirFn } = await import("node:fs/promises");
      const dateien = await readdirFn(kiDir);
      expect(dateien.some((f) => f.includes(geheimRaum))).toBe(false);
      expect(dateien.some((f) => f.includes(nachbarRaum))).toBe(true);
      expect(dateien.some((f) => f.includes("zaehler"))).toBe(true);
    } finally {
      const exitCode = await kindStoppen(s);
      expect(exitCode).toBe(0);
    }
  });

  it("echter Server: unlesbarer KI-Store stürzt weder Start noch /gesund ab und loggt keine Pfade", async () => {
    const daten = await neuesTemp("w28-srv-kaputt");
    const zustand = await neuesTemp("w28-srv-kaputt-z");
    const statik = await neuesTemp("w28-srv-kaputt-s");
    await writeFile(path.join(statik, "index.html"), "<!doctype html><title>W28</title>");
    // Reguläre Datei statt Verzeichnis -> readdir liefert ENOTDIR.
    await writeFile(path.join(daten, "centric-ki-lauf"), "kein-verzeichnis");

    const s = await serverStarten({
      cwd: WURZEL,
      env: {
        NODE_ENV: "production",
        CENTRIC_DATEN: daten,
        CENTRIC_ZUSTAND: zustand,
        CENTRIC_STATIK: statik,
        CENTRIC_ABLAGE: "dateien",
        CENTRIC_PFEFFER: PFEFFER,
        CENTRIC_AUFRAEUMEN: "aus",
        CENTRIC_UEBERWACHUNG: "aus",
        CENTRIC_ZUSTELL_TAKT: "aus",
        CENTRIC_KI_ANBIETER_LIVE: "aus",
        CENTRIC_GEMINI_GLOBAL_FREIGABE: "aus",
      },
    });
    try {
      const gesund = await fetch(`${s.basis}/gesund`);
      expect(gesund.status).toBe(200);
      const bis = Date.now() + 5_000;
      while (Date.now() < bis && !s.log().includes("KI-Löschung nachholen:")) {
        await new Promise((r) => setTimeout(r, 50));
      }
      const logs = s.log();
      expect(logs).toContain("KI-Löschung nachholen: 0 geprüft, 0 vollständig, 0 offen, 1 Fehler");
      expect(logs).not.toContain("ENOTDIR");
    } finally {
      const exitCode = await kindStoppen(s);
      expect(exitCode).toBe(0);
    }
  });
});

describe("limits/kostenfenster.mjs — bewusster RAM-only-Vertrag", () => {
  it("bleibt synchron, rein funktional, ohne process.env und ohne gateway/-Importe", async () => {
    const src = await readFile(path.join(WURZEL, "server/lib/intelligence/limits/kostenfenster.mjs"), "utf8");
    expect(src).not.toMatch(/process\.env|node:fs|from\s+["']\.\.\/gateway\//);
    let t = 1_000_000;
    const kf = erzeugeKostenfenster({ budgetMikroEuro: 1000, fensterMs: 600_000, jetzt: () => t });
    const beleg = kf.reservieren(400);
    expect(beleg).toBe(1);
    kf.abschliessen(beleg, 250);
    expect(kf.stand()).toMatchObject({ budgetMikroEuro: 1000, belegtMikroEuro: 250, freiMikroEuro: 750, uhrSperre: false, konfigOk: true });
    t += 600_000;
    expect(kf.stand().belegtMikroEuro).toBe(0);
  });
});
