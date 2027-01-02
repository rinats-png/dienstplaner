/* ==========================================================================
   WP-48 / B-TW1: differenzierte Konfliktauflösung — echter Client gegen den
   echten Handler, gleichzeitig (Schalter AN nur in diesem Prozess)

   Entwurf: docs/acc45/WP48-KONFLIKT-ARCHITEKTUR.md 10 (3). Je Oberfläche
   eine eigene Modulinstanz von src/speicher.js mit eigener Sitzung; fetch
   wird auf daten() umgeleitet (wie pruefungen/wp48-5-oberflaeche.test.js).
   Gleichzeitigkeit: Teil-POSTs warten an einem Tor und gehen zusammen los;
   der Server ordnet sie unter der Raumsperre.

   S  Server: viele gleichzeitige Teil-POSTs auf kern:personen mit derselben
      Basis — genau einer gewinnt, alle anderen 409, nichts still verloren.
   D1 B-TW1: Leitung ändert eine fremde Person, Planung ihre Dichte (seit 2026-12-01 für die Leitung unsichtbar) —
      beide Reihenfolgen und gleichzeitig: wer die fremde Änderung sieht, 409 → zusammengeführt
      → 200, KEIN Fenster, beide Änderungen auf dem Server.
   D2 drei Oberflächen gleichzeitig (Leitung, Planung, Planung auf zweitem
      Gerät): alles erhalten.
   D3 echter Widerspruch derselben Person × Eigenschaft: Frage je Person ×
      Eigenschaft, „fremd“/„meins“, Unabhängiges bleibt in beiden Fällen.
   D4 Anzeigeeinstellung derselben Person auf zwei Geräten: eigene Frage.
   D5 Löschung gegen Änderung (beide Richtungen, beide Wahlen); D6 Anlage/
      Anlage. D7 Rechte: Schichtverantwortung und Beschäftigte mischen nur
      ihre Sicht; Verborgenes bleibt; fremde Zelle 403. D8 Mandantentrennung.
   N7 Review NIEDRIG-7 (src/speicher.js, uebernehmen): eine Zusammenführung nach
      409 (ohne ETag) hebt die Sperre des Voll-PUT nicht auf.
   // zeit-ok: Tagesangaben nur relativ zu heute (Kalenderrechnung des Servers); die Uhr dient nur als Obergrenze des
   //   Wartens auf eine Bedingung (WARTEN_MS), nie als Prüfgegenstand
   Aufruf: TZ=UTC npx vitest run pruefungen/wp48-konflikt-differenziert-echt.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const kopie = (x) => JSON.parse(JSON.stringify(x));
const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, B, G, sitzungAnlegen, tag;
let nr = 0;
const ROLLEN = {
  LT: { rolle: "leitung", person: "l1" },
  PL: { rolle: "planer", person: "p1" },
  SV: { rolle: "subplaner", person: "s1", einheit: "e1" },
  MA: { rolle: "mitarbeiter", person: "m0" },
};
const person = (id, rolle, einheit) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit, status: "aktiv",
  geburtstag: "1980-01-01", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], telefon: "0", email: `${id}@example.org` });
function bestandC() {
  const plan = {};
  for (const pid of ["m0", "a1", "s1"]) for (const n of [20, 23]) plan[`${pid}|${tag(n)}`] = "F";
  const betrieb = (id, personen) => ({ id, name: `Haus ${id}`, branche: "pflege", bundesland: "BE", status: "aktiv",
    einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }, { id: "e2", name: "WB 2", versatzTage: 0 }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
    zyklus: ["-"], anker: "2026-01-05", zyklusLaenge: 1, gruppen: [], versatzTageVon: {}, einstellungen: { ruhezeit: 11, maxFolge: 6 },
    personen, abweichungen: id === "m1" ? plan : {}, erfassung: {}, einstempeln: {}, wuensche: [], anfragen: [], nachrichten: [],
    abwesenheiten: [], freigaben: {}, bestaetigungen: [], protokoll: [] });
  return { version: 9, stand: 1, mandanten: [
    betrieb("m1", [person("m0", "mitarbeiter", "e1"), person("a1", "mitarbeiter", "e1"), person("s1", "subplaner", "e1"),
      person("p1", "planer", "ALLE"), person("l1", "leitung", "ALLE"), person("x1", "mitarbeiter", "e2")]),
    betrieb("m2", [person(M2_PERSON, "leitung", "ALLE")])] };
}
/* D8: Kennung der einzigen m2-Person. Lang und unverwechselbar, damit die Prüfung „keine m2-Daten“ nicht zufällig in
   der Anfragekennung des Teilwegs (24 Zeichen aus [A-Za-z0-9_-]) trifft — mit „z9“ geschah das in ~0,56 % je POST. */
const M2_PERSON = "fremdbetrieb-m2-leitung";
const M2_SPUR = new RegExp(`${M2_PERSON}|Haus m2|"m2"`);
let raumNr = 0;
async function raumMit(rollen) {
  const raum = `wp48-kd-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(bestandC())), { durch: "Pruefung" });
  const token = {};
  for (const k of rollen) {
    const r = ROLLEN[k.replace(/\d$/, "")];
    token[k] = (await sitzungAnlegen({ bestand: raum, name: `V N${r.person}`, rolle: r.rolle, person: r.person, betrieb: 0,
      mandantId: "m1", einheit: r.einheit || null }, 2 * 3600 * 1000)).token;
  }
  return { raum, token };
}
const gespeichert = async (raum) => (await B.bestandLesenStreng(laden(), raum)).bestand;
const gespeichertM = async (raum) => (await gespeichert(raum)).mandanten[0];
const pers = (m, id) => (m.personen || []).find((p) => p && p.id === id);

const speicherAttrappe = (vorab = {}) => { const m = new Map(Object.entries(vorab)); return { getItem: (k) => (m.has(k) ? m.get(k) : null),
  setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() }; };
const aufrufe = [];
/** Tor für Teil-POSTs: { offen: Promise, erreicht: number } — alle warten, bis es aufgeht (Gleichzeitigkeit). */
let teilTor = null;
/** Einmalig nach dem nächsten GET /api/bestand (Fremdschreiber zwischen frischem GET und Voll-PUT, wie wp48-5-oberflaeche). */
let nachGet = null;
/** Einmalig: die Antwort auf den nächsten Teil-POST geht verloren, nachdem der Server ihn bearbeitet hat (Ausgang unklar). */
let teilAntwortVerlieren = false;
function fetchStub() {
  vi.stubGlobal("fetch", async (url, opt = {}) => {
    nr += 1;
    const methode = opt.method || "GET";
    const kopf = { ...(opt.headers || {}), host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.48.${Math.floor(nr / 250) % 250}.${nr % 250}` };
    const eintrag = { url, methode, rumpf: opt.body ? JSON.parse(opt.body) : null, auth: kopf.authorization || null, status: null };
    aufrufe.push(eintrag);
    if (teilTor && methode === "POST" && url === "/api/bestand/teile") { teilTor.erreicht += 1; await teilTor.offen; }
    const a = await daten(new Request(`http://${WIRT}${url}`, { method: methode, headers: kopf, ...(opt.body ? { body: opt.body } : {}) }), {});
    eintrag.status = a.status;
    if (nachGet && methode === "GET" && url === "/api/bestand") { const f = nachGet; nachGet = null; await f(); }
    if (teilAntwortVerlieren && methode === "POST" && url === "/api/bestand/teile") {
      teilAntwortVerlieren = false; eintrag.status = "verloren"; throw new TypeError("Failed to fetch");
    }
    return a;
  });
}
async function oberflaeche(token, pid) {
  vi.resetModules();
  vi.stubGlobal("sessionStorage", speicherAttrappe({ "centric:token": token }));
  vi.stubGlobal("localStorage", speicherAttrappe());
  const SP = await import("../src/speicher.js");
  const g = await SP.lies();
  SP.teilwegUebernehmen(g.teilAntwort);
  return { SP, db: { ...g.bestand, session: { mandantId: "m1", personId: pid } }, g, lage: [], konflikt: [], fehler: [], auth: `Bearer ${token}` };
}
const optionen = (o) => ({ sofort: true, durch: "Pruefung", onKonflikt: (d) => o.konflikt.push(d), onFehler: (l) => o.fehler.push(l),
  onTeilLage: (z) => o.lage.push(z), onTeilLokal: (b) => { o.db = b; } });
/** Obergrenze für das Warten auf eine Bedingung (Review C): auf langsamen CI-Rechnern großzügig. Gewartet wird auf die
    Bedingung, nicht auf eine feste Zahl von Runden; die Prüfungen danach entscheiden, ob das Ergebnis stimmt. */
const WARTEN_MS = 30000;
async function bis(bedingung) {
  const ende = performance.now() + WARTEN_MS;
  while (!bedingung() && performance.now() < ende) await new Promise((r) => setTimeout(r, 5));
}
const fertig = (SP) => bis(() => !SP.schreibenAusstehend() || !!SP.teilwegLage()?.konflikte.length || SP.teilwegLage()?.phase === "neuLaden");
const speichern = async (o) => { await o.SP.schreib(o.db, optionen(o)); await fertig(o.SP); };
/** Eine Person im lokalen Stand ändern (fn: Person → Person oder null = entfernen). */
const aendere = (o, pid, fn) => { const m = o.db.mandanten.find((x) => x.id === "m1");
  const personen = m.personen.flatMap((p) => (p && p.id === pid ? (fn(p) ? [fn(p)] : []) : [p]));
  o.db = { ...o.db, mandanten: o.db.mandanten.map((x) => (x.id === "m1" ? { ...m, personen } : x)) }; };
const neuePerson = (o, p) => { const m = o.db.mandanten.find((x) => x.id === "m1");
  o.db = { ...o.db, mandanten: o.db.mandanten.map((x) => (x.id === "m1" ? { ...m, personen: [...m.personen, p] } : x)) }; };
/** Schreibaufrufe einer Oberfläche (ohne das Lesen beim Laden). */
const von = (o) => aufrufe.filter((a) => a.auth === o.auth && a.methode !== "GET").map((a) => `${a.methode} ${a.url} ${a.status}`);
/** Gleichzeitig: alle Speichervorgänge starten, ihre Teil-POSTs warten am Tor, dann gehen alle zugleich los. */
async function gleichzeitig(os) {
  let auf;
  teilTor = { offen: new Promise((r) => { auf = r; }), erreicht: 0 };
  const laeufe = os.map((o) => o.SP.schreib(o.db, optionen(o)));
  await bis(() => teilTor.erreicht >= os.length);
  expect(teilTor.erreicht, "alle Teil-POSTs am Tor").toBe(os.length);
  auf();
  await Promise.all(laeufe);
  for (const o of os) await fertig(o.SP);
  teilTor = null;
}

describe("B-TW1 echter Client gegen echten Handler (Schalter AN nur hier)", { timeout: 180000 }, () => {
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-wp48-kd-"));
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
    const HEUTE = Z.heuteBerlin();
    tag = (n) => Z.tagePlus(HEUTE, n);
  });
  afterEach(() => { vi.unstubAllGlobals(); aufrufe.length = 0; teilTor = null; nachGet = null; teilAntwortVerlieren = false;
    process.env.CENTRIC_TEILSPEICHERUNG = "true"; });
  afterAll(async () => {
    delete process.env.CENTRIC_TEILSPEICHERUNG;
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("S Server: 6 gleichzeitige Teil-POSTs auf kern:personen mit derselben Basis — genau einer 200, fünf 409, Stand = der des Gewinners", async () => {
    const { raum, token } = await raumMit(["LT", "LT2", "LT3", "PL", "PL2", "PL3"]);
    const post = async (t, rumpf) => { const a = await daten(new Request(`http://${WIRT}/api/bestand/teile`, { method: "POST",
      headers: { authorization: `Bearer ${t}`, "content-type": "application/json", host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.47.0.${++nr % 250}` },
      body: JSON.stringify(rumpf) }), {}); return { status: a.status, d: await a.json() }; };
    const g = await daten(new Request(`http://${WIRT}/api/bestand`, { headers: { authorization: `Bearer ${token.LT}`, host: WIRT, "x-forwarded-for": "10.47.1.1" } }), {});
    const gd = await g.json();
    const m = gd.bestand.mandanten.find((x) => x.id === "m1");
    const namen = Object.keys(token).map((k, i) => [k, `Neu${i}`]);
    const ergebnisse = await Promise.all(namen.map(([k, n]) => post(token[k], { format: 1, epoche: gd.teile.epoche, anfrage: `gleich-${k}-0001`,
      kern: { personen: { basis: gd.teile.versionen["kern:personen"], wert: m.personen.map((p) => (p.id === "a1" ? { ...p, nachname: n } : p)) } } })));
    const st = ergebnisse.map((e) => e.status).sort();
    expect(st).toEqual([200, 409, 409, 409, 409, 409]);
    const sieger = namen[ergebnisse.findIndex((e) => e.status === 200)][1];
    expect(pers(await gespeichertM(raum), "a1").nachname).toBe(sieger);
    for (const e of ergebnisse.filter((x) => x.status === 409)) {
      expect(e.d.code).toBe("TEILE_KONFLIKT");
      expect(pers({ personen: e.d.konflikt.kern[0].aktuell }, "a1").nachname, "409 nennt den Stand des Siegers").toBe(sieger);
    }
  });

  for (const art of ["LT zuerst", "PL zuerst", "gleichzeitig"]) {
    it(`D1 B-TW1 (${art}): Leitung ändert a1, Planung ihre Dichte → zusammengeführt ohne Fenster, beide gespeichert`, async () => {
      fetchStub();
      const { raum, token } = await raumMit(["LT", "PL"]);
      const lt = await oberflaeche(token.LT, "l1");
      const pl = await oberflaeche(token.PL, "p1");
      aendere(lt, "a1", (p) => ({ ...p, nachname: "Leitung-Neu" }));
      aendere(pl, "p1", (p) => ({ ...p, dichte: "kompakt" }));
      if (art === "gleichzeitig") await gleichzeitig([lt, pl]);
      else for (const o of art === "LT zuerst" ? [lt, pl] : [pl, lt]) await speichern(o);
      for (const o of [lt, pl]) {
        expect(o.lage, "kein Fenster").toEqual([]);
        expect(o.konflikt).toEqual([]);
        expect(o.fehler).toEqual([]);
        expect(o.SP.schreibenAusstehend()).toBe(false);
      }
      expect(aufrufe.some((a) => a.methode === "PUT"), "kein Voll-PUT").toBe(false);
      /* Seit der Betreiberentscheidung 2026-12-01 (ARCHITEKTUR 12.4, Option B) sieht die Leitung die Dichte der Planung nicht
         mehr: ihre Sicht auf das Personal ändert sich dadurch nicht, ihr Teil-POST geht ohne 409 durch (vorher bei „PL zuerst“
         409 → zusammengeführt → 200). Die Dichte bleibt trotzdem erhalten (Rückfüllung aus dem gespeicherten Stand). Die
         Planung sieht die Änderung der Leitung weiterhin: Kommt die Leitung zuerst, bekommt die Planung 409 → 200. */
      expect(von(lt), "Leitung: nie ein Konflikt mit der Dichte einer anderen Person").toEqual(["POST /api/bestand/teile 200"]);
      if (art === "LT zuerst") expect(von(pl)).toEqual(["POST /api/bestand/teile 409", "POST /api/bestand/teile 200"]);
      else if (art === "PL zuerst") expect(von(pl)).toEqual(["POST /api/bestand/teile 200"]);
      else expect([["POST /api/bestand/teile 200"], ["POST /api/bestand/teile 409", "POST /api/bestand/teile 200"]]).toContainEqual(von(pl));
      expect(aufrufe.filter((a) => a.methode === "GET").length, "kein zusätzliches GET zum Zusammenführen (nur das Laden je Oberfläche)").toBe(2);
      const m = await gespeichertM(raum);
      expect(pers(m, "a1").nachname, "Änderung der Leitung erhalten").toBe("Leitung-Neu");
      expect(pers(m, "p1").dichte, "Dichte der Planung erhalten").toBe("kompakt");
      expect(Object.prototype.hasOwnProperty.call(pers(lt.db.mandanten[0], "p1"), "dichte"), "die Leitung sieht die Dichte der Planung nicht").toBe(false);
      /* Bekam die Planung den 409, sieht sie danach den zusammengeführten Stand. */
      if (von(pl)[0] === "POST /api/bestand/teile 409") {
        expect(pers(pl.db.mandanten[0], "a1").nachname).toBe("Leitung-Neu");
        expect(pers(pl.db.mandanten[0], "p1").dichte).toBe("kompakt");
      }
    });
  }

  it("D2 drei Oberflächen gleichzeitig (Leitung a1, Planung Dichte, Planung zweites Gerät Telefon von x1): alles erhalten", async () => {
    fetchStub();
    const { raum, token } = await raumMit(["LT", "PL", "PL2"]);
    const lt = await oberflaeche(token.LT, "l1");
    const pl = await oberflaeche(token.PL, "p1");
    const pl2 = await oberflaeche(token.PL2, "p1");
    aendere(lt, "a1", (p) => ({ ...p, nachname: "L3" }));
    aendere(pl, "p1", (p) => ({ ...p, dichte: "kompakt" }));
    aendere(pl2, "x1", (p) => ({ ...p, telefon: "0301" }));
    await gleichzeitig([lt, pl, pl2]);
    for (const o of [lt, pl, pl2]) { expect(o.lage).toEqual([]); expect(o.fehler).toEqual([]); expect(o.SP.schreibenAusstehend()).toBe(false); }
    const m = await gespeichertM(raum);
    expect([pers(m, "a1").nachname, pers(m, "p1").dichte, pers(m, "x1").telefon]).toEqual(["L3", "kompakt", "0301"]);
  });

  for (const wahl of ["fremd", "meins"]) {
    it(`D3 echter Widerspruch a1.nachname (+ unabhängige Dichte) → eine Frage je Person × Eigenschaft, „${wahl}“`, async () => {
      fetchStub();
      const { raum, token } = await raumMit(["LT", "PL"]);
      const lt = await oberflaeche(token.LT, "l1");
      const pl = await oberflaeche(token.PL, "p1");
      aendere(lt, "a1", (p) => ({ ...p, nachname: "Leitung", telefon: "111" }));
      aendere(pl, "a1", (p) => ({ ...p, nachname: "Planung" }));
      aendere(pl, "p1", (p) => ({ ...p, dichte: "kompakt" }));
      await speichern(lt);
      const vorher = await gespeichert(raum);
      await speichern(pl);
      expect(pl.lage).toHaveLength(1);
      const fragen = pl.lage[0].konflikte;
      expect(fragen.map((f) => f.id)).toEqual(["e:personen:a1:nachname"]);
      expect(await gespeichert(raum), "offene Frage: nichts geschrieben").toEqual(vorher);
      expect(pl.SP.schreibenAusstehend()).toBe(true);
      const neu = pl.SP.teilEntscheidungAnwenden({ "e:personen:a1:nachname": wahl });
      expect(neu).toBeTruthy();
      pl.db = neu;
      await fertig(pl.SP);
      expect(pl.fehler).toEqual([]);
      const m = await gespeichertM(raum);
      expect(pers(m, "a1").nachname).toBe(wahl === "fremd" ? "Leitung" : "Planung");
      expect(pers(m, "a1").telefon, "unabhängige Änderung der Leitung an derselben Person bleibt").toBe("111");
      expect(pers(m, "p1").dichte, "unabhängige eigene Änderung bleibt").toBe("kompakt");
      expect(pl.SP.schreibenAusstehend()).toBe(false);
      expect(aufrufe.some((a) => a.methode === "PUT")).toBe(false);
    });
  }

  it("D4 Anzeigeeinstellung derselben Person auf zwei Geräten → eigene Frage „Anzeigeeinstellung“, getrennt von Stammdaten", async () => {
    fetchStub();
    const { raum, token } = await raumMit(["LT", "PL", "PL2"]);
    const lt = await oberflaeche(token.LT, "l1");
    const pl = await oberflaeche(token.PL, "p1");
    const pl2 = await oberflaeche(token.PL2, "p1");
    aendere(pl2, "p1", (p) => ({ ...p, thema: "dunkel" }));
    aendere(lt, "a1", (p) => ({ ...p, nachname: "Gleichzeitig" }));
    aendere(pl, "p1", (p) => ({ ...p, thema: "hell" }));
    await speichern(pl2);
    await speichern(lt);
    await speichern(pl);
    expect(pl.lage).toHaveLength(1);
    expect(pl.lage[0].konflikte.map((f) => f.id)).toEqual(["e:personen:p1:thema"]);
    const { frageText } = await import("../src/app/teilkonflikt.js");
    const { bezeichne } = await import("../src/app/feldbezeichnungen.js");
    const t = frageText(pl.lage[0].konflikte[0], pl.db.mandanten[0], bezeichne);
    expect(t).toMatchObject({ titel: "Anzeigeeinstellung von V Np1: Farbstimmung", meins: "Hell", fremd: "Dunkel" });
    pl.db = pl.SP.teilEntscheidungAnwenden({ "e:personen:p1:thema": "meins" });
    await fertig(pl.SP);
    const m = await gespeichertM(raum);
    expect([pers(m, "p1").thema, pers(m, "a1").nachname]).toEqual(["hell", "Gleichzeitig"]);
  });

  for (const [richtung, wahl] of [["fremd-entfernt", "fremd"], ["fremd-entfernt", "meins"], ["ich-entfernt", "fremd"], ["ich-entfernt", "meins"]]) {
    it(`D5 Löschung gegen Änderung (${richtung}, „${wahl}“): Frage je Person, Ergebnis wie gewählt, Rest bleibt`, async () => {
      fetchStub();
      const { raum, token } = await raumMit(["LT", "PL"]);
      const lt = await oberflaeche(token.LT, "l1");
      const pl = await oberflaeche(token.PL, "p1");
      if (richtung === "fremd-entfernt") { aendere(lt, "x1", () => null); aendere(pl, "x1", (p) => ({ ...p, telefon: "999" })); }
      else { aendere(lt, "x1", (p) => ({ ...p, telefon: "777" })); aendere(pl, "x1", () => null); }
      aendere(pl, "p1", (p) => ({ ...p, dichte: "kompakt" }));
      await speichern(lt);
      expect(lt.fehler).toEqual([]);
      await speichern(pl);
      expect(pl.lage).toHaveLength(1);
      expect(pl.lage[0].konflikte.map((f) => f.id)).toEqual(["e:personen:x1:*"]);
      pl.db = pl.SP.teilEntscheidungAnwenden({ "e:personen:x1:*": wahl });
      await fertig(pl.SP);
      expect(pl.fehler).toEqual([]);
      const m = await gespeichertM(raum);
      const x1 = pers(m, "x1");
      const erwartet = richtung === "fremd-entfernt" ? (wahl === "fremd" ? null : "999") : (wahl === "fremd" ? "777" : null);
      expect(x1 ? x1.telefon : null).toBe(erwartet);
      expect(pers(m, "p1").dichte).toBe("kompakt");
      expect(pl.SP.schreibenAusstehend()).toBe(false);
    });
  }

  it("D6 Anlage/Anlage: Leitung und Planung legen je eine Person an → beide, keine Frage", async () => {
    fetchStub();
    const { raum, token } = await raumMit(["LT", "PL"]);
    const lt = await oberflaeche(token.LT, "l1");
    const pl = await oberflaeche(token.PL, "p1");
    neuePerson(lt, person("n1", "mitarbeiter", "e1"));
    neuePerson(pl, person("n2", "mitarbeiter", "e2"));
    await gleichzeitig([lt, pl]);
    expect([lt.lage, pl.lage]).toEqual([[], []]);
    const m = await gespeichertM(raum);
    expect(["n1", "n2"].map((id) => !!pers(m, id))).toEqual([true, true]);
  });

  it("D7 Rechte: Schichtverantwortung und Beschäftigte mischen nur ihre Sicht; Verborgenes und fremde Änderungen bleiben; fremde Zelle 403", async () => {
    fetchStub();
    const { raum, token } = await raumMit(["LT", "SV", "MA"]);
    const lt = await oberflaeche(token.LT, "l1");
    const sv = await oberflaeche(token.SV, "s1");
    const ma = await oberflaeche(token.MA, "m0");
    /* Leitung ändert sichtbares (Nachname a1) und für SV/MA verborgenes (Geburtstag a1, Telefon x1). */
    aendere(lt, "a1", (p) => ({ ...p, nachname: "LT-a1", geburtstag: "1970-02-02" }));
    aendere(lt, "x1", (p) => ({ ...p, telefon: "x-neu" }));
    aendere(sv, "s1", (p) => ({ ...p, dichte: "kompakt" }));
    aendere(ma, "m0", (p) => ({ ...p, thema: "dunkel" }));
    await speichern(lt);
    await speichern(sv);
    await speichern(ma);
    for (const o of [sv, ma]) { expect(o.lage).toEqual([]); expect(o.fehler).toEqual([]); expect(o.SP.schreibenAusstehend()).toBe(false); }
    const m = await gespeichertM(raum);
    expect([pers(m, "a1").nachname, pers(m, "a1").geburtstag, pers(m, "x1").telefon]).toEqual(["LT-a1", "1970-02-02", "x-neu"]);
    expect([pers(m, "s1").dichte, pers(m, "m0").thema]).toEqual(["kompakt", "dunkel"]);
    /* Beschäftigte: Zelle einer anderen Person → 403, nichts geschrieben. */
    const vorher = await gespeichert(raum);
    const r = await daten(new Request(`http://${WIRT}/api/bestand/teile`, { method: "POST",
      headers: { authorization: `Bearer ${token.MA}`, "content-type": "application/json", host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": "10.47.2.2" },
      body: JSON.stringify({ format: 1, epoche: ma.SP.teilwegLage().epoche, zellen: [{ feld: "abweichungen", k: `a1|${tag(20)}`, alt: "F", neu: "-" }] }) }), {});
    expect(r.status).toBe(403);
    expect(await gespeichert(raum)).toEqual(vorher);
  });

  it("D8 Mandantentrennung: Zusammenführung in m1 ändert m2 nicht (Bytes gleich), die Sicht nennt m2 nicht", async () => {
    fetchStub();
    const { raum, token } = await raumMit(["LT", "PL"]);
    const vorher = kopie((await gespeichert(raum)).mandanten[1]);
    const lt = await oberflaeche(token.LT, "l1");
    const pl = await oberflaeche(token.PL, "p1");
    expect(JSON.stringify(pl.g.bestand)).not.toMatch(M2_SPUR);
    aendere(lt, "a1", (p) => ({ ...p, nachname: "T" }));
    aendere(pl, "p1", (p) => ({ ...p, dichte: "kompakt" }));
    await gleichzeitig([lt, pl]);
    for (const a of aufrufe.filter((x) => x.methode === "POST")) expect(JSON.stringify(a.rumpf)).not.toMatch(M2_SPUR);
    expect((await gespeichert(raum)).mandanten[1]).toEqual(vorher);
  });

  for (const schalter of ["AN", "AUS"]) {
    it(`N6 Nebenbefund (Schalter ${schalter}): Beschäftigte und Schichtverantwortung speichern Startansicht, „Bewegung reduzieren“, Weckruf und Hinweise der eigenen Person; fremde Person unverändert`, async () => {
      /* Vorher (bis 2026-11-30): beide Felder fehlten in rechte.mjs SELBST_FELDER — Beschäftigte: still verworfen,
         Schichtverantwortung: 403 „An der eigenen Person ist startansicht der Leitung vorbehalten.“ */
      if (schalter === "AUS") delete process.env.CENTRIC_TEILSPEICHERUNG;
      fetchStub();
      const { raum, token } = await raumMit(["SV", "MA"]);
      /* Nacheinander geladen und gespeichert: ohne Teilweg hätte die zweite Oberfläche sonst einen veralteten ETag (409,
         gewöhnlicher Voll-PUT-Konflikt, nicht Gegenstand dieser Prüfung). */
      const sv = await oberflaeche(token.SV, "s1");
      /* weckzeit/benachrichtigung seit 2026-12-01 (Betreiberentscheidung; vorher ebenso verworfen bzw. 403). */
      const erinnern = { weckzeit: { aktiv: true, vorlauf: 60 }, benachrichtigung: { push: false, briefing: false, briefingZeit: "07:00" } };
      aendere(sv, "s1", (p) => ({ ...p, startansicht: "plan", wenigerBewegung: true, ...erinnern }));
      await speichern(sv);
      const ma = await oberflaeche(token.MA, "m0");
      aendere(ma, "m0", (p) => ({ ...p, startansicht: "meinplan", wenigerBewegung: true, ...erinnern }));
      /* Beschäftigte „schicken“ dieselben Felder an einer fremden Person mit — wirkungslos (nur die eigene Person zählt). */
      aendere(ma, "a1", (p) => ({ ...p, startansicht: "fremd", wenigerBewegung: true, ...erinnern }));
      await speichern(ma);
      for (const o of [sv, ma]) { expect(o.fehler).toEqual([]); expect(o.konflikt).toEqual([]); expect(o.SP.schreibenAusstehend()).toBe(false); }
      expect(aufrufe.filter((a) => a.methode !== "GET").map((a) => a.url)).toEqual(schalter === "AN"
        ? ["/api/bestand/teile", "/api/bestand/teile"] : ["/api/bestand", "/api/bestand"]);
      const m = await gespeichertM(raum);
      expect([pers(m, "s1").startansicht, pers(m, "s1").wenigerBewegung]).toEqual(["plan", true]);
      expect([pers(m, "m0").startansicht, pers(m, "m0").wenigerBewegung]).toEqual(["meinplan", true]);
      expect([pers(m, "a1").startansicht, pers(m, "a1").wenigerBewegung], "fremde Person unverändert").toEqual([undefined, undefined]);
      for (const pid of ["s1", "m0"]) expect([pers(m, pid).weckzeit, pers(m, pid).benachrichtigung], pid).toEqual([erinnern.weckzeit, erinnern.benachrichtigung]);
      expect([pers(m, "a1").weckzeit, pers(m, "a1").benachrichtigung], "a1").toEqual([undefined, undefined]);
    });
  }

  it("N7 (Review NIEDRIG-7): Zusammenführung nach 409 hebt die Sperre des Voll-PUT nicht auf — der spätere Voll-PUT bleibt gesperrt", async () => {
    /* Die Sperre (src/speicher.js, uebernehmen) hängt daran, ob ein ETag übergeben wird: die Zusammenführung übergibt keinen
       (undefined), ein frisches GET seinen ETag. Diese Prüfung hält das Verhalten fest; Mutante: Sperre immer aufheben. */
    fetchStub();
    const { raum, token } = await raumMit(["LT", "PL"]);
    const lt = await oberflaeche(token.LT, "l1");
    const pl = await oberflaeche(token.PL, "p1");
    const betriebSetzen = (o, fn) => { o.db = { ...o.db, mandanten: o.db.mandanten.map((x) => (x.id === "m1" ? fn(x) : x)) }; };
    aendere(lt, "a1", (p) => ({ ...p, nachname: "N7-1" }));
    await speichern(lt);
    expect(von(lt)).toEqual(["POST /api/bestand/teile 200"]);
    /* 1  Voll-PUT (Feld ohne Version) mit Fremdschreiber zwischen frischem GET und PUT → 409 → Sperre. */
    betriebSetzen(lt, (m) => ({ ...m, notizen: [] }));
    nachGet = async () => { aendere(pl, "x1", (p) => ({ ...p, telefon: "pl-1" })); await speichern(pl); };
    aufrufe.length = 0;
    await lt.SP.schreib(lt.db, optionen(lt));
    expect(von(lt)).toEqual(["PUT /api/bestand 409"]);
    expect(lt.konflikt).toHaveLength(1);
    /* 2  Ohne das Feld ohne Version: Teil-POST, 409 (Personal inzwischen fremd geändert) → zusammengeführt → 200. Die
          Zusammenführung übernimmt einen Stand OHNE ETag. */
    betriebSetzen(lt, (m) => { const { notizen: _weg, ...rest } = m; return rest; });
    aendere(lt, "l1", (p) => ({ ...p, dichte: "kompakt" }));
    aufrufe.length = 0;
    await speichern(lt);
    expect(von(lt)).toEqual(["POST /api/bestand/teile 409", "POST /api/bestand/teile 200"]);
    expect(lt.lage).toEqual([]);
    expect([pers(await gespeichertM(raum), "x1").telefon, pers(await gespeichertM(raum), "l1").dichte]).toEqual(["pl-1", "kompakt"]);
    /* 3  Ausgang einer Sendung unklar, dann schaltet der Server den Teilweg ab: neu aufsetzen liest frisch, findet keinen
          Teilweg („aus“, ohne den gelesenen Stand zu übernehmen) → Voll-PUT. Der ist weiter gesperrt: kein PUT. */
    aendere(lt, "l1", (p) => ({ ...p, thema: "dunkel" }));
    teilAntwortVerlieren = true;
    await lt.SP.schreib(lt.db, optionen(lt));
    expect(aufrufe.at(-1)).toMatchObject({ methode: "POST", status: "verloren" });
    delete process.env.CENTRIC_TEILSPEICHERUNG;
    const vorher = await gespeichert(raum);
    aendere(lt, "a1", (p) => ({ ...p, nachname: "N7-3" }));
    aufrufe.length = 0;
    const fehlerVorher = lt.fehler.length;
    await lt.SP.schreib(lt.db, optionen(lt));
    expect(von(lt), "gesperrt: kein Voll-PUT nach einer Zusammenführung ohne gelesenen Stand").toEqual([]);
    expect(aufrufe.map((a) => `${a.methode} ${a.url}`)).toEqual(["GET /api/bestand"]);
    expect(lt.fehler.slice(fehlerVorher).map((f) => f.art)).toEqual(["vollGesperrt"]);
    expect(await gespeichert(raum), "nichts geschrieben").toEqual(vorher);
  });
});
