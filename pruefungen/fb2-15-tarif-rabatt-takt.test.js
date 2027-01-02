/* ==========================================================================
   FB2-15 — Server-Takt (rabatte/ablauf-pruefen & tarifwechsel/stichtag-pruefen)
   und UI-Anbindung (tarifwechsel-karte.jsx: /vorschau & /stichtag-pruefen)
   ========================================================================== */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const haken = vi.hoisted(() => ({ aktiv: false, werte: [], stelle: 0 }));
vi.mock("react", async (echt) => {
  const o = /** @type {any} */ (await echt());
  const useState = (start) => {
    if (!haken.aktiv) return o.useState(start);
    const i = haken.stelle++;
    if (!(i in haken.werte)) haken.werte[i] = typeof start === "function" ? start() : start;
    return [haken.werte[i], (x) => { haken.werte[i] = typeof x === "function" ? x(haken.werte[i]) : x; }];
  };
  const useCallback = (fn, deps) => (haken.aktiv ? fn : o.useCallback(fn, deps));
  const useEffect = (fn, deps) => (haken.aktiv ? undefined : o.useEffect(fn, deps));
  return { ...o, useState, useCallback, useEffect, default: { ...o, useState, useCallback, useEffect } };
});

import {
  tarifRabattLauf,
  tarifRabattTaktStarten,
  tarifRabattTaktStoppen,
} from "../server/lib/tarif-rabatt-takt.mjs";
import {
  RABATTE_SCHLUESSEL,
  rabatteLesen,
} from "../server/funktionen/rabatte.mjs";
import {
  TARIFWECHSEL_ZUSTAND_KEY,
  tarifwechselStichtagPruefen,
  tarifwechselBehandeln,
} from "../server/funktionen/tarifwechsel.mjs";
import { PREISVERSION_1219, tarifImMonat } from "../server/lib/preise.mjs";
import { TarifwechselKarte } from "../src/komponenten/tarifwechsel-karte.jsx";
import { Btn } from "../src/ui/bausteine.jsx";

function memoryStore(initial = {}) {
  const map = new Map();
  let setCalls = 0;
  for (const [k, v] of Object.entries(initial)) {
    map.set(k, JSON.stringify(v));
  }
  return {
    get setCalls() { return setCalls; },
    async get(key, opts) {
      if (!map.has(key)) return null;
      const raw = map.get(key);
      return opts && opts.type === "json" ? JSON.parse(raw) : raw;
    },
    async setJSON(key, val) {
      setCalls += 1;
      map.set(key, JSON.stringify(val));
    },
  };
}

function findeAlle(knoten, bed, out = []) {
  if (!knoten || typeof knoten !== "object") return out;
  if (Array.isArray(knoten)) {
    for (const k of knoten) findeAlle(k, bed, out);
    return out;
  }
  if (bed(knoten)) out.push(knoten);
  if (knoten.props && knoten.props.children !== undefined) findeAlle(knoten.props.children, bed, out);
  return out;
}

const renderMitState = (props) => {
  haken.aktiv = true;
  haken.stelle = 0;
  try {
    return TarifwechselKarte(props);
  } finally {
    haken.aktiv = false;
  }
};

const renderStatic = (props) => {
  haken.aktiv = false;
  return renderToStaticMarkup(h(TarifwechselKarte, props));
};

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

const urspruenglichZustimmung = process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-01-01T08:00:00.000Z"));
  delete process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG;
  haken.aktiv = false;
  haken.werte = [];
  haken.stelle = 0;
});

afterEach(() => {
  tarifRabattTaktStoppen();
  if (urspruenglichZustimmung === undefined) delete process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG;
  else process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG = urspruenglichZustimmung;
  vi.useRealTimers();
});

describe("FB2-15 Server-Takt: tarifRabattLauf", () => {
  it("führt Ablaufprüfung (idempotent) und fällige Tarifwechsel-Stichtagsprüfung mit System-Akteur aus", async () => {
    const store = memoryStore({
      [RABATTE_SCHLUESSEL]: {
        version: 1,
        konditionen: [
          {
            id: "rk_1",
            mandantId: "mA",
            mandantName: "Betrieb A",
            art: "prozentnachlass",
            status: "aktiv",
            prozent: 10,
            anwendungsbereich: "grundtarif",
            gueltigAb: "2026-12-01",
            gueltigBis: "2027-01-08",
          },
        ],
        benachrichtigungen: [],
        audit: [],
      },
      [TARIFWECHSEL_ZUSTAND_KEY]: {
        mandanten: {
          "raum-a::mA": {
            mandantId: "mA",
            bestand: "raum-a",
            tarif: "basis",
            preisversion: PREISVERSION_1219,
            vorgemerkt: {
              id: "vm_1",
              vonTarif: "basis",
              zielTarif: "pro",
              grund: "ma_grenze",
              wirksamAb: "2027-01-01",
              monatlichePreisdifferenz: 120,
              istGrosskunde: false,
              automatischWirksam: true,
              klaerungErforderlich: false,
              vorgemerktAm: "2026-12-15",
              version: PREISVERSION_1219,
              kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 },
            },
            kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 },
            rueckgangHinweis: null,
            klaerungOffen: false,
            historie: [],
          },
        },
        audit: [],
      },
    });
    const bestaende = {
      "raum-a": {
        stand: "s-1",
        bestand: {
          mandanten: [{ id: "mA", tarif: "basis", preisversion: PREISVERSION_1219, personen: [] }],
          rechnungen: [{ id: "r-dec", monat: "2026-12", netto: 79 }],
        },
      },
    };
    const auditLogs = [];
    const logger = { log: vi.fn(), error: vi.fn() };
    const optionen = {
      jetzt: new Date("2027-01-01T08:00:00.000Z"),
      auditFn: async (art, kennung, ausgang, zusatz) => { auditLogs.push({ art, kennung, ausgang, zusatz }); },
      bestandLesenFn: async (_s, name) => bestaende[name] || { bestand: null },
      bestandSchreibenFn: async (_s, name, neu, opt) => {
        expect(opt.erwarteterStand).toBe("s-1");
        bestaende[name] = { stand: "s-2", bestand: neu };
        return { ok: true, stand: "s-2" };
      },
      logger,
    };

    const lauf1 = await tarifRabattLauf(store, optionen);
    expect(lauf1.ok).toBe(true);
    expect(lauf1.rabatte.neuErzeugt).toBe(1);
    expect(lauf1.tarifwechsel.angewendet).toHaveLength(1);

    const m = bestaende["raum-a"].bestand.mandanten[0];
    expect(m.tarif).toBe("pro");
    expect(tarifImMonat(m, "2026-12")).toBe("basis");
    expect(tarifImMonat(m, "2027-01")).toBe("pro");
    expect(m.tarifVerlauf[0].von).toBe("System-Takt");
    expect(m.tarifVerlauf[0].zweiterFaktor).toBe(false);
    expect(bestaende["raum-a"].bestand.rechnungen).toEqual([{ id: "r-dec", monat: "2026-12", netto: 79 }]);
    expect(auditLogs.some((a) => a.kennung === "system:takt" && a.ausgang === "tarifwechsel-stichtag")).toBe(true);

    /* Zweiter Lauf ist vollständig idempotent (0 neue Benachrichtigungen, 0 Schreibzugriffe). */
    const schreibVorher = store.setCalls;
    const lauf2 = await tarifRabattLauf(store, optionen);
    expect(lauf2.ok).toBe(true);
    expect(lauf2.rabatte.neuErzeugt).toBe(0);
    expect(lauf2.tarifwechsel.angewendet).toEqual([]);
    expect(store.setCalls).toBe(schreibVorher);
    expect((await rabatteLesen(store)).benachrichtigungen).toHaveLength(1);
  });

  it("respektiert CENTRIC_TARIFWECHSEL_ZUSTIMMUNG=true und überspringt Stichtagsprüfung vollständig", async () => {
    process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG = "true";
    const store = memoryStore({
      [RABATTE_SCHLUESSEL]: {
        version: 1,
        konditionen: [
          {
            id: "rk_2",
            mandantId: "mA",
            art: "prozentnachlass",
            status: "aktiv",
            prozent: 10,
            anwendungsbereich: "grundtarif",
            gueltigAb: "2026-12-01",
            gueltigBis: "2027-01-02",
          },
        ],
        benachrichtigungen: [],
        audit: [],
      },
      [TARIFWECHSEL_ZUSTAND_KEY]: {
        mandanten: {
          "raum-a::mA": {
            mandantId: "mA",
            bestand: "raum-a",
            tarif: "basis",
            preisversion: PREISVERSION_1219,
            vorgemerkt: {
              id: "vm_lock",
              vonTarif: "basis",
              zielTarif: "pro",
              grund: "ma_grenze",
              wirksamAb: "2027-01-01",
              kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 },
            },
            historie: [],
          },
        },
        audit: [],
      },
    });
    const stichtagSpy = vi.fn(async () => ({ ok: true }));
    const lauf = await tarifRabattLauf(store, {
      jetzt: new Date("2027-01-01T08:00:00.000Z"),
      stichtagPruefenFn: stichtagSpy,
      logger: { log: vi.fn(), error: vi.fn() },
    });

    expect(lauf.ok).toBe(true);
    expect(lauf.rabatte.neuErzeugt).toBe(1);
    expect(lauf.tarifwechsel).toMatchObject({ uebersprungen: true, grund: "tarifwechsel_zustimmung_aktiv" });
    expect(stichtagSpy).not.toHaveBeenCalled();
    expect((await store.get(TARIFWECHSEL_ZUSTAND_KEY, { type: "json" })).mandanten["raum-a::mA"].tarif).toBe("basis");

    /* Auch direkter Aufruf von tarifwechselStichtagPruefen respektiert den Schalter. */
    const direkt = await tarifwechselStichtagPruefen(store, { stichtag: "2027-01-01", systemLauf: true });
    expect(direkt).toMatchObject({ ok: true, uebersprungen: true, grund: "tarifwechsel_zustimmung_aktiv" });
    expect((await store.get(TARIFWECHSEL_ZUSTAND_KEY, { type: "json" })).mandanten["raum-a::mA"].tarif).toBe("basis");
  });

  it("ist fail-closed bei Rabatt-Fehler und bei unlesbarem Raum (anderer Raum läuft sauber weiter)", async () => {
    const store = memoryStore({
      [TARIFWECHSEL_ZUSTAND_KEY]: {
        mandanten: {
          "raum-kaputt::mK": {
            mandantId: "mK",
            bestand: "raum-kaputt",
            tarif: "basis",
            preisversion: PREISVERSION_1219,
            vorgemerkt: {
              id: "vm_k",
              vonTarif: "basis",
              zielTarif: "pro",
              grund: "ma_grenze",
              wirksamAb: "2027-01-01",
              kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 },
            },
            historie: [],
          },
          "raum-ok::mOk": {
            mandantId: "mOk",
            bestand: "raum-ok",
            tarif: "basis",
            preisversion: PREISVERSION_1219,
            vorgemerkt: {
              id: "vm_ok",
              vonTarif: "basis",
              zielTarif: "pro",
              grund: "ma_grenze",
              wirksamAb: "2027-01-01",
              kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 },
            },
            historie: [],
          },
        },
        audit: [],
      },
    });
    const bestaende = {
      "raum-ok": {
        stand: "s-1",
        bestand: { mandanten: [{ id: "mOk", tarif: "basis", preisversion: PREISVERSION_1219, personen: [] }] },
      },
    };
    const logger = { log: vi.fn(), error: vi.fn() };
    const lauf = await tarifRabattLauf(store, {
      jetzt: new Date("2027-01-01T08:00:00.000Z"),
      ablaufPruefenFn: async () => { throw new Error("ablauf-lesefehler"); },
      bestandLesenFn: async (_s, name) => {
        if (name === "raum-kaputt") throw new Error("korrupt");
        return bestaende[name] || { bestand: null };
      },
      bestandSchreibenFn: async (_s, name, neu) => {
        bestaende[name] = { stand: "s-2", bestand: neu };
        return { ok: true, stand: "s-2" };
      },
      logger,
    });

    expect(lauf.ok).toBe(false);
    expect(lauf.rabatteFehler).toBe("ablauf-lesefehler");
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(lauf.tarifwechsel.unveraendert).toContainEqual(
      expect.objectContaining({ mandantId: "mK", grund: "bestand_unlesbar" }),
    );
    expect(lauf.tarifwechsel.angewendet).toHaveLength(1);
    expect(lauf.tarifwechsel.angewendet[0].mandantId).toBe("mOk");

    const nach = await store.get(TARIFWECHSEL_ZUSTAND_KEY, { type: "json" });
    expect(nach.mandanten["raum-kaputt::mK"].tarif).toBe("basis");
    expect(nach.mandanten["raum-kaputt::mK"].vorgemerkt).not.toBeNull();
    expect(nach.mandanten["raum-ok::mOk"].tarif).toBe("pro");
  });

  it("bricht zwischen Schritt 1 und 2 ab, wenn Shutdown-Abbruch gemeldet wird", async () => {
    let gestoppt = false;
    const ablauf = vi.fn(async () => { gestoppt = true; return { ok: true, neuErzeugt: 0, gesamt: 0 }; });
    const stichtag = vi.fn(async () => ({ ok: true }));
    const res = await tarifRabattLauf(memoryStore(), {
      abbruch: () => gestoppt,
      ablaufPruefenFn: ablauf,
      stichtagPruefenFn: stichtag,
      logger: { log: vi.fn(), error: vi.fn() },
    });
    expect(res.abgebrochen).toBe(true);
    expect(ablauf).toHaveBeenCalledTimes(1);
    expect(stichtag).not.toHaveBeenCalled();
  });
});

describe("FB2-15 Server-Takt: Scheduler-Lebenszyklus & Schutz gegen Überlappung", () => {
  it("respektiert CENTRIC_AUFRAEUMEN=aus, verhindert Doppellauf und stoppt sauber", async () => {
    expect(tarifRabattTaktStarten(memoryStore(), { env: { CENTRIC_AUFRAEUMEN: "aus" } })).toBe(false);

    let aufloesen = null;
    let aufrufe = 0;
    const ablauf = vi.fn(() => {
      aufrufe += 1;
      return new Promise((resolve) => { aufloesen = () => resolve({ ok: true, neuErzeugt: 0, gesamt: 0 }); });
    });
    const stichtag = vi.fn(async () => ({ ok: true, angewendet: [], klaerungErforderlich: [], verworfen: [], unveraendert: [] }));

    expect(tarifRabattTaktStarten(memoryStore(), {
      env: { CENTRIC_AUFRAEUMEN: "an" },
      startMs: 50,
      taktMs: 100,
      ablaufPruefenFn: ablauf,
      stichtagPruefenFn: stichtag,
      logger: { log: vi.fn(), error: vi.fn() },
    })).toBe(true);
    /* Zweiter Start während laufendem Takt wird abgewiesen. */
    expect(tarifRabattTaktStarten(memoryStore(), { env: { CENTRIC_AUFRAEUMEN: "an" } })).toBe(false);

    await vi.advanceTimersByTimeAsync(50);
    expect(aufrufe).toBe(1);
    /* Intervall feuert, während erster Lauf noch aktiv ist -> keine Überlappung! */
    await vi.advanceTimersByTimeAsync(300);
    expect(aufrufe).toBe(1);

    /* Stoppen während Lauf -> Schritt 2 wird nicht mehr gestartet, keine weiteren Ticks danach. */
    tarifRabattTaktStoppen();
    aufloesen();
    await flush();
    expect(stichtag).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(500);
    expect(aufrufe).toBe(1);
  });

  it("ist in server.mjs gestartet und in beenden() gestoppt", () => {
    const quelle = readFileSync(new URL("../server.mjs", import.meta.url), "utf8");
    expect(quelle).toContain("tarifRabattTaktStarten(");
    expect(quelle).toContain("tarifRabattTaktStoppen()");
  });

  it("HTTP-Handler bleibt mit aktivem CENTRIC_TARIFWECHSEL_ZUSTIMMUNG bei 422 EIGENER_WEG", async () => {
    process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG = "true";
    const req = new Request("https://centric.test/api/tarifwechsel/stichtag-pruefen", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ stichtag: "2027-01-01" }),
    });
    const res = await tarifwechselBehandeln(req, {
      store: memoryStore(),
      sitzungLesenFn: async () => ({ sitzung: { rolle: "betreiber", name: "B", zweifaktor: true } }),
      protokollFn: vi.fn(async () => {}),
    });
    expect(res.status).toBe(422);
    expect((await res.json()).code).toBe("TARIFWECHSEL_EIGENER_WEG");
  });
});

describe("FB2-15 UI TarifwechselKarte: /vorschau & /stichtag-pruefen", () => {
  it("zeigt Kunden (istBetreiber=false) Server-Vorschau, aber keinen Stichtag-Prüfen-Knopf", async () => {
    const html = renderStatic({
      mandant: { id: "mA", tarif: "basis", preisversion: PREISVERSION_1219 },
      kennzahlen: { aktiveMitarbeiter: 101, standorte: 1, planer: 2 },
      stichtag: "2026-12-15",
      mitServer: true,
    });
    expect(html).toContain("Server-Vorschau prüfen");
    expect(html).not.toContain("Stichtag prüfen");
    expect(html).not.toContain("Zweiter Faktor für Stichtagsprüfung");
  });

  it("ruft POST /api/tarifwechsel/vorschau auf, zeigt Ergebnis + Hinweis und blendet veraltete Vorschau nach Simulation aus", async () => {
    const fetchFn = vi.fn(async (url, init) => {
      expect(url).toBe("/api/tarifwechsel/vorschau");
      expect(init.method).toBe("POST");
      const body = JSON.parse(init.body);
      expect(body).toMatchObject({
        mandantId: "mA",
        tarif: "basis",
        preisversion: PREISVERSION_1219,
        kennzahlen: { aktiveMitarbeiter: 101, standorte: 2 },
        stichtag: "2026-12-15",
      });
      return new Response(JSON.stringify({
        ok: true,
        stichtag: "2026-12-15",
        vorschau: { wirksamAb: "2027-01-01" },
        hochstufung: {
          hochstufung: true,
          istGrosskunde: false,
          zielTarif: "pro",
          wirksamAb: "2027-01-01",
          monatlichePreisdifferenz: 120,
        },
        rueckgang: { unterGrenze: false },
        zuordnungsHinweis: "Hinweis aus Serverprüfung.",
      }), { status: 200 });
    });

    const props = {
      mandant: { id: "mA", tarif: "basis", preisversion: PREISVERSION_1219 },
      kennzahlen: { aktiveMitarbeiter: 101, standorte: 2, planer: 2 },
      stichtag: "2026-12-15",
      mitServer: true,
      fetchFn,
      authToken: "tok-test",
    };
    const knopf = (tree, label) => findeAlle(tree, (k) => k.type === Btn && k.props && k.props.children === label)[0];

    let tree = renderMitState(props);
    await knopf(tree, "Server-Vorschau prüfen").props.onClick();
    expect(fetchFn).toHaveBeenCalledTimes(1);

    tree = renderMitState(props);
    let html = renderToStaticMarkup(tree);
    expect(html).toContain("Server geprüft");
    expect(html).toContain("Business");
    expect(html).toContain("01.01.2027");
    expect(html).toContain("Hinweis aus Serverprüfung.");

    /* Nach Änderung der Simulation darf die alte Server-Vorschau nicht mehr angezeigt werden. */
    knopf(tree, "+1 MA").props.onClick();
    tree = renderMitState(props);
    html = renderToStaticMarkup(tree);
    expect(html).not.toContain("Hinweis aus Serverprüfung.");
  });

  it("Betreiber ruft POST /api/tarifwechsel/stichtag-pruefen inkl. 2FA-Code auf, leert Code danach und zeigt Fehler ehrlich an", async () => {
    const aufrufe = [];
    const fetchFn = vi.fn(async (url, init) => {
      aufrufe.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : null });
      if (url.startsWith("/api/tarifwechsel/stichtag-pruefen")) {
        if (aufrufe.filter((a) => a.url.includes("stichtag-pruefen")).length === 1) {
          return new Response(JSON.stringify({
            ok: true,
            stichtag: "2027-01-01",
            angewendet: [{ mandantId: "mA" }],
            klaerungErforderlich: [],
            verworfen: [],
            unveraendert: [{ mandantId: "mK", grund: "bestand_unlesbar" }],
          }), { status: 200 });
        }
        return new Response(JSON.stringify({ fehler: "EIGENER_WEG aktiv." }), { status: 422 });
      }
      return new Response(JSON.stringify({ ok: true, eintraege: [], geplant: [], rueckgangHinweise: [], audit: [] }), { status: 200 });
    });

    const props = {
      mandant: { id: "mA", tarif: "basis", preisversion: PREISVERSION_1219 },
      kennzahlen: { aktiveMitarbeiter: 101, standorte: 1, planer: 2 },
      stichtag: "2027-01-01",
      mitServer: true,
      istBetreiber: true,
      fetchFn,
      authToken: "tok-betr",
    };
    const knopf = (tree, label) => findeAlle(tree, (k) => k.type === Btn && k.props && k.props.children === label)[0];
    const eingabe = (tree) => findeAlle(tree, (k) => k.type === "input" && k.props && k.props["aria-label"] === "Zweiter Faktor für Stichtagsprüfung")[0];

    let tree = renderMitState(props);
    eingabe(tree).props.onChange({ target: { value: "654321" } });
    tree = renderMitState(props);
    expect(eingabe(tree).props.value).toBe("654321");

    await knopf(tree, "Stichtag prüfen").props.onClick();
    expect(aufrufe[0]).toMatchObject({
      url: "/api/tarifwechsel/stichtag-pruefen",
      method: "POST",
      body: { mandantId: "mA", stichtag: "2027-01-01", zweifaktor: "654321" },
    });
    expect(aufrufe[1].url).toBe("/api/tarifwechsel/status?mandantId=mA");

    tree = renderMitState(props);
    const html = renderToStaticMarkup(tree);
    expect(html).toContain("1 angewendet");
    expect(html).toContain("1 wegen Lesefehler/Konflikt zurückgestellt");
    expect(eingabe(tree).props.value).toBe("");

    /* Zweiter Versuch scheitert (422) -> ehrliche Fehlermeldung, Code wieder geleert. */
    eingabe(tree).props.onChange({ target: { value: "111222" } });
    tree = renderMitState(props);
    await knopf(tree, "Stichtag prüfen").props.onClick();
    tree = renderMitState(props);
    expect(renderToStaticMarkup(tree)).toContain("EIGENER_WEG aktiv.");
    expect(eingabe(tree).props.value).toBe("");
  });
});
