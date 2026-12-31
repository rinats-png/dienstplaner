/* ==========================================================================
   W31-W12 — Fresh-Factor & explizite Betreiber-2FA-Härtung (Follow-up zu W12b)

   Prüft:
   1. server/funktionen/rueckmeldung.mjs: Betreibersitzung ohne zweifaktor: true
      wird unter aktiver 2FA-Pflicht bei GET und POST mit 401 abgewiesen und
      beendet (Folgeaufruf ebenfalls 401).
   2. server/funktionen/tarifwechsel.mjs:
      - Betreibersitzung ohne zweifaktor: true wird einmalig mit sitzungBeenden
        beendet (401 zweifaktor: "neu-anmelden", kein toter Doppelzweig).
      - POST /api/tarifwechsel/vormerken & /zuruecknehmen verlangen für Betreiber
        einen frischen TOTP-Code (betreiberFaktorFrisch):
          * fehlender Code -> 401 (erforderlich), Zustand unverändert
          * falscher Code -> 401 (falsch), Zustand unverändert
          * gültiger frischer Code -> 200, Zustand geändert
          * wiederverwendeter Code -> 401 (Replay-Schutz)
          * fehlender eingerichteter Faktor bei Pflicht -> 403 (einrichten)
          * ungültige Eingabe (422) verbraucht keinen gültigen Code
      - Kundenrolle (leitung) bleibt auf /vormerken und /zuruecknehmen ohne
        Betreiber-TOTP-Code nutzbar.
   3. src/komponenten/tarifwechsel-karte.jsx: Betreiber sendet eingegebenen
      zweifaktor-Code bei vormerken & zuruecknehmen mit und leert ihn danach.

   Ausschließlich synthetische Testdaten (0 echte Konten, 0 VPS-Zugriff).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import React from "react";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const RAUM = "w31-fresh-a";
const MANDANT_ID = "m-fresh";

let wurzel, zustand, store, B, sitzungAnlegen, ZF, BZ;
let twHandler, twBehandeln, rmHandler;
let btMitFaktorToken, btOhneFaktorToken, btNo2faTwToken, btNo2faRmGetToken, btNo2faRmPostToken, ltToken;
let codeFuerBt;
let nr = 0;

function mandant() {
  return {
    id: MANDANT_ID,
    name: "Fresh Testbetrieb",
    branche: "pflege",
    tarif: "basis",
    preisversion: "2026-12-19",
    standorte: [{ id: "s1", name: "S1" }],
    einheiten: [{ id: "e1", name: "E1", versatz: 0, standortId: "s1" }],
    personen: [
      {
        id: `${MANDANT_ID}-l1`,
        vorname: "Test",
        nachname: "Leitung",
        rolle: "leitung",
        einheitId: "e1",
        status: "aktiv",
        eintritt: "2025-01-01",
        zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
        wochenstunden: 40,
      },
    ],
    plan: {},
    schichtmodelle: [],
  };
}

async function call(handler, pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.31.${Math.floor(nr / 250) % 250}.${(nr % 250) + 1}`,
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
  if (methode !== "GET" && rumpf !== undefined) headers["content-type"] = "application/json";
  const res = await handler(
    new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers,
      ...(methode === "GET" || rumpf === undefined ? {} : { body: JSON.stringify(rumpf) }),
    }),
    {},
  );
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { json = {}; }
  return { status: res.status, json, text };
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w31-fresh-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w31-fresh-z-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w31-freshfactor-0123456789abcdef";
  process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = "1";
  delete process.env.CENTRIC_QA_MODUS;
  delete process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG;

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  const K = await import("../server/lib/konten.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");

  const twMod = await import("../server/funktionen/tarifwechsel.mjs");
  twHandler = twMod.default;
  twBehandeln = twMod.tarifwechselBehandeln;
  rmHandler = (await import("../server/funktionen/rueckmeldung.mjs")).default;

  await B.bestandSchreiben(store, RAUM, { mandanten: [mandant()] }, { durch: "Setup" });

  vi.useFakeTimers({ toFake: ["Date"] });
  const btSchluessel = "w31-bt-mit-faktor";
  await K.kontoSchreiben(store, btSchluessel, {
    bestand: null, name: "Betreiber Mit Faktor", rolle: "betreiber", person: null, betrieb: null, mandantId: null,
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  const fid = BZ.betreiberZweifaktorId(btSchluessel);
  const ein = await ZF.zweifaktorBeginnen(store, fid, { name: "Betreiber Mit Faktor" });
  const geheim = ZF.base32Dekodieren(ein.geheimnis);
  let ms = Date.now();
  await ZF.zweifaktorBestaetigen(store, fid, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
  codeFuerBt = () => {
    ms += 30_000;
    vi.setSystemTime(new Date(ms));
    return ZF.hotp(geheim, ZF.schrittZu(ms));
  };

  const btOhneSchluessel = "w31-bt-ohne-faktor";
  await K.kontoSchreiben(store, btOhneSchluessel, {
    bestand: null, name: "Betreiber Ohne Faktor", rolle: "betreiber", person: null, betrieb: null, mandantId: null,
    angelegt: "2026-01-01T00:00:00.000Z",
  });

  btMitFaktorToken = (await sitzungAnlegen({
    bestand: null, name: "Betreiber Mit Faktor", rolle: "betreiber", person: null, betrieb: null, mandantId: null,
    einheit: null, konto: btSchluessel, zweifaktor: true,
  }, 3600_000)).token;

  btOhneFaktorToken = (await sitzungAnlegen({
    bestand: null, name: "Betreiber Ohne Faktor", rolle: "betreiber", person: null, betrieb: null, mandantId: null,
    einheit: null, konto: btOhneSchluessel, zweifaktor: true,
  }, 3600_000)).token;

  btNo2faTwToken = (await sitzungAnlegen({
    bestand: null, name: "Betreiber Ohne 2FA TW", rolle: "betreiber", person: null, betrieb: null, mandantId: null,
    einheit: null, konto: btSchluessel, zweifaktor: false,
  }, 3600_000)).token;

  btNo2faRmGetToken = (await sitzungAnlegen({
    bestand: null, name: "Betreiber Ohne 2FA RM GET", rolle: "betreiber", person: null, betrieb: null, mandantId: null,
    einheit: null, konto: btSchluessel, zweifaktor: false,
  }, 3600_000)).token;

  btNo2faRmPostToken = (await sitzungAnlegen({
    bestand: null, name: "Betreiber Ohne 2FA RM POST", rolle: "betreiber", person: null, betrieb: null, mandantId: null,
    einheit: null, konto: btSchluessel, zweifaktor: false,
  }, 3600_000)).token;

  ltToken = (await sitzungAnlegen({
    bestand: RAUM, name: "Leitung", rolle: "leitung", person: `${MANDANT_ID}-l1`, betrieb: 0, mandantId: MANDANT_ID,
    einheit: "e1", konto: "w31-lt", zweifaktor: true,
  }, 3600_000)).token;
}, 60000);

afterEach(() => {
  process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = "1";
});

afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  await rm(wurzel, { recursive: true, force: true }).catch(() => {});
  await rm(zustand, { recursive: true, force: true }).catch(() => {});
});

describe("W31-W12: explizite Betreiber-2FA & betreiberFaktorFrisch", () => {
  it("rueckmeldung: weist Betreibersitzung ohne 2FA bei GET und POST mit 401 ab und beendet sie", async () => {
    const g1 = await call(rmHandler, "/api/rueckmeldungen", { token: btNo2faRmGetToken });
    expect(g1.status).toBe(401);
    delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
    const g2 = await call(rmHandler, "/api/rueckmeldungen", { token: btNo2faRmGetToken });
    expect(g2.status).toBe(401);

    process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = "1";
    const p1 = await call(rmHandler, "/api/rueckmeldungen", {
      methode: "POST",
      token: btNo2faRmPostToken,
      rumpf: { aktion: "kontakt", id: "nicht-vorhanden", status: "erledigt" },
    });
    expect(p1.status).toBe(401);
    delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
    const p2 = await call(rmHandler, "/api/rueckmeldungen", {
      methode: "POST",
      token: btNo2faRmPostToken,
      rumpf: { aktion: "kontakt", id: "nicht-vorhanden", status: "erledigt" },
    });
    expect(p2.status).toBe(401);
  });

  it("tarifwechsel: beendet Betreibersitzung ohne 2FA direkt (einmaliger Guard mit sitzungBeenden)", async () => {
    // 1. Echter sitzungLesen-Weg: 401 + Sitzung dauerhaft beendet
    const r1 = await call(twHandler, "/api/tarifwechsel/status", { token: btNo2faTwToken });
    expect(r1.status).toBe(401);
    // Sitzung muss beendet sein — selbst nach Wegfall der Pflicht darf sie nicht weiter funktionieren
    delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
    const r2 = await call(twHandler, "/api/tarifwechsel/status", { token: btNo2faTwToken });
    expect(r2.status).toBe(401);

    // 2. Defense-in-Depth direkt im Handler (falls sitzungLesen eine zweifaktor:false-Sitzung durchreicht)
    process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = "1";
    const { sitzungLesen } = await import("../server/lib/sitzungen.mjs");
    const frischNo2fa = (await sitzungAnlegen({
      bestand: null, name: "Betreiber Ohne 2FA DI", rolle: "betreiber", person: null, betrieb: null, mandantId: null,
      einheit: null, konto: "w31-bt-mit-faktor", zweifaktor: false,
    }, 3600_000)).token;
    const req = new Request(`http://${WIRT}/api/tarifwechsel/status`, {
      method: "GET",
      headers: { host: WIRT, origin: `http://${WIRT}`, authorization: `Bearer ${frischNo2fa}` },
    });
    const res = await twBehandeln(req, {
      store,
      sitzungLesenFn: async () => ({ sitzung: { rolle: "betreiber", name: "B", zweifaktor: false, konto: "w31-bt-mit-faktor" } }),
      protokollFn: async () => {},
    });
    expect(res.status).toBe(401);
    expect((await res.json()).zweifaktor).toBe("neu-anmelden");
    delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
    expect(await sitzungLesen(req)).toBeNull();
  });

  it("tarifwechsel vormerken & zuruecknehmen: verlangt frischen TOTP-Code für Betreiber (kein Replay, 422 verbraucht keinen Code)", async () => {
    const basisRumpf = {
      bestand: RAUM,
      mandantId: MANDANT_ID,
      tarif: "basis",
      preisversion: "2026-12-19",
      stichtag: "2026-12-20",
      kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 },
    };

    // Ohne Code -> 401 erforderlich, keine Vormerkung gespeichert
    const ohneCode = await call(twHandler, "/api/tarifwechsel/vormerken", {
      methode: "POST", token: btMitFaktorToken, rumpf: basisRumpf,
    });
    expect(ohneCode.status).toBe(401);
    expect(ohneCode.json.zweifaktor).toBe("erforderlich");
    expect((await call(twHandler, `/api/tarifwechsel/status?bestand=${RAUM}&mandantId=${MANDANT_ID}`, { token: btMitFaktorToken })).json.eintraege).toEqual([]);

    // Falscher Code -> 401 falsch
    const falschCode = await call(twHandler, "/api/tarifwechsel/vormerken", {
      methode: "POST", token: btMitFaktorToken, rumpf: { ...basisRumpf, zweifaktor: "000000" },
    });
    expect(falschCode.status).toBe(401);
    expect(falschCode.json.zweifaktor).toBe("falsch");

    // Betreiber ohne eingerichteten Faktor bei Pflicht -> 403 einrichten
    const ohneFaktor = await call(twHandler, "/api/tarifwechsel/vormerken", {
      methode: "POST", token: btOhneFaktorToken, rumpf: { ...basisRumpf, zweifaktor: "123456" },
    });
    expect(ohneFaktor.status).toBe(403);
    expect(ohneFaktor.json.zweifaktor).toBe("einrichten");

    // Ungültige Eingabe (422) darf gültigen frischen Code nicht verbrauchen
    const codeVm = codeFuerBt();
    const ungueltig = await call(twHandler, "/api/tarifwechsel/vormerken", {
      methode: "POST", token: btMitFaktorToken, rumpf: { ...basisRumpf, kennzahlen: { aktiveMitarbeiter: -5, standorte: 1 }, zweifaktor: codeVm },
    });
    expect(ungueltig.status).toBe(422);

    const okVm = await call(twHandler, "/api/tarifwechsel/vormerken", {
      methode: "POST", token: btMitFaktorToken, rumpf: { ...basisRumpf, zweifaktor: codeVm },
    });
    expect(okVm.status).toBe(200);
    expect(okVm.json.status).toBe("vorgemerkt");

    // Replay desselben Codes -> 401
    const replayVm = await call(twHandler, "/api/tarifwechsel/vormerken", {
      methode: "POST", token: btMitFaktorToken, rumpf: { ...basisRumpf, zweifaktor: codeVm },
    });
    expect(replayVm.status).toBe(401);

    // zuruecknehmen ohne Code -> 401, mit falschem Code -> 401, mit frischem Code -> 200
    const znOhne = await call(twHandler, "/api/tarifwechsel/zuruecknehmen", {
      methode: "POST", token: btMitFaktorToken, rumpf: { bestand: RAUM, mandantId: MANDANT_ID, stichtag: "2026-12-20" },
    });
    expect(znOhne.status).toBe(401);
    expect(znOhne.json.zweifaktor).toBe("erforderlich");

    const znFalsch = await call(twHandler, "/api/tarifwechsel/zuruecknehmen", {
      methode: "POST", token: btMitFaktorToken, rumpf: { bestand: RAUM, mandantId: MANDANT_ID, stichtag: "2026-12-20", zweifaktor: "000000" },
    });
    expect(znFalsch.status).toBe(401);

    const znOk = await call(twHandler, "/api/tarifwechsel/zuruecknehmen", {
      methode: "POST", token: btMitFaktorToken, rumpf: { bestand: RAUM, mandantId: MANDANT_ID, stichtag: "2026-12-20", zweifaktor: codeFuerBt() },
    });
    expect(znOk.status).toBe(200);
    expect(znOk.json.status).toBe("zurueckgenommen");

    // Fail-closed: Mock { aktiv: false } bei Pflicht -> 403 auf beiden Wegen
    const reqVm = new Request(`http://${WIRT}/api/tarifwechsel/vormerken`, {
      method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${btMitFaktorToken}` },
      body: JSON.stringify(basisRumpf),
    });
    const resVm = await twBehandeln(reqVm, {
      store,
      sitzungLesenFn: async () => ({ sitzung: { rolle: "betreiber", name: "B", zweifaktor: true, konto: "k-b" } }),
      betreiberFaktorFrischFn: async () => ({ aktiv: false }),
      protokollFn: async () => {},
    });
    expect(resVm.status).toBe(403);
    expect((await resVm.json()).zweifaktor).toBe("einrichten");

    const reqZn = new Request(`http://${WIRT}/api/tarifwechsel/zuruecknehmen`, {
      method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${btMitFaktorToken}` },
      body: JSON.stringify({ bestand: RAUM, mandantId: MANDANT_ID, stichtag: "2026-12-20" }),
    });
    const resZn = await twBehandeln(reqZn, {
      store,
      sitzungLesenFn: async () => ({ sitzung: { rolle: "betreiber", name: "B", zweifaktor: true, konto: "k-b" } }),
      betreiberFaktorFrischFn: async () => ({ aktiv: false }),
      protokollFn: async () => {},
    });
    expect(resZn.status).toBe(403);
    expect((await resZn.json()).zweifaktor).toBe("einrichten");
  });

  it("tarifwechsel: Kundenleitung bleibt auf vormerken & zuruecknehmen ohne Betreiber-TOTP nutzbar", async () => {
    const vm = await call(twHandler, "/api/tarifwechsel/vormerken", {
      methode: "POST",
      token: ltToken,
      rumpf: { tarif: "basis", preisversion: "2026-12-19", stichtag: "2026-12-20", kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 } },
    });
    expect(vm.status).toBe(200);
    expect(vm.json.status).toBe("vorgemerkt");

    const zn = await call(twHandler, "/api/tarifwechsel/zuruecknehmen", {
      methode: "POST",
      token: ltToken,
      rumpf: { stichtag: "2026-12-20" },
    });
    expect(zn.status).toBe(200);
    expect(zn.json.status).toBe("zurueckgenommen");
  });

  it("TarifwechselKarte: Betreiber sendet zweifaktor-Code bei vormerken und zuruecknehmen mit und leert ihn danach", async () => {
    vi.resetModules();
    const states = [];
    let idx = 0;
    const reset = () => { idx = 0; };
    vi.doMock("react", async () => {
      const actual = await vi.importActual("react");
      const mockReact = {
        ...actual,
        useState: (init) => {
          const i = idx++;
          if (!(i in states)) states[i] = typeof init === "function" ? init() : init;
          return [states[i], (v) => { states[i] = typeof v === "function" ? v(states[i]) : v; }];
        },
        useEffect: () => {},
        useCallback: (fn) => fn,
        useMemo: (fn) => fn(),
      };
      return { ...mockReact, default: mockReact };
    });
    const { TarifwechselKarte } = await import("../src/komponenten/tarifwechsel-karte.jsx");
    const { Btn } = await import("../src/ui/bausteine.jsx");
    vi.doUnmock("react");

    const findeAlle = (node, pred, out = []) => {
      if (!node || typeof node !== "object") return out;
      if (Array.isArray(node)) { node.forEach((n) => findeAlle(n, pred, out)); return out; }
      if (pred(node)) out.push(node);
      if (node.props && node.props.children) findeAlle(node.props.children, pred, out);
      return out;
    };

    const aufrufe = [];
    const fetchFn = async (url, init = {}) => {
      const body = init.body ? JSON.parse(init.body) : undefined;
      aufrufe.push({ url, method: init.method, body });
      if (url.includes("/status")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ eintraege: [{ mandantId: MANDANT_ID, vorgemerkt: { vonTarif: "basis", zielTarif: "pro", wirksamAb: "2027-01-01", grund: "mitarbeiter" }, historie: [] }] }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ status: "vorgemerkt" }) };
    };

    const props = {
      mandant: { id: MANDANT_ID, tarif: "basis", preisversion: "2026-12-19" },
      kennzahlen: { aktiveMitarbeiter: 101, standorte: 1, planer: 2 },
      stichtag: "2026-12-20",
      mitServer: true,
      istBetreiber: true,
      fetchFn,
      authToken: "tok-bt",
    };
    const render = () => { reset(); return TarifwechselKarte(props); };
    const eingabe = (t) => findeAlle(t, (k) => k.type === "input" && k.props && k.props["aria-label"] === "Zweiter Faktor für Stichtagsprüfung")[0];
    const knopf = (t, label) => findeAlle(t, (k) => k.type === Btn && k.props && k.props.children === label)[0];

    let tree = render();
    eingabe(tree).props.onChange({ target: { value: "654321" } });
    tree = render();
    await knopf(tree, "Hochstufung zum Folgemonat vormerken").props.onClick();
    expect(aufrufe[0]).toMatchObject({
      url: "/api/tarifwechsel/vormerken",
      method: "POST",
      body: { mandantId: MANDANT_ID, zweifaktor: "654321" },
    });
    tree = render();
    expect(eingabe(tree).props.value).toBe("");

    eingabe(tree).props.onChange({ target: { value: "778899" } });
    tree = render();
    await knopf(tree, "Vormerkung zurücknehmen").props.onClick();
    const znCall = aufrufe.find((a) => a.url === "/api/tarifwechsel/zuruecknehmen");
    expect(znCall).toMatchObject({
      url: "/api/tarifwechsel/zuruecknehmen",
      method: "POST",
      body: { mandantId: MANDANT_ID, zweifaktor: "778899" },
    });
    tree = render();
    expect(eingabe(tree).props.value).toBe("");
    void React;
  });
});
