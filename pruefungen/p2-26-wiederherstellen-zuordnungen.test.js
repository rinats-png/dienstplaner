/* ==========================================================================
   P2-26 (Betreiberentscheidung 2026-11-25: A) — /api/wiederherstellen und die Schichtmodell-Zuordnungen

   Vorbedingung vor dem Einschalten der Planwirkung (CENTRIC_SCHICHTMODELL_WIRKUNG, ENTSCHEIDUNGSLISTE P2-26):
   Das Zurückspielen bleibt als Datenrettung möglich (keine Sperre), aber es ist nachvollziehbar:
     - je Zuordnungs- und Modelländerung eine Zeile im Serverprotokoll (nur Kennungen, wie beim Speichern),
     - Anzahl der Personen, deren anzuwendendes Modell sich an geschützten Tagen ändert (vergangen, abgeschlossener
       oder freigegebener Monat), in der Antwort und im Eintrag „wiederhergestellt" des Betriebsprotokolls.
   Unabhängig vom Schalter (Bericht und Protokoll schaden bei AUS nicht und gelten ab dem ersten Tag).

   Z1  reine Rechnung (wiederherstellungZuordnungen): Zukunft zählt nicht, vergangene Tage zählen, geänderte
       Modelltage zählen mittelbar, entfernte Person mit eigener Zuordnung zählt, unverändert = 0.
   Z2  echter Handler: Antwort `schichtmodelle.personenGeschuetzt`, Betriebsprotokoll, Serverprotokoll je Änderung,
       ohne Namen und ohne Tage; ohne Zuordnungsänderung kein Zusatz.
   Aufruf: npx vitest run pruefungen/p2-26-wiederherstellen-zuordnungen.test.js --maxWorkers=1
   ========================================================================== */
// zeit-ok: Der Handler rechnet mit dem heutigen Tag in Berlin (heuteBerlin); alle Testtage sind relativ dazu (tagePlus), der reine Teil nimmt einen festen Tag.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const RAUM = "p226raum";
let wurzel, laden, daten, B, S, HEUTE, tagePlus, SZ;
let nr = 0, markeNr = 0;
const T = {};

const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.226.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const gespeichert = async () => (await B.bestandLesen(laden(), RAUM)).bestand.mandanten[0];
const person = (id, rolle, extra = {}) => ({ id, vorname: `V${id}`, nachname: `Name${id}`, rolle, bereich: "e1", status: "aktiv",
  geburtstag: "1980-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [], ...extra });
const MODELL = (tage = ["F", "-"]) => ({ id: "mod1", name: "Eigenes", tage, geaendertAm: "2026-01-01T00:00:00.000Z", geaendertVon: "l1", version: 1 });
const zuordnung = (ab, extra = {}) => ({ id: "z-a1", modellId: "mod1", gueltigAb: ab, gueltigBis: null, versatz: 0,
  geaendertAm: "2026-01-01T00:00:00.000Z", geaendertVon: "l1", version: 1, ...extra });
const betrieb = ({ zuordnungen = null, modell = MODELL(), ohneA2 = false } = {}) => ({
  id: "m-a", name: "A", status: "aktiv", einstellungen: { ruhezeit: 11, maxFolge: 6 },
  einheiten: [{ id: "e1" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 },
    { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30 }],
  zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] }, anker: "2026-01-05",
  qualifikationen: [], schichtmodelle: [modell],
  personen: [person("l1", "leitung", { bereich: "ALLE" }),
    person("a1", "mitarbeiter", zuordnungen ? { schichtmodellZuordnungen: zuordnungen } : {}),
    ...(ohneA2 ? [] : [person("a2", "mitarbeiter")])],
  abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], abwesenheiten: [], bestaetigungen: [], protokoll: [],
});
async function sicherungAblegen(m) {
  markeNr += 1;
  const marke = `2026-10-${String(markeNr).padStart(2, "0")}-08-00-00`;
  await laden().setJSON(`sicherung:${RAUM}:${marke}`, { centric: "sicherung", fassung: 2, umfang: "betrieb", mandantId: "m-a",
    erzeugt: "2026-10-01T08:00:00.000Z", mandant: m }, { metadata: { zeit: "2026-10-01T08:00:00.000Z", durch: "Test" } });
  return marke;
}
async function wiederherstellen(marke) {
  const r = await anfrage("/api/bestand", { methode: "GET", token: T.l1 });
  return anfrage("/api/wiederherstellen", { token: T.l1, rumpf: { marke, etag: r.etag } });
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p226-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-p226-0123456789";
  delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  S = schutz;
  daten = (await import("../server/funktionen/daten.mjs")).default;
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  B = await import("../server/lib/bestand.mjs");
  SZ = await import("../server/lib/schichtzuordnung.mjs");
  const Z = await import("../server/lib/zeiterfassung.mjs");
  HEUTE = Z.heuteBerlin();
  tagePlus = Z.tagePlus;
  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [betrieb()] }, { durch: "Pruefung" });
  const code = "P226-AAAA-0001";
  await kontoSchreiben(laden(), ablageSchluessel(code), { name: "l1", bestand: RAUM, rolle: "leitung", person: "l1", betrieb: 0,
    mandantId: "m-a", angelegt: "2026-01-01T00:00:00.000Z" });
  T.l1 = (await anfrage("/api/anmelden", { rumpf: { zugangscode: code } })).token;
  expect(T.l1).toBeTruthy();
}, 120000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

describe("Z1 reine Rechnung: wiederherstellungZuordnungen", () => {
  const H = "2026-12-03";
  const Z = (zuordnungen, o = {}) => betrieb({ zuordnungen, ...o });
  it("unverändert: 0", () => {
    expect(SZ.wiederherstellungZuordnungen(Z([zuordnung("2026-11-01")]), Z([zuordnung("2026-11-01")]), H)).toEqual({ personenGeschuetzt: 0 });
    expect(SZ.wiederherstellungZuordnungen(Z(null), Z(null), H)).toEqual({ personenGeschuetzt: 0 });
  });
  it("nur Zukunft (ab morgen, kein geschützter Monat; Betriebsfolge bis dahin ausdrücklich): 0", () => {
    const bisher = { id: "z-b", modellId: "betrieb", gueltigAb: null, gueltigBis: "2026-12-09" };
    expect(SZ.wiederherstellungZuordnungen(Z(null), Z([bisher, zuordnung("2026-12-10")]), H).personenGeschuetzt).toBe(0);
    /* Ohne die Betriebsfolge davor gälte vor dem 10. „kein Modell" — das ändert vergangene Tage und zählt. */
    expect(SZ.wiederherstellungZuordnungen(Z(null), Z([zuordnung("2026-12-10")]), H).personenGeschuetzt).toBe(1);
  });
  it("vergangene Tage: zählt die Person", () => {
    expect(SZ.wiederherstellungZuordnungen(Z(null), Z([zuordnung("2026-11-01")]), H).personenGeschuetzt).toBe(1);
    expect(SZ.wiederherstellungZuordnungen(Z([zuordnung("2026-11-01")]), Z(null), H).personenGeschuetzt).toBe(1);
  });
  it("freigegebener Monat in der Zukunft: zählt", () => {
    const frei = (m) => ({ ...m, freigaben: { "2027-01": true } });
    expect(SZ.wiederherstellungZuordnungen(frei(Z(null)), frei(Z([zuordnung("2027-01-10")])), H).personenGeschuetzt).toBe(1);
  });
  it("geänderte Modelltage zählen mittelbar (Zuordnung selbst gleich)", () => {
    const alt = Z([zuordnung("2026-11-01")]), neu = Z([zuordnung("2026-11-01")], { modell: MODELL(["S", "-"]) });
    expect(SZ.wiederherstellungZuordnungen(alt, neu, H).personenGeschuetzt).toBe(1);
  });
  it("Person nur im jetzigen Stand mit eigener Zuordnung (Sicherung ohne sie): zählt; ohne Zuordnung: nicht", () => {
    const alt = betrieb({ zuordnungen: [zuordnung("2026-11-01")] });
    const neu = { ...betrieb(), personen: betrieb().personen.filter((p) => p.id !== "a1") };
    expect(SZ.wiederherstellungZuordnungen(alt, neu, H).personenGeschuetzt).toBe(1);
    expect(SZ.wiederherstellungZuordnungen(betrieb(), betrieb({ ohneA2: true }), H).personenGeschuetzt).toBe(0);
  });
  it("ungültige Eingaben: 0, kein Fehler", () => {
    expect(SZ.wiederherstellungZuordnungen(null, Z(null), H)).toEqual({ personenGeschuetzt: 0 });
    expect(SZ.wiederherstellungZuordnungen(Z(null), Z(null), "kein-tag")).toEqual({ personenGeschuetzt: 0 });
  });
});

describe("Z2 echter Handler: Bericht und Protokoll, keine Sperre", () => {
  it("Sicherung mit rückwirkender Zuordnung: 200, zurückgespielt, gezählt, protokolliert (nur Kennungen)", async () => {
    const marke = await sicherungAblegen(betrieb({ zuordnungen: [zuordnung(tagePlus(HEUTE, -20))] }));
    const w = await wiederherstellen(marke);
    expect(w.status, w.roh).toBe(200);
    expect(w.schichtzuordnungBericht).toEqual({ personenGeschuetzt: 1 });
    const m = await gespeichert();
    expect(m.personen.find((p) => p.id === "a1").schichtmodellZuordnungen).toHaveLength(1);   // Datenrettung: zurückgespielt
    expect(m.protokoll[0].id).toBe(`w-${marke}`);
    expect(m.protokoll[0].text).toMatch(/Schichtmodell-Zuordnungen an geschützten Tagen geändert: 1 Person/);
    expect(m.protokoll[0].text).not.toMatch(/Namea|Va1/);
    expect(m.protokoll[0].text.split("Schichtmodell-Zuordnungen")[1]).not.toMatch(/\d{4}-\d{2}-\d{2}|a1|mod1/);
    const spur = await S.spurLesen(1);
    const zeilen = spur.filter((z) => z.art === "schreiben" && z.ausgang === "schichtmodell" && String(z.zusatz).includes("wiederhergestellt"));
    expect(zeilen.map((z) => z.zusatz)).toContain(`wiederhergestellt aus ${marke}: Schichtmodell-Zuordnung z-a1 angelegt: Person a1, Modell mod1`);
    for (const z of zeilen) expect(z.zusatz).not.toMatch(/Namea|Va1|Eigenes|\d{4}-\d{2}-\d{2}T/);
  });

  it("ohne Zuordnungsänderung: kein Zusatz, Antwort ohne Angabe (wie bisher), keine Schichtmodell-Zeile", async () => {
    const jetzt = await gespeichert();
    const marke = await sicherungAblegen({ ...betrieb({ zuordnungen: jetzt.personen.find((p) => p.id === "a1").schichtmodellZuordnungen }) });
    const w = await wiederherstellen(marke);
    expect(w.status, w.roh).toBe(200);
    expect(w.schichtzuordnungBericht).toBeUndefined();
    const m = await gespeichert();
    expect(m.protokoll[0].text).not.toMatch(/Schichtmodell/);
    const spur = await S.spurLesen(1);
    expect(spur.filter((z) => z.ausgang === "schichtmodell" && String(z.zusatz).includes(marke))).toHaveLength(0);
  });
});
