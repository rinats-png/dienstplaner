/* ==========================================================================
   WP-07b, N-07b-1 „lokal“ — Antwortabbruch NACH der Speicherung unter Stempellast (E-WP07B-LAST, AO-7)

   Die Lücke aus dem Paketabschluss von WP-07b: Der Stempel ist gespeichert, die Antwort kommt nicht an (Abbruch, 500),
   und das unter Last. Echt nachweisbar ist das nur auf Staging/VPS; hier wird es so weit wie lokal möglich angenähert:

     - ein ECHTER Serverprozess (`node server.mjs`, Dateiablage, Wegwerfordner, nur Loopback),
     - davor ein fehlereinspeisender Loopback-Proxy: Er reicht die Anfrage durch, wartet, bis der Server die Antwort
       vollständig geliefert hat (der Stempel ist dann gespeichert), und kappt DANN die Verbindung zum Client
       (Socket zerstört, keine Antwort) oder ersetzt die Antwort durch einen 500,
     - viele Beschäftigte stempeln gleichzeitig (Schichtwechsel: erst Beginn, dann Ende) und wiederholen mit
       GLEICHER clientEventId (wie `stempelpuffer.js`: 0/5xx/408/429 = vorübergehend, Kennung bleibt),
     - in zwei Läufen wird der Server mitten in der Last neu gestartet (SIGTERM bzw. SIGKILL; Szenario 6 unter Last).

   Geprüft wird am Ende im gespeicherten Bestand: genau ein Stempel je Ereignis, keine Doppelstempel, die Zeit der
   letzten Antwort ist die des ersten Mals, Ist (erfassung) passt zum Stempel, der Monatsabschluss läuft ohne
   Änderung der Stempel durch, und eine Wiederholung NACH dem Abschluss legt nichts Neues an.

   Grenze (ehrlich, steht auch im Nachweis): Der Abbruch wird vom Proxy hergestellt, nicht von einer echten Platte,
   einem echten Netz oder dem Reverse Proxy der Produktion; ein serverseitiger 500 nach dem Schreiben kommt im Code
   nicht vor und wird deshalb nur als Antwortersatz am Proxy nachgestellt. Stufe `stagingGeprueft` bleibt false.

   Ausgabe: Je Lauf eine Zeile `N07B-ZAHLEN {...}` (Anfragen, gekappte Antworten, eingespeiste 500, Wiederholungen).
   Nur synthetische Daten, nur Loopback, Wegwerfordner; die Prozesse werden in afterAll garantiert beendet.
   ========================================================================== */
// zeit-ok: Der Server läuft als eigener Prozess mit echter Uhr; Fristen, Wartezeiten und der Zeitstempel der Ereignisse
// kommen aus der echten Uhr, eine feste Uhr gäbe es nur im Testprozess und würde den Serverprozess nicht erreichen.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer, request as httpAnfrage } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LIMIT = 240000;
const ALLE_PORTS = [];                       // geöffnete Hörer, zum Aufräumen
const KINDER = new Set();                    // gestartete Serverprozesse, zum Aufräumen

let basis, daten, zustand, B, S, laden;

const PFEFFER = "pfeffer-wp07b-last-0123456789abcdef";
const heuteBerlin = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
const freierPort = () => new Promise((ok) => { const x = createServer(); x.listen(0, "127.0.0.1", () => { const p = x.address().port; x.close(() => ok(p)); }); });

/** Gleichverteilte Zahl in [0,1) aus Lauf-Samen, Ereignis und Nummer der gespeicherten Antwort: unabhängig von der Reihenfolge. */
const wuerfel = (samen, id, n) => createHash("sha256").update(`${samen}|${id}|${n}`).digest().readUInt32BE(0) / 2 ** 32;
/** Kennung je (Lauf, Person, Art): stabil, gültiges UUID-Format. */
const ereignisKennung = (lauf, person, art) => {
  const h = createHash("sha256").update(`wp07b-last|${lauf}|${person}|${art}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

/* ------------------------------ Server ------------------------------------ */
function serverStarten(port) {
  let log = "";
  const p = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(port), CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: zustand,
      CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER, CENTRIC_ADMIN: "wp07b-verwalter-0815", NODE_ENV: "production",
      NODE_OPTIONS: "", CENTRIC_AUFRAEUMEN: "aus", CENTRIC_ZUSTELL_TAKT: "aus", RESEND_API_KEY: "", CENTRIC_MAIL_WEG: "" } });
  p.stdout.on("data", (d) => { log += d; });
  p.stderr.on("data", (d) => { log += d; });
  KINDER.add(p);
  p.once("exit", () => KINDER.delete(p));
  const ende = new Promise((ok) => p.once("exit", (c, sig) => ok({ code: c, signal: sig })));
  return { p, ende, log: () => log };
}
async function serverBereit(s, port) {
  for (let i = 0; i < 400; i++) {
    if (await fetch(`http://127.0.0.1:${port}/gesund`).then((a) => a.arrayBuffer().then(() => true), () => false)) return;
    if (s.p.exitCode !== null) throw new Error(`Server beendet (${s.p.exitCode}):\n${s.log()}`);
    await warte(50);
  }
  throw new Error(`Server nicht bereit:\n${s.log()}`);
}

/* ------------------------------ Proxy ------------------------------------- */
/**
 * Loopback-Proxy vor dem Server. Für POST /api/stempeln: Hat der Server mit 200 geantwortet (= gespeichert), wird die
 * Antwort je nach Würfel (Lauf, Ereignis, Nummer der gespeicherten Antwort) gekappt oder durch 500 ersetzt. Ab der
 * `MAX_FEHLER`-ten gespeicherten Antwort desselben Ereignisses geht sie immer durch (begrenzt die Laufzeit und die
 * Last je Person unter der Lastbremse des Servers).
 */
const MAX_FEHLER = 3;
async function proxyStarten({ samen, pKappen, p500, ziel }) {
  const z = { anfragen: 0, gespeichert200: 0, gekappt: 0, fehler500: 0, durchgereicht200: 0, andere: {}, zielAus: 0 };
  const jeKennung = new Map();               // Kennung -> Anzahl gespeicherter (200) Antworten bisher
  const srv = createServer((req, res) => {
    const teile = [];
    req.on("data", (c) => teile.push(c));
    req.on("end", () => {
      const rumpf = Buffer.concat(teile);
      const stempel = req.method === "POST" && req.url === "/api/stempeln";
      if (stempel) z.anfragen += 1;
      let kennung = null;
      if (stempel) { try { kennung = JSON.parse(rumpf.toString("utf8")).clientEventId; } catch { /* leer */ } }
      const auf = httpAnfrage({ host: "127.0.0.1", port: ziel(), method: req.method, path: req.url, agent: false,
        headers: { ...req.headers, connection: "close" } }, (ur) => {
        const teileA = [];
        ur.on("data", (c) => teileA.push(c));
        ur.on("error", () => req.socket.destroy());
        ur.on("end", () => {
          const antwort = Buffer.concat(teileA);
          if (stempel) {
            if (ur.statusCode === 200) {
              z.gespeichert200 += 1;
              const n = (jeKennung.get(kennung) || 0) + 1;
              jeKennung.set(kennung, n);
              const w = n <= MAX_FEHLER ? wuerfel(samen, kennung, n) : 1;
              if (w < pKappen) { z.gekappt += 1; req.socket.destroy(); return; }         // gespeichert, Antwort weg
              if (w < pKappen + p500) {
                z.fehler500 += 1;
                res.writeHead(500, { "content-type": "application/json" });
                res.end(JSON.stringify({ fehler: "Interner Fehler (eingespeist)" }));
                return;
              }
              z.durchgereicht200 += 1;
            } else z.andere[ur.statusCode] = (z.andere[ur.statusCode] || 0) + 1;
          }
          const kopf = { ...ur.headers }; delete kopf.connection; delete kopf["transfer-encoding"];
          res.writeHead(ur.statusCode, { ...kopf, "content-length": antwort.length });
          res.end(antwort);
        });
      });
      auf.on("error", () => { if (stempel) z.zielAus += 1; req.socket.destroy(); });   // Server nicht erreichbar: keine Antwort
      auf.end(rumpf);
    });
  });
  const port = await new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok(srv.address().port)));
  ALLE_PORTS.push(srv);
  return { port, z, zu: () => new Promise((ok) => { srv.close(() => ok()); srv.closeAllConnections?.(); setTimeout(ok, 500); }) };
}

/* ------------------------------ Client ------------------------------------ */
/** Ein Stempelereignis mit Wiederholung bei 0/5xx/408/429 und GLEICHER Kennung (Verhalten von stempelpuffer.js). */
async function stempelnMitWiederholung({ port, token, art, id, bis, statistik, zeitfenster = 60000 }) {
  const url = `http://127.0.0.1:${port}/api/stempeln`;
  const frist = Date.now() + zeitfenster;
  for (let versuch = 1; ; versuch++) {
    statistik.versuche += 1;
    let status = 0, d = null, roh = "";
    try {
      const a = await fetch(url, { method: "POST", signal: AbortSignal.timeout(20000),
        headers: { origin: `http://127.0.0.1:${port}`, "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ art, clientEventId: id, erfasstAm: new Date().toISOString() }) });
      status = a.status; roh = await a.text();
      try { d = JSON.parse(roh); } catch { /* leer */ }
    } catch { status = 0; }
    if (status === 200) return { status, d, versuche: versuch };
    const vorlaeufig = status === 0 || status >= 500 || status === 408 || status === 429;
    if (!vorlaeufig) return { status, d, roh, versuche: versuch };                         // unerwartet: nicht wiederholt
    if (Date.now() > frist) return { status, d, roh, versuche: versuch, frist: true };
    statistik.wiederholungen += 1;
    if (status === 429) statistik.s429 += 1;
    await warte(status === 429 ? 1000 : Math.min(40 * versuch, 400) + (parseInt(id.slice(0, 2), 16) % 30));
  }
}

/* ------------------------------ Lauf -------------------------------------- */
const person = (id, rolle = "mitarbeiter") => ({ id, vorname: "V", nachname: id, rolle, bereich: "e1", status: "aktiv",
  geburtstag: "1985-01-01", wochenstunden: 39, eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });

/** Vormonat (JJJJ-MM) des heutigen Berliner Tages: Abschließen lässt sich nur ein vergangener Monat. */
const vormonat = () => {
  const [j, m] = heuteBerlin().slice(0, 7).split("-").map(Number);
  return m === 1 ? `${j - 1}-12` : `${j}-${String(m - 1).padStart(2, "0")}`;
};

async function raumAnlegen(name, ids) {
  /* Im Vormonat steht für zwei Personen je ein bestätigter Früh-Dienst: Der Monatsabschluss hat etwas zu schließen. */
  const vm = vormonat(), abw = {}, erf = {};
  for (const pid of ids.slice(0, 2)) for (const t of ["05", "06"]) {
    abw[`${pid}|${vm}-${t}`] = "F";
    erf[`${pid}|${vm}-${t}`] = { start: null, ende: null, bestaetigt: true, grund: "" };
  }
  await B.bestandSchreiben(laden(), name, { version: 9, mandanten: [{ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
    personen: [person("l1", "leitung"), ...ids.map((i) => person(i))], abweichungen: abw, abwesenheiten: [], erfassung: erf, einstempeln: {},
    anfragen: [], nachrichten: [], monatsabschluss: {} }] }, { durch: "Pruefung" });
  const tok = async (pid, rolle) => (await S.sitzungAnlegen({ bestand: name, name: pid, rolle, person: pid, betrieb: 0, mandantId: "m1", einheit: null },
    3 * 3600 * 1000)).token;
  const t = {};
  for (const i of ids) t[i] = await tok(i, "mitarbeiter");
  return { name, ids, tokens: t, leitung: await tok("l1", "leitung") };
}
const mandantLesen = async (raum) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];

/** Alle Ereigniskennungen der Stempel einer Person (Beginn, Ende, zweites Paar), je Vorkommen. */
function kennungenDerStempel(m, pid) {
  const aus = [];
  for (const [k, e] of Object.entries(m.einstempeln || {})) {
    if (!k.startsWith(`${pid}|`) || !e) continue;
    for (const x of [e, e.abschnitt2]) {
      if (!x) continue;
      if (x.ereignisStart) aus.push(x.ereignisStart);
      if (x.ereignisEnde) aus.push(x.ereignisEnde);
    }
  }
  return aus;
}

async function lauf({ nr, samen, personenJeRaum, pKappen, p500, neustart }) {
  const kopf = `lauf${nr}`;
  const ids = (r) => Array.from({ length: personenJeRaum }, (_, i) => `${r}${i + 1}`);
  const raeume = [await raumAnlegen(`${kopf}-a`, ids("a")), await raumAnlegen(`${kopf}-b`, ids("b"))];
  const serverPort = await freierPort();
  let server = serverStarten(serverPort);
  await serverBereit(server, serverPort);
  const proxy = await proxyStarten({ samen, pKappen, p500, ziel: () => serverPort });
  const statistik = { versuche: 0, wiederholungen: 0, s429: 0, wiederholtAntworten: 0, unerwartet: [], neustartNach: null, neustartArt: neustart };

  /* Neustart mitten in der Last: sobald ein Drittel der Ereignisse gespeichert ist (gezählt am Proxy). */
  const gesamtEreignisse = personenJeRaum * 2 * 2;
  let neustartLauf = Promise.resolve();
  if (neustart) {
    neustartLauf = (async () => {
      while (proxy.z.gespeichert200 < Math.floor(gesamtEreignisse / 3)) await warte(5);
      statistik.neustartNach = proxy.z.gespeichert200;
      const alt = server;
      alt.p.kill(neustart === "KILL" ? "SIGKILL" : "SIGTERM");
      statistik.neustartAlt = await alt.ende;
      server = serverStarten(serverPort);                                           // gleiche Ablage, gleiche Adresse
      await serverBereit(server, serverPort);
    })();
  }

  /* Monatsabschluss (Vormonat) MITTEN in der Last: sobald ein Viertel der Ereignisse gespeichert ist, schließen beide Leitungen. */
  const vm = vormonat();
  const abschluss = [];
  const abschlussLauf = (async () => {
    while (proxy.z.gespeichert200 < Math.floor(gesamtEreignisse / 4)) await warte(5);
    await Promise.all(raeume.map(async (r) => {
      for (let v = 1; v <= 30; v++) {                                     // bei Neustart/Bremse/Konflikt erneut, bis der Abschluss steht
        let status = 0;
        try {
          const a = await fetch(`http://127.0.0.1:${serverPort}/api/monatsabschluss`, { method: "POST", signal: AbortSignal.timeout(20000),
            headers: { origin: `http://127.0.0.1:${serverPort}`, "content-type": "application/json", authorization: `Bearer ${r.leitung}` },
            body: JSON.stringify({ monat: vm, aktion: "abschliessen", trotzPrueffaellen: true }) });
          status = a.status; await a.text();
        } catch { status = 0; }
        abschluss.push({ raum: r.name, versuch: v, status });
        if (status === 200 || status === 409 && v > 1) return;
        await warte(status === 429 ? 1500 : 200);
      }
    }));
  })();

  /* Schichtwechsel: alle Beschäftigten gleichzeitig; je Person erst Beginn, dann (nach der Bestätigung) Ende. */
  const alle = raeume.flatMap((r) => r.ids.map((pid) => ({ raum: r, pid })));
  const ergebnisse = await Promise.all(alle.map(async ({ raum, pid }) => {
    const token = raum.tokens[pid];
    const rs = [];
    for (const art of ["start", "ende"]) {
      const id = ereignisKennung(`${kopf}|${raum.name}`, pid, art);
      const e = await stempelnMitWiederholung({ port: proxy.port, token, art, id, statistik });
      if (e.status === 200 && e.d && e.d.wiederholt === true) statistik.wiederholtAntworten += 1;
      if (e.status !== 200) statistik.unerwartet.push({ pid, art, status: e.status, frist: !!e.frist, text: String(e.roh || "").slice(0, 120) });
      rs.push({ pid, raum: raum.name, art, id, e });
      if (e.status !== 200) break;
      if (art === "start") await warte(150);
    }
    return rs;
  }));
  await neustartLauf;
  await abschlussLauf;

  /* ---- Prüfung am gespeicherten Bestand ---- */
  const befund = { doppelt: [], fehlt: [], fremd: [], zeitAbweichung: [], istAbweichung: [] };
  let gespeicherteStempel = 0;
  for (const r of raeume) {
    const m = await mandantLesen(r.name);
    for (const pid of r.ids) {
      const soll = ["start", "ende"].map((a) => ereignisKennung(`${kopf}|${r.name}`, pid, a));
      const ist = kennungenDerStempel(m, pid);
      gespeicherteStempel += ist.length;
      for (const id of soll) {
        const n = ist.filter((x) => x === id).length;
        if (n === 0) befund.fehlt.push(`${pid}:${id.slice(0, 8)}`);
        if (n > 1) befund.doppelt.push(`${pid}:${id.slice(0, 8)}×${n}`);
      }
      for (const id of ist) if (!soll.includes(id)) befund.fremd.push(`${pid}:${id.slice(0, 8)}`);
      /* Zeit der letzten (bestätigten) Antwort = gespeicherte Zeit; Ist (erfassung) passt zum Stempel. */
      const mein = ergebnisse.flat().filter((x) => x.pid === pid && x.raum === r.name && x.e.status === 200);
      const tag = Object.keys(m.einstempeln || {}).find((k) => k.startsWith(`${pid}|`));
      const e = tag ? m.einstempeln[tag] : null;
      for (const x of mein) {
        if (!e || (x.e.d || {}).zeit !== e[x.art]) befund.zeitAbweichung.push(`${pid}:${x.art}`);
      }
      const ref = tag ? (m.erfassung || {})[tag] : null;
      if (e && e.ende && (!ref || ref.ende !== e.ende)) befund.istAbweichung.push(`${pid}:ende`);
    }
  }
  const erwartet = alle.length * 2;

  /* ---- Monatsabschluss: Vormonat geschlossen, seine Ist-Zeilen unberührt; danach Wiederholung aller Ereignisse ---- */
  const vormonatStand = (m) => JSON.stringify([Object.entries(m.erfassung || {}).filter(([k]) => k.includes(`|${vm}-`)).sort(),
    Object.entries(m.abweichungen || {}).filter(([k]) => k.includes(`|${vm}-`)).sort()]);
  const abgeschlossen = [], vormonatUnveraendert = [];
  for (const r of raeume) {
    const m = await mandantLesen(r.name);
    abgeschlossen.push((m.monatsabschluss || {})[vm]?.abgeschlossen === true);
    const soll = {}; const sollAbw = {};
    for (const pid of r.ids.slice(0, 2)) for (const t of ["05", "06"]) {
      soll[`${pid}|${vm}-${t}`] = { start: null, ende: null, bestaetigt: true, grund: "" }; sollAbw[`${pid}|${vm}-${t}`] = "F";
    }
    vormonatUnveraendert.push(vormonatStand(m) === vormonatStand({ erfassung: soll, abweichungen: sollAbw }));
  }
  const nachAbschluss = [];
  for (const r of raeume) nachAbschluss.push(JSON.stringify((await mandantLesen(r.name)).einstempeln));
  /* Wiederholung der Ereignisse nach dem Abschluss (Antwort einmal verloren, Gerät sendet erst jetzt): keine neue Speicherung. */
  const nachher = { wiederholt: 0, andere: [] };
  for (const x of ergebnisse.flat().filter((y) => y.e.status === 200)) {
    const r = raeume.find((q) => q.name === x.raum);
    const a = await fetch(`http://127.0.0.1:${serverPort}/api/stempeln`, { method: "POST",
      headers: { origin: `http://127.0.0.1:${serverPort}`, "content-type": "application/json", authorization: `Bearer ${r.tokens[x.pid]}` },
      body: JSON.stringify({ art: x.art, clientEventId: x.id, erfasstAm: new Date().toISOString() }) });
    const t = await a.text(); let d = {}; try { d = JSON.parse(t); } catch { /* leer */ }
    if (a.status === 200 && d.wiederholt === true) nachher.wiederholt += 1;
    else if (a.status === 429) { await warte(1500); nachher.andere.push({ status: 429 }); }
    else nachher.andere.push({ status: a.status, code: d.code || null });
  }
  const nachWiederholung = [];
  for (const r of raeume) nachWiederholung.push(JSON.stringify((await mandantLesen(r.name)).einstempeln));

  await proxy.zu();
  const letzter = server;
  letzter.p.kill("SIGTERM");
  await Promise.race([letzter.ende, warte(5000)]);

  const zahlen = { lauf: nr, samen, personen: alle.length, ereignisse: erwartet, gespeicherteStempel,
    anfragenAmProxy: proxy.z.anfragen, gespeichert200: proxy.z.gespeichert200, gekapptNachSpeicherung: proxy.z.gekappt,
    fehler500Eingespeist: proxy.z.fehler500, durchgereicht: proxy.z.durchgereicht200, zielNichtErreichbar: proxy.z.zielAus,
    abgewieseneAntworten: proxy.z.andere, clientVersuche: statistik.versuche, wiederholungen: statistik.wiederholungen,
    davon429: statistik.s429, antwortenWiederholt: statistik.wiederholtAntworten, neustart: neustart || null,
    neustartNachGespeichert: statistik.neustartNach, abschlussVersuche: abschluss.length, wiederholungNachAbschluss: nachher.wiederholt };
  console.log(`N07B-ZAHLEN ${JSON.stringify(zahlen)}`);
  return { zahlen, befund, statistik, erwartet, gespeicherteStempel, abschluss, abgeschlossen, vormonatUnveraendert, nachAbschluss, nachWiederholung,
    nachher, proxy: proxy.z, serverLog: letzter.log(), alt: statistik.neustartAlt };
}

beforeAll(async () => {
  basis = await mkdtemp(path.join(tmpdir(), "centric-wp07b-last-"));
  daten = path.join(basis, "daten"); zustand = path.join(basis, "zustand");
  const { mkdir } = await import("node:fs/promises");
  await mkdir(daten, { recursive: true }); await mkdir(zustand, { recursive: true });
  process.env.CENTRIC_DATEN = daten;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  S = await import("../server/lib/sitzungen.mjs");
}, 60000);

afterAll(async () => {
  for (const p of KINDER) { try { p.kill("SIGKILL"); } catch { /* weg */ } }
  for (const s of ALLE_PORTS) { try { s.close(); s.closeAllConnections?.(); } catch { /* weg */ } }
  if (basis) await rm(basis, { recursive: true, force: true });
}, 60000);

/* Fünf Läufe ohne Neustart und zwei mit (zusammen sieben), mit unterschiedlicher Mischung aus Kappen und 500. */
const LAEUFE = [
  { nr: 1, samen: "s1", personenJeRaum: 24, pKappen: 0.35, p500: 0.00, neustart: null },
  { nr: 2, samen: "s2", personenJeRaum: 24, pKappen: 0.20, p500: 0.20, neustart: null },
  { nr: 3, samen: "s3", personenJeRaum: 24, pKappen: 0.00, p500: 0.40, neustart: null },
  { nr: 4, samen: "s4", personenJeRaum: 24, pKappen: 0.40, p500: 0.10, neustart: null },
  { nr: 5, samen: "s5", personenJeRaum: 30, pKappen: 0.25, p500: 0.15, neustart: null },
  { nr: 6, samen: "s6", personenJeRaum: 24, pKappen: 0.25, p500: 0.10, neustart: "TERM" },
  { nr: 7, samen: "s7", personenJeRaum: 24, pKappen: 0.25, p500: 0.10, neustart: "KILL" },
];

describe("N-07b-1 lokal: Antwortabbruch nach Speicherung unter Stempellast (echter Server, Loopback-Proxy)", { timeout: LIMIT }, () => {
  it.each(LAEUFE)("Lauf $nr (Samen $samen, kappen $pKappen, 500 $p500, Neustart $neustart)", async (cfg) => {
    const r = await lauf(cfg);
    const info = () => `${JSON.stringify(r.zahlen)}\nBefund ${JSON.stringify(r.befund)}\nUnerwartet ${JSON.stringify(r.statistik.unerwartet)}\nLog ${r.serverLog.slice(-600)}`;
    /* Die Einspeisung hat wirklich stattgefunden (sonst bewiese der Lauf nichts). */
    expect(r.zahlen.gekapptNachSpeicherung + r.zahlen.fehler500Eingespeist, info()).toBeGreaterThan(r.zahlen.ereignisse * 0.15);
    expect(r.zahlen.wiederholungen, info()).toBeGreaterThan(0);
    expect(r.zahlen.antwortenWiederholt, `Antworten „wiederholt“ fehlen: ${info()}`).toBeGreaterThan(0);
    /* Jede Person erhält für beide Ereignisse am Ende ein 200, kein anderer Status. */
    expect(r.statistik.unerwartet, info()).toEqual([]);
    /* Genau ein Stempel je Ereignis, keine Doppelstempel, keine fremden Kennungen. */
    expect(r.befund.doppelt, info()).toEqual([]);
    expect(r.befund.fehlt, info()).toEqual([]);
    expect(r.befund.fremd, info()).toEqual([]);
    expect(r.gespeicherteStempel, info()).toBe(r.erwartet);
    /* Antwort und Speicher stimmen überein (Zeit des ersten Mals), Ist passt zum Stempel. */
    expect(r.befund.zeitAbweichung, info()).toEqual([]);
    expect(r.befund.istAbweichung, info()).toEqual([]);
    /* Monatsabschluss (Vormonat) mitten in der Last: geschlossen, Ist-Zeilen unberührt; die Stempel wurden davon nicht berührt,
       und eine Wiederholung aller Ereignisse danach legt nichts Neues an. */
    expect(r.abgeschlossen, JSON.stringify(r.abschluss)).toEqual([true, true]);
    expect(r.vormonatUnveraendert).toEqual([true, true]);
    expect(r.nachWiederholung, `Wiederholung nach Abschluss: ${JSON.stringify(r.nachher)}`).toEqual(r.nachAbschluss);
    expect(r.nachher.andere, "Wiederholung nach dem Abschluss wurde nicht als „wiederholt“ beantwortet").toEqual([]);
    if (cfg.neustart) {
      expect(r.zahlen.neustartNachGespeichert, info()).toBeGreaterThan(0);
      expect(r.alt && (cfg.neustart === "KILL" ? r.alt.signal : r.alt.signal || r.alt.code === 0), JSON.stringify(r.alt)).toBeTruthy();
      expect(r.zahlen.zielNichtErreichbar, "Der Neustart traf keine Anfrage (Last zu kurz)").toBeGreaterThan(0);
    }
  });

  it("Gegenprobe: der Würfel ist je Ereignis und Nummer stabil und von der Reihenfolge unabhängig", () => {
    const id = ereignisKennung("x", "p1", "start");
    expect(wuerfel("s", id, 1)).toBe(wuerfel("s", id, 1));
    expect(wuerfel("s", id, 1)).not.toBe(wuerfel("s", id, 2));
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
