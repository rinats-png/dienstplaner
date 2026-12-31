/* ==========================================================================
   EGM P1 Follow-up — Cold-Start-Preiscache auf allen betroffenen Routen:
     1. POST /api/preisversion -> preisCacheAusStoreLaden vor versionWechseln
     2. POST /api/tarifwechsel -> preisCacheAusStoreLaden vor
        tarifwechselAngabenFehler und tarifWechseln
     3. POST /api/bestand-anlegen -> preisCacheAusStoreLaden vor preisfelderNeu /
        buchungPreisversionPruefen / preisgestaltungVertragFehler
     4. PUT /api/bestand (Rolle betreiber, tarifDurchsetzungModus() === "aus")
        -> preisCacheAusStoreLaden vor synchronem rechte.mjs:zusammenfuehren
        (preisfelderNeu, tarifPutPruefen, buchungPreisversionPruefen)

   Hinweis zu betreiberFaktorFrisch auf POST /api/preisversion: durch C09 jetzt
   ebenfalls fail-closed mit frischem TOTP-Code im Rumpf abgesichert.

   Rein synthetische Testdaten, Wegwerfablage, echter Cold-Start per
   vi.resetModules() ohne direkten Aufruf von preisCacheAktualisieren().
   ========================================================================== */
// zeit-ok: Uhr fest (fake timers, nur Date).
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-12-06T09:00:00Z";
const PFEFFER = "pfeffer-egm-p1-nur-zum-pruefen-0123456789";
const DYN_ID = "2027-07-01-egm-p1";
const RAUM = "egm-p1-raum";

const umgebungAlt = {};
const ENV_KEYS = [
  "CENTRIC_DATEN",
  "CENTRIC_ZUSTAND",
  "CENTRIC_ABLAGE",
  "CENTRIC_PFEFFER",
  "CENTRIC_TARIFDURCHSETZUNG",
  "CENTRIC_TARIFWECHSEL_ZUSTIMMUNG",
  "CENTRIC_LOHNARTEN_EDITOR",
  "CENTRIC_LOHN_ZUSCHLAGSBASIS",
];

let wurzel, zustand, nr = 0;

async function kaltstartLaden() {
  vi.resetModules();
  const ablage = await import("../server/lib/ablage.mjs");
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  const P = await import("../server/lib/preise.mjs");
  const PV = await import("../server/lib/preisverwaltung.mjs");
  const B = await import("../server/lib/bestand.mjs");
  const PS = await import("../server/lib/paketstand.mjs");
  const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
  const K = await import("../server/lib/konten.mjs");
  const ZF = await import("../server/lib/zweifaktor.mjs");
  const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  const TD = await import("../server/lib/tarifzugriff.mjs");
  const { VERSION } = await import("../src/migration.js");
  const daten = (await import("../server/funktionen/daten.mjs")).default;
  const store = () => ablage.getStore({ name: "centric", consistency: "strong" });

  // Dynamische aktive Preisversion direkt in den Store schreiben (ohne den Cache zu wärmen).
  const dynDaten = JSON.parse(JSON.stringify(P.preisversion(P.PREISVERSION_2027)));
  dynDaten.tarife.push({
    id: "studio", name: "Studio", grund: 149, grundCent: 14900,
    maxMitarbeiter: 80, wachstumsschutzToleranzProzent: 10, wachstumsschutzMaxMitarbeiter: 88,
    planerInklusive: 3, standorteInklusive: 1, kostenloseBetriebsleiter: 1,
    paketeInklusive: 0, standortuebergreifend: true,
    testTage: 30, wachstumsschutzTage: 69, selbsteinrichtungKostenlos: true,
    oeffentlich: true, buchbarInStandard: true,
  });
  dynDaten.pakete.pflege = 55;
  dynDaten.pakete.egm_nur_dynamisch = 61;
  await store().setJSON(PV.PREISVERWALTUNG_VERSIONEN_KEY, {
    [DYN_ID]: { status: "aktiv", gueltigAb: "2027-07-01", daten: dynDaten },
  });
  await store().setJSON(PV.PREISVERWALTUNG_AKTIV_KEY, {
    versionId: DYN_ID, aktiviertAm: JETZT,
  });

  // Nachweislich kalter In-Memory-Preiscache vor dem ersten Handler-Aufruf.
  expect(P.aktivePreisversionId()).toBe(P.AKTUELLE_PREISVERSION);

  const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
    nr += 1;
    const kopf = {
      host: WIRT,
      origin: `http://${WIRT}`,
      "x-forwarded-for": `10.221.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    };
    if (methode !== "GET") kopf["content-type"] = "application/json";
    if (token) kopf.authorization = `Bearer ${token}`;
    const res = await daten(new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers: kopf,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
    }), {});
    const roh = await res.text();
    let d = {};
    try { d = JSON.parse(roh); } catch { /* leer */ }
    return { status: res.status, roh, ...d };
  };

  const betrieb = (id = "m1", extra = {}) => ({
    id,
    name: `EGM P1 Betrieb ${id} (synthetisch)`,
    status: "aktiv",
    tarif: "basis",
    pakete: [],
    paketZustimmungen: [],
    preisgestaltung: {},
    einstellungen: { ruhezeit: 11 },
    einheiten: [{ id: "e1", name: "WB 1" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } }],
    personen: [{
      id: "l1", vorname: "Lena", nachname: "Leitung", rolle: "leitung", bereich: "ALLE",
      status: "aktiv", geburtstag: "1980-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    }],
    abweichungen: {},
    einstempeln: {},
    erfassung: {},
    anfragen: [],
    nachrichten: [],
    abwesenheiten: [],
    ...extra,
  });

  const betreiberMitFaktor = async (raum = RAUM) => {
    nr += 1;
    const schluessel = `pruef-egm-p1-betreiber-${nr}`;
    await K.kontoSchreiben(store(), schluessel, {
      bestand: raum, rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      name: "Betreiber", angelegt: "2026-01-01T00:00:00.000Z",
    });
    const id = BZ.betreiberZweifaktorId(schluessel);
    const ein = await ZF.zweifaktorBeginnen(store(), id, { name: "Betreiber" });
    const geheim = ZF.base32Dekodieren(ein.geheimnis);
    let ms = Date.now();
    await ZF.zweifaktorBestaetigen(store(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
    const code = () => { ms += 30_000; vi.setSystemTime(new Date(ms)); return ZF.hotp(geheim, ZF.schrittZu(ms)); };
    const token = (await sitzungAnlegen({
      bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      einheit: null, konto: schluessel, zweifaktor: true,
    }, 24 * 3600 * 1000)).token;
    return { token, code };
  };

  const z = (paket, preis) => ({
    paket, datum: "2026-12-06", preis, intervall: "monatlich", von: "Kunde (synthetisch)",
  });
  const PILOT = { seit: "2026-11-03", von: "Betreiber", grund: "Pilotkunde (synthetisch)" };

  return { store, P, PV, B, PS, TD, VERSION, anfrage, betrieb, betreiberMitFaktor, z, PILOT };
}

beforeEach(async () => {
  for (const k of ENV_KEYS) umgebungAlt[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-egm-p1-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-egm-p1-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  delete process.env.CENTRIC_TARIFDURCHSETZUNG;
  delete process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
});

afterEach(async () => {
  vi.useRealTimers();
  for (const k of ENV_KEYS) {
    if (umgebungAlt[k] === undefined) delete process.env[k];
    else process.env[k] = umgebungAlt[k];
  }
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

describe("EGM P1 — Cold-Start-Preiscache auf Live-Routen", { timeout: 120000 }, () => {
  it("POST /api/preisversion lädt die dynamische aktive Version vor versionWechseln", async () => {
    const { store, P, B, PS, VERSION, anfrage, betrieb, betreiberMitFaktor } = await kaltstartLaden();
    await B.bestandSchreiben(store(), RAUM, {
      version: VERSION,
      mandanten: [betrieb("m1", { preisversion: P.AKTUELLE_PREISVERSION, preisversionZustimmungen: [] })],
    }, { durch: "Pruefung" });
    const b = await betreiberMitFaktor(RAUM);

    // C09: Ohne frischen TOTP-Code im Rumpf fail-closed abgewiesen (401).
    const ohneCode = await anfrage("/api/preisversion", {
      token: b.token,
      rumpf: { mandantId: "m1", von: "Leitung Haus (synthetisch)" },
    });
    expect(ohneCode.status, ohneCode.roh).toBe(401);

    const r = await anfrage("/api/preisversion", {
      token: b.token,
      rumpf: { mandantId: "m1", von: "Leitung Haus (synthetisch)", zweifaktor: b.code() },
    });
    expect(r.status, r.roh).toBe(200);
    expect(r.preisversion).toBe(DYN_ID);
    expect(r.preisversionZustimmungen).toEqual([{
      von: "Leitung Haus (synthetisch)",
      datum: PS.paketTag(),
      von_version: P.AKTUELLE_PREISVERSION,
      zu_version: DYN_ID,
    }]);
    const g = await B.bestandLesen(store(), RAUM);
    expect(g.bestand.mandanten[0].preisversion).toBe(DYN_ID);
  });

  it("POST /api/tarifwechsel lädt die dynamische aktive Version vor tarifwechselAngabenFehler und tarifWechseln", async () => {
    process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG = "true";
    const { store, B, VERSION, anfrage, betrieb, betreiberMitFaktor } = await kaltstartLaden();
    await B.bestandSchreiben(store(), RAUM, {
      version: VERSION,
      mandanten: [betrieb("m1", { preisversion: DYN_ID, preisversionZustimmungen: [] })],
    }, { durch: "Pruefung" });
    const b = await betreiberMitFaktor(RAUM);

    // Dynamischer Tarif "studio" darf bei kaltem Cache nicht als TARIF_UNBEKANNT (422) abgewiesen werden.
    const falschCode = await anfrage("/api/tarifwechsel", {
      token: b.token,
      rumpf: { mandantId: "m1", zu: "studio", zustimmung: "AZ-EGM-P1", zweifaktor: "000000" },
    });
    expect(falschCode.status, falschCode.roh).toBe(401);

    const ok = await anfrage("/api/tarifwechsel", {
      token: b.token,
      rumpf: { mandantId: "m1", zu: "studio", zustimmung: "AZ-EGM-P1", zweifaktor: b.code() },
    });
    expect(ok.status, ok.roh).toBe(200);
    expect(ok.tarif).toBe("basis");
    expect(ok.tarifVerlauf).toHaveLength(1);
    expect(ok.tarifVerlauf[0]).toMatchObject({
      von_tarif: "basis",
      zu_tarif: "studio",
      preisversion: DYN_ID,
      zweiterFaktor: true,
    });
  });

  it("POST /api/bestand-anlegen lädt die dynamische aktive Version vor preisfelderNeu und buchungPreisversionPruefen", async () => {
    const { store, B, P, VERSION, anfrage, betrieb, betreiberMitFaktor, z, PILOT } = await kaltstartLaden();
    const b = await betreiberMitFaktor(RAUM);
    const inhalt = (preis) => ({
      version: VERSION,
      mandanten: [betrieb("m1", {
        preisversion: P.PREISVERSION_2027,
        pakete: ["pflege"],
        preisgestaltung: { pilot: PILOT },
        paketZustimmungen: [z("pflege", preis)],
      })],
    });

    const statischerPreis = await anfrage("/api/bestand-anlegen", {
      token: b.token,
      rumpf: { bestand: "r-egm-p1-alt", inhalt: inhalt(49) },
    });
    expect(statischerPreis.status, statischerPreis.roh).toBe(422);
    expect(statischerPreis.code).toBe(P.PREISVERSION_CODE);
    expect(statischerPreis.text).toContain(DYN_ID);
    expect(await B.bestandLesen(store(), "r-egm-p1-alt")).toBeFalsy();

    const dynPreis = await anfrage("/api/bestand-anlegen", {
      token: b.token,
      rumpf: { bestand: "r-egm-p1-neu", inhalt: inhalt(55) },
    });
    expect(dynPreis.status, dynPreis.roh).toBe(200);
    const g = await B.bestandLesen(store(), "r-egm-p1-neu");
    expect(g.bestand.mandanten[0].preisversion).toBe(DYN_ID);
  });

  it("PUT /api/bestand (betreiber, tarifDurchsetzungModus === 'aus') lädt die dynamische aktive Version vor rechte.mjs:zusammenfuehren", async () => {
    process.env.CENTRIC_TARIFDURCHSETZUNG = "aus";
    process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG = "true";
    const { store, B, P, TD, VERSION, anfrage, betrieb, betreiberMitFaktor, z, PILOT } = await kaltstartLaden();
    expect(TD.tarifDurchsetzungModus()).toBe("aus");
    await B.bestandSchreiben(store(), RAUM, {
      version: VERSION,
      mandanten: [betrieb("m1", {
        preisversion: DYN_ID,
        preisversionZustimmungen: [],
        pakete: ["pflege"],
        preisgestaltung: { pilot: PILOT },
      })],
    }, { durch: "Pruefung" });
    const b = await betreiberMitFaktor(RAUM);

    const lesen = await anfrage("/api/bestand", { methode: "GET", token: b.token });
    expect(lesen.status, lesen.roh).toBe(200);

    // 1. Statischer Paketpreis (49 €) muss unter dynamischer Version (55 €) mit 422 abgelehnt werden.
    const mitAlt = JSON.parse(JSON.stringify(lesen.bestand));
    mitAlt.mandanten[0].paketZustimmungen = [z("pflege", 49)];
    const nein = await anfrage("/api/bestand", {
      methode: "PUT",
      token: b.token,
      rumpf: { bestand: mitAlt, etag: lesen.etag, durch: "Pruefung" },
    });
    expect(nein.status, nein.roh).toBe(422);
    expect(nein.code).toBe(P.PREISVERSION_CODE);
    expect(nein.text).toContain(DYN_ID);

    // 2. Dynamischer Paketpreis (55 €) + neuer Betrieb mit Alt-preisversion & dynamischem Tarif "studio" -> 200,
    //    rechte.mjs:preisfelderNeu setzt DYN_ID und tarifPutPruefen akzeptiert "studio".
    const mitDyn = JSON.parse(JSON.stringify(lesen.bestand));
    mitDyn.mandanten[0].paketZustimmungen = [z("pflege", 55)];
    mitDyn.mandanten.push(betrieb("m2", {
      tarif: "studio",
      preisversion: P.ALTE_PREISVERSION,
      paketZustimmungen: [],
    }));
    const ja = await anfrage("/api/bestand", {
      methode: "PUT",
      token: b.token,
      rumpf: { bestand: mitDyn, etag: lesen.etag, durch: "Pruefung" },
    });
    expect(ja.status, ja.roh).toBe(200);
    const g = await B.bestandLesen(store(), RAUM);
    const m2 = g.bestand.mandanten.find((x) => x.id === "m2");
    expect(m2.preisversion).toBe(DYN_ID);
    expect(m2.tarif).toBe("studio");
    expect(g.bestand.mandanten.find((x) => x.id === "m1").paketZustimmungen[0].preis).toBe(55);
  });
  it("POST /api/bestand-anlegen akzeptiert einen nur dynamisch vorhandenen Paketschlüssel erst nach Cache-Laden", async () => {
    const { store, B, P, VERSION, anfrage, betrieb, betreiberMitFaktor, z, PILOT } = await kaltstartLaden();
    expect(P.preisversion(P.PREISVERSION_2027).pakete.egm_nur_dynamisch).toBeUndefined();
    const b = await betreiberMitFaktor(RAUM);
    const r = await anfrage("/api/bestand-anlegen", {
      token: b.token,
      rumpf: {
        bestand: "r-egm-p1-dynpaket",
        inhalt: {
          version: VERSION,
          mandanten: [betrieb("m1", {
            preisversion: P.PREISVERSION_2027,
            pakete: ["egm_nur_dynamisch"],
            preisgestaltung: { pilot: PILOT },
            paketZustimmungen: [z("egm_nur_dynamisch", 61)],
          })],
        },
      },
    });
    expect(r.status, r.roh).toBe(200);
    const g = await B.bestandLesen(store(), "r-egm-p1-dynpaket");
    expect(g.bestand.mandanten[0].preisversion).toBe(DYN_ID);
  });

  it("preisCacheInvalidieren() erzwingt Neuladen auf demselben wiederverwendeten Store-Objekt", async () => {
    const { store, P, PV } = await kaltstartLaden();
    const s = store();
    const erst = await PV.preisCacheAusStoreLaden(s);
    expect(erst.aktivVersionId).toBe(DYN_ID);
    expect(P.aktivePreisversionId()).toBe(DYN_ID);
    // Innerhalb der TTL wird nicht neu geladen.
    expect((await PV.preisCacheAusStoreLaden(s)).quelle).toBe("cache");

    // Store-Stand ändern; ohne Invalidierung bleibt der TTL-Cache maßgeblich.
    await s.setJSON(PV.PREISVERWALTUNG_AKTIV_KEY, { versionId: P.AKTUELLE_PREISVERSION, aktiviertAm: JETZT });
    expect((await PV.preisCacheAusStoreLaden(s)).quelle).toBe("cache");

    const epocheVor = P.preisCacheEpoche();
    P.preisCacheInvalidieren();
    expect(P.preisCacheEpoche()).toBe(epocheVor + 1);
    expect(P.aktivePreisversionId()).toBe(P.AKTUELLE_PREISVERSION);
    const neu = await PV.preisCacheAusStoreLaden(s);
    expect(neu.quelle).not.toBe("cache");
    expect(neu.quelle).not.toBe("stale_verworfen");
    expect(P.preisCacheStand().dynamischeIds).toContain(DYN_ID);
    // Der neu geladene Stand ist wieder TTL-gecacht.
    expect((await PV.preisCacheAusStoreLaden(s)).quelle).toBe("cache");
  });

  it("W18-05: preisCacheVorladen fängt Ausnahmen auf /api/lohnarten, /api/zuschlagsbasis, /api/zuschlagsregeln und /api/monatsabschluss fail-closed als 503 ohne Pfad-Leck ab", async () => {
    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
    process.env.CENTRIC_LOHN_ZUSCHLAGSBASIS = "true";
    const { store, B, P, VERSION, anfrage, betrieb } = await kaltstartLaden();
    const PV = await import("../server/lib/preisverwaltung.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const m0 = betrieb("m1", { tarif: "pro", preisversion: P.AKTUELLE_PREISVERSION });
    m0.personen = [{ id: "l1", vorname: "L", nachname: "One", rolle: "leitung", eintritt: "2020-01-01" }];
    await B.bestandSchreiben(store(), RAUM, { version: VERSION, mandanten: [m0] }, { durch: "Pruefung" });
    const { token } = await sitzungAnlegen({
      bestand: RAUM, name: "L One", rolle: "leitung", person: "l1",
      betrieb: 0, mandantId: "m1", einheit: null, demo: false, zweifaktor: true,
    }, 3600 * 1000);
    const spy = vi.spyOn(PV, "preisCacheAusStoreLaden")
      .mockRejectedValue(new Error("ENOENT: /srv/private/preis-cache.json"));
    try {
      for (const [pfad, rumpf] of [
        ["/api/lohnarten", { lohnarten: {} }],
        ["/api/zuschlagsbasis", { zuschlagsbasis: {} }],
        ["/api/zuschlagsregeln", { zuschlaege: [] }],
        ["/api/monatsabschluss", { aktion: "abschliessen", monat: "2026-11" }],
      ]) {
        const erg = await anfrage(pfad, { token, rumpf });
        expect(erg.status, pfad).toBe(503);
        expect(erg.code, pfad).toBe("TARIFPRUEFUNG_NICHT_VERFUEGBAR");
        expect(erg.roh, pfad).not.toContain("/srv/private");
        expect(erg.roh, pfad).not.toContain("preis-cache.json");
        expect(erg.roh, pfad).not.toContain("ENOENT");
      }
    } finally {
      spy.mockRestore();
    }
  });

  it("W19-06: /api/monatsabschluss (Stufe b) führt preisCacheVorladen fail-closed vor teileSchreiben aus", async () => {
    const vorherDurchsetzung = process.env.CENTRIC_TARIFDURCHSETZUNG;
    const vorherSeg = process.env.CENTRIC_ABSCHLUSS_SEGMENTWEISE;
    const vorherOhne = process.env.CENTRIC_ABSCHLUSS_OHNE_SPERRE;
    const vorherTeil = process.env.CENTRIC_TEILSPEICHERUNG;
    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    process.env.CENTRIC_ABSCHLUSS_SEGMENTWEISE = "true";
    process.env.CENTRIC_ABSCHLUSS_OHNE_SPERRE = "true";
    process.env.CENTRIC_TEILSPEICHERUNG = "true";
    try {
      const { store, B, P, VERSION, anfrage, betrieb } = await kaltstartLaden();
      const PV = await import("../server/lib/preisverwaltung.mjs");
      const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
      const m0 = betrieb("m1", { tarif: "pro", preisversion: P.AKTUELLE_PREISVERSION, monatsabschluss: {} });
      m0.personen = [{ id: "l1", vorname: "L", nachname: "One", rolle: "leitung", eintritt: "2020-01-01" }];
      await B.bestandSchreiben(store(), RAUM, { version: VERSION, mandanten: [m0] }, { durch: "Pruefung" });
      const { token } = await sitzungAnlegen({
        bestand: RAUM, name: "L One", rolle: "leitung", person: "l1",
        betrieb: 0, mandantId: "m1", einheit: null, demo: false, zweifaktor: true,
      }, 3600 * 1000);
      const pcSpy = vi.spyOn(PV, "preisCacheAusStoreLaden")
        .mockRejectedValue(new Error("EIO: /srv/private/preis-cache.json"));
      const snapSpy = vi.spyOn(B, "bestandSchnappschussAuswahl");
      const twSpy = vi.spyOn(B, "teileSchreiben");
      try {
        const erg = await anfrage("/api/monatsabschluss", {
          token,
          rumpf: { aktion: "abschliessen", monat: "2026-11" },
        });
        expect(erg.status).toBe(503);
        expect(erg.code).toBe("TARIFPRUEFUNG_NICHT_VERFUEGBAR");
        expect(snapSpy).not.toHaveBeenCalled();
        expect(twSpy).not.toHaveBeenCalled();
        const nach = await B.bestandLesen(store(), RAUM);
        expect(nach.bestand.mandanten[0].monatsabschluss?.["2026-11"]).toBeUndefined();
      } finally {
        pcSpy.mockRestore();
        snapSpy.mockRestore();
        twSpy.mockRestore();
      }
    } finally {
      if (vorherDurchsetzung === undefined) delete process.env.CENTRIC_TARIFDURCHSETZUNG;
      else process.env.CENTRIC_TARIFDURCHSETZUNG = vorherDurchsetzung;
      if (vorherSeg === undefined) delete process.env.CENTRIC_ABSCHLUSS_SEGMENTWEISE;
      else process.env.CENTRIC_ABSCHLUSS_SEGMENTWEISE = vorherSeg;
      if (vorherOhne === undefined) delete process.env.CENTRIC_ABSCHLUSS_OHNE_SPERRE;
      else process.env.CENTRIC_ABSCHLUSS_OHNE_SPERRE = vorherOhne;
      if (vorherTeil === undefined) delete process.env.CENTRIC_TEILSPEICHERUNG;
      else process.env.CENTRIC_TEILSPEICHERUNG = vorherTeil;
    }
  });
});
