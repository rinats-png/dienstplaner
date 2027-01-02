#!/usr/bin/env node
/**
 * PERFORMANCE 2027 — Phase 2: Isolierter Loopback-Soak-/Stabilitätstest.
 *
 * STRIKT LOKAL: Lauscht ausschließlich auf 127.0.0.1 mit Wegwerf-Datenordner (mkdtemp)
 * und synthetischen Mandanten. Niemals gegen Produktion oder externe Dienste!
 *
 * Misst in festen Intervallen (Standard 15 s über 135 s):
 * - Server-RSS (VmRSS), VmData, VmSize, Threads, offene FDs (/proc/<pid>/fd)
 * - CPU-Auslastung, I/O read/write, Ablagevolumen auf Platte
 * - /gesund-Latenz (Event-Loop-Responsivität), p50/p95/p99/max, HTTP-Codes
 * - Lineare Drift-Steigung (gemessen MB/min + klar markiert extrapoliert MB/h)
 * - Datenintegrität aller bestätigten Schreibvorgänge nach Soak-Ende
 *
 * Aufruf:
 *   node werkzeug/perf-referenz/soak-lauf.mjs [--dauer 135] [--intervall 15] [--vu 25] [--json <pfad>]
 */
import { spawn } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { freierPort } from "../../e2e/freie-ports.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const ARG = process.argv.slice(2);
const argWert = (name, def) => {
  const i = ARG.indexOf(name);
  return i >= 0 && ARG[i + 1] ? ARG[i + 1] : def;
};

const DAUER_S = Math.max(15, Math.min(600, Number(argWert("--dauer", "135"))));
const INTERVALL_S = Math.max(5, Math.min(60, Number(argWert("--intervall", "15"))));
const VU_ZAHL = Math.max(1, Math.min(200, Number(argWert("--vu", "25"))));
const DENKZEIT_MS = Math.max(20, Math.min(5000, Number(argWert("--denkzeit-ms", "250"))));
const JSON_OUT = argWert("--json", "");
const HEUTE = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());

const runde1 = (v) => Math.round(v * 10) / 10;
const runde2 = (v) => Math.round(v * 100) / 100;

const perzentil = (sortiert, p) => {
  if (!sortiert.length) return 0;
  const idx = Math.min(sortiert.length - 1, Math.max(0, Math.ceil((p / 100) * sortiert.length) - 1));
  return runde1(sortiert[idx]);
};

function lineareSteigung(punkte) {
  if (punkte.length < 2) return 0;
  const n = punkte.length;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (const [x, y] of punkte) {
    sumX += x;
    sumY += y;
    sumXY += x * y;
    sumXX += x * x;
  }
  const nenner = n * sumXX - sumX * sumX;
  return nenner === 0 ? 0 : (n * sumXY - sumX * sumY) / nenner;
}

async function ordnerGroesseBytes(dir) {
  let gesamt = 0;
  try {
    const eintraege = await readdir(dir, { withFileTypes: true });
    for (const e of eintraege) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) gesamt += await ordnerGroesseBytes(p);
      else if (e.isFile()) {
        try { gesamt += (await stat(p)).size; } catch { /* evtl. gerade ersetzt */ }
      }
    }
  } catch { /* nicht verfügbar */ }
  return gesamt;
}

async function procMetrik(pid) {
  const erg = {
    rssMb: 0,
    vmDataMb: 0,
    vmSizeMb: 0,
    threads: 0,
    fdCount: 0,
    cpuTicks: 0,
    rBytes: 0,
    wBytes: 0,
  };
  try {
    const status = await readFile(`/proc/${pid}/status`, "utf8");
    const mRss = status.match(/^VmRSS:\s+(\d+)\s+kB/m);
    const mData = status.match(/^VmData:\s+(\d+)\s+kB/m);
    const mSize = status.match(/^VmSize:\s+(\d+)\s+kB/m);
    const mThr = status.match(/^Threads:\s+(\d+)/m);
    if (mRss) erg.rssMb = runde1(Number(mRss[1]) / 1024);
    if (mData) erg.vmDataMb = runde1(Number(mData[1]) / 1024);
    if (mSize) erg.vmSizeMb = runde1(Number(mSize[1]) / 1024);
    if (mThr) erg.threads = Number(mThr[1]);
  } catch { /* nicht verfügbar */ }
  try {
    erg.fdCount = (await readdir(`/proc/${pid}/fd`)).length;
  } catch { /* nicht verfügbar */ }
  try {
    const statTxt = await readFile(`/proc/${pid}/stat`, "utf8");
    const teile = statTxt.slice(statTxt.lastIndexOf(")") + 2).split(" ");
    erg.cpuTicks = (Number(teile[11]) || 0) + (Number(teile[12]) || 0);
  } catch { /* nicht verfügbar */ }
  try {
    const io = await readFile(`/proc/${pid}/io`, "utf8");
    const rc = io.match(/^read_bytes:\s+(\d+)/m);
    const wc = io.match(/^write_bytes:\s+(\d+)/m);
    if (rc) erg.rBytes = Number(rc[1]);
    if (wc) erg.wBytes = Number(wc[1]);
  } catch { /* nicht verfügbar */ }
  return erg;
}

function rolleFuer(idx) {
  const r = idx % 20;
  if (r < 12) return "mitarbeiter";   // 60 %
  if (r < 16) return "planer";        // 20 %
  if (r < 18) return "leitung";       // 10 %
  if (r === 18) return "betriebsrat"; //  5 %
  return "betreiber";                 //  5 %
}

async function main() {
  const daten = await mkdtemp(path.join(tmpdir(), "centric-p2027-soak-"));
  const port = await freierPort();
  const base = `http://127.0.0.1:${port}`;
  const admin = `p2027-soak-admin-${Date.now()}`;
  const pfeffer = "p2027-nur-lokaler-soaktest-pfeffer-0123456789";

  process.env.CENTRIC_DATEN = daten;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = pfeffer;

  const { getStore } = await import("../../server/lib/ablage.mjs");
  const B = await import("../../server/lib/bestand.mjs");
  const { sitzungAnlegen } = await import("../../server/lib/sitzungen.mjs");
  const store = getStore({ name: "centric", consistency: "strong" });

  /* 4 synthetische Mandanten-Räume à 125 Personen -> 500 eindeutige Konten */
  const raeume = ["soak-m1", "soak-m2", "soak-m3", "soak-m4"];
  const jeRaum = 125;
  const nutzer = [];
  for (const [ri, raum] of raeume.entries()) {
    const personen = Array.from({ length: jeRaum }, (_, i) => {
      const id = `p${i + 1}`;
      const rolle = rolleFuer(ri * jeRaum + i);
      return {
        id,
        vorname: "Soak",
        nachname: `Synth${ri + 1}-${i + 1}`,
        rolle: rolle === "betreiber" ? "leitung" : rolle,
        bereich: "e1",
        status: "aktiv",
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
      };
    });
    await B.bestandSchreiben(store, raum, {
      version: 9,
      mandanten: [{
        id: "m1",
        name: `Soak-Synthetik ${raum}`,
        einheiten: [{ id: "e1", name: "Bereich 1" }],
        dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
        personen,
        abweichungen: {},
        abwesenheiten: [],
        erfassung: {},
        einstempeln: {},
      }],
    }, { durch: "P2027-Soaktest" });
    for (let i = 0; i < jeRaum; i++) {
      const rolle = rolleFuer(ri * jeRaum + i);
      const id = `p${i + 1}`;
      const s = rolle === "betreiber"
        ? await sitzungAnlegen({ bestand: raum, name: "Betreiber-Soak", rolle: "betreiber", person: null, betrieb: null, mandantId: null, einheit: null, zweifaktor: true }, 3600_000)
        : await sitzungAnlegen({ bestand: raum, name: id, rolle, person: id, betrieb: 0, mandantId: "m1", einheit: null }, 3600_000);
      nutzer.push({
        idx: ri * jeRaum + i,
        raum,
        personId: id,
        rolle,
        token: s.token,
        ip: `10.88.${Math.floor((ri * jeRaum + i) / 250) % 250}.${((ri * jeRaum + i) % 250) + 1}`,
      });
    }
  }

  /* Echten server.mjs ausschließlich auf Loopback 127.0.0.1 starten */
  const srv = spawn(process.execPath, ["server.mjs"], {
    cwd: WURZEL,
    stdio: "ignore",
    env: {
      ...process.env,
      CENTRIC_LAUSCHADRESSE: "127.0.0.1",
      PORT: String(port),
      CENTRIC_DATEN: daten,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_ADMIN: admin,
      CENTRIC_PFEFFER: pfeffer,
      CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1",
      NODE_ENV: "development",
    },
  });

  const stoppen = () => { try { srv.kill("SIGTERM"); } catch { /* schon aus */ } };
  let bereit = false;
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`${base}/gesund`)).ok) { bereit = true; break; } } catch { /* startet */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  if (!bereit) {
    stoppen();
    await rm(daten, { recursive: true, force: true });
    throw new Error(`Testserver auf ${base} wurde nicht bereit.`);
  }

  const aktive = nutzer.slice(0, Math.min(VU_ZAHL, nutzer.length));
  const bestaetigteStempel = new Set();
  const messpunkte = [];
  const alleCodes = { ok2xx: 0, conflict409: 0, rate429: 0, other4xx: 0, err5xx: 0, netz: 0 };
  const alleLatenzen = [];
  let fensterCodes = { ok2xx: 0, conflict409: 0, rate429: 0, other4xx: 0, err5xx: 0, netz: 0 };
  let fensterLatenzen = [];

  const tStart = performance.now();
  const endeMs = Date.now() + DAUER_S * 1000;
  let laeuft = true;
  let vorProc = await procMetrik(srv.pid);

  async function probeGesund() {
    const t0 = performance.now();
    try {
      const r = await fetch(`${base}/gesund`);
      await r.arrayBuffer();
      return { ok: r.ok, ms: runde1(performance.now() - t0) };
    } catch {
      return { ok: false, ms: runde1(performance.now() - t0) };
    }
  }

  async function erfasseMesspunkt(sekunden, istStart = false) {
    const m = await procMetrik(srv.pid);
    const diskKb = runde1((await ordnerGroesseBytes(daten)) / 1024);
    const gesund = await probeGesund();
    const lats = fensterLatenzen.slice().sort((a, b) => a - b);
    const codes = { ...fensterCodes };
    const flows = lats.length;
    const cpuMs = istStart ? 0 : Math.max(0, (m.cpuTicks - vorProc.cpuTicks) * 10);
    const cpuPct = istStart ? 0 : runde1((cpuMs / (INTERVALL_S * 1000)) * 100);
    const ioReadKb = istStart ? 0 : runde1(Math.max(0, m.rBytes - vorProc.rBytes) / 1024);
    const ioWriteKb = istStart ? 0 : runde1(Math.max(0, m.wBytes - vorProc.wBytes) / 1024);
    vorProc = m;

    const punkt = {
      tS: sekunden,
      flows,
      p50Ms: perzentil(lats, 50),
      p95Ms: perzentil(lats, 95),
      p99Ms: perzentil(lats, 99),
      maxMs: perzentil(lats, 100),
      gesundMs: gesund.ms,
      gesundOk: gesund.ok,
      codes,
      rssMb: m.rssMb,
      vmDataMb: m.vmDataMb,
      vmSizeMb: m.vmSizeMb,
      threads: m.threads,
      fdCount: m.fdCount,
      cpuPct1Core: cpuPct,
      ioReadKb,
      ioWriteKb,
      diskKb,
    };
    messpunkte.push(punkt);
    fensterLatenzen = [];
    fensterCodes = { ok2xx: 0, conflict409: 0, rate429: 0, other4xx: 0, err5xx: 0, netz: 0 };
    console.log(
      `t=${String(sekunden).padStart(3)}s | flows=${String(flows).padStart(4)} | ` +
      `p50=${punkt.p50Ms}ms p95=${punkt.p95Ms}ms gesund=${punkt.gesundMs}ms | ` +
      `RSS=${m.rssMb}MB VmData=${m.vmDataMb}MB FD=${m.fdCount} Thr=${m.threads} | ` +
      `CPU=${cpuPct}% Disk=${diskKb}KB | ` +
      `2xx=${codes.ok2xx} 409=${codes.conflict409} 429=${codes.rate429} 5xx=${codes.err5xx} netz=${codes.netz}`,
    );
  }

  try {
    console.log(`P2027 Soaktest (127.0.0.1:${port}, dauer=${DAUER_S}s, intervall=${INTERVALL_S}s, vu=${aktive.length}, denkzeit=${DENKZEIT_MS}ms, Wegwerfdaten)`);
    await erfasseMesspunkt(0, true);

    const sampler = (async () => {
      let naechste = INTERVALL_S;
      while (naechste <= DAUER_S && Date.now() < endeMs + 500) {
        const ziel = tStart + naechste * 1000;
        const warten = ziel - performance.now();
        if (warten > 0) await new Promise((r) => setTimeout(r, warten));
        if (naechste >= DAUER_S) break;
        await erfasseMesspunkt(naechste, false);
        naechste += INTERVALL_S;
      }
    })();

    await Promise.all(aktive.map(async (u, slot) => {
      let schritt = 0;
      await new Promise((r) => setTimeout(r, (slot * 17) % DENKZEIT_MS));
      while (Date.now() < endeMs && laeuft) {
        schritt += 1;
        const headers = {
          authorization: `Bearer ${u.token}`,
          "x-forwarded-for": u.ip,
        };
        const t0 = performance.now();
        try {
          let res;
          if (u.rolle === "mitarbeiter" && schritt === 1) {
            res = await fetch(`${base}/api/stempeln`, {
              method: "POST",
              headers: { ...headers, "content-type": "application/json" },
              body: JSON.stringify({ datum: HEUTE, art: "start" }),
            });
            if (res.status === 200) bestaetigteStempel.add(`${u.raum}|${u.personId}|${HEUTE}`);
          } else if (u.rolle === "betreiber") {
            res = await fetch(`${base}/api/tarifwechsel/status`, { headers });
          } else {
            res = await fetch(`${base}/api/bestand`, { headers });
          }
          await res.arrayBuffer();
          const dt = performance.now() - t0;
          alleLatenzen.push(dt);
          fensterLatenzen.push(dt);
          if (res.status >= 200 && res.status < 300) { alleCodes.ok2xx += 1; fensterCodes.ok2xx += 1; }
          else if (res.status === 409) { alleCodes.conflict409 += 1; fensterCodes.conflict409 += 1; }
          else if (res.status === 429) { alleCodes.rate429 += 1; fensterCodes.rate429 += 1; }
          else if (res.status >= 400 && res.status < 500) { alleCodes.other4xx += 1; fensterCodes.other4xx += 1; }
          else { alleCodes.err5xx += 1; fensterCodes.err5xx += 1; }
        } catch {
          const dt = performance.now() - t0;
          alleLatenzen.push(dt);
          fensterLatenzen.push(dt);
          alleCodes.netz += 1;
          fensterCodes.netz += 1;
        }
        if (Date.now() < endeMs) await new Promise((r) => setTimeout(r, DENKZEIT_MS));
      }
    }));

    laeuft = false;
    await sampler;
    const gesamtS = Math.round((performance.now() - tStart) / 1000);
    await erfasseMesspunkt(gesamtS, false);

    /* Datenintegrität nach Soak-Ende */
    let verluste = 0;
    let unlesbar = 0;
    const raumDaten = new Map();
    for (const raum of raeume) {
      try {
        const stand = await B.bestandLesenStreng(store, raum);
        raumDaten.set(raum, stand?.bestand?.mandanten?.[0] || null);
      } catch {
        unlesbar += 1;
      }
    }
    for (const k of bestaetigteStempel) {
      const [raum, personId, datum] = k.split("|");
      const m = raumDaten.get(raum);
      if (!m?.einstempeln?.[`${personId}|${datum}`]) verluste += 1;
    }

    /* Lineare Drift-Berechnung (getrennt: Gesamt, ab t >= 30 s, und Plateau ab t >= 60 s) */
    const steady = messpunkte.filter((p) => p.tS >= Math.min(30, DAUER_S / 3));
    const plateau = messpunkte.filter((p) => p.tS >= Math.min(60, DAUER_S / 2));
    const rssSteigungGesamtMbProMin = runde2(lineareSteigung(messpunkte.map((p) => [p.tS / 60, p.rssMb])));
    const rssSteigungSteadyMbProMin = runde2(lineareSteigung(steady.map((p) => [p.tS / 60, p.rssMb])));
    const rssSteigungPlateauMbProMin = runde2(lineareSteigung(plateau.map((p) => [p.tS / 60, p.rssMb])));
    const vmDataSteigungSteadyMbProMin = runde2(lineareSteigung(steady.map((p) => [p.tS / 60, p.vmDataMb])));
    const vmDataSteigungPlateauMbProMin = runde2(lineareSteigung(plateau.map((p) => [p.tS / 60, p.vmDataMb])));
    const fdDelta = messpunkte.length >= 2 ? messpunkte[messpunkte.length - 1].fdCount - messpunkte[0].fdCount : 0;
    const fdDeltaSteady = steady.length >= 2 ? steady[steady.length - 1].fdCount - steady[0].fdCount : 0;
    const diskDeltaKb = messpunkte.length >= 2 ? runde1(messpunkte[messpunkte.length - 1].diskKb - messpunkte[0].diskKb) : 0;

    alleLatenzen.sort((a, b) => a - b);
    const bericht = {
      zeitpunkt: new Date().toISOString(),
      art: "gemessen (extrapolierte Stundenwerte separat markiert)",
      ziel: "127.0.0.1 (Wegwerfserver)",
      dauerS: gesamtS,
      intervallS: INTERVALL_S,
      vu: aktive.length,
      denkzeitMs: DENKZEIT_MS,
      gesamtFlows: alleLatenzen.length,
      rpsDurchschnitt: runde1(alleLatenzen.length / Math.max(1, gesamtS)),
      p50Ms: perzentil(alleLatenzen, 50),
      p95Ms: perzentil(alleLatenzen, 95),
      p99Ms: perzentil(alleLatenzen, 99),
      maxMs: perzentil(alleLatenzen, 100),
      codes: alleCodes,
      drift: {
        gemessen_rss_start_mb: messpunkte[0]?.rssMb ?? 0,
        gemessen_rss_ende_mb: messpunkte[messpunkte.length - 1]?.rssMb ?? 0,
        gemessen_rss_peak_mb: Math.max(...messpunkte.map((p) => p.rssMb)),
        gemessen_rss_steigung_gesamt_mb_pro_min: rssSteigungGesamtMbProMin,
        gemessen_rss_steigung_steady_mb_pro_min: rssSteigungSteadyMbProMin,
        gemessen_rss_steigung_plateau_mb_pro_min: rssSteigungPlateauMbProMin,
        gemessen_vmdata_steigung_steady_mb_pro_min: vmDataSteigungSteadyMbProMin,
        gemessen_vmdata_steigung_plateau_mb_pro_min: vmDataSteigungPlateauMbProMin,
        gemessen_fd_delta_gesamt: fdDelta,
        gemessen_fd_delta_steady: fdDeltaSteady,
        gemessen_disk_delta_kb: diskDeltaKb,
        extrapoliert_rss_drift_steady_mb_pro_h: runde1(rssSteigungSteadyMbProMin * 60),
        extrapoliert_rss_drift_plateau_mb_pro_h: runde1(rssSteigungPlateauMbProMin * 60),
        extrapoliert_vmdata_drift_steady_mb_pro_h: runde1(vmDataSteigungSteadyMbProMin * 60),
        extrapoliert_vmdata_drift_plateau_mb_pro_h: runde1(vmDataSteigungPlateauMbProMin * 60),
        extrapoliert_hinweis: "Lineare Hochrechnung aus ~2 min Laufzeit; ersetzt keinen echten 30–120 min Dauerlauf.",
      },
      integritaet: {
        bestaetigteStempel: bestaetigteStempel.size,
        verluste,
        unlesbareRaeume: unlesbar,
        ok: verluste === 0 && unlesbar === 0,
      },
      messpunkte,
    };

    console.log(
      `Zusammenfassung: flows=${bericht.gesamtFlows} (${bericht.rpsDurchschnitt} RPS) | ` +
      `p50=${bericht.p50Ms}ms p95=${bericht.p95Ms}ms p99=${bericht.p99Ms}ms | ` +
      `5xx=${alleCodes.err5xx} netz=${alleCodes.netz} | ` +
      `RSS ${bericht.drift.gemessen_rss_start_mb}→${bericht.drift.gemessen_rss_ende_mb} MB ` +
      `(steady=${rssSteigungSteadyMbProMin} MB/min; extrap.=${bericht.drift.extrapoliert_rss_drift_steady_mb_pro_h} MB/h) | ` +
      `FD Δgesamt=${fdDelta} Δsteady=${fdDeltaSteady} | ` +
      `Integrität: ${bestaetigteStempel.size} Stempel, Verluste=${verluste}, unlesbar=${unlesbar}`,
    );

    if (JSON_OUT) await writeFile(JSON_OUT, JSON.stringify(bericht, null, 2));
    if (!bericht.integritaet.ok || alleCodes.err5xx > 0 || alleCodes.netz > 0) process.exitCode = 1;
  } finally {
    stoppen();
    await new Promise((r) => setTimeout(r, 200));
    await rm(daten, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error("Soaktest fehlgeschlagen:", e);
  process.exit(1);
});
