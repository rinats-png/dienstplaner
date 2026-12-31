/* ==========================================================================
   W32-T1 — Frischer Betreiber-2FA-Faktor (betreiberFaktorFrisch) auf den
   5 verbleibenden Routen + UI-Dialog-Verdrahtung

   Abgedeckt:
   1. server/funktionen/grosskunden.mjs:
      - GET /api/grosskunden, /preisliste, /angebote, /wiedervorlagen & POST /rechner
        bleiben ohne frischen TOTP-Code lesbar/nutzbar.
      - Schreibwege (status, preisliste POST/PUT/DELETE, angebote POST/PUT,
        wiedervorlagen POST/PUT/DELETE) verlangen frischen TOTP-Code:
        * Nicht-Betreiber -> 403
        * Pflicht aktiv ohne eingerichteten Faktor -> 403 (zweifaktor: "einrichten")
        * Aktiver Faktor ohne Code -> 401 (zweifaktor: "erforderlich"), 0 Änderung
        * Falscher Code -> 401 (zweifaktor: "falsch"), 0 Änderung
        * Ungültige Eingabe (422) verbraucht keinen gültigen Code
        * Frischer gültiger Code -> 200/201
        * Replay desselben Codes -> 401 (zweifaktor: "falsch")
   2. server/funktionen/einrichtungszugriff.mjs:
      - GET-Wege bleiben ohne frischen TOTP-Code lesbar.
      - Kundenwege (entscheiden, bearbeiten, uebernehmen, widerrufen) bleiben für
        Leitung ohne Betreiber-TOTP nutzbar.
      - Betreiber-Schreibwege (anfragen, personal, schichtplan, rollen, uebergeben)
        erzwingen betreiberFaktorFrisch (inkl. 403 Nicht-Betreiber, 403 einrichten,
        401 erforderlich/falsch, 422 verbraucht keinen Code, gültig -> 200/201, Replay -> 401).
   3. server/funktionen/lage.mjs:
      - GET /lage bleibt ohne frischen TOTP-Code lesbar.
      - POST /lage erzwingt betreiberFaktorFrisch (unbekannte Aktion 400 verbraucht
        keinen Code; Nicht-Betreiber 403; einrichten 403; erforderlich/falsch 401;
        gültig 200; Replay 401).
   4. server/funktionen/rueckmeldung.mjs:
      - GET /api/rueckmeldungen bleibt ohne frischen TOTP-Code lesbar.
      - Kunden-POST (melden, loeschen) bleibt ohne Betreiber-TOTP nutzbar.
      - Betreiber-POST (kontakt, bearbeiten) erzwingt betreiberFaktorFrisch
        (Nicht-Betreiber 403; einrichten 403; erforderlich/falsch 401; gültig 200; Replay 401).
   5. server/funktionen/qa-testausgang.mjs:
      - Ohne CENTRIC_QA_MODUS=1 fail-closed 404.
      - GET /api/qa/testausgang bleibt ohne frischen TOTP-Code lesbar.
      - Leitung (org.edit) bleibt ohne Betreiber-TOTP nutzbar; Mitarbeiter -> 403.
      - Betreiber-POST (test-eintrag, leeren) erzwingt betreiberFaktorFrisch
        (einrichten 403; erforderlich/falsch 401; gültig 201/200; Replay 401).
   6. UI-Dialog-Helfer (betreiber-faktor-prompt.js), speicher.js-401-Handling &
      Verdrahtung aller 5 Betreiber-UI-Aufrufstellen.

   Ausschließlich synthetische Testdaten (0 echte Konten, 0 VPS-Zugriff).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 60_000 });

const WIRT = "127.0.0.1:3000";
const RAUM = "w32-t1-raum";
const MANDANT_ID = "m-w32-t1";
const PFEFFER = "pfeffer-w32-t1-synthetisch-0123456789abcdef";
const T0 = Date.UTC(2026, 11, 20, 10, 0, 15);

let wurzel, zustand, store;
let B, K, ZF, BZ, sitzungAnlegen, eingangSpeichern, historieAendern;
let gkMod, ezMod, ezHandler, lageHandler, rmHandler, qaHandler;
let btMitFaktorToken, btOhneFaktorToken, ltToken, maToken;
let btGeheim, btLetzterSchritt = 0;
let jetzt = T0;
let nr = 0;

function mandantBasis() {
  return {
    id: MANDANT_ID,
    name: "W32 Testbetrieb",
    branche: "pflege",
    tarif: "basis",
    preisversion: "2026-12-19",
    preisgestaltung: { pilot: { seit: "2026-12-01", von: "Betreiber", grund: "W32-T1 Test" } },
    standorte: [{ id: "s1", name: "Standort Eins" }],
    einheiten: [{ id: "e1", name: "Station Eins", versatz: 0, standortId: "s1" }],
    personen: [
      {
        id: `${MANDANT_ID}-l1`,
        vorname: "Lea",
        nachname: "Leitung",
        rolle: "leitung",
        einheitId: "e1",
        status: "aktiv",
        eintritt: "2025-01-01",
        zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
        wochenstunden: 40,
      },
      {
        id: `${MANDANT_ID}-m1`,
        vorname: "Max",
        nachname: "Pflege",
        rolle: "mitarbeiter",
        einheitId: "e1",
        status: "aktiv",
        eintritt: "2025-01-01",
        zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
        wochenstunden: 35,
      },
    ],
    plan: {},
    abweichungen: {},
    schichtmodelle: [],
  };
}

function naechsterCode() {
  const cur = ZF.schrittZu(jetzt);
  const schritt = Math.max(btLetzterSchritt + 1, cur);
  if (schritt > cur) {
    jetzt = schritt * 30_000 + 5_000;
    vi.setSystemTime(jetzt);
    if (ezMod) ezMod._uhrSetzen(() => jetzt);
  }
  btLetzterSchritt = schritt;
  return ZF.hotp(btGeheim, schritt);
}

async function call(handler, pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.32.${Math.floor(nr / 250) % 250}.${(nr % 250) + 1}`,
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
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(jetzt);

  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w32-t1-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w32-t1-z-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = "1";
  delete process.env.CENTRIC_QA_MODUS;

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  ({ eingangSpeichern } = await import("../server/lib/kontakt-eingang.mjs"));
  ({ historieAendern } = await import("../server/lib/alarm-historie.mjs"));

  gkMod = await import("../server/funktionen/grosskunden.mjs");
  ezMod = await import("../server/funktionen/einrichtungszugriff.mjs");
  ezHandler = ezMod.default;
  ezMod._uhrSetzen(() => jetzt);
  lageHandler = (await import("../server/funktionen/lage.mjs")).default;
  rmHandler = (await import("../server/funktionen/rueckmeldung.mjs")).default;
  qaHandler = (await import("../server/funktionen/qa-testausgang.mjs")).default;

  await B.bestandSchreiben(store, RAUM, { version: 9, mandanten: [mandantBasis()] }, { durch: "w32-t1-seed" });

  const btKonto = "w32-t1-bt-mit-faktor";
  const btOhneKonto = "w32-t1-bt-ohne-faktor";
  await K.kontoSchreiben(store, btKonto, {
    bestand: RAUM, rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    name: "Betreiber W32", angelegt: "2026-01-01T00:00:00.000Z",
  });
  await K.kontoSchreiben(store, btOhneKonto, {
    bestand: RAUM, rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    name: "Betreiber Ohne Faktor", angelegt: "2026-01-01T00:00:00.000Z",
  });

  const fid = BZ.betreiberZweifaktorId(btKonto);
  const ein = await ZF.zweifaktorBeginnen(store, fid, { name: "Betreiber W32" });
  btGeheim = ZF.base32Dekodieren(ein.geheimnis);
  const initMs = jetzt - 120_000;
  btLetzterSchritt = ZF.schrittZu(initMs);
  await ZF.zweifaktorBestaetigen(store, fid, ZF.hotp(btGeheim, btLetzterSchritt), initMs);

  btMitFaktorToken = (await sitzungAnlegen({
    bestand: RAUM, name: "Betreiber W32", rolle: "betreiber", person: null, betrieb: null, mandantId: null,
    einheit: null, konto: btKonto, zweifaktor: true,
  }, 4 * 3600_000)).token;
  btOhneFaktorToken = (await sitzungAnlegen({
    bestand: RAUM, name: "Betreiber Ohne Faktor", rolle: "betreiber", person: null, betrieb: null, mandantId: null,
    einheit: null, konto: btOhneKonto, zweifaktor: true,
  }, 4 * 3600_000)).token;
  ltToken = (await sitzungAnlegen({
    bestand: RAUM, name: "Lea Leitung", rolle: "leitung", person: `${MANDANT_ID}-l1`, betrieb: 0, mandantId: MANDANT_ID,
    einheit: "e1", konto: "w32-t1-lt", zweifaktor: true,
  }, 4 * 3600_000)).token;
  maToken = (await sitzungAnlegen({
    bestand: RAUM, name: "Max Pflege", rolle: "mitarbeiter", person: `${MANDANT_ID}-m1`, betrieb: 0, mandantId: MANDANT_ID,
    einheit: "e1", konto: "w32-t1-ma", zweifaktor: true,
  }, 4 * 3600_000)).token;
});

afterEach(() => {
  process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = "1";
  delete process.env.CENTRIC_QA_MODUS;
});

afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_QA_MODUS;
  await rm(wurzel, { recursive: true, force: true }).catch(() => {});
  await rm(zustand, { recursive: true, force: true }).catch(() => {});
});

async function pruefeFrischGuard(handler, pfad, methode, basisRumpf, { erwartetOk = 200, nonOpToken = ltToken } = {}) {
  expect((await call(handler, pfad, { methode, token: nonOpToken, rumpf: basisRumpf })).status).toBe(403);

  const einrichten = await call(handler, pfad, { methode, token: btOhneFaktorToken, rumpf: { ...basisRumpf, zweifaktor: "123456" } });
  expect(einrichten.status).toBe(403);
  expect(einrichten.json.zweifaktor).toBe("einrichten");

  const ohne = await call(handler, pfad, { methode, token: btMitFaktorToken, rumpf: basisRumpf });
  expect(ohne.status).toBe(401);
  expect(ohne.json.zweifaktor).toBe("erforderlich");

  const falsch = await call(handler, pfad, { methode, token: btMitFaktorToken, rumpf: { ...basisRumpf, zweifaktor: "000000" } });
  expect(falsch.status).toBe(401);
  expect(falsch.json.zweifaktor).toBe("falsch");

  const code = naechsterCode();
  const ok = await call(handler, pfad, { methode, token: btMitFaktorToken, rumpf: { ...basisRumpf, zweifaktor: code } });
  expect(ok.status, `${methode} ${pfad}: ${ok.text}`).toBe(erwartetOk);

  const replay = await call(handler, pfad, { methode, token: btMitFaktorToken, rumpf: { ...basisRumpf, zweifaktor: code } });
  expect(replay.status).toBe(401);
  expect(replay.json.zweifaktor).toBe("falsch");

  return ok;
}

describe("W32-T1: betreiberFaktorFrisch auf den 5 verbleibenden Betreiber-Routen", () => {
  it("1. grosskunden.mjs: GET + rechner frei, alle Schreibwege (status, preisliste, angebote, wiedervorlagen) geschützt", async () => {
    const gk = gkMod.default;
    for (const p of ["/api/grosskunden", "/api/grosskunden/preisliste", "/api/grosskunden/angebote", "/api/grosskunden/wiedervorlagen"]) {
      expect((await call(gk, p, { token: btMitFaktorToken })).status).toBe(200);
    }
    const rechner = await call(gk, "/api/grosskunden/rechner", {
      methode: "POST", token: btMitFaktorToken,
      rumpf: { tarif: "basis", standortPersonen: [25], planer: 1 },
    });
    expect(rechner.status).toBe(200);

    // 422 auf status verbraucht keinen gültigen Code
    const codeStatus = naechsterCode();
    expect((await call(gk, "/api/grosskunden/status", {
      methode: "POST", token: btMitFaktorToken,
      rumpf: { mandantId: MANDANT_ID, raum: RAUM, status: "ungueltig", zweifaktor: codeStatus },
    })).status).toBe(422);
    expect((await call(gk, "/api/grosskunden/status", {
      methode: "POST", token: btMitFaktorToken,
      rumpf: { mandantId: MANDANT_ID, raum: RAUM, status: "in_bearbeitung", notiz: "ok", zweifaktor: codeStatus },
    })).status).toBe(200);

    await pruefeFrischGuard(gk, "/api/grosskunden/status", "POST", {
      mandantId: MANDANT_ID, raum: RAUM, status: "angebot_erstellt", notiz: "status-guard",
    });

    // Preisliste POST / PUT / DELETE
    const plNeu = await pruefeFrischGuard(gk, "/api/grosskunden/preisliste", "POST", {
      name: "W32 Sonderposition", kategorie: "addon", einheit: "Monat", preis: 49,
    }, { erwartetOk: 201 });
    const plId = plNeu.json.eintrag.id;
    await pruefeFrischGuard(gk, "/api/grosskunden/preisliste", "PUT", {
      id: plId, name: "W32 Sonderposition v2", kategorie: "addon", einheit: "Monat", preis: 59,
    });
    await pruefeFrischGuard(gk, `/api/grosskunden/preisliste?id=${encodeURIComponent(plId)}`, "DELETE", { id: plId });

    // Angebote POST / PUT (update, status, duplizieren)
    const angNeu = await pruefeFrischGuard(gk, "/api/grosskunden/angebote", "POST", {
      mandantId: MANDANT_ID,
      mandantName: "W32 Testbetrieb",
      mandantRaum: RAUM,
      titel: "W32 Testangebot",
      gueltigBis: "2027-06-30",
      konfiguration: { tarif: "basis", standortPersonen: [25], planer: 1 },
    }, { erwartetOk: 201 });
    const angId = angNeu.json.angebot.id;
    await pruefeFrischGuard(gk, "/api/grosskunden/angebote", "PUT", { id: angId, titel: "W32 Testangebot v2" });
    await pruefeFrischGuard(gk, "/api/grosskunden/angebote", "PUT", { id: angId, aktion: "status", status: "gesendet" });
    await pruefeFrischGuard(gk, "/api/grosskunden/angebote", "PUT", { id: angId, aktion: "duplizieren" }, { erwartetOk: 201 });

    // Wiedervorlagen POST / PUT / DELETE
    const wvNeu = await pruefeFrischGuard(gk, "/api/grosskunden/wiedervorlagen", "POST", {
      titel: "Nachfassen W32", faelligAm: "2027-01-15", prioritaet: "hoch", mandantId: MANDANT_ID, raum: RAUM,
    }, { erwartetOk: 201 });
    const wvId = wvNeu.json.eintrag.id;
    await pruefeFrischGuard(gk, "/api/grosskunden/wiedervorlagen", "PUT", { id: wvId, erledigt: true });
    await pruefeFrischGuard(gk, `/api/grosskunden/wiedervorlagen?id=${encodeURIComponent(wvId)}`, "DELETE", { id: wvId });
  });

  it("2. einrichtungszugriff.mjs: GET & Kundenwege frei, alle 5 Betreiber-Schreibwege geschützt", async () => {
    const antrag = await pruefeFrischGuard(ezHandler, "/api/einrichtungszugriff/anfragen", "POST", {
      raum: RAUM, mandantId: MANDANT_ID, grund: "W32 Einrichtungstest", umfang: "Personal, Schichtplan, Rollen",
    }, { erwartetOk: 201 });
    const id = antrag.json.vorgang.id;

    // GET-Wege ohne TOTP lesbar
    expect((await call(ezHandler, "/api/einrichtungszugriff/liste", { token: btMitFaktorToken })).status).toBe(200);
    expect((await call(ezHandler, `/api/einrichtungszugriff/detail?id=${encodeURIComponent(id)}`, { token: btMitFaktorToken })).status).toBe(200);
    expect((await call(ezHandler, `/api/einrichtungszugriff/audit?id=${encodeURIComponent(id)}`, { token: btMitFaktorToken })).status).toBe(200);

    // Kunde genehmigt ohne Betreiber-TOTP
    expect((await call(ezHandler, "/api/einrichtungszugriff/entscheiden", {
      methode: "POST", token: ltToken, rumpf: { id, zustimmen: true },
    })).status).toBe(200);
    expect((await call(ezHandler, `/api/einrichtungszugriff/preise?id=${encodeURIComponent(id)}`, { token: btMitFaktorToken })).status).toBe(200);

    // 422 ungültiger Upload verbraucht keinen gültigen Code
    const codePers = naechsterCode();
    expect((await call(ezHandler, "/api/einrichtungszugriff/personal", {
      methode: "POST", token: btMitFaktorToken,
      rumpf: { id, format: "json", dateiname: "bad.json", inhalt: "{kaputt", zweifaktor: codePers },
    })).status).toBe(422);
    expect((await call(ezHandler, "/api/einrichtungszugriff/personal", {
      methode: "POST", token: btMitFaktorToken,
      rumpf: {
        id, format: "csv", dateiname: "p.csv",
        inhalt: "personalnummer;vorname;nachname;email;einheit;rolle\n1001;Anna;Test;anna@example.invalid;Station Eins;mitarbeiter",
        zweifaktor: codePers,
      },
    })).status).toBe(200);

    const persOk = await pruefeFrischGuard(ezHandler, "/api/einrichtungszugriff/personal", "POST", {
      id, format: "csv", dateiname: "p2.csv",
      inhalt: "personalnummer;vorname;nachname;email;einheit;rolle\n1001;Anna;Test;anna@example.invalid;Station Eins;mitarbeiter",
    });
    const pKey = persOk.json.vorgang.personal[0].key;

    await pruefeFrischGuard(ezHandler, "/api/einrichtungszugriff/schichtplan", "POST", {
      id, format: "csv", dateiname: "s.csv", inhalt: "personalnummer;datum;dienst\n1001;2027-01-10;F",
    });
    await pruefeFrischGuard(ezHandler, "/api/einrichtungszugriff/rollen", "POST", {
      id, rollen: { [pKey]: "planer" },
    });

    // Übergabe: erst guards testen (ohne Erfolg darf Zugriff nicht stoppen!)
    expect((await call(ezHandler, "/api/einrichtungszugriff/uebergeben", {
      methode: "POST", token: ltToken, rumpf: { id },
    })).status).toBe(403);
    expect((await call(ezHandler, "/api/einrichtungszugriff/uebergeben", {
      methode: "POST", token: btOhneFaktorToken, rumpf: { id, zweifaktor: "123456" },
    })).status).toBe(403);
    expect((await call(ezHandler, "/api/einrichtungszugriff/uebergeben", {
      methode: "POST", token: btMitFaktorToken, rumpf: { id },
    })).status).toBe(401);
    expect((await call(ezHandler, "/api/einrichtungszugriff/uebergeben", {
      methode: "POST", token: btMitFaktorToken, rumpf: { id, zweifaktor: "000000" },
    })).status).toBe(401);
    const codeUeb = naechsterCode();
    const ueb = await call(ezHandler, "/api/einrichtungszugriff/uebergeben", {
      methode: "POST", token: btMitFaktorToken, rumpf: { id, zweifaktor: codeUeb },
    });
    expect(ueb.status).toBe(200);
    expect(ueb.json.vorgang.zugriffAktiv).toBe(false);
    // Replay nach Übergabe -> 403 (Zugriff beendet) oder 401
    expect([401, 403]).toContain((await call(ezHandler, "/api/einrichtungszugriff/uebergeben", {
      methode: "POST", token: btMitFaktorToken, rumpf: { id, zweifaktor: codeUeb },
    })).status);
  });

  it("3. lage.mjs: GET /lage frei, POST /lage erzwingt betreiberFaktorFrisch", async () => {
    expect((await call(lageHandler, "/lage?tage=1", { token: btMitFaktorToken })).status).toBe(200);

    // Unbekannte Aktion (400) verbraucht keinen gültigen Code
    const code = naechsterCode();
    expect((await call(lageHandler, "/lage", {
      methode: "POST", token: btMitFaktorToken, rumpf: { aktion: "gibts-nicht", zweifaktor: code },
    })).status).toBe(400);
    expect((await call(lageHandler, "/lage", {
      methode: "POST", token: btMitFaktorToken,
      rumpf: { aktion: "mail", adresse: "alarm-w32@example.invalid", zweifaktor: code },
    })).status).toBe(200);

    await historieAendern(store, (h) => {
      h.ereignisse.push({ id: "evt-w32-1", kennung: "ablage:test", stufe: "warnung", beginn: new Date(jetzt).toISOString(), anzahl: 1 });
    });

    await pruefeFrischGuard(lageHandler, "/lage", "POST", { aktion: "quittieren", id: "evt-w32-1" });
    const vorfall = await pruefeFrischGuard(lageHandler, "/lage", "POST", {
      aktion: "vorfall-anlegen", kenntnis: new Date(jetzt).toISOString(),
    });
    await pruefeFrischGuard(lageHandler, "/lage", "POST", {
      aktion: "vorfall-stand", id: vorfall.json.id, status: "bewertet",
    });
    await pruefeFrischGuard(lageHandler, "/lage", "POST", { aktion: "push-entfernen" });
  });

  it("4. rueckmeldung.mjs: GET & Kunden-POST frei, Betreiber-POST (kontakt, bearbeiten) geschützt", async () => {
    expect((await call(rmHandler, "/api/rueckmeldungen", { token: btMitFaktorToken })).status).toBe(200);

    // Kunde meldet ohne Betreiber-TOTP
    const gemeldet = await call(rmHandler, "/api/rueckmeldungen", {
      methode: "POST", token: ltToken, rumpf: { aktion: "melden", art: "frage", text: "W32 Testfrage" },
    });
    expect(gemeldet.status).toBe(201);
    const eintragId = gemeldet.json.eintrag.id;

    // Website-Kontakteingang seeden
    const kontaktErg = await eingangSpeichern(store, {
      anliegen: "kontakt", name: "Testperson", mail: "kontakt-w32@example.invalid", nachricht: "Hallo W32",
    }, { jetzt });
    expect(kontaktErg.ok).toBe(true);

    // Für Kunden-POST liefert rueckmeldung.mjs 400 (ungültige Kundenaktion) statt Ausführung
    expect((await call(rmHandler, "/api/rueckmeldungen", {
      methode: "POST", token: ltToken,
      rumpf: { aktion: "kontakt", id: kontaktErg.id, status: "erledigt" },
    })).status).toBe(400);
    await pruefeFrischGuard(rmHandler, "/api/rueckmeldungen", "POST", {
      aktion: "kontakt", id: kontaktErg.id, status: "erledigt",
    }, { nonOpToken: btOhneFaktorToken });
    // Für Kunden-POST liefert rueckmeldung.mjs 400 (ungültige Kundenaktion) statt Ausführung
    expect((await call(rmHandler, "/api/rueckmeldungen", {
      methode: "POST", token: ltToken,
      rumpf: { aktion: "bearbeiten", raum: RAUM, mandantId: MANDANT_ID, id: eintragId, status: "in_arbeit", antwort: "Geprüft." },
    })).status).toBe(400);
    await pruefeFrischGuard(rmHandler, "/api/rueckmeldungen", "POST", {
      aktion: "bearbeiten", raum: RAUM, mandantId: MANDANT_ID, id: eintragId, status: "in_arbeit", antwort: "Geprüft.",
    }, { nonOpToken: btOhneFaktorToken });
  });

  it("5. qa-testausgang.mjs: 404 ohne QA-Modus, GET & Leitung frei, Betreiber-POST geschützt", async () => {
    delete process.env.CENTRIC_QA_MODUS;
    expect((await call(qaHandler, "/api/qa/testausgang", { token: btMitFaktorToken })).status).toBe(404);
    process.env.CENTRIC_QA_MODUS = "1";

    expect((await call(qaHandler, "/api/qa/testausgang", { token: btMitFaktorToken })).status).toBe(200);
    // Leitung (org.edit) bleibt ohne Betreiber-TOTP nutzbar; Mitarbeiter -> 403
    expect((await call(qaHandler, "/api/qa/testausgang/test-eintrag", {
      methode: "POST", token: ltToken, rumpf: { art: "mail", betreff: "Leitung OK" },
    })).status).toBe(201);

    await pruefeFrischGuard(qaHandler, "/api/qa/testausgang/test-eintrag", "POST", {
      art: "mail", betreff: "Betreiber QA Test",
    }, { erwartetOk: 201, nonOpToken: maToken });
    await pruefeFrischGuard(qaHandler, "/api/qa/testausgang/leeren", "POST", {}, {
      erwartetOk: 200, nonOpToken: maToken,
    });
  });

  it("6. UI-Dialog-Helfer & Verdrahtung aller 5 Betreiber-Aufrufstellen", async () => {
    const {
      betreiberFaktorAbfragen,
      mitFrischemBetreiberFaktor,
      mitFrischemBetreiberFaktorAntwort,
    } = await import("../src/lib/betreiber-faktor-prompt.js");

    // CODEFELD-Attribute werden an den Dialog durchgereicht
    const eingabeSpy = vi.fn().mockResolvedValue(" 123456 ");
    const code = await betreiberFaktorAbfragen({ aktion: "Testaktion", eingabeFn: eingabeSpy });
    expect(code).toBe("123456");
    expect(eingabeSpy).toHaveBeenCalledTimes(1);
    expect(eingabeSpy.mock.calls[0][1].inpProps).toMatchObject({
      autoComplete: "one-time-code",
      inputMode: "text",
      "data-lpignore": "true",
      maxLength: 24,
    });

    // Retry-Kette: erforderlich -> falsch -> gültig
    const promptSeq = vi.fn().mockResolvedValueOnce("000000").mockResolvedValueOnce("654321");
    const aktion = vi.fn(async (c) => {
      if (!c) throw Object.assign(new Error("Code fehlt"), { status: 401, zweifaktor: "erforderlich" });
      if (c === "000000") throw Object.assign(new Error("Code falsch"), { status: 401, zweifaktor: "falsch" });
      return { ok: true, mitCode: c };
    });
    const erg = await mitFrischemBetreiberFaktor(aktion, { aktion: "Statusänderung", eingabeFn: promptSeq });
    expect(erg).toEqual({ ok: true, mitCode: "654321" });
    expect(promptSeq).toHaveBeenCalledTimes(2);
    expect(promptSeq.mock.calls[1][0]).toContain("Code falsch");

    // Abbruch wirft abgebrochen: true ohne Endlosschleife
    const abbruch = await mitFrischemBetreiberFaktor(
      async () => { throw Object.assign(new Error("Code fehlt"), { status: 401, zweifaktor: "erforderlich" }); },
      { eingabeFn: vi.fn().mockResolvedValue(null) },
    ).catch((e) => e);
    expect(abbruch.abgebrochen).toBe(true);

    // 403 einrichten wird direkt durchgereicht (kein zweckloser Code-Dialog)
    const keinPrompt = vi.fn();
    const einr = await mitFrischemBetreiberFaktor(
      async () => { throw Object.assign(new Error("Bitte einrichten"), { status: 403, zweifaktor: "einrichten" }); },
      { eingabeFn: keinPrompt },
    ).catch((e) => e);
    expect(einr.status).toBe(403);
    expect(einr.zweifaktor).toBe("einrichten");
    expect(keinPrompt).not.toHaveBeenCalled();

    // Antwort-Variante (rueckmeldungSenden)
    const rmPrompt = vi.fn().mockResolvedValue("112233");
    const rmFn = vi.fn(async (c) => (c ? { status: 200, daten: { ok: true } } : { status: 401, daten: { zweifaktor: "erforderlich", fehler: "Code fehlt" } }));
    const rmErg = await mitFrischemBetreiberFaktorAntwort(rmFn, { eingabeFn: rmPrompt });
    expect(rmErg.status).toBe(200);
    expect(rmFn).toHaveBeenCalledTimes(2);
    expect(rmFn.mock.calls[1][0]).toBe("112233");

    // Statische Verdrahtungsprüfung aller 5 Betreiber-UI-Dateien + speicher.js + rueckfrage.jsx
    const root = path.resolve(import.meta.dirname, "..");
    const checkDateien = [
      ["src/ansichten/betreibergrosskunden.jsx", "mitFrischemBetreiberFaktor"],
      ["src/komponenten/kaufmaennisch-angebote.jsx", "mitFrischemBetreiberFaktor"],
      ["src/ansichten/einrichtungszugriff.jsx", "mitFrischemBetreiberFaktor"],
      ["src/ansichten/betreibermeldungen.jsx", "mitFrischemBetreiberFaktor"],
      ["src/ansichten/rueckmeldungen.jsx", "mitFrischemBetreiberFaktorAntwort"],
      ["src/komponenten/kontakt-eingang.jsx", "mitFrischemBetreiberFaktorAntwort"],
      ["src/komponenten/qa-testausgang-karte.jsx", "mitFrischemBetreiberFaktor"],
      ["src/ui/rueckfrage.jsx", "inpProps"],
      ["src/speicher.js", "faktorBleibtOffen"],
    ];
    for (const [rel, muster] of checkDateien) {
      const src = await readFile(path.join(root, rel), "utf8");
      expect(src, `${rel} muss ${muster} nutzen`).toContain(muster);
    }

    // Betreiber-Push (lage.mjs aktion: "push-anmelden"): zweifaktor wird über betreiberPushEinschalten durchgereicht
    const bmSrc = await readFile(path.join(root, "src/ansichten/betreibermeldungen.jsx"), "utf8");
    expect(bmSrc).toMatch(/pushAn=\{\(\) => tun\(\(\) => mitFrischemBetreiberFaktor\([\s\S]*SP\.betreiberPushEinschalten\(m\?\.kanaele\?\.vapid, zweifaktor\)/);

    const SP = await import("../src/speicher.js");
    const prevFetch = globalThis.fetch;
    const prevNav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    const prevWin = Object.getOwnPropertyDescriptor(globalThis, "window");
    const prevNotif = Object.getOwnPropertyDescriptor(globalThis, "Notification");
    const gesendeteBodies = [];
    try {
      const subJson = { endpoint: "https://push.example.invalid/sub/1", keys: { p256dh: "k1", auth: "a1" } };
      Object.defineProperty(globalThis, "window", { configurable: true, value: { PushManager: function PushManager() {} } });
      Object.defineProperty(globalThis, "Notification", { configurable: true, value: { requestPermission: vi.fn().mockResolvedValue("granted") } });
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: {
          serviceWorker: {
            register: vi.fn().mockResolvedValue({}),
            ready: Promise.resolve({
              pushManager: {
                getSubscription: vi.fn().mockResolvedValue({ toJSON: () => subJson, unsubscribe: vi.fn().mockResolvedValue(true) }),
                subscribe: vi.fn().mockResolvedValue({ toJSON: () => subJson }),
              },
            }),
          },
        },
      });
      globalThis.fetch = vi.fn(async (_url, init) => {
        const body = JSON.parse(init.body);
        gesendeteBodies.push(body);
        if (!body.zweifaktor) {
          return new Response(JSON.stringify({ fehler: "Code fehlt", zweifaktor: "erforderlich" }), {
            status: 401, headers: { "content-type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200, headers: { "content-type": "application/json" },
        });
      });

      const pushPrompt = vi.fn().mockResolvedValue("246810");
      const pushErg = await mitFrischemBetreiberFaktor(
        (zf) => SP.betreiberPushEinschalten("VAPID-TEST", zf),
        { aktion: "Das Aktivieren von Push-Meldungen", eingabeFn: pushPrompt },
      );
      expect(pushErg).toEqual({ ok: true });
      expect(pushPrompt).toHaveBeenCalledTimes(1);
      expect(gesendeteBodies).toHaveLength(2);
      expect(gesendeteBodies[0].aktion).toBe("push-anmelden");
      expect(gesendeteBodies[0].zweifaktor).toBeUndefined();
      expect(gesendeteBodies[1].aktion).toBe("push-anmelden");
      expect(gesendeteBodies[1].zweifaktor).toBe("246810");
    } finally {
      globalThis.fetch = prevFetch;
      if (prevNav) Object.defineProperty(globalThis, "navigator", prevNav);
      else delete globalThis.navigator;
      if (prevWin) Object.defineProperty(globalThis, "window", prevWin);
      else delete globalThis.window;
      if (prevNotif) Object.defineProperty(globalThis, "Notification", prevNotif);
      else delete globalThis.Notification;
    }
  });
});
