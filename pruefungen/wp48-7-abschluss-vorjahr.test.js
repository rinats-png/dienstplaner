/* ==========================================================================
   WP-48.7 Nachpflege (Delta-Review Dezember 2026, Auflage 3): Vorjahresdaten im segmentweisen Abschluss.

   Der segmentweise Weg liest nur Januar bis zum Monat desselben Jahres (abschluss-segmentweise.mjs). Ab 2027
   (ERSTES_UEBERTRAG_JAHR) beginnt das Konto mit dem Endsaldo des Vorjahres (isteinfrieren.mjs, endsaldoSchritte),
   der den Dezember des Vorjahres braucht — eingefroren oder aus den Tagesdaten. Diese Prüfung stellt die beiden Wege
   für den ersten Abschluss eines Jahres nebeneinander (Vorjahresdezember abgeschlossen bzw. offen).
   Synthetische Daten, nur Date gefälscht (05.04.2027).
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/* Kennungen der Abschlussereignisse (randomBytes(6) → ma-…) gehen über die Kennung abgeschlossener Vormonate
   ("vs") in den Freeze und damit in die Prüfsumme. Damit beide Räume dieselben Bytes schreiben, liefert randomBytes(6)
   während eines Schritts eine feste Folge (globalThis.__wp487id); sonst und für alle anderen Längen der echte Zufall. */
vi.mock("node:crypto", async (original) => {
  const echt = await original();
  const randomBytes = (n, ...rest) => (n === 6 && globalThis.__wp487id !== undefined
    ? Buffer.from(String(globalThis.__wp487id++).padStart(12, "0").slice(-12), "hex") : echt.randomBytes(n, ...rest));
  return { ...echt, randomBytes, default: { ...(echt.default || echt), randomBytes } };
});
/* Rückfallpfad (Review PR #322, Auflage 1): abschlussTeile liefert auf Wunsch null — wie bei einer Änderung außerhalb
   des Monats. Gezählt wird, wie oft der Endpunkt abschlussTeile aufruft. */
vi.mock("../server/lib/abschluss-segmentweise.mjs", async (original) => {
  const echt = await original();
  return { ...echt, abschlussTeile: (...a) => {
    globalThis.__wp487teile = (globalThis.__wp487teile || 0) + 1;
    return globalThis.__wp487nichtTeile ? null : echt.abschlussTeile(...a);
  } };
});

const WIRT = "127.0.0.1:3000";
const SCHALTER = "CENTRIC_ABSCHLUSS_SEGMENTWEISE";
let wurzel, laden, daten, B, S, MA, RS, sitzungAnlegen, dateiname;

let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.48.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};

const JETZT = "2027-04-05T09:00:00Z";
const ID = (n) => `${String(n).padStart(8, "0")}-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ROLLEN = { l1: "leitung", a1: "mitarbeiter", a2: "mitarbeiter" };
const person = (id, pnr, extra = {}) => ({ id, vorname: "V", nachname: id.toUpperCase(), rolle: ROLLEN[id] || "mitarbeiter", bereich: "e1",
  status: "aktiv", geburtstag: "1985-01-01", wochenstunden: 39, eintritt: "2024-01-01", personalnummer: pnr,
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const stempel = (tag, start, ende, extra = {}) => ({ start, startAm: `${tag}T05:00:00.000Z`, ortStart: "Ohne Standortfreigabe erfasst",
  innerhalbStart: null, geprueftStart: false, ...(ende ? { ende, endeAm: `${tag}T13:00:00.000Z`, ortEnde: "Ohne Standortfreigabe erfasst",
    innerhalbEnde: null, geprueftEnde: false } : {}), ...extra });
/* Daten in Dezember 2026 (Vorjahr), Januar bis März 2027. */
const MONATE = ["2026-11", "2026-12", "2027-01", "2027-02", "2027-03"];
function betrieb(id, pre) {
  const abweichungen = {}, einstempeln = {}, erfassung = {};
  const tag = (pid, t, s, e) => { abweichungen[`${pid}|${t}`] = "F"; einstempeln[`${pid}|${t}`] = stempel(t, s, e);
    erfassung[`${pid}|${t}`] = { start: s, ende: e, bestaetigt: true, grund: "" }; };
  for (const mon of MONATE) {
    tag(`${pre}a1`, `${mon}-10`, "06:00", "14:00");
    tag(`${pre}a2`, `${mon}-12`, "06:00", "14:30");
    erfassung[`${pre}a1|${mon}-11`] = { start: "06:00", ende: "15:00", bestaetigt: true, grund: "länger geblieben" };
    abweichungen[`${pre}a1|${mon}-11`] = "F";
  }
  return { id, name: `Haus ${id}`, einheiten: [{ id: "e1", name: "WB 1" }], einstellungen: { ruhezeit: 11 },
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
    personen: [person(`${pre}l1`, `${pre}9001`, { rolle: "leitung" }), person(`${pre}a1`, `${pre}1001`, { stundenuebertrag: 4 }), person(`${pre}a2`, `${pre}1002`)],
    abweichungen, abwesenheiten: [], erfassung, einstempeln, anfragen: [], nachrichten: [], monatsabschluss: {} };
}
const raumAnlegen = async (raum, m2extra = {}, weitere = []) =>
  B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [betrieb("m1", ""), betrieb("m2", "b", m2extra), ...weitere] }, { durch: "Pruefung" });
const token = async (raum, person = "l1", rolle = "leitung", betrieb = 0, mandantId = "m1") =>
  (await sitzungAnlegen({ bestand: raum, name: `V ${person}`, rolle, person, betrieb, mandantId, einheit: null }, 24 * 3600 * 1000)).token;
const mandant = async (raum, i = 0) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[i];
const datei = (schluessel) => path.join(wurzel, "centric", dateiname(schluessel));
const schalter = (wert) => { if (wert === undefined) delete process.env[SCHALTER]; else process.env[SCHALTER] = wert; };

/** Zufällige Kennungen (ma-…) gleichsetzen; sonst nichts. */
const norm = (x) => JSON.stringify(x).replace(/ma-[0-9a-f]{12}/g, "ma-X");

/** Alles, was auf der Platte zum Raum liegt: Kern und Scherben (ohne Raumnamen im Schlüssel). */
async function platte(raum) {
  const store = laden();
  const kern = await store.get(S.kernSchluessel(raum), { type: "json" });
  const { blobs } = await store.list({ prefix: `scherbe:${raum}:` });
  const scherben = {};
  for (const b of blobs.map((x) => x.key).sort()) scherben[b.slice(`scherbe:${raum}:`.length)] = await store.get(b, { type: "json" });
  return { kern: norm(kern), scherben: norm(scherben) };
}

/** Der Vermerk des aktuellen Stands passt zur Platte: je Scherbe derselbe Abdruck, keine fehlt, keine zu viel. */
async function vermerkPasst(raum) {
  const store = laden();
  const zeiger = await store.get(`stand:${raum}:aktuell`, { type: "json" });
  const kernMeta = await store.getWithMetadata(S.kernSchluessel(raum), { type: "json" });
  expect(Number(kernMeta.metadata.stand)).toBe(zeiger.nr);
  expect(kernMeta.metadata.epoche).toBe(zeiger.epoche);
  const v = await store.get(`stand:${raum}:${zeiger.nr}`, { type: "json" });
  expect(v.abdruecke.kern).toBe(S.kernAbdruck(kernMeta.data));
  const { blobs } = await store.list({ prefix: `scherbe:${raum}:` });
  const ids = [];
  for (const b of blobs) {
    const s = await store.get(b.key, { type: "json" });
    const id = `${s.mandantId}::${s.monat}`;
    ids.push(id);
    expect(v.abdruecke[id], id).toBe(S.abdruck(s));
  }
  expect(Object.keys(v.abdruecke).filter((x) => x !== "kern").sort()).toEqual(ids.sort());
}

/** Rumpf für den Lohnexport aus dem gespeicherten Abschluss (wie die Oberfläche: Datei erzeugen, dann bestätigen). */
async function exportRumpf(raum, monat, extra = {}) {
  const m = await mandant(raum);
  const e = m.monatsabschluss[monat] || {};
  return { aktion: "lohnexport", monat, abdruck: e.abdruck, stand: e.stand, revision: e.revision ?? 1,
    zeilen: MA.datevZeilenAbdruck(MA.exportZeilenFuer(m, monat).zeilen), ...extra };
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-wp487vj-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  ({ dateiname } = await import("../server/lib/ablage.mjs"));
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  S = await import("../server/lib/scherben.mjs");
  MA = await import("../server/lib/monatsabschluss.mjs");
  RS = await import("../server/lib/raumsperre.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
}, 60000);
afterEach(() => schalter(undefined));
afterAll(async () => {
  schalter(undefined);
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

const raumVj = async (raum) => B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [betrieb("m1", "")] }, { durch: "Pruefung" });
/** Gleiche Vorbereitung im vollen Weg (Schalter aus) für beide Räume, dann derselbe letzte Schritt je Weg. */
async function vergleich(vorher, letzter, verfahren = "voll") {
  const voll = `vj-voll-${nr}-${vorher.length}`, teil = `vj-teil-${nr}-${vorher.length}`;
  await raumVj(voll); await raumVj(teil);
  const tv = await token(voll), tt = await token(teil);
  let i = 0;
  /* Anwärmen (Absage 422), damit beide Räume dieselbe Folge an Kennungen ziehen. */
  for (const tk of [tv, tt]) await anfrage("monatsabschluss", { token: tk, rumpf: { aktion: "abschliessen", monat: "2026-13" } });
  for (const r of vorher) {
    schalter(undefined);
    i += 1;
    for (const tk of [tv, tt]) {
      globalThis.__wp487id = 100 * i;
      const a = await anfrage("monatsabschluss", { token: tk, rumpf: r });
      expect(a.status, `Vorbereitung ${JSON.stringify(r)}: ${a.roh}`).toBe(200);
      delete globalThis.__wp487id;
    }
  }
  schalter(undefined);
  globalThis.__wp487id = 9000;
  const av = await anfrage("monatsabschluss", { token: tv, rumpf: letzter });
  schalter("true");
  globalThis.__wp487id = 9000;
  const at = await anfrage("monatsabschluss", { token: tt, rumpf: letzter });
  delete globalThis.__wp487id;
  schalter(undefined);
  return { voll, teil, av, at };
}

describe("Vorjahresdaten: erster Abschluss eines Jahres ab 2027 (Endsaldo des Vorjahres), voller Weg gegen segmentweise", { timeout: 240000 }, () => {
  const PRUEF = { trotzPrueffaellen: true };
  const gleich = async ({ voll, teil, av, at }) => {
    expect(av.status, av.roh).toBe(200);
    expect(at.status, at.roh).toBe(av.status);
    expect(norm(at)).toBe(norm(av));
    const [pv, pt] = [await platte(voll), await platte(teil)];
    expect(pt.kern).toBe(pv.kern);
    expect(pt.scherben).toBe(pv.scherben);
  };

  it("Vorjahresdezember abgeschlossen: Januar 2027 und Februar 2027 ergeben dieselbe Platte", async () => {
    const e = await vergleich([{ aktion: "abschliessen", monat: "2026-12", ...PRUEF }], { aktion: "abschliessen", monat: "2027-01", ...PRUEF });
    await gleich(e);
    const m = await mandant(e.teil);
    /* Das Konto ist gerechnet (nicht „nicht rechenbar“) und trägt den Jahresbezug. */
    expect(m.istEingefroren["a1|2027-01"].k).not.toBeNull();
    expect(m.istEingefroren["a1|2027-01"].uj).toBeTruthy();
    const f = await vergleich([{ aktion: "abschliessen", monat: "2026-12", ...PRUEF }, { aktion: "abschliessen", monat: "2027-01", ...PRUEF }],
      { aktion: "abschliessen", monat: "2027-02", ...PRUEF });
    await gleich(f);
  });

  it("Vorjahresdezember offen (nur Tagesdaten): dieselbe Platte, Konto gerechnet", async () => {
    const e = await vergleich([], { aktion: "abschliessen", monat: "2027-01", ...PRUEF });
    await gleich(e);
    const m = await mandant(e.teil);
    expect(m.istEingefroren["a1|2027-01"].k).not.toBeNull();
  });

  it("Auswahl: ab 2027 keine Teilauswahl (voller Weg), davor wie bisher", async () => {
    const SW = await import("../server/lib/abschluss-segmentweise.mjs");
    const kern = { mandanten: [{ id: "m1" }] };
    expect(SW.abschlussAuswahl({ betrieb: 0, mandantId: "m1" }, "2027-01")(kern)).toBeNull();
    expect(SW.abschlussAuswahl({ betrieb: 0, mandantId: "m1" }, "2028-12")(kern)).toBeNull();
    expect(SW.abschlussAuswahl({ betrieb: 0, mandantId: "m1" }, "2026-12")(kern)).toHaveLength(12);
  });
});
