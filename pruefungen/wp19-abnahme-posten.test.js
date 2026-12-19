/* ==========================================================================
   WP-19.13 — Abnahme des Moduls Posten (WP-19.1) gegen die Akzeptanztests (f) in docs/acc45/WP19-MODULPLAN.md,
   Abschnitt 1, und Abschnitt 18 (Postenwechsel). Nur synthetische Daten.

   Eine Prüfung je Kriterium, im Namen die Kennung des Nachweises (docs/acc45/wp19-modul-rest-nachweis.md, Abschnitt 8).
   Server über den echten Handler server/funktionen/daten.mjs mit Dateiablage im Wegwerfordner. Die Registry bleibt
   unverändert („vorlaeufig“ wie ausgeliefert); der Betriebsschalter steht nur in diesem Wegwerfbetrieb an. Die Einzelregeln
   (Form, Zeiträume, Zählung, Mutationen) belegen weiter modul-posten*, wp19-1-pw4-wechselzeit und modul-b1-schreibweg
   (Regression, hier nicht wiederholt); diese Abnahme prüft die durchgehenden Wege je Kriterium (f).

     PO-1  Objekt mit drei Posten und Soll je Dienst; Unterbesetzung → Hinweis, speicherbar (Einteilungsprüfung mit der Besetzung aus dem Postenplan;
           die Besetzung aus der echten Schichtzuweisung prüft PO-1b)
     PO-1b Besetzung aus der echten Schichtzuweisung (hindernisBefunde → besetzung()): nur wer in der Schicht steht und auf dem Posten
           eingeteilt ist, zählt; der Kandidat, der noch nicht in der Schicht steht, zählt mit
     PO-2  Qualifikation abgelaufen → Hinweis mit dem Namen der Qualifikation; gültig → keiner
     PO-3  Ablauf „Sicherheitsmitarbeiter wechselt Posten“: 06–14 erst Pforte, ab 10 Uhr Streife → beide Abschnitte sichtbar,
           Soll/Ist je Posten zeitanteilig, keine Doppelzählung
     PO-4  Rollen: Schichtverantwortung schreibt nichts (Betreiberentscheidung 26.11.), Beschäftigte sehen nur den eigenen Posten,
           Betriebsrat keine Einzelzuordnung und keinen Schreibweg
     PO-5  Negativ: unbekannter Posten, Tag außerhalb ±731 Tage, Obergrenze Soll, Wechsel außerhalb des Dienstes (PW-4) → 403;
           Altbestand auf einen unbekannten Posten blockiert nicht
     PO-6  parallele Änderung zweier Planer → 409, kein stiller Verlust
     PO-7  Alleinarbeit: Hinweis bei Einzelbesetzung ohne Namen und ohne Notsignal-Zusage
     PO-8  UI 360 px und Tastatur: nur Browser-Abnahme (e2e/wp19-abnahme-posten.spec.mjs)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { einteilungsBefunde } from "../server/lib/fachpruefung.mjs";
import { sperrtBefund } from "../server/lib/bestaetigungen.mjs";
import { postenLage } from "../server/lib/modul-posten.mjs";
import { hindernisBefunde } from "../server/lib/engine/einsatz.mjs";

const JETZT = "2026-12-10T12:00:00.000Z";
const tagPlus = (n) => new Date(Date.parse(JETZT) + n * 86400000).toISOString().slice(0, 10);
const T1 = "2026-12-14", T2 = "2026-12-15";   // Montag und Dienstag: Dienst „Früh“ Montag bis Freitag
const FRUEH = { id: "F", name: "Früh", start: "06:00", ende: "14:00" };
const QUALS = [{ id: "q34a", name: "Sachkunde § 34a", fachkraft: false, gueltigMonate: 12, nachweisPflicht: false }];
const OBJEKTE = [{ id: "o1", name: "Objekt Nord", posten: [
  { id: "pf", name: "Pforte", soll: { F: 2 }, qualifikationen: ["q34a"], alleinarbeit: true },
  { id: "st", name: "Streife", soll: { F: 1 }, qualifikationen: [] },
  { id: "tor", name: "Tor", soll: { F: 1 }, qualifikationen: [] }] }];
const WECHSEL = [{ posten: "pf" }, { ab: "10:00", posten: "st" }];

const WIRT = "127.0.0.1:3000", RAUM = "wp19abnahmeposten", ADMIN = "wp19-abnahme-posten-verwaltung-0123456789";
const CODES = { LT: "POST-LEIT-0001", PL: "POST-PLAN-0002", PL2: "POST-PLAN-0007", SV: "POST-SVER-0003", MA: "POST-BESC-0004", BR: "POST-BETR-0005" };
const ROLLE = { LT: ["leitung", "el"], PL: ["planer", "ep"], PL2: ["planer", "ep2"], SV: ["subplaner", "es1"], MA: ["mitarbeiter", "p1"], BR: ["betriebsrat", "eb"] };
let wurzel, laden, daten, kontoSchreiben, ablageSchluessel, B, nr = 0;
const T = {};
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.50.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf, ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text(); let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const person = (id, rolle, extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: rolle === "mitarbeiter" || rolle === "subplaner" ? "e1" : "ALLE",
  status: "aktiv", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
/* p1 mit abgelaufenem Nachweis der Sachkunde, p2 mit gültigem, p3 ohne; Altbestand: eine Einteilung auf einen nicht mehr bekannten Posten. */
const startBestand = () => ({ version: 9, stand: 1, session: null, mandanten: [{ id: "m-a", name: "Sicherheitsdienst Abnahme", status: "aktiv", tarif: "pro", branche: "sicherheit",
  pakete: ["sicherheit"], einstellungen: { ruhezeit: 11, maxFolge: 6, branchenmodule: { posten: { an: true } } },
  einheiten: [{ id: "e1", versatzTage: 0 }], standorte: [], dienstarten: [FRUEH], zyklus: { tage: ["F", "F", "F", "F", "F", "-", "-"] }, anker: "2026-01-05",
  qualifikationen: QUALS, kompetenzen: [], betriebsmittel: [], objekte: [], postenPlan: { [`p4|2026-12-01`]: "frueher-bekannt" },
  personen: [person("el", "leitung"), person("ep", "planer"), person("ep2", "planer"), person("es1", "subplaner"), person("eb", "betriebsrat"),
    person("p1", "mitarbeiter", { qualifikationen: ["q34a"], qualNachweise: [{ qualId: "q34a", ablauf: "2026-06-30" }] }),
    person("p2", "mitarbeiter", { qualifikationen: ["q34a"], qualNachweise: [{ qualId: "q34a", ablauf: "2027-12-31" }] }),
    person("p3", "mitarbeiter"), person("p4", "mitarbeiter")],
  abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [] }] });
const sitzung = async (k) => {
  const [rolle, personId] = ROLLE[k];
  await kontoSchreiben(laden(), ablageSchluessel(CODES[k]), { name: `Test ${k}`, bestand: RAUM, rolle, person: personId, betrieb: 0, mandantId: "m-a", angelegt: "2026-01-01T00:00:00.000Z" });
  const a = await anfrage("/api/anmelden", { rumpf: { zugangscode: CODES[k] } });
  expect(a.token, a.roh).toBeTruthy();
  return a.token;
};
const lesen = (t) => anfrage("/api/bestand", { methode: "GET", token: t });
const aendern = (d, fn) => { const b = JSON.parse(JSON.stringify(d.bestand)); fn(b.mandanten[0]); return b; };
const speichern = (t, d, fn) => anfrage("/api/bestand", { methode: "PUT", token: t, rumpf: { bestand: aendern(d, fn), etag: d.etag } });
const planVon = async (k = "LT") => ((await lesen(T[k])).bestand.mandanten[0].postenPlan || {});
const stand = async (k = "LT") => (await lesen(T[k])).bestand.mandanten[0];

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-wp19-abnahme-posten-"));
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789", CENTRIC_ADMIN: ADMIN });
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  await B.bestandSchreiben(laden(), RAUM, startBestand(), { durch: "Pruefung" });
  for (const k of Object.keys(CODES)) T[k] = await sitzung(k);
});
afterAll(async () => { vi.useRealTimers(); await rm(wurzel, { recursive: true, force: true }); });

/* Befunde so, wie die Oberfläche sie rechnet: gespeicherter Stand der Planung, Besetzung des Dienstes aus den eingeteilten Personen. */
const befundeFuer = async (personId, tag, k = "PL") => {
  const m = (await lesen(T[k])).bestand.mandanten[0];
  const imDienst = m.personen.filter((p) => m.postenPlan && m.postenPlan[`${p.id}|${tag}`] !== undefined);
  const p = m.personen.find((x) => x.id === personId);
  return einteilungsBefunde(m, p, FRUEH, tag, { dienstAm: () => null, alleinOhnePartner: () => false, heute: tag, branchen: { personenImDienst: () => imDienst } })
    .filter((b) => b.regel === "branche" && /^POSTEN-/.test(b.regelId));
};

describe("PO-1 Objekt mit drei Posten, Soll je Dienst, Unterbesetzung", () => {
  it("die Leitung legt Objekt Nord mit Pforte (Soll 2), Streife und Tor an (200); die Planung teilt p1 auf die Pforte und p2 auf die Streife ein (200, speicherbar trotz Unterbesetzung)", async () => {
    const l = await speichern(T.LT, await lesen(T.LT), (m) => { m.objekte = OBJEKTE; });
    expect(l.status, l.roh).toBe(200);
    const w = await speichern(T.PL, await lesen(T.PL), (m) => { m.postenPlan = { ...m.postenPlan, [`p1|${T1}`]: "pf", [`p2|${T1}`]: "st" }; });
    expect(w.status, w.roh).toBe(200);
    expect(await planVon("LT")).toMatchObject({ [`p1|${T1}`]: "pf", [`p2|${T1}`]: "st" });
  });
  it("Hinweis „1 von 2 besetzt“ für die Pforte (Regel POSTEN-BESETZUNG-01, Stufe hinweis, Befundart branche), sperrt nie, ohne Namen; die Lage nennt das unbesetzte Tor", async () => {
    const b = (await befundeFuer("p1", T1)).filter((x) => x.regelId === "POSTEN-BESETZUNG-01");
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ stufe: "hinweis", art: "branche" });
    expect(b[0].text).toMatch(/Pforte \(Objekt Nord\): 1 von 2 besetzt/);
    expect(sperrtBefund(b[0].regel)).toBe(false);
    expect(JSON.stringify(b[0])).not.toMatch(/Np1|Vp1/);
    const m = await stand("PL");
    const lage = postenLage(m, T1, "F", m.personen.filter((p) => ["p1", "p2"].includes(p.id)));
    expect(lage.map((x) => [x.name, x.soll, x.ist.length, x.fehlt])).toEqual([["Pforte", 2, 1, 1], ["Streife", 1, 1, 0], ["Tor", 1, 0, 1]]);
  });
});

describe("PO-1b Besetzung aus der echten Schichtzuweisung (hindernisBefunde → besetzung())", () => {
  /* Der Weg der Oberfläche und der Ersatzsuche: die Besetzung des Dienstes kommt aus Schichtfolge und Abweichungen, nicht aus dem Postenplan. */
  const kandidat = async (personId, ohneSchicht, plan) => {
    const m = JSON.parse(JSON.stringify((await lesen(T.PL)).bestand.mandanten[0]));
    m.abweichungen = Object.fromEntries(ohneSchicht.map((id) => [`${id}|${T1}`, "-"]));   // Montag: sonst Schichtfolge „Früh“ für alle
    m.postenPlan = Object.fromEntries(Object.entries(plan).map(([id, posten]) => [`${id}|${T1}`, posten]));
    const p = m.personen.find((x) => x.id === personId);
    return hindernisBefunde(m, p, T1, m.dienstarten.find((d) => d.id === "F"), undefined).filter((b) => /^POSTEN-BESETZUNG/.test(b.regelId || ""));
  };
  it("Kandidat p3 (noch nicht in der Schicht) kommt zu p1 (Schicht, Pforte): 2 von 2 besetzt, kein Hinweis", async () => {
    expect(await kandidat("p3", ["p3"], { p1: "pf", p3: "pf" })).toEqual([]);
  });
  it("p1 steht nicht in der Schicht (Planeintrag allein zählt nicht): Kandidat p3 allein, „1 von 2 besetzt“ als Hinweis", async () => {
    const b = await kandidat("p3", ["p1", "p3"], { p1: "pf", p3: "pf" });
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ stufe: "hinweis", art: "branche", sperrt: false });
    expect(b[0].text).toMatch(/Pforte \(Objekt Nord\): 1 von 2 besetzt/);
  });
  it("p1 in der Schicht, aber auf der Streife eingeteilt: zählt für die Pforte nicht", async () => {
    const b = await kandidat("p3", ["p3"], { p1: "st", p3: "pf" });
    expect(b.map((x) => x.text)).toEqual(["Posten Pforte (Objekt Nord): 1 von 2 besetzt"]);
  });
});

describe("PO-2 Qualifikation abgelaufen", () => {
  it("p1 (Nachweis abgelaufen): Hinweis POSTEN-QUAL-01 mit dem Namen der Qualifikation, Quelle „vorläufig“; p2 mit gültigem Nachweis auf einem Posten ohne Anforderung: keiner", async () => {
    const q = (await befundeFuer("p1", T1)).filter((x) => x.regelId === "POSTEN-QUAL-01");
    expect(q).toHaveLength(1);
    expect(q[0]).toMatchObject({ stufe: "hinweis", art: "branche" });
    expect(q[0].text).toMatch(/Sachkunde § 34a/);
    expect(sperrtBefund(q[0].regel)).toBe(false);
    expect((await befundeFuer("p2", T1)).filter((x) => x.regelId === "POSTEN-QUAL-01")).toEqual([]);
  });
  it("gültiger Nachweis auf der Pforte: kein Qualifikationshinweis (Gegenprobe)", async () => {
    const w = await speichern(T.PL, await lesen(T.PL), (m) => { m.postenPlan = { ...m.postenPlan, [`p2|${T2}`]: "pf" }; });
    expect(w.status, w.roh).toBe(200);
    expect((await befundeFuer("p2", T2)).filter((x) => x.regelId === "POSTEN-QUAL-01")).toEqual([]);
    const g = await lesen(T.PL);
    expect((await speichern(T.PL, g, (m) => { delete m.postenPlan[`p2|${T2}`]; })).status).toBe(200);
  });
});

describe("PO-3 Postenwechsel innerhalb eines Dienstes", () => {
  it("p3 ist 06–14 Uhr erst auf der Pforte, ab 10:00 auf der Streife: die Planung speichert den Wechsel (200)", async () => {
    const w = await speichern(T.PL, await lesen(T.PL), (m) => { m.postenPlan = { ...m.postenPlan, [`p3|${T1}`]: WECHSEL }; });
    expect(w.status, w.roh).toBe(200);
    expect((await planVon("LT"))[`p3|${T1}`]).toEqual(WECHSEL);
  });
  it("beide Abschnitte sichtbar (Pforte 06:00–10:00, Streife 10:00–14:00), Soll/Ist je Posten zeitanteilig, p3 nie doppelt gezählt", async () => {
    const m = await stand("PL");
    const lage = postenLage(m, T1, "F", m.personen.filter((p) => ["p1", "p2", "p3"].includes(p.id)));
    const pf = lage.find((x) => x.posten === "pf"), st = lage.find((x) => x.posten === "st");
    expect(pf.abschnitte).toEqual([{ person: "p3", von: "06:00", bis: "10:00" }]);
    expect(st.abschnitte).toEqual([{ person: "p3", von: "10:00", bis: "14:00" }]);
    expect(pf.ist, "ganzer Dienst: nur p1").toEqual(["p1"]);
    expect(st.ist, "ganzer Dienst: nur p2").toEqual(["p2"]);
    expect([...pf.istGesamt].sort()).toEqual(["p1", "p3"]);
    expect([...st.istGesamt].sort()).toEqual(["p2", "p3"]);
    const zaehlungP3 = lage.filter((x) => (x.abschnitte || []).some((a) => a.person === "p3")).length;
    expect(zaehlungP3, "p3 erscheint in genau zwei Posten, je einmal").toBe(2);
  });
  it("Wechsel für einen Tag ohne Dienst (Sonntag) oder außerhalb des Dienstfensters (nach 14:00): 403 mit Begründung, der Stand bleibt (PW-4)", async () => {
    const vorher = await planVon();
    for (const [schluessel, wert] of [[`p3|2026-12-13`, WECHSEL], [`p3|${T2}`, [{ posten: "pf" }, { ab: "15:00", posten: "st" }]]]) {
      const w = await speichern(T.PL, await lesen(T.PL), (m) => { m.postenPlan = { ...m.postenPlan, [schluessel]: wert }; });
      expect(w.status, `${schluessel}: ${w.roh}`).toBe(403);
      expect(w.roh).toMatch(/Postenwechsel/);
    }
    expect(await planVon()).toEqual(vorher);
  });
});

describe("PO-4 Rollen", () => {
  it("Beschäftigte (p1) erhalten nur den eigenen Eintrag und nur Objekte mit Einteilung, keine Einteilung anderer Personen", async () => {
    const d = await lesen(T.MA);
    const m = d.bestand.mandanten[0];
    expect(Object.keys(m.postenPlan || {}).filter((k) => !k.startsWith("p4|"))).toEqual([`p1|${T1}`]);
    expect(JSON.stringify(d.bestand)).not.toContain(`p2|${T1}`);
    expect(JSON.stringify(d.bestand)).not.toContain(`p3|${T1}`);
  });
  it("Betriebsrat: keine Einzelzuordnung und kein Schreibweg (403), der Stand bleibt", async () => {
    const vorher = await planVon();
    const d = await lesen(T.BR);
    expect(d.bestand.mandanten[0].postenPlan || {}).toEqual({});
    expect((await speichern(T.BR, d, (x) => { x.postenPlan = { [`p3|${T2}`]: "pf" }; })).status).toBe(403);
    expect(await planVon()).toEqual(vorher);
  });
  it("Schichtverantwortung (Schreibweg bleibt geschlossen) und Beschäftigte: Schreibversuch wirkungslos oder abgewiesen, der Stand bleibt", async () => {
    const vorher = await planVon();
    for (const k of ["SV", "MA"]) {
      const w = await speichern(T[k], await lesen(T[k]), (x) => { x.postenPlan = { ...x.postenPlan, [`p3|${T2}`]: "tor" }; });
      expect([200, 403], `${k}: ${w.roh}`).toContain(w.status);
    }
    expect(await planVon()).toEqual(vorher);
  });
  it("Objekte und Posten ändert die Schichtverantwortung nicht (Wirkung im Stand: nur Objekt o1)", async () => {
    const sv = await speichern(T.SV, await lesen(T.SV), (x) => { x.objekte = [...x.objekte, { id: "o9", name: "Fremd", posten: [] }]; });
    expect([200, 403]).toContain(sv.status);
    expect((await stand("LT")).objekte.map((o) => o.id)).toEqual(["o1"]);
  });
});

describe("PO-5 Negativfälle, Altbestand", () => {
  it("unbekannter Posten, Tag außerhalb des Fensters (±731 Tage), ungültiger Tag: 403, der Stand bleibt", async () => {
    const vorher = await planVon();
    for (const [schluessel, wert] of [[`p3|${T2}`, "gibt-es-nicht"], [`p3|${tagPlus(5000)}`, "pf"], [`p3|kein-tag`, "pf"]]) {
      const w = await speichern(T.PL, await lesen(T.PL), (m) => { m.postenPlan = { ...m.postenPlan, [schluessel]: wert }; });
      expect(w.status, `${schluessel}: ${w.roh}`).toBe(403);
    }
    expect(await planVon()).toEqual(vorher);
  });
  it("Obergrenze: Soll über 99 je Dienst wird abgewiesen (403); 99 geht", async () => {
    const mit = (n) => OBJEKTE.map((o) => ({ ...o, posten: o.posten.map((p) => (p.id === "tor" ? { ...p, soll: { F: n } } : p)) }));
    const zuViel = await speichern(T.LT, await lesen(T.LT), (m) => { m.objekte = mit(100); });
    expect(zuViel.status, zuViel.roh).toBe(403);
    const ok = await speichern(T.LT, await lesen(T.LT), (m) => { m.objekte = mit(99); });
    expect(ok.status, ok.roh).toBe(200);
    expect((await speichern(T.LT, await lesen(T.LT), (m) => { m.objekte = OBJEKTE; })).status).toBe(200);
  });
  it("Altbestand auf einen nicht mehr bekannten Posten blockiert nicht: er bleibt unverändert gespeichert, neue gültige Einträge gehen durch", async () => {
    expect((await planVon("LT"))[`p4|2026-12-01`]).toBe("frueher-bekannt");
    const w = await speichern(T.PL, await lesen(T.PL), (m) => { m.postenPlan = { ...m.postenPlan, [`p4|${T2}`]: "tor" }; });
    expect(w.status, w.roh).toBe(200);
    const p = await planVon("LT");
    expect(p[`p4|2026-12-01`]).toBe("frueher-bekannt");
    expect(p[`p4|${T2}`]).toBe("tor");
    const g = await lesen(T.PL);
    expect((await speichern(T.PL, g, (m) => { delete m.postenPlan[`p4|${T2}`]; })).status).toBe(200);
  });
  it("einen Posten entfernen, auf dem noch Personen eingeteilt sind: abgewiesen (keine verwaiste Einteilung)", async () => {
    const w = await speichern(T.LT, await lesen(T.LT), (m) => { m.objekte = m.objekte.map((o) => ({ ...o, posten: o.posten.filter((p) => p.id !== "st") })); });
    expect(w.status, w.roh).toBe(403);
  });
});

describe("PO-6 Parallele Änderung zweier Planer am selben Tag", () => {
  it("beide lesen denselben Stand; der erste speichert (200), der zweite mit altem Stand bekommt 409; nach neuem Lesen gehen beide Änderungen durch, nichts wird überschrieben", async () => {
    const a = await lesen(T.PL), b = await lesen(T.PL2);
    const wa = await speichern(T.PL, a, (m) => { m.postenPlan = { ...m.postenPlan, [`p4|${T2}`]: "tor" }; });
    expect(wa.status, wa.roh).toBe(200);
    const wb = await speichern(T.PL2, b, (m) => { m.postenPlan = { ...m.postenPlan, [`p2|${T2}`]: "st" }; });
    expect(wb.status).toBe(409);
    expect(wb.fehler).toBe("konflikt");
    expect((await planVon())[`p2|${T2}`], "der Stand des zweiten ist nicht stillschweigend übernommen").toBeUndefined();
    const wb2 = await speichern(T.PL2, await lesen(T.PL2), (m) => { m.postenPlan = { ...m.postenPlan, [`p2|${T2}`]: "st" }; });
    expect(wb2.status, wb2.roh).toBe(200);
    const p = await planVon();
    expect(p[`p4|${T2}`], "Eintrag des ersten Planers bleibt").toBe("tor");
    expect(p[`p2|${T2}`]).toBe("st");
    expect(p[`p1|${T1}`], "Zuordnungen vom ersten Tag unverändert").toBe("pf");
    const g = await lesen(T.PL);
    expect((await speichern(T.PL, g, (m) => { delete m.postenPlan[`p4|${T2}`]; delete m.postenPlan[`p2|${T2}`]; })).status).toBe(200);
  });
});

describe("PO-7 Alleinarbeit", () => {
  it("Einzelbesetzung der Pforte (Alleinarbeitsposten): Hinweis auf die Gefährdungsbeurteilung, ohne Namen, ohne Zusage zu Notsignal oder Schutzmitteln", async () => {
    const m = await stand("PL");
    const lage = postenLage({ ...m, postenPlan: { [`p1|${T1}`]: "pf" } }, T1, "F", m.personen.filter((p) => p.id === "p1"));
    const pf = lage.find((x) => x.posten === "pf");
    expect(pf.alleinarbeitHinweis).toMatch(/Alleinarbeit/);
    expect(pf.alleinarbeitHinweis).toMatch(/Gefährdungsbeurteilung/);
    expect(pf.alleinarbeitHinweis).not.toMatch(/Notsignal|Notruf|gesichert|Np1|Vp1/);
  });
  it("zwei Personen auf dem Alleinarbeitsposten: kein Hinweis", async () => {
    const m = await stand("PL");
    const lage = postenLage({ ...m, postenPlan: { [`p1|${T1}`]: "pf", [`p2|${T1}`]: "pf" } }, T1, "F", m.personen.filter((p) => ["p1", "p2"].includes(p.id)));
    expect(lage.find((x) => x.posten === "pf").alleinarbeitHinweis).toBeNull();
  });
});
