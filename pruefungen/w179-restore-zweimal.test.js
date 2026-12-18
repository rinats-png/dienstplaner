/* ==========================================================================
   W179 Korrektur Y (Opus zum Delta X): Das Nachspielen nach einem Restore schreibt den Bestand und darf dabei keine
   neue Buchung erzeugen, die die Sperrmenge (`ohne`) des gebuchten Laufs verliert. Sonst wäre beim ZWEITEN Restore die
   Schnittmenge des Tages leer, und das Zurückgehaltene würde gelöscht.
   Regel: Eine Buchung ohne Serverweg an einem Tag, für den schon ein Lauf gebucht ist, ändert nichts.
   Server-Restore wie S-5: ältere Ablage zurückkopieren, dann loeschbuchStart (CENTRIC_LOESCHBUCH=true, nur hier).
   Mit Schalter (Teilausführung, `ohne`) und ohne Schalter (Buch bytegleich, ein Eintrag in alter Form).
   NIEDRIG (Y.3): Ein Löschlauf über das Speichern (PUT) am selben Tag nach einer Teilausführung bleibt ungebucht —
   als it.fails festgehalten.
   Nur synthetische Daten; feste Uhr (nur Date gefälscht); Wegwerfablage und Wegwerf-Zustand.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, cp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const SCHALTER = "CENTRIC_LOESCHWEG_KONTROLLIERT";
const P = "pfeffer-nur-zum-pruefen-w179y-0123456789";
const ORTWERT = "Probeort-West-W179";
const ALTFORM = ["am", "art", "mac", "mandant", "n", "raum", "tag", "vor", "ziel"];
let wurzel, zustand, laden, daten, B, G, A, LB, sitzungAnlegen, tag, HEUTE;
let nr = 0;

const person = (id, rolle, einheit) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit, status: "aktiv",
  geburtstag: "1980-01-01", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], telefon: "0", email: `${id}@example.org` });
function bestand({ standort, stamm = false }) {
  const b = { version: 9, stand: 1, mandanten: [{ id: "m1", name: "Haus", branche: "pflege", bundesland: "BE", status: "aktiv",
    einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
    zyklus: ["-"], anker: "2026-01-05", zyklusLaenge: 1, gruppen: [], versatzTageVon: {},
    einstellungen: { ruhezeit: 11, maxFolge: 6 },
    personen: [person("a1", "mitarbeiter", "e1"), person("l1", "leitung", "ALLE")],
    abweichungen: { [`a1|${tag(20)}`]: "F", [`a1|${tag(-1000)}`]: "F" }, erfassung: {},
    einstempeln: standort ? { [`a1|${tag(-120)}`]: { start: "06:00", ende: "14:00", quelle: "app", ortStart: ORTWERT, geprueftStart: true } } : {},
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
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.176.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
let raumNr = 0;
async function raumMit(o) {
  const raum = `w179y-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(bestand(o))), { durch: "Pruefung" });
  const token = (await sitzungAnlegen({ bestand: raum, name: "V Nl1", rolle: "leitung", person: "l1", betrieb: 0,
    mandantId: "m1", einheit: null }, 4 * 3600 * 1000)).token;
  return { raum, token };
}
const gespeichert = async (raum) => (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0];
async function eintraege(raum) {
  let roh;
  try { roh = JSON.parse(await readFile(path.join(zustand, LB.LOESCHBUCH_DATEI), "utf8")); } catch { return []; }
  return LB.eintraegeDesRaums(roh, raum, P);
}
const sicherung = () => `${wurzel}-sicherung`;
async function sichern() { await rm(sicherung(), { recursive: true, force: true }); await cp(wurzel, sicherung(), { recursive: true }); }
/** Server-Restore wie S-5: ältere Ablage zurück, dann Start (Löschbuch anwenden). */
async function zurueckspielen() {
  await rm(wurzel, { recursive: true, force: true });
  await cp(sicherung(), wurzel, { recursive: true });
  const st = await LB.loeschbuchStart(laden());
  expect(st).toMatchObject({ an: true, gesperrt: 0 });
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-20T09:00:00Z"));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w179y-"));
  zustand = `${wurzel}-zustand`;
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = P;
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  process.env.CENTRIC_LOESCHBUCH = "true";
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
}, 120000);
afterEach(() => { delete process.env[SCHALTER]; });
afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CENTRIC_LOESCHBUCH;
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  LB.loeschbuchErfassungSetzen(undefined);
  LB.loeschbuchVergessen();
  for (const d of [wurzel, zustand, `${wurzel}-sicherung`]) if (d) await rm(d, { recursive: true, force: true });
});

describe("W179 Y: Restore zweimal", { timeout: 180000 }, () => {
  /* W183, F23 (a): Zurückgehalten wird hier „stamm“ (Standort löscht der Löschweg mit Prüfvermerk, auch beim Nachspielen). */
  it("mit Schalter: Teilausführung (ohne stamm), zweimal zurückgespielt — Zurückgehaltenes bleibt, eine Buchung", async () => {
    process.env[SCHALTER] = "true";
    const { raum, token } = await raumMit({ standort: true, stamm: true });
    await sichern();
    const v = await anfrage("/api/loeschlauf", { methode: "POST", token, rumpf: { vorschau: true } });
    expect(v.gesperrt.map((g) => g.kategorie)).toEqual(["stamm"]);
    const a = await anfrage("/api/loeschlauf", { methode: "POST", token, rumpf: { bestaetigt: v.kennung } });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
    const nach = await gespeichert(raum);
    expect(nach.einstempeln[`a1|${tag(-120)}`]).not.toHaveProperty("ortStart");
    for (const runde of [1, 2]) {
      await zurueckspielen();
      const m = await gespeichert(raum);
      expect(m.einstempeln, `Restore ${runde}`).toEqual(nach.einstempeln);
      expect(m.istEingefroren, `Restore ${runde}`).toEqual(nach.istEingefroren);
      expect(m.personen.find((x) => x.id === "a2").anonym, `Restore ${runde}`).not.toBe(true);
      expect(m.abweichungen, `Restore ${runde}`).toEqual(nach.abweichungen);
      const e = (await eintraege(raum)).filter((x) => x.art === "loeschlauf");
      expect(e.map((x) => x.ohne ?? null), `Restore ${runde}`).toEqual([["stamm"]]);
    }
  });

  it("ohne Schalter: Lauf der Leitung, zweimal zurückgespielt — Buch bytegleich, ein Eintrag in alter Form", async () => {
    const { raum, token } = await raumMit({ standort: false });
    await sichern();
    const v = await anfrage("/api/loeschlauf", { methode: "POST", token, rumpf: { vorschau: true } });
    const a = await anfrage("/api/loeschlauf", { methode: "POST", token, rumpf: { bestaetigt: v.kennung } });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
    const nach = await gespeichert(raum);
    const buch = await readFile(path.join(zustand, LB.LOESCHBUCH_DATEI), "utf8");
    for (const runde of [1, 2]) {
      await zurueckspielen();
      expect((await gespeichert(raum)).abweichungen, `Restore ${runde}`).toEqual(nach.abweichungen);
      const e = (await eintraege(raum)).filter((x) => x.art === "loeschlauf");
      expect(e).toHaveLength(1);
      expect(Object.keys(e[0]).sort()).toEqual(ALTFORM);
      expect(await readFile(path.join(zustand, LB.LOESCHBUCH_DATEI), "utf8"), `Restore ${runde}`).toBe(buch);
    }
  });
});

describe("W179 Y (rein): Buchung ohne Serverweg am schon gebuchten Tag", () => {
  it("ändert die Sperrmenge nicht; ein Serverlauf mit anderer Sperrmenge wird weiter gebucht (X.2)", () => {
    const b = LB.loeschbuchNeu();
    const e = { art: "loeschlauf", raum: "r-y", mandantId: "m1", tag: "2026-11-20" };
    expect(LB.eintragAnhaengen(b, { ...e, ohne: ["stamm"], serverweg: true }, "2026-11-20", P)).toBe(true);
    expect(LB.eintragAnhaengen(b, { ...e }, "2026-11-20", P)).toBe(false);                       // Nachspielen, PUT
    expect(LB.eintragAnhaengen(b, { ...e, ohne: ["stamm"] }, "2026-11-20", P)).toBe(false);
    expect(LB.eintragAnhaengen(b, { ...e, serverweg: true }, "2026-11-20", P)).toBe(true);       // Serverlauf B
    expect(b.eintraege.map((x) => x.ohne ?? null)).toEqual([["stamm"], null]);
    for (const x of b.eintraege) expect(x).not.toHaveProperty("serverweg");
  });

  /* Y.3, NIEDRIG: Ein Löschlauf über das Speichern (Oberfläche, PUT) am selben Tag nach einer Teilausführung bleibt
     ungebucht. Über die Kette kann er die zurückgehaltenen Kategorien (standort, stamm) nicht löschen — dieselben
     Absagen —, wohl aber, was die Kette sonst löscht. Rot, bis das Speichern den Lauf als Serverweg bucht. */
  it.fails("Löschlauf über das Speichern am selben Tag nach einer Teilausführung wird gebucht (Befund, rot)", () => {
    const m0 = G.personenAngleichen(G.uebergabenAngleichen(bestand({ standort: true }))).mandanten[0];
    const laufA = A.raeumen(m0, HEUTE, { gesperrt: new Set(["standort"]), sperrVermerk: true }).mandant;
    const laufPut = A.raeumen({ ...laufA, aufbewahrung: { ...laufA.aufbewahrung } }, HEUTE).mandant;
    expect(LB.loeschungenAusSchreiben({ mandanten: [laufA] }, { mandanten: [laufPut] })).toHaveLength(1);
  });
});
