/* ==========================================================================
   SONDE DER DUNKLEN P18-WEGE (Routen-Inventar, W8 2026-12-03)

   POST /api/plan-entwurf (P18-7), POST /api/plan-veroeffentlichen (P18-3/4) und
   POST /api/plan-sofort (P18-8a/8b, W7 55a6d015) hängen in server/funktionen/daten.mjs an der Konstante ENTWURFSMODELL_AN
   (server/lib/entwurfsmodell.mjs, Muster PLANER_AN). Diese Sonde belegt:

   1. Aus (Notaus; die Konstante steht seit 17.12.2026 auf true, der Notaus wird hier per vi.doMock auf false geprüft): Alle drei Wege antworten über den
      echten Handler genau wie ein unbekannter Weg (Status und Rumpf), für jede
      Rolle und jede Methode; der gespeicherte Stand bleibt unverändert.
   2. An (Schalterparameter der Aktion, wie in den P18-Prüfungen): welche Rollen
      die Rechteprüfung passieren. Die Ablage ist eine Falle, die beim ersten
      Lesen wirft — eine abgewiesene Rolle wird also VOR jedem Lesen abgewiesen,
      eine zugelassene erreicht das Lesen.
        plan-entwurf:          plan.edit.all mit vollem Schreibumfang (Leitung,
                               Planung) oder plan.edit.unit im Einheitsumfang
                               (Schichtverantwortung), auch die Altrolle „kunde“ (wie
                               beim PUT); nie Beschäftigte,
                               Betriebsrat, Demo, Sicherungsschlüssel, Intelligence.
        plan-veroeffentlichen: darfPlanFreigeben (plan.publish, voller
                               Schreibumfang: Leitung, Planung); nie Altrolle
                               „kunde“, Schichtverantwortung, Beschäftigte,
                               Betriebsrat, Demo, Sicherungsschlüssel, Intelligence.
        plan-sofort:           dieselbe Rechteprüfung wie plan-entwurf (umfangDer);
                               dazu die Bereichsregel der Schichtverantwortung (nur
                               Personen ihrer Einheit am Tag und sie selbst) und am
                               Weg immer eine frische Sitzung — beides prüft
                               entwuerfe-p18-8a-sofort.test.js, hier nur die Bindung
                               im Quelltext.
   Seit W7 c566308f (A-4) ebenso POST /api/mitbestimmungsnachweis und POST /api/entwurfsmodell-aktivierung:
        beide nur die Leitung (org.edit und plan.publish) mit zweitem Faktor in der Sitzung (zweifaktor true),
        sonst keine-berechtigung bzw. zweiter-faktor-noetig vor jedem Lesen; am Weg frische Sitzung vor der Bremse.
        Fachlich prüft sie entwuerfe-p18-14-aktivierung.test.js.
   Seit W33 (P18-11) ebenso POST /api/entwurfsmodell-migration (Trockenlauf ohne, Migration mit bestaetigt) und
        POST /api/entwurfsmodell-migration-rueckweg: dieselben Rechte wie A-4; Bestätigung und Rückweg mit frischer Sitzung.
        Fachlich entwuerfe-p18-11m-migration.test.js, über den echten Handler mit Schalter entwuerfe-p18-11m-migration-handler.test.js.
   Die fachlichen Absagen mit Betrieb prüfen entwuerfe-p18-4-schreiben.test.js
   , entwuerfe-p18-7-entwurf-schreiben.test.js
   und entwuerfe-p18-8a-sofort.test.js.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { readFileSync } from "node:fs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const WIRT = "127.0.0.1:3000";
const WEGE = ["/api/plan-entwurf", "/api/plan-veroeffentlichen", "/api/plan-sofort", "/api/mitbestimmungsnachweis", "/api/entwurfsmodell-aktivierung",
  "/api/entwurfsmodell-migration", "/api/entwurfsmodell-migration-rueckweg"];
let wurzel, laden, daten, B, sitzungAnlegen, EM, entwurfSchreibenAktion, veroeffentlichenAktion, sofortAktion, nachweisAktion, aktivierungAktion,
  migrationAktion, migrationRueckwegAktion;

let nr = 0;
async function anfrage(pfad, { methode = "POST", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.18.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }) }), {});
  let text = ""; try { text = await a.text(); } catch { /* leer */ }
  return { status: a.status, text };
}

const ROLLEN = {
  LT: { rolle: "leitung", person: "l1" },
  PL: { rolle: "planer", person: "p1" },
  SV: { rolle: "subplaner", person: "s1", einheit: "e1" },
  MA: { rolle: "mitarbeiter", person: "m1" },
  BR: { rolle: "betriebsrat", person: "r1" },
};
const person = (id, rolle) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv",
  qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = () => ({ id: "m1", name: "Haus", branche: "pflege", einheiten: [{ id: "e1", name: "WB 1" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }], zyklus: ["F", "-"], anker: "2026-01-05",
  einstellungen: { entwurfsmodell: { aktiv: true, am: "2026-01-01T08:00:00Z", von: "l1" } },
  personen: [person("l1", "leitung"), person("p1", "planer"), person("s1", "subplaner"), person("m1", "mitarbeiter"), person("r1", "betriebsrat")],
  abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [], freigaben: {}, protokoll: [] });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-15T10:00:00Z"));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p18-routen-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  EM = await import("../server/lib/entwurfsmodell.mjs");
  ({ entwurfSchreibenAktion } = await import("../server/lib/plan-entwurf.mjs"));
  ({ veroeffentlichenAktion } = await import("../server/lib/plan-veroeffentlichen.mjs"));
  ({ sofortAktion } = await import("../server/lib/plan-sofort.mjs"));
  ({ nachweisAktion, aktivierungAktion } = await import("../server/lib/entwurfsmodell-aktivierung.mjs"));
  ({ migrationAktion, migrationRueckwegAktion } = await import("../server/lib/entwurfsmodell-migration.mjs"));
}, 60000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("Aus (Notaus, ENTWURFSMODELL_AN = false): die Wege gibt es nicht", () => {
  it("Auslieferungsstand: die Konstante ist true (seit 17.12.2026); der Notaus unten ersetzt sie nur in diesem Block", () => {
    expect(EM.ENTWURFSMODELL_AN).toBe(true);
  });

  /* Handler, Ablage und Sitzungen dieses Blocks werden mit der Konstante false neu geladen und danach zurückgestellt. */
  let gemerkt;
  beforeAll(async () => {
    gemerkt = { daten, B, sitzungAnlegen, laden };
    vi.resetModules();
    vi.doMock("../server/lib/entwurfsmodell.mjs", async (original) => ({ ...(await original()), ENTWURFSMODELL_AN: false }));
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    daten = (await import("../server/funktionen/daten.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
    expect((await import("../server/lib/entwurfsmodell.mjs")).ENTWURFSMODELL_AN).toBe(false);
  }, 60000);
  afterAll(() => {
    vi.doUnmock("../server/lib/entwurfsmodell.mjs");
    vi.resetModules();
    ({ daten, B, sitzungAnlegen, laden } = gemerkt);
  });

  it("jede Rolle, jede Methode: Antwort wie ein unbekannter Weg, nichts geschrieben", async () => {
    const raum = "p18-routen-aus";
    await B.bestandSchreiben(laden(), raum, { version: 9, stand: 1, mandanten: [betrieb()] }, { durch: "Pruefung" });
    const vorher = await B.bestandLesenStreng(laden(), raum);
    const token = {};
    for (const [k, r] of Object.entries(ROLLEN))
      token[k] = (await sitzungAnlegen({ bestand: raum, name: `V N${r.person}`, rolle: r.rolle, person: r.person, betrieb: 0,
        mandantId: "m1", einheit: r.einheit || null }, 3600 * 1000)).token;
    const rumpf = { ym: "2026-07", basisVersion: 1, entwurf: null, zellen: [{ person: "m1", tag: "2026-07-02", wert: "F" }], bestaetigt: true };
    for (const k of Object.keys(ROLLEN)) {
      for (const methode of ["POST", "GET", "PUT"]) {
        const unbekannt = await anfrage("/api/gibt-es-nicht-p18", { methode, rumpf, token: token[k] });
        expect(unbekannt.status, `${k} ${methode} unbekannt`).toBe(404);
        for (const weg of WEGE) {
          const a = await anfrage(weg, { methode, rumpf, token: token[k] });
          expect({ status: a.status, text: a.text }, `${k} ${methode} ${weg}`).toEqual(unbekannt);
        }
      }
    }
    /* ohne Sitzung ebenso wie ein unbekannter Weg */
    const ohne = await anfrage("/api/gibt-es-nicht-p18", { rumpf });
    for (const weg of WEGE) expect(await anfrage(weg, { rumpf }), weg).toEqual(ohne);
    expect((await B.bestandLesenStreng(laden(), raum)).stand).toBe(vorher.stand);
  });
});

describe("An (Schalterparameter): welche Rechte die Wege verlangen", () => {
  /* Falle: jedes Lesen oder Schreiben wirft. Abgewiesen = vor dem Lesen; zugelassen = erreicht das Lesen. */
  const FALLE = "ablage-gelesen";
  const falle = new Proxy({}, { get: () => () => { throw new Error(FALLE); } });
  const sitz = (extra) => ({ bestand: "p18-routen-an", betrieb: 0, mandantId: "m1", person: "x1", ...extra });
  const JETZT = new Date("2026-06-15T10:00:00Z");
  async function ergebnis(aktion, s) {
    try {
      const e = await aktion({ store: falle, sitzung: s, rumpf: { ym: "2026-07", basisVersion: 1, entwurf: null,
        zellen: [{ person: "m1", tag: "2026-07-02", wert: "F" }] }, jetzt: JETZT }, true);
      return e.daten.code;
    } catch (x) {
      return String(x && x.message).includes(FALLE) ? "zugelassen" : `fehler: ${x && x.message}`;
    }
  }
  const FAELLE = {
    leitung: sitz({ rolle: "leitung" }),
    planer: sitz({ rolle: "planer" }),
    subplaner: sitz({ rolle: "subplaner", einheit: "e1" }),
    mitarbeiter: sitz({ rolle: "mitarbeiter" }),
    betriebsrat: sitz({ rolle: "betriebsrat" }),
    kunde: sitz({ rolle: "kunde", person: null }),
    betreiber: sitz({ rolle: "betreiber", person: null }),
    "leitung als Demo": sitz({ rolle: "leitung", demo: true }),
    "leitung als Sicherungsschlüssel": sitz({ rolle: "leitung", nurSicherung: true }),
    "planer als Intelligence": sitz({ rolle: "planer", intelligence: true }),
    "ohne Rolle": sitz({}),
  };

  it("plan-entwurf: Leitung, Planung, Schichtverantwortung, Altrolle kunde; sonst keine-berechtigung vor jedem Lesen", async () => {
    const ist = {};
    for (const [name, s] of Object.entries(FAELLE)) ist[name] = await ergebnis(entwurfSchreibenAktion, s);
    expect(ist).toEqual({
      leitung: "zugelassen", planer: "zugelassen", subplaner: "zugelassen",
      mitarbeiter: "keine-berechtigung", betriebsrat: "keine-berechtigung", kunde: "zugelassen", betreiber: "keine-berechtigung",
      "leitung als Demo": "keine-berechtigung", "leitung als Sicherungsschlüssel": "keine-berechtigung",
      "planer als Intelligence": "keine-berechtigung", "ohne Rolle": "keine-berechtigung",
    });
  });

  it("plan-veroeffentlichen: nur Leitung und Planung (darfPlanFreigeben); Altrolle kunde nie", async () => {
    const ist = {};
    for (const [name, s] of Object.entries(FAELLE)) ist[name] = await ergebnis(veroeffentlichenAktion, s);
    expect(ist).toEqual({
      leitung: "zugelassen", planer: "zugelassen",
      subplaner: "keine-berechtigung", mitarbeiter: "keine-berechtigung", betriebsrat: "keine-berechtigung",
      kunde: "keine-berechtigung", betreiber: "keine-berechtigung",
      "leitung als Demo": "keine-berechtigung", "leitung als Sicherungsschlüssel": "keine-berechtigung",
      "planer als Intelligence": "keine-berechtigung", "ohne Rolle": "keine-berechtigung",
    });
  });

  it("plan-sofort: dieselben Rollen wie plan-entwurf (Planbearbeitung inkl. Schichtverantwortung), vor jedem Lesen", async () => {
    const ist = {}, entwurf = {};
    for (const [name, s] of Object.entries(FAELLE)) {
      ist[name] = await ergebnis(sofortAktion, s);
      entwurf[name] = await ergebnis(entwurfSchreibenAktion, s);
    }
    expect(ist).toEqual(entwurf);
    expect(ist.subplaner).toBe("zugelassen");
    expect(ist.mitarbeiter).toBe("keine-berechtigung");
  });

  it("plan-sofort im Quelltext: frische Sitzung vor Bremse und Aktion, Rechte aus plan-entwurf, Bereichsregel", () => {
    const d = readFileSync(path.join(WURZEL, "server/funktionen/daten.mjs"), "utf8");
    expect(d).toMatch(/if \(ENTWURFSMODELL_AN === true && pfad === "plan-sofort" && req\.method === "POST"\) \{\s*if \(!frisch\(s\)\) return neuAnmelden\(\);/);
    const q = readFileSync(path.join(WURZEL, "server/lib/plan-sofort.mjs"), "utf8");
    expect(q).toMatch(/import \{ umfangDer, aktivePerson \} from "\.\/plan-entwurf\.mjs";/);
    expect(q).toContain('if (!umfangDer(sitzung)) return ab(nein("keine-berechtigung"));');
    expect(q).toContain("const imBereich = umfang === SCHREIBEN_EINHEIT ? schichtBereich(m, sitzung) : null;");
    expect(q).toContain('if (!imBereich(z.person, z.tag)) return { absage: nein("keine-berechtigung") };');
  });

  it("mit Schalterparameter false (Notaus): alle drei Aktionen sagen entwurfsmodell-aus, ohne zu lesen", async () => {
    for (const aktion of [entwurfSchreibenAktion, veroeffentlichenAktion, sofortAktion]) {
      const e = await aktion({ store: falle, sitzung: FAELLE.leitung, rumpf: {}, jetzt: JETZT }, false);
      expect(e.daten.code).toBe("entwurfsmodell-aus");
    }
  });
});

describe("A-4 (W7 c566308f): Mitbestimmungsnachweis und Aktivierung, nur Leitung mit zweitem Faktor", () => {
  const FALLE = "ablage-gelesen";
  const falle = new Proxy({}, { get: () => () => { throw new Error(FALLE); } });
  const sitz = (extra) => ({ bestand: "p18-routen-a4", betrieb: 0, mandantId: "m1", person: "x1", zweifaktor: true, ...extra });
  const JETZT = new Date("2026-06-15T10:00:00Z");
  const RUMPF = {
    nachweis: { vertretung: "keine", vereinbarungen: [], keineVertretungGrund: "Im Betrieb besteht keine Vertretung.", hinweisGelesen: true },
    aktivierung: { aktion: "zuruecknehmen" },
  };
  async function ergebnis(aktion, rumpf, s, an = true) {
    try {
      const e = await aktion({ store: falle, sitzung: s, rumpf, jetzt: JETZT }, an);
      return e.daten.code;
    } catch (x) {
      return String(x && x.message).includes(FALLE) ? "zugelassen" : `fehler: ${x && x.message}`;
    }
  }
  const FAELLE = {
    leitung: sitz({ rolle: "leitung" }),
    "leitung ohne zweiten Faktor": sitz({ rolle: "leitung", zweifaktor: false }),
    planer: sitz({ rolle: "planer" }),
    subplaner: sitz({ rolle: "subplaner", einheit: "e1" }),
    mitarbeiter: sitz({ rolle: "mitarbeiter" }),
    betriebsrat: sitz({ rolle: "betriebsrat" }),
    kunde: sitz({ rolle: "kunde", person: null }),
    betreiber: sitz({ rolle: "betreiber", person: null }),
    "leitung als Demo": sitz({ rolle: "leitung", demo: true }),
    "leitung als Sicherungsschlüssel": sitz({ rolle: "leitung", nurSicherung: true }),
    "leitung als Intelligence": sitz({ rolle: "leitung", intelligence: true }),
    "leitung ohne Person": sitz({ rolle: "leitung", person: null }),
  };
  const ERWARTET = {
    leitung: "zugelassen", "leitung ohne zweiten Faktor": "zweiter-faktor-noetig",
    planer: "keine-berechtigung", subplaner: "keine-berechtigung", mitarbeiter: "keine-berechtigung",
    betriebsrat: "keine-berechtigung", kunde: "keine-berechtigung", betreiber: "keine-berechtigung",
    "leitung als Demo": "keine-berechtigung", "leitung als Sicherungsschlüssel": "keine-berechtigung",
    "leitung als Intelligence": "keine-berechtigung", "leitung ohne Person": "keine-berechtigung",
  };

  it("mitbestimmungsnachweis: nur Leitung mit zweitem Faktor erreicht das Lesen", async () => {
    const ist = {};
    for (const [name, s] of Object.entries(FAELLE)) ist[name] = await ergebnis(nachweisAktion, RUMPF.nachweis, s);
    expect(ist).toEqual(ERWARTET);
  });

  it("entwurfsmodell-aktivierung: dieselben Rechte wie der Nachweis", async () => {
    const ist = {};
    for (const [name, s] of Object.entries(FAELLE)) ist[name] = await ergebnis(aktivierungAktion, RUMPF.aktivierung, s);
    expect(ist).toEqual(ERWARTET);
  });

  it("mit Schalterparameter false (Notaus): beide sagen entwurfsmodell-aus, ohne zu lesen", async () => {
    const n = await nachweisAktion({ store: falle, sitzung: FAELLE.leitung, rumpf: RUMPF.nachweis, jetzt: JETZT }, false);
    const a = await aktivierungAktion({ store: falle, sitzung: FAELLE.leitung, rumpf: RUMPF.aktivierung, jetzt: JETZT }, false);
    expect([n.daten.code, a.daten.code]).toEqual(["entwurfsmodell-aus", "entwurfsmodell-aus"]);
  });

  it("im Quelltext: frische Sitzung vor Bremse und Aktion, nur hinter ENTWURFSMODELL_AN", () => {
    const d = readFileSync(path.join(WURZEL, "server/funktionen/daten.mjs"), "utf8");
    for (const weg of ["mitbestimmungsnachweis", "entwurfsmodell-aktivierung"])
      expect(d).toMatch(new RegExp(`if \\(ENTWURFSMODELL_AN === true && pfad === "${weg}" && req\\.method === "POST"\\) \\{\\s*if \\(!frisch\\(s\\)\\) return neuAnmelden\\(\\);`));
  });

  it("Serverfelder: PUT und Sicherung nehmen Nachweis und Aktivierung aus dem gespeicherten bzw. heutigen Stand", () => {
    const r = readFileSync(path.join(WURZEL, "server/lib/rechte.mjs"), "utf8");
    expect(r).toContain('for (const f of [ENTWURFSMODELL_MARKE, "mitbestimmungsnachweis"])');
    const s = readFileSync(path.join(WURZEL, "server/lib/sicherungen.mjs"), "utf8");
    expect(s).toContain('"entwurfsmodell", "mitbestimmungsnachweis"]');
  });
});

describe("P18-11 (W33): Migration und Rückweg, dieselben Rechte wie A-4", () => {
  const FALLE = "ablage-gelesen";
  const falle = new Proxy({}, { get: () => () => { throw new Error(FALLE); } });
  const sitz = (extra) => ({ bestand: "p18-routen-p18-11", betrieb: 0, mandantId: "m1", person: "x1", zweifaktor: true, ...extra });
  const JETZT = new Date("2026-06-15T10:00:00Z");
  async function ergebnis(aktion, rumpf, s, an = true) {
    try {
      const e = await aktion({ store: falle, sitzung: s, rumpf, jetzt: JETZT }, an);
      return e.daten.code;
    } catch (x) {
      return String(x && x.message).includes(FALLE) ? "zugelassen" : `fehler: ${x && x.message}`;
    }
  }
  const FAELLE = {
    leitung: sitz({ rolle: "leitung" }),
    "leitung ohne zweiten Faktor": sitz({ rolle: "leitung", zweifaktor: false }),
    planer: sitz({ rolle: "planer" }),
    subplaner: sitz({ rolle: "subplaner", einheit: "e1" }),
    mitarbeiter: sitz({ rolle: "mitarbeiter" }),
    betriebsrat: sitz({ rolle: "betriebsrat" }),
    kunde: sitz({ rolle: "kunde", person: null }),
    betreiber: sitz({ rolle: "betreiber", person: null }),
    "leitung als Demo": sitz({ rolle: "leitung", demo: true }),
    "leitung als Sicherungsschlüssel": sitz({ rolle: "leitung", nurSicherung: true }),
    "leitung als Intelligence": sitz({ rolle: "leitung", intelligence: true }),
    "leitung ohne Person": sitz({ rolle: "leitung", person: null }),
  };
  const ERWARTET = {
    leitung: "zugelassen", "leitung ohne zweiten Faktor": "zweiter-faktor-noetig",
    planer: "keine-berechtigung", subplaner: "keine-berechtigung", mitarbeiter: "keine-berechtigung",
    betriebsrat: "keine-berechtigung", kunde: "keine-berechtigung", betreiber: "keine-berechtigung",
    "leitung als Demo": "keine-berechtigung", "leitung als Sicherungsschlüssel": "keine-berechtigung",
    "leitung als Intelligence": "keine-berechtigung", "leitung ohne Person": "keine-berechtigung",
  };

  it("Trockenlauf, Bestätigung und Rückweg: nur Leitung mit zweitem Faktor erreicht das Lesen", async () => {
    for (const [aktion, rumpf] of [[migrationAktion, {}], [migrationAktion, { bestaetigt: true, monate: ["2026-06", "2026-07"] }],
      [migrationRueckwegAktion, { bestaetigt: true }]]) {
      const ist = {};
      for (const [name, s] of Object.entries(FAELLE)) ist[name] = await ergebnis(aktion, rumpf, s);
      expect(ist, JSON.stringify(rumpf)).toEqual(ERWARTET);
    }
  });

  it("mit Schalterparameter false (Notaus): entwurfsmodell-aus, ohne zu lesen", async () => {
    const a = await migrationAktion({ store: falle, sitzung: FAELLE.leitung, rumpf: {}, jetzt: JETZT }, false);
    const z = await migrationRueckwegAktion({ store: falle, sitzung: FAELLE.leitung, rumpf: { bestaetigt: true }, jetzt: JETZT }, false);
    expect([a.daten.code, z.daten.code]).toEqual(["entwurfsmodell-aus", "entwurfsmodell-aus"]);
  });

  it("im Quelltext: nur hinter ENTWURFSMODELL_AN; Bestätigung und Rückweg mit frischer Sitzung vor der Bremse", () => {
    const d = readFileSync(path.join(WURZEL, "server/funktionen/daten.mjs"), "utf8");
    expect(d).toMatch(/if \(ENTWURFSMODELL_AN === true && pfad === "entwurfsmodell-migration" && req\.method === "POST"\) \{\s*if \(rumpf && rumpf\.bestaetigt === true && !frisch\(s\)\) return neuAnmelden\(\);/);
    expect(d).toMatch(/if \(ENTWURFSMODELL_AN === true && pfad === "entwurfsmodell-migration-rueckweg" && req\.method === "POST"\) \{\s*if \(!frisch\(s\)\) return neuAnmelden\(\);/);
  });
});
