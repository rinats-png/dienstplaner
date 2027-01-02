/* ==========================================================================
   S24-09: DATENSCHUTZ, LÖSCHLAUF & EXPORT

   Prüft:
   1. LOESCHWIRKUNG_FREIGEGEBEN=false & REGELREGISTER_WIRKSAM=false (keine
      unfreigegebene Löschwirkung im Regelregister oder Einrichtungsvorgang).
   2. src/aufbewahrung.js Re-Export, Aufbewahrungsgrenzen (PLANDATEN_MINDEST=24,
      aufbewahrungFehler, datenschutzModus="vorschau", anonymisiere).
   3. Datenschutzlauf: Vorschau als Vorgabe (keine Änderung), fail-closed bei
      ungültigen Fristen.
   4. POST /api/loeschlauf: nur Leitung (403 für andere), Vorschau/Kennung,
      veraltete Kennung (409), ungültige Fristen (422), Mandantentrennung.
   5. CENTRIC_LOESCHBUCH=true: fail-closed (503 LOESCHBUCH) bei fehlendem/
      beschädigtem Buch oder gelöschtem Raum — auch für Sicherungsschlüssel
      auf GET /api/vollausgabe (S24-09 Bugfix in daten.mjs).
   6. GET /api/auskunft & GET /api/vollausgabe: Mandantentrennung, keine
      Diagnose-/PII-/Geheimnis-Leaks (inkl. S24-09 Bugfix in auskunft.mjs:
      keine rohen kalenderGeheim/pushSchluessel/zustellung in person).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { vollausgabeFreigabeEinrichten } from "./hilfen/vollausgabe-freigabe.mjs";

const WIRT = "127.0.0.1:3000";
const RAUM = "s24-09-ds";
const LIMIT = 60000;
const PFEFFER = "pfeffer-s24-09-datenschutz-0123456789abcdef";

let wurzel, zustand, daten, store, B, A, SrcA, D, LB, RR, LR, EZ, kontoSchreiben, ablageSchluessel, sitzungAnlegen, vaQs;
const TOKENS = {};
let nr = 0;

const anfrage = async (pfad, { methode = "GET", rumpf, token } = {}) => {
  nr += 1;
  const kopf = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.24.${Math.floor(nr / 250) % 250}.${nr % 250}`,
  };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const res = await daten(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
  }), {});
  const text = await res.text();
  let d = {};
  try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, kopf: res.headers, text, d };
};

const person = (id, rolle = "mitarbeiter", extra = {}) => ({
  id,
  vorname: `Vor${id}`,
  nachname: `Nach${id}`,
  rolle,
  bereich: "e1",
  status: "aktiv",
  eintritt: "2020-01-01",
  wochenstunden: 38,
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  qualifikationen: [],
  ...extra,
});

const betrieb = (id, personen, extra = {}) => ({
  id,
  name: `Betrieb ${id}`,
  status: "aktiv",
  einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
  qualifikationen: [],
  personen,
  abweichungen: {},
  abwesenheiten: [],
  erfassung: {},
  einstempeln: {},
  anfragen: [],
  aenderungen: [],
  nachrichten: [],
  wuensche: [],
  protokoll: [],
  ...extra,
});

const keineDiagnoseLeaks = (text) => {
  expect(text).not.toContain(PFEFFER);
  expect(text).not.toContain(wurzel);
  expect(text).not.toContain(zustand);
  expect(text).not.toMatch(/at\s+[A-Za-z0-9_$.]+\s+\(file:\/\//);
  expect(text).not.toContain("CENTRIC_PFEFFER");
};

const HEUTE = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date()); // zeit-ok: Abgleich gegen echte Server-Tagesprüfung in daten.mjs

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-s24-09-daten-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-s24-09-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  process.env.CENTRIC_REGELREGISTER_SCHREIBEN = "true";
  delete process.env.CENTRIC_DATENSCHUTZLAUF;
  delete process.env.CENTRIC_LOESCHBUCH;
  for (const v of ["CENTRIC_ZWEIFAKTOR_PFLICHT", "CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT", "CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT"]) {
    delete process.env[v];
  }

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };

  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  A = await import("../server/lib/aufbewahrung.mjs");
  SrcA = await import("../src/aufbewahrung.js");
  D = await import("../server/lib/datenschutzlauf.mjs");
  LB = await import("../server/lib/loeschbuch.mjs");
  RR = await import("../server/lib/regelregister.mjs");
  LR = await import("../server/lib/loeschregeln.mjs");
  EZ = await import("../server/funktionen/einrichtungszugriff.mjs");
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));

  await B.bestandSchreiben(store, RAUM, {
    version: 9,
    mandanten: [
      betrieb("m1", [
        person("l1", "leitung"),
        person("a1", "mitarbeiter", {
          iban: "DE89370400440532013000",
          steuerId: "12345678901",
          sozialversicherung: "12010190M123",
          notfallkontakt: "KontaktGeheim 0170",
          emailVorher: "alt@beispiel.de",
          kalenderGeheim: "GEHEIM-KAL-12345",
          kalenderVerweis: "VERWEIS-KAL-12345",
          kalenderStand: "2026-10-01T00:00:00Z",
          pushSchluessel: { endpoint: "https://push.invalid/secret-endpoint", keys: { auth: "PUSH-AUTH-SECRET" } },
          zustellung: { mail: "geheim-zustellung@beispiel.de" },
        }),
        person("b1", "mitarbeiter", { notfallkontakt: "B1Notfall 0171" }),
        person("p1", "planer"),
        person("r1", "betriebsrat"),
        person("s1", "subplaner"),
        person("alt1", "mitarbeiter", {
          austritt: "2020-01-15",
          iban: "DE00000000000000000001",
          steuerId: "99999999999",
          mutterschutz: { aktiv: true },
          schwerbehindert: true,
          kalenderGeheim: "ALT-KAL-GEHEIM",
        }),
      ], {
        betreiberNotiz: "INTERNE-BETREIBER-NOTIZ-XYZ",
        konditionen: "SONDERPREIS-INTERN",
        rechnung: { nr: "R-INTERN-99" },
        aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
        abweichungen: { "alt1|2020-01-10": "F", [`a1|${HEUTE}`]: "F", [`b1|${HEUTE}`]: "F" },
        abwesenheiten: [
          { id: "ab1", personId: "a1", art: "krank", von: "2020-01-01", bis: "2020-01-02", notiz: "SENSIBEL-DIAGNOSE-ALT" },
          { id: "ab2", personId: "b1", art: "urlaub", von: "2026-10-01", bis: "2026-10-02", notiz: "B1-PRIVAT" },
        ],
        anfragen: [
          { id: "q1", personId: "a1", typ: "urlaub", von: "2026-12-20", bis: "2026-12-21", status: "offen", text: "Eigener Wunsch" },
          { id: "q2", personId: "b1", partnerId: "a1", typ: "tausch", von: "2026-12-22", bis: "2026-12-22", status: "offen",
            text: "FREMD-TAUSCH-TEXT", antwort: "FREMD-ANTWORT", interessenten: ["s1"] },
        ],
        protokoll: [
          { id: "pr1", personId: "a1", zeit: "2026-10-01", text: "Eigener Eintrag" },
          { id: "pr2", personId: "b1", zeit: "2026-10-01", text: "FREMD-PROTOKOLL-B1" },
        ],
      }),
      betrieb("m2", [
        person("fl1", "leitung"),
        person("f1", "mitarbeiter", { notfallkontakt: "M2-GEHEIM-NOTFALL", iban: "DE99M2IBAN000000000001" }),
        person("falt", "mitarbeiter", { austritt: "2020-01-15" }),
      ], {
        abweichungen: { "falt|2020-01-10": "F" },
      }),
    ],
  }, { durch: "S24-09" });

  const zugaenge = {
    L1: ["S249-LEIT-0001", "leitung", "l1", "m1"],
    A1: ["S249-MITA-0002", "mitarbeiter", "a1", "m1"],
    P1: ["S249-PLAN-0003", "planer", "p1", "m1"],
    R1: ["S249-BTRR-0004", "betriebsrat", "r1", "m1"],
    S1: ["S249-SUBP-0005", "subplaner", "s1", "m1"],
    FL1: ["S249-M2LT-0006", "leitung", "fl1", "m2"],
    BE: ["S249-BETR-0007", "betreiber", null, null],
  };
  for (const [k, [code, rolle, pid, mid]] of Object.entries(zugaenge)) {
    await kontoSchreiben(store, ablageSchluessel(code), {
      name: k,
      bestand: RAUM,
      rolle,
      person: pid,
      betrieb: mid === "m2" ? 1 : 0,
      ...(mid ? { mandantId: mid } : {}),
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const login = await anfrage("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
    expect(login.d.token, `${k}: ${login.text}`).toBeTruthy();
    TOKENS[k] = login.d.token;
  }

  // Sicherungsschlüssel (Umfang "betrieb") für m1 anlegen
  const skRes = await anfrage("/api/sicherungsschluessel", {
    methode: "POST",
    token: TOKENS.L1,
    rumpf: { tage: 7, umfang: "betrieb", zweck: "datensicherung" },
  });
  expect(skRes.status, skRes.text).toBe(200);
  TOKENS.SK_BETRIEB = skRes.d.schluessel;
  ({ qs: vaQs } = await vollausgabeFreigabeEinrichten(store, { raum: RAUM, mandantId: "m1" }));
}, LIMIT);

afterAll(async () => {
  delete process.env.CENTRIC_LOESCHBUCH;
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  delete process.env.CENTRIC_REGELREGISTER_SCHREIBEN;
  await rm(wurzel, { recursive: true, force: true });
  await rm(zustand, { recursive: true, force: true });
});

describe("1. LOESCHWIRKUNG_FREIGEGEBEN=false & Regelregister", () => {
  it("LOESCHWIRKUNG_FREIGEGEBEN und REGELREGISTER_WIRKSAM sind strikt false", () => {
    expect(RR.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(RR.REGELREGISTER_WIRKSAM).toBe(false);
  });

  it("wirksameRegeln lässt die Tafel unverändert zurück", () => {
    const fakeRegister = {
      format: 1,
      regeln: {
        plandaten: { versionen: [{ nr: 1, status: "vorlaeufig", gueltigAb: "2020-01-01" }] },
      },
      historie: [],
    };
    const eff = RR.wirksameRegeln(LR.LOESCHREGELN, fakeRegister, HEUTE);
    expect(eff).toBe(LR.LOESCHREGELN);
  });

  it("einrichtungsAufbewahrungPruefen bleibt im Vorschaumodus (geloescht: 0)", async () => {
    const erg = await EZ.einrichtungsAufbewahrungPruefen(store);
    expect(erg.modus).toBe("vorschau");
    expect(erg.loeschwirkungFreigegeben).toBe(false);
    expect(erg.geloescht).toBe(0);
  });

  it("GET /api/regelregister verweigert Nicht-Betreiber (403) und liefert loeschwirkung.freigegeben=false", async () => {
    expect((await anfrage("/api/regelregister", { token: TOKENS.L1 })).status).toBe(403);
    expect((await anfrage("/api/regelregister", { token: TOKENS.A1 })).status).toBe(403);
    // Betreiber ohne zweiten Faktor -> 403
    expect((await anfrage("/api/regelregister", { token: TOKENS.BE })).status).toBe(403);
    // Betreiber mit zweitem Faktor in Sitzung -> 200 mit freigegeben: false
    const { token: be2fa } = await sitzungAnlegen({
      bestand: RAUM, name: "BE-2FA", rolle: "betreiber", person: null, betrieb: 0, zweifaktor: true,
    }, 60 * 60 * 1000);
    const res = await anfrage("/api/regelregister", { token: be2fa });
    expect(res.status, res.text).toBe(200);
    expect(res.d.loeschwirkung).toEqual({ freigegeben: false });
    keineDiagnoseLeaks(res.text);
  }, LIMIT);
});

describe("2. src/aufbewahrung.js & Aufbewahrungsgrenzen", () => {
  it("src/aufbewahrung.js exportiert dieselbe Logik wie server/lib/aufbewahrung.mjs", () => {
    expect(SrcA.VORGABE).toBe(A.VORGABE);
    expect(SrcA.PLANDATEN_MINDEST).toBe(24);
    expect(SrcA.stichtage).toBe(A.stichtage);
    expect(SrcA.vorschau).toBe(A.vorschau);
    expect(SrcA.raeumen).toBe(A.raeumen);
    expect(SrcA.anonymisiere).toBe(A.anonymisiere);
    expect(SrcA.aufbewahrungFehler).toBe(A.aufbewahrungFehler);
    expect(SrcA.datenschutzModus).toBe(A.datenschutzModus);
  });

  it("datenschutzModus Vorgabe ist 'vorschau' (auch bei unbekanntem Wert)", () => {
    expect(A.datenschutzModus(undefined)).toBe("vorschau");
    expect(A.datenschutzModus("")).toBe("vorschau");
    expect(A.datenschutzModus("quatsch")).toBe("vorschau");
    expect(A.datenschutzModus("aus")).toBe("aus");
    expect(A.datenschutzModus("an")).toBe("an");
  });

  it("stichtage erzwingt PLANDATEN_MINDEST=24 Monate und aufbewahrungFehler weist ungültige Werte ab", () => {
    const s = A.stichtage({ aufbewahrung: { plandatenMonate: 3, stammdatenMonate: 6, gruendeMonate: 3 } }, "2026-12-20");
    expect(s.plan).toBe("2024-12-20");
    expect(A.aufbewahrungFehler({ plandatenMonate: Infinity })).toBeTruthy();
    expect(A.aufbewahrungFehler({ plandatenMonate: -1 })).toBeTruthy();
    expect(A.aufbewahrungFehler({ plandatenMonate: 1.5 })).toBeTruthy();
    expect(A.aufbewahrungFehler({ plandatenMonate: NaN })).toBeTruthy();
    expect(A.aufbewahrungFehler("ungueltig")).toBeTruthy();
    expect(A.aufbewahrungFehler({ zuletztGeraeumt: "2026-02-30" })).toBeTruthy();
    expect(A.aufbewahrungFehler({ plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 })).toBeNull();
  });

  it("anonymisiere entfernt PII, Art.-9-Angaben und Geheimnisfelder, erhält aber id und anonym=true", () => {
    const anon = A.anonymisiere({
      id: "p42",
      vorname: "Erika",
      nachname: "Musterfrau",
      email: "erika@beispiel.de",
      telefon: "0170123456",
      personalnummer: "4711",
      iban: "DE123",
      steuerId: "12345",
      sozialversicherung: "SV123",
      mutterschutz: { aktiv: true },
      schwerbehindert: true,
      kalenderGeheim: "KAL-SEC",
      pushSchluessel: { endpoint: "x" },
      zustellung: { mail: "x" },
      kontobuchungen: [{ id: "b1", wert: 2, grund: "GEHEIM-GRUND" }],
    });
    expect(anon.id).toBe("p42");
    expect(anon.anonym).toBe(true);
    expect(anon.vorname).toBe("");
    expect(anon.email).toBe("");
    expect(anon.telefon).toBe("");
    expect(anon.personalnummer).toBe("");
    for (const f of ["iban", "steuerId", "sozialversicherung", "mutterschutz", "schwerbehindert", "kalenderGeheim", "pushSchluessel", "zustellung"]) {
      expect(f in anon).toBe(false);
    }
    expect(anon.kontobuchungen[0].grund).toBe("");
  });

  it("vorschau/raeumen respektieren Sperrmengen (gesperrt)", () => {
    const m = {
      id: "t1",
      aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
      personen: [{ id: "x1", vorname: "A", nachname: "B", austritt: "2020-01-01" }],
      abweichungen: { "x1|2020-01-01": "F" },
      abwesenheiten: [{ id: "ab1", personId: "x1", von: "2020-01-01", bis: "2020-01-02", notiz: "Geheim" }],
    };
    const gesperrt = new Set(["plan", "stamm", "grund", "planerRueckgaengig"]);
    const v = A.vorschau(m, "2026-12-20", { gesperrt });
    expect(v.gesamt).toBe(0);
    const r = A.raeumen(m, "2026-12-20", { gesperrt });
    expect(r.mandant.personen[0].anonym).toBeUndefined();
    expect(r.mandant.abweichungen["x1|2020-01-01"]).toBe("F");
    expect(r.mandant.abwesenheiten[0].notiz).toBe("Geheim");
  });
});

describe("3. Datenschutzlauf: Vorschau als Vorgabe & fail-closed", () => {
  it("Vorgabemodus 'vorschau' meldet Fälliges, verändert den Bestand aber nicht", async () => {
    const vorher = await B.bestandLesenStreng(store, RAUM);
    const vermerk = await D.datenschutzLauf(store, { jetzt: new Date("2026-12-20T03:00:00Z"), spur: false });
    expect(vermerk.modus).toBe("vorschau");
    expect(vermerk.geaendert).toEqual([]);
    expect(vermerk.faellig.length).toBeGreaterThan(0);
    const nachher = await B.bestandLesenStreng(store, RAUM);
    expect(nachher.stand).toBe(vorher.stand);
  }, LIMIT);

  it("ungültige Aufbewahrungsfrist wird im Datenschutzlauf übersprungen und gemeldet", async () => {
    const tmpRaum = "s24-09-badfrist";
    const tmpDir = await mkdtemp(path.join(tmpdir(), "centric-s24-09-bad-"));
    const prevDaten = process.env.CENTRIC_DATEN;
    try {
      const { getStore: getIsolatedStore } = await import("../server/lib/ablage.mjs");
      process.env.CENTRIC_DATEN = tmpDir;
      const isoStore = getIsolatedStore({ name: "centric", consistency: "strong" });
      await B.bestandSchreiben(isoStore, tmpRaum, {
        version: 9,
        mandanten: [
          betrieb("mbad", [person("p1", "mitarbeiter", { austritt: "2020-01-01" })], {
            aufbewahrung: { plandatenMonate: -5, stammdatenMonate: 6, gruendeMonate: 3 },
          }),
        ],
      }, { durch: "S24-09" });
      const vermerk = await D.datenschutzLauf(isoStore, { jetzt: new Date("2026-12-20T03:00:00Z"), spur: false, modus: "an" });
      expect(vermerk.fehler.some((f) => f.raum === tmpRaum && f.betrieb === "mbad")).toBe(true);
      const nachher = await B.bestandLesenStreng(isoStore, tmpRaum);
      expect(nachher.bestand.mandanten[0].personen[0].anonym).toBeUndefined();
    } finally {
      process.env.CENTRIC_DATEN = prevDaten;
      await rm(tmpDir, { recursive: true, force: true });
    }
  }, LIMIT);
});

describe("4. Mandantentrennung & 0 Diagnose-/PII-Leaks im Export", () => {
  it("GET /api/auskunft (selbst): keine Fremddaten, keine rohen Geheimnisfelder, keine Diagnose-Leaks", async () => {
    const res = await anfrage("/api/auskunft", { token: TOKENS.A1 });
    expect(res.status, res.text).toBe(200);
    expect(res.kopf.get("cache-control")).toBe("no-store");
    expect(res.kopf.get("x-content-type-options")).toBe("nosniff");
    expect(res.d.format).toBe("centric-auskunft");
    expect(res.d.umfang).toBe("selbst");
    expect(res.d.person.id).toBe("a1");

    // S24-09 Bugfix: rohe technische Geheimnisfelder dürfen nicht in person leaken
    for (const f of ["kalenderGeheim", "kalenderVerweis", "kalenderStand", "pushSchluessel", "zustellung"]) {
      expect(f in res.d.person, `Geheimfeld ${f} in person gefunden`).toBe(false);
    }
    expect(res.text).not.toContain("GEHEIM-KAL-12345");
    expect(res.text).not.toContain("VERWEIS-KAL-12345");
    expect(res.text).not.toContain("PUSH-AUTH-SECRET");
    expect(res.text).not.toContain("geheim-zustellung@beispiel.de");

    // Mandanten- und Drittdatentrennung
    expect(res.text).not.toContain("M2-GEHEIM-NOTFALL");
    expect(res.text).not.toContain("DE99M2IBAN");
    expect(res.text).not.toContain("B1Notfall");
    expect(res.text).not.toContain("B1-PRIVAT");
    expect(res.text).not.toContain("FREMD-TAUSCH-TEXT");
    expect(res.text).not.toContain("FREMD-ANTWORT");
    expect(res.text).not.toContain("FREMD-PROTOKOLL-B1");
    expect(res.text).not.toContain("INTERNE-BETREIBER-NOTIZ-XYZ");
    const fremdAntrag = res.d.antraege.find((a) => a.id === "q2");
    expect(fremdAntrag).toMatchObject({ id: "q2", fremderAntrag: true });
    expect("personId" in fremdAntrag).toBe(false);
    expect("text" in fremdAntrag).toBe(false);
    expect("antwort" in fremdAntrag).toBe(false);
    expect("interessenten" in fremdAntrag).toBe(false);

    keineDiagnoseLeaks(res.text);
  }, LIMIT);

  it("GET /api/auskunft?person=... (Leitung): kein PII-Übergriff, keine Geheimnisse, keine Fremdmandanten", async () => {
    const eigen = await anfrage("/api/auskunft?person=a1", { token: TOKENS.L1 });
    expect(eigen.status, eigen.text).toBe(200);
    for (const geheim of [
      "DE89370400440532013000", "12345678901", "12010190M123", "KontaktGeheim 0170",
      "alt@beispiel.de", "GEHEIM-KAL-12345", "VERWEIS-KAL-12345", "PUSH-AUTH-SECRET",
      "geheim-zustellung@beispiel.de", "INTERNE-BETREIBER-NOTIZ-XYZ", "M2-GEHEIM-NOTFALL",
    ]) {
      expect(eigen.text, `Leak: ${geheim}`).not.toContain(geheim);
    }
    expect("protokoll" in eigen.d).toBe(false);
    expect("konto" in eigen.d).toBe(false);
    expect("betriebsprotokoll" in eigen.d).toBe(false);
    keineDiagnoseLeaks(eigen.text);

    const fremd = await anfrage("/api/auskunft?person=f1", { token: TOKENS.L1 });
    expect(fremd.status).toBe(404);
    expect(fremd.text).not.toContain("M2-GEHEIM-NOTFALL");
    keineDiagnoseLeaks(fremd.text);

    // Andere Rollen dürfen fremde Auskunft nicht erstellen
    for (const tok of [TOKENS.A1, TOKENS.P1, TOKENS.R1, TOKENS.S1]) {
      const deny = await anfrage("/api/auskunft?person=b1", { token: tok });
      expect(deny.status).toBe(403);
      expect(deny.text).not.toContain("B1Notfall");
    }
    expect((await anfrage("/api/auskunft", { token: TOKENS.BE })).status).toBe(403);
  }, LIMIT);

  it("GET /api/vollausgabe: Leitung und Sicherungsschlüssel (betrieb) sind mandantenrein und ohne Geheimnisse/Betreiberinterna", async () => {
    for (const [label, tok] of [["Leitung", TOKENS.L1], ["Sicherungsschlüssel", TOKENS.SK_BETRIEB]]) {
      const res = await anfrage(tok === TOKENS.L1 ? `/api/vollausgabe?${vaQs}` : "/api/vollausgabe", { token: tok });
      expect(res.status, `${label}: ${res.text}`).toBe(200);
      expect(res.kopf.get("cache-control")).toBe("no-store");
      expect(res.d.mandantId).toBe("m1");
      expect(res.d.bestand.mandanten.map((m) => m.id)).toEqual(["m1"]);
      expect(res.d.personaldaten).toBe(false);
      expect(res.d.inhalt).toBe("leitung");
      for (const verboten of [
        "M2-GEHEIM-NOTFALL", "DE99M2IBAN", "falt",
        "DE89370400440532013000", "12345678901", "12010190M123", "KontaktGeheim 0170", "alt@beispiel.de",
        "GEHEIM-KAL-12345", "VERWEIS-KAL-12345", "PUSH-AUTH-SECRET", "geheim-zustellung@beispiel.de",
        "INTERNE-BETREIBER-NOTIZ-XYZ", "SONDERPREIS-INTERN", "R-INTERN-99",
      ]) {
        expect(res.text, `${label} Leak: ${verboten}`).not.toContain(verboten);
      }
      keineDiagnoseLeaks(res.text);
    }

    for (const tok of [TOKENS.A1, TOKENS.P1, TOKENS.R1, TOKENS.S1, TOKENS.BE]) {
      expect((await anfrage("/api/vollausgabe", { token: tok })).status).toBe(403);
    }
  }, LIMIT);
});

describe("5. CENTRIC_LOESCHBUCH=true aktiv (inkl. Sicherungsschlüssel-Tor)", () => {
  beforeEach(() => {
    process.env.CENTRIC_LOESCHBUCH = "true";
    LB.loeschbuchVergessen();
  });
  afterEach(() => {
    delete process.env.CENTRIC_LOESCHBUCH;
    LB.loeschbuchVergessen();
  });

  it("gesundes Löschbuch: Auskunft und Vollausgabe (Leitung & Sicherungsschlüssel) -> 200", async () => {
    expect((await anfrage("/api/auskunft", { token: TOKENS.A1 })).status).toBe(200);
    expect((await anfrage(`/api/vollausgabe?${vaQs}`, { token: TOKENS.L1 })).status).toBe(200);
    expect((await anfrage("/api/vollausgabe", { token: TOKENS.SK_BETRIEB })).status).toBe(200);
  }, LIMIT);

  it("beschädigtes Löschbuch: 503 LOESCHBUCH für Auskunft, Vollausgabe Leitung UND Sicherungsschlüssel (S24-09 Bugfix)", async () => {
    const pfad = path.join(zustand, LB.LOESCHBUCH_DATEI);
    const original = await readFile(pfad, "utf8");
    try {
      await writeFile(pfad, "{kaputt", "utf8");
      LB.loeschbuchVergessen();

      for (const [label, url, tok] of [
        ["Auskunft A1", "/api/auskunft", TOKENS.A1],
        ["Vollausgabe L1", `/api/vollausgabe?${vaQs}`, TOKENS.L1],
        ["Vollausgabe SK_BETRIEB", "/api/vollausgabe", TOKENS.SK_BETRIEB],
      ]) {
        const res = await anfrage(url, { token: tok });
        expect(res.status, `${label}: ${res.text}`).toBe(503);
        expect(res.d.code, label).toBe("LOESCHBUCH");
        expect(res.text).not.toContain("Vora1");
        expect(res.text).not.toContain("Vorl1");
        keineDiagnoseLeaks(res.text);
      }
    } finally {
      await writeFile(pfad, original, "utf8");
      LB.loeschbuchVergessen();
    }
  }, LIMIT);

  it("gelöschter Raum im Löschbuch (art: 'raum'): 503 LOESCHBUCH auch für Sicherungsschlüssel", async () => {
    const pfad = path.join(zustand, LB.LOESCHBUCH_DATEI);
    const original = await readFile(pfad, "utf8");
    try {
      const b = JSON.parse(original);
      LB.eintragAnhaengen(b, { art: "raum", raum: RAUM }, HEUTE, PFEFFER);
      await LB.loeschbuchSchreiben(zustand, b, { pfeffer: PFEFFER });
      LB.loeschbuchVergessen();

      for (const tok of [TOKENS.L1, TOKENS.SK_BETRIEB]) {
        const res = await anfrage(tok === TOKENS.L1 ? `/api/vollausgabe?${vaQs}` : "/api/vollausgabe", { token: tok });
        expect(res.status, res.text).toBe(503);
        expect(res.d.code).toBe("LOESCHBUCH");
        expect(res.text).not.toContain("Betrieb m1");
        keineDiagnoseLeaks(res.text);
      }
    } finally {
      await writeFile(pfad, original, "utf8");
      LB.loeschbuchVergessen();
    }
  }, LIMIT);

  it("ungültige Fristen in loeschlaufVorbereiten -> ungueltig (fail-closed)", async () => {
    const { loeschlaufVorbereiten } = await import("../server/lib/loeschlauf.mjs");
    const l = loeschlaufVorbereiten(
      { mandanten: [betrieb("m1", [person("p1")], { aufbewahrung: { plandatenMonate: -1 } })] },
      "m1", HEUTE, { vorschau: true },
    );
    expect("ungueltig" in l).toBe(true);
  });
});

describe("6. POST /api/loeschlauf (Rollen, Zwei-Schritt, Mandantentrennung)", () => {
  it("nur Leitung darf POST /api/loeschlauf aufrufen (403 für andere Rollen)", async () => {
    for (const tok of [TOKENS.A1, TOKENS.P1, TOKENS.R1, TOKENS.S1, TOKENS.SK_BETRIEB]) {
      const res = await anfrage("/api/loeschlauf", { methode: "POST", token: tok, rumpf: { vorschau: true } });
      expect(res.status).toBe(403);
    }
  }, LIMIT);

  it("Vorschau schreibt nichts; falsche Bestätigung -> 409; gültige Bestätigung anonymisiert nur eigenen Mandanten m1", async () => {
    const v = await anfrage("/api/loeschlauf", { methode: "POST", token: TOKENS.L1, rumpf: { vorschau: true } });
    expect(v.status, v.text).toBe(200);
    expect(v.d.ausgefuehrt).toBe(false);
    expect(v.d.faellig).toBe(true);
    expect(v.d.kennung).toMatch(/^[0-9a-f]{32}$/);

    // Noch nichts gelöscht
    let stand = await B.bestandLesenStreng(store, RAUM);
    expect(stand.bestand.mandanten[0].personen.find((p) => p.id === "alt1").anonym).toBeUndefined();

    // Falsche Bestätigung -> 409
    const pilotFreigabe = {
      berechtigtePersonId: "del-m1",
      primaerKanal: "email",
      bestaetigungsKanal: "telefon",
      zweiterKontaktwegBestaetigt: true,
      bestaetigungsRef: "call-del-m1",
    };
    const falsch = await anfrage("/api/loeschlauf", {
      methode: "POST", token: TOKENS.L1, rumpf: { bestaetigt: "0".repeat(32), pilotFreigabe },
    });
    expect(falsch.status).toBe(409);
    expect(falsch.d.code).toBe("LOESCHLAUF_VORSCHAU_VERALTET");

    // Gültige Bestätigung -> führt nur für m1 aus, m2 bleibt unberührt
    const exec = await anfrage("/api/loeschlauf", {
      methode: "POST", token: TOKENS.L1, rumpf: { bestaetigt: v.d.kennung, pilotFreigabe },
    });
    expect(exec.status, exec.text).toBe(200);
    expect(exec.d.ausgefuehrt).toBe(true);

    stand = await B.bestandLesenStreng(store, RAUM);
    const alt1 = stand.bestand.mandanten[0].personen.find((p) => p.id === "alt1");
    expect(alt1.anonym).toBe(true);
    expect(alt1.iban).toBeUndefined();
    expect(alt1.steuerId).toBeUndefined();
    expect(alt1.mutterschutz).toBeUndefined();
    expect(alt1.kalenderGeheim).toBeUndefined();
    expect(stand.bestand.mandanten[0].abwesenheiten.find((a) => a.id === "ab1").notiz).toBe("");
    // Mandant m2 unberührt!
    const falt = stand.bestand.mandanten[1].personen.find((p) => p.id === "falt");
    expect(falt.anonym).toBeUndefined();
    expect(stand.bestand.mandanten[1].abweichungen["falt|2020-01-10"]).toBe("F");
  }, LIMIT);
});
