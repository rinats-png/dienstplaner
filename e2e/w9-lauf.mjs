#!/usr/bin/env node
/* W9-C: Echte Chromium-Playwright-Prüfungen für die Welle-8-Oberflächen und den mobilen Dunkelmodus.

   Startet einen einzelnen Wegwerf-Server (server.mjs) auf 127.0.0.1 (Vorgabe Port 3245) mit NODE_ENV=production
   (damit das Ablösebuch echt gebunden und die Statusprojektion echt gesiegelt ist), frischer Wegwerfablage und genau
   den Schaltern aus dem W9-Auftrag. Keine echten Daten, keine Änderungen außerhalb dieses Wegwerflaufs; Zugangscodes
   und TOTP-Geheimnisse liegen nur in einer 0600-Datei im Wegwerfordner und werden nie ausgegeben. */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.E2E_W9_PORT || process.env.E2E_PORT || 3245);
const BASIS = `http://127.0.0.1:${PORT}`;
const DIST = path.resolve(process.env.E2E_DIST || path.join(WURZEL, "dist"));
const RAUM = "e2e-w9";
const MONAT = "2026-11";
const RETTUNG_TAG = "2026-12-10";
const P1_ADRESSE = "p1-w9@example.org";
const P2_ADRESSE = "p2-w9@example.org";

if (!existsSync(path.join(DIST, "index.html"))) {
  console.error(`dist fehlt unter ${DIST} — zuerst npm run build ausführen.`);
  process.exit(2);
}

const zufall = () => randomBytes(16).toString("hex");
const daten = await mkdtemp(path.join(tmpdir(), "centric-w9-daten-"));
const zustand = `${daten}-zustand`;
const geheim = await mkdtemp(path.join(tmpdir(), "centric-w9-geheim-"));
const statusDir = path.join(zustand, "sicherung-status");
const pfeffer = `w9-pfeffer-${zufall()}-${zufall()}`;
const admin = `w9-admin-${zufall()}`;

const serverEnv = {
  ...process.env,
  NODE_ENV: "production",
  CENTRIC_LAUSCHADRESSE: "127.0.0.1",
  PORT: String(PORT),
  CENTRIC_STATIK: DIST,
  CENTRIC_DATEN: daten,
  CENTRIC_ZUSTAND: zustand,
  CENTRIC_ABLAGE: "dateien",
  CENTRIC_ADMIN: admin,
  CENTRIC_PFEFFER: pfeffer,
  CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1",
  CENTRIC_AUFRAEUMEN: "aus",
  CENTRIC_ZUSTELL_TAKT: "aus",
  CENTRIC_UEBERWACHUNG: "aus",
  CENTRIC_LOHN_FREIGABE_PERSON: "true",
  CENTRIC_LOHN_ZWEITE_FREIGABE: "true",
  CENTRIC_KLAERUNGSBERICHT: "true",
  CENTRIC_KORREKTUR_KLAERUNGSFRIST: "true",
  CENTRIC_KONTOWIEDERHERSTELLUNG: "1",
  CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG: "true",
  CENTRIC_ABLOESEBUCH: "true",
  CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: path.join(statusDir, "widerrufbuch-status.json"),
};

// Eigener Prozesskontext für den Seed über die echten Server-Bibliotheken.
Object.assign(process.env, serverEnv);

let srv = null;
const aufraeumen = async () => {
  if (srv && srv.exitCode === null) {
    srv.kill("SIGTERM");
    await new Promise((ok) => {
      const t = setTimeout(() => { try { srv.kill("SIGKILL"); } catch { /* weg */ } ok(); }, 4000);
      srv.once("exit", () => { clearTimeout(t); ok(); });
    });
  }
  await rm(daten, { recursive: true, force: true }).catch(() => {});
  await rm(zustand, { recursive: true, force: true }).catch(() => {});
  await rm(geheim, { recursive: true, force: true }).catch(() => {});
};

const tagIso = (tag, hm) => new Date(`${tag}T${hm}:00+01:00`).toISOString();
const neuerCode = () => {
  const z = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const b = randomBytes(12);
  let s = "";
  for (let i = 0; i < 12; i++) s += z[b[i] % z.length];
  return `W9-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
};
const person = (id, vorname, nachname, rolle, e1, extra = {}) => ({
  id, vorname, nachname, rolle, status: "aktiv", eintritt: "2020-01-01",
  zugehoerigkeit: [{ einheitId: e1, ab: "2020-01-01" }], wochenstunden: 39,
  bereich: "ALLE", qualifikationen: [], imSchichtdienst: rolle === "mitarbeiter",
  geburtstag: "1985-01-01", angelegenheitsHinweis: undefined, ...extra,
});

try {
  const { getStore } = await import("../server/lib/ablage.mjs");
  const { baueLeerenBetrieb } = await import("../server/lib/leerbetrieb.mjs");
  const B = await import("../server/lib/bestand.mjs");
  const G = await import("../server/lib/gestalt.mjs");
  const K = await import("../server/lib/konten.mjs");
  const CODES = await import("../server/lib/codes.mjs");
  const ZF = await import("../server/lib/zweifaktor.mjs");
  const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  const AC = await import("../server/lib/accounts.mjs");
  const LZ = await import("../server/lib/lohnfreigabe-zugang.mjs");
  const WB = await import("../server/lib/widerrufbuch.mjs");
  const KB = await import("../server/lib/kontowiderrufbuch.mjs");
  const WS = await import("../server/lib/widerrufbuchsicherung.mjs");
  const SS = await import("../server/lib/sicherungsstatus.mjs");
  const { abschliessen } = await import("../server/lib/monatsabschluss.mjs");

  const store = getStore({ name: "centric", consistency: "strong" });
  await LZ.widerrufbuchLaden();
  const buchStand = LZ.buchStand();
  if (!buchStand || !buchStand.generation) throw new Error("Widerrufbuch-Generation fehlt.");

  const jetzt = Date.now();
  const alt = new Date(jetzt - 60 * 86400000).toISOString();
  const vor20 = new Date(jetzt - 20 * 86400000).toISOString();
  const heuteIso = new Date(jetzt).toISOString();

  // Betrieb A (m-a): genau eine Leitung (l1) → Vergabe an p1 wartet auf Betreiberfreigabe;
  // p2 hat bereits ein wirksames Lohnfreigaberecht (vor 20 Tagen vom Betreiber freigegeben, Karenz abgelaufen).
  const gA = baueLeerenBetrieb({ name: "W9 Haus Lohnfreigabe", branche: "pflege", email: "w9-a@example.invalid", land: "HE", raum: RAUM });
  let mA = gA.mandanten[0];
  mA.id = "m-a"; mA.status = "aktiv"; mA.name = "W9 Haus Lohnfreigabe";
  const eA = mA.einheiten[0].id;
  mA.dienstarten = [{ ...mA.dienstarten[0], id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel",
    mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} }];
  mA.zuschlaege = [{ id: "z-sa", art: "samstag", name: "Samstag", prozent: 10, aktiv: true }];
  mA.personen = [
    person("l1", "Leitung", "W9A", "leitung", eA, { personalnummer: "W9-L1", angelegtAm: alt }),
    person("p1", "Planer", "Wartend", "planer", eA, { personalnummer: "W9-P1", angelegtAm: alt }),
    person("p2", "Planer", "Aktiv", "planer", eA, { personalnummer: "W9-P2", angelegtAm: alt,
      lohnfreigabe: {
        am: vor20, von: "l1", rolle: "planer", kennung: `lf-${"d4".repeat(12)}`, buch: buchStand.generation,
        betreiberFreigabe: { status: "freigegeben", am: vor20, von: "betreiber" },
      } }),
    person("a1", "Mitarbeit", "W9A", "mitarbeiter", eA, { personalnummer: "W9-A1", angelegtAm: alt }),
  ];
  mA.abweichungen = {};
  mA.erfassung = {};
  mA.einstempeln = {};
  for (const t of ["02", "03", "04", "05", "07"]) {
    mA.abweichungen[`a1|${MONAT}-${t}`] = "F";
    mA.erfassung[`a1|${MONAT}-${t}`] = { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" };
    mA.einstempeln[`a1|${MONAT}-${t}`] = { start: "06:00", startAm: tagIso(`${MONAT}-${t}`, "06:00"), ende: "14:00", endeAm: tagIso(`${MONAT}-${t}`, "14:00") };
  }
  // Für den mobilen Kalender in „Mein Plan“ (aktueller Monat Dezember 2026).
  for (const t of ["18", "19", "20", "21"]) mA.abweichungen[`a1|2026-12-${t}`] = "F";
  const ab = abschliessen(mA, { monat: MONAT, trotzPrueffaellen: true }, { personId: "l1", name: "Leitung W9A", rolle: "leitung" },
    new Date(vor20), "ma-w9-1", "2026-12-01");
  if ("status" in ab) throw new Error(`Abschluss Seed fehlgeschlagen: ${ab.grund}`);
  mA = ab.mandant;

  // Betrieb R (m-r): zwei Leitungen (l9 alt, l7 heute angelegt) für den Klärungsfall + Datenrettungsauftrag.
  const gR = baueLeerenBetrieb({ name: "W9 Haus Datenrettung", branche: "pflege", email: "w9-r@example.invalid", land: "HE", raum: RAUM });
  const mR = gR.mandanten[0];
  mR.id = "m-r"; mR.status = "aktiv"; mR.name = "W9 Haus Datenrettung";
  const eR = mR.einheiten[0].id;
  mR.dienstarten = [{ ...mR.dienstarten[0], id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel" }];
  mR.personen = [
    person("l9", "Laura", "Klaerung", "leitung", eR, { personalnummer: "W9-L9", angelegtAm: alt }),
    person("l7", "Lukas", "Neu", "leitung", eR, { personalnummer: "W9-L7", angelegtAm: heuteIso }),
  ];
  mR.einstempeln = { [`l9|${RETTUNG_TAG}`]: { start: "06:02", startAm: tagIso(RETTUNG_TAG, "06:02"), ende: "14:01", endeAm: tagIso(RETTUNG_TAG, "14:01") } };
  mR.erfassung = { [`l9|${RETTUNG_TAG}`]: { start: "06:02", ende: "14:01", bestaetigt: true, grund: "" } };

  // Betrieb V (m-v): eine Leitung für Vertretung / Rückrufweg.
  const gV = baueLeerenBetrieb({ name: "W9 Haus Vertretung", branche: "pflege", email: "w9-v@example.invalid", land: "HE", raum: RAUM });
  const mV = gV.mandanten[0];
  mV.id = "m-v"; mV.status = "aktiv"; mV.name = "W9 Haus Vertretung";
  const eV = mV.einheiten[0].id;
  mV.personen = [
    person("lv1", "Vera", "Vertretung", "leitung", eV, { personalnummer: "W9-LV1", angelegtAm: alt }),
  ];

  const gesamt = G.personenAngleichen({ version: 9, mandanten: [mA, mR, mV] });
  await B.bestandSchreiben(store, RAUM, gesamt, { durch: "W9-Seed (synthetisch)" });

  // Widerrufbücher und Statusprojektion zuerst echt initialisieren & siegeln (CENTRIC_ABLOESEBUCH=true prüft sie fail-closed).
  await WB.buchGeprueft(store);
  await KB.kontobuchGeprueft(store);
  const letzteDir = path.join(statusDir, WS.LETZTE_KOPIE);
  await mkdir(letzteDir, { recursive: true });
  const siegleStatus = async () => {
    const kopien = {};
    for (const dateiName of Object.values(WS.BUECHER)) {
      const src = path.join(zustand, dateiName);
      if (existsSync(src)) {
        await copyFile(src, path.join(letzteDir, dateiName));
        kopien[dateiName] = await readFile(src);
      }
    }
    await writeFile(path.join(letzteDir, SS.KOPIEN_DATEI), JSON.stringify(SS.kopienBeglaubigen(kopien, pfeffer)));
    const jetztZ = new Date(Date.now()).toISOString().replace(/\.\d{3}Z$/, "Z");
    const repo = "0123456789abcdef";
    const snap = "a".repeat(64);
    const job = SS.projizieren(SS.ART_JOB, {
      art: "widerrufbuch", zeit: jetztZ, ergebnis: "ok", schritt: "fertig", code: 0,
      letzte_erfolgreiche: jetztZ, snapshot_id: snap, snapshots: 1, buecher: Object.keys(kopien).length,
      fehlend: 0, nachweis: "check+liste+rueckholung+siegel", repo, getrennt: "repo+passwort",
    }, pfeffer);
    const probe = SS.projizieren(SS.ART_PROBE, {
      art: "widerrufbuch-probe", zeit: jetztZ, ergebnis: "ok", schritt: "fertig", code: 0,
      snapshots: 1, neuester: snap, live_fehlend: 0, gegenprobe: "erkannt", gegenprobe_fehlend: 1,
      repo, getrennt: "repo+passwort", check: "read-data",
    }, pfeffer);
    await writeFile(path.join(statusDir, SS.JOB_DATEI), JSON.stringify(job));
    await writeFile(path.join(statusDir, SS.PROBE_DATEI), JSON.stringify(probe));
  };
  await siegleStatus();

  const kontoMit2FA = async (name, rolle, pid, betrieb, mandantId, angelegtAm, mitFaktor = true) => {
    const code = neuerCode();
    const schluessel = CODES.ablageSchluessel(code);
    await K.kontoSchreiben(store, schluessel, { name, bestand: RAUM, rolle, person: pid, betrieb, mandantId, demo: false, angelegt: angelegtAm });
    if (!mitFaktor) return { code, geheimnis: null };
    const id = rolle === "betreiber" ? BZ.betreiberZweifaktorId(schluessel) : BZ.rollenZweifaktorId(schluessel);
    const ein = await ZF.zweifaktorBeginnen(store, id, { name });
    if (!ein || !ein.geheimnis) throw new Error(`2FA beginnen fehlgeschlagen für ${name}: ${JSON.stringify(ein)}`);
    const g = ZF.base32Dekodieren(ein.geheimnis);
    const jetztMs = Date.now();
    const startSchritt = ZF.schrittZu(jetztMs) - 1;
    const best = await ZF.zweifaktorBestaetigen(store, id, ZF.hotp(g, startSchritt), jetztMs);
    if (!best || !best.ok) throw new Error(`2FA bestätigen fehlgeschlagen für ${name}: ${JSON.stringify(best)}`);
    if (angelegtAm === alt && pid && ["p1", "p2"].includes(pid)) {
      const zfStand = await store.get(`zweifaktor:${id}`, { type: "json" });
      await store.setJSON(`zweifaktor:${id}`, { ...zfStand, aktiviert: alt, begonnen: alt });
    }
    return { code, geheimnis: ein.geheimnis, letzterSchritt: startSchritt };
  };

  // Genau EIN Betreibercode (Pflicht für POST /api/vertretung/rueckrufweg-hinterlegen).
  const zugaenge = {
    betreiber: await kontoMit2FA("W9 Betreiber", "betreiber", null, 0, null, alt),
    l1: await kontoMit2FA("W9 Leitung A", "leitung", "l1", 0, "m-a", alt),
    p1: await kontoMit2FA("W9 Planer Wartend", "planer", "p1", 0, "m-a", alt),
    p2: await kontoMit2FA("W9 Planer Aktiv", "planer", "p2", 0, "m-a", alt),
    a1: await kontoMit2FA("W9 Mitarbeit A", "mitarbeiter", "a1", 0, "m-a", alt, false),
    l9: await kontoMit2FA("W9 Leitung L9", "leitung", "l9", 1, "m-r", alt),
    l7: await kontoMit2FA("W9 Leitung L7", "leitung", "l7", 1, "m-r", heuteIso),
    lv1: await kontoMit2FA("W9 Leitung V", "leitung", "lv1", 2, "m-v", alt),
  };

  // Bestätigte Eigenkontakte (>30 Tage) für p1 und p2.
  for (const [pid, email] of [["p1", P1_ADRESSE], ["p2", P2_ADRESSE]]) {
    const acc = await AC.accountAnlegen(store, { email, status: "aktiv", emailVerifiziertAm: alt });
    if (!acc.ok) throw new Error(`Eigenkontakt ${pid}: ${acc.grund}`);
    await store.setJSON(AC.accountSchluessel(email), { ...acc.account, erstellt: alt, aktualisiert: alt });
    const mg = await AC.mitgliedschaftAnlegen(store, { accountId: acc.account.id, raum: RAUM, betrieb: 0, mandantId: "m-a",
      person: pid, rolle: "planer", status: "aktiv" });
    if (!mg.ok) throw new Error(`Mitgliedschaft ${pid}: ${mg.grund}`);
  }

  // Statusprojektion nach dem Einrichten der Faktoren noch einmal frisch siegeln.
  await siegleStatus();

  // Wegwerfserver starten.
  let fehlerLog = "";
  srv = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, env: serverEnv, stdio: ["ignore", "pipe", "pipe"] });
  srv.stderr.on("data", (d) => { fehlerLog = (fehlerLog + d).slice(-3000); });
  srv.stdout.on("data", (d) => { if (/FEHLER|ALARM/.test(String(d))) fehlerLog = (fehlerLog + d).slice(-3000); });
  let da = false;
  for (let i = 0; i < 120 && !da && srv.exitCode === null; i++) {
    try { da = (await fetch(`${BASIS}/gesund`)).ok; } catch { await new Promise((r) => setTimeout(r, 200)); }
  }
  if (!da) throw new Error(`Wegwerf-Server startet nicht auf ${BASIS}. ${fehlerLog.slice(0, 400)}`);

  // Offenen Klärungsfall in m-r über den echten Server-Endpunkt anlegen (so entstehen klaerungBis & selbstKlaerung echt).
  const api = async (pfad, rumpf, token) => {
    const a = await fetch(`${BASIS}${pfad}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: BASIS, "x-forwarded-for": "10.99.0.1", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(rumpf),
    });
    const d = await a.json().catch(() => ({}));
    return { status: a.status, d };
  };
  const probeL1 = await api("/api/anmelden", { zugangscode: zugaenge.l1.code });
  if (probeL1.status !== 401 || probeL1.d.zweifaktor !== "erforderlich") {
    throw new Error(`2FA-Pflichtprobe l1 fehlgeschlagen (${probeL1.status}): ${JSON.stringify(probeL1.d)}`);
  }
  const g9 = ZF.base32Dekodieren(zugaenge.l9.geheimnis);
  const anm9 = await api("/api/anmelden", { zugangscode: zugaenge.l9.code, zweifaktor: ZF.hotp(g9, ZF.schrittZu(Date.now() + 30000)) });
  if (anm9.status !== 200) throw new Error(`l9-Anmeldung für Klärungsfall gescheitert (${anm9.status}): ${JSON.stringify(anm9.d)}`);
  const ka = await api("/api/korrektur-antrag", {
    datum: RETTUNG_TAG, start: "05:55", ende: "14:30", pause: 30, grund: "Übergabe dauerte länger als geplant (W9)",
  }, anm9.d.token);
  if (ka.status !== 200 || !ka.d.antrag?.id) throw new Error(`Klärungsfall-Antrag gescheitert (${ka.status}): ${JSON.stringify(ka.d)}`);

  const metaDatei = path.join(geheim, "w9-meta.json");
  await writeFile(metaDatei, JSON.stringify({
    basis: BASIS,
    raum: RAUM,
    monat: MONAT,
    rettungTag: RETTUNG_TAG,
    rettungAntragId: ka.d.antrag.id,
    p1Adresse: P1_ADRESSE,
    p2Adresse: P2_ADRESSE,
    zugaenge,
  }), { mode: 0o600 });

  const pwConfig = path.join(geheim, "playwright.w9.config.mjs");
  await writeFile(pwConfig, `export default {
  testDir: ${JSON.stringify(path.join(WURZEL, "e2e"))},
  outputDir: ${JSON.stringify(path.join(geheim, "test-results"))},
  testMatch: "w9-lohnfreigabe-notwege-dunkel.spec.mjs",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 240000,
  reporter: [["list"]],
  use: {
    baseURL: ${JSON.stringify(BASIS)},
    actionTimeout: 15000,
    headless: true,
    serviceWorkers: "block",
    reducedMotion: "reduce",
    locale: "de-DE",
    trace: "off",
    video: "off",
    screenshot: "off",
  },
};\n`);

  const args = process.argv.slice(2);
  const pw = spawn(process.execPath, [
    path.join(WURZEL, "node_modules", "@playwright", "test", "cli.js"),
    "test",
    "--config", pwConfig,
    "--workers=1",
    ...args,
  ], { cwd: WURZEL, stdio: "inherit", env: { ...process.env, E2E_W9_META: metaDatei } });

  const code = await new Promise((ok) => pw.on("exit", (c) => ok(c ?? 1)));
  await aufraeumen();
  process.exit(code);
} catch (err) {
  console.error("W9-Lauf gescheitert:", err && err.message ? err.message : err);
  await aufraeumen();
  process.exit(1);
}
