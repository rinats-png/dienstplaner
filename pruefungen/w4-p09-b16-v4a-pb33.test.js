/* ==========================================================================
   W4-P09 — Gezielte Regressionstests für ID 63 (B-16), ID 64-V4-A & PB-33

   Prüft:
     1. ID 63 (B-16 Schreibsperre ab Tag 14 nach Fälligkeit):
        - Sperrt operative Schreibwege mit 403 ZAHLUNGSVERZUG_NUR_LESEN:
          stempeln, stempel-korrektur, korrektur-antrag, korrektur-entscheiden,
          krankmeldung, zuschlagsregeln, urlaubskonto, wiedereintritt,
          monatsabschluss (abschliessen), zeit-bestaetigen, einsatz-zusagen,
          einsatz-absagen, planer-auto-ausloesen, planer-auto-uebernehmen.
        - Korrekte Audit-Labels für "wiedereintritt" (nicht "wachbuch") und
          "zeit-bestaetigen" (nicht "zuschlagsbasis").
        - Nicht überfällige Betriebe und Testrechnungen sperren nicht.
        - Lesen & Export / DSGVO (GET /api/bestand, planer-rueckgaengig-liste,
          monatsabschluss lohnexport) werden NICHT durch ZAHLUNGSVERZUG_NUR_LESEN
          blockiert.
     2. ID 64-V4-A (server/lib/vertragsstatus-ablage.mjs):
        - Exakte 0600-Rechteprüfung (0644, 0400, 0700 abgewiesen), Größenlimit
          16 MiB (exakt ok bis JSON-Fehler, +1 Byte abgewiesen) und .tmp-Cleanup
          bei Schreib-/Rename-Fehler.
     3. PB-33 (server/funktionen/preisverwaltung.mjs):
        - GET /api/preisverwaltung/wachstumsschutz nutzt preisversionImMonat &
          tarifImMonat (respektiert tarifVerlauf & preisversionZustimmungen)
          für Kunden- und Betreibersicht.
   ========================================================================== */
// zeit-ok: feste Systemzeit (vi.useFakeTimers, nur Date) für deterministische Verzugs-, TOTP- und Stichtagsprüfung.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, chmod, open, mkdir, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { getStore } from "../server/lib/ablage.mjs";
import datenBehandeln from "../server/funktionen/daten.mjs";
import { preisverwaltungBehandeln } from "../server/funktionen/preisverwaltung.mjs";
import { sitzungAnlegen } from "../server/lib/sitzungen.mjs";
import { bestandSchreiben } from "../server/lib/bestand.mjs";
import { vertragAnlegen } from "../server/lib/vertragsstatus.mjs";
import { VERTRAG_ANKER_DATEI, vertragAnkerLesen, vertragAnkerSchreiben, vertragSchreiben } from "../server/lib/vertragsstatus-ablage.mjs";
import { ZAHLUNG_SCHLUESSEL } from "../server/funktionen/zahlungsstatus.mjs";
import { PREISVERSION_2027, PREISVERSION_1219, PREISVERSION_BE02 } from "../server/lib/preise.mjs";
import { LIVE_ZAHLUNG_FREIGEGEBEN, BUCHUNG_AKTIV } from "../server/lib/zahlungsadapter.mjs";
import { SEPA_AUTO_EINZUG_ERLAUBT } from "../server/lib/sepa-mandat.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { FREIGEGEBENE_UNTERLAGEN } from "../server/lib/vertragsannahme.mjs";

const BASIS = "https://centric-w4-p09.test";
const JETZT = "2026-12-27T12:00:00.000Z";
const SYNTH_PFEFFER = ["synth", "w4", "p09", "anker", "0".repeat(12)].join("-");

const envSave = new Map();
const tempDirs = [];
let dirDaten;
let dirZustand;

function envSetzen(k, v) {
  if (!envSave.has(k)) envSave.set(k, process.env[k]);
  if (v === undefined) delete process.env[k];
  else process.env[k] = v;
}

async function neuesVerz(name) {
  const dir = await mkdtemp(path.join(tmpdir(), `centric-w4-p09-${name}-`));
  await chmod(dir, 0o700);
  tempDirs.push(dir);
  return dir;
}

async function reqJson(handler, pfad, { methode = "GET", token = null, rumpf = undefined, deps = {} } = {}) {
  const headers = { origin: BASIS, "sec-fetch-site": "same-origin" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (rumpf !== undefined) headers["content-type"] = "application/json";
  const res = await handler(new Request(`${BASIS}${pfad}`, {
    method: methode,
    headers,
    ...(rumpf !== undefined ? { body: JSON.stringify(rumpf) } : {}),
  }), { store: getStore("centric"), ...deps });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, text, json };
}

function basisBestand({ mandantId, name, extra = {} }) {
  return {
    version: 1,
    mandanten: [{
      id: mandantId,
      name,
      status: "aktiv",
      tarif: "basis",
      preisversion: PREISVERSION_BE02,
      standorte: [{ id: "s1", name: "Standort A" }],
      einheiten: [{ id: "e1", name: "Team A", standortId: "s1" }],
      dienstarten: [{ id: "F", kuerzel: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, farbe: "#b55d2e" }],
      personen: [
        { id: "lt", vorname: "Lena", nachname: "Leitung", name: "Lena Leitung", rolle: "leitung", status: "aktiv", einheit: "e1", zugehoerigkeit: [{ einheitId: "e1", ab: "2026-01-01" }], eintritt: "2026-01-01" },
        { id: "ma", vorname: "Max", nachname: "Mitarbeit", name: "Max Mitarbeit", rolle: "mitarbeiter", status: "aktiv", einheit: "e1", zugehoerigkeit: [{ einheitId: "e1", ab: "2026-01-01" }], eintritt: "2026-01-01" },
      ],
      plaene: {},
      freigaben: {},
      ...extra,
    }],
  };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  dirDaten = await neuesVerz("daten");
  dirZustand = await neuesVerz("zustand");
  envSetzen("CENTRIC_DATEN", dirDaten);
  envSetzen("CENTRIC_ZUSTAND", dirZustand);
  envSetzen("CENTRIC_ABLAGE", "dateien");
  envSetzen("CENTRIC_PFEFFER", SYNTH_PFEFFER);
  envSetzen("CENTRIC_LOHNARTEN_EDITOR", "true");
});

afterAll(async () => {
  vi.useRealTimers();
  for (const [k, v] of envSave) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  for (const d of tempDirs) {
    await rm(d, { recursive: true, force: true });
  }
});

describe("W4-P09 — Harte Produktivsperren unverändert geschlossen", () => {
  it("lässt alle fünf harten Zahlungs-/Buchungs-/Unterlagensperren geschlossen", () => {
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
  });
});

describe("W4-P09 ID 63 (B-16) — Operative Schreibsperre & Audit-Labels", () => {
  let raumVerzug;
  let raumOk;
  let ltVerzug;
  let maVerzug;
  let ltOk;

  beforeAll(async () => {
    const store = getStore("centric");
    raumVerzug = "w4-p09-verzug";
    raumOk = "w4-p09-ok";
    await bestandSchreiben(store, raumVerzug, basisBestand({ mandantId: "m-verzug", name: "Verzug Betrieb" }), { durch: "test" });
    await bestandSchreiben(store, raumOk, basisBestand({ mandantId: "m-ok", name: "OK Betrieb" }), { durch: "test" });

    // Tag 15 nach Fälligkeit (offen, real) für m-verzug; nur Testrechnung für m-ok
    await store.setJSON(ZAHLUNG_SCHLUESSEL, {
      version: 1,
      rechnungen: [
        {
          id: "r-verzug-1",
          rechnungsNummer: "RE-2026-900",
          raum: raumVerzug,
          mandantId: "m-verzug",
          status: "offen",
          faelligAm: "2026-12-12",
          brutto: 119,
          istTestrechnung: false,
          anbieter: "rechnung",
        },
        {
          id: "r-test-1",
          rechnungsNummer: "TR-2026-901",
          raum: raumOk,
          mandantId: "m-ok",
          status: "offen",
          faelligAm: "2026-10-01",
          brutto: 119,
          istTestrechnung: true,
          anbieter: "testausgang",
        },
      ],
      audit: [],
    });

    ltVerzug = (await sitzungAnlegen({
      bestand: raumVerzug, name: "Lena Leitung", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m-verzug", einheit: "e1", zweifaktor: true,
    }, 3600_000)).token;
    maVerzug = (await sitzungAnlegen({
      bestand: raumVerzug, name: "Max Mitarbeit", rolle: "mitarbeiter", person: "ma", betrieb: 0, mandantId: "m-verzug", einheit: "e1", zweifaktor: false,
    }, 3600_000)).token;
    ltOk = (await sitzungAnlegen({
      bestand: raumOk, name: "Lena Leitung", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m-ok", einheit: "e1", zweifaktor: true,
    }, 3600_000)).token;
  });

  it("sperrt alle nachgerüsteten operativen Schreibwege ab Tag 14 mit 403 ZAHLUNGSVERZUG_NUR_LESEN und lässt Lesen/Export/Testrechnungen offen", async () => {
    const sperrFaelle = [
      ["/api/stempeln", maVerzug, { art: "start" }],
      ["/api/stempel-korrektur", ltVerzug, { personId: "ma", datum: "2026-12-26", start: "06:00", ende: "14:00", grund: "Korrektur" }],
      ["/api/korrektur-antrag", maVerzug, { datum: "2026-12-26", start: "06:00", ende: "14:00", grund: "Vergessen" }],
      ["/api/korrektur-entscheiden", ltVerzug, { antragId: "ka-1", entscheidung: "abgelehnt", datum: "2026-12-26" }],
      ["/api/krankmeldung", maVerzug, { aktion: "melden", von: "2026-12-27", bis: "2026-12-28" }],
      ["/api/zuschlagsregeln", ltVerzug, { zuschlaege: [] }],
      ["/api/urlaubskonto", ltVerzug, { aktion: "ereignis", ereignis: { typ: "einstellung", jahr: 2026, tage: 30 } }],
      ["/api/wiedereintritt", ltVerzug, { personId: "ma", ab: "2027-01-01" }],
      ["/api/monatsabschluss", ltVerzug, { aktion: "abschliessen", monat: "2026-11" }],
      ["/api/zeit-bestaetigen", maVerzug, { datum: "2026-12-26", start: "06:00", ende: "14:00", grund: "OK" }],
      ["/api/einsatz-zusagen", maVerzug, { anfrage: "anf-1" }],
      ["/api/einsatz-absagen", maVerzug, { anfrage: "anf-1" }],
      ["/api/planer-auto-ausloesen", ltVerzug, { monat: "2027-01" }],
      ["/api/planer-auto-uebernehmen", ltVerzug, { auftragId: "au-1" }],
    ];

    for (const [pfad, token, rumpf] of sperrFaelle) {
      const res = await reqJson(datenBehandeln, pfad, { methode: "POST", token, rumpf });
      expect(res.status, pfad).toBe(403);
      expect(res.json?.code, pfad).toBe("ZAHLUNGSVERZUG_NUR_LESEN");
      expect(res.json?.leseUndExportNur, pfad).toBe(true);
    }

    // Lesen, Rückgängig-Liste (nur lesen) und Monatsabschluss-Export (lohnexport) bleiben vom Zahlungsverzug unberührt
    const getRes = await reqJson(datenBehandeln, "/api/bestand", { methode: "GET", token: ltVerzug });
    expect(getRes.status).toBe(200);
    expect(getRes.json?.zahlungsverzug?.leseUndExportNur).toBe(true);

    const rueckListe = await reqJson(datenBehandeln, "/api/planer-rueckgaengig-liste", { methode: "POST", token: ltVerzug, rumpf: { monat: "2027-01" } });
    expect(rueckListe.json?.code).not.toBe("ZAHLUNGSVERZUG_NUR_LESEN");

    const exportRes = await reqJson(datenBehandeln, "/api/monatsabschluss", { methode: "POST", token: ltVerzug, rumpf: { aktion: "lohnexport", monat: "2026-11" } });
    expect(exportRes.json?.code).not.toBe("ZAHLUNGSVERZUG_NUR_LESEN");

    // Testrechnung (istTestrechnung: true) sperrt niemals
    const okRes = await reqJson(datenBehandeln, "/api/stempeln", { methode: "POST", token: ltOk, rumpf: { art: "start" } });
    expect(okRes.json?.code).not.toBe("ZAHLUNGSVERZUG_NUR_LESEN");

    // Korrekte Audit-Labels für wiedereintritt & zeit-bestaetigen (in centric-spur)
    const spurStore = getStore("centric-spur");
    const protoListe = await spurStore.list({ prefix: "2026-12-27/schreiben/" });
    let protoText = "";
    for (const b of protoListe.blobs) {
      const eintrag = await spurStore.get(b.key, { type: "json" }).catch(() => null);
      if (eintrag) protoText += JSON.stringify(eintrag);
    }
    expect(protoText).toContain("Zahlungsverzug Tag 14 (wiedereintritt)");
    expect(protoText).toContain("Zahlungsverzug Tag 14 (zeit-bestaetigen)");
    expect(protoText).not.toContain("Zahlungsverzug Tag 14 (wachbuch)");
    expect(protoText).not.toContain("Zahlungsverzug Tag 14 (zuschlagsbasis)");
  });
});

describe("W4-P09 ID 64-V4-A — vertragsstatus-ablage.mjs Härtung (0600, 16 MiB Chunk-Reader, .tmp-Cleanup)", () => {
  it("erzwingt exakte 0600-Dateirechte, 16-MiB-Grenze und bereinigt .tmp bei Rename-Fehler", async () => {
    const verz = await neuesVerz("status-anker");
    const store = getStore("centric");
    const opt = { zustandVerz: verz, pfeffer: SYNTH_PFEFFER };
    const v0 = vertragAnlegen({ raum: "w4-r", mandantId: "m-v4a", heute: "2026-12-01", durch: "betreiber-w4" }).vertrag;
    await vertragSchreiben(store, v0, opt);
    const ankerPfad = path.join(verz, VERTRAG_ANKER_DATEI);

    if (process.platform !== "win32") {
      await chmod(ankerPfad, 0o644);
      await expect(vertragAnkerLesen(opt)).rejects.toThrow(/zu lockere Dateirechte/);
      await chmod(ankerPfad, 0o400);
      await expect(vertragAnkerLesen(opt)).rejects.toThrow(/ANKER_DATEIRECHTE_UNGUELTIG/);
      await chmod(ankerPfad, 0o700);
      await expect(vertragAnkerLesen(opt)).rejects.toThrow(/ANKER_DATEIRECHTE_UNGUELTIG/);
      await chmod(ankerPfad, 0o600);
      expect((await vertragAnkerLesen(opt))?.fassung).toBe(1);
    }

    // Exakt 16 MiB -> passiert Byte-Grenze (schlägt erst beim JSON-Parsing fehl), +1 Byte -> Größenobergrenze
    const exaktVerz = await neuesVerz("status-exakt");
    const exaktPfad = path.join(exaktVerz, VERTRAG_ANKER_DATEI);
    const fhEx = await open(exaktPfad, "w", 0o600);
    try { await fhEx.truncate(16 * 1024 * 1024); } finally { await fhEx.close(); }
    await expect(vertragAnkerLesen({ ankerPfad: exaktPfad, pfeffer: SYNTH_PFEFFER })).rejects.toThrow(/beschädigt/);

    const grossVerz = await neuesVerz("status-gross");
    const grossPfad = path.join(grossVerz, VERTRAG_ANKER_DATEI);
    const fhGr = await open(grossPfad, "w", 0o600);
    try { await fhGr.truncate(16 * 1024 * 1024 + 1); } finally { await fhGr.close(); }
    await expect(vertragAnkerLesen({ ankerPfad: grossPfad, pfeffer: SYNTH_PFEFFER })).rejects.toThrow(/Größenobergrenze/);

    // Fehler beim Rename hinterlässt keine .tmp-Datei
    const failVerz = await neuesVerz("status-fail");
    const failZiel = path.join(failVerz, VERTRAG_ANKER_DATEI);
    await mkdir(failZiel, { mode: 0o700 });
    await expect(vertragAnkerSchreiben(v0, { ankerPfad: failZiel, pfeffer: SYNTH_PFEFFER })).rejects.toThrow();
    expect((await readdir(failVerz)).filter((n) => n.endsWith(".tmp"))).toEqual([]);
  });
});

describe("W4-P09 PB-33 — Wachstumsschutz nutzt preisversionImMonat & tarifImMonat", () => {
  it("bewertet Kunden- und Betreibersicht anhand von tarifVerlauf & preisversionZustimmungen statt veralteter Kopffelder", async () => {
    const store = getStore("centric");
    const raum = "w4-p09-pb33";
    await bestandSchreiben(store, raum, basisBestand({
      mandantId: "m-pb33",
      name: "Wachstumsbetrieb",
      extra: {
        tarif: "basis",
        preisversion: PREISVERSION_1219,
        preisversionZustimmungen: [
          { von: "Betreiber", datum: "2026-11-15", von_version: PREISVERSION_1219, zu_version: PREISVERSION_2027 },
        ],
        tarifVerlauf: [
          {
            ab: "2026-12",
            von_tarif: "basis",
            zu_tarif: "pro",
            datum: "2026-11-20",
            von: "Betreiber",
            zustimmung: "Az. W4-PB33",
            preisversion: PREISVERSION_2027,
            zweiterFaktor: true,
          },
        ],
      },
    }), { durch: "test" });

    const ltToken = (await sitzungAnlegen({
      bestand: raum, name: "Lena Leitung", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m-pb33", einheit: "e1", zweifaktor: true,
    }, 3600_000)).token;
    const btToken = (await sitzungAnlegen({
      bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null, einheit: null, zweifaktor: true, konto: "bt-pb33",
    }, 3600_000)).token;

    const kundeRes = await reqJson(preisverwaltungBehandeln, "/api/preisverwaltung/wachstumsschutz", { token: ltToken });
    expect(kundeRes.status).toBe(200);
    expect(kundeRes.json?.eintraege?.[0]).toMatchObject({
      mandantId: "m-pb33",
      tarif: "pro",
      preisversion: PREISVERSION_2027,
      bewertung: {
        tarifId: "pro",
        regulaerMax: 150,
        toleranzMax: 165,
      },
    });

    const btRes = await reqJson(preisverwaltungBehandeln, "/api/preisverwaltung/wachstumsschutz", { token: btToken });
    expect(btRes.status).toBe(200);
    const btEintrag = (btRes.json?.eintraege || []).find((e) => e.mandantId === "m-pb33");
    expect(btEintrag).toMatchObject({
      mandantId: "m-pb33",
      tarif: "pro",
      preisversion: PREISVERSION_2027,
      bewertung: {
        tarifId: "pro",
        regulaerMax: 150,
        toleranzMax: 165,
      },
    });
  });
});
