/* ==========================================================================
   SURGE-W01: 2027+ Jahreswechsel im segmentweisen Monatsabschluss (WP-48.7).

   Prüft `server/lib/abschluss-segmentweise.mjs` für den Jahreswechsel
   2026 → 2027 (und 2027 → 2028, Schaltjahr 2028-02):
   - Auswahl- & Grenzen-Unit-Tests (reproduzierbarer Vorjahresdezember,
     Kontobeginn ab 2027, Fail-Closed bei offenem/Schema-1/2-Vorjahr,
     Wiedereintritt/`fruehereKontoMonate`, ungültige Monate, `abschlussTeile`);
   - Nachweis echter Segmentausführung in 2027 & 2028 (ältere Scherbe
     unlesbar → Segmentweg 200, voller Weg 503);
   - Byte-Parität (HTTP-Antwort, Kern, alle Scherben) zwischen vollem Weg,
     Stufe a (`CENTRIC_ABSCHLUSS_SEGMENTWEISE`) und Stufe b (`CENTRIC_ABSCHLUSS_OHNE_SPERRE`)
     für Übertragsregeln (`voll`, `grenzen`, `neustart`), jahresübergreifenden
     Urlaub + Arbeitszeitverteilung + Urlaubskonten, Silvester-Nachtdienst,
     Idempotenz/Wiederöffnen/Lohnexport, DST (2027-03 / 2027-10) und
     Schaltjahr (2028-02-29) sowie Fail-Closed-Wiedereintritt.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { abschlussAuswahl, abschlussTeile, jahrBisMonat } from "../server/lib/abschluss-segmentweise.mjs";
import { FREEZE_SCHEMA } from "../server/lib/isteinfrieren.mjs";

vi.mock("node:crypto", async (original) => {
  const echt = await original();
  const randomBytes = (n, ...rest) => (n === 6 && globalThis.__w01id !== undefined
    ? Buffer.from(String(globalThis.__w01id++).padStart(12, "0").slice(-12), "hex") : echt.randomBytes(n, ...rest));
  return { ...echt, randomBytes, default: { ...(echt.default || echt), randomBytes } };
});

const WIRT = "127.0.0.1:3000";
const SCHALTER_A = "CENTRIC_ABSCHLUSS_SEGMENTWEISE";
const SCHALTER_B = "CENTRIC_ABSCHLUSS_OHNE_SPERRE";
let wurzel, laden, daten, B, S, RS, MA, sitzungAnlegen, dateiname;

let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.91.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
  }), {});
  const text = await a.text();
  let d = {};
  try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};

const schalter = (wert, stufeB = false) => {
  if (wert === undefined) {
    delete process.env[SCHALTER_A];
    delete process.env[SCHALTER_B];
    return;
  }
  process.env[SCHALTER_A] = wert;
  if (stufeB) process.env[SCHALTER_B] = wert;
  else delete process.env[SCHALTER_B];
};

const norm = (x) => JSON.stringify(x).replace(/ma-[0-9a-f]{12}/g, "ma-X");

async function platte(raum) {
  const store = laden();
  const kern = await store.get(S.kernSchluessel(raum), { type: "json" });
  const { blobs } = await store.list({ prefix: `scherbe:${raum}:` });
  const scherben = {};
  for (const b of blobs.map((x) => x.key).sort()) {
    scherben[b.slice(`scherbe:${raum}:`.length)] = await store.get(b, { type: "json" });
  }
  return { kern: norm(kern), scherben: norm(scherben) };
}

const datei = (schluessel) => path.join(wurzel, "centric", dateiname(schluessel));
const mandant = async (raum, i = 0) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[i];
const token = async (raum, person = "l1", rolle = "leitung", betrieb = 0, mandantId = "m1") =>
  (await sitzungAnlegen({ bestand: raum, name: `V ${person}`, rolle, person, betrieb, mandantId, einheit: null }, 24 * 3600 * 1000)).token;

const person = (id, pnr, extra = {}) => ({
  id,
  vorname: "V",
  nachname: id.toUpperCase(),
  rolle: id === "l1" ? "leitung" : "mitarbeiter",
  bereich: "e1",
  status: "aktiv",
  geburtstag: "1985-01-01",
  wochenstunden: 39,
  eintritt: "2024-01-01",
  personalnummer: pnr,
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  ...extra,
});

const stempel = (tag, start, ende) => ({
  start,
  startAm: `${tag}T05:00:00.000Z`,
  ortStart: "Ohne Standortfreigabe erfasst",
  innerhalbStart: null,
  geprueftStart: false,
  ende,
  endeAm: `${tag}T13:00:00.000Z`,
  ortEnde: "Ohne Standortfreigabe erfasst",
  innerhalbEnde: null,
  geprueftEnde: false,
});

function basisBetrieb({ einstellungen = {}, extraPersonen = [], abwesenheiten = [], urlaubskonten = undefined, monate = ["2026-11", "2026-12", "2027-01", "2027-02"] } = {}) {
  const abweichungen = {};
  const einstempeln = {};
  const erfassung = {};
  const tag = (pid, d, dienst, s, e) => {
    abweichungen[`${pid}|${d}`] = dienst;
    einstempeln[`${pid}|${d}`] = stempel(d, s, e);
    erfassung[`${pid}|${d}`] = { start: s, ende: e, bestaetigt: true, grund: "" };
  };
  for (const mon of monate) {
    tag("a1", `${mon}-10`, "F", "06:00", "14:00");
    tag("a1", `${mon}-11`, "F", "06:00", "15:30");
    tag("a2", `${mon}-12`, "F", "06:00", "14:00");
  }
  /* Silvester-Nachtdienst 2026-12-31 22:00 → 2027-01-01 06:00 (Segmentgrenze Jahreswechsel). */
  if (monate.includes("2026-12")) {
    tag("a2", "2026-12-31", "N", "22:00", "06:00");
  }
  return {
    id: "m1",
    name: "Haus W01",
    einheiten: [{ id: "e1", name: "WB 1" }],
    einstellungen: { ruhezeit: 11, bundesland: "BY", kontobeginn: "2026-11-01", ...einstellungen },
    dienstarten: [
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 0 },
    ],
    personen: [
      person("l1", "9001"),
      person("a1", "1001", {
        wochenstunden: 30,
        stundenuebertrag: 12,
        arbeitszeitverteilung: [{ ab: "2026-01-01", tage: [0, 1, 2, 3, 4] }],
      }),
      person("a2", "1002", { wochenstunden: 40, stundenuebertrag: -8 }),
      ...extraPersonen,
    ],
    abweichungen,
    abwesenheiten,
    erfassung,
    einstempeln,
    anfragen: [],
    nachrichten: [],
    monatsabschluss: {},
    ...(urlaubskonten ? { urlaubskonten } : {}),
  };
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w01-jw-"));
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
  RS = await import("../server/lib/raumsperre.mjs");
  MA = await import("../server/lib/monatsabschluss.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2028-04-10T09:00:00Z"));
}, 60000);

afterEach(() => {
  schalter(undefined);
  delete globalThis.__w01id;
});

afterAll(async () => {
  schalter(undefined);
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

async function vergleich(mFabrik, vorher, schritte, stufeB = false) {
  const idBase = `w01-${nr}-${stufeB ? "b" : "a"}`;
  const voll = `${idBase}-voll`;
  const teil = `${idBase}-teil`;
  await B.bestandSchreiben(laden(), voll, { version: 9, mandanten: [mFabrik()] }, { durch: "W01" });
  await B.bestandSchreiben(laden(), teil, { version: 9, mandanten: [mFabrik()] }, { durch: "W01" });
  const tv = await token(voll);
  const tt = await token(teil);
  for (const tk of [tv, tt]) {
    await anfrage("monatsabschluss", { token: tk, rumpf: { aktion: "abschliessen", monat: "2026-13" } });
  }
  let idx = 0;
  for (const r of vorher) {
    schalter(undefined);
    idx += 1;
    for (const tk of [tv, tt]) {
      globalThis.__w01id = 100 * idx;
      const a = await anfrage("monatsabschluss", { token: tk, rumpf: r });
      expect(a.status, `Vorbereitung ${JSON.stringify(r)}: ${a.roh}`).toBe(200);
      delete globalThis.__w01id;
    }
  }
  const ergebnisse = [];
  for (const r of schritte) {
    idx += 1;
    const basisId = 5000 + 100 * idx;
    const rumpfV = typeof r === "function" ? await r(voll) : r;
    const rumpfT = typeof r === "function" ? await r(teil) : r;
    schalter(undefined);
    globalThis.__w01id = basisId;
    const av = await anfrage("monatsabschluss", { token: tv, rumpf: rumpfV });
    schalter("true", stufeB);
    globalThis.__w01id = basisId;
    const at = await anfrage("monatsabschluss", { token: tt, rumpf: rumpfT });
    delete globalThis.__w01id;
    schalter(undefined);
    expect(at.status, `Status ${JSON.stringify(rumpfT)}`).toBe(av.status);
    expect(norm(at)).toBe(norm(av));
    const [pv, pt] = [await platte(voll), await platte(teil)];
    expect(pt.kern, `Kern ${JSON.stringify(rumpfT)}`).toBe(pv.kern);
    expect(pt.scherben, `Scherben ${JSON.stringify(rumpfT)}`).toBe(pv.scherben);
    ergebnisse.push({ av, at });
  }
  return { voll, teil, ergebnisse };
}

async function exportRumpf(raum, monat, extra = {}) {
  const m = await mandant(raum);
  const e = m.monatsabschluss[monat] || {};
  return {
    aktion: "lohnexport",
    monat,
    abdruck: e.abdruck,
    stand: e.stand,
    revision: e.revision ?? 1,
    zeilen: MA.datevZeilenAbdruck(MA.exportZeilenFuer(m, monat).zeilen),
    ...extra,
  };
}

/** Beschädigt eine Scherbe erst, wenn die Anfrage nach der Sitzungsprüfung an der Raumsperre wartet (Muster wp48-7). */
async function beschaedigtAnDerSperre(raum, monatScherbe, rumpf, wert, stufeB = false) {
  const f = datei(S.scherbenSchluessel(raum, "m1", monatScherbe));
  const tl = await token(raum);
  schalter(wert, stufeB);
  let frei = () => {}, drin = () => {};
  const tor = new Promise((r) => { frei = r; });
  const gehalten = new Promise((r) => { drin = r; });
  const halter = B.unterRaumsperre(raum, async () => { drin(); await tor; });
  await gehalten;
  const vorher = RS.sperrZustand().offen;
  const antwort = anfrage("monatsabschluss", { token: tl, rumpf });
  const bis = performance.now() + 20000;
  for (let ruhig = 0; ruhig < 10;) {
    if (performance.now() > bis) throw new Error("Die Anfrage kam nicht an der Raumsperre an");
    await new Promise((r) => setTimeout(r, 5));
    ruhig = RS.sperrZustand().offen > vorher ? ruhig + 1 : 0;
  }
  const altInhalt = await readFile(f, "utf8");
  await writeFile(f, "{kaputt", "utf8");
  frei();
  await halter;
  const r = await antwort;
  schalter(undefined);
  return { r, f, altInhalt };
}

describe("W01 Unit: abschlussAuswahl & abschlussTeile für 2027+ Jahreswechsel", () => {
  const s = { rolle: "leitung", betrieb: 0, mandantId: "m1" };
  const dezZu = (jahr = 2026, schema = FREEZE_SCHEMA) => ({
    monatsabschluss: { [`${jahr}-12`]: { abgeschlossen: true, schema } },
  });

  it("wählt ab 2027 bei reproduzierbar abgeschlossenem Vorjahresdezember genau [Vorjahresdezember, Jan…Monat]", () => {
    const kern26 = { mandanten: [{ id: "m1", ...dezZu(2026) }] };
    expect(abschlussAuswahl(s, "2027-01")(kern26)).toEqual(["m1::2026-12", "m1::2027-01"]);
    expect(abschlussAuswahl(s, "2027-03")(kern26)).toEqual(["m1::2026-12", "m1::2027-01", "m1::2027-02", "m1::2027-03"]);
    const kern27 = { mandanten: [{ id: "m1", ...dezZu(2027) }] };
    expect(abschlussAuswahl(s, "2028-02")(kern27)).toEqual(["m1::2027-12", "m1::2028-01", "m1::2028-02"]);
  });

  it("wählt ohne Vorjahreskonto (kontobeginn ab 2027) nur die Monate des Jahres ohne Vorjahresdezember", () => {
    const kernNeu = {
      mandanten: [{
        id: "m1",
        einstellungen: { kontobeginn: "2027-01-15" },
        personen: [person("a1", "1001", { eintritt: "2027-01-15", stundenuebertrag: 0 })],
      }],
    };
    expect(abschlussAuswahl(s, "2027-01")(kernNeu)).toEqual(["m1::2027-01"]);
    expect(abschlussAuswahl(s, "2027-03")(kernNeu)).toEqual(["m1::2027-01", "m1::2027-02", "m1::2027-03"]);
  });

  it("fällt fail-closed (null) zurück bei offenem, nicht reproduzierbarem oder ungültigem Vorjahresdezember sowie Wiedereintritt/Startwert", () => {
    expect(abschlussAuswahl(s, "2027-01")({ mandanten: [{ id: "m1" }] })).toBeNull();
    expect(abschlussAuswahl(s, "2027-01")({ mandanten: [{ id: "m1", monatsabschluss: { "2026-12": { abgeschlossen: false, schema: 3 } } }] })).toBeNull();
    expect(abschlussAuswahl(s, "2027-01")({ mandanten: [{ id: "m1", ...dezZu(2026, 2) }] })).toBeNull();
    expect(abschlussAuswahl(s, "2027-01")({ mandanten: [{ id: "m1", ...dezZu(2026, 1) }] })).toBeNull();
    expect(abschlussAuswahl(s, "2027-01")({ mandanten: [{ id: "m1", monatsabschluss: { "2026-12": { abgeschlossen: true } } }] })).toBeNull();
    expect(abschlussAuswahl(s, "2027-01")({ mandanten: [{ id: "m1", ...dezZu(2026, FREEZE_SCHEMA + 1) }] })).toBeNull();
    /* Neue Person ab 2027 mit stundenuebertrag ≠ 0 → fruehereKontoMonate könnte frühere Jahre lesen → fail-closed null. */
    expect(abschlussAuswahl(s, "2027-01")({
      mandanten: [{ id: "m1", ...dezZu(2026), personen: [person("neu1", "2001", { eintritt: "2027-01-01", stundenuebertrag: 5 })] }],
    })).toBeNull();
    /* Startsaldo ≠ 0 bei kontobeginn 2027 → fruehereKontoMonate-Schutz → fail-closed null. */
    expect(abschlussAuswahl(s, "2027-01")({
      mandanten: [{
        id: "m1",
        einstellungen: { kontobeginn: "2027-01-01" },
        personen: [person("neu1", "2001", { eintritt: "2027-01-01", startsaldo: { ab: "2027-01-01", stunden: 10 } })],
      }],
    })).toBeNull();
    /* Neue Person ab 2027 mit Startwert 0: kein fruehereKontoMonate-Aufruf → segmentweise bleibt aktiv. */
    expect(abschlussAuswahl(s, "2027-01")({
      mandanten: [{ id: "m1", ...dezZu(2026), personen: [person("neu0", "2002", { eintritt: "2027-01-01", stundenuebertrag: 0 })] }],
    })).toEqual(["m1::2026-12", "m1::2027-01"]);
    /* Ungültige Monatsangaben. */
    for (const schlecht of ["2027-00", "2027-13", "2027-02-29", "", null, undefined]) {
      expect(jahrBisMonat(schlecht)).toEqual([]);
      expect(abschlussAuswahl(s, schlecht)({ mandanten: [{ id: "m1", ...dezZu(2026) }] })).toBeNull();
    }
  });

  it("abschlussTeile belässt Vorjahresdezember-Einträge unberührt und schützt vor Außenänderung", () => {
    const altDez = { std: 8, k: 4.5 };
    const alt = { id: "m1", istEingefroren: { "a1|2026-12": altDez } };
    const neuOk = { id: "m1", istEingefroren: { "a1|2026-12": altDez, "a1|2027-01": { k: 6 } } };
    const teile = abschlussTeile({ mandanten: [alt] }, alt, neuOk, "2027-01");
    expect(teile).not.toBeNull();
    expect(teile.scherben).toHaveLength(1);
    expect(teile.scherben[0].monat).toBe("2027-01");
    expect(Object.keys(teile.scherben[0].felder.istEingefroren)).toEqual(["a1|2027-01"]);
    expect(teile.kern.mandanten[0].istEingefroren).toEqual({});
    /* Änderung am Vorjahresdezember → fail-closed null. */
    const neuAussen = { id: "m1", istEingefroren: { "a1|2026-12": { std: 8, k: 99 }, "a1|2027-01": { k: 6 } } };
    expect(abschlussTeile({ mandanten: [alt] }, alt, neuAussen, "2027-01")).toBeNull();
  });
});

describe("W01 Nachweis: echte Segmentausführung ab 2027 & 2028 (ungelesene Alt-Scherben)", { timeout: 120000 }, () => {
  it("schließt 2027-01 segmentweise ohne 2026-11 zu lesen, und 2028-01 ohne 2026-12 zu lesen (voller Weg: 503)", async () => {
    for (const [modus, an] of [["segment", "true"], ["voll", undefined]]) {
      const raum = `w01-seg-${modus}`;
      await B.bestandSchreiben(laden(), raum, {
        version: 9,
        mandanten: [basisBetrieb({ monate: ["2026-11", "2026-12", "2027-01", "2027-12", "2028-01"] })],
      }, { durch: "W01" });
      const tk = await token(raum);
      expect((await anfrage("monatsabschluss", { token: tk, rumpf: { aktion: "abschliessen", monat: "2026-12", trotzPrueffaellen: true } })).status).toBe(200);
      /* 2026-11 erst an der Raumsperre beschädigen: Segmentweg liest nur 2026-12 + 2027-01 (200), voller Weg 503. */
      const e27 = await beschaedigtAnDerSperre(raum, "2026-11", { aktion: "abschliessen", monat: "2027-01", trotzPrueffaellen: true }, an, false);
      expect(e27.r.status, `${modus} 2027-01: ${e27.r.roh}`).toBe(an ? 200 : 503);
      expect(await readFile(e27.f, "utf8")).toBe("{kaputt");
      if (!an) continue;
      /* 2026-11 wiederherstellen für Sitzungsprüfung, 2027-12 abschließen, dann 2026-12 an der Sperre beschädigen: 2028-01 braucht nur 2027-12 + 2028-01! */
      await writeFile(e27.f, e27.altInhalt, "utf8");
      schalter("true", false);
      expect((await anfrage("monatsabschluss", { token: tk, rumpf: { aktion: "abschliessen", monat: "2027-12", trotzPrueffaellen: true } })).status).toBe(200);
      schalter(undefined);
      const e28 = await beschaedigtAnDerSperre(raum, "2026-12", { aktion: "abschliessen", monat: "2028-01", trotzPrueffaellen: true }, "true", false);
      expect(e28.r.status, `2028-01: ${e28.r.roh}`).toBe(200);
      expect(await readFile(e28.f, "utf8")).toBe("{kaputt");
    }
  });
});

describe("W01 Parität: 2026→2027 Übertragsregeln, Urlaub, Idempotenz, DST & Schaltjahr 2028", { timeout: 240000 }, () => {
  const PRUEF = { trotzPrueffaellen: true };

  for (const [name, stufeB] of [["Stufe a", false], ["Stufe a+b (ohne Sperre)", true]]) {
    it(`${name}: Übertragsregeln (voll, grenzen, neustart), jahresübergreifender Urlaub + Urlaubskonten + Silvester-Nachtdienst`, async () => {
      const abwUrlaub = [{ id: "u1", personId: "a1", art: "Urlaub", von: "2026-12-28", bis: "2027-01-05" }];
      const urlaubskonten = { a1: { ansprueche: { "2026": 30, "2027": 30 }, ereignisse: [] } };
      for (const [regelName, regel] of [
        ["voll", undefined],
        ["grenzen", { "2027": { art: "grenzen", plus: 5, minus: 3 } }],
        ["neustart", { "2027": { art: "neustart" } }],
      ]) {
        const res = await vergleich(
          () => basisBetrieb({
            einstellungen: regel ? { stundenkontoUebertrag: regel } : {},
            abwesenheiten: abwUrlaub,
            urlaubskonten,
            extraPersonen: [person("neu0", "1099", { eintritt: "2027-01-01", stundenuebertrag: 0 })],
          }),
          [{ aktion: "abschliessen", monat: "2026-12", ...PRUEF }],
          [
            { aktion: "abschliessen", monat: "2027-01", ...PRUEF },
            { aktion: "abschliessen", monat: "2027-02", ...PRUEF },
          ],
          stufeB,
        );
        const m = await mandant(res.teil);
        const fzJan = m.istEingefroren["a1|2027-01"];
        expect(fzJan.k, regelName).not.toBeNull();
        expect(fzJan.uj, regelName).toBeTruthy();
        expect(fzJan.az, regelName).toEqual([{ ab: "2026-01-01", tage: [0, 1, 2, 3, 4] }]);
        expect(m.istEingefroren["a1|2027-01-04"].a, regelName).toEqual(["Urlaub"]);
        expect(m.urlaubskonten, regelName).toEqual(urlaubskonten);
        expect(m.istEingefroren["*|2027-01"].vs["2026-12"], regelName).toBeTruthy();
        if (regelName === "neustart") expect(fzJan.ue).toBe(0);
        if (regelName === "grenzen") expect(fzJan.uj.r).toBe("grenzen +5/-3");
      }
    });

    it(`${name}: Idempotenz & Lebenszyklus 2027-01 (abschließen, doppelt 409, wiederöffnen, neu abschließen, lohnexport)`, async () => {
      const res = await vergleich(
        () => basisBetrieb(),
        [{ aktion: "abschliessen", monat: "2026-12", ...PRUEF }],
        [
          { aktion: "abschliessen", monat: "2027-01", ...PRUEF },
          { aktion: "abschliessen", monat: "2027-01", ...PRUEF }, // doppelt → 409
          { aktion: "wiederoeffnen", monat: "2027-01", grund: "Prüfung Idempotenz W01" },
          { aktion: "abschliessen", monat: "2027-01", ...PRUEF },
          (raum) => exportRumpf(raum, "2027-01"),
        ],
        stufeB,
      );
      expect(res.ergebnisse[0].at.status).toBe(200);
      expect(res.ergebnisse[1].at.status).toBe(409);
      expect(res.ergebnisse[2].at.status).toBe(200);
      expect(res.ergebnisse[3].at.status).toBe(200);
      expect(res.ergebnisse[4].at.status).toBe(200);
      const m = await mandant(res.teil);
      expect(m.monatsabschluss["2027-01"].lohnexport).toBeTruthy();
    });

    it(`${name}: DST-Wechsel (2027-03-27 / 2027-10-30) und Schaltjahr-Jahreswechsel (2027-12 → 2028-01 → 2028-02-29)`, async () => {
      const fabrik = () => {
        const m = basisBetrieb({ monate: ["2026-12", "2027-03", "2027-10", "2027-12", "2028-01", "2028-02"] });
        /* DST Frühjahr: Nachtdienst Sa 2027-03-27 22:00 → So 2027-03-28 06:00 (7 h);
           DST Herbst: Nachtdienst Sa 2027-10-30 22:00 → So 2027-10-31 06:00 (9 h); Schalttag 2028-02-29. */
        m.abweichungen["a2|2027-03-27"] = "N";
        m.abweichungen["a2|2027-10-30"] = "N";
        m.abweichungen["a1|2028-02-29"] = "F";
        m.erfassung["a1|2028-02-29"] = { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" };
        return m;
      };
      const res = await vergleich(
        fabrik,
        [{ aktion: "abschliessen", monat: "2026-12", ...PRUEF }],
        [
          { aktion: "abschliessen", monat: "2027-03", ...PRUEF },
          { aktion: "abschliessen", monat: "2027-10", ...PRUEF },
          { aktion: "abschliessen", monat: "2027-12", ...PRUEF },
          { aktion: "abschliessen", monat: "2028-01", ...PRUEF },
          { aktion: "abschliessen", monat: "2028-02", ...PRUEF },
        ],
        stufeB,
      );
      const m = await mandant(res.teil);
      expect(m.istEingefroren["a2|2027-03-27"].std).toBe(7);
      expect(m.istEingefroren["a2|2027-10-30"].std).toBe(9);
      expect(m.istEingefroren["a1|2028-02-29"].std).toBe(7.5);
      expect(m.istEingefroren["a1|2028-01"].uj).toBeTruthy();
      expect(m.istEingefroren["*|2028-01"].vs["2027-12"]).toBeTruthy();
    });

    it(`${name}: Fail-Closed bei fruehereKontoMonate (neue/wiedereingetretene Person ab 2027 mit stundenuebertrag ≠ 0)`, async () => {
      const fabrik = () => {
        const m = basisBetrieb({
          monate: ["2026-06", "2026-12", "2027-01"],
          extraPersonen: [person("wied1", "1055", { eintritt: "2027-01-01", stundenuebertrag: 15 })],
        });
        /* Simuliere eingefrorenes Altkonto in 2026-06 für wied1 (z. B. Wiedereintritt nach Lückenjahr). */
        m.istEingefroren = { "wied1|2026-06": { k: 15, ig: 15, s: 0 } };
        return m;
      };
      const res = await vergleich(
        fabrik,
        [{ aktion: "abschliessen", monat: "2026-12", ...PRUEF }],
        [{ aktion: "abschliessen", monat: "2027-01", ...PRUEF }],
        stufeB,
      );
      const m = await mandant(res.teil);
      /* Startwert 15 darf nicht doppelt angerechnet werden (anfang = 0). */
      expect(m.istEingefroren["wied1|2027-01"].ue).toBe(0);
    });
  }
});
