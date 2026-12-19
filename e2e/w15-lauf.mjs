#!/usr/bin/env node
/* W15-B: Echte Chromium-Playwright-Prüfungen für die aktiven W15-Schalter,
   <AusnahmeGesetzlichAbschluss />, <MonatsKlaerungZugang /> und alle 12 Branchenmodule
   im Pilotbetrieb über alle 4 Pakete (sicherheit, pflege, klinik, industrie).

   Startet einen einzelnen Wegwerf-Server (server.mjs) auf 127.0.0.1 (Vorgabe Port 3258) mit
   NODE_ENV=production, frischer Wegwerfablage, versiegeltem sicherung-status/-Fixture und
   allen produktiven Schaltern. PAKET_FREIGABEN = {} im Code bleibt unverändert. */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.E2E_W15_PORT || process.env.E2E_PORT || 3258);
const BASIS = `http://127.0.0.1:${PORT}`;
const DIST = path.resolve(process.env.E2E_DIST || path.join(WURZEL, "dist"));
const RAUM = "e2e-w15";

if (!existsSync(path.join(DIST, "index.html"))) {
  console.error(`dist fehlt unter ${DIST} — zuerst npm run build ausführen.`);
  process.exit(2);
}

const zufall = () => randomBytes(16).toString("hex");
const daten = await mkdtemp(path.join(tmpdir(), "centric-w15-daten-"));
const zustand = `${daten}-zustand`;
const geheim = await mkdtemp(path.join(tmpdir(), "centric-w15-geheim-"));
const statusDir = path.join(zustand, "sicherung-status");
const pfeffer = `w15-pfeffer-${zufall()}-${zufall()}`;
const admin = `w15-admin-${zufall()}`;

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
  CENTRIC_LOHN_AUSNAHME_GESETZLICH: "true",
  CENTRIC_LOHN_KLAERUNG: "true",
  CENTRIC_LOHNARTEN_EDITOR: "true",
  CENTRIC_LOHN_MEHRARBEIT_WAHL: "true",
  CENTRIC_LOHN_ZUSCHLAGSBASIS: "true",
  CENTRIC_TARIFWECHSEL_ZUSTIMMUNG: "true",
  CENTRIC_IMPORT_PLANMUSTER: "true",
  CENTRIC_ALTPLAN_VORSCHAU: "true",
  CENTRIC_VORGABEN_PROBELAUF: "true",
  CENTRIC_BERICHT_WUNSCH: "true",
  CENTRIC_LEITSTAND_HINWEISE: "true",
  CENTRIC_SCHICHTMODELL_PFLEGE: "true",
  CENTRIC_PLAN_NACHTRAG: "true",
  CENTRIC_VERTRETUNG_ART: "true",
  CENTRIC_JARBSCHG13_HINWEIS: "true",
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
  return `W15-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
};
const person = (id, vorname, nachname, rolle, e1, extra = {}) => ({
  id, vorname, nachname, rolle, status: "aktiv", eintritt: "2020-01-01",
  bereich: e1, zugehoerigkeit: [{ einheitId: e1, ab: "2020-01-01" }], wochenstunden: 39,
  arbeitstageWoche: 5, arbeitszeitverteilung: [{ ab: "2020-01-01", tage: [1, 2, 3, 4, 5] }],
  urlaubsanspruch: 30, urlaubsuebertrag: 0, qualifikationen: [],
  imSchichtdienst: rolle === "mitarbeiter", geburtstag: "1985-01-01", ...extra,
});

const vormonatVon = (tag) => {
  const j = Number(tag.slice(0, 4));
  const m = Number(tag.slice(5, 7));
  const z = j * 12 + (m - 1) - 1;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`;
};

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
  const vormonat = vormonatVon(heuteTag);
  const vormonatTag = `${vormonat}-04`;
  const vormonatTag2 = `${vormonat}-05`;
  const nachtragKandidat = tagePlus(heuteTag, -4);
  const nachtragTag = nachtragKandidat.slice(0, 7) === heuteTag.slice(0, 7) ? nachtragKandidat : tagePlus(heuteTag, -2);
  const rotationBis = tagePlus(heuteTag, 7);
  const alt = new Date(Date.now() - 60 * 86400000).toISOString();

  // Mandant 1 (m-lohn): genau EINE freigabeberechtigte Leitung (l1) für AusnahmeGesetzlichAbschluss,
  // MonatsKlaerungZugang und alle aktiven Schalter.
  const gL = baueLeerenBetrieb({ name: "W15 Schalterbetrieb Alpha", branche: "pflege", email: "alpha-w15@example.invalid", land: "BY", raum: RAUM });
  const mL = gL.mandanten[0];
  mL.id = "m-lohn";
  mL.status = "aktiv";
  mL.name = "W15 Schalterbetrieb Alpha";
  mL.tarif = "enterprise";
  mL.preisversion = AKTUELLE_PREISVERSION;
  mL.pakete = [];
  mL.einheiten = [{ id: "e1", name: "Station Alpha", farbe: "#0F62FE", versatzTage: 0 }];
  mL.dienstarten = [
    { ...mL.dienstarten[0], id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel",
      farbe: "#0F62FE", mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 }, mindestQual: {} },
    { ...mL.dienstarten[0], id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, form: "regel",
      farbe: "#6929C4", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} },
    { ...mL.dienstarten[0], id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 30, form: "regel",
      farbe: "#1192E8", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} },
  ];
  mL.zyklus = { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] };
  mL.zyklusLaenge = 7;
  mL.gruppen = [];
  mL.preisgestaltung = { pilot: { seit: heuteTag, von: "Betreiber", grund: "Pilotphase W15" } };
  mL.einstellungen = { ...(mL.einstellungen || {}), ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 };
  mL.personen = [
    person("l1", "Laura", "Allein", "leitung", "e1", { personalnummer: "W15-L1", imSchichtdienst: false, angelegtAm: alt }),
    person("p1", "Paula", "Plan", "planer", "e1", { personalnummer: "W15-P1", imSchichtdienst: false, angelegtAm: alt }),
    person("a1", "Anna", "Muster", "mitarbeiter", "e1", { personalnummer: "PN-10", angelegtAm: alt }),
    person("a2", "Anton", "Zweit", "mitarbeiter", "e1", { personalnummer: "PN-11", angelegtAm: alt }),
  ];
  mL.abweichungen = {
    [`a1|${vormonatTag}`]: "F",
    [`a2|${vormonatTag2}`]: "F",
    [`a1|${nachtragTag}`]: "F",
    [`a1|${heuteTag}`]: "F",
  };
  mL.einstempeln = {
    [`a1|${vormonatTag}`]: {
      start: "06:00",
      startAm: `${vormonatTag}T05:00:00.000Z`,
      ende: "14:00",
      endeAm: `${vormonatTag}T13:00:00.000Z`,
    },
  };
  mL.vorgaben = [
    {
      id: "vg-w15-nacht",
      name: "Nachtdienstgrenze W15",
      regelart: "zaehlregel",
      parameter: { ereignis: "Nachtdienst", fenster: { art: "kalendermonat" }, richtung: "hoechstens", grenze: 6 },
      geltung: { art: "betrieb" },
      bezug: "monat",
      staerke: "soll",
      prioritaet: 1,
      grundlage: { art: "hausregel" },
      status: "entwurf",
      geaendertAm: alt,
      geaendertVon: "l1",
    },
  ];
  mL.protokoll = [];

  // Mandant 2 (m-pilot): aktiver Pilotbetrieb mit allen 4 Paketen (PAKET_FREIGABEN = {} bleibt unverändert).
  const gP = baueLeerenBetrieb({ name: "W15 Pilotbetrieb Beta", branche: "sicherheit", email: "beta-w15@example.invalid", land: "BY", raum: RAUM });
  const mP = gP.mandanten[0];
  mP.id = "m-pilot";
  mP.status = "aktiv";
  mP.name = "W15 Pilotbetrieb Beta";
  mP.tarif = "enterprise";
  mP.preisversion = AKTUELLE_PREISVERSION;
  mP.pakete = ["sicherheit", "pflege", "klinik", "industrie"];
  mP.einheiten = [{ id: "ep1", name: "Objekt Nord", farbe: "#198038", versatzTage: 0 }];
  mP.dienstarten = [
    { ...mP.dienstarten[0], id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel",
      farbe: "#0F62FE", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} },
    { ...mP.dienstarten[0], id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, form: "regel",
      farbe: "#6929C4", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} },
    { ...mP.dienstarten[0], id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 30, form: "regel",
      farbe: "#1192E8", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} },
  ];
  mP.zyklus = { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] };
  mP.zyklusLaenge = 7;
  mP.gruppen = [];
  mP.preisgestaltung = { pilot: { seit: heuteTag, von: "Betreiber", grund: "Pilotphase W15 alle 4 Pakete" } };
  mP.einstellungen = { ...(mP.einstellungen || {}), ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 };
  mP.personen = [
    person("lp1", "Lina", "Pilot", "leitung", "ep1", { personalnummer: "W15-LP1", imSchichtdienst: false, angelegtAm: alt }),
    person("pp1", "Peter", "Planer", "planer", "ep1", { personalnummer: "W15-PP1", imSchichtdienst: false, angelegtAm: alt }),
    person("mp1", "Mila", "Wache", "mitarbeiter", "ep1", { personalnummer: "W15-MP1", angelegtAm: alt }),
    person("mp2", "Max", "Werk", "mitarbeiter", "ep1", { personalnummer: "W15-MP2", angelegtAm: alt }),
  ];
  mP.abweichungen = {
    [`lp1|${heuteTag}`]: "F",
    [`mp1|${heuteTag}`]: "F",
    [`mp2|${heuteTag}`]: "S",
  };
  mP.protokoll = [];

  const z5Mandanten = (process.env.E2E_W15_Z5 === "1" || process.env.E2E_W15_SPEC === "w24-z5-app.spec.mjs")
    ? (() => {
        const zDatum = `${vormonat}-15`;
        const z5 = (id, name, branche, tarif, pakete, mitZustimmung) => {
          const gZ = baueLeerenBetrieb({ name, branche, email: `${id}@example.invalid`, land: "BY", raum: RAUM });
          const mZ = gZ.mandanten[0];
          mZ.id = id;
          mZ.status = "aktiv";
          mZ.name = name;
          mZ.tarif = tarif;
          mZ.preisversion = AKTUELLE_PREISVERSION;
          mZ.pakete = pakete;
          mZ.preisgestaltung = {};
          mZ.einheiten = [{ id: `e-${id}`, name: "Bereich Eins", farbe: "#0F62FE", versatzTage: 0 }];
          mZ.personen = [
            person(`p-${id}-1`, "Klara", "Plan", "planer", `e-${id}`, { personalnummer: `PN-${id}-1`, imSchichtdienst: false, angelegtAm: alt }),
          ];
          mZ.abweichungen = {};
          mZ.protokoll = [];
          if (mitZustimmung) {
            const preise = { industrie: 59, pflege: 39, sicherheit: 79, klinik: 129 };
            mZ.paketZustimmungen = pakete.map((p) => ({
              paket: p, datum: zDatum, preis: preise[p], intervall: "monatlich", von: "Kunde (W24-Z5 Test)",
            }));
          }
          return mZ;
        };
        return [
          z5("m-z5-basis", "W24 Basis Regulär", "produktion", "basis", [], false),
          z5("m-z5-basis-ind", "W24 Basis Industrie OK", "produktion", "basis", ["industrie"], true),
          z5("m-z5-basis-pfl", "W24 Basis Pflege OK", "pflege", "basis", ["pflege"], true),
          z5("m-z5-basis-sich", "W32 Basis Sicherheit OK", "sicherheit", "basis", ["sicherheit"], true),
          z5("m-z5-basis-klin-pfl", "W32 Basis Klinik+Pflege OK", "klinik", "basis", ["klinik", "pflege"], true),
          z5("m-z5-ent-ok", "W24 Enterprise Beide OK", "produktion", "enterprise", ["industrie", "pflege"], true),
          z5("m-z5-ent-sk", "W32 Enterprise Klinik+Sicherheit OK", "klinik", "enterprise", ["klinik", "sicherheit"], true),
        ];
      })()
    : [];

  const gesamt = G.personenAngleichen({
    version: 9,
    mandanten: [mL, mP, ...z5Mandanten],
    rechnungen: [],
    betreiber: { firma: "W15 Betreiber GmbH", ustId: "DE000000002", iban: "DE00000000000000000000", steuersatz: 19, zahlungsziel: 14, anschrift: "Musterweg 1\n80000 Musterstadt" },
  });
  await B.bestandSchreiben(store, RAUM, gesamt, { durch: "W15-Seed (synthetisch)" });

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

  const zugaenge = {
    l1: await kontoMit2FA("W15 Leitung Alpha", "leitung", "l1", 0, "m-lohn", true),
    p1: await kontoMit2FA("W15 Planer Alpha", "planer", "p1", 0, "m-lohn", false),
    lp1: await kontoMit2FA("W15 Leitung Pilot", "leitung", "lp1", 1, "m-pilot", true),
    pp1: await kontoMit2FA("W15 Planer Pilot", "planer", "pp1", 1, "m-pilot", false),
    ...(process.env.E2E_W15_BETREIBER === "1"
      ? { bt: await kontoMit2FA("W22 Betreiber", "betreiber", null, null, null, true) }
      : {}),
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

  const metaDatei = path.join(geheim, "w15-meta.json");
  await writeFile(metaDatei, JSON.stringify({
    basis: BASIS,
    port: PORT,
    dist: DIST,
    raum: RAUM,
    heuteTag,
    vormonat,
    vormonatTag,
    nachtragTag,
    rotationBis,
    zugaenge,
  }), { mode: 0o600 });

  const SPEC = process.env.E2E_W15_SPEC || "w15-schalter-und-branchen.spec.mjs";
  const pwConfig = path.join(geheim, "playwright.w15.config.mjs");
  await writeFile(pwConfig, `export default {
  testDir: ${JSON.stringify(path.join(WURZEL, "e2e"))},
  outputDir: ${JSON.stringify(path.join(geheim, "test-results"))},
  testMatch: ${JSON.stringify(SPEC)},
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
  ], { cwd: WURZEL, stdio: "inherit", env: { ...process.env, E2E_W15_META: metaDatei } });

  const code = await new Promise((ok) => pw.on("exit", (c) => ok(c ?? 1)));
  await aufraeumen();
  process.exit(code);
} catch (err) {
  console.error("W15-Lauf gescheitert:", err && err.message ? err.message : err);
  await aufraeumen();
  process.exit(1);
}
