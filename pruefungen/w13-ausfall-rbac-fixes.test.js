import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import net from "node:net";
import { spawn } from "node:child_process";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { zusammenfuehren, einheitZusammen } from "../server/lib/rechte.mjs";
import { tauschZustimmungFehler, partnerFeldFuerEigenen } from "../server/lib/tausch-gegenseite.mjs";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";
import { einheitAm } from "../server/lib/fachpruefung.mjs";
import { ketteAnlegen } from "../server/lib/ausfallkette.mjs";
import { ketteSchluessel, ketteSteuernAktion } from "../server/lib/ausfallkette-takt.mjs";
import { OffeneSchichten } from "../src/ansichten/offeneschichten.jsx";
import { notrufEmpfaenger } from "../src/lib/notrufe.js";
import { VERSION as BESTAND_VERSION } from "../server/lib/leerbetrieb.mjs";

const WURZEL = process.cwd();
const HEUTE = heuteBerlin();
const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const D1 = addDays(HEUTE, 5);
const D2 = addDays(HEUTE, 6);
const D3 = addDays(HEUTE, 7);
const PAST = addDays(HEUTE, -3);
const PAST_LONG = addDays(HEUTE, -27);
const FUTURE_LONG = addDays(HEUTE, 3);

function basisMandant() {
  return {
    id: "m-w13b",
    name: "W13B Klinik",
    branche: "standard",
    bundesland: "NW",
    anker: "2025-01-06",
    zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"], vorlage: null },
    standorte: [{ id: "ST1", name: "S1", bundesland: "NW" }],
    einheiten: [
      { id: "E1", name: "Station 1", pool: false, standortId: "ST1" },
      { id: "E2", name: "Station 2", pool: false, standortId: "ST1" },
      { id: "POOL", name: "Pool", pool: true, standortId: "ST1" },
    ],
    qualifikationen: [],
    dienstarten: [
      { id: "F", name: "Frühdienst", kurz: "F", start: "06:00", ende: "14:00", pause: 30, farbe: "#2f6fdd", mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } },
      { id: "S", name: "Spätdienst", kurz: "S", start: "14:00", ende: "22:00", pause: 30, farbe: "#e08a00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    ],
    personen: [
      { id: "pl", vorname: "Paul", nachname: "Plan", rolle: "planer", status: "aktiv", eintritt: "2025-01-01", imSchichtdienst: false, wochenstunden: 40, zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "E1" }], qualifikationen: [] },
      { id: "lt", vorname: "Lina", nachname: "Leit", rolle: "leitung", status: "aktiv", eintritt: "2025-01-01", imSchichtdienst: false, wochenstunden: 40, zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "E1" }], qualifikationen: [] },
      { id: "sv1", vorname: "Sven", nachname: "Eins", rolle: "subplaner", bereich: "E1", status: "aktiv", eintritt: "2025-01-01", imSchichtdienst: true, wochenstunden: 40, zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "E1" }], qualifikationen: [] },
      { id: "sv1b", vorname: "Sora", nachname: "EinsB", rolle: "subplaner", bereich: "E1", status: "aktiv", eintritt: "2025-01-01", imSchichtdienst: true, wochenstunden: 40, zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "E1" }], qualifikationen: [] },
      { id: "sv2", vorname: "Sara", nachname: "Zwei", rolle: "subplaner", bereich: "E2", status: "aktiv", eintritt: "2025-01-01", imSchichtdienst: true, wochenstunden: 40, zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "E2" }], qualifikationen: [] },
      { id: "ma1", vorname: "Max", nachname: "Eins", rolle: "mitarbeiter", status: "aktiv", eintritt: "2025-01-01", imSchichtdienst: true, wochenstunden: 40, zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "E1" }], qualifikationen: [] },
      { id: "ma2", vorname: "Mia", nachname: "Zwei", rolle: "mitarbeiter", status: "aktiv", eintritt: "2025-01-01", imSchichtdienst: true, wochenstunden: 40, zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "E1" }], qualifikationen: [] },
      { id: "ma3", vorname: "Mark", nachname: "Drei", rolle: "mitarbeiter", status: "aktiv", eintritt: "2025-01-01", imSchichtdienst: true, wochenstunden: 40, zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "E2" }], qualifikationen: [] },
      { id: "pool1", vorname: "Pia", nachname: "Pool", rolle: "mitarbeiter", status: "aktiv", eintritt: "2025-01-01", imSchichtdienst: true, springer: true, wochenstunden: 40, zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "POOL" }], qualifikationen: [] },
    ],
    abweichungen: {},
    abwesenheiten: [],
    krankmeldungen: [],
    einspruenge: [],
    anfragen: [],
    ausschreibungen: [],
    nachrichten: [],
    notrufe: [],
    einstellungen: { sollWochenstunden: 40, ruhezeit: 11, maxFolge: 5 },
  };
}

describe("W13-B Ausfallmanagement RBAC & Integritäts-Fixes", () => {
  const tempDirs = [];
  afterEach(() => {
    while (tempDirs.length) rmSync(tempDirs.pop(), { recursive: true, force: true });
  });

  it("P1-1a: mitarbeiter kann genehmigte/abgelehnte/zurückgezogene eigene Anträge weder fälschen noch wiederöffnen noch löschen", () => {
    const m = basisMandant();
    const genehmigtTausch = {
      id: "sw-app", typ: "tausch", personId: "ma1", partnerId: "ma2", partnerAntwort: "zugestimmt",
      von: D1, bis: D1, dienstId: "F", status: "genehmigt", erstellt: `${HEUTE}T06:00:00.000Z`,
      entschieden: `${HEUTE} 10:00`, durch: "Paul Plan", text: "ok",
    };
    const genehmigtUrlaub = {
      id: "vac-app", typ: "abwesenheit", art: "urlaub", personId: "ma1", von: D2, bis: D2,
      status: "genehmigt", erstellt: `${HEUTE}T06:00:00.000Z`, entschieden: `${HEUTE} 10:00`, durch: "Paul Plan",
    };
    const abgelehntUrlaub = {
      id: "vac-rej", typ: "abwesenheit", art: "urlaub", personId: "ma1", von: D3, bis: D3,
      status: "abgelehnt", erstellt: `${HEUTE}T06:00:00.000Z`, entschieden: `${HEUTE} 10:05`, durch: "Paul Plan",
    };
    const offenAntrag = {
      id: "vac-open", typ: "abwesenheit", art: "urlaub", personId: "ma1", von: addDays(D3, 1), bis: addDays(D3, 1),
      status: "offen", erstellt: `${HEUTE}T06:00:00.000Z`,
    };
    m.anfragen = [genehmigtTausch, genehmigtUrlaub, abgelehntUrlaub, offenAntrag];
    const alt = { version: BESTAND_VERSION, mandanten: [m] };
    const manipuliert = structuredClone(alt);
    manipuliert.mandanten[0].anfragen = [
      // Fälschung unter Beibehaltung von status="genehmigt"
      { ...genehmigtTausch, partnerId: "ma3", von: D3, bis: D3, status: "genehmigt" },
      // vac-app bewusst weggelassen (Löschversuch)
      // vac-rej wiedereröffnet
      { ...abgelehntUrlaub, status: "offen" },
      // offener Antrag darf weiterhin zurückgezogen werden
      { ...offenAntrag, status: "zurueckgezogen" },
    ];
    const erg = zusammenfuehren(alt, manipuliert, { rolle: "mitarbeiter", person: "ma1", betrieb: 0 });
    expect(erg.verweigert).toBeUndefined();
    const liste = erg.mandanten[0].anfragen;
    expect(liste.find((a) => a.id === "sw-app")).toEqual(genehmigtTausch);
    expect(liste.find((a) => a.id === "vac-app")).toEqual(genehmigtUrlaub);
    expect(liste.find((a) => a.id === "vac-rej")).toEqual(abgelehntUrlaub);
    expect(liste.find((a) => a.id === "vac-open").status).toBe("zurueckgezogen");
  });

  it("P1-1b: subplaner kann eigene entschiedene Anträge weder ändern noch löschen, aber eigene offene zurückziehen und fremde offene entscheiden", () => {
    const m = basisMandant();
    const svGenehmigt = {
      id: "sv-app", typ: "tausch", personId: "sv1", partnerId: "ma2", partnerAntwort: "zugestimmt",
      von: D1, bis: D1, dienstId: "F", status: "genehmigt", erstellt: `${HEUTE}T06:00:00.000Z`,
      entschieden: `${HEUTE} 10:00`, durch: "Paul Plan",
    };
    const svOffen = {
      id: "sv-open", typ: "abwesenheit", art: "urlaub", personId: "sv1", von: D2, bis: D2,
      status: "offen", erstellt: `${HEUTE}T06:00:00.000Z`,
    };
    const maOffen = {
      id: "ma-open", typ: "abwesenheit", art: "urlaub", personId: "ma1", von: D3, bis: D3,
      status: "offen", erstellt: `${HEUTE}T06:00:00.000Z`,
    };
    m.anfragen = [svGenehmigt, svOffen, maOffen];
    const sitz = { rolle: "subplaner", person: "sv1", betrieb: 0 };

    const aender = einheitZusammen(m, {
      ...m,
      anfragen: [{ ...svGenehmigt, partnerId: "ma3", von: D3, bis: D3, status: "offen" }, svOffen, maOffen],
    }, sitz);
    expect(aender.ok).toBe(false);

    const loesch = einheitZusammen(m, { ...m, anfragen: [svOffen, maOffen] }, sitz);
    expect(loesch.ok).toBe(false);

    const ok = einheitZusammen(m, {
      ...m,
      anfragen: [
        svGenehmigt,
        { ...svOffen, status: "zurueckgezogen" },
        { ...maOffen, status: "genehmigt", antwort: "ok", freigaben: [{ von: "Sven Schicht", zeit: `${HEUTE} 10:00` }] },
      ],
    }, sitz);
    expect(ok.ok).toBe(true);
    expect(ok.mandant.anfragen.find((a) => a.id === "sv-open").status).toBe("zurueckgezogen");
    expect(ok.mandant.anfragen.find((a) => a.id === "ma-open").status).toBe("genehmigt");

    // S2-04: mehrstufige Genehmigung (schulung = 2) lässt sich nicht mit 0 oder 1 Freigabe genehmigen
    const schulungOffen = {
      id: "ma-sch", typ: "abwesenheit", art: "schulung", personId: "ma1", von: D3, bis: D3,
      status: "offen", erstellt: `${HEUTE}T06:00:00.000Z`,
    };
    const mSch = { ...m, anfragen: [svGenehmigt, svOffen, maOffen, schulungOffen] };
    expect(einheitZusammen(mSch, { ...mSch, anfragen: [svGenehmigt, svOffen, maOffen, { ...schulungOffen, status: "genehmigt", freigaben: [{ von: "Sven Schicht", zeit: `${HEUTE} 10:00` }] }] }, sitz).ok).toBe(false);
    expect(einheitZusammen(mSch, { ...mSch, anfragen: [svGenehmigt, svOffen, maOffen, { ...schulungOffen, status: "genehmigt" }] }, sitz).ok).toBe(false);
  });

  it("P1-1c: tauschZustimmungFehler blockiert Änderungen an typ/personId/partnerId/dienstId/von/bis/status eines bereits genehmigten Tauschs", () => {
    const m = basisMandant();
    m.anfragen = [{
      id: "sw-1", typ: "tausch", personId: "ma1", partnerId: "ma2", partnerAntwort: "zugestimmt",
      dienstId: "F", von: D1, bis: D1, status: "genehmigt",
    }];
    expect(tauschZustimmungFehler(m, {
      ...m, anfragen: [{ ...m.anfragen[0], partnerId: "ma3", partnerAntwort: "offen" }],
    }, "pl")).toMatch(/genehmigt/);
    expect(tauschZustimmungFehler(m, {
      ...m, anfragen: [{ ...m.anfragen[0], von: D2, bis: D2 }],
    }, "pl")).toMatch(/genehmigt/);
    expect(tauschZustimmungFehler(m, {
      ...m, anfragen: [{ ...m.anfragen[0], partnerId: null, partnerAntwort: undefined }],
    }, "pl")).toMatch(/genehmigt/);
    expect(tauschZustimmungFehler(m, {
      ...m, anfragen: [{ ...m.anfragen[0], typ: "abwesenheit" }],
    }, "pl")).toMatch(/genehmigt/);
    expect(tauschZustimmungFehler(m, {
      ...m, anfragen: [{ ...m.anfragen[0], personId: "ma3" }],
    }, "pl")).toMatch(/genehmigt/);
    expect(tauschZustimmungFehler(m, {
      ...m, anfragen: [{ ...m.anfragen[0], dienstId: "S" }],
    }, "pl")).toMatch(/genehmigt/);
    expect(tauschZustimmungFehler(m, {
      ...m, anfragen: [{ ...m.anfragen[0], status: "offen" }],
    }, "pl")).toMatch(/genehmigt/);
    // S2-17: Löschen eines bereits genehmigten Tauschs wird blockiert
    expect(tauschZustimmungFehler(m, { ...m, anfragen: [] }, "pl")).toMatch(/löschen/);
    expect(tauschZustimmungFehler(m, m, "pl")).toBeNull();
  });

  it("P1-1d: partnerFeldFuerEigenen setzt partnerAntwort bei Änderung von Tag/Dienst eines offenen Tauschs auf 'offen' zurück", () => {
    const vorher = { id: "sw-open", typ: "tausch", personId: "ma1", partnerId: "ma2", partnerAntwort: "zugestimmt", partnerAntwortZeit: "30.12.2026", von: D1, bis: D1, dienstId: "F", status: "offen" };
    expect(partnerFeldFuerEigenen(vorher, { ...vorher }).partnerAntwort).toBe("zugestimmt");
    expect(partnerFeldFuerEigenen(vorher, { ...vorher, von: D2, bis: D2 }).partnerAntwort).toBe("offen");
    expect(partnerFeldFuerEigenen(vorher, { ...vorher, bis: D2 }).partnerAntwort).toBe("offen");
    expect(partnerFeldFuerEigenen(vorher, { ...vorher, dienstId: "S" }).partnerAntwort).toBe("offen");
    expect(partnerFeldFuerEigenen(vorher, { ...vorher, partnerId: "ma3" }).partnerAntwort).toBe("offen");
  });

  it("P1-1e: anfragenZusammen vermeidet Duplikat-Kollision bei eigener Kennung in anderer Schreibung (5 vs '5')", () => {
    const m = basisMandant();
    m.anfragen = [{ id: 5, typ: "abwesenheit", art: "urlaub", personId: "ma1", von: D1, bis: D1, status: "offen", text: "orig" }];
    const alt = { version: BESTAND_VERSION, mandanten: [m] };
    const neu = structuredClone(alt);
    neu.mandanten[0].anfragen.push({ id: "5", typ: "abwesenheit", art: "urlaub", personId: "ma1", von: D2, bis: D2, status: "offen", text: "dup" });
    const erg = zusammenfuehren(alt, neu, { rolle: "mitarbeiter", person: "ma1", betrieb: 0 });
    expect(erg.verweigert).toBeUndefined();
    expect(erg.mandanten[0].anfragen).toHaveLength(1);
    expect(erg.mandanten[0].anfragen[0].id).toBe(5);
    expect(erg.mandanten[0].anfragen[0].text).toBe("orig");
  });

  it("P1-2: lange rückwirkende Krankmeldung verbraucht MAX_KETTEN_PRO_SPEICHERN nicht mit vergangenen Tagen und startet Ketten für künftige Tage", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "centric-w13b-"));
    tempDirs.push(dir);
    const datenDir = path.join(dir, "data");
    const zustandDir = path.join(dir, "zustand");
    const statikDir = path.join(dir, "statik");
    mkdirSync(datenDir, { recursive: true, mode: 0o700 });
    mkdirSync(zustandDir, { recursive: true, mode: 0o700 });
    mkdirSync(statikDir, { recursive: true, mode: 0o700 });
    writeFileSync(path.join(statikDir, "index.html"), "<!doctype html><title>w13b</title>", "utf8");

    const pfeffer = randomBytes(32).toString("base64");
    const admin = randomBytes(24).toString("hex");
    const raum = "w13b-raum";
    const m = basisMandant();
    for (let d = PAST_LONG; d <= FUTURE_LONG; d = addDays(d, 1)) {
      m.abweichungen[`ma1|${d}`] = "F";
    }
    m.einstellungen.ausfallkette = {
      an: true,
      freigabeRef: "FG-W13B",
      zustellpruefungOk: true,
      zustellpruefungAm: `${HEUTE}T09:00:00.000Z`,
      zustellpruefungRef: "ZP-W13B",
      notfallParallel: false,
      notfallParallelMax: 3,
      fristNormalMin: 60,
      fristDringendMin: 30,
      fristKritischMin: 15,
    };

    const prevDaten = process.env.CENTRIC_DATEN;
    const prevAblage = process.env.CENTRIC_ABLAGE;
    const prevPfeffer = process.env.CENTRIC_PFEFFER;
    process.env.CENTRIC_DATEN = datenDir;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = pfeffer;
    let codeMa1, codePl;
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
      const { kontoSchreiben } = await import("../server/lib/konten.mjs");
      const { ablageSchluessel } = await import("../server/lib/codes.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });
      await bestandSchreiben(store, raum, { version: BESTAND_VERSION, mandanten: [m] }, { durch: "W13B" });
      codeMa1 = "W13B-MA01-AAAA";
      codePl = "W13B-PL01-BBBB";
      await kontoSchreiben(store, ablageSchluessel(codeMa1), { name: "ma1", bestand: raum, rolle: "mitarbeiter", person: "ma1", betrieb: 0, mandantId: m.id, demo: false, angelegt: `${HEUTE}T06:00:00.000Z` });
      await kontoSchreiben(store, ablageSchluessel(codePl), { name: "pl", bestand: raum, rolle: "planer", person: "pl", betrieb: 0, mandantId: m.id, demo: false, angelegt: `${HEUTE}T06:00:00.000Z` });
    } finally {
      if (prevDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = prevDaten;
      if (prevAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = prevAblage;
      if (prevPfeffer === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = prevPfeffer;
    }

    const port = await new Promise((resolve, reject) => {
      const srv = net.createServer();
      srv.once("error", reject);
      srv.listen(0, "127.0.0.1", () => {
        const addr = srv.address();
        const p = typeof addr === "object" && addr ? addr.port : 0;
        srv.close(() => resolve(p));
      });
    });
    const basis = `http://127.0.0.1:${port}`;
    const proc = spawn(process.execPath, ["server.mjs"], {
      cwd: WURZEL,
      env: {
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
        CENTRIC_BASIS: basis,
        CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1",
        CENTRIC_TESTRAUM_MAIL: "nein",
        CENTRIC_QA_MODUS: "1",
        CENTRIC_AUSFALLKETTE_AN: "true",
        CENTRIC_AUSFALLKETTE_TAKT_MS: "250",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const api = async (pfad, { methode = "GET", token = null, body } = {}) => {
      const r = await fetch(`${basis}${pfad}`, {
        method: methode,
        headers: { "content-type": "application/json", origin: basis, ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      return { status: r.status, data: await r.json().catch(() => ({})) };
    };
    try {
      let up = false;
      for (let i = 0; i < 80 && !up; i++) {
        try { up = (await fetch(`${basis}/gesund`)).ok; } catch { /* warten */ }
        if (!up) await new Promise((r) => setTimeout(r, 100));
      }
      expect(up).toBe(true);
      const tokMa1 = (await api("/api/anmelden", { methode: "POST", body: { zugangscode: codeMa1 } })).data.token;
      const tokPl = (await api("/api/anmelden", { methode: "POST", body: { zugangscode: codePl } })).data.token;
      const rMeld = await api("/api/krankmeldung", { methode: "POST", token: tokMa1, body: { aktion: "melden", von: PAST_LONG, bis: FUTURE_LONG } });
      expect(rMeld.status).toBe(200);
      const rFin = await api("/api/krankmeldung", { methode: "POST", token: tokPl, body: { aktion: "endgueltig", id: rMeld.data.fall.id } });
      expect(rFin.status).toBe(200);
      const rStat = await api("/api/ausfallkette-status", { token: tokPl });
      expect(rStat.status).toBe(200);
      const zukunftsKetten = (rStat.data.ketten || []).filter((k) => k.datum >= HEUTE && k.datum <= FUTURE_LONG && k.dienstId === "F");
      expect(zukunftsKetten.length).toBe(4);
      expect(zukunftsKetten.every((k) => k.datum >= HEUTE)).toBe(true);

      // Rein vergangene Krankmeldung (bis < heuteAK) startet keine Kette (ma2, keine Überschneidung mit ma1)
      const rVerg = await api("/api/krankmeldung", { methode: "POST", token: tokPl, body: { aktion: "melden", personId: "ma2", von: addDays(HEUTE, -5), bis: addDays(HEUTE, -3) } });
      expect(rVerg.status).toBe(200);
      const rVergFin = await api("/api/krankmeldung", { methode: "POST", token: tokPl, body: { aktion: "endgueltig", id: rVerg.data.fall.id } });
      expect(rVergFin.status).toBe(200);
      const rStat2 = await api("/api/ausfallkette-status", { token: tokPl });
      expect((rStat2.data.ketten || []).filter((k) => k.datum < HEUTE)).toEqual([]);
    } finally {
      proc.kill("SIGTERM");
      await new Promise((r) => proc.once("exit", r));
    }
  }, 30000);

  it("P2-3: OffeneSchichten zeigt subplaner 'Vergabe über Planung' für Pool-/Fremdbereichs-Bewerber und 'Einteilen' für eigenen Bereich (Planer sieht alle)", () => {
    const m = basisMandant();
    m.ausschreibungen = [{
      id: "as-1", datum: D1, dienstId: "F", einheitId: "E1", status: "offen", erstellt: `${HEUTE}T06:00:00.000Z`,
      bewerbungen: [
        { personId: "ma2", zeit: `${HEUTE}T07:00:00.000Z`, text: "E1" },
        { personId: "pool1", zeit: `${HEUTE}T07:01:00.000Z`, text: "Pool" },
        { personId: "ma3", zeit: `${HEUTE}T07:02:00.000Z`, text: "E2" },
      ],
      vergebenAn: null,
    }];
    const akt = { mitWarnung: () => {}, vergibSchicht: () => {}, ziehAusschreibungZurueck: () => {}, schreibeAus: () => {}, bewirbDich: () => {}, ziehBewerbungZurueck: () => {} };
    const htmlSv = renderToStaticMarkup(React.createElement(OffeneSchichten, {
      sitz: { rolle: "subplaner", mandant: m, person: m.personen.find((p) => p.id === "sv1") },
      akt, gehZu: () => {},
    }));
    expect((htmlSv.match(/>Einteilen</g) || []).length).toBe(1);
    expect((htmlSv.match(/Vergabe über Planung/g) || []).length).toBe(2);

    const htmlPl = renderToStaticMarkup(React.createElement(OffeneSchichten, {
      sitz: { rolle: "planer", mandant: m, person: m.personen.find((p) => p.id === "pl") },
      akt, gehZu: () => {},
    }));
    expect((htmlPl.match(/>Einteilen</g) || []).length).toBe(3);
    expect(htmlPl).not.toContain("Vergabe über Planung");

    // Fremde Einheit an der Ausschreibung: #1098 verbirgt die Verwaltungsliste für SV (Selbstservice-Ansicht), auch eigene Bewerbung nicht vergebbar
    const mFremd = {
      ...m,
      ausschreibungen: [{ ...m.ausschreibungen[0], einheitId: "E2", bewerbungen: [{ personId: "sv1", zeit: `${HEUTE}T07:00:00.000Z`, text: "self" }] }],
    };
    const htmlSvFremd = renderToStaticMarkup(React.createElement(OffeneSchichten, {
      sitz: { rolle: "subplaner", mandant: mFremd, person: mFremd.personen.find((p) => p.id === "sv1") },
      akt, gehZu: () => {},
    }));
    expect((htmlSvFremd.match(/>Einteilen</g) || []).length).toBe(0);
    expect(htmlSvFremd).toContain("Deine Meldung ist eingegangen. Die Planung entscheidet.");
    expect(htmlSvFremd).not.toContain("noch niemand");

    const sichtQuelle = readFileSync(path.join(WURZEL, "server/lib/sicht.mjs"), "utf8");
    expect(sichtQuelle).toContain("Pool- und fremde\n   Personen vergibt die Planung");
  });

  it("P2-4: ausschreibungenZusammen verwirft neue Bewerbungen auf vergangene Ausschreibungen, bereinigt Fremdfelder und begrenzt Text", () => {
    const m = basisMandant();
    m.ausschreibungen = [
      { id: "as-past", datum: PAST, dienstId: "F", einheitId: "E1", status: "offen", bewerbungen: [], vergebenAn: null },
      { id: "as-fut", datum: D1, dienstId: "F", einheitId: "E1", status: "offen", bewerbungen: [], vergebenAn: null },
    ];
    const alt = { version: BESTAND_VERSION, mandanten: [m] };
    const neu = structuredClone(alt);
    neu.mandanten[0].ausschreibungen = [
      { ...m.ausschreibungen[0], bewerbungen: [{ personId: "ma1", zeit: `${HEUTE}T08:00:00.000Z`, text: "alt", spoofField: "X" }] },
      { ...m.ausschreibungen[1], bewerbungen: [{ personId: "ma1", zeit: `${HEUTE}T08:00:00.000Z`, text: "x".repeat(600), spoofField: "INJECTED", hinweise: ["Hinweis 1"] }] },
    ];
    const erg = zusammenfuehren(alt, neu, { rolle: "mitarbeiter", person: "ma1", betrieb: 0 });
    expect(erg.verweigert).toBeUndefined();
    const past = erg.mandanten[0].ausschreibungen.find((a) => a.id === "as-past");
    const fut = erg.mandanten[0].ausschreibungen.find((a) => a.id === "as-fut");
    expect(past.bewerbungen).toEqual([]);
    expect(fut.bewerbungen).toHaveLength(1);
    expect(fut.bewerbungen[0].text.length).toBe(500);
    expect(fut.bewerbungen[0].spoofField).toBeUndefined();
    expect(fut.bewerbungen[0].hinweise).toEqual(["Hinweis 1"]);

    // SV-Pfad (bewerbungenZusammen): vergangene Ausschreibung ignoriert neue eigene Bewerbung
    const svErg = einheitZusammen(m, {
      ...m,
      ausschreibungen: [
        { ...m.ausschreibungen[0], bewerbungen: [{ personId: "sv1", zeit: `${HEUTE}T08:00:00.000Z`, text: "alt" }] },
        m.ausschreibungen[1],
      ],
    }, { rolle: "subplaner", person: "sv1", betrieb: 0 });
    expect(svErg.ok).toBe(true);
    expect(svErg.mandant.ausschreibungen.find((a) => a.id === "as-past").bewerbungen).toEqual([]);
  });

  it("P2-5a: notfall_oeffnen aus ESKALIERT liefert daten.status", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "centric-w13b-nf-"));
    tempDirs.push(dir);
    const prevDaten = process.env.CENTRIC_DATEN;
    const prevAblage = process.env.CENTRIC_ABLAGE;
    process.env.CENTRIC_DATEN = dir;
    process.env.CENTRIC_ABLAGE = "dateien";
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });
      const m = basisMandant();
      m.abweichungen = { [`ma1|${D1}`]: "F" };
      m.einstellungen.ausfallkette = {
        an: true, freigabeRef: "FG-1", zustellpruefungOk: true, zustellpruefungAm: `${HEUTE}T09:00:00.000Z`,
        zustellpruefungRef: "ZP-1", notfallParallel: true, notfallParallelMax: 3, fristNormalMin: 60, fristDringendMin: 30, fristKritischMin: 15,
      };
      const raum = "r-w13b";
      const jetzt = new Date(`${HEUTE}T10:00:00.000Z`);
      await bestandSchreiben(store, raum, { version: BESTAND_VERSION, mandanten: [m] }, { durch: "test" });
      const kette = {
        ...ketteAnlegen({ id: "ak-esk", raum, mandantId: m.id, datum: D1, dienstId: "F", einheitId: "E1", soll: 2, fehlt: 2, ausloeser: "abwesenheit", dringlichkeit: "normal", freigabeRef: "FG-1", jetzt, ausfallPersonId: "ma1" }),
        status: "ESKALIERT",
        rangliste: [{ personId: "ma2", punkte: 50, letzteAnfrageAm: null }],
      };
      await store.setJSON(ketteSchluessel(raum, m.id, kette.id), kette);
      const erg = await ketteSteuernAktion({
        store,
        sitzung: { bestand: raum, rolle: "planer", person: "pl", betrieb: 0, mandantId: m.id },
        ketteId: kette.id,
        aktion: "notfall_oeffnen",
        jetzt,
      });
      expect(erg.status).toBe(200);
      expect(erg.daten).toEqual({ ok: true, status: "WARTET_ANTWORT" });
    } finally {
      if (prevDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = prevDaten;
      if (prevAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = prevAblage;
    }
  });

  it("P2-5b: notrufEmpfaenger löst fehlendes Datum mit heute() auf, schließt sich selbst aus und vermeidet null===null-Treffer", () => {
    const m = basisMandant();
    const ids = notrufEmpfaenger(m, "sv1", undefined).map((p) => p.id);
    expect(ids).toContain("sv1b");
    expect(ids).toContain("pl");
    expect(ids).toContain("lt");
    expect(ids).not.toContain("sv1"); // kollision-ok: feste Personen-ID im ID-Array (exakter Elementvergleich)
    expect(ids).not.toContain("sv2"); // kollision-ok: feste Personen-ID im ID-Array (exakter Elementvergleich)

    // Zwei Personen ohne Einheit (einheitAm === null) dürfen sich nicht über null === null treffen
    m.personen.push(
      { id: "maNoUnit", vorname: "N", nachname: "A", rolle: "mitarbeiter", status: "aktiv", eintritt: "2025-01-01", zugehoerigkeit: [], qualifikationen: [] },
      { id: "svNoUnit", vorname: "N", nachname: "S", rolle: "subplaner", status: "aktiv", eintritt: "2025-01-01", zugehoerigkeit: [], qualifikationen: [] },
    );
    const noUnitIds = notrufEmpfaenger(m, "maNoUnit", D1).map((p) => p.id);
    expect(noUnitIds).not.toContain("svNoUnit");
    expect(noUnitIds).toContain("pl");
    expect(noUnitIds).toContain("lt");
  });

  it("P3 (#1090): einheitAm wählt chronologisch letzten gültigen Eintrag unabhängig von der Array-Reihenfolge (ohne p.bereich-Fallback)", () => {
    expect(einheitAm({
      zugehoerigkeit: [
        { ab: "2025-06-01", einheitId: "E2" },
        { ab: "2025-01-01", einheitId: "E1" },
      ],
    }, "2025-07-01")).toBe("E2");
    expect(einheitAm({
      zugehoerigkeit: [
        { ab: "2025-01-01", einheitId: "E1" },
        { ab: "", einheitId: "E0" },
      ],
    }, "2025-07-01")).toBe("E1");
    expect(einheitAm({
      zugehoerigkeit: [
        { ab: "   ", einheitId: "E_WS" },
        { ab: "", einheitId: "E0" },
      ],
    }, "2025-07-01")).toBe("E0");
    expect(einheitAm({
      zugehoerigkeit: [
        { ab: " 2026-01-01 ", einheitId: "E2" },
        { ab: "2025-01-01", einheitId: "E1" },
      ],
    }, "2025-07-01")).toBe("E1");
    expect(einheitAm({
      zugehoerigkeit: [
        { ab: "2025-01-01", einheitId: "E1" },
        { ab: "2025-01-01", einheitId: "E2" },
      ],
    }, "2025-07-01")).toBe("E2");
    expect(einheitAm({
      zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "E2" }],
    }, "2025-07-01")).toBeNull();
    expect(einheitAm({
      zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "E1" }],
    }, undefined)).toBeNull();
    expect(einheitAm({ bereich: "E1" }, "2025-07-01")).toBeNull();
  });

  it("P3 (#1090): ausschreibungenZusammen schließt ungültiges gesetztes a.datum fail-closed (Rückzug erlaubt, leer/undefined weiter offen)", () => {
    const m = basisMandant();
    m.ausschreibungen = [
      { id: "as-bad", datum: "kaputt", dienstId: "F", einheitId: "E1", status: "offen", bewerbungen: [], vergebenAn: null },
      { id: "as-bad-ws", datum: "   ", dienstId: "F", einheitId: "E1", status: "offen", bewerbungen: [], vergebenAn: null },
      { id: "as-bad-cal", datum: "2027-02-31", dienstId: "F", einheitId: "E1", status: "offen", bewerbungen: [], vergebenAn: null },
      { id: "as-bad-cal-wd", datum: "2027-02-31", dienstId: "F", einheitId: "E1", status: "offen", bewerbungen: [{ personId: "ma1", zeit: `${HEUTE}T07:00:00.000Z`, text: "alt" }], vergebenAn: null },
      { id: "as-bad-num", datum: 20270101, dienstId: "F", einheitId: "E1", status: "offen", bewerbungen: [{ personId: "ma1", zeit: `${HEUTE}T07:00:00.000Z`, text: "alt" }], vergebenAn: null },
      { id: "as-empty", datum: "", dienstId: "F", einheitId: "E1", status: "offen", bewerbungen: [], vergebenAn: null },
      { id: "as-undef", dienstId: "F", einheitId: "E1", status: "offen", bewerbungen: [], vergebenAn: null },
    ];
    const alt = { version: BESTAND_VERSION, mandanten: [m] };
    const neu = structuredClone(alt);
    neu.mandanten[0].ausschreibungen = [
      { ...m.ausschreibungen[0], bewerbungen: [{ personId: "ma1", zeit: `${HEUTE}T08:00:00.000Z`, text: "neu" }] },
      { ...m.ausschreibungen[1], bewerbungen: [{ personId: "ma1", zeit: `${HEUTE}T08:00:00.000Z`, text: "neu" }] },
      { ...m.ausschreibungen[2], bewerbungen: [{ personId: "ma1", zeit: `${HEUTE}T08:00:00.000Z`, text: "neu" }] },
      { ...m.ausschreibungen[3], bewerbungen: [{ personId: "ma1", zeit: `${HEUTE}T08:00:00.000Z`, text: "geaendert" }] },
      { ...m.ausschreibungen[4], bewerbungen: [{ personId: "ma1", zeit: `${HEUTE}T08:00:00.000Z`, text: "geaendert" }] },
      { ...m.ausschreibungen[5], bewerbungen: [{ personId: "ma1", zeit: `${HEUTE}T08:00:00.000Z`, text: "leer-ok" }] },
      { ...m.ausschreibungen[6], bewerbungen: [{ personId: "ma1", zeit: `${HEUTE}T08:00:00.000Z`, text: "undef-ok" }] },
    ];
    const erg = zusammenfuehren(alt, neu, { rolle: "mitarbeiter", person: "ma1", betrieb: 0 });
    expect(erg.verweigert).toBeUndefined();
    const liste = erg.mandanten[0].ausschreibungen;
    expect(liste.find((a) => a.id === "as-bad").bewerbungen).toEqual([]);
    expect(liste.find((a) => a.id === "as-bad-ws").bewerbungen).toEqual([]);
    expect(liste.find((a) => a.id === "as-bad-cal").bewerbungen).toEqual([]);
    expect(liste.find((a) => a.id === "as-bad-cal-wd").bewerbungen[0].text).toBe("alt");
    expect(liste.find((a) => a.id === "as-bad-num").bewerbungen[0].text).toBe("alt");
    expect(liste.find((a) => a.id === "as-empty").bewerbungen).toHaveLength(1);
    expect(liste.find((a) => a.id === "as-undef").bewerbungen).toHaveLength(1);

    // Rückzug auf Ausschreibung mit ungültigem Datum bleibt zulässig
    const rueckzug = structuredClone(alt);
    rueckzug.mandanten[0].ausschreibungen = rueckzug.mandanten[0].ausschreibungen.map((a) => (
      a.id === "as-bad-num" || a.id === "as-bad-cal-wd" ? { ...a, bewerbungen: [] } : a
    ));
    const ergRueck = zusammenfuehren(alt, rueckzug, { rolle: "mitarbeiter", person: "ma1", betrieb: 0 });
    expect(ergRueck.verweigert).toBeUndefined();
    expect(ergRueck.mandanten[0].ausschreibungen.find((a) => a.id === "as-bad-num").bewerbungen).toEqual([]);
    expect(ergRueck.mandanten[0].ausschreibungen.find((a) => a.id === "as-bad-cal-wd").bewerbungen).toEqual([]);
  });
});
