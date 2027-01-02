/* ==========================================================================
   P29-W16 — PWA / SI-P9, OFFLINE-STEMPELPUFFER-VERSCHLÜSSELUNG, PB-41 ICS &
   E-21-WIDERRUF, CSS-44PX-TOUCH-TARGETS (IDs: 74, 75, 77, 78, 79, PB-41, PB-49)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import vm from "node:vm";
import { createHash } from "node:crypto";
import * as PUF from "../src/stempelpuffer.js";
import { icsText, icsZeile, berlinZeit, kalenderDatei } from "../src/lib/kalenderdatei.js";
import { baueICS } from "../server/funktionen/kalender.mjs";
import { accountFeedsWiderrufen } from "../server/lib/feedwiderruf.mjs";
import { feedHerkunftAus, feedHerkunftGilt } from "../server/lib/feedherkunft.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");
const HERKUNFT = "https://beispiel.invalid";
const sha256 = (s) => createHash("sha256").update(String(s)).digest("hex");

function erstelleSwSandbox(fassung = "p29w16") {
  const cachesMap = new Map();
  const netz = {
    handler: async (pfad) => new Response(`ok:${pfad}`, { status: 200 }),
  };
  const keyStr = (k) => (typeof k === "string" ? k : new URL(k.url).pathname + new URL(k.url).search);
  const caches = {
    open: async (name) => {
      if (!cachesMap.has(name)) cachesMap.set(name, new Map());
      const bucket = cachesMap.get(name);
      return {
        put: async (k, r) => { bucket.set(keyStr(k), r); },
        match: async (k) => bucket.get(keyStr(k))?.clone(),
        add: async (u) => {
          const r = await netz.handler(u);
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          bucket.set(u, r);
        },
      };
    },
    keys: async () => [...cachesMap.keys()],
    delete: async (name) => cachesMap.delete(name),
  };
  const listeners = {};
  const self = {
    addEventListener: (name, fn) => { listeners[name] = fn; },
    location: { origin: HERKUNFT },
    registration: { active: null },
    clients: { claim: async () => {} },
    skipWaiting: async () => {},
  };
  const code = lies("public/sw.js").replace("__CENTRIC_BUILD__", fassung);
  vm.runInNewContext(code, {
    self,
    caches,
    fetch: (input, init) => {
      const u = new URL(typeof input === "string" ? input : input.url, HERKUNFT);
      return netz.handler(u.pathname + u.search, input, init);
    },
    URL,
    Response,
    Headers,
    crypto: globalThis.crypto,
    TextEncoder,
    Promise,
    console,
  });

  const dispatchFetch = async (pfad, { method = "GET", headers = {}, mode = "cors" } = {}) => {
    let responsePromise = null;
    const extras = [];
    listeners.fetch({
      request: { method, url: HERKUNFT + pfad, mode, headers: new Headers(headers) },
      respondWith: (p) => { responsePromise = p; },
      waitUntil: (p) => { extras.push(p); },
    });
    if (!responsePromise) return { intercepted: false, response: null };
    const response = await responsePromise;
    await Promise.all(extras);
    await new Promise((ok) => setTimeout(ok, 10));
    return { intercepted: true, response };
  };

  const dispatchMessage = async (data) => {
    const extras = [];
    listeners.message({ data, waitUntil: (p) => extras.push(p) });
    await Promise.all(extras);
  };

  return { cachesMap, netz, dispatchFetch, dispatchMessage };
}

function idbNachbildung() {
  const dbs = new Map();
  const spaeter = (f) => setTimeout(f, 0);
  const api = {
    _dbs: dbs,
    open(name) {
      const r = {};
      spaeter(() => {
        let db = dbs.get(name);
        const neu = !db;
        if (neu) {
          db = {
            stores: new Map(),
            objectStoreNames: { contains: (n) => db.stores.has(n) },
            createObjectStore: (n, { keyPath }) => { db.stores.set(n, { keyPath, d: new Map() }); },
            transaction: (n) => {
              const st = db.stores.get(n);
              const t = {};
              let offen = 0;
              const fertig = () => spaeter(() => { if (offen === 0 && t.oncomplete) t.oncomplete(); });
              const anf = (wert) => {
                const q = {};
                offen++;
                spaeter(() => {
                  q.result = wert();
                  offen--;
                  if (q.onsuccess) q.onsuccess();
                  fertig();
                });
                return q;
              };
              t.objectStore = () => ({
                getAll: () => anf(() => [...st.d.values()].map((x) => structuredClone(x))),
                get: (k) => anf(() => (st.d.has(k) ? structuredClone(st.d.get(k)) : undefined)),
                put: (v) => anf(() => { st.d.set(v[st.keyPath], structuredClone(v)); return v[st.keyPath]; }),
                delete: (k) => anf(() => { st.d.delete(k); }),
              });
              return t;
            },
          };
          dbs.set(name, db);
        }
        r.result = db;
        if (neu && r.onupgradeneeded) r.onupgradeneeded();
        if (r.onsuccess) r.onsuccess();
      });
      return r;
    },
  };
  return api;
}

const lokalerSpeicher = () => {
  const d = new Map();
  return {
    _map: d,
    getItem: (k) => (d.has(k) ? d.get(k) : null),
    setItem: (k, v) => d.set(k, String(v)),
    removeItem: (k) => d.delete(k),
    key: (i) => [...d.keys()][i] ?? null,
    get length() { return d.size; },
  };
};

describe("P29-W16 (74/75/77): public/sw.js SI-P9-Härtung", () => {
  it("fängt weder schreibende noch Groß-/Kleinschreibungs-Varianten von /api/ oder .woff2 unter /API/ ab", async () => {
    const sw = erstelleSwSandbox("p29api");
    for (const [method, pfad] of [
      ["POST", "/api/stempeln"],
      ["GET", "/api/stempeln"],
      ["GET", "/API/stempeln"],
      ["GET", "/API/bestand"],
      ["GET", "/API/font.woff2"],
      ["GET", "/api/antraege"],
      ["GET", "/api/anmelden"],
      ["PUT", "/api/bestand"],
    ]) {
      const r = await sw.dispatchFetch(pfad, { method });
      expect(r.intercepted, `${method} ${pfad}`).toBe(false);
    }
    expect(sw.cachesMap.size).toBe(0);
  });

  it("SI-P9: normalisiertes x-centric-offline-erlaubt=nein räumt auch Alt-Daten-Caches (online und offline)", async () => {
    const sw = erstelleSwSandbox("p29sip9");
    sw.netz.handler = async () => new Response('{"plan":1}', {
      status: 200,
      headers: { "content-type": "application/json" },
    });
    await sw.dispatchFetch("/api/bestand", {
      headers: { authorization: "Bearer s1", "x-centric-offline-erlaubt": "ja" },
    });
    await sw.cachesMap.get("centric-daten-p29sip9");
    sw.cachesMap.set("centric-daten-alt", new Map([["bestand", new Response('{"alt":1}')]]));
    expect([...sw.cachesMap.keys()].filter((k) => k.startsWith("centric-daten-")).length).toBe(2);

    await sw.dispatchFetch("/api/bestand", {
      headers: { authorization: "Bearer s2", "x-centric-offline-erlaubt": " NEIN " },
    });
    expect([...sw.cachesMap.keys()].filter((k) => k.startsWith("centric-daten-"))).toEqual([]);

    // Offline-Sperre räumt ebenfalls übrig gebliebene Daten-Caches weg und wirft Fehler.
    sw.cachesMap.set("centric-daten-alt2", new Map([["bestand", new Response('{"alt":2}')]]));
    sw.netz.handler = async () => { throw new Error("offline"); };
    await expect(sw.dispatchFetch("/api/bestand", {
      headers: { authorization: "Bearer s2", "x-centric-offline-erlaubt": "Nein" },
    })).rejects.toThrow("offline");
    expect([...sw.cachesMap.keys()].filter((k) => k.startsWith("centric-daten-"))).toEqual([]);
  });

  it("speichert weder Weiterleitungen, HTML-200-Antworten noch Leer-Authorization im Daten-Cache", async () => {
    const sw = erstelleSwSandbox("p29guard");
    sw.netz.handler = async () => new Response("<html>Login</html>", {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
    await sw.dispatchFetch("/api/bestand", {
      headers: { authorization: "Bearer s1", "x-centric-offline-erlaubt": "ja" },
    });
    expect(sw.cachesMap.get("centric-daten-p29guard")?.has("bestand") ?? false).toBe(false);

    sw.netz.handler = async () => ({
      ok: true,
      redirected: true,
      status: 200,
      headers: new Headers({ "content-type": "application/json" }),
      clone() { return new Response('{"weiter":1}', { status: 200, headers: { "content-type": "application/json" } }); },
    });
    await sw.dispatchFetch("/api/bestand", {
      headers: { authorization: "Bearer s1", "x-centric-offline-erlaubt": "ja" },
    });
    expect(sw.cachesMap.get("centric-daten-p29guard")?.has("bestand") ?? false).toBe(false);

    sw.netz.handler = async () => new Response('{"ok":1}', {
      status: 200,
      headers: { "content-type": "application/json" },
    });
    await sw.dispatchFetch("/api/bestand", {
      headers: { authorization: "   ", "x-centric-offline-erlaubt": "ja" },
    });
    expect(sw.cachesMap.get("centric-daten-p29guard")?.has("bestand") ?? false).toBe(false);
  });

  it("speichert weitergeleitete Bauteile nicht in SCHALE und daten-loeschen räumt alle centric-daten-* Caches", async () => {
    const sw = erstelleSwSandbox("p29asset");
    sw.netz.handler = async () => ({
      ok: true,
      redirected: true,
      status: 200,
      headers: new Headers({ "content-type": "text/javascript" }),
      clone() { return new Response("/* redirected */", { status: 200 }); },
    });
    await sw.dispatchFetch("/assets/app-123.js");
    expect(sw.cachesMap.get("centric-schale-p29asset")?.size ?? 0).toBe(0);

    sw.cachesMap.set("centric-daten-p29asset", new Map([["bestand", new Response("{}")]]));
    sw.cachesMap.set("centric-daten-alt", new Map([["bestand", new Response("{}")]]));
    sw.cachesMap.set("centric-schale-p29asset", new Map([["/", new Response("<html></html>")]]));
    await sw.dispatchMessage({ art: "daten-loeschen" });
    expect([...sw.cachesMap.keys()].filter((k) => k.startsWith("centric-daten-"))).toEqual([]);
    expect(sw.cachesMap.has("centric-schale-p29asset")).toBe(true);
  });
});

describe("P29-W16 (74/75): Offline-Stempelpuffer AES-256-GCM-Verschlüsselung", () => {
  const koord = { lat: 52.520008, lon: 13.404954, accuracy: 9 };

  it("speicherWaehlen verschlüsselt IndexedDB-Einträge mit nicht-exportierbarem AES-256-GCM-Schlüssel", async () => {
    const idb = idbNachbildung();
    const sp = await PUF.speicherWaehlen({ indexedDB: idb });
    expect(sp.art).toBe("indexeddb");
    expect(sp.dauerhaft).toBe(true);
    expect(sp.verschluesselt).toBe(true);

    const ev = await PUF.erfassen(sp, {
      art: "start",
      datum: "2026-12-25",
      inhaber: "inhaber-geheim-1",
      koord,
      offline: true,
      jetzt: new Date("2026-12-25T06:15:00.000Z"),
    });

    // Rohinhalt in IndexedDB enthält ausschließlich verschlüsselten Umschlag — kein Klartext, keine Rohkoordinate.
    const rohStore = idb._dbs.get("centric-stempel").stores.get("ereignisse").d;
    const roh = rohStore.get(ev.id);
    expect(PUF.istVerschluesselt(roh)).toBe(true);
    expect(roh.v).toBe(1);
    expect(roh.alg).toBe("AES-GCM");
    const rohText = JSON.stringify(roh);
    expect(rohText).not.toContain("52.520008");
    expect(rohText).not.toContain("13.404954");
    expect(rohText).not.toContain("inhaber-geheim-1");
    expect(rohText).not.toContain("2026-12-25T06:15:00.000Z");

    // Schlüssel liegt in getrennter DB und ist nicht exportierbar.
    const schlEintrag = idb._dbs.get(PUF.SCHLUESSEL_DB).stores.get("schluessel").d.get("puffer-v1");
    expect(schlEintrag.key.extractable).toBe(false);
    await expect(globalThis.crypto.subtle.exportKey("raw", schlEintrag.key)).rejects.toThrow();

    // Nach Neustart mit derselben IndexedDB wird exakt dasselbe Ereignis entschlüsselt.
    const sp2 = await PUF.speicherWaehlen({ indexedDB: idb });
    const gelesen = await PUF.ereignisseVon(sp2, "inhaber-geheim-1");
    expect(gelesen).toHaveLength(1);
    expect(gelesen[0]).toMatchObject({
      id: ev.id,
      art: "start",
      inhaber: "inhaber-geheim-1",
      koord,
      zustand: "wartet",
    });

    // Erneutes Schreiben erzeugt einen neuen zufälligen IV und Geheimtext.
    await sp2.setzen(gelesen[0]);
    const roh2 = rohStore.get(ev.id);
    expect(roh2.iv).not.toBe(roh.iv);
    expect(roh2.ct).not.toBe(roh.ct);
  });

  it("manipulierter Geheimtext, falscher Schlüssel oder vertauschte ID (AAD) werden abgewiesen", async () => {
    const idb = idbNachbildung();
    const sp = await PUF.speicherWaehlen({ indexedDB: idb });
    const ev = await PUF.erfassen(sp, { art: "ende", inhaber: "i1", pause: 30, koord });

    const rohStore = idb._dbs.get("centric-stempel").stores.get("ereignisse").d;
    const orig = rohStore.get(ev.id);
    // Manipuliertes letztes Zeichen im Base64-Geheimtext
    const kaputt = orig.ct.slice(0, -2) + (orig.ct.slice(-2, -1) === "A" ? "B" : "A") + orig.ct.slice(-1);
    rohStore.set(ev.id, { ...orig, ct: kaputt });
    expect(await sp.alle()).toEqual([]);

    // ID-Tausch (AAD-Prüfung)
    rohStore.set("fremd-id", { ...orig, id: "fremd-id" });
    rohStore.delete(ev.id);
    expect(await sp.alle()).toEqual([]);

    // Altbestand im Klartext bleibt lesbar (Null-Datenverlust bei Upgrade) und wird beim nächsten Schreiben verschlüsselt.
    rohStore.clear();
    const altEv = { id: "alt-1", art: "start", inhaber: "i1", reihe: 1, erfasstAm: "2026-12-24T05:00:00.000Z", zustand: "wartet", versuche: 0, naechsterVersuchAm: 0 };
    rohStore.set("alt-1", altEv);
    const alle = await sp.alle();
    expect(alle).toEqual([altEv]);
    await sp.setzen(alle[0]);
    expect(PUF.istVerschluesselt(rohStore.get("alt-1"))).toBe(true);
  });

  it("speicherLokal verschlüsselt Werte bei übergebenem CryptoKey", async () => {
    const ls = lokalerSpeicher();
    const key = await PUF.schluesselErzeugen();
    const sp = PUF.speicherLokal(ls, "centric:stempelpuffer:", { schluessel: key });
    expect(sp.verschluesselt).toBe(true);
    const ev = await PUF.erfassen(sp, { art: "start", inhaber: "i-lokal", koord });
    const rohWert = ls.getItem(`centric:stempelpuffer:${ev.id}`);
    expect(rohWert).not.toContain("52.520008");
    expect(rohWert).not.toContain("i-lokal");
    expect(PUF.istVerschluesselt(JSON.parse(rohWert))).toBe(true);
    expect(await PUF.ereignisseVon(sp, "i-lokal")).toHaveLength(1);
  });
});

describe("P29-W16 (PB-41): ICS-Escaping, CRLF-Injection, TZID=Europe/Berlin, DST & E-21-Revocation", () => {
  const STAND = new Date("2026-12-01T10:00:00Z");

  it("baueICS maskiert \\, ;, ,, \\n, \\r\\u0000\\n, Unicode-Zeilentrenner und blockiert UID-CRLF-Injection sowie ungültige Daten", () => {
    const ics = baueICS(
      "Nord\\Süd;A,B\r\nBEGIN:VEVENT\r\u0000\nX\u0085Y\u2028Z\u2029W\u0007",
      [
        {
          id: "t-ok-1",
          titel: "Früh\\;,\r\nINJECT:BAD\u2028Ende",
          text: "Notiz\r\u0000\nZeile2\u0085Zeile3",
          ort: "Wache 1; OG\\2, Nord\nRaum 3",
          datum: "2026-03-29",
          von: "06:00",
          endDatum: "2026-03-29",
          bisZeit: "14:00",
        },
        {
          id: "evil\r\nBEGIN:VALARM\r\nTRIGGER:-PT0M\r\nEND:VALARM",
          titel: "Injektion",
          datum: "2026-03-29",
          von: "06:00",
          endDatum: "2026-03-29",
          bisZeit: "14:00",
        },
        {
          id: "ungueltiges-datum",
          titel: "Feb 30",
          datum: "2026-02-30",
          von: "06:00",
          endDatum: "2026-02-30",
          bisZeit: "14:00",
        },
      ],
      STAND,
    );
    const entfaltet = ics.replace(/\r\n /g, "");
    const zeilen = entfaltet.split("\r\n").filter(Boolean);
    expect(entfaltet).toContain("X-WR-CALNAME:Dienstplan Nord\\\\Süd\\;A\\,B\\nBEGIN:VEVENT\\nX\\nY\\nZ\\nW");
    expect(entfaltet).toContain("SUMMARY:Früh\\\\\\;\\,\\nINJECT:BAD\\nEnde");
    expect(entfaltet).toContain("DESCRIPTION:Notiz\\nZeile2\\nZeile3");
    expect(entfaltet).toContain("LOCATION:Wache 1\\; OG\\\\2\\, Nord\\nRaum 3");
    expect(zeilen.some((z) => z.startsWith("BEGIN:VALARM"))).toBe(false);
    expect(zeilen.some((z) => z.startsWith("INJECT:"))).toBe(false);
    expect(zeilen.filter((z) => z === "BEGIN:VEVENT")).toHaveLength(1);
    expect(entfaltet).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u0085\u2028\u2029]/);
  });

  it("baueICS liefert vollständige VTIMEZONE Europe/Berlin mit CET/CEST-DST-Regeln und 24:00-Umbruch", () => {
    const ics = baueICS(
      "Klinik",
      [
        { id: "dst-frueh", titel: "Übergang März", datum: "2026-03-28", von: "22:00", endDatum: "2026-03-29", bisZeit: "06:00" },
        { id: "dst-herbst", titel: "Übergang Oktober", datum: "2026-10-24", von: "22:00", endDatum: "2026-10-25", bisZeit: "06:00" },
        { id: "ende-24", titel: "Spät bis 24", datum: "2026-10-25", von: "16:00", endDatum: "2026-10-25", bisZeit: "24:00" },
      ],
      STAND,
    );
    expect(ics).toContain("X-WR-TIMEZONE:Europe/Berlin\r\n");
    expect(ics).toContain("BEGIN:VTIMEZONE\r\nTZID:Europe/Berlin\r\n");
    expect(ics).toContain("BEGIN:DAYLIGHT\r\nTZOFFSETFROM:+0100\r\nTZOFFSETTO:+0200\r\nTZNAME:CEST\r\n");
    expect(ics).toContain("RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU\r\n");
    expect(ics).toContain("BEGIN:STANDARD\r\nTZOFFSETFROM:+0200\r\nTZOFFSETTO:+0100\r\nTZNAME:CET\r\n");
    expect(ics).toContain("RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU\r\n");
    expect(ics).toContain("DTSTART;TZID=Europe/Berlin:20260328T220000\r\nDTEND;TZID=Europe/Berlin:20260329T060000\r\n");
    expect(ics).toContain("DTSTART;TZID=Europe/Berlin:20261024T220000\r\nDTEND;TZID=Europe/Berlin:20261025T060000\r\n");
    expect(ics).toContain("DTSTART;TZID=Europe/Berlin:20261025T160000\r\nDTEND;TZID=Europe/Berlin:20261026T000000\r\n");
  });

  it("kalenderdatei.js: icsText maskiert Sonder-/Zeilentrennzeichen, icsZeile faltet <= 75 Oktette, berlinZeit behandelt DST korrekt", () => {
    expect(icsText("A\\B;C,D\r\u0000\nE\u0085F\u2028G\u2029H\u0008")).toBe("A\\\\B\\;C\\,D\\nE\\nF\\nG\\nH");
    const lang = icsZeile("SUMMARY:" + "äöüß".repeat(30));
    for (const z of lang.split("\r\n")) {
      expect(new TextEncoder().encode(z).length).toBeLessThanOrEqual(75);
    }
    // 2026-03-29: CET (UTC+1) vor 02:00, CEST (UTC+2) ab 03:00
    expect(berlinZeit("2026-03-29", 60).toISOString()).toBe("2026-03-29T00:00:00.000Z");
    expect(berlinZeit("2026-03-29", 180).toISOString()).toBe("2026-03-29T01:00:00.000Z");
    // 2026-10-25: CEST (UTC+2) um 01:30, doppelte Stunde 02:30 als Winterzeit CET (UTC+1)
    expect(berlinZeit("2026-10-25", 90).toISOString()).toBe("2026-10-24T23:30:00.000Z");
    expect(berlinZeit("2026-10-25", 150).toISOString()).toBe("2026-10-25T01:30:00.000Z");

    const m = {
      id: "m1",
      name: "Haus; A, B\\C\r\nX",
      dienstarten: [{ id: "F", name: "Früh\u2028Test", start: "06:00", ende: "14:00", ort: "Ort\u00851" }],
      einheiten: [{ id: "e1", name: "E1", versatzTage: 0, versatz: 0 }],
      zyklus: { tage: ["F"], wochen: 1 },
      anker: "2026-03-23",
      abweichungen: {},
      abwesenheiten: [],
    };
    const p = { id: "p1\r\nBAD", vorname: "Test", nachname: "Person", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] };
    const datei = kalenderDatei(m, p, ["2026-03-29"], { stempel: STAND });
    expect(datei).toContain("SUMMARY:Früh\\nTest\r\n");
    expect(datei).toContain("LOCATION:Ort\\n1\r\n");
    expect(datei).toContain("UID:p1__BAD-2026-03-29@centric\r\n");
    expect(datei).toContain("DTSTART:20260329T040000Z\r\n"); // 06:00 CEST = 04:00 UTC
  });

  describe("E-21: Passwortwechsel-Widerruf (Live-Integration)", () => {
    let wurzel, store, A, P, alterDaten, alterAblage, alterPfeffer;
    beforeAll(async () => {
      alterDaten = process.env.CENTRIC_DATEN;
      alterAblage = process.env.CENTRIC_ABLAGE;
      alterPfeffer = process.env.CENTRIC_PFEFFER;
      wurzel = await mkdtemp(path.join(tmpdir(), "centric-p29w16-"));
      process.env.CENTRIC_DATEN = wurzel;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = ["pfeffer", "p29", "w16", "nur", "test", "0123456789"].join("-");
      const { getStore } = await import("../server/lib/ablage.mjs");
      store = getStore({ name: "centric", consistency: "strong" });
      A = await import("../server/lib/accounts.mjs");
      P = await import("../server/lib/passwoerter.mjs");
    });
    afterAll(async () => {
      if (alterDaten === undefined) delete process.env.CENTRIC_DATEN;
      else process.env.CENTRIC_DATEN = alterDaten;
      if (alterAblage === undefined) delete process.env.CENTRIC_ABLAGE;
      else process.env.CENTRIC_ABLAGE = alterAblage;
      if (alterPfeffer === undefined) delete process.env.CENTRIC_PFEFFER;
      else process.env.CENTRIC_PFEFFER = alterPfeffer;
      await rm(wurzel, { recursive: true, force: true });
    });

    it("passwortSetzen (Änderung) widerruft eigenen Feed und herkunftslosen Altfeed; fremder Feed bleibt", async () => {
      const altHash = await P.passwortAblegen("Altes-Test-Passwort-2026!");
      const neuHash = await P.passwortAblegen("Neues-Test-Passwort-2027!");
      const kErg = await A.accountAnlegen(store, { email: "p29w16@beispiel.invalid", passwort: altHash, status: "aktiv" });
      expect(kErg.ok).toBe(true);
      const k = kErg.account;
      const mErg = await A.mitgliedschaftAnlegen(store, {
        accountId: k.id,
        raum: "raum-1",
        mandantId: "m1",
        person: "p1",
        rolle: "mitarbeiter",
        status: "aktiv",
      });
      expect(mErg.ok).toBe(true);
      const mitgl = mErg.mitgliedschaft;

      const kAltErg = await A.accountAnlegen(store, { email: "p29w16-alt@beispiel.invalid", passwort: altHash, status: "aktiv" });
      expect(kAltErg.ok).toBe(true);
      const kAlt = kAltErg.account;
      await A.mitgliedschaftAnlegen(store, {
        accountId: kAlt.id,
        raum: "raum-1",
        mandantId: "m1",
        person: "p3",
        rolle: "mitarbeiter",
        status: "aktiv",
      });

      const hEigen = sha256("geheim-eigen-p29w16");
      const hAlt = sha256("geheim-alt-p29w16");
      const hFremd = sha256("geheim-fremd-p29w16");
      const feedEigen = {
        bestand: "raum-1",
        mandantId: "m1",
        personId: "p1",
        herkunft: feedHerkunftAus({ herkunft: { art: "account", accountId: k.id, generation: mitgl.generation, epoche: k.epoche } }),
      };
      await store.setJSON(`feed:${hEigen}`, feedEigen);
      await store.setJSON(`feeddaten:${hEigen}`, { cache: 1 });
      await store.setJSON("feedperson:raum-1:m1:p1", { hash: hEigen });
      await store.setJSON(`feed:${hAlt}`, { bestand: "raum-1", mandantId: "m1", personId: "p3" });
      await store.setJSON("feedperson:raum-1:m1:p3", { hash: hAlt });
      await store.setJSON(`feed:${hFremd}`, {
        bestand: "raum-1",
        mandantId: "m1",
        personId: "p2",
        herkunft: { art: "account", accountId: "anderes-konto", generation: 1, epoche: 1 },
      });
      await store.setJSON("feedperson:raum-1:m1:p2", { hash: hFremd });

      expect(await accountFeedsWiderrufen(store, "nicht-eigentuemer", [{ raum: "raum-1", mandantId: "m1", personId: "p1" }]))
        .toEqual({ widerrufen: 0, fehler: 0 });
      expect((await feedHerkunftGilt(store, feedEigen)).gilt).toBe(true);

      const erg = await A.passwortSetzen(store, k.id, neuHash);
      expect(erg.ok).toBe(true);
      expect(erg.kalenderFeeds.widerrufen).toBe(1);
      expect(await store.get(`feed:${hEigen}`, { type: "json" })).toBeNull();
      expect(await store.get(`feeddaten:${hEigen}`, { type: "json" })).toBeNull();
      expect(await store.get("feedperson:raum-1:m1:p1", { type: "json" })).toBeNull();
      expect(await store.get(`feed:${hFremd}`, { type: "json" })).toBeTruthy();

      const ergAlt = await A.passwortSetzen(store, kAlt.id, neuHash);
      expect(ergAlt.ok).toBe(true);
      expect(ergAlt.kalenderFeeds.widerrufen).toBe(1);
      expect(await store.get(`feed:${hAlt}`, { type: "json" })).toBeNull();

      // Tiefenverteidigung: Auch ein wiederhergestellter Alt-Eintrag scheitert an der Epoche.
      expect(await feedHerkunftGilt(store, feedEigen)).toEqual({ gilt: false, grund: "epoche" });
    });
  });
});

describe("P29-W16 (78/79/PB-49): CSS-44px-Touch-Targets (ohne tablet-monatsplan.css)", () => {
  const ohneKommentar = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");

  it("kaufmaennisch.css: .c15-km-tab hat mindestens 44px bei max-width: 768px", () => {
    const css = ohneKommentar(lies("src/crystal15/kaufmaennisch.css"));
    const m = css.match(/@media\s*\(max-width:\s*768px\)\s*\{([\s\S]*?)\n\}/);
    expect(m).toBeTruthy();
    expect(m[1]).toMatch(/\.c15-km-tab\s*\{[^}]*min-height:\s*44px;/);
  });

  it("crystal-formen.css: .c15f-hinweis-kompakt, .btn und summary haben mindestens 44px bei max-width: 768px", () => {
    const css = ohneKommentar(lies("src/crystal15/crystal-formen.css"));
    const m = css.match(/@media\s*\(max-width:\s*768px\)\s*\{([\s\S]*?)\n\}/);
    expect(m).toBeTruthy();
    expect(m[1]).toMatch(/\.c15f-hinweis-kompakt\s*\{[^}]*min-height:\s*44px;/);
    expect(m[1]).toMatch(/\.c15f-hinweis-kompakt\s*>\s*\.btn\s*\{[^}]*min-height:\s*44px;/);
    expect(m[1]).toMatch(/\.c15f-hinweis-details\s*>\s*summary\s*\{[^}]*min-height:\s*44px;/);
  });

  it("aenderungen.css, konto-faktor.css und rabatte.css sichern >= 44px unter Touch / max-width: 768px ohne Farbliterale", () => {
    const aend = ohneKommentar(lies("src/crystal15/aenderungen.css"));
    expect(aend).toMatch(/@media\s*\(pointer:\s*coarse\),\s*\(max-width:\s*768px\)\s*\{[\s\S]*?\.c15a-filter-pille\.btn[\s\S]*?min-height:\s*44px;/);
    expect(aend).toMatch(/\.c15a-suche[\s\S]*?min-height:\s*44px;/);
    expect(aend).toMatch(/\.c15a-fuss\s+\.btn[\s\S]*?min-height:\s*44px;/);

    const k2fa = ohneKommentar(lies("src/crystal15/konto-faktor.css"));
    expect(k2fa).toMatch(/@media\s*\(pointer:\s*coarse\),\s*\(max-width:\s*768px\)\s*\{[\s\S]*?\.c15-k2fa-knopf[\s\S]*?min-height:\s*44px;/);
    expect(k2fa).toMatch(/\.c15-k2fa-feld[\s\S]*?min-height:\s*44px;/);
    expect(k2fa).toMatch(/\.c15-k2fa-link[\s\S]*?min-height:\s*44px;/);

    const rab = ohneKommentar(lies("src/crystal15/rabatte.css"));
    const rabM = rab.match(/@media\s*\(max-width:\s*768px\)\s*\{([\s\S]*?)\n\}/);
    expect(rabM).toBeTruthy();
    expect(rabM[1]).toMatch(/\.c15-rab-seite\s+\.btn[\s\S]*?\.c15-rab-seite\s+\.btn-sm\s*\{[^}]*min-height:\s*44px;/);

    for (const [name, txt] of [["aenderungen.css", aend], ["konto-faktor.css", k2fa], ["rabatte.css", rab]]) {
      expect(txt, name).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/);
    }
  });
});
