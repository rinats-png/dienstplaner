#!/usr/bin/env node
/* W13-A: Echte Chromium-Playwright-Prüfungen für die 11 aktiven C-Kundenfunktionen.

   Startet einen einzelnen Wegwerf-Server (server.mjs) auf 127.0.0.1 (Vorgabe Port 3247) mit NODE_ENV=production
   (damit das Löschbuch/Statusprojektion echt geprüft werden), frischer Wegwerfablage und genau den Schaltern aus
   dem W13-A-Auftrag. Keine echten Daten, keine Änderungen außerhalb dieses Wegwerflaufs; Zugangscodes und
   TOTP-Geheimnisse liegen nur in einer 0600-Datei im Wegwerfordner und werden nie ausgegeben. */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { einsatzOptInEinstellungen } from "../pruefungen/hilfen/einsatzauswertung-optin.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.E2E_W13_PORT || process.env.E2E_PORT || 3247);
const BASIS = `http://127.0.0.1:${PORT}`;
const DIST = path.resolve(process.env.E2E_DIST || path.join(WURZEL, "dist"));
const RAUM = "e2e-w13";

if (!existsSync(path.join(DIST, "index.html"))) {
  console.error(`dist fehlt unter ${DIST} — zuerst npm run build ausführen.`);
  process.exit(2);
}

const zufall = () => randomBytes(16).toString("hex");
const daten = await mkdtemp(path.join(tmpdir(), "centric-w13-daten-"));
const zustand = `${daten}-zustand`;
const geheim = await mkdtemp(path.join(tmpdir(), "centric-w13-geheim-"));
const statusDir = path.join(zustand, "sicherung-status");
const pfeffer = `w13-pfeffer-${zufall()}-${zufall()}`;
const admin = `w13-admin-${zufall()}`;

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
  CENTRIC_JARBSCHG13_HINWEIS: "true",
  CENTRIC_EINSATZ_AUSWERTUNG: "true",
  CENTRIC_BR_GELTUNG_SERVER: "true",
  CENTRIC_VERTRETUNG_AGGREGIERT: "true",
  CENTRIC_BERICHTIGUNG_NACHTRAG: "true",
  CENTRIC_ZEITMODELL: "2",
  CENTRIC_ZEIT_PLAUSIBILITAET: "true",
  CENTRIC_BESTAND_STROM: "true",
  CENTRIC_LOESCHWEG_KONTROLLIERT: "true",
  CENTRIC_LOESCHBUCH: "true",
  CENTRIC_TEILSPEICHERUNG: "true",
  CENTRIC_IMPORT_AKTIV: "true",
  CENTRIC_IMPORT_PLANMUSTER: "true",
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

const tagIso = (tag, hm) => new Date(`${tag}T${hm}:00+01:00`).toISOString();
const neuerCode = () => {
  const z = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const b = randomBytes(12);
  let s = "";
  for (let i = 0; i < 12; i++) s += z[b[i] % z.length];
  return `W13-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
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
  const { mappe } = await import("../pruefungen/import-parser-hilfen.mjs");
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
  const uebermorgenTag = tagePlus(heuteTag, 2);
  const zukunftTag = tagePlus(heuteTag, 4);
  const altPlanTag = tagePlus(heuteTag, -1000);
  const altGrundVon = tagePlus(heuteTag, -200);
  const altGrundBis = tagePlus(heuteTag, -199);
  const vorMonat = (() => {
    const d = new Date(`${heuteTag}T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - 1, 5);
    return d.toISOString().slice(0, 10);
  })();
  const vorMonatYm = vorMonat.slice(0, 7);
  const alt = new Date(Date.now() - 60 * 86400000).toISOString();
  const ein = "2026-10-01T08:00:00.000Z";
  const kiF5 = {
    betrieb: { an: true, am: ein, vonRolle: "leitung" },
    funktionen: {
      F18: { an: true, am: ein, vonRolle: "leitung" },
      F5: { an: true, am: ein, vonRolle: "leitung" },
    },
    planerSchalter: { an: true, am: ein, vonRolle: "leitung" },
    betriebsratFrage: { antwort: "nein", am: ein, vonRolle: "leitung" },
    protokoll: [{ art: "betrieb-an", ziel: "betrieb", wert: true, am: ein, vonRolle: "leitung" }],
  };

  // Betrieb A (m-a): Hauptbetrieb für alle funktionalen UI-Prüfungen.
  const gA = baueLeerenBetrieb({ name: "W13 Haus Hauptbetrieb", branche: "pflege", email: "w13-a@example.invalid", land: "BY", raum: RAUM });
  const mA = gA.mandanten[0];
  mA.id = "m-a";
  mA.status = "aktiv";
  mA.name = "W13 Haus Hauptbetrieb";
  mA.bundesland = "BY";
  mA.pakete = ["sicherheit", "pflege", "klinik", "industrie"];
  mA.einheiten = [
    { id: "e1", name: "Station Nord", farbe: "#0F62FE", versatzTage: 0 },
    { id: "e2", name: "Station Süd", farbe: "#198038", versatzTage: 0 },
  ];
  const vorlageDa = mA.dienstarten[0];
  mA.dienstarten = [
    { ...vorlageDa, id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel",
      farbe: "#0F62FE", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 }, mindestQual: {} },
    { ...vorlageDa, id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, form: "regel",
      farbe: "#6929C4", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} },
    { ...vorlageDa, id: "M", name: "Tagdienst", kurz: "M", start: "09:30", ende: "17:30", pause: 30, form: "regel",
      farbe: "#007D79", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} },
    { ...vorlageDa, id: "RB", name: "Rufbereitschaft", kurz: "RB", start: "17:00", ende: "07:00", pause: 0, form: "ruf",
      farbe: "#B28600", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 }, mindestQual: {} },
  ];
  mA.zyklus = { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] };
  mA.zyklusLaenge = 7;
  mA.gruppen = [];
  mA.objekte = [{ id: "ob1", name: "Werk", posten: [{ id: "po1", name: "Tor", soll: { F: 1 } }, { id: "po2", name: "Rampe", soll: { F: 1 } }] }];
  mA.postenPlan = { [`a1|${tagePlus(heuteTag, -5)}`]: "po1" };
  mA.einstellungen = {
    ...(mA.einstellungen || {}),
    ruhezeit: 11,
    maxFolge: 6,
    maxNachtFolge: 4,
    branchenmodule: { posten: { an: false, eingeschaltetAm: ein, geaendertAm: ein, geaendertVon: "l1" } },
    kiSteuerung: kiF5,
    urlaubsfristen: { ab: 2025, hinweisVorlaufTage: 60 },
    ...einsatzOptInEinstellungen({ von: "l5", am: ein }),
  };
  mA.personen = [
    person("l1", "Laura", "Berg", "leitung", "e1", { personalnummer: "W13-L1", angelegtAm: alt }),
    person("l2", "Lukas", "Weber", "leitung", "e1", { personalnummer: "W13-L2", angelegtAm: alt }),
    person("l3", "Lena", "Koch", "leitung", "e1", { personalnummer: "W13-L3", angelegtAm: alt }),
    person("l4", "Leon", "Bauer", "leitung", "e1", { personalnummer: "W13-L4", angelegtAm: alt }),
    person("l5", "Lea", "Schulz", "leitung", "e1", { personalnummer: "W13-L5", angelegtAm: alt }),
    person("l6", "Lars", "Hoffmann", "leitung", "e1", { personalnummer: "W13-L6", angelegtAm: alt }),
    person("l7", "Lina", "Krause", "leitung", "e1", { personalnummer: "W13-L7", angelegtAm: alt }),
    person("l8", "Luis", "Meier", "leitung", "e1", { personalnummer: "W13-L8", angelegtAm: alt }),
    person("l9", "Lotta", "Vogel", "leitung", "e1", { personalnummer: "W13-L9", angelegtAm: alt }),
    person("l10", "Linus", "Wolf", "leitung", "e1", { personalnummer: "W13-L10", angelegtAm: alt }),
    person("p1", "Paula", "Berger", "planer", "e1", { personalnummer: "W13-P1", angelegtAm: alt }),
    person("p2", "Peter", "Frank", "planer", "e1", { personalnummer: "W13-P2", angelegtAm: alt }),
    person("p3", "Petra", "Klein", "planer", "e1", { personalnummer: "W13-P3", angelegtAm: alt }),
    person("br1", "Bernd", "Richter", "betriebsrat", "e1", { personalnummer: "W13-BR1", angelegtAm: alt }),
    person("a1", "Anna", "Muster", "mitarbeiter", "e1", { personalnummer: "PN-10", angelegtAm: alt }),
    person("a2", "Bruno", "Sued", "mitarbeiter", "e2", { personalnummer: "PN-20", angelegtAm: alt }),
    person("aJug", "Jonas", "Wagner", "mitarbeiter", "e1", { personalnummer: "PN-30", geburtstag: "2010-06-01", angelegtAm: alt }),
    person("aEinl", "Clara", "Brandt", "mitarbeiter", "e1", { personalnummer: "PN-40", angelegtAm: alt }),
  ];
  mA.urlaubskonten = {
    a1: {
      ereignisse: [
        { id: "uk-auf-25", typ: "aufteilung", jahr: 2025, tage: { mindest: 20, vertrag: 10 }, am: "2025-01-10T09:00:00.000Z", von: { id: "l1", name: "Laura Berg" } },
        { id: "uk-auf-26", typ: "aufteilung", jahr: 2026, tage: { mindest: 20, vertrag: 10 }, am: "2026-01-10T09:00:00.000Z", von: { id: "l1", name: "Laura Berg" } },
        { id: "uk-hin-25", typ: "hinweis", posten: [{ jahr: 2025, art: "mindest", tage: 20, fristEnde: "2025-12-31" }], aufforderung: true, belehrung: true, kanal: "app", am: "2025-09-01T10:00:00.000Z", von: { id: "l1", name: "Laura Berg" } },
        { id: "uk-ken-25", typ: "kenntnisnahme", hinweisId: "uk-hin-25", weg: "app", am: "2025-09-05T10:00:00.000Z", von: { id: "a1", name: "Anna Muster" } },
      ],
    },
  };
  mA.abweichungen = {
    [`a1|${heuteTag}`]: "F",
    [`a1|${vorMonat}`]: "F",
    [`a1|${altPlanTag}`]: "F",
    [`a2|${tagePlus(heuteTag, -3)}`]: "F",
    [`a2|${heuteTag}`]: "F",
    // Jugendliche § 13 JArbSchG: S (14:00–22:00) -> M (09:30–17:30) = 11,5 h Freizeit (>= 11 h, < 12 h)
    [`aJug|${heuteTag}`]: "S",
    [`aJug|${morgenTag}`]: "M",
  };
  mA.abwesenheiten = [
    { id: "ab-alt", personId: "a1", art: "krank", von: altGrundVon, bis: altGrundBis, grund: "Attest alt W13" },
  ];
  mA.aufbewahrung = { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 };
  mA.einstempeln = {
    [`a1|${vorMonat}`]: { start: "06:00", startAm: tagIso(vorMonat, "06:00"), ende: "14:00", endeAm: tagIso(vorMonat, "14:00") },
  };
  mA.erfassung = {
    [`a1|${vorMonat}`]: { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" },
  };
  mA.unterschreitungen = [
    { id: "u1", datum: tagePlus(heuteTag, -3), dienstId: "F", grund: "Geheimname W13", durch: "Leitung Eins", zeit: ein },
  ];
  mA.protokoll = [];

  // Betrieb G (m-gross): > 1 MB für den Nachweis von CENTRIC_BESTAND_STROM (chunked).
  const gG = baueLeerenBetrieb({ name: "W13 Grossbestand", branche: "pflege", email: "w13-g@example.invalid", land: "BY", raum: RAUM });
  const mG = gG.mandanten[0];
  mG.id = "m-gross";
  mG.status = "aktiv";
  mG.name = "W13 Grossbestand";
  const eG = mG.einheiten[0].id;
  mG.dienstarten = [{ ...mG.dienstarten[0], id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel",
    mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} }];
  mG.personen = [person("lg1", "Gross", "Leitung", "leitung", eG, { personalnummer: "W13-LG1", angelegtAm: alt })];
  const abwGross = {};
  for (let i = 0; i < 75; i++) {
    const pid = `gp${i}`;
    mG.personen.push(person(pid, "Test", `P${i}`, "mitarbeiter", eG, { personalnummer: `GP-${i}`, angelegtAm: alt }));
    for (let d = 0; d < 750; d++) {
      abwGross[`${pid}|${tagePlus(heuteTag, -d)}`] = "F";
    }
  }
  mG.abweichungen = abwGross;
  const grossBytes = Buffer.byteLength(JSON.stringify(mG), "utf8");
  if (grossBytes < 1_100_000) throw new Error(`Grossbestand zu klein: ${grossBytes} Bytes`);

  const gesamt = G.personenAngleichen({ version: 9, mandanten: [mA, mG] });
  await B.bestandSchreiben(store, RAUM, gesamt, { durch: "W13-Seed (synthetisch)" });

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
    l1: await kontoMit2FA("W13 Leitung 1", "leitung", "l1", 0, "m-a", true),
    l2: await kontoMit2FA("W13 Leitung 2", "leitung", "l2", 0, "m-a", true),
    l3: await kontoMit2FA("W13 Leitung 3", "leitung", "l3", 0, "m-a", true),
    l4: await kontoMit2FA("W13 Leitung 4", "leitung", "l4", 0, "m-a", true),
    l5: await kontoMit2FA("W13 Leitung 5", "leitung", "l5", 0, "m-a", true),
    l6: await kontoMit2FA("W13 Leitung 6", "leitung", "l6", 0, "m-a", true),
    l7: await kontoMit2FA("W13 Leitung 7", "leitung", "l7", 0, "m-a", true),
    l8: await kontoMit2FA("W13 Leitung 8", "leitung", "l8", 0, "m-a", true),
    l9: await kontoMit2FA("W13 Leitung 9", "leitung", "l9", 0, "m-a", true),
    l10: await kontoMit2FA("W13 Leitung 10", "leitung", "l10", 0, "m-a", true),
    lSeed: await kontoMit2FA("W13 Leitung Seed", "leitung", "l1", 0, "m-a", true),
    p1: await kontoMit2FA("W13 Planung 1", "planer", "p1", 0, "m-a", true),
    p2: await kontoMit2FA("W13 Planung 2", "planer", "p2", 0, "m-a", true),
    p3: await kontoMit2FA("W13 Planung 3", "planer", "p3", 0, "m-a", true),
    br1: await kontoMit2FA("W13 Betriebsrat Person", "betriebsrat", "br1", 0, "m-a", false),
    brOhne: await kontoMit2FA("W13 Betriebsrat Ohne Person", "betriebsrat", null, 0, "m-a", false),
    a1: await kontoMit2FA("W13 Anna Muster", "mitarbeiter", "a1", 0, "m-a", false),
    lGross: await kontoMit2FA("W13 Gross Leitung", "leitung", "lg1", 1, "m-gross", true),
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

  let ip = 1;
  const api = async (pfad, { methode = "POST", rumpf, token, headers = {} } = {}) => {
    ip += 1;
    const h = {
      origin: BASIS,
      "x-forwarded-for": `10.130.0.${ip}`,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    };
    const body = rumpf === undefined ? undefined : (Buffer.isBuffer(rumpf) ? rumpf : JSON.stringify(rumpf));
    if (rumpf !== undefined && !Buffer.isBuffer(rumpf)) h["content-type"] = "application/json";
    const a = await fetch(`${BASIS}${pfad}`, { method: methode, headers: h, body });
    const d = await a.json().catch(() => ({}));
    return { status: a.status, d };
  };

  // Historischen Plan über die echten Import- & Planhistorie-Endpunkte speichern.
  const gL1 = ZF.base32Dekodieren(zugaenge.lSeed.geheimnis);
  const sL1 = Math.max(zugaenge.lSeed.letzterSchritt + 1, ZF.schrittZu(Date.now()));
  zugaenge.lSeed.letzterSchritt = sL1;
  const anmL1 = await api("/api/anmelden", { rumpf: { zugangscode: zugaenge.lSeed.code, zweifaktor: ZF.hotp(gL1, sL1) } });
  if (anmL1.status !== 200) throw new Error(`l1 Seed-Anmeldung gescheitert (${anmL1.status}): ${JSON.stringify(anmL1.d)}`);
  const xlsx = mappe({ H: [["Personalnummer", "Datum", "Dienst"], ["PN-10", "2024-03-01", "F"], ["PN-10", "2024-03-02", "-"]] });
  const up = await api("/api/import/upload?art=planhistorie", {
    token: anmL1.d.token,
    rumpf: xlsx,
    headers: { "content-type": "application/octet-stream", "x-dateiname": "altplan-w13.xlsx" },
  });
  if (up.status !== 201) throw new Error(`Planhistorie Upload gescheitert (${up.status}): ${JSON.stringify(up.d)}`);
  const an = await api("/api/import/analyse", { token: anmL1.d.token, rumpf: { vorgang: up.d.vorgang } });
  if (an.status !== 200) throw new Error(`Planhistorie Analyse gescheitert (${an.status}): ${JSON.stringify(an.d)}`);
  const ph = await api("/api/planhistorie", { token: anmL1.d.token, rumpf: { aktion: "speichern", vorgang: up.d.vorgang, von: "2024-03-01", bis: "2024-03-31" } });
  if (ph.status !== 201) throw new Error(`Planhistorie Speichern gescheitert (${ph.status}): ${JSON.stringify(ph.d)}`);

  // Echten Stempel mit 10 min Uhrversatz (zeitmodell 2 + VERSATZ) für a1 anlegen.
  const anmA1 = await api("/api/anmelden", { rumpf: { zugangscode: zugaenge.a1.code } });
  if (anmA1.status !== 200) throw new Error(`a1 Seed-Anmeldung gescheitert (${anmA1.status}): ${JSON.stringify(anmA1.d)}`);
  const vor10 = new Date(Date.now() - 10 * 60_000).toISOString();
  const st = await api("/api/stempeln", {
    token: anmA1.d.token,
    rumpf: { art: "start", clientEventId: "00000013-0000-4000-8000-000000000001", erfasstAm: vor10, gesendetAm: vor10 },
  });
  if (st.status !== 200) throw new Error(`a1 Seed-Stempel gescheitert (${st.status}): ${JSON.stringify(st.d)}`);

  const metaDatei = path.join(geheim, "w13-meta.json");
  await writeFile(metaDatei, JSON.stringify({
    basis: BASIS,
    raum: RAUM,
    heuteTag,
    morgenTag,
    uebermorgenTag,
    zukunftTag,
    vorMonatYm,
    vorMonat,
    altGrundTag: altGrundVon,
    grossBytes,
    planhistorieId: ph.d.id,
    zugaenge,
  }), { mode: 0o600 });

  const pwConfig = path.join(geheim, "playwright.w13.config.mjs");
  await writeFile(pwConfig, `export default {
  testDir: ${JSON.stringify(path.join(WURZEL, "e2e"))},
  outputDir: ${JSON.stringify(path.join(geheim, "test-results"))},
  testMatch: "w13-kundenfunktionen-c.spec.mjs",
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
  ], { cwd: WURZEL, stdio: "inherit", env: { ...process.env, E2E_W13_META: metaDatei } });

  const code = await new Promise((ok) => pw.on("exit", (c) => ok(c ?? 1)));
  await aufraeumen();
  process.exit(code);
} catch (err) {
  console.error("W13-Lauf gescheitert:", err && err.message ? err.message : err);
  await aufraeumen();
  process.exit(1);
}
