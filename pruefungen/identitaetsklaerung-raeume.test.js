/* ==========================================================================
   IDENTITÄTSKLÄRUNG IN DEN EIGENEN RÄUMEN DER BETRIEBE (Selbststart, Ersteinrichtung)
   Entscheidung 12.12.2026 19:00 Nr. 6, Nachtrag Variante A — server/lib/klaerraeume.mjs, daten.mjs

   Echte Bibliothek und echter Betreiberweg, Wegwerfablage, erfundene Daten.
     1. Ende zu Ende: Betrieb im eigenen Raum — Absage der zweiten Leitung → Klärung durch den Betreiber → Freigabe.
     2. Sicht: aus fremden Räumen nur Betriebe mit offener oder erledigter Klärung, nur Namen der Leitungen; keine
        weiteren Personen, Nummern, Adressen, Zugänge, kein Betriebsname aus dem Bestand; Demoräume nie.
     3. Mandantentrennung: Raum nur aus der Liste des Servers, erneut geprüft (nicht gelistet, Demo, Löschung begonnen,
        kein Kern, falsche Form); Betrieb eines anderen Raums; Trennung nur zwischen Leitungen; Schranken bleiben.
     5. Liste ohne Personennamen (wie W72); Namen erst über POST /api/identitaetsklaerung-oeffnen mit frischem Code.
     4. Ein unlesbarer Raum leert die Liste nicht (nicht prüfbar); viele Räume ohne Leitung: begrenzter Aufwand.

   Aufruf: npx vitest run pruefungen/identitaetsklaerung-raeume.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, writeFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 60000, hookTimeout: 120000 });

const WIRT = "127.0.0.1:3000";
let wurzel, zustand, laden, daten, B, K, ZF, BZ, IK, L, KR, CODES, sitzungAnlegen;
let ms = Date.UTC(2026, 11, 12, 10, 0, 15);
const weiter = () => { ms += 30_000; vi.setSystemTime(new Date(ms)); };

const person = (id, rolle = "leitung", extra = {}) => ({ id, vorname: "Rita", nachname: `Raum-${id}`, rolle, bereich: "e1",
  status: "aktiv", personalnummer: `NR-${id}`, email: `${id}@geheim.example`, telefon: "0170-999",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const betrieb = (id, personen, name = "Interner Betriebsname") => ({ id, name, status: "aktiv", einheiten: [{ id: "e1" }],
  standorte: [], dienstarten: [{ id: "F", name: "F" }], personen, abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [],
  dienstbuch: [], abwesenheiten: [] });
const schreiben = (raum, mandanten) => B.bestandSchreiben(laden(), raum, { version: 9, mandanten }, { durch: "Pruefung" });
const bestandVon = async (raum) => (await B.bestandLesenStreng(laden(), raum, { merken: false })).bestand;

let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.82.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};

/** Code-Zugang mit eingerichtetem Faktor; der Ablageschlüssel entsteht aus einem echten Code (für die Zustimmung). */
const zugang = async (raum, mandantId, id, rolle = "leitung", extra = {}) => {
  nr += 1;
  const code = `RK${String(nr).padStart(2, "0")}-PRUE-0001`;
  const schl = CODES.ablageSchluessel(code);
  await K.kontoSchreiben(laden(), schl, { bestand: raum, rolle, person: id, betrieb: 0, mandantId, name: `R ${id}`,
    angelegt: "2026-01-01T00:00:00.000Z", ...extra });
  const fid = BZ.rollenZweifaktorId(schl);
  const geheim = Buffer.from(`g-${schl}`);
  await laden().setJSON(`zweifaktor:${fid}`, { stand: "aktiv", geheimnis: ZF.verschluesseln(geheim, fid), generation: 1,
    aktiviert: "2026-01-01T00:00:00.000Z" });
  return { schl, zugangscode: code, code: () => { weiter(); return ZF.hotp(geheim, ZF.schrittZu(ms)); } };
};

const EIGEN = "ik-betreiberraum";
const SELBST = "t-klaer-selbst";
const Z = {};
let tB, codeB, tL;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-ikr-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-ikr-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-identitaetsklaerung-raeume-0123456789";
  delete process.env.CENTRIC_ZUGANG_ZWEITE_LEITUNG;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(ms));
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  IK = await import("../server/lib/identitaetsklaerung.mjs");
  L = await import("../server/lib/einladungen.mjs");
  KR = await import("../server/lib/klaerraeume.mjs");
  CODES = await import("../server/lib/codes.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));

  /* Eigener Raum des Betreibers: ein Betrieb mit zwei Leitungen (wie bisher). */
  await schreiben(EIGEN, [betrieb("m1", [person("e1"), person("e2")], "Betreiberhaus")]);
  await zugang(EIGEN, "m1", "e1");
  await zugang(EIGEN, "m1", "e2");

  /* Selbststart mit zwei Leitungen und einer Planerin, deren früherer Zugang gesperrt ist (neuer braucht die zweite Leitung). */
  await schreiben(SELBST, [betrieb("m1", [person("l1"), person("l2"), person("p1", "planer"), person("x9", "mitarbeiter")])]);
  Z.l1 = await zugang(SELBST, "m1", "l1");
  Z.l2 = await zugang(SELBST, "m1", "l2");
  Z.p1 = await zugang(SELBST, "m1", "p1", "planer", { gesperrt: true, gesperrtAm: "2026-06-01T00:00:00.000Z" });
  /* Einzelbetrieb (eine Leitung, ungeklärt): dort gibt es nichts zu klären. */
  await schreiben("t-klaer-einzel", [betrieb("m1", [person("s1")])]);
  await zugang("t-klaer-einzel", "m1", "s1");
  /* Gelöscht (Löschung begonnen), Demo, unlesbar, nicht gelistet. */
  await schreiben("t-klaer-weg", [betrieb("m1", [person("w1"), person("w2")])]);
  await zugang("t-klaer-weg", "m1", "w1"); await zugang("t-klaer-weg", "m1", "w2");
  await laden().setJSON("loeschung:t-klaer-weg", { seit: ms });
  await schreiben("demo-klaer", [betrieb("m1", [person("d1"), person("d2")])]);
  await zugang("demo-klaer", "m1", "d1"); await zugang("demo-klaer", "m1", "d2");
  await schreiben("t-klaer-fremd", [betrieb("m7", [person("f1"), person("f2")])]);
  await zugang("t-klaer-fremd", "m7", "f1"); await zugang("t-klaer-fremd", "m7", "f2");
  await schreiben("t-klaer-kaputt", [betrieb("m1", [person("k1"), person("k2")])]);

  const eintrag = (raum, name) => ({ raum, name, branche: "sonstige", email: null, zugaenge: 2, angelegt: "2026-12-01",
    laeuftAb: "2027-01-01", herkunft: "x" });
  await laden().setJSON("selbststarts", [eintrag(SELBST, "Haus Selbst"), eintrag("t-klaer-einzel", "Einzelhaus"),
    eintrag("t-klaer-weg", "Weghaus"), eintrag("demo-klaer", "Demohaus"), eintrag("t-klaer-kaputt", "Kaputthaus"),
    eintrag("t-klaer-ohne-kern", "Leerhaus"), eintrag(SELBST, "Doppelt")]);

  /* Unlesbar: Kern (bzw. jede Datei des Raums) mit kaputtem Inhalt. */
  const kaputt = [];
  const suchen = async (d) => { for (const e of await readdir(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) await suchen(p); else if (e.name.includes("t-klaer-kaputt")) kaputt.push(p);
  } };
  await suchen(wurzel);
  expect(kaputt.length).toBeGreaterThan(0);
  for (const p of kaputt) await writeFile(p, "{kaputt");

  /* Betreiber mit Faktor im eigenen Raum. */
  const schl = "pruef-ikr-betreiber";
  await K.kontoSchreiben(laden(), schl, { bestand: EIGEN, rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    name: "Betreiber", angelegt: "2026-01-01T00:00:00.000Z" });
  const id = BZ.betreiberZweifaktorId(schl);
  const ein = await ZF.zweifaktorBeginnen(laden(), id, { name: "Betreiber" });
  const geheim = ZF.base32Dekodieren(ein.geheimnis);
  await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
  codeB = () => { weiter(); return ZF.hotp(geheim, ZF.schrittZu(ms)); };
  tB = (await sitzungAnlegen({ bestand: EIGEN, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    einheit: null, konto: schl, zweifaktor: true }, 24 * 3600 * 1000)).token;
  tL = (await sitzungAnlegen({ bestand: SELBST, name: "R l1", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1",
    einheit: null, konto: Z.l1.schl, zweifaktor: true }, 24 * 3600 * 1000)).token;
});
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

const liste = () => anfrage("/api/identitaetsklaerungen", { methode: "GET", token: tB });
const klaeren = (rumpf) => anfrage("/api/identitaetsklaerung", { token: tB,
  rumpf: { raum: SELBST, mandantId: "m1", aktion: "bestaetigen", art: "ausweis-video", zweifaktor: codeB(), ...rumpf } });
const oeffnen = (rumpf) => anfrage("/api/identitaetsklaerung-oeffnen", { token: tB,
  rumpf: { raum: SELBST, mandantId: "m1", zweifaktor: codeB(), ...rumpf } });
const leitungSitzung = { bestand: SELBST, rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", konto: "x", name: "R l1" };

describe("1. Ende zu Ende: Betrieb im eigenen Raum", () => {
  it("Absage → Klärung durch den Betreiber → Freigabe", async () => {
    leitungSitzung.konto = Z.l1.schl;
    const vorher = await L.einladungAusstellen(laden(), { sitzung: leitungSitzung, bestand: await bestandVon(SELBST), personId: "p1",
      zweiteLeitung: { zugangscode: Z.l2.zugangscode, zweifaktor: Z.l2.code() }, jetzt: () => ms });
    expect(vorher.ok).toBe(false);
    expect(vorher.status).toBe(403);
    expect(vorher.zweiteLeitung).toBe("klaerung");

    const l = await liste();
    expect(l.status, l.roh).toBe(200);
    const b = l.betriebe.find((x) => x.raum === SELBST);
    expect(b).toMatchObject({ fremd: true, mandantId: "m1", betrieb: "Haus Selbst", offen: 2 });
    for (const p of ["l1", "l2"]) expect((await klaeren({ person: p })).status).toBe(200);

    const nachher = await L.einladungAusstellen(laden(), { sitzung: leitungSitzung, bestand: await bestandVon(SELBST), personId: "p1",
      zweiteLeitung: { zugangscode: Z.l2.zugangscode, zweifaktor: Z.l2.code() }, jetzt: () => ms });
    expect(nachher.ok, JSON.stringify(nachher)).toBe(true);
    expect(nachher.zweiteLeitung).toBe(true);
    /* Der Vermerk hängt am Raum des Betriebs, nicht am Raum des Betreibers. */
    expect((await IK.klaerungStand(laden(), { raum: SELBST, bestand: await bestandVon(SELBST),
      m: (await bestandVon(SELBST)).mandanten[0], person: "l1" })).stand).toBe("geklaert");
    expect((await liste()).betriebe.find((x) => x.raum === SELBST).offen).toBe(0);
  });

  it("Zurücknehmen im fremden Raum ebenso nur mit Raum aus der Liste und frischem Code", async () => {
    expect((await klaeren({ person: "l2", aktion: "zuruecknehmen", art: undefined })).status).toBe(200);
    expect((await liste()).betriebe.find((x) => x.raum === SELBST).offen).toBe(1);
    expect((await klaeren({ person: "l2" })).status).toBe(200);
  });
});

describe("2. Sicht aus fremden Räumen: datensparsam", () => {
  it("Liste ohne Personennamen (wie W72): nur Bezeichnung, Zahl offener Klärungen, Raum", async () => {
    const l = await liste();
    expect(l.roh).not.toContain("Rita");
    expect(l.betriebe.find((x) => x.raum === SELBST)).toEqual({ raum: SELBST, fremd: true, mandantId: "m1", betrieb: "Haus Selbst", offen: 0 });
    expect(l.betriebe[0]).toEqual({ mandantId: "m1", betrieb: "Betreiberhaus", offen: 2 });
  });

  it("Öffnen mit Code: nur Leitungsnamen und Stand; keine weiteren Personen, Nummern, Adressen, Zugänge, kein Betriebsname aus dem Bestand", async () => {
    expect([401, 403]).toContain((await oeffnen({ zweifaktor: "123456" })).status);
    expect((await oeffnen({ person: "l1" })).status).toBe(400);
    const o = await oeffnen({});
    expect(o.status, o.roh).toBe(200);
    const b = o.betrieb;
    expect(Object.keys(b).sort()).toEqual(["betrieb", "fremd", "leitungen", "mandantId", "offen", "raum", "verknuepfungen"]);
    expect(b.leitungen.map((x) => x.name).sort()).toEqual(["Rita Raum-l1", "Rita Raum-l2"]);
    for (const x of b.leitungen) for (const f of Object.keys(x)) expect(["person", "name", "stand", "art", "am", "grund", "gleicherName"]).toContain(f);
    for (const nie of ["Raum-p1", "Raum-x9", "NR-", "geheim.example", "0170", "Interner Betriebsname", Z.l1.schl, Z.l1.zugangscode, "RK0"])
      expect(o.roh).not.toContain(nie);
    /* Der eigene Raum wie bisher (alle Leitungen mit Zugang, Betriebsname). */
    const e = await oeffnen({ raum: undefined });
    expect(e.betrieb).toMatchObject({ mandantId: "m1", betrieb: "Betreiberhaus", offen: 2 });
    expect(e.betrieb.fremd).toBeUndefined();
  });

  it("Einzelbetrieb ohne Klärungsbedarf, Demo, gelöscht, nicht gelistet, ohne Kern: nicht in der Liste; doppelt gelistet: einmal", async () => {
    const l = await liste();
    const raeume = l.betriebe.map((x) => x.raum).filter(Boolean);
    expect(raeume).toEqual([SELBST]);
    expect(l.roh).not.toContain("Raum-s1");
    expect(l.roh).not.toContain("Raum-d1");
    expect(l.roh).not.toContain("Raum-w1");
    expect(l.roh).not.toContain("Raum-f1");
    /* Öffnen ebenso nur mit Raum aus der Liste, erneut geprüft; Einzelbetrieb ohne Klärungsbedarf wie unbekannt. */
    for (const [raum, m] of [["t-klaer-fremd", "m7"], ["demo-klaer", "m1"], ["t-klaer-weg", "m1"], ["t-klaer-ohne-kern", "m1"],
      ["t-klaer-einzel", "m1"]]) expect((await oeffnen({ raum, mandantId: m })).status, raum).toBe(404);
    expect((await oeffnen({ raum: 5 })).status).toBe(400);
    expect((await oeffnen({ mandantId: "m7" })).status).toBe(404);
    expect((await anfrage("/api/identitaetsklaerung-oeffnen", { token: tL, rumpf: { raum: SELBST, mandantId: "m1",
      zweifaktor: Z.l1.code() } })).status).toBe(403);
  });

  it("von ihm erledigte Klärung bleibt sichtbar (auch im Einzelbetrieb), damit er sie zurücknehmen kann", async () => {
    const bs = await bestandVon("t-klaer-einzel");
    expect((await IK.klaerungBestaetigen(laden(), { raum: "t-klaer-einzel", bestand: bs, m: bs.mandanten[0], person: "s1",
      art: "persoenlich-bekannt", von: "pruefung" })).ok).toBe(true);
    expect((await liste()).betriebe.find((x) => x.raum === "t-klaer-einzel")).toMatchObject({ betrieb: "Einzelhaus", offen: 0 });
    const b = (await oeffnen({ raum: "t-klaer-einzel" })).betrieb;
    expect(b.leitungen).toEqual([expect.objectContaining({ name: "Rita Raum-s1", stand: "geklaert" })]);
  });
});

describe("3. Mandantentrennung: Raum nur aus der Liste des Servers, erneut geprüft", () => {
  it("nicht gelistet, Demo, Löschung begonnen, ohne Kern: 404 und kein Vermerk; falsche Form 400", async () => {
    for (const raum of ["t-klaer-fremd", "demo-klaer", "t-klaer-weg", "t-klaer-ohne-kern"]) {
      const r = await klaeren({ raum, mandantId: raum === "t-klaer-fremd" ? "m7" : "m1", person: raum === "t-klaer-fremd" ? "f1"
        : raum === "demo-klaer" ? "d1" : "w1" });
      expect(r.status, `${raum}: ${r.roh}`).toBe(404);
    }
    for (const raum of [5, "", ["t-klaer-selbst"], "x".repeat(200)]) expect((await klaeren({ raum, person: "l1" })).status).toBe(400);
    const bf = await bestandVon("t-klaer-fremd");
    expect((await IK.klaerungStand(laden(), { raum: "t-klaer-fremd", bestand: bf, m: bf.mandanten[0], person: "f1" })).stand).toBe("offen");
    /* Die Prüfung liest die Liste bei jedem Schreibweg neu: ein entfernter Eintrag sperrt sofort. */
    expect((await KR.klaerraumPruefen(laden(), EIGEN, SELBST)).ok).toBe(true);
    expect((await KR.klaerraumPruefen(laden(), EIGEN, "t-klaer-fremd")).ok).toBe(false);
  });

  it("Betrieb oder Person eines anderen Raums: 404; Leitung des Betriebs selbst: 403", async () => {
    expect((await klaeren({ mandantId: "m7", person: "f1" })).status).toBe(404);
    expect((await klaeren({ raum: EIGEN, person: "l1" })).status).toBe(404);
    expect((await klaeren({ person: "p1" })).status).toBe(404);
    expect((await anfrage("/api/identitaetsklaerung", { token: tL, rumpf: { raum: SELBST, mandantId: "m1", person: "l1",
      aktion: "bestaetigen", art: "ausweis-video", zweifaktor: Z.l1.code() } })).status).toBe(403);
    expect((await anfrage("/api/identitaetsklaerungen", { methode: "GET", token: tL })).status).toBe(403);
  });

  it("Schranken bleiben: ohne frischen Code nichts; ohne Sitzung 401", async () => {
    expect([401, 403]).toContain((await klaeren({ person: "l1", zweifaktor: "123456" })).status);
    expect((await anfrage("/api/identitaetsklaerung", { rumpf: { raum: SELBST, mandantId: "m1", person: "l1" } })).status).toBe(401);
  });

  it("Trennung im fremden Raum nur zwischen Leitungen mit Zugang und nur mit Raum aus der Liste", async () => {
    const bs = await bestandVon(SELBST);
    bs.mandanten[0].personen = bs.mandanten[0].personen.map((p) => (["l2", "x9"].includes(p.id) ? { ...p, personalnummer: "NR-l1" } : p));
    await schreiben(SELBST, bs.mandanten);
    const trennen = (rumpf) => anfrage("/api/personentrennung", { token: tB, rumpf: { raum: SELBST, mandantId: "m1", aktion: "trennen",
      art: "ausweis-video", zweifaktor: codeB(), ...rumpf } });
    expect((await trennen({ a: "l1", b: "x9" })).status).toBe(404);
    expect((await trennen({ raum: "t-klaer-fremd", mandantId: "m7", a: "f1", b: "f2" })).status).toBe(404);
    const v = (await oeffnen({})).betrieb.verknuepfungen;
    expect(v.map((x) => [x.a, x.b].sort().join("-"))).toEqual(["l1-l2"]);
    expect(JSON.stringify(v)).not.toContain("Raum-x9");
    const ok = await trennen({ a: "l1", b: "l2" });
    expect(ok.status, ok.roh).toBe(200);
    expect(ok.betrieb.verknuepfungen[0].stand).toBe("getrennt");
  });
});

describe("4. Unlesbarer Raum, viele Räume", () => {
  it("ein unlesbarer Raum leert die Liste nicht und steht als nicht prüfbar", async () => {
    const l = await liste();
    expect(l.status).toBe(200);
    expect(l.betriebe.some((x) => x.raum === SELBST)).toBe(true);
    expect(l.betriebe[0].betrieb).toBe("Betreiberhaus");
    expect(l.nichtPruefbar).toEqual([expect.objectContaining({ raum: "t-klaer-kaputt", betrieb: "Kaputthaus" })]);
    expect((await klaeren({ raum: "t-klaer-kaputt", person: "k1" })).status).toBe(503);
    expect((await oeffnen({ raum: "t-klaer-kaputt" })).status).toBe(503);
  });

  it("viele Räume ohne Leitung: Liste bleibt vollständig, Aufwand begrenzt", async () => {
    const vorher = await laden().get("selbststarts", { type: "json" });
    const viele = Array.from({ length: 120 }, (_, i) => ({ raum: `t-klaer-leer-${i}`, name: `Leer ${i}` }));
    for (const [i, x] of viele.slice(0, 40).entries()) await schreiben(x.raum, [betrieb("m1", [person(`q${i}`, "mitarbeiter")])]);
    await laden().setJSON("selbststarts", [...viele, ...vorher]);
    const t0 = performance.now();
    const l = await liste();
    expect(l.status).toBe(200);
    expect(l.betriebe.some((x) => x.raum === SELBST)).toBe(true);
    expect(performance.now() - t0).toBeLessThan(15000);
    expect(KR.KLAERRAEUME_MAX).toBeLessThanOrEqual(500);
    await laden().setJSON("selbststarts", vorher);
  });
});
