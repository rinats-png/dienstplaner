// POST /api/monatsabschluss (abschließen, wiederöffnen, Lohnexport, Korrektur beginnen, Korrektur freigeben) und der
// Kalender-Feed bei großem Bestand: Der Bestand liegt je Anfrage nur einmal im Speicher; passt er grundsätzlich nicht in
// den Heap, wird vor dem Lesen abgesagt (503, nichts gelesen, nichts geschrieben). Ergebnis, Rechte, Vier-Augen-Regel,
// Berechnung und Datenformat bleiben. Die Heapgrenze wird über LESEGRENZE.heap gesetzt (keine echte Speicherlast).
// Feste Uhr (nur Date), synthetische Daten, eigene temporäre Ablage.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { VERSION } from "../src/migration.js";
import { abschliessen, lohnexportBestaetigen, korrekturBeginnen } from "../server/lib/monatsabschluss.mjs";

const zaehler = vi.hoisted(() => ({ an: false, scherben: /** @type {string[]} */ ([]) }));
vi.mock("../server/lib/ablage.mjs", async (original) => {
  const m = await original();
  const huelle = (store) => new Proxy(store, { get(ziel, name) {
    const w = ziel[name];
    if (typeof w !== "function") return w;
    return (...a) => {
      if (zaehler.an && (name === "get" || name === "getWithMetadata") && String(a[0]).startsWith("scherbe:")) zaehler.scherben.push(String(a[0]));
      return w.apply(ziel, a);
    };
  } });
  return { ...m, getStore: (...a) => huelle(m.getStore(...a)) };
});

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-11-05T09:00:00Z";
const OKT = "2026-10";
const TROTZ = { trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate ohne Zeitdaten vor dem Start" };
const WER_L1 = { personId: "l1", name: "L1", rolle: "leitung" };
const ROLLEN = { l1: "leitung", l2: "leitung", a1: "mitarbeiter" };
const GEHEIM = "synthetisches-feed-geheimnis-0123456789";
let wurzel, laden, daten, kalender, B, A, FL, sitzungAnlegen, LESEGRENZE, raumGroesse, nummer = 0;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-abschlussgross-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  kalender = (await import("../server/funktionen/kalender.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ LESEGRENZE, raumGroesse } = await import("../server/lib/lesegrenze.mjs"));
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  A = await import("../src/App.jsx");
  FL = await import("../src/lib/fachlogik.js");
}, 400000);
afterAll(async () => { LESEGRENZE.heap = null; vi.useRealTimers(); if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

function betrieb() {
  const m = A.leererMandant("Gross", "pflege");
  const e1 = m.einheiten[0].id;
  const F = { ...m.dienstarten[0], mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {}, id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel" };
  m.id = "m1";
  m.bundesland = "BY";
  m.dienstarten = [F];
  m.zuschlaege = [{ id: "z-sa", art: "samstag", name: "Samstag", prozent: 10, aktiv: true }];
  m.personen = Object.keys(ROLLEN).map((id, i) => ({ ...A.zugangsPerson(ROLLEN[id], e1, i + 1), id, vorname: "V", nachname: id.toUpperCase(),
    personalnummer: `P${i + 1}`, rolle: ROLLEN[id], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e1 }],
    imSchichtdienst: false, wochenstunden: 39, geburtstag: "1985-01-01" }));
  m.abweichungen = {}; m.erfassung = {};
  for (const t of ["05", "06", "07", "08", "09", "18", "31"]) {
    m.abweichungen[`a1|2026-10-${t}`] = "F";
    m.erfassung[`a1|2026-10-${t}`] = { start: null, ende: null, bestaetigt: true, grund: "" };
  }
  for (const t of ["2026-08-05", "2026-09-07", "2026-11-02"]) {
    m.abweichungen[`a1|${t}`] = "F";
    m.erfassung[`a1|${t}`] = { start: null, ende: null, bestaetigt: true, grund: "" };
  }
  m.einstempeln = {}; m.abwesenheiten = []; m.anfragen = []; m.nachrichten = []; m.monatsabschluss = {};
  m.lohnarten = undefined;
  return m;
}
const ok = (r) => { if ("status" in r) throw new Error(`${r.code} ${r.grund}`); return r.mandant; };
const zu = (m) => ok(abschliessen(m, { monat: OKT, trotzPrueffaellen: true }, WER_L1, new Date(JETZT), "ma-v1", "2026-11-05"));
const exportiert = (m) => ok(lohnexportBestaetigen(m, { monat: OKT, ...FL.lohnexportStand(m, OKT), ...TROTZ }, WER_L1, new Date(JETZT), "le-v1"));
const korrektur = (m) => {
  const b = ok(korrekturBeginnen(m, { monat: OKT, anlass: "fehler", grund: "Samstagsdienst war nicht geleistet" }, WER_L1, new Date(JETZT), "kb-v1"));
  const { ["a1|2026-10-31"]: _a, ...abw } = b.abweichungen;
  const { ["a1|2026-10-31"]: _e, ...erf } = b.erfassung;
  void _a; void _e;
  return { ...b, abweichungen: abw, erfassung: erf };
};

/** Die fünf Aktionen: Ausgangsstand des Betriebs, wer sie ausführt, Rumpf. */
const AKTIONEN = {
  "abschliessen": { vorher: (m) => m, wer: "l1", rumpf: () => ({ aktion: "abschliessen", monat: OKT, trotzPrueffaellen: true }) },
  "wiederoeffnen": { vorher: zu, wer: "l1", rumpf: () => ({ aktion: "wiederoeffnen", monat: OKT, grund: "Synthetisch wieder geöffnet" }) },
  "lohnexport": { vorher: zu, wer: "l1", rumpf: (m) => ({ aktion: "lohnexport", monat: OKT, ...FL.lohnexportStand(m, OKT), ...TROTZ }) },
  "korrektur-beginnen": { vorher: (m) => exportiert(zu(m)), wer: "l1",
    rumpf: () => ({ aktion: "korrektur-beginnen", monat: OKT, anlass: "fehler", grund: "Synthetisch korrigiert" }) },
  "korrektur-freigeben": { vorher: (m) => korrektur(exportiert(zu(m))), wer: "l2", rumpf: () => ({ aktion: "korrektur-freigeben", monat: OKT }) },
};

async function aufbau(aktion) {
  const raum = `gross-${++nummer}`;
  const a = AKTIONEN[aktion];
  const m = a.vorher(betrieb());
  m.id = "m1";
  await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
  const p = (id) => sitzungAnlegen({ bestand: raum, name: id, rolle: ROLLEN[id], person: id, betrieb: 0, mandantId: "m1", einheit: null }, 3600000);
  return { raum, m, token: (await p(a.wer)).token };
}
async function senden(token, rumpf) {
  const r = await daten(new Request(`http://${WIRT}/api/monatsabschluss`, { method: "POST",
    headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${token}`, "x-forwarded-for": "10.14.0.1" },
    body: JSON.stringify(rumpf) }), {});
  return { ...(await r.json()), status: r.status, wartezeit: r.headers.get("retry-after") };
}
/** Freigeben zeigt erst die Differenz (409, nichts geschrieben) und gibt dann mit ihrer Prüfsumme frei. */
async function ausfuehren(aktion, t) {
  const rumpf = AKTIONEN[aktion].rumpf(t.m);
  if (aktion !== "korrektur-freigeben") return senden(t.token, rumpf);
  const vorschau = await senden(t.token, rumpf);
  expect(vorschau.differenz?.abdruck, JSON.stringify(vorschau)).toBeTruthy();
  zaehler.scherben = [];
  return senden(t.token, { ...rumpf, differenz: vorschau.differenz.abdruck });
}
const stand = (raum) => B.bestandLesen(laden(), raum);
const scherbenDes = async (raum) => (await laden().list({ prefix: `scherbe:${raum}:` })).blobs.map((b) => b.key).sort();
const mitGrenze = async (raum, faktor, arbeit) => {
  const bytes = await raumGroesse(laden(), raum);
  LESEGRENZE.heap = () => ({ heap_size_limit: Math.round(bytes * faktor), used_heap_size: 0 });
  try { return await arbeit(); } finally { LESEGRENZE.heap = null; }
};

describe("Abschlussaktionen bei großem Bestand", { timeout: 240000 }, () => {
  for (const aktion of Object.keys(AKTIONEN)) {
    it(`${aktion}: der Bestand wird nur einmal ganz gelesen (große Betriebe), das Ergebnis bleibt`, async () => {
      const t = await aufbau(aktion);
      const scherben = await scherbenDes(t.raum);
      expect(scherben.length).toBeGreaterThanOrEqual(4);
      const vorher = await stand(t.raum);
      /* Grenze bei 3 x Bestand: groß genug für einmal ganz Lesen, nicht für zweimal. */
      const r = await mitGrenze(t.raum, 3, async () => {
        zaehler.scherben = []; zaehler.an = true;
        try { return await ausfuehren(aktion, t); } finally { zaehler.an = false; }
      });
      expect(r.status, JSON.stringify(r)).toBe(200);
      /* Beim Beginnen vergleicht die Rechnung der Mitwirkenden den gespeicherten Stand des einen geänderten Monats (gespeicherterStand);
         nur dieser Monat wird ein zweites Mal gelesen, nie der ganze Bestand. */
      const erwartet = aktion === "korrektur-beginnen" ? [...scherben, `scherbe:${t.raum}:m1:${OKT}`].sort() : scherben;
      expect([...zaehler.scherben].sort()).toEqual(erwartet);
      expect((await stand(t.raum)).stand).not.toBe(vorher.stand);
    });

    it(`${aktion}: passt der Bestand nicht in den Heap, wird vor dem Lesen mit 503 abgesagt und nichts geschrieben`, async () => {
      const t = await aufbau(aktion);
      const vorher = await stand(t.raum);
      let vorschau = null;
      if (aktion === "korrektur-freigeben") vorschau = (await senden(t.token, AKTIONEN[aktion].rumpf(t.m))).differenz?.abdruck;
      const r = await mitGrenze(t.raum, 1.5, async () => {
        zaehler.scherben = []; zaehler.an = true;
        try { return await senden(t.token, { ...AKTIONEN[aktion].rumpf(t.m), ...(vorschau ? { differenz: vorschau } : {}) }); } finally { zaehler.an = false; }
      });
      expect([r.status, r.code]).toEqual([503, B.KORREKTUR_SPEICHER]);
      /* Zu groß ist eine dauerhafte Bedingung: keine Wartezeit, kein Hinweis auf spätere Versuche; kein Text zu einer
         "laufenden Korrektur" (beim Beginnen läuft noch keine). */
      expect(r.wartezeit).toBeNull();
      expect(r.fehler).toMatch(/zu groß/);
      expect(r.fehler).not.toMatch(/laufenden Korrektur/);
      expect(r.text).toMatch(/Ein neuer Versuch hilft voraussichtlich nicht/);
      expect(zaehler.scherben).toEqual([]);
      const nachher = await stand(t.raum);
      expect([nachher.stand, nachher.bestand]).toEqual([vorher.stand, vorher.bestand]);
    });
  }

  it("ein kleiner Betrieb liest wie bisher und schließt ab", async () => {
    const t = await aufbau("abschliessen");
    const r = await senden(t.token, AKTIONEN.abschliessen.rumpf());
    expect(r.status, JSON.stringify(r)).toBe(200);
    expect((await stand(t.raum)).bestand.mandanten[0].monatsabschluss[OKT]).toMatchObject({ abgeschlossen: true });
  });
});

describe("Kalender-Feed bei großem Bestand", { timeout: 120000 }, () => {
  async function feedAnlegen() {
    const raum = `feed-gross-${++nummer}`;
    const m = betrieb();
    await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
    await laden().setJSON(`feed:${createHash("sha256").update(GEHEIM).digest("hex")}`,
      { bestand: raum, mandantId: "m1", personId: "a1", seit: new Date(JETZT).toISOString() });
    return raum;
  }
  const abrufen = (ip) => kalender(new Request(`http://${WIRT}/kalender/feed/${GEHEIM}.ics`, { headers: { host: WIRT, "x-forwarded-for": ip } }), {});

  it("mit Platz im Heap kommt der Feed wie bisher", async () => {
    const raum = await feedAnlegen();
    const r = await mitGrenze(raum, 3, () => abrufen("10.15.0.1"));
    expect(r.status).toBe(200);
    expect(await r.text()).toContain("BEGIN:VCALENDAR");
  });

  it("passt der Bestand nicht in den Heap, antwortet der Feed vor dem Lesen mit 503 und Wartezeit (Widerruf bleibt aus)", async () => {
    const raum = await feedAnlegen();
    const vorher = await stand(raum);
    const r = await mitGrenze(raum, 1.5, async () => {
      zaehler.scherben = []; zaehler.an = true;
      try { return await abrufen("10.15.0.2"); } finally { zaehler.an = false; }
    });
    expect(r.status).toBe(503);
    expect(r.headers.get("retry-after")).toBeNull();      // zu groß ist dauerhaft: keine Wartezeit
    expect(zaehler.scherben).toEqual([]);
    expect((await stand(raum)).stand).toBe(vorher.stand);
    expect(await laden().get(`feed:${createHash("sha256").update(GEHEIM).digest("hex")}`, { type: "json" })).toBeTruthy();
  });
});

describe("Größe des Raums", () => {
  it("das Schreibjournal zählt zur Größe des Raums", async () => {
    const t = await aufbau("abschliessen");
    const vorher = await raumGroesse(laden(), t.raum);
    await laden().setJSON(`journal:${t.raum}`, { id: "j", fuellung: "x".repeat(20000) });
    const nachher = await raumGroesse(laden(), t.raum, Date.now() + 10 * 60 * 1000);
    expect(nachher - vorher).toBeGreaterThanOrEqual(20000);
    await laden().delete(`journal:${t.raum}`);
  });
});

describe("Rechte im Kernweg der Abschlussaktionen: klein gegen groß gleich", { timeout: 240000 }, () => {
  /* Jeder Fall wird einmal mit normaler Heapgrenze (Sitzungsprüfung liest ganz) und einmal mit enger Grenze (3 x Bestand:
     Sitzungsprüfung liest nur den Kern) ausgeführt; Antwort und Wirkung auf den Bestand müssen übereinstimmen. */
  const FAELLE = {
    "Leitung gültig": () => {},
    "Rolle Mitarbeiter": () => {},
    "im Bestand herabgestuft": (m) => { m.personen.find((p) => p.id === "l1").rolle = "mitarbeiter"; },
    "Austritt in der Vergangenheit": (m) => { m.personen.find((p) => p.id === "l1").austritt = "2026-10-01"; },
    "Person nicht im Betrieb": (m) => { m.personen = m.personen.filter((p) => p.id !== "l1"); },
    "fremde Mandanten-ID": (m) => { m.id = "m-fremd"; },
    "Person gelöscht": (m) => { m.personen = m.personen.map((p) => (p.id === "l1" ? { ...p, anonym: true, vorname: "", nachname: "" } : p)); },
  };
  async function lauf(fall, eng) {
    const raum = `rechte-${++nummer}`;
    const m = betrieb();
    m.id = "m1";
    FAELLE[fall](m);
    await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
    const ma = fall === "Rolle Mitarbeiter";
    const token = (await sitzungAnlegen({ bestand: raum, name: ma ? "a1" : "l1", rolle: ma ? "mitarbeiter" : "leitung", person: ma ? "a1" : "l1", betrieb: 0, mandantId: "m1", einheit: null }, 3600000)).token;
    const vorher = await stand(raum);
    const antwort = await (eng ? mitGrenze(raum, 3, () => senden(token, AKTIONEN.abschliessen.rumpf())) : senden(token, AKTIONEN.abschliessen.rumpf()));
    const nachher = await stand(raum);
    return { status: antwort.status, code: antwort.code ?? null, geschrieben: nachher.stand !== vorher.stand };
  }
  for (const fall of Object.keys(FAELLE)) {
    it(fall, async () => {
      const klein = await lauf(fall, false);
      const gross = await lauf(fall, true);
      expect(gross).toEqual(klein);
      if (fall === "Leitung gültig") expect(klein).toMatchObject({ status: 200, geschrieben: true });
      else expect(klein.geschrieben).toBe(false);
    });
  }
});

describe("Weitere Wege, die den ganzen Bestand lesen", { timeout: 240000 }, () => {
  const sendenPfad = (token, pfad, methode, rumpf, ip) => daten(new Request(`http://${WIRT}${pfad}`, { method: methode,
    headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${token}`, "x-forwarded-for": ip },
    ...(rumpf === undefined ? {} : { body: JSON.stringify(rumpf) }) }), {});
  const kalenderPfad = (token, pfad, methode, rumpf, ip) => kalender(new Request(`http://${WIRT}${pfad}`, { method: methode,
    headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${token}`, "x-forwarded-for": ip },
    ...(rumpf === undefined ? {} : { body: JSON.stringify(rumpf) }) }), {});
  const mit = async (faktor, raum, arbeit) => {
    zaehler.scherben = []; zaehler.an = true;
    try { return await mitGrenze(raum, faktor, arbeit); } finally { zaehler.an = false; }
  };

  it("GET /api/bestand: mit Platz 200; passt der Bestand nicht in den Heap, 503 vor dem Lesen ohne Wartezeit", async () => {
    const t = await aufbau("abschliessen");
    const ok = await mit(3, t.raum, () => sendenPfad(t.token, "/api/bestand", "GET", undefined, "10.16.0.1"));
    expect(ok.status).toBe(200);
    const nein = await mit(1.5, t.raum, () => sendenPfad(t.token, "/api/bestand", "GET", undefined, "10.16.0.2"));
    expect(nein.status).toBe(503);
    expect((await nein.json()).code).toBe(B.KORREKTUR_SPEICHER);
    expect(nein.headers.get("retry-after")).toBeNull();
    expect(zaehler.scherben).toEqual([]);
  });

  it("Kalender-Wege mit Sitzung (loeschen): mit Platz 200; zu groß: 503 vor dem Lesen ohne Wartezeit", async () => {
    const t = await aufbau("abschliessen");
    const ok = await mit(3, t.raum, () => kalenderPfad(t.token, "/kalender/loeschen", "POST", {}, "10.16.1.1"));
    expect(ok.status).toBe(200);
    const nein = await mit(1.5, t.raum, () => kalenderPfad(t.token, "/kalender/loeschen", "POST", {}, "10.16.1.2"));
    expect(nein.status).toBe(503);
    expect((await nein.json()).code).toBe(B.KORREKTUR_SPEICHER);
    expect(nein.headers.get("retry-after")).toBeNull();
    expect(zaehler.scherben).toEqual([]);
  });

  for (const [aktion, schalter] of [["klaerung-oeffnen", "CENTRIC_LOHN_KLAERUNG"], ["lohnexport-freigeben", "CENTRIC_LOHN_ZWEITE_FREIGABE"]]) {
    it(`${aktion} (mit Schalter): zu groß wird vor dem Lesen abgesagt, nichts geschrieben`, async () => {
      process.env[schalter] = "true";
      try {
        const t = await aufbau("lohnexport");
        const vorher = await stand(t.raum);
        const r = await mit(1.5, t.raum, () => senden(t.token, { aktion, monat: OKT, grund: "Synthetisch, mindestens zwanzig Zeichen lang", ...TROTZ }));
        expect([r.status, r.code]).toEqual([503, B.KORREKTUR_SPEICHER]);
        expect(r.wartezeit).toBeNull();
        expect(zaehler.scherben).toEqual([]);
        expect((await stand(t.raum)).stand).toBe(vorher.stand);
      } finally { delete process.env[schalter]; }
    });
  }

  it("mit Schalter ABSCHLUSS_SEGMENTWEISE liest der Abschluss nur Kern und Jahr und braucht die Absage nicht", async () => {
    process.env.CENTRIC_ABSCHLUSS_SEGMENTWEISE = "true";
    try {
      const t = await aufbau("abschliessen");
      const r = await mit(1.5, t.raum, () => senden(t.token, AKTIONEN.abschliessen.rumpf()));
      expect(r.status, JSON.stringify(r)).toBe(200);
      expect(zaehler.scherben.length).toBeLessThan((await scherbenDes(t.raum)).length * 2);
    } finally { delete process.env.CENTRIC_ABSCHLUSS_SEGMENTWEISE; }
  });
});
