/* ==========================================================================
   P11 — Synthetischer HTTP-/Engine-E2E-Test über 19.02, 20.01, 20.03, 22.02

   Durchläuft an den echten Server-Handlern (daten.mjs, einsatzauswertung.mjs,
   mitbestimmung.mjs), dem echten Worker-Rechenpool (planer-rechenpool.mjs /
   planer-auftrag.mjs) und den Fachmodulen eine vollständige Kette ausschließlich
   mit synthetischen Daten:
     1. 19.02  Planvorschlag (planeVorschlag im Worker-Pool) -> Prüfung ->
               Übernahme -> Rücknahme-Liste (ohne PII, mandantentrennend)
     2. 20.01  Plan verbessern (Ruhezeitkonflikt) -> Prüfung -> Bestätigungspflicht
               für Nicht-Bewertetes -> Übernahme -> Rücknahme-Liste -> Rücknahme
               sowie POST /api/vorgaben-probelauf
     3. 20.03  Leitstand-Hinweise (F11/F12/F4) -> Rechenkern-Gegenrechnung
               (passend vs. manipuliert/halluziniert) -> Einsatzauswertung
     4. 22.02  21-Fenster-Verfügbarkeit -> Einsatz-Nachweise (Erfassung, Rollen,
               Vier-Augen) -> Mitbestimmungs-Workflow (/api/mitbestimmung) ->
               BR-Transparenzsicht (/api/bestand inkl. sichtEntwuerfe-Fix,
               /api/br-auswertung k-Anonymität & Zweitsperre, transparenz)
               mit Null-PII-Prüfung
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { einsatzOptInEinstellungen } from "./hilfen/einsatzauswertung-optin.mjs";
import { RECHENPOOL_FREIGABE, rechenpoolFreigabeBericht } from "../server/lib/planer-rechenpool.mjs";
import { rechenkernGegenrechnungErzeugen } from "../server/lib/intelligence/funktionen/rechenkern-gegenrechnung.mjs";
import { leitstandFaktenquelle } from "../server/lib/intelligence/funktionen/leitstand-fakten.mjs";
import { transparenz } from "../server/lib/intelligence/transparenz.mjs";
import { verfuegbarFuer, FENSTER } from "../server/lib/engine/einsatz.mjs";
import { bestandSicht } from "../server/lib/sicht.mjs";
import { gegenstandSnapshotHash } from "../server/lib/mitbestimmung-workflow.mjs";
import { verfuegbarkeitsBild } from "../src/lib/verfuegbarkeit.js";

const STICHTAG = "2026-12-10";
const GESTERN = "2026-12-09";
const YM_AKTUELL = "2026-12";
const YM_PLAN = "2027-01";
const WIRT = "p11e2e.example.test";
const RAUM = "p11-raum";

const TAEGLICH = (n) => ({ mo_do: n, fr: n, sa: n, so: n });

const PII_MARKER = Object.freeze([
  "GEHEIM-VORNAME",
  "GEHEIM-NACHNAME",
  "geheim.p11@example.invalid",
  "DE89370400440532013000",
  "12345678901",
  "12345678A123",
  "GEHEIME-DIAGNOSE-P11",
  "VERTRAULICHE-NOTIZ-P11",
]);

function baueP11Bestand() {
  const b = baueLeerenBetrieb({
    name: "P11 Haus Nord",
    branche: "pflege",
    email: "haus-nord@example.invalid",
    land: "HE",
    raum: RAUM,
  });
  const m = b.mandanten[0];
  m.id = "p11-m1";
  m.einheiten = [
    { id: "e1", name: "Bereich Eins", bedarf: { F: TAEGLICH(2), S: TAEGLICH(1), N: TAEGLICH(0) } },
    { id: "e2", name: "Bereich Zwei", bedarf: { F: TAEGLICH(0), S: TAEGLICH(0), N: TAEGLICH(0) } },
  ];
  const f = m.dienstarten.find((d) => d.id === "F") || m.dienstarten[0];
  const s = m.dienstarten.find((d) => d.id === "S") || m.dienstarten[1];
  const n = m.dienstarten.find((d) => d.id === "N") || {
    id: "N", kurz: "N", name: "Nachtdienst", start: "22:00", ende: "06:00", pause: 30,
  };
  f.mindest = TAEGLICH(2);
  s.mindest = TAEGLICH(1);
  n.mindest = TAEGLICH(0);
  m.dienstarten = [f, s, n];
  m.zyklus = { tage: ["-"], wochen: 1 };
  m.anker = "2026-01-05";
  m.qualifikationen = [
    { id: "q-ablauf", name: "Fortbildung Test", kurz: "FT", ebene: "betrieb", bezug: "person", gueltigMonate: 12, nachweisPflicht: true, fachkraft: false },
  ];
  m.einstellungen = {
    ...m.einstellungen,
    planFreigabePflicht: true,
    ruhezeit: 11,
    maxFolge: 6,
    maxUrlaubJeEinheit: 2,
    ...einsatzOptInEinstellungen({ von: "lt1" }),
    kiSteuerung: {
      betrieb: { an: true, am: "2026-12-01T08:00:00.000Z", vonRolle: "leitung" },
      betriebsratFrage: { antwort: "nein", am: "2026-12-01T08:00:00.000Z", vonRolle: "leitung" },
      planerSchalter: { an: true, am: "2026-12-01T08:00:00.000Z", vonRolle: "leitung" },
      planerModus: { modus: "knopfdruck", am: "2026-12-01T08:00:00.000Z", vonRolle: "leitung" },
    },
    modulprotokoll: [
      { modul: "planer", art: "planer-uebernommen", am: "2026-12-02T09:00:00.000Z", von: "lt1", rolle: "leitung", anzahl: 1 },
      { modul: "anheften", art: "angeheftet", am: "2026-12-02T09:05:00.000Z", von: "lt1", rolle: "leitung" },
      { modul: "vorgaben", art: "vorgabe-angelegt", am: "2026-12-02T09:10:00.000Z", von: "lt1", rolle: "leitung" },
    ],
  };

  const makePerson = (id, rolle, einheitId, extra = {}) => ({
    id,
    vorname: `GEHEIM-VORNAME-${id}`,
    nachname: `GEHEIM-NACHNAME-${id}`,
    email: `${id}.geheim.p11@example.invalid`,
    iban: "DE89370400440532013000",
    steuerId: "12345678901",
    sozialversicherung: "12345678A123",
    geburtstag: "1990-04-15",
    notiz: "VERTRAULICHE-NOTIZ-P11",
    rolle,
    status: "aktiv",
    imSchichtdienst: true,
    eintritt: "2020-01-01",
    bereich: einheitId,
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId }],
    wochenstunden: 40,
    qualifikationen: [],
    ...extra,
  });

  // e1: 6 aktive Schichtpersonen (lt1, pl1, ma1..ma4 >= Mindestgruppe 5) + lt2
  // e2: 2 aktive Personen (maE2a, maE2b < Mindestgruppe 5 -> Sperre + Zweitsperre!)
  const rasterMoFruehAus = Array(21).fill(true);
  rasterMoFruehAus[0] = false; // Mo Vormittag gesperrt

  m.personen = [
    makePerson("lt1", "leitung", "e1", { personalnummer: "1001" }),
    makePerson("lt2", "leitung", "e1", { personalnummer: "1002" }),
    makePerson("pl1", "planer", "e1", { personalnummer: "1003" }),
    makePerson("ma1", "mitarbeiter", "e1", {
      personalnummer: "1004",
      qualifikationen: ["q-ablauf"],
      qualNachweise: [{ qualId: "q-ablauf", ablauf: "2026-12-20", vorhanden: true }],
      verfuegbarkeit: { aktiv: true, raster: rasterMoFruehAus },
      mutterschutz: { aktiv: true, ab: "2026-01-01" },
    }),
    makePerson("ma2", "mitarbeiter", "e1", { personalnummer: "1005", schwerbehindert: { grad: 50 } }),
    makePerson("ma3", "mitarbeiter", "e1", { personalnummer: "1006" }),
    makePerson("ma4", "mitarbeiter", "e1", { personalnummer: "1007" }),
    makePerson("maE2a", "mitarbeiter", "e2", { personalnummer: "2001" }),
    makePerson("maE2b", "mitarbeiter", "e2", { personalnummer: "2002" }),
  ];

  // Vergangener bestätigter Ist-Tag für 20.03 Einsatzauswertung
  m.erfassung = {
    [`ma1|${GESTERN}`]: {
      bestaetigt: true,
      start: "06:00",
      ende: "14:30",
      pause: 30,
      pruefstand: "person",
    },
  };
  // Medizinische Abwesenheit (Art. 9) für Null-PII-Test
  m.abwesenheiten = [
    { id: "abw-krank-1", personId: "maE2a", art: "krank", von: "2026-12-15", bis: "2026-12-16", grund: "GEHEIME-DIAGNOSE-P11" },
  ];
  // Offener Tausch -> F12 & F4 erzeugen Ereignisse
  m.anfragen = [
    { id: "tausch-1", personId: "ma2", typ: "tausch", status: "offen", von: "2026-12-12", bis: "2026-12-12", text: "Tauschwunsch" },
  ];
  // Interne Vorgabe für POST /api/vorgaben-probelauf (und gültige Form für Planungsreife)
  m.vorgaben = [
    {
      id: "v-p11-1",
      name: "Kein Frueh nach Nacht",
      regelart: "musterregel",
      parameter: { art: "verbotenFolge", von: ["N"], dann: ["F"] },
      geltung: { art: "betrieb" },
      staerke: "muss",
      prioritaet: 1,
      status: "aktiv",
      grundlage: { art: "hausregel" },
      bezug: "monat",
    },
  ];
  m.angeheftet = {
    [`ma1|${YM_PLAN}-28`]: { am: "2026-12-01T08:00:00.000Z", vonRolle: "leitung" },
  };
  m.abweichungen = {
    [`maE2a|${YM_AKTUELL}-05`]: "F",
    [`maE2b|${YM_AKTUELL}-05`]: "F",
  };
  m.freigaben = {};
  m.monatsabschluss = {};

  // Zweiter Mandant im selben Raum (Mandantentrennung)
  const b2 = baueLeerenBetrieb({
    name: "P11 Haus Sued",
    branche: "pflege",
    email: "haus-sued@example.invalid",
    land: "HE",
    raum: RAUM,
  });
  const m2 = b2.mandanten[0];
  m2.id = "p11-m2";
  m2.einheiten = [{ id: "e-sued", name: "Sued Eins" }];
  m2.personen = [
    {
      id: "s-lt1",
      vorname: "Sued",
      nachname: "Leitung",
      rolle: "leitung",
      status: "aktiv",
      imSchichtdienst: true,
      eintritt: "2020-01-01",
      bereich: "e-sued",
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e-sued" }],
      wochenstunden: 40,
      qualifikationen: [],
    },
  ];
  b.mandanten.push(m2);
  return b;
}

function assertKeinePii(objekt, label) {
  const txt = JSON.stringify(objekt);
  for (const marker of PII_MARKER) {
    expect(txt, `${label} enthaelt ${marker}`).not.toContain(marker);
  }
}

describe("P11 — Vollstaendiger synthetischer E2E-Ablauf (19.02, 20.01, 20.03, 22.02)", () => {
  let wurzel;
  let store;
  let daten;
  let einsatzauswertung;
  let mitbestimmung;
  let bestandSchreiben;
  let bestandLesenStreng;
  let auswertungenVergessen;
  let poolAufraeumen;
  let reqNr = 0;
  const envBackup = {};
  const tokens = {};
  let basis;

  const call = async (handler, pfad, { methode = "POST", rumpf, token } = {}) => {
    reqNr += 1;
    const req = new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers: {
        host: WIRT,
        origin: `http://${WIRT}`,
        "x-forwarded-for": `10.11.0.${reqNr % 250 || 1}`,
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      ...(methode === "GET" || rumpf === undefined ? {} : { body: JSON.stringify(rumpf) }),
    });
    const res = await handler(req, {});
    const text = await res.text();
    let json = {};
    try { json = text ? JSON.parse(text) : {}; } catch { json = { roh: text }; }
    return { status: res.status, text, data: json };
  };

  const warteAufAuftrag = async (auftragId, token) => {
    for (let i = 0; i < 120; i++) {
      const r = await call(daten, `/api/planer-auftrag/${auftragId}`, { methode: "GET", token });
      expect(r.status, r.text).toBe(200);
      if (["fertig", "fehlgeschlagen", "abgebrochen", "veraltet"].includes(r.data.zustand)) return r.data;
      await new Promise((res) => setTimeout(res, 40));
    }
    throw new Error(`Auftrag ${auftragId} wurde nicht rechtzeitig fertig.`);
  };

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${STICHTAG}T10:00:00.000Z`));
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-p11-e2e-"));
    const envNeu = {
      CENTRIC_DATEN: wurzel,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_PFEFFER: "pfeffer-nur-p11-synthetisch-0123456789abcdef",
      CENTRIC_DEMO: "true",
      CENTRIC_LEITSTAND_HINWEISE: "true",
      CENTRIC_EINSATZ_AUSWERTUNG: "true",
      CENTRIC_VORGABEN_PROBELAUF: "true",
      CENTRIC_BR_GELTUNG_SERVER: "true",
      CENTRIC_MITBESTIMMUNG_WORKFLOW: "true",
    };
    for (const k of Object.keys(envNeu)) envBackup[k] = process.env[k];
    Object.assign(process.env, envNeu);

    const { getStore } = await import("../server/lib/ablage.mjs");
    store = () => getStore({ name: "centric", consistency: "strong" });
    daten = (await import("../server/funktionen/daten.mjs")).default;
    einsatzauswertung = (await import("../server/funktionen/einsatzauswertung.mjs")).default;
    mitbestimmung = (await import("../server/funktionen/mitbestimmung.mjs")).default;
    ({ bestandSchreiben, bestandLesenStreng } = await import("../server/lib/bestand.mjs"));
    ({ auswertungenVergessen } = await import("../server/lib/br-auswertung.mjs"));
    const { planerAuftragPoolSchliessen } = await import("../server/lib/planer-auftrag.mjs");
    poolAufraeumen = planerAuftragPoolSchliessen;
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");

    basis = baueP11Bestand();
    await bestandSchreiben(store(), RAUM, basis, { durch: "P11-Setup" });

    const kontenDef = [
      ["leitung", "P11E-LT01-0001", { rolle: "leitung", person: "lt1", betrieb: 0, mandantId: "p11-m1" }],
      ["leitung2", "P11E-LT02-0002", { rolle: "leitung", person: "lt2", betrieb: 0, mandantId: "p11-m1" }],
      ["planer", "P11E-PL01-0003", { rolle: "planer", person: "pl1", betrieb: 0, mandantId: "p11-m1" }],
      ["mitarbeiter", "P11E-MA01-0004", { rolle: "mitarbeiter", person: "ma1", betrieb: 0, mandantId: "p11-m1" }],
      ["brAlle", "P11E-BR01-0005", { rolle: "betriebsrat", person: null, einheit: "ALLE", betrieb: 0, mandantId: "p11-m1" }],
      ["brE1", "P11E-BR02-0006", { rolle: "betriebsrat", person: null, einheit: "e1", betrieb: 0, mandantId: "p11-m1" }],
      ["brUnklar", "P11E-BR03-0007", { rolle: "betriebsrat", person: null, einheit: null, betrieb: 0, mandantId: "p11-m1" }],
      ["m2Leitung", "P11E-M201-0008", { rolle: "leitung", person: "s-lt1", betrieb: 1, mandantId: "p11-m2" }],
    ];
    for (const [key, code, felder] of kontenDef) {
      await kontoSchreiben(store(), ablageSchluessel(code), {
        name: `P11 ${key}`,
        bestand: RAUM,
        demo: false,
        angelegt: `${STICHTAG}T08:00:00.000Z`,
        ...felder,
      });
      const login = await call(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
      expect(login.status, `${key}: ${login.text}`).toBe(200);
      tokens[key] = login.data.token;
    }
  }, 120000);

  afterAll(async () => {
    vi.useRealTimers();
    if (typeof auswertungenVergessen === "function") auswertungenVergessen();
    if (typeof poolAufraeumen === "function") await poolAufraeumen().catch(() => {});
    for (const [k, v] of Object.entries(envBackup)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("1. 19.02: Rechenpool-Vorschlag -> Übernahme (Prüfung + Bestätigung) -> Rücknahme-Liste & Mandantentrennung", async () => {
    expect(RECHENPOOL_FREIGABE).toBe("freigegeben (E2, 2026-12-31)");
    expect(rechenpoolFreigabeBericht().bereitFuerFreigabe).toBe(false);

    // RBAC fail-closed
    expect((await call(daten, "/api/planer-vorschlag", { token: tokens.mitarbeiter, rumpf: { ym: YM_PLAN } })).status).toBe(403);
    expect((await call(daten, "/api/planer-vorschlag", { token: tokens.brAlle, rumpf: { ym: YM_PLAN } })).status).toBe(403);

    const start = await call(daten, "/api/planer-vorschlag", { token: tokens.leitung, rumpf: { ym: YM_PLAN } });
    expect(start.status, start.text).toBe(202);
    expect(start.data.auftragId).toMatch(/^pa-/);

    // Fremder Mandant sieht keinen Auftrag (kein Existenzorakel)
    const fremd = await call(daten, `/api/planer-auftrag/${start.data.auftragId}`, { methode: "GET", token: tokens.m2Leitung });
    expect(fremd.status).toBe(404);

    const ergebnis = await warteAufAuftrag(start.data.auftragId, tokens.leitung);
    expect(ergebnis.zustand, JSON.stringify(ergebnis)).toBe("fertig");
    expect(ergebnis.ergebnis.ok).toBe(true);
    expect(ergebnis.ergebnis.eintraege.length).toBeGreaterThan(0);
    expect(ergebnis.ergebnis.bericht).toBeTruthy();
    assertKeinePii(ergebnis.ergebnis, "19.02 planer-vorschlag");

    // 21-Fenster-Verfügbarkeit respektiert: ma1 ist Mo Vormittag (04.01., 11.01., 18.01., 25.01.) gesperrt
    const montagFruehVerstoesse = ergebnis.ergebnis.eintraege.filter(
      (e) => e.personId === "ma1" && e.dienstId === "F" && ["2027-01-04", "2027-01-11", "2027-01-18", "2027-01-25"].includes(e.datum),
    );
    expect(montagFruehVerstoesse).toEqual([]);

    const vid = ergebnis.ergebnis.vorschlag;
    const pruef = await call(daten, "/api/planer-uebernahme", {
      token: tokens.leitung,
      rumpf: { vorschlag: vid, auswahl: [0], bestaetigt: false },
    });
    expect(pruef.status, pruef.text).toBe(200);
    expect(pruef.data).toMatchObject({ ok: true, geprueft: true, geschrieben: false, anzahl: 1 });

    const uebern = await call(daten, "/api/planer-uebernahme", {
      token: tokens.leitung,
      rumpf: { vorschlag: vid, auswahl: [0], bestaetigt: true },
    });
    expect(uebern.status, uebern.text).toBe(200);
    expect(uebern.data).toMatchObject({ ok: true, geschrieben: true, anzahl: 1, mitteilungen: { versandt: false } });
    expect(uebern.data.uebernahme).toMatch(/^pu-/);

    const rueckListe = await call(daten, "/api/planer-rueckgaengig-liste", {
      token: tokens.leitung,
      rumpf: { ym: YM_PLAN },
    });
    expect(rueckListe.status, rueckListe.text).toBe(200);
    expect(rueckListe.data.eintraege.some((e) => e.uebernahme === uebern.data.uebernahme)).toBe(true);
    assertKeinePii(rueckListe.data, "19.02 rueckgaengig-liste");
    expect(JSON.stringify(rueckListe.data)).not.toContain('"personId"');
  }, 60000);

  it("2. 20.01: Plan verbessern (Ruhezeitkonflikt) -> Prüfung -> Bestätigungspflicht -> Übernahme -> Rücknahme & Vorgaben-Probelauf", async () => {
    // Deterministischen Ruhezeitkonflikt in e1 einbringen: ma2 hat S am 20.01. und F am 21.01.
    const gelesen = await bestandLesenStreng(store(), RAUM);
    const m1 = gelesen.bestand.mandanten[0];
    const neu = {
      ...gelesen.bestand,
      mandanten: gelesen.bestand.mandanten.map((x) => (x.id === m1.id
        ? { ...x, abweichungen: { ...x.abweichungen, [`ma2|${YM_PLAN}-20`]: "S", [`ma2|${YM_PLAN}-21`]: "F" } }
        : x)),
    };
    await bestandSchreiben(store(), RAUM, neu, { erwarteterStand: gelesen.stand, durch: "P11-Konflikt" });

    // RBAC
    expect((await call(daten, "/api/planer-verbessern", { token: tokens.mitarbeiter, rumpf: { ym: YM_PLAN } })).status).toBe(403);
    expect((await call(daten, "/api/planer-verbessern", { token: tokens.brAlle, rumpf: { ym: YM_PLAN } })).status).toBe(403);

    const start = await call(daten, "/api/planer-verbessern", { token: tokens.leitung, rumpf: { ym: YM_PLAN } });
    expect(start.status, start.text).toBe(202);
    const erg = await warteAufAuftrag(start.data.auftragId, tokens.leitung);
    expect(erg.zustand, JSON.stringify(erg)).toBe("fertig");
    expect(erg.ergebnis.ok).toBe(true);
    expect(erg.ergebnis.aenderungen.length).toBeGreaterThan(0);
    assertKeinePii(erg.ergebnis, "20.01 planer-verbessern");

    const vvid = erg.ergebnis.vorschlag;
    const pruef = await call(daten, "/api/planer-verbessern-uebernahme", {
      token: tokens.leitung,
      rumpf: { vorschlag: vvid, auswahl: [0] },
    });
    expect(pruef.status, pruef.text).toBe(200);
    expect(pruef.data).toMatchObject({ ok: true, geprueft: true, geschrieben: false });

    // Ohne nichtBewertetBestaetigt: fail-closed 409
    const ohneBestaet = await call(daten, "/api/planer-verbessern-uebernahme", {
      token: tokens.leitung,
      rumpf: { vorschlag: vvid, auswahl: [0], bestaetigt: true },
    });
    expect(ohneBestaet.status).toBe(409);
    expect(ohneBestaet.data.code).toBe("bestaetigung-fehlt");

    const uebern = await call(daten, "/api/planer-verbessern-uebernahme", {
      token: tokens.leitung,
      rumpf: { vorschlag: vvid, auswahl: [0], bestaetigt: true, nichtBewertetBestaetigt: true },
    });
    expect(uebern.status, uebern.text).toBe(200);
    expect(uebern.data).toMatchObject({ ok: true, geschrieben: true, mitteilungen: { versandt: false } });

    const rListe = await call(daten, "/api/planer-verbessern-rueckgaengig-liste", {
      token: tokens.leitung,
      rumpf: { ym: YM_PLAN },
    });
    expect(rListe.status, rListe.text).toBe(200);
    expect(rListe.data.eintraege.some((e) => e.uebernahme === uebern.data.uebernahme)).toBe(true);
    assertKeinePii(rListe.data, "20.01 rueckgaengig-liste");

    const rueck = await call(daten, "/api/planer-verbessern-rueckgaengig", {
      token: tokens.leitung,
      rumpf: { uebernahme: uebern.data.uebernahme, bestaetigt: true },
    });
    expect(rueck.status, rueck.text).toBe(200);
    expect(rueck.data).toMatchObject({ ok: true, geschrieben: true });

    // Vorgaben-Probelauf: Leitung 200, Planer/BR/MA 403
    const vp = await call(daten, "/api/vorgaben-probelauf", {
      token: tokens.leitung,
      rumpf: { id: "v-p11-1", ym: YM_PLAN },
    });
    expect(vp.status, vp.text).toBe(200);
    expect(vp.data.ok).toBe(true);
    assertKeinePii(vp.data, "20.01 vorgaben-probelauf");
    expect((await call(daten, "/api/vorgaben-probelauf", { token: tokens.planer, rumpf: { id: "v-p11-1", ym: YM_PLAN } })).status).toBe(403);
    expect((await call(daten, "/api/vorgaben-probelauf", { token: tokens.brAlle, rumpf: { id: "v-p11-1", ym: YM_PLAN } })).status).toBe(403);
  }, 60000);

  it("3. 20.03: Leitstand-Hinweise, Rechenkern-Gegenrechnung (F4/F11/F12) & Einsatzauswertung", async () => {
    const fw = await call(daten, "/api/leitstand-hinweise", { token: tokens.leitung, rumpf: { art: "fruehwarnungen" } });
    const ab = await call(daten, "/api/leitstand-hinweise", { token: tokens.leitung, rumpf: { art: "abschluss", ym: YM_AKTUELL } });
    const br = await call(daten, "/api/leitstand-hinweise", { token: tokens.leitung, rumpf: { art: "briefing" } });
    for (const r of [fw, ab, br]) {
      expect(r.status, r.text).toBe(200);
      expect(r.data.ok).toBe(true);
      assertKeinePii(r.data, `20.03 leitstand ${r.data.art}`);
    }
    expect(fw.data.ereignisse.some((e) => e.art === "nachweisablauf")).toBe(true);
    expect(ab.data.punkte.some((p) => p.art === "tausch_offen")).toBe(true);

    // RBAC
    expect((await call(daten, "/api/leitstand-hinweise", { token: tokens.planer, rumpf: { art: "fruehwarnungen" } })).status).toBe(200);
    expect((await call(daten, "/api/leitstand-hinweise", { token: tokens.planer, rumpf: { art: "briefing" } })).status).toBe(403);
    expect((await call(daten, "/api/leitstand-hinweise", { token: tokens.mitarbeiter, rumpf: { art: "fruehwarnungen" } })).status).toBe(403);
    expect((await call(daten, "/api/leitstand-hinweise", { token: tokens.brAlle, rumpf: { art: "fruehwarnungen" } })).status).toBe(403);

    // Rechenkern-Gegenrechnung gegen den gespeicherten Betriebsstand
    const stand = (await bestandLesenStreng(store(), RAUM)).bestand.mandanten[0];
    const fq = leitstandFaktenquelle(() => STICHTAG);
    const pruefer = rechenkernGegenrechnungErzeugen({ sichtFuer: () => stand, heute: STICHTAG });
    for (const [funktion, zeitraum] of [
      ["F4", { von: STICHTAG, bis: "2026-12-16" }],
      ["F11", { von: STICHTAG, bis: "2026-12-31" }],
      ["F12", { von: "2026-12-01", bis: "2026-12-31" }],
    ]) {
      const fakten = fq({ funktion, sicht: stand, zeitraum });
      expect(fakten.length, funktion).toBeGreaterThan(0);
      expect(pruefer({ ausgabe: { text: `Ereignisanzahl: ${fakten[0].wert}` }, paket: { funktion, zeitraum, fakten } }), funktion)
        .toEqual({ ok: true });
      // Halluzinierte Zahl -> fail-closed false
      expect(pruefer({ ausgabe: { text: "Es gibt 98765 offene Faelle." }, paket: { funktion, zeitraum, fakten } }), `${funktion}-halluz`)
        .toEqual({ ok: false });
      // Manipulierter Fakt -> fail-closed false
      const falsch = [{ ...fakten[0], wert: fakten[0].wert + 1 }, ...fakten.slice(1)];
      expect(pruefer({ ausgabe: { text: `Ereignisanzahl: ${falsch[0].wert}` }, paket: { funktion, zeitraum, fakten: falsch } }), `${funktion}-tamper`)
        .toEqual({ ok: false });
    }

    // Einsatzauswertung (GET): Leitung 200 (06:00–14:30, 30 min Pause = 480 min netto), Planer/MA/BR 403, fremd 404
    const ea = await call(einsatzauswertung, `/api/einsatzauswertung?person=ma1&monat=${YM_AKTUELL}`, {
      methode: "GET",
      token: tokens.leitung,
    });
    expect(ea.status, ea.text).toBe(200);
    const eGestern = ea.data.einsaetze.find((e) => e.tag === GESTERN);
    expect(eGestern).toBeTruthy();
    expect(eGestern.auswertung).toMatchObject({ anwesenheitMin: 510, pauseMin: 30, arbeitMin: 480 });
    expect((await call(einsatzauswertung, `/api/einsatzauswertung?person=ma1&monat=${YM_AKTUELL}`, { methode: "GET", token: tokens.planer })).status).toBe(403);
    expect((await call(einsatzauswertung, `/api/einsatzauswertung?person=ma1&monat=${YM_AKTUELL}`, { methode: "GET", token: tokens.mitarbeiter })).status).toBe(403);
    expect((await call(einsatzauswertung, `/api/einsatzauswertung?person=ma1&monat=${YM_AKTUELL}`, { methode: "GET", token: tokens.brAlle })).status).toBe(403);
    expect((await call(einsatzauswertung, `/api/einsatzauswertung?person=s-lt1&monat=${YM_AKTUELL}`, { methode: "GET", token: tokens.leitung })).status).toBe(404);
  }, 60000);

  it("4. 22.02: Verfuegbarkeit, Einsatz-Nachweise (Vier-Augen), Mitbestimmung & BR-Transparenz ohne PII-Leck", async () => {
    // 21-Fenster-Verfügbarkeit + privates Familienbild ohne Dienst-/Ortsname
    const stand = (await bestandLesenStreng(store(), RAUM)).bestand.mandanten[0];
    const ma1 = stand.personen.find((p) => p.id === "ma1");
    expect(FENSTER).toHaveLength(3);
    expect(verfuegbarFuer(ma1, "2027-01-04", { start: "06:00", ende: "14:00" })).toBe(false);
    expect(verfuegbarFuer(ma1, "2027-01-04", { start: "14:00", ende: "22:00" })).toBe(true);
    const bild = verfuegbarkeitsBild(stand, "ma1", 7);
    expect(bild).toHaveLength(7);
    expect(JSON.stringify(bild)).not.toContain("Fruehdienst");
    expect(JSON.stringify(bild)).not.toContain("P11 Haus Nord");

    // Einsatz-Nachweis: MA erfasst eigenen beendeten Einsatz; Fremderfassung & BR -> 403
    expect((await call(einsatzauswertung, "/api/einsatzauswertung", {
      token: tokens.mitarbeiter,
      rumpf: { aktion: "erfassen", person: "ma2", beginn: `${GESTERN}T06:00`, ende: `${GESTERN}T16:00`, pauseMin: 30, anlass: "notlage", begruendung: "Unberechtigte Fremderfassung" },
    })).status).toBe(403);
    expect((await call(einsatzauswertung, "/api/einsatzauswertung?nachweise=1", { methode: "GET", token: tokens.brAlle })).status).toBe(403);

    const erfMa = await call(einsatzauswertung, "/api/einsatzauswertung", {
      token: tokens.mitarbeiter,
      rumpf: { aktion: "erfassen", person: "ma1", beginn: `${GESTERN}T06:00`, ende: `${GESTERN}T16:30`, pauseMin: 30, anlass: "notlage", begruendung: "Verlaengerter Einsatz zur Testpruefung" },
    });
    expect(erfMa.status, erfMa.text).toBe(200);
    const maListe = await call(einsatzauswertung, "/api/einsatzauswertung?nachweise=1", { methode: "GET", token: tokens.mitarbeiter });
    expect(maListe.status).toBe(200);
    expect(maListe.data.nachweise.every((e) => e.personId === "ma1")).toBe(true);

    // Vier-Augen: lt1 erfasst für ma2 und darf nicht selbst entscheiden; lt2 bestätigt
    const erfLt1 = await call(einsatzauswertung, "/api/einsatzauswertung", {
      token: tokens.leitung,
      rumpf: { aktion: "erfassen", person: "ma2", beginn: `${GESTERN}T06:00`, ende: `${GESTERN}T17:00`, pauseMin: 30, anlass: "sonstiges", begruendung: "Erfassung durch Leitung eins" },
    });
    expect(erfLt1.status, erfLt1.text).toBe(200);
    const selbstEnt = await call(einsatzauswertung, "/api/einsatzauswertung", {
      token: tokens.leitung,
      rumpf: { aktion: "entscheiden", id: erfLt1.data.nachweis.id, entscheidung: "bestaetigen", begruendung: "Eigene Entscheidung muss scheitern" },
    });
    expect(selbstEnt.status).toBe(409);
    expect(selbstEnt.data.code).toBe("VIER_AUGEN");
    const fremdEnt = await call(einsatzauswertung, "/api/einsatzauswertung", {
      token: tokens.leitung2,
      rumpf: { aktion: "entscheiden", id: erfLt1.data.nachweis.id, entscheidung: "bestaetigen", begruendung: "Unabhaengige Zweitpruefung erfolgreich" },
    });
    expect(fremdEnt.status, fremdEnt.text).toBe(200);
    expect(fremdEnt.data.nachweis.status).toBe("bestaetigt");

    // Mitbestimmungs-Workflow: Entwurf unsichtbar für BR, Geltungsbereich e1 isoliert, Hash-Kette gültig
    const snap = { regel: "P11 Transparenz", version: 1 };
    const snapHash = gegenstandSnapshotHash(snap);
    const mbE2 = await call(mitbestimmung, "/api/mitbestimmung", {
      token: tokens.leitung,
      rumpf: { aktion: "anlegen", gegenstand: "regelwerk", titel: "Nur Bereich Zwei", geltungsbereich: "einheit:e2", snapshot: snap },
    });
    expect(mbE2.status, mbE2.text).toBe(200);
    expect((await call(mitbestimmung, "/api/mitbestimmung", { methode: "GET", token: tokens.brAlle })).data.vorgaenge).toEqual([]);
    expect((await call(mitbestimmung, "/api/mitbestimmung", {
      token: tokens.leitung,
      rumpf: { aktion: "uebergang", id: mbE2.data.vorgang.id, zielStatus: "vorgelegt" },
    })).status).toBe(200);
    expect((await call(mitbestimmung, "/api/mitbestimmung", { methode: "GET", token: tokens.brE1 })).data.vorgaenge).toEqual([]);
    expect((await call(mitbestimmung, "/api/mitbestimmung", { methode: "GET", token: tokens.brUnklar })).data.vorgaenge).toEqual([]);
    expect((await call(mitbestimmung, "/api/mitbestimmung", {
      token: tokens.brUnklar,
      rumpf: { aktion: "uebergang", id: mbE2.data.vorgang.id, zielStatus: "stellungnahme", aktuellerSnapshotHash: snapHash },
    })).status).toBe(404);
    for (const zielStatus of ["stellungnahme", "zugestimmt", "wirksam"]) {
      const tr = await call(mitbestimmung, "/api/mitbestimmung", {
        token: tokens.brAlle,
        rumpf: { aktion: "uebergang", id: mbE2.data.vorgang.id, zielStatus, aktuellerSnapshotHash: snapHash },
      });
      expect(tr.status, `${zielStatus}: ${tr.text}`).toBe(200);
    }
    const brAlleVorg = (await call(mitbestimmung, "/api/mitbestimmung", { methode: "GET", token: tokens.brAlle })).data.vorgaenge;
    expect(brAlleVorg).toHaveLength(1);
    expect(brAlleVorg[0]).toMatchObject({ status: "wirksam", verlaufGueltig: true });
    assertKeinePii(brAlleVorg, "22.02 mitbestimmung");

    // BR-Bestandssicht: keine fremde Einheit e2, keine Art.-9-/Vertrags-/Protokoll-Felder, sichtEntwuerfe bleibt intakt
    const brBestand = await call(daten, "/api/bestand", { methode: "GET", token: tokens.brE1 });
    expect(brBestand.status, brBestand.text).toBe(200);
    const bm = brBestand.data.bestand.mandanten[0];
    expect(bm.sichtGeltung).toEqual({ einheit: "e1" });
    expect(bm.personen.some((p) => p.id === "maE2a" || p.id === "maE2b")).toBe(false);
    expect(bm.erfassung).toEqual({});
    expect(bm.angeheftet).toBeUndefined();
    expect(bm.einstellungen.modulprotokoll).toEqual([
      { am: "2026-12-02T09:10:00.000Z", art: "vorgabe-angelegt", modul: "vorgaben" },
    ]);
    const brText = JSON.stringify(bm);
    for (const secret of ["DE89370400440532013000", "12345678901", "12345678A123", "GEHEIME-DIAGNOSE-P11", "VERTRAULICHE-NOTIZ-P11", "mutterschutz", "schwerbehindert", "geburtstag"]) {
      expect(brText, `BR GET /api/bestand enthaelt ${secret}`).not.toContain(secret);
    }
    // Regressionsprüfung: sichtEntwuerfe darf von brGeltungFiltern nicht zu {} geleert werden
    const brMitEntwurf = bestandSicht(
      (await bestandLesenStreng(store(), RAUM)).bestand,
      { rolle: "betriebsrat", person: null, einheit: "e1" },
      stand,
      { betriebsratEntwurfVerbergen: true },
    ).mandanten[0];
    expect(brMitEntwurf.sichtEntwuerfe).toEqual({ heute: STICHTAG });

    // BR-Auswertung: BR_GELTUNG_UNKLAR -> 403, Rollen -> 403, e2 < 5 + Zweitsperre, Null PII
    expect((await call(daten, "/api/br-auswertung", { methode: "GET", token: tokens.brUnklar })).status).toBe(403);
    expect((await call(daten, "/api/br-auswertung", { methode: "GET", token: tokens.mitarbeiter })).status).toBe(403);
    expect((await call(daten, "/api/br-auswertung", { methode: "GET", token: tokens.leitung })).status).toBe(403);

    let brAus = await call(daten, "/api/br-auswertung", { methode: "GET", token: tokens.brAlle });
    let tries = 0;
    while (brAus.status === 202 && tries < 60) {
      tries += 1;
      await new Promise((res) => setTimeout(res, 60));
      brAus = await call(daten, "/api/br-auswertung", { methode: "GET", token: tokens.brAlle });
    }
    expect(brAus.status, brAus.text).toBe(200);
    expect(brAus.data.status).toBe("fertig");
    assertKeinePii(brAus.data.auswertung, "22.02 br-auswertung ALLE");
    for (const p of stand.personen) {
      expect(JSON.stringify(brAus.data.auswertung)).not.toContain(`"${p.id}"`);
    }
    // e1 >= 5 -> entsperrt (sobald Dienste vorhanden), e2 < 5 -> gesperrt + Zweitsperre auf Gesamtzeile
    const zeilenE2 = brAus.data.auswertung.zeilen.filter((z) => z.einheitId === "e2" && z.monat === YM_AKTUELL);
    expect(zeilenE2.length).toBeGreaterThan(0);
    expect(zeilenE2.every((z) => z.gesperrt === true && z.personen === "<5")).toBe(true);
    const zeileGesamt = brAus.data.auswertung.zeilen.filter((z) => z.einheitId === null && z.monat === YM_AKTUELL);
    expect(zeileGesamt.length).toBeGreaterThan(0);
    expect(zeileGesamt.every((z) => z.gesperrt === true)).toBe(true);

    const brAusE1 = await call(daten, "/api/br-auswertung", { methode: "GET", token: tokens.brE1 });
    expect(brAusE1.status, brAusE1.text).toBe(200);
    expect(brAusE1.data.auswertung.geltungsbereich).toBe("e1");
    expect(brAusE1.data.auswertung.standorte).toEqual([]);
    expect(brAusE1.data.auswertung.zeilen.every((z) => z.einheitId === "e1")).toBe(true);
    assertKeinePii(brAusE1.data.auswertung, "22.02 br-auswertung E1");

    // Intelligence-Transparenz für BR ohne Personenbezug, für MA null
    const trBr = transparenz({ betrieb: { an: true }, funktionen: {}, betriebsratFrage: { antwort: "nein" }, pause: { aktiv: false, nr: 0 }, protokoll: [] }, "betriebsrat", { prozess: "an" });
    expect(trBr && trBr.verfuegbar).toBe(true);
    assertKeinePii(trBr, "22.02 transparenz BR");
    expect(transparenz(null, "mitarbeiter", { prozess: "an" })).toBeNull();
  }, 60000);
});
