#!/usr/bin/env node
/**
 * PERFORMANCE 2027 — Phase 1 Auftrag d: Isolierter Loopback-Lasttest-Harness.
 *
 * STRIKT LOKAL: Lauscht ausschließlich auf 127.0.0.1 mit Wegwerf-Datenordner (mkdtemp)
 * und synthetischen Mandanten. Niemals gegen Produktion oder externe Dienste!
 *
 * Mix: 60 % MA / 20 % Planer / 10 % Leitung / 5 % weitere Rollen (Betriebsrat) / 5 % Betreiber.
 * Stufen: 1 -> 5 -> 10 -> 25 -> 50 -> 100 -> 250 (-> vorsichtige Sonde 500, nur wenn stabil).
 *
 * Aufruf:
 *   node werkzeug/perf-referenz/lasttest-lauf.mjs [--stufen 1,5,10,25,50,100,250,500] [--dauer 4] [--json <pfad>]
 */
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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

const STUFEN = argWert("--stufen", "1,5,10,25,50,100,250,500")
  .split(",")
  .map((x) => Number(x.trim()))
  .filter((n) => Number.isInteger(n) && n > 0 && n <= 1000);
const DAUER_S = Math.max(1, Math.min(30, Number(argWert("--dauer", "4"))));
const JSON_OUT = argWert("--json", "");
const MAX_RSS_MB = Number(argWert("--max-rss-mb", "4096"));
const MAX_5XX_RATE = Number(argWert("--max-5xx-rate", "0.20"));
const MAX_P95_ABBRUCH_MS = Number(argWert("--max-p95-ms", "15000"));
const HEUTE = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());

const perzentil = (sortiert, p) => {
  if (!sortiert.length) return 0;
  const idx = Math.min(sortiert.length - 1, Math.max(0, Math.ceil((p / 100) * sortiert.length) - 1));
  return Math.round(sortiert[idx] * 10) / 10;
};

async function procMetrik(pid) {
  const erg = { rssMb: 0, cpuTicks: 0, rBytes: 0, wBytes: 0 };
  try {
    const status = await readFile(`/proc/${pid}/status`, "utf8");
    const m = status.match(/^VmRSS:\s+(\d+)\s+kB/m);
    if (m) erg.rssMb = Math.round((Number(m[1]) / 1024) * 10) / 10;
  } catch { /* nicht verfügbar */ }
  try {
    const stat = await readFile(`/proc/${pid}/stat`, "utf8");
    const teile = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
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
  const daten = await mkdtemp(path.join(tmpdir(), "centric-p2027-last-"));
  const port = await freierPort();
  const base = `http://127.0.0.1:${port}`;
  const admin = `p2027-admin-${Date.now()}`;
  const pfeffer = "p2027-nur-lokaler-lasttest-pfeffer-0123456789";

  process.env.CENTRIC_DATEN = daten;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = pfeffer;

  const { getStore } = await import("../../server/lib/ablage.mjs");
  const B = await import("../../server/lib/bestand.mjs");
  const { sitzungAnlegen } = await import("../../server/lib/sitzungen.mjs");
  const store = getStore({ name: "centric", consistency: "strong" });

  /* 4 synthetische Mandanten-Räume à 125 Personen -> 500 eindeutige virtuelle Nutzer */
  const raeume = ["last-m1", "last-m2", "last-m3", "last-m4"];
  const jeRaum = 125;
  const nutzer = [];
  for (const [ri, raum] of raeume.entries()) {
    const personen = Array.from({ length: jeRaum }, (_, i) => {
      const id = `p${i + 1}`;
      const rolle = rolleFuer(ri * jeRaum + i);
      return {
        id,
        vorname: "Synth",
        nachname: `Nutzer${ri + 1}-${i + 1}`,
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
        name: `Synthetik ${raum}`,
        einheiten: [{ id: "e1", name: "Bereich 1" }],
        dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
        personen,
        abweichungen: {},
        abwesenheiten: [],
        erfassung: {},
        einstempeln: {},
      }],
    }, { durch: "P2027-Lasttest" });
    for (let i = 0; i < jeRaum; i++) {
      const rolle = rolleFuer(ri * jeRaum + i);
      const id = `p${i + 1}`;
      const s = rolle === "betreiber"
        ? await sitzungAnlegen({ bestand: raum, name: "Betreiber-Test", rolle: "betreiber", person: null, betrieb: null, mandantId: null, einheit: null, zweifaktor: true }, 3600_000)
        : await sitzungAnlegen({ bestand: raum, name: id, rolle, person: id, betrieb: 0, mandantId: "m1", einheit: null }, 3600_000);
      nutzer.push({
        idx: ri * jeRaum + i,
        raum,
        personId: id,
        rolle,
        token: s.token,
        ip: `10.77.${Math.floor((ri * jeRaum + i) / 250) % 250}.${((ri * jeRaum + i) % 250) + 1}`,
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

  const bestaetigteStempel = new Set();
  const ergebnisse = [];
  let abgebrochen = false;
  let abbruchGrund = null;

  try {
    console.log(`P2027 Lasttest (127.0.0.1:${port}, ${DAUER_S}s/Stufe, Mix 60/20/10/5/5, Wegwerfdaten)`);
    for (const vu of STUFEN) {
      if (abgebrochen) {
        ergebnisse.push({ vu, status: "uebersprungen", grund: abbruchGrund });
        continue;
      }
      const aktive = nutzer.slice(0, Math.min(vu, nutzer.length));
      const latenzen = [];
      const codes = { ok2xx: 0, conflict409: 0, rate429: 0, other4xx: 0, err5xx: 0, netz: 0 };
      let flows = 0;
      const mVor = await procMetrik(srv.pid);
      const tStart = performance.now();
      const ende = Date.now() + DAUER_S * 1000;
      let peakRss = mVor.rssMb;

      const sampler = setInterval(async () => {
        const m = await procMetrik(srv.pid);
        if (m.rssMb > peakRss) peakRss = m.rssMb;
      }, 250);

      await Promise.all(aktive.map(async (u, slot) => {
        let schritt = 0;
        while (Date.now() < ende) {
          schritt += 1;
          const headers = {
            authorization: `Bearer ${u.token}`,
            "x-forwarded-for": u.ip,
          };
          const t0 = performance.now();
          let res;
          try {
            if (u.rolle === "mitarbeiter" && schritt === 1 && vu <= 100) {
              /* Realer Schreibpfad beim ersten Schritt (stempeln), sonst Lesen (typischer Schichtalltag) */
              res = await fetch(`${base}/api/stempeln`, {
                method: "POST",
                headers: { ...headers, "content-type": "application/json" },
                body: JSON.stringify({ datum: HEUTE, art: "start" }),
              });
              if (res.status === 200) bestaetigteStempel.add(`${u.raum}|${u.personId}`);
            } else if (u.rolle === "betreiber") {
              res = await fetch(`${base}/api/tarifwechsel/status`, { headers });
            } else {
              res = await fetch(`${base}/api/bestand`, { headers });
            }
            await res.arrayBuffer();
            const dt = performance.now() - t0;
            latenzen.push(dt);
            flows += 1;
            if (res.status >= 200 && res.status < 300) codes.ok2xx += 1;
            else if (res.status === 409) codes.conflict409 += 1;
            else if (res.status === 429) codes.rate429 += 1;
            else if (res.status >= 400 && res.status < 500) codes.other4xx += 1;
            else codes.err5xx += 1;
          } catch {
            latenzen.push(performance.now() - t0);
            flows += 1;
            codes.netz += 1;
          }
          /* Kurzes Denkintervall, leicht versetzt gegen künstliche Synchronspitzen */
          if (slot >= 0 && Date.now() < ende) {
            await new Promise((r) => setTimeout(r, 15));
          }
        }
      }));

      clearInterval(sampler);
      const dauerS = (performance.now() - tStart) / 1000;
      const mNach = await procMetrik(srv.pid);
      if (mNach.rssMb > peakRss) peakRss = mNach.rssMb;

      /* Erholungszeit: messen bis /gesund < 50 ms */
      const tErh = performance.now();
      let erhMs = 0;
      for (let i = 0; i < 40; i++) {
        const tg = performance.now();
        try {
          const r = await fetch(`${base}/gesund`);
          await r.arrayBuffer();
          if (r.ok && performance.now() - tg < 50) { erhMs = Math.round(performance.now() - tErh); break; }
        } catch { /* noch beschäftigt */ }
        await new Promise((r) => setTimeout(r, 50));
      }

      latenzen.sort((a, b) => a - b);
      const rps = Math.round((flows / dauerS) * 10) / 10;
      const flowsMin = Math.round((flows / dauerS) * 60);
      const errRate = flows ? (codes.err5xx + codes.netz) / flows : 0;
      const cpuMs = Math.max(0, (mNach.cpuTicks - mVor.cpuTicks) * 10);
      const cpuPct = dauerS > 0 ? Math.round((cpuMs / (dauerS * 1000)) * 1000) / 10 : 0;
      const readKb = Math.round(Math.max(0, mNach.rBytes - mVor.rBytes) / 1024);
      const writeKb = Math.round(Math.max(0, mNach.wBytes - mVor.wBytes) / 1024);
      const p50 = perzentil(latenzen, 50);
      const p95 = perzentil(latenzen, 95);
      const p99 = perzentil(latenzen, 99);
      const max = perzentil(latenzen, 100);

      const stufe = {
        vu: aktive.length,
        status: "gemessen",
        dauerS: Math.round(dauerS * 10) / 10,
        flows,
        flowsMin,
        rps,
        p50Ms: p50,
        p95Ms: p95,
        p99Ms: p99,
        maxMs: max,
        codes,
        fehler5xxNetzPct: Math.round(errRate * 10000) / 100,
        cpuPct1Core: cpuPct,
        rssStartMb: mVor.rssMb,
        rssPeakMb: peakRss,
        rssEndMb: mNach.rssMb,
        ioReadKb: readKb,
        ioWriteKb: writeKb,
        erholungMs: erhMs,
      };
      ergebnisse.push(stufe);
      console.log(
        `VU ${String(aktive.length).padStart(3)}: ${flows} flows (${flowsMin}/min, ${rps} RPS) | ` +
        `p50=${p50}ms p95=${p95}ms p99=${p99}ms max=${max}ms | ` +
        `2xx=${codes.ok2xx} 409=${codes.conflict409} 429=${codes.rate429} 4xx=${codes.other4xx} 5xx=${codes.err5xx} netz=${codes.netz} | ` +
        `CPU=${cpuPct}% RSS=${peakRss}MB IO=${readKb}/${writeKb}KB erh=${erhMs}ms`,
      );

      if (peakRss > MAX_RSS_MB) { abgebrochen = true; abbruchGrund = `RSS ${peakRss} MB > Limit ${MAX_RSS_MB} MB`; }
      else if (errRate > MAX_5XX_RATE) { abgebrochen = true; abbruchGrund = `5xx/Netz-Fehlerrate ${stufe.fehler5xxNetzPct}% > ${MAX_5XX_RATE * 100}%`; }
      else if (p95 > MAX_P95_ABBRUCH_MS) { abgebrochen = true; abbruchGrund = `p95 ${p95} ms > Limit ${MAX_P95_ABBRUCH_MS} ms`; }
    }

    /* Datenintegrität nach Lastende: jeder bestätigte Stempel muss exakt gespeichert sein */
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
    for (const schluessel of bestaetigteStempel) {
      const [raum, personId] = schluessel.split("|");
      const m = raumDaten.get(raum);
      const eintrag = m?.einstempeln?.[`${personId}|${HEUTE}`];
      if (!eintrag) verluste += 1;
    }

    const bericht = {
      zeitpunkt: new Date().toISOString(),
      ziel: "127.0.0.1 (Wegwerfserver)",
      mix: "60% MA / 20% Planer / 10% Leitung / 5% Betriebsrat / 5% Betreiber",
      stufen: ergebnisse,
      integritaet: {
        bestaetigteStempel: bestaetigteStempel.size,
        verluste,
        unlesbareRaeume: unlesbar,
        ok: verluste === 0 && unlesbar === 0,
      },
      abbruchGrund,
    };

    console.log(`Integrität: bestätigte Stempel=${bestaetigteStempel.size}, Verluste=${verluste}, unlesbare Räume=${unlesbar}`);
    if (JSON_OUT) await writeFile(JSON_OUT, JSON.stringify(bericht, null, 2));
    if (!bericht.integritaet.ok) process.exitCode = 1;
  } finally {
    stoppen();
    await new Promise((r) => setTimeout(r, 200));
    await rm(daten, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error("Lasttest fehlgeschlagen:", e);
  process.exit(1);
});
