// zeit-ok: Nur erfundene Testdaten; die Uhr dient allein der Szenarioanlage (Zugangscodes, Sitzungen).
/* ==========================================================================
   P1-A1 (Härtung des Fachpunkte-Zweigs, 16.12.2026): Prüfungen zu den Befunden der selbstkritischen Durchsicht.
   (1) BE-E6: Ein ungültiger Faktor (0, negativ, NaN, null, Text) darf die Absage nie abschalten (fail-open): es gilt die Vorgabe.
   (2) BE-E7b: Wettlauf nach einer Wiederherstellung. Eine Sitzung, die VOR dem Anwenden der Löschungen gelesen wurde, ist veraltet.
       Der Aufruf, der anwendet, bekam schon „neu“ (503, kurze Wartezeit); ein gleichzeitiger Aufruf bekam „ja“.
   (3) BE-E7b: Das Löschbuch selbst bleibt unverändert, wenn das Tor fragt (ob frei, gesperrt oder anwendend).
   (4) BE-E7b: Löschbuch beschädigt oder fehlend, Ablage nicht lesbar: alle elf Wege antworten 503 (nie 200, nie 500).
   Aufruf: npx vitest run pruefungen/a1-haertung-fachpunkte.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KORREKTUR_SPEICHER, platzFuerGanzenStand, GANZER_STAND_FAKTOR } from "../server/lib/bestand.mjs";
import { LESEGRENZE } from "../server/lib/lesegrenze.mjs";

vi.setConfig({ testTimeout: 60000, hookTimeout: 90000 });

const MB = 1024 * 1024;

/* ------------------------------------------------------------------ BE-E6 ----------------------------------------- */
describe("BE-E6: ein ungültiger Faktor schaltet die Absage nie ab", () => {
  afterEach(() => { LESEGRENZE.heap = null; });
  let n = 0;
  const ablage = (bytes) => ({ bytes: async ({ prefix }) => (String(prefix).startsWith("kern:") ? bytes : 0) });
  const urteil = async (bytes, grenze, o) => {
    LESEGRENZE.heap = () => ({ heap_size_limit: grenze, used_heap_size: 0 });
    try { await platzFuerGanzenStand(ablage(bytes), `a1-e6-${++n}`, o); return "angenommen"; }
    catch (e) { expect(/** @type {any} */ (e).code).toBe(KORREKTUR_SPEICHER); return "503"; }
  };
  it("0, negativ, NaN, null, Text, Unendlich, Objekt: es gilt die Vorgabe (zu großer Bestand: 503)", async () => {
    const grenze = 1000 * MB, zuGross = Math.ceil((grenze / GANZER_STAND_FAKTOR) * 1.05);
    expect(await urteil(zuGross, grenze)).toBe("503");
    for (const faktor of [0, -1, -2.3, NaN, null, "2.3", "abc", Infinity, -Infinity, {}, [], true, false]) {
      expect(await urteil(zuGross, grenze, { faktor }), `faktor=${String(faktor)}`).toBe("503");
    }
  });
  it("ein strengerer Faktor wirkt weiter (2,3 sagt im Fenster ab); fehlende Angabe oder undefined: Vorgabe", async () => {
    const grenze = 1000 * MB;
    const imFenster = Math.floor(((grenze / 2.1) + (grenze / 2.3)) / 2);
    expect(await urteil(imFenster, grenze)).toBe("angenommen");
    expect(await urteil(imFenster, grenze, { faktor: undefined })).toBe("angenommen");
    expect(await urteil(imFenster, grenze, { faktor: 2.3 })).toBe("503");
  });
  it("A4 (Opus-Review): ein Faktor unter der Vorgabe (1,5; 0,5; 1e-9) ist nie milder als 2,1; über der Vorgabe nur strenger", async () => {
    const grenze = 1000 * MB, zuGross = Math.ceil((grenze / GANZER_STAND_FAKTOR) * 1.05);
    /* Die frühere Erwartung „1,5 nimmt im Fenster an“ war falsch: Der Parameter darf die Speicherbremse nie lockern. */
    for (const faktor of [1.5, 1, 0.5, 1e-9, 2.09]) {
      expect(await urteil(zuGross, grenze, { faktor }), `faktor=${faktor}: über der Schwelle der Vorgabe`).toBe("503");
    }
    const imFenster = Math.floor(((grenze / 2.1) + (grenze / 2.3)) / 2);
    for (const faktor of [1.5, 1e-9]) expect(await urteil(imFenster, grenze, { faktor }), `faktor=${faktor}: im Fenster wie die Vorgabe`).toBe("angenommen");
    expect(await urteil(imFenster, grenze, { faktor: 2.3 })).toBe("503");
  });
});

/* ------------------------------------------------------------------ BE-E7b ---------------------------------------- */
const WIRT = "127.0.0.1:3000";
const PFEFFER = "pfeffer-a1-haertung-0123456789";
let wurzel, zustand, laden, B, L, M, daten, kontoSchreiben, ablageSchluessel;
let nr = 0, raumNr = 0, zaehler = 0;

const person = (id, rolle, anonym) => ({ id, vorname: `Test${id}`, nachname: `Person${id}`, rolle, bereich: "e1", status: "aktiv", ...(anonym ? { anonym: true } : {}),
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const bestand = (anonym = false) => ({ version: 9, stand: 1, session: null, mandanten: [{
  id: "m-a", name: "Testbetrieb Geheimname", status: "aktiv", tarif: "pro", einheiten: [{ id: "e1", name: "WB1" }], standorte: [],
  dienstarten: [{ id: "F", name: "F", start: "06:00", ende: "14:00" }], abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [],
  abwesenheiten: [], personen: [person("l", "leitung"), person("m1", "mitarbeiter", anonym)] }] });
const an = () => { process.env.CENTRIC_LOESCHBUCH = "true"; };
const aus = () => { delete process.env.CENTRIC_LOESCHBUCH; };
const neuerRaum = () => `a1-raum-${++raumNr}`;
const buchPfad = () => path.join(zustand, L.LOESCHBUCH_DATEI);

/** Eine Wiederherstellung nachstellen: Das Buch kennt die Anonymisierung, die Ablage trägt wieder den alten Stand ohne sie, die Stand-Marke fehlt. */
async function wiederhergestellt(raum) {
  await B.bestandSchreiben(laden(), raum, bestand(true), { durch: "Pruefung" });
  expect((await L.loeschungenVermerken(laden(), [{ art: "person", raum, mandantId: "m-a", personId: "m1" }])).geschrieben).toBe(true);
  await B.bestandSchreiben(laden(), raum, bestand(false), { durch: "Pruefung" });
  await laden().delete(L.LOESCHBUCH_STAND(raum));
}

const anfrage = async (handler, pfad, { methode = "GET", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.48.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }));
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, code: d.code, ...d };
};
const sitz = async (raum, rolle, personId) => {
  const code = `A1H${raum.length}-${rolle.slice(0, 4).toUpperCase()}-${String(++zaehler).padStart(4, "0")}`;
  await kontoSchreiben(laden(), ablageSchluessel(code), { name: "Test", bestand: raum, rolle, person: personId, betrieb: 0,
    mandantId: "m-a", demo: false, angelegt: "2026-01-01T00:00:00.000Z" });
  const a = await anfrage(daten, "/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
  expect(a.token, a.roh).toBeTruthy();
  return a.token;
};
const wege = () => ({
  altplan: (t) => anfrage(M.altplan, "/api/altplan-vorschau", { methode: "POST", token: t, rumpf: { tabelle: [["a"]] } }),
  ausfallvorschlag: (t) => anfrage((r) => M.ausfallvorschlag.ausfallvorschlagBehandeln(r, true), "/api/ausfallvorschlag/status", { token: t }),
  einsatzauswertung: (t) => anfrage(M.einsatzauswertung, "/api/einsatzauswertung", { token: t }),
  erklaerer: (t) => anfrage((r) => M.erklaerer.erklaererBehandeln(r, true), "/api/erklaerer/status", { token: t }),
  fragendaten: (t) => anfrage((r) => M.fragendaten.fragendatenBehandeln(r, true), "/api/fragendaten/status", { token: t }),
  governance: (t) => anfrage((r) => M.governance.governanceBehandeln(r, true), "/api/governance", { token: t }),
  gutachten: (t) => anfrage((r) => M.gutachten.gutachtenBehandeln(r, true), "/api/gutachten/status", { token: t }),
  hilfe: (t) => anfrage(M.hilfe, "/api/hilfe/status", { token: t }),
  import: (t) => anfrage(M.import, "/api/import/verwerfen", { methode: "POST", token: t, rumpf: { vorgang: "nicht-vorhanden" } }),
  nachrichtenwerkstatt: (t) => anfrage((r) => M.nachrichtenwerkstatt.nachrichtenwerkstattBehandeln(r, true), "/api/nachrichtenwerkstatt/status", { token: t }),
  planaenderungen: (t) => anfrage((r) => M.planaenderungen.planaenderungenBehandeln(r, true), "/api/planaenderungen/status", { token: t }),
});

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-a1h-"));
  zustand = `${wurzel}-zustand`;
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  process.env.CENTRIC_ALTPLAN_VORSCHAU = "true";
  process.env.CENTRIC_EINSATZ_AUSWERTUNG = "true";
  process.env.CENTRIC_IMPORT_AKTIV = "true";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  L = await import("../server/lib/loeschbuch.mjs");
  M = {};
  for (const n of ["altplan", "ausfallvorschlag", "einsatzauswertung", "erklaerer", "fragendaten", "governance", "gutachten", "hilfe", "import",
    "nachrichtenwerkstatt", "planaenderungen"]) {
    const m = await import(`../server/funktionen/${n}.mjs`);
    M[n] = ["ausfallvorschlag", "erklaerer", "fragendaten", "governance", "gutachten", "nachrichtenwerkstatt", "planaenderungen"].includes(n) ? m : m.default;
  }
  L.loeschbuchErfassungSetzen(true);
});
afterAll(async () => {
  aus();
  for (const k of ["CENTRIC_ALTPLAN_VORSCHAU", "CENTRIC_EINSATZ_AUSWERTUNG", "CENTRIC_IMPORT_AKTIV"]) delete process.env[k];
  L.loeschbuchErfassungSetzen(undefined);
  L.loeschbuchVergessen();
  for (const d of [wurzel, zustand]) await rm(d, { recursive: true, force: true });
});
afterEach(() => { aus(); });

describe("BE-E7b Wettlauf: Eine vor dem Anwenden gelesene Sitzung ist veraltet, für jeden Aufruf (nicht nur den anwendenden)", () => {
  const sitzung = (raum) => ({ rolle: "leitung", bestand: raum });
  it("gleichzeitige Aufrufe nach einer Wiederherstellung: alle 503 mit kurzer Wartezeit, keiner „ja“", async () => {
    an();
    const raum = neuerRaum();
    await wiederhergestellt(raum);
    const r = await Promise.all(Array.from({ length: 6 }, () => L.sitzungsRaumTor(laden(), sitzung(raum))));
    for (const [i, a] of r.entries()) {
      expect(a, `Aufruf ${i}`).toBeInstanceOf(Response);
      expect(a.status, `Aufruf ${i}`).toBe(503);
      expect(a.headers.get("retry-after"), `Aufruf ${i}`).toBe("2");
    }
    /* Die Löschung wurde angewandt (die Ablage trägt die Anonymisierung wieder). */
    expect((await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0].personen.find((p) => p.id === "m1").anonym).toBe(true);
  });

  it("der Aufruf nach dem Anwenden ist frei (Sofortversuch gelingt, kein zusätzliches Sperrfenster)", async () => {
    an();
    const raum = neuerRaum();
    await wiederhergestellt(raum);
    expect((await L.sitzungsRaumTor(laden(), sitzung(raum)))?.status).toBe(503);   // der anwendende Aufruf
    expect(await L.sitzungsRaumTor(laden(), sitzung(raum))).toBeNull();
    expect(await L.sitzungsRaumTor(laden(), sitzung(raum))).toBeNull();
  });

  it("gleichzeitig, zwei Räume (einer wird angewandt, einer ist frei): keine gegenseitige Wirkung (Mandantentrennung)", async () => {
    an();
    const a = neuerRaum(), b = neuerRaum();
    await B.bestandSchreiben(laden(), b, bestand(false), { durch: "Pruefung" });
    expect(await L.sitzungsRaumTor(laden(), sitzung(b))).toBeNull();
    await wiederhergestellt(a);
    const r = await Promise.all([sitzung(a), sitzung(b), sitzung(a), sitzung(b)].map((s) => L.sitzungsRaumTor(laden(), s)));
    expect(r.map((x) => x?.status ?? null)).toEqual([503, null, 503, null]);
  });

  it("Schalter aus: kein Fenster, kein Lesen (Vorgabe unverändert)", async () => {
    an();
    const raum = neuerRaum();
    await wiederhergestellt(raum);
    expect((await L.sitzungsRaumTor(laden(), sitzung(raum)))?.status).toBe(503);
    aus();
    expect(await L.sitzungsRaumTor(laden(), sitzung(raum))).toBeNull();
  });
});

/* ------------------------------------------------------------------ Opus-Review A1/A2 ----------------------------- */
describe("Opus-Review A2: eine neue Löschung setzt nie die Stand-Marke eines Raums, der keine hat (vorbestehend seit S-4)", () => {
  const standLesen = (raum) => laden().get(L.LOESCHBUCH_STAND(raum), { type: "json" });
  const anonym = async (raum, id) => (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0].personen.find((p) => p.id === id).anonym === true;
  it("Wiederherstellung ohne Marke, dann eine zweite Löschung vor der ersten Freigabe: die Marke fehlt weiter, die erste Löschung wird angewandt", async () => {
    an();
    const raum = neuerRaum();
    await wiederhergestellt(raum);                                    // Buch kennt m1, Ablage trägt den alten Stand, Marke fehlt
    expect(await standLesen(raum)).toBeNull();
    expect((await L.loeschungenVermerken(laden(), [{ art: "loeschlauf", raum, mandantId: "m-a", tag: "2026-12-01" }])).geschrieben).toBe(true);
    expect(await standLesen(raum), "keine Marke „vollständig angewandt“ ohne vorherige Prüfung").toBeNull();
    const t = await L.sitzungsRaumTor(laden(), { rolle: "leitung", bestand: raum });
    expect(t?.status, "die erste Freigabe wendet an").toBe(503);
    expect(await anonym(raum, "m1"), "m1 ist anonymisiert, nicht wieder ausgeliefert").toBe(true);
    expect(await L.sitzungsRaumTor(laden(), { rolle: "leitung", bestand: raum })).toBeNull();
  });
  it("Marke vorhanden und passend: sie wird hochgezählt (Verhalten unverändert); vorhanden und unpassend: sie bleibt", async () => {
    an();
    const raum = neuerRaum();
    await B.bestandSchreiben(laden(), raum, bestand(false), { durch: "Pruefung" });
    expect(await L.sitzungsRaumTor(laden(), { rolle: "leitung", bestand: raum })).toBeNull();      // legt die Marke an (Buch ohne Einträge des Raums)
    const m0 = await standLesen(raum);
    expect(m0).toMatchObject({ n: 0 });
    expect((await L.loeschungenVermerken(laden(), [{ art: "loeschlauf", raum, mandantId: "m-a", tag: "2026-12-02" }])).geschrieben).toBe(true);
    expect(await standLesen(raum)).toMatchObject({ n: 1 });
    /* unpassend: die Marke steht hinter dem Buch (Ablage zurückgelegt): bleibt, die nächste Freigabe wendet an */
    await laden().setJSON(L.LOESCHBUCH_STAND(raum), { id: (await standLesen(raum)).id, n: 0 });
    expect((await L.loeschungenVermerken(laden(), [{ art: "loeschlauf", raum, mandantId: "m-a", tag: "2026-12-03" }])).geschrieben).toBe(true);
    expect(await standLesen(raum)).toMatchObject({ n: 0 });
  });
});

describe("Opus-Review A1: Nachzügler mit neuerem Buchstand dürfen nach dem Warten nicht „frei“ bekommen", () => {
  const person2 = (id, an) => person(id, "mitarbeiter", an);
  const best2 = (anonymIds) => ({ version: 9, stand: 1, session: null, mandanten: [{
    id: "m-a", name: "Testbetrieb Geheimname", status: "aktiv", tarif: "pro", einheiten: [{ id: "e1", name: "WB1" }], standorte: [],
    dienstarten: [{ id: "F", name: "F", start: "06:00", ende: "14:00" }], abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [],
    abwesenheiten: [], personen: [person("l", "leitung"), person2("m1", anonymIds.includes("m1")), person2("m2", anonymIds.includes("m2"))] }] });
  const anonymIds = async (raum) => (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0].personen.filter((p) => p.anonym === true).map((p) => p.id).sort();
  const gesetzt = (p) => Promise.race([p.then(() => true), new Promise((ok) => setTimeout(() => ok(false), 250))]);

  /** Ein Store, dessen Lesen der Stand-Marke (nach dem Lesen) warten kann: der Abgleich des ersten Aufrufs bleibt dort stehen. */
  const toreStore = () => {
    const tor = { an: true, erreicht: false, frei: null };
    const bereit = new Promise((ok) => { tor.frei = ok; });
    const store = new Proxy(laden(), { get: (t, k) => {
      if (k === "get") return async (key, ...rest) => {
        const v = await t.get(key, ...rest);
        if (tor.an && String(key).startsWith("loeschbuch:stand:")) { tor.erreicht = true; await bereit; }
        return v;
      };
      const v = Reflect.get(t, k);
      return typeof v === "function" ? v.bind(t) : v;
    } });
    return { store, tor };
  };
  const warteBis = async (f) => { for (let i = 0; i < 200 && !f(); i++) await new Promise((ok) => setTimeout(ok, 10)); expect(f()).toBe(true); };

  it("Buchwechsel während des laufenden Abgleichs: alle Nachzügler warten auf den Lauf, jeder bekommt 503, keiner „frei“; beide Löschungen sind danach angewandt", async () => {
    an();
    const raum = neuerRaum();
    await B.bestandSchreiben(laden(), raum, best2(["m1", "m2"]), { durch: "Pruefung" });
    expect((await L.loeschungenVermerken(laden(), [{ art: "person", raum, mandantId: "m-a", personId: "m1" }])).geschrieben).toBe(true);
    await B.bestandSchreiben(laden(), raum, best2([]), { durch: "Pruefung" });        // Wiederherstellung: alter Stand
    await laden().delete(L.LOESCHBUCH_STAND(raum));
    const { store, tor } = toreStore();
    const s = { rolle: "leitung", bestand: raum };
    const erster = L.sitzungsRaumTor(store, s);                                       // Buchstand 1, steht an der Marke
    await warteBis(() => tor.erreicht);
    expect((await L.loeschungenVermerken(laden(), [{ art: "person", raum, mandantId: "m-a", personId: "m2" }])).geschrieben).toBe(true);   // Buchstand 2
    const nachzuegler = Array.from({ length: 5 }, () => L.sitzungsRaumTor(laden(), s));
    expect(await gesetzt(Promise.race(nachzuegler)), "die Nachzügler warten auf den laufenden Abgleich (kein paralleles Anwenden)").toBe(false);
    tor.an = false; tor.frei();
    const r = await Promise.all([erster, ...nachzuegler]);
    for (const [i, a] of r.entries()) expect(a?.status ?? "frei", `Aufruf ${i}`).toBe(503);
    expect(await anonymIds(raum), "m1 (Buchstand 1) und m2 (Buchstand 2) angewandt").toEqual(["m1", "m2"]);
    expect(await L.sitzungsRaumTor(laden(), s), "danach frei").toBeNull();
  });

  it("nach dem Warten tritt jeder Nachzügler dem NEUEN Lauf bei oder wartet erneut (kein Aufruf startet ungeprüft einen eigenen)", async () => {
    an();
    const raum = neuerRaum();
    await B.bestandSchreiben(laden(), raum, best2(["m1", "m2"]), { durch: "Pruefung" });
    expect((await L.loeschungenVermerken(laden(), [{ art: "person", raum, mandantId: "m-a", personId: "m1" }])).geschrieben).toBe(true);
    await B.bestandSchreiben(laden(), raum, best2([]), { durch: "Pruefung" });
    await laden().delete(L.LOESCHBUCH_STAND(raum));
    const { store, tor } = toreStore();
    const s = { rolle: "leitung", bestand: raum };
    const erster = L.sitzungsRaumTor(store, s);
    await warteBis(() => tor.erreicht);
    expect((await L.loeschungenVermerken(laden(), [{ art: "person", raum, mandantId: "m-a", personId: "m2" }])).geschrieben).toBe(true);
    const viele = Array.from({ length: 40 }, () => L.sitzungsRaumTor(laden(), s));
    tor.an = false; tor.frei();
    const r = await Promise.all([erster, ...viele]);
    expect(r.filter((a) => !a).length, "keiner frei").toBe(0);
    expect(r.every((a) => a.status === 503)).toBe(true);
  });
});

describe("Opus-Review A3: import liest den Bestand nach dem geprüften Tor neu (nicht den vor dem Tor gelesenen)", () => {
  it("Schalter an: zwei Lesevorgänge (Lader vor dem Tor, danach neu); Schalter aus: wie bisher genau einer", async () => {
    const raum = neuerRaum();
    await B.bestandSchreiben(laden(), raum, bestand(false), { durch: "Pruefung" });
    const token = await sitz(raum, "leitung", "l");
    an(); await wege().import(token); aus();   // Marke anlegen (die erste Freigabe liest selbst beim Anwenden)
    const zaehle = async (an_) => {
      (an_ ? an : aus)();
      const spion = vi.spyOn(B, "bestandLesenStreng");
      try {
        const r = await wege().import(token);
        expect(r.status, r.roh).not.toBe(503);
        expect(r.status, r.roh).not.toBe(401);
        return spion.mock.calls.filter((c) => c[1] === raum).length;
      } finally { spion.mockRestore(); aus(); }
    };
    expect(await zaehle(false), "Schalter aus: unverändert ein Lesen").toBe(1);
    expect(await zaehle(true), "Schalter an: nach dem Tor neu gelesen").toBe(2);
  });
  it("die Reihenfolge im Quelltext: Sitzung, Tor, dann das erneute Lesen, dann erst Rolle und Mandant", async () => {
    const q = (await readFile(path.join(process.cwd(), "server/funktionen/import.mjs"), "utf8")).replace(/\/\*[\s\S]*?\*\//g, "");
    const iTor = q.search(/sitzungsRaumTor\(/), iNeu = q.search(/bestandLesenStreng\(store, s0\.bestand\)/), iEig = q.search(/eigenerMandant\(bestand, s\)/);
    expect(iTor).toBeGreaterThan(-1);
    expect(iNeu).toBeGreaterThan(iTor);
    expect(iEig).toBeGreaterThan(iNeu);
  });
});

describe("BE-E7b: das Löschbuch bleibt unverändert, wenn das Tor fragt", () => {
  it("frei, gesperrt (Raum gelöscht), anwendend und Betreiber: die Datei ist danach bitgleich", async () => {
    an();
    const frei = neuerRaum(), weg = neuerRaum(), rest = neuerRaum();
    await B.bestandSchreiben(laden(), frei, bestand(false), { durch: "Pruefung" });
    await B.bestandSchreiben(laden(), weg, bestand(false), { durch: "Pruefung" });
    expect((await L.loeschungenVermerken(laden(), [{ art: "raum", raum: weg }])).geschrieben).toBe(true);
    await wiederhergestellt(rest);
    const vorher = await readFile(buchPfad());
    expect(await L.sitzungsRaumTor(laden(), { rolle: "leitung", bestand: frei })).toBeNull();
    expect((await L.sitzungsRaumTor(laden(), { rolle: "leitung", bestand: weg }))?.status).toBe(503);
    expect((await L.sitzungsRaumTor(laden(), { rolle: "leitung", bestand: rest }))?.status).toBe(503);   // wendet an
    expect(await L.sitzungsRaumTor(laden(), { rolle: "betreiber", bestand: weg })).toBeNull();
    expect((await L.sitzungsRaumTor(laden(), null))?.status).toBe(503);
    const nachher = await readFile(buchPfad());
    expect(nachher.equals(vorher)).toBe(true);
  });
});

describe("BE-E7b fail-closed: Löschbuch beschädigt oder fehlend, Ablage nicht lesbar", () => {
  let token, raum, sicher;
  beforeAll(async () => {
    raum = neuerRaum();
    await B.bestandSchreiben(laden(), raum, bestand(false), { durch: "Pruefung" });
    token = await sitz(raum, "leitung", "l");
    aus();
    sicher = {};
    for (const [n, w] of Object.entries(wege())) {
      const r = await w(token);
      expect(r.status, `${n} Grundlinie`).not.toBe(503);
      expect(r.status, `${n} Grundlinie`).not.toBe(401);
      sicher[n] = r.status;
    }
    /* Ein gültiges Buch mit einem Eintrag für einen anderen Raum: das Tor fragt den Stand des eigenen Raums. */
    expect((await L.loeschungenVermerken(laden(), [{ art: "raum", raum: neuerRaum() }])).geschrieben).toBe(true);
    an();
    for (const [n, w] of Object.entries(wege())) expect((await w(token)).status, `${n}: gültiges Buch, freier Raum`).toBe(sicher[n]);
    aus();
  });

  const alleSagenAb = async (grund) => {
    an();
    try {
      for (const [n, w] of Object.entries(wege())) {
        const r = await w(token);
        expect(r.status, `${grund}: ${n}: ${r.roh}`).toBe(503);
        expect(r.code, `${grund}: ${n}`).toBe("LOESCHBUCH");
        expect(r.roh, `${grund}: ${n}: kein Betriebsname`).not.toContain("Geheimname");
      }
    } finally { aus(); }
  };
  it("Buch nicht lesbar (beschädigt): alle elf Wege 503 LOESCHBUCH; nach der Rückführung des Buchs wieder frei", async () => {
    const gut = await readFile(buchPfad());
    try {
      await writeFile(buchPfad(), "{ kaputt");
      L.loeschbuchVergessen();
      await alleSagenAb("beschädigt");
    } finally {
      await writeFile(buchPfad(), gut);
      L.loeschbuchVergessen();
    }
    an();
    try { for (const [n, w] of Object.entries(wege())) expect((await w(token)).status, `${n}: Buch zurückgeführt`).toBe(sicher[n]); } finally { aus(); }
  });
  it("Buch fehlt (Zustand ohne Buch, Ablage kennt den Stand): alle elf Wege 503 LOESCHBUCH", async () => {
    const gut = await readFile(buchPfad());
    try {
      await rm(buchPfad());
      L.loeschbuchVergessen();
      await alleSagenAb("fehlt");
    } finally {
      await writeFile(buchPfad(), gut);
      L.loeschbuchVergessen();
    }
  });
  it("älteres, gekürztes Buch im Zustand (Rücksprung): der Raum bleibt gesperrt, alle elf Wege 503; mit dem aktuellen Buch wieder frei", async () => {
    const r3 = neuerRaum();
    await B.bestandSchreiben(laden(), r3, bestand(false), { durch: "Pruefung" });
    const t3 = await sitz(r3, "leitung", "l");
    aus();
    expect((await L.loeschungenVermerken(laden(), [{ art: "person", raum: r3, mandantId: "m-a", personId: "m1" }])).geschrieben).toBe(true);
    const aelter = await readFile(buchPfad());
    expect((await L.loeschungenVermerken(laden(), [{ art: "loeschlauf", raum: r3, mandantId: "m-a", tag: "2026-12-01" }])).geschrieben).toBe(true);
    const aktuell = await readFile(buchPfad());
    expect(aktuell.equals(aelter)).toBe(false);
    an();
    try {
      /* Ohne Marke wendet die erste Freigabe an (503 „neu“) und legt die Marke auf das aktuelle Buch; danach ist der Raum frei (A2). */
      expect((await L.sitzungsRaumTor(laden(), { rolle: "leitung", bestand: r3 }))?.status).toBe(503);
      expect(await L.sitzungsRaumTor(laden(), { rolle: "leitung", bestand: r3 })).toBeNull();
      await writeFile(buchPfad(), aelter);
      L.loeschbuchVergessen();
      const t = await L.sitzungsRaumTor(laden(), { rolle: "leitung", bestand: r3 });
      expect(t?.status, "gekürztes Buch").toBe(503);
      for (const [n, w] of Object.entries(wege())) {
        const r = await w(t3);
        expect(r.status, `${n}: ${r.roh}`).toBe(503);
        expect(r.code, n).toBe("LOESCHBUCH");
      }
      await writeFile(buchPfad(), aktuell);
      L.loeschbuchVergessen();
      expect(await L.sitzungsRaumTor(laden(), { rolle: "leitung", bestand: r3 })).toBeNull();
    } finally { await writeFile(buchPfad(), aktuell); L.loeschbuchVergessen(); aus(); }
  });
  it("Anwenden scheitert (Stand lässt sich nicht schreiben): 503, nie „frei“; nach der Behebung ist der Raum frei und bereinigt", async () => {
    an();
    const r2 = neuerRaum();
    await wiederhergestellt(r2);
    const echt = laden();
    let ausfall = true;
    const store = new Proxy(echt, { get: (t, k) => {
      if (k === "setJSON") return async (key, ...rest) => {
        if (ausfall && String(key).startsWith("loeschbuch:stand:")) throw new Error("EIO");
        return t.setJSON(key, ...rest);
      };
      const v = Reflect.get(t, k);
      return typeof v === "function" ? v.bind(t) : v;
    } });
    const s = { rolle: "leitung", bestand: r2 };
    for (let i = 0; i < 2; i++) {
      const a = await L.sitzungsRaumTor(store, s);
      expect(a?.status, `Versuch ${i + 1} mit Schreibfehler`).toBe(503);
      expect(a?.headers.get("retry-after"), "nicht „neu“: lange Wartezeit").toBe("300");
    }
    ausfall = false;
    /* Die Löschung ist beim ersten Versuch schon in den Bestand geschrieben (nur die Stand-Marke scheiterte): nach der Behebung ist der Raum frei. */
    expect(await L.sitzungsRaumTor(store, s)).toBeNull();
    expect((await B.bestandLesenStreng(laden(), r2)).bestand.mandanten[0].personen.find((p) => p.id === "m1").anonym).toBe(true);
  });
  it("Ablage wirft beim Prüfen (Lesefehler): 503, nie „frei“ und keine Ausnahme nach außen", async () => {
    an();
    const kaputt = new Proxy({}, { get: () => async () => { throw new Error("EIO"); } });
    const t = await L.sitzungsRaumTor(kaputt, { rolle: "leitung", bestand: raum });
    expect(t).toBeInstanceOf(Response);
    expect(t.status).toBe(503);
  });
});
