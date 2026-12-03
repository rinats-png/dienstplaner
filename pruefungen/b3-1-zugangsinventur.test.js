// zeit-ok: Date.now() nur als Bezugspunkt für „gestern abgelaufen/angelegt“; die geprüfte Inventur bekommt die Uhr als Parameter (JETZT).
/* ==========================================================================
   B3-1 — Inventur der Zugänge ohne Person (P18-SCHNITT, B-3; KENNUNG-E-5)

   Lesend: Zahl der Zugangscodes ohne Person je Betrieb und Rolle, ohne Codes,
   ohne Prüfsummen, ohne Namen. Sie ändert nichts an einem Zugang — bestehende
   Codes bleiben gültig, bis Frist und Übergang (B3-4) gebaut sind.

   Erreichbar nur für den Betreiber, als Feld `zugangsinventur` der
   Betriebslage (`/lage`, kein neuer Weg). Geprüft gegen den echten Handler:
   Betreiber sieht die Zahlen; Leitung, Planung, Beschäftigte, Betriebsrat —
   auch die eines fremden Betriebs — bekommen 403 ohne Inhalt; ohne Sitzung 401.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const JETZT = Date.parse("2026-12-03T12:00:00.000Z");
let wurzel, laden, lage, sitzungAnlegen, kontoSchreiben, kontoLesen, ablageSchluessel, zugangsInventur;
const alt = {};
const tokens = {};
let nr = 0;

/* Synthetische Codes. Keiner davon darf in einer Antwort auftauchen. */
const CODES = {
  planerOhne: "PRUEF-PLAN-OHNE1",
  planerOhne2: "PRUEF-PLAN-OHNE2",
  maOhne: "PRUEF-MAOH-NE001",
  brOhne: "PRUEF-BROH-NE001",
  leitungOhne: "PRUEF-LEIT-OHNE1",
  planerMit: "PRUEF-PLAN-MIT01",
  maMit: "PRUEF-MAMI-T0001",
  fremdOhne: "PRUEF-FREM-DOHNE",
  erstanmeldung: "PRUEF-ERST-ANM01",
  demo: "PRUEF-DEMO-OHNE1",
  gesperrt: "PRUEF-GESP-ERRT1",
  abgelaufen: "PRUEF-ABGE-LAUF1",
  betreiber: "PRUEF-BETR-EIBER",
  sicherung: "PRUEF-SICH-ERUNG",
};

const konto = (code, felder) => kontoSchreiben(laden(), ablageSchluessel(code), {
  name: `Name ${code}`, bestand: "raum-a", rolle: "planer", person: null, betrieb: 0, mandantId: "m-a",
  demo: false, gruppe: null, hinweis: null, angelegt: "2026-11-01T00:00:00.000Z", ...felder });

const anfrage = async (pfad, token) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.61.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await lage(new Request(`http://${WIRT}${pfad}`, { headers: kopf }), {});
  const roh = await a.text();
  let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, roh, ...d };
};

beforeAll(async () => {
  for (const k of ["CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER"]) alt[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-b3-1-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  lage = (await import("../server/funktionen/lage.mjs")).default;
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  ({ kontoSchreiben, kontoLesen } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  ({ zugangsInventur } = await import("../server/lib/zugangsinventur.mjs"));

  /* Betrieb A in raum-a: drei Planungscodes (zwei ohne Person), Beschäftigte, Betriebsrat, eine Leitung ohne Person. */
  await konto(CODES.planerOhne, {});
  await konto(CODES.planerOhne2, {});
  await konto(CODES.maOhne, { rolle: "mitarbeiter" });
  await konto(CODES.brOhne, { rolle: "betriebsrat" });
  await konto(CODES.leitungOhne, { rolle: "leitung" });
  await konto(CODES.planerMit, { person: "p_pl1" });
  await konto(CODES.maMit, { rolle: "mitarbeiter", person: "p_ma1" });
  /* Betrieb B im selben Raum (zweiter Betrieb) und ein Code ohne Kennung im Raum C (Position). */
  await konto(CODES.fremdOhne, { bestand: "raum-c", mandantId: null, betrieb: 1 });
  /* Nicht mitgezählt als „ohne Person": offener Erstanmeldecode, Demo, gesperrt, abgelaufen, Betreiber, Sicherung. */
  await konto(CODES.erstanmeldung, { bestand: "raum-b", mandantId: "m-b", rolle: "leitung",
    erstleitung: { mandantId: "m-b", angelegt: new Date(Date.now() - 86400000).toISOString() } });
  await konto(CODES.demo, { demo: true });
  await konto(CODES.gesperrt, { gesperrt: true });
  await konto(CODES.abgelaufen, { laeuftAb: new Date(Date.now() - 86400000).toISOString() });
  await konto(CODES.betreiber, { rolle: "betreiber", mandantId: null });
  await konto(CODES.sicherung, { rolle: "leitung", nurSicherung: true });

  const sitz = (rolle, extra = {}) => sitzungAnlegen({ bestand: "raum-a", name: rolle, rolle, person: `p_${rolle}`,
    betrieb: 0, mandantId: "m-a", ...extra }, 600000).then((x) => x.token);
  tokens.leitung = await sitz("leitung");
  tokens.planer = await sitz("planer");
  tokens.mitarbeiter = await sitz("mitarbeiter");
  tokens.betriebsrat = await sitz("betriebsrat");
  tokens.fremdeLeitung = await sitz("leitung", { bestand: "raum-c", mandantId: null, betrieb: 1 });
  tokens.planerOhnePerson = await sitz("planer", { person: null });
  tokens.betreiber = await sitz("betreiber", { person: null, mandantId: null });
}, 120000);

afterAll(async () => {
  for (const [k, v] of Object.entries(alt)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  await rm(wurzel, { recursive: true, force: true });
});

describe("B3-1 zugangsInventur (rein)", () => {
  const ROH = {
    h1: { bestand: "r1", mandantId: "m1", rolle: "planer", person: null, name: "Planung" },
    h2: { bestand: "r1", mandantId: "m1", rolle: "planer", person: "" },
    h3: { bestand: "r1", mandantId: "m1", rolle: "mitarbeiter", person: "p1" },
    h4: { bestand: "r1", betrieb: 2, rolle: "subplaner" },
    h5: { bestand: "r2", mandantId: "m9", rolle: "betriebsrat", person: null, demo: true },
    h6: null,
    h7: { bestand: "r2", mandantId: "m9", rolle: "planer", person: null, gesperrt: true },
    h8: { bestand: "r2", mandantId: "m9", rolle: "planer", person: null, laeuftAb: "2026-12-01T00:00:00.000Z" },
    h9: { bestand: "r2", rolle: "betreiber", person: null },
    h10: { bestand: "r2", mandantId: "m9", rolle: "leitung", person: null, nurSicherung: true },
    h11: { rolle: "planer", person: null },
  };

  it("zählt je Betrieb und Rolle, trennt mit und ohne Person und zählt Ausgenommenes nur als Zahl", () => {
    const inv = zugangsInventur(ROH, { jetzt: JETZT });
    expect(inv.summe).toEqual({ ohnePerson: 3, mitPerson: 1, mitPlatzhalter: 0, erstanmeldung: 0 });
    expect(inv.ausgenommen).toEqual({ demo: 1, gesperrt: 1, abgelaufen: 1, betreiber: 1, sicherung: 1, unlesbar: 2 });
    expect(inv.betriebe).toEqual([
      { raum: "r1", betrieb: "m1", ohnePerson: 2, mitPerson: 1, mitPlatzhalter: 0, erstanmeldung: 0,
        rollen: { planer: { ohnePerson: 2, mitPerson: 0, mitPlatzhalter: 0 }, mitarbeiter: { ohnePerson: 0, mitPerson: 1, mitPlatzhalter: 0 } } },
      { raum: "r1", betrieb: "#2", ohnePerson: 1, mitPerson: 0, mitPlatzhalter: 0, erstanmeldung: 0,
        rollen: { subplaner: { ohnePerson: 1, mitPerson: 0, mitPlatzhalter: 0 } } },
    ]);
    expect(inv.stand).toBe(new Date(JETZT).toISOString());
  });

  it("trägt keine Namen, keine Prüfsummen und keine Personenkennungen", () => {
    const text = JSON.stringify(zugangsInventur(ROH, { jetzt: JETZT }));
    expect(text).not.toMatch(/Planung"/);
    expect(text).not.toMatch(/"h\d+"/);
    expect(text).not.toMatch(/p1/);
  });

  it("Platzhalter (W1-L1): Selbststart-Code einer Nicht-Leitungsrolle mit Person zählt unter mitPlatzhalter, nicht mitPerson", () => {
    /* Merkmal: am ZUGANG `selbstAngelegt === true` (nur POST /starten setzt es), Rolle nicht `leitung`, Person gesetzt.
       Die Person selbst trägt kein Merkmal; der Name („… (bitte umbenennen)“) zählt nicht. */
    const inv = zugangsInventur({
      a: { bestand: "r5", mandantId: "m5", rolle: "planer", person: "p_a", selbstAngelegt: true, name: "Planung (bitte umbenennen)" },
      b: { bestand: "r5", mandantId: "m5", rolle: "mitarbeiter", person: "p_b", selbstAngelegt: true },
      c: { bestand: "r5", mandantId: "m5", rolle: "leitung", person: "p_c", selbstAngelegt: true },
      d: { bestand: "r5", mandantId: "m5", rolle: "planer", person: null, selbstAngelegt: true },
      e: { bestand: "r5", mandantId: "m5", rolle: "planer", person: "p_e", name: "Planung (bitte umbenennen)" },
    }, { jetzt: JETZT });
    expect(inv.betriebe).toEqual([{ raum: "r5", betrieb: "m5", ohnePerson: 1, mitPerson: 2, mitPlatzhalter: 2, erstanmeldung: 0,
      rollen: { planer: { ohnePerson: 1, mitPerson: 1, mitPlatzhalter: 1 }, mitarbeiter: { ohnePerson: 0, mitPerson: 0, mitPlatzhalter: 1 },
        leitung: { ohnePerson: 0, mitPerson: 1, mitPlatzhalter: 0 } } }]);
    expect(inv.summe).toEqual({ ohnePerson: 1, mitPerson: 2, mitPlatzhalter: 2, erstanmeldung: 0 });
    expect(JSON.stringify(inv)).not.toMatch(/umbenennen|p_a|p_b/);
  });

  it("verändert die übergebenen Zugänge nicht", () => {
    const kopie = JSON.parse(JSON.stringify(ROH));
    zugangsInventur(ROH, { jetzt: JETZT });
    expect(ROH).toEqual(kopie);
  });

  it("leere oder fehlende Eingabe ergibt eine leere Inventur", () => {
    for (const e of [{}, null, undefined, []]) {
      const inv = zugangsInventur(e, { jetzt: JETZT });
      expect(inv.betriebe).toEqual([]);
      expect(inv.summe).toEqual({ ohnePerson: 0, mitPerson: 0, mitPlatzhalter: 0, erstanmeldung: 0 });
    }
  });
});

describe("B3-1 über den echten Handler /lage", () => {
  it("Betreiber: Inventur je Betrieb und Rolle, ohne Codes, Prüfsummen, Namen", async () => {
    const r = await anfrage("/lage?tage=1", tokens.betreiber);
    expect(r.status, r.roh).toBe(200);
    const inv = r.zugangsinventur;
    expect(inv).toBeTruthy();
    const a = inv.betriebe.find((b) => b.raum === "raum-a" && b.betrieb === "m-a");
    expect(a.rollen).toEqual({
      planer: { ohnePerson: 2, mitPerson: 1, mitPlatzhalter: 0 },
      mitarbeiter: { ohnePerson: 1, mitPerson: 1, mitPlatzhalter: 0 },
      betriebsrat: { ohnePerson: 1, mitPerson: 0, mitPlatzhalter: 0 },
      leitung: { ohnePerson: 1, mitPerson: 0, mitPlatzhalter: 0 },
    });
    expect(a.ohnePerson).toBe(5);
    const c = inv.betriebe.find((b) => b.raum === "raum-c");
    expect(c).toMatchObject({ betrieb: "#1", ohnePerson: 1 });
    const b = inv.betriebe.find((x) => x.raum === "raum-b");
    expect(b).toMatchObject({ betrieb: "m-b", ohnePerson: 0, erstanmeldung: 1 });
    expect(inv.summe).toEqual({ ohnePerson: 6, mitPerson: 2, mitPlatzhalter: 0, erstanmeldung: 1 });
    expect(inv.ausgenommen).toMatchObject({ demo: 1, gesperrt: 1, abgelaufen: 1, betreiber: 1, sicherung: 1 });
    for (const code of Object.values(CODES)) {
      expect(r.roh).not.toContain(code);
      expect(r.roh).not.toContain(ablageSchluessel(code));
      expect(r.roh).not.toContain(ablageSchluessel(code).slice(-8));
      expect(r.roh).not.toContain(`Name ${code}`);
    }
    expect(r.roh).not.toContain("p_pl1");
  });

  it("Leitung, Planung, Beschäftigte, Betriebsrat, fremde Leitung, Code ohne Person: 403 ohne Inventur; ohne Sitzung 401", async () => {
    for (const rolle of ["leitung", "planer", "mitarbeiter", "betriebsrat", "fremdeLeitung", "planerOhnePerson"]) {
      const r = await anfrage("/lage?tage=1", tokens[rolle]);
      expect(r.status, rolle).toBe(403);
      expect(r.fehler, rolle).toBe("Nur für den Betreiber.");
      expect(r.zugangsinventur, rolle).toBeUndefined();
      expect(r.roh, rolle).not.toMatch(/ohnePerson/);
    }
    const o = await anfrage("/lage?tage=1");
    expect(o.status).toBe(401);
    expect(o.zugangsinventur).toBeUndefined();
  });

  it("lesend: kein Zugang ändert sich, jeder Code bleibt, wie er war", async () => {
    const vorher = {};
    for (const code of Object.values(CODES)) vorher[code] = await kontoLesen(laden(), ablageSchluessel(code));
    await anfrage("/lage?tage=1", tokens.betreiber);
    for (const code of Object.values(CODES)) expect(await kontoLesen(laden(), ablageSchluessel(code)), code).toEqual(vorher[code]);
  });
});
