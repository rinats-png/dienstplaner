/* ==========================================================================
   W201 — A-3 P2-29 Variante B: keine Offenlegung fremder Modellzuordnungen an Teilrollen

   Quelle: docs/acc45/ABSCHLUSS-ABGLEICH.md A-3 („Keine Offenlegung fremder Modellzuordnungen“), Betreiberentscheidung
   03.12. (ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md Nr. 3), ENTSCHEIDUNGSLISTE P2-29 (Empfehlung B, Nachtrag Ruhezeit-Nebenkanal).
   Nur bei Planwirkung (CENTRIC_SCHICHTMODELL_WIRKUNG, live aus); AUS: unverändert, keine Angabe.

   Vorher (Variante A): `schichtfolgeServer` nannte nur Personen MIT eigener Zuordnung und setzte an Tagen mit
   Betriebsmodell `null`. Teilrollen erfuhren so, DASS eine Person eine eigene Zuordnung hat und an welchen Tagen sie nicht
   dem Betriebsmodell folgt — auch dort, wo der Dienst gleich ist. Und die Schichtverantwortung erfuhr außerhalb des
   Sichtfensters über die Schutzprüfung (403 Ruhezeit statt 200) den Modelldienst am Nachbartag.

   Jetzt (B):
   U. Ununterscheidbarkeit: dieselben Personen (alle der Sicht mit Schichtfolge), derselbe Wert je Tag, wo der Dienst
      gleich ist; kein `null` als Zuordnungsmarke. Unterschiede nur dort, wo sich der Dienst selbst unterscheidet (den
      zeigt der Plan ohnehin).
   N. Ruhezeit-Nebenkanal: Bei AN weist der Server Änderungen der Schichtverantwortung an Abweichungen außerhalb des
      Sichtfensters einheitlich ab (403 AUSSERHALB_SICHTFENSTER, vor jeder Schutzrechnung, unabhängig von Person und
      Zuordnung). AUS: wie bisher.
   K. Client: der Hinweis „folgen nicht dem Betriebsmodell“ zählt nach dem Dienst, nicht nach der Schlüsselmenge.

   Aufruf: npx vitest run pruefungen/w201-p2-29-teilrollen.test.js --maxWorkers=1 --testTimeout=60000
   ========================================================================== */
// zeit-ok: Das Sichtfenster des Servers hängt am heutigen Tag (heuteBerlin); alle Tage werden relativ dazu gerechnet.
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";
import { between } from "../server/lib/regelwerk.mjs";

const WIRT = "127.0.0.1:3000";
const kopie = (x) => JSON.parse(JSON.stringify(x));
const plus = (s, n) => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const HEUTE = heuteBerlin();
const VON = plus(HEUTE, -60), BIS = plus(HEUTE, 90);
const FENSTER = between(VON, BIS) + 1;

let wurzel, laden, daten, B, G, sitzungAnlegen, FP, W;

const ZYKLUS = ["F", "F", "-", "F", "F", "-", "-"];
const MODELL_TAGE = ["F", "F", "-"];
const betriebsfolge = (d) => ZYKLUS[((between("2026-01-05", d) % 7) + 7) % 7];
const modellFolge = (d) => MODELL_TAGE[((between("2026-07-01", d) % 3) + 3) % 3];
const STEMPEL = { geaendertAm: "2026-06-01T10:00:00.000Z", geaendertVon: "l1", version: 1 };
const MODELL = (id, ab = "2026-07-01") => ({ id, modellId: "tag", gueltigAb: ab, gueltigBis: null, versatz: 0, ...STEMPEL });
const person = (id, rolle, einheit, extra = {}) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit,
  status: "aktiv", geburtstag: "1980-01-01", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }],
  telefon: "0", email: `${id}@example.org`, personalnummer: `PN-${id}`, eintritt: "2020-01-01", wochenstunden: 40, ...extra });

/** Ein Tag nach heute (außerhalb des Fensters), an dem das Modell Früh und die Betriebsfolge frei hat. */
const TAG_SPAET = (() => { for (let i = 100; i < 200; i++) { const d = plus(HEUTE, i); if (modellFolge(d) === "F" && betriebsfolge(d) === "-") return d; } return null; })();
/** Ein Tag nach heute im Fenster, an dem das Modell Früh und die Betriebsfolge frei hat. */
const TAG_F_FREI = (() => { for (let i = 3; i < 60; i++) { const d = plus(HEUTE, i); if (modellFolge(d) === "F" && betriebsfolge(d) === "-") return d; } return null; })();

/** mitModellen: a1 (e1) und b2 (e2) mit eigenem Modell „tag“, c1 ausdrücklich Betriebsmodell; sonst niemand mit Zuordnung. */
function bestand({ mitModellen = true, abweichungen = {} } = {}) {
  const zu = (x) => (mitModellen ? { schichtmodellZuordnungen: x } : {});
  const m = {
    id: "m1", name: "Haus", branche: "pflege", bundesland: "BE", einheitLabel: "Wohnbereich", status: "aktiv", stichtag: null, laeuftAb: null, pakete: [], matrix: null,
    einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }, { id: "e2", name: "WB 2", versatzTage: 0 }],
    dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }, { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 }],
    zyklus: { wochen: 1, tage: [...ZYKLUS], vorlage: null }, anker: "2026-01-05",
    zuschlaege: [], einstellungen: { ruhezeit: 11, maxFolge: 6 }, rollennamen: {}, briefing: [], aufgaben: [], qualifikationen: [],
    genehmigungsstufen: [], tarifwerk: null, version: 9, stand: 1,
    personen: [person("m0", "mitarbeiter", "e1"), person("a1", "mitarbeiter", "e1", zu([MODELL("a1-tag")])),
      person("c1", "mitarbeiter", "e1", zu([{ id: "c1-b", modellId: "betrieb", gueltigAb: null, gueltigBis: null, ...STEMPEL }])),
      person("b2", "mitarbeiter", "e2", zu([MODELL("b2-tag")])),
      person("r1", "betriebsrat", "ALLE"), person("s1", "subplaner", "e1"), person("l1", "leitung", "ALLE")],
    abweichungen: kopie(abweichungen), planstaende: {}, freigaben: {},
    unterschreitungen: [], belegung: {}, therapie: {}, aushang: [], monatsabschluss: {},
    istEingefroren: {}, standorte: [], abwesenheiten: [], krankmeldungen: [], anfragen: [], wuensche: [], einspruenge: [], ausschreibungen: [],
    selbstplanung: [], nachrichten: [], notrufe: [], erfassung: {}, einstempeln: {}, fahrzeiten: {}, checks: {}, ansichten: {},
    kompetenzen: [], einarbeitung: [], aenderungen: [], bestaetigungen: [], dienstbuch: [], uebergaben: [], protokoll: [],
    notizen: {}, tagesnotizen: {}, tarif: "pro", seit: "2026-01-01", preisgestaltung: {}, kontakt: "k@example.org",
    schichtmodelle: [{ id: "tag", name: "Modell Tag", tage: [...MODELL_TAGE], ...STEMPEL }],
  };
  return { version: 9, stand: 1, mandanten: [m] };
}

const ROLLEN = {
  LT: { rolle: "leitung", person: "l1" }, SV: { rolle: "subplaner", person: "s1", einheit: "e1" },
  MA: { rolle: "mitarbeiter", person: "m0" }, MA_EIGEN: { rolle: "mitarbeiter", person: "a1" }, BR: { rolle: "betriebsrat", person: "r1" },
};
const TEIL = ["SV", "MA", "MA_EIGEN", "BR"];
const MIT_MODELL = new Set(["a1", "b2"]);

let nr = 0;
async function anfrage(pfad, { methode = "GET", rumpf, token, kopf: extra = {} } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.81.${Math.floor(nr / 250) % 250}.${nr % 250}`, ...extra };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
let raumNr = 0;
async function neuerRaum(rollen, opt) {
  const raum = `w201-tr-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(bestand(opt))), { durch: "Pruefung" });
  const token = {};
  for (const k of rollen) {
    const r = ROLLEN[k];
    token[k] = (await sitzungAnlegen({ bestand: raum, name: `V N${r.person}`, rolle: r.rolle, person: r.person, betrieb: 0,
      mandantId: "m1", einheit: r.einheit || null }, 2 * 3600 * 1000)).token;
  }
  return { raum, token };
}
const gespeichertAb = async (raum) => (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0].abweichungen;
/* Wie imp6-teilrollen: Stichtag der Bibliothek weit zurück (Wirkung an allen Prüftagen); afterEach verbindet wieder (AUS). */
const umgebung = (w) => {
  if (w === undefined) { delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG; delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB; }
  else {
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = w; process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = "2027-01-01";
    if (FP) FP.schichtmodellStichtagSetzen("2000-01-01");
  }
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w201-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG;
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  FP = await import("../server/lib/fachpruefung.mjs");
  W = await import("../server/lib/schichtmodell-wirkung.mjs");
}, 240000);
afterEach(() => {
  umgebung(undefined);
  if (W) W.schichtmodellWirkungVerbinden();
  if (FP && FP.schichtfolgeServerSetzen) FP.schichtfolgeServerSetzen(null);
});
afterAll(async () => {
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

it("Voraussetzung: ein Tag mit Modell ≠ Betriebsfolge liegt im und einer außerhalb des Fensters", () => {
  expect(TAG_F_FREI).toBeTruthy();
  expect(TAG_SPAET).toBeTruthy();
  expect(TAG_SPAET > BIS).toBe(true);
});

/* ======================================================================== */
describe("U. Ununterscheidbarkeit: die Angabe verrät nicht, wer eine eigene Zuordnung hat", () => {
  async function angaben() {
    const mit = await neuerRaum(TEIL, { mitModellen: true });
    const ohne = await neuerRaum(TEIL, { mitModellen: false });
    umgebung("true");
    const aus = {};
    for (const k of TEIL) {
      const x = await anfrage("/api/bestand", { token: mit.token[k] });
      const y = await anfrage("/api/bestand", { token: ohne.token[k] });
      expect([x.status, y.status], k).toEqual([200, 200]);
      aus[k] = { mit: x.schichtfolgeServer, ohne: y.schichtfolgeServer, personen: x.bestand.mandanten[0].personen.map((p) => String(p.id)) };
    }
    return aus;
  }

  it("U1 je Teilrolle: dieselbe Personenmenge mit und ohne eigene Zuordnungen — alle Personen der Sicht mit Schichtfolge", async () => {
    const a = await angaben();
    for (const k of TEIL) {
      const { mit, ohne, personen } = a[k];
      expect(mit, k).toBeTruthy();
      expect(ohne, k).toBeTruthy();
      expect(Object.keys(mit.personen).sort(), k).toEqual(Object.keys(ohne.personen).sort());
      /* positiv: auch Personen ohne eigene Zuordnung (m0, c1) stehen darin, sofern die Sicht sie enthält */
      for (const pid of ["m0", "c1"]) if (personen.includes(pid)) expect(Object.keys(mit.personen), `${k} ${pid}`).toContain(pid);
      for (const pid of Object.keys(mit.personen)) expect(personen, `${k} ${pid} nur aus der Sicht`).toContain(pid);
    }
  });

  it("U2 je Teilrolle: kein null als Zuordnungsmarke; Werte gleich, wo der Dienst gleich ist", async () => {
    const a = await angaben();
    for (const k of TEIL) {
      const { mit, ohne } = a[k];
      for (const [pid, reihe] of Object.entries(mit.personen)) {
        expect(reihe, `${k} ${pid}`).toHaveLength(FENSTER);
        expect(reihe.every((v) => v !== null), `${k} ${pid}: keine null-Marke`).toBe(true);
        expect(ohne.personen[pid].every((v) => v !== null), `${k} ${pid} (ohne Modelle)`).toBe(true);
        for (let i = 0; i < FENSTER; i++) {
          const d = plus(VON, i);
          if (!MIT_MODELL.has(pid)) {
            /* negativ: Personen ohne eigene Zuordnung — gleich in beiden Räumen, gleich der Betriebsfolge (e1/e2 ohne Versatz) */
            expect(mit.personen[pid][i], `${k} ${pid} ${d}`).toEqual(ohne.personen[pid][i]);
          } else {
            expect(mit.personen[pid][i], `${k} ${pid} ${d}`).toBe(modellFolge(d));
            expect(ohne.personen[pid][i], `${k} ${pid} ${d} ohne`).toBe(betriebsfolge(d));
          }
        }
      }
      /* c1 (ausdrücklich Betriebsmodell) ist von m0 (kein Feld) nicht zu unterscheiden */
      if (mit.personen.c1 && mit.personen.m0) expect(mit.personen.c1, k).toEqual(mit.personen.m0);
    }
  });

  it("U3 volle Rollen bekommen weiterhin keine Angabe; AUS keine Angabe für niemanden", async () => {
    const { token } = await neuerRaum(["LT", ...TEIL]);
    umgebung("true");
    expect((await anfrage("/api/bestand", { token: token.LT })).schichtfolgeServer).toBeUndefined();
    umgebung(undefined);
    for (const k of ["LT", ...TEIL]) expect((await anfrage("/api/bestand", { token: token[k] })).schichtfolgeServer, k).toBeUndefined();
  });
});

/* ======================================================================== */
describe("N. Ruhezeit-Nebenkanal: außerhalb des Sichtfensters einheitlich abgewiesen (nur AN)", () => {
  async function putAls(token, aendern) {
    const g = await anfrage("/api/bestand", { token: token.SV });
    expect(g.status).toBe(200);
    const rumpf = { bestand: kopie(g.bestand), etag: g.etag, durch: "Pruefung" };
    aendern(rumpf.bestand.mandanten[0]);
    return anfrage("/api/bestand", { methode: "PUT", token: token.SV, rumpf });
  }
  const ohneZeit = (a) => ({ status: a.status, code: a.code, fehler: a.fehler, text: a.text });

  it("N1 AN: dieselbe Absage für eine Person mit und ohne eigenes Modell (auch bei einem Nachtdienst neben einem Frühdienst), nichts gespeichert", async () => {
    const antworten = [];
    for (const [pid, wert] of [["a1", "N"], ["m0", "N"], ["a1", "F"], ["s1", "N"]]) {
      const key = `${pid}|${plus(TAG_SPAET, -1)}`;
      const { raum, token } = await neuerRaum(["SV"]);
      umgebung("true");
      const a = await putAls(token, (m) => { m.abweichungen[key] = wert; });
      expect(a.status, `${pid} ${wert}: ${JSON.stringify(a).slice(0, 300)}`).toBe(403);
      expect(a.code, pid).toBe("AUSSERHALB_SICHTFENSTER");
      expect(JSON.stringify(a), pid).not.toMatch(/Ruhezeit/);
      expect(key in (await gespeichertAb(raum)), pid).toBe(false);
      antworten.push(ohneZeit(a));
    }
    for (const x of antworten) expect(x).toEqual(antworten[0]);
  });

  it("N2 AN, vor dem Fenster (Vergangenheit) ebenso", async () => {
    const key = `a1|${plus(VON, -3)}`;
    const { raum, token } = await neuerRaum(["SV"]);
    umgebung("true");
    const a = await putAls(token, (m) => { m.abweichungen[key] = "F"; });
    expect(a.status).toBe(403);
    expect(a.code).toBe("AUSSERHALB_SICHTFENSTER");
    expect(key in (await gespeichertAb(raum))).toBe(false);
  });

  it("N3 AUS (Vorgabe) und jeder andere Wert: außerhalb des Fensters wie bisher gespeichert", async () => {
    for (const w of [undefined, "TRUE"]) {
      const key = `a1|${TAG_SPAET}`;
      const { raum, token } = await neuerRaum(["SV"]);
      umgebung(w);
      const a = await putAls(token, (m) => { m.abweichungen[key] = "F"; });
      expect(a.status, String(w)).toBe(200);
      expect((await gespeichertAb(raum))[key], String(w)).toBe("F");
    }
  });

  it("N4 AN, im Fenster: unverändert (Entscheidung gegen den Modelldienst, 200)", async () => {
    const key = `a1|${TAG_F_FREI}`;
    const { raum, token } = await neuerRaum(["SV"]);
    umgebung("true");
    expect((await putAls(token, (m) => { m.abweichungen[key] = "-"; })).status).toBe(200);
    expect((await gespeichertAb(raum))[key]).toBe("-");
  });

  it("N5 AN: unveränderte Einträge außerhalb des Fensters stören nicht (nur Änderungen zählen)", async () => {
    const key = `a1|${TAG_SPAET}`;
    const { raum, token } = await neuerRaum(["SV"], { abweichungen: { [key]: "N" } });
    umgebung("true");
    const k2 = `a1|${TAG_F_FREI}`;
    expect((await putAls(token, (m) => { m.abweichungen[k2] = "-"; })).status).toBe(200);
    const ab = await gespeichertAb(raum);
    expect(ab[key]).toBe("N");
    expect(ab[k2]).toBe("-");
  });

  it("N6 AN, Teilweg: dieselbe Absage wie der Voll-PUT", async () => {
    const key = `m0|${TAG_SPAET}`;
    const { raum, token } = await neuerRaum(["SV"]);
    umgebung("true");
    const g = await anfrage("/api/bestand", { token: token.SV });
    const t = await anfrage("/api/bestand/teile", { methode: "POST", token: token.SV,
      rumpf: { format: g.teile.format, epoche: g.teile.epoche, durch: "Pruefung", zellen: [{ feld: "abweichungen", k: key, alt: null, neu: "F" }] } });
    expect(t.status, JSON.stringify(t).slice(0, 300)).toBe(403);
    expect(t.code).toBe("AUSSERHALB_SICHTFENSTER");
    expect(key in (await gespeichertAb(raum))).toBe(false);
  });

  it("N7 volle Rollen: außerhalb des Fensters unverändert (Leitung speichert)", async () => {
    const key = `a1|${TAG_SPAET}`;
    const { raum, token } = await neuerRaum(["LT"]);
    umgebung("true");
    const g = await anfrage("/api/bestand", { token: token.LT });
    const rumpf = { bestand: kopie(g.bestand), etag: g.etag, durch: "Pruefung" };
    rumpf.bestand.mandanten[0].abweichungen[key] = "-";
    expect((await anfrage("/api/bestand", { methode: "PUT", token: token.LT, rumpf })).status).toBe(200);
    expect((await gespeichertAb(raum))[key]).toBe("-");
  });
});

/* ======================================================================== */
describe("K. Client: Hinweis je Einheit zählt nach dem Dienst, nicht nach der Schlüsselmenge", () => {
  const p = (id) => ({ id, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], eintritt: "2020-01-01" });
  const m = () => ({ id: "b1", dienstarten: [{ id: "F" }, { id: "S" }], zyklus: { tage: ["F", "S", "-"] }, anker: "2027-01-01",
    einheiten: [{ id: "e1", versatzTage: 0 }], personen: [p("x"), p("y"), p("z")], abweichungen: {}, aenderungen: [], freigaben: {} });
  /* Betriebsfolge e1 ab 2027-01-01: F S - F S - … ; 2027-11-01 ist Tag 304 → 304 % 3 = 1 → S */
  const tage = ["2027-11-01", "2027-11-02", "2027-11-03"];
  const folge = (b, d) => { const i = ((between(b.anker, d) % 3) + 3) % 3; return b.zyklus.tage[i]; };

  it("K1 einheitliche Angabe: nur die Person mit anderem Dienst zählt; Personen mit Dienst der Folge nicht", () => {
    const b = m();
    const gleich = tage.map((d) => folge(b, d));
    const anders = [...gleich]; anders[0] = anders[0] === "F" ? "S" : "F";
    FP.schichtfolgeServerSetzen({ von: tage[0], bis: tage[2], personen: { x: gleich, y: anders, z: gleich } });
    expect(FP.abweichendVomBetriebsmodell(b, "e1", tage)).toBe(1);
  });

  it("K2 Lage-Art (kein Modell, Klärung) zählt; außerhalb des Fensters (für alle gleich) zählt nicht", () => {
    const b = m();
    const gleich = tage.map((d) => folge(b, d));
    FP.schichtfolgeServerSetzen({ von: tage[0], bis: tage[2], personen: { x: [{ l: "k" }, gleich[1], gleich[2]], y: gleich, z: [gleich[0], { l: "u" }, gleich[2]] } });
    expect(FP.abweichendVomBetriebsmodell(b, "e1", tage)).toBe(2);
    expect(FP.abweichendVomBetriebsmodell(b, "e1", ["2027-12-01", "2027-12-02"])).toBe(0);
  });

  it("K3 ohne Angabe (AUS): 0 ohne jede Rechnung", () => {
    FP.schichtfolgeServerSetzen(null);
    expect(FP.abweichendVomBetriebsmodell(m(), "e1", tage)).toBe(0);
  });
});
