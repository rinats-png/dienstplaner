/* ==========================================================================
   S24-12: Großkunden & Angebotsfristen (Verhaltenstests)
   Prüft:
     - 14 Kalendertage exakt ab zugangAm (vs. versandAm), inkl. DST/Schaltjahr
     - Strikt max. 1 offener Vorgang je Mandant (parallel, Dubletten-Merge, Abschluss)
     - Wiedervorlagen (Parallel-Schreibschutz, Überfällig-Grenze, Sortierung, Wiedereröffnung)
     - Weiterbetrieb ohne Sperre/Buchung vor, während und nach Fristablauf
     - Schwellenwerte 500/501 MA, 4/5 Standorte, 15+1/16+1 Planer (inkl. 2. BL & SUB)
     - QA-Raum-KPI-Isolierung & leeres faelligAm
   ========================================================================== */
// zeit-ok: Uhr fest (fake timers, nur Date).
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-12-19T10:00:00Z";
const PFEFFER = "pfeffer-s24-12-grosskunden-pruefung-0123456789abcdef";

let datenDir;
let zustandDir;
let grosskundenMod;
let grosskundenHandler;
let getStore;
let B;
let K;
let sitzungAnlegen;
let VERSION;
let betreiberToken;
let nr = 0;

function standorte(n, extra = []) {
  return [
    ...Array.from({ length: n }, (_, i) => ({ id: `st_${i}`, name: `Standort ${i + 1}`, personen: 10 })),
    ...extra,
  ];
}

function maListe(n) {
  return Array.from({ length: n }, (_, i) => ({
    id: `ma_${i}`,
    rolle: "mitarbeiter",
    status: "aktiv",
    eintritt: "2025-01-01",
  }));
}

function planerListe(n, rolle = "planer", praefix = "pl") {
  return Array.from({ length: n }, (_, i) => ({
    id: `${praefix}_${i}`,
    rolle,
    status: "aktiv",
    eintritt: "2025-01-01",
  }));
}

async function aufruf(pfad, { methode = "GET", rumpf, token = betreiberToken, origin } = {}) {
  nr += 1;
  const headers = {
    host: WIRT,
    "x-forwarded-for": `10.24.${Math.floor(nr / 250) % 250}.${nr % 250}`,
  };
  if (methode !== "GET") {
    headers.origin = origin !== undefined ? origin : `http://${WIRT}`;
    headers["content-type"] = "application/json";
  }
  if (token) headers.authorization = `Bearer ${token}`;

  const req = new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers,
    ...(methode === "GET" || rumpf === undefined ? {} : { body: JSON.stringify(rumpf) }),
  });
  const res = await grosskundenHandler(req);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, text, json };
}

async function speicherLeeren() {
  const s = getStore({ name: "centric", consistency: "strong" });
  for (const key of [
    "grosskunden:status",
    "grosskunden:vorgaenge",
    "grosskunden:preisliste",
    "grosskunden:angebote",
    "grosskunden:wiedervorlagen",
  ]) {
    await s.delete(key).catch(() => {});
  }
}

async function frischerBetreiberToken(extra = {}) {
  return (
    await sitzungAnlegen(
      {
        bestand: "haupt",
        name: "Betreiber S24-12",
        rolle: "betreiber",
        person: null,
        betrieb: 0,
        mandantId: null,
        einheit: null,
        konto: "s24-12-betreiber",
        zweifaktor: true,
        ...extra,
      },
      24 * 3600 * 1000,
    )
  ).token;
}

beforeAll(async () => {
  datenDir = await mkdtemp(path.join(tmpdir(), "centric-s24-12-"));
  zustandDir = await mkdtemp(path.join(tmpdir(), "centric-s24-12-zustand-"));
  process.env.CENTRIC_DATEN = datenDir;
  process.env.CENTRIC_ZUSTAND = zustandDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;

  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));

  ({ getStore } = await import("../server/lib/ablage.mjs"));
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  ({ VERSION } = await import("../src/migration.js"));
  grosskundenMod = await import("../server/funktionen/grosskunden.mjs");
  grosskundenHandler = grosskundenMod.default;

  const s = getStore({ name: "centric", consistency: "strong" });
  await K.kontoSchreiben(s, "s24-12-betreiber", {
    bestand: "haupt",
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    mandantId: null,
    name: "Betreiber S24-12",
    angelegt: JETZT,
  });

  await B.bestandSchreiben(
    s,
    "haupt",
    {
      version: VERSION,
      mandanten: [
        {
          id: "gk-501",
          name: "Alpha 501",
          branche: "klinik",
          tarif: "enterprise",
          preisversion: "2026-12-19",
          pakete: ["klinik"],
          standorte: standorte(2),
          personen: maListe(501),
        },
        {
          id: "gk-500",
          name: "Beta 500",
          branche: "industrie",
          tarif: "enterprise",
          preisversion: "2026-12-19",
          pakete: [],
          standorte: standorte(4),
          personen: maListe(500),
        },
      ],
    },
    { durch: "S24-12" },
  );

  betreiberToken = await frischerBetreiberToken();
}, 120000);

afterAll(async () => {
  vi.useRealTimers();
  if (datenDir) await rm(datenDir, { recursive: true, force: true });
  if (zustandDir) await rm(zustandDir, { recursive: true, force: true });
});

beforeEach(async () => {
  vi.setSystemTime(new Date(JETZT));
  await speicherLeeren();
});

describe("S24-12 Fristberechnung: 14 Kalendertage ab zugangAm vs. versandAm", () => {
  it("rechnet Kalendertage UTC-stabil über Sommer-/Winterzeit und Schaltjahre", () => {
    expect(grosskundenMod.kalendertageAddieren("2026-10-20", 14)).toBe("2026-11-03"); // CEST -> CET
    expect(grosskundenMod.kalendertageAddieren("2027-03-20", 14)).toBe("2027-04-03"); // CET -> CEST
    expect(grosskundenMod.kalendertageAddieren("2027-02-20", 14)).toBe("2027-03-06"); // Normaljahr
    expect(grosskundenMod.kalendertageAddieren("2028-02-20", 14)).toBe("2028-03-05"); // Schaltjahr
    expect(grosskundenMod.kalendertageAddieren("2026-02-30", 14)).toBeNull();
  });

  it("startet die 14-Tage-Frist niemals ab versandAm, sondern exakt ab zugangAm", () => {
    const ohneAlles = grosskundenMod.vorgangFristBerechnen({ heute: "2026-12-19" });
    expect(ohneAlles).toMatchObject({
      versandAm: null,
      zugangAm: null,
      fristTage: 14,
      fristStart: null,
      fristEnde: null,
      fristStatus: "offen_ohne_versand",
      fristAbgelaufen: false,
      weiterbetriebGarantiert: true,
      betriebsEinschraenkung: false,
      buchungAktiv: false,
    });

    const nurVersand = grosskundenMod.vorgangFristBerechnen({ versandAm: "2026-11-01", heute: "2026-12-19" });
    expect(nurVersand).toMatchObject({
      versandAm: "2026-11-01",
      zugangAm: null,
      fristStart: null,
      fristEnde: null,
      fristStatus: "wartet_auf_zugang",
      fristAbgelaufen: false,
      weiterbetriebGarantiert: true,
      betriebsEinschraenkung: false,
      buchungAktiv: false,
    });

    // Tag 0, Tag 13, Tag 14 (noch nicht abgelaufen), Tag 15 (abgelaufen)
    const amTag0 = grosskundenMod.vorgangFristBerechnen({ versandAm: "2026-12-01", zugangAm: "2026-12-10", heute: "2026-12-10" });
    const amTag13 = grosskundenMod.vorgangFristBerechnen({ versandAm: "2026-12-01", zugangAm: "2026-12-10", heute: "2026-12-23" });
    const amTag14 = grosskundenMod.vorgangFristBerechnen({ versandAm: "2026-12-01", zugangAm: "2026-12-10", heute: "2026-12-24" });
    const amTag15 = grosskundenMod.vorgangFristBerechnen({ versandAm: "2026-12-01", zugangAm: "2026-12-10", heute: "2026-12-25" });

    expect(amTag0).toMatchObject({ fristStart: "2026-12-10", fristEnde: "2026-12-24", fristStatus: "laeuft", fristAbgelaufen: false });
    expect(amTag13).toMatchObject({ fristStart: "2026-12-10", fristEnde: "2026-12-24", fristStatus: "laeuft", fristAbgelaufen: false });
    expect(amTag14).toMatchObject({ fristStart: "2026-12-10", fristEnde: "2026-12-24", fristStatus: "laeuft", fristAbgelaufen: false });
    expect(amTag15).toMatchObject({ fristStart: "2026-12-10", fristEnde: "2026-12-24", fristStatus: "abgelaufen", fristAbgelaufen: true });

    // Ungültige Datumsstrings werden verworfen, niemals falsch gerechnet
    const ungueltig = grosskundenMod.vorgangFristBerechnen({ versandAm: "2026-02-30", zugangAm: "19.12.2026", heute: "2026-12-19" });
    expect(ungueltig).toMatchObject({ versandAm: null, zugangAm: null, fristEnde: null, fristStatus: "offen_ohne_versand" });
  });

  it("validiert versandAm/zugangAm über HTTP (gleicher Tag erlaubt, rückwärts/ungültig 422, Zurücksetzen auf null)", async () => {
    const gleicherTag = await aufruf("/api/grosskunden/status", {
      methode: "POST",
      rumpf: { mandantId: "gk-501", status: "in_bearbeitung", versandAm: "2026-12-10", zugangAm: "2026-12-10" },
    });
    expect(gleicherTag.status).toBe(200);
    expect(gleicherTag.json.vorgang.fristEnde).toBe("2026-12-24");

    // versandAm nachträglich hinter bestehendes zugangAm schieben -> 422 ZUGANG_VOR_VERSAND
    const versandZuSpaet = await aufruf("/api/grosskunden/status", {
      methode: "POST",
      rumpf: { mandantId: "gk-501", status: "in_bearbeitung", versandAm: "2026-12-15" },
    });
    expect(versandZuSpaet.status).toBe(422);
    expect(versandZuSpaet.json.code).toBe("ZUGANG_VOR_VERSAND");

    // Ungültiges Kalenderdatum -> 422 DATUM_UNGUELTIG
    const badDatum = await aufruf("/api/grosskunden/status", {
      methode: "POST",
      rumpf: { mandantId: "gk-501", status: "in_bearbeitung", zugangAm: "2026-02-30" },
    });
    expect(badDatum.status).toBe(422);
    expect(badDatum.json.code).toBe("DATUM_UNGUELTIG");

    // zugangAm auf null setzen -> Frist wartet wieder auf Zugang
    const resetZugang = await aufruf("/api/grosskunden/status", {
      methode: "POST",
      rumpf: { mandantId: "gk-501", status: "in_bearbeitung", zugangAm: null },
    });
    expect(resetZugang.status).toBe(200);
    expect(resetZugang.json.vorgang).toMatchObject({
      versandAm: "2026-12-10",
      zugangAm: null,
      fristStart: null,
      fristEnde: null,
      fristStatus: "wartet_auf_zugang",
      weiterbetriebGarantiert: true,
      betriebsEinschraenkung: false,
      buchungAktiv: false,
    });
  });
});

describe("S24-12 Max. 1 offener Vorgang & Weiterbetrieb ohne Sperre", () => {
  it("führt Alt-Dubletten auf exakt 1 offenen Vorgang zusammen und schließt alle beim Abschluss", async () => {
    const s = getStore({ name: "centric", consistency: "strong" });
    await s.setJSON("grosskunden:vorgaenge", {
      items: [
        {
          id: "gkv_neu",
          key: "haupt::gk-501",
          mandantId: "gk-501",
          raum: "haupt",
          status: "in_bearbeitung",
          versandAm: "2026-12-05",
          zugangAm: "2026-12-08",
          fristTage: 14,
          fristStart: "2026-12-08",
          fristEnde: "2026-12-22",
          fristStatus: "laeuft",
          fristAbgelaufen: false,
          weiterbetriebGarantiert: true,
          betriebsEinschraenkung: false,
          buchungAktiv: false,
          version: 1,
        },
        {
          id: "gkv_dup",
          key: "haupt::gk-501",
          mandantId: "gk-501",
          raum: "haupt",
          status: "neu",
          versandAm: null,
          zugangAm: null,
          fristTage: 14,
          version: 1,
        },
      ],
    });

    const u = await aufruf("/api/grosskunden");
    expect(u.status).toBe(200);
    expect(u.json.vorgaenge.filter((v) => v.mandantId === "gk-501")).toHaveLength(1);
    expect(u.json.vorgaenge[0].id).toBe("gkv_neu");

    const gespeichert = await s.get("grosskunden:vorgaenge", { type: "json" });
    const dup = gespeichert.items.find((v) => v.id === "gkv_dup");
    expect(dup.status).toBe("abgeschlossen");
    expect(dup.abschlussGrund).toBe("zusammengefuehrt");

    // Abschluss bewahrt Fristdaten & öffnet bei erneutem GET keinen neuen Vorgang
    const ab = await aufruf("/api/grosskunden/status", {
      methode: "POST",
      rumpf: { mandantId: "gk-501", status: "abgeschlossen", notiz: "Geklärt" },
    });
    expect(ab.status).toBe(200);
    expect(ab.json.vorgang.status).toBe("abgeschlossen");
    expect(ab.json.vorgang.fristEnde).toBe("2026-12-22");

    const u2 = await aufruf("/api/grosskunden");
    expect(u2.json.vorgaenge.filter((v) => v.mandantId === "gk-501")).toHaveLength(0);

    // Explizite Wiedereröffnung erzeugt genau 1 neuen offenen Vorgang
    const neu = await aufruf("/api/grosskunden/status", {
      methode: "POST",
      rumpf: { mandantId: "gk-501", status: "in_bearbeitung" },
    });
    expect(neu.status).toBe(200);
    expect(neu.json.vorgang.id).not.toBe("gkv_neu");
    const u3 = await aufruf("/api/grosskunden");
    expect(u3.json.vorgaenge.filter((v) => v.mandantId === "gk-501")).toHaveLength(1);
  });

  it("trennt Vorgänge verschiedener Räume trotz gleicher Mandanten-ID", async () => {
    const s = getStore({ name: "centric", consistency: "strong" });
    const [a, b] = await Promise.all([
      grosskundenMod.grosskundenVorgangSicherstellen(s, { raum: "raum-a", mandantId: "m-1", heute: "2026-12-19" }),
      grosskundenMod.grosskundenVorgangSicherstellen(s, { raum: "raum-b", mandantId: "m-1", heute: "2026-12-19" }),
    ]);
    expect(a.ok && b.ok).toBe(true);
    expect(a.vorgang.id).not.toBe(b.vorgang.id);
  });

  it("garantiert Weiterbetrieb ohne Sperrung oder Bestandänderung auch 90 Tage nach Fristablauf", async () => {
    const s = getStore({ name: "centric", consistency: "strong" });
    const bestandVorher = JSON.stringify((await B.bestandLesenStreng(s, "haupt")).bestand);

    const gesetzt = await aufruf("/api/grosskunden/status", {
      methode: "POST",
      rumpf: { mandantId: "gk-501", status: "angebot_erstellt", versandAm: "2026-12-01", zugangAm: "2026-12-05" },
    });
    expect(gesetzt.status).toBe(200);
    expect(gesetzt.json.vorgang.fristEnde).toBe("2026-12-19");

    // 90 Tage nach Fristablauf
    vi.setSystemTime(new Date("2027-03-19T12:00:00Z"));
    const spaetToken = await frischerBetreiberToken();
    const u = await aufruf("/api/grosskunden", { token: spaetToken });
    expect(u.status).toBe(200);
    const h = u.json.hinweise.find((x) => x.id === "gk-501");
    expect(h).toMatchObject({
      fristStatus: "abgelaufen",
      fristAbgelaufen: true,
      weiterbetriebGarantiert: true,
      betriebsEinschraenkung: false,
      buchungAktiv: false,
    });
    expect(h.unternehmensHinweis).toMatch(/ohne Einschränkung/i);
    expect(h.unternehmensHinweis).toMatch(/keine automatische Sperrung/i);
    expect(JSON.stringify((await B.bestandLesenStreng(s, "haupt")).bestand)).toBe(bestandVorher);
  });
});

describe("S24-12 Schwellenwerte 500/501, 4/5 und 15+1/16+1", () => {
  it("erkennt exakt 500/501 aktive MA (ohne Inaktive/Ausgetretene/Ruhende/Künftige)", () => {
    const m500 = {
      id: "t-500",
      tarif: "enterprise",
      preisversion: "2026-12-19",
      standorte: standorte(1),
      personen: [
        ...maListe(500),
        { id: "x1", rolle: "mitarbeiter", status: "gesperrt" },
        { id: "x2", rolle: "mitarbeiter", status: "aktiv", zugangRuht: true },
        { id: "x3", rolle: "mitarbeiter", status: "aktiv", archiviert: true },
        { id: "x4", rolle: "mitarbeiter", status: "aktiv", anonym: true },
        { id: "x5", rolle: "mitarbeiter", status: "aktiv", austritt: "2026-12-19" },
        { id: "x6", rolle: "mitarbeiter", status: "aktiv", eintritt: "2026-12-20" },
      ],
    };
    const r500 = grosskundenMod.mandantGrenzpruefung(m500, "2026-12-19");
    expect(r500.aktiveMa).toBe(500);
    expect(r500.maUeberschritten).toBe(false);
    expect(r500.schwellenUeberschritten).toBe(false);

    const r501 = grosskundenMod.mandantGrenzpruefung(m500, "2026-12-20");
    expect(r501.aktiveMa).toBe(501);
    expect(r501.maUeberschritten).toBe(true);
    expect(r501.schwellenUeberschritten).toBe(true);
  });

  it("erkennt exakt 4/5 Standorte (ungültige Einträge werden ignoriert)", () => {
    const m4 = { id: "t-4st", tarif: "pro", preisversion: "2026-12-19", standorte: standorte(4, [null, "ungueltig"]), personen: maListe(5) };
    const m5 = { id: "t-5st", tarif: "pro", preisversion: "2026-12-19", standorte: standorte(5), personen: maListe(5) };

    expect(grosskundenMod.mandantGrenzpruefung(m4, "2026-12-19")).toMatchObject({
      standorte: 4,
      standorteUeberschritten: false,
      schwellenUeberschritten: false,
    });
    expect(grosskundenMod.mandantGrenzpruefung(m5, "2026-12-19")).toMatchObject({
      standorte: 5,
      standorteUeberschritten: true,
      schwellenUeberschritten: true,
    });
  });

  it("erkennt 15+1/16+1 Planer unter Preisversion 2026-12-19 (1. BL frei, 2. BL & SUB zählen, Deduplizierung)", () => {
    const basis = (personen) => ({
      id: "t-pl",
      tarif: "enterprise",
      preisversion: "2026-12-19",
      standorte: standorte(1),
      personen,
    });

    // 15 Planer + 1 BL = 15 gezählt -> unter Schwelle
    const p15_1bl = grosskundenMod.mandantGrenzpruefung(
      basis([
        ...planerListe(15),
        { id: "bl_1", rolle: "leitung", status: "aktiv", eintritt: "2025-01-01" },
        { id: "br_1", rolle: "betriebsrat", status: "aktiv", eintritt: "2025-01-01" },
        { id: "ma_1", rolle: "mitarbeiter", status: "aktiv", eintritt: "2025-01-01" },
        // Dublette zur selben natürlichen Person wie pl_0 -> zählt nur 1×
        { id: "pl_0_dup", natuerlichePersonId: "pl_0", rolle: "planer", status: "aktiv", eintritt: "2025-01-01" },
      ]),
      "2026-12-19",
    );
    expect(p15_1bl).toMatchObject({ planer: 15, planerUeberschritten: false, schwellenUeberschritten: false });

    // 16 Planer + 1 BL = 16 gezählt -> überschritten
    const p16_1bl = grosskundenMod.mandantGrenzpruefung(
      basis([...planerListe(16), { id: "bl_1", rolle: "leitung", status: "aktiv", eintritt: "2025-01-01" }]),
      "2026-12-19",
    );
    expect(p16_1bl).toMatchObject({ planer: 16, planerUeberschritten: true, schwellenUeberschritten: true });

    // 15 Planer + 2 BL = 16 gezählt (2. BL zählt!) -> überschritten
    const p15_2bl = grosskundenMod.mandantGrenzpruefung(
      basis([...planerListe(15), ...planerListe(2, "leitung", "bl")]),
      "2026-12-19",
    );
    expect(p15_2bl).toMatchObject({ planer: 16, planerUeberschritten: true, schwellenUeberschritten: true });

    // 10 Planer + 5 SUB + 1 BL = 15 (unter Schwelle), +1 SUB = 16 (überschritten)
    const pSub15 = grosskundenMod.mandantGrenzpruefung(
      basis([...planerListe(10), ...planerListe(5, "subplaner", "sub"), ...planerListe(1, "leitung", "bl")]),
      "2026-12-19",
    );
    const pSub16 = grosskundenMod.mandantGrenzpruefung(
      basis([...planerListe(10), ...planerListe(6, "subplaner", "sub"), ...planerListe(1, "leitung", "bl")]),
      "2026-12-19",
    );
    expect(pSub15).toMatchObject({ planer: 15, planerUeberschritten: false });
    expect(pSub16).toMatchObject({ planer: 16, planerUeberschritten: true });
  });
});

describe("S24-12 Wiedervorlagen (Parallel-Schreibschutz, Überfällig-Grenze, KPI-Parität)", () => {
  it("verliert bei parallelen POST-Aufrufen keine einzige Wiedervorlage", async () => {
    const ergebnisse = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        aufruf("/api/grosskunden/wiedervorlagen", {
          methode: "POST",
          rumpf: {
            titel: `Nachfassen #${i + 1}`,
            faelligAm: `2026-12-${String(20 + i).padStart(2, "0")}`,
            prioritaet: i % 2 === 0 ? "hoch" : "normal",
            mandantId: "gk-501",
          },
        }),
      ),
    );
    expect(ergebnisse.every((r) => r.status === 201)).toBe(true);

    const liste = await aufruf("/api/grosskunden/wiedervorlagen");
    expect(liste.status).toBe(200);
    expect(liste.json.items).toHaveLength(6);
    expect(new Set(liste.json.items.map((w) => w.titel)).size).toBe(6);
  });

  it("erkennt Überfälligkeit exakt (< heute), sortiert offen vor erledigt und erlaubt Wiedereröffnung", async () => {
    const gestern = await aufruf("/api/grosskunden/wiedervorlagen", {
      methode: "POST",
      rumpf: { titel: "Gestern", faelligAm: "2026-12-18", prioritaet: "hoch" },
    });
    const heuteWv = await aufruf("/api/grosskunden/wiedervorlagen", {
      methode: "POST",
      rumpf: { titel: "Heute", faelligAm: "2026-12-19", prioritaet: "normal" },
    });
    const morgen = await aufruf("/api/grosskunden/wiedervorlagen", {
      methode: "POST",
      rumpf: { titel: "Morgen", faelligAm: "2026-12-20", prioritaet: "niedrig" },
    });

    expect(gestern.json.eintrag.ueberfaellig).toBe(true);
    expect(heuteWv.json.eintrag.ueberfaellig).toBe(false);
    expect(morgen.json.eintrag.ueberfaellig).toBe(false);

    // Erledigen -> nicht mehr überfällig, nach hinten sortiert
    const erl = await aufruf("/api/grosskunden/wiedervorlagen", {
      methode: "PUT",
      rumpf: { id: gestern.json.eintrag.id, erledigt: true },
    });
    expect(erl.status).toBe(200);
    expect(erl.json.eintrag.ueberfaellig).toBe(false);
    expect(erl.json.eintrag.erledigtAm).toBeTruthy();
    expect(erl.json.items.map((w) => w.titel)).toEqual(["Heute", "Morgen", "Gestern"]);

    // Wiedereröffnen -> erledigtAm zurückgesetzt, wieder überfällig
    const wieder = await aufruf("/api/grosskunden/wiedervorlagen", {
      methode: "PUT",
      rumpf: { id: gestern.json.eintrag.id, erledigt: false },
    });
    expect(wieder.status).toBe(200);
    expect(wieder.json.eintrag.erledigt).toBe(false);
    expect(wieder.json.eintrag.erledigtAm).toBeNull();
    expect(wieder.json.eintrag.ueberfaellig).toBe(true);
    expect(wieder.json.items.map((w) => w.titel)).toEqual(["Gestern", "Heute", "Morgen"]);

    // Ungültige Priorität & Datum auf PUT -> 422
    expect(
      (await aufruf("/api/grosskunden/wiedervorlagen", {
        methode: "PUT",
        rumpf: { id: heuteWv.json.eintrag.id, prioritaet: "sofort" },
      })).status,
    ).toBe(422);
    expect(
      (await aufruf("/api/grosskunden/wiedervorlagen", {
        methode: "PUT",
        rumpf: { id: heuteWv.json.eintrag.id, faelligAm: "2026-02-31" },
      })).status,
    ).toBe(422);
  });

  it("zählt leeres faelligAm in Übersicht-KPIs nicht als überfällig (Parität zu Wiedervorlagen-Route)", async () => {
    const s = getStore({ name: "centric", consistency: "strong" });
    await s.setJSON("grosskunden:wiedervorlagen", {
      items: [
        { id: "wv_leer", titel: "Ohne Datum", faelligAm: "", erledigt: false, prioritaet: "normal" },
        { id: "wv_alt", titel: "Überfällig", faelligAm: "2026-12-10", erledigt: false, prioritaet: "hoch" },
      ],
    });

    const [uebersicht, wvListe] = await Promise.all([
      aufruf("/api/grosskunden"),
      aufruf("/api/grosskunden/wiedervorlagen"),
    ]);
    expect(uebersicht.status).toBe(200);
    expect(wvListe.status).toBe(200);
    expect(uebersicht.json.kpi.offeneWiedervorlagen).toBe(2);
    expect(uebersicht.json.kpi.ueberfaelligeWiedervorlagen).toBe(1);
    expect(wvListe.json.ueberfaelligAnzahl).toBe(1);
  });

  it("filtert Übersicht-KPIs für QA-Betreiber strikt auf den eigenen QA-Raum", async () => {
    const s = getStore({ name: "centric", consistency: "strong" });
    await B.bestandSchreiben(
      s,
      "qa-raum-s24",
      {
        version: VERSION,
        mandanten: [
          { id: "qa-m1", name: "QA Betrieb", branche: "pflege", tarif: "pro", standorte: standorte(1), personen: maListe(5) },
        ],
      },
      { durch: "S24-12" },
    );
    await s.setJSON("grosskunden:wiedervorlagen", {
      items: [
        { id: "wv_qa", titel: "QA WV", faelligAm: "2026-12-10", erledigt: false, mandantId: "qa-m1" },
        { id: "wv_fremd", titel: "Fremde WV", faelligAm: "2026-12-10", erledigt: false, mandantId: "gk-501" },
        { id: "wv_global", titel: "Globale WV", faelligAm: "2026-12-10", erledigt: false, mandantId: null },
      ],
    });
    await s.setJSON("grosskunden:angebote", {
      jahr: 2026,
      laufendeNr: 2,
      items: [
        { id: "a_qa", nummer: "ANG-2026-0001", mandantId: "qa-m1", mandantRaum: "qa-raum-s24", status: "entwurf" },
        { id: "a_fremd", nummer: "ANG-2026-0002", mandantId: "gk-501", mandantRaum: "haupt", status: "entwurf" },
        { id: "a_global", nummer: "ANG-2026-0003", mandantId: null, mandantRaum: "haupt", status: "entwurf" },
      ],
    });

    const vorherQa = process.env.CENTRIC_QA_MODUS;
    process.env.CENTRIC_QA_MODUS = "1";
    try {
      const qaToken = await frischerBetreiberToken({
        bestand: "qa-raum-s24",
      });
      const r = await aufruf("/api/grosskunden", { token: qaToken });
      expect(r.status).toBe(200);
      expect(r.json.kpi.offeneAngebote).toBe(1);
      expect(r.json.kpi.offeneWiedervorlagen).toBe(1);
      expect(r.json.kpi.ueberfaelligeWiedervorlagen).toBe(1);

      // GET /wiedervorlagen: nur eigener QA-Mandant (weder fremd noch null)
      const wvGet = await aufruf("/api/grosskunden/wiedervorlagen", { token: qaToken });
      expect(wvGet.status).toBe(200);
      expect(wvGet.json.items.map((w) => w.id)).toEqual(["wv_qa"]);

      // POST ohne mandantId oder mit fremder mandantId -> 403
      expect(
        (await aufruf("/api/grosskunden/wiedervorlagen", {
          methode: "POST",
          token: qaToken,
          rumpf: { titel: "Ohne Mandant", faelligAm: "2026-12-22" },
        })).status,
      ).toBe(403);
      expect(
        (await aufruf("/api/grosskunden/wiedervorlagen", {
          methode: "POST",
          token: qaToken,
          rumpf: { titel: "Fremd", faelligAm: "2026-12-22", mandantId: "gk-501" },
        })).status,
      ).toBe(403);

      // POST im eigenen QA-Mandanten -> items enthalten ausschließlich eigene Einträge
      const wvPost = await aufruf("/api/grosskunden/wiedervorlagen", {
        methode: "POST",
        token: qaToken,
        rumpf: { titel: "QA Neu", faelligAm: "2026-12-22", mandantId: "qa-m1" },
      });
      expect(wvPost.status).toBe(201);
      expect(wvPost.json.items.every((w) => w.mandantId === "qa-m1")).toBe(true);
      expect(wvPost.json.items.map((w) => w.id)).toEqual(["wv_qa", wvPost.json.eintrag.id]);

      // PUT auf fremde/globale -> 403; auf eigene -> items strikt gefiltert
      expect(
        (await aufruf("/api/grosskunden/wiedervorlagen", {
          methode: "PUT",
          token: qaToken,
          rumpf: { id: "wv_global", erledigt: true },
        })).status,
      ).toBe(403);
      const wvPut = await aufruf("/api/grosskunden/wiedervorlagen", {
        methode: "PUT",
        token: qaToken,
        rumpf: { id: wvPost.json.eintrag.id, erledigt: true },
      });
      expect(wvPut.status).toBe(200);
      expect(wvPut.json.items.every((w) => w.mandantId === "qa-m1")).toBe(true);

      // DELETE auf fremde/globale -> 403; auf eigene -> items strikt gefiltert (Fremde bleiben im Store!)
      expect(
        (await aufruf("/api/grosskunden/wiedervorlagen?id=wv_fremd", {
          methode: "DELETE",
          token: qaToken,
        })).status,
      ).toBe(403);
      const wvDel = await aufruf(`/api/grosskunden/wiedervorlagen?id=${encodeURIComponent(wvPost.json.eintrag.id)}`, {
        methode: "DELETE",
        token: qaToken,
      });
      expect(wvDel.status).toBe(200);
      expect(wvDel.json.items.map((w) => w.id)).toEqual(["wv_qa"]);
      const gespeichert = await s.get("grosskunden:wiedervorlagen", { type: "json" });
      expect(gespeichert.items.map((w) => w.id).sort()).toEqual(["wv_fremd", "wv_global", "wv_qa"]);
    } finally {
      if (vorherQa === undefined) delete process.env.CENTRIC_QA_MODUS;
      else process.env.CENTRIC_QA_MODUS = vorherQa;
    }
  });
});
