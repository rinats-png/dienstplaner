/* ==========================================================================
   W-B19: Frische 2FA-Codes (TOTP) in Zahlungsstatus, Betreiberstammdaten,
   KI-Löschkontrolle und zugehörigen speicher.js-Wrappern sowie fail-closed
   503-Antworten in betreiber-wr4-status.mjs und rabatte.mjs (vorschau).
   Rein deterministisch: synthetische Daten, kein Netz, kein jsdom nötig.
   ========================================================================== */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RT = vi.hoisted(() => ({ i: 0, slots: [], wartend: [], idZaehler: 0 }));

vi.mock("react", async (original) => {
  const R = /** @type {any} */ (await original());
  const slot = (neu) => {
    const i = RT.i++;
    if (!(i in RT.slots)) RT.slots[i] = neu();
    return RT.slots[i];
  };
  const useState = (init) => {
    const s = slot(() => ({ w: typeof init === "function" ? init() : init }));
    return [s.w, (x) => { s.w = typeof x === "function" ? x(s.w) : x; }];
  };
  const useRef = (init) => slot(() => ({ current: init }));
  const useEffect = (fn) => { slot(() => { RT.wartend.push(fn); return true; }); };
  const useCallback = (fn) => fn;
  const useId = () => slot(() => `b19-id-${++RT.idZaehler}`);
  return { ...R, useState, useRef, useEffect, useCallback, useId };
});

import * as SP from "../src/speicher.js";
import { ZahlungsstatusKarte } from "../src/komponenten/zahlungsstatus-karte.jsx";
import { BetreiberStammdatenKarte } from "../src/komponenten/betreiber-stammdaten-karte.jsx";
import { BetreiberKiLoeschkontrolle } from "../src/ansichten/betreiber-ki-loeschkontrolle.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (p) => readFileSync(path.join(WURZEL, p), "utf8");

function resetHooks() {
  RT.i = 0;
  RT.slots = [];
  RT.wartend = [];
  RT.idZaehler = 0;
}

function finde(knoten, test, aus = []) {
  if (!knoten || typeof knoten !== "object") return aus;
  if (Array.isArray(knoten)) {
    for (const x of knoten) finde(x, test, aus);
    return aus;
  }
  if (knoten.props) {
    if (test(knoten)) aus.push(knoten);
    if (knoten.props.children) finde(knoten.props.children, test, aus);
  }
  return aus;
}

function textVon(c) {
  if (Array.isArray(c)) return c.map(textVon).join("");
  if (typeof c === "string" || typeof c === "number") return String(c);
  if (c && c.props) return textVon(c.props.children);
  return "";
}

const flushen = async (runden = 6) => {
  for (let i = 0; i < runden; i++) await new Promise((r) => setTimeout(r, 0));
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

const storageMap = () => {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    clear: () => { m.clear(); },
    _map: m,
  };
};

describe("W-B19 speicher.js: zweifaktor-Payload & 401-Sitzungsschutz", () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    vi.stubGlobal("localStorage", storageMap());
    vi.stubGlobal("sessionStorage", storageMap());
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    vi.unstubAllGlobals();
  });

  it("alle 6 Zahlungsstatus- und 3 KI-Löschkontroll-Wrapper senden getrimmtes zweifaktor und lassen leeres weg", async () => {
    const aufrufe = [];
    globalThis.fetch = vi.fn(async (url, opt = {}) => {
      aufrufe.push({
        url: String(url),
        method: opt.method || "GET",
        body: opt.body ? JSON.parse(opt.body) : null,
      });
      return jsonResponse({ ok: true, rechnung: { rechnungsNummer: "RE-1" } });
    });

    await SP.zahlungsstatusAnlegen({ mandantId: "m-1", zweifaktor: " 123456 " });
    await SP.zahlungsstatusStatusSetzen({ id: "r-1", status: "bezahlt", zweifaktor: "234567" });
    await SP.zahlungsstatusBetreiberdatenSpeichern({ firma: "Synth GmbH" }, " 345678 ");
    await SP.zahlungsstatusKulanzSetzen({ id: "r-1", kulanzVerlaengertBis: "2027-01-15", zweifaktor: "456789" });
    await SP.zahlungsstatusVerzugPruefen("567890");
    await SP.zahlungsstatusRuecklastschrift({ id: "r-1", grundcode: "AM04", zweifaktor: "678901" });
    await SP.zahlungsstatusAnlegen({ mandantId: "m-2", zweifaktor: "   " });

    await SP.kiLoeschkontrolleAnfrage({ vorgangId: "v-1", erwarteteNr: 1, zweifaktor: " 111222 " });
    await SP.kiLoeschkontrolleNachweis({ vorgangId: "v-1", erwarteteNr: 2, ergebnis: "geprueft_ok", nachweisRef: "ref-1", zweifaktor: "222333" });
    await SP.kiLoeschkontrolleWiederfreigabe({ scopeHash: "abc", erwarteteNr: 1, nachweisRef: "ref-2", bestaetigt: true, zweifaktor: "333444" });
    await SP.kiLoeschkontrolleAnfrage({ vorgangId: "v-2", erwarteteNr: 1, zweifaktor: "  " });

    expect(aufrufe.map((a) => [a.url, a.body])).toEqual([
      ["/api/zahlungsstatus", { mandantId: "m-1", aktion: "anlegen", zweifaktor: "123456" }],
      ["/api/zahlungsstatus", { id: "r-1", status: "bezahlt", aktion: "status", zweifaktor: "234567" }],
      ["/api/zahlungsstatus", { aktion: "betreiberdaten", daten: { firma: "Synth GmbH" }, zweifaktor: "345678" }],
      ["/api/zahlungsstatus", { id: "r-1", kulanzVerlaengertBis: "2027-01-15", aktion: "kulanz", zweifaktor: "456789" }],
      ["/api/zahlungsstatus", { aktion: "verzug_pruefen", zweifaktor: "567890" }],
      ["/api/zahlungsstatus/ruecklastschrift", { id: "r-1", grundcode: "AM04", zweifaktor: "678901" }],
      ["/api/zahlungsstatus", { mandantId: "m-2", aktion: "anlegen" }],
      ["/api/betreiber/ki-loeschkontrolle/anfrage-dokumentieren", { vorgangId: "v-1", erwarteteNr: 1, zweifaktor: "111222" }],
      ["/api/betreiber/ki-loeschkontrolle/nachweis-pruefen", { vorgangId: "v-1", erwarteteNr: 2, ergebnis: "geprueft_ok", nachweisRef: "ref-1", zweifaktor: "222333" }],
      ["/api/betreiber/ki-loeschkontrolle/wiederfreigabe", { scopeHash: "abc", erwarteteNr: 1, nachweisRef: "ref-2", bestaetigt: true, zweifaktor: "333444" }],
      ["/api/betreiber/ki-loeschkontrolle/anfrage-dokumentieren", { vorgangId: "v-2", erwarteteNr: 1 }],
    ]);
  });

  it("401 mit zweifaktor „erforderlich“/„falsch“ beendet Sitzung NICHT; normales 401 schon", async () => {
    const endeCalls = [];
    const ab = SP.beiSitzungsende(() => endeCalls.push(1));
    try {
      globalThis.fetch = vi.fn(async (url) => {
        if (String(url).includes("/api/anmelden")) {
          return jsonResponse({ token: "tok-b19-synth", rolle: "betreiber", zweifaktor: true, zugang: { rolle: "betreiber" } });
        }
        return jsonResponse({ fehler: "Falscher Code.", zweifaktor: "falsch" }, 401);
      });
      await SP.anmelden("SYNTH-CODE", false, "123456");

      await expect(SP.zahlungsstatusVerzugPruefen("000000")).rejects.toMatchObject({ status: 401, zweifaktor: "falsch" });
      await expect(SP.kiLoeschkontrolleAnfrage({ vorgangId: "v-1", erwarteteNr: 1, zweifaktor: "000000" }))
        .rejects.toMatchObject({ status: 401, zweifaktor: "falsch" });
      expect(endeCalls).toHaveLength(0);

      globalThis.fetch = vi.fn(async () => jsonResponse({ fehler: "Code fehlt.", zweifaktor: "erforderlich" }, 401));
      await expect(SP.zahlungsstatusVerzugPruefen("")).rejects.toMatchObject({ status: 401, zweifaktor: "erforderlich" });
      await expect(SP.kiLoeschkontrolleNachweis({ vorgangId: "v-1", erwarteteNr: 1, ergebnis: "abgelehnt" }))
        .rejects.toMatchObject({ status: 401, zweifaktor: "erforderlich" });
      expect(endeCalls).toHaveLength(0);

      globalThis.fetch = vi.fn(async () => jsonResponse({ fehler: "Nicht angemeldet." }, 401));
      await expect(SP.kiLoeschkontrolleAnfrage({ vorgangId: "v-1", erwarteteNr: 1, zweifaktor: "123456" }))
        .rejects.toMatchObject({ status: 401 });
      expect(endeCalls).toHaveLength(1);
    } finally {
      ab();
    }
  });
});

describe("W-B19 ZahlungsstatusKarte & BetreiberStammdatenKarte: 2FA-UI & Löschen nach Absenden", () => {
  const origFetch = globalThis.fetch;
  let ls;
  let ss;

  beforeEach(() => {
    ls = storageMap();
    ss = storageMap();
    vi.stubGlobal("localStorage", ls);
    vi.stubGlobal("sessionStorage", ss);
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    vi.unstubAllGlobals();
  });

  it("ZahlungsstatusKarte: zeigt 2FA-Feld nur für Betreiber, validiert Pflicht, sendet zweifaktor und leert Code nach Erfolg/Fehler", async () => {
    const posts = [];
    let fehlerNaechster = false;
    const rechnung = {
      id: "r-1",
      rechnungsNummer: "RE-202612-0001",
      mandantId: "m-1",
      mandantName: "Alpha GmbH",
      status: "offen",
      bruttoEuro: 119,
      nettoEuro: 100,
      steuerEuro: 19,
      steuersatz: 19,
      datum: "2026-12-01",
      faelligAm: "2026-12-15",
      istTestrechnung: false,
    };
    const ausgang = [{
      nummer: "RE-202612-0002",
      mandantId: "m-1",
      mandant: "Alpha GmbH",
      monat: "2026-12",
      datum: "2026-12-02",
      faellig: "2026-12-16",
      netto: 100,
      steuer: 19,
      brutto: 119,
      steuersatz: 19,
      positionen: [{ bezeichnung: "Grundtarif Pro", menge: 1, einzelEuro: 100 }],
    }];

    globalThis.fetch = vi.fn(async (url, opt = {}) => {
      const methode = opt.method || "GET";
      if (methode === "GET") {
        return jsonResponse({ rechnungen: [rechnung], verzugStatus: null, verzugUebersicht: {} });
      }
      posts.push({ url: String(url), body: JSON.parse(opt.body) });
      if (fehlerNaechster) {
        fehlerNaechster = false;
        return jsonResponse({ fehler: "Code falsch.", zweifaktor: "falsch" }, 401);
      }
      return jsonResponse({ ok: true, rechnung: { rechnungsNummer: "RE-NEU" }, geaendert: 0, gesperrteMandanten: [] });
    });

    resetHooks();
    const rendere = (props) => {
      RT.i = 0;
      const baum = ZahlungsstatusKarte(props);
      RT.wartend.splice(0).forEach((fn) => fn());
      return baum;
    };
    const btProps = {
      modus: "betreiber",
      mandanten: [{ id: "m-1", name: "Alpha GmbH", tarif: "pro", preisversion: "2026-12-19" }],
      standardSteuersatz: 19,
      standardMonat: "2026-12",
      rechnungsausgang: ausgang,
    };

    // Kundenmodus: kein 2FA-Feld
    const kundenBaum = rendere({ modus: "kunde", mandanten: [] });
    expect(finde(kundenBaum, (n) => n.props["aria-label"] === "Zweiter Faktor für Zahlungsstatus-Schreibaktionen")).toHaveLength(0);

    // Betreibermodus: laden & 2FA-Feld prüfen
    resetHooks();
    rendere(btProps);
    await flushen();
    let baum = rendere(btProps);
    const codeFeld = () => finde(rendere(btProps), (n) => n.props["aria-label"] === "Zweiter Faktor für Zahlungsstatus-Schreibaktionen")[0];
    const knopf = (label) => finde(rendere(btProps), (n) => n.props.onClick && textVon(n.props.children) === label)[0];
    const setCode = (w) => codeFeld().props.onChange({ target: { value: w } });

    expect(codeFeld()).toBeDefined();

    // Leerer Code blockiert Request mit alert
    await knopf("Verzugsstufen prüfen").props.onClick();
    await flushen();
    expect(posts).toHaveLength(0);
    baum = rendere(btProps);
    expect(finde(baum, (n) => n.props.role === "alert").length).toBeGreaterThan(0);

    // 1. anlegen (Testrechnung)
    setCode("111111");
    await finde(rendere(btProps), (n) => n.type === "form")[0].props.onSubmit({ preventDefault() {} });
    await flushen();
    expect(posts.at(-1)).toMatchObject({ url: "/api/zahlungsstatus", body: { aktion: "anlegen", zweifaktor: "111111" } });
    expect(codeFeld().props.value).toBe("");

    // 2. anlegen (Übernahme aus Rechnungsausgang)
    setCode("222222");
    await knopf("In Zahlungsstatus übernehmen").props.onClick();
    await flushen();
    expect(posts.at(-1)).toMatchObject({ url: "/api/zahlungsstatus", body: { aktion: "anlegen", zweifaktor: "222222" } });
    expect(codeFeld().props.value).toBe("");

    // 3. status (inkl. Fehlerpfad -> Code trotzdem gelöscht)
    fehlerNaechster = true;
    setCode("333333");
    await knopf("→ Bezahlt").props.onClick();
    await flushen();
    expect(posts.at(-1)).toMatchObject({ url: "/api/zahlungsstatus", body: { aktion: "status", id: "r-1", status: "bezahlt", zweifaktor: "333333" } });
    expect(codeFeld().props.value).toBe("");

    // 4. verzug_pruefen
    setCode("444444");
    await knopf("Verzugsstufen prüfen").props.onClick();
    await flushen();
    expect(posts.at(-1)).toMatchObject({ url: "/api/zahlungsstatus", body: { aktion: "verzug_pruefen", zweifaktor: "444444" } });
    expect(codeFeld().props.value).toBe("");

    // 5. ruecklastschrift
    knopf("Rücklastschrift").props.onClick({ currentTarget: {} });
    await flushen();
    setCode("555555");
    await knopf("Rücklastschrift speichern").props.onClick();
    await flushen();
    expect(posts.at(-1)).toMatchObject({ url: "/api/zahlungsstatus/ruecklastschrift", body: { id: "r-1", zweifaktor: "555555" } });
    expect(codeFeld().props.value).toBe("");

    // Niemals in Storage gespeichert
    expect(ls._map.size).toBe(0);
    expect(ss._map.size).toBe(0);
  });

  it("BetreiberStammdatenKarte: sendet zweifaktor auf Top-Level (nicht in daten), validiert Pflicht und leert Code nach Erfolg/Fehler/Einklappen", async () => {
    const posts = [];
    let fehlschlagen = false;
    globalThis.fetch = vi.fn(async (_url, opt = {}) => {
      posts.push(JSON.parse(opt.body));
      if (fehlschlagen) {
        fehlschlagen = false;
        return jsonResponse({ fehler: "Falscher Code.", zweifaktor: "falsch" }, 401);
      }
      return jsonResponse({ ok: true, betreiberdaten: { firma: "Neu GmbH" } });
    });

    resetHooks();
    const props = { daten: { firma: "Alt GmbH" } };
    const rendere = () => {
      RT.i = 0;
      const baum = BetreiberStammdatenKarte(props);
      RT.wartend.splice(0).forEach((fn) => fn());
      return baum;
    };
    const toggleBtn = () => finde(rendere(), (n) => n.props.onClick && n.props["aria-expanded"] !== undefined)[0];
    const codeFeld = () => finde(rendere(), (n) => n.props["aria-label"] === "Zweiter Faktor für Betreiberstammdaten")[0];

    toggleBtn().props.onClick();
    expect(codeFeld()).toBeDefined();

    // Ohne Code kein Request
    await finde(rendere(), (n) => n.type === "form")[0].props.onSubmit({ preventDefault() {} });
    await flushen();
    expect(posts).toHaveLength(0);

    // Erfolg: zweifaktor nur oben, nie in daten, danach geleert
    codeFeld().props.onChange({ target: { value: "654321" } });
    await finde(rendere(), (n) => n.type === "form")[0].props.onSubmit({ preventDefault() {} });
    await flushen();
    expect(posts).toHaveLength(1);
    expect(posts[0].aktion).toBe("betreiberdaten");
    expect(posts[0].zweifaktor).toBe("654321");
    expect(posts[0].daten.zweifaktor).toBeUndefined();
    expect(codeFeld().props.value).toBe("");

    // Fehlerpfad: Code ebenfalls geleert
    fehlschlagen = true;
    codeFeld().props.onChange({ target: { value: "987654" } });
    await finde(rendere(), (n) => n.type === "form")[0].props.onSubmit({ preventDefault() {} });
    await flushen();
    expect(posts).toHaveLength(2);
    expect(posts[1].zweifaktor).toBe("987654");
    expect(codeFeld().props.value).toBe("");

    // Einklappen leert eingegebenen Code
    codeFeld().props.onChange({ target: { value: "121212" } });
    toggleBtn().props.onClick();
    toggleBtn().props.onClick();
    expect(codeFeld().props.value).toBe("");
    expect(ls._map.size).toBe(0);
    expect(ss._map.size).toBe(0);
  });
});

describe("W-B19 BetreiberKiLoeschkontrolle: 2FA-UI, Payload & Löschen nach Absenden", () => {
  it("validiert Pflicht, sendet zweifaktor bei Anfrage/Nachweis/Wiederfreigabe und leert Code danach", async () => {
    const sendeAnfrage = vi.fn(async () => ({ ok: true }));
    const sendeNachweis = vi.fn(async () => {
      throw Object.assign(new Error("Falscher Code."), { status: 401, zweifaktor: "falsch" });
    });
    const sendeWiederfreigabe = vi.fn(async () => ({ ok: true }));
    const ladeDaten = vi.fn(async () => daten);

    const daten = {
      ampel: "rot",
      zusammenfassung: { gesamt: 1, offen: 1, angefragt: 0, fehlgeschlagen: 0, tag6: 0, tag7Ueberfaellig: 0, bestaetigt: 0, pausierteScopes: 1, lesefehler: false },
      sperren: [{ scopeHash: "abcdef0123456789", nr: 3, klarnamenPausiert: true, grund: "manuell", aktualisiertAm: 1798000000000, offeneUeberfaellig: 0 }],
      vorgaenge: [{
        id: "v-1", scopeHash: "abcdef0123456789", vorgangsRef: "vg-1", anbieter: "ext", modell: "m1",
        fristTage: 7, fristAblaufAm: 1798000000000, loeschStatus: "offen", nachweisStatus: "ausstehend",
        eskalationStatus: "keine", nr: 2, abgeschlossen: false, tag6Warnung: false, tag7Ueberfaellig: false,
      }],
    };
    const props = {
      sitz: { rolle: "betreiber", zweifaktor: true },
      vorgabeDaten: daten,
      ladeDaten,
      sendeAnfrage,
      sendeNachweis,
      sendeWiederfreigabe,
    };

    resetHooks();
    const rendere = () => {
      RT.i = 0;
      const baum = BetreiberKiLoeschkontrolle(props);
      // BetreiberKiLoeschkontrolleAnsicht direkt auflösen, damit wir Eingaben/Buttons finden
      RT.wartend.splice(0).forEach((fn) => fn());
      return typeof baum.type === "function" ? baum.type(baum.props) : baum;
    };
    const codeFeld = () => finde(rendere(), (n) => n.props["aria-label"] === "Zweiter Faktor für KI-Löschkontrolle")[0];
    const knopf = (label) => finde(rendere(), (n) => n.props.onClick && textVon(n.props.children) === label)[0];

    // Ohne Code kein API-Aufruf
    await knopf("Löschanfrage dokumentieren").props.onClick();
    await flushen();
    expect(sendeAnfrage).not.toHaveBeenCalled();

    // 1. Anfrage
    codeFeld().props.onChange({ target: { value: "135791" } });
    await knopf("Löschanfrage dokumentieren").props.onClick();
    await flushen();
    expect(sendeAnfrage).toHaveBeenCalledWith({
      vorgangId: "v-1", erwarteteNr: 2, notizCode: "anfrage_gesendet", zweifaktor: "135791",
    });
    expect(codeFeld().props.value).toBe("");

    // 2. Nachweis (Fehlerpfad -> Code trotzdem geleert)
    knopf("Nachweis prüfen").props.onClick();
    finde(rendere(), (n) => n.props.placeholder === "z. B. nachweis-2026-12-001")[0]
      .props.onChange({ target: { value: "nachweis-001" } });
    codeFeld().props.onChange({ target: { value: "246802" } });
    await knopf("Nachweis OK bestätigen").props.onClick();
    await flushen();
    expect(sendeNachweis).toHaveBeenCalledWith({
      vorgangId: "v-1", erwarteteNr: 2, ergebnis: "geprueft_ok", nachweisRef: "nachweis-001", zweifaktor: "246802",
    });
    expect(codeFeld().props.value).toBe("");

    // 3. Wiederfreigabe
    knopf("Wiederfreigabe prüfen").props.onClick();
    finde(rendere(), (n) => n.props.placeholder === "z. B. loesch-2026-12-001")[0]
      .props.onChange({ target: { value: "loesch-001" } });
    finde(rendere(), (n) => n.type === "input" && n.props.type === "checkbox")[0]
      .props.onChange({ target: { checked: true } });
    codeFeld().props.onChange({ target: { value: "357913" } });
    await knopf("Wiederfreigabe verbindlich erteilen").props.onClick();
    await flushen();
    expect(sendeWiederfreigabe).toHaveBeenCalledWith({
      scopeHash: "abcdef0123456789", erwarteteNr: 3, nachweisRef: "loesch-001", bestaetigt: true, zweifaktor: "357913",
    });
    expect(codeFeld().props.value).toBe("");
  });
});

describe("W-B19 Hygiene: keine verbotenen Symbole, WR-4 503 & rabatte bestandLesenStreng", () => {
  it("keine literalen Häkchen/Kreuze in den geänderten UI-Dateien", () => {
    for (const datei of [
      "src/komponenten/zahlungsstatus-karte.jsx",
      "src/komponenten/betreiber-stammdaten-karte.jsx",
      "src/ansichten/betreiber-ki-loeschkontrolle.jsx",
      "src/speicher.js",
    ]) {
      const q = lies(datei);
      expect(q, datei).not.toMatch(/[✓✕]/);
    }
  });

  it("betreiber-wr4-status.mjs liefert 503 im catch-Zweig und rabatte.mjs nutzt bestandLesenStreng", () => {
    const wr4 = lies("server/funktionen/betreiber-wr4-status.mjs");
    expect(wr4).toMatch(/\}\s*catch\s*\{[\s\S]*?offeneFaelle:\s*null,\s*freigegebeneFaelle:\s*null,\s*\},\s*503\);/);
    const rab = lies("server/funktionen/rabatte.mjs");
    expect(rab).not.toMatch(/\bbestandLesen\(/);
    expect(rab).toContain("await bestandLesenStreng(store, raumName)");
  });
});
