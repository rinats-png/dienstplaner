/* ==========================================================================
   WAVE 11 / W11-18 — PWA, Offline-Sync, SW-Update-Reconnect & Push-UX (PB-39)
   - pushMoeglich() prüft navigator + Notification + requestPermission (kein ReferenceError)
   - pushBlockiert() erkennt Notification.permission === "denied"
   - pushEinschalten() gibt iOS-Home-Screen-Anleitung bzw. Sperrhinweis; Server-Sperre
     (fehlendes vapid / PUSH-1 pushAnmeldung === false) hat Vorrang vor browserseitigem denied
   - offlineEinrichten() prüft reg.update() gedrosselt auch bei "online" (Grenzwert exakt 60 min
     + Schutz gegen Uhr-Rücksprung)
   - Echte Render-Assertions für einstellungen.jsx & mobil.jsx (Blatt "melden") in allen 3 Zuständen:
     !pushMoeglich, pushBlockiert && !pushAktiv, pushAktiv === true (auch bei denied)
   - Sicherheitsinvariante: Abmelde-/Logout-Cache-Löschung unverändert aktiv
   ========================================================================== */
import { describe, it, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");

const spMock = {
  pushMoeglich: () => true,
  pushBlockiert: () => false,
  pushAktiv: () => false,
  angemeldet: () => true,
  istGemerkt: () => false,
  zugangsdaten: () => ({ rolle: "mitarbeiter", person: "p1", betrieb: 0, demo: false }),
  sicherungenMoeglich: () => false,
  stempelEreignisse: async () => [],
  stempelPufferDauerhaft: async () => true,
  stempelBeobachten: () => () => {},
  stempelWartendAnzahl: () => 0,
  zustellwerte: async () => ({ vapid: "AAAA", pushAnmeldung: true }),
  mailStatus: async () => null,
  sitzungenListen: async () => [],
  schichtmodelleHolen: async () => null,
  datenraeumeHolen: async () => null,
  auskunftStatus: async () => null,
  kontaktStatus: async () => null,
  erlaubnisSetzen: () => {},
  meinProfil: async () => null,
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.doUnmock("../src/speicher.js");
  vi.doUnmock("react");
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

function testSitz() {
  return {
    rolle: "mitarbeiter",
    demo: false,
    person: { id: "p1", vorname: "Mara", nachname: "Test", rolle: "mitarbeiter", imSchichtdienst: true, qualifikationen: [], zustellung: {} },
    mandant: {
      id: "m1",
      name: "Musterbetrieb",
      einheiten: [{ id: "e1", name: "Bereich 1" }],
      dienstarten: [{ id: "d1", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", farbe: "#2a6f97" }],
      qualifikationen: [],
      personen: [{ id: "p1", vorname: "Mara", nachname: "Test", rolle: "mitarbeiter", imSchichtdienst: true, qualifikationen: [], zustellung: {} }],
      abweichungen: {},
      abwesenheiten: [],
      einstempeln: {},
      nachrichten: [],
      anfragen: [],
      antraege: [],
      ausschreibungen: [],
      tausch: [],
      aushang: [],
      wuensche: {},
    },
  };
}

function testAkt() {
  return {
    pushUmschalten: () => {},
    setzeZustellung: () => {},
    setzeZustellungKanal: () => {},
    setzeEmail: () => {},
    melde: () => {},
    verbindungTrennen: () => {},
    speichern: () => {},
  };
}

describe("W11-18 PB-39: Web-Push-Fähigkeit, Vorrang & SW-Update-Reconnect", () => {
  it("pushMoeglich() ist false ohne Notification/requestPermission und ohne navigator", async () => {
    const reg = { update: vi.fn(async () => {}), addEventListener: () => {} };
    stubBrowser({ notification: undefined, reg });
    const SP = await import("../src/speicher.js");
    expect(SP.pushMoeglich()).toBe(false);
    expect(SP.pushBlockiert()).toBe(false);
    await expect(SP.pushEinschalten("p1")).rejects.toThrow(/Zum Home-Bildschirm/);

    vi.stubGlobal("navigator", undefined);
    expect(SP.pushMoeglich()).toBe(false);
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

  it("Server-Zustand (!vapid und PUSH-1 pushAnmeldung === false) hat Vorrang vor browserseitigem denied", async () => {
    const reqPerm = vi.fn(async () => "denied");
    const reg = { update: vi.fn(async () => {}), addEventListener: () => {} };
    stubBrowser({ notification: { permission: "denied", requestPermission: reqPerm }, reg });

    // Fall 1: fehlendes vapid
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ vapid: null, pushAnmeldung: true }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }));
    const SP = await import("../src/speicher.js");
    await expect(SP.pushEinschalten("p1")).rejects.toThrow(/noch nicht eingerichtet/);
    expect(reqPerm).not.toHaveBeenCalled();

    // Fall 2: PUSH-1 Sperre (pushAnmeldung === false)
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ vapid: "AAAA", pushAnmeldung: false }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }));
    await expect(SP.pushEinschalten("p1")).rejects.toThrow(/gesperrt|derzeit nicht|deaktiviert/i);
    expect(reqPerm).not.toHaveBeenCalled();
  });

  it("offlineEinrichten() prüft reg.update() beim online-Event exakt ab 60 min und nach Uhr-Rücksprung", async () => {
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

    // Exakt 1 ms unter der Grenze: noch gedrosselt
    vi.advanceTimersByTime(60 * 60 * 1000 - 1);
    fireWindow("online");
    expect(update).toHaveBeenCalledTimes(0);

    // Exakt 60 * 60 * 1000 ms: Update-Check läuft genau einmal
    vi.advanceTimersByTime(1);
    fireWindow("online");
    expect(update).toHaveBeenCalledTimes(1);

    // Unmittelbar danach: wieder gedrosselt
    fireWindow("online");
    expect(update).toHaveBeenCalledTimes(1);

    // Uhr-Rücksprung (jetzt < swLetztePruefung): drosselt nicht dauerhaft
    vi.setSystemTime(new Date("2026-12-30T09:00:00.000Z"));
    fireWindow("online");
    expect(update).toHaveBeenCalledTimes(2);
  });
});

describe("W11-18 PB-39: Echte Render-Assertions für Einstellungen & MobilSchale (Blatt melden)", () => {
  it("Einstellungen rendert alle 3 Push-Zustände korrekt (disabled/aktiv/Texte)", async () => {
    const zustände = [
      {
        name: "!pushMoeglich",
        mock: { pushMoeglich: () => false, pushBlockiert: () => false, pushAktiv: () => false },
        erwarteText: "Zum Home-Bildschirm",
        disabled: true,
        checked: "false",
      },
      {
        name: "pushBlockiert && !pushAktiv",
        mock: { pushMoeglich: () => true, pushBlockiert: () => true, pushAktiv: () => false },
        erwarteText: "blockiert",
        disabled: true,
        checked: "false",
      },
      {
        name: "pushAktiv === true (auch bei denied)",
        mock: { pushMoeglich: () => true, pushBlockiert: () => true, pushAktiv: () => true },
        erwarteText: "sofort unterrichtet",
        disabled: false,
        checked: "true",
      },
    ];

    for (const z of zustände) {
      vi.resetModules();
      vi.doMock("../src/speicher.js", async () => {
        const actual = await vi.importActual("../src/speicher.js");
        return { ...actual, ...spMock, ...z.mock };
      });
      const { Einstellungen } = await import("../src/ansichten/einstellungen.jsx");
      const html = renderToStaticMarkup(React.createElement(Einstellungen, {
        sitz: testSitz(),
        akt: testAkt(),
        gehZu: () => {},
      }));
      expect(html, z.name).toContain(z.erwarteText);
      const schalterMatch = html.match(/<button[^>]*role="switch"[^>]*aria-label="Mitteilungen"[^>]*>/);
      expect(schalterMatch, z.name).toBeTruthy();
      expect(schalterMatch[0], z.name).toContain(`aria-checked="${z.checked}"`);
      if (z.disabled) expect(schalterMatch[0], z.name).toContain("disabled=\"\"");
      else expect(schalterMatch[0], z.name).not.toContain("disabled=");
    }
  });

  it("MobilSchale (Blatt melden) rendert alle 3 Push-Zustände korrekt (kein Button / disabled / Ausschalten aktiv)", async () => {
    const zustände = [
      {
        name: "!pushMoeglich",
        mock: { pushMoeglich: () => false, pushBlockiert: () => false, pushAktiv: () => false },
        erwarteText: "Zum Home-Bildschirm",
        buttonErwartet: "keiner",
      },
      {
        name: "pushBlockiert && !pushAktiv",
        mock: { pushMoeglich: () => true, pushBlockiert: () => true, pushAktiv: () => false },
        erwarteText: "blockiert",
        buttonErwartet: "disabled-einschalten",
      },
      {
        name: "pushAktiv === true (auch bei denied)",
        mock: { pushMoeglich: () => true, pushBlockiert: () => true, pushAktiv: () => true },
        erwarteText: "Eingeschaltet.",
        buttonErwartet: "aktiv-ausschalten",
      },
    ];

    for (const z of zustände) {
      vi.resetModules();
      vi.doMock("../src/speicher.js", async () => {
        const actual = await vi.importActual("../src/speicher.js");
        return { ...actual, ...spMock, ...z.mock };
      });
      const origReact = await vi.importActual("react");
      vi.doMock("react", () => ({
        ...origReact,
        useState: (init) => {
          // MobilSchale öffnet das Blatt „melden“ (init === null) mit bereitem Server-Key (init === null vor useEffect).
          if (init === null) return [z._slot === undefined ? ((z._slot = 1), "melden") : ((z._slot += 1), z._slot === 5 ? true : null), () => {}];
          return origReact.useState(init);
        },
      }));
      const { MobilSchale } = await import("../src/ansichten/mobil.jsx");
      const html = renderToStaticMarkup(React.createElement(MobilSchale, {
        sitz: testSitz(),
        akt: testAkt(),
        aufRechner: () => {},
      }));
      expect(html, z.name).toContain("Mitteilungen auf diesem Gerät");
      expect(html, z.name).toContain(z.erwarteText);
      const einBtn = html.match(/<button[^>]*>Einschalten<\/button>/);
      const ausBtn = html.match(/<button[^>]*>Ausschalten<\/button>/);
      if (z.buttonErwartet === "keiner") {
        expect(einBtn, z.name).toBeNull();
        expect(ausBtn, z.name).toBeNull();
      } else if (z.buttonErwartet === "disabled-einschalten") {
        expect(einBtn, z.name).toBeTruthy();
        expect(einBtn[0], z.name).toContain("disabled=\"\"");
        expect(ausBtn, z.name).toBeNull();
      } else {
        expect(ausBtn, z.name).toBeTruthy();
        expect(ausBtn[0], z.name).not.toContain("disabled=");
        expect(einBtn, z.name).toBeNull();
      }
    }
  });

  it("einstellungen.jsx & mobil.jsx nutzen nie SP.pushErlaubt()", () => {
    for (const datei of ["src/ansichten/einstellungen.jsx", "src/ansichten/mobil.jsx"]) {
      expect(lies(datei), datei).not.toContain("SP.pushErlaubt()");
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
