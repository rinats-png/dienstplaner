/* ==========================================================================
   W62: Großkundenverwaltung, Preisliste, Angebotsrechner, Angebote,
   Grenzüberschreitungshinweise, Wiedervorlagen & sichere Druckvorschau.
   Echte Handler-Tests mit temporärer Dateiablage (CENTRIC_DATEN).
   ========================================================================== */
// zeit-ok: Uhr fest (fake timers, nur Date).
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fc from "fast-check";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";
const JETZT = "2026-12-19T10:00:00Z";
const PFEFFER = "pfeffer-w62-grosskunden-nur-fuer-pruefung-0123456789";

let datenDir;
let zustandDir;
let grosskundenHandler;
let grosskundenMod;
let getStore;
let B;
let K;
let sitzungAnlegen;
let VERSION;
let betreiberToken;
let leitungToken;
let planerToken;
let demoBetreiberToken;
let nr = 0;

function personenListe(anzahl, { inaktive = 0, anonym = 0, ausgetreten = 0 } = {}) {
  const liste = [];
  for (let i = 0; i < anzahl; i++) {
    liste.push({
      id: `p_${i}`,
      vorname: "Vorname",
      nachname: `Nachname${i}`,
      rolle: i === 0 ? "planer" : "mitarbeiter",
      status: "aktiv",
    });
  }
  for (let i = 0; i < inaktive; i++) {
    liste.push({ id: `in_${i}`, vorname: "Inaktiv", nachname: `${i}`, rolle: "mitarbeiter", status: "gesperrt" });
  }
  for (let i = 0; i < anonym; i++) {
    liste.push({ id: `an_${i}`, rolle: "mitarbeiter", anonym: true });
  }
  for (let i = 0; i < ausgetreten; i++) {
    liste.push({ id: `au_${i}`, vorname: "Alt", nachname: `${i}`, rolle: "mitarbeiter", status: "aktiv", austritt: "2026-11-01" });
  }
  return liste;
}

function standorteListe(anzahl) {
  return Array.from({ length: anzahl }, (_, i) => ({
    id: `s_${i}`,
    name: `Standort ${i + 1}`,
    personen: 20 + i * 10,
  }));
}

async function aufruf(pfad, { methode = "GET", rumpf, token, origin } = {}) {
  nr += 1;
  const headers = {
    host: WIRT,
    "x-forwarded-for": `10.62.${Math.floor(nr / 250) % 250}.${nr % 250}`,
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

beforeAll(async () => {
  datenDir = await mkdtemp(path.join(tmpdir(), "centric-w62-"));
  zustandDir = await mkdtemp(path.join(tmpdir(), "centric-w62-zustand-"));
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
  await K.kontoSchreiben(s, "w62-betreiber", {
    bestand: "haupt",
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    mandantId: null,
    name: "Betreiber W62",
    angelegt: JETZT,
  });

  // Mandate mit exakten Grenzfällen: 499, 500, 501 aktive MA sowie 4 und 5 Standorte
  const mandanten = [
    {
      id: "m-499",
      name: "Kunde 499",
      branche: "sicherheit",
      tarif: "pro",
      preisversion: "2026-12-19",
      pakete: ["sicherheit"],
      standorte: standorteListe(2),
      personen: personenListe(499, { inaktive: 5, anonym: 3, ausgetreten: 4 }),
    },
    {
      id: "m-500",
      name: "Kunde 500 Grenze",
      branche: "industrie",
      tarif: "enterprise",
      preisversion: "2026-12-19",
      pakete: [],
      standorte: standorteListe(4),
      personen: personenListe(500, { inaktive: 10, anonym: 5, ausgetreten: 2 }),
    },
    {
      id: "m-501",
      name: "Klinikverbund 501",
      branche: "klinik",
      tarif: "enterprise",
      preisversion: "2026-12-19",
      pakete: ["klinik", "pflege"],
      standorte: standorteListe(1),
      personen: personenListe(501),
    },
    {
      id: "m-5st",
      name: "Multi-Standort 5",
      branche: "pflege",
      tarif: "pro",
      preisversion: "2026-12-19",
      pakete: ["pflege"],
      standorte: standorteListe(5),
      personen: personenListe(12),
    },
  ];
  await B.bestandSchreiben(s, "haupt", { version: VERSION, mandanten }, { durch: "Pruefung" });

  betreiberToken = (
    await sitzungAnlegen(
      {
        bestand: "haupt",
        name: "Betreiber",
        rolle: "betreiber",
        person: null,
        betrieb: 0,
        mandantId: null,
        einheit: null,
        konto: "w62-betreiber",
        zweifaktor: true,
      },
      24 * 3600 * 1000
    )
  ).token;

  demoBetreiberToken = (
    await sitzungAnlegen(
      {
        bestand: "haupt",
        name: "Demo",
        rolle: "betreiber",
        demo: true,
        person: null,
        betrieb: 0,
        mandantId: null,
        einheit: null,
        zweifaktor: true,
      },
      24 * 3600 * 1000
    )
  ).token;

  leitungToken = (
    await sitzungAnlegen(
      {
        bestand: "haupt",
        name: "Leitung",
        rolle: "leitung",
        person: "p_0",
        betrieb: 0,
        mandantId: "m-499",
        einheit: null,
        zweifaktor: true,
      },
      24 * 3600 * 1000
    )
  ).token;

  planerToken = (
    await sitzungAnlegen(
      {
        bestand: "haupt",
        name: "Planer",
        rolle: "planer",
        person: "p_0",
        betrieb: 0,
        mandantId: "m-499",
        einheit: null,
        zweifaktor: true,
      },
      24 * 3600 * 1000
    )
  ).token;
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

describe("W62 Rollen- & Herkunftsschutz", () => {
  it("liefert 401 ohne Sitzung auf allen Großkunden-Endpunkten", async () => {
    for (const [m, p] of [
      ["GET", "/api/grosskunden"],
      ["POST", "/api/grosskunden/status"],
      ["GET", "/api/grosskunden/preisliste"],
      ["POST", "/api/grosskunden/rechner"],
      ["GET", "/api/grosskunden/angebote"],
      ["GET", "/api/grosskunden/angebote/druck?id=abc"],
      ["GET", "/api/grosskunden/wiedervorlagen"],
    ]) {
      const r = await aufruf(p, { methode: m, rumpf: m === "GET" ? undefined : {} });
      expect(r.status, `${m} ${p}`).toBe(401);
    }
  });

  it("liefert 403 für Nicht-Betreiber und Demo-Zugang", async () => {
    for (const t of [leitungToken, planerToken, demoBetreiberToken]) {
      expect((await aufruf("/api/grosskunden", { token: t })).status).toBe(403);
      expect((await aufruf("/api/grosskunden/preisliste", { methode: "POST", token: t, rumpf: { name: "X" } })).status).toBe(403);
      expect((await aufruf("/api/grosskunden/angebote", { token: t })).status).toBe(403);
      expect((await aufruf("/api/grosskunden/wiedervorlagen", { token: t })).status).toBe(403);
    }
  });

  it("liefert 403 bei fremder Herkunft auf Schreibwegen", async () => {
    const r = await aufruf("/api/grosskunden/preisliste", {
      methode: "POST",
      token: betreiberToken,
      origin: "https://boese-seite.example",
      rumpf: { name: "Test", kategorie: "staffel", preis: 10 },
    });
    expect(r.status).toBe(403);
  });
});

describe("W62 Grenzüberschreitungshinweise", () => {
  it("erkennt exakt >500 aktive MA (501 ja, 499/500 nein) und >4 Standorte (5 ja, 4 nein)", async () => {
    expect(grosskundenMod.GROSSKUNDE_MA_SCHWELLE).toBe(500);
    expect(grosskundenMod.GROSSKUNDE_STANDORT_SCHWELLE).toBe(4);

    const r = await aufruf("/api/grosskunden", { token: betreiberToken });
    expect(r.status).toBe(200);

    const ids = r.json.hinweise.map((h) => h.id).sort();
    expect(ids).toEqual(["m-501", "m-5st"]);

    // Verifizieren, dass keine Personennamen oder E-Mails enthalten sind
    expect(r.text).not.toContain("Vorname");
    expect(r.text).not.toContain("Nachname0");

    const h501 = r.json.hinweise.find((h) => h.id === "m-501");
    expect(h501.aktiveMa).toBe(501);
    expect(h501.maUeberschritten).toBe(true);
    expect(h501.standorteUeberschritten).toBe(false);

    const h5st = r.json.hinweise.find((h) => h.id === "m-5st");
    expect(h5st.standorte).toBe(5);
    expect(h5st.maUeberschritten).toBe(false);
    expect(h5st.standorteUeberschritten).toBe(true);

    // 499 und 500 inkl. inaktiver/anonymer/ausgetretener bleiben unter Schwelle
    const m500 = r.json.alleMandanten.find((m) => m.id === "m-500");
    expect(m500.aktiveMa).toBe(500);
    expect(m500.standorte).toBe(4);
    expect(m500.schwellenUeberschritten).toBe(false);
  });

  it("speichert Bearbeitungsstatus und Notiz persistent", async () => {
    const s = await aufruf("/api/grosskunden/status", {
      methode: "POST",
      token: betreiberToken,
      rumpf: { mandantId: "m-501", status: "in_bearbeitung", notiz: "Erstgespräch terminiert" },
    });
    expect(s.status).toBe(200);

    const u = await aufruf("/api/grosskunden", { token: betreiberToken });
    const h501 = u.json.hinweise.find((h) => h.id === "m-501");
    expect(h501.grosskundeStatus).toBe("in_bearbeitung");
    expect(h501.notiz).toBe("Erstgespräch terminiert");
  });

  it("EXT-P0-03: bestätigt 16 Planer und 500 + künftiger Eintritt 2027-03-01", () => {
    const planer15 = {
      id: "m-p15",
      tarif: "enterprise",
      preisversion: "2026-12-19",
      standorte: standorteListe(1),
      personen: [
        { id: "bl", rolle: "leitung", status: "aktiv", eintritt: "2025-01-01" },
        ...Array.from({ length: 15 }, (_, i) => ({ id: `pl_${i}`, rolle: "planer", status: "aktiv", eintritt: "2025-01-01" })),
      ],
    };
    const planer16 = {
      ...planer15,
      id: "m-p16",
      personen: [...planer15.personen, { id: "pl_15", rolle: "planer", status: "aktiv", eintritt: "2025-01-01" }],
    };
    expect(grosskundenMod.mandantGrenzpruefung(planer15, "2026-12-19").planer).toBe(15);
    expect(grosskundenMod.mandantGrenzpruefung(planer15, "2026-12-19").planerUeberschritten).toBe(false);
    expect(grosskundenMod.mandantGrenzpruefung(planer16, "2026-12-19").planer).toBe(16);
    expect(grosskundenMod.mandantGrenzpruefung(planer16, "2026-12-19").planerUeberschritten).toBe(true);
    expect(grosskundenMod.mandantGrenzpruefung(planer16, "2026-12-19").schwellenUeberschritten).toBe(true);

    const mitZukunft = {
      id: "m-500z",
      tarif: "enterprise",
      standorte: standorteListe(1),
      personen: [
        ...personenListe(500),
        { id: "zukunft_1", rolle: "mitarbeiter", status: "aktiv", eintritt: "2027-03-01" },
      ],
    };
    const vorEintritt = grosskundenMod.mandantGrenzpruefung(mitZukunft, "2026-12-19");
    expect(vorEintritt.aktiveMa).toBe(500);
    expect(vorEintritt.maUeberschritten).toBe(false);
    expect(vorEintritt.schwellenUeberschritten).toBe(false);

    const abEintritt = grosskundenMod.mandantGrenzpruefung(mitZukunft, "2027-03-01");
    expect(abEintritt.aktiveMa).toBe(501);
    expect(abEintritt.maUeberschritten).toBe(true);
    expect(abEintritt.schwellenUeberschritten).toBe(true);
  });

  it("EXT-P0-03: erzwingt strikt 1 offenen Vorgang pro Mandant (auch parallel), trennt versandAm vs zugangAm (14 Kalendertage ab zugangAm, Fall 15) und garantiert Weiterbetrieb", async () => {
    /* Parallele Auswertungen erzeugen exakt 1 offenen Vorgang je überschreitendem Mandant */
    const parallel = await Promise.all(
      Array.from({ length: 5 }, () => aufruf("/api/grosskunden", { token: betreiberToken })),
    );
    expect(parallel.every((r) => r.status === 200)).toBe(true);
    const idSets501 = new Set(parallel.map((r) => r.json.hinweise.find((h) => h.id === "m-501").vorgangId));
    expect(idSets501.size).toBe(1);
    const vorgangId501 = [...idSets501][0];
    expect(vorgangId501).toBeTruthy();

    const store = getStore({ name: "centric", consistency: "strong" });
    const gespeichert = await store.get("grosskunden:vorgaenge", { type: "json" });
    const offene501 = gespeichert.items.filter((v) => v.mandantId === "m-501" && v.status !== "abgeschlossen");
    expect(offene501).toHaveLength(1);

    /* Nur versandAm gesetzt, noch kein zugangAm -> Frist startet noch nicht */
    const nurVersand = await aufruf("/api/grosskunden/status", {
      methode: "POST",
      token: betreiberToken,
      rumpf: { mandantId: "m-501", status: "in_bearbeitung", versandAm: "2026-12-10", notiz: "Mitteilung versendet" },
    });
    expect(nurVersand.status).toBe(200);
    expect(nurVersand.json.vorgang.id).toBe(vorgangId501);
    expect(nurVersand.json.vorgang.versandAm).toBe("2026-12-10");
    expect(nurVersand.json.vorgang.zugangAm).toBeNull();
    expect(nurVersand.json.vorgang.fristEnde).toBeNull();
    expect(nurVersand.json.vorgang.fristStatus).toBe("wartet_auf_zugang");

    /* zugangAm vor versandAm -> 422 */
    const falschZugang = await aufruf("/api/grosskunden/status", {
      methode: "POST",
      token: betreiberToken,
      rumpf: { mandantId: "m-501", status: "in_bearbeitung", versandAm: "2026-12-10", zugangAm: "2026-12-09" },
    });
    expect(falschZugang.status).toBe(422);

    /* zugangAm später als versandAm -> 14 Kalendertage exakt ab zugangAm (2026-12-20 + 14 = 2027-01-03) */
    const zugangGesetzt = await aufruf("/api/grosskunden/status", {
      methode: "POST",
      token: betreiberToken,
      rumpf: { mandantId: "m-501", status: "in_bearbeitung", zugangAm: "2026-12-20" },
    });
    expect(zugangGesetzt.status).toBe(200);
    expect(zugangGesetzt.json.vorgang.id).toBe(vorgangId501);
    expect(zugangGesetzt.json.vorgang.versandAm).toBe("2026-12-10");
    expect(zugangGesetzt.json.vorgang.zugangAm).toBe("2026-12-20");
    expect(zugangGesetzt.json.vorgang.fristEnde).toBe("2027-01-03");
    expect(zugangGesetzt.json.vorgang.unternehmensHinweis).toMatch(/Weiterbetrieb|ohne Einschränkung/i);
    expect(zugangGesetzt.json.vorgang.weiterbetriebGarantiert).toBe(true);
    expect(zugangGesetzt.json.vorgang.betriebsEinschraenkung).toBe(false);
    expect(zugangGesetzt.json.vorgang.buchungAktiv).toBe(false);

    const bestandVorher = JSON.stringify((await B.bestandLesenStreng(store, "haupt")).bestand);

    /* Tag 14 (2027-01-03): noch nicht abgelaufen (frische Sitzung am Stichtag, da 24h-TTL gilt) */
    vi.setSystemTime(new Date("2027-01-03T12:00:00Z"));
    const tokenTag14 = (await sitzungAnlegen(
      {
        bestand: "haupt",
        name: "Betreiber",
        rolle: "betreiber",
        person: null,
        betrieb: 0,
        mandantId: null,
        einheit: null,
        konto: "w62-betreiber",
        zweifaktor: true,
      },
      24 * 3600 * 1000,
    )).token;
    const tag14 = await aufruf("/api/grosskunden", { token: tokenTag14 });
    expect(tag14.status).toBe(200);
    const hTag14 = tag14.json.hinweise.find((h) => h.id === "m-501");
    expect(hTag14.fristEnde).toBe("2027-01-03");
    expect(hTag14.fristAbgelaufen).toBe(false);
    expect(hTag14.weiterbetriebGarantiert).toBe(true);
    expect(hTag14.betriebsEinschraenkung).toBe(false);

    /* Tag 15 (2027-01-04, nach Monatswechsel & Fristablauf): weiter 1 Vorgang, 0 Betriebseinschränkung */
    vi.setSystemTime(new Date("2027-01-04T12:00:00Z"));
    const tokenTag15 = (await sitzungAnlegen(
      {
        bestand: "haupt",
        name: "Betreiber",
        rolle: "betreiber",
        person: null,
        betrieb: 0,
        mandantId: null,
        einheit: null,
        konto: "w62-betreiber",
        zweifaktor: true,
      },
      24 * 3600 * 1000,
    )).token;
    const [tag15, tag15Post] = await Promise.all([
      aufruf("/api/grosskunden", { token: tokenTag15 }),
      aufruf("/api/grosskunden/status", {
        methode: "POST",
        token: tokenTag15,
        rumpf: { mandantId: "m-501", status: "in_bearbeitung" },
      }),
    ]);
    expect(tag15.status).toBe(200);
    expect(tag15Post.status).toBe(200);
    expect(tag15Post.json.vorgang.id).toBe(vorgangId501);
    const hTag15 = tag15.json.hinweise.find((h) => h.id === "m-501");
    expect(hTag15.vorgangId).toBe(vorgangId501);
    expect(hTag15.fristAbgelaufen).toBe(true);
    expect(hTag15.fristStatus).toBe("abgelaufen");
    expect(hTag15.weiterbetriebGarantiert).toBe(true);
    expect(hTag15.betriebsEinschraenkung).toBe(false);
    expect(hTag15.buchungAktiv).toBe(false);
    expect(JSON.stringify((await B.bestandLesenStreng(store, "haupt")).bestand)).toBe(bestandVorher);

    /* Persistenz nach Modul-Neustart: einzelner Vorgang & Frist bleiben erhalten */
    vi.resetModules();
    const neuMod = await import("../server/funktionen/grosskunden.mjs");
    const alterHandler = grosskundenHandler;
    grosskundenHandler = neuMod.default;
    try {
      const nachNeustart = await aufruf("/api/grosskunden", { token: tokenTag15 });
      expect(nachNeustart.status).toBe(200);
      const hNeu = nachNeustart.json.hinweise.find((h) => h.id === "m-501");
      expect(hNeu.vorgangId).toBe(vorgangId501);
      expect(hNeu.versandAm).toBe("2026-12-10");
      expect(hNeu.zugangAm).toBe("2026-12-20");
      expect(hNeu.fristEnde).toBe("2027-01-03");
      expect(hNeu.unternehmensHinweis).toMatch(/Weiterbetrieb|ohne Einschränkung/i);
    } finally {
      grosskundenHandler = alterHandler;
    }

    /* Abschluss bewahrt Historie und wird durch GET nicht still neu eröffnet */
    const abschluss = await aufruf("/api/grosskunden/status", {
      methode: "POST",
      token: tokenTag15,
      rumpf: { mandantId: "m-501", status: "abgeschlossen", notiz: "Vertrag abgeschlossen" },
    });
    expect(abschluss.status).toBe(200);
    await aufruf("/api/grosskunden", { token: tokenTag15 });
    const nachAbschluss = await store.get("grosskunden:vorgaenge", { type: "json" });
    expect(nachAbschluss.items.filter((v) => v.mandantId === "m-501" && v.status !== "abgeschlossen")).toHaveLength(0);
    expect(nachAbschluss.items.some((v) => v.id === vorgangId501 && v.status === "abgeschlossen")).toBe(true);
  });

  it("EXT-P0-03 Property Test (fast-check): 1 offener Vorgang pro Mandant & exakte 14-Tage-Frist ab zugangAm", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 6 }),
        fc.integer({ min: 0, max: 20 }),
        fc.integer({ min: 0, max: 20 }),
        async (wiederholungen, versandOffset, zugangDelta) => {
          const s = getStore({ name: "centric", consistency: "strong" });
          await s.delete("grosskunden:vorgaenge").catch(() => {});
          const basis = Date.UTC(2026, 11, 1);
          const fmt = (ms) => new Date(ms).toISOString().slice(0, 10);
          const versandAm = fmt(basis + versandOffset * 86_400_000);
          const zugangAm = fmt(basis + (versandOffset + zugangDelta) * 86_400_000);
          const erwartetFrist = fmt(basis + (versandOffset + zugangDelta + 14) * 86_400_000);

          const ergebnisse = await Promise.all(
            Array.from({ length: wiederholungen }, () =>
              grosskundenMod.grosskundenVorgangSicherstellen(s, {
                raum: "haupt",
                mandantId: "m-prop",
                gruende: ["Mehr als 500 aktive Mitarbeitende (501)"],
                versandAm,
                zugangAm,
                heute: "2027-02-01",
              }),
            ),
          );
          expect(ergebnisse.every((e) => e.ok)).toBe(true);
          expect(new Set(ergebnisse.map((e) => e.vorgang.id)).size).toBe(1);
          const v = ergebnisse[0].vorgang;
          expect(v.fristEnde).toBe(erwartetFrist);
          expect(v.weiterbetriebGarantiert).toBe(true);
          expect(v.betriebsEinschraenkung).toBe(false);
          expect(v.buchungAktiv).toBe(false);
        },
      ),
      { seed: 20261220, numRuns: 25 },
    );
  });
});

describe("W62 Großkundenpreisliste CRUD", () => {
  it("legt an, liest, aktualisiert (mit Versionsverlauf) und löscht", async () => {
    const angelegt = await aufruf("/api/grosskunden/preisliste", {
      methode: "POST",
      token: betreiberToken,
      rumpf: {
        name: "Standort-Rahmenpaket ab 10",
        kategorie: "standort",
        einheit: "Standort",
        preis: 45,
        minMenge: 10,
        maxMenge: 50,
        gueltigAb: "2026-12-01",
        gueltigBis: "2027-12-31",
        inklusivBeschreibung: "Zentraler Support inklusive",
        notiz: "Intern verhandelt",
      },
    });
    expect(angelegt.status).toBe(201);
    const id = angelegt.json.eintrag.id;
    expect(angelegt.json.eintrag.version).toBe(1);

    // Validierung: negativer Preis & ungültiger Zeitraum
    const neg = await aufruf("/api/grosskunden/preisliste", {
      methode: "POST",
      token: betreiberToken,
      rumpf: { name: "Fehler", kategorie: "staffel", preis: -10 },
    });
    expect(neg.status).toBe(422);

    const zeitraum = await aufruf("/api/grosskunden/preisliste", {
      methode: "POST",
      token: betreiberToken,
      rumpf: { name: "Fehler", kategorie: "staffel", preis: 10, gueltigAb: "2027-06-01", gueltigBis: "2027-01-01" },
    });
    expect(zeitraum.status).toBe(422);

    const upd = await aufruf("/api/grosskunden/preisliste", {
      methode: "PUT",
      token: betreiberToken,
      rumpf: {
        id,
        name: "Standort-Rahmenpaket ab 10 (rev)",
        kategorie: "standort",
        einheit: "Standort",
        preis: 42,
        minMenge: 10,
        maxMenge: 100,
      },
    });
    expect(upd.status).toBe(200);
    expect(upd.json.eintrag.version).toBe(2);
    expect(upd.json.eintrag.preis).toBe(42);

    const del = await aufruf(`/api/grosskunden/preisliste?id=${encodeURIComponent(id)}`, {
      methode: "DELETE",
      token: betreiberToken,
    });
    expect(del.status).toBe(200);
    expect(del.json.items).toHaveLength(0);
    expect(del.json.versionen.map((v) => v.aktion)).toEqual(["geloescht", "aktualisiert", "erstellt"]);
  });
});

describe("W62 Angebotsrechner & Doppelberechnungsschutz", () => {
  it("verhindert Doppelberechnung klinik -> pflege und kumuliert Rabatte nicht", async () => {
    const r = await aufruf("/api/grosskunden/rechner", {
      methode: "POST",
      token: betreiberToken,
      rumpf: {
        preisversion: "2026-12-19",
        tarif: "enterprise",
        planer: 10, // 2026-12-19: 6 inkl. -> 4 * 25 = 100
        standortPersonen: [120, 100, 90, 80, 60], // 2026-12-19: keine Standortzuschlaege -> 0
        pakete: ["klinik", "pflege"], // klinik=129 (inkl. in enterprise -> 0), pflege in klinik enthalten -> 0!
        intelligence: "intelligence", // 19 (nicht rabattfähig!)
        zahlweise: "jahr", // 10%
        individuellerRabattProzent: 5, // niedriger -> 10% gilt!
      },
    });
    expect(r.status).toBe(200);
    const b = r.json.berechnung;

    expect(b.doppelberechnungSchutz).toEqual([
      { paket: "pflege", enthaltenIn: "klinik", ersparnis: 39 },
    ]);
    const pflegePosten = b.standardPosten.find((p) => p.art === "paket" && p.id === "pflege");
    expect(pflegePosten.betrag).toBe(0);
    expect(pflegePosten.status).toContain("Klinik");

    // 2026-12-19: Grund (379) + 4 Planer (100) + Standort (0) + klinik inkl (0) + pflege enthalten (0) = 479 rabattfähig
    // + Intelligence (19, nicht rabattfähig) = 498 Zwischensumme
    expect(b.zwischensumme).toBe(498);
    expect(b.rabatt.art).toBe("jahresvorauszahlung");
    expect(b.rabatt.prozent).toBe(10);
    expect(b.rabatt.basis).toBe(479);
    expect(b.rabatt.betrag).toBe(47.9);
    expect(b.gesamtNetto).toBe(450.1);
  });

  it("berücksichtigt höhere individuelle Nachlässe & Sonderpositionen", async () => {
    const r = await aufruf("/api/grosskunden/rechner", {
      methode: "POST",
      token: betreiberToken,
      rumpf: {
        preisversion: "2026-12-19",
        tarif: "pro", // 2026-12-19: 199
        planer: 3, // inkl
        standortPersonen: [50], // inkl
        pakete: [],
        zahlweise: "jahr", // 10%
        individuellerRabattProzent: 25, // höher -> 25% gilt
        positionen: [
          { bezeichnung: "SLA Gold", einheit: "Monat", menge: 2, einzelpreis: 100, rabattfaehig: true },
          { bezeichnung: "Migration", einheit: "einmalig", menge: 1, einzelpreis: 500, rabattfaehig: false },
        ],
      },
    });
    expect(r.status).toBe(200);
    const b = r.json.berechnung;
    // rabattfähig: 199 + 200 = 399 -> 25% = 99.75
    // zwischensumme: 199 + 200 + 500 = 899
    expect(b.rabatt.prozent).toBe(25);
    expect(b.rabatt.basis).toBe(399);
    expect(b.rabatt.betrag).toBe(99.75);
    expect(b.gesamtNetto).toBe(799.25);
  });
});

describe("W62 Angebots-Lebenszyklus & XSS-sichere Druckvorschau", () => {
  it("vergibt laufende Nummern, erzwingt gültige Übergänge und sperrt Bearbeitung nach Versand", async () => {
    const a1 = await aufruf("/api/grosskunden/angebote", {
      methode: "POST",
      token: betreiberToken,
      rumpf: {
        mandantId: "m-501",
        mandantName: "Klinikverbund 501",
        titel: "Rahmenvertrag 2027",
        gueltigBis: "2027-01-31",
        konfiguration: { tarif: "enterprise", planer: 8, standortPersonen: [100], pakete: ["klinik", "pflege"] },
      },
    });
    expect(a1.status).toBe(201);
    expect(a1.json.angebot.nummer).toBe("ANG-2026-0001");
    expect(a1.json.angebot.status).toBe("entwurf");

    const a2 = await aufruf("/api/grosskunden/angebote", {
      methode: "POST",
      token: betreiberToken,
      rumpf: {
        mandantId: "m-5st",
        mandantName: "Multi-Standort 5",
        titel: "Angebot Standorte",
        gueltigBis: "2027-01-31",
        konfiguration: { tarif: "pro", planer: 3, standortPersonen: [20, 20, 20, 20, 20] },
      },
    });
    expect(a2.status).toBe(201);
    expect(a2.json.angebot.nummer).toBe("ANG-2026-0002");

    // Ungültiger Übergang: entwurf -> angenommen
    const falsch = await aufruf("/api/grosskunden/angebote", {
      methode: "PUT",
      token: betreiberToken,
      rumpf: { id: a1.json.angebot.id, aktion: "status", status: "angenommen" },
    });
    expect(falsch.status).toBe(409);

    // Gültiger Übergang: entwurf -> gesendet
    const gesendet = await aufruf("/api/grosskunden/angebote", {
      methode: "PUT",
      token: betreiberToken,
      rumpf: { id: a1.json.angebot.id, aktion: "status", status: "gesendet" },
    });
    expect(gesendet.status).toBe(200);
    expect(gesendet.json.angebot.version).toBe(2);

    // Bearbeiten im Status gesendet gesperrt
    const gesperrt = await aufruf("/api/grosskunden/angebote", {
      methode: "PUT",
      token: betreiberToken,
      rumpf: { id: a1.json.angebot.id, titel: "Nachträglich geändert" },
    });
    expect(gesperrt.status).toBe(409);

    // gesendet -> angenommen
    const angenommen = await aufruf("/api/grosskunden/angebote", {
      methode: "PUT",
      token: betreiberToken,
      rumpf: { id: a1.json.angebot.id, aktion: "status", status: "angenommen" },
    });
    expect(angenommen.status).toBe(200);
    expect(angenommen.json.angebot.status).toBe("angenommen");

    // angenommen -> entwurf verboten
    const zurueck = await aufruf("/api/grosskunden/angebote", {
      methode: "PUT",
      token: betreiberToken,
      rumpf: { id: a1.json.angebot.id, aktion: "status", status: "entwurf" },
    });
    expect(zurueck.status).toBe(409);
  });

  it("escaped HTML/JS-Injections vollständig in der Druckvorschau", async () => {
    const xss = `<script>alert("xss")</script><img src=x onerror='alert(1)'>`;
    const ang = await aufruf("/api/grosskunden/angebote", {
      methode: "POST",
      token: betreiberToken,
      rumpf: {
        mandantId: "m-xss",
        mandantName: `Kunde ${xss}`,
        titel: `Titel ${xss}`,
        notiz: `Notiz ${xss}`,
        gueltigBis: "2027-01-31",
        konfiguration: {
          tarif: "basis",
          planer: 1,
          standortPersonen: [10],
          positionen: [{ bezeichnung: `Pos ${xss}`, menge: 1, einzelpreis: 50 }],
        },
      },
    });
    expect(ang.status).toBe(201);

    const druck = await aufruf(`/api/grosskunden/angebote/druck?id=${encodeURIComponent(ang.json.angebot.id)}`, {
      token: betreiberToken,
    });
    expect(druck.status).toBe(200);
    expect(druck.headers.get("content-type")).toContain("text/html");
    expect(druck.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(druck.text).not.toContain("<script>");
    expect(druck.text).not.toContain("<img src=x");
    expect(druck.text).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;");
    expect(druck.text).toContain("&lt;img src=x onerror=&#39;alert(1)&#39;&gt;");
  });
});

describe("W62 Wiedervorlagen & Persistenz über Modul-Neustart", () => {
  it("erkennt überfällige Aufgaben korrekt und hebt Überfällig beim Erledigen auf", async () => {
    const alt = await aufruf("/api/grosskunden/wiedervorlagen", {
      methode: "POST",
      token: betreiberToken,
      rumpf: { titel: "Nachfassen Alt", faelligAm: "2026-12-10", prioritaet: "hoch", mandantId: "m-501" },
    });
    expect(alt.status).toBe(201);
    expect(alt.json.eintrag.ueberfaellig).toBe(true);

    const neu = await aufruf("/api/grosskunden/wiedervorlagen", {
      methode: "POST",
      token: betreiberToken,
      rumpf: { titel: "Nachfassen Neu", faelligAm: "2026-12-30", prioritaet: "normal" },
    });
    expect(neu.status).toBe(201);
    expect(neu.json.eintrag.ueberfaellig).toBe(false);

    const erl = await aufruf("/api/grosskunden/wiedervorlagen", {
      methode: "PUT",
      token: betreiberToken,
      rumpf: { id: alt.json.eintrag.id, erledigt: true },
    });
    expect(erl.status).toBe(200);
    expect(erl.json.eintrag.ueberfaellig).toBe(false);
    expect(erl.json.eintrag.erledigt).toBe(true);

    // Löschen
    const del = await aufruf(`/api/grosskunden/wiedervorlagen?id=${encodeURIComponent(neu.json.eintrag.id)}`, {
      methode: "DELETE",
      token: betreiberToken,
    });
    expect(del.status).toBe(200);
    expect(del.json.items).toHaveLength(1);
  });

  it("bewahrt Daten nach vollständigem Modul-Neustart", async () => {
    await aufruf("/api/grosskunden/preisliste", {
      methode: "POST",
      token: betreiberToken,
      rumpf: { name: "Persistenztest", kategorie: "pauschale", preis: 199 },
    });
    await aufruf("/api/grosskunden/angebote", {
      methode: "POST",
      token: betreiberToken,
      rumpf: {
        mandantId: "m-501",
        mandantName: "Klinikverbund 501",
        titel: "Persistentes Angebot",
        gueltigBis: "2027-02-28",
        konfiguration: { tarif: "enterprise", planer: 8, standortPersonen: [100] },
      },
    });
    await aufruf("/api/grosskunden/wiedervorlagen", {
      methode: "POST",
      token: betreiberToken,
      rumpf: { titel: "Persistente WV", faelligAm: "2026-12-28" },
    });

    // Modul-Cache zurücksetzen und frisch importieren (simuliert Serverneustart)
    vi.resetModules();
    const neuMod = await import("../server/funktionen/grosskunden.mjs");
    const alterHandler = grosskundenHandler;
    grosskundenHandler = neuMod.default;

    try {
      const pl = await aufruf("/api/grosskunden/preisliste", { token: betreiberToken });
      expect(pl.json.items.some((x) => x.name === "Persistenztest")).toBe(true);

      const an = await aufruf("/api/grosskunden/angebote", { token: betreiberToken });
      expect(an.json.items.some((x) => x.titel === "Persistentes Angebot")).toBe(true);

      const wv = await aufruf("/api/grosskunden/wiedervorlagen", { token: betreiberToken });
      expect(wv.json.items.some((x) => x.titel === "Persistente WV")).toBe(true);
    } finally {
      grosskundenHandler = alterHandler;
    }
  });
});

describe("W62 Crystal 1.5 Designregeln", () => {
  it("enthält keine Farb-Literale in src/ansichten/betreibergrosskunden.jsx", async () => {
    const quelle = await readFile(path.join(WURZEL, "src/ansichten/betreibergrosskunden.jsx"), "utf8");
    expect(quelle).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(quelle).not.toMatch(/\brgba?\s*\(/i);
    expect(quelle).not.toMatch(/\bhsla?\s*\(/i);
  });
});
