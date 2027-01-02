/* ==========================================================================
   KN-1 — KLARNAMEN-PFAD FÜR CENTRIC INTELLIGENCE (OP-11)

   Prüft alle 7 Anforderungen des Betreiberauftrags (28.12.2026 / 01.01.2027)
   ausschließlich mit synthetischen Daten, ohne Netz und ohne Live-KI-Aufrufe:
   1. Faktenpaket-Modus `klarnamen`: Anzeigename als `label`/`bezugLabel`,
      keine Aliase, keine interne Personen-ID im Paket, Homonyme über
      `(raum, betriebId, id)` im serverseitigen `personenIndex` getrennt.
   2. Leck-Prüfung: eigene Betriebspersonen/-bezeichnungen im Klarnamen-Modus
      erlaubt; GESUNDHEIT (inkl. K, KK, BV, AU, MS …), KONTAKT, IBAN,
      GEBURTSDATUM, PERSONALNUMMER, ZUGANG, RAUM, GEO, KENNUNG_ROH, DRITTE
      (inkl. Notfallkontakte), SCHRIFT und FELD_VERBOTEN ausnahmslos gesperrt.
   3. Modellantwort-Prüfung: Personenbezug über `id`-Referenzen / exakte
      Bestandstreffer; unbekannte Namen und synthetische Aliase abgelehnt.
   4. Gate: Klarnamen strikt nur bei `klarnamenUebermittlungPruefen(...).ok`
      (`zeroTraining`, `loeschfristTage <= 7`, Google `<= 55` Tage
      Missbrauchsüberwachung bei ausgeschalteten optionalen Logs).
   5. Transport: `:generateContent` ohne `store`-Feld, keine Interactions-API,
      Klarnamen-Systemanweisung bei `namensModus === "klarnamen"`.
   6. Ehrliche UI-/Governance-/Datenschutz-Texte ohne Pseudonym-Versprechen.
   7. `alias`-Standardpfad bleibt unverändert (fail closed ohne Gate).
   ========================================================================== */

import { describe, it, expect, vi } from "vitest";
import { faktenpaketBilden } from "../server/lib/intelligence/faktenpaket.mjs";
import { pruefeFaktenpaketKlarnamen } from "../server/lib/intelligence/schemas.mjs";
import {
  sperrlisteBilden,
  leckPruefen,
  textPruefen,
  istKrankheitsDienstartKuerzel,
} from "../server/lib/intelligence/leckpruefung.mjs";
import {
  KLARNAMEN_POLITIK_STANDARD,
  GOOGLE_MISSBRAUCH_AUSNAHME,
  klarnamenUebermittlungPruefen,
  klarnamenZuordnungPruefen,
} from "../server/lib/intelligence/gateway/namenspolitik.mjs";
import {
  klarnamenLiveGate,
  erzeugeLiveAnbieter,
  LIVE_SCHALTER_NAME,
  LIVE_SCHLUESSEL_NAME,
} from "../server/lib/intelligence/gateway/anbieter-live.mjs";
import { ausgabePruefen, erlaubtAusPaket, unbekannteNamenVorhanden } from "../server/lib/intelligence/gateway/pruefer.mjs";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
import { erzeugeAudit, betriebKennung } from "../server/lib/intelligence/gateway/audit.mjs";
import { erzeugeErgebnisSpeicher } from "../server/lib/intelligence/gateway/ergebnis.mjs";
import { klarnamenAntwortPruefen } from "../server/lib/intelligence/funktionen/personenzuordnung-pruefung.mjs";
import {
  erzeugeHttpTransport,
  GEMINI_SYSTEM_ANWEISUNG,
  GEMINI_KLARNAMEN_SYSTEM_ANWEISUNG,
} from "../server/lib/intelligence/transport/http-transport.mjs";
import { KATEGORIE_TEXT } from "../server/lib/intelligence/transparenz.mjs";
import { kiAnbieterGrundsatz } from "../server/lib/intelligence/governance.mjs";
import { erzeugeProduktivesGeminiGateway } from "../server/lib/intelligence/transport/gemini-server.mjs";
import { erzeugeProduktivenGeminiDispatcher } from "../server/lib/intelligence/transport/gemini-dispatcher.mjs";
import { GEMINI_ENV_NAMEN, geminiLaufzeitStatus } from "../server/lib/intelligence/transport/gemini-status.mjs";
import { erzeugeSchluesselbund, SCHLUESSEL_NAMEN } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { erzeugeKiLoeschkontrolle, erzeugeKlarnamenGateAdapter, TAG_MS } from "../server/lib/ki-loeschkontrolle.mjs";
import { KI_STEUERUNG_TEXTE } from "../src/ansichten/ki-steuerung.jsx";
import { KI_GRUNDLAGEN_TEXTE } from "../src/komponenten/ki-grundlagen.jsx";
import { GOVERNANCE_TEXTE } from "../src/ansichten/intelligence/Governance.jsx";
import { KI_DATENSCHUTZ_HINWEIS } from "../src/lib/ki-datenschutz-hinweis.js";
import {
  VERSIONEN,
  ZR,
  S,
  vollQuelle,
  schluesselbundTest,
  registryTest,
  KOSTEN_TEST,
  testLimits,
  NAMENSPOLITIK_TEST,
} from "./intelligence-gateway-fixture.mjs";

const AN = { prozess: () => "an", laufzeit: () => "an" };
const code = async (p) => { try { await p; return "ok"; } catch (e) { return e.code || String(e); } };
const codeSync = (f) => { try { f(); return "ok"; } catch (e) { return e.code || String(e); } };

const knBetrieb = () => ({
  id: "m-kn1",
  name: "Seniorenheim Sonnenhof",
  kontaktName: "Hausverwaltung Nord",
  einheiten: [
    { id: "e1", name: "Wohnbereich Lindenhof" },
    { id: "pool", name: "Springerpool", pool: true },
  ],
  dienstarten: [
    { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00" },
    { id: "S", kurz: "S", name: "Spät", start: "13:30", ende: "21:30" },
    { id: "K", kurz: "K", name: "Krank", start: "00:00", ende: "00:00" },
    { id: "KK", kurz: "KK", name: "Kinderkrank", start: "00:00", ende: "00:00" },
    { id: "BV", kurz: "BV", name: "Beschäftigungsverbot", start: "00:00", ende: "00:00" },
    { id: "X9", kurz: "X9", name: "Krankheitstag", start: "00:00", ende: "00:00" },
  ],
  qualifikationen: [{ id: "pfk" }, { id: "masern", nurStatus: true }],
  zyklus: { tage: ["F", "S", "K", "BV", "-"] },
  einsatzorte: [{ id: "o1", name: "Haus Elbblick", lat: 53.07516, lng: 8.80777, radius: 150 }],
  personen: [
    {
      id: "l1",
      vorname: "Lena",
      nachname: "Brandt",
      rolle: "leitung",
      bereich: "e1",
      wochenstunden: 40,
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    },
    {
      id: "ma-001",
      vorname: "Anna",
      nachname: "Müller",
      rolle: "mitarbeiter",
      bereich: "e1",
      wochenstunden: 30,
      email: "anna.mueller@example.org",
      telefon: "+49 171 2345678",
      personalnummer: "100234",
      geburtsdatum: "1990-05-12",
      iban: "DE89370400440532013000",
      notfallkontakt: { name: "Klaus Notfallkontakt", telefon: "0151 55566677" },
      mutterschutz: { aktiv: true, entbindung: "2027-02-01" },
      qualifikationen: ["pfk", "masern"],
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    },
    {
      id: "ma-002",
      vorname: "Anna",
      nachname: "Müller",
      rolle: "mitarbeiter",
      bereich: "e1",
      wochenstunden: 39,
      qualifikationen: ["pfk"],
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    },
    {
      id: "ma-003",
      vorname: "Jörg",
      nachname: "Weberknecht",
      rolle: "mitarbeiter",
      bereich: "pool",
      springer: true,
      wochenstunden: 20,
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "pool" }],
    },
  ],
  abweichungen: {
    "ma-001|2026-11-03": "F",
    "ma-001|2026-11-04": "K",
    "ma-001|2026-11-05": "KK",
    "ma-001|2026-11-06": "BV",
    "ma-001|2026-11-07": "X9",
    "ma-002|2026-11-03": "S",
  },
  abwesenheiten: [
    { id: "ab1", personId: "ma-001", von: "2026-11-10", bis: "2026-11-12", art: "krank", grund: "Grippe", anmerkung: "Diagnose J11" },
  ],
});

const knBestand = () => ({ version: 1, stand: 1, session: null, mandanten: [knBetrieb()] });

const GOOGLE_UEBERMITTLUNG = Object.freeze({
  anbieter: GOOGLE_MISSBRAUCH_AUSNAHME.anbieter,
  zeroTraining: true,
  loeschfristTage: 7,
  optionaleLogsAus: true,
  optionaleFristTage: 7,
  missbrauchsUeberwachungTage: 55,
  missbrauchsUeberwachungZweck: GOOGLE_MISSBRAUCH_AUSNAHME.zweck,
  gesundheitEnthalten: false,
});

describe("KN-1 Punkt 1: Faktenpaket-Modus klarnamen (ohne Aliase, interne ID nur serverseitig)", () => {
  it("setzt Anzeigename als label/bezugLabel, sendet keine Aliase oder interne IDs und trennt Homonyme über (raum, betriebId, id)", async () => {
    const erg = await faktenpaketBilden({
      sitzung: S.leitung,
      ladeBestand: knBestand,
      funktion: "F3",
      eingabe: { zeitraum: ZR },
      kontext: "kn1-auftrag-1",
      versionen: VERSIONEN,
      modus: "klarnamen",
    });
    expect(erg.modus).toBe("klarnamen");
    expect(erg.aliasKarte).toBeNull();
    expect(erg.paket.namensModus).toBe("klarnamen");
    expect(pruefeFaktenpaketKlarnamen(erg.paket)).toEqual({ ok: true, fehler: [] });

    const json = JSON.stringify(erg.paket);
    expect(json).toContain("Anna Müller");
    expect(json).toContain("Wohnbereich Lindenhof");
    expect(json).not.toMatch(/\b[PEOD]_[BCDFGHJKLMNPQRSTVWXZ]{8}\b/);
    for (const geheim of ["ma-001", "ma-002", "ma-003", "l1", "m-kn1", "raum-a", "Sonnenhof", "100234", "1990-05-12", "DE8937", "+49", "anna.mueller@", "Notfallkontakt", "Grippe", "Diagnose", "mutterschutz", "masern"]) {
      expect(json, geheim).not.toContain(geheim);
    }

    // Krankheits-/Schutz-Dienstartkürzel (K, KK, BV, X9) werden nicht übermittelt
    const dienste = erg.paket.fakten.filter((f) => f.feld === "schicht.dienst").map((f) => f.wert);
    expect(dienste).toContain("F");
    expect(dienste).toContain("S");
    for (const kCode of ["K", "KK", "BV", "X9"]) {
      expect(dienste, kCode).not.toContain(kCode);
    }

    // Personenindex ist nicht serialisierbar und trennt beide „Anna Müller“ exakt über (raum, betriebId, id)
    expect(() => JSON.stringify(erg.personenIndex)).toThrow();
    const homonyme = erg.personenIndex.personen.filter((p) => p.klarname === "Anna Müller");
    expect(homonyme.map((p) => p.id).sort()).toEqual(["ma-001", "ma-002"]);
    expect(klarnamenZuordnungPruefen(erg.personenIndex.personen, [
      { id: "ma-002", raum: "raum-a", betriebId: "m-kn1", klarname: "Anna Müller" },
      { id: "ma-001", raum: "raum-a", betriebId: "m-kn1", klarname: "Anna Müller" },
    ]).ok).toBe(true);
    expect(klarnamenZuordnungPruefen(erg.personenIndex.personen, [
      { id: "ma-001", raum: "raum-b", betriebId: "m-kn1" },
    ])).toMatchObject({ ok: false, grund: "zuordnung_unbekannt_oder_fremder_mandant" });
  });

  it("verwirft Krankheits-Dienstart im Bezug mit KI_LECK und lehnt ungültigen Namensmodus ab", async () => {
    expect(await code(faktenpaketBilden({
      sitzung: S.leitung,
      ladeBestand: knBestand,
      funktion: "F1",
      eingabe: { zeitraum: ZR },
      bezug: { personId: "ma-001", datum: "2026-11-04", schichtId: "K" },
      kontext: "kn1-bezug-k",
      versionen: VERSIONEN,
      modus: "klarnamen",
    }))).toBe("KI_LECK");

    expect(await code(faktenpaketBilden({
      sitzung: S.leitung,
      ladeBestand: knBestand,
      funktion: "F3",
      eingabe: { zeitraum: ZR },
      kontext: "kn1-bad-modus",
      versionen: VERSIONEN,
      modus: /** @type {any} */ ("roh"),
    }))).toBe("KI_EINGABE");
  });

  it("pruefeFaktenpaketKlarnamen lehnt Aliase, interne IDs und geschweifte Klammern ab", () => {
    const basis = {
      schemaVersion: "1.0",
      namensModus: "klarnamen",
      funktion: "F3",
      versionen: { schema: "1.0", positivliste: "1.0", engine: "1.0", regelstand: "r1", tarifstand: "t1" },
      zeitraum: ZR,
      fakten: [{ id: "f.0", feld: "person.wochenstunden", art: "zahl", wert: 30, einheit: "h", label: "Anna Müller" }],
    };
    expect(pruefeFaktenpaketKlarnamen(basis).ok).toBe(true);
    expect(pruefeFaktenpaketKlarnamen({ ...basis, fakten: [{ ...basis.fakten[0], alias: "P_BCDFGHJK" }] }).ok).toBe(false);
    expect(pruefeFaktenpaketKlarnamen({ ...basis, fakten: [{ ...basis.fakten[0], personId: "ma-001" }] }).ok).toBe(false);
    expect(pruefeFaktenpaketKlarnamen({ ...basis, fakten: [{ ...basis.fakten[0], label: "P_BCDFGHJK" }] }).ok).toBe(false);
    expect(pruefeFaktenpaketKlarnamen({ ...basis, fakten: [{ ...basis.fakten[0], label: "{{Anna}}" }] }).ok).toBe(false);
  });
});

describe("KN-1 Punkt 2: Leck-Prüfung im Klarnamen-Modus", () => {
  const sp = sperrlisteBilden(knBetrieb(), { raum: "raum-a" });

  it("erlaubt eigene Betriebspersonen und -bezeichnungen nur im Klarnamen-Modus", () => {
    const paket = {
      namensModus: "klarnamen",
      fakten: [
        { id: "f.0", feld: "schicht.dienst", art: "kennung", wert: "F", label: "Anna Müller", bezugLabel: "Wohnbereich Lindenhof" },
      ],
    };
    expect(leckPruefen(paket, sp, { modus: "klarnamen" })).toEqual({ ok: true, befunde: [] });
    // Im Alias-Modus bleiben eigene Namen weiter gesperrt
    const aliasErg = leckPruefen(paket, sp);
    expect(aliasErg.ok).toBe(false);
    expect(aliasErg.befunde.map((b) => b.kategorie)).toContain("KLARNAME");
    expect(leckPruefen(paket, sp, { modus: /** @type {any} */ ("frei") }).ok).toBe(false);
  });

  it("sperrt Gesundheit (inkl. K, KK, BV, X9), Kontakt, IBAN, Geburtsdatum, Personalnummer, Zugang, Raum, Geo, rohe ID und Dritte ausnahmslos", () => {
    const faelle = [
      ["anna.mueller@example.org", "KONTAKT"],
      ["+49 171 2345678", "KONTAKT"],
      ["DE89370400440532013000", "IBAN"],
      ["1990-05-12", "GEBURTSDATUM"],
      ["100234", "PERSONALNUMMER"],
      ["eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0", "ZUGANG"],
      ["raum-a", "RAUM"],
      ["Sonnenhof", "RAUM"],
      ["m-kn1", "RAUM"],
      ["53.07516, 8.80777", "GEO"],
      ["ma-001", "KENNUNG_ROH"],
      ["Krankmeldung", "GESUNDHEIT"],
      ["Mutterschutz", "GESUNDHEIT"],
      ["Dienst K", "GESUNDHEIT"],
      ["Schicht BV", "GESUNDHEIT"],
      ["Frau Siebert", "DRITTE"],
      ["Klaus Notfallkontakt", "DRITTE"],
      ["Wеberknecht", "SCHRIFT"],
    ];
    for (const [wert, erwartet] of faelle) {
      const r = textPruefen(wert, sp, { modus: "klarnamen" });
      expect(r.ok, wert).toBe(false);
      expect(r.befunde.map((b) => b.kategorie), wert).toContain(erwartet);
    }
    for (const kCode of ["K", "KK", "BV", "AU", "MS", "X9"]) {
      const r = leckPruefen({ fakten: [{ feld: "schicht.dienst", wert: kCode }] }, sp, { modus: "klarnamen" });
      expect(r.ok, kCode).toBe(false);
      expect(r.befunde.map((b) => b.kategorie), kCode).toContain("GESUNDHEIT");
      expect(istKrankheitsDienstartKuerzel(kCode, sp.gesundheitsDienste), kCode).toBe(true);
    }
    for (const normal of ["F", "S", "N", "TD", "Früh"]) {
      expect(istKrankheitsDienstartKuerzel(normal, sp.gesundheitsDienste), normal).toBe(false);
    }
  });
});

describe("KN-1 Punkt 3: Modellantwort-Prüfung (id-Referenzen & exakte Bestandstreffer)", () => {
  const sp = sperrlisteBilden(knBetrieb(), { raum: "raum-a" });
  const paket = {
    schemaVersion: "1.0",
    namensModus: "klarnamen",
    funktion: "F3",
    versionen: { schema: "1.0", positivliste: "1.0", engine: "1.0", regelstand: "r1", tarifstand: "t1" },
    zeitraum: ZR,
    fakten: [
      { id: "f.0", feld: "person.wochenstunden", art: "zahl", wert: 30, einheit: "h", label: "Anna Müller", bezugLabel: "Wohnbereich Lindenhof" },
      { id: "f.1", feld: "schicht.dienst", art: "kennung", wert: "F", label: "Anna Müller", datum: "2026-11-03" },
    ],
  };

  it("akzeptiert exakte Bestandstreffer und lehnt unbekannte Namen, Teilnamen, Dritte, Aliase und Gesundheit ab", () => {
    const erlaubt = erlaubtAusPaket(paket);
    expect(unbekannteNamenVorhanden("Für Anna Müller in Wohnbereich Lindenhof.", erlaubt)).toBe(false);
    expect(unbekannteNamenVorhanden("Für Max Mustermann.", erlaubt)).toBe(true);
    expect(unbekannteNamenVorhanden("Betroffen ist Klaus am 2026-11-03.", erlaubt)).toBe(true);
    expect(unbekannteNamenVorhanden("Für Anna am 2026-11-03.", erlaubt)).toBe(true);
    expect(unbekannteNamenVorhanden("Jörg Weberknecht hat Dienst F.", erlaubt)).toBe(true);

    expect(ausgabePruefen({
      ausgabe: { text: "Aus den Fakten für Anna Müller: person.wochenstunden beträgt 30 h." },
      paket,
      sperrliste: sp,
    }).ok).toBe(true);

    expect(ausgabePruefen({
      ausgabe: { text: "Vorschlag für Max Mustermann am 2026-11-03." },
      paket,
      sperrliste: sp,
    })).toMatchObject({ ok: false, codes: expect.arrayContaining(["P-06"]) });

    expect(ausgabePruefen({
      ausgabe: { text: "Betroffen ist P_BCDFGHJK am 2026-11-03." },
      paket,
      sperrliste: sp,
    })).toMatchObject({ ok: false, codes: expect.arrayContaining(["P-04"]) });

    expect(ausgabePruefen({
      ausgabe: { text: "Anna Müller hat Dienst K." },
      paket,
      sperrliste: sp,
    })).toMatchObject({ ok: false, codes: expect.arrayContaining(["P-06"]) });

    // Unbekannter Name in Baustein-Parameter wird ebenfalls abgelehnt
    expect(ausgabePruefen({
      ausgabe: { bausteine: [{ id: "ersatz", parameter: [{ name: "person", wert: "Max Mustermann" }] }] },
      paket,
      bausteinKatalog: { ersatz: { parameter: ["person"] } },
      sperrliste: sp,
    }).ok).toBe(false);
    expect(ausgabePruefen({
      ausgabe: { bausteine: [{ id: "ersatz", parameter: [{ name: "person", wert: "Anna Müller" }] }] },
      paket,
      bausteinKatalog: { ersatz: { parameter: ["person"] } },
      sperrliste: sp,
    }).ok).toBe(true);
  });

  it("klarnamenAntwortPruefen erzwingt interne id, Mandantentrennung und lehnt unbekannte Namen/Aliase/Gesundheit ab", () => {
    const kontext = { raum: "raum-a", betriebId: "m-kn1" };
    const personen = [
      { id: "ma-001", klarname: "Anna Müller", ...kontext },
      { id: "ma-002", klarname: "Anna Müller", ...kontext },
      { id: "fremd-1", klarname: "Erika Fremd", raum: "raum-b", betriebId: "m-kn1" },
    ];
    expect(klarnamenAntwortPruefen({
      kontext,
      personen,
      einheiten: [{ id: "e1", name: "Wohnbereich Lindenhof" }],
      ausgabeText: "Für Anna Müller in Wohnbereich Lindenhof.",
      zuordnungen: [{ personId: "ma-002", klarname: "Anna Müller" }],
    }).ok).toBe(true);

    for (const [eingabe, erwartet] of [
      [{ kontext, personen, zuordnungen: [{ personAlias: "P_BCDFGHJK" }] }, "SYNTHETISCHER_ALIAS_VERBOTEN"],
      [{ kontext, personen, zuordnungen: [{ personId: "fremd-1" }] }, "MANDANT_VERLETZUNG"],
      [{ kontext, personen, zuordnungen: [{ personId: "ma-999" }] }, "PERSON_UNBEKANNT"],
      [{ kontext, personen, zuordnungen: [{ personId: "ma-001", klarname: "Berta Anders" }] }, "NAME_ID_ABWEICHUNG"],
      [{ kontext, personen, ausgabeText: "Für Max Mustermann." }, "UNBEKANNTER_NAME"],
      [{ kontext, personen, ausgabeText: "Anna Müller ist P_BCDFGHJK." }, "SYNTHETISCHER_ALIAS_VERBOTEN"],
      [{ kontext, personen, ausgabeText: "Anna Müller hat Dienst K." }, "GESUNDHEIT_GESPERRT"],
    ]) {
      const r = klarnamenAntwortPruefen(eingabe);
      expect(r.ok, erwartet).toBe(false);
      expect(r.fehler.map((f) => f.code), erwartet).toContain(erwartet);
    }
  });
});

describe("KN-1 Punkt 4: Gate im Gateway & Live-Anbieter sowie generateContent-Transport ohne store", () => {
  let seq = 0;
  function memStore() {
    const daten = new Map();
    return {
      daten,
      async get(k) { return daten.has(k) ? structuredClone(daten.get(k)) : null; },
      async setJSON(k, v) { daten.set(k, structuredClone(v)); },
      async delete(k) { daten.delete(k); },
      async list({ prefix = "" } = {}) { return { blobs: [...daten.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
    };
  }
  function bauen(extra = {}) {
    const anbieter = extra.anbieter || erzeugeAttrappe({ modus: "ok" });
    const limits = testLimits({ tarifFuer: () => "intelligence", gesamtTagesCredits: 1000, gesamtHartTagesCredits: 2000 });
    const gw = erzeugeGateway({
      ...KOSTEN_TEST,
      anbieter,
      ladeBestand: knBestand,
      schluesselbund: schluesselbundTest(),
      registry: registryTest(),
      versionen: VERSIONEN,
      limits,
      audit: erzeugeAudit({ senke: () => {} }),
      schalter: AN,
      betriebAktiv: () => true,
      funktionenFreigegeben: ["F2", "F3"],
      faktenquelle: vollQuelle,
      namenspolitik: NAMENSPOLITIK_TEST,
      zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0 },
      schlafen: () => Promise.resolve(),
      zufallId: () => `Kn1Auftrag${String(++seq).padStart(6, "0")}`,
      ...extra,
    });
    return { gw, anbieter };
  }

  it("Gateway weist ungültige klarnamenUebermittlung fail-closed beim Start ab", () => {
    expect(codeSync(() => bauen({ klarnamenUebermittlung: GOOGLE_UEBERMITTLUNG }))).toBe("KI_INTERN");
    for (const schlecht of [
      { ...GOOGLE_UEBERMITTLUNG, zeroTraining: false },
      { ...GOOGLE_UEBERMITTLUNG, loeschfristTage: 8 },
      { ...GOOGLE_UEBERMITTLUNG, gesundheitEnthalten: true },
      { ...GOOGLE_UEBERMITTLUNG, missbrauchsUeberwachungTage: 56 },
      { ...GOOGLE_UEBERMITTLUNG, anbieter: "anderer" },
      { ...GOOGLE_UEBERMITTLUNG, optionaleLogsAus: false },
    ]) {
      expect(codeSync(() => bauen({ klarnamenPolitik: KLARNAMEN_POLITIK_STANDARD, klarnamenUebermittlung: schlecht })), JSON.stringify(schlecht)).toBe("KI_INTERN");
    }
  });

  it("Gateway sendet Klarnamen nur mit bestandenem Gate, ohne interne IDs/Aliase, ohne 30-Tage-Cache-Speicherung", async () => {
    const store = memStore();
    const bund = schluesselbundTest();
    const speicher = erzeugeErgebnisSpeicher({ store, schluesselbund: bund, modus: "an" });
    const anbieter = erzeugeAttrappe({
      modus: "skript",
      skript: (_nr, eingabe) => {
        expect(eingabe.paket.namensModus).toBe("klarnamen");
        const roh = JSON.stringify(eingabe.paket);
        expect(roh).toContain("Anna Müller");
        expect(roh).not.toContain("ma-001");
        expect(roh).not.toMatch(/\b[PEOD]_[BCDFGHJKLMNPQRSTVWXZ]{8}\b/);
        return { text: "Aus den Fakten für Anna Müller: person.wochenstunden beträgt 30 h." };
      },
    });
    const { gw } = bauen({
      anbieter,
      schluesselbund: bund,
      ergebnisSpeicher: speicher,
      kiVersionen: { prompt: "p1", pruefer: "pr1", bausteinKatalog: "b1", routerRegistry: "r1" },
      klarnamenPolitik: KLARNAMEN_POLITIK_STANDARD,
      klarnamenUebermittlung: GOOGLE_UEBERMITTLUNG,
    });
    const r = await gw.ausfuehren(S.leitung, { funktion: "F3", eingabe: { zeitraum: ZR }, creditsFreigabe: 8 });
    expect(r.status).toBe("fertig");
    expect(r.ergebnis.text).toContain("Anna Müller");
    // Keine Klarnamen im 30-Tage-Ergebnis-Speicher
    expect(store.daten.size).toBe(0);

    // Unbekannter Name in der Modellantwort führt zum Rückfall KI_PRUEFER
    const schlechtAnbieter = erzeugeAttrappe({
      modus: "skript",
      skript: () => ({ text: "Vorschlag für Max Mustermann am 2026-11-03." }),
    });
    const { gw: gw2 } = bauen({
      anbieter: schlechtAnbieter,
      klarnamenPolitik: KLARNAMEN_POLITIK_STANDARD,
      klarnamenUebermittlung: GOOGLE_UEBERMITTLUNG,
    });
    const r2 = await gw2.ausfuehren(S.leitung, { funktion: "F3", eingabe: { zeitraum: ZR }, creditsFreigabe: 8 });
    expect(r2.status).toBe("rueckfall");
    expect(r2.rueckfall.code).toBe("KI_PRUEFER");
  });

  it("klarnamenLiveGate nutzt klarnamenUebermittlungPruefen und sperrt Gesundheit sowie > 55 Tage", () => {
    expect(klarnamenLiveGate({ ...GOOGLE_UEBERMITTLUNG, gesundheitEnthalten: true }).offen).toBe(false);
    expect(klarnamenLiveGate({ ...GOOGLE_UEBERMITTLUNG, missbrauchsUeberwachungTage: 56 }).offen).toBe(false);
    expect(klarnamenLiveGate(GOOGLE_UEBERMITTLUNG)).toMatchObject({
      offen: true,
      missbrauchsAusnahmeAktiv: true,
      missbrauchsUeberwachungTage: 55,
    });
    const tr = vi.fn();
    const live = erzeugeLiveAnbieter({
      env: { [LIVE_SCHALTER_NAME]: "ja", [LIVE_SCHLUESSEL_NAME]: "platzhalter-kn1-key-" + "z".repeat(20) },
      konfig: { freigabe: true, monatsbudget: 50, avv: { status: "bestaetigt", datum: "2026-11-01" } },
      transport: tr,
      klarnamenGate: { ...GOOGLE_UEBERMITTLUNG, gesundheitEnthalten: true },
    });
    expect(live.toJSON().freigegeben).toBe(false);
  });

  it("HTTP-Transport nutzt :generateContent ohne store (keine Interactions-API) und Klarnamen-Systemanweisung", async () => {
    let seenUrl = "";
    let seenBody = null;
    const transport = erzeugeHttpTransport({
      basisUrl: "https://generativelanguage.googleapis.com/v1beta",
      protokoll: "gemini_generate",
      netzFreigabe: true,
      fetchFn: async (url, init) => {
        seenUrl = String(url);
        seenBody = JSON.parse(String(init.body));
        return new Response(JSON.stringify({
          candidates: [{ content: { parts: [{ text: JSON.stringify({ text: "Aus den Fakten für Anna Müller." }) }] }, finishReason: "STOP" }],
          usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 8, totalTokenCount: 18 },
        }), { status: 200, headers: { "content-type": "application/json" } });
      },
    });
    const paket = {
      schemaVersion: "1.0",
      namensModus: "klarnamen",
      funktion: "F3",
      versionen: { schema: "1.0", positivliste: "1.0", engine: "1.0", regelstand: "r1", tarifstand: "t1" },
      zeitraum: ZR,
      fakten: [{ id: "f.0", feld: "schicht.dienst", art: "kennung", wert: "F", label: "Anna Müller", datum: "2026-11-03" }],
    };
    const res = await transport({
      modell: "gemini-3.5-flash-lite",
      maxAusgabeTokens: 256,
      funktion: "F3",
      stufe: 1,
      schemaVersion: "1.0",
      paket,
      fremdtext: null,
      schluessel: "platzhalter-transport-" + "x".repeat(16),
    });
    expect(res.status).toBe(200);
    expect(seenUrl).toMatch(/:generateContent$/);
    expect(seenUrl).not.toMatch(/interactions/i);
    expect(Object.hasOwn(seenBody, "store")).toBe(false);
    expect(seenBody.systemInstruction.parts[0].text).toBe(GEMINI_KLARNAMEN_SYSTEM_ANWEISUNG);
    expect(GEMINI_KLARNAMEN_SYSTEM_ANWEISUNG).not.toBe(GEMINI_SYSTEM_ANWEISUNG);
    const inhalt = seenBody.contents[0].parts[0].text;
    expect(inhalt).toContain("Anna Müller");
    expect(inhalt).not.toContain("ma-001");
  });
});

describe("KN-1 Punkt 5: Ehrliche UI-, Transparenz-, Governance- und Datenschutzhinweise", () => {
  it("alle umgestellten Texte nennen Klarnamen-Wirklichkeit, Gesundheitsausschluss, Interactions-API-Speicherung aus, 7-Tage-Frist und ≤ 55 Tage", () => {
    const texte = [
      KI_STEUERUNG_TEXTE.datenschutzHinweis,
      KI_GRUNDLAGEN_TEXTE.hauptHinweis,
      GOVERNANCE_TEXTE.alias,
      kiAnbieterGrundsatz({ bereit: true, euDatenresidenz: false }),
      KI_DATENSCHUTZ_HINWEIS.kurztext,
      KI_DATENSCHUTZ_HINWEIS.zustimmungText,
    ];
    for (const t of texte) {
      expect(t).toContain("Klarnamen");
      expect(t).toContain("Gesundheits");
      expect(t).toContain("Interactions-API-Speicherung aus");
      expect(t).toContain("7-Tage-Löschfrist");
      expect(t).not.toMatch(/nur als Alias|standardmäßige Pseudonymisierung|standardmäßiger Pseudonymisierung|pseudonymisiert ohne Klarnamen/i);
    }
    expect(KI_DATENSCHUTZ_HINWEIS.pseudonymizationDefault).toBe(false);
    expect(KATEGORIE_TEXT.person).toContain("Klarnamen");
    expect(KATEGORIE_TEXT.person).toContain("keine Gesundheitsdaten");
    expect(KATEGORIE_TEXT.kandidat).toContain("Klarnamen");
    expect(KATEGORIE_TEXT.kandidat).toContain("keine Gesundheitsdaten");
  });
});

describe("KN-1 Punkt 6: Produktive Laufzeit-Verdrahtung (OP-11, ki-loeschkontrolle, Opt-out & Bindestrich-Fachbegriff)", () => {
  const KN_KEY = ["synth", "kn1", "runtime", "0123456789abcdef"].join("-");
  const KN_ALIAS_HEX = Array.from({ length: 32 }, (_, i) => ((i * 9 + 1) & 0xff).toString(16).padStart(2, "0")).join("");
  const KN_MAC_HEX = Array.from({ length: 32 }, (_, i) => ((250 - i * 7) & 0xff).toString(16).padStart(2, "0")).join("");
  const JETZT = Date.parse("2026-12-28T10:00:00.000Z");

  const knEnv = (extra = {}) => ({
    [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
    [GEMINI_ENV_NAMEN.schluessel]: KN_KEY,
    [GEMINI_ENV_NAMEN.endpunkt]: "gemini_generate",
    [GEMINI_ENV_NAMEN.profil]: "qualitaet",
    [GEMINI_ENV_NAMEN.globalFreigabe]: "ja",
    [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-20",
    [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "70",
    [GEMINI_ENV_NAMEN.verfuegbaresGuthabenEuro]: "111.06",
    [GEMINI_ENV_NAMEN.entwicklungsReserveEuro]: "41.06",
    [GEMINI_ENV_NAMEN.tagesbudgetGesamtEuro]: "5",
    [GEMINI_ENV_NAMEN.projektObergrenzeEuro]: "70",
    [GEMINI_ENV_NAMEN.fensterBudgetEuro]: "2.5",
    [SCHLUESSEL_NAMEN.alias]: KN_ALIAS_HEX,
    [SCHLUESSEL_NAMEN.mac]: KN_MAC_HEX,
    CENTRIC_KI_MODUS: "an",
    ...extra,
  });

  function memLoeschStore() {
    const daten = new Map();
    return {
      daten,
      async get(k) { return daten.has(k) ? structuredClone(daten.get(k)) : null; },
      async setJSON(k, v) { daten.set(k, structuredClone(v)); },
      async delete(k) { daten.delete(k); },
      async list({ prefix = "" } = {}) { return { blobs: [...daten.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
    };
  }

  function baueKnProdukt(extra = {}) {
    const env = knEnv(extra.envExtra);
    const aufrufe = [];
    const fetchFn = async (url, init) => {
      aufrufe.push({ url: String(url), body: JSON.parse(String(init.body)), rawBody: String(init.body) });
      return new Response(JSON.stringify({
        candidates: [{
          finishReason: "STOP",
          content: { parts: [{ text: JSON.stringify({ text: extra.antwortText || "Pilot-Entwurf für Anna Müller: person.wochenstunden beträgt 30 h." }) }] },
        }],
        usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 10, totalTokenCount: 30 },
      }), { status: 200, headers: { "content-type": "application/json" } });
    };
    const opts = {
      env,
      jetzt: () => JETZT,
      ladeBestand: async () => knBestand(),
      schluesselbund: erzeugeSchluesselbund({ env }),
      audit: erzeugeAudit({ senke: () => {}, jetzt: () => JETZT }),
      tarifFuer: () => "max",
      betriebAktiv: () => true,
      funktionenFreigegeben: ["F3"],
      faktenquelle: vollQuelle,
      pilotBudgetStore: { get: async () => null, setJSON: async () => {}, list: async () => ({ blobs: [] }) },
      senke: async () => {},
      startStand: { betriebe: {}, gesamt: { tag: "2026-12-28", credits: 0, kostenTag: 0 } },
      zeiten: { stufeMs: 3000, deadlineMs: 10000, maxWiederholungen: 0, minRestMs: 0 },
      schlafen: async () => {},
      fetchFn,
      ...extra.opts,
    };
    return {
      env,
      aufrufe,
      produkt: erzeugeProduktivesGeminiGateway(opts),
      dispatcher: erzeugeProduktivenGeminiDispatcher(opts),
    };
  }

  it("erzeugeProduktivesGeminiGateway & Dispatcher aktivieren standardmäßig np-kn-1 (Klarnamen ohne Pseudonymisierung/Gesundheitsdaten/store)", async () => {
    const st = geminiLaufzeitStatus(knEnv(), () => JETZT);
    expect(st).toMatchObject({
      bereit: true,
      datenschutzModus: "global_klarnamen_ohne_gesundheit",
      klarnamenGesperrt: false,
      klarnamenAktiv: true,
      namensModus: "klarnamen",
      namensPolitikVersion: "np-kn-1",
      gesundheitsdatenGesperrt: true,
      interactionsSpeicherungAus: true,
      missbrauchsUeberwachungTage: 55,
    });

    const { produkt, dispatcher, aufrufe } = baueKnProdukt();
    expect(produkt.namensModus).toBe("klarnamen");
    expect(dispatcher.status()).toMatchObject({ bereit: true, namensModus: "klarnamen", klarnamenAktiv: true });

    const erg = await dispatcher.ausfuehren({
      funktion: "F3",
      sitzung: S.leitung,
      anfrage: { funktion: "F3", eingabe: { zeitraum: ZR }, creditsFreigabe: 8 },
    });
    expect(erg.ok).toBe(true);
    expect(erg.ergebnis.status).toBe("fertig");
    expect(erg.ergebnis.ergebnis.text).toContain("Anna Müller");
    expect(aufrufe).toHaveLength(1);
    expect(aufrufe[0].url).toMatch(/:generateContent$/);
    expect(Object.hasOwn(aufrufe[0].body, "store")).toBe(false);
    expect(aufrufe[0].body.systemInstruction.parts[0].text).toBe(GEMINI_KLARNAMEN_SYSTEM_ANWEISUNG);
    expect(aufrufe[0].rawBody).toContain("Anna Müller");
    expect(aufrufe[0].rawBody).not.toMatch(/\b[PEOD]_[BCDFGHJKLMNPQRSTVWXZ]{8}\b/);
    for (const verboten of ["ma-001", "ma-002", "100234", "1990-05-12", "DE8937", "anna.mueller@", "Grippe", "Diagnose", "mutterschutz", "Notfallkontakt"]) {
      expect(aufrufe[0].rawBody, verboten).not.toContain(verboten);
    }
  });

  it("ki-loeschkontrolle-Gate erlaubt sauberen Store und pausiert bei überfälligem Tag-7-Vorgang fail-closed (0 HTTP)", async () => {
    const sauberStore = memLoeschStore();
    const sauberDienst = erzeugeKiLoeschkontrolle({ store: sauberStore, jetzt: () => JETZT });
    const sauber = baueKnProdukt({ opts: { klarnamenGate: erzeugeKlarnamenGateAdapter(sauberDienst) } });
    const okErg = await sauber.dispatcher.ausfuehren({
      funktion: "F3",
      sitzung: S.leitung,
      anfrage: { funktion: "F3", eingabe: { zeitraum: ZR }, creditsFreigabe: 8 },
    });
    expect(okErg.ok).toBe(true);
    expect(sauber.aufrufe).toHaveLength(1);

    // Überfälliger Tag-55-Vorgang (Google-Ausnahme) im selben Raum/Betrieb sperrt fail-closed vor jedem HTTP-Aufruf
    const bund = schluesselbundTest();
    const ueberStore = memLoeschStore();
    const ueberDienst = erzeugeKiLoeschkontrolle({ store: ueberStore, jetzt: () => JETZT });
    await ueberDienst.erfasseUebermittlung({
      anbieter: GOOGLE_MISSBRAUCH_AUSNAHME.anbieter,
      modell: "gemini-4-neon",
      raumRef: betriebKennung(S.leitung.bestand, "__raum__"),
      betriebHash: betriebKennung(S.leitung.bestand, String(S.leitung.betrieb ?? "")),
      vorgangsRef: "kn1-ueberfaellig-1",
      enthaeltKlarnamen: true,
      uebermitteltAm: JETZT - 56 * TAG_MS,
      fristTage: 7,
      zeroTraining: true,
      optionaleLogsAus: true,
      optionaleFristTage: 7,
      missbrauchsUeberwachungTage: 55,
      missbrauchsUeberwachungZweck: GOOGLE_MISSBRAUCH_AUSNAHME.zweck,
    });
    const gesperrt = baueKnProdukt({
      opts: {
        schluesselbund: bund,
        klarnamenGate: erzeugeKlarnamenGateAdapter(ueberDienst),
      },
    });
    const pauseErg = await gesperrt.dispatcher.ausfuehren({
      funktion: "F3",
      sitzung: S.leitung,
      anfrage: { funktion: "F3", eingabe: { zeitraum: ZR }, creditsFreigabe: 8 },
    });
    expect(pauseErg).toMatchObject({ ok: false, modus: "fehler", grund: "KI_PAUSIERT" });
    expect(gesperrt.aufrufe).toHaveLength(0);
  });

  it("explizites Opt-out klarnamenPolitik: null fällt auf Alias-Modus zurück; Bindestrich-Fachbegriff erlaubt, Doppelname blockiert", async () => {
    const optOut = baueKnProdukt({
      antwortText: "Die Angaben liegen vor.",
      opts: { klarnamenPolitik: null },
    });
    expect(optOut.produkt.namensModus).toBe("alias");
    const erg = await optOut.produkt.gateway.ausfuehren(S.leitung, { funktion: "F3", eingabe: { zeitraum: ZR }, creditsFreigabe: 8 });
    expect(erg.status).toBe("fertig");
    expect(optOut.aufrufe).toHaveLength(1);
    expect(optOut.aufrufe[0].body.systemInstruction.parts[0].text).toBe(GEMINI_SYSTEM_ANWEISUNG);
    expect(optOut.aufrufe[0].rawBody).not.toContain("Anna Müller");

    const paket = {
      namensModus: "klarnamen",
      fakten: [{ id: "f.0", feld: "person.wochenstunden", art: "zahl", wert: 30, einheit: "h", label: "Anna Müller" }],
    };
    const erlaubt = erlaubtAusPaket(paket);
    expect(unbekannteNamenVorhanden("Pilot-Entwurf für Anna Müller.", erlaubt)).toBe(false);
    expect(unbekannteNamenVorhanden("Anna-Lena Mustermann ist eingeteilt.", erlaubt)).toBe(true);
    expect(unbekannteNamenVorhanden("Max Mustermann ist eingeteilt.", erlaubt)).toBe(true);
  });
});
