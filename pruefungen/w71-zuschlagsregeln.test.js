/* W71 S6 [S] (Betreiberentscheidung 03.12. A-5 „Quellen, Gültigkeit, Änderungen nachvollziehbar“; Abgleich: „Änderungsverlauf
   von setzeZuschlag/loescheZuschlag“): Zuschlagsregeln mit Quelle und gültig-ab, Verlauf nur vom Server (wer, wann, alt → neu).
   Dunkel hinter dem vorhandenen Schalter CENTRIC_LOHNARTEN_EDITOR (nur genau "true"):
   - aus: POST /api/zuschlagsregeln 404; der allgemeine Schreibweg wie bisher (org.edit), den Verlauf schreibt er nie;
   - an: Regeln nur über POST /api/zuschlagsregeln (org.edit: Leitung, Kundenrolle), Planung und Beschäftigte 403;
     der allgemeine Schreibweg ändert weder Regeln noch Verlauf (kein Umweg).
   Wegwerfablage im Temp-Verzeichnis, alle Daten erfunden. */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { VERSION } from "../src/migration.js";
import * as ZR from "../server/lib/zuschlagsregeln.mjs";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-12-04T09:00:00Z";
const WER = { personId: "l1", name: "Lea Leitung (erfunden)", rolle: "leitung" };
const Q = "Haustarifvertrag Musterhaus § 7 (erfunden)";
const SA = { id: "z-sa", art: "samstag", name: "Samstag", prozent: 10, aktiv: true };
const SO = { id: "z-so", art: "sonntag", name: "Sonntag", prozent: 50, aktiv: true };
let wurzel, laden, daten, B, sitzungAnlegen, A, L;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w71-zr-"));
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
  L = await import("../src/lib/lohn-schalter.js");
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});
afterEach(() => { delete process.env.CENTRIC_LOHNARTEN_EDITOR; if (L) L.lohnSchalterSetzen({}); });

describe("Prüfung und Setzen (rein)", () => {
  it("Regeln: Kennung, Name, Anlass, Prozent, aktiv; Quelle und gültig ab als Angabe", () => {
    expect(ZR.zuschlagsregelnFehler([SA, { ...SO, quelle: Q, gueltigAb: "2027-01-01" }])).toBeNull();
    expect(ZR.zuschlagsregelnFehler({})).toMatch(/Liste/);
    expect(ZR.zuschlagsregelnFehler([{ ...SA, art: "brutto" }])).toMatch(/Anlass/);
    expect(ZR.zuschlagsregelnFehler([{ ...SA, prozent: -1 }])).toMatch(/Prozent/);
    expect(ZR.zuschlagsregelnFehler([{ ...SA, prozent: "10" }])).toMatch(/Prozent/);
    expect(ZR.zuschlagsregelnFehler([{ ...SA, name: " " }])).toMatch(/Bezeichnung/);
    expect(ZR.zuschlagsregelnFehler([{ ...SA, aktiv: "ja" }])).toMatch(/aktiv/);
    expect(ZR.zuschlagsregelnFehler([SA, { ...SO, id: SA.id }])).toMatch(/doppelt/);
    expect(ZR.zuschlagsregelnFehler([{ ...SA, id: "a b" }])).toMatch(/Kennung/);
    expect(ZR.zuschlagsregelnFehler([{ ...SA, gueltigAb: "2027-02-30" }])).toMatch(/gültig ab/);
    expect(ZR.zuschlagsregelnFehler([{ ...SA, quelle: "x".repeat(201) }])).toMatch(/Quelle/);
  });

  it("Verlauf vom Server: wer, wann, alt → neu; neue und geänderte Regeln nur mit Quelle; Löschen ohne", () => {
    const m0 = { id: "m1", zuschlaege: [SA, SO] };
    expect(ZR.zuschlagsregelnSetzen(m0, { zuschlaege: [{ ...SA, prozent: 15 }, SO] }, WER, new Date(JETZT)))
      .toMatchObject({ status: 422, grund: expect.stringMatching(/Quelle/) });
    const a = ZR.zuschlagsregelnSetzen(m0, { zuschlaege: [{ ...SA, prozent: 15, quelle: Q }, SO] }, WER, new Date(JETZT));
    expect(a.geaendert).toEqual(["z-sa"]);
    expect(a.mandant.zuschlaege).toEqual([{ ...SA, prozent: 15, quelle: Q }, SO]);
    expect(a.mandant.zuschlaegeVerlauf).toEqual([{ am: new Date(JETZT).toISOString(), von: WER, id: "z-sa", alt: SA,
      neu: { ...SA, prozent: 15, quelle: Q } }]);
    const b = ZR.zuschlagsregelnSetzen(a.mandant, { zuschlaege: [a.mandant.zuschlaege[0],
      { id: "z-fe", art: "feiertag", name: "Feiertag", prozent: 125, aktiv: true, quelle: Q, gueltigAb: "2027-01-01" }] }, WER, new Date(JETZT));
    expect(b.geaendert).toEqual(["z-fe", "z-so"]); // erst neue und geänderte, dann gelöschte
    expect(b.mandant.zuschlaegeVerlauf.slice(1).map((v) => [v.id, v.alt && v.alt.prozent, v.neu && v.neu.prozent])).toEqual([
      ["z-fe", null, 125], ["z-so", 50, null]]);
    expect(b.mandant.zuschlaegeVerlauf[1].neu.gueltigAb).toBe("2027-01-01");
  });

  it("mitgeschickter Verlauf und fremde Felder wirken nicht; unverändert 409; voller Verlauf 409", () => {
    const m0 = { id: "m1", zuschlaege: [SA] };
    const r = ZR.zuschlagsregelnSetzen(m0, { zuschlaege: [{ ...SA, quelle: Q, extra: "x" }], zuschlaegeVerlauf: [{ am: "2000-01-01" }] }, WER, new Date(JETZT));
    expect(r.mandant.zuschlaege).toEqual([{ ...SA, quelle: Q }]);
    expect(r.mandant.zuschlaegeVerlauf).toHaveLength(1);
    expect(ZR.zuschlagsregelnSetzen(r.mandant, { zuschlaege: [{ ...SA, quelle: Q }] }, WER, new Date(JETZT)).status).toBe(409);
    const voll = { id: "m1", zuschlaege: [SA], zuschlaegeVerlauf: Array.from({ length: ZR.ZR_VERLAUF_MAX }, () => ({ am: JETZT })) };
    expect(ZR.zuschlagsregelnSetzen(voll, { zuschlaege: [] }, WER, new Date(JETZT))).toMatchObject({ status: 409, grund: expect.stringMatching(/voll/) });
  });

  it("allgemeiner Schreibweg: Verlauf immer gespeichert; Regeln nur mit Serverweg aus dem gespeicherten Stand", () => {
    const alt = { id: "m1", zuschlaege: [SA], zuschlaegeVerlauf: [{ am: JETZT, id: "z-sa" }] };
    const neu = { id: "m1", zuschlaege: [{ ...SA, prozent: 99 }], zuschlaegeVerlauf: [] };
    expect(ZR.zuschlagsregelnAusGespeichert(alt, neu, { serverweg: false })).toEqual({ id: "m1", zuschlaege: [{ ...SA, prozent: 99 }], zuschlaegeVerlauf: alt.zuschlaegeVerlauf });
    expect(ZR.zuschlagsregelnAusGespeichert(alt, neu, { serverweg: true })).toEqual(alt);
    expect(ZR.zuschlagsregelnAusGespeichert({ id: "m1" }, neu, { serverweg: true })).toEqual({ id: "m1" });
  });
});

/* ---------------------------------- echter Serverweg ---------------------------------- */
const ROLLEN = { l1: "leitung", p1: "planer", a1: "mitarbeiter" };
function betrieb() {
  const m = A.leererMandant("Zuschläge W71 (erfunden)", "pflege");
  const e1 = m.einheiten[0].id;
  m.id = "m1";
  m.zuschlaege = [SA, SO];
  m.personen = Object.keys(ROLLEN).map((id, i) => ({ ...A.zugangsPerson(ROLLEN[id], e1, i + 1), id, vorname: "V", nachname: id.toUpperCase(),
    personalnummer: `P${i + 1}`, rolle: ROLLEN[id], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e1 }],
    imSchichtdienst: false, wochenstunden: 39, geburtstag: "1985-01-01" }));
  return m;
}
let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.71.${Math.floor(nr / 250) % 250}.${nr % 250}` };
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
const putMit = async (raum, tok, aendern) => {
  const g = await anfrage("bestand", { methode: "GET", token: tok });
  const b = JSON.parse(JSON.stringify(g.bestand));
  aendern(b.mandanten[0]);
  return anfrage("bestand", { methode: "PUT", token: tok, rumpf: { bestand: b, etag: g.etag } });
};

describe("POST /api/zuschlagsregeln", { timeout: 120000 }, () => {
  it("Schalter aus: 404, nichts geschrieben", async () => {
    const raum = "w71-zr-aus";
    await raumMit(raum);
    const r = await anfrage("zuschlagsregeln", { token: await token("l1", raum), rumpf: { zuschlaege: [{ ...SA, prozent: 20, quelle: Q }] } });
    expect(r.status).toBe(404);
    expect((await mandant(raum)).zuschlaege).toEqual([SA, SO]);
  });

  it("Schalter an: Planung und Beschäftigte 403; Leitung 200 mit Verlauf vom Server; ohne Quelle 422", async () => {
    process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
    const raum = "w71-zr-an";
    await raumMit(raum);
    const [tL, tP, tA] = [await token("l1", raum), await token("p1", raum), await token("a1", raum)];
    const rumpf = { zuschlaege: [{ ...SA, prozent: 20, quelle: Q, gueltigAb: "2027-01-01" }, SO] };
    for (const t of [tP, tA]) expect((await anfrage("zuschlagsregeln", { token: t, rumpf })).status).toBe(403);
    expect((await mandant(raum)).zuschlaege).toEqual([SA, SO]);
    expect((await anfrage("zuschlagsregeln", { token: tL, rumpf: { zuschlaege: [{ ...SA, prozent: 20 }, SO] } })).status).toBe(422);
    const r = await anfrage("zuschlagsregeln", { token: tL, rumpf: { ...rumpf, zuschlaegeVerlauf: [{ am: "2000-01-01T00:00:00.000Z" }] } });
    expect(r.status, r.roh).toBe(200);
    const m = await mandant(raum);
    expect(m.zuschlaege[0]).toEqual({ ...SA, prozent: 20, quelle: Q, gueltigAb: "2027-01-01" });
    expect(m.zuschlaegeVerlauf).toEqual([{ am: new Date(JETZT).toISOString(), von: { personId: "l1", name: "V L1", rolle: "leitung" },
      id: "z-sa", alt: SA, neu: m.zuschlaege[0] }]);
    expect(r.zuschlaege).toEqual(m.zuschlaege);
    expect(r.zuschlaegeVerlauf).toEqual(m.zuschlaegeVerlauf);
    expect((await anfrage("zuschlagsregeln", { token: tL, rumpf })).status).toBe(409);
  });

  it("Schalter an: kein Umweg über den allgemeinen Schreibweg — Regeln und Verlauf bleiben, übriges wird gespeichert", async () => {
    process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
    const raum = "w71-zr-put-an";
    await raumMit(raum);
    const tL = await token("l1", raum);
    expect((await anfrage("zuschlagsregeln", { token: tL, rumpf: { zuschlaege: [{ ...SA, prozent: 20, quelle: Q }, SO] } })).status).toBe(200);
    const vorher = await mandant(raum);
    const put = await putMit(raum, tL, (b) => {
      b.zuschlaege = [{ ...SA, prozent: 99 }, { id: "z-neu", art: "nacht", name: "Nacht", prozent: 40, aktiv: true }];
      b.zuschlaegeVerlauf = [];
      b.einstellungen = { ...b.einstellungen, ruhezeit: 12 };
    });
    expect(put.status, put.roh).toBe(200);
    const nach = await mandant(raum);
    expect(nach.zuschlaege).toEqual(vorher.zuschlaege);
    expect(nach.zuschlaegeVerlauf).toEqual(vorher.zuschlaegeVerlauf);
    expect(nach.einstellungen.ruhezeit).toBe(12);
  });

  it("Schalter aus: allgemeiner Schreibweg wie bisher (Leitung ändert Regeln), einen Verlauf fälscht er nicht", async () => {
    const raum = "w71-zr-put-aus";
    await raumMit(raum, { ...betrieb(), zuschlaegeVerlauf: [{ am: "2026-12-01T08:00:00.000Z", id: "z-sa" }] });
    const tL = await token("l1", raum);
    const put = await putMit(raum, tL, (b) => {
      b.zuschlaege = [{ ...SA, prozent: 30 }, SO];
      b.zuschlaegeVerlauf = [{ am: "2000-01-01T00:00:00.000Z", id: "erfunden" }];
    });
    expect(put.status, put.roh).toBe(200);
    const nach = await mandant(raum);
    expect(nach.zuschlaege[0].prozent).toBe(30);
    expect(nach.zuschlaegeVerlauf).toEqual([{ am: "2026-12-01T08:00:00.000Z", id: "z-sa" }]);
  });

  /* Opus-Review W71 (NIEDRIG): mit Schalter lief die Rückstellung der Regeln vor orgFelderGeaendert — eine Planung, die Regeln
     mitschickte, bekam 200 ohne Wirkung. Wie W14 L-3 („still zurückstellen hieße gespeichert ohne Wirkung“): 403. */
  it("Schalter an: Planung schickt geänderte Regeln im allgemeinen Schreibweg ⇒ 403; unveränderte Kopie ⇒ 200", async () => {
    process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
    const raum = "w71-zr-put-planung";
    await raumMit(raum);
    const tP = await token("p1", raum);
    const r = await putMit(raum, tP, (b) => { b.zuschlaege = [{ ...SA, prozent: 77 }, SO]; });
    expect(r.status, r.roh).toBe(403);
    expect((await mandant(raum)).zuschlaege).toEqual([SA, SO]);
    const ok = await putMit(raum, tP, (b) => { b.einstellungen = { ...b.einstellungen, ruhezeit: 12 }; });
    expect(ok.status, ok.roh).toBe(200);
  });

  it("Teilweg: zuschlaegeVerlauf gehört dem Server (NUR_SERVER)", async () => {
    const T = await import("../server/lib/teilweg.mjs");
    expect(T.NUR_SERVER).toContain("zuschlaegeVerlauf");
  });
});

/* Opus-Review W71 (MITTEL, P6 (3)): „durch“ im Nachweis des Wirkungsbeginns kam aus dem Rumpf des PUT (durch || s.name) — wer
   nach dem Einschalten zuerst schrieb, auch eine Beschäftigte, legte beliebigen Text fest. Der Nachweis nennt nur die Sitzung. */
describe("P6 (3) Nachweis: wer kommt aus der Sitzung, nie aus dem Rumpf", { timeout: 120000 }, () => {
  afterEach(() => { delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG; delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB;
    delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE; });
  it("PUT mit gefälschtem durch: der Nachweis nennt Name und Rolle der Sitzung", async () => {
    const raum = "w71-nachweis-put";
    await raumMit(raum);
    const tL = await token("l1", raum);
    const g = await anfrage("bestand", { methode: "GET", token: tL });   // Wirkung aus: keine Beobachtung beim Lesen
    const b = JSON.parse(JSON.stringify(g.bestand));
    b.mandanten[0].einstellungen = { ...b.mandanten[0].einstellungen, ruhezeit: 12 };
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "true";
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = "2027-01-01";
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = `${raum}/m1=2027-01-01`;   // P6 (1): nur ein freigegebener Betrieb
    const r = await anfrage("bestand", { methode: "PUT", token: tL, rumpf: { bestand: b, etag: g.etag, durch: "Gefälscht vom Client" } });
    expect(r.status, r.roh).toBe(200);
    const m = await mandant(raum);
    expect(m.schichtmodellWirkungAb).toBe("2027-01-01");
    expect(m.schichtmodellWirkungNachweis.durch).toBe("V L1 (leitung)");
    expect(JSON.stringify(m.schichtmodellWirkungNachweis)).not.toContain("Gefälscht");
  });

  /* Opus-Nacharbeit W71 (3, aus W73): POST /api/zuschlagsregeln schrieb `durch` nur als Name. War das der erste Schreibvorgang
     unter Wirkung, fehlte im Nachweis „(Rolle)“. Jetzt wie beim PUT über nachweisDurch: Name (Rolle) aus der Sitzung. */
  it("POST /api/zuschlagsregeln als erster Schreibvorgang unter Wirkung: der Nachweis nennt Name und Rolle", async () => {
    const raum = "w71-nachweis-zuschlag";
    await raumMit(raum);
    const tL = await token("l1", raum);
    process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
    try {
      process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "true";
      process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = "2027-01-01";
      process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = `${raum}/m1=2027-01-01`;
      const r = await anfrage("zuschlagsregeln", { methode: "POST", token: tL,
        rumpf: { zuschlaege: [{ ...SA, prozent: 30, quelle: "TV synthetisch § 1" }, SO] } });
      expect(r.status, r.roh).toBe(200);
      const m = await mandant(raum);
      expect(m.schichtmodellWirkungAb).toBe("2027-01-01");
      expect(m.schichtmodellWirkungNachweis.durch).toBe("V L1 (leitung)");
    } finally { delete process.env.CENTRIC_LOHNARTEN_EDITOR; }
  });
});

describe("Sicht und Wiederherstellung", () => {
  const ZV = [{ am: "2026-12-01T08:00:00.000Z", von: WER, id: "z-sa", alt: null, neu: SA }];
  const m = () => ({ id: "m1", name: "Haus (erfunden)", einheiten: [{ id: "e1" }], status: "aktiv", zuschlaege: [SA], zuschlaegeVerlauf: ZV,
    personen: [{ id: "l1", vorname: "L", nachname: "Eins", rolle: "leitung", bereich: "e1", status: "aktiv",
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }] });
  it("Leitung und Planung sehen den Verlauf; Beschäftigte, Betriebsrat und Schichtverantwortung nicht", async () => {
    const S = await import("../server/lib/sicht.mjs");
    for (const rolle of ["leitung", "planer"]) expect(S.betriebSichtVoll(m(), { rolle, person: "l1", betrieb: 0 }).zuschlaegeVerlauf).toEqual(ZV);
    for (const rolle of ["mitarbeiter", "betriebsrat"]) {
      const v = S.betriebSicht(m(), { rolle, person: "l1", betrieb: 0 });
      /* WEG: eine Liste geht leer hinaus (leerFuer), wie Dienstbuch und Übergaben — kein Eintrag. */
      expect((v && v.zuschlaegeVerlauf) || [], rolle).toEqual([]);
    }
    expect(S.SCHICHT.zuschlaegeVerlauf).toBe("weg");
    expect(S.BETRIEB.zuschlaegeVerlauf).toEqual(["weg", "weg"]);
  });
  it("Wiederherstellung: der Verlauf bleibt der heutige; mit Schalter auch die Regeln", async () => {
    const { betriebWiederherstellen } = await import("../server/lib/sicherungen.mjs");
    const LT = { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" };
    const raum = (x) => ({ version: 9, stand: 1, session: null, mandanten: [x] });
    const sich = (x) => ({ centric: "sicherung", fassung: 2, umfang: "betrieb", mandantId: "m1", mandant: x });
    const alt = { ...m(), zuschlaege: [{ ...SA, prozent: 1 }], zuschlaegeVerlauf: [] };
    const w = betriebWiederherstellen(raum(m()), sich(alt), LT, { marke: "2026-12-01-08-00-00" });
    expect(w.verweigert, w.verweigert).toBeFalsy();
    expect(w.bestand.mandanten[0].zuschlaegeVerlauf).toEqual(ZV);
    expect(w.bestand.mandanten[0].zuschlaege).toEqual([{ ...SA, prozent: 1 }]);
    process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
    const w2 = betriebWiederherstellen(raum(m()), sich(alt), LT, { marke: "2026-12-01-08-00-00" });
    expect(w2.bestand.mandanten[0].zuschlaege).toEqual([SA]);
  });
});

describe("Oberfläche", () => {
  it("Editor nur mit Lohnschalter und org.edit; zeigt Quelle, gültig ab und Verlauf", async () => {
    const { ZuschlagsregelnEditor } = await import("../src/komponenten/lohnvorbereitung.jsx");
    const m = { id: "m1", zuschlaege: [{ ...SA, quelle: Q, gueltigAb: "2027-01-01" }],
      zuschlaegeVerlauf: [{ am: "2026-12-01T08:00:00.000Z", von: WER, id: "z-sa", alt: null, neu: SA }] };
    const text = (darf) => renderToStaticMarkup(h(ZuschlagsregelnEditor, { m, akt: {}, darf })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(text(true)).toBe("");
    L.lohnSchalterSetzen({ lohnartenEditor: true });
    expect(text(false)).toBe("");
    const t = text(true);
    expect(t).toContain("Zuschlagsregeln speichern");
    expect(t).toContain("1 Änderung");
    const roh = renderToStaticMarkup(h(ZuschlagsregelnEditor, { m, akt: {}, darf: true }));
    expect(roh).toContain(`value="${Q}"`);
    expect(roh).toContain('value="2027-01-01"');
  });
});
