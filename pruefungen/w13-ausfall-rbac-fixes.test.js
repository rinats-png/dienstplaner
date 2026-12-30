import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { zusammenfuehren, einheitZusammen } from "../server/lib/rechte.mjs";
import { tauschZustimmungFehler } from "../server/lib/tausch-gegenseite.mjs";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";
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
        { ...maOffen, status: "genehmigt", antwort: "ok" },
      ],
    }, sitz);
    expect(ok.ok).toBe(true);
    expect(ok.mandant.anfragen.find((a) => a.id === "sv-open").status).toBe("zurueckgezogen");
    expect(ok.mandant.anfragen.find((a) => a.id === "ma-open").status).toBe("genehmigt");
  });

  it("P1-1c: tauschZustimmungFehler blockiert Änderungen an partnerId/von/bis eines bereits genehmigten Tauschs", () => {
    const m = basisMandant();
    m.anfragen = [{
      id: "sw-1", typ: "tausch", personId: "ma1", partnerId: "ma2", partnerAntwort: "zugestimmt",
      von: D1, bis: D1, status: "genehmigt",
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
    expect(tauschZustimmungFehler(m, m, "pl")).toBeNull();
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

    const port = 43210 + Math.floor(Math.random() * 400);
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
      await bestandSchreiben(store, raum, { version: BESTAND_VERSION, mandanten: [m] }, { durch: "test" });
      const kette = {
        ...ketteAnlegen({ id: "ak-esk", raum, mandantId: m.id, datum: D1, dienstId: "F", einheitId: "E1", soll: 2, fehlt: 2, ausloeser: "abwesenheit", dringlichkeit: "normal", freigabeRef: "FG-1", jetzt: new Date(), ausfallPersonId: "ma1" }),
        status: "ESKALIERT",
        rangliste: [{ personId: "ma2", punkte: 50, letzteAnfrageAm: null }],
      };
      await store.setJSON(ketteSchluessel(raum, m.id, kette.id), kette);
      const erg = await ketteSteuernAktion({
        store,
        sitzung: { bestand: raum, rolle: "planer", person: "pl", betrieb: 0, mandantId: m.id },
        ketteId: kette.id,
        aktion: "notfall_oeffnen",
        jetzt: new Date(),
      });
      expect(erg.status).toBe(200);
      expect(erg.daten).toEqual({ ok: true, status: "WARTET_ANTWORT" });
    } finally {
      if (prevDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = prevDaten;
      if (prevAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = prevAblage;
    }
  });

  it("P2-5b: notrufEmpfaenger löst fehlendes Datum mit heute() auf und schließt die meldende Person selbst aus", () => {
    const m = basisMandant();
    const ids = notrufEmpfaenger(m, "sv1", undefined).map((p) => p.id);
    expect(ids).toContain("sv1b");
    expect(ids).toContain("pl");
    expect(ids).toContain("lt");
    expect(ids).not.toContain("sv1");
    expect(ids).not.toContain("sv2");
  });
});
