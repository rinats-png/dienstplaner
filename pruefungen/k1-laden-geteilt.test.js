/* ==========================================================================
   Laden der Oberfläche über den geteilten Stand (GET /api/bestand, server/funktionen/daten.mjs)

   - Die Antwort je Rolle ist die Sicht dieser Rolle auf den gespeicherten Stand (wie bisher gerechnet: strenges Lesen,
     bestandFuerAntwort, teileVersionen), mit Stand und Versionen; Beschäftigte sehen fremde Ist-Zeiten weiter nicht.
   - Jeder Schreibvorgang ist beim nächsten Laden sichtbar (kein veralteter Stand), auch an der Anwendung vorbei.
   - Schichtbeginn: viele Beschäftigte laden zugleich, ohne Absage — der Bestand wird geteilt gelesen, die einzelne Anfrage
     belegt nur den Anteil für ihre Antwort. Ohne bekannte Antwortgröße gilt der Anteil des ganzen Raums wie bisher.
   - Lesebremse: Rollen mit Teilsicht zählen in ihrer eigenen Raumgrenze nach der Größe ihrer Antwort; der ganze Bestand
     (Leitung, Planung) behält seine Grenze. Der Anteil einer einzelnen Person bleibt, wie er war.
   - Bausteine: lesenGrenze mit Betriebsgröße, lesekostenAntwort, leichte Reihe, Größenmeldung des Antwortpuffers.
   Feste Uhr; nur synthetische Daten.
   Aufruf: npx vitest run pruefungen/k1-laden-geteilt.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000", RAUM = "k1laden";
const MB = 1024 * 1024;
let wurzel, laden, daten, B, L, S, R, T, G, P, sitzungAnlegen, nr = 0;
const TOKEN = {};
const MA = Array.from({ length: 60 }, (_, i) => `ma${String(i + 1).padStart(2, "0")}`);

const anfrage = async (pfad, { methode = "GET", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.61.${Math.floor(nr / 250)}.${nr % 250}`, authorization: `Bearer ${token}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text(); let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, bytes: Buffer.byteLength(text), d };
};
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
function bestand() {
  const personen = [person("el", "leitung"), person("ep", "planer"), person("es", "subplaner"), person("eb", "betriebsrat"), ...MA.map((id) => person(id, "mitarbeiter"))];
  const abweichungen = {}, erfassung = {};
  for (let t = 0; t < 330; t++) {
    const tag = new Date(Date.UTC(2026, 0, 1 + t)).toISOString().slice(0, 10);
    for (const id of MA) {
      abweichungen[`${id}|${tag}`] = ["F", "S", "N"][(t + id.length) % 3];
      erfassung[`${id}|${tag}`] = { start: "06:00", ende: "14:00", pause: 30, notiz: "synthetisch synthetisch" };
    }
  }
  return { version: 9, stand: 1, session: null, mandanten: [{ id: "m-k", name: "m-k", status: "aktiv", tarif: "pro",
    einheiten: [{ id: "e1" }], standorte: [], dienstarten: [{ id: "F", name: "F", start: "06:00", ende: "14:00" }, { id: "S", name: "S", start: "14:00", ende: "22:00" }, { id: "N", name: "N", start: "22:00", ende: "06:00" }],
    personen, abweichungen, erfassung, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [] }] };
}
const sitzung = (rolle, id) => ({ bestand: RAUM, name: `S ${id}`, rolle, person: id, betrieb: 0, mandantId: "m-k", einheit: rolle === "leitung" ? null : "e1" });
const heapAttrappe = (genutzt = 10 * MB) => () => ({ heap_size_limit: 100 * MB, used_heap_size: genutzt });
let VORGABE, GRENZEN0;

beforeAll(async () => {
  vi.useFakeTimers({ now: new Date("2026-11-20T09:00:00.000Z"), toFake: ["Date"] });
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-k1-laden-"));
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789", CENTRIC_TEILSPEICHERUNG: "true" });
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  S = await import("../server/lib/schutz.mjs");
  GRENZEN0 = { ...S.GRENZEN };
  for (const art of Object.keys(S.GRENZEN)) S.GRENZEN[art] = { ...S.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  L = await import("../server/lib/lesegrenze.mjs");
  R = await import("../server/lib/rechte.mjs");
  T = await import("../server/lib/teilweg.mjs");
  G = await import("../server/lib/gestalt.mjs");
  P = await import("../server/lib/antwortpuffer.mjs");
  VORGABE = { ...L.LESEGRENZE };
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  await B.bestandSchreiben(laden(), RAUM, bestand(), { durch: "Prüfung" });
  for (const [rolle, id] of [["leitung", "el"], ["planer", "ep"], ["subplaner", "es"], ["betriebsrat", "eb"], ...MA.map((id) => ["mitarbeiter", id])])
    TOKEN[id] = (await sitzungAnlegen(sitzung(rolle, id), 3600 * 1000)).token;
}, 120000);
afterEach(() => { L.lesegrenzeZuruecksetzen(); Object.assign(L.LESEGRENZE, VORGABE); for (const art of Object.keys(S.GRENZEN)) S.GRENZEN[art] = { ...GRENZEN0[art], versuche: 100000 }; });
afterAll(async () => { vi.useRealTimers(); if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

describe("Antwort = Sicht der Rolle auf den gespeicherten Stand", () => {
  it("der Raum ist groß genug für den gepufferten Weg", async () => {
    expect(await L.raumGroesse(laden(), RAUM)).toBeGreaterThan(P.ANTWORTPUFFER.abBytes);
  });

  for (const [rolle, id] of [["leitung", "el"], ["planer", "ep"], ["subplaner", "es"], ["betriebsrat", "eb"], ["mitarbeiter", "ma07"]]) {
    it(`${rolle}: Bestand, Stand und Versionen wie aus dem strengen Lesen gerechnet — auch beim wiederholten Laden`, async () => {
      const streng = await B.bestandLesenStreng(laden(), RAUM);
      const s = { ...sitzung(rolle, id) };
      const sicht = R.bestandFuerAntwort(G.personenAngleichen(streng.bestand), s);
      for (let i = 0; i < 3; i++) {
        const a = await anfrage("/api/bestand", { token: TOKEN[id] });
        expect(a.status).toBe(200);
        expect(a.d.etag).toBe(streng.stand);
        expect(a.d.rolle).toBe(rolle);
        expect(JSON.stringify(a.d.bestand)).toBe(JSON.stringify(sicht));
        if (rolle !== "betriebsrat") expect(a.d.teile).toEqual({
          format: T.TEILWEG_FORMAT, epoche: streng.epoche, versionen: T.teileVersionen(sicht, "m-k"),
          ...(T.erlaubteEintragFelder().length ? { eintraege: [...T.erlaubteEintragFelder()] } : {}),
          ...(T.ANHANG_ROLLEN.includes(rolle) ? { anhaengen: [...T.ANHANG_FELDER] } : {}),
        });
        else expect(a.d.teile).toBe(undefined);
      }
    });
  }

  it("Beschäftigte: nur eigene Ist-Zeiten, kleinere Antwort als die Leitung", async () => {
    const m = await anfrage("/api/bestand", { token: TOKEN.ma03 });
    const l = await anfrage("/api/bestand", { token: TOKEN.el });
    expect(Object.keys(m.d.bestand.mandanten[0].erfassung).every((k) => k.startsWith("ma03|"))).toBe(true);
    expect(Object.keys(m.d.bestand.mandanten[0].erfassung).length).toBe(330);
    expect(m.bytes).toBeLessThan(l.bytes / 2);
  });
});

describe("kein veralteter Stand", () => {
  it("ein Antrag über den Teilweg, ein Schreiben am Handler vorbei: beim nächsten Laden sichtbar, für jede Rolle", async () => {
    const g = await anfrage("/api/bestand", { token: TOKEN.ma10 });
    const neu = { id: "r-ma10-1", personId: "ma10", status: "offen", erstellt: "20.11.2026, 10:00:00", antwort: "", typ: "abwesenheit", art: "urlaub",
      von: "2026-12-10", bis: "2026-12-12", notiz: "" };
    const p = await anfrage("/api/bestand/teile", { methode: "POST", token: TOKEN.ma10, rumpf: { format: 1, epoche: g.d.teile.epoche, anfrage: "k1ladenanfrage01",
      kern: { anfragen: { basis: g.d.teile.versionen["kern:anfragen"], wert: [neu, ...(g.d.bestand.mandanten[0].anfragen || [])] } } } });
    expect(p.status, JSON.stringify(p.d).slice(0, 300)).toBe(200);
    const nachM = await anfrage("/api/bestand", { token: TOKEN.ma10 });
    const nachL = await anfrage("/api/bestand", { token: TOKEN.el });
    expect(nachM.d.etag).not.toBe(g.d.etag);
    expect(nachM.d.bestand.mandanten[0].anfragen.map((a) => a.id)).toContain("r-ma10-1");
    expect(nachL.d.bestand.mandanten[0].anfragen.map((a) => a.id)).toContain("r-ma10-1");
    expect(nachM.d.teile.versionen["kern:anfragen"]).not.toBe(g.d.teile.versionen["kern:anfragen"]);
    /* Am Handler vorbei (anderer Schreibweg desselben Prozesses, Werkzeug): */
    const streng = await B.bestandLesenStreng(laden(), RAUM);
    const b = JSON.parse(JSON.stringify(streng.bestand));
    b.mandanten[0].abweichungen["ma10|2026-11-25"] = "N";
    expect((await B.bestandSchreiben(laden(), RAUM, b, { durch: "Werkzeug", erwarteterStand: streng.stand })).ok).toBe(true);
    const danach = await anfrage("/api/bestand", { token: TOKEN.ma11 });
    expect(danach.d.bestand.mandanten[0].abweichungen["ma10|2026-11-25"]).toBe("N");
    expect(danach.d.etag).toBe((await B.bestandLesenStreng(laden(), RAUM)).stand);
  });
});

describe("Schichtbeginn", () => {
  it("sechzig Beschäftigte laden zugleich: keine Absage, jede Antwort die eigene Sicht", async () => {
    L.LESEGRENZE.heap = heapAttrappe();
    expect((await anfrage("/api/bestand", { token: TOKEN.ma01 })).status).toBe(200);   // Antwortgröße der Rolle ist danach bekannt
    const l = await Promise.all(MA.map((id) => anfrage("/api/bestand", { token: TOKEN[id] })));
    expect(l.map((a) => a.status).filter((x) => x !== 200)).toEqual([]);
    l.forEach((a, i) => {
      expect(a.d.person).toBe(MA[i]);
      expect(Object.keys(a.d.bestand.mandanten[0].erfassung).every((k) => k.startsWith(`${MA[i]}|`))).toBe(true);
    });
    expect(L.lesegrenzeStand()).toEqual({ laufend: 0, belegt: 0, wartend: 0 });
  });

  it("die Leitung daneben: ihr Anteil richtet sich nach ihrer (großen) Antwort, nie über dem des ganzen Raums", async () => {
    L.LESEGRENZE.heap = heapAttrappe();
    const eins = await anfrage("/api/bestand", { token: TOKEN.el });
    const l = await Promise.all([anfrage("/api/bestand", { token: TOKEN.el }), anfrage("/api/bestand", { token: TOKEN.ep }), ...MA.slice(0, 20).map((id) => anfrage("/api/bestand", { token: TOKEN[id] }))]);
    expect(eins.status).toBe(200);
    expect(l.map((a) => a.status).filter((x) => x !== 200)).toEqual([]);
  });
});

describe("Lesebremse je Raum: Teilsicht zählt für sich", () => {
  it("die Grenze des ganzen Bestands gilt für die Leitung weiter; Beschäftigte verbrauchen sie nicht und umgekehrt; je Person unverändert", async () => {
    vi.setSystemTime(new Date("2026-11-20T09:10:00.000Z"));
    try {
      expect((await anfrage("/api/bestand", { token: TOKEN.ma20 })).status).toBe(200);   // Größe der Teilsicht bekannt
      vi.setSystemTime(new Date("2026-11-20T09:20:00.000Z"));                            // neues Zählfenster
      S.GRENZEN.lesen = { ...S.GRENZEN.lesen, versuche: 4 };
      const beschaeftigte = [];
      for (const id of MA.slice(20, 40)) beschaeftigte.push((await anfrage("/api/bestand", { token: TOKEN[id] })).status);
      expect(beschaeftigte.filter((x) => x !== 200)).toEqual([]);                        // zwanzig Abrufe: über 4, unter 3 je Person × Betriebsgröße
      const leitung = [];
      for (const id of ["el", "ep", "el", "ep", "el"]) leitung.push((await anfrage("/api/bestand", { token: TOKEN[id] })).status);
      expect(leitung).toEqual([200, 200, 200, 200, 429]);                                // die Grenze des ganzen Bestands: 4
      expect((await anfrage("/api/bestand", { token: TOKEN.ma41 })).status).toBe(200);   // gesperrt ist nur die Grenze des ganzen Bestands
      /* Der Anteil einer Person bleibt an der Grenze des ganzen Raums (die Hälfte von 4): der dritte Abruf derselben Person wird gebremst. */
      expect((await anfrage("/api/bestand", { token: TOKEN.ma42 })).status).toBe(200);
      expect((await anfrage("/api/bestand", { token: TOKEN.ma42 })).status).toBe(200);
      expect((await anfrage("/api/bestand", { token: TOKEN.ma42 })).status).toBe(429);
    } finally { vi.setSystemTime(new Date("2026-11-20T09:00:00.000Z")); }
  });
});

describe("Bausteine", () => {
  it("lesenGrenze: Betriebsgröße hebt nur die Obergrenze der Zahl, nie die Bytegrenze; ohne Angabe wie bisher", () => {
    const fest = GRENZEN0.lesen.versuche;
    S.GRENZEN.lesen = { ...GRENZEN0.lesen };
    expect(S.lesenGrenze(1000)).toBe(fest);
    expect(S.lesenGrenze(1000, 200)).toBe(Math.max(fest, 200 * S.LESEN_JE_PERSON));
    expect(S.lesenGrenze(1000, 10)).toBe(fest);
    expect(S.lesenGrenze(1000, 100000)).toBe(S.LESEN_HOECHSTENS);
    expect(S.LESEN_HOECHSTENS).toBeLessThan(S.LOKAL_ZEITEN_MAX);
    expect(S.lesenGrenze(12 * MB, 200)).toBe(S.lesenGrenze(12 * MB));                    // Bytegrenze bleibt
    expect(S.lesenGrenze(undefined, 200)).toBe(S.lesenGrenze(undefined));                // unbekannte Größe: streng
    for (const p of [0, -5, NaN, "viele", null]) expect(S.lesenGrenze(1000, p)).toBe(fest);
    expect(S.lesenAnteilGrenze(12 * MB)).toBe(Math.max(1, Math.floor(S.lesenGrenze(12 * MB) / 2)));
  });

  it("lesekostenAntwort: nach der Antwortgröße, mindestens die Mindestschätzung; unbekannt wie lesekosten", () => {
    expect(L.lesekostenAntwort(10 * MB)).toBe(10 * MB * L.LESEGRENZE.faktorAntwort);
    expect(L.lesekostenAntwort(1)).toBe(L.LESEGRENZE.mindest);
    for (const x of [undefined, 0, -1, NaN]) expect(L.lesekostenAntwort(x)).toBe(L.lesekosten(undefined));
    expect(L.leichtBis()).toBe(L.LESEGRENZE.mindest * 4);
  });

  it("leichte Reihe: eigene Länge und eigener Zähler je Betrieb; die übrige Reihe desselben Betriebs bleibt frei, Budget gilt für beide", async () => {
    L.LESEGRENZE.heap = heapAttrappe();
    L.LESEGRENZE.warteMs = 50;
    L.LESEGRENZE.jeBetrieb = 2;
    L.LESEGRENZE.leichtJeBetrieb = 5;
    const frei = await L.lesenBelegen(2 ** 50);
    const wartend = [];
    for (let i = 0; i < 5; i++) wartend.push(L.lesenBelegen(4 * MB, { sitzung: `l${i}`, betrieb: "b", leicht: true }).catch((e) => e));
    expect((await L.lesenBelegen(4 * MB, { sitzung: "l5", betrieb: "b", leicht: true }).catch((e) => e)).code).toBe("LESEN_BELEGT");   // sechste leichte: voll
    const schwer = [L.lesenBelegen(8 * MB, { sitzung: "s0", betrieb: "b" }).catch((e) => e), L.lesenBelegen(8 * MB, { sitzung: "s1", betrieb: "b" }).catch((e) => e)];
    expect((await L.lesenBelegen(8 * MB, { sitzung: "s2", betrieb: "b" }).catch((e) => e)).code).toBe("LESEN_BELEGT");                 // dritte übrige: voll (jeBetrieb 2)
    expect(L.lesegrenzeStand().wartend).toBe(7);
    frei();
    const alle = await Promise.all([...wartend, ...schwer]);
    expect(alle.every((f) => typeof f === "function")).toBe(true);
    alle.forEach((f) => f());
    expect(L.lesegrenzeStand()).toEqual({ laufend: 0, belegt: 0, wartend: 0 });
    /* nachrangig bleibt nachrangig: `leicht` wirkt dort nicht */
    const f2 = await L.lesenBelegen(2 ** 50);
    L.LESEGRENZE.nachrangigReiheMax = 1;
    const n1 = L.lesenBelegen(4 * MB, { sitzung: "n1", betrieb: "k", nachrangig: true, leicht: true }).catch((e) => e);
    expect((await L.lesenBelegen(4 * MB, { sitzung: "n2", betrieb: "k", nachrangig: true, leicht: true }).catch((e) => e)).code).toBe("LESEN_BELEGT");
    f2();
    const fn = await n1; if (typeof fn === "function") fn();
  });

  it("Antwortpuffer meldet die Größe der gebauten Antwort (direkt und verdichtet): Bytes des JSON-Texts", async () => {
    const wert = { text: "ä".repeat(5000), liste: Array.from({ length: 2000 }, (_, i) => ({ i, s: `Eintrag ${i}` })) };
    const soll = Buffer.byteLength(JSON.stringify(wert), "utf8");
    for (const groesse of [soll, undefined]) {
      let gemeldet = null;
      const strom = await P.jsonGepuffert(wert, "k1-raum", { konto: "k1-konto", groesse, gebaut: (n) => { gemeldet = n; } });
      const teile = [];
      for await (const t of strom) teile.push(Buffer.from(t));
      expect(Buffer.concat(teile).toString("utf8")).toBe(JSON.stringify(wert));
      expect(gemeldet).toBe(soll);
    }
    expect(P.offeneAntwortBytes()).toBe(0);
  });
});
