// Mitwirkende einer Korrekturrevision (bestand.mjs): Der gespeicherte Stand wird dafür nicht ein zweites Mal ganz gelesen —
// unveränderte Monate kommen aus dem neuen Stand, gelesen werden nur die geänderten Scherben. Wer eingetragen wird, ist
// dasselbe wie bei der Rechnung auf dem vollständigen alten Stand (korrekturAutorVermerken).
// Feste Uhr (nur Date), synthetische Daten, eigene temporäre Ablage.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { VERSION } from "../src/migration.js";
import { abschliessen, lohnexportBestaetigen, korrekturBeginnen, korrekturAutorVermerken } from "../server/lib/monatsabschluss.mjs";

const JETZT = "2027-02-05T09:00:00Z";
const JAN = "2027-01";
const TROTZ = { trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate ohne Zeitdaten vor dem Start" };
const WER_L1 = { personId: "l1", name: "L1", rolle: "leitung" };
/* Monate mit Einträgen außer dem Korrekturmonat: so viele Scherben darf das Schreiben nicht anfassen. */
const VORMONATE = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
let wurzel, laden, B, A, FL, schreibKontext;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-oz-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  ({ schreibKontext } = await import("../server/lib/schreibkontext.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  A = await import("../src/App.jsx");
  FL = await import("../src/lib/fachlogik.js");
}, 120000);
afterAll(async () => { vi.useRealTimers(); if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

const ROLLEN = { l1: "leitung", l2: "leitung", a1: "mitarbeiter" };
const EINTRAG = { start: null, ende: null, bestaetigt: true, grund: "" };
function mitLaufenderKorrektur() {
  let m = A.leererMandant("Zweitlesen", "pflege");
  const e1 = m.einheiten[0].id;
  const F = { ...m.dienstarten[0], mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {}, id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel" };
  m.id = "m1"; m.bundesland = "BY"; m.dienstarten = [F];
  m.personen = Object.keys(ROLLEN).map((id, i) => ({ ...A.zugangsPerson(ROLLEN[id], e1, i + 1), id, vorname: "V", nachname: id.toUpperCase(),
    personalnummer: `P${i + 1}`, rolle: ROLLEN[id], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e1 }],
    imSchichtdienst: false, wochenstunden: 1, geburtstag: "1985-01-01", stundenuebertrag: id === "a1" ? 500 : 0 }));
  m.abweichungen = {}; m.erfassung = {};
  for (const t of [...VORMONATE.map((v) => `${v}-07`), "2027-01-05", "2027-01-06"]) {
    m.abweichungen[`a1|${t}`] = "F";
    m.erfassung[`a1|${t}`] = { ...EINTRAG };
  }
  m.einstempeln = {}; m.abwesenheiten = []; m.anfragen = []; m.nachrichten = []; m.monatsabschluss = {};
  m.lohnarten = undefined;
  const z = abschliessen(m, { monat: JAN, trotzPrueffaellen: true }, WER_L1, new Date(JETZT), "ma-jan", "2027-02-05");
  expect("status" in z, z.grund).toBe(false);
  const ex = lohnexportBestaetigen(z.mandant, { monat: JAN, ...FL.lohnexportStand(z.mandant, JAN), ...TROTZ }, WER_L1, new Date(JETZT), "le-1");
  expect("status" in ex, `${ex.code} ${ex.grund}`).toBe(false);
  const kb = korrekturBeginnen(ex.mandant, { monat: JAN, anlass: "fehler", grund: "Prüfung ohne zweites Lesen" }, WER_L1, new Date(JETZT), "kb-1");
  expect("status" in kb, kb.grund).toBe(false);
  return kb.mandant;
}

/** Ablage, die mitschreibt, welche Scherben gelesen werden. */
function zaehlend(store) {
  const gelesen = [];
  const huelle = new Proxy(store, { get(ziel, name) {
    const w = ziel[name];
    if (typeof w !== "function") return w;
    return (...a) => {
      if ((name === "get" || name === "getWithMetadata") && String(a[0]).startsWith("scherbe:")) gelesen.push(String(a[0]));
      return w.apply(ziel, a);
    };
  } });
  return { huelle, gelesen };
}

async function schreibeAls(raum, m, neuM, person) {
  await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
  const z = zaehlend(laden());
  const erg = await schreibKontext.run({ person }, () => B.bestandSchreiben(z.huelle, raum, { version: VERSION, mandanten: [neuM] }, { durch: "Pruefung" }));
  expect(erg.ok, JSON.stringify(erg).slice(0, 300)).toBe(true);
  return { mandant: (await B.bestandLesen(laden(), raum)).bestand.mandanten[0], gelesen: z.gelesen, huelle: z };
}
const autoren = (m) => m.monatsabschluss[JAN].korrektur.autoren || [];
const setze = (m, tag, ende) => ({ ...m, abweichungen: { ...m.abweichungen, [`a1|${tag}`]: "F" },
  erfassung: { ...m.erfassung, [`a1|${tag}`]: ende ? { ...EINTRAG, start: "06:00", ende } : { ...EINTRAG } } });
const ohne = (m, tag) => {
  const ab = { ...m.abweichungen }, er = { ...m.erfassung };
  delete ab[`a1|${tag}`]; delete er[`a1|${tag}`];
  return { ...m, abweichungen: ab, erfassung: er };
};

describe("Mitwirkende ohne zweites Lesen des Bestands", { timeout: 240000 }, () => {
  const FAELLE = [
    ["wirksame Änderung im Monat davor", (m) => setze(m, "2026-12-08"), true, ["2026-12"]],
    ["neuer Monat ohne bisherige Scherbe", (m) => setze(m, "2026-06-09"), null, ["2026-06"]],
    ["ganzer Vormonat entfällt", (m) => ohne(m, "2026-12-07"), true, ["2026-12"]],
    ["Änderung im Korrekturmonat", (m) => setze(m, "2027-01-07"), true, ["2027-01"]],
    ["nur der Kern, ohne Wirkung", (m) => ({ ...m, nachrichten: [{ id: "n1", text: "ohne Wirkung" }] }), false, []],
    /* Ohne Wirkung trotz geänderter Scherbe: Fiele beim Zusammensetzen des alten Stands etwas, stünde hier ein Eintrag. */
    ["Vermerktext im Monat davor, ohne Wirkung", (m) => ({ ...m, erfassung: { ...m.erfassung, "a1|2026-12-07": { ...EINTRAG, grund: "nur Text" } } }), false, ["2026-12"]],
  ];
  it("Eintrag ohne Datum im Kern: alter Stand wie gelesen", async () => {
    const basis = mitLaufenderKorrektur();
    const m = { ...basis, erfassung: { ...basis.erfassung, altform: { grund: "ohne Datum" } } };
    const r = await schreibeAls("oz-ohne-datum", m, { ...m, nachrichten: [{ id: "n1", text: "ohne Wirkung" }] }, "l2");
    expect(autoren(r.mandant)).not.toContain("l2"); // kollision-ok: feste Testkennung "l2", keine Zufalls-ID
    const s = await schreibeAls("oz-ohne-datum-wirksam", m, setze(m, "2026-12-08"), "l2");
    expect(autoren(s.mandant)).toContain("l2");
  });
  it("Reicht der Speicher für die Rechnung nicht, wird abgesagt und nichts geschrieben; mit Platz geht es durch", async () => {
    const { LESEGRENZE } = await import("../server/lib/lesegrenze.mjs");
    const m = mitLaufenderKorrektur();
    const raum = "oz-voll";
    await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
    const stand = async () => (await B.bestandLesenStreng(laden(), raum));
    const vorher = await stand();
    const schreiben = () => schreibKontext.run({ person: "l2" }, () => B.bestandSchreiben(laden(), raum,
      { version: VERSION, mandanten: [setze(m, "2026-12-08")] }, { durch: "Pruefung" }));
    LESEGRENZE.heap = () => ({ heap_size_limit: 1000, used_heap_size: 999 });
    try {
      await expect(schreiben()).rejects.toMatchObject({ code: B.KORREKTUR_SPEICHER });
      const nachher = await stand();
      expect(nachher.stand).toBe(vorher.stand);
      expect(nachher.bestand).toEqual(vorher.bestand);
      /* Ohne Rechnung (Monat nach der Korrektur) ist kein Platz dafür nötig. */
      const spaeter = await schreibKontext.run({ person: "l2" }, () => B.bestandSchreiben(laden(), raum,
        { version: VERSION, mandanten: [setze(m, "2027-03-02")] }, { durch: "Pruefung" }));
      expect(spaeter.ok).toBe(true);
    } finally { LESEGRENZE.heap = null; }
    const erg = await schreiben();
    expect(erg.ok).toBe(true);
    expect(autoren((await stand()).bestand.mandanten[0])).toContain("l2");
  });
  it.each(FAELLE)("%s: gleiche Mitwirkende, gelesen nur die geänderten Scherben", async (name, aendern, erwartet, geaendert) => {
    const m = mitLaufenderKorrektur();
    const neuM = aendern(m);
    const voll = autoren(korrekturAutorVermerken(m, neuM, "l2")).includes("l2");
    if (erwartet !== null) expect(voll).toBe(erwartet);
    const r = await schreibeAls(`oz-${FAELLE.findIndex((f) => f[0] === name)}`, m, neuM, "l2");
    expect(autoren(r.mandant).includes("l2")).toBe(voll);
    const monate = [...new Set(r.gelesen.map((k) => k.slice(-7)))].sort();
    expect(monate.filter((x) => !geaendert.includes(x))).toEqual([]);
  });
});
