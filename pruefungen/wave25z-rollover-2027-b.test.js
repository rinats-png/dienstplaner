/* ==========================================================================
   Wave-25Z Rollover 2027 (B): UTC vs. Europe/Berlin Mitternacht (CET = UTC+1)

   Am 2026-12-31T23:30:00.000Z gilt in Europe/Berlin bereits 2027-01-01 00:30 CET.
   Prüft alle 8 korrigierten Module auf konsistente Berlin-Datums-/Monats-/
   Jahresableitung (inkl. injizierbarer Uhrzeit/jetztIso und Kollisions-Retry
   für automatisch erzeugte Rechnungsnummern).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const cryptoState = vi.hoisted(() => ({ forceCollisionBytes: null, remaining: 0 }));
vi.mock("node:crypto", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    randomBytes(size) {
      if (size === 2 && cryptoState.remaining > 0 && cryptoState.forceCollisionBytes) {
        cryptoState.remaining -= 1;
        return Buffer.from(cryptoState.forceCollisionBytes);
      }
      return actual.randomBytes(size);
    },
  };
});

import {
  rechnungValidieren,
  zahlungLesen,
  zahlungsstatusBehandeln,
} from "../server/funktionen/zahlungsstatus.mjs";
import {
  tarifwechselStichtagPruefen,
  tarifwechselBehandeln,
  TARIFWECHSEL_ZUSTAND_KEY,
} from "../server/funktionen/tarifwechsel.mjs";
import {
  konditionValidieren,
  kiGuthabenVerbrauchen,
  rabatteBehandeln,
} from "../server/funktionen/rabatte.mjs";
import { preisAuswirkungBerechnen } from "../server/funktionen/einrichtungszugriff.mjs";
import { Limits } from "../server/lib/intelligence/gateway/limits.mjs";
import { MMehr } from "../src/ansichten/mobil.jsx";
import { Urlaubsrunde } from "../src/ansichten/urlaubsrunde.jsx";
import { PruefUebersicht } from "../src/komponenten/uebersichten.jsx";
import { demobestand, urlaubskonto } from "../src/lib/fachlogik.js";
import { PREISVERSION_1219 } from "../server/lib/preise.mjs";

const ROLLOVER_ISO = "2026-12-31T23:30:00.000Z"; // 2027-01-01 00:30 CET
const ROLLOVER_MS = Date.parse(ROLLOVER_ISO);
const VOR_ROLLOVER_MS = Date.parse("2026-12-31T22:30:00.000Z"); // 2026-12-31 23:30 CET
const WIRT = "127.0.0.1:3000";

function httpReq(pfad, { method = "GET", token = null, body = undefined } = {}) {
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": "10.25.0.1",
  };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`http://${WIRT}${pfad}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

function memoryStore(initial = null) {
  const map = new Map();
  if (initial !== null) {
    for (const [k, v] of Object.entries(initial)) {
      map.set(k, JSON.stringify(v));
    }
  }
  return {
    async get(key, opts) {
      if (!map.has(key)) return null;
      const raw = map.get(key);
      return opts && opts.type === "json" ? JSON.parse(raw) : raw;
    },
    async setJSON(key, val) {
      map.set(key, JSON.stringify(val));
    },
  };
}

describe("Wave-25Z Rollover 2027 — Europe/Berlin statt UTC (2026-12-31T23:30:00.000Z)", () => {
  let wurzel;
  let store;
  let betreiberToken;

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w25z-roll27b-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-w25z-roll27b-nur-fuer-pruefung-0123456789";

    const { getStore } = await import("../server/lib/ablage.mjs");
    const B = await import("../server/lib/bestand.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");

    store = getStore({ name: "centric", consistency: "strong" });
    await B.bestandSchreiben(store, "w25z-raum", {
      version: 9,
      mandanten: [
        {
          id: "m-roll",
          name: "Rollover GmbH",
          tarif: "basis",
          preisversion: PREISVERSION_1219,
          einheiten: [{ id: "e1" }],
          personen: [
            { id: "l1", vorname: "Lena", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
          ],
          nachrichten: [],
          notrufe: [],
          anfragen: [],
        },
      ],
    }, { durch: "W25Z-Roll27b-Test" });

    vi.useFakeTimers();
    vi.setSystemTime(new Date(ROLLOVER_ISO));
    betreiberToken = (await sitzungAnlegen({
      bestand: "w25z-raum",
      name: "Betreiber-Roll27b",
      rolle: "betreiber",
      person: null,
      betrieb: 0,
      mandantId: null,
      zweifaktor: true,
    }, 24 * 3600 * 1000)).token;
    vi.useRealTimers();
  });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(ROLLOVER_ISO));
    cryptoState.forceCollisionBytes = null;
    cryptoState.remaining = 0;
  });

  afterEach(() => {
    cryptoState.forceCollisionBytes = null;
    cryptoState.remaining = 0;
    vi.useRealTimers();
  });

  afterAll(async () => {
    vi.useRealTimers();
    await rm(wurzel, { recursive: true, force: true });
  });

  it("zahlungsstatus.mjs: leitet Datum, Monat, Rechnungsnummer, Verzug und Rücklastschrift in Europe/Berlin ab und wiederholt bei Nummern-Kollision", async () => {
    const v = rechnungValidieren({
      mandantId: "m-roll",
      positionen: [{ text: "Basis", betragEuro: 79 }],
    }, { jetztIso: ROLLOVER_ISO });
    expect(v.ok).toBe(true);
    expect(v.rechnung.datum).toBe("2027-01-01");
    expect(v.rechnung.abrechnungsMonat).toBe("2027-01");
    expect(v.rechnung.rechnungsNummer).toMatch(/^RE-202701-[0-9A-F]{4}$/);
    expect(v.rechnung.erstelltAm).toBe(ROLLOVER_ISO);

    const anl1 = await zahlungsstatusBehandeln(httpReq("/api/zahlungsstatus", {
      method: "POST",
      token: betreiberToken,
      body: {
        aktion: "anlegen",
        mandantId: "m-roll",
        status: "offen",
        positionen: [{ text: "Auto 1", betragEuro: 79 }],
      },
    }), { store, jetztIso: ROLLOVER_ISO, betreiberFaktorFrischFn: async () => ({ aktiv: true }) });
    expect(anl1.status).toBe(201);
    const rg1 = (await anl1.json()).rechnung;
    expect(rg1.datum).toBe("2027-01-01");
    expect(rg1.abrechnungsMonat).toBe("2027-01");
    expect(rg1.rechnungsNummer).toMatch(/^RE-202701-[0-9A-F]{4}$/);

    // Erzwinge einmalige Kollision auf der automatisch erzeugten 2-Byte-Suffixnummer
    const suffixHex = rg1.rechnungsNummer.slice(-4);
    cryptoState.forceCollisionBytes = [parseInt(suffixHex.slice(0, 2), 16), parseInt(suffixHex.slice(2, 4), 16)];
    cryptoState.remaining = 1;
    const anl2 = await zahlungsstatusBehandeln(httpReq("/api/zahlungsstatus", {
      method: "POST",
      token: betreiberToken,
      body: {
        aktion: "anlegen",
        mandantId: "m-roll",
        status: "offen",
        positionen: [{ text: "Auto Retry", betragEuro: 79 }],
      },
    }), { store, jetztIso: ROLLOVER_ISO, betreiberFaktorFrischFn: async () => ({ aktiv: true }) });
    expect(anl2.status).toBe(201);
    const rg2 = (await anl2.json()).rechnung;
    expect(rg2.rechnungsNummer).toMatch(/^RE-202701-[0-9A-F]{4}$/);
    expect(rg2.rechnungsNummer).not.toBe(rg1.rechnungsNummer);

    // Rechnung fällig am 2026-12-31 ist um 2026-12-31T23:30Z (= 2027-01-01 00:30 CET) 1 Tag überfällig
    const anlAlt = await zahlungsstatusBehandeln(httpReq("/api/zahlungsstatus", {
      method: "POST",
      token: betreiberToken,
      body: {
        aktion: "anlegen",
        mandantId: "m-roll",
        status: "offen",
        datum: "2026-12-15",
        faelligAm: "2026-12-31",
        positionen: [{ text: "Dezember", betragEuro: 100 }],
      },
    }), { store, jetztIso: ROLLOVER_ISO, betreiberFaktorFrischFn: async () => ({ aktiv: true }) });
    expect(anlAlt.status).toBe(201);
    const rgAlt = (await anlAlt.json()).rechnung;

    const getRes = await zahlungsstatusBehandeln(httpReq("/api/zahlungsstatus", {
      token: betreiberToken,
    }), { store, jetztIso: ROLLOVER_ISO, betreiberFaktorFrischFn: async () => ({ aktiv: true }) });
    expect(getRes.status).toBe(200);
    const getBody = await getRes.json();
    const gef = getBody.rechnungen.find((r) => r.id === rgAlt.id);
    expect(gef.verzug.tageSeitFaellig).toBe(1);

    const vzRes = await zahlungsstatusBehandeln(httpReq("/api/zahlungsstatus", {
      method: "POST",
      token: betreiberToken,
      body: { aktion: "verzug_pruefen" },
    }), { store, jetztIso: ROLLOVER_ISO, betreiberFaktorFrischFn: async () => ({ aktiv: true }) });
    expect(vzRes.status).toBe(200);
    const vzBody = await vzRes.json();
    expect(vzBody.geaendert).toBeGreaterThanOrEqual(1);
    const nachVz = (await zahlungLesen(store)).rechnungen.find((r) => r.id === rgAlt.id);
    expect(nachVz.status).toBe("ueberfaellig");

    const rlRes = await zahlungsstatusBehandeln(httpReq("/api/zahlungsstatus/ruecklastschrift", {
      method: "POST",
      token: betreiberToken,
      body: { id: rg1.id, grundcode: "AM04" },
    }), { store, jetztIso: ROLLOVER_ISO, betreiberFaktorFrischFn: async () => ({ aktiv: true }) });
    expect(rlRes.status).toBe(200);
    expect((await rlRes.json()).ruecklastschrift.datum).toBe("2027-01-01");
  });

  it("tarifwechsel.mjs: Standard-Stichtag springt um 2026-12-31T23:30Z auf 2027-01-01 (Berlin)", async () => {
    const ms = memoryStore({
      [TARIFWECHSEL_ZUSTAND_KEY]: {
        mandanten: {
          "raum-x::m-x": {
            mandantId: "m-x",
            bestand: "raum-x",
            tarif: "basis",
            preisversion: PREISVERSION_1219,
            vorgemerkt: {
              zielTarif: "pro",
              wirksamAb: "2027-01-01",
              grund: "ma_schwelle",
              version: PREISVERSION_1219,
              kennzahlen: { aktiveMitarbeiter: 105, standorte: 1, standortPersonen: [105] },
            },
            klaerungOffen: false,
            historie: [],
          },
        },
        audit: [],
      },
    });

    const erg = await tarifwechselStichtagPruefen(ms, {
      systemLauf: true,
      bestandLesenFn: async () => ({ bestand: null }),
    });
    expect(erg.ok).toBe(true);
    expect(erg.stichtag).toBe("2027-01-01");
    expect(erg.angewendet).toHaveLength(1);
    expect(erg.angewendet[0].angewendetAm).toBe("2027-01-01");

    const reqV = new Request(`http://${WIRT}/api/tarifwechsel/vorschau`, {
      method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json" },
      body: JSON.stringify({
        mandantId: "m-x",
        bestand: "raum-x",
        tarif: "basis",
        kennzahlen: { aktiveMitarbeiter: 105, standorte: 1, standortPersonen: [105] },
      }),
    });
    const resV = await tarifwechselBehandeln(reqV, {
      store: ms,
      sitzungLesenFn: async () => ({ sitzung: { rolle: "betreiber", name: "B", zweifaktor: true } }),
      bestandLesenFn: async () => ({ bestand: null }),
      bremseFn: async () => ({ frei: true }),
      protokollFn: async () => {},
    });
    expect(resV.status).toBe(200);
    const bodyV = await resV.json();
    expect(bodyV.stichtag).toBe("2027-01-01");
  });

  it("rabatte.mjs: konditionValidieren, kiGuthabenVerbrauchen und /api/rabatte/vorschau nutzen Europe/Berlin", async () => {
    const kv = konditionValidieren({
      mandantId: "m-roll",
      art: "prozentnachlass",
      prozent: 10,
      anwendungsbereich: "grundtarif",
      begruendung: "Rollover",
    }, { jetztIso: ROLLOVER_ISO });
    expect(kv.ok).toBe(true);
    expect(kv.kondition.gueltigAb).toBe("2027-01-01");

    const rabattStore = memoryStore({
      "rabatte:zustand": {
        version: 1,
        konditionen: [
          {
            id: "ki_alt",
            mandantId: "m-roll",
            art: "kiGuthaben",
            status: "aktiv",
            kontingent: 5,
            verbraucht: 0,
            verbleibend: 5,
            gueltigAb: "2026-12-01",
            gueltigBis: "2026-12-31",
            begruendung: "Alt",
          },
          {
            id: "ki_neu",
            mandantId: "m-roll",
            art: "kiGuthaben",
            status: "aktiv",
            kontingent: 5,
            verbraucht: 0,
            verbleibend: 5,
            gueltigAb: "2027-01-01",
            gueltigBis: "2027-01-31",
            begruendung: "Neu",
          },
        ],
        benachrichtigungen: [],
        audit: [],
      },
    });
    const verbAlt = await kiGuthabenVerbrauchen(rabattStore, {
      mandantId: "m-roll",
      konditionId: "ki_alt",
      einheiten: 1,
      jetztIso: ROLLOVER_ISO,
    });
    expect(verbAlt.status).toBe(404);

    const verbNeu = await kiGuthabenVerbrauchen(rabattStore, {
      mandantId: "m-roll",
      konditionId: "ki_neu",
      einheiten: 1,
      jetztIso: ROLLOVER_ISO,
    });
    expect(verbNeu.ok).toBe(true);

    const vorschauRes = await rabatteBehandeln(httpReq("/api/rabatte/vorschau", {
      method: "POST",
      token: betreiberToken,
      body: {
        mandantId: "m-roll",
        posten: [{ text: "Grundtarif", art: "grundtarif", betragEuro: 79 }],
      },
    }), { store, jetztIso: ROLLOVER_ISO, betreiberFaktorFrischFn: async () => ({ aktiv: true }) });
    expect(vorschauRes.status).toBe(200);
    expect((await vorschauRes.json()).abrechnungsMonat).toBe("2027-01");
  });

  it("einrichtungszugriff.mjs: preisAuswirkungBerechnen nutzt Berlin-Monat 2027-01", () => {
    const erg = preisAuswirkungBerechnen(
      { personal: [], rollenEntwurf: {} },
      { id: "m-roll", tarif: "basis", personen: [], einheiten: [], standorte: [] },
      ROLLOVER_MS,
    );
    expect(erg.monat).toBe("2027-01");
  });

  it("limits.mjs: Monats-/Tageswechsel, grenzenFuer, Ereignisse, stand und vorab nutzen Europe/Berlin", async () => {
    const uhr = { t: VOR_ROLLOVER_MS };
    const monatAbfragen = [];
    const ereignisse = [];
    const l = new Limits({
      jetzt: () => uhr.t,
      tarifFuer: () => "plus",
      grenzenFuer: (_betrieb, monat) => {
        monatAbfragen.push(monat);
        return { credits: 1000, budgetMikroEuro: 10_000_000 };
      },
      senke: (e) => { ereignisse.push(e); },
      gesamtTagesCredits: 1000,
      gesamtHartTagesCredits: 2000,
      tageslimitAnteil: 1,
      parallelJeBetrieb: 10,
      personJeStunde: { planer: 100 },
      personJeTag: { planer: 100 },
    });
    const basis = { betrieb: "b1", person: "p1", rolle: "planer", klasse: "B", tokens: 100, fingerprint: "fp1", credits: 10 };
    const r1 = l.reservieren(basis);
    expect(r1.ok).toBe(true);
    expect(r1.beleg).toMatchObject({ tag: "2026-12-31", monat: "2026-12" });
    await Promise.resolve();
    expect(ereignisse[0]).toMatchObject({ tag: "2026-12-31", monat: "2026-12" });

    uhr.t = ROLLOVER_MS; // 2027-01-01 00:30 CET
    expect(l.stand("b1")).toMatchObject({ credits: { verbraucht: 0 }, creditsTag: 0 });
    expect(l.vorab("b1", 10)).toMatchObject({ moeglich: true, rest: 1000 });
    const r2 = l.reservieren({ ...basis, fingerprint: "fp2", credits: 5 });
    expect(r2.ok).toBe(true);
    expect(r2.beleg).toMatchObject({ tag: "2027-01-01", monat: "2027-01" });
    await Promise.resolve();
    expect(ereignisse[1]).toMatchObject({ tag: "2027-01-01", monat: "2027-01" });
    expect(monatAbfragen.at(-1)).toBe("2027-01");
    expect(l.stand("b1")).toMatchObject({ credits: { verbraucht: 5 }, creditsTag: 5 });
    expect(l.vorab("b1", 10)).toMatchObject({ moeglich: true, rest: 995 });
  });

  it("mobil.jsx, urlaubsrunde.jsx und uebersichten.jsx nutzen heute() in Europe/Berlin", () => {
    const db = demobestand();
    const m0 = db.mandanten[0];
    const p0 = {
      ...m0.personen[0],
      urlaubsanspruch: 30,
      urlaubsuebertrag: 0,
    };
    const m = {
      ...m0,
      urlaubsrunde: null,
      einstellungen: { ...(m0.einstellungen || {}), urlaubsfristen: undefined },
      abwesenheiten: [
        ...(m0.abwesenheiten || []).filter((a) => a.personId !== p0.id),
        { id: "abw-roll", personId: p0.id, art: "urlaub", von: "2026-12-01", bis: "2026-12-04", status: "genehmigt" },
      ],
    };
    const rest2026 = urlaubskonto(m, p0, 2026).rest;
    const rest2027 = urlaubskonto(m, p0, 2027).rest;
    expect(rest2027).not.toBe(rest2026);

    const akt = new Proxy({}, { get: () => () => {} });
    const sitz = { rolle: "kunde", zugangRolle: "leitung", db, mandant: m, person: p0 };

    const mobilHtml = renderToStaticMarkup(h(MMehr, { sitz, akt, oeffnen: () => {}, aufRechner: () => {} }));
    expect(mobilHtml).toContain(`${rest2027} Tage`);
    expect(mobilHtml).not.toContain(`${rest2026} Tage`);

    const rundeHtml = renderToStaticMarkup(h(Urlaubsrunde, { sitz, akt }));
    expect(rundeHtml).toContain("Runde für 2028 eröffnen");

    // 2026-12-31 liegt in KW 53; 2027-01-01 liegt außerhalb [2026-12-20, 2026-12-31] -> Rückfall auf von (KW 51)
    const pruefHtml = renderToStaticMarkup(h(PruefUebersicht, {
      sitz,
      befunde: [],
      von: "2026-12-20",
      bis: "2026-12-31",
      oeffneTag: () => {},
    }));
    expect(pruefHtml).toContain("KW 51");
    expect(pruefHtml).not.toContain("KW 53");
  });
});
