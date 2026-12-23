// zeit-ok: Latenzmessung (performance.now) in TEST G (REQ-049) und deterministische feste JETZT/DATUM-Uhren
/* ==========================================================================
   B-06 / W-OP-20 — Automatisierte Abnahmesuite Ausfallkette TESTS G–L (REQ-049..REQ-054)

   Ergänzt `pruefungen/req-abnahme-a-bis-m.test.js` (A–F, M, REQ-042) sowie
   `pruefungen/p0c-ausfallkette*.test.js` und `pruefungen/b06-ausfallkette-rest.test.js`
   um die vollständige, deterministische End-to-End-/Logik-Abdeckung G–L:

   - TEST G (REQ-049): Krankmeldung (RB-2/RB-5) → Ersatzvorschlag → Push/In-App ohne PII
                       → Annahme in < 1 s / < 3 s (Default AUSFALLKETTE_AN=false, 404-Sonde)
   - TEST H (REQ-050): Atomare Annahme & Rennbedingung (10× parallel -> exakt 1× 200 / 9× 409),
                       Domino-Ausschluss (`folgeHinderung`, Nachtdienst, Eigendienst, RB-5)
                       und Mehrfachketten-Überlappung ohne Doppelverplanung
   - TEST I (REQ-051): Zustellfehler (sofort vs. temporär), Ablehnung (`absagenAktion`),
                       Fristablauf → Eskalation mit neutralen Alternativen, Rücknahme
                       (`GELOEST_EXTERN`) und Tageswechsel-/Monatsabschluss-Abbruch (`ABGEBROCHEN`)
   - TEST J (REQ-052): Fairness-Test — Krankheit/Abwesenheit/Ablehnung/Notiz verschlechtern
                       Rang niemals; 0 Array-Order-Bias; FIFO-Rotation über KANDIDATEN_MAX=10
   - TEST K (REQ-053): Restart-Festigkeit der 13-Zustands-Ausfallkette (0 RAM-Timer im Code,
                       strenge Übergangstabelle, Pause/Fortsetzen mit Restfrist, Modul-Reset,
                       Active- & Stale-Claim-Recovery, Bereinigung, Fail-Closed ohne setJSONWennNeu)
   - TEST L (REQ-054): Notfall-Parallelausschreibung nur mit expliziter Freigabe
                       (Default aus, Gate-Check freigabeRef + Zustellprüfung, 409/403,
                       Teil-Zustellfehler lässt gesunde Geschwister offen)

   100 % synthetische Daten, echte Server-Module, echte Datei-Ablage (0 Fach-Mocks).
   ========================================================================== */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import {
  AUSFALLKETTE_AN,
  AUSFALLKETTE_ZUSTAENDE as Z,
  ENDZUSTAENDE,
  ERLAUBTE_UEBERGAENGE,
  ausfallketteMasterAn,
  ausfallketteKonfig,
  ausfallketteSicht,
  istAusfallketteAktiv,
  zustandWechseln,
  waehleRundenGroesse,
  erkenneUnterbesetzungen,
  berechneKandidatenRangliste,
  sichtbareKetteFuerApi,
} from "../server/lib/ausfallkette.mjs";
import {
  AUSFALL_CLAIM_FRIST_MS,
  ketteSchluessel,
  warteSchluessel,
  claimSchluessel,
  rotationSchluessel,
  bereinigeAusfallClaims,
  bauePlanungStatusMitteilungen,
  ketteStartenOderAktualisieren,
  ketteWeiterleiten,
  angebotZusagenInKette,
  ketteSteuernAktion,
  ausfallNachfassen,
} from "../server/lib/ausfallkette-takt.mjs";
import { absagenAktion } from "../server/lib/einsatz-zusagen.mjs";
import { krankmeldungSchritt } from "../server/lib/krankmeldung.mjs";
import { ersatzVorschlaege } from "../server/lib/engine/einsatz.mjs";
import { besetzung } from "../server/lib/engine/plan.mjs";
import { istSystemAngebot } from "../server/lib/einsatzangebot.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const DATUM = "2099-09-15";
const VOR_DATUM = "2099-09-14";
const JETZT = new Date("2099-09-10T08:00:00.000Z");

const ZP = {
  zustellpruefungOk: true,
  zustellpruefungAm: "2099-09-01T09:00:00.000Z",
  zustellpruefungRef: "ZP-GL-01",
};

const AK_AKTIV = { an: true, freigabeRef: "FG-GL-01", ...ZP };

let tmpDir;
let laden;
let B;
let raumNr = 0;

const person = (id, einheitId = "e1", rolle = "mitarbeiter", extra = {}) => ({
  id,
  vorname: `Vor${id}`,
  nachname: `Nach${id}`,
  rolle,
  bereich: einheitId,
  qualifikationen: [],
  eintritt: "2020-01-01",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId }],
  ...extra,
});

function basisBetrieb({
  personen,
  dienstarten,
  einheiten,
  standorte,
  abweichungen = {},
  abwesenheiten = [],
  krankmeldungen = [],
  anfragen = [],
  monatsabschluss = undefined,
  akKonfig = AK_AKTIV,
  einstellungenExtra = {},
} = {}) {
  const einstellungen = {
    ruhezeit: 11,
    maxFolge: 6,
    maxNachtFolge: 4,
    ...einstellungenExtra,
    ...(akKonfig !== null ? { ausfallkette: akKonfig } : {}),
  };
  return {
    id: "m1",
    name: "GL Testbetrieb",
    bundesland: "NW",
    standorte: standorte || [
      { id: "st1", name: "Standort Nord", bundesland: "NW" },
      { id: "st2", name: "Standort Süd", bundesland: "NW" },
    ],
    einheiten: einheiten || [
      { id: "e1", name: "Einheit Nord", standortId: "st1", pool: false },
      { id: "e2", name: "Einheit Süd", standortId: "st2", pool: false },
    ],
    dienstarten: dienstarten || [
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "S", name: "Spät", start: "14:00", ende: "22:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", nacht: true },
    ],
    zyklus: { tage: ["-"] },
    anker: "2099-09-01",
    personen,
    abweichungen,
    abwesenheiten,
    krankmeldungen,
    erfassung: {},
    einstempeln: {},
    aenderungen: [],
    nachrichten: [],
    einspruenge: [],
    anfragen,
    freigaben: {},
    einstellungen,
    ...(monatsabschluss ? { monatsabschluss } : {}),
  };
}

async function neuerRaum(mandant) {
  const raum = `b06-gl-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [mandant] }, { durch: "Pruefung-GL" });
  return raum;
}

const lies = (key) => laden().get(key, { type: "json" });
const MA = (raum, id, extra = {}) => ({ rolle: "mitarbeiter", person: id, bestand: raum, betrieb: 0, mandantId: "m1", ...extra });
const PL = (raum, id = "p1", extra = {}) => ({ rolle: "planer", person: id, bestand: raum, betrieb: 0, mandantId: "m1", ...extra });

/** Sammelt rekursiv alle Schlüssel und Werte eines Objekts zur PII-Prüfung. */
function sammleTexte(wert, out = []) {
  if (wert === null || wert === undefined) return out;
  if (typeof wert === "string" || typeof wert === "number" || typeof wert === "boolean") {
    out.push(String(wert));
    return out;
  }
  if (Array.isArray(wert)) {
    for (const item of wert) sammleTexte(item, out);
    return out;
  }
  if (typeof wert === "object") {
    for (const [k, v] of Object.entries(wert)) {
      out.push(k);
      sammleTexte(v, out);
    }
  }
  return out;
}

function kommentarfrei(quelltext) {
  return quelltext
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function pseudoShuffle(arr, seed) {
  const copy = [...arr];
  let s = seed >>> 0;
  for (let i = copy.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

beforeAll(async () => {
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-b06-gl-test-0123456789abcdef";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
}, 60000);

beforeEach(async () => {
  tmpDir = await mkdtemp(path.join(tmpdir(), "centric-b06-gl-"));
  process.env.CENTRIC_DATEN = tmpDir;
});

afterEach(async () => {
  if (tmpDir) await rm(tmpDir, { recursive: true, force: true });
  tmpDir = "";
});

describe("B-06 / W-OP-20 — Ausfallkette Abnahmesuite TESTS G–L (REQ-049..REQ-054)", () => {
  it("TEST G (REQ-049): Krankmeldung (RB-5 fail-closed) → Push/In-App ohne PII → Annahme (< 1 s / < 3 s) & Default AUS=false", async () => {
    // 1. Default fail-closed prüfen (CENTRIC_AUSFALLKETTE_AN bleibt false).
    expect(AUSFALLKETTE_AN).toBe(false);
    expect(ausfallketteMasterAn({})).toBe(false);
    expect(ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: "1" })).toBe(false);
    expect(ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: "false", AUSFALLKETTE_AN: "true" })).toBe(false);
    expect(ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: "true" })).toBe(true);

    // 2. Einstellungen-Sichtfilter schützt Metadaten vor Beschäftigten, BR und SV.
    const rohEinst = { ausfallkette: { ...AK_AKTIV, notfallParallel: true, geaendertVon: "p1" } };
    expect(ausfallketteSicht(rohEinst, "mitarbeiter").ausfallkette).toBeUndefined();
    expect(ausfallketteSicht(rohEinst, "betriebsrat").ausfallkette).toBeUndefined();
    expect(ausfallketteSicht(rohEinst, "subplaner").ausfallkette).toEqual({ an: true, notfallParallel: true });

    // 3. Ohne freigabeRef oder vollständige Zustellprüfung startet nichts (fail-closed).
    const personen = [
      person("x1", "e1", "mitarbeiter", { vorname: "GeheimVor", nachname: "GeheimNach" }),
      person("k1", "e1"),
      person("k2", "e1"),
      person("sv1", "e1", "subplaner", { imSchichtdienst: false }),
      person("p1", "e1", "planer", { imSchichtdienst: false }),
    ];
    for (const badAk of [
      { an: true, ...ZP }, // freigabeRef fehlt
      { an: true, freigabeRef: "FG-1", zustellpruefungOk: false, zustellpruefungAm: ZP.zustellpruefungAm, zustellpruefungRef: ZP.zustellpruefungRef },
      { an: true, freigabeRef: "FG-1", zustellpruefungOk: true, zustellpruefungAm: "2099-02-31", zustellpruefungRef: ZP.zustellpruefungRef },
      { an: true, freigabeRef: "FG-1", zustellpruefungOk: true, zustellpruefungAm: ZP.zustellpruefungAm },
    ]) {
      expect(istAusfallketteAktiv(basisBetrieb({ personen, akKonfig: badAk }), true)).toBe(false);
    }

    // 4. HTTP-Dunkel-Sonde gegen den echten Handler (404 solange AUSFALLKETTE_AN false).
    const { default: datenHandler } = await import("../server/funktionen/daten.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const raum = await neuerRaum(basisBetrieb({
      personen,
      abweichungen: { [`x1|${DATUM}`]: "F" },
      krankmeldungen: [{
        id: "km-g1",
        personId: "x1",
        gemeldetVon: "x1",
        von: DATUM,
        bis: DATUM,
        notiz: "Grippe J11.1",
        status: "eingegangen",
        verlauf: [],
      }],
    }));
    const { token } = await sitzungAnlegen({
      bestand: raum, name: "Planer GL", rolle: "planer", person: "p1", betrieb: 0, mandantId: "m1",
    }, 3600 * 1000);
    const hdr = { host: "localhost:3000", origin: "http://localhost:3000", authorization: `Bearer ${token}` };
    const rStatus = await datenHandler(new Request("http://localhost:3000/api/ausfallkette-status", { method: "GET", headers: hdr }), {});
    expect(rStatus.status).toBe(404);
    const rSteuern = await datenHandler(new Request("http://localhost:3000/api/ausfallkette-steuern", {
      method: "POST",
      headers: { ...hdr, "content-type": "application/json" },
      body: JSON.stringify({ ketteId: "ak-unbekannt", aktion: "pause" }),
    }), {});
    expect(rSteuern.status).toBe(404);

    // 5. RB-2/RB-5 fail-closed: eingegangen & vorläufig bestätigt erzeugen KEINE Unterbesetzung/Kette.
    const r0 = await B.bestandLesen(laden(), raum);
    const m0 = r0.bestand.mandanten[0];
    expect(erkenneUnterbesetzungen(m0, { heute: DATUM, tage: 1, personId: "x1" })).toEqual([]);
    const vorl = krankmeldungSchritt(m0, { personId: "sv1", rolle: "subplaner" }, "vorlaeufig", { id: "km-g1" }, JETZT);
    expect(vorl.mandant).toBeDefined();
    expect(erkenneUnterbesetzungen(vorl.mandant, { heute: DATUM, tage: 1, personId: "x1" })).toEqual([]);

    // Standard-Master-Schalter aus: auch nach endgültiger Bestätigung passiert ohne opt.an=true nichts.
    const endg = krankmeldungSchritt(vorl.mandant, { personId: "p1", rolle: "planer" }, "endgueltig", { id: "km-g1" }, JETZT);
    expect(endg.mandant).toBeDefined();
    await B.bestandSchreiben(laden(), raum, { ...r0.bestand, mandanten: [endg.mandant] }, { erwarteterStand: r0.stand, durch: "Pruefung-GL" });
    expect(await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F", ausloeser: "krankmeldung_endgueltig", ausfallPersonId: "x1", jetzt: JETZT,
    })).toBeNull();

    // 6. End-to-End mit gemessenem Zeitbudget (< 1 s bis Push, < 3 s gesamt).
    const funde = erkenneUnterbesetzungen(endg.mandant, { heute: DATUM, tage: 1, ausloeser: "krankmeldung_endgueltig", personId: "x1" });
    expect(funde).toHaveLength(1);
    expect(funde[0].einheitId).toBe("e1");

    const gesendetePushes = [];
    const t0 = performance.now();
    const start = await ketteStartenOderAktualisieren({
      store: laden(),
      raum,
      mandantId: "m1",
      datum: funde[0].datum,
      dienstId: funde[0].dienstId,
      einheitId: funde[0].einheitId,
      ausloeser: "krankmeldung_endgueltig",
      ausfallPersonId: "x1",
      jetzt: JETZT,
      opt: {
        an: true,
        sendePush: async (p) => {
          gesendetePushes.push(p);
          return { ok: true };
        },
      },
    });
    const bisPushMs = performance.now() - t0;
    expect(start).not.toBeNull();
    expect(start.kette.status).toBe(Z.WARTET_ANTWORT);
    expect(gesendetePushes).toHaveLength(1);
    expect(bisPushMs).toBeLessThan(1000);

    // 7. Tiefen-Datenschutz-Scan: 0 Name/ID der ausgefallenen Person, 0 Diagnose, 0 „krank“, 0 Rang.
    const standNachStart = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    const oa = start.kette.offeneAnfragen[0];
    const anfrage = standNachStart.anfragen.find((a) => a.id === oa.anfrageId);
    const nachricht = standNachStart.nachrichten.find((n) => n.id === `n-ausfall-${oa.anfrageId}`);
    const apiVoll = sichtbareKetteFuerApi(start.kette, { voll: true });
    const apiUnit = sichtbareKetteFuerApi(start.kette, { voll: false, eigene: "e1", imBereich: (pid) => pid !== "x1" });
    expect(istSystemAngebot(anfrage)).toBe(true);
    expect(nachricht).toBeDefined();

    const verboten = ["geheimvor", "geheimnach", "grippe", "j11.1", "diagnos", "krank", "rangliste", "rang"];
    for (const ziel of [gesendetePushes[0], nachricht, anfrage]) {
      const text = sammleTexte(ziel).join(" ").toLowerCase();
      for (const wort of verboten) expect(text).not.toContain(wort);
      expect(text).not.toMatch(/\bx1\b/); // kollision-ok: feste Test-Personen-ID mit Wortgrenze
    }
    for (const apiObj of [apiVoll, apiUnit]) {
      expect(apiObj.ausfallPersonId).toBeUndefined();
      const text = sammleTexte(apiObj).join(" ").toLowerCase();
      for (const wort of ["geheimvor", "geheimnach", "grippe", "j11.1", "diagnos", "krank"]) {
        expect(text).not.toContain(wort);
      }
    }

    // 8. Annahme durch den angefragten Kandidaten.
    const zusage = await angebotZusagenInKette({
      store: laden(), sitzung: MA(raum, oa.personId), ketteId: start.kette.id, anfrageId: oa.anfrageId, jetzt: JETZT, opt: { an: true },
    });
    const gesamtMs = performance.now() - t0;
    expect(zusage.status).toBe(200);
    expect(zusage.kette.status).toBe(Z.BESETZT);
    expect(zusage.zustellen.length).toBeGreaterThanOrEqual(1);
    expect(gesamtMs).toBeLessThan(3000);

    const endStand = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    expect(endStand.abweichungen[`${oa.personId}|${DATUM}`]).toBe("F");
    expect(besetzung(endStand, DATUM).F.diff).toBe(0);
    expect(await lies(warteSchluessel(raum, "m1", start.kette.id))).toBeNull();
  });

  it("TEST H (REQ-050): 10× atomare Parallelzusage (1× 200, 9× 409), Domino-Ausschluss & 0 Doppelverplanung bei Mehrketten", async () => {
    // Teil 1: 10 gleichzeitige Zusagen auf dieselbe Lücke in notfall_parallel.
    const kandidaten = Array.from({ length: 10 }, (_, i) => person(`k${String(i + 1).padStart(2, "0")}`, "e1"));
    const raum = await neuerRaum(basisBetrieb({
      personen: [person("x1", "e1"), ...kandidaten, person("p1", "e1", "planer", { imSchichtdienst: false })],
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab-h1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
      akKonfig: { ...AK_AKTIV, notfallParallel: true, notfallParallelMax: 10 },
    }));
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT,
      opt: { an: true, notfallParallel: true },
    });
    expect(start.kette.modus).toBe("notfall_parallel");
    expect(start.kette.offeneAnfragen).toHaveLength(10);

    const ergebnisse = await Promise.all(
      start.kette.offeneAnfragen.map((oa) =>
        angebotZusagenInKette({
          store: laden(), sitzung: MA(raum, oa.personId), ketteId: start.kette.id, anfrageId: oa.anfrageId, jetzt: JETZT, opt: { an: true },
        })),
    );
    const gewinner = ergebnisse.filter((r) => r.status === 200);
    const abgewiesen = ergebnisse.filter((r) => r.status === 409);
    expect(gewinner).toHaveLength(1);
    expect(abgewiesen).toHaveLength(9);

    const kNach = await lies(ketteSchluessel(raum, "m1", start.kette.id));
    expect(kNach.status).toBe(Z.BESETZT);
    expect(kNach.offeneAnfragen).toEqual([]);
    const mNach = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    expect(besetzung(mNach, DATUM).F.diff).toBe(0);
    expect(mNach.einspruenge).toHaveLength(1);
    expect(mNach.anfragen.filter((a) => a.ketteId === start.kette.id && a.status === "genehmigt")).toHaveLength(1);
    const geschwister = mNach.anfragen.filter((a) => a.ketteId === start.kette.id && a.status === "abgelehnt");
    expect(geschwister).toHaveLength(9);
    expect(geschwister.every((a) => a.antwort === "anderweitig besetzt")).toBe(true);

    // Teil 2: Domino-Ausschluss (maxFolge=3) in Rangliste + Live-Nachprüfung bei Nachtdienst am Vortag.
    const dominoAbw = {
      [`x2|${DATUM}`]: "F",
      "d1|2099-09-12": "F",
      "d1|2099-09-13": "F",
      "d1|2099-09-14": "F", // 3 Tage in Folge -> Tag 15 wäre 4. Tag (Folgeverstoß!)
    };
    const mDomino = basisBetrieb({
      personen: [person("x2", "e1"), person("d1", "e1"), person("d2", "e1"), person("p1", "e1", "planer", { imSchichtdienst: false })],
      abweichungen: dominoAbw,
      abwesenheiten: [{ id: "ab-d1", personId: "x2", art: "krank", von: DATUM, bis: DATUM }],
      einstellungenExtra: { maxFolge: 3 },
    });
    const rl = berechneKandidatenRangliste(mDomino, DATUM, "F", { heute: "2099-09-10", ausfallPersonId: "x2" });
    expect(rl.map((x) => x.personId)).toEqual(["d2"]);

    // Nachträglicher Ruhezeitbruch vor Zusage blockiert d2 atomar (409 befund-sperrt).
    const rDom = await neuerRaum(mDomino);
    const sDom = await ketteStartenOderAktualisieren({
      store: laden(), raum: rDom, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x2", jetzt: JETZT, opt: { an: true },
    });
    const mitDom = await B.bestandLesen(laden(), rDom);
    const mDomMitN = {
      ...mitDom.bestand.mandanten[0],
      abweichungen: { ...mitDom.bestand.mandanten[0].abweichungen, [`d2|${VOR_DATUM}`]: "N" },
    };
    await B.bestandSchreiben(laden(), rDom, { ...mitDom.bestand, mandanten: [mDomMitN] }, { erwarteterStand: mitDom.stand, durch: "Pruefung-GL" });
    const zDom = await angebotZusagenInKette({
      store: laden(), sitzung: MA(rDom, "d2"), ketteId: sDom.kette.id, anfrageId: sDom.kette.offeneAnfragen[0].anfrageId, jetzt: JETZT, opt: { an: true },
    });
    expect(zDom.status).toBe(409);
    expect(zDom.daten.code).toBe("befund-sperrt");
    expect(zDom.kette.status).toBe(Z.ESKALIERT);
    expect((await B.bestandLesen(laden(), rDom)).bestand.mandanten[0].abweichungen[`d2|${DATUM}`]).toBeUndefined();

    // Teil 3: 3 gleichzeitige Ausfälle über 2 Einheiten + Springerpool -> 0 Doppelanfrage / 0 Doppelverplanung.
    const rMulti = await neuerRaum(basisBetrieb({
      personen: [
        person("xa", "e1"),
        person("xb", "e1"),
        person("xc", "e2"),
        person("pool1", "e1", "mitarbeiter", { springer: true }),
        person("pool2", "e1", "mitarbeiter", { springer: true }),
        person("pool3", "e2", "mitarbeiter", { springer: true }),
        person("p1", "e1", "planer", { imSchichtdienst: false }),
      ],
      dienstarten: [
        { id: "F1", name: "Früh 1", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
        { id: "S1", name: "Spät 1", start: "14:00", ende: "22:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
        { id: "N1", name: "Nacht 1", start: "22:00", ende: "06:00", nacht: true, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      ],
      abweichungen: { [`xa|${DATUM}`]: "F1", [`xb|${DATUM}`]: "S1", [`xc|${DATUM}`]: "N1" },
      abwesenheiten: [
        { id: "ab-xa", personId: "xa", art: "krank", von: DATUM, bis: DATUM },
        { id: "ab-xb", personId: "xb", art: "krank", von: DATUM, bis: DATUM },
        { id: "ab-xc", personId: "xc", art: "krank", von: DATUM, bis: DATUM },
      ],
    }));
    const [ka, kb, kc] = await Promise.all([
      ketteStartenOderAktualisieren({ store: laden(), raum: rMulti, mandantId: "m1", datum: DATUM, dienstId: "F1", einheitId: "e1", ausloeser: "abwesenheit", ausfallPersonId: "xa", jetzt: JETZT, opt: { an: true } }),
      ketteStartenOderAktualisieren({ store: laden(), raum: rMulti, mandantId: "m1", datum: DATUM, dienstId: "S1", einheitId: "e1", ausloeser: "abwesenheit", ausfallPersonId: "xb", jetzt: JETZT, opt: { an: true } }),
      ketteStartenOderAktualisieren({ store: laden(), raum: rMulti, mandantId: "m1", datum: DATUM, dienstId: "N1", einheitId: "e2", ausloeser: "abwesenheit", ausfallPersonId: "xc", jetzt: JETZT, opt: { an: true } }),
    ]);
    const angefragteIds = [ka, kb, kc].flatMap((r) => (r.kette.offeneAnfragen || []).map((oa) => oa.personId));
    expect(new Set(angefragteIds).size).toBe(angefragteIds.length);
  });

  it("TEST I (REQ-051): Zustellfehler (temporär vs. endgültig), Ablehnung, Fristablauf → Eskalation, Rücknahme & Tageswechsel", async () => {
    const eskalationsEvents = [];
    const protokollZeilen = [];
    const personen = [
      person("x1", "e1"),
      person("k1", "e1"),
      person("k2", "e1"),
      person("k3", "e1"),
      person("k4", "e1"),
      person("p1", "e1", "planer", { imSchichtdienst: false }),
      person("p2", "e2", "subplaner", { imSchichtdienst: false }), // fremde Einheit -> keine Statusmeldung
    ];
    const raum = await neuerRaum(basisBetrieb({
      personen,
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab-i1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
    }));

    // k1: endgültiger Zustellfehler -> sofort Weiterleitung ohne Warten auf fristBis.
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "krankmeldung_endgueltig", ausfallPersonId: "x1", jetzt: JETZT,
      opt: {
        an: true,
        sendePush: async () => ({ ok: false, endgueltig: true, fehler: "410" }),
        protokoll: (z) => protokollZeilen.push(z),
      },
    });
    const k1Oa = start.kette.offeneAnfragen[0];
    expect(k1Oa.personId).toBe("k1");
    expect((await lies(warteSchluessel(raum, "m1", start.kette.id))).grund).toBe("zustellung");

    // k2: temporärer Zustellfehler (endgueltig: false) darf NICHT vorzeitig überspringen.
    await ausfallNachfassen(laden(), {
      jetzt: new Date(JETZT.getTime() + 1000),
      opt: {
        an: true,
        sendePush: async () => ({ ok: false, endgueltig: false, fehler: "503" }),
        protokoll: (z) => protokollZeilen.push(z),
      },
    });
    const kNachR2 = await lies(ketteSchluessel(raum, "m1", start.kette.id));
    expect(kNachR2.runden).toHaveLength(2);
    expect(kNachR2.offeneAnfragen[0].personId).toBe("k2");
    expect((await lies(warteSchluessel(raum, "m1", start.kette.id))).grund).toBe("frist");

    // k2 lehnt über den echten absagenAktion-Weg ab -> sofort Weiterleitung auf k3.
    const abs = await absagenAktion({
      store: laden(), sitzung: MA(raum, "k2"), rumpf: { anfrage: kNachR2.offeneAnfragen[0].anfrageId }, jetzt: new Date(JETZT.getTime() + 2000), ausfallAn: true,
    });
    expect(abs.status).toBe(200);
    expect((await lies(warteSchluessel(raum, "m1", start.kette.id))).grund).toBe("ablehnung");
    await ausfallNachfassen(laden(), {
      jetzt: new Date(JETZT.getTime() + 3000),
      opt: { an: true, protokoll: (z) => protokollZeilen.push(z) },
    });
    const kNachR3 = await lies(ketteSchluessel(raum, "m1", start.kette.id));
    expect(kNachR3.runden).toHaveLength(3);
    expect(kNachR3.offeneAnfragen[0].personId).toBe("k3");

    // Vor Fristablauf: kein Vorrücken. Nach Fristablauf: weiter zu k4, altes Angebot -> „Frist abgelaufen“.
    await ausfallNachfassen(laden(), {
      jetzt: new Date(Date.parse(kNachR3.fristBis) - 1000),
      opt: { an: true },
    });
    expect((await lies(ketteSchluessel(raum, "m1", start.kette.id))).runden).toHaveLength(3);
    await ausfallNachfassen(laden(), {
      jetzt: new Date(Date.parse(kNachR3.fristBis) + 1000),
      opt: { an: true, protokoll: (z) => protokollZeilen.push(z) },
    });
    const kNachR4 = await lies(ketteSchluessel(raum, "m1", start.kette.id));
    expect(kNachR4.runden).toHaveLength(4);
    expect(kNachR4.offeneAnfragen[0].personId).toBe("k4");
    const mVorEsk = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    expect(mVorEsk.anfragen.find((a) => a.id === kNachR3.offeneAnfragen[0].anfrageId).antwort).toBe("Frist abgelaufen");

    // k4 läuft ebenfalls ab -> ESKALIERT mit Alternativen & neutralen Planungsbenachrichtigungen.
    await ausfallNachfassen(laden(), {
      jetzt: new Date(Date.parse(kNachR4.fristBis) + 1000),
      opt: {
        an: true,
        beiEskalation: (k) => eskalationsEvents.push(k),
        protokoll: (z) => protokollZeilen.push(z),
      },
    });
    const esk = await lies(ketteSchluessel(raum, "m1", start.kette.id));
    expect(esk.status).toBe(Z.ESKALIERT);
    expect(esk.eskalation.grund).toBe("kandidaten_erschoepft");
    expect(esk.eskalation.alternativen.optionen).toEqual([
      "tauschkette_pruefen",
      "offene_schicht_ausschreiben",
      "unterschreitung_dokumentieren",
    ]);
    expect(await lies(warteSchluessel(raum, "m1", start.kette.id))).toBeNull();
    expect(eskalationsEvents).toHaveLength(1);
    const mt = bauePlanungStatusMitteilungen(mVorEsk, esk, "2099-09-10");
    expect(mt.ids).toHaveLength(1); // nur p1, nicht fremde SV p2
    expect(mt.ids[0]).toContain("p1");
    const protText = protokollZeilen.join(" ").toLowerCase();
    expect(protText).not.toMatch(/\bx1\b/); // kollision-ok: feste Test-Personen-ID mit Wortgrenze
    expect(protText).not.toContain("krank");

    // Rücknahme der Abwesenheit schließt offene Kette extern -> GELOEST_EXTERN.
    const rRueck = await neuerRaum(basisBetrieb({
      personen: [person("x1", "e1"), person("k1", "e1"), person("p1", "e1", "planer", { imSchichtdienst: false })],
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab-r1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
    }));
    const sRueck = await ketteStartenOderAktualisieren({
      store: laden(), raum: rRueck, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const mitR = await B.bestandLesen(laden(), rRueck);
    await B.bestandSchreiben(laden(), rRueck, {
      ...mitR.bestand,
      mandanten: [{ ...mitR.bestand.mandanten[0], abwesenheiten: [] }],
    }, { erwarteterStand: mitR.stand, durch: "Pruefung-GL" });
    const zuRueck = await ketteWeiterleiten({
      store: laden(), raum: rRueck, mandantId: "m1", ketteId: sRueck.kette.id, grund: "frist", jetzt: new Date(Date.parse(sRueck.kette.fristBis) + 1000), opt: { an: true },
    });
    expect(zuRueck.kette.status).toBe(Z.GELOEST_EXTERN);
    expect(await lies(warteSchluessel(rRueck, "m1", sRueck.kette.id))).toBeNull();

    // Tageswechsel (datum < heute) beendet Kette als ABGEBROCHEN statt neue Runde zu starten.
    const rTag = await neuerRaum(basisBetrieb({
      personen: [person("x1", "e1"), person("k1", "e1"), person("k2", "e1"), person("p1", "e1", "planer", { imSchichtdienst: false })],
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab-t1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
    }));
    const sTag = await ketteStartenOderAktualisieren({
      store: laden(), raum: rTag, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const zuTag = await ketteWeiterleiten({
      store: laden(), raum: rTag, mandantId: "m1", ketteId: sTag.kette.id, grund: "frist", jetzt: new Date("2099-09-16T08:00:00.000Z"), opt: { an: true },
    });
    expect(zuTag.kette.status).toBe(Z.ABGEBROCHEN);
    expect(zuTag.kette.runden).toHaveLength(1);
  });

  it("TEST J (REQ-052): Fairness — Krankheit, Ablehnung & Notiz verschlechtern Rang niemals; FIFO > KANDIDATEN_MAX", async () => {
    const ids = Array.from({ length: 12 }, (_, i) => `k${String(i + 1).padStart(2, "0")}`);
    const kontrollPersonen = [person("x1", "e1"), ...ids.map((id) => person(id, "e1")), person("p1", "e1", "planer", { imSchichtdienst: false })];
    const mKontrolle = basisBetrieb({
      personen: kontrollPersonen,
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab-x1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
    });

    // Identische Personen, aber gerade Indizes haben starke Krankheits-/Ablehnungs-/Notiz-Historie.
    const belastetePersonen = kontrollPersonen.map((p) => (
      /^k(0[2468]|10|12)$/.test(p.id)
        ? { ...p, notiz: "oft krank, lehnt regelmäßig ab" }
        : p
    ));
    const altAbw = [
      { id: "ab-x1", personId: "x1", art: "krank", von: DATUM, bis: DATUM },
      ...ids.filter((_, idx) => idx % 2 === 1).flatMap((id) => [
        { id: `ab-${id}-1`, personId: id, art: "krank", von: "2099-06-01", bis: "2099-06-10", notiz: "Langzeit krank" },
        { id: `ab-${id}-2`, personId: id, art: "krank", von: "2099-08-01", bis: "2099-08-05", notiz: "Erneut krank" },
      ]),
    ];
    const altKrank = ids.filter((_, idx) => idx % 2 === 1).flatMap((id) => [
      { id: `km-${id}-1`, personId: id, von: "2099-07-01", bis: "2099-07-03", status: "endgueltig_bestaetigt", notiz: "Grippe", verlauf: [] },
      { id: `km-${id}-2`, personId: id, von: "2099-07-10", bis: "2099-07-12", status: "abgelehnt", notiz: "Test", verlauf: [] },
    ]);
    const altAbsagen = ids.filter((_, idx) => idx % 2 === 1).flatMap((id) =>
      [1, 2, 3, 4].map((n) => ({
        id: `abg-${id}-${n}`,
        personId: id,
        typ: "einsatz",
        status: "abgelehnt",
        von: `2099-08-0${n}`,
        bis: `2099-08-0${n}`,
        dienstId: "F",
        antwort: "Von der angefragten Person abgesagt",
        abgesagtAm: `2099-08-0${n}T09:00:00.000Z`,
      })));

    const mBelastet = basisBetrieb({
      personen: belastetePersonen,
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: altAbw,
      krankmeldungen: altKrank,
      anfragen: altAbsagen,
    });

    // 1. Punkte und Reihenfolge müssen zu 100 % identisch sein (0 Krankheits-/Ablehnungs-Malus!).
    const rKontr = berechneKandidatenRangliste(mKontrolle, DATUM, "F", { heute: "2099-09-10", ausfallPersonId: "x1" });
    const rBelast = berechneKandidatenRangliste(mBelastet, DATUM, "F", { heute: "2099-09-10", ausfallPersonId: "x1" });
    expect(rBelast).toEqual(rKontr);

    const evKontr = ersatzVorschlaege(mKontrolle, DATUM, "F").filter((v) => v.moeglich).map((v) => [v.person.id, v.punkte]);
    const evBelast = ersatzVorschlaege(mBelastet, DATUM, "F").filter((v) => v.moeglich).map((v) => [v.person.id, v.punkte]);
    expect(evBelast).toEqual(evKontr);

    // 2. Kein Array-Order-Bias über permutierte Personen-Arrays.
    const mShuffled = { ...mBelastet, personen: pseudoShuffle(mBelastet.personen, 42) };
    const rShuffled = berechneKandidatenRangliste(mShuffled, DATUM, "F", { heute: "2099-09-10", ausfallPersonId: "x1" });
    expect(rShuffled).toEqual(rKontr);

    // 3. FIFO über KANDIDATEN_MAX=10: k11 & k12 (nie angefragt) stehen vor k01..k10.
    const letzteMap = new Map(ids.slice(0, 10).map((id, idx) => [id, `2099-09-0${Math.min(9, idx + 1)}T08:00:00.000Z`]));
    const rFifo = berechneKandidatenRangliste(mBelastet, DATUM, "F", {
      heute: "2099-09-10",
      ausfallPersonId: "x1",
      letzteAnfrageJePerson: letzteMap,
    });
    expect(rFifo.slice(0, 2).map((x) => x.personId)).toEqual(["k11", "k12"]);
    expect(rFifo).toHaveLength(10);

    // 4. Rotationsspeicher enthält ausschließlich Zeitstempel, keine Krankheits- oder Ablehnungszähler.
    const raum = await neuerRaum(mBelastet);
    await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const rot = await lies(rotationSchluessel(raum, "m1"));
    expect(Object.keys(rot)).toEqual(["k01"]);
    expect(rot.k01).toBe(JETZT.toISOString());
  });

  it("TEST K (REQ-053): Restart-Festigkeit der 13 Zustände (0 RAM-Timer, Modul-Reset, Restfrist, Claim-Recovery)", async () => {
    // 1. Exakt 13 Zustände + lückenlose fail-closed Übergangstabelle + 0 RAM-Timer in den Quellen.
    const zustaende = Object.values(Z);
    expect(zustaende).toHaveLength(13);
    expect(new Set(zustaende).size).toBe(13);
    for (const s of zustaende) {
      expect(Array.isArray(ERLAUBTE_UEBERGAENGE[s])).toBe(true);
    }
    for (const end of ENDZUSTAENDE) {
      expect(ERLAUBTE_UEBERGAENGE[end]).toEqual([]);
      expect(() => zustandWechseln({ status: end, version: 1, verlauf: [] }, Z.WARTET_ANTWORT, { jetzt: JETZT })).toThrow();
    }
    expect(() => zustandWechseln({ status: "UNGUELTIG", version: 1, verlauf: [] }, Z.WARTET_ANTWORT, { jetzt: JETZT })).toThrow();

    for (const datei of ["server/lib/ausfallkette.mjs", "server/lib/ausfallkette-takt.mjs"]) {
      const code = kommentarfrei(readFileSync(path.join(WURZEL, datei), "utf8"));
      expect(code).not.toMatch(/\b(setTimeout|setInterval|setImmediate|queueMicrotask)\s*\(/);
    }

    // 2. Laufende Kette anlegen, pausieren, Uhr vorstellen, fortsetzen -> exakte Restfrist erhalten.
    const raum = await neuerRaum(basisBetrieb({
      personen: [person("x1", "e1"), person("k1", "e1"), person("k2", "e1"), person("p1", "e1", "planer", { imSchichtdienst: false })],
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab-k1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
    }));
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const origFrist = start.kette.fristBis;

    const pause = await ketteSteuernAktion({ store: laden(), sitzung: PL(raum), ketteId: start.kette.id, aktion: "pause", jetzt: new Date(JETZT.getTime() + 60_000) });
    expect(pause.status).toBe(200);
    expect(pause.kette.status).toBe(Z.PAUSIERT);
    expect(await lies(warteSchluessel(raum, "m1", start.kette.id))).toBeNull();

    // Selbst nach ursprünglicher Frist passiert im Zustand PAUSIERT nichts.
    await ausfallNachfassen(laden(), { jetzt: new Date(Date.parse(origFrist) + 60_000), opt: { an: true } });
    expect((await lies(ketteSchluessel(raum, "m1", start.kette.id))).status).toBe(Z.PAUSIERT);

    const fort = await ketteSteuernAktion({ store: laden(), sitzung: PL(raum), ketteId: start.kette.id, aktion: "fortsetzen", jetzt: new Date(JETZT.getTime() + 120_000) });
    expect(fort.status).toBe(200);
    expect(fort.kette.status).toBe(Z.WARTET_ANTWORT);
    expect(fort.kette.fristBis).toBe(origFrist);
    expect((await lies(warteSchluessel(raum, "m1", start.kette.id))).faelligAt).toBe(origFrist);

    // 3. Simulierter Prozess-Neustart via vi.resetModules() + frische Imports auf demselben tempDir.
    vi.resetModules();
    const { getStore: getStoreNeu } = await import("../server/lib/ablage.mjs");
    const taktNeu = await import("../server/lib/ausfallkette-takt.mjs");
    const storeNeu = getStoreNeu({ name: "centric", consistency: "strong" });

    const ketteNachReset = await storeNeu.get(taktNeu.ketteSchluessel(raum, "m1", start.kette.id), { type: "json" });
    expect(ketteNachReset.fristBis).toBe(origFrist);
    expect(ketteNachReset.status).toBe(Z.WARTET_ANTWORT);

    // Frischer aktiver Claim verhindert Doppel-Weiterleitung nach Neustart.
    const faellig = new Date(Date.parse(origFrist) + 1000);
    const cKey = taktNeu.claimSchluessel(raum, "m1", ketteNachReset.id, ketteNachReset.version);
    await storeNeu.setJSON(cKey, { claimedAt: new Date(faellig.getTime() - 10_000).toISOString(), grund: "frist" });
    const skip = await taktNeu.ausfallNachfassen(storeNeu, { jetzt: faellig, opt: { an: true } });
    expect(skip.uebersprungen).toBeGreaterThanOrEqual(1);
    expect((await storeNeu.get(taktNeu.ketteSchluessel(raum, "m1", start.kette.id), { type: "json" })).runden).toHaveLength(1);

    // Store ohne atomares setJSONWennNeu schlägt fail-closed fehl (kein unsicherer Lauf).
    const unsicherStore = {
      get: (k, o) => storeNeu.get(k, o),
      setJSON: (k, v) => storeNeu.setJSON(k, v),
      delete: (k) => storeNeu.delete(k),
      list: (o) => storeNeu.list(o),
    };
    const ohneCas = await taktNeu.ausfallNachfassen(unsicherStore, { jetzt: faellig, opt: { an: true } });
    expect(ohneCas.bearbeitet).toBe(0);
    expect(ohneCas.uebersprungen).toBeGreaterThanOrEqual(1);

    // Stale-Claim > AUSFALL_CLAIM_FRIST_MS wird nach Neustart genau einmal übernommen.
    await storeNeu.setJSON(cKey, { claimedAt: new Date(faellig.getTime() - AUSFALL_CLAIM_FRIST_MS - 1000).toISOString(), grund: "frist" });
    const erg1 = await taktNeu.ausfallNachfassen(storeNeu, { jetzt: faellig, opt: { an: true } });
    expect(erg1.bearbeitet).toBe(1);
    const erg2 = await taktNeu.ausfallNachfassen(storeNeu, { jetzt: new Date(faellig.getTime() + 1000), opt: { an: true } });
    expect(erg2.bearbeitet).toBe(0);
    const nachRec = await storeNeu.get(taktNeu.ketteSchluessel(raum, "m1", start.kette.id), { type: "json" });
    expect(nachRec.runden).toHaveLength(2);
    expect(nachRec.offeneAnfragen).toHaveLength(1);
    expect(nachRec.offeneAnfragen[0].personId).toBe("k2");

    // Verwaiste Claims werden durch bereinigeAusfallClaims entfernt.
    const orphanKey = claimSchluessel(raum, "m1", "ak-orphan", 1);
    await storeNeu.setJSON(orphanKey, { claimedAt: "2020-01-01T00:00:00.000Z", grund: "frist" });
    const bereinigt = await bereinigeAusfallClaims(storeNeu, { jetzt: faellig });
    expect(bereinigt).toBeGreaterThanOrEqual(1);
    expect(await storeNeu.get(orphanKey, { type: "json" })).toBeNull();
  });

  it("TEST L (REQ-054): Notfall-Parallelausschreibung nur mit expliziter Freigabe (Standard aus)", async () => {
    // 1. Konfigurations-Defaults & Klemmen.
    const def = ausfallketteKonfig(basisBetrieb({ personen: [person("x1")] }));
    expect(def.notfallParallel).toBe(false);
    expect(def.notfallParallelMax).toBe(3);
    for (const schlecht of [1, 11, 2.5, "5", NaN]) {
      expect(ausfallketteKonfig(basisBetrieb({
        personen: [person("x1")],
        akKonfig: { ...AK_AKTIV, notfallParallel: true, notfallParallelMax: schlecht },
      })).notfallParallelMax).toBe(3);
    }
    expect(waehleRundenGroesse({ modus: "notfall_parallel" }, def)).toBe(1);
    expect(waehleRundenGroesse({ modus: "notfall_parallel" }, { notfallParallel: true, notfallParallelMax: 3 })).toBe(3);

    const personen = [
      person("x1", "e1"),
      person("k1", "e1"),
      person("k2", "e1"),
      person("k3", "e1"),
      person("k4", "e1"),
      person("p1", "e1", "planer", { imSchichtdienst: false }),
    ];

    // 2. Ohne notfallParallel im Betrieb bleibt es trotz opt.notfallParallel=true sequenziell (1 Angebot) & 409.
    const rAus = await neuerRaum(basisBetrieb({
      personen,
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab-l1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
    }));
    const sAus = await ketteStartenOderAktualisieren({
      store: laden(), raum: rAus, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT,
      opt: { an: true, notfallParallel: true },
    });
    expect(sAus.kette.modus).toBe("sequenziell");
    expect(sAus.kette.offeneAnfragen).toHaveLength(1);
    expect((await ketteSteuernAktion({ store: laden(), sitzung: PL(rAus), ketteId: sAus.kette.id, aktion: "notfall_oeffnen", jetzt: JETZT })).status).toBe(409);

    // 3. notfallParallel=true aber fehlende freigabeRef / Zustellprüfung / Master-Schalter -> fail-closed null.
    const rOhneFreigabe = await neuerRaum(basisBetrieb({
      personen,
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab-l2", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
      akKonfig: { an: true, notfallParallel: true, notfallParallelMax: 3, ...ZP },
    }));
    expect(await ketteStartenOderAktualisieren({
      store: laden(), raum: rOhneFreigabe, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true, notfallParallel: true },
    })).toBeNull();

    // 4. Explizit freigegeben: Standard-Start ohne opt.notfallParallel bleibt sequenziell;
    //    erst autorisiertes `notfall_oeffnen` (nicht MA -> 403) schaltet auf notfall_parallel für die nächste Runde.
    const rAn = await neuerRaum(basisBetrieb({
      personen,
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab-l3", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
      akKonfig: { ...AK_AKTIV, notfallParallel: true, notfallParallelMax: 3 },
    }));
    const sSeq = await ketteStartenOderAktualisieren({
      store: laden(), raum: rAn, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    expect(sSeq.kette.modus).toBe("sequenziell");
    expect(sSeq.kette.offeneAnfragen).toHaveLength(1);
    expect((await ketteSteuernAktion({ store: laden(), sitzung: MA(rAn, "k1"), ketteId: sSeq.kette.id, aktion: "notfall_oeffnen", jetzt: JETZT })).status).toBe(403);

    const oeffnen = await ketteSteuernAktion({ store: laden(), sitzung: PL(rAn), ketteId: sSeq.kette.id, aktion: "notfall_oeffnen", jetzt: JETZT });
    expect(oeffnen.status).toBe(200);
    expect(oeffnen.kette.modus).toBe("notfall_parallel");
    expect(oeffnen.kette.verlauf.some((e) => e.grund === "notfall_parallel")).toBe(true);

    // Nach Ablehnung von k1 werden 3 parallele Angebote (k2, k3, k4) geöffnet;
    // ein einzelner endgültiger Zustellfehler (k2) schließt nur k2 und lässt k3 + k4 offen!
    await absagenAktion({
      store: laden(), sitzung: MA(rAn, "k1"), rumpf: { anfrage: sSeq.kette.offeneAnfragen[0].anfrageId }, jetzt: new Date(JETZT.getTime() + 1000), ausfallAn: true,
    });
    await ausfallNachfassen(laden(), {
      jetzt: new Date(JETZT.getTime() + 2000),
      opt: {
        an: true,
        sendePush: async (p) => (p.personId === "k2" ? { ok: false, endgueltig: true, fehler: "410" } : { ok: true }),
      },
    });
    const r2 = await lies(ketteSchluessel(rAn, "m1", sSeq.kette.id));
    expect(r2.offeneAnfragen.map((oa) => oa.personId)).toEqual(["k2", "k3", "k4"]);
    expect((await lies(warteSchluessel(rAn, "m1", sSeq.kette.id))).grund).toBe("zustellung");

    await ausfallNachfassen(laden(), {
      jetzt: new Date(JETZT.getTime() + 3000),
      opt: { an: true },
    });
    const r2Nach = await lies(ketteSchluessel(rAn, "m1", sSeq.kette.id));
    expect(r2Nach.status).toBe(Z.WARTET_ANTWORT);
    expect(r2Nach.offeneAnfragen.map((oa) => oa.personId)).toEqual(["k3", "k4"]);
    expect((await lies(warteSchluessel(rAn, "m1", sSeq.kette.id))).grund).toBe("frist");
  });
});
