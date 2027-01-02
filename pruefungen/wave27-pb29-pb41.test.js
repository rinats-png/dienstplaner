/* ==========================================================================
   W27 — PB-29 (Mitbestimmungs-Workflow Client/UI) & PB-41 (Kalender-Feed-Widerruf Warnung)

   - PB-29a: src/speicher.js (mitbestimmungLesen, mitbestimmungAktion) gegen Fetch-Attrappe
   - PB-29b: src/module/betriebsrat-sicht.js (erlaubteWorkflowAktionen, Hydration, 404-Stille,
             Fallback-Props, rollengerechte Crystal-1.5-Steuerelemente ohne jsdom via Hook-Ersatz)
   - PB-41:  server/lib/accounts.mjs (passwortSetzen, epocheErhoehen, accountSperren):
             bei kalenderFeeds.fehler > 0 PII-freie strukturierte Warnung, keine Rückgabeänderung
   ========================================================================== */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const RT = vi.hoisted(() => ({ slots: new Map(), pfad: "", idx: 0, effekte: [], idNr: 0 }));
vi.mock("react", async (original) => {
  const R = /** @type {any} */ (await original());
  const schluessel = () => `${RT.pfad}#${RT.idx++}`;
  const slot = (init) => {
    const k = schluessel();
    if (!RT.slots.has(k)) RT.slots.set(k, init());
    return RT.slots.get(k);
  };
  const useState = (init) => {
    const s = slot(() => ({ w: typeof init === "function" ? init() : init }));
    return [s.w, (x) => { s.w = typeof x === "function" ? x(s.w) : x; }];
  };
  const useCallback = (fn) => fn;
  const useId = () => slot(() => `mb-id-${++RT.idNr}`);
  const useEffect = (fn, deps) => {
    const s = slot(() => ({ deps: undefined, cleanup: undefined }));
    const gleich = Array.isArray(deps) && Array.isArray(s.deps)
      && deps.length === s.deps.length && deps.every((d, i) => Object.is(d, s.deps[i]));
    if (!gleich) {
      s.deps = deps;
      RT.effekte.push(() => {
        if (typeof s.cleanup === "function") s.cleanup();
        s.cleanup = fn();
      });
    }
  };
  return { ...R, useState, useCallback, useId, useEffect };
});

import { mitbestimmungLesen, mitbestimmungAktion } from "../src/speicher.js";
import { auswertungAn, auswertungSchalterSetzen } from "../src/lib/auswertung-schalter.js";
import { MitbestimmungsWorkflowSicht, erlaubteWorkflowAktionen } from "../src/module/betriebsrat-sicht.js";
import { gegenstandSnapshotHash, vorgangErstellen, workflowUebergang, auflageErfuellen } from "../server/lib/mitbestimmung-workflow.mjs";
import { accountAnlegen, passwortSetzen, epocheErhoehen, accountSperren, accountFeedsBeiEpocheWiderrufen, mitgliedschaftAnlegen } from "../server/lib/accounts.mjs";

const SNAP = { regel: "Ruhezeit 11h", stand: 1 };
const HASH = gegenstandSnapshotHash(SNAP);
const AM = "2026-12-10T09:00:00.000Z";
const HEUTE = "2026-12-22";
const LEITUNG_AKTEUR = { rolle: "leitung", person: "l1", einheit: "ALLE" };
const BR_AKTEUR = { rolle: "betriebsrat", person: "b1", einheit: "ALLE" };
const AN = { aktiviert: true };

function machVorgang({ id = "mb-1", ziel = "entwurf", geltungsbereich = "ALLE", auflagen = [], erfuellt = false, fristBis = "2026-12-31" } = {}) {
  let v = vorgangErstellen({ id, gegenstand: "regelwerk", titel: "Ruhezeitregel", geltungsbereich, snapshot: SNAP, fristBis, am: AM, akteur: LEITUNG_AKTEUR }, AN).vorgang;
  if (ziel === "entwurf") return v;
  v = workflowUebergang(v, { zielStatus: "vorgelegt", am: AM, akteur: LEITUNG_AKTEUR }, AN).vorgang;
  if (ziel === "vorgelegt") return v;
  v = workflowUebergang(v, { zielStatus: "stellungnahme", am: AM, akteur: BR_AKTEUR, aktuellerSnapshotHash: HASH }, AN).vorgang;
  if (ziel === "stellungnahme") return v;
  if (ziel === "mit_auflagen") {
    v = workflowUebergang(v, { zielStatus: "mit_auflagen", am: AM, akteur: BR_AKTEUR, aktuellerSnapshotHash: HASH, auflagen }, AN).vorgang;
    if (erfuellt && auflagen[0]) {
      v = auflageErfuellen(v, { auflageId: auflagen[0].id, nachweis: "Aushang erledigt", am: AM, akteur: LEITUNG_AKTEUR, aktuellerSnapshotHash: HASH }, AN).vorgang;
    }
    return v;
  }
  if (ziel === "zugestimmt" || ziel === "wirksam" || ziel === "widerrufen" || ziel === "abgelehnt") {
    v = workflowUebergang(v, { zielStatus: ziel === "abgelehnt" ? "abgelehnt" : "zugestimmt", am: AM, akteur: BR_AKTEUR, aktuellerSnapshotHash: HASH }, AN).vorgang;
    if (ziel === "wirksam" || ziel === "widerrufen") {
      v = workflowUebergang(v, { zielStatus: "wirksam", am: AM, akteur: BR_AKTEUR, aktuellerSnapshotHash: HASH }, AN).vorgang;
    }
    if (ziel === "widerrufen") {
      v = workflowUebergang(v, { zielStatus: "widerrufen", am: AM, akteur: BR_AKTEUR, aktuellerSnapshotHash: HASH }, AN).vorgang;
    }
  }
  return v;
}

const jsonAntwort = (body, status = 200, extraHeaders = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json", ...extraHeaders },
});

function erweitere(el, pfad = "root") {
  if (!el || typeof el !== "object") return el;
  if (Array.isArray(el)) return el.map((x, i) => erweitere(x, `${pfad}[${i}]`));
  if (typeof el.type === "function") {
    RT.pfad = `${pfad}:${el.key ?? el.type.name}`;
    RT.idx = 0;
    return erweitere(el.type(el.props || {}), RT.pfad);
  }
  const ch = el.props && el.props.children;
  if (ch === undefined) return el;
  return { ...el, props: { ...el.props, children: erweitere(ch, `${pfad}>${String(el.type)}`) } };
}

const findeAlle = (n, praedikat, aus = []) => {
  if (!n || typeof n !== "object") return aus;
  if (Array.isArray(n)) { n.forEach((x) => findeAlle(x, praedikat, aus)); return aus; }
  if (n.type && typeof n.type === "string" && praedikat(n)) aus.push(n);
  if (n.props && n.props.children !== undefined) findeAlle(n.props.children, praedikat, aus);
  return aus;
};
const textVon = (n) => (Array.isArray(n) ? n.map(textVon).join("") : typeof n === "string" || typeof n === "number" ? String(n) : n && n.props ? textVon(n.props.children) : "");
const spuele = async (runden = 4) => { for (let i = 0; i < runden; i++) await new Promise((r) => setTimeout(r, 0)); };

function baueSicht(props) {
  RT.slots = new Map();
  RT.effekte = [];
  RT.idNr = 0;
  const rendere = () => {
    const baum = erweitere({ type: MitbestimmungsWorkflowSicht, props, key: "sicht" }, "wurzel");
    const effekte = RT.effekte.splice(0);
    effekte.forEach((f) => f());
    return baum;
  };
  return {
    rendere,
    knoepfe: (baum) => findeAlle(baum, (n) => n.type === "button"),
    eingaben: (baum) => findeAlle(baum, (n) => ["input", "select", "textarea"].includes(n.type)),
    knopf: (baum, label) => findeAlle(baum, (n) => n.type === "button" && textVon(n.props.children) === label)[0],
  };
}

function speicherAttrappe(fehlerSchluessel = null, geheimnis = "") {
  const daten = new Map();
  return {
    daten,
    get: async (k) => {
      if (fehlerSchluessel && k.startsWith(fehlerSchluessel)) throw new Error(`Ablagefehler ${geheimnis}`);
      return daten.has(k) ? structuredClone(daten.get(k)) : null;
    },
    setJSON: async (k, v) => { daten.set(k, structuredClone(v)); },
    delete: async (k) => {
      if (fehlerSchluessel && k.startsWith(fehlerSchluessel)) throw new Error(`Loeschfehler ${geheimnis}`);
      daten.delete(k);
    },
    list: async ({ prefix = "" } = {}) => ({
      blobs: [...daten.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })),
    }),
  };
}

beforeEach(() => {
  vi.unstubAllGlobals();
  auswertungSchalterSetzen(null);
  delete process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  auswertungSchalterSetzen(null);
  delete process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW;
});

describe("PB-29a src/speicher.js: mitbestimmungLesen & mitbestimmungAktion", () => {
  it("liefert bei 404 (Schalter aus) fail-closed { aktiv: false, vorgaenge: [] } und verwirft den Rumpf", async () => {
    const fetchMock = vi.fn(async () => jsonAntwort({ fehler: "Gibt es nicht." }, 404));
    vi.stubGlobal("fetch", fetchMock);

    const r = await mitbestimmungLesen();
    expect(r).toEqual({ aktiv: false, vorgaenge: [] });
    expect(fetchMock).toHaveBeenCalledWith("/api/mitbestimmung", expect.objectContaining({
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    }));
  });

  it("lädt bei 200 die Vorgänge, weist Offline-Cache und 403/503 sauber zurück", async () => {
    const v = machVorgang({ ziel: "vorgelegt" });
    vi.stubGlobal("fetch", vi.fn(async () => jsonAntwort({ vorgaenge: [v] }, 200)));
    expect(await mitbestimmungLesen()).toEqual({ aktiv: true, vorgaenge: [v] });

    vi.stubGlobal("fetch", vi.fn(async () => jsonAntwort({ vorgaenge: [v] }, 200, { "x-centric-offline": "ja" })));
    await expect(mitbestimmungLesen()).rejects.toMatchObject({ status: 0, offline: true });

    vi.stubGlobal("fetch", vi.fn(async () => jsonAntwort({ fehler: "Keine Berechtigung.", code: "VERBOTEN" }, 403)));
    await expect(mitbestimmungLesen()).rejects.toMatchObject({ status: 403, code: "VERBOTEN" });

    vi.stubGlobal("fetch", vi.fn(async () => jsonAntwort({ fehler: "Ablage beschädigt", code: "ABLAGE_BESCHAEDIGT" }, 503)));
    await expect(mitbestimmungLesen()).rejects.toMatchObject({ status: 503, code: "ABLAGE_BESCHAEDIGT" });

    vi.stubGlobal("fetch", vi.fn(async () => jsonAntwort({ fehler: "Sitzung abgelaufen." }, 401)));
    await expect(mitbestimmungLesen()).rejects.toMatchObject({ status: 401 });

    vi.stubGlobal("fetch", vi.fn(async () => new Response("kein-json{{{", { status: 200, headers: { "content-type": "application/json" } })));
    await expect(mitbestimmungLesen()).rejects.toMatchObject({ status: 200 });
  });

  it("sendet POST-Aktionen mit credentials, lehnt ungültige Rümpfe ab und reicht 404/409-Codes durch", async () => {
    await expect(mitbestimmungAktion(null)).rejects.toMatchObject({ status: 400, code: "ANGABEN" });

    const v = machVorgang();
    const fetchMock = vi.fn(async () => jsonAntwort({ ok: true, vorgang: v }, 200));
    vi.stubGlobal("fetch", fetchMock);
    const erg = await mitbestimmungAktion({ aktion: "anlegen", gegenstand: "regelwerk", titel: "Ruhezeitregel", geltungsbereich: "ALLE", snapshot: SNAP });
    expect(erg).toEqual({ ok: true, vorgang: v });
    expect(fetchMock).toHaveBeenCalledWith("/api/mitbestimmung", expect.objectContaining({
      method: "POST",
      credentials: "same-origin",
    }));

    vi.stubGlobal("fetch", vi.fn(async () => jsonAntwort({ fehler: "Gibt es nicht." }, 404)));
    await expect(mitbestimmungAktion({ aktion: "uebergang", id: "mb-1", zielStatus: "vorgelegt" })).rejects.toMatchObject({ status: 404 });

    vi.stubGlobal("fetch", vi.fn(async () => jsonAntwort({ fehler: "Drift", code: "HASH_DRIFT" }, 409)));
    await expect(mitbestimmungAktion({ aktion: "uebergang", id: "mb-1", zielStatus: "zugestimmt", aktuellerSnapshotHash: "a".repeat(64) }))
      .rejects.toMatchObject({ status: 409, code: "HASH_DRIFT" });

    vi.stubGlobal("fetch", vi.fn(async () => jsonAntwort({ ok: true, vorgang: [v] }, 200)));
    await expect(mitbestimmungAktion({ aktion: "anlegen", gegenstand: "regelwerk", titel: "Ruhezeitregel", geltungsbereich: "ALLE", snapshot: SNAP }))
      .rejects.toMatchObject({ status: 200 });
  });
});

describe("PB-29b src/module/betriebsrat-sicht.js: Rollenmatrix & Hydration", () => {
  it("erlaubteWorkflowAktionen trennt Leitung, Vertretung, Planung, Demo und unklare Geltung fail-closed", () => {
    const entwurf = machVorgang({ ziel: "entwurf" });
    const vorgelegt = machVorgang({ ziel: "vorgelegt" });
    const stellungnahme = machVorgang({ ziel: "stellungnahme" });
    const mitAuflagenOffen = machVorgang({ ziel: "mit_auflagen", auflagen: [{ id: "A1", text: "Aushang" }] });
    const fremd = machVorgang({ ziel: "vorgelegt", geltungsbereich: "einheit:e2" });
    const defekt = { ...vorgelegt, titel: "Manipuliert", snapshotHash: "b".repeat(64) };

    const leitung = { rolle: "kunde", zugangRolle: "leitung", person: { id: "l1" }, mandant: { id: "m1" } };
    const planer = { rolle: "kunde", zugangRolle: "planer", person: { id: "p1" }, mandant: { id: "m1" } };
    const br = { rolle: "kunde", zugangRolle: "betriebsrat", person: { id: "b1" }, mandant: { id: "m1" } };
    const brAlle = { rolle: "kunde", zugangRolle: "betriebsrat", person: { id: "b1" }, mandant: { id: "m1", sichtGeltung: { einheit: "ALLE" } } };
    const brSitzAlle = { rolle: "kunde", zugangRolle: "betriebsrat", person: { id: "b1" }, mandant: { id: "m1" }, einheit: "ALLE" };
    const brSitzE1 = { rolle: "kunde", zugangRolle: "betriebsrat", person: { id: "b1" }, mandant: { id: "m1" }, einheit: "e1" };
    const brE1 = { rolle: "kunde", zugangRolle: "betriebsrat", person: { id: "b1" }, mandant: { id: "m1", sichtGeltung: { einheit: "e1" } } };
    const brUnklar = { rolle: "kunde", zugangRolle: "betriebsrat", person: { id: "b1" }, einheit: "ALLE", mandant: { id: "m1", sichtGeltung: { einheit: null } } };
    const demo = { ...leitung, demo: true };
    const eigen = machVorgang({ ziel: "vorgelegt", geltungsbereich: "einheit:e1" });

    expect(erlaubteWorkflowAktionen(entwurf, null)).toEqual({ anlegen: false, uebergaenge: [], auflagenErfuellen: false });
    expect(erlaubteWorkflowAktionen(entwurf, demo)).toEqual({ anlegen: false, uebergaenge: [], auflagenErfuellen: false });
    expect(erlaubteWorkflowAktionen(entwurf, planer)).toEqual({ anlegen: false, uebergaenge: [], auflagenErfuellen: false });
    expect(erlaubteWorkflowAktionen(vorgelegt, br)).toEqual({ anlegen: false, uebergaenge: [], auflagenErfuellen: false });
    expect(erlaubteWorkflowAktionen(stellungnahme, br)).toEqual({ anlegen: false, uebergaenge: [], auflagenErfuellen: false });
    expect(erlaubteWorkflowAktionen(mitAuflagenOffen, br)).toEqual({ anlegen: false, uebergaenge: [], auflagenErfuellen: false });
    expect(erlaubteWorkflowAktionen(vorgelegt, brUnklar)).toEqual({ anlegen: false, uebergaenge: [], auflagenErfuellen: false });
    expect(erlaubteWorkflowAktionen(fremd, brE1)).toEqual({ anlegen: false, uebergaenge: [], auflagenErfuellen: false });
    expect(erlaubteWorkflowAktionen(defekt, brAlle)).toEqual({ anlegen: false, uebergaenge: [], auflagenErfuellen: false });

    expect(erlaubteWorkflowAktionen(null, leitung)).toEqual({ anlegen: true, uebergaenge: [], auflagenErfuellen: false });
    expect(erlaubteWorkflowAktionen(entwurf, leitung)).toEqual({ anlegen: true, uebergaenge: ["vorgelegt"], auflagenErfuellen: false });
    expect(erlaubteWorkflowAktionen(stellungnahme, leitung)).toEqual({ anlegen: true, uebergaenge: [], auflagenErfuellen: false });
    expect(erlaubteWorkflowAktionen(mitAuflagenOffen, leitung)).toEqual({ anlegen: true, uebergaenge: [], auflagenErfuellen: true });

    expect(erlaubteWorkflowAktionen(entwurf, brAlle)).toEqual({ anlegen: false, uebergaenge: [], auflagenErfuellen: false });
    expect(erlaubteWorkflowAktionen(vorgelegt, brAlle)).toEqual({ anlegen: false, uebergaenge: ["stellungnahme"], auflagenErfuellen: false });
    expect(erlaubteWorkflowAktionen(stellungnahme, brAlle)).toEqual({ anlegen: false, uebergaenge: ["zugestimmt", "mit_auflagen", "abgelehnt"], auflagenErfuellen: false });
    expect(erlaubteWorkflowAktionen(mitAuflagenOffen, brAlle)).toEqual({ anlegen: false, uebergaenge: ["wirksam", "widerrufen"], auflagenErfuellen: false });
    expect(erlaubteWorkflowAktionen(vorgelegt, brSitzAlle)).toEqual({ anlegen: false, uebergaenge: ["stellungnahme"], auflagenErfuellen: false });
    expect(erlaubteWorkflowAktionen(eigen, brE1)).toEqual({ anlegen: false, uebergaenge: ["stellungnahme"], auflagenErfuellen: false });
    expect(erlaubteWorkflowAktionen(eigen, brSitzE1)).toEqual({ anlegen: false, uebergaenge: ["stellungnahme"], auflagenErfuellen: false });
  });

  it("fragt /api/mitbestimmung bei abgeschaltetem Schalter nie ab; auswertungSchalter bleibt fail-closed; Fallback-Props bleiben ohne Steuerelemente lesbar", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchMock = vi.fn(async () => jsonAntwort({ fehler: "Gibt es nicht." }, 404));
    vi.stubGlobal("fetch", fetchMock);

    // 1. Nicht-boolesche Werte in auswertungSchalterSetzen bleiben fail-closed (false)
    for (const wert of ["true", 1, {}, [], null, undefined, false]) {
      auswertungSchalterSetzen({ mitbestimmungWorkflow: wert });
      expect(auswertungAn("mitbestimmungWorkflow"), String(wert)).toBe(false);
    }

    // 2. Dunkler Schalter AUS -> gibt null zurück und ruft fetch() überhaupt nicht auf (0 HTTP-404, 0 Konsolenfehler)
    const sitzBr = { rolle: "kunde", zugangRolle: "betriebsrat", person: { id: "b1" }, mandant: { id: "m1" } };
    const s1 = baueSicht({ m: { id: "m1" }, sitz: sitzBr, heute: HEUTE });
    expect(s1.rendere()).toBeNull();
    await spuele();
    expect(s1.rendere()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(errSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();

    // 3. Explizites sichtMitbestimmungWorkflow: true bei nachträglichem 404 bleibt still; Fallback-Props bleiben nur lesend
    const fallback = machVorgang({ ziel: "vorgelegt" });
    const s2 = baueSicht({ m: { id: "m1", sichtMitbestimmungWorkflow: true, mitbestimmungsVorgaenge: [fallback] }, sitz: sitzBr, heute: HEUTE });
    s2.rendere();
    await spuele();
    const baum = s2.rendere();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(textVon(baum)).toContain("Ruhezeitregel");
    expect(s2.knoepfe(baum)).toHaveLength(0);
    expect(s2.eingaben(baum)).toHaveLength(0);
    expect(errSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("hydriert für Leitung (Anlegen + Vorlegen), Betriebsrat (Entscheidung + Auflagen-Sperre) und Planung (nur lesen)", async () => {
    auswertungSchalterSetzen({ mitbestimmungWorkflow: true });
    expect(auswertungAn("mitbestimmungWorkflow")).toBe(true);
    const entwurf = machVorgang({ id: "mb-10", ziel: "entwurf" });
    const vorgelegt = machVorgang({ id: "mb-10", ziel: "vorgelegt" });
    let bestand = [entwurf];
    const fetchMock = vi.fn(async (_url, init = {}) => {
      if (init.method === "POST") {
        const body = JSON.parse(String(init.body));
        if (body.aktion === "uebergang" && body.zielStatus === "vorgelegt") {
          bestand = [vorgelegt];
          return jsonAntwort({ ok: true, vorgang: vorgelegt }, 200);
        }
        return jsonAntwort({ ok: false, fehler: "Unerwartet" }, 422);
      }
      return jsonAntwort({ vorgaenge: bestand }, 200);
    });
    vi.stubGlobal("fetch", fetchMock);

    const leitung = {
      rolle: "kunde",
      zugangRolle: "leitung",
      person: { id: "l1" },
      mandant: { id: "m1", einheiten: [{ id: "e1", name: "Station 1" }, { id: "ALLE", name: "Reserviert" }, { id: "a:b", name: "Ungültig" }] },
    };
    const sl = baueSicht({ m: leitung.mandant, sitz: leitung, heute: HEUTE });
    sl.rendere();
    await spuele();
    let baum = sl.rendere();
    expect(sl.knopf(baum, "Entwurf anlegen")).toBeTruthy();
    expect(sl.knopf(baum, "Vorlegen")).toBeTruthy();
    expect(sl.knopf(baum, "Zustimmen")).toBeUndefined();
    const geltungsOptionen = findeAlle(baum, (n) => n.type === "option" && typeof n.props.value === "string" && n.props.value.startsWith("einheit:"));
    expect(geltungsOptionen.map((o) => o.props.value)).toEqual(["einheit:e1"]);

    await sl.knopf(baum, "Vorlegen").props.onClick();
    await spuele(6);
    baum = sl.rendere();
    expect(fetchMock).toHaveBeenCalledWith("/api/mitbestimmung", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ aktion: "uebergang", id: "mb-10", zielStatus: "vorgelegt" }),
    }));
    expect(textVon(baum)).toContain("Änderung gespeichert.");
    expect(sl.knopf(baum, "Vorlegen")).toBeUndefined();

    // Betriebsrat ohne Geltung bleibt fail-closed ohne Aktionen
    const mitAuflage = machVorgang({ id: "mb-20", ziel: "mit_auflagen", auflagen: [{ id: "A1", text: "Aushang 14 Tage" }], erfuellt: false });
    vi.stubGlobal("fetch", vi.fn(async () => jsonAntwort({ vorgaenge: [mitAuflage] }, 200)));
    const brOhne = { rolle: "kunde", zugangRolle: "betriebsrat", person: { id: "b1" }, mandant: { id: "m1" } };
    const sbo = baueSicht({ m: brOhne.mandant, sitz: brOhne, heute: HEUTE });
    sbo.rendere();
    await spuele();
    baum = sbo.rendere();
    expect(sbo.knoepfe(baum)).toHaveLength(0);
    expect(sbo.eingaben(baum)).toHaveLength(0);

    // Betriebsrat mit expliziter Geltung: offene Auflage sperrt „Wirksam setzen“; kein Anlegen-Formular
    const br = { rolle: "kunde", zugangRolle: "betriebsrat", person: { id: "b1" }, mandant: { id: "m1", sichtGeltung: { einheit: "ALLE" } } };
    const sb = baueSicht({ m: br.mandant, sitz: br, heute: HEUTE });
    sb.rendere();
    await spuele();
    baum = sb.rendere();
    expect(sb.knopf(baum, "Entwurf anlegen")).toBeUndefined();
    expect(sb.knopf(baum, "Wirksam setzen").props.disabled).toBe(true);
    expect(sb.knopf(baum, "Widerrufen").props.disabled).toBe(false);

    // Planung: sieht Vorgänge, aber keine Schreibkontrollen
    const planer = { rolle: "kunde", zugangRolle: "planer", person: { id: "p1" }, mandant: { id: "m1" } };
    const sp = baueSicht({ m: planer.mandant, sitz: planer, heute: HEUTE });
    sp.rendere();
    await spuele();
    baum = sp.rendere();
    expect(textVon(baum)).toContain("Ruhezeitregel");
    expect(sp.knoepfe(baum)).toHaveLength(0);
    expect(sp.eingaben(baum)).toHaveLength(0);
  });

  it("setzt Serverzustand bei sitzSchluessel-Wechsel, leerem sitz, aktiviert=false und nachträglichem aktiv:false sauber zurück", async () => {
    auswertungSchalterSetzen({ mitbestimmungWorkflow: true });
    const vM1 = machVorgang({ id: "mb-m1", ziel: "entwurf" });
    let modus = "m1";
    const fetchMock = vi.fn(async (_url, init = {}) => {
      if (init.method === "POST") {
        modus = "aus";
        return jsonAntwort({ ok: true, vorgang: machVorgang({ id: "mb-m1", ziel: "vorgelegt" }) }, 200);
      }
      if (modus === "m1") return jsonAntwort({ vorgaenge: [vM1] }, 200);
      if (modus === "fehler") return jsonAntwort({ fehler: "Störung" }, 500);
      return jsonAntwort({ fehler: "Aus" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    const leitungM1 = { rolle: "kunde", zugangRolle: "leitung", person: { id: "l1" }, mandant: { id: "m1" } };
    const brM2 = { rolle: "kunde", zugangRolle: "betriebsrat", person: { id: "b2" }, mandant: { id: "m2", sichtGeltung: { einheit: "e1" } } };
    const brM2E2 = { rolle: "kunde", zugangRolle: "betriebsrat", person: { id: "b2" }, mandant: { id: "m2", sichtGeltung: { einheit: "e2" } } };
    const props = { m: leitungM1.mandant, sitz: leitungM1, heute: HEUTE };
    const s = baueSicht(props);
    s.rendere();
    await spuele();
    let baum = s.rendere();
    expect(textVon(baum)).toContain("Ruhezeitregel");

    // 1. Rollen-/Mandantenwechsel: sofort keine Altdaten, nach Fehler weiterhin ohne Altdaten/Steuerelemente
    modus = "fehler";
    props.sitz = brM2;
    props.m = brM2.mandant;
    const wechselBaum = s.rendere();
    expect(textVon(wechselBaum)).not.toContain("Ruhezeitregel");
    expect(s.knoepfe(wechselBaum)).toHaveLength(0);
    await spuele();
    const fehlerBaum = s.rendere();
    expect(textVon(fehlerBaum)).not.toContain("Ruhezeitregel");
    expect(s.knoepfe(fehlerBaum)).toHaveLength(0);

    // 2. Geltungswechsel (gleiche Rolle/Mandant/Person, andere sichtGeltung.einheit) lädt neu
    const aufrufeVorher = fetchMock.mock.calls.length;
    props.sitz = brM2E2;
    props.m = brM2E2.mandant;
    s.rendere();
    await spuele();
    expect(fetchMock.mock.calls.length).toBe(aufrufeVorher + 1);

    // 3. Neu laden für m1, dann sitz entfernen (!sitzSchluessel) -> sofort keine Altdaten/Steuerelemente
    modus = "m1";
    props.sitz = leitungM1;
    props.m = leitungM1.mandant;
    s.rendere();
    await spuele();
    expect(textVon(s.rendere())).toContain("Ruhezeitregel");
    props.sitz = null;
    const ohneSitz1 = s.rendere();
    expect(textVon(ohneSitz1)).not.toContain("Ruhezeitregel");
    expect(s.knoepfe(ohneSitz1)).toHaveLength(0);
    await spuele();
    const ohneSitz2 = s.rendere();
    expect(textVon(ohneSitz2)).not.toContain("Ruhezeitregel");
    expect(s.knoepfe(ohneSitz2)).toHaveLength(0);

    // 4. Neu laden für m1, dann aktiviert=false -> sofort null und kein Rückfall auf Altdaten
    props.sitz = leitungM1;
    props.m = leitungM1.mandant;
    s.rendere();
    await spuele();
    expect(textVon(s.rendere())).toContain("Ruhezeitregel");
    props.aktiviert = false;
    expect(s.rendere()).toBeNull();
    await spuele();
    expect(s.rendere()).toBeNull();

    // 5. POST gelingt, direkt anschließendes ladeServer() liefert 404 (aktiv: false) -> kein „Änderung gespeichert.“
    delete props.aktiviert;
    const s2 = baueSicht({ m: leitungM1.mandant, sitz: leitungM1, heute: HEUTE, aktiviert: true });
    s2.rendere();
    await spuele();
    baum = s2.rendere();
    await s2.knopf(baum, "Vorlegen").props.onClick();
    await spuele(6);
    baum = s2.rendere();
    expect(textVon(baum)).not.toContain("Änderung gespeichert.");
    expect(textVon(baum)).not.toContain("Ruhezeitregel");
  });
});

describe("PB-41 server/lib/accounts.mjs: PII-freie Warnung bei kalenderFeeds.fehler > 0", () => {
  it("protokolliert bei passwortSetzen, epocheErhoehen und accountSperren ohne PII/Token/URL und bricht keinen Ablauf", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const email = "opfer@example.test";
    const geheimUrl = "https://kalender.example.test/ics/SECRET_TOKEN_999";
    const store = speicherAttrappe("feedperson:", geheimUrl);

    const angelegt = await accountAnlegen(store, { email });
    expect(angelegt.ok).toBe(true);
    const id = angelegt.account.id;
    const ms = await mitgliedschaftAnlegen(store, { accountId: id, raum: "raum-1", mandantId: "m1", person: "p1", rolle: "mitarbeiter", status: "aktiv" });
    expect(ms.ok).toBe(true);

    // Erstes Passwort (vorher null): noch kein Feed-Widerruf, keine Warnung
    const erst = await passwortSetzen(store, id, "s1$erster-wert");
    expect(erst.ok).toBe(true);
    expect(erst.kalenderFeeds).toBeUndefined();
    expect(warnSpy).not.toHaveBeenCalled();

    // Passwortwechsel: Fehler beim Feed-Löschen -> Ablauf ok, Rückgabe unverändert, PII-freie JSON-Warnung
    const pw2 = await passwortSetzen(store, id, "s1$zweiter-wert");
    expect(pw2.ok).toBe(true);
    expect(pw2.kalenderFeeds).toEqual({ widerrufen: 0, fehler: 1 });
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const w1 = JSON.parse(String(warnSpy.mock.calls[0][0]));
    expect(w1).toEqual({ ereignis: "kalender_feed_widerruf_fehler", anlass: "passwort-geaendert", widerrufen: 0, fehler: 1 });

    // Sicherheitsreset (epocheErhoehen)
    const ep = await epocheErhoehen(store, id);
    expect(ep.ok).toBe(true);
    expect(ep.kalenderFeeds).toEqual({ widerrufen: 0, fehler: 1 });
    expect(warnSpy).toHaveBeenCalledTimes(2);
    const w2 = JSON.parse(String(warnSpy.mock.calls[1][0]));
    expect(w2).toEqual({ ereignis: "kalender_feed_widerruf_fehler", anlass: "sicherheitsreset", widerrufen: 0, fehler: 1 });

    // Kontosperre (accountSperren): Rückgabeform unverändert (ohne kalenderFeeds), PII-freie Warnung
    const sp = await accountSperren(store, id);
    expect(sp.ok).toBe(true);
    expect(sp.kalenderFeeds).toBeUndefined();
    expect(warnSpy).toHaveBeenCalledTimes(3);
    const w3 = JSON.parse(String(warnSpy.mock.calls[2][0]));
    expect(w3).toEqual({ ereignis: "kalender_feed_widerruf_fehler", anlass: "konto-gesperrt", widerrufen: 0, fehler: 1 });

    // W18-05: gemeinsamer Helfer für direkte Epochenerhöhungen (accountanmeldung / betreiber-wiedererteilung)
    const fw = await accountFeedsBeiEpocheWiderrufen(store, id, "zweifaktor-gewechselt");
    expect(fw).toEqual({ widerrufen: 0, fehler: 1 });
    expect(warnSpy).toHaveBeenCalledTimes(4);
    const w4 = JSON.parse(String(warnSpy.mock.calls[3][0]));
    expect(w4).toEqual({ ereignis: "kalender_feed_widerruf_fehler", anlass: "zweifaktor-gewechselt", widerrufen: 0, fehler: 1 });

    const alleLogs = warnSpy.mock.calls.map((c) => String(c[0])).join("\n");
    expect(alleLogs).not.toContain(email);
    expect(alleLogs).not.toContain(id);
    expect(alleLogs).not.toContain("SECRET_TOKEN_999");
    expect(alleLogs).not.toContain("kalender.example.test");

    // Gutfall (fehler: 0): keine Warnung
    warnSpy.mockClear();
    const okStore = speicherAttrappe();
    const okKonto = await accountAnlegen(okStore, { email: "sauber@example.test" });
    await passwortSetzen(okStore, okKonto.account.id, "s1$eins");
    const okPw2 = await passwortSetzen(okStore, okKonto.account.id, "s1$zwei");
    expect(okPw2.kalenderFeeds).toEqual({ widerrufen: 0, fehler: 0 });
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
