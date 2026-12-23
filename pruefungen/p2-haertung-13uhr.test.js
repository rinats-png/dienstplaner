/* ==========================================================================
   P2/P3-Härtung (13:00-Bericht, § 8 P0.4) — Positiv- und Negativtests für 1–6:
     1. ki-loeschkontrolle.mjs: fail-closed Uhrprüfung in jetztGueltigLesen()
     2. zahlungsstatus.mjs: WeakSet-Zyklusschutz in hatVerbotenenSchluessel()
     3. aufbewahrung.mjs: strenger ISO-Zeitstempel-Anker in kalenderTagAus()
     4. daten.mjs: @pilotnummern + pilotNummernDoppeltGlobal bei bestand-anlegen
        und !teilweg-Parität in PUT /api/bestand
     5. speicher.js: parallele nochmalSchreiben()-Aufrufe & kein stale overwrite
     6. lohnfreigabe-freigaben.jsx: STATUS_TEXT für entwurf/pausiert
   ========================================================================== */
// zeit-ok: feste synthetische Stichtage für deterministische Regressionstests.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  TAG_MS,
  erzeugeKiLoeschkontrolle,
  LoeschkontrolleFehler,
} from "../server/lib/ki-loeschkontrolle.mjs";
import { rechnungValidieren } from "../server/funktionen/zahlungsstatus.mjs";
import { bestaetigungTag } from "../server/lib/aufbewahrung.mjs";
import { VertragsdatenKarte, VertragsunterlagenKarte } from "../src/ansichten/lohnfreigabe-freigaben.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const T0 = Date.UTC(2026, 11, 1, 8, 0, 0);
const RAUM_REF = "raum-p2-0001";
const BETRIEB_HASH = "c".repeat(32);

function mkMemStore() {
  const m = new Map();
  return {
    m,
    async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
    async setJSON(k, v) { m.set(k, structuredClone(v)); },
    async list({ prefix = "" } = {}) {
      return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
    },
  };
}

describe("1. ki-loeschkontrolle: fail-closed Uhrprüfung", () => {
  function setup(nowStart = T0) {
    const store = mkMemStore();
    let clock = nowStart;
    let seq = 0;
    const dienst = erzeugeKiLoeschkontrolle({
      store,
      jetzt: () => clock,
      zufallId: () => `p2-lk-${String(++seq).padStart(4, "0")}`,
    });
    return {
      dienst,
      setClock: (v) => { clock = v; },
    };
  }

  it("lässt gültige Ganzzahl-Zeitstempel durch und blockiert Überfällige weiterhin fail-closed", async () => {
    const { dienst, setClock } = setup(T0);
    const v = await dienst.erfasseUebermittlung({
      anbieter: "anbieter-a",
      modell: "modell-1",
      betriebHash: BETRIEB_HASH,
      raumRef: RAUM_REF,
      vorgangsRef: "vorgang-1",
      enthaeltKlarnamen: true,
    });
    const ov = await dienst.uebersicht();
    expect(ov.vorgaenge).toHaveLength(1);
    expect(ov.vorgaenge[0].tag7Ueberfaellig).toBe(false);

    setClock(T0 + 8 * TAG_MS);
    await expect(dienst.wiederfreigabe({
      raumRef: RAUM_REF,
      betriebHash: BETRIEB_HASH,
      erwarteteNr: 0,
      bestaetigt: true,
      nachweisRef: "nw-ref-0001",
    })).rejects.toMatchObject({ name: "LoeschkontrolleFehler", code: "KI_LK_OFFENE_UEBERFAELLIGE" });

    await dienst.nachweisPruefen({
      vorgangId: v.id,
      erwarteteNr: v.nr,
      ergebnis: "geprueft_ok",
      nachweisRef: "nw-ref-0001",
    });
    const frei = await dienst.wiederfreigabe({
      raumRef: RAUM_REF,
      betriebHash: BETRIEB_HASH,
      erwarteteNr: 0,
      bestaetigt: true,
      nachweisRef: "nw-ref-0001",
    });
    expect(frei.klarnamenPausiert).toBe(false);
  });

  it("weist NaN, Infinity, -Infinity, ISO-String, negative Werte, Floats und werfende Uhr fail-closed ab", async () => {
    const { dienst, setClock } = setup(T0);
    const v = await dienst.erfasseUebermittlung({
      anbieter: "anbieter-a",
      modell: "modell-1",
      betriebHash: BETRIEB_HASH,
      raumRef: RAUM_REF,
      vorgangsRef: "vorgang-2",
      enthaeltKlarnamen: true,
    });

    const kaputteZeiten = [
      NaN,
      Infinity,
      -Infinity,
      "2026-12-20T00:00:00Z",
      -1,
      T0 + 0.5,
      null,
      undefined,
    ];
    for (const schlecht of kaputteZeiten) {
      setClock(schlecht);
      for (const fn of [
        () => dienst.wiederfreigabe({
          raumRef: RAUM_REF,
          betriebHash: BETRIEB_HASH,
          erwarteteNr: 0,
          bestaetigt: true,
          nachweisRef: "nw-ref-0002",
        }),
        () => dienst.uebersicht(),
        () => dienst.nachweisPruefen({
          vorgangId: v.id,
          erwarteteNr: v.nr,
          ergebnis: "abgelehnt",
        }),
        () => dienst.anfrageDokumentieren({
          vorgangId: v.id,
          erwarteteNr: v.nr,
        }),
        () => dienst.erfasseUebermittlung({
          anbieter: "anbieter-a",
          modell: "modell-1",
          betriebHash: BETRIEB_HASH,
          raumRef: RAUM_REF,
          vorgangsRef: "vorgang-3",
          enthaeltKlarnamen: true,
        }),
      ]) {
        await expect(fn(), String(schlecht)).rejects.toBeInstanceOf(LoeschkontrolleFehler);
        await expect(fn(), String(schlecht)).rejects.toMatchObject({ code: "KI_LK_UHR_UNGUELTIG" });
      }
    }

    const store = mkMemStore();
    const defektDienst = erzeugeKiLoeschkontrolle({
      store,
      jetzt: () => { throw new Error("Uhr defekt"); },
    });
    await expect(defektDienst.uebersicht()).rejects.toMatchObject({ code: "KI_LK_UHR_UNGUELTIG" });
    await expect(defektDienst.wiederfreigabe({
      raumRef: RAUM_REF,
      betriebHash: BETRIEB_HASH,
      erwarteteNr: 0,
      bestaetigt: true,
      nachweisRef: "nw-ref-0003",
    })).rejects.toMatchObject({ code: "KI_LK_UHR_UNGUELTIG" });
  });
});

describe("2. zahlungsstatus: WeakSet-Zyklusschutz in hatVerbotenenSchluessel", () => {
  const basisEingabe = () => ({
    mandantId: "m-p2",
    rechnungsdatum: "2026-12-01",
    faelligkeitsdatum: "2026-12-15",
    positionen: [{ bezeichnung: "Test", menge: 1, einzelpreisEuro: 100 }],
  });

  it("terminiert bei sauberen zyklischen Objekten, Arrays und DAG-Referenzen und lässt gültige Eingabe durch", () => {
    const okEingabe = basisEingabe();
    const knoten = { name: "ok" };
    knoten.self = knoten;
    const arr = [knoten];
    arr.push(arr);
    okEingabe.zyklus = knoten;
    okEingabe.feld = arr;
    okEingabe.dagA = knoten;
    okEingabe.dagB = knoten;

    const erg = rechnungValidieren(okEingabe, { jetztIso: "2026-12-01T10:00:00.000Z" });
    expect(erg.ok).toBe(true);
  });

  it("erkennt verbotene Schlüssel (constructor, prototype, __proto__) auch hinter zyklischen Referenzen", () => {
    const e1 = basisEingabe();
    e1.self = e1;
    e1.nested = { safe: true };
    e1.nested.loop = e1;
    e1.nested.constructor = "boese";
    expect(rechnungValidieren(e1, { jetztIso: "2026-12-01T10:00:00.000Z" })).toEqual({
      ok: false,
      fehler: "Unzulässiges Feld.",
    });

    const e2 = basisEingabe();
    const k = Object.create(null);
    Object.defineProperty(k, "__proto__", { value: { poll: true }, enumerable: true });
    k.self = k;
    e2.daten = [k];
    e2.self = e2;
    expect(rechnungValidieren(e2, { jetztIso: "2026-12-01T10:00:00.000Z" })).toEqual({
      ok: false,
      fehler: "Unzulässiges Feld.",
    });

    const e3 = basisEingabe();
    e3.daten = { prototype: {} };
    e3.daten.self = e3.daten;
    expect(rechnungValidieren(e3, { jetztIso: "2026-12-01T10:00:00.000Z" })).toEqual({
      ok: false,
      fehler: "Unzulässiges Feld.",
    });
  });
});

describe("3. aufbewahrung: strenger ISO-Zeitstempel-Anker in kalenderTagAus", () => {
  it("akzeptiert reine Daten und gültige ISO-Zeitstempel (Z, ±HH:MM, Sekunden, Sekundenbruchteile)", () => {
    for (const [eingabe, erwartet] of [
      ["2023-01-05", "2023-01-05"],
      ["2023-01-05T12:00", "2023-01-05"],
      ["2023-01-05T12:00Z", "2023-01-05"],
      ["2023-01-05T12:00+01:00", "2023-01-05"],
      ["2023-01-05T12:00-05:30", "2023-01-05"],
      ["2023-01-05T12:00:30Z", "2023-01-05"],
      ["2023-01-05T12:00:30.123Z", "2023-01-05"],
      ["2023-01-05T12:00:30.123456+02:00", "2023-01-05"],
      ["2024-02-29T23:59:59.999999999+00:00", "2024-02-29"],
    ]) {
      expect(bestaetigungTag({ zeit: eingabe }), eingabe).toBe(erwartet);
    }
  });

  it("weist ISO-Nachsatz und ungültige Uhrzeiten/Offsets ab, ohne gültige Nachbarfelder zu verdecken", () => {
    for (const schlecht of [
      "2023-01-01T12:00abc",
      "2023-01-01T12:00:00Zabc",
      "2023-01-01T12:00:00 ",
      "2023-01-01T12:00:60Z",
      "2023-01-01T12:00:00.Z",
      "2023-01-01T12:00:00.1234567890Z",
      "2023-01-01T12:00:00+25:00",
      "2023-01-01T12:00:00+01:60",
      "2023-01-01T12:00+0100",
      "2023-01-01T12:00:00\n",
      "2023-02-29T12:00:00Z",
    ]) {
      expect(bestaetigungTag({ zeit: schlecht }), schlecht).toBeNull();
    }
    expect(bestaetigungTag({ zeit: "2023-01-01T12:00abc", datum: "2023-01-02" })).toBe("2023-01-02");
  });
});

describe("4. daten.mjs: Pilotnummern-Eindeutigkeit bei bestand-anlegen & !teilweg-Parität", () => {
  const WIRT = "127.0.0.1:3000";
  const JETZT = "2026-12-20T10:00:00.000Z";
  const RAUM_ALT = "p2-pilot-alt";
  let wurzel, zustand, store, daten, betreiberToken, B, K, ZF, BZ, sitzungAnlegen;
  let seq = 0;

  const inhaltMitPilot = (mandanten) => ({
    version: 9,
    mandanten: mandanten.map(({ id, nummer }) => ({
      id,
      name: `Betrieb ${id}`,
      status: "aktiv",
      tarif: "pro",
      pakete: [],
      einstellungen: { ruhezeit: 11 },
      einheiten: [{ id: "e1", name: "Team 1" }],
      dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
      personen: [
        { id: `l-${id}`, vorname: "Lena", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", status: "aktiv", geburtstag: "1980-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      ],
      preisgestaltung: { pilotrabatt: { nummer, seit: "2026-12-01" } },
      abweichungen: {},
      einstempeln: {},
      erfassung: {},
      anfragen: [],
      nachrichten: [],
      abwesenheiten: [],
    })),
  });

  async function anlegen(bestand, inhalt) {
    seq += 1;
    const req = new Request(`http://${WIRT}/api/bestand-anlegen`, {
      method: "POST",
      headers: {
        host: WIRT,
        origin: `http://${WIRT}`,
        authorization: `Bearer ${betreiberToken}`,
        "content-type": "application/json",
        "x-forwarded-for": `10.88.${Math.floor(seq / 250) % 250}.${(seq % 250) + 1}`,
      },
      body: JSON.stringify({ bestand, inhalt }),
    });
    const res = await daten(req);
    const json = await res.json().catch(() => ({}));
    return { status: res.status, ...json };
  }

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(JETZT));
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-p2-pilot-"));
    zustand = await mkdtemp(path.join(tmpdir(), "centric-p2-pilot-z-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ZUSTAND = zustand;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-p2-pilot-nur-fuer-pruefung-0123456789";

    const ablage = await import("../server/lib/ablage.mjs");
    B = await import("../server/lib/bestand.mjs");
    K = await import("../server/lib/konten.mjs");
    ZF = await import("../server/lib/zweifaktor.mjs");
    BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
    daten = (await import("../server/funktionen/daten.mjs")).default;
    store = ablage.getStore({ name: "centric", consistency: "strong" });

    await B.bestandSchreiben(store, RAUM_ALT, inhaltMitPilot([{ id: "m-alt", nummer: 1 }]), { durch: "P2-Test" });

    const konto = "p2-pilot-betreiber";
    await K.kontoSchreiben(store, konto, {
      bestand: RAUM_ALT, rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      name: "Betreiber-P2", angelegt: "2026-01-01T00:00:00.000Z",
    });
    const fid = BZ.betreiberZweifaktorId(konto);
    const ein = await ZF.zweifaktorBeginnen(store, fid, { name: "Betreiber-P2" });
    const geheim = ZF.base32Dekodieren(ein.geheimnis);
    const startMs = Date.now() - 120_000;
    await ZF.zweifaktorBestaetigen(store, fid, ZF.hotp(geheim, ZF.schrittZu(startMs)), startMs);
    betreiberToken = (await sitzungAnlegen({
      bestand: RAUM_ALT, name: "Betreiber-P2", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      konto, zweifaktor: true,
    }, 24 * 3600 * 1000)).token;
  });

  afterAll(async () => {
    vi.useRealTimers();
    await rm(wurzel, { recursive: true, force: true });
    await rm(zustand, { recursive: true, force: true });
  });

  it("lässt freie Pilotnummer zu, weist doppelte raumübergreifend/intern ab und sperrt konkurrierende Anlagen", async () => {
    const dupGlobal = await anlegen("p2-pilot-dup-global", inhaltMitPilot([{ id: "m-neu", nummer: 1 }]));
    expect(dupGlobal.status).toBe(400);
    expect(dupGlobal.code).toBe("PREISGESTALTUNG_UNGUELTIG");
    expect(await B.raumBelegt(store, "p2-pilot-dup-global")).toBe(false);

    const dupIntern = await anlegen("p2-pilot-dup-intern", inhaltMitPilot([
      { id: "m-1", nummer: 3 },
      { id: "m-2", nummer: 3 },
    ]));
    expect(dupIntern.status).toBe(400);
    expect(dupIntern.code).toBe("PREISGESTALTUNG_UNGUELTIG");
    expect(await B.raumBelegt(store, "p2-pilot-dup-intern")).toBe(false);

    const frei = await anlegen("p2-pilot-frei", inhaltMitPilot([{ id: "m-frei", nummer: 2 }]));
    expect(frei.status).toBe(200);
    expect(await B.raumBelegt(store, "p2-pilot-frei")).toBe(true);

    const [r1, r2] = await Promise.all([
      anlegen("p2-pilot-race-a", inhaltMitPilot([{ id: "m-ra", nummer: 4 }])),
      anlegen("p2-pilot-race-b", inhaltMitPilot([{ id: "m-rb", nummer: 4 }])),
    ]);
    expect([r1.status, r2.status].sort((a, b) => a - b)).toEqual([200, 400]);
    const verlierer = r1.status === 400 ? r1 : r2;
    expect(verlierer.code).toBe("PREISGESTALTUNG_UNGUELTIG");
  });

  it("reagiert fail-closed (503 PILOTNUMMERN_NICHT_PRUEFBAR), wenn ein anderer kern:-Raum unlesbar ist", async () => {
    await store.setJSON("kern:p2-kaputter-raum", { kaputt: true });
    try {
      const res = await anlegen("p2-pilot-failclosed", inhaltMitPilot([{ id: "m-fc", nummer: 5 }]));
      expect(res.status).toBe(503);
      expect(res.code).toBe("PILOTNUMMERN_NICHT_PRUEFBAR");
      expect(await B.raumBelegt(store, "p2-pilot-failclosed")).toBe(false);
    } finally {
      await store.delete("kern:p2-kaputter-raum");
    }
  });

  it("wahrt !teilweg-Parität bei der Pilotnummernprüfung in daten.mjs", () => {
    const quelle = readFileSync(path.join(WURZEL, "server/funktionen/daten.mjs"), "utf8");
    expect(quelle).toContain('if (s.rolle === "betreiber" && !teilweg && !loeschweg && pilotNrGeaendert(jetzt ? jetzt.bestand : null, zuSchreiben))');
    expect(quelle).toContain('const gesperrt = s.rolle === "betreiber" && !teilweg && !loeschweg && bestandHatPilotNr(bestand)');
  });
});

describe("5. speicher.js: parallele nochmalSchreiben()-Aufrufe ohne verlorene Änderung", () => {
  let puts, antworten, SP;
  const antwort = (status, daten) => ({
    status,
    ok: status < 300,
    headers: { get: () => null },
    json: async () => daten,
    text: async () => "",
  });
  const stand = (notiz) => ({ mandanten: [{ id: "m1", personen: [], notiz }], session: { mandantId: "m1" } });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function ladeSpeicher() {
    vi.resetModules();
    puts = [];
    antworten = [];
    const ablage = () => {
      const m = new Map();
      return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
    };
    vi.stubGlobal("sessionStorage", ablage());
    vi.stubGlobal("localStorage", ablage());
    vi.stubGlobal("window", { addEventListener: () => {}, confirm: () => true, location: { reload: () => {} } });
    vi.stubGlobal("document", { addEventListener: () => {}, visibilityState: "visible" });
    vi.stubGlobal("fetch", vi.fn(async (_url, opt = {}) => {
      if (opt.method === "PUT") {
        puts.push(JSON.parse(opt.body));
        const a = antworten.shift() ?? antwort(200, { etag: String(puts.length + 1) });
        if (a === "netz") throw new TypeError("Failed to fetch");
        return a;
      }
      return antwort(200, {});
    }));
    SP = await import("../src/speicher.js");
  }

  it("bündelt parallele nochmalSchreiben()-Aufrufe während eines fehlschlagenden laufend-PUTs (1 Retry, echtes Ergebnis)", async () => {
    await ladeSpeicher();
    let los1;
    antworten.push(new Promise((r) => { los1 = r; }));
    antworten.push(antwort(200, { etag: "2" }));

    const lauf1 = SP.schreib(stand("A"), { sofort: true, onFehler: () => {} });
    const p1 = SP.nochmalSchreiben();
    const p2 = SP.nochmalSchreiben();

    let aufgeloest = false;
    p1.then(() => { aufgeloest = true; });
    p2.then(() => { aufgeloest = true; });
    await Promise.resolve();
    expect(aufgeloest).toBe(false);

    los1(antwort(500, { fehler: "kaputt" }));
    await lauf1;
    const [e1, e2] = await Promise.all([p1, p2]);
    expect(e1).toEqual({ ok: true });
    expect(e2).toEqual({ ok: true });
    expect(puts).toHaveLength(2);
    expect(puts[1].bestand.mandanten[0].notiz).toBe("A");
  });

  it("meldet bei erneut fehlgeschlagenem Retry allen parallelen Aufrufern ok: false statt nichts: true", async () => {
    await ladeSpeicher();
    let los1;
    antworten.push(new Promise((r) => { los1 = r; }));
    antworten.push(antwort(500, { fehler: "weiterhin kaputt" }));

    const lauf1 = SP.schreib(stand("A"), { sofort: true, onFehler: () => {} });
    const p1 = SP.nochmalSchreiben();
    const p2 = SP.nochmalSchreiben();
    los1(antwort(500, { fehler: "erstes mal kaputt" }));
    await lauf1;
    const [e1, e2] = await Promise.all([p1, p2]);
    expect(e1).toEqual({ ok: false });
    expect(e2).toEqual({ ok: false });
    expect(puts).toHaveLength(2);
    expect(SP.ausstehend()).not.toBeNull();
  });

  it("überschreibt bei fehlschlagendem laufend-PUT keine neuere wartende Änderung (offen)", async () => {
    await ladeSpeicher();
    let los1;
    antworten.push(new Promise((r) => { los1 = r; }));
    antworten.push(antwort(200, { etag: "2" }));

    const lauf1 = SP.schreib(stand("alt"), { sofort: true, onFehler: () => {} });
    SP.schreib(stand("neu"), {});
    const p = SP.nochmalSchreiben();

    los1("netz");
    await lauf1;
    const erg = await p;
    expect(erg).toEqual({ ok: true });
    expect(puts).toHaveLength(2);
    expect(puts[0].bestand.mandanten[0].notiz).toBe("alt");
    expect(puts[1].bestand.mandanten[0].notiz).toBe("neu");
  });
});

describe("6. lohnfreigabe-freigaben.jsx: STATUS_TEXT für entwurf und pausiert", () => {
  it("rendert Entwurf und Pausiert in VertragsdatenKarte und VertragsunterlagenKarte statt undefined/Rohschlüssel", () => {
    const htmlKarte = renderToStaticMarkup(h(VertragsdatenKarte, {
      vorgabe: {
        vertraege: [
          { raum: "r1", mandantId: "m1", status: "entwurf" },
          { raum: "r1", mandantId: "m2", status: "pausiert" },
          { raum: "r1", mandantId: "m3", status: "testbetrieb" },
        ],
        unlesbar: 0,
      },
      detailVorgabe: {
        raum: "r1",
        mandantId: "m2",
        status: "pausiert",
        historie: [
          { nr: 1, am: "2026-12-01", von: null, nach: "entwurf", durch: "bt", vermerk: "Anlage" },
          { nr: 2, am: "2026-12-05", von: "entwurf", nach: "pausiert", durch: "bt", vermerk: "Wartet" },
        ],
      },
    }));
    expect(htmlKarte).toContain("Entwurf");
    expect(htmlKarte).toContain("Pausiert");
    expect(htmlKarte).toContain("Testbetrieb");
    expect(htmlKarte).toContain("Entwurf → Pausiert");
    expect(htmlKarte).not.toContain("undefined");

    const htmlUnterlagen = renderToStaticMarkup(h(VertragsunterlagenKarte, {
      vorgabe: {
        hinweis: "Hinweis",
        freigegeben: { fassung: "1", dokumente: [{ id: "agb", sha256: "abc" }] },
        historie: [],
        vertrag: { status: "entwurf" },
      },
    }));
    expect(htmlUnterlagen).toContain("Vertragsstatus: Entwurf.");

    const htmlUnterlagenPausiert = renderToStaticMarkup(h(VertragsunterlagenKarte, {
      vorgabe: {
        hinweis: "Hinweis",
        freigegeben: { fassung: "1", dokumente: [{ id: "agb", sha256: "abc" }] },
        historie: [],
        vertrag: { status: "pausiert" },
      },
    }));
    expect(htmlUnterlagenPausiert).toContain("Vertragsstatus: Pausiert.");
  });
});
