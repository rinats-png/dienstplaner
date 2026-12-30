/* ==========================================================================
   Wave 13B — Regressionstests für Automatische Planung (19.02/20.01) & WP-48
   1. P1: teilplanVorbereiten fail-closed bei defekten Abwesenheiten, aktiven
      Muss-/unbekannten Vorgaben und Qualifikationslücken (inkl. Anzeige in
      AutoEntwurfBereich).
   2. P1: POST /api/bestand/teile meldet durch bestandZuordnungenBereinigen
      entfernte einsatzbereiche-Einträge + neue Version, damit der Folge-Edit
      des einzigen Nutzers keinen falschen 409 TEILE_KONFLIKT auslöst.
   3. P1/P2: Verbessern (20.01) sichert verwaiste Springer-einsatzbereiche beim
      Ersetzen/Verschieben und stellt sie bei Rücknahme exakt wieder her
      (fail-closed bei Manipulation, Fremdänderung oder gelöschter Einheit;
      rückwärtskompatibel zu Alt-Datensätzen ohne `einsatz`).
   4. P2: neuAufsetzen und vollVorbereiten bewahren `rolle`, sodass
      mitarbeiter/subplaner lokale protokoll-Einträge weiter überspringen.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { planerEinstieg } from "../server/lib/engine/planer.mjs";
import { planungsreife } from "../server/lib/engine/planungsreife.mjs";
import { planVerbessern } from "../server/lib/engine/planer-verbessern.mjs";
import {
  vorschlagBasis,
  ersetzenAnwenden,
  ersetzenZustand,
  ersetzenRueckgaengigPruefen,
  ersetzenRueckgaengigAnwenden,
  patchAnwenden,
} from "../server/lib/engine/planer-uebernahme.mjs";
import { zuordnungenBereinigen } from "../server/lib/einsatz-waisen.mjs";
import {
  planerAutoVormerken,
  planerAutoLauf,
  planerAutoStatusAbrufen,
  planerAutoUebernehmen,
} from "../server/lib/planer-auto.mjs";
import { AutoEntwurfBereich } from "../src/ansichten/automatisierung/PlanungsreifeKarte.jsx";
import {
  teilwegStart,
  deltaBilden,
  antwortVerarbeiten,
  bereinigtNachSpeichern,
  neuAufsetzen,
} from "../src/app/teilkonflikt.js";
import { vollVorbereiten, teilSpeichern } from "../src/app/teilweg-steuerung.js";
import { teileVersionen } from "../server/lib/teilweg.mjs";
import { rueckfaelle } from "../server/lib/teilweg-auswahl.mjs";

const HEUTE = "2026-12-20";
const WIRT = "127.0.0.1:3000";
const stempel = { am: "2026-12-01T08:00:00.000Z", vonRolle: "leitung", vonPerson: "p2" };
const ctx = { rolle: "leitung", demo: false, jetzt: "2026-12-20T10:00:00.000Z", freigabe: true, bestaetigt: true };

function basisBetrieb(over = {}) {
  return {
    id: "m1",
    name: "W13B Testbetrieb",
    bundesland: "NW",
    einheiten: [
      { id: "e1", name: "Station 1" },
      { id: "pool", name: "Springerpool", pool: true },
    ],
    dienstarten: [
      { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "S", kurz: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    ],
    qualifikationen: [{ id: "pfk", name: "Pflegefachkraft" }],
    personen: [
      { id: "p1", vorname: "Anna", nachname: "A", geburtsdatum: "1990-05-01", bereich: "pool", springer: true, zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "pool" }], eintritt: "2025-01-01", wochenstunden: 40, imSchichtdienst: true, qualifikationen: ["pfk"] },
      { id: "p2", vorname: "Bernd", nachname: "B", geburtsdatum: "1990-05-01", bereich: "e1", zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }], eintritt: "2025-01-01", wochenstunden: 40, imSchichtdienst: true, qualifikationen: ["pfk"] },
      { id: "p3", vorname: "Clara", nachname: "C", geburtsdatum: "1990-05-01", bereich: "e1", zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }], eintritt: "2025-01-01", wochenstunden: 40, imSchichtdienst: true, qualifikationen: [] },
      { id: "p4", vorname: "Dieter", nachname: "D", geburtsdatum: "1990-05-01", bereich: "e1", zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }], eintritt: "2025-01-01", wochenstunden: 40, imSchichtdienst: true, qualifikationen: [] },
    ],
    abwesenheiten: [],
    abweichungen: {},
    freigaben: {},
    vorgaben: [],
    wuensche: [],
    einstellungen: {
      planFreigabePflicht: true,
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      kiSteuerung: {
        betrieb: { an: true, ...stempel },
        betriebsratFrage: { antwort: "nein", ...stempel },
        pause: { aktiv: false, nr: 1, ...stempel },
        planerSchalter: { an: true, ...stempel },
        planerModus: { modus: "automatisch", ...stempel },
      },
    },
    ...over,
  };
}

function memoryStore() {
  const map = new Map();
  const meta = new Map();
  return {
    async get(k, opt) {
      if (!map.has(k)) return null;
      const raw = map.get(k);
      return opt && opt.type === "json" ? JSON.parse(raw) : raw;
    },
    async getMetadata(k) {
      if (!map.has(k)) return null;
      return { etag: meta.get(k)?.etag || `"v1"`, metadata: meta.get(k)?.metadata || {} };
    },
    async getWithMetadata(k, opt) {
      if (!map.has(k)) return null;
      const raw = map.get(k);
      return { data: opt && opt.type === "json" ? JSON.parse(raw) : raw, etag: meta.get(k)?.etag || `"v1"`, metadata: meta.get(k)?.metadata || {} };
    },
    async set(k, v, opt) {
      map.set(k, typeof v === "string" ? v : JSON.stringify(v));
      const n = (meta.get(k)?.n || 0) + 1;
      meta.set(k, { n, etag: `"v${n}"`, metadata: opt?.metadata || {} });
    },
    async setJSON(k, v, opt) {
      map.set(k, JSON.stringify(v));
      const n = (meta.get(k)?.n || 0) + 1;
      meta.set(k, { n, etag: `"v${n}"`, metadata: opt?.metadata || {} });
    },
    async delete(k) { map.delete(k); meta.delete(k); },
    async list({ prefix = "" } = {}) {
      return { blobs: [...map.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
    },
  };
}

describe("Fix 1 (P1): teilplanVorbereiten fail-closed bei Abwesenheiten, Vorgaben, Qualifikationen", () => {
  it("klammert bei defekter Krankmeldung (bis: null) die betroffene Person aus und plant sie nie ein", async () => {
    const store = memoryStore();
    const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
    const m = basisBetrieb({
      abwesenheiten: [{ id: "krank-null", personId: "p1", art: "krank", von: "2027-01-10", bis: null }],
    });
    await bestandSchreiben(store, "r-auto-1", { version: 1, mandanten: [m] }, { erwarteterStand: null, durch: "test" });

    const jetzt = new Date("2026-12-20T10:00:00.000Z");
    await planerAutoVormerken(store, { raum: "r-auto-1", mandantId: "m1", monate: ["2027-01"], ausloeser: "manuell", jetztMs: jetzt.getTime(), debounceMs: 0 });
    const lauf = await planerAutoLauf(store, { jetzt, direkt: true, teilplan: true });
    expect(lauf.verarbeitet).toBe(1);
    const sAuto = { bestand: "r-auto-1", betrieb: 0, mandantId: "m1", rolle: "leitung", person: "p2", name: "Leitung", demo: false };
    const st = await planerAutoStatusAbrufen({ store, sitzung: sAuto, ym: "2027-01", jetzt });
    const entwurf = st.daten.entwurf;
    expect(entwurf.status).toBe("teilplan");
    expect(entwurf.ausgeschlosseneIds.personen).toContain("p1");
    expect(entwurf.ausgeschlosseneIds.abwesenheiten).toContain("krank-null");
    expect(entwurf.gesetzt.some((g) => g.personId === "p1")).toBe(false);

    // Auch die Übernahme darf für p1 keine Schichten enthalten
    const uRes = await planerAutoUebernehmen({
      store, sitzung: sAuto, jetzt,
      rumpf: { ym: "2027-01", aufgabeId: entwurf.aufgabeId, basis: entwurf.basis, entwurfHash: entwurf.entwurfHash, auswahl: entwurf.gesetzt.map((_, i) => i), bestaetigt: true },
    });
    expect(uRes.status).toBe(200);
    const { bestandLesenStreng } = await import("../server/lib/bestand.mjs");
    const gespeichert = (await bestandLesenStreng(store, "r-auto-1")).bestand.mandanten[0];
    expect(Object.keys(gespeichert.abweichungen || {}).some((k) => k.startsWith("p1|"))).toBe(false);
    expect(Object.keys(gespeichert.abweichungen || {}).length).toBeGreaterThan(0);
  });

  it("weist doppelte und null-IDs in abwesenheiten und vorgaben fail-closed ab", () => {
    const mDupAbw = basisBetrieb({
      abwesenheiten: [
        { id: "ab1", personId: "p1", art: "krank", von: "2027-01-10", bis: "2027-01-12" },
        { id: "ab1", personId: "p2", art: "krank", von: "2027-01-15", bis: null },
      ],
    });
    expect(mitTagesdatum(HEUTE, () => planerEinstieg(mDupAbw, "2027-01", { knopf: false, heute: HEUTE, teilplan: true }).status)).toBe("nicht_planungsreif");

    const mNullAbw = basisBetrieb({
      abwesenheiten: [
        { id: null, personId: "p1", art: "krank", von: "2027-01-10", bis: null },
        { id: null, personId: "p2", art: "krank", von: "2027-01-15", bis: null },
      ],
    });
    expect(mitTagesdatum(HEUTE, () => planerEinstieg(mNullAbw, "2027-01", { knopf: false, heute: HEUTE, teilplan: true }).status)).toBe("nicht_planungsreif");

    const mDupVorg = basisBetrieb({
      vorgaben: [
        { id: "v1", titel: "Muss gültig", status: "aktiv", staerke: "muss", regelart: "zaehlregel", parameter: { max: 5 } },
        { id: "v1", titel: "Wunsch kaputt", status: "aktiv", staerke: "wunsch", regelart: "ungueltig", parameter: {} },
      ],
    });
    expect(mitTagesdatum(HEUTE, () => planerEinstieg(mDupVorg, "2027-01", { knopf: false, heute: HEUTE, teilplan: true }).status)).toBe("nicht_planungsreif");
  });

  it("klammert bei vertauschtem von/bis die betroffene Person aus und lehnt unbekannte personId fail-closed ab", () => {
    const mSwap = basisBetrieb({
      abwesenheiten: [{ id: "krank-swap", personId: "p1", art: "krank", von: "2027-01-15", bis: "2027-01-10" }],
    });
    const rSwap = mitTagesdatum(HEUTE, () => planerEinstieg(mSwap, "2027-01", { knopf: false, heute: HEUTE, teilplan: true, sollOrientiert: true }));
    expect(rSwap.status).toBe("teilplan");
    expect(rSwap.ausgeschlosseneIds.personen).toContain("p1");
    expect(rSwap.ausgeschlosseneIds.abwesenheiten).toContain("krank-swap");
    expect(rSwap.gesetzt.some((g) => g.personId === "p1")).toBe(false);

    const mGhost = basisBetrieb({
      abwesenheiten: [{ id: "krank-ghost", personId: "unbekannt", art: "krank", von: "2027-01-10", bis: "2027-01-12" }],
    });
    const rGhost = mitTagesdatum(HEUTE, () => planerEinstieg(mGhost, "2027-01", { knopf: false, heute: HEUTE, teilplan: true, sollOrientiert: true }));
    expect(rGhost.status).toBe("nicht_planungsreif");
  });

  it("blockiert Teilplan bei defekter aktiver Muss- oder unklarer Vorgabe und erlaubt nur explizite Wunsch/Soll-Vorgaben", () => {
    const mMuss = basisBetrieb({
      vorgaben: [{ id: "mv1", titel: "Defekte Muss", status: "aktiv", staerke: "muss", regelart: "ungueltig", parameter: {} }],
    });
    expect(mitTagesdatum(HEUTE, () => planerEinstieg(mMuss, "2027-01", { knopf: false, heute: HEUTE, teilplan: true }).status)).toBe("nicht_planungsreif");

    const mOhneStaerke = basisBetrieb({
      vorgaben: [{ id: "uv1", titel: "Unklar", status: "aktiv", regelart: "ungueltig", parameter: {} }],
    });
    expect(mitTagesdatum(HEUTE, () => planerEinstieg(mOhneStaerke, "2027-01", { knopf: false, heute: HEUTE, teilplan: true }).status)).toBe("nicht_planungsreif");

    const mWunsch = basisBetrieb({
      vorgaben: [{ id: "wv1", titel: "Defekter Wunsch", status: "aktiv", staerke: "wunsch", regelart: "ungueltig", parameter: {} }],
    });
    const rWunsch = mitTagesdatum(HEUTE, () => planerEinstieg(mWunsch, "2027-01", { knopf: false, heute: HEUTE, teilplan: true }));
    expect(rWunsch.status).toBe("teilplan");
    expect(rWunsch.ausgeschlosseneIds.vorgaben).toEqual(["wv1"]);
  });

  it("klammert Personen mit unbekannter Qualifikationskennung aus, blockiert aber globalen Fachkräftemangel", () => {
    const mBadQ = basisBetrieb();
    mBadQ.personen[0] = { ...mBadQ.personen[0], qualifikationen: ["unbekannt-qual"] };
    const rBadQ = mitTagesdatum(HEUTE, () => planerEinstieg(mBadQ, "2027-01", { knopf: false, heute: HEUTE, teilplan: true }));
    expect(rBadQ.status).toBe("teilplan");
    expect(rBadQ.ausgeschlosseneIds.personen).toContain("p1");
    expect(rBadQ.gesetzt.some((g) => g.personId === "p1")).toBe(false);

    const mKurz = basisBetrieb();
    mKurz.dienstarten[0] = { ...mKurz.dienstarten[0], mindestQual: { pfk: 3 } };
    const rKurz = mitTagesdatum(HEUTE, () => planerEinstieg(mKurz, "2027-01", { knopf: false, heute: HEUTE, teilplan: true }));
    expect(rKurz.status).toBe("nicht_planungsreif");

    // Person mit gültiger Haupt- und unbekannter Zusatzqualifikation: Ausschluss reißt mindestQual: { pfk: 2 } -> fail-closed
    const mZusatz = basisBetrieb();
    mZusatz.dienstarten[0] = { ...mZusatz.dienstarten[0], mindestQual: { pfk: 2 } };
    mZusatz.personen[0] = { ...mZusatz.personen[0], qualifikationen: ["pfk", "unbekannt-zusatz"] };
    const rZusatz = mitTagesdatum(HEUTE, () => planerEinstieg(mZusatz, "2027-01", { knopf: false, heute: HEUTE, teilplan: true }));
    expect(rZusatz.status).toBe("nicht_planungsreif");

    // Globaler Mangel (traeger.length < k) bleibt auch dann fail-closed, wenn ein Träger eine unbekannte Zusatzqualifikation hat
    const mTraegerKurz = basisBetrieb();
    mTraegerKurz.dienstarten[0] = { ...mTraegerKurz.dienstarten[0], mindestQual: { pfk: 3 } };
    mTraegerKurz.personen[0] = { ...mTraegerKurz.personen[0], qualifikationen: ["pfk", "unbekannt-zusatz"] };
    const reifeTraegerKurz = planungsreife(mTraegerKurz, { von: "2027-01-01", bis: "2027-01-31", heute: HEUTE });
    expect(reifeTraegerKurz.luecken.find((l) => l.punkt === "qualifikationen" && l.ids.includes("p1"))?.personenbezogen).toBe(true);
    expect(reifeTraegerKurz.luecken.find((l) => l.punkt === "qualifikationen" && l.ids.includes("p2"))?.personenbezogen).toBeUndefined();
    const rTraegerKurz = mitTagesdatum(HEUTE, () => planerEinstieg(mTraegerKurz, "2027-01", { knopf: false, heute: HEUTE, teilplan: true }));
    expect(rTraegerKurz.status).toBe("nicht_planungsreif");
  });

  it("zeigt ausgeklammerte Personen, Abwesenheiten und Vorgaben in AutoEntwurfBereich an", () => {
    const html = renderToStaticMarkup(h(AutoEntwurfBereich, {
      entwurf: {
        aufgabeId: "auto-0123456789abcdef01234567",
        basis: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
        status: "teilplan",
        teilplan: true,
        aktuell: true,
        uebernommen: false,
        gesetzt: [],
        offen: [],
        voraussetzungen: [{ punkt: "abwesenheiten", text: "1 Abwesenheit ist unvollständig." }],
        ausgeschlosseneIds: { personen: ["p1"], abwesenheiten: ["krank-null"], vorgaben: ["wv1"] },
      },
      diensteMap: new Map(),
      onUebernehmen: () => {},
      uebernahmeAktiv: false,
      ergebnis: null,
    }));
    expect(html).toContain("1 Person");
    expect(html).toContain("1 Abwesenheit");
    expect(html).toContain("1 Vorgabe");
  });
});

describe("Fix 2 (P1): WP-48 POST /api/bestand/teile synchronisiert bereinigte einsatzbereiche", () => {
  let wurzel, laden, daten, B, sitzungAnlegen, prevDaten, prevTeilweg;
  let seq = 0;

  async function req(pfad, { method = "GET", body, token } = {}) {
    seq += 1;
    const headers = {
      host: WIRT,
      origin: `http://${WIRT}`,
      "x-forwarded-for": `10.99.${Math.floor(seq / 250) % 250}.${seq % 250}`,
    };
    if (method !== "GET") headers["content-type"] = "application/json";
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await daten(new Request(`http://${WIRT}${pfad}`, {
      method,
      headers,
      ...(method === "GET" ? {} : { body: JSON.stringify(body || {}) }),
    }), {});
    return { status: res.status, daten: await res.json().catch(() => null) };
  }

  beforeAll(async () => {
    prevDaten = process.env.CENTRIC_DATEN;
    prevTeilweg = process.env.CENTRIC_TEILSPEICHERUNG;
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w13b-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_TEILSPEICHERUNG = "true";
    const ablage = await import("../server/lib/ablage.mjs");
    laden = () => ablage.getStore({ name: "centric", consistency: "strong" });
    B = await import("../server/lib/bestand.mjs");
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
    ({ default: daten } = await import("../server/funktionen/daten.mjs"));
  });

  afterAll(async () => {
    if (prevDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = prevDaten;
    if (prevTeilweg === undefined) delete process.env.CENTRIC_TEILSPEICHERUNG; else process.env.CENTRIC_TEILSPEICHERUNG = prevTeilweg;
    await rm(wurzel, { recursive: true, force: true });
  });

  it("liefert neue kern:einsatzbereiche-Version + bereinigt-Liste, vermeidet falschen 409 und wahrt parallele lokale Änderung", async () => {
    const store = laden();
    const raum = "raum-w13b-eb";
    const tenant = basisBetrieb({
      abweichungen: { "p1|2027-01-10": "F", "p2|2027-01-10": "F", "p2|2027-01-15": "F" },
      einsatzbereiche: { "p1|2027-01-10": "e1" },
    });
    await B.bestandSchreiben(store, raum, { version: 1, mandanten: [tenant] }, { erwarteterStand: null, durch: "seed" });
    const s = await sitzungAnlegen({ bestand: raum, betrieb: 0, mandantId: "m1", rolle: "leitung", person: "p2", name: "Leitung", demo: false });

    const g0 = await req("/api/bestand", { token: s.token });
    expect(g0.status).toBe(200);
    let teil = teilwegStart(g0.daten, "m1", "leitung");
    let bestand = g0.daten.bestand;

    // 1. Dienst p1|2027-01-10 über Teil-PUT entfernen → Server bereinigt einsatzbereiche["p1|2027-01-10"]
    const b1 = structuredClone(bestand);
    b1.mandanten[0].abweichungen["p1|2027-01-10"] = "-";
    const r1 = await teilSpeichern(teil, {
      bestand: b1,
      neuester: () => b1,
      durch: "Leitung",
      sitzung: "s-w13b-1",
      neueKennung: () => `req_w13b_${createHash("sha256").update("1").digest("hex").slice(0, 12)}`,
      senden: (rumpf) => req("/api/bestand/teile", { method: "POST", body: rumpf, token: s.token }),
      holen: () => req("/api/bestand", { token: s.token }).then((x) => ({ ...x, ausSpeicher: false })),
      uebernehmen: (neuB) => { bestand = neuB; },
    });
    expect(r1.ergebnis).toBe("gespeichert");
    expect(r1.antwort.daten.bereinigt.einsatzbereiche).toEqual(["p1|2027-01-10"]);
    expect(typeof r1.antwort.daten.bereinigt.vorherVersion).toBe("string");
    expect(typeof r1.antwort.daten.versionen["kern:einsatzbereiche"]).toBe("string");
    expect(r1.teil.basis.einsatzbereiche).toEqual({});
    expect(bestand.mandanten[0].einsatzbereiche).toEqual({});
    teil = r1.teil;

    // 2. Folge-Speichern auf einsatzbereiche durch denselben Nutzer → 200 OK (kein falscher 409 TEILE_KONFLIKT)
    const b2 = structuredClone(bestand);
    b2.mandanten[0].einsatzbereiche = { ...b2.mandanten[0].einsatzbereiche, "p2|2027-01-15": "e1" };
    const r2 = await teilSpeichern(teil, {
      bestand: b2,
      neuester: () => b2,
      durch: "Leitung",
      sitzung: "s-w13b-1",
      neueKennung: () => `req_w13b_${createHash("sha256").update("2").digest("hex").slice(0, 12)}`,
      senden: (rumpf) => req("/api/bestand/teile", { method: "POST", body: rumpf, token: s.token }),
      holen: () => req("/api/bestand", { token: s.token }).then((x) => ({ ...x, ausSpeicher: false })),
      uebernehmen: (neuB) => { bestand = neuB; },
    });
    expect(r2.ergebnis).toBe("gespeichert");
    const gNach = await req("/api/bestand", { token: s.token });
    expect(gNach.daten.bestand.mandanten[0].einsatzbereiche).toEqual({ "p2|2027-01-15": "e1" });

    // 3. Parallele lokale Änderung an einem bereinigten Schlüssel wird nicht überschrieben
    const lokalParallel = { id: "m1", einsatzbereiche: { "p1|2027-01-10": "e2" } };
    expect(bereinigtNachSpeichern(lokalParallel, [{ feld: "einsatzbereiche", keys: ["p1|2027-01-10"], vorher: { "p1|2027-01-10": "e1" } }])).toBe(lokalParallel);
    const lokalUnveraendert = { id: "m1", einsatzbereiche: { "p1|2027-01-10": "e1" } };
    expect(bereinigtNachSpeichern(lokalUnveraendert, [{ feld: "einsatzbereiche", keys: ["p1|2027-01-10"], vorher: { "p1|2027-01-10": "e1" } }]).einsatzbereiche).toEqual({});
    // antwortVerarbeiten nimmt bereinigt nur bei passender vorherVersion an (sonst kein Hash-Vorschub!)
    const zTest = teilwegStart({
      bestand: { mandanten: [{ id: "m1", abweichungen: { "p1|2027-01-10": "F" }, einsatzbereiche: { "p1|2027-01-10": "e1" } }] },
      teile: { format: 1, epoche: "abcdef0123456789", versionen: { "kern:einsatzbereiche": "0".repeat(32) } },
    }, "m1", "leitung");
    const av = antwortVerarbeiten(
      { ...zTest, phase: "unterwegs", unterwegs: { delta: { kern: {}, zellen: [{ feld: "abweichungen", k: "p1|2027-01-10", alt: "F", neu: "-" }] }, anfrage: "req_12345678", sitzung: "s1" } },
      { status: 200, daten: { ok: true, etag: "2", epoche: "abcdef0123456789", versionen: { "kern:einsatzbereiche": "1".repeat(32) }, bereinigt: { einsatzbereiche: ["p1|2027-01-10"], vorherVersion: "0".repeat(32) } } },
    );
    expect(av.zustand.versionen["kern:einsatzbereiche"]).toBe("1".repeat(32));
    expect(av.zustand.basis.einsatzbereiche).toEqual({});

    const avAbgelehnt = antwortVerarbeiten(
      { ...zTest, phase: "unterwegs", unterwegs: { delta: { kern: {}, zellen: [{ feld: "abweichungen", k: "p1|2027-01-10", alt: "F", neu: "-" }] }, anfrage: "req_12345679", sitzung: "s1" } },
      { status: 200, daten: { ok: true, etag: "2", epoche: "abcdef0123456789", versionen: { "kern:einsatzbereiche": "1".repeat(32) }, bereinigt: { einsatzbereiche: ["p1|2027-01-10"], vorherVersion: "9".repeat(32) } } },
    );
    expect(avAbgelehnt.zustand.versionen["kern:einsatzbereiche"]).toBe("0".repeat(32));
    expect(avAbgelehnt.zustand.basis.einsatzbereiche).toEqual({ "p1|2027-01-10": "e1" });
    expect(avAbgelehnt.bereinigt).toBeUndefined();
  });

  it("verhindert stilles Überschreiben paralleler einsatzbereiche-Änderungen von Nutzer B (409 TEILE_KONFLIKT)", async () => {
    const store = laden();
    const raum = "raum-w13b-race";
    const tenant = basisBetrieb({
      abweichungen: { "p1|2027-01-10": "F", "p2|2027-01-10": "F", "p3|2027-01-20": "F", "p2|2027-01-15": "F" },
      einsatzbereiche: { "p1|2027-01-10": "e1" },
    });
    await B.bestandSchreiben(store, raum, { version: 1, mandanten: [tenant] }, { erwarteterStand: null, durch: "seed" });
    const sA = await sitzungAnlegen({ bestand: raum, betrieb: 0, mandantId: "m1", rolle: "leitung", person: "p2", name: "Leitung A", demo: false });
    const sB = await sitzungAnlegen({ bestand: raum, betrieb: 0, mandantId: "m1", rolle: "planer", person: "p3", name: "Planer B", demo: false });

    const gA0 = await req("/api/bestand", { token: sA.token });
    const gB0 = await req("/api/bestand", { token: sB.token });
    let teilA = teilwegStart(gA0.daten, "m1", "leitung");
    let bestandA = gA0.daten.bestand;
    const epoche = gA0.daten.teile.epoche;

    // Nutzer B ergänzt parallel einsatzbereiche["p3|2027-01-20"] = "e1" (V0 -> V1)
    const rB = await req("/api/bestand/teile", {
      method: "POST", token: sB.token,
      body: {
        format: 1, epoche, anfrage: "req_w13b_b_0001", durch: "Planer B",
        kern: { einsatzbereiche: { basis: gB0.daten.teile.versionen["kern:einsatzbereiche"], wert: { "p1|2027-01-10": "e1", "p3|2027-01-20": "e1" } } },
      },
    });
    expect(rB.status).toBe(200);

    // Nutzer A (noch auf V0) entfernt p1|2027-01-10 -> Server bereinigt p1|2027-01-10 und sendet vorherVersion V1 != V0
    const bA1 = structuredClone(bestandA);
    bA1.mandanten[0].abweichungen["p1|2027-01-10"] = "-";
    const rA1 = await teilSpeichern(teilA, {
      bestand: bA1, neuester: () => bA1, durch: "Leitung A", sitzung: "s-a",
      neueKennung: () => `req_w13b_a1_${createHash("sha256").update("a1").digest("hex").slice(0, 8)}`,
      senden: (rumpf) => req("/api/bestand/teile", { method: "POST", body: rumpf, token: sA.token }),
      holen: () => req("/api/bestand", { token: sA.token }).then((x) => ({ ...x, ausSpeicher: false })),
      uebernehmen: (neuB) => { bestandA = neuB; },
    });
    expect(rA1.ergebnis).toBe("gespeichert");
    expect(rA1.teil.versionen["kern:einsatzbereiche"]).toBe(gA0.daten.teile.versionen["kern:einsatzbereiche"]);

    // Nutzer A versucht nun, einsatzbereiche mit seiner alten Basis V0 zu speichern -> muss 409 TEILE_KONFLIKT liefern
    const rA2 = await req("/api/bestand/teile", {
      method: "POST", token: sA.token,
      body: {
        format: 1, epoche, anfrage: "req_w13b_a2_0001", durch: "Leitung A",
        kern: { einsatzbereiche: { basis: rA1.teil.versionen["kern:einsatzbereiche"], wert: { "p2|2027-01-15": "e1" } } },
      },
    });
    expect(rA2.status).toBe(409);
    expect(rA2.daten.code).toBe("TEILE_KONFLIKT");
    expect(rA2.daten.konflikt.kern[0].aktuell).toEqual({ "p3|2027-01-20": "e1" });

    // Eintrag von Nutzer B blieb unangetastet erhalten
    const gCheck = await req("/api/bestand", { token: sA.token });
    expect(gCheck.daten.bestand.mandanten[0].einsatzbereiche).toEqual({ "p3|2027-01-20": "e1" });
  });

  it("filtert bereinigt.einsatzbereiche für subplaner und fällt bei Variante C sauber auf Stufe 1 zurück", async () => {
    const store = laden();
    const raum = "raum-w13b-sub-varc";
    const tenant = basisBetrieb({
      einheiten: [
        { id: "e1", name: "Station 1" },
        { id: "e2", name: "Station 2" },
        { id: "pool", name: "Springerpool", pool: true },
      ],
      personen: [
        { id: "p1", vorname: "Anna", nachname: "A", geburtsdatum: "1990-05-01", bereich: "e1", zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }], eintritt: "2025-01-01", wochenstunden: 40, imSchichtdienst: true, qualifikationen: [] },
        { id: "p2", vorname: "Bernd", nachname: "B", geburtsdatum: "1990-05-01", bereich: "e1", zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }], eintritt: "2025-01-01", wochenstunden: 40, imSchichtdienst: true, qualifikationen: [] },
        { id: "p3", vorname: "Clara", nachname: "C", geburtsdatum: "1990-05-01", bereich: "e2", zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e2" }], eintritt: "2025-01-01", wochenstunden: 40, imSchichtdienst: true, qualifikationen: [] },
      ],
      abweichungen: { "p1|2027-01-10": "F", "p2|2027-01-10": "F", "p3|2027-01-10": "F" },
      einsatzbereiche: { "p1|2027-01-10": "e1", "p3|2027-01-10": "e2" },
    });
    await B.bestandSchreiben(store, raum, { version: 1, mandanten: [tenant] }, { erwarteterStand: null, durch: "seed" });
    const sSub = await sitzungAnlegen({ bestand: raum, betrieb: 0, mandantId: "m1", rolle: "subplaner", einheit: "e1", person: "p2", name: "Sub e1", demo: false });
    const sLtg = await sitzungAnlegen({ bestand: raum, betrieb: 0, mandantId: "m1", rolle: "leitung", person: "p2", name: "Leitung", demo: false });

    const gSub = await req("/api/bestand", { token: sSub.token });
    expect(gSub.status).toBe(200);
    // subplaner darf p3|2027-01-10 (Einheit e2) nicht sehen; beim Entfernen von p1|2027-01-10 erscheint nie ein fremder Schlüssel
    const rSub = await req("/api/bestand/teile", {
      method: "POST", token: sSub.token,
      body: {
        format: 1, epoche: gSub.daten.teile.epoche, anfrage: "req_w13b_sub_001", durch: "Sub e1",
        zellen: [{ feld: "abweichungen", k: "p1|2027-01-10", alt: "F", neu: "-" }],
      },
    });
    expect(rSub.status).toBe(200);
    expect(rSub.daten.bereinigt).toEqual(expect.objectContaining({ einsatzbereiche: ["p1|2027-01-10"] }));
    expect(rSub.daten.bereinigt.einsatzbereiche).not.toContain("p3|2027-01-10");
    // p3|2027-01-10 (Einheit e2) darf auch durch den Schreibvorgang der subplaner nicht entfernt worden sein
    const gLtgNachSub = await req("/api/bestand", { token: sLtg.token });
    expect(gLtgNachSub.daten.bestand.mandanten[0].einsatzbereiche).toEqual({ "p3|2027-01-10": "e2" });

    // Variante C Rückfall auf Stufe 1 bei bereinigten einsatzbereiche
    const prevVarC = process.env.CENTRIC_TEILPUT_INKREMENTELL;
    process.env.CENTRIC_TEILPUT_INKREMENTELL = "true";
    try {
      const gL = await req("/api/bestand", { token: sLtg.token });
      const rfVor = rueckfaelle()["einsatzbereiche-bereinigt"] || 0;
      const rVarC = await req("/api/bestand/teile", {
        method: "POST", token: sLtg.token,
        body: {
          format: 1, epoche: gL.daten.teile.epoche, anfrage: "req_w13b_varc_01", durch: "Leitung",
          zellen: [{ feld: "abweichungen", k: "p3|2027-01-10", alt: "F", neu: "-" }],
        },
      });
      expect(rVarC.status).toBe(200);
      expect(rueckfaelle()["einsatzbereiche-bereinigt"]).toBe(rfVor + 1);
      expect(rVarC.daten.bereinigt.einsatzbereiche).toEqual(["p3|2027-01-10"]);
      expect(typeof rVarC.daten.bereinigt.vorherVersion).toBe("string");
      expect(typeof rVarC.daten.versionen["kern:einsatzbereiche"]).toBe("string");
    } finally {
      if (prevVarC === undefined) delete process.env.CENTRIC_TEILPUT_INKREMENTELL;
      else process.env.CENTRIC_TEILPUT_INKREMENTELL = prevVarC;
    }
  });
});

describe("Fix 3 (P1/P2): 20.01 Verbessern sichert und restauriert Springer-einsatzbereiche beim Rückgängigmachen", () => {
  it("restauriert einsatzbereiche nach ersetzen und verschieben exakt", () => {
    const fälle = [
      {
        name: "ersetzen",
        m: basisBetrieb({
          abweichungen: { "p1|2027-01-11": "N", "p1|2027-01-12": "F" },
          einsatzbereiche: { "p1|2027-01-12": "e1" },
        }),
        key: "p1|2027-01-12",
      },
      {
        name: "verschieben",
        m: basisBetrieb({
          personen: basisBetrieb().personen.slice(0, 2),
          abweichungen: { "p1|2027-01-11": "N", "p1|2027-01-12": "F", "p2|2027-01-12": "F" },
          einsatzbereiche: { "p1|2027-01-12": "e1" },
        }),
        key: "p1|2027-01-12",
      },
    ];
    for (const fall of fälle) {
      const vb = mitTagesdatum(HEUTE, () => planVerbessern(fall.m, "2027-01", { heute: HEUTE }));
      expect(vb.ok, fall.name).toBe(true);
      expect(vb.aenderungen.length, fall.name).toBeGreaterThan(0);
      expect(vb.aenderungen[0].typ, fall.name).toBe(fall.name);
      const ap = ersetzenAnwenden(fall.m, "2027-01", vb.aenderungen.map(({ wirkung: _w, ...x }) => x), ctx, {
        benutzer: "p2", basis: vorschlagBasis(fall.m, "2027-01"), variante: "standard",
      });
      expect(ap.ok).toBe(true);
      expect(ap.rueckgaengig.eintraege[0].einsatz).toBe("e1");
      const nachApply = zuordnungenBereinigen(fall.m, patchAnwenden(fall.m, ap.patch).mandant).mandant;
      expect(nachApply.einsatzbereiche).toEqual({});
      const un = ersetzenRueckgaengigAnwenden(nachApply, "2027-01", ap.rueckgaengig, ctx, { benutzer: "p2", variante: "standard" });
      expect(un.ok).toBe(true);
      const nachUndo = patchAnwenden(nachApply, un.patch).mandant;
      expect(nachUndo.abweichungen[fall.key]).toBe("F");
      expect(nachUndo.einsatzbereiche).toEqual({ [fall.key]: "e1" });
    }
  });

  it("weist manipulierte einsatz-Angabe, fremde Neuzuordnung und gelöschte Einheit fail-closed ab; Alt-Datensatz bleibt gültig", () => {
    const m = basisBetrieb({
      abweichungen: { "p1|2027-01-11": "N", "p1|2027-01-12": "F" },
      einsatzbereiche: { "p1|2027-01-12": "e1" },
    });
    const vb = mitTagesdatum(HEUTE, () => planVerbessern(m, "2027-01", { heute: HEUTE }));
    const ap = ersetzenAnwenden(m, "2027-01", vb.aenderungen.map(({ wirkung: _w, ...x }) => x), ctx, {
      benutzer: "p2", basis: vorschlagBasis(m, "2027-01"), variante: "standard",
    });
    const nachApply = zuordnungenBereinigen(m, patchAnwenden(m, ap.patch).mandant).mandant;

    // Manipuliert
    const manipuliert = { ...ap.rueckgaengig, eintraege: [{ ...ap.rueckgaengig.eintraege[0], einsatz: "pool" }, ap.rueckgaengig.eintraege[1]] };
    expect(ersetzenRueckgaengigPruefen(nachApply, "2027-01", manipuliert, ctx).grund).toBe("rueckgaengig-ungueltig");

    // Fremde Neuzuordnung nach Übernahme
    const neuZugeordnet = { ...nachApply, einsatzbereiche: { "p1|2027-01-12": "e2" }, einheiten: [...nachApply.einheiten, { id: "e2", name: "Station 2" }] };
    expect(ersetzenRueckgaengigPruefen(neuZugeordnet, "2027-01", ap.rueckgaengig, ctx).grund).toBe("eintrag-abgelehnt");

    // Einheit inzwischen entfernt
    const ohneEinheit = { ...nachApply, einheiten: [{ id: "pool", name: "Springerpool", pool: true }] };
    expect(ersetzenRueckgaengigPruefen(ohneEinheit, "2027-01", ap.rueckgaengig, ctx).grund).toBe("eintrag-abgelehnt");

    // Rückwärtskompatibilität: Alt-Datensatz ohne `einsatz` behält unveränderten Hash
    const altEintraege = [
      { schluessel: "p1|2027-01-12", vorher: "F", nachher: "-" },
      { schluessel: "p3|2027-01-12", vorher: null, nachher: "F" },
    ];
    const altSatz = { ...ap.rueckgaengig, eintraege: altEintraege, zustand: ersetzenZustand("2027-01", altEintraege) };
    expect(ersetzenRueckgaengigPruefen(nachApply, "2027-01", altSatz, ctx).ok).toBe(true);
  });

  it("durchläuft verbessernVorschlag -> verbessernUebernahme -> verbessernRueckgaengig und stellt einsatzbereiche wieder her", async () => {
    const store = memoryStore();
    const { bestandSchreiben, bestandLesenStreng } = await import("../server/lib/bestand.mjs");
    const { verbessernVorschlag, verbessernUebernahme, verbessernRueckgaengig } = await import("../server/lib/planer-verbessern-aktion.mjs");
    const { auftragAbrufen } = await import("../server/lib/planer-auftrag.mjs");
    const raum = "r-w13b-verb-aktion";
    const m = basisBetrieb({
      abweichungen: { "p1|2027-01-11": "N", "p1|2027-01-12": "F" },
      einsatzbereiche: { "p1|2027-01-12": "e1" },
    });
    await bestandSchreiben(store, raum, { version: 1, mandanten: [m] }, { erwarteterStand: null, durch: "seed" });
    const s = { bestand: raum, betrieb: 0, mandantId: "m1", rolle: "leitung", person: "p2", name: "Leitung", demo: false };
    const jetzt = new Date("2026-12-20T10:00:00.000Z");

    const v0 = await verbessernVorschlag({ store, sitzung: s, rumpf: { ym: "2027-01" }, jetzt });
    expect(v0.status).toBe(202);
    let fertig = null;
    for (let i = 0; i < 80; i++) {
      const a = await auftragAbrufen(v0.daten.auftragId, s, store);
      if (a.daten && a.daten.zustand && !["wartet", "laeuft", "eingereiht"].includes(a.daten.zustand)) { fertig = a.daten; break; }
      await new Promise((r) => setTimeout(r, 150));
    }
    expect(fertig?.zustand).toBe("fertig");
    const vid = fertig.ergebnis.vorschlag;
    expect(vid).toMatch(/^vv-/);

    const ap = await verbessernUebernahme({ store, sitzung: s, rumpf: { vorschlag: vid, auswahl: [0], bestaetigt: true, nichtBewertetBestaetigt: true }, jetzt });
    expect(ap.status).toBe(200);
    const midM = (await bestandLesenStreng(store, raum)).bestand.mandanten[0];
    expect(midM.einsatzbereiche).toEqual({});
    expect(midM.abweichungen["p1|2027-01-12"]).toBe("-");

    const pr = await verbessernRueckgaengig({ store, sitzung: s, rumpf: { uebernahme: ap.daten.uebernahme, bestaetigt: false }, jetzt });
    expect(pr.status).toBe(200);
    const un = await verbessernRueckgaengig({ store, sitzung: s, rumpf: { uebernahme: ap.daten.uebernahme, bestaetigt: true }, jetzt });
    expect(un.status).toBe(200);
    const endM = (await bestandLesenStreng(store, raum)).bestand.mandanten[0];
    expect(endM.abweichungen["p1|2027-01-12"]).toBe("F");
    expect(endM.einsatzbereiche).toEqual({ "p1|2027-01-12": "e1" });
  });
});

describe("Fix 4 (P2): WP-48 neuAufsetzen und vollVorbereiten bewahren rolle", () => {
  for (const rolle of ["mitarbeiter", "subplaner"]) {
    it(`bewahrt rolle="${rolle}" über neuAufsetzen und vollVorbereiten und überspringt weiter protokoll`, () => {
      const basisObj = { id: "m1", personen: [], abweichungen: { "p1|2027-01-10": "F" }, protokoll: [] };
      const getAntwort = {
        bestand: { mandanten: [basisObj] },
        etag: "1",
        rolle,
        teile: { format: 1, epoche: "abcdef0123456789", versionen: teileVersionen({ mandanten: [basisObj] }, "m1") },
      };
      const z0 = teilwegStart(getAntwort, "m1", rolle);
      const lokal = {
        ...basisObj,
        abweichungen: { "p1|2027-01-10": "S" },
        protokoll: [{ id: "l1", zeit: "2026-12-20T10:00:00Z", text: "lokal" }],
      };
      const get2 = { ...getAntwort, etag: "2" };

      const nachNeu = neuAufsetzen(z0, get2, lokal);
      expect(nachNeu.zustand.rolle).toBe(rolle);
      const lokalMitLog = { ...nachNeu.lokal, protokoll: [{ id: "l2", zeit: "2026-12-20T10:01:00Z", text: "neu" }] };
      const dNeu = deltaBilden(nachNeu.zustand, lokalMitLog);
      expect("delta" in dNeu).toBe(true);
      expect(dNeu.voll).toBeUndefined();

      const nachVoll = vollVorbereiten(z0, lokal, get2);
      expect(nachVoll.zustand.rolle).toBe(rolle);
      const dVoll = deltaBilden(nachVoll.zustand, { ...nachVoll.lokal, protokoll: [{ id: "l3", zeit: "2026-12-20T10:02:00Z", text: "neu" }] });
      expect(dVoll.voll).toBeUndefined();
    });
  }
});
