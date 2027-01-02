/* ==========================================================================
   N08C — die Nachweise verlängerter Einsätze liegen neben dem Bestand und gehen trotzdem jeden bestehenden Weg mit:
   Aufbewahrung/Löschlauf, Anonymisierung, Löschbuch, Auskunft, Vollausgabe, Betriebssicherung und Wiederherstellung.
   Allgemeines Speichern ändert sie nicht. Echte Handler, feste Uhr, synthetische Daten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, cp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { nachweisSchluessel, nachweiseRaeumen } from "../server/lib/einsatz-nachweis.mjs";
import { einsatzOptInEinstellungen } from "./hilfen/einsatzauswertung-optin.mjs";
import { vollausgabeFreigabeEinrichten } from "./hilfen/vollausgabe-freigabe.mjs";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-12-10T09:00:00Z";
const ENV = ["CENTRIC_EINSATZ_AUSWERTUNG", "CENTRIC_LOESCHBUCH", "CENTRIC_ZUSTAND"];
let wurzel, zustand, laden, daten, auswertung, B, G, LB, AUF, DL, sitzungAnlegen;

const person = (id, rolle, extra = {}) => ({ id, rolle, vorname: `V${id}`, nachname: `N${id}`, status: "aktiv", eintritt: "2020-01-01",
  austritt: null, personalnummer: `PN-${id}`, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [], ...extra });
const mandant = (id = "m1") => ({ id, name: `Haus ${id}`, branche: "pflege", bundesland: "BE", status: "aktiv",
  einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
  zyklus: ["F", "-"], anker: "2026-01-05", einstellungen: { ruhezeit: 11, maxFolge: 6, ...einsatzOptInEinstellungen() }, qualifikationen: [],
  personen: [person("l1", "leitung"), person("l2", "leitung"), person("a1", "mitarbeiter"), person("a2", "mitarbeiter")],
  abweichungen: {}, abwesenheiten: [], anfragen: [], erfassung: {}, einstempeln: {}, protokoll: [] });

let nr = 0;
async function anfrage(handler, pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.91.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const roh = await a.text();
  let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
  return { ...d, status: a.status, roh };
}
const api = (pfad, o) => anfrage(daten, pfad, o);

let raumNr = 0;
/** `abweichungen`: Einteilungen schon im ersten gespeicherten Stand — später nimmt bestandSchreiben Plandaten jenseits der
    Frist nicht mehr an (F36, plandaten-frist.mjs). */
async function neuerRaum(abweichungen = {}) {
  const raum = `nwege-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen({ version: 9, mandanten: [{ ...mandant(), abweichungen }] })), { durch: "Pruefung" });
  const sitzung = async (id, rolle) => (await sitzungAnlegen({ bestand: raum, name: `V N${id}`, rolle, person: id, betrieb: 0,
    mandantId: "m1", einheit: null }, 3600 * 1000)).token;
  return { raum, token: { l1: await sitzung("l1", "leitung"), l2: await sitzung("l2", "leitung"), a1: await sitzung("a1", "mitarbeiter") },
    betreiber: async () => (await sitzungAnlegen({ bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0,
      mandantId: "m1", einheit: null }, 3600 * 1000)).token };
}

const schluessel = (raum) => nachweisSchluessel(raum, "m1");
const liste = async (raum) => (await laden().get(schluessel(raum), { type: "json" }))?.eintraege ?? [];
const sicherungen = async (raum) => Promise.all((await laden().list({ prefix: `sicherung:${raum}:` })).blobs
  .map((b) => laden().get(b.key, { type: "json" })));
const GRUND = "Ablösung fiel aus, Dienst verlängert";
async function erfassen(x, wer, personId, tag = "2026-12-05", begruendung = GRUND) {
  const r = await anfrage(auswertung, "/api/einsatzauswertung", { methode: "POST", token: x.token[wer],
    rumpf: { aktion: "erfassen", person: personId, beginn: `${tag}T06:00`, ende: `${tag}T20:00`, pauseMin: 60, anlass: "sonstiges", begruendung } });
  expect(r.status, r.roh).toBe(200);
  return r.nachweis.id;
}
const bestand = async (raum) => (await B.bestandLesenStreng(laden(), raum)).bestand;
/** Speichern wie die Oberfläche: GET, ändern, PUT. */
async function speichern(token, aendern) {
  const g = await api("/api/bestand", { token });
  expect(g.status, g.roh.slice(0, 200)).toBe(200);
  const b = structuredClone(g.bestand);
  aendern(b);
  const w = await api("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
  expect(w.status, w.roh.slice(0, 300)).toBe(200);
}
const anonymisieren = (token, id) => speichern(token, (b) => {
  const m = b.mandanten.find((y) => y.id === "m1");
  m.personen = m.personen.map((y) => (y.id === id ? { ...AUF.anonymisiere(y), anonymSeit: "2026-12-10" } : y));
});

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-nwege-"));
  zustand = `${wurzel}-zustand`;
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_EINSATZ_AUSWERTUNG = "true";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  auswertung = (await import("../server/funktionen/einsatzauswertung.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  LB = await import("../server/lib/loeschbuch.mjs");
  AUF = await import("../server/lib/aufbewahrung.mjs");
  DL = await import("../server/lib/datenschutzlauf.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  LB.loeschbuchErfassungSetzen(undefined);
  LB.loeschbuchVergessen();
  for (const k of ENV) delete process.env[k];
  for (const d of [wurzel, zustand, `${wurzel}-alt`]) if (d) await rm(d, { recursive: true, force: true });
});

describe("Aufbewahrung, Löschlauf, Anonymisierung", { timeout: 120000 }, () => {
  it("Regel: Frist der Plandaten; bei Anonymisierten gehen nur die Freitexte", () => {
    const e = (id, personId, endeAm) => ({ id, personId, endeAm, begruendung: "x", entscheidungsgrund: "y" });
    const r = nachweiseRaeumen([e("1", "a1", "2023-01-02T10:00:00.000Z"), e("2", "a1", "2026-12-05T10:00:00.000Z"), e("3", "a2", "2026-12-05T10:00:00.000Z")],
      { stichtag: "2024-12-10", anonym: new Set(["a1"]) });
    expect([r.entfernt, r.geleert]).toEqual([1, 1]);
    expect(r.liste[0]).toEqual({ id: "2", personId: "a1", endeAm: "2026-12-05T10:00:00.000Z", begruendung: "", grundGeloescht: true });
    expect(r.liste[1].begruendung).toBe("x");
  });

  it("Anonymisieren über das Speichern: Freitexte dieser Person gehen, alles andere bleibt", async () => {
    const x = await neuerRaum();
    await erfassen(x, "a1", "a1");
    await erfassen(x, "l1", "a2");
    await anonymisieren(x.token.l1, "a1");
    const l = await liste(x.raum);
    expect(l.find((e) => e.personId === "a1")).toMatchObject({ begruendung: "", grundGeloescht: true, startAm: "2026-12-05T05:00:00.000Z" });
    expect(l.find((e) => e.personId === "a2").begruendung).toBe(GRUND);
  });

  it("Datenschutzlauf: Vorschau zählt nur, „an“ entfernt jenseits der Plandatenfrist — auch ohne sonst Fälliges", async () => {
    const x = await neuerRaum();
    await erfassen(x, "a1", "a1", "2023-03-01");
    await erfassen(x, "a1", "a1");
    const v = await DL.datenschutzLauf(laden(), { jetzt: new Date(JETZT), modus: "vorschau", spur: false });
    expect(v.nachweiseFaellig).toBeGreaterThanOrEqual(1);
    expect(await liste(x.raum)).toHaveLength(2);
    expect(await sicherungen(x.raum)).toEqual([]);
    const a = await DL.datenschutzLauf(laden(), { jetzt: new Date(JETZT), modus: "an", spur: false });
    expect(a.fehler).toEqual([]);
    /* Nur die Nachweise waren fällig — trotzdem gibt es vorher eine Sicherung mit ihnen. */
    expect((await sicherungen(x.raum)).map((s) => s.einsatzNachweise.length)).toEqual([2]);
    expect((await liste(x.raum)).map((e) => e.startAm)).toEqual(["2026-12-05T05:00:00.000Z"]);
  });

  it("Löschlauf der Leitung (Speichern): abgelaufene Nachweise gehen mit", async () => {
    /* Ein fälliger Dienst, damit der Lauf auch im Bestand etwas zu räumen hat. */
    const x = await neuerRaum({ "a2|2023-03-01": "F" });
    await erfassen(x, "a1", "a1", "2023-03-01");
    await erfassen(x, "a1", "a1");
    expect((await bestand(x.raum)).mandanten[0].abweichungen).toEqual({ "a2|2023-03-01": "F" });
    await speichern(x.token.l1, (s) => { s.mandanten[0] = AUF.raeumen(s.mandanten[0], "2026-12-10").mandant; });
    expect((await sicherungen(x.raum)).some((s) => s.einsatzNachweise?.length === 2)).toBe(true);
    expect((await liste(x.raum)).map((e) => e.startAm)).toEqual(["2026-12-05T05:00:00.000Z"]);
    expect((await bestand(x.raum)).mandanten[0].abweichungen).toEqual({});
  });
});

describe("Löschlauf-Vorschau der Leitung", { timeout: 120000 }, () => {
  const vorschauLauf = (token) => api("/api/loeschlauf", { methode: "POST", token, rumpf: { vorschau: true } });
  beforeAll(() => { process.env.CENTRIC_TEILSPEICHERUNG = "true"; });
  afterAll(() => { delete process.env.CENTRIC_TEILSPEICHERUNG; });

  it("zählt die fälligen Nachweise mit, auch wenn im Bestand nichts fällig ist — und ändert nichts", async () => {
    const x = await neuerRaum();
    await erfassen(x, "a1", "a1", "2023-03-01");
    await erfassen(x, "a1", "a1");
    const v = await vorschauLauf(x.token.l1);
    expect(v.status, v.roh).toBe(200);
    expect(v).toMatchObject({ faellig: false, zahlen: { nachweiseEntfernt: 1, nachweiseGeleert: 0 } });
    expect(v.bericht).toContain("1 zu entfernen");
    const l = await anfrage(auswertung, "/api/einsatzauswertung?nachweise=1", { token: x.token.l1 });
    expect(l.faellig).toEqual({ entfernt: 1, geleert: 0 });
    const e = await anfrage(auswertung, "/api/einsatzauswertung?nachweise=1", { token: x.token.a1 });
    expect(e.status).toBe(200);
    expect(e).not.toHaveProperty("faellig");
    expect(await liste(x.raum)).toHaveLength(2);
  });

  it("nennt sie zusätzlich zum Fälligen des Bestands; ohne fällige Nachweise bleibt der Bericht wie bisher", async () => {
    const x = await neuerRaum();
    const g = await B.bestandLesenStreng(laden(), x.raum);
    const b = structuredClone(g.bestand);
    b.mandanten[0].personen.push(person("alt", "mitarbeiter", { austritt: "2021-01-31" }));
    expect((await B.bestandSchreiben(laden(), x.raum, b, { erwarteterStand: g.stand, durch: "Pruefung" })).ok).toBe(true);
    const ohne = await vorschauLauf(x.token.l1);
    expect(ohne.faellig).toBe(true);
    expect(ohne.bericht).not.toContain("Einsatznachweise");
    expect(ohne.zahlen).not.toHaveProperty("nachweiseEntfernt");
    await erfassen(x, "a1", "a1", "2023-03-01");
    const mit = await vorschauLauf(x.token.l1);
    expect(mit.bericht).toBe(`${ohne.bericht} Einsatznachweise zusätzlich: 1 zu entfernen, 0 Begründungen zu löschen.`);
    expect(mit.kennung).toBe(ohne.kennung);
  });
});

describe("Allgemeines Speichern", { timeout: 120000 }, () => {
  it("ändert nichts — weder die Leitung mit untergeschobenen Feldern noch ein neuer Betrieb des Betreibers", async () => {
    const x = await neuerRaum();
    await erfassen(x, "a1", "a1", "2023-03-01");
    await erfassen(x, "a1", "a1");
    const vorher = JSON.stringify(await liste(x.raum));
    await speichern(x.token.l1, (b) => { b.einsatzNachweise = []; b.mandanten[0].einsatzNachweise = []; b.mandanten[0].name = "Neu"; });
    expect(JSON.stringify(await liste(x.raum))).toBe(vorher);
    const betreiber = await x.betreiber();
    await speichern(betreiber, (b) => {
      b.mandanten.push({ ...mandant("m9"), dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }], aufbewahrung: { zuletztGeraeumt: "2030-01-01" }, einsatzNachweise: [] });
    });
    expect((await bestand(x.raum)).mandanten.map((m) => m.id)).toContain("m9");
    expect(JSON.stringify(await liste(x.raum))).toBe(vorher);
    expect(await laden().get(nachweisSchluessel(x.raum, "m9"), { type: "json" })).toBeNull();
  });
});

describe("Auskunft und Datenexport", { timeout: 120000 }, () => {
  it("die eigene Person (auch über die Leitung) bekommt ihre Nachweise, keine fremden und keine fremden Kennungen", async () => {
    const x = await neuerRaum();
    const id = await erfassen(x, "a1", "a1");
    await erfassen(x, "l1", "a2", "2026-12-04", "Nur zur anderen Person");
    const e = await anfrage(auswertung, "/api/einsatzauswertung", { methode: "POST", token: x.token.l1,
      rumpf: { aktion: "entscheiden", id, entscheidung: "bestaetigen" } });
    expect(e.status, e.roh).toBe(200);
    for (const [token, q] of [[x.token.a1, ""], [x.token.l2, "?person=a1"]]) {
      const a = await api(`/api/auskunft${q}`, { token });
      expect(a.status, a.roh.slice(0, 300)).toBe(200);
      expect(a.einsatzNachweise).toHaveLength(1);
      expect(a.einsatzNachweise[0]).toMatchObject({ begruendung: GRUND, status: "bestaetigt", erfasstVon: "selbst", entschiedenVon: "leitung" });
      expect(a.roh).not.toContain("Nur zur anderen Person");
      expect(a.einsatzNachweiseHinweis).toContain("Art. 15 Abs. 4");
    }
  });

  it("Freitexte anderer (Begründung, Entscheidungsgrund) stehen nicht in der Auskunft", async () => {
    const x = await neuerRaum();
    const id = await erfassen(x, "l1", "a1", "2026-12-05", "Vermerk der Leitung zum Einsatz");
    const e = await anfrage(auswertung, "/api/einsatzauswertung", { methode: "POST", token: x.token.l2,
      rumpf: { aktion: "entscheiden", id, entscheidung: "ablehnen", begruendung: "Vermerk zur Ablehnung hier" } });
    expect(e.status, e.roh).toBe(200);
    const a = await api("/api/auskunft", { token: x.token.a1 });
    expect(a.einsatzNachweise).toHaveLength(1);
    expect(a.einsatzNachweise[0]).toMatchObject({ status: "abgelehnt", erfasstVon: "leitung" });
    expect(a.roh).not.toContain("Vermerk der Leitung");
    expect(a.roh).not.toContain("Vermerk zur Ablehnung");
  });

  it("Vollausgabe: die Nachweise des eigenen Betriebs sind dabei", async () => {
    const x = await neuerRaum();
    await erfassen(x, "a1", "a1");
    const va = await vollausgabeFreigabeEinrichten(laden(), { raum: x.raum, mandantId: "m1" });
    const v = await api(`/api/vollausgabe?${va.qs}`, { token: x.token.l1 });
    expect(v.status, v.roh.slice(0, 300)).toBe(200);
    expect(v.einsatzNachweise).toHaveLength(1);
  });
});

describe("Betriebssicherung, Wiederherstellung, Löschbuch", { timeout: 180000 }, () => {
  it("Wiederherstellen ergänzt Fehlendes, ersetzt nichts und bringt Anonymisiertes nicht zurück", async () => {
    const x = await neuerRaum();
    const id = await erfassen(x, "a1", "a1");
    await erfassen(x, "l1", "a2");
    const s = await api("/api/sicherung", { methode: "POST", token: x.token.l1 });
    expect(s.status, s.roh).toBe(200);
    expect((await laden().get(`sicherung:${x.raum}:${s.marke}`, { type: "json" })).einsatzNachweise).toHaveLength(2);
    /* Nach der Sicherung: entschieden, ein Eintrag verloren, a2 anonymisiert. */
    const e = await anfrage(auswertung, "/api/einsatzauswertung", { methode: "POST", token: x.token.l1,
      rumpf: { aktion: "entscheiden", id, entscheidung: "bestaetigen" } });
    expect(e.status, e.roh).toBe(200);
    await laden().setJSON(schluessel(x.raum), { v: 1, mandantId: "m1", eintraege: (await liste(x.raum)).filter((y) => y.personId === "a1") });
    await anonymisieren(x.token.l1, "a2");
    const g = await api("/api/bestand", { token: x.token.l1 });
    const w = await api("/api/wiederherstellen", { methode: "POST", token: x.token.l1, rumpf: { marke: s.marke, etag: g.etag } });
    expect(w.status, w.roh.slice(0, 300)).toBe(200);
    const l = await liste(x.raum);
    expect(l).toHaveLength(2);
    expect(l.find((y) => y.id === id).status).toBe("bestaetigt");
    expect(l.find((y) => y.personId === "a2")).toMatchObject({ begruendung: "", grundGeloescht: true });
  });

  it("Ablage aus älterem Stand zurückgespielt: das Löschbuch zieht die Nachweise mit nach", async () => {
    process.env.CENTRIC_LOESCHBUCH = "true";
    LB.loeschbuchErfassungSetzen(true);
    const x = await neuerRaum();
    await erfassen(x, "a1", "a1");
    await cp(wurzel, `${wurzel}-alt`, { recursive: true });
    await anonymisieren(x.token.l1, "a1");
    expect((await liste(x.raum))[0].begruendung).toBe("");
    await rm(wurzel, { recursive: true, force: true });
    await cp(`${wurzel}-alt`, wurzel, { recursive: true });
    expect((await liste(x.raum))[0].begruendung).toBe(GRUND);
    const r = await LB.raumFreigabe(laden(), x.raum);
    expect(r.frei, JSON.stringify(r)).toBe(true);
    expect((await liste(x.raum))[0]).toMatchObject({ begruendung: "", grundGeloescht: true });
  });

  it("Support-Sitzung (support: true) wird auf GET/POST /api/einsatzauswertung mit 403 abgewiesen", async () => {
    const x = await neuerRaum();
    const supTok = (await sitzungAnlegen({ bestand: x.raum, name: "Support", rolle: "leitung", person: "l1", betrieb: 0,
      mandantId: "m1", einheit: null, support: true }, 3600 * 1000)).token;
    expect((await anfrage(auswertung, "/api/einsatzauswertung?person=a1&monat=2026-12", { token: supTok })).status).toBe(403);
    expect((await anfrage(auswertung, "/api/einsatzauswertung?nachweise=1", { token: supTok })).status).toBe(403);
    expect((await anfrage(auswertung, "/api/einsatzauswertung", { methode: "POST", token: supTok,
      rumpf: { aktion: "erfassen", person: "a1", beginn: "2026-12-05T06:00", ende: "2026-12-05T20:00", pauseMin: 60, anlass: "sonstiges", begruendung: GRUND } })).status).toBe(403);
  });

  it("Defekte Monatsscherbe wird fail-closed (503) abgewiesen statt stillen Abschlussverlusts", async () => {
    const x = await neuerRaum({ "a1|2026-12-05": "F" });
    const { scherbenSchluessel } = await import("../server/lib/scherben.mjs");
    const st = laden();
    const key = scherbenSchluessel(x.raum, "m1", "2026-12");
    const backup = await st.get(key, { type: "text" });
    expect(backup).toBeTruthy();
    try {
      await st.set(key, "{kaputt");
      const r = await anfrage(auswertung, "/api/einsatzauswertung", { methode: "POST", token: x.token.l1,
        rumpf: { aktion: "erfassen", person: "a1", beginn: "2026-12-05T06:00", ende: "2026-12-05T20:00", pauseMin: 60, anlass: "sonstiges", begruendung: GRUND } });
      expect(r.status, r.roh).toBe(503);
    } finally {
      await st.set(key, backup);
    }
  });
});
