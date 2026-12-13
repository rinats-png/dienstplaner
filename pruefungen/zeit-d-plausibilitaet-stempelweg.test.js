/* ==========================================================================
   WP-ZEIT, ZEIT-D (P2-38 Rest) — Plausibilität der Gerätezeit im Stempelweg, hinter CENTRIC_ZEIT_PLAUSIBILITAET
   (docs/acc45/ZEIT-BETRIEBSTAG-VERTRAG.md Abschnitt 7; docs/acc45/ZEIT-B-STUFE1-PLAN.md Abschnitt 11.2)

   Geprüft:
   - Schalter: nur genau "true" (Vorgabe aus).
   - Aufbereitung (rein): plausHinweise verwirft ungültige Hinweise; vorherigerStempelAm; plausibilitaetFuerStempel
     (online = Eingang, offline = berichtigte Ereigniszeit, ZUKUNFT messbar); Marke nur bei den neuen Gründen.
   - Handler (echter Server-Handler, feste Uhr): Schalter AUS (auch mit Zeitmodell 2) und Schalter AN ohne Zeitmodell 2 lassen
     jeden Stempel bitgleich (kein plaus, keine Marke); AN mit Zeitmodell 2: plaus im Original, Marke GERAETEZEIT_PRUEFEN,
     Ist-Zeit unbestätigt (OFFLINE_PRUEFEN), nie eine Absage; unauffällige Stempel tragen kein plaus; Sicht (T-PRIV-1).
   zeit-ok: Alle Zeitpunkte sind feste ISO-Literale; die Uhr des Handlers ist mit vi.setSystemTime fest.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { zeitPlausibilitaetAn } from "../server/lib/schalter.mjs";
import { plausHinweise, vorherigerStempelAm, plausibilitaetFuerStempel, brauchtMarke, geraeteZeiten, PLAUS_MARKE, PLAUS_NEUE_GRUENDE } from "../server/lib/zeitplausibilitaet.mjs";
import { zeitmodellFelder } from "../server/lib/zeitmodell.mjs";
import { stempelEreignis, OFFLINE_PRUEF_MARKIERUNGEN } from "../server/lib/zeiterfassung.mjs";

const TZ_VORHER = process.env.TZ;
const VORHER = { z: process.env.CENTRIC_ZEITMODELL, p: process.env.CENTRIC_ZEIT_PLAUSIBILITAET };
const zurueck = (name, wert) => { if (wert === undefined) delete process.env[name]; else process.env[name] = wert; };
afterEach(() => { zurueck("TZ", TZ_VORHER); zurueck("CENTRIC_ZEITMODELL", VORHER.z); zurueck("CENTRIC_ZEIT_PLAUSIBILITAET", VORHER.p); });

const EIN = new Date("2026-11-04T05:00:00.000Z");
const T = (ms) => new Date(EIN.getTime() + ms).toISOString();
const MIN = 60000;

describe("ZEIT-D: Schalter und Marke", () => {
  it("nur genau true schaltet ein", () => {
    for (const [wert, soll] of [[undefined, false], ["", false], ["1", false], ["TRUE", false], [" true", false], ["true ", false], ["ja", false], ["true", true]]) {
      if (wert === undefined) delete process.env.CENTRIC_ZEIT_PLAUSIBILITAET; else process.env.CENTRIC_ZEIT_PLAUSIBILITAET = wert;
      expect(zeitPlausibilitaetAn(), String(wert)).toBe(soll);
    }
  });
  it("die Marke steht in den Prüfmarkierungen der Ist-Zeit; Marke nur bei den neuen Gründen", () => {
    expect(PLAUS_MARKE).toBe("GERAETEZEIT_PRUEFEN");
    expect(OFFLINE_PRUEF_MARKIERUNGEN).toContain(PLAUS_MARKE);
    expect(PLAUS_NEUE_GRUENDE).toEqual(["VOR_KONTAKT", "UHRSPRUNG", "REIHENFOLGE"]);
    for (const g of ["VOR_KONTAKT", "UHRSPRUNG", "REIHENFOLGE"]) expect(brauchtMarke({ stufe: "pruefen", gruende: [g], deltaMs: 1 }), g).toBe(true);
    for (const g of ["UNLESBAR", "ZUKUNFT", "VERSATZ", "SEHR_ALT", "SPAET"]) expect(brauchtMarke({ stufe: "pruefen", gruende: [g], deltaMs: 1 }), g).toBe(false);
    expect(brauchtMarke({ stufe: "unauffaellig", gruende: [], deltaMs: null })).toBe(false);
    expect(brauchtMarke(null)).toBe(false);
  });
});

describe("ZEIT-D: plausHinweise (Hinweise des Geräts, nie gespeichert)", () => {
  const e = EIN.getTime();
  it("gültige Hinweise bleiben; unlesbare, zukünftige, zu alte, negative oder fremd typisierte werden verworfen", () => {
    expect(plausHinweise({ letzterKontaktAm: T(-5 * MIN), monotonMs: 4 * MIN }, e)).toEqual({ letzterKontaktAm: T(-5 * MIN), monotonMs: 4 * MIN });
    expect(plausHinweise({ letzterKontaktAm: "gestern", monotonMs: 1000 }, e)).toEqual({ letzterKontaktAm: null, monotonMs: null });
    expect(plausHinweise({ letzterKontaktAm: T(MIN) }, e).letzterKontaktAm).toBeNull();                         // Zukunft
    expect(plausHinweise({ letzterKontaktAm: "2024-01-01T00:00:00Z" }, e).letzterKontaktAm).toBeNull();          // über ein Jahr
    expect(plausHinweise({ letzterKontaktAm: T(-MIN), monotonMs: -1 }, e).monotonMs).toBeNull();
    expect(plausHinweise({ letzterKontaktAm: T(-MIN), monotonMs: "5" }, e).monotonMs).toBeNull();
    expect(plausHinweise({ letzterKontaktAm: T(-MIN), monotonMs: NaN }, e).monotonMs).toBeNull();
    expect(plausHinweise({ letzterKontaktAm: { a: 1 } }, e).letzterKontaktAm).toBeNull();
    expect(plausHinweise(null, e)).toEqual({ letzterKontaktAm: null, monotonMs: null });
    expect(plausHinweise({ monotonMs: 5 }, e).monotonMs).toBeNull();                                            // ohne Kontakt ohne Aussage
  });
});

describe("ZEIT-D: vorherigerStempelAm", () => {
  const st = {
    "p|2026-11-02": { startAm: "2026-11-02T05:00:00.000Z", endeAm: "2026-11-02T13:00:00.000Z" },
    "p|2026-11-03": { startAm: "2026-11-03T05:00:00.000Z" },
    "q|2026-11-03": { startAm: "2026-11-03T20:00:00.000Z" },
    "p|2026-10-01": { startAm: "2026-10-01T05:00:00.000Z", endeAm: "2026-12-30T00:00:00.000Z" },                // weit zurück: zählt nicht
    "r|2026-11-03": { startAm: "2026-11-03T05:00:00.000Z", endeAm: "2026-11-03T09:00:00.000Z",                  // geteilter Dienst
      abschnitt2: { startAm: "2026-11-03T14:00:00.000Z", endeAm: "2026-11-03T18:00:00.000Z" } },
    "pp|2026-11-03": { startAm: "2026-11-03T22:00:00.000Z" },                                                    // anderes Präfix
  };
  it("Ende: der Beginn desselben Stempels; Beginn: das späteste Ereignis der Person in den drei Tagen davor und am Tag", () => {
    expect(vorherigerStempelAm(st, "p", "2026-11-04", "ende", { startAm: "2026-11-04T05:00:00.000Z" })).toBe("2026-11-04T05:00:00.000Z");
    expect(vorherigerStempelAm(st, "p", "2026-11-04", "ende", {})).toBeNull();
    expect(vorherigerStempelAm(st, "p", "2026-11-04", "start", {})).toBe("2026-11-03T05:00:00.000Z");
    expect(vorherigerStempelAm(st, "p", "2026-11-03", "start", {})).toBe("2026-11-03T05:00:00.000Z");
    expect(vorherigerStempelAm(st, "p", "2026-11-02", "start", {})).toBe("2026-11-02T13:00:00.000Z");
    expect(vorherigerStempelAm(st, "r", "2026-11-04", "start", {})).toBe("2026-11-03T18:00:00.000Z");
    expect(vorherigerStempelAm(st, "x", "2026-11-04", "start", {})).toBeNull();
    expect(vorherigerStempelAm(undefined, "p", "2026-11-04", "start", {})).toBeNull();
    expect(vorherigerStempelAm(st, "p", "kein-datum", "start", {})).toBeNull();
  });
});

describe("ZEIT-D: plausibilitaetFuerStempel", () => {
  it("online: Ereigniszeit = Eingang; ohne Hinweise unauffällig", () => {
    const ev = stempelEreignis({}, EIN);
    expect(plausibilitaetFuerStempel({ eingang: EIN, ereignis: ev, rumpf: {} })).toEqual({ stufe: "unauffaellig", gruende: [], deltaMs: null });
  });
  it("online (E3): abweichende Geräteuhr ergibt nur VERSATZ (ohne Marke); ungültige Angaben werden nicht gelesen", () => {
    const rumpf = { erfasstAm: T(-10 * MIN), gesendetAm: T(-10 * MIN) };
    const p = plausibilitaetFuerStempel({ eingang: EIN, ereignis: stempelEreignis({}, EIN), rumpf });
    expect(p).toEqual({ stufe: "pruefen", gruende: ["VERSATZ"], deltaMs: 10 * MIN });
    expect(brauchtMarke(p)).toBe(false);
    expect(geraeteZeiten(rumpf)).toEqual({ geraetAm: T(-10 * MIN), gesendetAm: T(-10 * MIN) });
    for (const x of [undefined, null, {}, { erfasstAm: "gestern", gesendetAm: 5 }, { erfasstAm: "2026-13-40T99:00:00Z" }])
      expect(geraeteZeiten(x), JSON.stringify(x)).toEqual({ geraetAm: null, gesendetAm: null });
  });
  it("online mit letztem Kontakt nach dem Eingang-Abstand: Uhrsprung der Serverkette (VOR_KONTAKT) wird gemeldet", () => {
    const ev = stempelEreignis({}, EIN);
    /* Kontakt vor 1 min, monotone Dauer 30 min: UHRSPRUNG (der Server sah 1 min, das Gerät maß 30 min) */
    const p = plausibilitaetFuerStempel({ eingang: EIN, ereignis: ev, rumpf: { letzterKontaktAm: T(-MIN), monotonMs: 30 * MIN } });
    expect(p).toMatchObject({ stufe: "pruefen", gruende: ["UHRSPRUNG"] });
    expect(p.deltaMs).toBe(-29 * MIN);
  });
  it("Ruhezustand (monotone Uhr stand still): kein UHRSPRUNG, online wie offline", () => {
    const h = { letzterKontaktAm: T(-8 * 60 * MIN), monotonMs: 3 * MIN };
    expect(plausibilitaetFuerStempel({ eingang: EIN, ereignis: stempelEreignis({}, EIN), rumpf: h }).gruende).toEqual([]);
    const off = stempelEreignis({ offline: true, erfasstAm: T(-5 * MIN), gesendetAm: T(-1000) }, EIN);
    expect(plausibilitaetFuerStempel({ eingang: EIN, ereignis: off, rumpf: h }).gruende).toEqual([]);
  });
  it("offline: VOR_KONTAKT mit der Geräteangabe; ZUKUNFT bleibt messbar, obwohl stempelEreignis auf den Eingang kappt", () => {
    const ev = stempelEreignis({ offline: true, erfasstAm: T(-10 * MIN), gesendetAm: T(-1000) }, EIN);
    const p = plausibilitaetFuerStempel({ eingang: EIN, ereignis: ev, rumpf: { letzterKontaktAm: T(-5 * MIN) } });
    expect(p).toMatchObject({ stufe: "pruefen", gruende: ["VOR_KONTAKT"], deltaMs: -5 * MIN });
    const zk = stempelEreignis({ offline: true, erfasstAm: T(30 * MIN), gesendetAm: T(-1000) }, EIN);
    expect(zk.zeitpunkt.getTime()).toBe(EIN.getTime());                                                           // gekappt
    expect(plausibilitaetFuerStempel({ eingang: EIN, ereignis: zk, rumpf: {} }).gruende).toEqual(["ZUKUNFT"]);
  });
  it("offline mit Versatz: die berichtigte Ereigniszeit zählt (Gerät 20 min vor)", () => {
    const ev = stempelEreignis({ offline: true, erfasstAm: T(20 * MIN - 10 * MIN), gesendetAm: T(20 * MIN) }, EIN);   // Versatz -20 min
    expect(ev.quelle).toBe("geraet_berichtigt");
    const p = plausibilitaetFuerStempel({ eingang: EIN, ereignis: ev, rumpf: { letzterKontaktAm: T(-9 * MIN) } });
    expect(p.gruende).toEqual(["VERSATZ"]);                                                                       // berichtigt −10 min, Kontakt −9 min: innerhalb der 2 min Toleranz
  });
  it("Offline-Vertrauen (offlineSofortAus) unterdrückt nur SPAET", () => {
    const ev = stempelEreignis({ offline: true, erfasstAm: T(-20 * MIN), gesendetAm: T(-1000) }, EIN);
    expect(plausibilitaetFuerStempel({ eingang: EIN, ereignis: ev, rumpf: {} }).gruende).toEqual(["SPAET"]);
    expect(plausibilitaetFuerStempel({ eingang: EIN, ereignis: ev, rumpf: {}, offlineSofortAus: true }).gruende).toEqual([]);
  });
  it("REIHENFOLGE über vorherigerStempelAm", () => {
    const ev = stempelEreignis({}, EIN);
    expect(plausibilitaetFuerStempel({ eingang: EIN, ereignis: ev, rumpf: {}, vorherigerStempelAm: T(2 * MIN) })).toMatchObject({ gruende: ["REIHENFOLGE"], deltaMs: -2 * MIN });
    expect(plausibilitaetFuerStempel({ eingang: EIN, ereignis: ev, rumpf: {}, vorherigerStempelAm: T(MIN) }).gruende).toEqual([]);   // genau an der Toleranz
  });
});

describe("ZEIT-D: zeitmodellFelder trägt plaus nur bei Auffälligkeit", () => {
  const ON = { quelle: "eingang", info: null };
  const f = (plaus) => zeitmodellFelder({ m: {}, alt: {}, art: "start", schalter: true, jetzt: EIN, eingang: EIN, ereignis: ON, plaus });
  it("ohne plaus, unauffällig oder null: Felder wie bisher (bitgleich)", () => {
    const basis = f(undefined).felder;
    expect(basis.zeitStart).toEqual({ quelle: "eingang", eingegangenAm: EIN.toISOString() });
    expect(f(null).felder).toEqual(basis);
    expect(f({ stufe: "unauffaellig", gruende: [], deltaMs: null }).felder).toEqual(basis);
  });
  it("auffällig: nur Gründe und Abweichung, sonst nichts", () => {
    const z = f({ stufe: "pruefen", gruende: ["VOR_KONTAKT"], deltaMs: -300000, extra: "x" }).felder.zeitStart;
    expect(z.plaus).toEqual({ gruende: ["VOR_KONTAKT"], deltaMs: -300000 });
    expect(Object.keys(z).sort()).toEqual(["eingegangenAm", "plaus", "quelle"]);
  });
  it("Gerätezeit eines Stempels mit Netz nur, wenn übergeben; die maßgebliche Zeit bleibt die des Servers", () => {
    const basis = f(undefined).felder.zeitStart;
    const z = zeitmodellFelder({ m: {}, alt: {}, art: "start", schalter: true, jetzt: EIN, eingang: EIN, ereignis: ON,
      geraet: { geraetAm: T(-10 * MIN), gesendetAm: T(-10 * MIN) } }).felder.zeitStart;
    expect(z).toEqual({ ...basis, geraetAm: T(-10 * MIN), gesendetAm: T(-10 * MIN) });
  });
  it("kein plaus ohne Zeitmodell 2 (Schalter AUS am Beginn)", () => {
    expect(zeitmodellFelder({ m: {}, alt: {}, art: "start", schalter: false, jetzt: EIN, eingang: EIN, ereignis: ON, plaus: { stufe: "pruefen", gruende: ["REIHENFOLGE"], deltaMs: 1 } }))
      .toEqual({ ok: true, felder: {} });
  });
});

/* ---- Handler ------------------------------------------------------------------------------------------------------- */
const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, sitzungAnlegen, B;
let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.8.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf, ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
};
const ROLLE = { l1: "leitung", b1: "betriebsrat" };
const person = (id) => ({ id, vorname: "V", nachname: id, rolle: ROLLE[id] || "mitarbeiter", bereich: "e1", personalnummer: `P-${id}`,
  eintritt: "2020-01-01", wochenstunden: 20, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
async function raumAnlegen(raum, ids, abweichungen = {}) {
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [{ id: "m1", name: "Haus", bundesland: "BY",
    einheiten: [{ id: "e1", name: "WB 1" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
    personen: [...ids, "l1", "b1"].map(person), abweichungen, abwesenheiten: [], erfassung: {}, einstempeln: {} }] }, { durch: "Pruefung" });
}
const sitzung = async (raum, id) => (await sitzungAnlegen({ bestand: raum, name: id, rolle: ROLLE[id] || "mitarbeiter",
  person: id, betrieb: 0, mandantId: "m1", einheit: null }, 24 * 60 * 60 * 1000)).token;
const zeitAuf = (iso) => vi.setSystemTime(new Date(iso));
const mandant = async (raum) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
const ID = (n) => `${String(n).padStart(8, "0")}-0000-4000-8000-${String(n).padStart(12, "0")}`;

/* Eine feste Folge: o1 offline mit Kontakt nach der Ereigniszeit (VOR_KONTAKT), o2 offline mit Uhrsprung, o3 unauffällig offline,
   o4 online; je Ende online. */
async function ablauf(raum, { zeitmodell, plausibilitaet }) {
  zurueck("CENTRIC_ZEITMODELL", zeitmodell); zurueck("CENTRIC_ZEIT_PLAUSIBILITAET", plausibilitaet);
  process.env.TZ = "Europe/Berlin";
  await raumAnlegen(raum, ["o1", "o2", "o3", "o4"], Object.fromEntries(["o1", "o2", "o3", "o4"].map((id) => [`${id}|2026-11-04`, "F"])));
  const a = async (wer, pfad, rumpf) => anfrage(pfad, { token: await sitzung(raum, wer), rumpf });
  const st = [];
  zeitAuf("2026-11-04T05:00:00Z");
  st.push(await a("o1", "/api/stempeln", { art: "start", offline: true, clientEventId: ID(1), erfasstAm: "2026-11-04T04:50:00.000Z", gesendetAm: "2026-11-04T04:59:59.000Z", letzterKontaktAm: "2026-11-04T04:55:00.000Z" }));
  st.push(await a("o2", "/api/stempeln", { art: "start", offline: true, clientEventId: ID(2), erfasstAm: "2026-11-04T04:50:00.000Z", gesendetAm: "2026-11-04T04:59:59.000Z", letzterKontaktAm: "2026-11-04T04:00:00.000Z", monotonMs: 60 * 60000 }));
  st.push(await a("o3", "/api/stempeln", { art: "start", offline: true, clientEventId: ID(3), erfasstAm: "2026-11-04T04:50:00.000Z", gesendetAm: "2026-11-04T04:59:59.000Z", letzterKontaktAm: "2026-11-04T04:40:00.000Z", monotonMs: 10 * 60000 }));
  st.push(await a("o4", "/api/stempeln", { art: "start", clientEventId: ID(4) }));
  zeitAuf("2026-11-04T13:00:00Z");
  for (const id of ["o1", "o2", "o3", "o4"]) st.push(await a(id, "/api/stempeln", { art: "ende", clientEventId: ID(10 + Number(id[1])), pause: 30 }));
  return { raum, status: st.map((r) => r.status), m: await mandant(raum) };
}
const PLAUS_FELDER = (e) => [e.zeitStart && e.zeitStart.plaus, e.zeitEnde && e.zeitEnde.plaus];
const ohnePlaus = (e) => {
  const c = JSON.parse(JSON.stringify(e));
  if (c.zeitStart) delete c.zeitStart.plaus;
  if (c.zeitEnde) delete c.zeitEnde.plaus;
  return c;
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-zeit-d-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  B = await import("../server/lib/bestand.mjs");
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) { await rm(wurzel, { recursive: true, force: true }); await rm(`${wurzel}-zustand`, { recursive: true, force: true }); }
});

describe("ZEIT-D: Handler", () => {
  it("Schalter AUS: Zeitmodell 2 allein schreibt weder plaus noch Marke (Standardverhalten unverändert)", async () => {
    const aus = await ablauf("zd-aus", { zeitmodell: "2", plausibilitaet: undefined });
    expect(aus.status.every((s) => s === 200)).toBe(true);
    for (const e of Object.values(aus.m.einstempeln)) {
      expect(PLAUS_FELDER(e)).toEqual([undefined, undefined]);
      expect(e.markierungen || []).not.toContain(PLAUS_MARKE);
    }
    expect(JSON.stringify(aus.m)).not.toMatch(/plaus/);
  });
  it("Schalter AN ohne Zeitmodell 2: bitgleich zu AUS (kein plaus, keine Marke, gleiche Ist-Zeiten)", async () => {
    const aus = await ablauf("zd-m1-aus", { zeitmodell: undefined, plausibilitaet: undefined });
    const an = await ablauf("zd-m1-an", { zeitmodell: undefined, plausibilitaet: "true" });
    expect(an.status).toEqual(aus.status);
    expect(an.m.einstempeln).toEqual(aus.m.einstempeln);
    expect(an.m.erfassung).toEqual(aus.m.erfassung);
    expect(JSON.stringify(an.m)).not.toMatch(/plaus|GERAETEZEIT_PRUEFEN/);
  });
  it("Schalter AN mit Zeitmodell 2: plaus nur bei Auffälligkeit, Marke nur bei neuen Gründen, nie eine Absage", async () => {
    const aus = await ablauf("zd-an-aus", { zeitmodell: "2", plausibilitaet: undefined });
    const an = await ablauf("zd-an-an", { zeitmodell: "2", plausibilitaet: "true" });
    expect(an.status).toEqual(aus.status);
    expect(an.status.every((s) => s === 200)).toBe(true);
    const e = (m, id) => m.einstempeln[`${id}|2026-11-04`];
    /* o1: Ereigniszeit 04:50 liegt 5 min vor dem letzten Kontakt 04:55 (Toleranz 2 min) → VOR_KONTAKT */
    expect(e(an.m, "o1").zeitStart.plaus).toEqual({ gruende: ["VOR_KONTAKT"], deltaMs: -300000 });
    expect(e(an.m, "o1").markierungen).toContain(PLAUS_MARKE);
    /* o2: Kontakt 04:00, Ereignis 04:50 (+50 min), Gerät maß 60 min → UHRSPRUNG, Uhr 10 min zurück */
    expect(e(an.m, "o2").zeitStart.plaus).toEqual({ gruende: ["UHRSPRUNG"], deltaMs: -600000 });
    expect(e(an.m, "o2").markierungen).toContain(PLAUS_MARKE);
    /* o3: passt (50 min Abstand, 10 min gemessen? 04:50−04:40 = 10 min) → unauffällig */
    expect(e(an.m, "o3").zeitStart.plaus).toBeUndefined();
    expect(e(an.m, "o3").markierungen || []).not.toContain(PLAUS_MARKE);
    expect(e(an.m, "o4").zeitStart.plaus).toBeUndefined();
    /* Ist-Zeiten: auffällige sind unbestätigt (OFFLINE_PRUEFEN), unauffällige wie bei AUS */
    for (const id of ["o1", "o2"]) {
      expect(an.m.erfassung[`${id}|2026-11-04`].bestaetigt, id).toBe(false);
      expect(an.m.erfassung[`${id}|2026-11-04`].grund).toMatch(/^OFFLINE_PRUEFEN/);
    }
    for (const id of ["o3", "o4"]) expect(an.m.erfassung[`${id}|2026-11-04`]).toEqual(aus.m.erfassung[`${id}|2026-11-04`]);
    /* sonst bitgleich zu AUS: ohne plaus und Marke sind die Stempel gleich */
    for (const [k, s] of Object.entries(an.m.einstempeln)) {
      const o = ohnePlaus(s);
      if (o.markierungen) o.markierungen = o.markierungen.filter((x) => x !== PLAUS_MARKE);
      if (o.markierungen && !o.markierungen.length) delete o.markierungen;
      expect(o, k).toEqual(aus.m.einstempeln[k]);
    }
  });
  it("E3: Stempel mit Netz tragen die Gerätezeit nur mit dem Schalter; die Zeit bleibt die des Servers", async () => {
    for (const [raum, plausibilitaet] of [["zd-e3-aus", undefined], ["zd-e3-an", "true"]]) {
      zurueck("CENTRIC_ZEITMODELL", "2"); zurueck("CENTRIC_ZEIT_PLAUSIBILITAET", plausibilitaet);
      await raumAnlegen(raum, ["o1"], { "o1|2026-11-04": "F" });
      zeitAuf("2026-11-04T05:00:00Z");
      const r = await anfrage("/api/stempeln", { token: await sitzung(raum, "o1"),
        rumpf: { art: "start", clientEventId: ID(21), erfasstAm: "2026-11-04T04:40:00.000Z", gesendetAm: "2026-11-04T04:40:00.000Z" } });
      expect(r.status).toBe(200);
      const e = (await mandant(raum)).einstempeln["o1|2026-11-04"];
      expect(e.startAm).toBe("2026-11-04T05:00:00.000Z");
      expect(e.markierungen || []).not.toContain(PLAUS_MARKE);
      expect(e.zeitStart, raum).toEqual({ quelle: "eingang", eingegangenAm: "2026-11-04T05:00:00.000Z",
        ...(plausibilitaet ? { geraetAm: "2026-11-04T04:40:00.000Z", gesendetAm: "2026-11-04T04:40:00.000Z",
          plaus: { gruende: ["VERSATZ"], deltaMs: 20 * MIN } } : {}) });
    }
  });
  it("T-PRIV-1: plaus ist Teil des Stempels — Betriebsrat und andere Beschäftigte sehen es nicht, die Person und die Leitung schon", async () => {
    const raum = "zd-an-an";
    const tok = async (wer) => (await anfrage("/api/bestand", { methode: "GET", token: await sitzung(raum, wer) }));
    expect(JSON.stringify((await tok("b1")).bestand)).not.toMatch(/plaus|GERAETEZEIT_PRUEFEN/);
    const fremd = JSON.stringify((await tok("o3")).bestand);
    expect(fremd).not.toMatch(/plaus|GERAETEZEIT_PRUEFEN/);
    expect(JSON.stringify((await tok("o1")).bestand)).toMatch(/VOR_KONTAKT/);
    expect(JSON.stringify((await tok("l1")).bestand)).toMatch(/UHRSPRUNG/);
  });
});

/* Geteilter Dienst: das zweite Stempelpaar (abschnitt2) wird wie das erste geprüft. */
describe("ZEIT-D: Handler, zweites Paar am geteilten Dienst", () => {
  const TAG = "2026-11-04";
  async function geteilt(raum, plaus) {
    zurueck("CENTRIC_ZEITMODELL", "2"); zurueck("CENTRIC_ZEIT_PLAUSIBILITAET", plaus);
    process.env.TZ = "Europe/Berlin";
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [{ id: "m1", name: "Klinik", bundesland: "BY", pakete: ["klinik"],
      einheiten: [{ id: "e1", name: "WB 1" }], einstellungen: { ruhezeit: 11, branchenmodule: { geteilterdienst: { an: true } } },
      dienstarten: [{ id: "G", name: "Geteilt", start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "15:00", ende: "19:00" } }],
      personen: ["g1", "g2", "l1"].map(person), abweichungen: { [`g1|${TAG}`]: "G", [`g2|${TAG}`]: "G" },
      abwesenheiten: [], erfassung: {}, einstempeln: {} }] }, { durch: "Pruefung" });
    const status = [];
    let n = 20;
    const a = async (wer, rumpf) => {
      n += 1;
      status.push((await anfrage("/api/stempeln", { token: await sitzung(raum, wer), rumpf: { clientEventId: ID(n), ...rumpf } })).status);
    };
    for (const [zeit, art] of [["05:00", "start"], ["09:00", "ende"]]) {
      zeitAuf(`${TAG}T${zeit}:00Z`);
      await a("g1", { art }); await a("g2", { art });
    }
    /* g1: zweiter Beginn offline mit Ereigniszeit 5 min vor dem letzten Kontakt; g2: unauffällig online. */
    zeitAuf(`${TAG}T14:00:00Z`);
    await a("g1", { art: "start", offline: true, erfasstAm: `${TAG}T13:50:00.000Z`, gesendetAm: `${TAG}T13:59:59.000Z`, letzterKontaktAm: `${TAG}T13:55:00.000Z` });
    await a("g2", { art: "start" });
    zeitAuf(`${TAG}T18:00:00Z`);
    await a("g1", { art: "ende" });
    /* g2: Ende mit Uhrsprung (Gerät maß 60 min, seit dem Kontakt liegen 30 min). */
    await a("g2", { art: "ende", letzterKontaktAm: `${TAG}T17:30:00.000Z`, monotonMs: 60 * MIN });
    return { status, m: await mandant(raum) };
  }

  it("AN: plaus und Marke am zweiten Paar, Ist-Zeit zur Prüfung; AUS: nichts davon, erstes Paar unverändert", async () => {
    const aus = await geteilt("zd-gd-aus", undefined);
    const an = await geteilt("zd-gd-an", "true");
    expect(aus.status.every((x) => x === 200)).toBe(true);
    expect(an.status).toEqual(aus.status);
    expect(JSON.stringify(aus.m)).not.toMatch(/plaus|GERAETEZEIT_PRUEFEN/);
    const a2 = (r, id) => r.m.einstempeln[`${id}|${TAG}`].abschnitt2;
    expect(a2(an, "g1").zeitStart).toEqual({ plaus: { gruende: ["VOR_KONTAKT"], deltaMs: -5 * MIN } });
    expect(a2(an, "g1").zeitEnde).toBeUndefined();
    expect(a2(an, "g1").markierungen).toContain(PLAUS_MARKE);
    expect(a2(an, "g2").zeitStart).toBeUndefined();
    expect(a2(an, "g2").zeitEnde).toEqual({ plaus: { gruende: ["UHRSPRUNG"], deltaMs: -30 * MIN } });
    expect(a2(an, "g2").markierungen).toContain(PLAUS_MARKE);
    for (const id of ["g1", "g2"]) {
      expect(aus.m.erfassung[`${id}|${TAG}`].bestaetigt, id).toBe(true);
      expect(an.m.erfassung[`${id}|${TAG}`].bestaetigt, id).toBe(false);
      expect(an.m.erfassung[`${id}|${TAG}`].grund).toMatch(/^GETEILT_PRUEFEN/);
      const ohne = ({ abschnitt2, ...rest }) => rest;
      expect(ohne(an.m.einstempeln[`${id}|${TAG}`])).toEqual(ohne(aus.m.einstempeln[`${id}|${TAG}`]));
    }
  });
});
