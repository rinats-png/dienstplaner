// zeit-ok: Echter server.mjs-Prozess mit realer HTTP-Sitzung, Auth und Prozess-Neustart
/* ==========================================================================
   P0-B — Echtserver-Verhaltensnachweis Dienstmodellanalyse (§ 11)

   Startet echte `server.mjs`-Prozesse (0 Mocks!) gegen einen isolierten
   Temp-Store mit `qa-referenz-75` + fremdem Mandanten `m-fremd`.
   Prüft:
   1. Ohne Sitzung → 401 auf allen 3 `/api/dienstmodell/*`-Routen.
   2. Unberechtigte Rolle `mitarbeiter` → 403 auf allen 3 Routen;
      `planer` → 200 auf `/vergleichen`, 403 auf `/uebernehmen-vorschau`
      und `/uebernehmen`.
   3. Mandantengrenze (`leitung` mit `mandantId: "m-fremd"`) → 403.
   4. Ungültiges Kalenderdatum (`2027-02-29`) & rückwirkendes Datum
      (`heute`) → 422; fehlende Checkliste / veralteter `vorschauHash` → 422.
   5. Berechtigte Aktion (`vergleichen` → `uebernehmen-vorschau` →
      `uebernehmen`) → 200, deterministischer Seed, `kostenindikation =
      nicht_bewertbar`.
   6. Server-Neustart-Persistenz (SIGTERM + neuer `server.mjs`-Prozess auf
      demselben Store): neues `schichtmodell` bleibt erhalten, bestehende
      `abweichungen` und `abwesenheiten` bleiben unberührt.
   7. Gegenprobe: ohne `AUSFALLKETTE_AN`-Env bleibt P0-C strikt dunkel (404).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { baueReferenz75Mandant, zufallscode } from "../werkzeug/qa-abnahme/seed-qa.mjs";
import { VERSION as BESTAND_VERSION } from "../server/lib/leerbetrieb.mjs";
import { addDays } from "../server/lib/regelwerk.mjs";
import { betriebstag } from "../server/lib/betriebszeit.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RAUM = "qa-p0b-echt";
const HEUTE = betriebstag(new Date());
const MORGEN = addDays(HEUTE, 1);
const ABW_TAG = addDays(HEUTE, 14);
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

function freierPort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

let xffZaehler = 1;
const naechsteIp = () => {
  const n = xffZaehler++;
  return `10.91.${Math.floor(n / 250) % 250}.${(n % 250) + 1}`;
};

async function api(basis, pfad, { methode = "GET", token = null, body = undefined } = {}) {
  const res = await fetch(`${basis}${pfad}`, {
    method: methode,
    headers: {
      "content-type": "application/json",
      origin: basis,
      "x-forwarded-for": naechsteIp(),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data };
}

async function anmelden(basis, code) {
  const r = await api(basis, "/api/anmelden", { methode: "POST", body: { zugangscode: code } });
  if (!r.ok || !r.data.token) {
    throw new Error(`Anmeldung fehlgeschlagen: HTTP ${r.status} ${JSON.stringify(r.data)}`);
  }
  return r.data.token;
}

describe("P0-B Echtserver-E2E (§ 11): Dienstmodellanalyse auf qa-referenz-75", () => {
  let workDir;
  let datenDir;
  let zustandDir;
  let statikDir;
  let pfeffer;
  let admin;
  let proc = null;
  let logs = [];
  let basis;
  let mandant;
  const codes = {};

  const startServer = async () => {
    for (let versuch = 1; versuch <= 5; versuch++) {
      const port = await freierPort();
      const url = `http://127.0.0.1:${port}`;
      const env = {
        ...process.env,
        NODE_ENV: "development",
        CENTRIC_LAUSCHADRESSE: "127.0.0.1",
        PORT: String(port),
        CENTRIC_STATIK: statikDir,
        CENTRIC_DATEN: datenDir,
        CENTRIC_ZUSTAND: zustandDir,
        CENTRIC_ABLAGE: "dateien",
        CENTRIC_ADMIN: admin,
        CENTRIC_PFEFFER: pfeffer,
        CENTRIC_BASIS: url,
        CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1",
        CENTRIC_TESTRAUM_MAIL: "nein",
      };
      delete env.CENTRIC_AUSFALLKETTE_AN;
      delete env.AUSFALLKETTE_AN;

      logs = [];
      const child = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, env, stdio: ["ignore", "pipe", "pipe"] });
      proc = child;
      child.stdout.on("data", (d) => logs.push(String(d)));
      child.stderr.on("data", (d) => logs.push(String(d)));

      let gesund = false;
      for (let i = 0; i < 100 && !gesund; i++) {
        if (child.exitCode !== null) break;
        try { gesund = (await fetch(`${url}/gesund`)).ok; } catch { /* warten */ }
        if (!gesund) await warte(150);
      }
      if (gesund) return url;
      const logText = logs.join("");
      await stopServer();
      if (versuch < 5 && logText.includes("EADDRINUSE")) {
        await warte(100);
        continue;
      }
      throw new Error(`server.mjs startet nicht auf ${url}. Logs:\n${logText.slice(-1500)}`);
    }
    throw new Error("server.mjs konnte auch nach 5 Versuchen keinen freien Port binden.");
  };

  const stopServer = async () => {
    if (!proc) return;
    const p = proc;
    proc = null;
    if (p.exitCode === null) {
      p.kill("SIGTERM");
      await new Promise((res) => {
        const t = setTimeout(() => {
          try { p.kill("SIGKILL"); } catch { /* weg */ }
          res();
        }, 4000);
        p.once("exit", () => { clearTimeout(t); res(); });
      });
    }
  };

  beforeAll(async () => {
    workDir = mkdtempSync(path.join(tmpdir(), "centric-p0b-e2e-"));
    datenDir = path.join(workDir, "data");
    zustandDir = path.join(workDir, "zustand");
    statikDir = path.join(workDir, "statik");
    mkdirSync(datenDir, { recursive: true, mode: 0o700 });
    mkdirSync(zustandDir, { recursive: true, mode: 0o700 });
    mkdirSync(statikDir, { recursive: true, mode: 0o700 });
    writeFileSync(path.join(statikDir, "index.html"), "<!doctype html><title>qa</title>", "utf8");

    pfeffer = randomBytes(32).toString("base64");
    admin = randomBytes(24).toString("hex");
    mandant = baueReferenz75Mandant({ stichtag: HEUTE });
    // Bewusst ohne Kostensätze/Zuschlagsregeln -> kostenindikation bleibt nicht_bewertbar
    delete mandant.einstellungen.stundenlohn;
    delete mandant.einstellungen.zuschlagsregeln;
    delete mandant.bereitschaftStufen;
    mandant.abweichungen = { ...mandant.abweichungen, [`r-p010|${ABW_TAG}`]: "F9" };
    mandant.abwesenheiten = [{ id: "abw-keep-1", person: "r-p011", typ: "urlaub", von: ABW_TAG, bis: ABW_TAG, status: "genehmigt" }];
    const fremd = { ...baueReferenz75Mandant({ stichtag: HEUTE }), id: "m-fremd", name: "Fremdbetrieb" };

    const altD = process.env.CENTRIC_DATEN;
    const altA = process.env.CENTRIC_ABLAGE;
    const altP = process.env.CENTRIC_PFEFFER;
    process.env.CENTRIC_DATEN = datenDir;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = pfeffer;
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
      const { kontoSchreiben } = await import("../server/lib/konten.mjs");
      const { ablageSchluessel } = await import("../server/lib/codes.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });
      await bestandSchreiben(store, RAUM, { version: BESTAND_VERSION, mandanten: [mandant, fremd] }, { durch: "P0-B E2E" });
      for (const pid of ["r-p001", "r-p002", "r-p006"]) {
        const p = mandant.personen.find((x) => x.id === pid);
        const code = zufallscode();
        codes[pid] = code;
        await kontoSchreiben(store, ablageSchluessel(code), {
          name: `QA ${pid}`,
          bestand: RAUM,
          rolle: p.rolle,
          person: pid,
          betrieb: 0,
          mandantId: mandant.id,
          demo: false,
          angelegt: `${HEUTE}T06:00:00.000Z`,
        });
      }
    } finally {
      if (altD === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = altD;
      if (altA === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = altA;
      if (altP === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = altP;
    }

    basis = await startServer();
  }, 60000);

  afterAll(async () => {
    await stopServer();
    try { rmSync(workDir, { recursive: true, force: true }); } catch { /* weg */ }
  });

  it("Auth (401/403), Mandantengrenze, Validierung, Übernahme & Restart-Persistenz; AUSFALLKETTE_AN bleibt 404", async () => {
    // 1. Ohne Sitzung → 401 auf allen 3 Endpunkten
    for (const pfad of ["/api/dienstmodell/vergleichen", "/api/dienstmodell/uebernehmen-vorschau", "/api/dienstmodell/uebernehmen"]) {
      const r = await api(basis, pfad, { methode: "POST", body: {} });
      expect(r.status, pfad).toBe(401);
    }

    const tLeitung = await anmelden(basis, codes["r-p001"]);
    const tPlaner = await anmelden(basis, codes["r-p002"]);
    const tMa = await anmelden(basis, codes["r-p006"]);

    // 2. Mitarbeiter → 403 auf allen 3 Routen; Planer → 200 auf vergleichen, 403 auf Übernahme
    for (const pfad of ["/api/dienstmodell/vergleichen", "/api/dienstmodell/uebernehmen-vorschau", "/api/dienstmodell/uebernehmen"]) {
      expect((await api(basis, pfad, { methode: "POST", token: tMa, body: {} })).status, `MA ${pfad}`).toBe(403);
    }
    expect((await api(basis, "/api/dienstmodell/vergleichen", {
      methode: "POST", token: tPlaner, body: { kandidatIds: ["bestand", "fuenf-schicht"], horizont: "monat", seed: 20261220 },
    })).status).toBe(200);
    expect((await api(basis, "/api/dienstmodell/uebernehmen-vorschau", {
      methode: "POST", token: tPlaner, body: { modellId: "fuenf-schicht", abDatum: MORGEN },
    })).status).toBe(403);
    expect((await api(basis, "/api/dienstmodell/uebernehmen", {
      methode: "POST", token: tPlaner, body: { modellId: "fuenf-schicht", abDatum: MORGEN, checklisteBestaetigt: true },
    })).status).toBe(403);

    // 3. Mandantengrenze & Default-Dunkelschalter für Ausfallkette
    expect((await api(basis, "/api/dienstmodell/vergleichen", {
      methode: "POST", token: tLeitung, body: { mandantId: "m-fremd" },
    })).status).toBe(403);
    expect((await api(basis, "/api/ausfallkette-status", { token: tLeitung })).status).toBe(404);

    // 4. Validierungen (ungültiges Schaltjahrdatum, rückwirkend, fehlende Checkliste, falscher Hash)
    expect((await api(basis, "/api/dienstmodell/uebernehmen-vorschau", {
      methode: "POST", token: tLeitung, body: { modellId: "fuenf-schicht", abDatum: "2027-02-29" },
    })).status).toBe(422);
    expect((await api(basis, "/api/dienstmodell/uebernehmen-vorschau", {
      methode: "POST", token: tLeitung, body: { modellId: "fuenf-schicht", abDatum: HEUTE },
    })).status).toBe(422);

    // 5. Berechtigte Vergleichen → Vorschau → Übernahme
    const vRes = await api(basis, "/api/dienstmodell/vergleichen", {
      methode: "POST", token: tLeitung, body: { kandidatIds: ["bestand", "fuenf-schicht"], horizont: "monat", seed: 20261220 },
    });
    expect(vRes.status).toBe(200);
    expect(vRes.data.rangfolge).toHaveLength(2);
    expect(vRes.data.rangfolge[0].kategorien.kostenindikation.status).toBe("nicht_bewertbar");

    const pRes = await api(basis, "/api/dienstmodell/uebernehmen-vorschau", {
      methode: "POST", token: tLeitung, body: { modellId: "fuenf-schicht", abDatum: MORGEN, horizont: "monat" },
    });
    expect(pRes.status).toBe(200);
    const vorschauHash = pRes.data.vorschau.vorschauHash;
    expect(typeof vorschauHash).toBe("string");

    const noCheck = await api(basis, "/api/dienstmodell/uebernehmen", {
      methode: "POST", token: tLeitung, body: { modellId: "fuenf-schicht", abDatum: MORGEN, horizont: "monat", checklisteBestaetigt: false, vorschauHash },
    });
    expect(noCheck.status).toBe(422);
    expect(noCheck.data.code).toBe("CHECKLISTE_OFFEN");

    const badHash = await api(basis, "/api/dienstmodell/uebernehmen", {
      methode: "POST", token: tLeitung, body: { modellId: "fuenf-schicht", abDatum: MORGEN, horizont: "monat", checklisteBestaetigt: true, vorschauHash: "falsch" },
    });
    expect(badHash.status).toBe(422);
    expect(badHash.data.code).toBe("VORSCHAU_VERALTET");

    const uRes = await api(basis, "/api/dienstmodell/uebernehmen", {
      methode: "POST", token: tLeitung, body: { modellId: "fuenf-schicht", abDatum: MORGEN, horizont: "monat", checklisteBestaetigt: true, vorschauHash },
    });
    expect(uRes.status).toBe(200);
    const neuId = uRes.data.uebernommen.id;
    expect(uRes.data.uebernommen.gueltigAb).toBe(MORGEN);

    // 6. Echter Server-Neustart (Reload/Persistenz)
    await stopServer();
    basis = await startServer();
    const tLeitungNeu = await anmelden(basis, codes["r-p001"]);
    const bestandRes = await api(basis, "/api/bestand", { token: tLeitungNeu });
    expect(bestandRes.status).toBe(200);
    const mNach = bestandRes.data.bestand.mandanten.find((x) => x.id === mandant.id);
    expect(mNach.schichtmodelle.some((x) => x.id === neuId)).toBe(true);
    expect(mNach.abweichungen[`r-p010|${ABW_TAG}`]).toBe("F9");
    expect(mNach.abwesenheiten.some((x) => x.id === "abw-keep-1")).toBe(true);
  }, 60000);
});
