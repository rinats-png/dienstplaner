/* ==========================================================================
   W179 (F23, Teil d): Schutz vor Wiederherstellung — das Löschbuch trägt die Sperrmenge eines Löschlaufs (`ohne`),
   das Nachspielen nach einem Restore löscht nicht mehr als der ursprüngliche Lauf (docs/acc45/F23-LOESCHWEG.md 5.2).

   - raeumen vermerkt die Sperrmenge nur mit `sperrVermerk` (aufbewahrung.zuletztGesperrt); ohne: bitgleich.
   - Löschbucheintrag `ohne`: nur Codes, im MAC; ohne `ohne` bitgleich zum bisherigen Eintrag.
   - Nachspielen mit `ohne`: dieselbe Sperrmenge wie das Original.
   - Wege: Teilausführung der Leitung (POST /api/loeschlauf) und Datenschutzlauf, beide nur mit
     CENTRIC_LOESCHWEG_KONTROLLIERT=true; der Datenschutzlauf hier nur lokal auf einer Wegwerfablage.
   Nur synthetische Daten; feste Uhr (nur Date gefälscht).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const SCHALTER = "CENTRIC_LOESCHWEG_KONTROLLIERT";
const P = "pfeffer-nur-zum-pruefen-w179d-0123456789";
const ORTWERT = "Probeort-Sued-W179";
let wurzel, laden, daten, B, G, A, SL, LB, R, DL, sitzungAnlegen, tag, HEUTE;
let nr = 0;

const person = (id, rolle, einheit) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit, status: "aktiv",
  geburtstag: "1980-01-01", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], telefon: "0", email: `${id}@example.org` });

/** Betrieb: alter Plan (fällig), Standort-Ergebnis jenseits der Gründe-Frist, abgelaufener Rückgängig-Datensatz. */
function bestand() {
  return { version: 9, stand: 1, mandanten: [{ id: "m1", name: "Haus", branche: "pflege", bundesland: "BE", status: "aktiv",
    einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
    zyklus: ["-"], anker: "2026-01-05", zyklusLaenge: 1, gruppen: [], versatzTageVon: {},
    einstellungen: { ruhezeit: 11, maxFolge: 6 },
    personen: [person("a1", "mitarbeiter", "e1"), person("l1", "leitung", "ALLE")],
    abweichungen: { [`a1|${tag(20)}`]: "F", [`a1|${tag(-1000)}`]: "F", [`a1|${tag(-900)}`]: "F" }, erfassung: {},
    einstempeln: { [`a1|${tag(-120)}`]: { start: "06:00", ende: "14:00", quelle: "app", ortStart: ORTWERT, geprueftStart: true, innerhalbStart: true } },
    planerRueckgaengig: [{ id: `pu-${"b".repeat(32)}`, ym: tag(-200).slice(0, 7), vorher: {} }],
    wuensche: [], anfragen: [], nachrichten: [], abwesenheiten: [],
    aufbewahrung: {}, aenderungen: [], freigaben: {}, bestaetigungen: [], protokoll: [] }] };
}
const angeglichen = () => G.personenAngleichen(G.uebergabenAngleichen(bestand()));

async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.178.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
let raumNr = 0;
async function raumMit() {
  const raum = `w179d-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, angeglichen(), { durch: "Pruefung" });
  const token = (await sitzungAnlegen({ bestand: raum, name: "V Nl1", rolle: "leitung", person: "l1", betrieb: 0,
    mandantId: "m1", einheit: null }, 2 * 3600 * 1000)).token;
  return { raum, token };
}
const lesen = async (raum) => (await B.bestandLesenStreng(laden(), raum)).bestand;

/** Nachspielen wie nach einem Restore: Einträge aus (alt → neu), angewandt auf den alten Stand. Gebucht wie auf dem
    Serverweg (Korrektur X: `ohne` nur mit { ohne: true }, das setzt bestand.mjs für Löschlauf und Datenschutzlauf mit Schalter). */
function nachspielen(alt, neu, raum) {
  const buch = LB.loeschbuchNeu();
  for (const e of LB.loeschungenAusSchreiben(alt, neu, { ohne: true })) LB.eintragAnhaengen(buch, { ...e, raum }, HEUTE, P);
  LB.loeschbuchPruefen({ ...buch, siegel: LB.loeschbuchSiegel(buch, P) }, P);
  /* W183, F23 (a): wie loeschbuch.mjs — mit Schalter dieselbe Standortlöschung wie der Lauf (Prüfvermerk). */
  return { buch, m: LB.bestandBereinigen(buch, alt, raum, { raeumen: SL.raeumen, anonymisiere: A.anonymisiere, pfeffer: P,
    standortKontrolliert: process.env[SCHALTER] === "true" }).bestand.mandanten[0] };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-20T09:00:00Z"));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w179d-"));
  process.env.CENTRIC_DATEN = wurzel;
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
  SL = await import("../server/lib/standortloeschung.mjs");
  LB = await import("../server/lib/loeschbuch.mjs");
  R = await import("../server/lib/loeschregeln.mjs");
  DL = await import("../server/lib/datenschutzlauf.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  const Z = await import("../server/lib/zeiterfassung.mjs");
  HEUTE = Z.heuteBerlin();
  tag = (n) => Z.tagePlus(HEUTE, n);
});
afterEach(() => { delete process.env[SCHALTER]; });
afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("W179 (d) Bausteine", () => {
  it("Codes des Löschbuchs = Codes der Sperrmenge", () => {
    expect([...LB.OHNE_CODES]).toEqual([...A.SPERR_CODES]);
  });

  it("raeumen vermerkt die Sperrmenge nur mit sperrVermerk; ohne bitgleich", () => {
    const m = angeglichen().mandanten[0];
    const g = new Set(["standort", "planerRueckgaengig", "unbekannt"]);
    expect(A.raeumen(m, HEUTE, { gesperrt: g }).mandant).toEqual(A.raeumen(m, HEUTE, { gesperrt: g, sperrVermerk: false }).mandant);
    expect(A.raeumen(m, HEUTE, { gesperrt: g }).mandant.aufbewahrung).not.toHaveProperty("zuletztGesperrt");
    expect(A.raeumen(m, HEUTE, { gesperrt: g, sperrVermerk: true }).mandant.aufbewahrung.zuletztGesperrt).toEqual(["planerRueckgaengig", "standort"]);
    expect(A.raeumen(m, HEUTE, { sperrVermerk: true }).mandant.aufbewahrung).not.toHaveProperty("zuletztGesperrt");
    /* Ein späterer Lauf ohne Sperre trägt den alten Vermerk nicht weiter. */
    const zwei = A.raeumen(A.raeumen(m, HEUTE, { gesperrt: g, sperrVermerk: true }).mandant, tag(1), { sperrVermerk: true }).mandant;
    expect(zwei.aufbewahrung).not.toHaveProperty("zuletztGesperrt");
  });

  it("Eintrag mit `ohne`: im MAC, geprüft; ohne `ohne` unverändert; Fälschung fällt auf", () => {
    const b = LB.loeschbuchNeu();
    LB.eintragAnhaengen(b, { art: "loeschlauf", raum: "r", mandantId: "m1", tag: "2026-11-01" }, "2026-11-01", P);
    LB.eintragAnhaengen(b, { art: "loeschlauf", raum: "r", mandantId: "m1", tag: "2026-11-02", ohne: ["standort", "plan", "standort", "x"] }, "2026-11-02", P);
    expect(b.eintraege[0]).not.toHaveProperty("ohne");
    expect(b.eintraege[1].ohne).toEqual(["plan", "standort"]);
    const gesiegelt = () => ({ ...structuredClone(b), siegel: LB.loeschbuchSiegel(b, P) });
    expect(() => LB.loeschbuchPruefen(gesiegelt(), P)).not.toThrow();
    for (const falsch of [["plan"], ["standort", "plan"], [], ["x"]]) {
      const f = gesiegelt();
      f.eintraege[1].ohne = falsch;
      f.siegel = LB.loeschbuchSiegel(f, P);
      expect(() => LB.loeschbuchPruefen(f, P), JSON.stringify(falsch)).toThrow();
    }
    const weg = gesiegelt();
    delete weg.eintraege[1].ohne;
    weg.siegel = LB.loeschbuchSiegel(weg, P);
    expect(() => LB.loeschbuchPruefen(weg, P)).toThrow();
  });
});

describe("W179 (d) Nachspielen mit der Sperrmenge des Originals", () => {
  it("Datenschutzlauf-Rechnung mit S-8-Sperre und Vermerk: Nachspielen = Original (schließt T-d3 mit Schalter)", () => {
    const alt = angeglichen();
    const gesperrt = R.gesperrteArten(R.LOESCHREGELN, HEUTE);
    const original = A.raeumen(alt.mandanten[0], HEUTE, { gesperrt, sperrVermerk: true }).mandant;
    expect(original.planerRueckgaengig).toHaveLength(1);
    const { buch, m } = nachspielen(alt, { ...alt, mandanten: [original] }, "raum-d1");
    expect(buch.eintraege[0].ohne).toEqual(["planerRueckgaengig"]);
    expect(m).toEqual(original);
  });

  /* W183, F23 (a): Standort-Ergebnisse hält die Teilausführung nicht mehr zurück (der Löschweg löscht sie mit Prüfvermerk).
     Zurückgehaltene Kategorie hier deshalb „stamm“: ausgeschiedene Person im abgeschlossenen Monat (wie W179 (c)). */
  it("Teilausführung der Leitung über HTTP: Vermerk am Betrieb, Eintrag mit `ohne`, Nachspielen behält das Zurückgehaltene", async () => {
    process.env[SCHALTER] = "true";
    const raum = `w179d-${++raumNr}`;
    const b0 = angeglichen();
    const m0 = b0.mandanten[0];
    const mon = tag(-1000).slice(0, 7);
    m0.personen.push({ ...person("a2", "mitarbeiter", "e1"), austritt: tag(-3000) });
    m0.monatsabschluss = { [mon]: { abgeschlossen: true, am: `${tag(-990)}T08:00:00.000Z`, wer: "l1", lohnexportiert: true,
      verlauf: [{ id: "v1", art: "abschluss", am: `${tag(-990)}T08:00:00.000Z`, wer: "l1", grund: "" }] } };
    m0.istEingefroren = { [`a2|${tag(-1000)}`]: { d: "F", std: 7.5, e: 1, nm: ["a2", "Na2", "V"] } };
    await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(b0)), { durch: "Pruefung" });
    const token = (await sitzungAnlegen({ bestand: raum, name: "V Nl1", rolle: "leitung", person: "l1", betrieb: 0,
      mandantId: "m1", einheit: null }, 2 * 3600 * 1000)).token;
    const alt = await lesen(raum);
    const v = await anfrage("/api/loeschlauf", { methode: "POST", token, rumpf: { vorschau: true } });
    expect(v.gesperrt.map((g) => g.kategorie)).toEqual(["stamm"]);
    const a = await anfrage("/api/loeschlauf", { methode: "POST", token, rumpf: { bestaetigt: v.kennung } });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
    const neu = await lesen(raum);
    const nm = neu.mandanten[0];
    expect(nm.aufbewahrung.zuletztGesperrt).toEqual(["stamm"]);
    expect(nm.einstempeln[`a1|${tag(-120)}`].standortGeloescht).toBe(HEUTE);
    expect(nm.istEingefroren).toEqual(alt.mandanten[0].istEingefroren);
    const { buch, m } = nachspielen(alt, neu, raum);
    expect(buch.eintraege.find((e) => e.art === "loeschlauf").ohne).toEqual(["stamm"]);
    expect(m.einstempeln).toEqual(nm.einstempeln);
    expect(m.abweichungen).toEqual(nm.abweichungen);
    expect(m.istEingefroren).toEqual(nm.istEingefroren);
    expect(m.personen.find((x) => x.id === "a2").anonym).not.toBe(true);
    expect(JSON.stringify(buch)).not.toContain(ORTWERT);
  });

  it("ohne Schalter: kein Vermerk, Eintrag ohne `ohne` (bitgleich wie bisher)", async () => {
    const { raum, token } = await raumMit();
    const v = await anfrage("/api/loeschlauf", { methode: "POST", token, rumpf: { vorschau: true } });
    expect(v.bericht).toMatch(/^Nicht ausführbar/);
    const alt = angeglichen();
    const original = A.raeumen(alt.mandanten[0], HEUTE).mandant;
    expect(original.aufbewahrung).not.toHaveProperty("zuletztGesperrt");
    expect(LB.loeschungenAusSchreiben(alt, { mandanten: [original] })).toEqual([{ art: "loeschlauf", mandantId: "m1", tag: HEUTE }]);
    expect(raum).toBeTruthy();
  });

  it("Datenschutzlauf (Modus an, nur Wegwerfablage) mit Schalter: Sperrmenge am Betrieb vermerkt; ohne Schalter nicht", async () => {
    for (const an of [true, false]) {
      if (an) process.env[SCHALTER] = "true"; else delete process.env[SCHALTER];
      const raum = `w179d-dl-${an}`;
      await B.bestandSchreiben(laden(), raum, angeglichen(), { durch: "Pruefung" });
      const vermerk = await DL.datenschutzLauf(laden(), { jetzt: new Date(), spur: false, modus: "an" });
      expect(vermerk.uebersprungen).toBe(false);
      const m = (await lesen(raum)).mandanten[0];
      expect(m.planerRueckgaengig, String(an)).toHaveLength(1);                 // vorläufige Regel: zurückgehalten
      if (an) expect(m.aufbewahrung.zuletztGesperrt).toContain("planerRueckgaengig");
      else expect(m.aufbewahrung).not.toHaveProperty("zuletztGesperrt");
    }
  });

  /* Befund W179 (zweiter, aus der Probe zu (d)): Der Löschlauf der Leitung läuft durch die Schreibkette, und die löscht
     eingefrorenes Ist jenseits der Frist nie (daten.mjs, Text „entfernt nur der tägliche Datenschutzlauf“). Das
     Nachspielen rechnet `raeumen` direkt und entfernt es doch: nach einem Restore mehr als das Original. Wirkung nur mit
     CENTRIC_LOESCHBUCH=true (live aus); die Daten sind nach Frist fällig. Rot, bis der Eintrag das kennt. */
  it.fails("Lauf der Leitung: Nachspielen behält das eingefrorene Ist, das die Kette behielt (Befund, rot)", async () => {
    const raum = `w179d-freeze-${++raumNr}`;
    const b = angeglichen();
    const m = b.mandanten[0];
    delete m.einstempeln[`a1|${tag(-120)}`];
    m.planerRueckgaengig = [];
    const mon = tag(-1000).slice(0, 7);
    m.monatsabschluss = { [mon]: { abgeschlossen: true, am: `${tag(-990)}T08:00:00.000Z`, wer: "l1",
      verlauf: [{ id: "v1", art: "abschluss", am: `${tag(-990)}T08:00:00.000Z`, wer: "l1", grund: "" }] } };
    m.istEingefroren = { [`a1|${tag(-1000)}`]: { d: "F", std: 7.5, e: 1, nm: ["a1", "Na1", "V"] } };
    await B.bestandSchreiben(laden(), raum, b, { durch: "Pruefung" });
    const token = (await sitzungAnlegen({ bestand: raum, name: "V Nl1", rolle: "leitung", person: "l1", betrieb: 0,
      mandantId: "m1", einheit: null }, 2 * 3600 * 1000)).token;
    const alt = await lesen(raum);
    const v = await anfrage("/api/loeschlauf", { methode: "POST", token, rumpf: { vorschau: true } });
    const a = await anfrage("/api/loeschlauf", { methode: "POST", token, rumpf: { bestaetigt: v.kennung } });
    expect(a.status).toBe(200);
    const neu = await lesen(raum);
    expect(Object.keys(neu.mandanten[0].istEingefroren)).toHaveLength(1);           // die Kette behielt es
    const { m: wieder } = nachspielen(alt, neu, raum);
    expect(wieder.istEingefroren).toEqual(neu.mandanten[0].istEingefroren);
  });
});
