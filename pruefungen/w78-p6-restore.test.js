/* ==========================================================================
   W78 P6 (5) [S]: Restore Variante B und Ausnahmeweg Datenrettung

   Vorgabe: ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md:23 („Restore erhält geschützte Zuordnungen; außergewöhnliche
   Datenrettung über dokumentierten Weg“), ENTSCHEIDUNGSLISTE P2-26 Variante B („Zuordnungen bis heute und in
   abgeschlossenen/freigegebenen Monaten aus dem jetzigen Stand, die Zukunft aus der Sicherung“), W71-TEILWEISE P6 (5).

   B1–B8  reine Rechnung (wiederherstellungGrenze, wiederherstellungGeschuetztBehalten).
   R1–R3  echter Handler mit freigegebener Planwirkung: Variante B, Wirkungsbeginn und Nachweis bleiben (gemeldet),
          ohne Wirkung wie bisher (P2-26 A).
   D1–D4  Ausnahmeweg Datenrettung: nur Verwalter mit zweitem Faktor (frischer Code), mit Grund, befristet, einmalig,
          protokolliert; ohne Freigabe fail-closed.
   D5     Nacharbeit (Opus zu P6 (5), Low a): Die Freigabe wird vor dem ersten Schreiben verbraucht; lässt sie sich
          nicht verbrauchen, wird nichts geschrieben (503) — nie eine Wiederherstellung mit noch brauchbarer Freigabe.
   D6–D8  Stabilisierung V17: Scheitert die Wiederherstellung nachweislich vor dem Schreiben, bleibt die Freigabe (gleicher
          Ablauf) erhalten; bei unklarem Ausgang bleibt sie verbraucht.
   Nur synthetische Daten, Wegwerfablage im Temp-Verzeichnis.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, chmod, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";

/* V17: Störungen an genau zwei Stellen der Wiederherstellung; ohne Störung laufen die echten Funktionen. */
const stoer = vi.hoisted(() => ({ sicherung: null, schreiben: null }));
vi.mock("../server/lib/sicherungen.mjs", async (original) => {
  const m = await original();
  return { ...m, sicherungAnlegen: (...a) => (stoer.sicherung ? stoer.sicherung(...a) : m.sicherungAnlegen(...a)) };
});
vi.mock("../server/lib/bestand.mjs", async (original) => {
  const m = await original();
  return { ...m, bestandSchreiben: (...a) => (stoer.schreiben ? stoer.schreiben(...a) : m.bestandSchreiben(...a)) };
});

const WIRT = "127.0.0.1:3000";
const EIGEN = `http://${WIRT}`;
const RAUM = "w78raum";
const ADMIN = "w78-verwalter-ursprung-0123456789";
const T0 = Date.UTC(2026, 11, 4, 9, 0, 15);
const H = "2026-12-04";
let wurzel, laden, daten, einrichten, B, S, SZ, SP, MA;
let nr = 0, markeNr = 0, jetzt = T0;
const T = {};
const weiter = (s = 30) => { jetzt += s * 1000; vi.setSystemTime(jetzt); };

const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: EIGEN, "x-forwarded-for": `10.78.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await SP.imWirkungsRaum(null, () => daten(new Request(`${EIGEN}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {}));
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const verwaltung = async (pfad, { methode = "POST", rumpf = {}, kopf = {} } = {}) => {
  nr += 1;
  const a = await einrichten(new Request(`${EIGEN}${pfad}`, { method: methode,
    headers: { host: WIRT, origin: EIGEN, "x-forwarded-for": `10.79.${Math.floor(nr / 250)}.${nr % 250}`, authorization: `Bearer ${ADMIN}`,
      "content-type": "application/json", ...kopf }, ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
let geheimnis = "";
const totp = () => hotp(base32Dekodieren(geheimnis), schrittZu(jetzt));

const gespeichert = async () => (await B.bestandLesen(laden(), RAUM)).bestand.mandanten[0];
const person = (id, rolle, extra = {}) => ({ id, vorname: `V${id}`, nachname: `Name${id}`, rolle, bereich: "e1", status: "aktiv",
  geburtstag: "1980-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [], ...extra });
const MODELL = (tage = ["F", "S", "-"]) => ({ id: "mod1", name: "Eigenes", tage, geaendertAm: "2026-01-01T00:00:00.000Z", geaendertVon: "l1", version: 1 });
const zuordnung = (ab, extra = {}) => ({ id: "z-a1", modellId: "mod1", gueltigAb: ab, gueltigBis: null, versatz: 0,
  geaendertAm: "2026-01-01T00:00:00.000Z", geaendertVon: "l1", version: 1, ...extra });
const betrieb = ({ zuordnungen = null, modelle = [MODELL()], extra = {} } = {}) => ({
  id: "m-a", name: "A", status: "aktiv", einstellungen: { ruhezeit: 11, maxFolge: 6 },
  einheiten: [{ id: "e1" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 },
    { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30 }],
  zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] }, anker: "2026-01-05",
  qualifikationen: [], schichtmodelle: modelle,
  personen: [person("l1", "leitung", { bereich: "ALLE" }),
    person("a1", "mitarbeiter", zuordnungen ? { schichtmodellZuordnungen: zuordnungen } : {}), person("a2", "mitarbeiter")],
  abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], abwesenheiten: [], bestaetigungen: [], protokoll: [], ...extra,
});
const a1 = (m) => m.personen.find((p) => p.id === "a1");
const tag = (d, n) => SZ.plusTage(d, n);
/** Art, Modell und Dienst je Tag (Zyklustag des eigenen Modells über den Dienst). */
const lage = (m, d) => { const r = SZ.modellDienstAm(m, a1(m), d); return JSON.stringify([r.art, r.modellId ?? null, r.dienstId ?? null]); };
const reihe = (m, von, bis) => { const r = []; for (let d = von; d <= bis; d = tag(d, 1)) r.push(lage(m, d)); return r; };

const CODE = "W78R-AAAA-0001";
/** Frische Sitzung der Leitung (Wiederherstellen verlangt eine frische Anmeldung). */
const anmelden = async () => { T.l1 = (await anfrage("/api/anmelden", { rumpf: { zugangscode: CODE } })).token; expect(T.l1).toBeTruthy(); };
const WIRKUNG = { CENTRIC_SCHICHTMODELL_WIRKUNG: "true", CENTRIC_SCHICHTMODELL_WIRKUNG_AB: "2027-01-01",
  CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE: `${RAUM}/m-a=2027-01-01` };
const wirkungAn = () => Object.assign(process.env, WIRKUNG);
const wirkungAus = () => { for (const k of Object.keys(WIRKUNG)) delete process.env[k]; };
const NACHWEIS = { am: "2026-12-01T08:00:00.000Z", durch: "Erste Leitung (leitung)", grundlage: { stichtag: "2027-01-01", freigabe: "2027-01-01",
  beobachtungstag: "2026-12-01", letzterGeschuetzterMonat: null, wirkungsbeginn: "2027-01-01" } };

async function sicherungAblegen(m) {
  markeNr += 1;
  const marke = `2026-11-${String(markeNr).padStart(2, "0")}-08-00-00`;
  await laden().setJSON(`sicherung:${RAUM}:${marke}`, { centric: "sicherung", fassung: 2, umfang: "betrieb", mandantId: "m-a",
    erzeugt: "2026-11-01T08:00:00.000Z", mandant: m }, { metadata: { zeit: "2026-11-01T08:00:00.000Z", durch: "Test" } });
  return marke;
}
async function wiederherstellen(marke, extra = {}) {
  const r = await anfrage("/api/bestand", { methode: "GET", token: T.l1 });
  return anfrage("/api/wiederherstellen", { token: T.l1, rumpf: { marke, etag: r.etag, ...extra } });
}
/** Der jetzige Stand: a1 mit eigenem Modell seit H-30 (Versatz 0), Wirkungsbeginn festgeschrieben 2027-01-01. */
async function jetzigerStand() {
  wirkungAn();
  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [betrieb({ zuordnungen: [zuordnung(tag(H, -30))],
    extra: { schichtmodellWirkungAb: "2027-01-01", schichtmodellWirkungNachweis: NACHWEIS } })] }, { durch: "Pruefung" });
  const m = await gespeichert();
  /* festgeschrieben: mitgebracht (neuer Raum) oder beim ersten Schreiben unter Wirkung vom Server */
  expect(m.schichtmodellWirkungAb).toBe("2027-01-01");
  expect(m.schichtmodellWirkungNachweis).toBeTruthy();
  return m;
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w78-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-w78-0123456789";
  process.env.CENTRIC_ADMIN = ADMIN;
  delete process.env.CENTRIC_ZWEIFAKTOR_PFLICHT;
  wirkungAus();
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  schutz.WEITERE.einrichten = { gesamt: { versuche: 100000, fenster: 600 } };
  S = schutz;
  daten = (await import("../server/funktionen/daten.mjs")).default;
  einrichten = (await import("../server/funktionen/einrichten.mjs")).default;
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  B = await import("../server/lib/bestand.mjs");
  SZ = await import("../server/lib/schichtzuordnung.mjs");
  SP = await import("../server/lib/schichtmodell-sperre.mjs");
  MA = await import("../server/lib/monatsabschluss.mjs");
  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [betrieb()] }, { durch: "Pruefung" });
  const code = CODE;
  await kontoSchreiben(laden(), ablageSchluessel(code), { name: "l1", bestand: RAUM, rolle: "leitung", person: "l1", betrieb: 0,
    mandantId: "m-a", angelegt: "2026-01-01T00:00:00.000Z" });
  await anmelden();
}, 120000);
afterAll(async () => { wirkungAus(); vi.useRealTimers(); await rm(wurzel, { recursive: true, force: true }); });

describe("B reine Rechnung: Variante B", () => {
  const Z = (zuordnungen, o = {}) => betrieb({ zuordnungen, ...o });
  it("B1 Grenze: Tag nach heute; nach dem spätesten freigegebenen oder abgeschlossenen Monat (jetzt ODER Sicherung)", () => {
    expect(SZ.wiederherstellungGrenze(Z(null), Z(null), H)).toBe("2026-12-05");
    expect(SZ.wiederherstellungGrenze(Z(null), Z(null, { extra: { freigaben: { "2027-01": true } } }), H)).toBe("2027-02-01");
    expect(SZ.wiederherstellungGrenze(Z(null, { extra: { [MA.ABSCHLUSS_FELD]: { "2026-12": { abgeschlossen: true } } } }), Z(null), H)).toBe("2027-01-01");
    expect(SZ.wiederherstellungGrenze(Z(null, { extra: { freigaben: { "2027-03": false } } }), Z(null), H)).toBe("2026-12-05");
  });

  it("B2 Sicherung mit rückwirkender Zuordnung, jetzt Betriebsfolge: vor der Grenze wie jetzt, ab ihr wie die Sicherung", () => {
    const jetztM = Z(null), sicherM = Z([zuordnung(tag(H, -20))]);
    const r = SZ.wiederherstellungGeschuetztBehalten(jetztM, sicherM, H);
    expect(r.fehler).toBeUndefined();
    expect(r).toMatchObject({ grenze: "2026-12-05", personenBehalten: 1, modelleBehalten: 0 });
    expect(reihe(r.mandant, tag(H, -40), H)).toEqual(reihe(jetztM, tag(H, -40), H));
    expect(reihe(r.mandant, "2026-12-05", "2027-02-28")).toEqual(reihe(sicherM, "2026-12-05", "2027-02-28"));
    expect(SZ.pruefeZuordnungen(a1(r.mandant).schichtmodellZuordnungen, SZ.modellVerzeichnis(r.mandant))).toBeNull();
    /* a2 (ohne Änderung) bleibt der Datensatz der Sicherung */
    expect(r.mandant.personen.find((p) => p.id === "a2")).toBe(sicherM.personen.find((p) => p.id === "a2"));
  });

  it("B3 Änderung nur ab der Grenze: Liste der Sicherung unverändert, nichts behalten", () => {
    const bisher = { id: "z-b", modellId: "betrieb", gueltigAb: null, gueltigBis: "2026-12-09" };
    const sicherM = Z([bisher, zuordnung("2026-12-10")]);
    const r = SZ.wiederherstellungGeschuetztBehalten(Z(null), sicherM, H);
    expect(r).toMatchObject({ personenBehalten: 0, modelleBehalten: 0 });
    expect(a1(r.mandant)).toBe(a1(sicherM));
  });

  it("B4 gleiche Kennung, anderer Versatz: Zykluslage vor der Grenze wie jetzt, danach wie die Sicherung; Kennungen eindeutig", () => {
    const jetztM = Z([zuordnung("2026-11-01")]), sicherM = Z([zuordnung("2026-11-01", { versatz: 1 })]);
    const r = SZ.wiederherstellungGeschuetztBehalten(jetztM, sicherM, H);
    expect(r).toMatchObject({ personenBehalten: 1 });
    expect(reihe(r.mandant, "2026-11-01", H)).toEqual(reihe(jetztM, "2026-11-01", H));
    expect(reihe(r.mandant, "2026-12-05", "2027-03-31")).toEqual(reihe(sicherM, "2026-12-05", "2027-03-31"));
    const ids = a1(r.mandant).schichtmodellZuordnungen.map((z) => z.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(2);
  });

  it("B5 Sicherung ändert die Tage eines Modells, das jetzt vor der Grenze gilt: die jetzige Definition bleibt (gemeldet)", () => {
    const jetztM = Z([zuordnung("2026-11-01")]), sicherM = Z([zuordnung("2026-11-01")], { modelle: [MODELL(["S", "F", "-"])] });
    const r = SZ.wiederherstellungGeschuetztBehalten(jetztM, sicherM, H);
    expect(r).toMatchObject({ modelleBehalten: 1 });
    expect(r.mandant.schichtmodelle[0].tage).toEqual(["F", "S", "-"]);
    expect(reihe(r.mandant, "2026-11-01", H)).toEqual(reihe(jetztM, "2026-11-01", H));
  });

  it("B6 Sicherung ohne das Modell, das jetzt gilt: Modell bleibt, Person zusammengesetzt", () => {
    const jetztM = Z([zuordnung("2026-11-01")]), sicherM = Z(null, { modelle: [] });
    const r = SZ.wiederherstellungGeschuetztBehalten(jetztM, sicherM, H);
    expect(r).toMatchObject({ modelleBehalten: 1, personenBehalten: 1 });
    expect(r.mandant.schichtmodelle.map((x) => x.id)).toEqual(["mod1"]);
    expect(reihe(r.mandant, "2026-11-01", H)).toEqual(reihe(jetztM, "2026-11-01", H));
    expect(reihe(r.mandant, "2026-12-05", "2027-01-31")).toEqual(reihe(sicherM, "2026-12-05", "2027-01-31"));
  });

  it("B7 unverändert: nichts behalten; ungültige Eingaben: Fehler (fail-closed)", () => {
    const r = SZ.wiederherstellungGeschuetztBehalten(Z([zuordnung("2026-11-01")]), Z([zuordnung("2026-11-01")]), H);
    expect(r).toMatchObject({ personenBehalten: 0, modelleBehalten: 0 });
    expect(SZ.wiederherstellungGeschuetztBehalten(null, Z(null), H).fehler).toBeTruthy();
    expect(SZ.wiederherstellungGeschuetztBehalten(Z(null), Z(null), "kein-tag").fehler).toBeTruthy();
  });

  it("B8 freigegebener Monat in der Zukunft: auch er bleibt beim jetzigen Stand", () => {
    const frei = { freigaben: { "2027-01": true } };
    const jetztM = Z(null, { extra: frei }), sicherM = Z([zuordnung("2027-01-10")], { extra: frei });
    const r = SZ.wiederherstellungGeschuetztBehalten(jetztM, sicherM, H);
    expect(r).toMatchObject({ grenze: "2027-02-01", personenBehalten: 1 });
    expect(reihe(r.mandant, H, "2027-01-31")).toEqual(reihe(jetztM, H, "2027-01-31"));
    expect(reihe(r.mandant, "2027-02-01", "2027-03-31")).toEqual(reihe(sicherM, "2027-02-01", "2027-03-31"));
  });
});

describe("R echter Handler mit freigegebener Planwirkung", { timeout: 120000 }, () => {
  it("R1 Variante B: geschützte Tage aus dem jetzigen Stand, Zukunft aus der Sicherung; Bericht und Protokoll", async () => {
    await jetzigerStand();
    const marke = await sicherungAblegen(betrieb({ zuordnungen: [zuordnung(tag(H, -30), { versatz: 2 })] }));
    const vorher = await gespeichert();
    const w = await wiederherstellen(marke);
    expect(w.status, w.roh).toBe(200);
    expect(w.schichtzuordnungBericht).toMatchObject({ variante: "B", grenze: "2026-12-05", personenBehalten: 1, modelleBehalten: 0 });
    const m = await gespeichert();
    expect(reihe(m, tag(H, -30), H)).toEqual(reihe(vorher, tag(H, -30), H));
    const sicher = betrieb({ zuordnungen: [zuordnung(tag(H, -30), { versatz: 2 })] });
    expect(reihe(m, "2026-12-05", "2027-02-28")).toEqual(reihe(sicher, "2026-12-05", "2027-02-28"));
    expect(m.protokoll[0].id).toBe(`w-${marke}`);
    expect(m.protokoll[0].text).toMatch(/geschützte Tage aus dem jetzigen Stand: 1 Person/);
    const spur = await S.spurLesen(1);
    expect(spur.some((z) => z.art === "schreiben" && String(z.zusatz).includes(`wiederhergestellt aus ${marke}`)
      && String(z.zusatz).includes("Variante B"))).toBe(true);
  });

  it("R2 festgeschriebener Wirkungsbeginn und Nachweis bleiben; eine abweichende Sicherung wird gemeldet, nie still übernommen", async () => {
    const { schichtmodellWirkungNachweis: nw } = await jetzigerStand();
    const marke = await sicherungAblegen(betrieb({ extra: { schichtmodellWirkungAb: "2027-03-01",
      schichtmodellWirkungNachweis: { ...NACHWEIS, durch: "Fremd (beschaeftigt)" } } }));
    const w = await wiederherstellen(marke);
    expect(w.status, w.roh).toBe(200);
    expect(w.wirkungsbeginnBehalten, w.roh).toBe(true);
    const m = await gespeichert();
    expect(m.schichtmodellWirkungAb).toBe("2027-01-01");
    expect(m.schichtmodellWirkungNachweis).toEqual(nw);
    expect(m.protokoll[0].text).toMatch(/Wirkungsbeginn: der festgeschriebene bleibt/);
    /* Sicherung ohne Wirkungsbeginn: der festgeschriebene bleibt ebenso (kein Zurücksetzen) */
    const marke2 = await sicherungAblegen(betrieb());
    const w2 = await wiederherstellen(marke2);
    expect(w2.status, w2.roh).toBe(200);
    expect(w2.wirkungsbeginnBehalten).toBe(true);
    const m2 = await gespeichert();
    expect(m2.schichtmodellWirkungAb).toBe("2027-01-01");
    expect(m2.schichtmodellWirkungNachweis).toEqual(nw);
    /* gleiche Angaben in der Sicherung: keine Meldung */
    const marke3 = await sicherungAblegen(betrieb({ zuordnungen: [zuordnung(tag(H, -30))],
      extra: { schichtmodellWirkungAb: "2027-01-01", schichtmodellWirkungNachweis: nw } }));
    const w3 = await wiederherstellen(marke3);
    expect(w3.status, w3.roh).toBe(200);
    expect(w3.wirkungsbeginnBehalten).toBeUndefined();
  });

  it("R3 ohne Wirkung für den Betrieb: wie bisher (P2-26 A, Sicherung kommt ganz zurück, Bericht ohne Variante)", async () => {
    wirkungAus();
    await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [betrieb()] }, { durch: "Pruefung" });
    const marke = await sicherungAblegen(betrieb({ zuordnungen: [zuordnung(tag(H, -20))] }));
    const w = await wiederherstellen(marke);
    expect(w.status, w.roh).toBe(200);
    expect(w.schichtzuordnungBericht).toEqual({ personenGeschuetzt: 1 });
    expect(a1(await gespeichert()).schichtmodellZuordnungen).toHaveLength(1);
  });
});

describe("D Ausnahmeweg Datenrettung", { timeout: 120000 }, () => {
  const grund = "Störfall 12/2026: falsche Zuordnungen aus Import, Rücksprache Betrieb (synthetisch)";
  it("D1 ohne Freigabe: datenrettung abgewiesen (403), nichts zurückgespielt", async () => {
    await jetzigerStand();
    const marke = await sicherungAblegen(betrieb({ zuordnungen: [zuordnung(tag(H, -30), { versatz: 1 })] }));
    const vorher = await gespeichert();
    const w = await wiederherstellen(marke, { datenrettung: true });
    expect(w.status, w.roh).toBe(403);
    expect(w.code).toBe("DATENRETTUNG_FEHLT");
    expect(await gespeichert()).toEqual(vorher);
  });

  it("D2 Freigabe nur mit zweitem Faktor (eingerichtet, frischer Code), Grund Pflicht, Sicherung muss es geben", async () => {
    const marke = await sicherungAblegen(betrieb());
    const ohneZf = await verwaltung("/einrichten/datenrettung", { rumpf: { bestand: RAUM, betrieb: "m-a", marke, grund } });
    expect(ohneZf.status, ohneZf.roh).toBe(403);
    expect(ohneZf.code).toBe("ZWEIFAKTOR_NOETIG");
    const b = await verwaltung("/einrichten/zweifaktor", { rumpf: { aktion: "beginnen" } });
    expect(b.status, b.roh).toBe(200);
    geheimnis = b.geheimnis;
    const f = await verwaltung("/einrichten/zweifaktor", { rumpf: { aktion: "bestaetigen", zweifaktor: totp() } });
    expect(f.status, f.roh).toBe(200);
    weiter();
    const nw = await verwaltung("/einrichten/zweifaktor", { rumpf: { aktion: "nachweis" }, kopf: { "x-centric-zweifaktor": totp() } });
    expect(nw.status, nw.roh).toBe(200);
    weiter();
    const mitNachweis = await verwaltung("/einrichten/datenrettung", { rumpf: { bestand: RAUM, betrieb: "m-a", marke, grund },
      kopf: { "x-centric-zweifaktor-nachweis": nw.nachweis } });
    expect(mitNachweis.status).toBe(401);
    const ohneGrund = await verwaltung("/einrichten/datenrettung", { rumpf: { bestand: RAUM, betrieb: "m-a", marke, grund: "kurz", zweifaktor: totp() } });
    expect(ohneGrund.status).toBe(400);
    weiter();
    const fremdeMarke = await verwaltung("/einrichten/datenrettung", { rumpf: { bestand: RAUM, betrieb: "m-a", marke: "2020-01-01-00-00-00", grund, zweifaktor: totp() } });
    expect(fremdeMarke.status).toBe(404);
    weiter();
    const fremderBetrieb = await verwaltung("/einrichten/datenrettung", { rumpf: { bestand: RAUM, betrieb: "m-x", marke, grund, zweifaktor: totp() } });
    expect(fremderBetrieb.status).toBe(404);
  });

  it("D3 mit Freigabe: Sicherung ganz zurück (Zuordnungen), Wirkungsbeginn bleibt; einmalig; protokolliert ohne Grundtext in der Spur", async () => {
    const { schichtmodellWirkungNachweis: nw } = await jetzigerStand();
    const sicher = betrieb({ zuordnungen: [zuordnung(tag(H, -30), { versatz: 1 })] });
    const marke = await sicherungAblegen(sicher);
    weiter();
    const fr = await verwaltung("/einrichten/datenrettung", { rumpf: { bestand: RAUM, betrieb: "m-a", marke, grund, zweifaktor: totp() } });
    expect(fr.status, fr.roh).toBe(200);
    expect(fr.bis).toBe(new Date(jetzt + 60 * 60 * 1000).toISOString());
    /* W96: der Freigabetext nennt ausdrücklich, was die Datenrettung zurückspielt — auch die Ist-Zeiten. */
    expect(fr.wirkung).toMatch(/Ist-Zeiten wie in der Sicherung/);
    /* ohne datenrettung im Rumpf: Variante B wie immer (die Freigabe bleibt ungenutzt) — hier nicht ausgeführt */
    const w = await wiederherstellen(marke, { datenrettung: true });
    expect(w.status, w.roh).toBe(200);
    expect(w.schichtzuordnungBericht).toMatchObject({ variante: "datenrettung", personenGeschuetzt: 1 });
    const m = await gespeichert();
    expect(a1(m).schichtmodellZuordnungen).toEqual(sicher.personen.find((p) => p.id === "a1").schichtmodellZuordnungen);
    expect(m.schichtmodellWirkungAb).toBe("2027-01-01");
    expect(m.schichtmodellWirkungNachweis).toEqual(nw);
    expect(m.protokoll[0].text).toMatch(/Datenrettung mit Betreiberfreigabe v:/);
    expect(m.protokoll[0].text).toMatch(/Schichtmodelle und Ist-Zeiten wie in der Sicherung/);
    expect(m.protokoll[0].text).toContain(grund);
    const spur = await S.spurLesen(1);
    const zeilen = spur.filter((z) => String(z.zusatz).includes("Datenrettung"));
    expect(zeilen.some((z) => z.art === "einrichten" && z.ausgang === "erfolg" && String(z.zusatz).includes(`${RAUM}/m-a`))).toBe(true);
    expect(zeilen.some((z) => z.art === "schreiben" && String(z.zusatz).includes(`wiederhergestellt aus ${marke}`))).toBe(true);
    for (const z of zeilen) expect(String(z.zusatz)).not.toContain("Störfall");
    expect(zeilen.some((z) => z.art === "einrichten" && String(z.zusatz).includes("Ist-Zeiten wie in der Sicherung"))).toBe(true);
    expect(w.istZeiten).toMatchObject({ quelle: "sicherung" });
    /* einmalig: ein zweiter Versuch mit derselben Freigabe scheitert */
    const w2 = await wiederherstellen(marke, { datenrettung: true });
    expect(w2.status).toBe(403);
    expect(w2.code).toBe("DATENRETTUNG_FEHLT");
  });

  it("D4 Freigabe gilt nur für Betrieb und Marke und höchstens eine Stunde", async () => {
    await jetzigerStand();
    const markeA = await sicherungAblegen(betrieb({ zuordnungen: [zuordnung(tag(H, -30), { versatz: 1 })] }));
    const markeB = await sicherungAblegen(betrieb({ zuordnungen: [zuordnung(tag(H, -30), { versatz: 2 })] }));
    weiter();
    expect((await verwaltung("/einrichten/datenrettung", { rumpf: { bestand: RAUM, betrieb: "m-a", marke: markeA, grund, zweifaktor: totp() } })).status).toBe(200);
    const falsch = await wiederherstellen(markeB, { datenrettung: true });
    expect(falsch.status).toBe(403);
    weiter(61 * 60);
    await anmelden();
    const spaet = await wiederherstellen(markeA, { datenrettung: true });
    expect(spaet.status).toBe(403);
    expect(spaet.code).toBe("DATENRETTUNG_FEHLT");
  });
  it("D5 Freigabe nicht verbrauchbar: nichts zurückgespielt (503), keine Sicherung vorher; danach einmalig nutzbar", async () => {
    await jetzigerStand();
    const vorher = await gespeichert();
    const sicher = betrieb({ zuordnungen: [zuordnung(tag(H, -30), { versatz: 1 })] });
    const marke = await sicherungAblegen(sicher);
    weiter();
    expect((await verwaltung("/einrichten/datenrettung", { rumpf: { bestand: RAUM, betrieb: "m-a", marke, grund, zweifaktor: totp() } })).status).toBe(200);
    await anmelden();
    const etag = (await anfrage("/api/bestand", { methode: "GET", token: T.l1 })).etag;
    const sicherungenVorher = (await laden().list({ prefix: `sicherung:${RAUM}:` })).blobs.length;
    /* Die Ablage verweigert jedes Löschen und Anlegen von Dateien (Verzeichnis nur lesbar). */
    const ablage = path.join(wurzel, "centric");
    await chmod(ablage, 0o555);
    let w;
    try { w = await anfrage("/api/wiederherstellen", { token: T.l1, rumpf: { marke, etag, datenrettung: true } }); }
    finally { await chmod(ablage, 0o755); }
    expect([w.status, w.code], w.roh).toEqual([503, "DATENRETTUNG_NICHT_VERBRAUCHT"]);
    expect(a1(await gespeichert()).schichtmodellZuordnungen).toEqual(a1(vorher).schichtmodellZuordnungen);
    expect((await laden().list({ prefix: `sicherung:${RAUM}:` })).blobs.length).toBe(sicherungenVorher);
    /* Die Freigabe ist unbenutzt geblieben: einmal nutzbar, danach verbraucht. */
    const ok = await wiederherstellen(marke, { datenrettung: true });
    expect(ok.status, ok.roh).toBe(200);
    expect(await laden().get(`datenrettung:${RAUM}`, { type: "json" })).toBeNull();
    expect((await wiederherstellen(marke, { datenrettung: true })).code).toBe("DATENRETTUNG_FEHLT");
  });

  /** Jetziger Stand, eine abweichende Sicherung und eine frische Freigabe dafür. */
  async function freigegeben(sicher = betrieb({ zuordnungen: [zuordnung(tag(H, -30), { versatz: 1 })] })) {
    const marke = await sicherungAblegen(sicher);
    weiter();
    expect((await verwaltung("/einrichten/datenrettung", { rumpf: { bestand: RAUM, betrieb: "m-a", marke, grund, zweifaktor: totp() } })).status).toBe(200);
    await anmelden();
    return { marke, freigabe: await freigabeLesen() };
  }
  const freigabeLesen = () => laden().get(`datenrettung:${RAUM}`, { type: "json" });

  it("D6 frühere Zugänge lassen sich nicht beenden: nichts zurückgespielt, die Freigabe bleibt", async () => {
    await jetzigerStand();
    /* a2 ist heute entfernt; die Sicherung bringt die Person zurück, dafür werden vorher alle Zugänge gelesen. */
    const ohne = betrieb();
    await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [{ ...(await gespeichert()), personen: ohne.personen.filter((p) => p.id !== "a2") }] },
      { durch: "Pruefung" });
    const { marke, freigabe } = await freigegeben(betrieb());
    const vorher = await gespeichert();
    const kaputt = path.join(wurzel, "centric", "konto%3Av17-unlesbar.json");
    await symlink(kaputt, kaputt);   // vorübergehender Lesefehler (ELOOP), kein dauerhaft beschädigter Eintrag
    let w;
    try { w = await wiederherstellen(marke, { datenrettung: true }); }
    finally { await rm(kaputt, { force: true }); }
    expect([w.status, w.code], w.roh).toEqual([503, "ZUGANG_NICHT_BEENDET"]);
    expect((await gespeichert()).personen).toEqual(vorher.personen);
    expect(await freigabeLesen()).toEqual(freigabe);
    const ok = await wiederherstellen(marke, { datenrettung: true });
    expect(ok.status, ok.roh).toBe(200);
    expect(await freigabeLesen()).toBeNull();
  });

  it("D7 Sicherung vorher scheitert oder Konflikt beim Schreiben: die Freigabe bleibt, eine neuere wird nicht überschrieben", async () => {
    await jetzigerStand();
    const { marke, freigabe } = await freigegeben();
    let w;
    try {
      stoer.sicherung = async () => { throw new Error("Störung (Probe)"); };
      w = await wiederherstellen(marke, { datenrettung: true });
      expect([w.status, w.code], w.roh).toEqual([503, "SICHERUNG_FEHLGESCHLAGEN"]);
      expect(await freigabeLesen()).toEqual(freigabe);
      stoer.sicherung = null;
      stoer.schreiben = async () => ({ ok: false, grund: "konflikt", stand: "999" });
      w = await wiederherstellen(marke, { datenrettung: true });
      expect([w.status, w.fehler], w.roh).toEqual([409, "konflikt"]);
      expect(await freigabeLesen()).toEqual(freigabe);
      /* Während des Versuchs erteilt der Betreiber eine neue: Sie gilt. */
      const neuer = { ...freigabe, grund: "Neue Freigabe während des Versuchs (synthetisch)" };
      stoer.schreiben = async () => {
        await laden().setJSON(`datenrettung:${RAUM}`, neuer);
        return { ok: false, grund: "konflikt", stand: "999" };
      };
      expect((await wiederherstellen(marke, { datenrettung: true })).status).toBe(409);
      expect(await freigabeLesen()).toEqual(neuer);
    } finally { stoer.sicherung = null; stoer.schreiben = null; }
  });

  it("D7b Speicherschutz der laufenden Korrektur bricht vor dem Schreiben ab: nichts zurückgespielt, die Freigabe bleibt", async () => {
    const { LESEGRENZE } = await import("../server/lib/lesegrenze.mjs");
    await jetzigerStand();
    /* Ein zweiter Betrieb des Raums mit verworfener Korrektur (sperrt das Wiederherstellen nicht, die Mitwirkenden werden
       aber weiter erfasst): Ihr Vermerk braucht beim Schreiben Speicher. */
    const zweiter = { ...betrieb(), id: "m-b", name: "B", monatsabschluss: { "2026-10": { korrektur: { offen: false, verworfen: true } } } };
    await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [await gespeichert(), zweiter] }, { durch: "Pruefung" });
    const { marke, freigabe } = await freigegeben();
    const vorher = await B.bestandLesen(laden(), RAUM);
    let w;
    /* Den Stand holt der Test vorher: GET /api/bestand sagt bei dieser künstlichen Grenze selbst ab (zu groß), gemeint ist hier der
       Speicherschutz beim Schreiben der Wiederherstellung. */
    const stand = await anfrage("/api/bestand", { methode: "GET", token: T.l1 });
    LESEGRENZE.heap = () => ({ heap_size_limit: 1000, used_heap_size: 999 });
    try { w = await anfrage("/api/wiederherstellen", { token: T.l1, rumpf: { marke, etag: stand.etag, datenrettung: true } }); }
    finally { LESEGRENZE.heap = null; }
    expect([w.status, w.code], w.roh).toEqual([503, "KORREKTUR_SPEICHER"]);
    const nachher = await B.bestandLesen(laden(), RAUM);
    expect([nachher.stand, nachher.bestand]).toEqual([vorher.stand, vorher.bestand]);
    expect(await freigabeLesen()).toEqual(freigabe);
    const ok = await wiederherstellen(marke, { datenrettung: true });
    expect(ok.status, ok.roh).toBe(200);
    expect(await freigabeLesen()).toBeNull();
  });

  it("D8 Fehler beim Schreiben mit unklarem Ausgang: die Freigabe bleibt verbraucht", async () => {
    await jetzigerStand();
    const { marke } = await freigegeben();
    let w;
    try {
      stoer.schreiben = async () => { throw new Error("Störung nach Beginn des Schreibens (Probe)"); };
      w = await wiederherstellen(marke, { datenrettung: true });
    } finally { stoer.schreiben = null; }
    expect(w.status, w.roh).toBeGreaterThanOrEqual(500);
    expect(await freigabeLesen()).toBeNull();
    expect((await wiederherstellen(marke, { datenrettung: true })).code).toBe("DATENRETTUNG_FEHLT");
  });
});
