#!/usr/bin/env node
/* W14-A: Echte Chromium-Playwright-Prüfungen für die aktiven Betreiberfunktionen (bt-*),
   Vertragsdaten, Regelregister, Tarifwechsel mit Zustimmung, Ablösebuch (NODE_ENV=production)
   und kundenseitige Einzeldatei-Datensicherung + Wiederherstellung.

   Startet einen einzelnen Wegwerf-Server (server.mjs) auf 127.0.0.1 (Vorgabe Port 3248) mit
   NODE_ENV=production, frischer Wegwerfablage und allen produktiven W14-Schaltern.
   Keine echten Daten; Zugangscodes und TOTP-Geheimnisse liegen nur in einer 0600-Datei im
   Wegwerfordner und werden nie ausgegeben. */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Isolierter Seed-Aufruf für Test 10 (Ablösebuch-Sonderfälle ohne geteilten Modul-Cache).
if (process.argv[2] === "--subseed") {
  const mitRuecksprung = process.argv[3] === "ruecksprung";
  const subDaten = process.env.CENTRIC_DATEN;
  const subZustand = process.env.CENTRIC_ZUSTAND;
  const subStatusDir = path.dirname(process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS || path.join(subZustand, "sicherung-status", "widerrufbuch-status.json"));
  const subPfeffer = process.env.CENTRIC_PFEFFER;
  const { getStore } = await import("../server/lib/ablage.mjs");
  const K = await import("../server/lib/konten.mjs");
  const CODES = await import("../server/lib/codes.mjs");
  const ZF = await import("../server/lib/zweifaktor.mjs");
  const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  const WB = await import("../server/lib/widerrufbuch.mjs");
  const KB = await import("../server/lib/kontowiderrufbuch.mjs");
  const WS = await import("../server/lib/widerrufbuchsicherung.mjs");
  const SS = await import("../server/lib/sicherungsstatus.mjs");
  const store = getStore({ name: "centric", consistency: "strong" });
  await WB.buchGeprueft(store);
  await KB.kontobuchGeprueft(store);
  const code = `W14S-${randomBytes(6).toString("hex").toUpperCase()}`;
  const schl = CODES.ablageSchluessel(code);
  await K.kontoSchreiben(store, schl, { name: "W14 Sub Betreiber", bestand: "e2e-w14-sub", rolle: "betreiber", demo: false, angelegt: new Date().toISOString() });
  const zid = BZ.betreiberZweifaktorId(schl);
  const beg = await ZF.zweifaktorBeginnen(store, zid, { name: "W14 Sub Betreiber" });
  const g = ZF.base32Dekodieren(beg.geheimnis);
  const step = ZF.schrittZu(Date.now()) - 1;
  const best = await ZF.zweifaktorBestaetigen(store, zid, ZF.hotp(g, step), Date.now());
  if (!best || !best.ok) throw new Error(`subseed 2FA bestätigen fehlgeschlagen: ${JSON.stringify(best)}`);
  if (mitRuecksprung) {
    const letzteDir = path.join(subStatusDir, WS.LETZTE_KOPIE);
    await mkdir(letzteDir, { recursive: true });
    const liveKontobuchPfad = path.join(subZustand, WS.BUECHER.konten);
    const liveVorher = await readFile(liveKontobuchPfad);
    await KB.abloesungVermerken(store, ["alt-faktor-fuer-ruecksprung-test"], "test-ruecksprung");
    const kopien = {};
    for (const dateiName of Object.values(WS.BUECHER)) {
      const src = path.join(subZustand, dateiName);
      if (existsSync(src)) {
        await copyFile(src, path.join(letzteDir, dateiName));
        kopien[dateiName] = await readFile(src);
      }
    }
    await writeFile(liveKontobuchPfad, liveVorher);
    await writeFile(path.join(letzteDir, SS.KOPIEN_DATEI), JSON.stringify(SS.kopienBeglaubigen(kopien, subPfeffer)));
    const jetztZ = new Date(Date.now()).toISOString().replace(/\.\d{3}Z$/, "Z");
    const repo = "fedcba9876543210";
    const snap = "c".repeat(64);
    await writeFile(path.join(subStatusDir, SS.JOB_DATEI), JSON.stringify(SS.projizieren(SS.ART_JOB, {
      art: "widerrufbuch", zeit: jetztZ, ergebnis: "ok", schritt: "fertig", code: 0,
      letzte_erfolgreiche: jetztZ, snapshot_id: snap, snapshots: 1, buecher: Object.keys(kopien).length,
      fehlend: 0, nachweis: "check+liste+rueckholung+siegel", repo, getrennt: "repo+passwort",
    }, subPfeffer)));
    await writeFile(path.join(subStatusDir, SS.PROBE_DATEI), JSON.stringify(SS.projizieren(SS.ART_PROBE, {
      art: "widerrufbuch-probe", zeit: jetztZ, ergebnis: "ok", schritt: "fertig", code: 0,
      snapshots: 1, neuester: snap, live_fehlend: 0, gegenprobe: "erkannt", gegenprobe_fehlend: 1,
      repo, getrennt: "repo+passwort", check: "read-data",
    }, subPfeffer)));
  }
  await writeFile(path.join(subDaten, "..", path.basename(subDaten) + "-seed.json"), JSON.stringify({ code, geheimnis: beg.geheimnis, step }), { mode: 0o600 });
  process.exit(0);
}

const PORT = Number(process.env.E2E_W14_PORT || process.env.E2E_PORT || 3248);
const BASIS = `http://127.0.0.1:${PORT}`;
const DIST = path.resolve(process.env.E2E_DIST || path.join(WURZEL, "dist"));
const RAUM = "e2e-w14";

if (!existsSync(path.join(DIST, "index.html"))) {
  console.error(`dist fehlt unter ${DIST} — zuerst npm run build ausführen.`);
  process.exit(2);
}

const zufall = () => randomBytes(16).toString("hex");
const daten = await mkdtemp(path.join(tmpdir(), "centric-w14-daten-"));
const zustand = `${daten}-zustand`;
const geheim = await mkdtemp(path.join(tmpdir(), "centric-w14-geheim-"));
const statusDir = path.join(zustand, "sicherung-status");
const pfeffer = `w14-pfeffer-${zufall()}-${zufall()}`;
const admin = `w14-admin-${zufall()}`;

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
  CENTRIC_LOESCHBUCH: "true",
  CENTRIC_TEILSPEICHERUNG: "true",
  CENTRIC_ABLOESEBUCH: "true",
  CENTRIC_VERTRAGSDATEN: "true",
  CENTRIC_REGELREGISTER_SCHREIBEN: "true",
  CENTRIC_TARIFWECHSEL_ZUSTIMMUNG: "true",
  CENTRIC_DEMO: "true",
  CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: path.join(statusDir, "widerrufbuch-status.json"),
};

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

const neuerCode = () => {
  const z = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const b = randomBytes(12);
  let s = "";
  for (let i = 0; i < 12; i++) s += z[b[i] % z.length];
  return `W14-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
};
const person = (id, vorname, nachname, rolle, e1, extra = {}) => ({
  id, vorname, nachname, rolle, status: "aktiv", eintritt: "2020-01-01",
  bereich: e1, zugehoerigkeit: [{ einheitId: e1, ab: "2020-01-01" }], wochenstunden: 39,
  arbeitstageWoche: 5, arbeitszeitverteilung: [{ ab: "2020-01-01", tage: [1, 2, 3, 4, 5] }],
  urlaubsanspruch: 30, urlaubsuebertrag: 0, qualifikationen: [],
  imSchichtdienst: rolle === "mitarbeiter", geburtstag: "1985-01-01", ...extra,
});

try {
  const { getStore } = await import("../server/lib/ablage.mjs");
  const { baueLeerenBetrieb } = await import("../server/lib/leerbetrieb.mjs");
  const { AKTUELLE_PREISVERSION } = await import("../server/lib/preise.mjs");
  const B = await import("../server/lib/bestand.mjs");
  const G = await import("../server/lib/gestalt.mjs");
  const K = await import("../server/lib/konten.mjs");
  const CODES = await import("../server/lib/codes.mjs");
  const ZF = await import("../server/lib/zweifaktor.mjs");
  const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  const WB = await import("../server/lib/widerrufbuch.mjs");
  const KB = await import("../server/lib/kontowiderrufbuch.mjs");
  const WS = await import("../server/lib/widerrufbuchsicherung.mjs");
  const SS = await import("../server/lib/sicherungsstatus.mjs");
  const { heuteBerlin, tagePlus } = await import("../server/lib/zeiterfassung.mjs");

  const store = getStore({ name: "centric", consistency: "strong" });
  const heuteTag = heuteBerlin();
  const morgenTag = tagePlus(heuteTag, 1);
  const karenzTag = tagePlus(heuteTag, 31);
  const altGrundVon = tagePlus(heuteTag, -200);
  const altGrundBis = tagePlus(heuteTag, -199);
  const alt = new Date(Date.now() - 60 * 86400000).toISOString();
  const folgemonat = (() => {
    const j = Number(heuteTag.slice(0, 4));
    const m = Number(heuteTag.slice(5, 7));
    const z = j * 12 + (m - 1) + 1;
    return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`;
  })();

  // Mandant A (m-a): aktiver Pilotbetrieb (Pflege) für Rückmeldungen, Adressänderung, Rechnungen, Tarifwechsel, Sicherung/Wiederherstellung.
  const gA = baueLeerenBetrieb({ name: "W14 Pflegebetrieb Alpha", branche: "pflege", email: "alpha-w14@example.invalid", land: "BY", raum: RAUM });
  const mA = gA.mandanten[0];
  mA.id = "m-a";
  mA.status = "aktiv";
  mA.name = "W14 Pflegebetrieb Alpha";
  mA.tarif = "basis";
  mA.preisversion = AKTUELLE_PREISVERSION;
  mA.pakete = [];
  mA.anschrift = "Startweg 1\n80000 Musterstadt";
  mA.einheiten = [{ id: "e1", name: "Station Nord", farbe: "#0F62FE", versatzTage: 0 }];
  mA.dienstarten = [
    { ...mA.dienstarten[0], id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel",
      farbe: "#0F62FE", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 }, mindestQual: {} },
    { ...mA.dienstarten[0], id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, form: "regel",
      farbe: "#6929C4", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} },
  ];
  mA.zyklus = { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] };
  mA.zyklusLaenge = 7;
  mA.gruppen = [];
  mA.preisgestaltung = { pilot: { seit: heuteTag, von: "Betreiber", grund: "Pilotphase W14" } };
  mA.einstellungen = { ...(mA.einstellungen || {}), ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 };
  mA.aufbewahrung = { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 };
  mA.personen = [
    person("l1", "Laura", "Alpha", "leitung", "e1", { personalnummer: "W14-L1", email: "alt-w14@example.invalid", angelegtAm: alt }),
    person("l2", "Lukas", "Rueck", "leitung", "e1", { personalnummer: "W14-L2", angelegtAm: alt }),
    person("l3", "Lena", "Sich", "leitung", "e1", { personalnummer: "W14-L3", angelegtAm: alt }),
    person("p1", "Paula", "Plan", "planer", "e1", { personalnummer: "W14-P1", angelegtAm: alt }),
    person("a1", "Anna", "Muster", "mitarbeiter", "e1", { personalnummer: "PN-10", angelegtAm: alt }),
  ];
  mA.abweichungen = { [`a1|${heuteTag}`]: "F", [`a1|${morgenTag}`]: "F" };
  mA.abwesenheiten = [{ id: "ab-alt", personId: "a1", art: "krank", von: altGrundVon, bis: altGrundBis, grund: "W14 Attest" }];
  mA.protokoll = [];

  // Mandant B (m-b): Testmandant (Sicherheit), noch OHNE Pilot und OHNE Paket — bt-pakete schaltet Pilot + Sicherheit ein.
  const gB = baueLeerenBetrieb({ name: "W14 Testmandant Pilot", branche: "sicherheit", email: "pilot-w14@example.invalid", land: "BY", raum: RAUM });
  const mB = gB.mandanten[0];
  mB.id = "m-b";
  mB.status = "aktiv";
  mB.name = "W14 Testmandant Pilot";
  mB.tarif = "pro";
  mB.preisversion = AKTUELLE_PREISVERSION;
  mB.pakete = [];
  mB.preisgestaltung = {};
  mB.einheiten = [{ id: "eb1", name: "Objekt Mitte", farbe: "#198038", versatzTage: 0 }];
  mB.dienstarten = [{ ...mB.dienstarten[0], id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel",
    farbe: "#0F62FE", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} }];
  mB.personen = [
    person("lb1", "Bettina", "Pilot", "leitung", "eb1", { personalnummer: "W14-LB1", angelegtAm: alt }),
    person("mb1", "Markus", "Wache", "mitarbeiter", "eb1", { personalnummer: "W14-MB1", angelegtAm: alt }),
  ];
  mB.protokoll = [];

  // Mandant C (m-c): Eigener Mandant für bt-mandanten (Statuswechsel + Detailfelder editieren & nach Reload verifizieren).
  const gC = baueLeerenBetrieb({ name: "W14 Statusbetrieb Gamma", branche: "pflege", email: "gamma-w14@example.invalid", land: "BY", raum: RAUM });
  const mC = gC.mandanten[0];
  mC.id = "m-c";
  mC.status = "test";
  mC.name = "W14 Statusbetrieb Gamma";
  mC.tarif = "basis";
  mC.preisversion = AKTUELLE_PREISVERSION;
  mC.pakete = [];
  mC.anschrift = "Alte Gasse 1\n10000 Testort";
  mC.einheiten = [{ id: "ec1", name: "Bereich West", farbe: "#007D79", versatzTage: 0 }];
  mC.dienstarten = [{ ...mC.dienstarten[0], id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel",
    farbe: "#0F62FE", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} }];
  mC.personen = [person("lc1", "Clara", "Gamma", "leitung", "ec1", { personalnummer: "W14-LC1", angelegtAm: alt })];
  mC.protokoll = [];

  const gesamt = G.personenAngleichen({
    version: 9,
    mandanten: [mA, mB, mC],
    rechnungen: [],
    betreiber: { firma: "W14 Betreiber Alt GmbH", ustId: "DE000000001", iban: "DE00000000000000000000", steuersatz: 19, zahlungsziel: 14, anschrift: "Betreiberweg 1\n80000 Musterstadt" },
  });
  await B.bestandSchreiben(store, RAUM, gesamt, { durch: "W14-Seed (synthetisch)" });

  // Widerrufbücher + versiegelter Sicherungsstatus (Pflicht bei CENTRIC_ABLOESEBUCH=true).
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
    const snap = "b".repeat(64);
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

  const kontoMit2FA = async (name, rolle, pid, betrieb, mandantId, mitFaktor = true) => {
    const code = neuerCode();
    const schluessel = CODES.ablageSchluessel(code);
    await K.kontoSchreiben(store, schluessel, { name, bestand: RAUM, rolle, person: pid, betrieb, mandantId, demo: false, angelegt: alt });
    if (!mitFaktor) return { code, geheimnis: null, kennung: schluessel.slice(-8) };
    const id = rolle === "betreiber" ? BZ.betreiberZweifaktorId(schluessel) : BZ.rollenZweifaktorId(schluessel);
    const ein2 = await ZF.zweifaktorBeginnen(store, id, { name });
    if (!ein2 || !ein2.geheimnis) throw new Error(`2FA beginnen fehlgeschlagen für ${name}`);
    const g = ZF.base32Dekodieren(ein2.geheimnis);
    const jetztMs = Date.now();
    const startSchritt = ZF.schrittZu(jetztMs) - 1;
    const best = await ZF.zweifaktorBestaetigen(store, id, ZF.hotp(g, startSchritt), jetztMs);
    if (!best || !best.ok) throw new Error(`2FA bestätigen fehlgeschlagen für ${name}`);
    return { code, geheimnis: ein2.geheimnis, letzterSchritt: startSchritt, kennung: schluessel.slice(-8) };
  };

  // Öffentlicher Demozugang für bt-demos (Zurückziehen-Test).
  const demoCode = neuerCode();
  const demoSchluessel = CODES.ablageSchluessel(demoCode);
  const demoId = "demo-w14-oeffentlich";
  await K.kontoSchreiben(store, demoSchluessel, {
    name: "W14 Demo Beschäftigte",
    bestand: RAUM,
    rolle: "mitarbeiter",
    person: "a1",
    betrieb: 0,
    mandantId: "m-a",
    demo: true,
    id: demoId,
    gruppe: "W14 Testgruppe",
    hinweis: "Synthetischer W14-Demozugang",
    angelegt: alt,
  });

  const zugaenge = {
    btMandanten: await kontoMit2FA("W14 Betreiber Mandanten", "betreiber", null, null, null, true),
    btVertrag: await kontoMit2FA("W14 Betreiber Vertrag", "betreiber", null, null, null, true),
    btRegel: await kontoMit2FA("W14 Betreiber Regel", "betreiber", null, null, null, true),
    btDemo: await kontoMit2FA("W14 Betreiber Demo", "betreiber", null, null, null, true),
    btRechnung: await kontoMit2FA("W14 Betreiber Rechnung", "betreiber", null, null, null, true),
    btRechner: await kontoMit2FA("W14 Betreiber Rechner", "betreiber", null, null, null, true),
    btTarif: await kontoMit2FA("W14 Betreiber Tarif", "betreiber", null, null, null, true),
    btPaket: await kontoMit2FA("W14 Betreiber Paket", "betreiber", null, null, null, true),
    btRueck: await kontoMit2FA("W14 Betreiber Rueck", "betreiber", null, null, null, true),
    l1: await kontoMit2FA("W14 Leitung Alpha", "leitung", "l1", 0, "m-a", true),
    l2: await kontoMit2FA("W14 Leitung Rueck", "leitung", "l2", 0, "m-a", true),
    l3: await kontoMit2FA("W14 Leitung Sich", "leitung", "l3", 0, "m-a", true),
    lb1: await kontoMit2FA("W14 Leitung Pilot", "leitung", "lb1", 1, "m-b", true),
    p1: await kontoMit2FA("W14 Planer Alpha", "planer", "p1", 0, "m-a", false),
  };

  await siegleStatus();

  let fehlerLog = "";
  srv = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, env: serverEnv, stdio: ["ignore", "pipe", "pipe"] });
  srv.stderr.on("data", (d) => { fehlerLog = (fehlerLog + d).slice(-3000); });
  srv.stdout.on("data", (d) => { if (/FEHLER|ALARM/.test(String(d))) fehlerLog = (fehlerLog + d).slice(-3000); });
  let da = false;
  for (let i = 0; i < 120 && !da && srv.exitCode === null; i++) {
    try { da = (await fetch(`${BASIS}/gesund`)).ok; } catch { await new Promise((r) => setTimeout(r, 200)); }
  }
  if (!da) throw new Error(`Wegwerf-Server startet nicht auf ${BASIS}. ${fehlerLog.slice(0, 400)}`);

  const metaDatei = path.join(geheim, "w14-meta.json");
  await writeFile(metaDatei, JSON.stringify({
    basis: BASIS,
    port: PORT,
    dist: DIST,
    raum: RAUM,
    heuteTag,
    morgenTag,
    karenzTag,
    folgemonat,
    demoId,
    zugaenge,
  }), { mode: 0o600 });

  const pwConfig = path.join(geheim, "playwright.w14.config.mjs");
  await writeFile(pwConfig, `export default {
  testDir: ${JSON.stringify(path.join(WURZEL, "e2e"))},
  outputDir: ${JSON.stringify(path.join(geheim, "test-results"))},
  testMatch: "w14-betreiber-und-sicherung.spec.mjs",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 180000,
  reporter: [["list"]],
  use: {
    baseURL: ${JSON.stringify(BASIS)},
    actionTimeout: 15000,
    headless: true,
    serviceWorkers: "block",
    reducedMotion: "reduce",
    locale: "de-DE",
    acceptDownloads: true,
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
  ], { cwd: WURZEL, stdio: "inherit", env: { ...process.env, E2E_W14_META: metaDatei } });

  const code = await new Promise((ok) => pw.on("exit", (c) => ok(c ?? 1)));
  await aufraeumen();
  process.exit(code);
} catch (err) {
  console.error("W14-Lauf gescheitert:", err && err.message ? err.message : err);
  await aufraeumen();
  process.exit(1);
}
