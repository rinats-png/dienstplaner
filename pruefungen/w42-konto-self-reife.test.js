/* ==========================================================================
   W42-KONTO-SELF-REIFE — Durchgängigkeits- und Integrationsprüfung für:
     - 02.03 / 69: Autoritativer 2FA-Sitzungsstand nach Konto-Anmeldung
     - 02.04 / 02.05 / 05.02 / 67: Alle kommerziellen & rechtlichen Go-Live-Schalter
       bleiben hart geschlossen (FREIGEGEBENER_STAND=null, FREIGEGEBENE_UNTERLAGEN=null,
       SELBSTBUCHUNG_FREIGEGEBEN=false, ABRECHNUNG_SPERREN alle false)
     - 03.03 (Z21): Betriebswechsel aus laufender Sitzung ohne Konto-Abmeldung
       (arbeitsbereichVerlassen, arbeitsbereichWechselnMitHinweis, Einmal-Merker,
       KontoEinstieg-Direktöffnung, Einstellungen-Zeile nur auf Kontoweg)
     - 05.02 / 67 / 68: Konsistente Fehlerbehandlung in lohnfreigabeAntwort / lohnfreigabeRuf
       (403 neuAnmelden Frische-Schranke, 429 Wartezeit, 401 2FA vs. Sitzungsende, Netzfehler)
   ========================================================================== */
// zeit-ok: feste synthetische Uhr über vi.useFakeTimers({ toFake: ["Date"] }) wo Server-Handler laufen.
import "./hilfen/ohne-produktschalter.mjs";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";
import { FREIGEGEBENE_UNTERLAGEN } from "../server/lib/vertragsannahme.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { SELBSTSTART_BUCHT_PAKET } from "../server/lib/paketstand.mjs";
import { ABRECHNUNG_SPERREN } from "../server/funktionen/abrechnung.mjs";
import { ANMELDEWEG_SCHLUESSEL, TOKEN_SCHLUESSEL } from "../src/lib/konto-api.js";
import {
  ARBEITSBEREICH_WECHSEL_MERKER,
  arbeitsbereichWechselMerken,
  arbeitsbereichWechselAbholen,
  sitzungsendeKontoweg,
} from "../src/app/sitzungsende.js";
import { sitzungsResteLeeren } from "../src/lib/demo-auswahl.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");
const SYNTH_PFEFFER = ["synth", "w42", "konto", "self", "nicht", "prod", "0001"].join("-");
const SYNTH_WORT = ["Nordwind", "und", "Sonne", "1846"].join(" ");
const MERKMAL_ARBEIT = ["merkmal", "arbeit", "w42"].join("-");
const MERKMAL_WECHSEL = ["merkmal", "wechsel", "w42"].join("-");
const MERKMAL_VERTRAG = ["merkmal", "w42", "vertrag"].join("-");

function baueSpeicher() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    clear: () => { m.clear(); },
  };
}

function jsonAntwort(rumpf, status = 200) {
  return new Response(JSON.stringify(rumpf), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

describe("1. Schutzschalter-Invariante (01.02.2027 & Rechtsfreigabe)", () => {
  it("hält alle rechtlichen und kommerziellen Produktivschalter hart geschlossen", () => {
    expect(FREIGEGEBENER_STAND).toBeNull();
    expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
    expect(ABRECHNUNG_SPERREN).toEqual({
      AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN: false,
      AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN: false,
      AUTO_MAHNUNG_LIVE_FREIGEGEBEN: false,
      LIVE_ZAHLUNG_FREIGEGEBEN: false,
      SEPA_AUTO_EINZUG_ERLAUBT: false,
      BUCHUNG_AKTIV: false,
      SELBSTBUCHUNG_FREIGEGEBEN: false,
    });
  });
});

describe("2. 03.03 (Z21): Betriebswechsel ohne Konto-Abmeldung", () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    vi.stubGlobal("localStorage", baueSpeicher());
    vi.stubGlobal("sessionStorage", baueSpeicher());
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("Einmal-Merker arbeitsbereichWechselMerken/Abholen gilt genau einmal und wird beim Voll-Abmelden geräumt", () => {
    const ablage = baueSpeicher();
    expect(arbeitsbereichWechselAbholen(ablage)).toBe(false);

    expect(arbeitsbereichWechselMerken(ablage)).toBe(true);
    expect(sitzungsendeKontoweg(ablage)).toBe(true);
    expect(ablage.getItem(ARBEITSBEREICH_WECHSEL_MERKER)).toBe("ja");

    expect(arbeitsbereichWechselAbholen(ablage)).toBe(true);
    expect(ablage.getItem(ARBEITSBEREICH_WECHSEL_MERKER)).toBeNull();
    expect(arbeitsbereichWechselAbholen(ablage)).toBe(false);
    expect(sitzungsendeKontoweg(ablage)).toBe(true);

    arbeitsbereichWechselMerken(ablage);
    sitzungsResteLeeren(ablage);
    expect(sitzungsendeKontoweg(ablage)).toBe(false);
    expect(ablage.getItem(ARBEITSBEREICH_WECHSEL_MERKER)).toBeNull();
  });

  it("SP.arbeitsbereichVerlassen beendet nur die Arbeitssitzung (/api/abmelden) und erhält den Kontoweg", async () => {
    const gesendet = [];
    globalThis.fetch = vi.fn(async (url, opt = {}) => {
      gesendet.push({ url: String(url), opt });
      if (String(url) === "/api/bestand") {
        return jsonAntwort({
          bestand: { version: 9, mandanten: [{ id: "m1", name: "Haus Nord", personen: [{ id: "p1", rolle: "leitung" }] }] },
          zugang: { rolle: "leitung", person: "p1", inhaber: "inh-w42" },
        });
      }
      return jsonAntwort({ ok: true });
    });

    sessionStorage.setItem(TOKEN_SCHLUESSEL, MERKMAL_ARBEIT);
    sessionStorage.setItem(ANMELDEWEG_SCHLUESSEL, "konto");
    const SP = await import("../src/speicher.js");
    expect(SP.angemeldet()).toBe(true);

    SP.arbeitsbereichVerlassen();

    expect(SP.angemeldet()).toBe(false);
    expect(sessionStorage.getItem(TOKEN_SCHLUESSEL)).toBeNull();
    expect(sessionStorage.getItem(ANMELDEWEG_SCHLUESSEL)).toBe("konto");
    expect(gesendet.map((x) => x.url)).toEqual(["/api/abmelden"]);
    expect(gesendet.some((x) => x.url === "/api/account/abmelden")).toBe(false);
  });

  it("arbeitsbereichWechselnMitHinweis respektiert wartende Stempel und setzt beim Wechsel den Einmal-Merker", async () => {
    const gesendet = [];
    globalThis.fetch = vi.fn(async (url) => {
      gesendet.push(String(url));
      return jsonAntwort({ ok: true });
    });
    let neuGeladen = 0;
    let bestaetigt = false;
    vi.stubGlobal("window", {
      confirm: () => bestaetigt,
      location: { reload: () => { neuGeladen += 1; } },
      addEventListener: () => {},
      removeEventListener: () => {},
    });

    sessionStorage.setItem(TOKEN_SCHLUESSEL, MERKMAL_WECHSEL);
    sessionStorage.setItem(ANMELDEWEG_SCHLUESSEL, "konto");
    const PUF = await import("../src/stempelpuffer.js");
    const { arbeitsbereichWechselnMitHinweis } = await import("../src/app/abmelden.js");

    try {
      PUF.vorlaeufigeSetzen([{ id: "st-w42", zustand: "wartet" }]);
      expect(await arbeitsbereichWechselnMitHinweis()).toBe(false);
      expect(neuGeladen).toBe(0);
      expect(sessionStorage.getItem(TOKEN_SCHLUESSEL)).toBe(MERKMAL_WECHSEL);

      bestaetigt = true;
      expect(await arbeitsbereichWechselnMitHinweis()).toBe(true);
      expect(neuGeladen).toBe(1);
      expect(sessionStorage.getItem(TOKEN_SCHLUESSEL)).toBeNull();
      expect(sessionStorage.getItem(ANMELDEWEG_SCHLUESSEL)).toBe("konto");
      expect(sessionStorage.getItem(ARBEITSBEREICH_WECHSEL_MERKER)).toBe("ja");
      expect(gesendet).toEqual(["/api/abmelden"]);
    } finally {
      PUF.vorlaeufigeSetzen([]);
    }
  });

  it("KontoEinstieg öffnet mit Wechsel-Merker direkt den Kontoweg; Einstellungen zeigt Wechsel-Zeile nur auf Kontoweg", async () => {
    const { KontoEinstieg } = await import("../src/konto.jsx");
    const { Einstellungen } = await import("../src/ansichten/einstellungen.jsx");

    const geschlossenHtml = renderToStaticMarkup(h(KontoEinstieg, { api: {} }));
    expect(geschlossenHtml).toContain("Mit E-Mail und Passwort anmelden");

    arbeitsbereichWechselMerken(sessionStorage);
    const offenHtml = renderToStaticMarkup(h(KontoEinstieg, { api: {} }));
    expect(offenHtml).toContain("Einen Moment");
    expect(sessionStorage.getItem(ARBEITSBEREICH_WECHSEL_MERKER)).toBeNull();

    const basisSitz = {
      rolle: "leitung",
      person: { id: "l1", vorname: "Lea", nachname: "Nord", rolle: "leitung", status: "aktiv" },
      mandant: { id: "m1", name: "Haus Nord", personen: [{ id: "l1", rolle: "leitung", status: "aktiv" }], standorte: [{ id: "s1", name: "S1" }], einheiten: [{ id: "e1", name: "E1", standortId: "s1" }] },
    };
    const mitKontoHtml = renderToStaticMarkup(h(Einstellungen, { sitz: basisSitz, akt: {}, gehZu: () => {} }));
    expect(mitKontoHtml).toContain("data-arbeitsbereich-wechseln");
    expect(mitKontoHtml).toContain("Arbeitsbereich wechseln");

    sessionStorage.removeItem(ANMELDEWEG_SCHLUESSEL);
    const ohneKontoHtml = renderToStaticMarkup(h(Einstellungen, { sitz: basisSitz, akt: {}, gehZu: () => {} }));
    expect(ohneKontoHtml).not.toContain("data-arbeitsbereich-wechseln");
  });
});

describe("3. 02.03 / 69: Autoritativer 2FA-Sitzungsstand nach Konto-Anmeldung", () => {
  it("Server liefert ohne eingerichteten Konto-Faktor trotz mitgesendetem Code kein zweifaktor:true; konto.jsx prüft api.sitzung()", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse("2026-12-28T10:00:00.000Z"));
    const tmp = await mkdtemp(path.join(tmpdir(), "centric-w42-k2fa-"));
    const altDaten = process.env.CENTRIC_DATEN;
    const altAblage = process.env.CENTRIC_ABLAGE;
    const altPfeffer = process.env.CENTRIC_PFEFFER;
    try {
      process.env.CENTRIC_DATEN = tmp;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = SYNTH_PFEFFER;
      const { getStore } = await import("../server/lib/ablage.mjs");
      const A = await import("../server/lib/accounts.mjs");
      const PW = await import("../server/lib/passwoerter.mjs");
      const { default: anmeldungHandler, COOKIE } = await import("../server/funktionen/anmeldung.mjs");

      const s = getStore({ name: "centric", consistency: "strong" });
      const angelegt = await A.accountAnlegen(s, {
        email: "w42-ohne2fa@example.org",
        status: "eingeladen",
        selbstbedienung: false,
        profil: { vorname: "Kai", nachname: "Muster", betriebsname: "Haus W42" },
      });
      expect(angelegt.ok).toBe(true);
      await A.emailBestaetigen(s, angelegt.account.id);
      await A.passwortSetzen(s, angelegt.account.id, await PW.passwortAblegen(SYNTH_WORT));

      const wirt = "127.0.0.1:3000";
      const anRes = await anmeldungHandler(new Request(`http://${wirt}/api/account/anmelden`, {
        method: "POST",
        headers: { host: wirt, origin: `http://${wirt}`, "content-type": "application/json", "x-forwarded-for": "10.42.1.1" },
        body: JSON.stringify({ email: "w42-ohne2fa@example.org", passwort: SYNTH_WORT, zweifaktor: "123456" }),
      }));
      expect(anRes.status).toBe(200);
      const keks = (new RegExp(`${COOKIE}=([^;]*)`).exec(anRes.headers.get("set-cookie") || "") || [])[1];
      expect(keks).toBeTruthy();

      const sitzRes = await anmeldungHandler(new Request(`http://${wirt}/api/account/sitzung`, {
        method: "GET",
        headers: { host: wirt, origin: `http://${wirt}`, cookie: `${COOKIE}=${keks}`, "x-forwarded-for": "10.42.1.2" },
      }));
      expect(sitzRes.status).toBe(200);
      const sitzJson = await sitzRes.json();
      expect(sitzJson).toMatchObject({ ok: true, angemeldet: true, email: "w42-ohne2fa@example.org" });
      expect("zweifaktor" in sitzJson).toBe(false);

      const kontoQuelle = lies("src/konto.jsx");
      expect(kontoQuelle).toContain('const sitzStand = typeof api.sitzung === "function" ? await api.sitzung().catch(() => null) : null;');
      expect(kontoQuelle).toContain("const faktorAktiv = sitzStand && sitzStand.angemeldet === true ? sitzStand.zweifaktor === true : mitCode;");
    } finally {
      vi.useRealTimers();
      if (altDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = altDaten;
      if (altAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = altAblage;
      if (altPfeffer === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = altPfeffer;
      await rm(tmp, { recursive: true, force: true });
    }
  });
});

describe("4. 05.02 / 67 / 68: Konsistente Fehlerbehandlung in Vertrags-, Selbstbuchungs- und Notweg-Wrappern", () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    vi.stubGlobal("localStorage", baueSpeicher());
    vi.stubGlobal("sessionStorage", baueSpeicher());
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("reicht 403 neuAnmelden-Erklärung, 429 Wartezeit, 401 2FA-Schutz vs. Sitzungsende und Netzfehler konsistent durch", async () => {
    sessionStorage.setItem(TOKEN_SCHLUESSEL, MERKMAL_VERTRAG);
    const SP = await import("../src/speicher.js");
    const sitzungsenden = [];
    const ab = SP.beiSitzungsende(() => sitzungsenden.push(1));

    try {
      // (a) 403 Frische-Schranke (neuAnmelden: true) -> vollständige 20-Minuten-Erklärung + neuAnmelden-Flag
      globalThis.fetch = vi.fn(async () => jsonAntwort({
        fehler: "Bitte neu anmelden.",
        text: "Für diesen Schritt muss die Anmeldung jünger als zwanzig Minuten sein.",
        neuAnmelden: true,
      }, 403));
      await expect(SP.vertragsunterlagenSenden({ aktion: "kuendigen", vertretungsberechtigt: true }))
        .rejects.toMatchObject({
          status: 403,
          neuAnmelden: true,
          message: "Bitte neu anmelden. Für diesen Schritt muss die Anmeldung jünger als zwanzig Minuten sein.",
        });

      // (b) 429 Rate-Limit -> Wartezeit aus text erhalten
      globalThis.fetch = vi.fn(async () => jsonAntwort({
        fehler: "zu viele Anfragen",
        text: "Bitte in 60 Sekunden erneut versuchen.",
        wartet: 60,
      }, 429));
      await expect(SP.selbstbuchungSenden({ bereich: "tarif", zu: "business" }))
        .rejects.toMatchObject({
          status: 429,
          message: "Zu viele Versuche. Bitte in 60 Sekunden erneut versuchen.",
        });

      // (c) 401 wegen fehlendem/falschem frischem 2FA-Code beendet die Sitzung NICHT
      globalThis.fetch = vi.fn(async () => jsonAntwort({
        fehler: "Dafür ist ein frischer Code aus der App nötig.",
        zweifaktor: "erforderlich",
      }, 401));
      await expect(SP.vertretungRueckrufVermerken({ id: "B-1", rueckrufweg: "R-1", zweifaktor: "" }))
        .rejects.toMatchObject({ status: 401, zweifaktor: "erforderlich" });
      expect(SP.angemeldet()).toBe(true);
      expect(sitzungsenden).toHaveLength(0);

      // (d) Netzfehler -> deutsche Meldung mit status: 0
      globalThis.fetch = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
      await expect(SP.vertragsunterlagenLesen())
        .rejects.toMatchObject({ status: 0, message: expect.stringMatching(/Verbindung|Server/) });

      // (e) Echtes 401 (abgelaufene Arbeitssitzung) beendet die Arbeitssitzung sauber
      globalThis.fetch = vi.fn(async () => jsonAntwort({ fehler: "Nicht angemeldet." }, 401));
      await expect(SP.selbstbuchungLesen())
        .rejects.toMatchObject({ status: 401, message: "Nicht angemeldet." });
      expect(SP.angemeldet()).toBe(false);
      expect(sitzungsenden).toHaveLength(1);
    } finally {
      ab();
    }
  });
});
