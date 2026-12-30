/* ==========================================================================
   WAVE 11 / W11-18 — PWA, Offline-Sync, SW-Update-Reconnect & Push-UX (PB-39)
   - pushMoeglich() prüft Notification + requestPermission (kein ReferenceError)
   - pushBlockiert() erkennt Notification.permission === "denied"
   - pushEinschalten() liefert iOS-Home-Screen-Anleitung bzw. Sperrhinweis
   - offlineEinrichten() prüft reg.update() gedrosselt auch bei "online"
   - einstellungen.jsx & mobil.jsx zeigen iOS-Anleitung & Sperrhinweis,
     deaktivieren Einschalten bei !pushMoeglich / pushBlockiert, nutzen nie SP.pushErlaubt()
   - Sicherheitsinvariante: Abmelde-/Logout-Cache-Löschung unverändert aktiv
   ========================================================================== */
import { describe, it, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.resetModules();
});

function stubBrowser({ notification, reg }) {
  const winListeners = new Map();
  const docListeners = new Map();
  const store = new Map();
  vi.stubGlobal("localStorage", {
    get length() { return store.size; },
    key: (i) => [...store.keys()][i] ?? null,
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  });
  vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal("window", {
    PushManager: function PushManager() {},
    addEventListener: (k, fn) => winListeners.set(k, [...(winListeners.get(k) || []), fn]),
    removeEventListener: () => {},
    dispatchEvent: () => true,
  });
  vi.stubGlobal("document", {
    visibilityState: "visible",
    addEventListener: (k, fn) => docListeners.set(k, [...(docListeners.get(k) || []), fn]),
    removeEventListener: () => {},
  });
  vi.stubGlobal("navigator", {
    onLine: true,
    serviceWorker: {
      controller: {},
      register: async () => reg,
      getRegistration: async () => reg,
      ready: Promise.resolve(reg),
    },
  });
  if (notification === undefined) {
    vi.stubGlobal("Notification", undefined);
  } else {
    vi.stubGlobal("Notification", notification);
  }
  return {
    fireWindow: (k) => { for (const fn of winListeners.get(k) || []) fn(); },
    fireDoc: (k) => { for (const fn of docListeners.get(k) || []) fn(); },
  };
}

describe("W11-18 PB-39: Web-Push-Fähigkeit, Blockiert-Hinweis & iOS-Home-Screen-Anleitung", () => {
  it("pushMoeglich() ist false ohne Notification/requestPermission und pushEinschalten() gibt iOS-Anleitung", async () => {
    const reg = { update: vi.fn(async () => {}), addEventListener: () => {} };
    stubBrowser({ notification: undefined, reg });
    const SP = await import("../src/speicher.js");
    expect(SP.pushMoeglich()).toBe(false);
    expect(SP.pushBlockiert()).toBe(false);
    await expect(SP.pushEinschalten("p1")).rejects.toThrow(/Zum Home-Bildschirm/);
  });

  it("pushBlockiert() ist true bei denied; pushEinschalten() ruft requestPermission nicht erneut auf", async () => {
    const reqPerm = vi.fn(async () => "denied");
    const reg = { update: vi.fn(async () => {}), addEventListener: () => {} };
    stubBrowser({ notification: { permission: "denied", requestPermission: reqPerm }, reg });
    vi.stubGlobal("fetch", async (url) => {
      if (url === "/zustellung/schluessel") {
        return new Response(JSON.stringify({ vapid: "AAAA", pushAnmeldung: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("{}", { status: 404 });
    });
    const SP = await import("../src/speicher.js");
    expect(SP.pushMoeglich()).toBe(true);
    expect(SP.pushBlockiert()).toBe(true);
    await expect(SP.pushEinschalten("p1")).rejects.toThrow(/blockiert/i);
    expect(reqPerm).not.toHaveBeenCalled();
  });

  it("offlineEinrichten() prüft reg.update() gedrosselt auch beim 'online'-Ereignis", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-30T10:00:00.000Z"));
    const update = vi.fn(async () => {});
    const reg = { update, addEventListener: () => {}, waiting: null, installing: null };
    const { fireWindow } = stubBrowser({
      notification: { permission: "default", requestPermission: async () => "default" },
      reg,
    });
    const SP = await import("../src/speicher.js");
    expect(await SP.offlineEinrichten()).toBe(true);

    // Innerhalb einer Stunde: gedrosselt (kein Aufruf)
    fireWindow("online");
    expect(update).toHaveBeenCalledTimes(0);

    // Nach > 60 min: genau ein Update-Check beim Reconnect
    vi.advanceTimersByTime(61 * 60 * 1000);
    fireWindow("online");
    expect(update).toHaveBeenCalledTimes(1);

    // Erneutes online unmittelbar danach: wieder gedrosselt
    fireWindow("online");
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("einstellungen.jsx & mobil.jsx bieten iOS-Anleitung, Sperrhinweis und deaktiviertes Einschalten ohne SP.pushErlaubt()", () => {
    for (const datei of ["src/ansichten/einstellungen.jsx", "src/ansichten/mobil.jsx"]) {
      const q = lies(datei);
      expect(q, datei).toContain("Zum Home-Bildschirm");
      expect(q, datei).toContain("SP.pushBlockiert()");
      expect(q, datei).toContain("disabled={!SP.pushAktiv() &&");
      expect(q, datei).not.toContain("SP.pushErlaubt()");
    }
  });

  it("Logout-/Cache-Löschung in speicher.js und public/sw.js bleibt intakt", () => {
    const sp = lies("src/speicher.js");
    expect(sp).toContain("offlineDatenLoeschen(stempelInhaber());");
    expect(sp).toContain('ziel.postMessage({ art: "daten-loeschen" })');
    expect(sp).toContain('n.startsWith("centric-daten-")');

    const sw = lies("public/sw.js");
    expect(sw).toContain('e.data.art === "daten-loeschen"');
    expect(sw).toContain('offlineWert === "nein"');
    expect(sw).toContain("netz.status === 401");
  });
});
