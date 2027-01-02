/* ==========================================================================
   PLANWIRKUNG FÜR GENAU EINEN BETRIEB: Teilrollen anderer Betriebe bleiben unberührt
   (CENTRIC_SCHICHTMODELL_WIRKUNG=true + CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE mit nur einem Eintrag)

   Befund: Der Schalter ist global; die Planrechnung ist je Betrieb gesperrt (schichtmodell-sperre.mjs), aber die
   Teilrollen-Wege (lib/schichtfolge-teilrollen.mjs) lasen nur den globalen Schalter. Folge in jedem NICHT freigegebenen
   Betrieb: Beschäftigte, Schichtverantwortung und Betriebsrat bekamen `schichtfolgeServer` (Sichtfenster −60 … +90
   Tage; außerhalb davon „offen“ = kein Dienst in ihrer Oberfläche), und die Schichtverantwortung bekam für
   Abweichungen außerhalb des Fensters 403 AUSSERHALB_SICHTFENSTER — obwohl dort nichts wirkt.
   Soll: ein nicht freigegebener (oder noch nicht festgeschriebener) Betrieb antwortet byte-gleich wie bei AUS.

   Anders als imp6-teilrollen.test.js (Stichtag der Bibliothek fest verdrahtet) läuft hier die echte Quelle des Servers
   (schichtmodell-wirkung.mjs: Freigabe je Raum und Betrieb, festgeschriebener Wirkungsbeginn).
   Nur synthetische Daten, eigene Ablage, nur lokal.
   ========================================================================== */
// zeit-ok: Das Sichtfenster des Servers hängt am heutigen Tag (heuteBerlin); alle Tage werden relativ dazu gerechnet.
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";

const WIRT = "127.0.0.1:3000";
const LISTE = "CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE";
const NAMEN = ["CENTRIC_SCHICHTMODELL_WIRKUNG", "CENTRIC_SCHICHTMODELL_WIRKUNG_AB", LISTE];
const kopie = (x) => JSON.parse(JSON.stringify(x));
const plus = (s, n) => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const HEUTE = heuteBerlin();
const FERN = plus(HEUTE, 200);                       // weit außerhalb des Sichtfensters (heute −60 … +90)
const STEMPEL = { geaendertAm: "2026-06-01T10:00:00.000Z", geaendertVon: "l1", version: 1 };
const ZYKLUS = ["F", "F", "-", "F", "F", "-", "-"];
const person = (id, rolle, einheit, extra = {}) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit,
  status: "aktiv", geburtstag: "1980-01-01", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }],
  telefon: "0", email: `${id}@example.org`, personalnummer: `PN-${id}`, eintritt: "2020-01-01", wochenstunden: 40, ...extra });

function bestand() {
  return { version: 9, stand: 1, mandanten: [{
    id: "m1", name: "Haus", branche: "pflege", bundesland: "BE", einheitLabel: "Wohnbereich", status: "aktiv", stichtag: null, laeuftAb: null,
    pakete: [], matrix: null, einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
    dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 },
      { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 }],
    zyklus: { wochen: 1, tage: [...ZYKLUS], vorlage: null }, anker: "2026-01-05",
    zuschlaege: [], einstellungen: { ruhezeit: 11, maxFolge: 6 }, rollennamen: {}, briefing: [], aufgaben: [], qualifikationen: [],
    genehmigungsstufen: [], tarifwerk: null, version: 9, stand: 1,
    personen: [person("m0", "mitarbeiter", "e1"),
      person("a1", "mitarbeiter", "e1", { schichtmodellZuordnungen: [{ id: "a1-n", modellId: "nacht", gueltigAb: "2026-07-01", gueltigBis: null, versatz: 0, ...STEMPEL }] }),
      person("s1", "subplaner", "e1"), person("p1", "planer", "ALLE"), person("l1", "leitung", "ALLE")],
    abweichungen: {}, planstaende: {}, freigaben: {}, unterschreitungen: [], belegung: {}, therapie: {}, aushang: [], monatsabschluss: {},
    istEingefroren: {}, standorte: [], abwesenheiten: [], krankmeldungen: [], anfragen: [], wuensche: [], einspruenge: [], ausschreibungen: [],
    selbstplanung: [], nachrichten: [], notrufe: [], erfassung: {}, einstempeln: {}, fahrzeiten: {}, checks: {}, ansichten: {},
    kompetenzen: [], einarbeitung: [], aenderungen: [], bestaetigungen: [], dienstbuch: [], uebergaben: [], protokoll: [],
    notizen: {}, tagesnotizen: {}, tarif: "pro", seit: "2026-01-01", preisgestaltung: {}, kontakt: "k@example.org",
    schichtmodelle: [{ id: "nacht", name: "Nacht", tage: ["N", "N", "-"], ...STEMPEL }],
  }] };
}
const ROLLEN = {
  LT: { rolle: "leitung", person: "l1" }, PL: { rolle: "planer", person: "p1" },
  SV: { rolle: "subplaner", person: "s1", einheit: "e1" }, MA: { rolle: "mitarbeiter", person: "m0" },
  MA_EIGEN: { rolle: "mitarbeiter", person: "a1" },
};

let wurzel, laden, daten, B, G, SP, SW, sitzungAnlegen;
const env = {};
let nr = 0;
async function anfrage(raum, pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.78.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  /* Wie server.mjs: je Anfrage ein Kontext; der Raum kommt aus der Sitzung (wirkungsRaumMerken). */
  const a = await SP.imWirkungsRaum(null, () => daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {}));
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
const umgebung = (an, liste) => {
  if (an) { process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "true"; process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = "2027-01-01"; }
  else { delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG; delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB; }
  if (liste === undefined) delete process.env[LISTE]; else process.env[LISTE] = liste;
  SW.schichtmodellWirkungVerbinden();                 // echte Quelle des Servers: Freigabe je Raum und Betrieb
};
async function neuerRaum(name, rollen) {
  const raum = `wirkung-einzel-${name}`;
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(bestand())), { durch: "Pruefung" });
  const token = {};
  for (const k of rollen) {
    const r = ROLLEN[k];
    token[k] = (await sitzungAnlegen({ bestand: raum, name: `V N${r.person}`, rolle: r.rolle, person: r.person, betrieb: 0,
      mandantId: "m1", einheit: r.einheit || null }, 2 * 3600 * 1000)).token;
  }
  return { raum, token };
}

beforeAll(async () => {
  for (const k of NAMEN) env[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-wirkung-einzel-"));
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
  SP = await import("../server/lib/schichtmodell-sperre.mjs");
  SW = await import("../server/lib/schichtmodell-wirkung.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  SP.wirkungsbeginnHeuteSetzen(() => "2026-12-17");
}, 240000);
afterEach(() => { umgebung(false); });
afterAll(async () => {
  for (const k of NAMEN) if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k];
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  if (SP) SP.wirkungsbeginnHeuteSetzen(null);
  if (SW) SW.schichtmodellWirkungVerbinden();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("Ein Betrieb freigegeben, ein anderer nicht (globaler Schalter an)", () => {
  it("E1 nicht freigegebener Raum: alle Rollen bekommen dieselbe Antwort wie bei AUS (keine schichtfolgeServer, keine Zusatzangabe)", async () => {
    const frei = await neuerRaum("e1-frei", ["SV"]);
    const fremd = await neuerRaum("e1-fremd", ["LT", "PL", "SV", "MA", "MA_EIGEN"]);
    umgebung(true, `${frei.raum}/m1=2027-01-01`);
    expect((await anfrage(frei.raum, "/api/bestand", { token: frei.token.SV })).status).toBe(200);   // erste Beobachtung: nur der freigegebene
    for (const k of Object.keys(fremd.token)) {
      umgebung(false);
      const aus = await anfrage(fremd.raum, "/api/bestand", { token: fremd.token[k] });
      umgebung(true, `${frei.raum}/m1=2027-01-01`);
      const an = await anfrage(fremd.raum, "/api/bestand", { token: fremd.token[k] });
      expect(an.status, k).toBe(200);
      expect(an.schichtfolgeServer, k).toBeUndefined();
      /* Einzige Zusatzangabe (bestehende Vorgabe, imp6-mehrfachmodelle.test.js „ohne Freigabe“): volle Rollen bekommen
         schichtmodellWirkung: true mit Beginn null — die Oberfläche schaltet damit nichts ein (speicher.js). */
      if (an.schichtmodellWirkung !== undefined) {
        expect(["LT", "PL"], k).toContain(k);
        expect(an.schichtmodellWirkung, k).toBe(true);
        expect(an.schichtmodellWirkungAb, k).toBeNull();
        delete an.schichtmodellWirkung; delete an.schichtmodellWirkungAb;
      }
      expect(JSON.stringify(an), k).toBe(JSON.stringify(aus));
    }
    const gespeichert = (await B.bestandLesenStreng(laden(), fremd.raum)).bestand.mandanten[0];
    expect("schichtmodellWirkungAb" in gespeichert).toBe(false);          // nichts festgeschrieben
  });

  it("E2 Gegenprobe: der freigegebene Raum bekommt die Wirkung (Teilrolle: schichtfolgeServer, Leitung: Wirkungsbeginn)", async () => {
    const frei = await neuerRaum("e2-frei", ["LT", "SV"]);
    umgebung(true, `${frei.raum}/m1=2027-01-01`);
    const lt = await anfrage(frei.raum, "/api/bestand", { token: frei.token.LT });
    expect(lt.schichtmodellWirkung).toBe(true);
    expect(lt.schichtmodellWirkungAb).toBe("2027-01-01");
    const sv = await anfrage(frei.raum, "/api/bestand", { token: frei.token.SV });
    expect(sv.schichtfolgeServer).toBeTruthy();
  });

  it("E2b eigenes Soll: nur die Beschäftigte mit eigenem Modell bekommt `sollServer` (nur ihre Person), volle Rollen und andere nicht", async () => {
    const frei = await neuerRaum("e2b-frei", ["LT", "PL", "SV", "MA", "MA_EIGEN"]);
    umgebung(true, `${frei.raum}/m1=2027-01-01`);
    const eigen = await anfrage(frei.raum, "/api/bestand", { token: frei.token.MA_EIGEN });
    expect(eigen.sollServer).toBeTruthy();
    expect(eigen.sollServer.person).toBe("a1");
    expect(eigen.sollServer.von >= "2027-01-01").toBe(true);                  // nie vor dem Wirkungsbeginn
    expect(eigen.sollServer.h.some((v) => typeof v === "number" && v > 0)).toBe(true);
    expect(Object.keys(eigen.sollServer).sort()).toEqual(["bis", "h", "person", "von"]);   // keine Modelle, keine Zuordnung
    for (const k of ["LT", "PL", "SV", "MA"]) expect((await anfrage(frei.raum, "/api/bestand", { token: frei.token[k] })).sollServer, k).toBeUndefined();
    const fremd = await neuerRaum("e2b-fremd", ["MA_EIGEN"]);
    umgebung(true, `${frei.raum}/m1=2027-01-01`);
    expect((await anfrage(fremd.raum, "/api/bestand", { token: fremd.token.MA_EIGEN })).sollServer).toBeUndefined();   // nicht freigegeben: wie AUS
  });

  it("E3 Schichtverantwortung im nicht freigegebenen Raum: Änderung außerhalb des Sichtfensters wie bei AUS, nie 403 AUSSERHALB_SICHTFENSTER", async () => {
    const frei = await neuerRaum("e3-frei", ["SV"]);
    const fremd = await neuerRaum("e3-fremd", ["SV"]);
    umgebung(true, `${frei.raum}/m1=2027-01-01`);
    const schreiben = async (r) => {
      const g = await anfrage(r.raum, "/api/bestand", { token: r.token.SV });
      const b = kopie(g.bestand);
      b.mandanten[0].abweichungen = { [`m0|${FERN}`]: "N" };
      return anfrage(r.raum, "/api/bestand", { methode: "PUT", token: r.token.SV, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
    };
    const imFreien = await schreiben(frei);
    expect(imFreien.status).toBe(403);
    expect(imFreien.code).toBe("AUSSERHALB_SICHTFENSTER");              // dort wirkt die Planwirkung (P2-29 B)
    umgebung(false);
    const aus = await schreiben(fremd);
    umgebung(true, `${frei.raum}/m1=2027-01-01`);
    const an = await schreiben(await neuerRaum("e3-fremd2", ["SV"]));
    expect(an.code).not.toBe("AUSSERHALB_SICHTFENSTER");
    expect(an.status).toBe(aus.status);
  });

  it("E4 Bibliothek: schichtfolgeFuerSicht, aenderungAusserhalbFenster und abweichungenTeilrollen kennen die Sperre je Betrieb", async () => {
    const T = await import("../server/lib/schichtfolge-teilrollen.mjs");
    const FP = await import("../server/lib/fachpruefung.mjs");
    const m = bestand().mandanten[0];
    FP.schichtmodellWirkungSetzen(true);
    FP.schichtmodellStichtagSetzen(() => false);                         // gesperrter Betrieb
    try {
      expect(T.schichtfolgeFuerSicht(m, m, HEUTE, undefined, { rolle: "subplaner" })).toBeNull();
      expect(T.aenderungAusserhalbFenster({ mandanten: [{ id: "m1", abweichungen: { [`m0|${FERN}`]: "N" } }] },
        { roh: m, sicht: m, rolle: "subplaner", heute: HEUTE })).toBeNull();
      const b = { mandanten: [{ id: "m1", abweichungen: { [`m0|${plus(HEUTE, 1)}`]: "F" } }] };
      expect(T.abweichungenTeilrollen(b, { roh: m, sicht: m, rolle: "subplaner", person: "s1", heute: HEUTE })).toBe(b);
      FP.schichtmodellStichtagSetzen(() => "2027-01-01");                // freigegeben und festgeschrieben: wirkt
      expect(T.schichtfolgeFuerSicht(m, m, HEUTE, undefined, { rolle: "subplaner" })).not.toBeNull();
    } finally { FP.schichtmodellWirkungSetzen(false); FP.schichtmodellStichtagSetzen(null); }
  });
});
