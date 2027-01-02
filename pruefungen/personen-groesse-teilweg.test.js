/* ==========================================================================
   T-05: REICHE PERSONALDATEN IM TEILWEG (`eintraege.personen`)

   Befund: Schon 500 Beschäftigte mit realistischen Unterfeldern über 24 Monate
   (`qualNachweise`, `kompetenzNachweise`, `schichtmodellZuordnungen`, `kontobuchungen`,
   `verfuegbarkeit`, `einschraenkungen`, `beschaeftigungsmodell`, `urlaubFrueher`,
   `notiz`, `anschrift`, `notfallkontakt`) überschreiten `TEILE_GRENZEN.kernfeldBytes`
   (1 MB); bei dichter Belegung sogar `rumpfBytes` (2 MB) — schon 200 sehr reiche
   Akten liegen über 1 MB.

   Lösung: Wie `anfragen` (E-K1) trägt der Teil-PUT einzelne geänderte Personen unter
   `eintraege.personen` (Fähigkeit `teile.eintraege`, immer mit `CENTRIC_TEILSPEICHERUNG`).
   Die Grenzen `TEILE_GRENZEN` (1 MB / 2 MB) bleiben unverändert. Kleinere Betriebe
   (≤ 1 MB) bleiben beim bisherigen `kern:personen` (3-Wege-Merge je Eigenschaft).
   Die Fachprüfung (`teilweg-auswahl.mjs`) zählt `personen` nicht zu
   `EINTRAG_OHNE_FACHWIRKUNG`, der Server läuft also über die volle Kette (Stufe 1).
   Nur synthetische Daten (`.invalid`, keine IBAN-/Klartextdaten).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import * as T from "../src/app/teilkonflikt.js";
import * as W from "../src/app/teilweg-steuerung.js";
import * as S from "../server/lib/teilweg.mjs";
import * as A from "../server/lib/teilweg-auswahl.mjs";

const PROFILE = Object.freeze({
  light: { q: 2, k: 2, s: 1, kb: 2, notiz: "" },
  medium: { q: 3, k: 3, s: 2, kb: 6, notiz: "Schlüssel Bereich A" },
  rich: { q: 4, k: 5, s: 3, kb: 12, notiz: "Schlüssel Bereich A/B, Ersthelfer" },
  heavy: { q: 6, k: 8, s: 6, kb: 24, notiz: "Verfügt über Schlüssel für Bereich A und B; Fortbildung Brandschutz geplant für Q2." },
});

const MONATE_24 = Array.from({ length: 24 }, (_, m) => `${2025 + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}`);

function personReich(i, profil = "rich") {
  const cfg = PROFILE[profil];
  const id = `p${i + 1}`;
  const qualNachweise = Array.from({ length: cfg.q }, (_, q) => ({
    qualId: `q${q + 1}`,
    ablauf: `2027-${String((q % 12) + 1).padStart(2, "0")}-15`,
    datei: `nachweis_${id}_q${q + 1}.pdf`,
    vorhanden: true,
  }));
  const kompetenzNachweise = Array.from({ length: cfg.k }, (_, k) => ({
    kompetenzId: `k${k + 1}`,
    ab: `2025-${String((k % 12) + 1).padStart(2, "0")}-01`,
    ablauf: `2027-${String((k % 12) + 1).padStart(2, "0")}-01`,
    durch: "Leitung",
  }));
  const schichtmodellZuordnungen = Array.from({ length: cfg.s }, (_, s) => ({
    id: `smz-${id}-${s + 1}`,
    modellId: s === 0 ? "betrieb" : `sm${(s % 3) + 1}`,
    gueltigAb: s === 0 ? "2024-01-01" : `2025-${String(Math.min(12, s * 2 + 1)).padStart(2, "0")}-01`,
    gueltigBis: s === cfg.s - 1 ? null : `2025-${String(Math.min(12, s * 2 + 2)).padStart(2, "0")}-28`,
    versatz: s % 5,
    geaendertAm: `2025-0${Math.min(9, s + 1)}-15T10:30:00.000Z`,
    geaendertVon: "p1",
    version: s + 1,
  }));
  const kontobuchungen = Array.from({ length: cfg.kb }, (_, j) => ({
    id: `kb-${id}-${j + 1}`,
    datum: `${MONATE_24[Math.floor((j * 24) / Math.max(1, cfg.kb))]}-15`,
    art: j % 3 === 0 ? "auszahlung" : "korrektur",
    stunden: j % 3 === 0 ? -8 : 2.5,
    grund: "Nachtrag Übergabe",
    am: `${MONATE_24[Math.floor((j * 24) / Math.max(1, cfg.kb))]}-16T09:15:00.000Z`,
    von: "p1",
  }));
  return {
    id,
    vorname: `Vorname${i + 1}`,
    nachname: `Nachname${i + 1}`,
    funktion: i === 0 ? "Personaldisposition" : "Pflegefachkraft",
    rolle: i === 0 ? "leitung" : i === 1 ? "planer" : "mitarbeiter",
    bereich: i < 2 ? "ALLE" : `e${(i % 8) + 1}`,
    status: "aktiv",
    eintritt: "2023-01-01",
    austritt: null,
    unterbrechungen: [],
    zugehoerigkeit: [{ ab: "2023-01-01", einheitId: `e${(i % 8) + 1}` }],
    rolleSeit: "2023-01-01",
    imSchichtdienst: i >= 2,
    springer: false,
    teilzeit: null,
    wochenstunden: 38.5,
    beschaeftigungsmodell: "vollzeit",
    stundenGrenzeMonat: null,
    arbeitszeitverteilung: [1, 1, 1, 1, 1, 0, 0],
    stundenuebertrag: 12.5,
    startsaldo: 4.2,
    kontobuchungen,
    urlaubsanspruch: 30,
    urlaubsanspruchJahr: { 2025: 30, 2026: 30 },
    urlaubsuebertrag: 3,
    qualifikationen: qualNachweise.map((q) => q.qualId),
    qualNachweise,
    kompetenzNachweise,
    schichtmodellZuordnungen,
    verfuegbarkeit: { aktiv: true, raster: Array.from({ length: 21 }, (_, k) => k % 7 !== 6) },
    einschraenkungen: { keineNacht: false, keinAlleindienst: false, maxDiensteWoche: null, wiedereingliederung: null },
    email: `person${i + 1}@beispiel.invalid`,
    telefon: "030-0000000",
    mobil: "0151-00000000",
    anschrift: `Musterstraße ${i + 1}\n10115 Musterstadt`,
    notfallkontakt: "Erika Muster, 0151-00000001",
    personalnummer: String(10000 + i),
    geburtsdatum: "1990-05-12",
    notiz: cfg.notiz,
    einarbeitung: null,
    nachweise: [],
    kontrastmodus: false,
    benachrichtigung: { push: true, briefing: true, briefingZeit: "06:30" },
    einfuehrung: { erledigt: true, schritt: 0 },
  };
}

const stabilBytes = (x) => Buffer.byteLength(S.stabil(x), "utf8");
const kopie = (x) => JSON.parse(JSON.stringify(x));
let kNr = 0;
const neueKennung = () => `t05-${String(++kNr).padStart(8, "0")}`;

describe("T-05: Messung kern:personen (größerer synthetischer Personenbestand, mehrjährig)", () => {
  it("Grenzen bleiben unverändert; 500 light/medium überschreiten 1 MB, 500 rich/heavy auch 2 MB, 200 heavy 1 MB", () => {
    expect(S.TEILE_GRENZEN.kernfeldBytes).toBe(1024 * 1024);
    expect(S.TEILE_GRENZEN.rumpfBytes).toBe(2 * 1024 * 1024);
    const messe = (n, profil) => stabilBytes(Array.from({ length: n }, (_, i) => personReich(i, profil)));
    const werte = {
      l200: messe(200, "light"),
      m200: messe(200, "medium"),
      r200: messe(200, "rich"),
      h200: messe(200, "heavy"),
      l500: messe(500, "light"),
      m500: messe(500, "medium"),
      r500: messe(500, "rich"),
      h500: messe(500, "heavy"),
    };
    expect(werte.l200).toBeLessThan(S.TEILE_GRENZEN.kernfeldBytes);
    expect(werte.r200).toBeLessThan(S.TEILE_GRENZEN.kernfeldBytes);
    expect(werte.h200).toBeGreaterThan(S.TEILE_GRENZEN.kernfeldBytes);
    expect(werte.l500).toBeGreaterThan(S.TEILE_GRENZEN.kernfeldBytes);
    expect(werte.m500).toBeGreaterThan(S.TEILE_GRENZEN.kernfeldBytes);
    expect(werte.r500).toBeGreaterThan(S.TEILE_GRENZEN.rumpfBytes);
    expect(werte.h500).toBeGreaterThan(S.TEILE_GRENZEN.rumpfBytes);
  });
});

describe("T-05: Form, Schalter und Auswahl (Server)", () => {
  const vorher = { t: process.env.CENTRIC_TEILSPEICHERUNG, a: process.env.CENTRIC_ANTRAG_SEGMENTWEISE };
  afterAll(() => {
    for (const [k, v] of [["CENTRIC_TEILSPEICHERUNG", vorher.t], ["CENTRIC_ANTRAG_SEGMENTWEISE", vorher.a]])
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
  });
  const sitz = { rolle: "leitung", person: "p1" };
  const p = personReich(5, "rich");
  const r = (eintraege, extra = {}) => ({ format: 1, epoche: "abcdef0123456789", eintraege, ...extra });

  it("eintraege.personen wirkt mit CENTRIC_TEILSPEICHERUNG auch ohne CENTRIC_ANTRAG_SEGMENTWEISE; anfragen bleibt geschaltet", () => {
    delete process.env.CENTRIC_TEILSPEICHERUNG;
    delete process.env.CENTRIC_ANTRAG_SEGMENTWEISE;
    expect(S.erlaubteEintragFelder()).toEqual([]);
    expect(S.teileFormFehler(r({ personen: [{ id: p.id, alt: p, neu: { ...p, wochenstunden: 32 } }] }), sitz))
      .toMatchObject({ status: 422, grund: "Unbekanntes Feld eintraege." });

    process.env.CENTRIC_TEILSPEICHERUNG = "true";
    expect(S.erlaubteEintragFelder()).toEqual(["personen"]);
    expect(S.teileFormFehler(r({ personen: [{ id: p.id, alt: p, neu: { ...p, wochenstunden: 32 } }] }), sitz)).toBeNull();
    expect(S.teileFormFehler(r({ anfragen: [{ id: "r1", alt: null, neu: { id: "r1" } }] }), sitz))
      .toMatchObject({ status: 422, grund: "Unbekanntes Feld eintraege." });
    expect(S.teileFormFehler(r({ personen: [{ id: p.id, alt: p, neu: { ...p, wochenstunden: 32 } }] },
      { kern: { personen: { basis: "0".repeat(32), wert: [p] } } }), sitz)).toMatchObject({ status: 422 });
    expect(S.teileFormFehler(r({ personen: [{ id: p.id, alt: null, neu: { ...p, notiz: "x".repeat(40 * 1024) } }] }), sitz))
      .toMatchObject({ status: 413, code: "TEILE_ZU_GROSS" });

    process.env.CENTRIC_ANTRAG_SEGMENTWEISE = "true";
    expect(S.erlaubteEintragFelder()).toEqual(["anfragen", "personen"]);
    expect(S.teileFormFehler(r({ abwesenheiten: [{ id: "x1", alt: null, neu: { id: "x1" } }] }), sitz)).toMatchObject({ status: 422 });
    delete process.env.CENTRIC_ANTRAG_SEGMENTWEISE;
  });

  it("personen zählt nicht zu EINTRAG_OHNE_FACHWIRKUNG (Stufe 1 prüft voll)", () => {
    expect(A.EINTRAG_OHNE_FACHWIRKUNG).toEqual(["anfragen"]);
    expect(A.c2Rueckfall(r({ personen: [{ id: p.id, alt: p, neu: { ...p, wochenstunden: 30 } }] }))).toBe("eintrag");
  });
});

describe("T-05: Client (teilkonflikt.js)", () => {
  const vorher = process.env.CENTRIC_TEILSPEICHERUNG;
  beforeAll(() => { process.env.CENTRIC_TEILSPEICHERUNG = "true"; });
  afterAll(() => { if (vorher === undefined) delete process.env.CENTRIC_TEILSPEICHERUNG; else process.env.CENTRIC_TEILSPEICHERUNG = vorher; });

  const start = (personen, eintraege = ["personen"]) => T.teilwegStart({
    etag: 1,
    bestand: { session: { mandantId: "m1", rolle: "leitung" }, mandanten: [{ id: "m1", personen, abweichungen: {}, erfassung: {} }] },
    teile: { format: 1, epoche: "e0e0e0e0", versionen: { "kern:personen": "a".repeat(32) }, ...(eintraege ? { eintraege } : {}) },
  }, "m1", "leitung");

  it("kleiner Betrieb (≤ 1 MB): bleibt bei kern:personen (3-Wege-Merge unverändert)", () => {
    const klein = [personReich(0, "rich"), personReich(1, "rich")];
    const z = start(klein);
    const lokal = { id: "m1", personen: [klein[0], { ...klein[1], wochenstunden: 30 }], abweichungen: {}, erfassung: {} };
    const r = T.deltaBilden(z, lokal);
    expect(r.delta.kern.personen).toBeDefined();
    expect(r.delta.eintraege).toBeUndefined();
  });

  it("500 reiche Beschäftigte (> 2 MB): Bearbeiten, Anlegen und Entfernen gehen je Eintrag (~10 KB statt > 2 MB)", () => {
    const leute = Array.from({ length: 500 }, (_, i) => personReich(i, "rich"));
    expect(stabilBytes(leute)).toBeGreaterThan(S.TEILE_GRENZEN.rumpfBytes);
    const z = start(leute);

    /* Bearbeiten */
    const geaendert = leute.map((p, i) => (i === 10 ? { ...p, wochenstunden: 32 } : p));
    const d1 = T.deltaBilden(z, { id: "m1", personen: geaendert, abweichungen: {}, erfassung: {} });
    expect(d1.voll).toBeUndefined();
    expect(d1.delta.kern).toEqual({});
    expect(d1.delta.eintraege).toHaveLength(1);
    const r1 = T.rumpfBauen(z, d1.delta, { durch: "Leitung", neueKennung, sitzung: "s1" }).rumpf;
    expect(stabilBytes(r1)).toBeLessThan(16 * 1024);
    expect(S.teileFormFehler(r1, { rolle: "leitung", person: "p1" })).toBeNull();
    const a1 = S.teileAnwenden({ mandanten: [{ id: "m1", personen: leute }] }, "m1", r1);
    expect(a1.konflikt).toBeUndefined();
    expect(a1.virtuell.mandanten[0].personen.find((x) => x.id === "p11").wochenstunden).toBe(32);

    /* Anlegen */
    const neuP = { ...personReich(500, "rich"), id: "p501" };
    const d2 = T.deltaBilden(z, { id: "m1", personen: [...leute, neuP], abweichungen: {}, erfassung: {} });
    const r2 = T.rumpfBauen(z, d2.delta, { durch: "Leitung", neueKennung, sitzung: "s1" }).rumpf;
    expect(stabilBytes(r2)).toBeLessThan(16 * 1024);
    expect(r2.eintraege.personen).toEqual([{ id: "p501", alt: null, neu: neuP }]);
    expect(S.teileFormFehler(r2, { rolle: "leitung", person: "p1" })).toBeNull();

    /* Entfernen */
    const ohne = leute.filter((p) => p.id !== "p12");
    const d3 = T.deltaBilden(z, { id: "m1", personen: ohne, abweichungen: {}, erfassung: {} });
    const r3 = T.rumpfBauen(z, d3.delta, { durch: "Leitung", neueKennung, sitzung: "s1" }).rumpf;
    expect(r3.eintraege.personen).toEqual([{ id: "p12", alt: leute[11], neu: null }]);
    expect(S.teileFormFehler(r3, { rolle: "leitung", person: "p1" })).toBeNull();
  });

  it("Konflikthinweis nennt „Die Person“ und „sie“; neuAufsetzen verschluckt keine fremd kollidierende Neuanlage", () => {
    const p = personReich(0, "rich");
    expect(T.eintragHinweisText({ feld: "personen", alt: p, meins: { ...p, wochenstunden: 30 }, aktuell: { ...p, wochenstunden: 35 } }))
      .toContain("Die Person wurde inzwischen geändert.");
    expect(T.eintragHinweisText({ feld: "personen", alt: p, meins: { ...p, wochenstunden: 30 }, aktuell: { ...p, wochenstunden: 35 } }))
      .toContain("prüfe sie");

    /* Regressionsprüfung für line 958 in teilkonflikt.js: beide haben personId === undefined und status === "aktiv". */
    const leute = Array.from({ length: 500 }, (_, i) => personReich(i, "rich"));
    const z = start(leute);
    const lokalNeu = { ...personReich(500, "rich"), id: "p999", vorname: "Lokal" };
    const serverNeu = { ...personReich(501, "rich"), id: "p999", vorname: "Server" };
    const n = T.neuAufsetzen(z, {
      etag: 2,
      bestand: { session: { mandantId: "m1", rolle: "leitung" }, mandanten: [{ id: "m1", personen: [serverNeu, ...leute], abweichungen: {}, erfassung: {} }] },
      teile: { format: 1, epoche: "e0e0e0e0", versionen: { "kern:personen": "b".repeat(32) }, eintraege: ["personen"] },
    }, { id: "m1", personen: [...leute, lokalNeu], abweichungen: {}, erfassung: {} });
    expect(n.hinweise).toHaveLength(1);
    expect(n.hinweise[0]).toContain("Die Person ist bereits gespeichert");
    expect(n.lokal.personen.find((x) => x.id === "p999").vorname).toBe("Server");
  });
});

describe("T-05: Ende zu Ende über den echten Handler (500 reiche Beschäftigte)", () => {
  const WIRT = "127.0.0.1:3000";
  const RAUM = "t05reich500";
  const vorher = {
    d: process.env.CENTRIC_DATEN,
    ab: process.env.CENTRIC_ABLAGE,
    pf: process.env.CENTRIC_PFEFFER,
    t: process.env.CENTRIC_TEILSPEICHERUNG,
    a: process.env.CENTRIC_ANTRAG_SEGMENTWEISE,
  };
  let wurzel, daten, tokenL, tokenP, nr = 0;

  async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.55.${Math.floor(nr / 250) % 250}.${nr % 250}` };
    if (methode !== "GET") kopf["content-type"] = "application/json";
    if (token) kopf.authorization = `Bearer ${token}`;
    const a = await daten(new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers: kopf,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
    }), {});
    let d = {}; try { d = await a.json(); } catch { /* leer */ }
    return { status: a.status, ...d };
  }

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-t05-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    process.env.CENTRIC_TEILSPEICHERUNG = "true";
    delete process.env.CENTRIC_ANTRAG_SEGMENTWEISE;
    const { getStore } = await import("../server/lib/ablage.mjs");
    const store = getStore({ name: "centric", consistency: "strong" });
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    daten = (await import("../server/funktionen/daten.mjs")).default;
    const B = await import("../server/lib/bestand.mjs");
    const G = await import("../server/lib/gestalt.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const { baueLeerenBetrieb } = await import("../server/lib/leerbetrieb.mjs");
    const b = baueLeerenBetrieb({ name: "Großbetrieb T05", branche: "pflege", email: "t05@beispiel.invalid", raum: RAUM, selbstAngelegt: false });
    const m = b.mandanten[0];
    m.einheiten = Array.from({ length: 8 }, (_, i) => ({ id: `e${i + 1}`, name: `WB ${i + 1}`, versatzTage: 0 }));
    m.dienstarten = [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }];
    m.schichtmodelle = [1, 2, 3].map((k) => ({ id: `sm${k}`, name: `Modell ${k}`, tage: ["F", "F", "-", "-", "F", "-", "-"],
      geaendertAm: "2024-01-01T00:00:00.000Z", geaendertVon: "p1", version: 1 }));
    m.personen = Array.from({ length: 500 }, (_, i) => personReich(i, "rich"));
    await B.bestandSchreiben(store, RAUM, G.personenAngleichen(G.uebergabenAngleichen(b)), { durch: "T05-Test" });
    tokenL = (await sitzungAnlegen({ name: "Leitung", bestand: RAUM, rolle: "leitung", person: "p1", betrieb: 0, mandantId: m.id }, 2 * 3600 * 1000)).token;
    tokenP = (await sitzungAnlegen({ name: "Planung", bestand: RAUM, rolle: "planer", person: "p2", betrieb: 0, mandantId: m.id }, 2 * 3600 * 1000)).token;
  }, 120000);

  afterAll(async () => {
    for (const [k, v] of [["CENTRIC_DATEN", vorher.d], ["CENTRIC_ABLAGE", vorher.ab], ["CENTRIC_PFEFFER", vorher.pf],
      ["CENTRIC_TEILSPEICHERUNG", vorher.t], ["CENTRIC_ANTRAG_SEGMENTWEISE", vorher.a]])
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    await rm(wurzel, { recursive: true, force: true });
  });

  it("GET meldet teile.eintraege: [\"personen\"]; zwei gleichzeitige Änderungen an verschiedenen Personen gehen ohne 409 durch; gleiche Person → 409", async () => {
    const gL = await anfrage("/api/bestand", { token: tokenL });
    const gP = await anfrage("/api/bestand", { token: tokenP });
    expect(gL.status).toBe(200);
    expect(gL.teile.eintraege).toEqual(["personen"]);
    const p3 = gL.bestand.mandanten[0].personen.find((x) => x.id === "p3");
    const p4 = gP.bestand.mandanten[0].personen.find((x) => x.id === "p4");

    const rL = await anfrage("/api/bestand/teile", {
      methode: "POST", token: tokenL,
      rumpf: { format: 1, epoche: gL.teile.epoche, durch: "L", eintraege: { personen: [{ id: "p3", alt: p3, neu: { ...p3, wochenstunden: 32 } }] } },
    });
    const rP = await anfrage("/api/bestand/teile", {
      methode: "POST", token: tokenP,
      rumpf: { format: 1, epoche: gP.teile.epoche, durch: "P", eintraege: { personen: [{ id: "p4", alt: p4, neu: { ...p4, wochenstunden: 28 } }] } },
    });
    expect(rL.status, JSON.stringify(rL)).toBe(200);
    expect(rP.status, JSON.stringify(rP)).toBe(200);

    const gNach = await anfrage("/api/bestand", { token: tokenL });
    expect(gNach.bestand.mandanten[0].personen.find((x) => x.id === "p3").wochenstunden).toBe(32);
    expect(gNach.bestand.mandanten[0].personen.find((x) => x.id === "p4").wochenstunden).toBe(28);

    /* Konflikt an derselben Person (veralteter Stand von p3) */
    const konfliktiert = await anfrage("/api/bestand/teile", {
      methode: "POST", token: tokenP,
      rumpf: { format: 1, epoche: gP.teile.epoche, durch: "P", eintraege: { personen: [{ id: "p3", alt: p3, neu: { ...p3, wochenstunden: 20 } }] } },
    });
    expect(konfliktiert.status).toBe(409);
    expect(konfliktiert.code).toBe("TEILE_KONFLIKT");
    expect(konfliktiert.konflikt.eintraege).toHaveLength(1);
    expect(konfliktiert.konflikt.eintraege[0].id).toBe("p3");

    /* Client-Steuerung (teilSpeichern) nutzt eintraege.personen ohne Voll-PUT */
    const gesendet = [];
    const z = T.teilwegStart(gNach, gNach.bestand.mandanten[0].id, "leitung");
    const lokal = kopie(gNach.bestand);
    lokal.mandanten[0].personen.find((x) => x.id === "p5").wochenstunden = 35;
    const erg = await W.teilSpeichern(z, {
      bestand: lokal, durch: "L", sitzung: "s-t05", neueKennung,
      senden: async (rumpf) => { gesendet.push(rumpf); return anfrage("/api/bestand/teile", { methode: "POST", token: tokenL, rumpf }).then((d) => ({ status: d.status, daten: d })); },
      holen: async () => anfrage("/api/bestand", { token: tokenL }).then((d) => ({ status: d.status, daten: d })),
    });
    expect(erg.ergebnis).toBe("gespeichert");
    expect(gesendet).toHaveLength(1);
    expect(gesendet[0].eintraege.personen).toHaveLength(1);
    expect(gesendet[0].kern).toBeUndefined();
    expect(stabilBytes(gesendet[0])).toBeLessThan(16 * 1024);
  }, 120000);
});
