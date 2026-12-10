/* ==========================================================================
   OBJEKTBERICHT: SERVERSEITIGE RECHNUNG UND ENDPUNKT (WP-19.3, M-OB1)

   GET /api/objektbericht?objekt=…&von=…&bis=…[&format=csv] — echte Handler, Wegwerfablage, synthetische Daten, echte Registry.
   Geprüft: Rollen (nur Leitung und Planung), Mandantentrennung (Betrieb und Raum aus der Sitzung, nie aus der Anfrage), wirkendes
   Modul (gebucht, an, Mitbestimmung, Posten), Eingaben, Datensparsamkeit (keine Personen, kein Text), „ungeklärt“ statt 0,
   Mindestaggregation mit Hinweis bei kleinen Zahlen, CSV gleich dem Browser-Weg, Gleichheit mit der Browser-Rechnung, nur lesend.

   Aufruf: npm run pruefung:objektbericht-dienstzeit (läuft in der CI)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { objektberichtDaten, objektberichtCsv, objektberichtVerdichtung, OBJEKTBERICHT_MINDESTZAHL } from "../server/lib/modul-objektbericht.mjs";
import { objektberichtAbfrage, objektberichtErzeugen, OB } from "../server/lib/modul-objektberichtweg.mjs";
import { dienstzeitImBetrieb, dienstzeitQuelle, kontext } from "../server/lib/modul-objektbericht-dienstzeit.mjs";
import { objektberichtDienstzeit } from "../src/module/dienstzeit.js";

const WIRT = "127.0.0.1:3000";
const T1 = "2026-11-02", T2 = "2026-11-03";
const GEHEIM = ["Vorname-Geheim", "Nachname-Geheim", "Grippe-geheim", "Uebergabe-geheim", "Wachbuchtext-geheim", "pers-"];
const person = (id, rolle) => ({ id, vorname: "Vorname-Geheim", nachname: `Nachname-Geheim-${id}`, rolle, bereich: "e1", status: "aktiv",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const MB = { grundlage: "Betriebsvereinbarung (synthetisch)", bestaetigtAm: "2026-11-01T08:00:00.000Z", bestaetigtVon: "pers-lt" };
const einst = (opt = {}) => ({ branchenmodule: {
  posten: { an: opt.posten !== false },
  objektbericht: { an: opt.objektbericht !== false, ...(opt.ohneMitbestimmung ? {} : { mitbestimmung: MB }) } } });

/** Betrieb m1: Pforte (Soll Früh 3), Streife (Soll Nacht 1); T1 vollständig bestätigt, T2: pers-c mit unbestätigter Erfassung. */
const betrieb = (id = "m1", opt = {}) => ({
  id, name: `Betrieb ${id}`, pakete: opt.pakete || ["sicherheit"], einheiten: [{ id: "e1", name: "Team 1" }],
  personen: [person("pers-lt", "leitung"), person("pers-pl", "planer"), person("pers-sv", "subplaner"), person("pers-ma", "mitarbeiter"),
    person("pers-br", "betriebsrat"), person("pers-a", "mitarbeiter"), person("pers-b", "mitarbeiter"), person("pers-c", "mitarbeiter"), person("pers-n", "mitarbeiter")],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }, { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 }],
  abweichungen: { [`pers-a|${T1}`]: "F", [`pers-b|${T1}`]: "F", [`pers-c|${T1}`]: "F", [`pers-n|${T1}`]: "N",
    [`pers-a|${T2}`]: "F", [`pers-b|${T2}`]: "F", [`pers-c|${T2}`]: "F" },
  abwesenheiten: [],
  erfassung: {
    [`pers-a|${T1}`]: { start: "06:02", ende: "14:07", bestaetigt: true, grund: "Uebergabe-geheim" },
    [`pers-b|${T1}`]: { start: "05:58", ende: "13:55", bestaetigt: true },
    [`pers-c|${T1}`]: { start: "06:00", ende: "14:00", bestaetigt: true },
    [`pers-n|${T1}`]: { start: "21:55", ende: "06:10", bestaetigt: true },
    [`pers-a|${T2}`]: { start: "06:00", ende: "14:00", bestaetigt: true },
    [`pers-b|${T2}`]: { start: "06:00", ende: "14:00", bestaetigt: true },
    [`pers-c|${T2}`]: { start: "06:00", ende: "14:00", bestaetigt: false },   // erfasst, aber nicht bestätigt: zählt nie als Ist
  },
  objekte: [{ id: "o1", name: `Objekt ${id}`, posten: [
    { id: "po1", name: "Pforte", soll: { F: opt.sollPforte ?? 3 }, qualifikationen: [] },
    { id: "po2", name: "Streife", soll: { N: 1 }, qualifikationen: [] }] }],
  postenPlan: { [`pers-a|${T1}`]: "po1", [`pers-b|${T1}`]: "po1", [`pers-c|${T1}`]: "po1", [`pers-n|${T1}`]: "po2",
    [`pers-a|${T2}`]: "po1", [`pers-b|${T2}`]: "po1", [`pers-c|${T2}`]: "po1" },
  wachbuch: { "w1": { id: "wb-1", datum: T1, uhrzeit: "08:15", objektId: "o1", art: "kontrollgang", text: "Wachbuchtext-geheim", vonId: "pers-a", erfasst: "2026-11-02T08:16:00.000Z" } },
  einstellungen: einst(opt.einst), anfragen: [], nachrichten: [], einstempeln: {},
});

/** Ein großer Betrieb (Dienste × Posten × Personen × Tage) für die Rechenaufwand-Prüfung. */
function grossBetrieb(D, P, N, tage) {
  const dienste = Array.from({ length: D }, (_, i) => ({ id: `D${i}`, name: `D${i}`, start: "06:00", ende: "14:00", pause: 30 }));
  const personen = Array.from({ length: N }, (_, i) => ({ id: `p${i}`, vorname: "V", nachname: "N", rolle: i === 0 ? "leitung" : "mitarbeiter", bereich: "e1", status: "aktiv",
    eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }));
  const posten = Array.from({ length: P }, (_, i) => ({ id: `po${i}`, name: `P${i}`, soll: Object.fromEntries(dienste.map((d) => [d.id, 2])), qualifikationen: [] }));
  const abweichungen = {}, erfassung = {}, postenPlan = {}, tageListe = [];
  for (let t = 0; t < tage; t++) {
    const d = new Date(Date.UTC(2026, 10, 1 + t, 12)).toISOString().slice(0, 10);
    tageListe.push(d);
    personen.forEach((p, i) => { abweichungen[`${p.id}|${d}`] = `D${i % D}`; erfassung[`${p.id}|${d}`] = { start: "06:00", ende: "14:00", bestaetigt: true }; postenPlan[`${p.id}|${d}`] = `po${i % P}`; });
  }
  return { von: tageListe[0], bis: tageListe[tage - 1], m: { id: "m1", name: "Gross", pakete: ["sicherheit"], einheiten: [{ id: "e1", name: "T" }], personen, dienstarten: dienste,
    abweichungen, abwesenheiten: [], erfassung, objekte: [{ id: "o1", name: "O", posten }], postenPlan, wachbuch: {}, einstellungen: einst(), anfragen: [], nachrichten: [], einstempeln: {} } };
}

describe("Objektbericht-Endpunkt (GET /api/objektbericht) mit der echten Registry", () => {
  let wurzel, zustand, laden, daten, sitzungAnlegen, B, nr = 0, GRENZE_OB, SCHUTZ, SITZ;
  const tok = async (raum, pid, rolle, extra = {}) => (await sitzungAnlegen({ bestand: raum, name: pid || "x", rolle, person: pid, betrieb: 0, mandantId: "m1", einheit: null, ...extra },
    60 * 60 * 1000)).token;
  const lesen = async (token, abfrage, methode = "GET", herkunft) => {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": herkunft || `10.193.${Math.floor(nr / 250) % 250}.${nr % 250}`, ...(token ? { authorization: `Bearer ${token}` } : {}) };
    const a = await daten(new Request(`http://${WIRT}/api/objektbericht${abfrage}`, { method: methode, headers: kopf, ...(methode === "GET" ? {} : { body: "{}" }) }), {});
    const roh = await a.text();
    let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
    return { status: a.status, roh, kopf: a.headers, ...d };
  };
  const speichern = (raum, ...betriebe) => B.bestandSchreiben(laden(), raum, { version: 9, stand: 1, mandanten: betriebe }, { durch: "Pruefung" });
  const Q = `?objekt=o1&von=${T1}&bis=${T2}`;

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-ob1-"));
    zustand = await mkdtemp(path.join(tmpdir(), "centric-ob1-zustand-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ZUSTAND = zustand;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    const schutz = await import("../server/lib/schutz.mjs");
    GRENZE_OB = { ...schutz.GRENZEN.objektbericht };
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    SCHUTZ = schutz;
    daten = (await import("../server/funktionen/daten.mjs")).default;
    SITZ = await import("../server/lib/sitzungen.mjs");
    ({ sitzungAnlegen } = SITZ);
    B = await import("../server/lib/bestand.mjs");
  }, 60000);
  afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); if (zustand) await rm(zustand, { recursive: true, force: true }); });

  it("E1 Leitung und Planung: Bericht des eigenen Betriebs mit Soll, Ist, Fehlbestand und „ungeklärt“ statt 0", async () => {
    await speichern("ob1-e1", betrieb());
    for (const [pid, rolle] of [["pers-lt", "leitung"], ["pers-pl", "planer"]]) {
      const r = await lesen(await tok("ob1-e1", pid, rolle), Q);
      expect(r.status, rolle).toBe(200);
      expect(r.kopf.get("cache-control")).toBe("no-store");
      expect(r.bericht.objekt).toBe("Objekt m1");
      const t1 = r.bericht.tage.find((t) => t.datum === T1).zeilen.map((z) => [z.dienst, z.posten, z.soll, z.ist, z.fehlt, z.status]);
      expect(t1).toEqual([["F", "po1", 3, 3, 0, "ok"], ["N", "po2", 1, 1, 0, "ok"]]);
      /* T2: pers-c ist eingeteilt, aber ohne bestätigte Erfassung (nur unbestätigt) → Früh ungeklärt (null, nie 0); Nacht: niemand eingeteilt → 0 von 1. */
      const t2 = r.bericht.tage.find((t) => t.datum === T2).zeilen.map((z) => [z.dienst, z.posten, z.soll, z.ist, z.fehlt, z.status]);
      expect(t2).toEqual([["F", "po1", 3, null, null, "ungeklärt"], ["N", "po2", 1, 0, 1, "ok"]]);
      expect(r.bericht.ereignisse).toEqual([{ datum: T1, uhrzeit: "08:15", art: "kontrollgang" }]);
    }
  });
  it("E2 Datensparsam: keine Namen, Kennungen von Personen, Gründe oder Wachbuchtexte in der Antwort (JSON und CSV)", async () => {
    await speichern("ob1-e2", betrieb());
    const t = await tok("ob1-e2", "pers-lt", "leitung");
    for (const q of [Q, `${Q}&format=csv`]) {
      const r = await lesen(t, q);
      expect(r.status).toBe(200);
      for (const g of GEHEIM) expect(r.roh, g).not.toContain(g);
    }
  });
  it("E3 Mindestaggregation: Summen je Posten, ungeklärte Zeilen zählen nie als Ist, Hinweis bei kleinen Zahlen (Soll unter der Mindestzahl)", async () => {
    await speichern("ob1-e3", betrieb());
    const r = await lesen(await tok("ob1-e3", "pers-lt", "leitung"), Q);
    expect(OBJEKTBERICHT_MINDESTZAHL).toBe(3);
    const po1 = r.verdichtung.posten.find((p) => p.posten === "po1");
    expect(po1).toMatchObject({ zeilen: 2, soll: 6, sollBewertet: 3, ist: 3, fehlt: 0, ungeklaert: 1, kleineZahl: false });
    const po2 = r.verdichtung.posten.find((p) => p.posten === "po2");
    expect(po2).toMatchObject({ zeilen: 2, soll: 2, sollBewertet: 2, ist: 1, fehlt: 1, ungeklaert: 0, kleineZahl: true });
    expect(r.verdichtung).toMatchObject({ zeilen: 4, ungeklaert: 1, kleineZahl: true });
    expect(r.verdichtung.hinweise).toHaveLength(1);
    expect(r.verdichtung.hinweise[0]).toMatch(/Kleine Zahlen/);
    /* Ohne kleine Zahl: nur die Pforte (Soll 3) → kein Hinweis. */
    const nur = objektberichtVerdichtung({ tage: [{ datum: T1, zeilen: [{ dienst: "F", posten: "po1", name: "Pforte", soll: 3, ist: 3, fehlt: 0, status: "ok" }] }] });
    expect(nur).toMatchObject({ kleineZahl: false, hinweise: [] });
    expect(objektberichtVerdichtung({ grund: "x" })).toEqual({ posten: [], zeilen: 0, ungeklaert: 0, kleineZahl: false, hinweise: [] });
  });
  it("E4 CSV: genau objektberichtCsv des Berichts mit UTF-8-Kennung, ohne den Bericht doppelt; Hinweis zu kleinen Zahlen in Kopfzeile und Spalte", async () => {
    await speichern("ob1-e4", betrieb());
    const t = await tok("ob1-e4", "pers-lt", "leitung");
    const r = await lesen(t, `${Q}&format=csv`);
    expect(r.status).toBe(200);
    const json = await lesen(t, Q);
    expect(r.csv.inhalt).toBe("\uFEFF" + objektberichtCsv(json.bericht));
    expect(r.csv.typ).toBe("text/csv;charset=utf-8");
    expect(r.csv.name).toBe(`objektbericht_o1_${T1}_${T2}.csv`);
    expect(r.bericht).toBeUndefined();          // je Format eine Antwort
    expect(r.verdichtung).toBeUndefined();
    expect(r.hinweise).toEqual(json.verdichtung.hinweise);
    expect(r.csv.inhalt).toContain("Datum;Dienst;Posten;Soll;Ist;Fehlt;Status;Kleine Zahl");
    expect(r.csv.inhalt).toMatch(/\r\nHinweis;"?Kleine Zahlen: /);
    expect(r.csv.inhalt).toMatch(new RegExp(`${T1};N;Streife;1;1;0;ok;ja`));          // Soll 1 → kleine Zahl
    expect(r.csv.inhalt).toMatch(new RegExp(`${T1};F;Pforte;3;3;0;ok;(\r\n|$)`));      // Soll 3 → keine
    expect(json.csv).toBeUndefined();
    /* Ohne kleine Zahl keine Hinweiszeile. */
    await speichern("ob1-e4b", { ...betrieb(), objekte: [{ id: "o1", name: "O", posten: [{ id: "po1", name: "Pforte", soll: { F: 3 }, qualifikationen: [] }] }] });
    const r2 = await lesen(await tok("ob1-e4b", "pers-lt", "leitung"), `${Q}&format=csv`);
    expect(r2.csv.inhalt).not.toContain("Hinweis;");
    expect(r2.hinweise).toEqual([]);
  });
  it("E5 Gleich der Browser-Rechnung: Bericht und CSV stimmen mit objektberichtDaten auf der Sicht der Rolle überein", async () => {
    const b = betrieb();
    await speichern("ob1-e5", b);
    const r = await lesen(await tok("ob1-e5", "pers-pl", "planer"), Q);
    const sicht = bestandFuerRolle({ mandanten: [b] }, { rolle: "planer", person: "pers-pl", betrieb: 0, mandantId: "m1" }).mandanten[0];
    const sitz = { rolle: "planer", mandant: sicht, person: "pers-pl" };
    const browser = objektberichtDaten(sicht, { objektId: "o1", von: T1, bis: T2, zugriff: "voll", dienstzeit: objektberichtDienstzeit(sicht, sitz) });
    expect(r.bericht).toEqual(JSON.parse(JSON.stringify(browser)));
  });
  it("E6 Rollen: Schichtverantwortung, Beschäftigte, Betriebsrat, Kundenrolle, Betreiber, Demo-fremde und ohne Anmeldung nie 200, nie Daten", async () => {
    await speichern("ob1-e6", betrieb());
    for (const [pid, rolle] of [["pers-sv", "subplaner"], ["pers-ma", "mitarbeiter"], ["pers-br", "betriebsrat"], [null, "kunde"], [null, "betreiber"]]) {
      const r = await lesen(await tok("ob1-e6", pid, rolle), Q);
      expect([401, 403], `${rolle}`).toContain(r.status);
      expect(r.bericht, rolle).toBeUndefined();
      expect(r.roh, rolle).not.toContain("Pforte");
    }
    /* Sicherungsschlüssel (trägt die Rolle „leitung“, darf aber nur die Vollausgabe lesen): nie der Bericht. */
    const roh = "sk-ob1-e6-nur-zum-pruefen";
    const { epoche } = await (await import("../server/lib/schluesselepoche.mjs")).schluesselEpoche();
    await laden().setJSON("konto:ob1-e6-zugang", { bestand: "ob1-e6", rolle: "leitung", person: "pers-lt", mandantId: "m1", betrieb: 0 });
    await SITZ.sitzungsSpeicher().setJSON(SITZ.sicherungsSchluessel(roh), { bestand: "ob1-e6", rolle: "leitung", nurSicherung: true, betrieb: 0, mandantId: "m1",
      ersteller: { art: "code", konto: "ob1-e6-zugang", person: "pers-lt" },
      name: "Sicherungsschluessel (Pruefung)", epoche, angelegt: "2026-11-01T00:00:00.000Z", bis: Date.now() + 3600000 });   // zeit-ok: Ablaufzeit des Schlüssels als Datenwert
    const rs = await lesen(roh, Q);
    expect(rs.status).toBe(403);
    expect(rs.roh).not.toContain("Pforte");
    expect((await lesen(null, Q)).status).toBe(401);
    expect((await lesen("ungueltig", Q)).status).toBe(401);
    /* Eine Sitzung mit Planungsrolle ohne Person im Betrieb: die wirksame Rolle zählt (nicht die behauptete) → nie 200. */
    const fremd = await lesen(await tok("ob1-e6", "pers-unbekannt", "leitung"), Q);
    expect(fremd.status).not.toBe(200);
  });
  it("E7 Mandantentrennung: Betrieb und Raum kommen aus der Sitzung; fremdes Objekt wie unbekannt, Betriebs-Angaben in der Abfrage abgewiesen", async () => {
    const m1 = betrieb("m1"), m2 = betrieb("m2");
    m2.objekte[0].id = "o2";
    m2.personen = [...m2.personen.filter((p) => p.id !== "pers-lt"), { ...person("pers-lt2", "leitung") }];
    await speichern("ob1-e7", m1, m2);
    await speichern("ob1-e7b", { ...betrieb("m1"), objekte: [{ id: "o9", name: "Objekt Fremdraum", posten: [] }] });
    const t1 = await tok("ob1-e7", "pers-lt", "leitung");
    expect((await lesen(t1, `?objekt=o2&von=${T1}&bis=${T1}`)).status).toBe(404);
    expect((await lesen(t1, `?objekt=o9&von=${T1}&bis=${T1}`)).status).toBe(404);
    const t2 = await tok("ob1-e7", "pers-lt2", "leitung", { betrieb: 1, mandantId: "m2" });
    const r2 = await lesen(t2, `?objekt=o2&von=${T1}&bis=${T1}`);
    expect(r2.status).toBe(200);
    expect(r2.bericht.objekt).toBe("Objekt m2");
    expect((await lesen(t2, `?objekt=o1&von=${T1}&bis=${T1}`)).status).toBe(404);
    for (const extra of ["&mandant=m2", "&mandantId=m2", "&raum=ob1-e7b", "&rolle=leitung", "&betrieb=1"])
      expect((await lesen(t1, Q + extra)).status, extra).toBe(400);
  });
  it("E8 Wirkendes Modul: ohne Buchung, ausgeschaltet, ohne bestätigte Mitbestimmung oder ohne Modul Posten 403 mit Code, keine Daten", async () => {
    const faelle = [["ob1-e8a", { pakete: ["pflege"] }], ["ob1-e8b", { einst: { objektbericht: false } }],
      ["ob1-e8c", { einst: { ohneMitbestimmung: true } }], ["ob1-e8d", { einst: { posten: false } }]];
    for (const [raum, opt] of faelle) {
      await speichern(raum, betrieb("m1", opt));
      const r = await lesen(await tok(raum, "pers-lt", "leitung"), Q);
      expect([r.status, r.code], raum).toEqual([403, OB.MODUL]);
      expect(r.roh, raum).not.toContain("Pforte");
    }
  });
  it("E9 Eingaben: fehlend, ungültig, Zeitraum zu lang oder verkehrt, doppelte oder unbekannte Angaben 400; unbekanntes Objekt 404; nur GET", async () => {
    await speichern("ob1-e9", betrieb());
    const t = await tok("ob1-e9", "pers-lt", "leitung");
    for (const q of ["", "?objekt=o1", `?von=${T1}&bis=${T2}`, `?objekt=o1&von=${T1}`, `?objekt=o1&von=heute&bis=${T2}`, `?objekt=o1&von=${T2}&bis=${T1}`,
      "?objekt=o1&von=2026-01-01&bis=2026-03-31", `?objekt=o1&von=2026-02-30&bis=${T2}`, `${Q}&format=pdf`, `${Q}&format=csv&format=json`, `${Q}&objekt=o1`,
      `?objekt=${"x".repeat(101)}&von=${T1}&bis=${T2}`, `?objekt=&von=${T1}&bis=${T2}`])
      expect((await lesen(t, q)).status, q).toBe(400);
    const unbekannt = await lesen(t, `?objekt=zz&von=${T1}&bis=${T2}`);
    expect([unbekannt.status, unbekannt.code]).toEqual([404, OB.OBJEKT]);
    for (const m of ["POST", "PUT", "DELETE"]) expect([404, 405], m).toContain((await lesen(t, Q, m)).status);
  });
  it("E10 Schreibt nichts: der gespeicherte Bestand ist nach dem Lesen byte-gleich", async () => {
    await speichern("ob1-e10", betrieb());
    const vorher = JSON.stringify((await B.bestandLesenStreng(laden(), "ob1-e10")).bestand);
    const t = await tok("ob1-e10", "pers-lt", "leitung");
    await lesen(t, Q); await lesen(t, `${Q}&format=csv`); await lesen(t, "?objekt=zz&von=x&bis=y");
    expect(JSON.stringify((await B.bestandLesenStreng(laden(), "ob1-e10")).bestand)).toBe(vorher);
  });
  it("L3 HTTP: ein Lauf über 62 Tage mit 20 Diensten, 100 Posten und 300 Personen bleibt unter der Schranke; zusätzlich greift die eigene Grenze", async () => {
    const g = grossBetrieb(20, 100, 300, 62);
    await speichern("ob1-last", g.m);
    const token = await tok("ob1-last", "p0", "leitung");
    const t0 = performance.now();
    const r = await lesen(token, `?objekt=o1&von=${g.von}&bis=${g.bis}`);
    const ms = performance.now() - t0;
    expect(r.status).toBe(200);
    expect(r.bericht.tage).toHaveLength(62);
    expect(ms, `HTTP ${Math.round(ms)} ms`).toBeLessThan(8000);   // vorher über 20 s; Lesen, Sicht und Rechnung eingeschlossen
    /* Eigene Grenze: dieselbe Kennung, mehr Aufrufe als erlaubt → 429 (für diesen Teil gilt der echte Wert, sonst die weite Prüfgrenze). */
    const weit = SCHUTZ.GRENZEN.objektbericht;
    SCHUTZ.GRENZEN.objektbericht = { ...GRENZE_OB };
    try {
      let letzte = 0;
      for (let i = 0; i < GRENZE_OB.versuche + 2 && letzte !== 429; i++) letzte = (await lesen(token, `?objekt=zz&von=${T1}&bis=${T1}`, "GET", "10.194.0.2")).status;
      expect(letzte).toBe(429);
    } finally { SCHUTZ.GRENZEN.objektbericht = weit; }
  }, 120000);
  it("E11 Reproduzierbar: gleiche Daten und Zeitraum, gleiche Antwort", async () => {
    await speichern("ob1-e11", betrieb());
    const t = await tok("ob1-e11", "pers-lt", "leitung");
    const a = await lesen(t, Q), b = await lesen(t, Q);
    expect(a.roh).toBe(b.roh);
  });
});


describe("Rechenaufwand begrenzen (Kern): Zwischenspeicher je Tag und Dienst, Personenindex", () => {
  it("L1 gleiche Antwort mit und ohne Zwischenspeicher, jede (Tag, Dienst)-Frage höchstens einmal an die Quelle", () => {
    const { m, von, bis } = grossBetrieb(4, 6, 40, 5);
    m.erfassung["p3|2026-11-02"].bestaetigt = false;   // ein ungeklärter Fall dabei
    const tage = [...new Set(Object.keys(m.abweichungen).map((k) => k.split("|")[1]))];
    for (const d of tage) for (const dienst of m.dienstarten.map((x) => x.id))
      expect(dienstzeitImBetrieb(m, d, dienst, kontext()), `${d} ${dienst}`).toEqual(dienstzeitImBetrieb(m, d, dienst));
    let aufrufe = 0;
    const quelle = dienstzeitQuelle(m);
    const zaehlend = (d, x) => { aufrufe += 1; return quelle(d, x); };
    const b = objektberichtDaten(m, { objektId: "o1", von, bis, zugriff: "voll", dienstzeit: zaehlend });
    expect(b.grund).toBeUndefined();
    expect(aufrufe).toBeLessThanOrEqual(5 * 4);     // 5 Tage × 4 Dienste, nicht × 6 Posten
    expect(b.tage.some((t) => t.zeilen.some((z) => z.status === "ungeklärt"))).toBe(true);
  });
  it("L2 großer Betrieb (20 Dienste, 100 Posten, 500 Personen, 62 Tage): in Sekundenbruchteilen, weit unter der Schranke", () => {
    const { m, von, bis } = grossBetrieb(20, 100, 500, 62);
    const t0 = performance.now();
    const b = objektberichtDaten(m, { objektId: "o1", von, bis, zugriff: "voll", dienstzeit: dienstzeitQuelle(m) });
    const ms = performance.now() - t0;
    expect(b.grund).toBeUndefined();
    expect(b.tage).toHaveLength(62);
    /* Gemessen etwa 0,15 s (vorher etwa 26 s). Die Schranke ist bewusst weit (20-fach), damit ein langsamer Rechner nicht rot wird. */
    expect(ms, `Kern ${Math.round(ms)} ms`).toBeLessThan(3000);
  });
});

describe("Kern (ohne Ablage): Rolle und Modul werden im Kern geprüft, nicht nur im Handler", () => {
  const roh = () => ({ ...betrieb(), pakete: ["sicherheit"] });
  const abfrage = { objekt: "o1", von: T1, bis: T1, format: "json" };
  it("jede andere Rolle als leitung und planer wird abgewiesen, auch bei vollem Betrieb", () => {
    for (const rolle of ["subplaner", "mitarbeiter", "betriebsrat", "kunde", "betreiber", "", undefined, null, 5, "Leitung", "leitung "])
      expect(objektberichtErzeugen({ rolle, roh: roh(), sicht: roh(), abfrage }), String(rolle)).toMatchObject({ status: 403, code: OB.ROLLE });
    expect(objektberichtErzeugen({ rolle: "leitung", roh: roh(), sicht: roh(), abfrage }).status).toBe(200);
    expect(objektberichtErzeugen({ rolle: "planer", roh: roh(), sicht: roh(), abfrage }).status).toBe(200);
  });
  it("kein Betrieb: 404; Modul auf dem gespeicherten Betrieb entscheidet, nicht auf der Sicht", () => {
    expect(objektberichtErzeugen({ rolle: "leitung", roh: null, sicht: roh(), abfrage })).toMatchObject({ status: 404, code: OB.BETRIEB });
    expect(objektberichtErzeugen({ rolle: "leitung", roh: roh(), sicht: null, abfrage })).toMatchObject({ status: 404, code: OB.BETRIEB });
    const aus = { ...roh(), einstellungen: einst({ objektbericht: false }) };
    expect(objektberichtErzeugen({ rolle: "leitung", roh: aus, sicht: roh(), abfrage })).toMatchObject({ status: 403, code: OB.MODUL });
  });
  it("Abfrage: nur bekannte Schlüssel, je einmal; Vorgabe json", () => {
    expect(objektberichtAbfrage(new URLSearchParams(`objekt=o1&von=${T1}&bis=${T2}`))).toEqual({ objekt: "o1", von: T1, bis: T2, format: "json" });
    expect(objektberichtAbfrage(new URLSearchParams(`objekt=o1&von=${T1}&bis=${T2}&x=1`))).toHaveProperty("fehler");
    expect(objektberichtAbfrage(null)).toHaveProperty("fehler");
  });
});
