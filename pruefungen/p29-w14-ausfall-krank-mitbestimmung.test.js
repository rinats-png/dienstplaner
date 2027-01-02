/* ==========================================================================
   P29-W14 — Cross-Modul-Lebenszyklus & Haertung
   IDs: 21.01, 21.03, 24.04, 25.01, 25.02, PB-26, PB-29

   Krankmeldung -> Rueckzug / offener Fall -> Ausfallkette (CENTRIC_AUSFALLKETTE_AN=true)
   -> Ausfall-Vorschlag (F3) -> Urlaubsverfall / Resturlaub
   -> /api/mitbestimmung (CENTRIC_MITBESTIMMUNG_WORKFLOW=true).

   Alle Daten sind rein synthetisch. Keine geschuetzten Wave-25E-Dateien werden geaendert.
   ========================================================================== */
// zeit-ok: reale Server-Endpunkte nutzen Systemzeit; relative Tagesoffsets D1/D2 sichern Determinismus
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { addDays } from "../server/lib/regelwerk.mjs";
import { betriebstag } from "../server/lib/betriebszeit.mjs";
import { AUSFALLKETTE_ZUSTAENDE as Z } from "../server/lib/ausfallkette.mjs";
import { gegenstandSnapshotHash, pruefeWorkflowVerlauf } from "../server/lib/mitbestimmung-workflow.mjs";
import { mitbestimmungSchluessel } from "../server/lib/mitbestimmung-weg.mjs";
import { urlaubsfristen } from "../src/lib/fachlogik.js";
import { resturlaubHinweisNieHinaus } from "../server/lib/resturlaub-hinweise.mjs";

const WIRT = "127.0.0.1:3000";
const MANDANT = "m-w14";
const HEUTE = betriebstag(new Date());
const D1 = addDays(HEUTE, 8);
const D2 = addDays(HEUTE, 10);
const LAUFENDES_JAHR = Number(HEUTE.slice(0, 4));
const ZUSTELL_AM = addDays(HEUTE, -1);

function sammleTexte(wert, pfad = "$", aus = []) {
  if (typeof wert === "string") aus.push({ pfad, text: wert });
  else if (Array.isArray(wert)) wert.forEach((v, i) => sammleTexte(v, `${pfad}[${i}]`, aus));
  else if (wert && typeof wert === "object") {
    for (const [k, v] of Object.entries(wert)) {
      aus.push({ pfad: `${pfad}.${k}`, text: k });
      sammleTexte(v, `${pfad}.${k}`, aus);
    }
  }
  return aus;
}

describe("P29-W14 Cross-Modul: Krankmeldung -> Ausfallkette -> Urlaub -> Mitbestimmung", () => {
  let wurzel;
  let zustand;
  let store;
  let datenHandler;
  let ausfallvorschlagBehandeln;
  let mitbestimmungHandler;
  let B;
  let G;
  let sitzungAnlegen;
  let ausfallNachfassen;
  let ketteSchluessel;
  let warteSchluessel;
  let ketteStartenOderAktualisieren;
  let raumNr = 0;
  let reqNr = 0;
  const altEnv = {};

  const merkeEnv = (k, v) => {
    if (!(k in altEnv)) altEnv[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  };

  const aufruf = async (handler, pfad, { methode = "GET", rumpf, token, ifMatch, origin = `http://${WIRT}` } = {}) => {
    reqNr += 1;
    const headers = {
      host: WIRT,
      "x-forwarded-for": `10.94.${Math.floor(reqNr / 250) % 250}.${reqNr % 250}`,
    };
    if (origin !== null) headers.origin = origin;
    if (methode !== "GET") headers["content-type"] = "application/json";
    if (token) headers.authorization = `Bearer ${token}`;
    if (ifMatch !== undefined && ifMatch !== null) headers["if-match"] = String(ifMatch);
    const req = new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
    });
    const res = await handler(req, {});
    const roh = await res.text();
    let daten = {};
    try { daten = JSON.parse(roh); } catch { /* nicht JSON */ }
    return { status: res.status, daten, roh, headers: res.headers };
  };

  const person = (id, rolle, einheitId = "e1", extra = {}) => ({
    id,
    rolle,
    vorname: `V${id}`,
    nachname: `N${id}`,
    status: "aktiv",
    eintritt: `${LAUFENDES_JAHR - 2}-01-01`,
    austritt: null,
    personalnummer: `PN-${id}`,
    urlaubsanspruch: 30,
    urlaubsuebertrag: 5,
    wochenstunden: 40,
    arbeitstageProWoche: 5,
    zugehoerigkeit: [{ ab: `${LAUFENDES_JAHR - 2}-01-01`, einheitId }],
    qualifikationen: [],
    ...extra,
  });

  const baueBestand = (mandantOverride = {}) => {
    const am = `${ZUSTELL_AM}T08:00:00.000Z`;
    const m = {
      id: MANDANT,
      name: "W14 Testbetrieb",
      branche: "pflege",
      bundesland: "BE",
      status: "aktiv",
      einheiten: [
        { id: "e1", name: "Bereich Eins", versatzTage: 0 },
        { id: "e2", name: "Bereich Zwei", versatzTage: 0 },
      ],
      dienstarten: [
        {
          id: "F",
          name: "Früh",
          kurz: "F",
          start: "06:00",
          ende: "14:00",
          pause: 30,
          mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 },
        },
      ],
      zyklus: ["-"],
      anker: `${LAUFENDES_JAHR}-01-05`,
      einstellungen: {
        ruhezeit: 11,
        maxFolge: 6,
        resturlaubHinweise: "bestaetigung",
        ausfallkette: {
          an: true,
          freigabeRef: "FG-W14-TEST-01",
          zustellpruefungOk: true,
          zustellpruefungAm: ZUSTELL_AM,
          zustellpruefungRef: "ZP-W14-TEST-01",
        },
        kiSteuerung: {
          betrieb: { an: true, am },
          funktionen: { F3: { an: true, am } },
          betriebsratFrage: { antwort: "nein", am, vonRolle: "leitung" },
        },
      },
      qualifikationen: [],
      personen: [
        person("l1", "leitung", "e1"),
        person("p1", "planer", "e1"),
        person("sv1", "subplaner", "e1"),
        person("sv2", "subplaner", "e2"),
        person("a1", "mitarbeiter", "e1"),
        person("a2", "mitarbeiter", "e1"),
        person("a3", "mitarbeiter", "e1"),
        person("a4", "mitarbeiter", "e1"),
        person("a5", "mitarbeiter", "e1"),
      ],
      abweichungen: {
        [`a1|${D1}`]: "F",
        [`a2|${D1}`]: "F",
        [`a1|${D2}`]: "F",
        [`a2|${D2}`]: "F",
      },
      abwesenheiten: [],
      krankmeldungen: [],
      anfragen: [],
      nachrichten: [],
      einspruenge: [],
      erfassung: {},
      einstempeln: {},
      protokoll: [],
      ...mandantOverride,
    };
    return G.personenAngleichen(G.uebergabenAngleichen({ version: 9, mandanten: [m] }));
  };

  const neuerRaum = async (mandantOverride = {}) => {
    const raum = `p29w14-${++raumNr}`;
    await B.bestandSchreiben(store, raum, baueBestand(mandantOverride), { durch: "W14Setup" });
    const mk = async (rolle, pid, extra = {}) => (await sitzungAnlegen({
      bestand: raum,
      name: `Test ${rolle}`,
      rolle,
      person: pid,
      betrieb: 0,
      mandantId: MANDANT,
      einheit: extra.einheit ?? null,
      demo: extra.demo === true,
      nurSicherung: extra.nurSicherung === true,
      intelligence: extra.intelligence === true,
      platzhalter: extra.platzhalter === true,
      zweifaktor: extra.zweifaktor !== false,
    }, 3600 * 1000)).token;
    return {
      raum,
      l1: await mk("leitung", "l1"),
      l1Demo: await mk("leitung", "l1", { demo: true }),
      p1: await mk("planer", "p1"),
      sv1: await mk("subplaner", "sv1"),
      sv2: await mk("subplaner", "sv2"),
      a1: await mk("mitarbeiter", "a1"),
      a2: await mk("mitarbeiter", "a2"),
      a3: await mk("mitarbeiter", "a3"),
      a4: await mk("mitarbeiter", "a4"),
      a5: await mk("mitarbeiter", "a5"),
      brAlle: await mk("betriebsrat", null, { einheit: "ALLE" }),
      brE1: await mk("betriebsrat", null, { einheit: "e1" }),
      brUnklar: await mk("betriebsrat", null, { einheit: null }),
      kunde: await mk("kunde", null),
      betreiber: await mk("betreiber", null),
      sicherung: await mk("leitung", "l1", { nurSicherung: true }),
      intel: await mk("leitung", "l1", { intelligence: true }),
      platzhalter: await mk("leitung", "l1", { platzhalter: true }),
    };
  };

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-p29w14-"));
    zustand = `${wurzel}-zustand`;
    merkeEnv("CENTRIC_DATEN", wurzel);
    merkeEnv("CENTRIC_ZUSTAND", zustand);
    merkeEnv("CENTRIC_ABLAGE", "dateien");
    merkeEnv("CENTRIC_PFEFFER", ["pfeffer", "nur", "p29", "w14", "pruefung", "0123456789"].join("-"));
    merkeEnv("CENTRIC_AUSFALLKETTE_AN", "true");
    merkeEnv("CENTRIC_MITBESTIMMUNG_WORKFLOW", "true");
    merkeEnv("CENTRIC_QA_MODUS", "1");

    vi.resetModules();
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) {
      schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    }
    const { getStore } = await import("../server/lib/ablage.mjs");
    store = getStore({ name: "centric", consistency: "strong" });
    datenHandler = (await import("../server/funktionen/daten.mjs")).default;
    ({ ausfallvorschlagBehandeln } = await import("../server/funktionen/ausfallvorschlag.mjs"));
    mitbestimmungHandler = (await import("../server/funktionen/mitbestimmung.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    G = await import("../server/lib/gestalt.mjs");
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
    ({ ausfallNachfassen, ketteSchluessel, warteSchluessel, ketteStartenOderAktualisieren } = await import("../server/lib/ausfallkette-takt.mjs"));
  }, 120000);

  afterEach(() => {
    merkeEnv("CENTRIC_MITBESTIMMUNG_WORKFLOW", "true");
  });

  afterAll(async () => {
    for (const [k, v] of Object.entries(altEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    for (const d of [wurzel, zustand]) {
      if (d) await rm(d, { recursive: true, force: true });
    }
  });

  it("1. 25.01 + 21.03: Krankmeldung -> offener Fall (RB-5) -> Rueckzug -> Ausfall-Vorschlag ohne Diagnose/Demo-Leak", async () => {
    const x = await neuerRaum();
    const GEHEIM = "DIAGNOSE_W14_GEHEIM";

    // Demo-403 auf Ausfall-Vorschlag (21.03) und kein ausfallketteMaster im Demo-Bestand (21.01)
    const avHandler = (r) => ausfallvorschlagBehandeln(r, true);
    expect((await aufruf(avHandler, "/api/ausfallvorschlag/status", { token: x.l1Demo })).status).toBe(403);
    expect((await aufruf(avHandler, "/api/ausfallvorschlag", {
      methode: "POST",
      token: x.l1Demo,
      rumpf: { ausfaelle: [{ personId: "a1", von: D1 }] },
    })).status).toBe(403);
    const bestandLeit = await aufruf(datenHandler, "/api/bestand", { token: x.l1 });
    expect(bestandLeit.status).toBe(200);
    expect(bestandLeit.daten.ausfallketteMaster).toBe(true);
    const bestandDemo = await aufruf(datenHandler, "/api/bestand", { token: x.l1Demo });
    expect(bestandDemo.status).toBe(200);
    expect(bestandDemo.daten.ausfallketteMaster).toBeUndefined();

    // MA a3 meldet eigene Krankheit (idempotent per clientEventId)
    const m1 = await aufruf(datenHandler, "/api/krankmeldung", {
      methode: "POST",
      token: x.a3,
      rumpf: { aktion: "melden", von: D1, bis: D1, notiz: GEHEIM, clientEventId: "w14-km-a3" },
    });
    expect(m1.status, m1.roh).toBe(200);
    const fallA3 = m1.daten.fall.id;

    const m1Dup = await aufruf(datenHandler, "/api/krankmeldung", {
      methode: "POST",
      token: x.a3,
      rumpf: { aktion: "melden", von: D1, bis: D1, notiz: GEHEIM, clientEventId: "w14-km-a3" },
    });
    expect(m1Dup.status).toBe(200);
    expect(m1Dup.daten.wiederholt).toBe(true);
    expect(m1Dup.daten.fall.id).toBe(fallA3);

    // Offener Fall -> keine Abwesenheit, keine Ausfallkette, RB-5 schliesst a3 aus Ausfall-Vorschlag aus
    const statusLeer = await aufruf(datenHandler, "/api/ausfallkette-status", { token: x.l1 });
    expect(statusLeer.status).toBe(200);
    expect(statusLeer.daten.ketten).toHaveLength(0);

    const avOffen = await aufruf(avHandler, "/api/ausfallvorschlag", {
      methode: "POST",
      token: x.l1,
      rumpf: { ausfaelle: [{ personId: "a1", von: D1 }] },
    });
    expect(avOffen.status, avOffen.roh).toBe(200);
    const idsOffen = [...avOffen.daten.ergebnisse[0].direkt, ...avOffen.daten.ergebnisse[0].nahe].map((k) => k.personId);
    expect(idsOffen).not.toContain("a3"); // kollision-ok: feste synthetische Personen-ID im ID-Array
    expect(avOffen.roh).not.toMatch(/krank|Diagnose|DIAGNOSE_W14_GEHEIM/i);

    // Fremdbereich-SV darf nicht vorlaeufig bestaetigen (404), zustaendige SV schon (200)
    expect((await aufruf(datenHandler, "/api/krankmeldung", {
      methode: "POST",
      token: x.sv2,
      rumpf: { aktion: "vorlaeufig", id: fallA3 },
    })).status).toBe(404);
    expect((await aufruf(datenHandler, "/api/krankmeldung", {
      methode: "POST",
      token: x.sv1,
      rumpf: { aktion: "vorlaeufig", id: fallA3 },
    })).status).toBe(200);

    // Rueckzug durch meldende Person (idempotent abgewiesen mit 409) -> a3 ist wieder Kandidat
    const rz = await aufruf(datenHandler, "/api/krankmeldung", {
      methode: "POST",
      token: x.a3,
      rumpf: { aktion: "zurueckziehen", id: fallA3 },
    });
    expect(rz.status, rz.roh).toBe(200);
    expect(rz.daten.fall.status).toBe("zurueckgezogen");
    const rzDup = await aufruf(datenHandler, "/api/krankmeldung", {
      methode: "POST",
      token: x.a3,
      rumpf: { aktion: "zurueckziehen", id: fallA3 },
    });
    expect(rzDup.status).toBe(409);
    expect(rzDup.daten.code).toBe("SCHRITT_BEREITS");

    const avNachRz = await aufruf(avHandler, "/api/ausfallvorschlag", {
      methode: "POST",
      token: x.l1,
      rumpf: { ausfaelle: [{ personId: "a1", von: D1 }] },
    });
    expect(avNachRz.status).toBe(200);
    const idsNachRz = [...avNachRz.daten.ergebnisse[0].direkt, ...avNachRz.daten.ergebnisse[0].nahe].map((k) => k.personId);
    expect(idsNachRz).toContain("a3");
  }, 60000);

  it("2. 21.01 + 25.02: endgueltige Krankmeldung -> Ausfallkette -> RB-5 Nachpruefung -> Demo-403-Orakelschutz -> Zusage & Ruecknahme", async () => {
    const x = await neuerRaum();

    // a4 hat einen offenen Krankmeldungsfall an D1 -> darf nicht in rangliste landen
    const kmA4 = await aufruf(datenHandler, "/api/krankmeldung", {
      methode: "POST",
      token: x.a4,
      rumpf: { aktion: "melden", von: D1, bis: D1, clientEventId: "w14-km-a4" },
    });
    expect(kmA4.status).toBe(200);

    // a1 meldet Krankheit an D1 und D2; Planung bestaetigt endgueltig -> startet Ausfallketten
    const kmA1 = await aufruf(datenHandler, "/api/krankmeldung", {
      methode: "POST",
      token: x.a1,
      rumpf: { aktion: "melden", von: D1, bis: D1, clientEventId: "w14-km-a1-d1" },
    });
    expect(kmA1.status).toBe(200);
    const bestA1 = await aufruf(datenHandler, "/api/krankmeldung", {
      methode: "POST",
      token: x.p1,
      rumpf: { aktion: "endgueltig", id: kmA1.daten.fall.id },
    });
    expect(bestA1.status, bestA1.roh).toBe(200);
    // Doppelte Bestaetigung -> 409, keine zweite Kette
    expect((await aufruf(datenHandler, "/api/krankmeldung", {
      methode: "POST",
      token: x.p1,
      rumpf: { aktion: "endgueltig", id: kmA1.daten.fall.id },
    })).status).toBe(409);

    const st = await aufruf(datenHandler, "/api/ausfallkette-status", { token: x.l1 });
    expect(st.status).toBe(200);
    expect(st.daten.ketten).toHaveLength(1);
    const kette = st.daten.ketten[0];
    expect(kette.status).toBe(Z.WARTET_ANTWORT);
    expect(kette.rangliste.map((r) => r.personId)).not.toContain("a4"); // kollision-ok: feste synthetische Personen-ID im ID-Array
    expect(kette.offeneAnfragen).toHaveLength(1);
    for (const { pfad, text } of sammleTexte(st.daten)) {
      expect(text.toLowerCase(), pfad).not.toContain("krank");
      expect(text.toLowerCase(), pfad).not.toContain("diagnose");
      expect(pfad, pfad).not.toContain("ausfallPersonId");
    }

    // Rollen- & Demo-403-Schutz auf Status/Steuern + Unit-Scoping SV2 (nurSicherung wird schon am Sitzungstor mit 401 abgewiesen)
    for (const tok of [x.l1Demo, x.brAlle, x.a2, x.intel, x.platzhalter]) {
      expect((await aufruf(datenHandler, "/api/ausfallkette-status", { token: tok })).status).toBe(403);
      expect((await aufruf(datenHandler, "/api/ausfallkette-steuern", {
        methode: "POST",
        token: tok,
        rumpf: { ketteId: kette.id, aktion: "pause" },
      })).status).toBe(403);
    }
    expect((await aufruf(datenHandler, "/api/ausfallkette-status", { token: x.sicherung })).status).toBe(401);
    const stSv2 = await aufruf(datenHandler, "/api/ausfallkette-status", { token: x.sv2 });
    expect(stSv2.status).toBe(200);
    expect(stSv2.daten.ketten).toEqual([]);
    expect((await aufruf(datenHandler, "/api/ausfallkette-steuern", {
      methode: "POST",
      token: x.sv2,
      rumpf: { ketteId: kette.id, aktion: "pause" },
    })).status).toBe(403);

    // Demo- und Zusatzfeld-Haertung auf /api/einsatz-zusagen (kein 404-Orakel!)
    const erstAnf = kette.offeneAnfragen[0];
    const erstToken = erstAnf.personId === "a3" ? x.a3 : x.a5;
    const demoZusage = await aufruf(datenHandler, "/api/einsatz-zusagen", {
      methode: "POST",
      token: x.l1Demo,
      rumpf: { anfrage: erstAnf.anfrageId },
    });
    expect(demoZusage.status).toBe(403);
    expect(demoZusage.daten.code).toBe("keine-berechtigung");

    const extraFeld = await aufruf(datenHandler, "/api/einsatz-zusagen", {
      methode: "POST",
      token: erstToken,
      rumpf: { anfrage: erstAnf.anfrageId, extra: 1 },
    });
    expect(extraFeld.status).toBe(400);
    expect(extraFeld.daten.code).toBe("anfrage-ungueltig");

    // Eingeladene Person meldet sich nach Einladung krank -> Zusage wird mit 409 befund-sperrt abgewiesen, Kette leitet weiter
    const kmEingeladen = await aufruf(datenHandler, "/api/krankmeldung", {
      methode: "POST",
      token: erstToken,
      rumpf: { aktion: "melden", von: D1, bis: D1, clientEventId: "w14-km-eingeladen" },
    });
    expect(kmEingeladen.status).toBe(200);
    const blockedZusage = await aufruf(datenHandler, "/api/einsatz-zusagen", {
      methode: "POST",
      token: erstToken,
      rumpf: { anfrage: erstAnf.anfrageId },
    });
    expect(blockedZusage.status, blockedZusage.roh).toBe(409);
    expect(blockedZusage.daten.code).toBe("befund-sperrt");

    // Naechster Kandidat nimmt an -> Kette wird BESETZT
    const stWeiter = await aufruf(datenHandler, "/api/ausfallkette-status", { token: x.l1 });
    const ketteWeiter = stWeiter.daten.ketten[0];
    expect(ketteWeiter.status).toBe(Z.WARTET_ANTWORT);
    expect(ketteWeiter.offeneAnfragen).toHaveLength(1);
    const zweitAnf = ketteWeiter.offeneAnfragen[0];
    expect(zweitAnf.personId).not.toBe(erstAnf.personId);
    const zweitToken = zweitAnf.personId === "a3" ? x.a3 : x.a5;
    const zusageOk = await aufruf(datenHandler, "/api/einsatz-zusagen", {
      methode: "POST",
      token: zweitToken,
      rumpf: { anfrage: zweitAnf.anfrageId },
    });
    expect(zusageOk.status, zusageOk.roh).toBe(200);
    expect(zusageOk.daten.status).toBe(Z.BESETZT);

    const stBesetzt = await aufruf(datenHandler, "/api/ausfallkette-status", { token: x.l1 });
    expect(stBesetzt.daten.ketten[0].status).toBe(Z.BESETZT);
    expect(stBesetzt.daten.ketten[0].offeneAnfragen).toEqual([]);

    // Zweiter Fall an D2: Ruecknahme der Abwesenheit -> ausfallNachfassen schliesst als GELOEST_EXTERN
    const kmD2 = await aufruf(datenHandler, "/api/krankmeldung", {
      methode: "POST",
      token: x.a2,
      rumpf: { aktion: "melden", von: D2, bis: D2, clientEventId: "w14-km-a2-d2" },
    });
    expect(kmD2.status).toBe(200);
    expect((await aufruf(datenHandler, "/api/krankmeldung", {
      methode: "POST",
      token: x.l1,
      rumpf: { aktion: "endgueltig", id: kmD2.daten.fall.id },
    })).status).toBe(200);
    const stD2 = await aufruf(datenHandler, "/api/ausfallkette-status", { token: x.l1 });
    const ketteD2 = stD2.daten.ketten.find((k) => k.datum === D2);
    expect(ketteD2).toBeTruthy();
    expect(ketteD2.status).toBe(Z.WARTET_ANTWORT);

    // Abwesenheit korrigierend zuruecknehmen (PUT /api/bestand)
    const frisch = await aufruf(datenHandler, "/api/bestand", { token: x.l1 });
    const rohBestand = frisch.daten.bestand;
    const ohneAbw = {
      ...rohBestand,
      mandanten: rohBestand.mandanten.map((m) => (m.id === MANDANT
        ? { ...m, abwesenheiten: (m.abwesenheiten || []).filter((ab) => !(ab.personId === "a2" && ab.von === D2)) }
        : m)),
    };
    const putOk = await aufruf(datenHandler, "/api/bestand", {
      methode: "PUT",
      token: x.l1,
      rumpf: { bestand: ohneAbw, etag: frisch.daten.etag ?? frisch.headers.get("etag") },
      ifMatch: frisch.daten.etag ?? frisch.headers.get("etag"),
    });
    expect(putOk.status, putOk.roh).toBe(200);

    await ausfallNachfassen(store, { jetzt: new Date(Date.now() + 365 * 86_400_000) });
    const nachFassen = await store.get(ketteSchluessel(x.raum, MANDANT, ketteD2.id), { type: "json" });
    expect([Z.GELOEST_EXTERN, Z.ABGEBROCHEN]).toContain(nachFassen.status);
    expect(nachFassen.offeneAnfragen).toEqual([]);
  }, 60000);

  it("3. 21.01 Fehlerabbruch: Schreibfehler in rundeAusfuehren rollt Kette und Warteauftrag sauber zurueck", async () => {
    const x = await neuerRaum();
    // Abwesenheit direkt anlegen damit eine Lücke besteht
    const mit = await B.bestandLesenStreng(store, x.raum);
    const neu = {
      ...mit.bestand,
      mandanten: mit.bestand.mandanten.map((m) => (m.id === MANDANT
        ? { ...m, abwesenheiten: [{ id: "ab-err", personId: "a1", art: "krank", von: D1, bis: D1, notiz: "" }] }
        : m)),
    };
    await B.bestandSchreiben(store, x.raum, neu, { erwarteterStand: mit.stand, durch: "W14Setup" });

    const fehlerStore = new Proxy(store, {
      get(ziel, prop) {
        if (prop === "setJSON" || prop === "setWithMetadata" || prop === "set") {
          return async (key, ...rest) => {
            if (typeof key === "string" && (key === `journal:${x.raum}` || key === x.raum || key.startsWith(`${x.raum}:`))) {
              throw new Error("EIO_SIMULIERT");
            }
            return ziel[prop](key, ...rest);
          };
        }
        const v = ziel[prop];
        return typeof v === "function" ? v.bind(ziel) : v;
      },
    });
    await expect(ketteStartenOderAktualisieren({
      store: fehlerStore,
      raum: x.raum,
      mandantId: MANDANT,
      datum: D1,
      dienstId: "F",
      einheitId: "e1",
      ausloeser: "krankmeldung_endgueltig",
      ausfallPersonId: "a1",
      jetzt: new Date(),
      opt: { an: true },
    })).rejects.toThrow("EIO_SIMULIERT");

    const kettenKeys = await store.list({ prefix: `ausfallkette:${x.raum}:${MANDANT}:` });
    const warteKeys = await store.list({ prefix: `ausfallwarte:${x.raum}:${MANDANT}:` });
    const kList = Array.isArray(kettenKeys) ? kettenKeys : (kettenKeys?.blobs || []);
    const wList = Array.isArray(warteKeys) ? warteKeys : (warteKeys?.blobs || []);
    expect(kList).toHaveLength(0);
    expect(wList).toHaveLength(0);
    expect(await store.get(warteSchluessel(x.raum, MANDANT, "dummy"), { type: "json" })).toBeNull();
  }, 60000);

  it("4. 24.04 Urlaubsverfall & Resturlaub nach Krankmeldung: Determinismus, AU-Schutz, Idempotenz & Testraum-Versandschutz", async () => {
    const x = await neuerRaum();

    // Endgueltige Krankmeldung an D1 im selben Betrieb
    const km = await aufruf(datenHandler, "/api/krankmeldung", {
      methode: "POST",
      token: x.a1,
      rumpf: { aktion: "melden", von: D1, bis: D1, clientEventId: "w14-km-urlaub" },
    });
    expect(km.status).toBe(200);
    expect((await aufruf(datenHandler, "/api/krankmeldung", {
      methode: "POST",
      token: x.l1,
      rumpf: { aktion: "endgueltig", id: km.daten.fall.id },
    })).status).toBe(200);

    // Urlaubskonto einrichten (MA -> 403, Leitung -> 200)
    expect((await aufruf(datenHandler, "/api/urlaubskonto", {
      methode: "POST",
      token: x.a1,
      rumpf: { aktion: "einstellung", einstellung: { ab: LAUFENDES_JAHR } },
    })).status).toBe(403);
    expect((await aufruf(datenHandler, "/api/urlaubskonto", {
      methode: "POST",
      token: x.l1,
      rumpf: { aktion: "einstellung", einstellung: { ab: LAUFENDES_JAHR } },
    })).status).toBe(200);

    // Aufteilung, AU-Vermerk & Hinweis
    expect((await aufruf(datenHandler, "/api/urlaubskonto", {
      methode: "POST",
      token: x.l1,
      rumpf: { aktion: "ereignis", personId: "a1", ereignis: { typ: "aufteilung", jahr: LAUFENDES_JAHR, tage: { mindest: 20, vertrag: 10 } } },
    })).status).toBe(200);
    expect((await aufruf(datenHandler, "/api/urlaubskonto", {
      methode: "POST",
      token: x.l1,
      rumpf: {
        aktion: "ereignis",
        personId: "a1",
        ereignis: { typ: "arbeitsunfaehigkeit", vonTag: D1, bisTag: D1, nachweis: true, langandauernd: false },
      },
    })).status).toBe(200);
    const frist = `${LAUFENDES_JAHR + 1}-03-31`;
    const hinw = await aufruf(datenHandler, "/api/urlaubskonto", {
      methode: "POST",
      token: x.l1,
      rumpf: {
        aktion: "ereignis",
        personId: "a1",
        ereignis: {
          typ: "hinweis",
          posten: [{ jahr: LAUFENDES_JAHR, art: "mindest", tage: 20, fristEnde: frist }],
          aufforderung: true,
          belehrung: true,
          kanal: "app",
          text: "Bitte Resturlaub planen.",
        },
      },
    });
    expect(hinw.status, hinw.roh).toBe(200);
    const hinweisId = hinw.daten.ereignisse[0].id;

    // Kenntnisnahme idempotent; fremde Person 403
    expect((await aufruf(datenHandler, "/api/urlaubskonto", {
      methode: "POST",
      token: x.a2,
      rumpf: { aktion: "ereignis", personId: "a1", ereignis: { typ: "kenntnisnahme", hinweisId, weg: "app" } },
    })).status).toBe(403);
    expect((await aufruf(datenHandler, "/api/urlaubskonto", {
      methode: "POST",
      token: x.a1,
      rumpf: { aktion: "ereignis", personId: "a1", ereignis: { typ: "kenntnisnahme", hinweisId, weg: "app" } },
    })).status).toBe(200);
    const ken2 = await aufruf(datenHandler, "/api/urlaubskonto", {
      methode: "POST",
      token: x.a1,
      rumpf: { aktion: "ereignis", personId: "a1", ereignis: { typ: "kenntnisnahme", hinweisId, weg: "app" } },
    });
    expect(ken2.status).toBe(200);
    expect(ken2.daten.ereignisse).toEqual([]);

    // Vorzeitiger Verfall -> 409 fail-closed
    const verfall = await aufruf(datenHandler, "/api/urlaubskonto", {
      methode: "POST",
      token: x.l1,
      rumpf: {
        aktion: "ereignis",
        personId: "a1",
        ereignis: { typ: "verfall", jahr: LAUFENDES_JAHR, art: "mindest", fristEnde: frist, tage: 1, begruendung: "Vorzeitig" },
      },
    });
    expect(verfall.status).toBe(409);
    expect(verfall.roh).toContain("Der Anspruch bleibt erhalten.");

    // Deterministische Rechnung: Krankheit verbraucht keinen Urlaubstag; Demo-Versandschutz aktiv
    const stand = await B.bestandLesenStreng(store, x.raum);
    const m = stand.bestand.mandanten[0];
    const pA1 = m.personen.find((p) => p.id === "a1");
    const r1 = urlaubsfristen(m, pA1, `${LAUFENDES_JAHR}-12-31`);
    const r2 = urlaubsfristen(m, pA1, `${LAUFENDES_JAHR}-12-31`);
    expect(r1).toEqual(r2);
    expect(r1.jahre[LAUFENDES_JAHR].anspruch).toBe(30);
    expect(r1.jahre[LAUFENDES_JAHR].rest).toBe(35);
    expect(resturlaubHinweisNieHinaus("demo-w14", { ...m, demo: true }, { art: "urlaubVerfaellt" })).toBe(true);
  }, 60000);

  it("5. PB-29 / PB-26 /api/mitbestimmung: Demo-403, Rollenbindung, Idempotenz, Hash-Kette & Fehlerabbruch ohne Inkonsistenz", async () => {
    const x = await neuerRaum();
    const snap = { modul: "ausfallkette-urlaub", datum: D1, fassung: 1 };
    const snapHash = gegenstandSnapshotHash(snap);
    const anlegen = {
      aktion: "anlegen",
      gegenstand: "vereinbarung",
      titel: "Ausfallkette und Resturlaubsregeln",
      geltungsbereich: "einheit:e1",
      snapshot: snap,
      fristBis: addDays(HEUTE, -2),
    };

    // Schalter aus / abweichend -> 404 fail-closed
    for (const val of [undefined, "false", "1", "TRUE"]) {
      merkeEnv("CENTRIC_MITBESTIMMUNG_WORKFLOW", val);
      expect((await aufruf(mitbestimmungHandler, "/api/mitbestimmung", { token: x.l1 })).status).toBe(404);
      expect((await aufruf(mitbestimmungHandler, "/api/mitbestimmung", { methode: "POST", token: x.l1, rumpf: anlegen })).status).toBe(404);
    }
    merkeEnv("CENTRIC_MITBESTIMMUNG_WORKFLOW", "true");

    // Demo-403, Sonderkonten, Altrolle kunde, MA, SV, Betreiber -> 403 (nurSicherung schon am Sitzungstor 401)
    for (const tok of [x.l1Demo, x.intel, x.platzhalter, x.kunde, x.a1, x.sv1, x.betreiber]) {
      expect((await aufruf(mitbestimmungHandler, "/api/mitbestimmung", { token: tok })).status).toBe(403);
      expect((await aufruf(mitbestimmungHandler, "/api/mitbestimmung", { methode: "POST", token: tok, rumpf: anlegen })).status).toBe(403);
    }
    expect((await aufruf(mitbestimmungHandler, "/api/mitbestimmung", { token: x.sicherung })).status).toBe(401);
    // Fremde Herkunft auf POST -> 403
    expect((await aufruf(mitbestimmungHandler, "/api/mitbestimmung", {
      methode: "POST",
      token: x.l1,
      rumpf: anlegen,
      origin: "https://fremd.example",
    })).status).toBe(403);

    // Lebenslauf mit Auflagen, Idempotenz, fehlende Genehmigungsfiktion nach Fristablauf
    const erstellt = await aufruf(mitbestimmungHandler, "/api/mitbestimmung", { methode: "POST", token: x.l1, rumpf: anlegen });
    expect(erstellt.status, erstellt.roh).toBe(200);
    const id = erstellt.daten.vorgang.id;

    // Entwurf fuer BR unsichtbar; Planer kann nicht anlegen
    expect((await aufruf(mitbestimmungHandler, "/api/mitbestimmung", { token: x.brE1 })).daten.vorgaenge).toEqual([]);
    expect((await aufruf(mitbestimmungHandler, "/api/mitbestimmung", { methode: "POST", token: x.p1, rumpf: anlegen })).status).toBe(403);

    const vorlegen = { aktion: "uebergang", id, zielStatus: "vorgelegt" };
    expect((await aufruf(mitbestimmungHandler, "/api/mitbestimmung", { methode: "POST", token: x.l1, rumpf: vorlegen })).status).toBe(200);
    // Doppelter Uebergang (Idempotenz) -> 409 ohne Verlaufsaenderung
    const vorlegenDup = await aufruf(mitbestimmungHandler, "/api/mitbestimmung", { methode: "POST", token: x.l1, rumpf: vorlegen });
    expect([vorlegenDup.status, vorlegenDup.daten.code]).toEqual([409, "UEBERGANG_UNZULAESSIG"]);

    // BR unklar sieht nichts; BR e1 sieht Frist ueberschritten ohne Fiktion
    expect((await aufruf(mitbestimmungHandler, "/api/mitbestimmung", { token: x.brUnklar })).daten.vorgaenge).toEqual([]);
    const sichtBr = (await aufruf(mitbestimmungHandler, "/api/mitbestimmung", { token: x.brE1 })).daten.vorgaenge[0];
    expect(sichtBr.frist).toMatchObject({ fristUeberschritten: true, genehmigtDurchZeitablauf: false, automatischWirksam: false });
    expect(sichtBr.status).toBe("vorgelegt");

    // Stellungnahme + mit_auflagen -> doppelte Auflagenerfuellung abgewiesen -> wirksam nur durch BR
    expect((await aufruf(mitbestimmungHandler, "/api/mitbestimmung", {
      methode: "POST",
      token: x.brE1,
      rumpf: { aktion: "uebergang", id, zielStatus: "stellungnahme", aktuellerSnapshotHash: snapHash },
    })).status).toBe(200);
    expect((await aufruf(mitbestimmungHandler, "/api/mitbestimmung", {
      methode: "POST",
      token: x.l1,
      rumpf: { aktion: "uebergang", id, zielStatus: "zugestimmt", aktuellerSnapshotHash: snapHash },
    })).status).toBe(403);
    expect((await aufruf(mitbestimmungHandler, "/api/mitbestimmung", {
      methode: "POST",
      token: x.brE1,
      rumpf: {
        aktion: "uebergang",
        id,
        zielStatus: "mit_auflagen",
        aktuellerSnapshotHash: snapHash,
        auflagen: [{ id: "A1", text: "Neutraler Benachrichtigungstext geprueft" }],
      },
    })).status).toBe(200);
    const aufOk = await aufruf(mitbestimmungHandler, "/api/mitbestimmung", {
      methode: "POST",
      token: x.l1,
      rumpf: { aktion: "auflage", id, auflageId: "A1", nachweis: "Pruefprotokoll 1", aktuellerSnapshotHash: snapHash },
    });
    expect(aufOk.status, aufOk.roh).toBe(200);
    const aufDup = await aufruf(mitbestimmungHandler, "/api/mitbestimmung", {
      methode: "POST",
      token: x.l1,
      rumpf: { aktion: "auflage", id, auflageId: "A1", nachweis: "Pruefprotokoll 2", aktuellerSnapshotHash: snapHash },
    });
    expect([aufDup.status, aufDup.daten.code]).toEqual([422, "AUFLAGE_BEREITS_ERFUELLT"]);
    expect((await aufruf(mitbestimmungHandler, "/api/mitbestimmung", {
      methode: "POST",
      token: x.l1,
      rumpf: { aktion: "uebergang", id, zielStatus: "wirksam", aktuellerSnapshotHash: snapHash },
    })).status).toBe(403);
    expect((await aufruf(mitbestimmungHandler, "/api/mitbestimmung", {
      methode: "POST",
      token: x.brE1,
      rumpf: { aktion: "uebergang", id, zielStatus: "wirksam", aktuellerSnapshotHash: snapHash },
    })).status).toBe(200);

    const mbKey = mitbestimmungSchluessel(x.raum, MANDANT);
    const abgelegt = await store.get(mbKey, { type: "json" });
    expect(abgelegt.vorgaenge).toHaveLength(1);
    expect(abgelegt.vorgaenge[0].status).toBe("wirksam");
    expect(abgelegt.vorgaenge[0].verlauf).toHaveLength(6);
    expect(pruefeWorkflowVerlauf(abgelegt.vorgaenge[0]).ok).toBe(true);

    // Rollenbindung: herabgestufte Person mit bestehender Leitungs-Sitzung erhaelt sofort 403
    const vorRole = await B.bestandLesenStreng(store, x.raum);
    const nachDemote = {
      ...vorRole.bestand,
      mandanten: vorRole.bestand.mandanten.map((m) => (m.id === MANDANT
        ? { ...m, personen: m.personen.map((p) => (p.id === "l1" ? { ...p, rolle: "mitarbeiter" } : p)) }
        : m)),
    };
    await B.bestandSchreiben(store, x.raum, nachDemote, { erwarteterStand: vorRole.stand, durch: "W14Demote" });
    expect((await aufruf(mitbestimmungHandler, "/api/mitbestimmung", { token: x.l1 })).status).toBe(403);
    expect((await aufruf(mitbestimmungHandler, "/api/mitbestimmung", { methode: "POST", token: x.l1, rumpf: anlegen })).status).toBe(403);

    // Fehlerabbruch ohne Inkonsistenz: beschaedigte oder fremd-mandantengebundene Ablage -> 503 ohne Ueberschreiben
    const kaputt = { v: 1, mandantId: MANDANT, vorgaenge: "kaputt" };
    await store.setJSON(mbKey, kaputt);
    const getKaputt = await aufruf(mitbestimmungHandler, "/api/mitbestimmung", { token: x.brE1 });
    expect([getKaputt.status, getKaputt.daten.code]).toEqual([503, "ABLAGE_BESCHAEDIGT"]);
    const postKaputt = await aufruf(mitbestimmungHandler, "/api/mitbestimmung", { methode: "POST", token: x.p1, rumpf: anlegen });
    expect([postKaputt.status, postKaputt.daten.code]).toEqual([503, "ABLAGE_BESCHAEDIGT"]);
    expect(await store.get(mbKey, { type: "json" })).toEqual(kaputt);

    const fremdMandant = { v: 1, mandantId: "anderer-mandant", vorgaenge: [] };
    await store.setJSON(mbKey, fremdMandant);
    const getFremd = await aufruf(mitbestimmungHandler, "/api/mitbestimmung", { token: x.brE1 });
    expect([getFremd.status, getFremd.daten.code]).toEqual([503, "ABLAGE_BESCHAEDIGT"]);
    expect(await store.get(mbKey, { type: "json" })).toEqual(fremdMandant);
  }, 60000);
});
