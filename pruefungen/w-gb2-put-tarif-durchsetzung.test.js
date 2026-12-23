/* ==========================================================================
   W-GB2 — Sicherheit PUT /api/bestand, m.status-Enum & Tarifdurchsetzung

   Prüft:
     1. Enum-Validierung von `mandanten[].status` (`test`, `aktiv`, `gekuendigt`, `gesperrt`)
        in `zusammenfuehren`, `pruefeGestalt`, HTTP `PUT /api/bestand` und `POST /api/bestand-anlegen`
        (inkl. Bestandsschutz für unveränderte Altwerte und stiller Rücksetzung bei Nicht-Betreibern).
     2. Umgehungsschutz bei `SCHREIBEN_BETREIBER` / `PUT /api/bestand`:
        Rand-Leerraum-Kennungen (`" m1 "`, `"m1 "`, `"m1\n"`), doppelte/leere Kennungen,
        Nicht-Objekte/Arrays in `mandanten`, `tarifVerlauf` in `VERTRAGSFELDER`.
     3. `tarifPutPruefen`-Härtung (fail-closed bei Nicht-Objekt `neuM` trotz `altM`,
        Array-Schutz, unbekannte/falsche Tarife auch bei ausgeschaltetem Zustimmungsschalter).
     4. Schalter-Audit-Regression: Defaults von `CENTRIC_TARIFWECHSEL_ZUSTIMMUNG` (`false`)
        und `CENTRIC_TARIFDURCHSETZUNG` (`"protokoll"`) bleiben unverändert.
   Wegwerfablage, synthetische Daten, kein Browser.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const RAUM = "gb2-put";
const kopie = (x) => JSON.parse(JSON.stringify(x));
const BETREIBER = { rolle: "betreiber", person: null, betrieb: 0 };
const LEITUNG = { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" };
const PLANER = { rolle: "planer", person: "p1", betrieb: 0, mandantId: "m1" };
const KUNDE = { rolle: "kunde", person: "l1", betrieb: 0, mandantId: "m1" };

const UNGUELTIGE_STATUS = [
  ["unbekannter Text", "gratis"],
  ["leer", ""],
  ["nur Leerraum", "   "],
  ["Großschreibung", "AKTIV"],
  ["Rand-Leerraum", "aktiv "],
  ["Vertragsstatus-Begriff", "testbetrieb"],
  ["null", null],
  ["undefined (eigener Schlüssel)", undefined],
  ["Zahl", 1],
  ["Boolean", true],
  ["Objekt", {}],
  ["Liste", []],
  ["__proto__", "__proto__"],
  ["constructor", "constructor"],
  ["prototype", "prototype"],
];

const UNGUELTIGE_TARIFE = [
  ["unbekannt", "phantasie"],
  ["leer", ""],
  ["Rand-Leerraum", "basis "],
  ["Großschreibung", "Basis"],
  ["null", null],
  ["Zahl", 42],
  ["Boolean", true],
  ["Objekt", {}],
  ["Liste", []],
  ["__proto__", "__proto__"],
  ["constructor", "constructor"],
  ["prototype", "prototype"],
];

let wurzel, laden, daten, B, R, G, P, TZ, S, TB;
let nr = 0;
const origEnv = {};

const person = (id, rolle) => ({
  id,
  vorname: `V${id}`,
  nachname: `N${id}`,
  rolle,
  bereich: "ALLE",
  status: "aktiv",
  geburtstag: "1980-01-01",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
});

const basisMandant = (extra = {}) => ({
  id: "m1",
  name: "GB2 Prüfbetrieb",
  branche: "sicherheit",
  status: "aktiv",
  tarif: "pro",
  preisversion: P.AKTUELLE_PREISVERSION,
  preisversionZustimmungen: [],
  pakete: [],
  paketZustimmungen: [],
  preisgestaltung: {},
  einstellungen: { ruhezeit: 11 },
  einheiten: [{ id: "e1", name: "Einheit 1" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } }],
  personen: [person("l1", "leitung"), person("p1", "planer")],
  abweichungen: {},
  einstempeln: {},
  erfassung: {},
  anfragen: [],
  nachrichten: [],
  abwesenheiten: [],
  ...extra,
});

const gesamt = (m = basisMandant()) => ({ version: 9, stand: 1, mandanten: Array.isArray(m) ? m : [m] });

const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.88.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const res = await daten(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
  }), {});
  const text = await res.text();
  let d = {};
  try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, roh: text, ...d };
};

const gespeichert = async (raum = RAUM) => (await B.bestandLesen(laden(), raum)).bestand;

beforeAll(async () => {
  for (const k of [
    "CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER",
    "CENTRIC_TARIFWECHSEL_ZUSTIMMUNG", "CENTRIC_TARIFDURCHSETZUNG",
  ]) origEnv[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-gb2-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-gb2-nur-zum-pruefen-0123456789";
  delete process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG;
  delete process.env.CENTRIC_TARIFDURCHSETZUNG;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  R = await import("../server/lib/rechte.mjs");
  G = await import("../server/lib/gestalt.mjs");
  P = await import("../server/lib/preise.mjs");
  TZ = await import("../server/lib/tarifzugriff.mjs");
  S = await import("../server/lib/schalter.mjs");
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  await B.bestandSchreiben(laden(), RAUM, gesamt(basisMandant()), { durch: "Pruefung" });
  const code = "GB2B-0001-0001";
  await kontoSchreiben(laden(), ablageSchluessel(code), {
    name: "BE",
    bestand: RAUM,
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    mandantId: null,
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  const login = await anfrage("/api/anmelden", { rumpf: { zugangscode: code } });
  expect(login.token, login.roh).toBeTruthy();
  TB = login.token;
}, 120000);

afterEach(() => {
  delete process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG;
  delete process.env.CENTRIC_TARIFDURCHSETZUNG;
});

afterAll(async () => {
  for (const [k, v] of Object.entries(origEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("W-GB2 (1): Enum-Validierung von mandanten[].status", () => {
  it("erlaubt alle vier gültigen Statuswerte bei Änderung und Neuanlage", () => {
    expect(G.MANDANT_STATUS).toEqual(["test", "aktiv", "gekuendigt", "gesperrt"]);
    const alt = gesamt();
    for (const status of G.MANDANT_STATUS) {
      const neu = kopie(alt);
      neu.mandanten[0].status = status;
      const e = R.zusammenfuehren(alt, neu, BETREIBER);
      expect(e.verweigert, status).toBeUndefined();
      expect(e.mandanten[0].status).toBe(status);
      expect(G.pruefeGestalt(neu, { vorher: alt })).toEqual({ ok: true });
    }
    const neuMit = kopie(alt);
    neuMit.mandanten.push(basisMandant({ id: "m2", status: "gesperrt" }));
    expect(R.zusammenfuehren(alt, neuMit, BETREIBER).verweigert).toBeUndefined();
  });

  it.each(UNGUELTIGE_STATUS)("weist ungültigen Status (%s) bei Änderung und Neuanlage fail-closed ab", (_name, wert) => {
    const alt = gesamt();
    const aenderung = kopie(alt);
    aenderung.mandanten[0].status = wert;
    expect(R.zusammenfuehren(alt, aenderung, BETREIBER)).toMatchObject({
      code: "PREISGESTALTUNG_UNGUELTIG",
      status: 400,
    });
    expect(G.pruefeGestalt(aenderung, { vorher: alt })).toMatchObject({ ok: false, feld: "status" });

    const neuanlage = kopie(alt);
    neuanlage.mandanten.push(basisMandant({ id: "m2", status: wert }));
    expect(R.zusammenfuehren(alt, neuanlage, BETREIBER)).toMatchObject({
      code: "PREISGESTALTUNG_UNGUELTIG",
      status: 400,
    });
    expect(G.pruefeGestalt(neuanlage, { vorher: alt })).toMatchObject({ ok: false, feld: "status" });
  });

  it("bewahrt unveränderte Legacy-Statuswerte, erlaubt Migration auf gültigen Enum-Wert und lehnt neuen Ungültig-Wert ab", () => {
    const legacy = gesamt(basisMandant({ status: "alt_legacy" }));
    const umbenannt = kopie(legacy);
    umbenannt.mandanten[0].name = "Legacy Umbenannt";
    const okUnveraendert = R.zusammenfuehren(legacy, umbenannt, BETREIBER);
    expect(okUnveraendert.verweigert).toBeUndefined();
    expect(okUnveraendert.mandanten[0].status).toBe("alt_legacy");
    expect(G.pruefeGestalt(umbenannt, { vorher: legacy })).toEqual({ ok: true });

    const migriert = kopie(legacy);
    migriert.mandanten[0].status = "aktiv";
    expect(R.zusammenfuehren(legacy, migriert, BETREIBER).verweigert).toBeUndefined();

    const neuUngueltig = kopie(legacy);
    neuUngueltig.mandanten[0].status = "noch_falscher";
    expect(R.zusammenfuehren(legacy, neuUngueltig, BETREIBER)).toMatchObject({
      code: "PREISGESTALTUNG_UNGUELTIG",
      status: 400,
    });
  });

  it("lässt fehlendes status-Feld beim bestehenden Mandanten unverändert und ignoriert Manipulationsversuch durch Nicht-Betreiber", () => {
    const alt = gesamt();
    const ohneStatus = kopie(alt);
    delete ohneStatus.mandanten[0].status;
    const eBetreiber = R.zusammenfuehren(alt, ohneStatus, BETREIBER);
    expect(eBetreiber.verweigert).toBeUndefined();
    expect(eBetreiber.mandanten[0].status).toBe("aktiv");

    for (const sitz of [LEITUNG, PLANER, KUNDE]) {
      const f = kopie(R.bestandFuerRolle(alt, sitz));
      f.mandanten[0].status = "gratis";
      const e = R.zusammenfuehren(alt, f, sitz);
      expect(e.verweigert, sitz.rolle).toBeUndefined();
      expect(e.mandanten[0].status).toBe("aktiv");
    }
  });

  it("HTTP PUT /api/bestand weist ungültigen m.status mit 400 ab; POST /api/bestand-anlegen mit 422", async () => {
    const vorher = await gespeichert();
    const g = await anfrage("/api/bestand", { methode: "GET", token: TB });
    expect(g.status, g.roh).toBe(200);
    const b = kopie(g.bestand);
    b.mandanten[0].status = "gratis";
    const put = await anfrage("/api/bestand", { methode: "PUT", token: TB, rumpf: { bestand: b, etag: g.etag } });
    expect(put.status, put.roh).toBe(400);
    expect(put.code).toBe("PREISGESTALTUNG_UNGUELTIG");
    expect((await gespeichert()).mandanten[0].status).toBe(vorher.mandanten[0].status);

    const leerRaum = "gb2-anlegen";
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    const codeNeu = "GB2A-0001-0001";
    await kontoSchreiben(laden(), ablageSchluessel(codeNeu), {
      name: "BE2",
      bestand: leerRaum,
      rolle: "betreiber",
      person: null,
      betrieb: 0,
      mandantId: null,
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const loginNeu = await anfrage("/api/anmelden", { rumpf: { zugangscode: codeNeu } });
    const anlegen = await anfrage("/api/bestand-anlegen", {
      token: loginNeu.token,
      rumpf: { bestand: leerRaum, inhalt: gesamt(basisMandant({ id: leerRaum, status: "gratis" })) },
    });
    expect(anlegen.status, anlegen.roh).toBe(422);
    expect(anlegen.text).toMatch(/Mandantenstatus/);
  });
});

describe("W-GB2 (2): Umgehungsschutz bei PUT /api/bestand & SCHREIBEN_BETREIBER", () => {
  it("blockiert Rand-Leerraum-Kennung als Umgehung von tarifPutPruefen & Serverfeldschutz (beide Schalterzustände + HTTP)", async () => {
    const verlauf = [{
      ab: "2027-02",
      von_tarif: "enterprise",
      zu_tarif: "pro",
      datum: "2026-12-10",
      von: "Betreiber",
      zustimmung: "AZ-GB2-1",
      preisversion: P.AKTUELLE_PREISVERSION,
      zweiterFaktor: true,
    }];
    const alt = gesamt(basisMandant({ tarifVerlauf: verlauf }));
    for (const schalterAn of [true, false]) {
      if (schalterAn) process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG = "true";
      else delete process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG;
      for (const padId of [" m1", "m1 ", " m1 ", "m1\n"]) {
        const angriff = kopie(alt);
        angriff.mandanten[0].id = padId;
        angriff.mandanten[0].tarif = "basis";
        angriff.mandanten[0].status = "test";
        const r = R.zusammenfuehren(alt, angriff, BETREIBER);
        expect(r.code, `schalter=${schalterAn} id=${JSON.stringify(padId)}`).toBe("PREISGESTALTUNG_UNGUELTIG");
        expect(r.status).toBe(400);
      }
    }

    // Umgekehrter Fall: gespeicherte Kennung trägt Rand-Leerraum
    const altPad = gesamt(basisMandant({ id: " m1 " }));
    const ohnePad = kopie(altPad);
    ohnePad.mandanten[0].id = "m1";
    expect(R.zusammenfuehren(altPad, ohnePad, BETREIBER)).toMatchObject({
      code: "PREISGESTALTUNG_UNGUELTIG",
      status: 400,
    });

    // HTTP PUT /api/bestand mit aktivem CENTRIC_TARIFWECHSEL_ZUSTIMMUNG
    process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG = "true";
    const g = await anfrage("/api/bestand", { methode: "GET", token: TB });
    const b = kopie(g.bestand);
    b.mandanten[0].id = "m1 ";
    b.mandanten[0].tarif = "basis";
    const put = await anfrage("/api/bestand", { methode: "PUT", token: TB, rumpf: { bestand: b, etag: g.etag } });
    expect(put.status, put.roh).toBe(400);
    expect(put.code).toBe("PREISGESTALTUNG_UNGUELTIG");
    expect((await gespeichert()).mandanten[0].id).toBe("m1");
    expect((await gespeichert()).mandanten[0].tarif).toBe("pro");
  });

  it("blockiert doppelte/leere Kennungen sowie Nicht-Objekte und Arrays in uebermittelt.mandanten", () => {
    const alt = gesamt();
    for (const schlecht of [
      [basisMandant(), basisMandant()],
      [basisMandant(), basisMandant({ id: " m1 " })],
      [basisMandant({ id: "   " })],
      [basisMandant({ id: "" })],
      [null],
      ["m1"],
      [42],
      [[]],
    ]) {
      const r = R.zusammenfuehren(alt, { version: 9, mandanten: schlecht }, BETREIBER);
      expect(r, JSON.stringify(schlecht)).toMatchObject({ code: "PREISGESTALTUNG_UNGUELTIG", status: 400 });
    }
  });

  it("tarifVerlauf steht in VERTRAGSFELDER und bleibt vor Nicht-Betreiber, Betreiber-PUT & Neuanlage geschützt", () => {
    expect(R.VERTRAGSFELDER).toContain("tarifVerlauf");
    const verlauf = [{
      ab: "2027-02",
      von_tarif: "enterprise",
      zu_tarif: "pro",
      datum: "2026-12-10",
      von: "Betreiber",
      zustimmung: "AZ-GB2-2",
      preisversion: P.AKTUELLE_PREISVERSION,
      zweiterFaktor: true,
    }];
    const alt = gesamt(basisMandant({ tarifVerlauf: verlauf }));
    const neu = kopie(alt);
    neu.mandanten[0].tarifVerlauf = [];
    neu.mandanten.push(basisMandant({ id: "m2", tarifVerlauf: verlauf }));
    const erg = R.zusammenfuehren(alt, neu, BETREIBER);
    expect(erg.verweigert).toBeUndefined();
    expect(erg.mandanten[0].tarifVerlauf).toEqual(verlauf);
    expect(erg.mandanten[1]).not.toHaveProperty("tarifVerlauf");
  });
});

describe("W-GB2 (3): tarifPutPruefen-Härtung & unbekannte Tarife", () => {
  it("tarifPutPruefen ist fail-closed bei Nicht-Objekt neuM trotz bestehendem altM und ignoriert Array-altM", () => {
    const altM = basisMandant({ tarif: "pro" });
    for (const neuBad of [null, undefined, "pro", 123, []]) {
      expect(P.tarifPutPruefen(neuBad, altM), String(neuBad)).toMatchObject({
        code: P.TARIFWECHSEL_CODE.EIGENER_WEG,
      });
    }
    expect(P.tarifPutPruefen(basisMandant({ tarif: "basis" }), [])).toBeNull();
    expect(P.tarifPutPruefen(basisMandant({ tarif: "phantasie" }), [])).toMatchObject({
      code: P.TARIFWECHSEL_CODE.UNBEKANNT,
    });
  });

  it("tarifPutPruefen blockiert jede Tarifabweichung bei bestehendem Vertrag und alle ungültigen Tarife bei Neuanlage", () => {
    const altM = basisMandant({ tarif: "pro" });
    expect(P.tarifPutPruefen({ ...altM }, altM)).toBeNull();
    for (const [_n, wert] of UNGUELTIGE_TARIFE) {
      expect(P.tarifPutPruefen({ ...altM, tarif: wert }, altM), _n).toMatchObject({
        code: P.TARIFWECHSEL_CODE.EIGENER_WEG,
      });
      expect(P.tarifPutPruefen({ id: "m2", tarif: wert }, null), _n).toMatchObject({
        code: P.TARIFWECHSEL_CODE.UNBEKANNT,
      });
    }
    const ohneTarif = { ...altM };
    delete ohneTarif.tarif;
    expect(P.tarifPutPruefen(ohneTarif, altM)).toMatchObject({
      code: P.TARIFWECHSEL_CODE.EIGENER_WEG,
    });
    for (const gueltig of ["basis", "pro", "enterprise", "corporate", "individual"]) {
      expect(P.tarifPutPruefen({ id: "m2", tarif: gueltig }, null), gueltig).toBeNull();
    }
  });

  it("weist unbekannte Tarife auch bei ausgeschaltetem CENTRIC_TARIFWECHSEL_ZUSTIMMUNG ab, bewahrt aber unveränderte Altwerte", () => {
    delete process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG;
    const alt = gesamt(basisMandant({ tarif: "pro" }));
    for (const [_n, wert] of UNGUELTIGE_TARIFE) {
      const aend = kopie(alt);
      aend.mandanten[0].tarif = wert;
      expect(R.zusammenfuehren(alt, aend, BETREIBER), `edit ${_n}`).toMatchObject({
        code: P.TARIFWECHSEL_CODE.UNBEKANNT,
        status: 422,
      });
      const neu = kopie(alt);
      neu.mandanten.push(basisMandant({ id: "m2", tarif: wert }));
      expect(R.zusammenfuehren(alt, neu, BETREIBER), `new ${_n}`).toMatchObject({
        code: P.TARIFWECHSEL_CODE.UNBEKANNT,
        status: 422,
      });
    }

    // Unveränderter Alttarif blockiert keine anderen kaufmännischen Änderungen
    const legacy = gesamt(basisMandant({ tarif: "alt_legacy" }));
    const umbenannt = kopie(legacy);
    umbenannt.mandanten[0].name = "Legacy OK";
    expect(R.zusammenfuehren(legacy, umbenannt, BETREIBER).verweigert).toBeUndefined();

    // Alter Preisversions-Vertrag mit bekanntem anderem Tarif behält PREISVERSION_NICHT_AKTUELL
    const altPv = gesamt(basisMandant({ preisversion: "2026-11-24", tarif: "pro" }));
    const altPvWechsel = kopie(altPv);
    altPvWechsel.mandanten[0].tarif = "basis";
    expect(R.zusammenfuehren(altPv, altPvWechsel, BETREIBER)).toMatchObject({
      code: P.PREISVERSION_CODE,
      status: 422,
    });
  });

  it("HTTP PUT /api/bestand mit CENTRIC_TARIFWECHSEL_ZUSTIMMUNG=true weist Tarif-Umgehung (null/leer/Whitespace) mit 422 ab", async () => {
    process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG = "true";
    const g = await anfrage("/api/bestand", { methode: "GET", token: TB });
    for (const wert of ["basis", null, "", "pro ", "__proto__"]) {
      const b = kopie(g.bestand);
      b.mandanten[0].tarif = wert;
      const put = await anfrage("/api/bestand", { methode: "PUT", token: TB, rumpf: { bestand: b, etag: g.etag } });
      expect(put.status, `${JSON.stringify(wert)}: ${put.roh}`).toBe(422);
      expect(put.code).toBe(P.TARIFWECHSEL_CODE.EIGENER_WEG);
    }
    expect((await gespeichert()).mandanten[0].tarif).toBe("pro");
  });
});

describe("W-GB2 (4): Schalter-Audit — Defaults & Parsing bleiben strikt unverändert", () => {
  it("CENTRIC_TARIFWECHSEL_ZUSTIMMUNG: Default aus, nur exakt 'true' schaltet ein", () => {
    delete process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG;
    expect(S.tarifwechselAn()).toBe(false);
    for (const wert of ["", "1", "TRUE", "True", " true", "true ", "ja", "yes", "on", "false"]) {
      process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG = wert;
      expect(S.tarifwechselAn(), JSON.stringify(wert)).toBe(false);
    }
    process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG = "true";
    expect(S.tarifwechselAn()).toBe(true);
  });

  it("CENTRIC_TARIFDURCHSETZUNG: Default 'protokoll' (Shadow-Mode), nur aus/protokoll/strikt akzeptiert", () => {
    delete process.env.CENTRIC_TARIFDURCHSETZUNG;
    expect(TZ.tarifDurchsetzungModus()).toBe("protokoll");
    expect(TZ.tarifDurchsetzungModus({})).toBe("protokoll");
    for (const wert of ["", "1", "true", "hard", "strict", "block", "unbekannt"]) {
      expect(TZ.tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: wert }), JSON.stringify(wert)).toBe("protokoll");
    }
    expect(TZ.tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: "aus" })).toBe("aus");
    expect(TZ.tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: " STRIKT " })).toBe("strikt");
    expect(TZ.tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: " Protokoll " })).toBe("protokoll");
  });
});
