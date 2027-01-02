/* ==========================================================================
   W179 Korrektur X (Opus zu F23 (c)/(d)):
   1. MITTEL — Einschleusung von `ohne`: Ein Client darf `aufbewahrung.zuletztGesperrt` nicht setzen. Über PUT oder
      Teilweg mitgeschickt, wird es verworfen; das Löschbuch übernimmt eine Sperrmenge nur aus den Serverwegen
      (Teilausführung, Datenschutzlauf) und nur mit CENTRIC_LOESCHWEG_KONTROLLIERT. Ohne Schalter bleibt jeder Eintrag
      bytegleich zum bisherigen Format.
   2. NIEDRIG — zweiter Lauf am selben Tag: Löscht ein späterer Serverlauf desselben Tages, was ein früherer
      zurückhielt, wird er gebucht; das Nachspielen löscht dann mit der Schnittmenge der Sperrmengen des Tages.
   Nur synthetische Daten; feste Uhr (nur Date gefälscht); Löschbuch in einem Wegwerf-Zustandsverzeichnis.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const SCHALTER = "CENTRIC_LOESCHWEG_KONTROLLIERT";
const P = "pfeffer-nur-zum-pruefen-w179x-0123456789";
const ALLE = ["grund", "plan", "planerRueckgaengig", "stamm", "standort"];
const ALTFORM = ["am", "art", "mac", "mandant", "n", "raum", "tag", "vor", "ziel"];
let wurzel, zustand, laden, daten, B, G, A, LB, sitzungAnlegen, tag, HEUTE;
let nr = 0;

const person = (id, rolle, einheit) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit, status: "aktiv",
  geburtstag: "1980-01-01", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], telefon: "0", email: `${id}@example.org` });
function bestand({ standort = false, stamm = false } = {}) {
  const b = { version: 9, stand: 1, mandanten: [{ id: "m1", name: "Haus", branche: "pflege", bundesland: "BE", status: "aktiv",
    einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
    zyklus: ["-"], anker: "2026-01-05", zyklusLaenge: 1, gruppen: [], versatzTageVon: {},
    einstellungen: { ruhezeit: 11, maxFolge: 6 },
    personen: [person("a1", "mitarbeiter", "e1"), person("l1", "leitung", "ALLE")],
    abweichungen: { [`a1|${tag(20)}`]: "F", [`a1|${tag(-1000)}`]: "F" }, erfassung: {},
    einstempeln: standort ? { [`a1|${tag(-120)}`]: { start: "06:00", ende: "14:00", quelle: "app", ortStart: "Probeort-X", geprueftStart: true } } : {},
    wuensche: [], anfragen: [], nachrichten: [], abwesenheiten: [],
    aufbewahrung: {}, aenderungen: [], freigaben: {}, bestaetigungen: [], protokoll: [] }] };
  return stamm ? mitStamm(b) : b;
}

/* W183, F23 (a): zurückgehaltene Kategorie „stamm“ — ausgeschiedene Person im abgeschlossenen Monat (wie W179 (c)). Standort
   hält die Teilausführung mit (a) nicht mehr zurück. */
function mitStamm(b) {
  const m = b.mandanten[0];
  const mon = tag(-1000).slice(0, 7);
  m.personen.push({ ...person("a2", "mitarbeiter", "e1"), austritt: tag(-3000) });
  m.monatsabschluss = { [mon]: { abgeschlossen: true, am: `${tag(-990)}T08:00:00.000Z`, wer: "l1", lohnexportiert: true,
    verlauf: [{ id: "v1", art: "abschluss", am: `${tag(-990)}T08:00:00.000Z`, wer: "l1", grund: "" }] } };
  m.istEingefroren = { [`a2|${tag(-1000)}`]: { d: "F", std: 7.5, e: 1, nm: ["a2", "Na2", "V"] } };
  return b;
}

async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.177.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
let raumNr = 0;
async function raumMit(o) {
  const raum = `w179x-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(bestand(o))), { durch: "Pruefung" });
  const token = (await sitzungAnlegen({ bestand: raum, name: "V Nl1", rolle: "leitung", person: "l1", betrieb: 0,
    mandantId: "m1", einheit: null }, 2 * 3600 * 1000)).token;
  return { raum, token };
}
const gespeichert = async (raum) => (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0];
async function eintraege(raum) {
  let roh;
  try { roh = JSON.parse(await readFile(path.join(zustand, LB.LOESCHBUCH_DATEI), "utf8")); } catch { return []; }
  return LB.eintraegeDesRaums(roh, raum, P);
}
const eingeschleust = (a) => ({ ...(a || {}), zuletztGeraeumt: HEUTE, zuletztGesperrt: [...ALLE] });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-20T09:00:00Z"));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w179x-"));
  zustand = `${wurzel}-zustand`;
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = P;
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  A = await import("../server/lib/aufbewahrung.mjs");
  LB = await import("../server/lib/loeschbuch.mjs");
  LB.loeschbuchErfassungSetzen(true);
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  const Z = await import("../server/lib/zeiterfassung.mjs");
  HEUTE = Z.heuteBerlin();
  tag = (n) => Z.tagePlus(HEUTE, n);
});
afterEach(() => { delete process.env[SCHALTER]; });
afterAll(async () => {
  vi.useRealTimers();
  LB.loeschbuchErfassungSetzen(undefined);
  LB.loeschbuchVergessen();
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  for (const d of [wurzel, zustand]) if (d) await rm(d, { recursive: true, force: true });
});

describe("W179 X.1: Einschleusung von `ohne` über Clientwege", () => {
  it.each([false, true])("voller PUT (Schalter %s): Feld verworfen, Eintrag in alter Form ohne `ohne`", async (an) => {
    if (an) process.env[SCHALTER] = "true";
    const { raum, token } = await raumMit();
    const g = await anfrage("/api/bestand", { token });
    const b = structuredClone(g.bestand);
    b.mandanten[0].aufbewahrung = eingeschleust(b.mandanten[0].aufbewahrung);
    const p = await anfrage("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
    expect(p.status, JSON.stringify(p).slice(0, 300)).toBe(200);
    const m = await gespeichert(raum);
    expect(m.aufbewahrung.zuletztGeraeumt).toBe(HEUTE);
    expect(m.aufbewahrung).not.toHaveProperty("zuletztGesperrt");
    const e = await eintraege(raum);
    expect(e.map((x) => x.art)).toEqual(["loeschlauf"]);
    expect(Object.keys(e[0]).sort()).toEqual(ALTFORM);
  });

  it.each([false, true])("Teilweg (Schalter %s): Feld verworfen, Eintrag in alter Form ohne `ohne`", async (an) => {
    if (an) process.env[SCHALTER] = "true";
    const { raum, token } = await raumMit();
    const g = await anfrage("/api/bestand", { token });
    const m0 = g.bestand.mandanten[0];
    const basis = g.teile && g.teile.versionen ? g.teile.versionen["kern:aufbewahrung"] : undefined;
    const t = await anfrage("/api/bestand/teile", { methode: "POST", token, rumpf: { format: 1, epoche: g.teile.epoche, durch: "Pruefung",
      kern: { aufbewahrung: { basis, wert: eingeschleust(m0.aufbewahrung) } } } });
    expect(t.status, JSON.stringify(t).slice(0, 300)).toBe(200);
    const m = await gespeichert(raum);
    expect(m.aufbewahrung.zuletztGeraeumt).toBe(HEUTE);
    expect(m.aufbewahrung).not.toHaveProperty("zuletztGesperrt");
    const e = await eintraege(raum);
    expect(e.map((x) => x.art)).toEqual(["loeschlauf"]);
    expect(Object.keys(e[0]).sort()).toEqual(ALTFORM);
  });

  it("Serverweg Teilausführung mit Schalter: Sperrmenge vermerkt und gebucht (W183: Kategorie stamm)", async () => {
    process.env[SCHALTER] = "true";
    const { raum, token } = await raumMit({ standort: true, stamm: true });
    const v = await anfrage("/api/loeschlauf", { methode: "POST", token, rumpf: { vorschau: true } });
    expect(v.gesperrt.map((x) => x.kategorie)).toEqual(["stamm"]);
    const a = await anfrage("/api/loeschlauf", { methode: "POST", token, rumpf: { bestaetigt: v.kennung } });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
    expect((await gespeichert(raum)).aufbewahrung.zuletztGesperrt).toEqual(["stamm"]);
    const e = (await eintraege(raum)).filter((x) => x.art === "loeschlauf");
    expect(e).toHaveLength(1);
    expect(e[0].ohne).toEqual(["stamm"]);
  });

  it("loeschungenAusSchreiben übernimmt `ohne` nur auf ausdrücklichen Serverweg", () => {
    const alt = { mandanten: [{ id: "m1", personen: [], aufbewahrung: {} }] };
    const neu = { mandanten: [{ id: "m1", personen: [], aufbewahrung: { zuletztGeraeumt: HEUTE, zuletztGesperrt: ["standort"] } }] };
    expect(LB.loeschungenAusSchreiben(alt, neu)).toEqual([{ art: "loeschlauf", mandantId: "m1", tag: HEUTE }]);
    expect(LB.loeschungenAusSchreiben(alt, neu, { ohne: true })).toEqual([{ art: "loeschlauf", mandantId: "m1", tag: HEUTE, ohne: ["standort"], serverweg: true }]);
  });
});

describe("W179 X.2: zweiter Serverlauf am selben Tag", () => {
  it("löscht Lauf B, was Lauf A zurückhielt: B wird gebucht, das Nachspielen löscht wie B", () => {
    const m0 = G.personenAngleichen(G.uebergabenAngleichen(bestand({ standort: true }))).mandanten[0];
    const k = `a1|${tag(-120)}`;
    const laufA = A.raeumen(m0, HEUTE, { gesperrt: new Set(["standort"]), sperrVermerk: true }).mandant;
    const laufB = A.raeumen(laufA, HEUTE, { sperrVermerk: true }).mandant;
    expect(laufA.einstempeln[k]).toHaveProperty("ortStart");
    expect(laufB.einstempeln[k]).not.toHaveProperty("ortStart");
    const buch = LB.loeschbuchNeu();
    const stufen = [[m0, laufA], [laufA, laufB]];
    for (const [vor, nach] of stufen)
      for (const e of LB.loeschungenAusSchreiben({ mandanten: [vor] }, { mandanten: [nach] }, { ohne: true }))
        LB.eintragAnhaengen(buch, { ...e, raum: "r-x2" }, HEUTE, P);
    expect(buch.eintraege.map((e) => e.ohne ?? null)).toEqual([["standort"], null]);
    expect(() => LB.loeschbuchPruefen({ ...buch, siegel: LB.loeschbuchSiegel(buch, P) }, P)).not.toThrow();
    const wieder = LB.bestandBereinigen(buch, { mandanten: [m0] }, "r-x2", { raeumen: A.raeumen, anonymisiere: A.anonymisiere, pfeffer: P })
      .bestand.mandanten[0];
    expect(wieder.einstempeln[k]).toEqual(laufB.einstempeln[k]);
  });

  it("dieselbe Sperrmenge am selben Tag: kein zweiter Eintrag (idempotent)", () => {
    const m0 = G.personenAngleichen(G.uebergabenAngleichen(bestand({ standort: true }))).mandanten[0];
    const laufA = A.raeumen(m0, HEUTE, { gesperrt: new Set(["standort"]), sperrVermerk: true }).mandant;
    const laufA2 = A.raeumen(laufA, HEUTE, { gesperrt: new Set(["standort"]), sperrVermerk: true }).mandant;
    expect(LB.loeschungenAusSchreiben({ mandanten: [laufA] }, { mandanten: [laufA2] }, { ohne: true })).toEqual([]);
  });
});
