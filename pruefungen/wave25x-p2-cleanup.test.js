/* ==========================================================================
   WAVE-25X P1/P2 CLEANUP TESTS

   Gezielte Absicherung der neun Code-Korrekturen und der sachlichen
   Rechtstexte-Anpassungen (ohne package.json-Verdrahtung in diesem Ast).
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";

import { zustellungAufraeumen } from "../server/lib/versand.mjs";
import { tarifwechselBehandeln, tarifwechselStichtagPruefen } from "../server/funktionen/tarifwechsel.mjs";
import { PREISVERWALTUNG_VERSIONEN_KEY } from "../server/lib/preisverwaltung.mjs";
import { preisCacheInvalidieren } from "../server/lib/preise.mjs";
import { STORES, gehoertInSicherung } from "../werkzeug/ablage-sicherung.mjs";
import { wirdGesichert } from "../server/lib/schreibhalt.mjs";
import { dateiname } from "../server/lib/ablage.mjs";
import { probeLauf } from "../werkzeug/alarm-probe.mjs";
import { krankMitteilungUeberholt } from "../server/lib/krankmeldung.mjs";
import { lagerwellenLage, LAGERWELLEN_MODUL_VERTRAG } from "../server/lib/modul-lagerwellen.mjs";
import { csvText } from "../src/csvfeld.js";
import { erzeugeKiLoeschkontrolle } from "../server/lib/ki-loeschkontrolle.mjs";
import { objektberichtCsv } from "../server/lib/modul-objektbericht.mjs";
import { testrechnungPositionenNormalisieren } from "../server/lib/testrechnung-html.mjs";
import { lohnfreigabeAusGespeichert } from "../server/lib/lohnfreigabe-person.mjs";

const WURZEL = process.cwd();
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");

function speicherMock(initial = {}) {
  const map = new Map(Object.entries(initial).map(([k, v]) => [k, structuredClone(v)]));
  return {
    map,
    async get(k) {
      return map.has(k) ? structuredClone(map.get(k)) : null;
    },
    async getMetadata(k) {
      return map.has(k) ? {} : null;
    },
    async setJSON(k, v) {
      map.set(k, structuredClone(v));
    },
    async delete(k) {
      map.delete(k);
    },
    async list({ prefix = "" } = {}) {
      return {
        blobs: [...map.keys()]
          .filter((k) => k.startsWith(prefix))
          .map((key) => ({ key })),
      };
    },
  };
}

function swPruefstand(netzFn) {
  const cachesMap = new Map();
  const pfadVon = (u) => {
    const s = typeof u === "string" ? u : u.url;
    try { return new URL(s).pathname; } catch { return s; }
  };
  const caches = {
    open: async (name) => {
      if (!cachesMap.has(name)) cachesMap.set(name, new Map());
      const m = cachesMap.get(name);
      return {
        match: async (u) => m.get(pfadVon(u)) || undefined,
        put: async (u, r) => { m.set(pfadVon(u), r); },
        add: async (u) => {
          const r = await netzFn(u);
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          m.set(pfadVon(u), r);
        },
      };
    },
    keys: async () => [...cachesMap.keys()],
    delete: async (name) => cachesMap.delete(name),
  };
  const hoerer = {};
  const self = {
    addEventListener: (name, fn) => { hoerer[name] = fn; },
    location: { origin: "https://app.centric.test" },
    registration: { active: null },
    clients: { claim: async () => {} },
    skipWaiting: async () => {},
  };
  vm.runInNewContext(lies("public/sw.js").replace("__CENTRIC_BUILD__", "w25x"), {
    self, caches, fetch: netzFn, URL, Response, Headers,
    crypto: globalThis.crypto, TextEncoder, Promise, console,
  });
  const anfrage = async (pfad) => {
    let antwort = null;
    const nachlauf = [];
    hoerer.fetch({
      request: { method: "GET", url: `https://app.centric.test${pfad}`, mode: "cors", headers: new Headers() },
      respondWith: (p) => { antwort = p; },
      waitUntil: (p) => { nachlauf.push(p); },
    });
    const res = await antwort;
    await Promise.all(nachlauf);
    await new Promise((r) => setTimeout(r, 15));
    return res;
  };
  return { cachesMap, anfrage };
}

afterEach(() => {
  preisCacheInvalidieren();
});

describe("Wave-25X P1/P2 Cleanup", () => {
  it("1. versand.zustellungAufraeumen behält Einträge mit fehlender oder ungültiger zeit (fail-closed)", async () => {
    const jetzt = Date.UTC(2026, 11, 26, 12, 0, 0);
    const alt = new Date(jetzt - 45 * 86_400_000).toISOString();
    const store = speicherMock({
      "zustellung:r1:m1:h_ohne:mail": { status: "wartend" },
      "zustellung:r1:m1:h_leer:mail": { status: "wartend", zeit: "" },
      "zustellung:r1:m1:h_kaputt:mail": { status: "wartend", zeit: "kein-datum" },
      "zustellung:r1:m1:h_alt:mail": { status: "gesendet", zeit: alt },
      "zustellwarte:r1:m1:h_ohne:mail": { nid: "n1" },
      "zustellwarte:r1:m1:h_alt:mail": { nid: "n2" },
    });

    const erg = await zustellungAufraeumen(store, { jetzt, tage: 30 });
    expect(erg.protokoll).toBe(1);
    expect(store.map.has("zustellung:r1:m1:h_ohne:mail")).toBe(true);
    expect(store.map.has("zustellung:r1:m1:h_leer:mail")).toBe(true);
    expect(store.map.has("zustellung:r1:m1:h_kaputt:mail")).toBe(true);
    expect(store.map.has("zustellwarte:r1:m1:h_ohne:mail")).toBe(true);
    expect(store.map.has("zustellung:r1:m1:h_alt:mail")).toBe(false);
    expect(store.map.has("zustellwarte:r1:m1:h_alt:mail")).toBe(false);
  });

  it("2. tarifwechsel liefert 503 bei Preisverwaltung-Fehler in stichtag-pruefen und vorschau", async () => {
    const fehlerStore = speicherMock();
    const origGet = fehlerStore.get.bind(fehlerStore);
    fehlerStore.get = async (k, opts) => {
      if (k === PREISVERWALTUNG_VERSIONEN_KEY) throw new Error("store down");
      return origGet(k, opts);
    };

    const direkt = await tarifwechselStichtagPruefen(fehlerStore, {
      stichtag: "2027-01-01",
      systemLauf: true,
      auditFn: async () => {},
    });
    expect(direkt.ok).toBe(false);
    expect(direkt.status).toBe(503);
    expect(direkt.fehler).toBe("preisverwaltung_nicht_verfuegbar");

    const deps = {
      store: fehlerStore,
      sitzungLesenFn: async () => ({ sitzung: { rolle: "betreiber", name: "Ops", id: "b1", zweifaktor: true } }),
      betreiberFaktorFrischFn: async () => ({ aktiv: true }),
      bremseFn: async () => ({ frei: true }),
      protokollFn: async () => {},
    };
    const mkReq = (pfad, body) => new Request(`http://127.0.0.1:3000${pfad}`, {
      method: "POST",
      headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json" },
      body: JSON.stringify(body),
    });

    preisCacheInvalidieren();
    const rStichtag = await tarifwechselBehandeln(
      mkReq("/api/tarifwechsel/stichtag-pruefen", { stichtag: "2027-01-01", zweifaktor: "123456" }),
      deps,
    );
    expect(rStichtag.status).toBe(503);

    preisCacheInvalidieren();
    const rVorschau = await tarifwechselBehandeln(
      mkReq("/api/tarifwechsel/vorschau", {
        tarif: "basis",
        kennzahlen: { aktiveMitarbeiter: 20, standorte: 1 },
        stichtag: "2027-01-01",
      }),
      deps,
    );
    expect(rVorschau.status).toBe(503);
  });

  it("3. ablage-sicherung & schreibhalt sichern nur ki:nacht:hb:, nicht ki:nacht:erg:", () => {
    expect(STORES["centric-ki-lauf"].nur).toEqual(["ki:lk:", "ki:zaehler:", "ki:loeschung:", "ki:nacht:hb:", "ki:kosten:"]);
    const hbKey = "ki:nacht:hb:0123456789ab:n2026-12-25-F4-0123456789ab";
    const ergKey = "ki:nacht:erg:0123456789ab:n2026-12-25-F4-0123456789ab";
    expect(wirdGesichert("centric-ki-lauf", hbKey)).toBe(true);
    expect(wirdGesichert("centric-ki-lauf", ergKey)).toBe(false);
    expect(gehoertInSicherung(`centric-ki-lauf/${dateiname(hbKey)}`)).toBe(true);
    expect(gehoertInSicherung(`centric-ki-lauf/${dateiname(ergKey)}`)).toBe(false);
  });

  it("4. alarm-probe blockiert fe80::/10, IPv4-compatible IPv6 und NAT64 (64:ff9b:)", async () => {
    const geblockt = [
      "https://[fe80::1]/hook",
      "https://[fe8a::1]/hook",
      "https://[fe9f::1]/hook",
      "https://[febf::1]/hook",
      "https://[::7f00:1]/hook",
      "https://[::127.0.0.1]/hook",
      "https://[64:ff9b::127.0.0.1]/hook",
      "https://[64:ff9b:1::1]/hook",
    ];
    for (const url of geblockt) {
      const zeilen = [];
      const code = await probeLauf({
        argv: [],
        env: { CENTRIC_ALARM_WEBHOOK: url },
        ausgabe: (z) => zeilen.push(z),
      });
      expect(code, url).toBe(2);
      expect(zeilen.join("\n"), url).toContain("lokales oder privates Ziel");
    }

    const okZeilen = [];
    const okCode = await probeLauf({
      argv: [],
      env: { CENTRIC_ALARM_WEBHOOK: "https://[2606:4700:4700::1111]/hook" },
      ausgabe: (z) => okZeilen.push(z),
    });
    expect(okCode).toBe(0);
  });

  it("5. krankmeldung.krankMitteilungUeberholt akzeptiert string & finite number quelle.id, lehnt null/undefined/NaN ab", () => {
    const m = {
      krankmeldungen: [
        { id: "k-1", status: "zurueckgezogen" },
        { id: 42, status: "abgelehnt" },
        { id: 7, status: "eingegangen" },
      ],
    };
    expect(krankMitteilungUeberholt(m, { quelle: { art: "krankmeldung", id: "k-1" } })).toBe(true);
    expect(krankMitteilungUeberholt(m, { quelle: { art: "krankmeldung", id: 42 } })).toBe(true);
    expect(krankMitteilungUeberholt(m, { quelle: { art: "krankmeldung", id: "42" } })).toBe(true);
    expect(krankMitteilungUeberholt(m, { quelle: { art: "krankmeldung", id: 7 } })).toBe(false);
    expect(krankMitteilungUeberholt(m, { quelle: { art: "krankmeldung", id: null } })).toBe(false);
    expect(krankMitteilungUeberholt(m, { quelle: { art: "krankmeldung", id: undefined } })).toBe(false);
    expect(krankMitteilungUeberholt(m, { quelle: { art: "krankmeldung", id: Number.NaN } })).toBe(false);
    expect(krankMitteilungUeberholt(m, { quelle: { art: "krankmeldung", id: Number.POSITIVE_INFINITY } })).toBe(false);
    expect(krankMitteilungUeberholt(m, { quelle: { art: "krankmeldung", id: { toString: () => "k-1" } } })).toBe(false);
  });

  it("6. modul-lagerwellen prüft bei nurStatus-Nachweisen ein explizites Ablaufdatum", () => {
    const baueM = (ablauf) => ({
      pakete: ["logistik"],
      einstellungen: { branchenmodule: { lagerwellen: { an: true } } },
      qualifikationen: [{ id: "q_masern", name: "Masernschutz", nurStatus: true }],
      personen: [{
        id: "p1",
        qualifikationen: ["q_masern"],
        qualNachweise: [{ qualId: "q_masern", vorhanden: true, ...(ablauf !== undefined ? { ablauf } : {}) }],
      }],
      lagerbereiche: [{
        id: "b1",
        name: "Wareneingang",
        rampen: 1,
        nachweise: ["q_masern"],
        wellen: [{ id: "w1", name: "Früh", von: "06:00", bis: "10:00", soll: 1 }],
      }],
      wellenPlan: { "p1|2026-12-26": [{ bereich: "b1", welle: "w1" }] },
    });
    const opts = { module: [LAGERWELLEN_MODUL_VERTRAG] };

    expect(lagerwellenLage(baueM("2026-12-25"), "2026-12-26", opts).bereiche[0].wellen[0].qualFehlt).toBe(1);
    expect(lagerwellenLage(baueM("kein-datum"), "2026-12-26", opts).bereiche[0].wellen[0].qualFehlt).toBe(1);
    expect(lagerwellenLage(baueM("2026-12-26"), "2026-12-26", opts).bereiche[0].wellen[0].qualErfuellt).toBe(1);
    expect(lagerwellenLage(baueM(undefined), "2026-12-26", opts).bereiche[0].wellen[0].qualErfuellt).toBe(1);
  });

  it("7. public/sw.js blockiert application/xhtml+xml überall und nutzt MIME-Allowlist für Bauteile", async () => {
    const swXhtml = swPruefstand(async () => new Response("<html/>", {
      status: 200,
      headers: { "content-type": "application/xhtml+xml; charset=utf-8" },
    }));
    await swXhtml.anfrage("/manifest.webmanifest");
    await swXhtml.anfrage("/icon-c15-192.png");
    await swXhtml.anfrage("/assets/App-abc.js");
    expect(swXhtml.cachesMap.get("centric-schale-w25x")?.size ?? 0).toBe(0);

    const swPlain = swPruefstand(async () => new Response("nope", {
      status: 200,
      headers: { "content-type": "text/plain" },
    }));
    await swPlain.anfrage("/assets/App-plain.js");
    expect(swPlain.cachesMap.get("centric-schale-w25x")?.has("/assets/App-plain.js") ?? false).toBe(false);

    const swLeer = swPruefstand(async () => new Response("nope", { status: 200 }));
    await swLeer.anfrage("/assets/App-leer.js");
    expect(swLeer.cachesMap.get("centric-schale-w25x")?.has("/assets/App-leer.js") ?? false).toBe(false);

    const swJs = swPruefstand(async () => new Response("export default 1;", {
      status: 200,
      headers: { "content-type": "text/javascript; charset=utf-8" },
    }));
    await swJs.anfrage("/assets/App-ok.js");
    expect(swJs.cachesMap.get("centric-schale-w25x")?.has("/assets/App-ok.js") ?? false).toBe(true);
  });

  it("8. CSV-Export schützt '\"\\t=1+1' und '\"\\r=1+1' in csvText, objektberichtCsv und ki-loeschkontrolle", async () => {
    for (const payload of ['"\t=1+1', '"\r=1+1']) {
      expect(csvText(payload).startsWith(`"'""`)).toBe(true);
      const obCsv = objektberichtCsv({
        objekt: payload,
        von: "2026-12-01",
        bis: "2026-12-01",
        tage: [],
        ereignisse: [],
      });
      expect(obCsv.startsWith(`Objekt;"'""`)).toBe(true);
    }

    const lkStore = speicherMock({
      "ki:lk:log:000000000001": {
        version: 1,
        id: "000000000001",
        zeit: "2026-12-26T10:00:00.000Z",
        ereignis: "uebermittlung",
        anbieter: '"\t=1+1',
        modell: '"\r=1+1',
      },
    });
    const lk = erzeugeKiLoeschkontrolle({
      store: lkStore,
      unterSperre: (_r, fn) => fn(),
      jetzt: () => Date.UTC(2026, 11, 26, 10, 0, 0),
      hashKette: false,
    });
    const exp = await lk.exportiereProtokoll({ format: "csv" });
    expect(exp.daten).toContain(`"'""\t=1+1"`);
    expect(exp.daten).toContain(`"'""\r=1+1"`);
  });

  it("9. testrechnungPositionenNormalisieren trimmt paketId für Alias-Deduplizierung und Klinik/Pflege", () => {
    const pos = testrechnungPositionenNormalisieren([
      { text: "Klinik", art: "paket", paketId: " klinik ", betragEuro: 149 },
      { text: "Krankenhaus", art: "paket", paketId: " krankenhaus ", betragEuro: 149 },
      { text: "Pflege", art: "paket", paketId: " pflegeeinrichtungen ", betragEuro: 99 },
    ]);
    expect(pos.map((p) => p.betragEuro)).toEqual([149, 0, 0]);
    expect(pos[1].inklusiv).toBe(true);
    expect(pos[2].inklusiv).toBe(true);
  });

  it("10. rechtliches/ gleicht BE-02 (2026-12-24) und Enterprise/Corporate sachlich an (Status ENTWURF bleibt)", () => {
    const readme = lies("rechtliches/README.md");
    const einzel = lies("rechtliches/einzelvertrag.md");
    expect(readme).toContain("Status: ENTWURF");
    expect(readme).toContain("[ZU_KLAEREN");
    expect(readme.split("\n")[2]).toContain("`2026-12-24`");
    expect(readme.split("\n")[2]).toContain("`2026-12-21`");
    expect(readme).toContain("Inklusivplatzes (Enterprise/Corporate)");
    expect(einzel).toContain("Status: ENTWURF");
    expect(einzel).toContain("keine Rechts- oder Produktivfreigabe");
    expect(einzel).toContain("Enterprise-/Corporate-Inklusivplatz");
  });

  it("11. lohnfreigabeAusGespeichert wahrt identische Schlüsselreihenfolge bei bestehender lohnfreigabe und angelegtAm (N14-Regression)", () => {
    const m = {
      personen: [
        {
          id: "p1",
          rolle: "planer",
          status: "aktiv",
          angelegtAm: "2020-01-01T00:00:00.000Z",
          qualifikationen: [],
          zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
          lohnfreigabe: { am: "2026-11-05T09:00:31.000Z", von: "l1", rolle: "planer", kennung: "lf-1", buch: "g-1" },
        },
      ],
    };
    const aus = lohnfreigabeAusGespeichert(m, m, { altStempeln: true, am: "2026-11-05T09:01:00.000Z" });
    expect(JSON.stringify(aus.personen)).toBe(JSON.stringify(m.personen));
    const gefaelscht = { personen: [{ ...m.personen[0], lohnfreigabe: { ...m.personen[0].lohnfreigabe, kennung: "lf-gefaelscht" } }] };
    const bereinigt = lohnfreigabeAusGespeichert(m, gefaelscht, { altStempeln: true, am: "2026-11-05T09:01:00.000Z" });
    expect(bereinigt.personen[0].lohnfreigabe).toEqual(m.personen[0].lohnfreigabe);
  });
});
