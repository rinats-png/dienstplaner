/* W9-Lohn (Betreiberentscheidung 03.12. §5): die Lohnschritte über den echten Serverweg (server/funktionen/daten.mjs),
   jeweils mit Schalter AUS und AN. Wegwerfablage im Temp-Verzeichnis, erfundene Daten. */
import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { VERSION } from "../src/migration.js";
import { LOHNARTEN_STD } from "../server/lib/lohnrechnung.mjs";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-11-05T09:00:00Z";
const SCHALTER = ["CENTRIC_LOHNARTEN_EDITOR", "CENTRIC_LOHN_MEHRARBEIT_WAHL", "CENTRIC_LOHN_ZUSCHLAGSBASIS", "CENTRIC_LOHN_ZWEITE_FREIGABE", "CENTRIC_LOHN_STORNO", "CENTRIC_LOHN_FOLGEMONATE", "CENTRIC_LOHN_KLAERUNG"];
let wurzel, laden, daten, B, sitzungAnlegen, A, F;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w9-lohn-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  A = await import("../src/App.jsx");
  F = await import("../server/lib/isteinfrieren.mjs");
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});
/* Jeder Test beginnt ohne diese Schalter (auch wenn die Umgebung sie setzt): „Schalter aus“ prüft den Zustand aus, nicht die Umgebung. */
beforeEach(() => { for (const k of SCHALTER) delete process.env[k]; });
afterEach(() => { for (const k of SCHALTER) delete process.env[k]; });

const ROLLEN = { l1: "leitung", l2: "leitung", p1: "planer", a1: "mitarbeiter", a2: "mitarbeiter" };
function betrieb() {
  const m = A.leererMandant("Lohn W9 (erfunden)", "pflege");
  const e1 = m.einheiten[0].id;
  const ohneVorgabe = { mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} };
  m.id = "m1";
  m.bundesland = "BY";
  m.dienstarten = [{ ...m.dienstarten[0], ...ohneVorgabe, id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel" }];
  m.einstellungen = { ...m.einstellungen, nachtVon: "23:00", nachtBis: "06:00", ruhezeit: 11 };
  m.zuschlaege = [{ id: "z-sa", art: "samstag", name: "Samstag", prozent: 10, aktiv: true }, { id: "z-so", art: "sonntag", name: "Sonntag", prozent: 50, aktiv: true }];
  m.personen = Object.keys(ROLLEN).map((id, i) => ({ ...A.zugangsPerson(ROLLEN[id], e1, i + 1), id, vorname: "V", nachname: id.toUpperCase(),
    personalnummer: `P${i + 1}`, rolle: ROLLEN[id], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e1 }],
    imSchichtdienst: false, wochenstunden: 39, geburtstag: "1985-01-01" }));
  m.abweichungen = {}; m.erfassung = {};
  for (const id of ["a1", "a2"]) for (const t of ["05", "06", "07", "08", "09", "18", "31"]) {
    m.abweichungen[`${id}|2026-10-${t}`] = "F";
    m.erfassung[`${id}|2026-10-${t}`] = { start: null, ende: null, bestaetigt: true, grund: "" };
  }
  m.einstempeln = {}; m.abwesenheiten = []; m.anfragen = []; m.nachrichten = []; m.monatsabschluss = {};
  m.lohnarten = undefined;
  return m;
}

let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.29.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const token = async (id, raum) => (await sitzungAnlegen({ bestand: raum, name: `V ${id.toUpperCase()}`, rolle: ROLLEN[id], person: id,
  betrieb: 0, mandantId: "m1", einheit: null }, 24 * 3600 * 1000)).token;
const mandant = async (raum) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
const raumMit = async (raum, m = betrieb()) => { await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" }); };
const voll = (ueber = {}) => Object.fromEntries(Object.entries(LOHNARTEN_STD).map(([k, v]) =>
  [k, { nr: v.nr, text: v.text, quelle: "Lohnartenschlüssel Lohnbüro (erfunden)", ...(ueber[k] || {}) }]));

describe("W9-Lohn 2: POST /api/lohnarten", { timeout: 120000 }, () => {
  it("Schalter aus: 404, nichts gelesen oder geschrieben; GET meldet keinen Lohnschalter", async () => {
    const raum = "w9-lohnarten-aus";
    await raumMit(raum);
    const t = await token("l1", raum);
    const r = await anfrage("lohnarten", { token: t, rumpf: { lohnarten: voll() } });
    expect(r.status).toBe(404);
    expect((await mandant(raum)).lohnarten ?? null).toBeNull();
    /* Variante C (01.01.2027): vierAugen ist für Leitung/Kunde ohne Umgebungsschalter immer aktiv. */
    expect((await anfrage("bestand", { methode: "GET", token: t })).lohn).toEqual({ vierAugen: true });
  });

  it("Schalter an: Planung und Beschäftigte 403; Leitung 200 mit Verlauf vom Server; ungültig 422", async () => {
    process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
    const raum = "w9-lohnarten-an";
    await raumMit(raum);
    const [tL, tP, tA] = [await token("l1", raum), await token("p1", raum), await token("a1", raum)];
    expect((await anfrage("bestand", { methode: "GET", token: tL })).lohn).toEqual({ lohnartenEditor: true, vierAugen: true });
    expect((await anfrage("bestand", { methode: "GET", token: tA })).lohn).toBeUndefined();
    for (const t of [tP, tA]) expect((await anfrage("lohnarten", { token: t, rumpf: { lohnarten: voll() } })).status).toBe(403);
    expect((await anfrage("lohnarten", { token: tL, rumpf: { lohnarten: voll({ grund: { quelle: "" } }) } })).status).toBe(422);
    const gefaelscht = voll({ grund: { nr: "2000" } });
    gefaelscht.grund.verlauf = [{ nr: "0", text: "erfunden", bis: "2000-01-01T00:00:00.000Z" }];
    const r = await anfrage("lohnarten", { token: tL, rumpf: { lohnarten: gefaelscht } });
    expect(r.status, r.roh).toBe(200);
    const m = await mandant(raum);
    expect(m.lohnarten.grund).toMatchObject({ nr: "2000", quelle: "Lohnartenschlüssel Lohnbüro (erfunden)" });
    expect(m.lohnarten.grund.verlauf).toEqual([{ nr: "1000", text: "Gehalt", startwert: true, bis: new Date(JETZT).toISOString(),
      geaendertVon: { personId: "l1", name: "V L1", rolle: "leitung" } }]);
    expect(r.lohnarten).toEqual(m.lohnarten);
    expect((await anfrage("lohnarten", { token: tL, rumpf: { lohnarten: voll({ grund: { nr: "2000" } }) } })).status).toBe(409);
  });

  it("der allgemeine Schreibweg ändert Lohnarten weiterhin nicht (Betreiberstamm)", async () => {
    process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
    const raum = "w9-lohnarten-put";
    await raumMit(raum);
    const tL = await token("l1", raum);
    expect((await anfrage("lohnarten", { token: tL, rumpf: { lohnarten: voll() } })).status).toBe(200);
    const vorher = (await mandant(raum)).lohnarten;
    const g = await anfrage("bestand", { methode: "GET", token: tL });
    const b = JSON.parse(JSON.stringify(g.bestand));
    b.mandanten[0].lohnarten = voll({ grund: { nr: "7777" } });
    b.mandanten[0].notizen = { "2026-11-05": "x" };
    const put = await anfrage("bestand", { methode: "PUT", token: tL, rumpf: { bestand: b, etag: g.etag } });
    expect(put.status, put.roh).toBe(200);
    expect((await mandant(raum)).lohnarten).toEqual(vorher);
  });
});

/* W9-Lohn 3: Mehrarbeit (Lohnart 1200) als Kontostand oder Monatszuwachs. a1 mit 2 Wochenstunden: Konto September negativ
   (keine Dienste), Oktober deutlich positiv — Kontostand und Zuwachs unterscheiden sich. */
describe("W9-Lohn 3: Mehrarbeit als Kontostand oder Zuwachs", { timeout: 180000 }, () => {
  const SEP = "2026-09", OKT = "2026-10";
  const betriebMehr = () => {
    const m = betrieb();
    m.personen = m.personen.map((p) => (p.id === "a1" ? { ...p, wochenstunden: 2, stundenuebertrag: 50 } : p));
    return m;
  };
  const post = (t, rumpf) => anfrage("monatsabschluss", { token: t, rumpf });
  const abschluss = async (t, monat) => {
    const r = await post(t, { aktion: "abschliessen", monat, trotzPrueffaellen: true });
    expect(r.status, r.roh).toBe(200);
  };
  const zeile = (m, mon, pid) => (F.datevAusFreeze(m, mon) || []).filter((z) => z.personalnummer === `P${Object.keys(ROLLEN).indexOf(pid) + 1}` && z.lohnart === "1200");
  const zuwachsSetzen = async (t) => anfrage("lohnarten", { token: t, rumpf: { lohnarten: voll({ mehrarbeit: { form: "zuwachs" } }) } });

  it("Schalter aus: die Wahl Zuwachs wird abgewiesen (422), der Abschluss rechnet den Kontostand", async () => {
    process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
    const raum = "w9-mehr-aus";
    await raumMit(raum, betriebMehr());
    const tL = await token("l1", raum);
    const r = await zuwachsSetzen(tL);
    expect(r.status, r.roh).toBe(422);
    await abschluss(tL, SEP);
    await abschluss(tL, OKT);
    const m = await mandant(raum);
    const e = m.istEingefroren[`a1|${OKT}`];
    expect(e.kz).toBeUndefined();
    expect(e.k).toBeGreaterThan(0);
    expect(zeile(m, OKT, "a1").map((z) => z.stunden)).toEqual([Math.round(e.k * 100) / 100]);
  });

  it("Schalter an: Zuwachs = Konto Oktober − eingefrorenes Konto September; eingefroren, auch nach dem Abschalten", async () => {
    process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
    process.env.CENTRIC_LOHN_MEHRARBEIT_WAHL = "true";
    const raum = "w9-mehr-an";
    await raumMit(raum, betriebMehr());
    const tL = await token("l1", raum);
    expect((await zuwachsSetzen(tL)).status).toBe(200);
    await abschluss(tL, SEP);
    await abschluss(tL, OKT);
    const m = await mandant(raum);
    const sep = m.istEingefroren[`a1|${SEP}`], okt = m.istEingefroren[`a1|${OKT}`];
    expect(m.istEingefroren[`*|${OKT}`].la.mehrarbeit.form).toBe("zuwachs");
    expect(sep.k).toBeLessThan(0);
    expect(okt.kz).toBe(Math.round((okt.k - sep.k) * 100) / 100);
    expect(okt.kz).toBeGreaterThan(okt.k);
    expect(zeile(m, OKT, "a1").map((z) => z.stunden)).toEqual([okt.kz]);
    /* Abschalten ändert den abgeschlossenen Monat nicht (eingefrorene Wahl, reproduzierbar). */
    delete process.env.CENTRIC_LOHN_MEHRARBEIT_WAHL;
    expect(zeile(await mandant(raum), OKT, "a1").map((z) => z.stunden)).toEqual([okt.kz]);
  });

  /* W10 L-34 (Spezifikation geändert): der Zuwachs ist Ist − Soll des Monats — ein offener Vormonat ist kein Prüffall mehr. */
  it("Schalter an, Vormonat offen: Zuwachs = Ist − Soll des Monats, Zeile, kein Prüffall", async () => {
    process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
    process.env.CENTRIC_LOHN_MEHRARBEIT_WAHL = "true";
    const raum = "w9-mehr-vormonat-offen";
    await raumMit(raum, betriebMehr());
    const tL = await token("l1", raum);
    expect((await zuwachsSetzen(tL)).status).toBe(200);
    await abschluss(tL, OKT);
    const m = await mandant(raum);
    const e = m.istEingefroren[`a1|${OKT}`];
    expect(e.kz).toBe(Math.round((e.ig - e.s) * 100) / 100);
    expect(e.kz).toBeGreaterThan(0);
    expect(zeile(m, OKT, "a1").map((z) => z.stunden)).toEqual([e.kz]);
    expect(F.datevHinweise(m, OKT).zuwachsFehlt).toEqual([]);
  });

  it("offener Monat (Oberfläche): Zuwachs nur mit Lohnschalter; Blatt und Erklärung nennen die Form", async () => {
    const FL = await import("../src/lib/fachlogik.js");
    const S = await import("../src/lib/lohn-schalter.js");
    const m = betriebMehr();
    m.lohnarten = voll({ mehrarbeit: { form: "zuwachs" } });
    const a1 = m.personen.find((p) => p.id === "a1");
    const ma = () => FL.datevSaetze(m, OKT).filter((z) => z.lohnart === "1200" && z.personalnummer === a1.personalnummer).map((z) => z.stunden);
    const kOkt = FL.stundenkonto(m, a1, OKT), kSep = FL.stundenkonto(m, a1, SEP);
    S.lohnSchalterSetzen(undefined);
    expect(ma()).toEqual([Math.round(kOkt * 100) / 100]);
    expect(FL.mehrarbeitText(m, OKT)).toBe(FL.KONTOSTAND_TEXT);
    S.lohnSchalterSetzen({ mehrarbeitWahl: true });
    try {
      expect(ma()).toEqual([Math.round((kOkt - kSep) * 100) / 100]);
      expect(FL.mehrarbeitText(m, OKT)).toBe(FL.ZUWACHS_TEXT);
      expect(FL.mehrarbeitForm(m, OKT)).toBe("zuwachs");
    } finally { S.lohnSchalterSetzen(undefined); }
  });

  it("Schalter aus beim Abschluss, Zuwachs gespeichert: Kontostand; die gespeicherte Wahl bleibt am Betrieb", async () => {
    process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
    process.env.CENTRIC_LOHN_MEHRARBEIT_WAHL = "true";
    const raum = "w9-mehr-dunkel";
    await raumMit(raum, betriebMehr());
    const tL = await token("l1", raum);
    expect((await zuwachsSetzen(tL)).status).toBe(200);
    delete process.env.CENTRIC_LOHN_MEHRARBEIT_WAHL;
    await abschluss(tL, SEP);
    await abschluss(tL, OKT);
    const m = await mandant(raum);
    expect(m.lohnarten.mehrarbeit.form).toBe("zuwachs");
    expect(m.istEingefroren[`*|${OKT}`].la.mehrarbeit.form).toBeUndefined();
    expect(m.istEingefroren[`a1|${OKT}`].kz).toBeUndefined();
    expect(F.datevHinweise(m, OKT).zuwachsFehlt).toBeUndefined();
  });
});

/* W14 zu 8609f337 (L-5, I-5, I-6), neu gefasst nach W10 L-34/I-6: Der Zuwachs ist Ist − Soll DES MONATS (kz = ig − s),
   nicht mehr Konto − eingefrorenes Konto des Vormonats. Damit hängt er weder am Übertrag noch an offenen oder später
   geänderten Vormonaten, und Eintritt und Wiedereinstellung brauchen keinen Sonderweg. */
describe("W9-Lohn 3 Nachtrag: Zuwachs = Ist − Soll des Monats", { timeout: 180000 }, () => {
  const JAN = "2026-01", FEB = "2026-02", OKT = "2026-10";
  const mitZuwachs = (m) => ({ ...m, lohnarten: voll({ mehrarbeit: { form: "zuwachs" } }) });
  const r2 = (x) => Math.round(x * 100) / 100;
  const januarBetrieb = () => {
    const m = betrieb();
    m.personen = m.personen.map((p) => (p.id === "a1" ? { ...p, wochenstunden: 2, stundenuebertrag: 50 } : p));
    for (const t of ["05", "06", "07", "08", "09", "12", "13"]) {
      m.abweichungen[`a1|${JAN}-${t}`] = "F";
      m.erfassung[`a1|${JAN}-${t}`] = { start: null, ende: null, bestaetigt: true, grund: "" };
    }
    return m;
  };

  it("L-5: Januar mit Übertrag 50 — kz = ig − s (nicht das Konto, nicht Konto − 0)", () => {
    const e = F.istEinfrieren(mitZuwachs(januarBetrieb()), JAN)[`a1|${JAN}`];
    expect(e.ue).toBe(50);
    expect(e.ig - e.s).toBeGreaterThan(0);
    expect(e.kz).toBe(r2(e.ig - e.s));
    expect(e.kz).not.toBe(e.k);
    expect(Math.abs(e.kz - (e.k - 50))).toBeLessThan(0.06);   // dieselbe Größe wie Konto − Übertrag (bis auf Rundung des Kontos)
  });

  it("I-5: ein nach dem Januar-Abschluss geänderter Übertrag ändert den Februar-Zuwachs nicht; kein Prüffall", async () => {
    process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
    process.env.CENTRIC_LOHN_MEHRARBEIT_WAHL = "true";
    const post = (t, rumpf) => anfrage("monatsabschluss", { token: t, rumpf });
    const kz = {};
    for (const [raum, neuUe] of [["w9-zuwachs-ue-gleich", 50], ["w9-zuwachs-ue-anders", 80]]) {
      await raumMit(raum, januarBetrieb());
      const tL = await token("l1", raum);
      expect((await anfrage("lohnarten", { token: tL, rumpf: { lohnarten: voll({ mehrarbeit: { form: "zuwachs" } }) } })).status).toBe(200);
      expect((await post(tL, { aktion: "abschliessen", monat: JAN, trotzPrueffaellen: true })).status).toBe(200);
      const m = await mandant(raum);
      m.personen = m.personen.map((p) => (p.id === "a1" ? { ...p, stundenuebertrag: neuUe } : p));
      await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
      expect((await post(tL, { aktion: "abschliessen", monat: FEB, trotzPrueffaellen: true })).status).toBe(200);
      const n = await mandant(raum);
      const feb = n.istEingefroren[`a1|${FEB}`];
      expect(feb.kz).toBe(r2(feb.ig - feb.s));
      expect((F.datevHinweise(n, FEB).zuwachsFehlt || []).map((x) => x.personId)).not.toContain("a1"); // kollision-ok: Array von Personenkennungen, exakter Elementvergleich
      kz[neuUe] = feb.kz;
      /* W10 L-37 (b): nicht sperrender Hinweis mit Δ — kz bleibt unverändert. */
      const FL = await import("../src/lib/fachlogik.js");
      const text = FL.lohnausgabeText(await (async () => { const t2 = await token("l1", raum); return (await anfrage("bestand", { methode: "GET", token: t2 })).bestand.mandanten[0]; })(), FEB);
      if (neuUe === 50) expect(text).not.toContain("Übertrag geändert");
      else {
        expect(F.datevHinweise(n, FEB).uebertragGeaendert).toEqual([expect.objectContaining({ personId: "a1", ue: 80, vorher: 50, seit: JAN })]);
        expect(text).toMatch(/Übertrag geändert: Δ \+?30(,0)? h nicht im Zuwachs/);
      }
    }
    expect(kz[80]).toBe(kz[50]);
  });

  it("W10 L-37 (a): ohne Soll (keine Wochenstunden) → kz null, keine Zeile, zuwachsFehlt nennt die Person", async () => {
    process.env.CENTRIC_LOHN_MEHRARBEIT_WAHL = "true";
    const m = mitZuwachs(betrieb());
    m.personen = m.personen.map((p) => (p.id === "a1" ? { ...p, wochenstunden: undefined } : p));
    const raum = "w9-zuwachs-ohne-soll";
    await raumMit(raum, m);
    const tL = await token("l1", raum);
    expect((await anfrage("monatsabschluss", { token: tL, rumpf: { aktion: "abschliessen", monat: OKT, trotzPrueffaellen: true } })).status).toBe(200);
    const n = await mandant(raum);
    expect(n.istEingefroren[`a1|${OKT}`].kz).toBeNull();
    expect((F.datevAusFreeze(n, OKT) || []).filter((z) => z.personalnummer === "P4" && z.lohnart === "1200")).toEqual([]);
    expect(F.datevHinweise(n, OKT).zuwachsFehlt.map((x) => x.personId)).toEqual(["a1"]);
  });

  it("offener Vormonat: kz = ig − s statt Prüffall", () => {
    const w = F.istEinfrieren(mitZuwachs(betrieb()), OKT);
    const e = w[`a1|${OKT}`];
    expect(Number.isFinite(e.kz)).toBe(true);
    expect(e.kz).toBe(r2(e.ig - e.s));
  });

  it("I-6: Eintritt im Monat, mit und ohne Übertrag, und Wiedereinstellung: kz = ig − s", () => {
    const m = mitZuwachs(betrieb());
    const ein = (p, extra) => ({ ...p, eintritt: "2026-10-05", zugehoerigkeit: [{ ab: "2026-10-05", einheitId: p.zugehoerigkeit[0].einheitId }], ...extra });
    for (const extra of [{}, { stundenuebertrag: 5 }, { austritt: undefined, vorherigerAustritt: "2025-06-30" }]) {
      const mm = { ...m, personen: m.personen.map((p) => (p.id === "a2" ? ein(p, extra) : p)) };
      const e = F.istEinfrieren(mm, OKT)[`a2|${OKT}`];
      expect(e.kz, JSON.stringify(extra)).toBe(r2(e.ig - e.s));
    }
  });
});

/* W14 I-4: Betreiberwege übernehmen Lohnarten nicht ungeprüft. Anlegen mit eigenem Inhalt: geprüft (lohnartenFehler,
   sonst 422), ohne Verlauf und ohne Mehrarbeitswahl (beides entsteht nur über POST /api/lohnarten). Betreiber-PUT
   eines neuen Betriebs: Lohnarten verworfen (Startwerte), wie Monatsabschluss und eingefrorenes Ist. */
describe("W14 I-4: Lohnarten auf den Betreiberwegen", { timeout: 120000 }, () => {
  it("bestand-anlegen mit Inhalt: ungültig 422; gültig ohne Verlauf und Wahl gespeichert; null bleibt null", async () => {
    const tb = (await sitzungAnlegen({ bestand: "w9-betreiber", name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0 },
      2 * 3600 * 1000)).token;
    const mit = (lohnarten) => { const m = betrieb(); m.lohnarten = lohnarten; return { version: VERSION, mandanten: [m] }; };
    const f = await anfrage("bestand-anlegen", { token: tb, rumpf: { bestand: "w9-anlegen-kaputt", inhalt: mit(voll({ grund: { quelle: "" } })) } });
    expect(f.status, f.roh.slice(0, 200)).toBe(422);
    expect(f.text || f.fehler).toMatch(/Quelle/);
    const gefaelscht = voll({ mehrarbeit: { form: "zuwachs" } });
    gefaelscht.grund.verlauf = [{ nr: "0", text: "erfunden", bis: "2000-01-01T00:00:00.000Z" }];
    const ok = await anfrage("bestand-anlegen", { token: tb, rumpf: { bestand: "w9-anlegen-ok", inhalt: mit(gefaelscht) } });
    expect(ok.status, ok.roh.slice(0, 200)).toBe(200);
    const la = (await mandant("w9-anlegen-ok")).lohnarten;
    expect(la.grund).toEqual({ nr: "1000", text: "Gehalt", quelle: "Lohnartenschlüssel Lohnbüro (erfunden)" });
    expect(la.mehrarbeit.form).toBeUndefined();
    /* W9-Lohn 4: eine mitgebrachte Zuschlagsbasis wird verworfen (nur POST /api/zuschlagsbasis). */
    const mitZb = mit(null);
    mitZb.mandanten[0].zuschlagsbasis = { sonntag: { basis: "arbeitszeit", verlauf: [] } };
    const zb = await anfrage("bestand-anlegen", { token: tb, rumpf: { bestand: "w9-anlegen-zb", inhalt: mitZb } });
    expect(zb.status, zb.roh.slice(0, 200)).toBe(200);
    expect("zuschlagsbasis" in (await mandant("w9-anlegen-zb"))).toBe(false);
    const leer = await anfrage("bestand-anlegen", { token: tb, rumpf: { bestand: "w9-anlegen-null", inhalt: mit(null) } });
    expect(leer.status, leer.roh.slice(0, 200)).toBe(200);
    expect((await mandant("w9-anlegen-null")).lohnarten ?? null).toBeNull();
  });

  it("Betreiber-PUT eines neuen Betriebs: Lohnarten verworfen; bestehender Betrieb unverändert (Betreiberstamm)", async () => {
    const { zusammenfuehren } = await import("../server/lib/rechte.mjs");
    const alt = betrieb();
    alt.lohnarten = voll();
    const g = { version: VERSION, mandanten: [alt] };
    const u = JSON.parse(JSON.stringify(g));
    u.mandanten[0].lohnarten = voll({ grund: { nr: "9999" } });
    u.mandanten.push({ ...betrieb(), id: "m2", lohnarten: voll({ mehrarbeit: { form: "zuwachs" } }), zuschlagsbasis: { nacht: { basis: "arbeitszeit" } } });
    const e = zusammenfuehren(g, u, { rolle: "betreiber", person: null, betrieb: 0 });
    expect(e.verweigert).toBeFalsy();
    expect(e.mandanten[0].lohnarten).toEqual(alt.lohnarten);
    expect(e.mandanten[1].id).toBe("m2");
    expect("lohnarten" in e.mandanten[1]).toBe(false);
    expect("zuschlagsbasis" in e.mandanten[1]).toBe(false);
  });
});

/* W9-Lohn 4: Zuschlagsbasis je Art. Fixture: Frühdienst 06:00–14:00, Pause 30, am Sonntag 18.10. und Samstag 31.10. */
describe("W9-Lohn 4: POST /api/zuschlagsbasis und Abschluss", { timeout: 180000 }, () => {
  const OKT = "2026-10";
  const post = (t, rumpf) => anfrage("monatsabschluss", { token: t, rumpf });
  const zbSetzen = (t, zuschlagsbasis) => anfrage("zuschlagsbasis", { token: t, rumpf: { zuschlagsbasis } });

  it("Schalter aus: 404; der allgemeine Schreibweg setzt keine Zuschlagsbasis; Abschluss wie bisher", async () => {
    const raum = "w9-zb-aus";
    await raumMit(raum);
    const tL = await token("l1", raum);
    expect((await zbSetzen(tL, { sonntag: { basis: "arbeitszeit" } })).status).toBe(404);
    const g = await anfrage("bestand", { methode: "GET", token: tL });
    const b = JSON.parse(JSON.stringify(g.bestand));
    b.mandanten[0].zuschlagsbasis = { sonntag: { basis: "arbeitszeit" } };
    b.mandanten[0].notizen = { "2026-11-05": "x" };
    const put = await anfrage("bestand", { methode: "PUT", token: tL, rumpf: { bestand: b, etag: g.etag } });
    expect(put.status, put.roh).toBe(200);
    expect((await mandant(raum)).zuschlagsbasis).toBeUndefined();
    expect((await post(tL, { aktion: "abschliessen", monat: OKT, trotzPrueffaellen: true })).status).toBe(200);
    const m = await mandant(raum);
    expect(m.istEingefroren[`*|${OKT}`].zb).toBeUndefined();
    expect(m.istEingefroren[`a1|${OKT}`].z).toEqual([0, 8, 0, 8]);
  });

  it("Schalter an: Rechte, Beleg für Tarif; Sonntag nach Arbeitszeit — eingefroren, auch nach dem Abschalten", async () => {
    process.env.CENTRIC_LOHN_ZUSCHLAGSBASIS = "true";
    const raum = "w9-zb-an";
    await raumMit(raum);
    const [tL, tP] = [await token("l1", raum), await token("p1", raum)];
    expect((await anfrage("bestand", { methode: "GET", token: tL })).lohn).toEqual({ zuschlagsbasis: true, vierAugen: true });
    expect((await zbSetzen(tP, { sonntag: { basis: "arbeitszeit" } })).status).toBe(403);
    expect((await zbSetzen(tL, { sonntag: { basis: "tarif", rechnet: "arbeitszeit" } })).status).toBe(422);
    const r = await zbSetzen(tL, { sonntag: { basis: "arbeitszeit" } });
    expect(r.status, r.roh).toBe(200);
    expect(r.zuschlagsbasis.sonntag.verlauf[0].geaendertVon.personId).toBe("l1");
    expect((await post(tL, { aktion: "abschliessen", monat: OKT, trotzPrueffaellen: true })).status).toBe(200);
    const m = await mandant(raum);
    expect(m.istEingefroren[`*|${OKT}`].zb).toEqual({ sonntag: { basis: "arbeitszeit" } });
    expect(m.istEingefroren[`a1|${OKT}`].z).toEqual([0, 7.5, 0, 8]);
    delete process.env.CENTRIC_LOHN_ZUSCHLAGSBASIS;
    const FL = await import("../src/lib/fachlogik.js");
    expect(FL.lohnausgabeText(await mandant(raum), OKT)).toContain("Zuschlagsbasis Sonntag: Arbeitszeit. Annahme: Pause gleichmäßig über die Dienstzeit verteilt (Lage nicht erfasst).");
    const zeilen = F.datevAusFreeze(await mandant(raum), OKT).filter((z) => z.personalnummer === "P4");
    expect(zeilen.map((z) => [z.lohnart, z.stunden])).toEqual([[LOHNARTEN_STD.sonntag.nr, 7.5], [LOHNARTEN_STD.samstag.nr, 8]]);
  });

  it("Schalter aus beim Abschluss, Basis gespeichert: Anwesenheit; die Basis bleibt am Betrieb", async () => {
    process.env.CENTRIC_LOHN_ZUSCHLAGSBASIS = "true";
    const raum = "w9-zb-dunkel";
    await raumMit(raum);
    const tL = await token("l1", raum);
    expect((await zbSetzen(tL, { sonntag: { basis: "arbeitszeit" } })).status).toBe(200);
    delete process.env.CENTRIC_LOHN_ZUSCHLAGSBASIS;
    expect((await post(tL, { aktion: "abschliessen", monat: OKT, trotzPrueffaellen: true })).status).toBe(200);
    const m = await mandant(raum);
    expect(m.zuschlagsbasis.sonntag.basis).toBe("arbeitszeit");
    expect(m.istEingefroren[`*|${OKT}`].zb).toBeUndefined();
    expect(m.istEingefroren[`a1|${OKT}`].z).toEqual([0, 8, 0, 8]);
  });
});

/* W9-Lohn 5: Zweite Freigabe auch beim ersten Lohnexport (Revision 1), dunkel hinter CENTRIC_LOHN_ZWEITE_FREIGABE.
   Eine Person (org.edit) gibt genau den ausgegebenen Stand frei, eine ANDERE bestätigt den Export. */
describe("W9-Lohn 5: zweite Freigabe beim ersten Lohnexport", { timeout: 180000 }, () => {
  const OKT = "2026-10";
  const TROTZ = { trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate ohne Zeitdaten vor dem Start" };
  const post = (t, rumpf) => anfrage("monatsabschluss", { token: t, rumpf: { monat: OKT, ...rumpf } });
  const stand = async (t) => {
    const FL = await import("../src/lib/fachlogik.js");
    return FL.lohnexportStand((await anfrage("bestand", { methode: "GET", token: t })).bestand.mandanten[0], OKT);
  };

  it("Schalter: nur genau „true“; RELEASE-SCHALTER, Betriebshandbuch, .env.example; GET meldet ihn", async () => {
    const { zweiteFreigabeAn, lohnSchalterFuer } = await import("../server/lib/schalter.mjs");
    for (const w of [undefined, "", "1", "TRUE", "yes"]) {
      if (w === undefined) delete process.env.CENTRIC_LOHN_ZWEITE_FREIGABE; else process.env.CENTRIC_LOHN_ZWEITE_FREIGABE = w;
      expect(zweiteFreigabeAn(), String(w)).toBe(false);
    }
    process.env.CENTRIC_LOHN_ZWEITE_FREIGABE = "true";
    expect(zweiteFreigabeAn()).toBe(true);
    expect(lohnSchalterFuer("leitung")).toMatchObject({ zweiteFreigabe: true });
    const { readFileSync } = await import("node:fs");
    const j = JSON.parse(readFileSync(new URL("../docs/acc45/RELEASE-SCHALTER.json", import.meta.url), "utf8"));
    expect(j.variablen.CENTRIC_LOHN_ZWEITE_FREIGABE.klasse).toBe("schalter-aus");
    expect(readFileSync(new URL("../docs/BETRIEBSHANDBUCH.md", import.meta.url), "utf8")).toContain("`CENTRIC_LOHN_ZWEITE_FREIGABE`");
    expect(readFileSync(new URL("../.env.example", import.meta.url), "utf8")).toContain("# CENTRIC_LOHN_ZWEITE_FREIGABE=true");
  });

  it("Schalter aus: die Aktion gibt es nicht (400); eine Person bestätigt wie bisher", async () => {
    const raum = "w9-freigabe-aus";
    await raumMit(raum);
    const tL = await token("l1", raum);
    expect((await post(tL, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    expect((await post(tL, { aktion: "lohnexport-freigeben", ...(await stand(tL)) })).status).toBe(400);
    const ex = await post(tL, { aktion: "lohnexport", ...(await stand(tL)), ...TROTZ });
    expect(ex.status, ex.roh).toBe(200);
    expect((await mandant(raum)).monatsabschluss[OKT].lohnexport.freigabe).toBeUndefined();
  });

  it("Schalter an: ohne Freigabe 409; Planung 403; dieselbe Person 409; eine zweite Leitung bestätigt", async () => {
    process.env.CENTRIC_LOHN_ZWEITE_FREIGABE = "true";
    const raum = "w9-freigabe-an";
    await raumMit(raum);
    const [tL1, tL2, tP] = [await token("l1", raum), await token("l2", raum), await token("p1", raum)];
    expect((await post(tL1, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const s = await stand(tL1);
    const ohne = await post(tL1, { aktion: "lohnexport", ...s, ...TROTZ });
    expect([ohne.status, ohne.code]).toEqual([409, "ZWEITE_FREIGABE_FEHLT"]);
    expect((await post(tP, { aktion: "lohnexport-freigeben", ...s })).status).toBe(403);
    expect((await post(tL1, { aktion: "lohnexport-freigeben", ...s, zeilen: "falsch" })).code).toBe("EXPORTSTAND_ABWEICHEND");
    const fg = await post(tL1, { aktion: "lohnexport-freigeben", ...s });
    expect(fg.status, fg.roh).toBe(200);
    const e1 = (await mandant(raum)).monatsabschluss[OKT];
    expect(e1.exportFreigabe).toMatchObject({ abdruck: s.abdruck, zeilen: s.zeilen, revision: 1, wer: { personId: "l1" } });
    expect(e1.verlauf.at(-1).art).toBe("lohnexport-freigabe");
    expect((await post(tL1, { aktion: "lohnexport-freigeben", ...s })).status).toBe(409);
    const selbst = await post(tL1, { aktion: "lohnexport", ...s, ...TROTZ });
    expect([selbst.status, selbst.code]).toEqual([409, "ZWEITE_FREIGABE_SELBST"]);
    const ex = await post(tL2, { aktion: "lohnexport", ...s, ...TROTZ });
    expect(ex.status, ex.roh).toBe(200);
    const e2 = (await mandant(raum)).monatsabschluss[OKT];
    expect(e2.lohnexport.freigabe).toMatchObject({ wer: { personId: "l1" } });
    expect(e2.lohnexport.wer.personId).toBe("l2");
  });

  it("Schalter an: Wiederöffnen verwirft die Freigabe — nach neuem Abschluss wieder 409", async () => {
    process.env.CENTRIC_LOHN_ZWEITE_FREIGABE = "true";
    const raum = "w9-freigabe-wieder";
    await raumMit(raum);
    const [tL1, tL2] = [await token("l1", raum), await token("l2", raum)];
    expect((await post(tL1, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    expect((await post(tL1, { aktion: "lohnexport-freigeben", ...(await stand(tL1)) })).status).toBe(200);
    expect((await post(tL1, { aktion: "wiederoeffnen", grund: "Nachtrag eines vergessenen Dienstes" })).status).toBe(200);
    expect((await mandant(raum)).monatsabschluss[OKT].exportFreigabe).toBeUndefined();
    expect((await post(tL1, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const ex = await post(tL2, { aktion: "lohnexport", ...(await stand(tL2)), ...TROTZ });
    expect([ex.status, ex.code]).toEqual([409, "ZWEITE_FREIGABE_FEHLT"]);
  });
});

/* W9-Lohn 5 Nachtrag (Koordination, §5 Ausnahmeweg): Gibt es im Betrieb nur EINE freigabeberechtigte Person (org.edit, nicht
   ausgetreten, nicht anonymisiert), bestätigt sie selbst — nur ausdrücklich, mit Begründung (20–500 Zeichen) und Vermerk
   „ohne zweite Freigabe“. Der Server zählt selbst; kein stilles Durchwinken. */
describe("W9-Lohn 5 Nachtrag: einzige freigabeberechtigte Person", { timeout: 180000 }, () => {
  const OKT = "2026-10";
  const TROTZ = { trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate ohne Zeitdaten vor dem Start" };
  const GRUND = "Kleinbetrieb, nur eine Leitung mit Freigaberecht vorhanden";
  const post = (t, rumpf) => anfrage("monatsabschluss", { token: t, rumpf: { monat: OKT, ...rumpf } });
  const stand = async (t) => {
    const FL = await import("../src/lib/fachlogik.js");
    return FL.lohnexportStand((await anfrage("bestand", { methode: "GET", token: t })).bestand.mandanten[0], OKT);
  };
  const mitL2 = (f) => { const m = betrieb(); m.personen = m.personen.map((p) => p.id === "l2" ? f(p) : p); return m; };
  const allein = async (raum, m) => {
    await raumMit(raum, m);
    const tL1 = await token("l1", raum);
    expect((await post(tL1, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    return { tL1, s: await stand(tL1) };
  };

  it("zwei Leitungen: der Ausnahmeweg gilt nicht (409), nichts bestätigt", async () => {
    process.env.CENTRIC_LOHN_ZWEITE_FREIGABE = "true";
    const raum = "w9-allein-zwei";
    const { tL1, s } = await allein(raum, betrieb());
    const r = await post(tL1, { aktion: "lohnexport", ...s, ...TROTZ, ohneZweiteFreigabe: true, ohneZweiteFreigabeGrund: GRUND });
    expect([r.status, r.code]).toEqual([409, "ZWEITE_FREIGABE_MOEGLICH"]);
    expect((await mandant(raum)).monatsabschluss[OKT].lohnexport).toBeUndefined();
  });

  /* Nachtrag W47 (Betreiberentscheidung 04.12.2026 Nr. 8): Der Ausnahmeweg gilt nur für gesetzliche Berichtigungen
     (Korrekturrevision mit Anlass „gesetzlich“, pruefungen/s7-nr8-lohnfreigabe.test.js) — beim ersten Export nie. Die
     bisherigen Prüfungen (Angabe genau true, Begründung, Zählung) bleiben davor; danach 409 statt 200, nichts bestätigt. */
  it("nur eine Leitung: ohne ausdrückliche Angabe weiter 409; Begründung zu kurz 422; mit Begründung 409 AUSNAHME_NUR_GESETZLICH (Nr. 8)", async () => {
    process.env.CENTRIC_LOHN_ZWEITE_FREIGABE = "true";
    const raum = "w9-allein-eine";
    const { tL1, s } = await allein(raum, mitL2((p) => ({ ...p, rolle: "planer" })));
    expect((await post(tL1, { aktion: "lohnexport", ...s, ...TROTZ })).code).toBe("ZWEITE_FREIGABE_FEHLT");
    expect((await post(tL1, { aktion: "lohnexport", ...s, ...TROTZ, ohneZweiteFreigabe: "true", ohneZweiteFreigabeGrund: GRUND })).code)
      .toBe("ZWEITE_FREIGABE_FEHLT");
    expect((await post(tL1, { aktion: "lohnexport", ...s, ...TROTZ, ohneZweiteFreigabe: true, ohneZweiteFreigabeGrund: "zu kurz" })).status).toBe(422);
    expect((await post(tL1, { aktion: "lohnexport", ...s, ...TROTZ, ohneZweiteFreigabe: true, ohneZweiteFreigabeGrund: "x".repeat(501) })).status).toBe(422);
    const nein = await post(tL1, { aktion: "lohnexport", ...s, ...TROTZ, ohneZweiteFreigabe: true, ohneZweiteFreigabeGrund: `  ${GRUND}  ` });
    expect([nein.status, nein.code], nein.roh).toEqual([409, "AUSNAHME_NUR_GESETZLICH"]);
    const e = (await mandant(raum)).monatsabschluss[OKT];
    expect(e.lohnexport).toBeUndefined();
    expect(e.verlauf.some((x) => x.art === "lohnexport")).toBe(false);
    const FL = await import("../src/lib/fachlogik.js");
    expect(FL.OHNE_ZWEITE_FREIGABE_TEXT).toBe("ohne zweite Freigabe");    // Vermerk alter Exporte bleibt lesbar
  });

  it("die zweite Leitung ist ausgetreten oder anonymisiert: auch dann beim ersten Export kein Ausnahmeweg (Nr. 8)", async () => {
    process.env.CENTRIC_LOHN_ZWEITE_FREIGABE = "true";
    for (const [raum, f] of [["w9-allein-aus", (p) => ({ ...p, austritt: "2025-12-31" })], ["w9-allein-anon", (p) => ({ ...p, anonym: true })]]) {
      const { tL1, s } = await allein(raum, mitL2(f));
      const nein = await post(tL1, { aktion: "lohnexport", ...s, ...TROTZ, ohneZweiteFreigabe: true, ohneZweiteFreigabeGrund: GRUND });
      expect([nein.status, nein.code], `${raum} ${nein.roh}`).toEqual([409, "AUSNAHME_NUR_GESETZLICH"]);
      expect((await mandant(raum)).monatsabschluss[OKT].lohnexport, raum).toBeUndefined();
    }
  });

  it("die einzige Person ist nicht die, die bestätigt (Planung mit org.edit gibt es nicht): 403 vor allem", async () => {
    process.env.CENTRIC_LOHN_ZWEITE_FREIGABE = "true";
    const raum = "w9-allein-planer";
    await allein(raum, mitL2((p) => ({ ...p, rolle: "planer" })));
    const tP = await token("p1", raum);
    expect((await post(tP, { aktion: "lohnexport", ...(await stand(tP)), ...TROTZ, ohneZweiteFreigabe: true, ohneZweiteFreigabeGrund: GRUND })).status).toBe(403);
  });

  it("W10 M-15: die Probe — l1 setzt per PUT den Austritt von l2 (403) und bestätigt dann ohne zweite Freigabe (409)", async () => {
    process.env.CENTRIC_LOHN_ZWEITE_FREIGABE = "true";
    const raum = "w9-allein-probe";
    const { tL1, s } = await allein(raum, betrieb());
    const g = await anfrage("bestand", { methode: "GET", token: tL1 });
    const b = JSON.parse(JSON.stringify(g.bestand));
    b.mandanten[0].personen = b.mandanten[0].personen.map((p) => (p.id === "l2" ? { ...p, austritt: "2026-10-01" } : p));
    const put = await anfrage("bestand", { methode: "PUT", token: tL1, rumpf: { bestand: b, etag: g.etag } });
    expect(put.status, put.roh).toBe(403);
    expect((await mandant(raum)).personen.find((p) => p.id === "l2").austritt).toBe(g.bestand.mandanten[0].personen.find((p) => p.id === "l2").austritt ?? null);
    const r = await post(tL1, { aktion: "lohnexport", ...s, ...TROTZ, ohneZweiteFreigabe: true, ohneZweiteFreigabeGrund: GRUND });
    expect([r.status, r.code]).toEqual([409, "ZWEITE_FREIGABE_MOEGLICH"]);
  });

  it("W10 M-15: gezählt wird gegen die Liste beim Abschluss — ein Austritt danach zählt nicht", async () => {
    process.env.CENTRIC_LOHN_ZWEITE_FREIGABE = "true";
    const raum = "w9-allein-danach";
    const { tL1, s } = await allein(raum, betrieb());
    const m = await mandant(raum);
    expect(m.monatsabschluss[OKT].freigabeBerechtigte).toEqual(["l1", "l2"]);
    /* Austritt auf anderem Weg (etwa durch den Betreiber) nach dem Abschluss */
    m.personen = m.personen.map((p) => (p.id === "l2" ? { ...p, austritt: "2026-10-01", anonym: true } : p));
    await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
    const r = await post(tL1, { aktion: "lohnexport", ...s, ...TROTZ, ohneZweiteFreigabe: true, ohneZweiteFreigabeGrund: GRUND });
    expect([r.status, r.code]).toEqual([409, "ZWEITE_FREIGABE_MOEGLICH"]);
  });

  it("W10 M-15: ohne festgehaltene Liste (Abschluss vor dem Schalter) kein Ausnahmeweg", async () => {
    const raum = "w9-allein-ohne-liste";
    const { tL1, s } = await allein(raum, mitL2((p) => ({ ...p, rolle: "planer" })));
    expect((await mandant(raum)).monatsabschluss[OKT].freigabeBerechtigte).toBeUndefined();
    process.env.CENTRIC_LOHN_ZWEITE_FREIGABE = "true";
    const r = await post(tL1, { aktion: "lohnexport", ...s, ...TROTZ, ohneZweiteFreigabe: true, ohneZweiteFreigabeGrund: GRUND });
    expect([r.status, r.code]).toEqual([409, "ZWEITE_FREIGABE_MOEGLICH"]);
  });

  it("W10 M-15: Rang (mit Schalter) — Austritt und Anonymisierung gleich- oder höherrangiger Personen nur von oben", async () => {
    const { pruefeRollenwechsel: roh } = await import("../server/lib/rollenvergabe.mjs");
    const pruefeRollenwechsel = (a, n, v) => roh(a, n, v, { rangStatus: true });
    const alt = [{ id: "l1", rolle: "leitung" }, { id: "l2", rolle: "leitung" }, { id: "p1", rolle: "planer" }, { id: "a1", rolle: "mitarbeiter" }];
    const mit = (id, f) => alt.map((p) => (p.id === id ? { ...p, ...f } : p));
    expect(pruefeRollenwechsel(alt, mit("l2", { austritt: "2026-10-01" }), "leitung").ok).toBe(false);
    expect(pruefeRollenwechsel(alt, mit("l2", { anonym: true }), "leitung").ok).toBe(false);
    expect(pruefeRollenwechsel(alt, mit("l1", { austritt: "2026-10-01" }), "leitung").ok).toBe(false);
    expect(pruefeRollenwechsel(alt, mit("l2", { austritt: "2026-10-01" }), "planer").ok).toBe(false);
    expect(pruefeRollenwechsel(alt, mit("p1", { austritt: "2026-10-01" }), "planer").ok).toBe(false);
    expect(pruefeRollenwechsel(alt, mit("p1", { austritt: "2026-10-01" }), "leitung").ok).toBe(true);
    expect(pruefeRollenwechsel(alt, mit("a1", { anonym: true }), "leitung").ok).toBe(true);
    expect(pruefeRollenwechsel(alt, mit("l2", { austritt: "2026-10-01" }), "betreiber").ok).toBe(true);
    expect(pruefeRollenwechsel(alt, mit("l2", { telefon: "0" }), "leitung").ok).toBe(true);
  });

  it("W10 M-15: Rang ohne Schalter — Personenpflege unverändert (Leitung trägt Co-Leitung aus, Antwort wie vorher)", async () => {
    const { pruefeRollenwechsel } = await import("../server/lib/rollenvergabe.mjs");
    const alt = [{ id: "l1", rolle: "leitung" }, { id: "l2", rolle: "leitung" }, { id: "p1", rolle: "planer" }];
    const mit = (id, f) => alt.map((p) => (p.id === id ? { ...p, ...f } : p));
    const ok = { ok: true, grund: null, person: null };
    for (const [id, f, v] of [["l2", { austritt: "2026-10-01" }, "leitung"], ["l2", { anonym: true }, "leitung"], ["l1", { austritt: "2026-10-01" }, "leitung"], ["p1", { austritt: "2026-10-01" }, "planer"]]) {
      expect(pruefeRollenwechsel(alt, mit(id, f), v)).toEqual(ok);
      expect(pruefeRollenwechsel(alt, mit(id, f), v, { rangStatus: false })).toEqual(ok);
    }
    /* Rollenänderungen prüft die Funktion ohne Schalter genau wie bisher */
    expect(pruefeRollenwechsel(alt, mit("l2", { rolle: "planer" }), "leitung").ok).toBe(false);
    expect(pruefeRollenwechsel(alt, mit("l2", { rolle: "planer" }), "leitung")).toEqual(pruefeRollenwechsel(alt, mit("l2", { rolle: "planer" }), "leitung", { rangStatus: true }));
    /* über HTTP: derselbe PUT wie in der Probe geht ohne Schalter durch */
    delete process.env.CENTRIC_LOHN_ZWEITE_FREIGABE;
    const raum = "w9-rang-dunkel";
    const { tL1 } = await allein(raum, betrieb());
    const g = await anfrage("bestand", { methode: "GET", token: tL1 });
    const b = JSON.parse(JSON.stringify(g.bestand));
    b.mandanten[0].personen = b.mandanten[0].personen.map((p) => (p.id === "l2" ? { ...p, austritt: "2026-10-01" } : p));
    const put = await anfrage("bestand", { methode: "PUT", token: tL1, rumpf: { bestand: b, etag: g.etag } });
    expect(put.status, put.roh).toBe(200);
    expect((await mandant(raum)).personen.find((p) => p.id === "l2").austritt).toBe("2026-10-01");
  });

  it("Schalter aus: die Angabe ändert nichts — kein Vermerk", async () => {
    const raum = "w9-allein-dunkel";
    const { tL1, s } = await allein(raum, mitL2((p) => ({ ...p, rolle: "planer" })));
    const ok = await post(tL1, { aktion: "lohnexport", ...s, ...TROTZ, ohneZweiteFreigabe: true, ohneZweiteFreigabeGrund: GRUND });
    expect(ok.status, ok.roh).toBe(200);
    const e = (await mandant(raum)).monatsabschluss[OKT];
    expect(e.lohnexport.ohneZweiteFreigabe).toBeUndefined();
    expect(e.verlauf.at(-1).ohneZweiteFreigabe).toBeUndefined();
  });
});

/* W10 L-33: Sonden für das Routeninventar — die Wege wörtlich. Ohne Sitzung 401 (Anmeldung vor jedem Weg); Schalter aus:
   mit Sitzung 404 vor der Rolle; an: unbekannte Rolle 403, Planung 403. */
describe("W10 L-33: Sonden /api/lohnarten und /api/zuschlagsbasis", { timeout: 120000 }, () => {
  const WEGE = [["/api/lohnarten", "CENTRIC_LOHNARTEN_EDITOR", { lohnarten: null }],
    ["/api/zuschlagsbasis", "CENTRIC_LOHN_ZUSCHLAGSBASIS", { zuschlagsbasis: {} }]];
  const roh = async (weg, token, rumpf) => {
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": "10.33.0.1" };
    if (token) kopf.authorization = `Bearer ${token}`;
    const a = await daten(new Request(`http://${WIRT}${weg}`, { method: "POST", headers: kopf, body: JSON.stringify(rumpf) }), {});
    return a.status;
  };
  it("Schalter aus: mit Sitzung 404, ohne Sitzung 401", async () => {
    const raum = "w9-sonde-aus";
    await raumMit(raum);
    const tL = await token("l1", raum);
    for (const [weg, , rumpf] of WEGE) {
      expect(await roh(weg, tL, rumpf), weg).toBe(404);
      expect(await roh(weg, null, rumpf), weg).toBe(401);
    }
  });
  it("Schalter an: ohne Sitzung 401, unbekannte Rolle 403, Planung 403", async () => {
    const raum = "w9-sonde-an";
    await raumMit(raum);
    const tP = await token("p1", raum);
    const tG = (await sitzungAnlegen({ bestand: raum, name: "Gast", rolle: "gast", person: null, betrieb: 0, mandantId: "m1", einheit: null }, 3600 * 1000)).token;
    for (const [weg, schalter, rumpf] of WEGE) {
      process.env[schalter] = "true";
      expect(await roh(weg, null, rumpf), weg).toBe(401);
      expect(await roh(weg, tG, rumpf), weg).toBe(403);
      expect(await roh(weg, tP, rumpf), weg).toBe(403);
    }
  });
});

/* W9-Lohn 6: Storno und Neubuchung als Exportform des Korrekturexports, zusätzlich zur Differenzkorrektur — dunkel hinter
   CENTRIC_LOHN_STORNO. Gewählt bei korrektur-beginnen (exportform). Je Person mit Netto-Differenz: alle Zeilen der
   exportierten Revision negiert (Storno) und alle Zeilen des neuen Stands (Neubuchung). Ohne Netto-Differenz keine Zeile.
   Keine DATEV-Vorgabe — nur die Form der Zeilen; die Netto-Summe je Person und Lohnart ist dieselbe wie bei der Differenz. */
describe("W9-Lohn 6: Storno und Neubuchung", { timeout: 240000 }, () => {
  const OKT = "2026-10";
  const TROTZ = { trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate ohne Zeitdaten vor dem Start" };
  const BEGINN = { aktion: "korrektur-beginnen", anlass: "fehler", grund: "Samstagsdienst war nicht geleistet" };
  const post = (t, rumpf) => anfrage("monatsabschluss", { token: t, rumpf: { monat: OKT, ...rumpf } });
  const sicht = async (t) => (await anfrage("bestand", { methode: "GET", token: t })).bestand.mandanten[0];
  const r2 = (x) => Math.round(x * 100) / 100;
  /** Abschließen und den ersten Export bestätigen; liefert die Tokens und die exportierten Zeilen von R1. */
  const exportiert = async (raum) => {
    await raumMit(raum);
    const [tL1, tL2] = [await token("l1", raum), await token("l2", raum)];
    expect((await post(tL1, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const FL = await import("../src/lib/fachlogik.js");
    const ex = await post(tL1, { aktion: "lohnexport", ...FL.lohnexportStand(await sicht(tL1), OKT), ...TROTZ });
    expect(ex.status, ex.roh).toBe(200);
    const MA = await import("../server/lib/monatsabschluss.mjs");
    return { tL1, tL2, FL, MA, r1: MA.exportZeilenFuer(await mandant(raum), OKT).zeilen };
  };
  /** a1 hat den Samstagsdienst am 31.10. nicht geleistet (PUT der Leitung, die begonnen hat). */
  const istAendern = async (t) => {
    const g = await anfrage("bestand", { methode: "GET", token: t });
    const b = JSON.parse(JSON.stringify(g.bestand));
    delete b.mandanten[0].abweichungen["a1|2026-10-31"];
    delete b.mandanten[0].erfassung["a1|2026-10-31"];
    const put = await anfrage("bestand", { methode: "PUT", token: t, rumpf: { bestand: b, etag: g.etag } });
    expect(put.status, put.roh).toBe(200);
  };
  const freigebenUndSchliessen = async (tL1, tL2) => {
    const v = await post(tL2, { aktion: "korrektur-freigeben" });
    expect(v.code, v.roh).toBe("KORREKTUR_DIFFERENZ_FEHLT");
    expect((await post(tL2, { aktion: "korrektur-freigeben", differenz: v.differenz.abdruck })).status).toBe(200);
    const z = await post(tL1, { aktion: "abschliessen", trotzPrueffaellen: true });
    expect(z.status, z.roh).toBe(200);
    return v.differenz;
  };

  it("Schalter: nur genau „true“; RELEASE-SCHALTER, Betriebshandbuch, .env.example; GET meldet ihn", async () => {
    const { stornoAn, lohnSchalterFuer } = await import("../server/lib/schalter.mjs");
    for (const w of [undefined, "", "1", "TRUE"]) {
      if (w === undefined) delete process.env.CENTRIC_LOHN_STORNO; else process.env.CENTRIC_LOHN_STORNO = w;
      expect(stornoAn(), String(w)).toBe(false);
    }
    process.env.CENTRIC_LOHN_STORNO = "true";
    expect(lohnSchalterFuer("leitung")).toMatchObject({ storno: true });
    const { readFileSync } = await import("node:fs");
    const j = JSON.parse(readFileSync(new URL("../docs/acc45/RELEASE-SCHALTER.json", import.meta.url), "utf8"));
    expect(j.variablen.CENTRIC_LOHN_STORNO.klasse).toBe("schalter-aus");
    expect(readFileSync(new URL("../docs/BETRIEBSHANDBUCH.md", import.meta.url), "utf8")).toContain("`CENTRIC_LOHN_STORNO`");
    expect(readFileSync(new URL("../.env.example", import.meta.url), "utf8")).toContain("# CENTRIC_LOHN_STORNO=true");
  });

  it("Schalter aus: exportform storno 422, unbekannte Form 422, nichts begonnen; differenz geht wie bisher", async () => {
    const raum = "w9-storno-aus";
    const { tL1 } = await exportiert(raum);
    expect((await post(tL1, { ...BEGINN, exportform: "storno" })).status).toBe(422);
    expect((await post(tL1, { ...BEGINN, exportform: "irgendwas" })).status).toBe(422);
    expect((await mandant(raum)).monatsabschluss[OKT].abgeschlossen).toBe(true);
    const b = await post(tL1, { ...BEGINN, exportform: "differenz" });
    expect(b.status, b.roh).toBe(200);
    expect((await mandant(raum)).monatsabschluss[OKT].korrektur.exportform).toBeUndefined();
  });

  it("Schalter an: Storno aller R1-Zeilen der betroffenen Person, Neubuchung ihres neuen Stands; netto wie die Differenz; bestätigbar", async () => {
    process.env.CENTRIC_LOHN_STORNO = "true";
    const raum = "w9-storno-an";
    const { tL1, tL2, FL, MA, r1 } = await exportiert(raum);
    const b = await post(tL1, { ...BEGINN, exportform: "storno" });
    expect(b.status, b.roh).toBe(200);
    expect((await mandant(raum)).monatsabschluss[OKT].korrektur.exportform).toBe("storno");
    await istAendern(tL1);
    const differenz = await freigebenUndSchliessen(tL1, tL2);
    const m = await mandant(raum);
    const zeilen = MA.exportZeilenFuer(m, OKT).zeilen;
    expect(differenz.abdruck).toBe(MA.datevZeilenAbdruck(zeilen));      // die Freigabe sieht genau die auszugebenden Zeilen
    expect(zeilen.length).toBeGreaterThan(0);
    expect(new Set(zeilen.map((z) => z.personalnummer))).toEqual(new Set(["P4"]));   // nur a1
    const storno = zeilen.filter((z) => /^Storno R2 zu R1: /.test(z.bezeichnung));
    const neu = zeilen.filter((z) => /^Neubuchung R2: /.test(z.bezeichnung));
    expect(storno.length + neu.length).toBe(zeilen.length);
    const r1a1 = r1.filter((z) => z.personalnummer === "P4");
    expect(storno.map((z) => [z.lohnart, z.stunden]).sort()).toEqual(r1a1.map((z) => [z.lohnart, r2(-z.stunden)]).sort());
    const vollA1 = F.datevAusFreeze(m, OKT).filter((z) => z.personalnummer === "P4");
    expect(neu.map((z) => [z.lohnart, z.stunden]).sort()).toEqual(vollA1.map((z) => [z.lohnart, z.stunden]).sort());
    /* netto je Lohnart wie die Differenzform */
    const netto = (xs) => { const n = {}; for (const z of xs) n[z.lohnart] = r2((n[z.lohnart] || 0) + z.stunden); return Object.fromEntries(Object.entries(n).filter(([, v]) => Math.abs(v) >= 0.01)); };
    const diffForm = netto(vollA1.map((z) => ({ ...z })).concat(r1a1.map((z) => ({ ...z, stunden: -z.stunden }))));
    expect(netto(zeilen)).toEqual(diffForm);
    /* Korrekturexport bestätigen: dieselben Zeilen, die Oberfläche rechnet sie mit derselben Funktion */
    const s = await sicht(tL1);
    expect(FL.datevSaetze(s, OKT).map((z) => z.bezeichnung).sort()).toEqual(zeilen.map((z) => z.bezeichnung).sort());
    const ex2 = await post(tL1, { aktion: "lohnexport", ...FL.lohnexportStand(s, OKT), ...TROTZ });
    expect(ex2.status, ex2.roh).toBe(200);
    expect((await mandant(raum)).monatsabschluss[OKT].lohnexport).toMatchObject({ revision: 2, korrekturZu: 1, exportform: "storno" });
  });

  it("Schalter an, Storno ohne Netto-Differenz: keine Zeile, Abschluss ohne Freigabe", async () => {
    process.env.CENTRIC_LOHN_STORNO = "true";
    const raum = "w9-storno-leer";
    const { tL1, MA } = await exportiert(raum);
    expect((await post(tL1, { ...BEGINN, exportform: "storno" })).status).toBe(200);
    const z = await post(tL1, { aktion: "abschliessen", trotzPrueffaellen: true });
    expect(z.status, z.roh).toBe(200);
    expect(MA.exportZeilenFuer(await mandant(raum), OKT).zeilen).toEqual([]);
  });

  /* W10 L-39 / I-s / I-t */
  const aendern = async (t, f) => {
    const g = await anfrage("bestand", { methode: "GET", token: t });
    const b = JSON.parse(JSON.stringify(g.bestand));
    f(b.mandanten[0]);
    const put = await anfrage("bestand", { methode: "PUT", token: t, rumpf: { bestand: b, etag: g.etag } });
    expect(put.status, put.roh).toBe(200);
  };
  const nettoJe = (xs) => { const n = {}; for (const z of xs) { const k = `${z.personalnummer}|${z.lohnart}`; n[k] = r2((n[k] || 0) + z.stunden); }
    return Object.fromEntries(Object.entries(n).filter(([, v]) => Math.abs(v) >= 0.01)); };
  const bestaetigen = async (t, FL) => {
    const s = await sicht(t);
    const ex = await post(t, { aktion: "lohnexport", ...FL.lohnexportStand(s, OKT), ...TROTZ });
    expect(ex.status, ex.roh).toBe(200);
  };

  it("L-39: Person nur in einer Revision (P5 → P5X) — netto beider Formen gleich; Storno trägt P5, Neubuchung P5X", async () => {
    process.env.CENTRIC_LOHN_STORNO = "true";
    const je = {};
    for (const form of ["differenz", "storno"]) {
      const raum = `w9-storno-p5x-${form}`;
      const { tL1, tL2, MA, r1 } = await exportiert(raum);
      expect((await post(tL1, { ...BEGINN, exportform: form })).status).toBe(200);
      await aendern(tL1, (m) => { m.personen = m.personen.map((p) => (p.id === "a2" ? { ...p, personalnummer: "P5X" } : p)); });
      await freigebenUndSchliessen(tL1, tL2);
      const zeilen = MA.exportZeilenFuer(await mandant(raum), OKT).zeilen;
      je[form] = { zeilen, r1 };
    }
    const { zeilen: st, r1 } = je.storno;
    expect(nettoJe(st)).toEqual(nettoJe(je.differenz.zeilen));
    const r1p5 = r1.filter((z) => z.personalnummer === "P5");
    expect(r1p5.length).toBeGreaterThan(0);
    expect(st.filter((z) => z.personalnummer === "P5").every((z) => /^Storno R2 zu R1: /.test(z.bezeichnung))).toBe(true);
    expect(st.filter((z) => z.personalnummer === "P5").map((z) => [z.lohnart, z.stunden]).sort()).toEqual(r1p5.map((z) => [z.lohnart, r2(-z.stunden)]).sort());
    const p5x = st.filter((z) => z.personalnummer === "P5X");
    expect(p5x.length).toBe(r1p5.length);
    expect(p5x.every((z) => /^Neubuchung R2: /.test(z.bezeichnung))).toBe(true);
    expect(st.some((z) => z.personalnummer === "P4")).toBe(false);
  });

  it("L-39: Formwechsel R2 Storno → R3 Differenz; I-s: exportform in korrektur-beginn und lohnexport", async () => {
    process.env.CENTRIC_LOHN_STORNO = "true";
    const raum = "w9-storno-formwechsel";
    const { tL1, tL2, FL, MA } = await exportiert(raum);
    expect((await post(tL1, { ...BEGINN, exportform: "storno" })).status).toBe(200);
    await istAendern(tL1);
    await freigebenUndSchliessen(tL1, tL2);
    await bestaetigen(tL1, FL);
    const nachR2 = await mandant(raum);
    const r2voll = F.datevAusFreeze(nachR2, OKT).filter((z) => z.personalnummer === "P4");
    let v = nachR2.monatsabschluss[OKT].verlauf;
    expect(v.filter((x) => x.art === "korrektur-beginn").at(-1).exportform).toBe("storno");
    expect(v.filter((x) => x.art === "lohnexport").at(-1)).toMatchObject({ revision: 2, exportform: "storno" });
    expect(v.filter((x) => x.art === "lohnexport")[0].exportform).toBeUndefined();
    /* R3 als Differenz: Basis ist der volle Stand von R2, nicht die Storno-Zeilen */
    expect((await post(tL1, { ...BEGINN, exportform: "differenz" })).status).toBe(200);
    await aendern(tL1, (m) => { delete m.abweichungen["a1|2026-10-18"]; delete m.erfassung["a1|2026-10-18"]; });
    await freigebenUndSchliessen(tL1, tL2);
    const m = await mandant(raum);
    const ex = MA.exportZeilenFuer(m, OKT);
    expect(ex).toMatchObject({ revision: 3, korrekturZu: 2 });
    expect(ex.exportform).toBeUndefined();
    expect(ex.zeilen.length).toBeGreaterThan(0);
    expect(ex.zeilen.every((z) => /^Korrektur R3 zu R2: /.test(z.bezeichnung))).toBe(true);
    const r3voll = F.datevAusFreeze(m, OKT).filter((z) => z.personalnummer === "P4");
    expect(nettoJe(ex.zeilen)).toEqual(nettoJe(r3voll.concat(r2voll.map((z) => ({ ...z, stunden: -z.stunden })))));
    await bestaetigen(tL1, FL);
    v = (await mandant(raum)).monatsabschluss[OKT].verlauf;
    expect(v.filter((x) => x.art === "korrektur-beginn").at(-1).exportform).toBe("differenz");
    expect(v.filter((x) => x.art === "lohnexport").at(-1)).toMatchObject({ revision: 3, exportform: "differenz" });
    expect((await mandant(raum)).monatsabschluss[OKT].lohnexport.exportform).toBeUndefined();
  });

  it("L-39: Wiederöffnen innerhalb einer Storno-Revision — Form bleibt, Freigabe neu, gleiche Zeilen", async () => {
    process.env.CENTRIC_LOHN_STORNO = "true";
    const raum = "w9-storno-wieder";
    const { tL1, tL2, MA } = await exportiert(raum);
    expect((await post(tL1, { ...BEGINN, exportform: "storno" })).status).toBe(200);
    await istAendern(tL1);
    await freigebenUndSchliessen(tL1, tL2);
    const vorher = MA.exportZeilenFuer(await mandant(raum), OKT);
    expect(vorher.exportform).toBe("storno");
    expect((await post(tL1, { aktion: "wiederoeffnen", grund: "Nachtrag eines vergessenen Dienstes" })).status).toBe(200);
    const offen = (await mandant(raum)).monatsabschluss[OKT];
    expect(offen.korrektur).toMatchObject({ offen: true, exportform: "storno", freigabe: null });
    /* ohne neue Freigabe kein Abschluss */
    expect((await post(tL1, { aktion: "abschliessen", trotzPrueffaellen: true })).status).not.toBe(200);
    await freigebenUndSchliessen(tL1, tL2);
    const nachher = MA.exportZeilenFuer(await mandant(raum), OKT);
    expect(nachher).toEqual(vorher);
  });

  it("L-39: Schalter geht während der Storno-Revision aus — die begonnene Revision behält ihre Form", async () => {
    process.env.CENTRIC_LOHN_STORNO = "true";
    const raum = "w9-storno-aus-mitten";
    const { tL1, tL2, FL, MA } = await exportiert(raum);
    expect((await post(tL1, { ...BEGINN, exportform: "storno" })).status).toBe(200);
    delete process.env.CENTRIC_LOHN_STORNO;
    await istAendern(tL1);
    await freigebenUndSchliessen(tL1, tL2);
    const ex = MA.exportZeilenFuer(await mandant(raum), OKT);
    expect(ex.exportform).toBe("storno");
    expect(ex.zeilen.some((z) => /^Storno R2 zu R1: /.test(z.bezeichnung))).toBe(true);
    await bestaetigen(tL1, FL);
    const e = (await mandant(raum)).monatsabschluss[OKT];
    expect(e.lohnexport).toMatchObject({ revision: 2, exportform: "storno" });
    /* eine neue Revision kann ohne Schalter nur die Differenz sein */
    expect((await post(tL1, { ...BEGINN, exportform: "storno" })).status).toBe(422);
  });

  it("I-t: Betriebshandbuch nennt die heutigen Namen auf Storno-Zeilen", async () => {
    const { readFileSync } = await import("node:fs");
    const z = readFileSync(new URL("../docs/BETRIEBSHANDBUCH.md", import.meta.url), "utf8").split("\n").find((x) => x.includes("`CENTRIC_LOHN_STORNO`"));
    expect(z).toMatch(/Storno-Zeilen tragen die heutigen Namen/);
  });
});

/* W9-Lohn 7: Folgemonate kennzeichnen, deren Kontostand durch eine spätere Korrektur eines früheren Monats veraltet ist —
   dunkel hinter CENTRIC_LOHN_FOLGEMONATE. Schließt eine Korrekturrevision von M mit lohnrelevanter Differenz, bekommen die
   schon exportierten Monate nach M im selben Kalenderjahr (das Konto rechnet ab Januar) mit Mehrarbeit als Kontostand den
   Vermerk `kontoVeraltet` (durch M, Revision, wann). Zuwachs-Monate nicht (Ist − Soll des Monats hängt nicht an M).
   Eine eigene Korrektur des Folgemonats rechnet das Konto neu und nimmt den Vermerk weg. Nichts wird still umgerechnet. */
describe("W9-Lohn 7: veraltete Folgemonate", { timeout: 300000 }, () => {
  const OKT = "2026-10", NOV = "2026-11";
  /* November muss vergangen sein, damit er sich abschließen lässt. */
  beforeEach(() => { vi.setSystemTime(new Date("2026-12-05T09:00:00Z")); });
  afterEach(() => { vi.setSystemTime(new Date(JETZT)); });
  const TROTZ = { trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate ohne Zeitdaten vor dem Start" };
  const post = (t, monat, rumpf) => anfrage("monatsabschluss", { token: t, rumpf: { monat, ...rumpf } });
  const sicht = async (t) => (await anfrage("bestand", { methode: "GET", token: t })).bestand.mandanten[0];
  const zuUndExport = async (t, monat) => {
    expect((await post(t, monat, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const FL = await import("../src/lib/fachlogik.js");
    const ex = await post(t, monat, { aktion: "lohnexport", ...FL.lohnexportStand(await sicht(t), monat), ...TROTZ });
    expect(ex.status, ex.roh).toBe(200);
  };
  /** Oktober und November exportiert, dann Oktober korrigiert (a1 hat den 31.10. nicht gearbeitet). */
  /** a1 führt ein Stundenkonto (Übertrag), damit der November eine Zeile 1200 (Kontostand) hat. */
  const mitKonto = (m = betrieb()) => { m.personen = m.personen.map((p) => (p.id === "a1" ? { ...p, wochenstunden: 2, stundenuebertrag: 50 } : p)); return m; };
  const ablauf = async (raum, m = mitKonto()) => {
    await raumMit(raum, m);
    const [tL1, tL2] = [await token("l1", raum), await token("l2", raum)];
    await zuUndExport(tL1, OKT);
    await zuUndExport(tL1, NOV);
    expect((await post(tL1, OKT, { aktion: "korrektur-beginnen", anlass: "fehler", grund: "Samstagsdienst war nicht geleistet" })).status).toBe(200);
    const g = await anfrage("bestand", { methode: "GET", token: tL1 });
    const b = JSON.parse(JSON.stringify(g.bestand));
    delete b.mandanten[0].abweichungen["a1|2026-10-31"];
    delete b.mandanten[0].erfassung["a1|2026-10-31"];
    expect((await anfrage("bestand", { methode: "PUT", token: tL1, rumpf: { bestand: b, etag: g.etag } })).status).toBe(200);
    const v = await post(tL2, OKT, { aktion: "korrektur-freigeben" });
    expect((await post(tL2, OKT, { aktion: "korrektur-freigeben", differenz: v.differenz.abdruck })).status).toBe(200);
    const z = await post(tL1, OKT, { aktion: "abschliessen", trotzPrueffaellen: true });
    expect(z.status, z.roh).toBe(200);
    return { tL1, tL2 };
  };

  it("Schalter: nur genau „true“; RELEASE-SCHALTER, Betriebshandbuch, .env.example", async () => {
    const { folgemonateAn } = await import("../server/lib/schalter.mjs");
    for (const w of [undefined, "", "1", "TRUE"]) {
      if (w === undefined) delete process.env.CENTRIC_LOHN_FOLGEMONATE; else process.env.CENTRIC_LOHN_FOLGEMONATE = w;
      expect(folgemonateAn(), String(w)).toBe(false);
    }
    const { readFileSync } = await import("node:fs");
    const j = JSON.parse(readFileSync(new URL("../docs/acc45/RELEASE-SCHALTER.json", import.meta.url), "utf8"));
    expect(j.variablen.CENTRIC_LOHN_FOLGEMONATE.klasse).toBe("schalter-aus");
    expect(readFileSync(new URL("../docs/BETRIEBSHANDBUCH.md", import.meta.url), "utf8")).toContain("`CENTRIC_LOHN_FOLGEMONATE`");
    expect(readFileSync(new URL("../.env.example", import.meta.url), "utf8")).toContain("# CENTRIC_LOHN_FOLGEMONATE=true");
  });

  it("Schalter aus: kein Vermerk (wie bisher)", async () => {
    const raum = "w9-folge-aus";
    await ablauf(raum);
    expect((await mandant(raum)).monatsabschluss[NOV].kontoVeraltet).toBeUndefined();
  });

  it("Schalter an: November gekennzeichnet; Übersicht, Blatt und Lohnausgabe nennen es; eigene Korrektur nimmt es weg", async () => {
    process.env.CENTRIC_LOHN_FOLGEMONATE = "true";
    const raum = "w9-folge-an";
    const { tL1, tL2 } = await ablauf(raum);
    const m = await mandant(raum);
    expect(m.monatsabschluss[NOV].kontoVeraltet).toEqual([expect.objectContaining({ durch: OKT, revision: 2 })]);
    expect(m.monatsabschluss[OKT].kontoVeraltet).toBeUndefined();
    const MA = await import("../server/lib/monatsabschluss.mjs");
    expect(MA.veralteteFolgemonate(m)).toEqual([{ monat: NOV, durch: [expect.objectContaining({ durch: OKT, revision: 2 })] }]);
    const FL = await import("../src/lib/fachlogik.js");
    expect(FL.lohnausgabeText(await sicht(tL1), NOV)).toContain("Kontostand veraltet");
    expect(FL.lohnausgabeText(await sicht(tL1), OKT)).not.toContain("Kontostand veraltet");
    const k1 = MA.exportZeilenFuer(m, NOV).zeilen.find((z) => z.personalnummer === "P4" && z.lohnart === "1200");
    expect(k1, "November R1 mit Kontostand").toBeTruthy();
    /* Die Korrektur des Novembers rechnet das Konto neu (Differenz in 1200, zweite Person) — der Vermerk entfällt. */
    expect((await post(tL1, NOV, { aktion: "korrektur-beginnen", anlass: "fehler", grund: "Konto nach Oktober-Korrektur neu rechnen" })).status).toBe(200);
    const v = await post(tL2, NOV, { aktion: "korrektur-freigeben" });
    expect(v.code, v.roh).toBe("KORREKTUR_DIFFERENZ_FEHLT");
    expect((await post(tL2, NOV, { aktion: "korrektur-freigeben", differenz: v.differenz.abdruck })).status).toBe(200);
    const z = await post(tL1, NOV, { aktion: "abschliessen", trotzPrueffaellen: true });
    expect(z.status, z.roh).toBe(200);
    const n = await mandant(raum);
    expect(MA.exportZeilenFuer(n, NOV).zeilen.some((x) => x.personalnummer === "P4" && x.lohnart === "1200")).toBe(true);
    expect(n.monatsabschluss[NOV].verlauf.some((x) => x.art === "konto-neu-gerechnet")).toBe(true);
    expect(n.monatsabschluss[NOV].kontoVeraltet).toBeUndefined();
    expect(n.monatsabschluss[NOV].verlauf.some((x) => x.art === "konto-veraltet")).toBe(true);
    expect(MA.veralteteFolgemonate(n)).toEqual([]);
  });

  it("Oberfläche: Monatsabschluss zeigt den Vermerk aus dem Serverstand", async () => {
    const { readFileSync } = await import("node:fs");
    const q = readFileSync(new URL("../src/ansichten/monatsabschluss.jsx", import.meta.url), "utf8");
    expect(q).toMatch(/data-vermerk="konto-veraltet"/);
    expect(q).toMatch(/KONTO_VERALTET_TEXT/);
  });

  it("Dezember-Korrektur mit Kontodifferenz: Hinweis „Übertrag ins Folgejahr prüfen (Δ … h)“, nicht sperrend; ohne Schalter keiner", async () => {
    const DEZ = "2026-12";
    vi.setSystemTime(new Date("2027-01-10T09:00:00Z"));
    const dezember = () => {
      const m = mitKonto();
      /* Übertrag so hoch, dass das Konto zum Dezemberende trotz offener Vormonate (nur Soll) positiv ist — Zeile 1200 */
      m.personen = m.personen.map((p) => (p.id === "a1" ? { ...p, stundenuebertrag: 200 } : p));
      m.abweichungen = {}; m.erfassung = {};
      for (const id of ["a1", "a2"]) for (const t of ["07", "08", "09", "10", "12"]) {
        m.abweichungen[`${id}|${DEZ}-${t}`] = "F";
        m.erfassung[`${id}|${DEZ}-${t}`] = { start: null, ende: null, bestaetigt: true, grund: "" };
      }
      return m;
    };
    const lauf = async (raum) => {
      await raumMit(raum, dezember());
      const [tL1, tL2] = [await token("l1", raum), await token("l2", raum)];
      await zuUndExport(tL1, DEZ);
      expect((await post(tL1, DEZ, { aktion: "korrektur-beginnen", anlass: "fehler", grund: "Samstagsdienst am 12.12. war nicht geleistet" })).status).toBe(200);
      const g = await anfrage("bestand", { methode: "GET", token: tL1 });
      const b = JSON.parse(JSON.stringify(g.bestand));
      delete b.mandanten[0].abweichungen[`a1|${DEZ}-12`];
      delete b.mandanten[0].erfassung[`a1|${DEZ}-12`];
      expect((await anfrage("bestand", { methode: "PUT", token: tL1, rumpf: { bestand: b, etag: g.etag } })).status).toBe(200);
      const v = await post(tL2, DEZ, { aktion: "korrektur-freigeben" });
      expect(v.code, v.roh).toBe("KORREKTUR_DIFFERENZ_FEHLT");
      expect((await post(tL2, DEZ, { aktion: "korrektur-freigeben", differenz: v.differenz.abdruck })).status).toBe(200);
      const z = await post(tL1, DEZ, { aktion: "abschliessen", trotzPrueffaellen: true });
      expect(z.status, z.roh).toBe(200);
      return z;
    };
    const aus = await lauf("w9-folge-dez-aus");
    expect(aus.hinweise).toBeUndefined();
    expect(aus.ereignis.uebertragFolgejahr).toBeUndefined();
    process.env.CENTRIC_LOHN_FOLGEMONATE = "true";
    const an = await lauf("w9-folge-dez-an");
    expect(an.hinweise).toEqual([expect.stringMatching(/\(P4\): Übertrag ins Folgejahr prüfen \(Δ -7,5 h\)$/)]);
    expect(an.ereignis.uebertragFolgejahr).toEqual({ n: 1, summe: -7.5 });
    expect((await mandant("w9-folge-dez-an")).monatsabschluss[DEZ].abgeschlossen).toBe(true);
  });

  it("S7: Oktober-Korrektur ändert nur das (negative) Konto, keine Lohnzeile — der exportierte November ist trotzdem veraltet", async () => {
    process.env.CENTRIC_LOHN_FOLGEMONATE = "true";
    /* a1 ohne Übertrag: Konto Ende Oktober negativ (keine Zeile 1200), November mit vielen Diensten positiv (Zeile 1200). */
    const m = mitKonto();
    m.personen = m.personen.map((p) => (p.id === "a1" ? { ...p, stundenuebertrag: 0 } : p));
    for (const t of ["02", "03", "04", "05", "06", "09", "10", "11", "12", "13", "16", "17"]) {
      m.abweichungen[`a1|${NOV}-${t}`] = "F";
      m.erfassung[`a1|${NOV}-${t}`] = { start: null, ende: null, bestaetigt: true, grund: "" };
    }
    const raum = "s7-folge-konto";
    await raumMit(raum, m);
    const [tL1] = [await token("l1", raum)];
    await zuUndExport(tL1, OKT);
    await zuUndExport(tL1, NOV);
    const MA = await import("../server/lib/monatsabschluss.mjs");
    const vor = await mandant(raum);
    expect(MA.exportZeilenFuer(vor, OKT).zeilen.some((z) => z.personalnummer === "P4" && z.lohnart === "1200"), "Oktober ohne 1200").toBe(false);
    const nov1200 = MA.exportZeilenFuer(vor, NOV).zeilen.find((z) => z.personalnummer === "P4" && z.lohnart === "1200");
    expect(nov1200, "November mit 1200").toBeTruthy();
    /* Korrektur: a1 hat am Dienstag, 06.10., nicht gearbeitet (kein Zuschlag) — nur das Konto sinkt. */
    expect((await post(tL1, OKT, { aktion: "korrektur-beginnen", anlass: "fehler", grund: "Dienst am 06.10. war nicht geleistet" })).status).toBe(200);
    const g = await anfrage("bestand", { methode: "GET", token: tL1 });
    const b = JSON.parse(JSON.stringify(g.bestand));
    delete b.mandanten[0].abweichungen["a1|2026-10-06"];
    delete b.mandanten[0].erfassung["a1|2026-10-06"];
    expect((await anfrage("bestand", { methode: "PUT", token: tL1, rumpf: { bestand: b, etag: g.etag } })).status).toBe(200);
    const z = await post(tL1, OKT, { aktion: "abschliessen", trotzPrueffaellen: true });
    expect(z.status, z.roh).toBe(200);
    expect(z.ereignis.differenz.n, "keine Lohnzeile geändert, keine Freigabe nötig").toBe(0);
    const n = await mandant(raum);
    expect(n.monatsabschluss[NOV].kontoVeraltet).toEqual([expect.objectContaining({ durch: OKT, revision: 2 })]);
    expect(MA.veralteteFolgemonate(n).map((x) => x.monat)).toEqual([NOV]);
    /* Der bestätigte November-Export bleibt unverändert (nur gekennzeichnet). */
    expect(n.monatsabschluss[NOV].lohnexport).toEqual(vor.monatsabschluss[NOV].lohnexport);
  });

  it("S7: Korrektur ohne Kontoänderung und ohne Lohnzeile — kein Vermerk am November", async () => {
    process.env.CENTRIC_LOHN_FOLGEMONATE = "true";
    const raum = "s7-folge-nichts";
    await raumMit(raum, mitKonto());
    const tL1 = await token("l1", raum);
    await zuUndExport(tL1, OKT);
    await zuUndExport(tL1, NOV);
    expect((await post(tL1, OKT, { aktion: "korrektur-beginnen", anlass: "sonstiges", grund: "Nur prüfen, keine Änderung" })).status).toBe(200);
    const z = await post(tL1, OKT, { aktion: "abschliessen", trotzPrueffaellen: true });
    expect(z.status, z.roh).toBe(200);
    expect(z.ereignis.differenz.n).toBe(0);
    expect((await mandant(raum)).monatsabschluss[NOV].kontoVeraltet).toBeUndefined();
  });

  it("Schalter an, November mit Mehrarbeit als Zuwachs: kein Vermerk (Ist − Soll hängt nicht am Oktober)", async () => {
    process.env.CENTRIC_LOHN_FOLGEMONATE = "true";
    process.env.CENTRIC_LOHN_MEHRARBEIT_WAHL = "true";
    const m = mitKonto();
    m.lohnarten = voll({ mehrarbeit: { form: "zuwachs" } });
    const raum = "w9-folge-zuwachs";
    await ablauf(raum, m);
    expect((await mandant(raum)).monatsabschluss[NOV].kontoVeraltet).toBeUndefined();
  });
});

/* W9-Lohn 8: Nicht reproduzierbare Zeilen → dokumentierter Klärungsvorgang, keine erfundenen Werte — dunkel hinter
   CENTRIC_LOHN_KLAERUNG. Der Server stellt die Anlässe selbst fest (Freeze nicht reproduzierbar, bestätigter Export weicht
   ab, Zeilen fehlen); die Leitung eröffnet, vermerkt und schließt den Vorgang mit Text. Freeze, Zeilen und Export bleiben
   unberührt. */
describe("W9-Lohn 8: Klärungsvorgang", { timeout: 240000 }, () => {
  const OKT = "2026-10";
  const TROTZ = { trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate ohne Zeitdaten vor dem Start" };
  const post = (t, rumpf) => anfrage("monatsabschluss", { token: t, rumpf: { monat: OKT, ...rumpf } });
  const GRUND = "Bestätigte Lohnzeilen lassen sich heute nicht mehr erzeugen";
  const exportiert = async (raum) => {
    const m = betrieb();
    m.personen = m.personen.map((p) => (p.id === "a1" || p.id === "a2" ? { ...p, stundenuebertrag: 0 } : p));
    await raumMit(raum, m);
    const tL1 = await token("l1", raum);
    expect((await post(tL1, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const FL = await import("../src/lib/fachlogik.js");
    const s = (await anfrage("bestand", { methode: "GET", token: tL1 })).bestand.mandanten[0];
    const ex = await post(tL1, { aktion: "lohnexport", ...FL.lohnexportStand(s, OKT), ...TROTZ });
    expect(ex.status, ex.roh).toBe(200);
    return { tL1, FL, MA: await import("../server/lib/monatsabschluss.mjs") };
  };
  /** Gespeicherten Stand verändern, wie es ein Löschlauf oder ein alter Softwarestand täte (am Serverweg vorbei). */
  const stoeren = async (raum, f) => { const m = await mandant(raum); f(m); await raumMit(raum, m); };

  it("Schalter: nur genau „true“; RELEASE-SCHALTER, Betriebshandbuch, .env.example", async () => {
    const { klaerungAn } = await import("../server/lib/schalter.mjs");
    for (const w of [undefined, "", "1", "TRUE"]) {
      if (w === undefined) delete process.env.CENTRIC_LOHN_KLAERUNG; else process.env.CENTRIC_LOHN_KLAERUNG = w;
      expect(klaerungAn(), String(w)).toBe(false);
    }
    const { readFileSync } = await import("node:fs");
    const j = JSON.parse(readFileSync(new URL("../docs/acc45/RELEASE-SCHALTER.json", import.meta.url), "utf8"));
    expect(j.variablen.CENTRIC_LOHN_KLAERUNG.klasse).toBe("schalter-aus");
    expect(readFileSync(new URL("../docs/BETRIEBSHANDBUCH.md", import.meta.url), "utf8")).toContain("`CENTRIC_LOHN_KLAERUNG`");
    expect(readFileSync(new URL("../.env.example", import.meta.url), "utf8")).toContain("# CENTRIC_LOHN_KLAERUNG=true");
  });

  it("Schalter aus: die Aktionen gibt es nicht (400), nichts gespeichert", async () => {
    const raum = "w9-klaer-aus";
    const { tL1 } = await exportiert(raum);
    await stoeren(raum, (m) => { m.monatsabschluss[OKT].lohnexport.zeilen = "0000"; });
    for (const aktion of ["klaerung-oeffnen", "klaerung-vermerken", "klaerung-schliessen"])
      expect((await post(tL1, { aktion, grund: GRUND })).status).toBe(400);
    expect((await mandant(raum)).monatsabschluss[OKT].klaerung).toBeUndefined();
  });

  it("ohne Anlass kein Vorgang (409 KEIN_KLAERUNGSANLASS)", async () => {
    process.env.CENTRIC_LOHN_KLAERUNG = "true";
    const raum = "w9-klaer-ohne";
    const { tL1, MA } = await exportiert(raum);
    expect(MA.klaerungsAnlaesse(await mandant(raum), OKT)).toEqual([]);
    const r = await post(tL1, { aktion: "klaerung-oeffnen", grund: GRUND });
    expect([r.status, r.code]).toEqual([409, "KEIN_KLAERUNGSANLASS"]);
  });

  it("Anlässe vom Server: Export weicht ab, Zeilen fehlen, Freeze nicht reproduzierbar — ohne Personen", async () => {
    process.env.CENTRIC_LOHN_KLAERUNG = "true";
    const raum = "w9-klaer-anlass";
    const { MA } = await exportiert(raum);
    await stoeren(raum, (m) => { m.monatsabschluss[OKT].lohnexport.zeilen = "0000"; delete m.istEingefroren[`a2|${OKT}`]; });
    const a = MA.klaerungsAnlaesse(await mandant(raum), OKT);
    expect(a.map((x) => x.code).sort()).toEqual(["EXPORT_ABWEICHEND", "ZEILEN_FEHLEN"]);
    expect(a.find((x) => x.code === "ZEILEN_FEHLEN").luecken).toBe(1);
    expect(JSON.stringify(a)).not.toMatch(/a2|P5|A2/);
    await stoeren(raum, (m) => { m.istEingefroren[`*|${OKT}`].v = 2; });
    expect(MA.klaerungsAnlaesse(await mandant(raum), OKT).map((x) => x.code)).toContain("FREEZE_NICHT_REPRODUZIERBAR");
  });

  it("Vorgang: eröffnen, vermerken, schließen — Texte Pflicht, nur org.edit, Zeilen und Export unberührt, Lohnausgabe nennt ihn", async () => {
    process.env.CENTRIC_LOHN_KLAERUNG = "true";
    const raum = "w9-klaer-gang";
    const { tL1, FL } = await exportiert(raum);
    await stoeren(raum, (m) => { m.monatsabschluss[OKT].lohnexport.zeilen = "0000"; });
    const vorher = await mandant(raum);
    const tP = await token("p1", raum);
    expect((await post(tP, { aktion: "klaerung-oeffnen", grund: GRUND })).status).toBe(403);
    expect((await post(tL1, { aktion: "klaerung-oeffnen", grund: "zu kurz" })).status).toBe(422);
    expect((await post(tL1, { aktion: "klaerung-vermerken", grund: GRUND })).status).toBe(409);   // noch kein Vorgang
    const o = await post(tL1, { aktion: "klaerung-oeffnen", grund: GRUND });
    expect(o.status, o.roh).toBe(200);
    expect((await post(tL1, { aktion: "klaerung-oeffnen", grund: GRUND })).status).toBe(409);   // schon offen
    expect((await post(tL1, { aktion: "klaerung-vermerken", grund: "Lohnbüro angefragt, Rückmeldung steht aus" })).status).toBe(200);
    expect((await post(tL1, { aktion: "klaerung-schliessen", ergebnis: "unbekannt", grund: "Lohnbüro hat die bestätigte Datei als maßgeblich bestätigt" })).status).toBe(422);
    const s = (await anfrage("bestand", { methode: "GET", token: tL1 })).bestand.mandanten[0];
    expect(FL.lohnausgabeText(s, OKT)).toContain("Klärungsvorgang offen");
    const z = await post(tL1, { aktion: "klaerung-schliessen", ergebnis: "nicht-klaerbar", grund: "Lohnbüro hat die bestätigte Datei als maßgeblich bestätigt" });
    expect(z.status, z.roh).toBe(200);
    const n = await mandant(raum);
    const k = n.monatsabschluss[OKT].klaerung;
    expect(k).toMatchObject({ status: "geschlossen", ergebnis: "nicht-klaerbar", anlaesse: [expect.objectContaining({ code: "EXPORT_ABWEICHEND" })] });
    expect(k.verlauf.map((x) => x.art)).toEqual(["eroeffnet", "vermerk", "geschlossen"]);
    expect(k.verlauf.every((x) => x.wer && x.am && x.text)).toBe(true);
    /* keine erfundenen Werte: Freeze, Export und Abschluss wie vorher */
    expect(n.istEingefroren).toEqual(vorher.istEingefroren);
    expect(n.monatsabschluss[OKT].lohnexport).toEqual(vorher.monatsabschluss[OKT].lohnexport);
    expect(n.monatsabschluss[OKT].abdruck).toBe(vorher.monatsabschluss[OKT].abdruck);
    const s2 = (await anfrage("bestand", { methode: "GET", token: tL1 })).bestand.mandanten[0];
    expect(FL.lohnausgabeText(s2, OKT)).toContain("Klärungsvorgang geschlossen (nicht klärbar)");
    /* Eröffnen und Schließen stehen auch im Verlauf des Monats */
    expect(n.monatsabschluss[OKT].verlauf.filter((x) => x.art === "klaerung").length).toBe(2);
  });
});
