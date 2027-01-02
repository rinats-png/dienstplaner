/* ==========================================================================
   SELBSTPLANUNG — sperrende Regeln auf dem Server-Schreibweg
   (Betreiberentscheidung 12.12.2026, Abschnitt 3: In der Selbstplanung bleibt Unzulässiges gesperrt.)

   Bis dahin prüfte nur der Browser (darfSelbstEintragen). Hier jeder Schreibweg über HTTP (Voll-PUT, Teilweg):
   neue oder geänderte Einträge der eigenen Person in einer offenen Runde werden mit derselben Funktion geprüft;
   Bestand bleibt, die Leitungsplanung bleibt unberührt.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, B, G, sitzungAnlegen, HEUTE, MONAT;
const kopie = (x) => JSON.parse(JSON.stringify(x));
/** Tag im Planungsmonat der Runde (Folgemonat von heute). */
const t = (n) => `${MONAT}-${String(n).padStart(2, "0")}`;

let nr = 0;
async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.77.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}

const ROLLEN = { A: { rolle: "mitarbeiter", person: "a1" }, SV: { rolle: "subplaner", person: "s1" },
  PL: { rolle: "planer", person: "p1" }, LT: { rolle: "leitung", person: "l1" } };

const person = (id, rolle, extra = {}) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv",
  geburtstag: "1980-01-01", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  eintritt: "2020-01-01", wochenstunden: 40, ...extra });

function bestand({ eintraege = [], plan = {}, a1 = {}, status = "offen" } = {}) {
  return { version: 9, stand: 1, mandanten: [{
    id: "m1", name: "Haus", branche: "pflege", bundesland: "BE", einheitLabel: "Wohnbereich", status: "aktiv",
    stichtag: null, laeuftAb: null, pakete: [], matrix: null,
    einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
    dienstarten: [
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 },
      { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30 },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 },
      { id: "GT", name: "Geteilt", start: "06:00", ende: "10:00", pause: 0, zweiterAbschnitt: { start: "17:00", ende: "22:00" } },
      { id: "AR", name: "Alt", start: "08:00", ende: "12:00", pause: 0, archiviert: true },
      { id: "PO", name: "Posten", start: "08:00", ende: "16:00", pause: 30, posten: true },
    ],
    zyklus: ["-"], anker: "2026-01-05", zyklusLaenge: 1, gruppen: [], versatzTageVon: {},
    zuschlaege: [], einstellungen: { ruhezeit: 11, maxFolge: 6 }, rollennamen: {}, briefing: [], aufgaben: [],
    qualifikationen: [], genehmigungsstufen: [], tarifwerk: null, version: 9, stand: 1,
    personen: [person("a1", "mitarbeiter", a1), person("b1", "mitarbeiter"), person("s1", "subplaner"),
      person("p1", "planer", { bereich: "ALLE" }), person("l1", "leitung", { bereich: "ALLE" })],
    abweichungen: plan, planstaende: {}, freigaben: {}, unterschreitungen: [], belegung: {}, therapie: {}, aushang: [],
    monatsabschluss: {}, istEingefroren: {}, standorte: [], abwesenheiten: [], krankmeldungen: [], anfragen: [],
    wuensche: [], einspruenge: [], ausschreibungen: [], nachrichten: [], notrufe: [],
    selbstplanung: [{ id: "r1", monat: MONAT, status, eintraege }],
    erfassung: {}, einstempeln: {}, fahrzeiten: {}, checks: {}, ansichten: {}, kompetenzen: [], einarbeitung: [],
    aenderungen: [], bestaetigungen: [], dienstbuch: [], uebergaben: [], protokoll: [], notizen: {}, tagesnotizen: {},
    tarif: "basis", seit: "2026-01-01", preisgestaltung: {}, kontakt: "k@example.org",
  }] };
}

let raumNr = 0;
async function raum(o) {
  const name = `selbst-${++raumNr}`;
  await B.bestandSchreiben(laden(), name, G.personenAngleichen(G.uebergabenAngleichen(bestand(o))), { durch: "Pruefung" });
  const token = {};
  for (const [k, r] of Object.entries(ROLLEN))
    token[k] = (await sitzungAnlegen({ bestand: name, name: `V N${r.person}`, rolle: r.rolle, person: r.person, betrieb: 0,
      mandantId: "m1", einheit: null }, 2 * 3600 * 1000)).token;
  return { name, token };
}
const gespeichert = async (name) => (await B.bestandLesenStreng(laden(), name)).bestand.mandanten[0];
const eintraegeVon = async (name) => (await gespeichert(name)).selbstplanung[0].eintraege
  .map((e) => `${e.personId}|${e.datum}|${e.dienstId}`).sort();
const lesen = (token) => anfrage("/api/bestand", { token });

async function voll(token, aendern) {
  const g = await lesen(token);
  expect(g.status).toBe(200);
  const b = kopie(g.bestand);
  aendern(b.mandanten[0]);
  return anfrage("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
}
const eintragen = (token, ...neu) => voll(token, (m) => { m.selbstplanung[0].eintraege.push(...neu); });
const e = (datum, dienstId, personId = "a1") => ({ personId, datum, dienstId, zeit: "2026-01-01T00:00:00.000Z" });

async function abgelehnt(r, name, vorher, muster) {
  expect(r.status, JSON.stringify(r).slice(0, 300)).toBe(403);
  expect(r.code).toBe("REGEL_SPERRE");
  expect(r.text).toMatch(/Selbsteintrag am /);
  if (muster) expect(r.text).toMatch(muster);
  expect(await eintraegeVon(name)).toEqual(vorher);
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-selbst-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  const Z = await import("../server/lib/zeiterfassung.mjs");
  HEUTE = Z.heuteBerlin();
  const [j, m] = HEUTE.split("-").map(Number);
  MONAT = m === 12 ? `${j + 1}-01` : `${j}-${String(m + 1).padStart(2, "0")}`;
});
afterAll(async () => {
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("Selbstplanung: der Server sperrt Unzulässiges", () => {
  it("zulässiger Eintrag geht durch", async () => {
    const { name, token } = await raum();
    const r = await eintragen(token.A, e(t(10), "F"));
    expect(r.status, JSON.stringify(r).slice(0, 300)).toBe(200);
    expect(await eintraegeVon(name)).toEqual([`a1|${t(10)}|F`]);
  });

  it("Ruhezeit unter 11 h zwischen zwei Eintragungen derselben Übermittlung (Nacht, dann Früh)", async () => {
    const { name, token } = await raum();
    await abgelehnt(await eintragen(token.A, e(t(10), "N"), e(t(11), "F")), name, [], /11 Stunden Ruhezeit/);
  });

  it("… und in zwei Schritten: der zweite wird abgewiesen, der erste bleibt", async () => {
    const { name, token } = await raum();
    expect((await eintragen(token.A, e(t(11), "F"))).status).toBe(200);
    await abgelehnt(await eintragen(token.A, e(t(10), "N")), name, [`a1|${t(11)}|F`], /11 Stunden Ruhezeit/);
  });

  it("Ruhezeit zum bestehenden Plan", async () => {
    const { name, token } = await raum({ plan: { [`a1|${t(9)}`]: "N" } });
    await abgelehnt(await eintragen(token.A, e(t(10), "F")), name, [], /Ruhezeit/);
  });

  it("Ruhezeit nach geteiltem Dienst (ab dem letzten Abschnitt)", async () => {
    const { name, token } = await raum({ plan: { [`a1|${t(9)}`]: "GT" } });
    await abgelehnt(await eintragen(token.A, e(t(10), "F")), name, [], /geteilter Dienst/);
  });

  it("Einsatzeinschränkung, archivierte Dienstart, Posten, außerhalb der Beschäftigung", async () => {
    const nacht = await raum({ a1: { einschraenkungen: { keineNacht: true } } });
    await abgelehnt(await eintragen(nacht.token.A, e(t(10), "N")), nacht.name, [], /Nachtdienste/);
    const r = await raum();
    await abgelehnt(await eintragen(r.token.A, e(t(10), "AR")), r.name, [], /archiviert/);
    await abgelehnt(await eintragen(r.token.A, e(t(10), "PO")), r.name, [], /Postenplan/);
    const weg = await raum({ a1: { austritt: t(5) } });
    await abgelehnt(await eintragen(weg.token.A, e(t(10), "F")), weg.name, [], /nicht beschäftigt/);
  });

  it("Umgehung: Teilweg", async () => {
    const { name, token } = await raum();
    const g = await lesen(token.A);
    const wert = kopie(g.bestand.mandanten[0].selbstplanung);
    wert[0].eintraege.push(e(t(10), "N"), e(t(11), "F"));
    const r = await anfrage("/api/bestand/teile", { methode: "POST", token: token.A, rumpf: { format: 1, epoche: g.teile.epoche,
      durch: "Pruefung", kern: { selbstplanung: { basis: g.teile.versionen["kern:selbstplanung"], wert } } } });
    await abgelehnt(r, name, [], /Ruhezeit/);
  });

  it("Umgehung: Dienst eines bestehenden Eintrags austauschen", async () => {
    const { name, token } = await raum({ eintraege: [e(t(10), "N"), e(t(11), "S")] });
    const r = await voll(token.A, (m) => { m.selbstplanung[0].eintraege.find((x) => x.datum === t(11)).dienstId = "F"; });
    await abgelehnt(r, name, [`a1|${t(10)}|N`, `a1|${t(11)}|S`], /Ruhezeit/);
  });

  it("Umgehung: Schichtverantwortung und Planung bei den EIGENEN Einträgen", async () => {
    for (const [k, pid] of [["SV", "s1"], ["PL", "p1"], ["LT", "l1"]]) {
      const { name, token } = await raum();
      await abgelehnt(await eintragen(token[k], e(t(10), "N", pid), e(t(11), "F", pid)), name, [], /Ruhezeit/);
    }
  });

  it("Leitungsplanung unverändert: Einträge für andere Personen prüft diese Sperre nicht", async () => {
    const { name, token } = await raum();
    const r = await eintragen(token.PL, e(t(10), "N", "b1"), e(t(11), "F", "b1"));
    expect(r.status, JSON.stringify(r).slice(0, 300)).toBe(200);
    expect(await eintraegeVon(name)).toEqual([`b1|${t(10)}|N`, `b1|${t(11)}|F`]);
  });

  it("Bestandsdaten blockieren nicht: unzulässiger Altbestand bleibt, Speichern, Ergänzen und Zurücknehmen gehen", async () => {
    const alt = [e(t(10), "N"), e(t(11), "F")];
    const { name, token } = await raum({ eintraege: alt });
    let r = await eintragen(token.A, e(t(20), "F"));
    expect(r.status, JSON.stringify(r).slice(0, 300)).toBe(200);
    expect(await eintraegeVon(name)).toEqual([`a1|${t(10)}|N`, `a1|${t(11)}|F`, `a1|${t(20)}|F`]);
    r = await voll(token.A, (m) => { m.selbstplanung[0].eintraege = m.selbstplanung[0].eintraege.filter((x) => x.datum !== t(10)); });
    expect(r.status).toBe(200);
    expect(await eintraegeVon(name)).toEqual([`a1|${t(11)}|F`, `a1|${t(20)}|F`]);
  });

  it("nur offene Runden: in einer geschlossenen bleibt der Eintrag wie bisher wirkungslos", async () => {
    const { name, token } = await raum({ status: "geschlossen" });
    const r = await eintragen(token.A, e(t(10), "N"), e(t(11), "F"));
    expect(r.status, JSON.stringify(r).slice(0, 300)).toBe(200);
    expect(await eintraegeVon(name)).toEqual([]);
  });

  /* Höchstzahl Dienste je Woche: Plan UND die übrigen eigenen Einträge der Runde zählen (Montag bis Sonntag). */
  /** Tag n (0 = Montag) der ersten vollen Woche im Planungsmonat. */
  const w = (n) => t(1 + ((8 - new Date(`${t(1)}T12:00:00Z`).getUTCDay()) % 7) + n);
  const HOECHSTENS_2 = { einschraenkungen: { maxDiensteWoche: 2 } };
  const ZU_VIEL = /bereits 2 von 2 Diensten in der Woche/;

  it("Höchstzahl je Woche: drei Eintragungen derselben Übermittlung", async () => {
    const { name, token } = await raum({ a1: HOECHSTENS_2 });
    await abgelehnt(await eintragen(token.A, e(w(0), "F"), e(w(2), "F"), e(w(4), "F")), name, [], ZU_VIEL);
  });

  it("… und nacheinander: zwei gehen, der dritte nicht; die nächste Woche bleibt frei", async () => {
    const { name, token } = await raum({ a1: HOECHSTENS_2 });
    expect((await eintragen(token.A, e(w(0), "F"))).status).toBe(200);
    expect((await eintragen(token.A, e(w(2), "F"))).status).toBe(200);
    await abgelehnt(await eintragen(token.A, e(w(6), "F")), name, [`a1|${w(0)}|F`, `a1|${w(2)}|F`], ZU_VIEL);
    expect((await eintragen(token.A, e(w(7), "F"))).status).toBe(200);
  });

  it("… Plan und Eintragung zusammen; ein Tag mit beidem zählt einmal", async () => {
    const { name, token } = await raum({ a1: HOECHSTENS_2, plan: { [`a1|${w(0)}`]: "F" } });
    expect((await eintragen(token.A, e(w(0), "F"))).status).toBe(200);
    expect((await eintragen(token.A, e(w(2), "F"))).status).toBe(200);
    await abgelehnt(await eintragen(token.A, e(w(4), "F")), name, [`a1|${w(0)}|F`, `a1|${w(2)}|F`], ZU_VIEL);
  });

  it("… Browser und Server urteilen gleich", async () => {
    const { darfSelbstEintragen } = await import("../src/lib/selbstplanung.js");
    const m = bestand({ a1: HOECHSTENS_2, eintraege: [e(w(0), "F"), e(w(2), "F"), e(w(4), "F", "b1")] }).mandanten[0];
    const r = m.selbstplanung[0];
    expect(darfSelbstEintragen(m, r, "a1", w(4), "F")).toMatchObject({ darf: false, grund: expect.stringMatching(ZU_VIEL) });
    expect(darfSelbstEintragen(m, r, "a1", w(7), "F").darf).toBe(true);
    /* Einträge anderer Personen und mit unbekannter Dienstart zählen nicht. */
    r.eintraege = [e(w(0), "F"), e(w(1), "F", "b1"), e(w(2), "gibtsnicht")];
    expect(darfSelbstEintragen(m, r, "a1", w(4), "F").darf).toBe(true);
  });

  it("… Bestandsdaten über der Höchstzahl blockieren nicht: andere Woche und Zurücknehmen gehen", async () => {
    const alt = [e(w(0), "F"), e(w(2), "F"), e(w(4), "F")];
    const { name, token } = await raum({ a1: HOECHSTENS_2, eintraege: alt });
    let r = await eintragen(token.A, e(w(7), "F"));
    expect(r.status, JSON.stringify(r).slice(0, 300)).toBe(200);
    r = await voll(token.A, (m) => { m.selbstplanung[0].eintraege = m.selbstplanung[0].eintraege.filter((x) => x.datum !== w(4)); });
    expect(r.status).toBe(200);
    expect(await eintraegeVon(name)).toEqual([`a1|${w(0)}|F`, `a1|${w(2)}|F`, `a1|${w(7)}|F`]);
  });

  it("Entwurfstage verrät die Ablehnung nicht: Beschäftigte werden wie im Browser ohne sie geprüft", async () => {
    const plan = { [`a1|${t(9)}`]: "N" };
    const { name, token } = await raum({ plan });
    const g = await B.bestandLesenStreng(laden(), name);
    g.bestand.mandanten[0].einstellungen.planFreigabePflicht = true;
    await B.bestandSchreiben(laden(), name, g.bestand, { durch: "Pruefung" });
    const r = await eintragen(token.A, e(t(10), "F"));
    expect(r.status, JSON.stringify(r).slice(0, 300)).toBe(200);
  });
});
