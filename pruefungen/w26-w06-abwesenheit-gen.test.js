// zeit-ok: Echte Handler (daten.mjs, mitbestimmung.mjs) und Sitzungen nutzen die reale Systemuhr für den Betriebstag, Sitzungsalter und Zeitstempel der Verlaufsketten.
/* ==========================================================================
   W26-W06 — Abwesenheiten & Genehmigungsprozesse (E2E-Verdrahtung + N-07b-1)

   Ziel-IDs:
     - 24.04  Urlaubskonto, Fristen, Verfall (POST /api/urlaubskonto, PUT-Schutz, Storno, Sichtbarkeit)
     - 25.01  Krankmeldung + Rückzug (POST /api/krankmeldung, Idempotenz, Vier-Augen, 0 Diagnose-Leaks)
     - 25.02  Offene Fälle, Lückenerkennung & Ersatzvorschlag (RB-5 klaerung, ersatzVorbereiten, Ausfallkette AUS & AN)
     - PB-26  Mutterschutz-Sichtbarkeit & Abwesenheiten (Rollenfilter, Planungsregeln, Schreibschutz, MuSchG §§ 5/6)
     - PB-29  Mitbestimmungs-Workflow (/api/mitbestimmung, CENTRIC_MITBESTIMMUNG_WORKFLOW, Rollentrennung, keine Fristfiktion, Sicht)
     - N-07b-1 Isolierter Last-/Grenztest: 500 Mitbestimmungsfälle (VORGAENGE_MAX, Race bei 499->500, 501->422, Hash-Ketten)
               und 500 Anträge / Krankmeldungen in synthetischer Temp-Ablage (KLAERUNG_FAELLE_MAX=50, 0 Leaks, Idempotenz).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { addDays } from "../src/regelwerk.js";
import { urlaubsfristen } from "../src/lib/fachlogik.js";
import { BEI_LEITUNG, VERFALL_FESTSTELLUNG_AN } from "../server/lib/urlaubskonto.mjs";
import { diagnoseHinweis, krankSchrittErlaubt } from "../server/lib/krankmeldung.mjs";
import {
  KLAERUNG_FAELLE_MAX, KLAERUNG_HINWEIS, VORSCHLAG_HINWEIS, ersatzVorbereiten, klaerungGekuerzt,
} from "../server/lib/klaerung.mjs";
import { schutzEinsatz } from "../server/lib/schutzpruefung.mjs";
import { mitbestimmungWorkflowSchalterAn } from "../server/lib/schalter.mjs";
import {
  VORGAENGE_MAX, MITBESTIMMUNG_PRAEFIX, mitbestimmungSchluessel,
} from "../server/lib/mitbestimmung-weg.mjs";
import {
  CENTRIC_MITBESTIMMUNG_WORKFLOW, GENEHMIGT_DURCH_ZEITABLAUF,
  gegenstandSnapshotHash, pruefeWorkflowVerlauf,
} from "../server/lib/mitbestimmung-workflow.mjs";
import { MitbestimmungsWorkflowSicht } from "../src/module/betriebsrat-sicht.js";

const WIRT = "127.0.0.1:3000";
const SCHALTER_MB = "CENTRIC_MITBESTIMMUNG_WORKFLOW";
const JETZT = new Date("2026-12-25T10:00:00Z");
const HEUTE = "2026-12-25";
const JAHR = 2026;
const VORJAHR = 2025;
const ANKER = "2026-12-21";
const D_KRANK = addDays(HEUTE, 7);
const D_KRANK_2 = addDays(HEUTE, 8);
const D_KRANK_3 = addDays(HEUTE, 9);
const D_AUSFALL = addDays(HEUTE, 10);
const D_MU = addDays(HEUTE, 4);
const SNAP = { regel: "Ruhezeit 11h", stand: 2 };
const HASH = gegenstandSnapshotHash(SNAP);
const ANLEGEN = {
  aktion: "anlegen",
  gegenstand: "regelwerk",
  titel: "Ruhezeitregelung Synthetik",
  geltungsbereich: "ALLE",
  snapshot: SNAP,
  fristBis: `${JAHR + 1}-01-31`,
};

const sammelTexte = (wert, pfad = "$", out = []) => {
  if (typeof wert === "string") { out.push({ pfad, text: wert }); return out; }
  if (Array.isArray(wert)) { wert.forEach((v, i) => sammelTexte(v, `${pfad}[${i}]`, out)); return out; }
  if (wert && typeof wert === "object") {
    for (const [k, v] of Object.entries(wert)) sammelTexte(v, `${pfad}.${k}`, out);
  }
  return out;
};

const person = (id, rolle, einheitId = "e1", extra = {}) => ({
  id,
  rolle,
  vorname: `Vor${id}`,
  nachname: `Nach${id}`,
  status: "aktiv",
  eintritt: `${VORJAHR - 2}-01-01`,
  austritt: null,
  personalnummer: `PN-${id}`,
  bereich: einheitId === "ALLE" ? undefined : einheitId,
  zugehoerigkeit: einheitId === "ALLE" ? [] : [{ ab: `${VORJAHR - 2}-01-01`, einheitId }],
  qualifikationen: [],
  urlaubsanspruch: 30,
  urlaubsuebertrag: 0,
  ...extra,
});

const basisMandant = (id = "m1", extra = {}) => ({
  id,
  name: `Betrieb ${id}`,
  branche: "pflege",
  bundesland: "HE",
  status: "aktiv",
  einheiten: [
    { id: "e1", name: "Bereich 1", versatzTage: 0 },
    { id: "e2", name: "Bereich 2", versatzTage: 0 },
  ],
  dienstarten: [
    { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } },
    { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
  ],
  zyklus: ["-"],
  anker: ANKER,
  einstellungen: { ruhezeit: 11, maxFolge: 6 },
  qualifikationen: [],
  personen: [
    person("l1", "leitung", "ALLE"),
    person("p1", "planer", "ALLE"),
    person("sv1", "subplaner", "e1"),
    person("sv2", "subplaner", "e2"),
    person("ma1", "mitarbeiter", "e1"),
    person("ma2", "mitarbeiter", "e1"),
    person("ma3", "mitarbeiter", "e2"),
    person("ku1", "kunde", "ALLE"),
    person("br1", "betriebsrat", "ALLE"),
  ],
  abweichungen: {},
  abwesenheiten: [],
  anfragen: [],
  krankmeldungen: [],
  nachrichten: [],
  erfassung: {},
  einstempeln: {},
  protokoll: [],
  ...extra,
});

const anfrageHelfer = (handler, ipBase = 90) => {
  let nr = 0;
  return async (pfad, { methode = "GET", rumpf, token, headers = {} } = {}) => {
    nr += 1;
    const kopf = {
      host: WIRT,
      origin: `http://${WIRT}`,
      "x-forwarded-for": `10.${ipBase}.${Math.floor(nr / 250) % 250}.${(nr % 250) + 1}`,
      ...headers,
    };
    if (methode !== "GET" && rumpf !== undefined) kopf["content-type"] = "application/json";
    if (token) kopf.authorization = `Bearer ${token}`;
    const res = await handler(new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers: kopf,
      ...(methode === "GET" || rumpf === undefined ? {} : { body: typeof rumpf === "string" ? rumpf : JSON.stringify(rumpf) }),
    }), {});
    const text = await res.text();
    let data = {};
    try { data = JSON.parse(text); } catch { /* leer */ }
    return { status: res.status, text, data, headers: res.headers, etag: res.headers.get("etag") };
  };
};

describe("W26-W06 E2E: 24.04, 25.01, 25.02 (AUS), PB-26, PB-29 & N-07b-1 (500 Last/Grenzen)", () => {
  let wurzel, zustand, laden, datenHandler, mbHandler, mbMod, B, G, sitzungAnlegen, schutz;
  let rDaten, rMb, raumNr = 0;
  const origEnv = {
    CENTRIC_DATEN: process.env.CENTRIC_DATEN,
    CENTRIC_ZUSTAND: process.env.CENTRIC_ZUSTAND,
    CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
    CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
    CENTRIC_AUSFALLKETTE_AN: process.env.CENTRIC_AUSFALLKETTE_AN,
  };

  const raumAnlegen = async (mandanten = [basisMandant("m1")]) => {
    const raum = `w26-w06-${++raumNr}`;
    const b = G.personenAngleichen(G.uebergabenAngleichen({ version: 9, mandanten }));
    await B.bestandSchreiben(laden(), raum, b, { durch: "Pruefung" });
    const tok = async (rolle, personId, mandantId = "m1", betrieb = 0, extra = {}) => (await sitzungAnlegen({
      bestand: raum,
      name: `Test ${rolle}`,
      rolle,
      person: personId,
      betrieb,
      mandantId,
      ...extra,
    }, 3600 * 1000)).token;
    return {
      raum,
      l1: await tok("leitung", "l1", "m1", 0, { zweifaktor: true }),
      p1: await tok("planer", "p1"),
      sv1: await tok("subplaner", "sv1"),
      sv2: await tok("subplaner", "sv2"),
      ma1: await tok("mitarbeiter", "ma1"),
      ma2: await tok("mitarbeiter", "ma2"),
      ma3: await tok("mitarbeiter", "ma3"),
      ku1: await tok("kunde", "ku1"),
      brAlle: await tok("betriebsrat", null, "m1", 0, { einheit: "ALLE" }),
      brE1: await tok("betriebsrat", null, "m1", 0, { einheit: "e1" }),
      brUnklar: await tok("betriebsrat", null, "m1", 0, { einheit: null }),
      betreiber: await tok("betreiber", null),
      demo: await tok("leitung", "l1", "m1", 0, { demo: true }),
      nurSich: await tok("leitung", "l1", "m1", 0, { nurSicherung: true }),
      intel: await tok("leitung", "l1", "m1", 0, { intelligence: true }),
      platz: await tok("leitung", "l1", "m1", 0, { platzhalter: true }),
      tok,
    };
  };

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w26-w06-"));
    zustand = `${wurzel}-zustand`;
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ZUSTAND = zustand;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-synthetisch-w26-w06-0123456789";
    delete process.env.CENTRIC_AUSFALLKETTE_AN;
    delete process.env[SCHALTER_MB];

    schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) {
      schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    }
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    datenHandler = (await import("../server/funktionen/daten.mjs")).default;
    mbMod = await import("../server/funktionen/mitbestimmung.mjs");
    mbHandler = mbMod.default;
    B = await import("../server/lib/bestand.mjs");
    G = await import("../server/lib/gestalt.mjs");
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
    rDaten = anfrageHelfer(datenHandler, 91);
    rMb = anfrageHelfer(mbHandler, 92);
  }, 120000);

  afterEach(() => {
    delete process.env[SCHALTER_MB];
  });

  afterAll(async () => {
    delete process.env[SCHALTER_MB];
    for (const [k, v] of Object.entries(origEnv)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    for (const d of [wurzel, zustand]) {
      if (d) await rm(d, { recursive: true, force: true });
    }
  });

  it("24.04 Urlaubskonto, Fristen, Verfall (Sperre vor Frist & ohne Kenntnis, Feststellung nach Frist + Storno), PUT-Schutz & Rollensicht", async () => {
    expect(VERFALL_FESTSTELLUNG_AN).toBe(true);
    const mFremd = basisMandant("m2", {
      personen: [person("l2", "leitung", "ALLE"), person("f1", "mitarbeiter", "e1")],
    });
    const m1 = basisMandant("m1");
    m1.personen = m1.personen.map((p) => (p.id === "ma1"
      ? { ...p, arbeitszeitverteilung: [{ ab: `${VORJAHR - 2}-01-01`, tage: [1, 2, 3, 4, 5] }] }
      : p));
    const x = await raumAnlegen([m1, mFremd]);
    const frLeit = await x.tok("leitung", "l2", "m2", 1, { zweifaktor: true });

    // Vor Aktivierung: MA 403, Leitung 409
    expect((await rDaten("/api/urlaubskonto", {
      methode: "POST", token: x.ma1, rumpf: { aktion: "einstellung", einstellung: { ab: VORJAHR } },
    })).status).toBe(403);
    expect((await rDaten("/api/urlaubskonto", {
      methode: "POST", token: x.l1,
      rumpf: { aktion: "ereignis", personId: "ma1", ereignis: { typ: "pruefvermerk", jahr: VORJAHR, text: "Test" } },
    })).status).toBe(409);

    // Einstellung ab VORJAHR (möglich, da urlaubsuebertrag = 0)
    const einst = await rDaten("/api/urlaubskonto", {
      methode: "POST", token: x.l1, rumpf: { aktion: "einstellung", einstellung: { ab: VORJAHR } },
    });
    expect(einst.status, einst.text).toBe(200);

    // PUT /api/bestand darf urlaubskonten / einstellungen.urlaubsfristen nicht fälschen
    const getL = await rDaten("/api/bestand", { token: x.l1 });
    expect(getL.status).toBe(200);
    const gefaelscht = structuredClone(getL.data.bestand);
    gefaelscht.mandanten[0].urlaubskonten = {
      ma1: { ereignisse: [{ id: "fake-1", typ: "korrektur", jahr: JAHR, art: "mindest", tage: 99, grund: "Fake" }] },
    };
    gefaelscht.mandanten[0].einstellungen.urlaubsfristen = { ab: VORJAHR - 5 };
    const putForge = await rDaten("/api/bestand", {
      methode: "PUT", token: x.l1, rumpf: { bestand: gefaelscht, etag: getL.data.etag },
    });
    expect(putForge.status, putForge.text).toBe(200);
    const nachForge = await rDaten("/api/bestand", { token: x.l1 });
    expect(nachForge.data.bestand.mandanten[0].urlaubskonten?.ma1?.ereignisse || []).toEqual([]);
    expect(nachForge.data.bestand.mandanten[0].einstellungen.urlaubsfristen.ab).toBe(VORJAHR);

    // Aufteilung + Hinweis (laufendes Jahr) + Kenntnisnahme (idempotent) + Verfall vor Frist (409)
    expect((await rDaten("/api/urlaubskonto", {
      methode: "POST", token: x.l1,
      rumpf: { aktion: "ereignis", personId: "ma1", ereignis: { typ: "aufteilung", jahr: JAHR, tage: { mindest: 20, vertrag: 10 } } },
    })).status).toBe(200);
    const fristZukunft = `${JAHR + 1}-03-31`;
    const hinw = await rDaten("/api/urlaubskonto", {
      methode: "POST", token: x.l1,
      rumpf: {
        aktion: "ereignis",
        personId: "ma1",
        ereignis: {
          typ: "hinweis",
          posten: [{ jahr: JAHR, art: "mindest", tage: 20, fristEnde: fristZukunft }],
          aufforderung: true, belehrung: true, kanal: "app", text: "Bitte Resturlaub planen.",
        },
      },
    });
    expect(hinw.status, hinw.text).toBe(200);
    const hinweisId = hinw.data.ereignisse[0].id;

    // Fremder MA / Fremdmandant abgewiesen
    expect((await rDaten("/api/urlaubskonto", {
      methode: "POST", token: x.ma2,
      rumpf: { aktion: "ereignis", personId: "ma1", ereignis: { typ: "kenntnisnahme", hinweisId, weg: "app" } },
    })).status).toBe(403);
    expect((await rDaten("/api/urlaubskonto", {
      methode: "POST", token: frLeit, rumpf: { aktion: "einstellung", einstellung: { ab: VORJAHR } },
    })).status).toBe(200);
    expect((await rDaten("/api/urlaubskonto", {
      methode: "POST", token: frLeit,
      rumpf: { aktion: "ereignis", personId: "ma1", ereignis: { typ: "pruefvermerk", jahr: JAHR, text: "Fremd" } },
    })).status).toBe(404);

    // Eigene Kenntnisnahme doppelt -> idempotent
    const k1 = await rDaten("/api/urlaubskonto", {
      methode: "POST", token: x.ma1,
      rumpf: { aktion: "ereignis", personId: "ma1", ereignis: { typ: "kenntnisnahme", hinweisId, weg: "app" } },
    });
    expect(k1.status, k1.text).toBe(200);
    const k2 = await rDaten("/api/urlaubskonto", {
      methode: "POST", token: x.ma1,
      rumpf: { aktion: "ereignis", personId: "ma1", ereignis: { typ: "kenntnisnahme", hinweisId, weg: "app" } },
    });
    expect(k2.status, k2.text).toBe(200);
    expect(k2.data.ereignisse).toEqual([]);

    // Verfall vor Fristablauf -> fail-closed 409
    const vFrueh = await rDaten("/api/urlaubskonto", {
      methode: "POST", token: x.l1,
      rumpf: {
        aktion: "ereignis",
        personId: "ma1",
        ereignis: { typ: "verfall", jahr: JAHR, art: "mindest", fristEnde: fristZukunft, tage: 1, begruendung: "Zu früh" },
      },
    });
    expect(vFrueh.status).toBe(409);
    expect(vFrueh.text).toContain("Der Anspruch bleibt erhalten.");

    // Abgelaufene Frist (VORJAHR-12-31) OHNE Kenntnisnahme -> 409
    expect((await rDaten("/api/urlaubskonto", {
      methode: "POST", token: x.l1,
      rumpf: { aktion: "ereignis", personId: "ma1", ereignis: { typ: "aufteilung", jahr: VORJAHR, tage: { mindest: 20, vertrag: 10 } } },
    })).status).toBe(200);
    const vOhneHinw = await rDaten("/api/urlaubskonto", {
      methode: "POST", token: x.l1,
      rumpf: {
        aktion: "ereignis",
        personId: "ma1",
        ereignis: { typ: "verfall", jahr: VORJAHR, art: "mindest", fristEnde: `${VORJAHR}-12-31`, tage: 2, begruendung: "Ohne Hinweis" },
      },
    });
    expect(vOhneHinw.status).toBe(409);
    expect(vOhneHinw.text).toContain("Der Anspruch bleibt erhalten.");

    // Historisch dokumentierter Hinweis + Kenntnisnahme -> Verfall über HTTP zulässig und stornierbar
    const rohVor = await B.bestandLesen(laden(), x.raum);
    const mVor = rohVor.bestand.mandanten[0];
    const hAltId = "uk-alt-hinw-1";
    mVor.urlaubskonten.ma1.ereignisse.push(
      {
        id: hAltId, typ: "hinweis", am: `${VORJAHR}-06-01T08:00:00.000Z`,
        von: { personId: "l1", name: "Test leitung", rolle: "leitung" },
        posten: [{ jahr: VORJAHR, art: "mindest", tage: 20, fristEnde: `${VORJAHR}-12-31` }],
        aufforderung: true, belehrung: true, kanal: "post", text: "Historischer Hinweis",
      },
      {
        id: "uk-alt-ken-1", typ: "kenntnisnahme", am: `${VORJAHR}-06-03T08:00:00.000Z`,
        von: { personId: "ma1", name: "Vor ma1", rolle: "mitarbeiter" },
        hinweisId: hAltId, weg: "app", datum: `${VORJAHR}-06-03`,
      },
    );
    await B.bestandSchreiben(laden(), x.raum, rohVor.bestand, { erwarteterStand: rohVor.stand, durch: "Pruefung" });

    const vOk = await rDaten("/api/urlaubskonto", {
      methode: "POST", token: x.l1,
      rumpf: {
        aktion: "ereignis",
        personId: "ma1",
        ereignis: { typ: "verfall", jahr: VORJAHR, art: "mindest", fristEnde: `${VORJAHR}-12-31`, tage: 2, begruendung: "Nachgewiesen abgelaufen" },
      },
    });
    expect(vOk.status, vOk.text).toBe(200);
    const verfallId = vOk.data.ereignisse[0].id;
    const stornoOk = await rDaten("/api/urlaubskonto", {
      methode: "POST", token: x.l1,
      rumpf: { aktion: "ereignis", personId: "ma1", ereignis: { typ: "storno", bezug: verfallId, grund: "Korrektur nach Prüfung" } },
    });
    expect(stornoOk.status, stornoOk.text).toBe(200);

    // Rollensicht & Determinismus
    const [sL, sP, sSv, sMa, sBr] = await Promise.all([
      rDaten("/api/bestand", { token: x.l1 }),
      rDaten("/api/bestand", { token: x.p1 }),
      rDaten("/api/bestand", { token: x.sv1 }),
      rDaten("/api/bestand", { token: x.ma1 }),
      rDaten("/api/bestand", { token: x.brAlle }),
    ]);
    expect(sL.data.bestand.mandanten[0].urlaubskonten.ma1.ereignisse.length).toBeGreaterThanOrEqual(6);
    expect(sP.data.bestand.mandanten[0].urlaubskonten.ma1).toEqual(BEI_LEITUNG);
    expect(sSv.data.bestand.mandanten[0].urlaubskonten.ma1).toBeUndefined();
    expect(sMa.data.bestand.mandanten[0].urlaubskonten.ma1.ereignisse.length).toBeGreaterThanOrEqual(6);
    expect(sMa.data.bestand.mandanten[0].urlaubskonten.ma2).toBeUndefined();
    expect(sBr.data.bestand.mandanten[0].urlaubskonten).toBeUndefined();

    const mL = sL.data.bestand.mandanten[0];
    const pMa = mL.personen.find((p) => p.id === "ma1");
    expect(urlaubsfristen(mL, pMa, HEUTE)).toEqual(urlaubsfristen(mL, pMa, HEUTE));
  }, 60000);

  it("25.01 Krankmeldung + Rückzug: Idempotenz, Vier-Augen, 2-Stufen-Flow & 0 Diagnose-/PII-Leaks", async () => {
    const GEHEIM = "DIAGNOSE_J11_SYNTH_W06";
    expect(diagnoseHinweis("J11 Grippe")).toBeTruthy();
    expect(krankSchrittErlaubt("subplaner", "vorlaeufig")).toBe(true);
    expect(krankSchrittErlaubt("subplaner", "endgueltig")).toBe(false);
    expect(krankSchrittErlaubt("kunde", "endgueltig")).toBe(false);

    const x = await raumAnlegen([basisMandant("m1"), basisMandant("m2", { personen: [person("l2", "leitung", "ALLE")] })]);
    const frLeit = await x.tok("leitung", "l2", "m2", 1, { zweifaktor: true });

    // Rechte: BR 403, MA fremd 403
    expect((await rDaten("/api/krankmeldung", {
      methode: "POST", token: x.brAlle, rumpf: { aktion: "melden", von: D_KRANK, bis: D_KRANK },
    })).status).toBe(403);
    expect((await rDaten("/api/krankmeldung", {
      methode: "POST", token: x.ma1, rumpf: { aktion: "melden", personId: "ma2", von: D_KRANK, bis: D_KRANK },
    })).status).toBe(403);

    // Meldung + Idempotenz (clientEventId)
    const m1 = await rDaten("/api/krankmeldung", {
      methode: "POST", token: x.ma1,
      rumpf: { aktion: "melden", von: D_KRANK, bis: D_KRANK, notiz: GEHEIM, clientEventId: "ev-w06-km-1" },
    });
    expect(m1.status, m1.text).toBe(200);
    const id1 = m1.data.fall.id;
    const m1Dup = await rDaten("/api/krankmeldung", {
      methode: "POST", token: x.ma1,
      rumpf: { aktion: "melden", von: D_KRANK, bis: D_KRANK, notiz: GEHEIM, clientEventId: "ev-w06-km-1" },
    });
    expect(m1Dup.status).toBe(200);
    expect(m1Dup.data.wiederholt).toBe(true);
    expect(m1Dup.data.fall.id).toBe(id1);

    // Keine Leaks an fremde Rollen/Bereiche/Mandanten; SV1 sieht Fall ohne Anmerkung/Verlauf
    for (const tok of [x.ma2, x.brAlle, x.sv2, frLeit]) {
      const s = await rDaten("/api/bestand", { token: tok });
      expect(s.text).not.toContain(GEHEIM);
      expect(s.text).not.toContain(id1);
    }
    const sv1Stand = await rDaten("/api/bestand", { token: x.sv1 });
    expect(sv1Stand.text).not.toContain(GEHEIM);
    const fallSv1 = sv1Stand.data.bestand.mandanten[0].krankmeldungen.find((f) => f.id === id1);
    expect(fallSv1).toMatchObject({ id: id1, personId: "ma1", von: D_KRANK, bis: D_KRANK, status: "eingegangen" });
    expect(fallSv1.notiz).toBeUndefined();
    expect(fallSv1.verlauf).toBeUndefined();

    // Rückzug: Fremder 404, MA selbst endgültig 403, Melder 200, Wiederholung 409
    expect((await rDaten("/api/krankmeldung", {
      methode: "POST", token: x.ma2, rumpf: { aktion: "zurueckziehen", id: id1 },
    })).status).toBe(404);
    expect((await rDaten("/api/krankmeldung", {
      methode: "POST", token: x.ma1, rumpf: { aktion: "endgueltig", id: id1 },
    })).status).toBe(403);
    const rz = await rDaten("/api/krankmeldung", {
      methode: "POST", token: x.ma1, rumpf: { aktion: "zurueckziehen", id: id1 },
    });
    expect(rz.status).toBe(200);
    expect(rz.data.fall.status).toBe("zurueckgezogen");
    const rzDup = await rDaten("/api/krankmeldung", {
      methode: "POST", token: x.ma1, rumpf: { aktion: "zurueckziehen", id: id1 },
    });
    expect(rzDup.status).toBe(409);
    expect(rzDup.data.code).toBe("SCHRITT_BEREITS");

    // Vier-Augen bei Eigenmeldung von Leitung
    const eigenL = await rDaten("/api/krankmeldung", {
      methode: "POST", token: x.l1, rumpf: { aktion: "melden", von: D_KRANK_3, bis: D_KRANK_3, clientEventId: "ev-w06-l1" },
    });
    expect(eigenL.status).toBe(200);
    const vierAugen = await rDaten("/api/krankmeldung", {
      methode: "POST", token: x.l1, rumpf: { aktion: "endgueltig", id: eigenL.data.fall.id },
    });
    expect(vierAugen.status).toBe(403);
    expect(vierAugen.data.code).toBe("VIER_AUGEN");

    // Zweistufige Bestätigung: MA melden -> SV1 vorläufig (SV2 404) -> Leitung endgültig -> Abwesenheit wirksam
    const m2 = await rDaten("/api/krankmeldung", {
      methode: "POST", token: x.ma1, rumpf: { aktion: "melden", von: D_KRANK_2, bis: D_KRANK_2, clientEventId: "ev-w06-km-2" },
    });
    const id2 = m2.data.fall.id;
    expect((await rDaten("/api/krankmeldung", {
      methode: "POST", token: x.sv2, rumpf: { aktion: "vorlaeufig", id: id2 },
    })).status).toBe(404);
    expect((await rDaten("/api/krankmeldung", {
      methode: "POST", token: x.sv1, rumpf: { aktion: "vorlaeufig", id: id2 },
    })).status).toBe(200);
    const endg = await rDaten("/api/krankmeldung", {
      methode: "POST", token: x.l1, rumpf: { aktion: "endgueltig", id: id2 },
    });
    expect(endg.status, endg.text).toBe(200);
    expect(endg.data.fall.status).toBe("endgueltig_bestaetigt");
    const leitStand = await rDaten("/api/bestand", { token: x.l1 });
    const abw = leitStand.data.bestand.mandanten[0].abwesenheiten;
    expect(abw.some((a) => a.personId === "ma1" && a.von === D_KRANK && a.art === "krank")).toBe(false);
    expect(abw.some((a) => a.personId === "ma1" && a.von === D_KRANK_2 && a.art === "krank")).toBe(true);
  }, 60000);

  it("25.02 (Schalter AUS) Offene Fälle, klaerung-Markierung, Lückenerkennung & Ersatzvorschlag ohne Planänderung", async () => {
    const x = await raumAnlegen([basisMandant("m1")]);
    expect((await rDaten("/api/ausfallkette-status", { token: x.l1 })).status).toBe(404);
    expect((await rDaten("/api/ausfallkette-steuern", {
      methode: "POST", token: x.l1, rumpf: { ketteId: "ak-dummy", aktion: "pause" },
    })).status).toBe(404);

    // Zwei Personen mit Früh-Schicht in e1, eine in e2 -> Ausfall ma1 erzeugt Lücke (1 fehlt bei mindest 2)
    const roh = await B.bestandLesen(laden(), x.raum);
    const m = roh.bestand.mandanten[0];
    m.abwesenheiten = [];
    m.abweichungen = {
      [`ma1|${D_AUSFALL}`]: "F",
      [`ma2|${D_AUSFALL}`]: "F",
      [`ma3|${D_AUSFALL}`]: "-",
    };
    await B.bestandSchreiben(laden(), x.raum, roh.bestand, { erwarteterStand: roh.stand, durch: "Pruefung" });

    const melden = await rDaten("/api/krankmeldung", {
      methode: "POST", token: x.ma1,
      rumpf: { aktion: "melden", von: D_AUSFALL, bis: D_AUSFALL, notiz: "Offen-Luecke-Test" },
    });
    expect(melden.status).toBe(200);
    const fallId = melden.data.fall.id;

    // GET /api/bestand liefert klaerung für Leitung, Planer, zuständige SV1 — nicht für MA, BR, SV2
    const [sL, sP, sSv1, sSv2, sMa, sBr] = await Promise.all([
      rDaten("/api/bestand", { token: x.l1 }),
      rDaten("/api/bestand", { token: x.p1 }),
      rDaten("/api/bestand", { token: x.sv1 }),
      rDaten("/api/bestand", { token: x.sv2 }),
      rDaten("/api/bestand", { token: x.ma1 }),
      rDaten("/api/bestand", { token: x.brAlle }),
    ]);
    for (const resp of [sL, sP, sSv1]) {
      const kl = resp.data.bestand.mandanten[0].klaerung;
      expect(Array.isArray(kl) && kl.length === 1).toBe(true);
      expect(kl[0]).toMatchObject({ fallId, personId: "ma1", datum: D_AUSFALL, dienstId: "F", hinweis: KLAERUNG_HINWEIS });
      expect(JSON.stringify(kl).toLowerCase()).not.toContain("krank");
    }
    expect(sSv2.data.bestand.mandanten[0].klaerung || []).toEqual([]);
    expect(sMa.data.bestand.mandanten[0].klaerung).toBeUndefined();
    expect(sBr.data.bestand.mandanten[0].klaerung).toBeUndefined();

    // Lückenerkennung & Ersatzvorschlag auf gedachter Kopie (Plan bleibt unverändert)
    const mPlan = sL.data.bestand.mandanten[0];
    const vorschlaege = ersatzVorbereiten(mPlan, { fallId });
    expect(vorschlaege).toHaveLength(1);
    expect(vorschlaege[0]).toMatchObject({
      fallId, personId: "ma1", datum: D_AUSFALL, dienstId: "F", hinweis: VORSCHLAG_HINWEIS,
    });
    expect(vorschlaege[0].besetzung.fehlt).toBeGreaterThanOrEqual(1);
    expect(vorschlaege[0].besetzung.ohne).toBeLessThan(vorschlaege[0].besetzung.jetzt);
    expect(mPlan.abwesenheiten).toEqual([]);

    // PUT /api/bestand speichert abgeleitetes Feld `klaerung` niemals
    const putKl = await rDaten("/api/bestand", {
      methode: "PUT", token: x.l1, rumpf: { bestand: sL.data.bestand, etag: sL.data.etag },
    });
    expect(putKl.status, putKl.text).toBe(200);
    const gespeichert = (await B.bestandLesen(laden(), x.raum)).bestand.mandanten[0];
    expect(gespeichert.klaerung).toBeUndefined();
  }, 60000);

  it("PB-26 Mutterschutz-Sichtbarkeit, Abwesenheitsmaskierung, Schreibschutz & MuSchG-Regeln", async () => {
    const GEHEIM_ABW = "MU_ABW_NOTIZ_VERBOTEN";
    const m = basisMandant("m1", {
      personen: [
        person("l1", "leitung", "ALLE"),
        person("p1", "planer", "ALLE"),
        person("sv1", "subplaner", "e1"),
        person("sv2", "subplaner", "e2"),
        person("ma1", "mitarbeiter", "e1", {
          mutterschutz: true,
          mutterschutzEinwilligungen: [{ art: "nacht", ab: D_MU, bis: addDays(D_MU, 10), genehmigung: true }],
        }),
        person("ma2", "mitarbeiter", "e1"),
        person("br1", "betriebsrat", "ALLE"),
      ],
      abwesenheiten: [
        { id: "abw-mu-1", personId: "ma1", art: "mutterschutz", von: D_MU, bis: D_MU, notiz: GEHEIM_ABW },
      ],
    });
    const x = await raumAnlegen([m]);

    const [sL, sP, sSv1, sSv2, sMa1, sMa2, sBr, sBetr] = await Promise.all([
      rDaten("/api/bestand", { token: x.l1 }),
      rDaten("/api/bestand", { token: x.p1 }),
      rDaten("/api/bestand", { token: x.sv1 }),
      rDaten("/api/bestand", { token: x.sv2 }),
      rDaten("/api/bestand", { token: x.ma1 }),
      rDaten("/api/bestand", { token: x.ma2 }),
      rDaten("/api/bestand", { token: x.brAlle }),
      rDaten("/api/bestand", { token: x.betreiber }),
    ]);

    // Leitung & Planung: Rohdaten und Abwesenheitsart sichtbar
    for (const resp of [sL, sP]) {
      const mR = resp.data.bestand.mandanten[0];
      const pMu = mR.personen.find((p) => p.id === "ma1");
      expect(pMu.mutterschutz).toBe(true);
      expect(pMu.mutterschutzEinwilligungen).toHaveLength(1);
      expect(mR.abwesenheiten.find((a) => a.id === "abw-mu-1").art).toBe("mutterschutz");
    }

    // SV im eigenen Bereich: keine Rohmarker, neutrale planungsregeln, Abwesenheit als "abwesend"
    const mSv1 = sSv1.data.bestand.mandanten[0];
    const pMuSv1 = mSv1.personen.find((p) => p.id === "ma1");
    expect(pMuSv1.mutterschutz).toBeUndefined();
    expect(pMuSv1.mutterschutzEinwilligungen).toBeUndefined();
    expect(pMuSv1.planungsregeln.map((r) => r.regel)).toEqual(expect.arrayContaining(["nachtNichtZulaessig", "sonntagNurMitFreigabe"]));
    expect(mSv1.abwesenheiten.find((a) => a.id === "abw-mu-1")).toMatchObject({ id: "abw-mu-1", personId: "ma1", art: "abwesend", von: D_MU, bis: D_MU });
    expect(sSv1.text).not.toContain(GEHEIM_ABW);
    expect(sSv1.text.toLowerCase()).not.toContain("mutterschutz");

    // Fremde SV, fremder MA & Betriebsrat: keine Rohfelder, keine planungsregeln, Abwesenheit als "abwesend"
    for (const resp of [sSv2, sMa2, sBr]) {
      const mR = resp.data.bestand.mandanten[0];
      const pMu = mR.personen.find((p) => p.id === "ma1");
      expect(pMu.mutterschutz).toBeUndefined();
      expect(pMu.mutterschutzEinwilligungen).toBeUndefined();
      expect(pMu.planungsregeln).toBeUndefined();
      expect(mR.abwesenheiten.find((a) => a.id === "abw-mu-1").art).toBe("abwesend");
      expect(resp.text).not.toContain(GEHEIM_ABW);
      expect(resp.text.toLowerCase()).not.toContain("mutterschutz");
    }

    // Eigene Person: kein Rohfeld `mutterschutz`, aber eigene Einwilligungen und eigene Abwesenheit
    const mOwn = sMa1.data.bestand.mandanten[0];
    const pOwn = mOwn.personen.find((p) => p.id === "ma1");
    expect(pOwn.mutterschutz).toBeUndefined();
    expect(pOwn.mutterschutzEinwilligungen).toHaveLength(1);
    expect(mOwn.abwesenheiten.find((a) => a.id === "abw-mu-1").art).toBe("mutterschutz");

    // Betreiber: keine Schutzdaten, keine Abwesenheiten
    const mBetr = sBetr.data.bestand.mandanten[0];
    expect(mBetr.abwesenheiten).toBeUndefined();
    expect(sBetr.text.toLowerCase()).not.toContain("mutterschutz");

    // Schreibschutz: MA darf eigene `mutterschutzEinwilligungen` nicht manipulieren
    const forgedMa = structuredClone(sMa1.data.bestand);
    forgedMa.mandanten[0].personen.find((p) => p.id === "ma1").mutterschutzEinwilligungen = [];
    forgedMa.mandanten[0].personen.find((p) => p.id === "ma1").mutterschutz = false;
    await rDaten("/api/bestand", {
      methode: "PUT", token: x.ma1, rumpf: { bestand: forgedMa, etag: sMa1.data.etag },
    });
    const nachPut = (await B.bestandLesen(laden(), x.raum)).bestand.mandanten[0].personen.find((p) => p.id === "ma1");
    expect(nachPut.mutterschutz).toBe(true);
    expect(nachPut.mutterschutzEinwilligungen).toHaveLength(1);

    // MuSchG-Prüfung (§ 5 / § 6): bis 22 Uhr mit Einwilligung Hinweis, ab 22 Uhr weiter hart
    const pMuRoh = { mutterschutz: true, mutterschutzEinwilligungen: [{ art: "nacht", ab: D_MU, bis: D_MU, genehmigung: true }] };
    const spaet = { start: "14:00", ende: "22:00", pause: 30 };
    const nacht = { start: "22:00", ende: "06:00", pause: 30 };
    expect(schutzEinsatz(pMuRoh, spaet, D_MU, {}).find((b) => b.regel === "MuSchG § 5 Abs. 2")).toMatchObject({ hart: false, hinweis: true });
    expect(schutzEinsatz(pMuRoh, nacht, D_MU, {}).find((b) => b.regel === "MuSchG § 5")).toMatchObject({ hart: true });
    expect(schutzEinsatz({ mutterschutz: true }, spaet, D_MU, {}).find((b) => b.regel === "MuSchG § 5")).toMatchObject({ hart: true });
  }, 60000);

  it("PB-29 Mitbestimmungs-Workflow (/api/mitbestimmung): env-Schalter, Rollen/Sondertokens, Auflagen, keine Fristfiktion & Sicht", async () => {
    expect(CENTRIC_MITBESTIMMUNG_WORKFLOW).toBe(false);
    expect(GENEHMIGT_DURCH_ZEITABLAUF).toBe(false);
    const x = await raumAnlegen([basisMandant("m1")]);

    // Schalter aus (inkl. falscher Schreibweisen): 404 + config.aktiv() === false
    for (const w of [undefined, "", "false", "1", "TRUE", " true"]) {
      if (w === undefined) delete process.env[SCHALTER_MB]; else process.env[SCHALTER_MB] = w;
      expect(mitbestimmungWorkflowSchalterAn(), String(w)).toBe(false);
      expect(mbMod.config.aktiv(), String(w)).toBe(false);
      expect((await rMb("/api/mitbestimmung", { token: x.l1 })).status, String(w)).toBe(404);
      expect((await rMb("/api/mitbestimmung", { methode: "POST", token: x.l1, rumpf: ANLEGEN })).status, String(w)).toBe(404);
    }
    expect(renderToStaticMarkup(h(MitbestimmungsWorkflowSicht, { m: { mitbestimmungsVorgaenge: [] } }))).toBe("");

    // Schalter exakt "true"
    process.env[SCHALTER_MB] = "true";
    expect(mbMod.config.aktiv()).toBe(true);
    expect(mbMod.config.path).toBe("/api/mitbestimmung");

    // Rechte: unauth & nurSicherung 401; MA/SV/Altrolle kunde/Betreiber/Demo/Intelligence/Platzhalter -> 403
    expect((await rMb("/api/mitbestimmung")).status).toBe(401);
    expect((await rMb("/api/mitbestimmung", { token: x.nurSich })).status).toBe(401);
    expect((await rMb("/api/mitbestimmung", { methode: "POST", token: x.nurSich, rumpf: ANLEGEN })).status).toBe(401);
    for (const [label, tok] of [
      ["ma1", x.ma1], ["sv1", x.sv1], ["ku1", x.ku1], ["betreiber", x.betreiber],
      ["demo", x.demo], ["intel", x.intel], ["platz", x.platz],
    ]) {
      expect((await rMb("/api/mitbestimmung", { token: tok })).status, `GET ${label}`).toBe(403);
      expect((await rMb("/api/mitbestimmung", { methode: "POST", token: tok, rumpf: ANLEGEN })).status, `POST ${label}`).toBe(403);
    }
    expect((await rMb("/api/mitbestimmung", { methode: "PUT", token: x.l1 })).status).toBe(405);
    expect((await rMb("/api/mitbestimmung/sub", { token: x.l1 })).status).toBe(404);

    // Planer darf GET lesen, aber POST scheitert fail-closed (403)
    expect((await rMb("/api/mitbestimmung", { token: x.p1 })).status).toBe(200);
    expect((await rMb("/api/mitbestimmung", { methode: "POST", token: x.p1, rumpf: ANLEGEN })).status).toBe(403);

    // Lebenslauf mit Auflagen, Geltungsbereich & Frist ohne Genehmigungsfiktion
    const neu = await rMb("/api/mitbestimmung", { methode: "POST", token: x.l1, rumpf: { ...ANLEGEN, geltungsbereich: "einheit:e1", fristBis: "2020-01-01" } });
    expect(neu.status, neu.text).toBe(200);
    const id = neu.data.vorgang.id;

    // Entwurf bleibt Vertretung verborgen
    expect((await rMb("/api/mitbestimmung", { token: x.brE1 })).data.vorgaenge).toEqual([]);
    expect((await rMb("/api/mitbestimmung", { methode: "POST", token: x.brE1, rumpf: { aktion: "uebergang", id, zielStatus: "stellungnahme", aktuellerSnapshotHash: HASH } })).status).toBe(404);

    // Vorlegen -> Frist überschritten, aber KEINE Genehmigungsfiktion
    expect((await rMb("/api/mitbestimmung", { methode: "POST", token: x.l1, rumpf: { aktion: "uebergang", id, zielStatus: "vorgelegt" } })).status).toBe(200);
    const brSicht = (await rMb("/api/mitbestimmung", { token: x.brE1 })).data.vorgaenge;
    expect(brSicht).toHaveLength(1);
    expect(brSicht[0].frist).toMatchObject({ fristUeberschritten: true, genehmigtDurchZeitablauf: false, automatischWirksam: false });
    expect(brSicht[0].status).toBe("vorgelegt");
    // Unklarer BR sieht nichts; BR e1 sieht e1
    expect((await rMb("/api/mitbestimmung", { token: x.brUnklar })).data.vorgaenge).toEqual([]);
    expect((await rMb("/api/mitbestimmung", { methode: "POST", token: x.brUnklar, rumpf: { aktion: "uebergang", id, zielStatus: "stellungnahme", aktuellerSnapshotHash: HASH } })).status).toBe(404);

    // Stellungnahme -> mit_auflagen -> zu frühes wirksam (409) -> Auflage durch Leitung -> Leitung wirksam (403) -> BR wirksam -> widerrufen
    expect((await rMb("/api/mitbestimmung", { methode: "POST", token: x.brE1, rumpf: { aktion: "uebergang", id, zielStatus: "stellungnahme", aktuellerSnapshotHash: HASH } })).status).toBe(200);
    expect((await rMb("/api/mitbestimmung", {
      methode: "POST", token: x.brE1,
      rumpf: { aktion: "uebergang", id, zielStatus: "mit_auflagen", aktuellerSnapshotHash: HASH, auflagen: [{ id: "A1", text: "Aushang 14 Tage vorab" }] },
    })).status).toBe(200);
    expect((await rMb("/api/mitbestimmung", {
      methode: "POST", token: x.brE1, rumpf: { aktion: "uebergang", id, zielStatus: "wirksam", aktuellerSnapshotHash: HASH },
    })).data.code).toBe("AUFLAGEN_OFFEN");
    expect((await rMb("/api/mitbestimmung", {
      methode: "POST", token: x.l1,
      rumpf: { aktion: "auflage", id, auflageId: "A1", nachweis: "Aushang dokumentiert", aktuellerSnapshotHash: HASH },
    })).status).toBe(200);
    expect((await rMb("/api/mitbestimmung", {
      methode: "POST", token: x.l1, rumpf: { aktion: "uebergang", id, zielStatus: "wirksam", aktuellerSnapshotHash: HASH },
    })).status).toBe(403);
    expect((await rMb("/api/mitbestimmung", {
      methode: "POST", token: x.brE1, rumpf: { aktion: "uebergang", id, zielStatus: "wirksam", aktuellerSnapshotHash: HASH },
    })).data.vorgang.status).toBe("wirksam");
    expect((await rMb("/api/mitbestimmung", {
      methode: "POST", token: x.brE1, rumpf: { aktion: "uebergang", id, zielStatus: "widerrufen", aktuellerSnapshotHash: HASH },
    })).data.vorgang.status).toBe("widerrufen");
    expect((await rMb("/api/mitbestimmung", {
      methode: "POST", token: x.brE1, rumpf: { aktion: "uebergang", id, zielStatus: "wirksam", aktuellerSnapshotHash: HASH },
    })).status).toBe(409);

    // UI-Sicht rendert nur lesend bei aktivem Schalter
    const html = renderToStaticMarkup(h(MitbestimmungsWorkflowSicht, { m: { mitbestimmungsVorgaenge: brSicht }, heute: HEUTE }));
    expect(html).toContain("Ruhezeitregelung Synthetik");
    expect(html).toContain("keine stillschweigende Zustimmung");

    // Raumlöschung entfernt den Mitbestimmungsschlüssel
    expect(await readFile(new URL("../server/lib/raumloeschung.mjs", import.meta.url), "utf8")).toContain("praefixWeg(`mitbestimmung:${raum}:`)");
  }, 60000);

  it("N-07b-1 Last-/Grenztest: 500 Mitbestimmungsfälle (VORGAENGE_MAX, Race 499->500, 501->422, Hash-Ketten)", async () => {
    process.env[SCHALTER_MB] = "true";
    const x = await raumAnlegen([basisMandant("m1")]);
    const schluessel = mitbestimmungSchluessel(x.raum, "m1");
    expect(schluessel.startsWith(`${MITBESTIMMUNG_PRAEFIX}${x.raum}:`)).toBe(true);

    // 498 Vorgänge über echten HTTP-Handler anlegen (synthetische Temp-Ablage)
    for (let i = 1; i <= VORGAENGE_MAX - 2; i++) {
      const r = await rMb("/api/mitbestimmung", {
        methode: "POST", token: x.l1,
        rumpf: { ...ANLEGEN, titel: `Vorgang ${String(i).padStart(3, "0")}`, geltungsbereich: i % 2 === 0 ? "einheit:e1" : "ALLE" },
      });
      expect(r.status, `i=${i}: ${r.text}`).toBe(200);
    }
    // 1 weiterer -> 499
    expect((await rMb("/api/mitbestimmung", {
      methode: "POST", token: x.l1, rumpf: { ...ANLEGEN, titel: "Vorgang 499" },
    })).status).toBe(200);

    // Race bei 499 -> 500: zwei gleichzeitige POSTs -> exakt einer 200, einer 422 LIMIT (Raumsperre hält!)
    const [raceA, raceB] = await Promise.all([
      rMb("/api/mitbestimmung", { methode: "POST", token: x.l1, rumpf: { ...ANLEGEN, titel: "Vorgang 500-A" } }),
      rMb("/api/mitbestimmung", { methode: "POST", token: x.l1, rumpf: { ...ANLEGEN, titel: "Vorgang 500-B" } }),
    ]);
    const statusSortiert = [raceA.status, raceB.status].sort((a, b) => a - b);
    expect(statusSortiert).toEqual([200, 422]);
    const abgelehnt = raceA.status === 422 ? raceA : raceB;
    const gewinner = raceA.status === 200 ? raceA : raceB;
    expect(abgelehnt.data.code).toBe("LIMIT");

    // 501. Versuch -> 422 LIMIT, Bestand bleibt exakt 500
    const ueber = await rMb("/api/mitbestimmung", {
      methode: "POST", token: x.l1, rumpf: { ...ANLEGEN, titel: "Vorgang 501" },
    });
    expect([ueber.status, ueber.data.code]).toEqual([422, "LIMIT"]);

    // Trotz vollem Limit: Lebenslauf auf dem 500. Vorgang läuft weiter durch bis „wirksam“
    const id500 = gewinner.data.vorgang.id;
    expect((await rMb("/api/mitbestimmung", { methode: "POST", token: x.l1, rumpf: { aktion: "uebergang", id: id500, zielStatus: "vorgelegt" } })).status).toBe(200);
    expect((await rMb("/api/mitbestimmung", { methode: "POST", token: x.brAlle, rumpf: { aktion: "uebergang", id: id500, zielStatus: "stellungnahme", aktuellerSnapshotHash: HASH } })).status).toBe(200);
    expect((await rMb("/api/mitbestimmung", { methode: "POST", token: x.brAlle, rumpf: { aktion: "uebergang", id: id500, zielStatus: "zugestimmt", aktuellerSnapshotHash: HASH } })).status).toBe(200);
    expect((await rMb("/api/mitbestimmung", { methode: "POST", token: x.brAlle, rumpf: { aktion: "uebergang", id: id500, zielStatus: "wirksam", aktuellerSnapshotHash: HASH } })).data.vorgang.status).toBe("wirksam");

    // GET prüft alle 500 Hash-Ketten und Verdeckung der 499 Entwürfe vor dem Betriebsrat
    const getL = await rMb("/api/mitbestimmung", { token: x.l1 });
    expect(getL.status).toBe(200);
    expect(getL.data.vorgaenge).toHaveLength(VORGAENGE_MAX);
    expect(getL.data.vorgaenge.every((v) => v.verlaufGueltig === true && v.frist.automatischWirksam === false)).toBe(true);
    const getBr = await rMb("/api/mitbestimmung", { token: x.brAlle });
    expect(getBr.status).toBe(200);
    expect(getBr.data.vorgaenge.map((v) => v.id)).toEqual([id500]);

    // Persistenz in Dateiablage prüfen
    const abgelegt = await laden().get(schluessel, { type: "json" });
    expect(abgelegt.vorgaenge).toHaveLength(VORGAENGE_MAX);
    expect(abgelegt.vorgaenge.every((v) => pruefeWorkflowVerlauf(v).ok === true)).toBe(true);
  }, 180000);

  it("N-07b-1 Last-/Grenztest: 500 Anträge & 500 Krankmeldungen (KLAERUNG_FAELLE_MAX=50, Idempotenz, 0 Leaks)", async () => {
    const GEHEIM_MASS = "MASSEN_DIAGNOSE_NICHT_LEAKEN";
    const x = await raumAnlegen([basisMandant("m1")]);

    // 500 Anträge + 498 Krankmeldungen in synthetischer Temp-Ablage anlegen
    const roh = await B.bestandLesen(laden(), x.raum);
    const m = roh.bestand.mandanten[0];
    m.anfragen = Array.from({ length: 500 }, (_, i) => ({
      id: `anf-${i}`,
      typ: i === 499 ? "tausch" : "urlaub",
      status: "offen",
      personId: i === 0 ? "ma1" : "ma2",
      von: D_AUSFALL,
      bis: D_AUSFALL,
      text: i === 499 ? "Offener Tausch" : `GEHEIM_ANTRAG_${i}`,
      erstellt: JETZT.toISOString(),
      partnerId: null,
      interessenten: [],
    }));
    m.abweichungen = { [`ma1|${D_AUSFALL}`]: "F", [`ma2|${D_AUSFALL}`]: "F" };
    m.krankmeldungen = Array.from({ length: 498 }, (_, i) => ({
      id: `km-mass-${i}`,
      personId: i % 2 === 0 ? "ma1" : "ma2",
      von: D_AUSFALL,
      bis: D_AUSFALL,
      status: "eingegangen",
      notiz: GEHEIM_MASS,
      verlauf: [{ schritt: "eingegangen", von: i % 2 === 0 ? "ma1" : "ma2", rolle: "mitarbeiter", zeit: JETZT.toISOString() }],
    }));
    await B.bestandSchreiben(laden(), x.raum, roh.bestand, { erwarteterStand: roh.stand, durch: "Pruefung" });

    // 2 weitere echte POSTs (+ 1 idempotente Wiederholung) -> exakt 500 Krankmeldungen
    const kmA = await rDaten("/api/krankmeldung", {
      methode: "POST", token: x.ma1,
      rumpf: { aktion: "melden", von: D_KRANK, bis: D_KRANK, notiz: GEHEIM_MASS, clientEventId: "ev-mass-499" },
    });
    const kmADup = await rDaten("/api/krankmeldung", {
      methode: "POST", token: x.ma1,
      rumpf: { aktion: "melden", von: D_KRANK, bis: D_KRANK, notiz: GEHEIM_MASS, clientEventId: "ev-mass-499" },
    });
    const kmB = await rDaten("/api/krankmeldung", {
      methode: "POST", token: x.ma2,
      rumpf: { aktion: "melden", von: D_KRANK_2, bis: D_KRANK_2, notiz: GEHEIM_MASS, clientEventId: "ev-mass-500" },
    });
    expect([kmA.status, kmADup.status, kmADup.data.wiederholt, kmB.status]).toEqual([200, 200, true, 200]);

    // Rückzug auf 499. Fall + endgültig auf 500. Fall
    expect((await rDaten("/api/krankmeldung", {
      methode: "POST", token: x.ma1, rumpf: { aktion: "zurueckziehen", id: kmA.data.fall.id },
    })).status).toBe(200);
    expect((await rDaten("/api/krankmeldung", {
      methode: "POST", token: x.l1, rumpf: { aktion: "endgueltig", id: kmB.data.fall.id },
    })).status).toBe(200);

    const [sL, sMa1, sBr] = await Promise.all([
      rDaten("/api/bestand", { token: x.l1 }),
      rDaten("/api/bestand", { token: x.ma1 }),
      rDaten("/api/bestand", { token: x.brAlle }),
    ]);
    const mL = sL.data.bestand.mandanten[0];
    expect(mL.anfragen).toHaveLength(500);
    expect(mL.krankmeldungen).toHaveLength(500);
    expect(mL.abwesenheiten.filter((a) => a.art === "krank")).toHaveLength(1);
    expect(mL.klaerung).toHaveLength(KLAERUNG_FAELLE_MAX);
    expect(klaerungGekuerzt(mL)).toBe(true);

    // MA1 sieht nur eigenen Antrag + öffentlichen Tausch (keine 498 fremden Urlaubsanträge), 0 Diagnose-Leaks
    const mMa1 = sMa1.data.bestand.mandanten[0];
    expect(mMa1.anfragen.map((a) => a.id).sort()).toEqual(["anf-0", "anf-499"]);
    expect(sMa1.text).not.toContain("GEHEIM_ANTRAG_1");
    expect(sBr.text).not.toContain(GEHEIM_MASS);
    expect(sBr.text).not.toContain("GEHEIM_ANTRAG_1");
    expect(sBr.data.bestand.mandanten[0].krankmeldungen).toEqual([]);
  }, 120000);
});

describe("25.02 (Schalter AN) Krankmeldung → Ausfallkette (REQ-049) E2E", () => {
  let wurzel, zustand, rAk, laden, B, G, sitzungAnlegen, Z, ketteSchluessel;
  const origEnv = {
    CENTRIC_DATEN: process.env.CENTRIC_DATEN,
    CENTRIC_ZUSTAND: process.env.CENTRIC_ZUSTAND,
    CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
    CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
    CENTRIC_AUSFALLKETTE_AN: process.env.CENTRIC_AUSFALLKETTE_AN,
  };

  beforeAll(async () => {
    vi.resetModules();
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w26-w06-ak-"));
    zustand = `${wurzel}-zustand`;
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ZUSTAND = zustand;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-synthetisch-w26-w06-ak-0123456789";
    process.env.CENTRIC_AUSFALLKETTE_AN = "true";

    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) {
      schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    }
    const ak = await import("../server/lib/ausfallkette.mjs");
    expect(ak.AUSFALLKETTE_AN).toBe(true);
    Z = ak.AUSFALLKETTE_ZUSTAENDE;
    ({ ketteSchluessel } = await import("../server/lib/ausfallkette-takt.mjs"));
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    const handler = (await import("../server/funktionen/daten.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    G = await import("../server/lib/gestalt.mjs");
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
    rAk = anfrageHelfer(handler, 93);
  }, 120000);

  afterAll(async () => {
    for (const [k, v] of Object.entries(origEnv)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    for (const d of [wurzel, zustand]) {
      if (d) await rm(d, { recursive: true, force: true });
    }
  });

  it("melden startet 0 Ketten; endgueltig triggert Kette ohne Diagnose-/Personenleak; Pause/Fortsetzen/Abbrechen", async () => {
    const raum = "w26-w06-ak-1";
    const m = basisMandant("m1", {
      einstellungen: {
        ruhezeit: 11,
        maxFolge: 6,
        ausfallkette: {
          an: true,
          freigabeRef: "FG-SYNTH-W06",
          zustellpruefungOk: true,
          zustellpruefungAm: `${HEUTE}T09:00:00.000Z`,
          zustellpruefungRef: "ZP-SYNTH-W06",
        },
      },
      personen: [
        person("l1", "leitung", "ALLE"),
        person("p1", "planer", "ALLE"),
        person("sv1", "subplaner", "e1"),
        person("ma1", "mitarbeiter", "e1"),
        person("ma2", "mitarbeiter", "e1"),
        person("ma3", "mitarbeiter", "e1"),
        person("br1", "betriebsrat", "ALLE"),
      ],
      abweichungen: {
        [`ma1|${D_AUSFALL}`]: "F",
        [`ma2|${D_AUSFALL}`]: "F",
        [`ma3|${D_AUSFALL}`]: "-",
      },
    });
    await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen({ version: 9, mandanten: [m] })), { durch: "Pruefung" });
    const tok = async (rolle, personId) => (await sitzungAnlegen({
      bestand: raum, name: `AK ${rolle}`, rolle, person: personId, betrieb: 0, mandantId: "m1",
    }, 3600 * 1000)).token;
    const tLeit = await tok("leitung", "l1");
    const tPlan = await tok("planer", "p1");
    const tMa1 = await tok("mitarbeiter", "ma1");
    const tBr = await tok("betriebsrat", null);

    expect((await rAk("/api/ausfallkette-status", { token: tMa1 })).status).toBe(403);
    expect((await rAk("/api/ausfallkette-steuern", {
      methode: "POST", token: tBr, rumpf: { ketteId: "ak-dummy", aktion: "pause" },
    })).status).toBe(403);

    const melden = await rAk("/api/krankmeldung", {
      methode: "POST", token: tMa1, rumpf: { aktion: "melden", von: D_AUSFALL, bis: D_AUSFALL, notiz: "AK-Trigger-Probe" },
    });
    expect(melden.status, melden.text).toBe(200);
    expect((await rAk("/api/ausfallkette-status", { token: tLeit })).data.ketten).toHaveLength(0);

    const best = await rAk("/api/krankmeldung", {
      methode: "POST", token: tPlan, rumpf: { aktion: "endgueltig", id: melden.data.fall.id },
    });
    expect(best.status, best.text).toBe(200);

    const status = await rAk("/api/ausfallkette-status", { token: tLeit });
    expect(status.status, status.text).toBe(200);
    const kette = status.data.ketten.find((x) => x.datum === D_AUSFALL && x.dienstId === "F");
    expect(kette).toBeTruthy();
    expect(kette.status).toBe(Z.WARTET_ANTWORT);
    expect(kette.offeneAnfragen.length).toBeGreaterThanOrEqual(1);
    for (const { pfad, text } of sammelTexte(status.data)) {
      expect(text.toLowerCase(), pfad).not.toContain("krank");
      expect(text.toLowerCase(), pfad).not.toContain("diagnose");
      expect(pfad, pfad).not.toContain("ausfallPersonId");
    }

    // Zustandswechsel: Pause -> Fortsetzen -> Abbrechen -> Wiederholung 409
    expect((await rAk("/api/ausfallkette-steuern", {
      methode: "POST", token: tLeit, rumpf: { ketteId: kette.id, aktion: "pause" },
    })).data.status).toBe(Z.PAUSIERT);
    expect((await rAk("/api/ausfallkette-steuern", {
      methode: "POST", token: tLeit, rumpf: { ketteId: kette.id, aktion: "fortsetzen" },
    })).data.status).toBe(Z.WARTET_ANTWORT);
    const abbr = await rAk("/api/ausfallkette-steuern", {
      methode: "POST", token: tLeit, rumpf: { ketteId: kette.id, aktion: "abbrechen" },
    });
    expect(abbr.status, abbr.text).toBe(200);
    expect(abbr.data.status).toBe(Z.ABGEBROCHEN);
    expect((await rAk("/api/ausfallkette-steuern", {
      methode: "POST", token: tLeit, rumpf: { ketteId: kette.id, aktion: "abbrechen" },
    })).status).toBe(409);

    const gespeichert = await laden().get(ketteSchluessel(raum, "m1", kette.id), { type: "json" });
    expect(gespeichert.status).toBe(Z.ABGEBROCHEN);
    expect(gespeichert.offeneAnfragen).toEqual([]);
  }, 60000);
});
