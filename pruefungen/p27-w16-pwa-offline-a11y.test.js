/* ==========================================================================
   P27-W16 — ID 74/75/77/81: Offline-IDB-Warteschlange, SW SI-P9, Barrierefreiheit
   & Crystal button.on WCAG-AA-Kontrast

   1. Offline-IDB-Warteschlange (src/stempelpuffer.js, gemockte IndexedDB/fetch):
      Einreihen, Deduplizierung/Idempotenz über UUID v4 + clientEventId,
      chronologisches Nachsenden bei Wiederverbindung, Backoff bei Netzausfall /
      429 / 409 STEMPEL_KONFLIKT sowie sauberes Aufräumen nach Quittung (keine
      zurückbleibenden Standort- oder Zeit-Hinweise).
   2. Service Worker (public/sw.js, SI-P9):
      Schreibzugriffe (POST/PUT/PATCH/DELETE), fremde /api/*-Pfade und
      authentifizierte /api/bestand-Antworten mit x-centric-offline-erlaubt=nein
      landen NIE im CacheStorage; statisches Gerüst ist versionsgebunden.
   3. website/build.py -> barrierefreiheit.html:
      lang="de", Sprungmarke auf #inhalt, Landmarken, lückenlose
      Überschriftenhierarchie, Kontaktverweis und .skip-CSS-Fokusregel.
   4. Tastatur-/Fokusfalle (src/ui/dialogfokus.js) & WCAG 2.2 AA (>= 4,5:1)
      Kontrastberechnung (relative sRGB-Luminanz) für sämtliche Crystal-/V4-/
      Rahmen-button.on-Tokenpaare (hell & dunkel, inkl. Verlauf & Kontrastmodus).

   Rein lokal, deterministisch, ohne Netzaufrufe und ohne Personendaten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import vm from "node:vm";
import * as PUF from "../src/stempelpuffer.js";
import { V4_FARBEN, V4_CRYSTAL, V4_MODI } from "../src/v4/tokens.js";
import { RAHMEN_PLATZHALTER } from "../src/app/rahmen-stil.js";
import { swStempeln } from "../werkzeug/sw-fassung.mjs";
import { pythonFinden, bauModus, PYTHON_FEHLT_TEXT, websiteBauen } from "../e2e/website.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");
const HERKUNFT = "https://beispiel.invalid";
const UUID4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/* -------------------- 1. Offline-IDB-Warteschlange -------------------- */
function erstelleIdbMock() {
  const dbs = new Map();
  const spaeter = (fn) => queueMicrotask(fn);
  const stats = { put: 0, getAll: 0, delete: 0, open: 0 };

  const dumpStore = (name = "centric-stempel", storeName = "ereignisse") => {
    const db = dbs.get(name);
    if (!db) return [];
    const st = db.stores.get(storeName);
    return st ? [...st.daten.values()].map((e) => structuredClone(e)) : [];
  };

  const idb = {
    open(name) {
      stats.open += 1;
      const req = {};
      spaeter(() => {
        let db = dbs.get(name);
        const neu = !db;
        if (neu) {
          db = {
            stores: new Map(),
            objectStoreNames: { contains: (n) => db.stores.has(n) },
            createObjectStore: (n, { keyPath }) => {
              db.stores.set(n, { keyPath, daten: new Map() });
            },
            transaction(storeName) {
              const st = db.stores.get(storeName);
              const tx = {};
              let offen = 0;
              const abschliessen = () => {
                spaeter(() => { if (offen === 0 && tx.oncomplete) tx.oncomplete(); });
              };
              const auftrag = (fn) => {
                const q = {};
                offen += 1;
                spaeter(() => {
                  q.result = fn();
                  offen -= 1;
                  if (q.onsuccess) q.onsuccess();
                  abschliessen();
                });
                return q;
              };
              tx.objectStore = () => ({
                getAll: () => auftrag(() => {
                  stats.getAll += 1;
                  return [...st.daten.values()].map((v) => structuredClone(v));
                }),
                put: (v) => auftrag(() => {
                  stats.put += 1;
                  st.daten.set(v[st.keyPath], structuredClone(v));
                  return v[st.keyPath];
                }),
                delete: (k) => auftrag(() => {
                  stats.delete += 1;
                  st.daten.delete(k);
                }),
              });
              return tx;
            },
          };
          dbs.set(name, db);
        }
        req.result = db;
        if (neu && req.onupgradeneeded) req.onupgradeneeded();
        if (req.onsuccess) req.onsuccess();
      });
      return req;
    },
  };

  return { idb, stats, dumpStore };
}

function erstelleSwUmgebung(fassung = "p27w16hash01") {
  const cachesMap = new Map();
  const keyStr = (k) => (typeof k === "string" ? k : k.url);
  const netz = {
    handler: async () => new Response('{"ok":true}', { status: 200 }),
  };
  const netzLog = [];
  const fetchStub = (input, init) => {
    const u = new URL(typeof input === "string" ? input : input.url, HERKUNFT);
    netzLog.push({ pfad: u.pathname + u.search, method: input?.method || init?.method || "GET", opt: init || null });
    return netz.handler(u.pathname + u.search, input, init);
  };
  const caches = {
    open: async (name) => {
      if (!cachesMap.has(name)) cachesMap.set(name, new Map());
      const bucket = cachesMap.get(name);
      return {
        put: async (k, r) => { bucket.set(keyStr(k), r); },
        match: async (k) => bucket.get(keyStr(k))?.clone(),
        add: async (u) => {
          const r = await fetchStub(u);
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
    fetch: fetchStub,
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
    await new Promise((r) => setTimeout(r, 15));
    return { intercepted: true, response };
  };

  const dispatchEvent = async (name, payload = {}) => {
    const extras = [];
    listeners[name]({ ...payload, waitUntil: (p) => extras.push(p) });
    await Promise.all(extras);
  };

  const alleCacheEintraege = async () => {
    const aus = [];
    for (const [bucket, map] of cachesMap.entries()) {
      for (const [key, res] of map.entries()) {
        aus.push({ bucket, key, headers: [...res.headers.entries()], text: await res.clone().text() });
      }
    }
    return aus;
  };

  return { cachesMap, netz, netzLog, caches, dispatchFetch, dispatchEvent, alleCacheEintraege };
}

/* -------------------- Kontrastberechnung (WCAG 2.2) -------------------- */
function parseHex(hex) {
  const s = hex.trim().replace(/^#/, "");
  if (s.length === 6) {
    return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16), 1];
  }
  if (s.length === 8) {
    return [
      parseInt(s.slice(0, 2), 16),
      parseInt(s.slice(2, 4), 16),
      parseInt(s.slice(4, 6), 16),
      parseInt(s.slice(6, 8), 16) / 255,
    ];
  }
  throw new Error(`Unerwartetes Hex-Format: ${hex}`);
}

function mischeRgbaUeberRgb(oben, unten) {
  const a = oben[3];
  return [
    oben[0] * a + unten[0] * (1 - a),
    oben[1] * a + unten[1] * (1 - a),
    oben[2] * a + unten[2] * (1 - a),
    1,
  ];
}

function srgbLinear(c) {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function relativLuminanz(rgb) {
  return 0.2126 * srgbLinear(rgb[0]) + 0.7152 * srgbLinear(rgb[1]) + 0.0722 * srgbLinear(rgb[2]);
}

function kontrastVerhaeltnis(a, b) {
  const ra = Array.isArray(a) ? a : parseHex(a);
  const rb = Array.isArray(b) ? b : parseHex(b);
  const la = relativLuminanz(ra);
  const lb = relativLuminanz(rb);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

describe("P27-W16 (1): Offline-IDB-Warteschlange — Replay, Idempotenz, Backoff & Purge", () => {
  const koordProbe = { lat: 51.0, lon: 7.0, accuracy: 8 };
  const kontaktProbe = { letzterKontaktAm: "2026-12-20T05:55:00.000Z", monotonMs: 42000 };

  it("reiht Ereignisse in IndexedDB ein, dedupliziert per keyPath=id und bewahrt clientEventId über Wiederholungen", async () => {
    const { idb, dumpStore } = erstelleIdbMock();
    const sp = await PUF.speicherIndexedDB(idb);
    expect(sp.art).toBe("indexeddb");
    expect(sp.dauerhaft).toBe(true);

    const e1 = await PUF.erfassen(sp, {
      art: "start",
      inhaber: "ih-probe-1",
      jetzt: new Date("2026-12-20T06:00:00.000Z"),
      offline: true,
      koord: koordProbe,
      kontakt: kontaktProbe,
    });
    expect(e1.id).toMatch(UUID4_RE);
    expect(e1.reihe).toBe(1);

    // Idempotentes put mit identischer id erzeugt keinen Zweiteintrag in IDB
    await sp.setzen({ ...e1, versuche: 0 });
    expect(dumpStore()).toHaveLength(1);

    // Mocked fetch prüft Deduplizierung über clientEventId beim mehrfachen Versand
    const gesehen = new Set();
    const mockFetch = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      const wiederholt = gesehen.has(body.clientEventId);
      gesehen.add(body.clientEventId);
      return {
        status: 200,
        json: async () => ({ ok: true, art: body.art, datum: "2026-12-20", zeit: "06:00", wiederholt, markierungen: [] }),
      };
    });
    const senden = async (ev) => {
      const r = await mockFetch("/api/stempeln", { method: "POST", body: JSON.stringify(PUF.rumpfFuer(ev)) });
      return { status: r.status, daten: await r.json() };
    };

    const erst = await senden(e1);
    expect(erst.daten.wiederholt).toBe(false);
    const rep = await PUF.abarbeiten(sp, "ih-probe-1", senden, { jetzt: () => Date.parse("2026-12-20T06:05:00Z") });
    expect(rep.ergebnisse[e1.id].art).toBe("ok");
    expect(rep.ergebnisse[e1.id].daten.wiederholt).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(mockFetch.mock.calls[0][1].body).clientEventId).toBe(e1.id);
    expect(JSON.parse(mockFetch.mock.calls[1][1].body).clientEventId).toBe(e1.id);
  });

  it("spielt Ereignisse bei Wiederverbindung streng chronologisch ab, auch bei unsortiertem IDB-getAll()", async () => {
    const { idb } = erstelleIdbMock();
    const sp = await PUF.speicherIndexedDB(idb);
    const a = await PUF.erfassen(sp, { art: "start", inhaber: "ih-seq", jetzt: new Date("2026-12-20T06:00:00Z"), offline: true });
    const b = await PUF.erfassen(sp, { art: "ende", inhaber: "ih-seq", jetzt: new Date("2026-12-20T14:00:00Z"), pause: 30, offline: true });
    const c = await PUF.erfassen(sp, { art: "start", inhaber: "ih-seq", jetzt: new Date("2026-12-21T06:00:00Z"), offline: true });
    await PUF.erfassen(sp, { art: "start", inhaber: "ih-fremd", jetzt: new Date("2026-12-20T05:00:00Z"), offline: true });

    const gemischt = { ...sp, alle: async () => (await sp.alle()).reverse() };
    const reihe = [];
    const res = await PUF.abarbeiten(gemischt, "ih-seq", async (ev) => {
      const rumpf = PUF.rumpfFuer(ev);
      reihe.push({ id: rumpf.clientEventId, art: rumpf.art, erfasstAm: rumpf.erfasstAm, pause: rumpf.pause ?? null });
      return { status: 200, daten: { ok: true, datum: rumpf.erfasstAm.slice(0, 10), zeit: "06:00", markierungen: [] } };
    }, { jetzt: () => Date.parse("2026-12-21T06:10:00Z") });

    expect(reihe.map((x) => x.id)).toEqual([a.id, b.id, c.id]);
    expect(reihe.map((x) => x.pause)).toEqual([null, 30, null]);
    expect(res.angehalten).toBeNull();
    // Fremder Inhaber bleibt vollständig unberührt
    expect((await PUF.ereignisseVon(sp, "ih-fremd")).map((x) => x.zustand)).toEqual(["wartet"]);
  });

  it("steuert Backoff bei Netzausfall, 409 STEMPEL_KONFLIKT, 429 und endgültigem 409 korrekt", async () => {
    const { idb, dumpStore } = erstelleIdbMock();
    const sp = await PUF.speicherIndexedDB(idb);
    const s = await PUF.erfassen(sp, { art: "start", inhaber: "ih-bo", koord: koordProbe });
    const e = await PUF.erfassen(sp, { art: "ende", inhaber: "ih-bo" });

    let t = 1_000_000;
    const aufrufe = [];
    // 1. Netzausfall -> offline=true, exponentieller Backoff 2 s, Reihe stoppt
    const rNet = await PUF.abarbeiten(sp, "ih-bo", async (ev) => {
      aufrufe.push(ev.art);
      throw new TypeError("Failed to fetch");
    }, { jetzt: () => t });
    expect(rNet.angehalten).toBe("voruebergehend");
    expect(aufrufe).toEqual(["start"]);
    let nach = dumpStore().find((x) => x.id === s.id);
    expect(nach).toMatchObject({ zustand: "wartet", versuche: 1, offline: true, naechsterVersuchAm: t + 2000 });

    // Vor Ablauf der Sperrfrist erfolgt kein erneuter Versand
    await PUF.abarbeiten(sp, "ih-bo", async () => { aufrufe.push("zu-frueh"); return { status: 200, daten: { ok: true } }; }, { jetzt: () => t + 1999 });
    expect(aufrufe).toEqual(["start"]);

    // 2. 409 STEMPEL_KONFLIKT -> vorübergehend, Backoff 4 s (Versuch 2), Reihe stoppt weiter
    t += 2000;
    const rKonflikt = await PUF.abarbeiten(sp, "ih-bo", async () => ({
      status: 409,
      daten: { code: "STEMPEL_KONFLIKT", fehler: "Konflikt" },
    }), { jetzt: () => t });
    expect(rKonflikt.angehalten).toBe("voruebergehend");
    nach = dumpStore().find((x) => x.id === s.id);
    expect(nach).toMatchObject({ zustand: "wartet", versuche: 2, naechsterVersuchAm: t + 4000 });

    // 3. 429 mit Retry-After: nutzt max(Retry-After, gedrosseltes Backoff) + Streuung
    t += 4000;
    await PUF.abarbeiten(sp, "ih-bo", async () => ({
      status: 429,
      daten: { code: "ZU_VIELE_ANFRAGEN" },
      warteMs: PUF.retryAfterMs("12"),
    }), { jetzt: () => t, zufall: () => 0 });
    nach = dumpStore().find((x) => x.id === s.id);
    expect(nach).toMatchObject({ zustand: "wartet", versuche: 3, naechsterVersuchAm: t + 12000 });
    expect(PUF.wartezeit(20)).toBe(PUF.WARTEN_MAX_MS);

    // 4. Endgültiges 409 (bereits eingestempelt): lehnt Start ab, bereinigt Standort, lässt Ende durch
    t += 12000;
    const rEnd = await PUF.abarbeiten(sp, "ih-bo", async (ev) => (ev.id === s.id
      ? { status: 409, daten: { code: "STEMPEL_SCHON_EINGESTEMPELT", fehler: "Schon vorhanden" } }
      : { status: 200, daten: { ok: true, datum: "2026-12-20", zeit: "14:00", markierungen: [] } }), { jetzt: () => t });
    expect(rEnd.ergebnisse[s.id].art).toBe("abgelehnt");
    expect(rEnd.ergebnisse[e.id].art).toBe("ok");
    const abgelehnt = dumpStore().find((x) => x.id === s.id);
    expect(abgelehnt.koord).toBeNull();
    expect(abgelehnt.positionGrund).toBeNull();
  });

  it("räumt nach ACK sofort Standort-/Zeithinweise und nach 24 h bzw. Abmelden den Eintrag vollständig aus IDB", async () => {
    const { idb, dumpStore } = erstelleIdbMock();
    const sp = await PUF.speicherIndexedDB(idb);
    const t0 = Date.parse("2026-12-20T06:00:00.000Z");

    const evAck = await PUF.erfassen(sp, {
      art: "start",
      inhaber: "ih-clean",
      jetzt: new Date(t0),
      koord: koordProbe,
      kontakt: kontaktProbe,
    });
    const evAltWart = await PUF.erfassen(sp, {
      art: "ende",
      inhaber: "ih-clean",
      jetzt: new Date(t0),
      koord: koordProbe,
      kontakt: kontaktProbe,
    });
    expect(dumpStore()).toHaveLength(2);

    // Nur erstes Ereignis wird quittiert, zweites scheitert vorübergehend
    await PUF.abarbeiten(sp, "ih-clean", async (ev) => (ev.id === evAck.id
      ? { status: 200, daten: { ok: true, datum: "2026-12-20", zeit: "06:00", markierungen: [] } }
      : { status: 0, daten: null }), { jetzt: () => t0 });

    const nachAck = dumpStore().find((x) => x.id === evAck.id);
    expect(nachAck.zustand).toBe("bestaetigt");
    expect(nachAck.koord).toBeNull();
    expect(nachAck.positionGrund).toBeNull();
    expect("letzterKontaktAm" in nachAck).toBe(false);
    expect("monotonMs" in nachAck).toBe(false);

    // Nach > 24 h wird das bestätigte Ereignis beim nächsten Lauf physisch gelöscht
    await PUF.abarbeiten(sp, "ih-clean", async () => ({ status: 0, daten: null }), {
      jetzt: () => t0 + PUF.BESTAETIGT_HALTEN_MS + 1000,
    });
    expect(dumpStore().map((x) => x.id)).toEqual([evAltWart.id]);

    // Sofort-Purge beim Abmelden: entfernt bestätigte sofort und leert Koordinaten wartender Einträge (koordEntfernen=true)
    const evNeu = await PUF.erfassen(sp, { art: "start", inhaber: "ih-clean", jetzt: new Date(t0 + 5000), koord: koordProbe });
    await sp.setzen({ ...evNeu, zustand: "bestaetigt", bestaetigtAm: new Date(t0 + 5000).toISOString() });
    const restWartend = await PUF.abmeldenAufraeumen(sp, "ih-clean", {
      jetzt: () => t0 + 10_000,
      koordEntfernen: true,
    });
    expect(restWartend).toBe(1);
    expect(dumpStore()).toHaveLength(1);
    expect(dumpStore()[0]).toMatchObject({ id: evAltWart.id, zustand: "wartet", koord: null, positionGrund: null });
  });
});

/* -------------------- 2. Service Worker SI-P9 -------------------- */
describe("P27-W16 (2): sw.js SI-P9 — Zero-Data-Cache & versionierte Schale", () => {
  it("fängt authentifizierte POST/PUT/PATCH/DELETE und sonstige /api/* GET-Anfragen NIE ab und schreibt sie NIE in CacheStorage", async () => {
    const sw = erstelleSwUmgebung("p27w16sw0001");
    sw.netz.handler = async () => new Response('{"muster":"geheim-wert"}', { status: 200 });
    const auth = { authorization: "Bearer geheimer-sitzungswert-xyz" };

    const nieAbfangen = [
      ["POST", "/api/bestand"],
      ["PUT", "/api/bestand"],
      ["PATCH", "/api/bestand"],
      ["DELETE", "/api/bestand"],
      ["POST", "/api/stempeln"],
      ["GET", "/api/stempeln"],
      ["POST", "/api/anmelden"],
      ["GET", "/api/anmelden"],
      ["GET", "/api/antraege"],
      ["GET", "/api/personal"],
      ["GET", "/api/schichtplan"],
      ["GET", "/api/export"],
      ["GET", "/api/ki/vorschlag"],
    ];

    for (const [method, pfad] of nieAbfangen) {
      const r = await sw.dispatchFetch(pfad, { method, headers: auth });
      expect(r.intercepted, `${method} ${pfad}`).toBe(false);
    }
    expect(await sw.alleCacheEintraege()).toEqual([]);
  });

  it("SI-P9: authentifizierte GET /api/bestand mit x-centric-offline-erlaubt=nein, Lesefenster oder Fehler werden NIE gecacht und Altbestand wird geräumt", async () => {
    const sw = erstelleSwUmgebung("p27w16sip901");
    sw.netz.handler = async () => new Response('{"daten":"sitzung-a"}', { status: 200 });
    const token = "sitzung-klartext-nie-im-cache-99";

    // Mit Erlaubnis wird /api/bestand ausschließlich mit SHA-256-Hash statt Klartext abgelegt
    await sw.dispatchFetch("/api/bestand", {
      headers: { authorization: `Bearer ${token}`, "x-centric-offline-erlaubt": "ja" },
    });
    const eintraege = await sw.alleCacheEintraege();
    expect(eintraege).toHaveLength(1);
    expect(eintraege[0].bucket).toBe("centric-daten-p27w16sip901");
    expect(JSON.stringify(eintraege)).not.toContain(token);
    expect(eintraege[0].headers.find(([k]) => k === "x-centric-sitzung")?.[1]).toMatch(/^[0-9a-f]{64}$/);

    // SI-P9: x-centric-offline-erlaubt=nein löscht bestehenden Daten-Cache und schreibt nichts zurück
    await sw.dispatchFetch("/api/bestand", {
      headers: { authorization: `Bearer ${token}`, "x-centric-offline-erlaubt": "nein" },
    });
    expect(sw.cachesMap.has("centric-daten-p27w16sip901")).toBe(false);
    expect(await sw.alleCacheEintraege()).toEqual([]);

    // Offline darf bei gesperrtem Offline-Modus kein Rückfall erfolgen
    sw.netz.handler = async () => { throw new Error("offline"); };
    await expect(sw.dispatchFetch("/api/bestand", {
      headers: { authorization: `Bearer ${token}`, "x-centric-offline-erlaubt": "nein" },
    })).rejects.toThrow("offline");

    // Lesefenster (von/bis), ohne Authorization und Fehlerantworten werden nie abgelegt
    sw.netz.handler = async () => new Response('{"ausschnitt":true}', { status: 200 });
    await sw.dispatchFetch("/api/bestand?von=2026-11&bis=2026-12", { headers: { authorization: `Bearer ${token}` } });
    await sw.dispatchFetch("/api/bestand");
    sw.netz.handler = async () => new Response('{"fehler":true}', { status: 403 });
    await sw.dispatchFetch("/api/bestand", { headers: { authorization: `Bearer ${token}` } });
    expect(await sw.alleCacheEintraege()).toEqual([]);
  });

  it("versioniert statische Schalen-Assets in centric-schale-${FASSUNG}, räumt Alt-Fassungen auf und nutzt keinen IDB-/Sync-Speicher", async () => {
    const quelle = lies("public/sw.js");
    expect(quelle).toMatch(/const FASSUNG = "__CENTRIC_BUILD__";/);
    expect(quelle).toContain("const SCHALE = `centric-schale-${FASSUNG}`;");
    expect(quelle).toContain("const DATEN = `centric-daten-${FASSUNG}`;");
    expect(quelle).not.toMatch(/indexedDB|localStorage|sessionStorage|centric-stempel/);
    expect(quelle).not.toMatch(/addEventListener\(\s*["']sync["']/);

    // Hash aus werkzeug/sw-fassung.mjs ändert sich bei Inhaltsänderung
    const bau = async (inhalt) => {
      const dir = mkdtempSync(path.join(tmpdir(), "centric-p27w16-sw-"));
      try {
        mkdirSync(path.join(dir, "assets"));
        writeFileSync(path.join(dir, "sw.js"), quelle);
        writeFileSync(path.join(dir, "index.html"), '<script src="/assets/app-1.js"></script>');
        writeFileSync(path.join(dir, "assets", "app-1.js"), inhalt);
        return await swStempeln(dir);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };
    const [h1, h2] = await Promise.all([bau("export const v=1;"), bau("export const v=2;")]);
    expect(h1).toMatch(/^[0-9a-f]{12}$/);
    expect(h2).toMatch(/^[0-9a-f]{12}$/);
    expect(h1).not.toBe(h2);

    const sw = erstelleSwUmgebung(h1);
    sw.netz.handler = async (pfad) => (pfad === "/"
      ? new Response('<!doctype html><script src="/assets/app-1.js"></script>', { status: 200, headers: { "content-type": "text/html" } })
      : new Response(`asset:${pfad}`, { status: 200, headers: { "content-type": pfad.endsWith(".js") ? "application/javascript" : "application/octet-stream" } }));
    await sw.caches.open("centric-schale-alt000000000");
    await sw.caches.open("centric-daten-alt000000000");
    await sw.dispatchEvent("install");
    await sw.dispatchEvent("activate");

    expect(sw.cachesMap.has(`centric-schale-${h1}`)).toBe(true);
    expect(sw.cachesMap.has("centric-schale-alt000000000")).toBe(false);
    expect(sw.cachesMap.has("centric-daten-alt000000000")).toBe(false);
    const schaleKeys = [...sw.cachesMap.get(`centric-schale-${h1}`).keys()];
    expect(schaleKeys).toContain("/");
    expect(schaleKeys).toContain("/assets/app-1.js");
    expect(schaleKeys).toContain("/icon-c15-192.png");
    expect(schaleKeys).toContain("/manifest.webmanifest");
  });
});

/* -------------------- 3. barrierefreiheit.html -------------------- */
const PYTHON = pythonFinden();
const BAU_MODUS = bauModus(PYTHON);
const webProbe = BAU_MODUS === "lauf" ? it
  : BAU_MODUS === "fehler" ? (name) => it(name, () => { throw new Error(PYTHON_FEHLT_TEXT); })
    : it.skip;

describe("P27-W16 (3): barrierefreiheit.html — Quell- & Template-Invarianten", () => {
  let outDir = null;
  let html = "";

  beforeAll(() => {
    if (BAU_MODUS === "lauf") {
      outDir = websiteBauen(PYTHON);
      html = readFileSync(path.join(outDir, "barrierefreiheit.html"), "utf8");
    }
  });
  afterAll(() => {
    if (outDir) rmSync(outDir, { recursive: true, force: true });
  });

  it("Quellvorlage in website/build.py definiert barrierefreiheit.html, lang=de, Skip-Link und .skip:focus-Regel", () => {
    const src = lies("website/build.py");
    expect(src).toContain('seiten["barrierefreiheit.html"]');
    expect(src).toContain('<html lang="de">');
    expect(src).toContain('<a class="skip" href="#inhalt">Zum Inhalt springen</a>');
    expect(src).toContain('<main id="inhalt" tabindex="-1">');
    expect(src).toMatch(/\.skip\{[^}]*top:-200px/);
    expect(src).toMatch(/\.skip:focus\{top:8px\}/);
    expect(src).toContain('("barrierefreiheit.html", "Barrierefreiheit")');
  });

  webProbe("gebaute barrierefreiheit.html erfüllt lang, Skip-Link, Landmarken, Überschriftenhierarchie und Kontaktverweis", () => {
    expect(html).toContain('<html lang="de">');
    expect(html).toMatch(/<a\s+class="skip"\s+href="#inhalt">Zum Inhalt springen<\/a>/);
    expect(html).toContain('<header class="kopf">');
    expect(html).toContain('<nav class="nav" id="nav" aria-label="Hauptnavigation">');
    expect(html).toContain('<aside class="hinweis-band" aria-label="Hinweis zur Vorabfassung">');
    expect(html).toContain('<main id="inhalt" tabindex="-1">');
    expect(html).toContain('<footer class="fuss">');

    // Überschriftenhierarchie: genau ein h1, kein Sprung (z. B. h1 -> h3)
    const ueberschriften = [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/g)]
      .map((m) => ({ stufe: Number(m[1]), text: m[2].replace(/<[^>]+>/g, "").trim() }));
    expect(ueberschriften.filter((u) => u.stufe === 1)).toHaveLength(1);
    expect(ueberschriften[0]).toEqual({ stufe: 1, text: "Erklärung zur Barrierefreiheit" });
    for (let i = 1; i < ueberschriften.length; i += 1) {
      expect(ueberschriften[i].stufe).toBeLessThanOrEqual(ueberschriften[i - 1].stufe + 1);
    }
    const mainHtml = html.match(/<main id="inhalt"[^>]*>([\s\S]*?)<\/main>/)?.[1] || "";
    const mainH2Texte = [...mainHtml.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/g)]
      .map((m) => m[1].replace(/<[^>]+>/g, "").trim());
    expect(mainH2Texte).toEqual([
      "Geltungsbereich",
      "Anspruch",
      "Was auf dieser Website umgesetzt ist",
      "Bekannte Einschränkungen",
      "Rückmeldung",
    ]);

    // Kontaktverweis im Rückmeldungsbereich und im Footer
    const mailtoTreffer = html.match(/href="mailto:info@centric-dienstplanung\.de"/g) || [];
    expect(mailtoTreffer.length).toBeGreaterThanOrEqual(2);
    expect(html).toContain("Web Content Accessibility Guidelines");
    expect(html).toContain("2.2");
    expect(html).toContain("Crystal 1.5");
    expect(html).not.toMatch(/lorem ipsum|\bTODO\b/i);
  });
});

/* -------------------- 4. Fokusfalle & WCAG-AA-Kontrast -------------------- */
function erstelleDomStub() {
  const doc = {
    body: { tagName: "BODY", children: [], parentElement: null, isConnected: true },
    activeElement: null,
    _listeners: new Map(),
    addEventListener(typ, fn) {
      if (!this._listeners.has(typ)) this._listeners.set(typ, []);
      this._listeners.get(typ).push(fn);
    },
    removeEventListener(typ, fn) {
      this._listeners.set(typ, (this._listeners.get(typ) || []).filter((f) => f !== fn));
    },
    dispatchKey(key, shiftKey = false) {
      let prevented = false;
      let stopped = false;
      const ev = {
        key,
        shiftKey,
        preventDefault: () => { prevented = true; },
        stopPropagation: () => { stopped = true; },
      };
      for (const fn of [...(this._listeners.get("keydown") || [])]) fn(ev);
      return { prevented, stopped };
    },
    contains(el) {
      let cur = el;
      while (cur) {
        if (cur === doc.body) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    querySelectorAll() {
      return [];
    },
  };

  const mkEl = (tagName, { fokusierbar = [], attrs = {} } = {}) => {
    const attrMap = new Map(Object.entries(attrs));
    const el = {
      tagName,
      children: [],
      parentElement: null,
      isConnected: true,
      inert: false,
      _fokusierbar: fokusierbar,
      hasAttribute: (k) => attrMap.has(k),
      setAttribute: (k, v) => attrMap.set(k, v),
      removeAttribute: (k) => attrMap.delete(k),
      focus() { doc.activeElement = el; },
      contains(target) {
        if (target === el) return true;
        if (el._fokusierbar.includes(target)) return true;
        return el.children.some((k) => k.contains?.(target));
      },
      querySelectorAll() { return el._fokusierbar; },
    };
    return el;
  };

  const anhaengen = (eltern, kind) => {
    kind.parentElement = eltern;
    eltern.children.push(kind);
    return kind;
  };

  return { doc, mkEl, anhaengen };
}

describe("P27-W16 (4): Tastatur-/Fokusfalle (useDialogFokus) & button.on WCAG AA (>= 4,5:1)", () => {
  it("useDialogFokus fängt Tab/Shift+Tab ein, schließt per Escape, setzt Hintergrund inert und gibt Fokus zurück", async () => {
    const { doc, mkEl, anhaengen } = erstelleDomStub();
    const vorherDoc = globalThis.document;
    globalThis.document = doc;

    let cleanups = [];
    vi.resetModules();
    vi.doMock("react", () => ({
      useRef: (init) => ({ current: init }),
      useState: (init) => [init, () => {}],
      useEffect: (fn) => {
        const c = fn();
        if (typeof c === "function") cleanups.push(c);
      },
    }));

    try {
      const { useDialogFokus, hintergrundInertSetzen } = await import("../src/ui/dialogfokus.js");
      const main = anhaengen(doc.body, mkEl("MAIN"));
      const bereitsInert = anhaengen(doc.body, mkEl("ASIDE", { attrs: { inert: "" } }));
      bereitsInert.inert = true;
      const ausloeser = anhaengen(main, mkEl("BUTTON"));
      const b1 = mkEl("BUTTON");
      const b2 = mkEl("BUTTON");
      const dialog = anhaengen(doc.body, mkEl("DIV", { fokusierbar: [b1, b2] }));
      b1.parentElement = dialog;
      b2.parentElement = dialog;
      doc.activeElement = ausloeser;

      const onClose = vi.fn();
      useDialogFokus({ current: dialog }, true, onClose, false);

      // Fokus wandert in den Dialog; Geschwister sind inert
      expect(doc.activeElement).toBe(dialog);
      expect(main.inert).toBe(true);
      expect(main.hasAttribute("inert")).toBe(true);

      // Verschachtelter Dialog: Inneres Aufräumen lässt main inert, bis äußerer schließt
      const nestedDialog = anhaengen(doc.body, mkEl("DIV"));
      const nestedClean = hintergrundInertSetzen(nestedDialog);
      expect(main.inert).toBe(true);
      nestedClean();
      expect(main.inert).toBe(true);
      expect(dialog.inert).toBe(false);

      // Shift+Tab vom Dialog-Container springt ans letzte Feld
      const st0 = doc.dispatchKey("Tab", true);
      expect(st0.prevented).toBe(true);
      expect(doc.activeElement).toBe(b2);

      // Tab vom letzten Feld springt zurück ans erste Feld
      const t1 = doc.dispatchKey("Tab", false);
      expect(t1.prevented).toBe(true);
      expect(doc.activeElement).toBe(b1);

      // Shift+Tab vom ersten Feld springt zurück ans letzte Feld
      const st1 = doc.dispatchKey("Tab", true);
      expect(st1.prevented).toBe(true);
      expect(doc.activeElement).toBe(b2);

      // Fokus außerhalb wird beim Tab wieder eingefangen
      doc.activeElement = ausloeser;
      const tOut = doc.dispatchKey("Tab", false);
      expect(tOut.prevented).toBe(true);
      expect(doc.activeElement).toBe(b1);

      // Escape ruft onClose und stoppt Propagation
      const esc = doc.dispatchKey("Escape", false);
      expect(esc.stopped).toBe(true);
      expect(onClose).toHaveBeenCalledTimes(1);

      // Cleanup stellt inert exakt wieder her (bereitsInert bleibt inert) und gibt Fokus zurück
      for (const c of cleanups) c();
      cleanups = [];
      expect(main.inert).toBe(false);
      expect(main.hasAttribute("inert")).toBe(false);
      expect(bereitsInert.inert).toBe(true);
      expect(doc.activeElement).toBe(ausloeser);

      // Leerer Dialog (0 fokusierbare Felder) behält Fokus auf sich selbst
      const leerDialog = anhaengen(doc.body, mkEl("DIV", { fokusierbar: [] }));
      useDialogFokus({ current: leerDialog }, true, () => {}, false);
      const tLeer = doc.dispatchKey("Tab", false);
      expect(tLeer.prevented).toBe(true);
      expect(doc.activeElement).toBe(leerDialog);
      for (const c of cleanups) c();
    } finally {
      vi.doUnmock("react");
      vi.resetModules();
      if (vorherDoc === undefined) delete globalThis.document;
      else globalThis.document = vorherDoc;
    }
  });

  it("rechnet WCAG-AA-Kontrast (>= 4,5:1 Text, >= 3:1 Bedienrand) für alle button.on-Tokenpaare nach", () => {
    const crystalCss = lies("src/crystal15/crystal.css");
    const appStil = lies("src/v4/app-stil.js");
    const rahmenStil = lies("src/app/rahmen-stil.js");
    expect(crystalCss).toContain(":root[data-v4-app] .seg > button.on");
    expect(appStil).toContain("html[data-v4-app] .seg button.on{background:var(--v4-flaeche-still); color:var(--v4-text);");
    expect(rahmenStil).toContain(".m-tabs button.on,");
    expect(rahmenStil).toContain(".tabbar button.on{background-color:transparent; background-image:var(--c15-akzent-flaeche);");
    expect(RAHMEN_PLATZHALTER["--rahmen-an-grund"]).toBe("var(--v4-text, var(--c-text))");
    expect(RAHMEN_PLATZHALTER["--rahmen-an-schrift"]).toBe("var(--v4-flaeche, var(--c-flaeche))");

    for (const thema of ["hell", "dunkel"]) {
      const f = V4_FARBEN[thema];
      const c = V4_CRYSTAL[thema];
      const km = V4_MODI.kontrast.farben[thema];

      // 1. V4 / Crystal .seg > button.on: text auf flaecheStill (und Rand steuer >= 3:1)
      expect(kontrastVerhaeltnis(f.text, f.flaecheStill), `${thema} .seg button.on text`).toBeGreaterThanOrEqual(4.5);
      expect(kontrastVerhaeltnis(f.steuer, f.flaecheStill), `${thema} .seg button.on border/flaecheStill`).toBeGreaterThanOrEqual(3);
      expect(kontrastVerhaeltnis(f.steuer, f.flaeche), `${thema} .seg button.on border/flaeche`).toBeGreaterThanOrEqual(3);

      // 2. Legacy .seg/.m-tabs/.tabbar button.on: accent auf accentLight
      expect(kontrastVerhaeltnis(f.accent, f.accentLight), `${thema} legacy button.on`).toBeGreaterThanOrEqual(4.5);

      // 3. Rahmen-Rückfall & Feldmodus .m-tabs/.tabbar button.on: flaeche auf text
      expect(kontrastVerhaeltnis(f.flaeche, f.text), `${thema} rahmen button.on`).toBeGreaterThanOrEqual(4.5);

      // 4. Crystal-Glas .m-tabs/.tabbar button.on: knopf über jedem opaken Stopp & worst-case Alpha-Überlagerung von akzentFlaeche
      const stops = c.akzentFlaeche.match(/#[0-9a-f]{6,8}/gi) || [];
      const opak = stops.filter((s) => s.length === 7);
      const alpha = stops.filter((s) => s.length === 9);
      expect(opak.length, `${thema} akzentFlaeche stops`).toBeGreaterThan(0);
      for (const base of opak) {
        expect(kontrastVerhaeltnis(c.knopf, base), `${thema} knopf/${base}`).toBeGreaterThanOrEqual(4.5);
        for (const ov of alpha) {
          const gemischt = mischeRgbaUeberRgb(parseHex(ov), parseHex(base));
          expect(kontrastVerhaeltnis(c.knopf, gemischt), `${thema} knopf/(${ov} über ${base})`).toBeGreaterThanOrEqual(4.5);
        }
      }

      // 5. Kontrastmodus (V4_MODI.kontrast): .seg, Rahmen & Akzentknopf
      expect(kontrastVerhaeltnis(km.text, f.flaecheStill), `${thema} kontrast .seg`).toBeGreaterThanOrEqual(4.5);
      expect(kontrastVerhaeltnis(km.aufAkzent, km.accent), `${thema} kontrast akzent`).toBeGreaterThanOrEqual(4.5);
      expect(kontrastVerhaeltnis(f.flaeche, km.text), `${thema} kontrast rahmen`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
