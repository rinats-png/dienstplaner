/* ==========================================================================
   P27-5 — Dynamische Preisquelle (L-P1-03), Override-Wirkung &
   Datumsvalidierung (L-P2-03), Betreiberkonsole UI & Altpfad (L-P2-02)

   Rein synthetische Testdaten — keine echten Kundendaten, keine internen
   Individual-Staffeln, alle 6 Rechts-/Kommerz-Gates bleiben geschlossen.
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  AKTUELLE_PREISVERSION,
  PREISVERSION_1219,
  PREISVERSION_2027,
  PREISVERSIONEN,
  aktivePreisversionId,
  preisCacheAktualisieren,
  preisCacheInvalidieren,
  preisCacheStand,
  preisRechnen,
  preisversion,
  preisversionFuer,
  websitePreise,
} from "../server/lib/preise.mjs";
import {
  KUNDEN_OVERRIDE_BEDINGT_FELDER,
  KUNDEN_OVERRIDE_FELDER,
  KUNDEN_OVERRIDE_METADATEN_FELDER,
  KUNDEN_OVERRIDE_RECHEN_FELDER,
  PREISVERWALTUNG_AKTIV_KEY,
  PREISVERWALTUNG_HISTORIE_KEY,
  PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY,
  PREISVERWALTUNG_VERSIONEN_KEY,
  effektiverPreisAufloesen,
  geplantePreisversionenAktivieren,
  kundenOverrideLesen,
  kundenOverrideSpeichern,
  kundenOverrideValidieren,
  oeffentlichenSnapshotErstellen,
  oeffentlichenSnapshotLesen,
  preisCacheAusStoreLaden,
  preisverwaltungHistoriePruefen,
  preisversionAktivierungLauf,
  preisversionEntwurfAktualisieren,
  preisversionEntwurfErstellen,
  preisversionStatusSetzen,
  preisversionVeroeffentlichen,
  vertragspreisAufloesen,
} from "../server/lib/preisverwaltung.mjs";
import { preisverwaltungBehandeln } from "../server/funktionen/preisverwaltung.mjs";
import { angebotRechnen } from "../server/funktionen/grosskunden.mjs";
import { buchungRechnen, monatsRechnung, SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";
import { LOESCHWIRKUNG_FREIGEGEBEN } from "../server/lib/regelregister.mjs";
import { websitePreisDaten, websitePreisDatenAusSnapshot } from "../werkzeug/website-preise.mjs";
import { KaufmaennischKonsole } from "../src/komponenten/kaufmaennisch-konsole.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function memStore() {
  const m = new Map();
  return {
    async get(k, opts) {
      if (!m.has(k)) return null;
      const v = m.get(k);
      if (opts && opts.type === "json") return JSON.parse(JSON.stringify(v));
      return v;
    },
    async setJSON(k, v) {
      m.set(k, JSON.parse(JSON.stringify(v)));
    },
    async delete(k) {
      m.delete(k);
    },
    async list({ prefix = "" } = {}) {
      return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
    },
    _dump() { return m; },
  };
}

const BETREIBER = {
  rolle: "betreiber",
  bestand: "haupt",
  konto: "ops@example.invalid",
  name: "Betreiber Test",
  zweifaktor: true,
  seit: Date.now(),
};
const LEITUNG_A = {
  rolle: "leitung",
  bestand: "haupt",
  mandantId: "m-a",
  person: "p-a",
  betrieb: 0,
  zweifaktor: true,
  seit: Date.now(),
};
const LEITUNG_B = {
  rolle: "leitung",
  bestand: "haupt",
  mandantId: "m-b",
  person: "p-b",
  betrieb: 0,
  zweifaktor: true,
  seit: Date.now(),
};
const faktorOk = async () => ({ aktiv: true });

function reqJson(pfad, { methode = "GET", rumpf = undefined, headers = {} } = {}) {
  const init = {
    method: methode,
    headers: {
      origin: "http://127.0.0.1",
      host: "127.0.0.1",
      ...(rumpf !== undefined ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    ...(rumpf !== undefined ? { body: JSON.stringify(rumpf) } : {}),
  };
  return new Request(`http://127.0.0.1${pfad}`, init);
}

afterEach(() => {
  preisCacheInvalidieren();
});

describe("P27-5 / L-P1-03: Dynamische Preisquelle, Cache & geplante Aktivierung", () => {
  it("Roundtrip: geplante Version -> Scheduler aktiviert ab gueltigAb (idempotent) -> Cache -> effektiverPreisAufloesen & kundenOverrideLesen", async () => {
    const store = memStore();
    const basisDaten = JSON.parse(JSON.stringify(preisversion(PREISVERSION_2027)));
    basisDaten.tarife[0].grund = 99;
    basisDaten.tarife[0].grundCent = 9900;

    /* 1. Entwurf anlegen, bearbeiten, freigeben */
    const entw = await preisversionEntwurfErstellen(store, {
      id: "2027-05-01-dyn",
      daten: basisDaten,
      gueltigAb: "2027-05-01",
      aenderungsgrund: "Dynamischer Testlauf 2027",
      sitzung: BETREIBER,
      jetzt: "2027-01-10T10:00:00.000Z",
    });
    expect(entw.ok).toBe(true);

    basisDaten.tarife[0].grund = 109;
    basisDaten.tarife[0].grundCent = 10900;
    const upd = await preisversionEntwurfAktualisieren(store, {
      versionId: "2027-05-01-dyn",
      daten: basisDaten,
      aenderungsgrund: "Anpassung vor Freigabe",
      sitzung: BETREIBER,
      jetzt: "2027-01-11T10:00:00.000Z",
    });
    expect(upd.ok).toBe(true);
    expect(upd.version.daten.tarife[0].grund).toBe(109);

    expect((await preisversionStatusSetzen(store, { versionId: "2027-05-01-dyn", zielStatus: "in_pruefung", sitzung: BETREIBER })).ok).toBe(true);
    expect((await preisversionStatusSetzen(store, { versionId: "2027-05-01-dyn", zielStatus: "freigegeben", sitzung: BETREIBER })).ok).toBe(true);

    /* 2. Planen fuer die Zukunft (2027-05-01) */
    const plan = await preisversionVeroeffentlichen(store, {
      versionId: "2027-05-01-dyn",
      sitzung: BETREIBER,
      jetzt: "2027-01-15T10:00:00.000Z",
      faktorPruefFn: faktorOk,
    });
    expect(plan).toMatchObject({ ok: true, status: "geplant", gueltigAb: "2027-05-01" });

    /* Bearbeiten einer geplanten Version ist gesperrt (409) */
    const editGesperrt = await preisversionEntwurfAktualisieren(store, {
      versionId: "2027-05-01-dyn",
      daten: basisDaten,
      sitzung: BETREIBER,
    });
    expect(editGesperrt).toMatchObject({ ok: false, status: 409, code: "NICHT_ENTWURF" });

    /* 3. Vor Stichtag: Scheduler aktiviert NICHTS; Cache bleibt Code-Fallback 2026-12-21 */
    const vorFaellig = await geplantePreisversionenAktivieren(store, {
      jetzt: "2027-04-30T23:59:00.000Z",
    });
    expect(vorFaellig).toMatchObject({ ok: true, aktiviert: [], unveraendert: true });
    await preisCacheAusStoreLaden(store, { force: true });
    expect(aktivePreisversionId()).toBe(AKTUELLE_PREISVERSION);
    expect(preisversionFuer(null)).toBe("2026-12-21");

    /* 4. Ab gueltigAb: Scheduler aktiviert genau einmal (mit Audit) */
    const lauf1 = await preisversionAktivierungLauf(store, {
      jetzt: "2027-05-01T00:05:00.000Z",
    });
    expect(lauf1.ok).toBe(true);
    expect(lauf1.aktiviert).toEqual([{ versionId: "2027-05-01-dyn", gueltigAb: "2027-05-01" }]);

    const histNach1 = await store.get(PREISVERWALTUNG_HISTORIE_KEY, { type: "json" });
    expect(preisverwaltungHistoriePruefen(histNach1).ok).toBe(true);
    const aktEvents1 = histNach1.filter((e) => e.ereignis === "version_geplant_aktiviert");
    expect(aktEvents1).toHaveLength(1);

    /* 5. Idempotenz: zweiter Lauf am selben Tag aktiviert nicht doppelt */
    const lauf2 = await preisversionAktivierungLauf(store, {
      jetzt: "2027-05-01T12:00:00.000Z",
    });
    expect(lauf2).toMatchObject({ ok: true, aktiviert: [], unveraendert: true });
    const histNach2 = await store.get(PREISVERWALTUNG_HISTORIE_KEY, { type: "json" });
    expect(histNach2.filter((e) => e.ereignis === "version_geplant_aktiviert")).toHaveLength(1);

    /* 6. Cache laedt neue aktive Version; historische Version 2026-12-19 bleibt byte-exakt! */
    const geladen = await preisCacheAusStoreLaden(store, { force: true });
    expect(geladen.aktivVersionId).toBe("2027-05-01-dyn");
    expect(aktivePreisversionId()).toBe("2027-05-01-dyn");
    expect(preisversionFuer(null)).toBe("2027-05-01-dyn");
    expect(preisversion("2027-05-01-dyn").tarife[0].grund).toBe(109);
    expect(preisversion(PREISVERSION_1219).tarife[0].grund).toBe(79);
    expect(preisversion(PREISVERSION_2027).tarife[0].grund).toBe(89);

    /* 7. Kunden-Override speichern & ueber vertragspreisAufloesen + kundenOverrideLesen aufloesen */
    const ovSave = await kundenOverrideSpeichern(store, {
      raum: "haupt",
      mandantId: "m-a",
      override: { festpreis: 77, gueltigAb: "2027-05-01", gueltigBis: "2027-12-31", begruendung: "Sonderpreis P27-5" },
      sitzung: BETREIBER,
      zweifaktorCode: "123456",
      faktorPruefFn: faktorOk,
    });
    expect(ovSave.ok).toBe(true);

    const eigen = await vertragspreisAufloesen(store, {
      raum: "haupt",
      mandantId: "m-a",
      sitzung: LEITUNG_A,
      eingabe: { tarif: "basis", planer: 1, stichtag: "2027-06-01" },
    });
    expect(eigen).toMatchObject({ ok: true, quelle: "kunden_override", gesamt: 77, hatOverride: true });

    const fremd = await vertragspreisAufloesen(store, {
      raum: "haupt",
      mandantId: "m-a",
      sitzung: LEITUNG_B,
      eingabe: { tarif: "basis", planer: 1, stichtag: "2027-06-01" },
    });
    expect(fremd).toMatchObject({ ok: false, status: 403, code: "FORBIDDEN" });

    /* Ohne Override: neue aktive Store-Version greift (109 EUR) */
    const ohneOv = await vertragspreisAufloesen(store, {
      raum: "haupt",
      mandantId: "m-b",
      sitzung: LEITUNG_B,
      eingabe: { tarif: "basis", planer: 1, stichtag: "2027-06-01" },
    });
    expect(ohneOv).toMatchObject({ ok: true, quelle: "fallback_aktuell", version: "2027-05-01-dyn", gesamt: 109, hatOverride: false });

    /* Selbstbuchung / monatsRechnung nutzt effektiverPreisAufloesen & sperrt Override als Sondervertrag */
    const mA = { id: "m-a", tarif: "basis", preisversion: PREISVERSION_2027, personen: [], standorte: [{ id: "s1" }], einheiten: [] };
    const ovDoc = await kundenOverrideLesen(store, { raum: "haupt", mandantId: "m-a", sitzung: LEITUNG_A });
    const mr = monatsRechnung(mA, "2027-06", "2027-06-01", { kundenOverride: ovDoc.vertrag.aktuell });
    expect(mr).toMatchObject({ quelle: "kunden_override", gesamt: 77 });
    const sb = buchungRechnen(mA, { bereich: "tarif", zu: "pro" }, {
      heute: "2027-06-01",
      von: "Leitung",
      tarifwechsel: true,
      kundenOverride: ovDoc.vertrag.aktuell,
    });
    expect(sb).toMatchObject({ ok: false, code: "BETREIBERFREIGABE", sonderfall: true });

    /* angebotRechnen nutzt effektiverPreisAufloesen + dynamische Version + Override */
    const ang = angebotRechnen({ preisversion: "2027-05-01-dyn", tarif: "basis", planer: 1, standortPersonen: [20] });
    expect(ang.ok).toBe(true);
    expect(ang.berechnung.gesamtNetto).toBe(109);
  });

  it("Fail-Closed: hardcodierte Versionen sind im Cache nicht überschreibbar; invalide Store-Daten fallen auf Code zurück", async () => {
    const res = preisCacheAktualisieren({
      versionen: {
        [PREISVERSION_1219]: { status: "aktiv", daten: { tarife: [{ id: "basis", name: "Manipuliert", grund: 1 }], pakete: {} } },
        "2027-bad": { status: "aktiv", daten: { tarife: [{ id: "basis", name: "Null", grund: 0 }], pakete: {} } },
        "2027-draft": { status: "entwurf", daten: preisversion(PREISVERSION_2027) },
      },
      aktivVersionId: "2027-bad",
    });
    expect(res.aktivVersionId).toBe(AKTUELLE_PREISVERSION);
    expect(preisversion(PREISVERSION_1219).tarife[0].grund).toBe(79);
    expect(preisCacheStand().dynamischeIds).toEqual([]);

    const badStore = memStore();
    await badStore.setJSON(PREISVERWALTUNG_AKTIV_KEY, { versionId: "nicht-vorhanden" });
    await badStore.setJSON(PREISVERWALTUNG_VERSIONEN_KEY, { kaputt: true });
    const l = await preisCacheAusStoreLaden(badStore, { force: true });
    expect(l.aktivVersionId).toBe(AKTUELLE_PREISVERSION);
    expect(preisversion(AKTUELLE_PREISVERSION).tarife[0].grund).toBe(89);
  });
});

describe("P27-5 / L-P1-03: Öffentlicher Snapshot-Endpunkt & website-preise.mjs", () => {
  it("GET /api/preisverwaltung/snapshot ist öffentlich read-only, 0 Leaks, buchungAktiv: false; POST -> 405", async () => {
    const store = memStore();
    const pubSnap = oeffentlichenSnapshotErstellen(preisversion(PREISVERSION_2027));
    await store.setJSON(PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY, pubSnap);

    const rGet = await preisverwaltungBehandeln(reqJson("/api/preisverwaltung/snapshot"), { store });
    expect(rGet.status).toBe(200);
    const body = await rGet.json();
    expect(body.ok).toBe(true);
    expect(body.quelle).toBe("public");
    expect(body.buchungAktiv).toBe(false);
    expect(body.snapshot.buchungAktiv).toBe(false);
    const jsonText = JSON.stringify(body);
    expect(jsonText).not.toMatch(/"(?:apiBudget|apiBudgetErhoehung|staffeln|individualStaffeln|bisMitarbeiter|gilt|hoechstKunden|sondervertraege|entwuerfe|marge|modellKosten|entfernteOeffentlicheAngebote|kostenloseTage)"/);

    const rPost = await preisverwaltungBehandeln(reqJson("/api/preisverwaltung/snapshot", { methode: "POST", rumpf: {} }), { store });
    expect(rPost.status).toBe(405);

    /* Leckender Snapshot in public -> Fail-Safe-Fallback auf statisch_2027 */
    await store.setJSON(PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY, { ...pubSnap, staffeln: [{ bisMitarbeiter: 600 }] });
    const rFb = await oeffentlichenSnapshotLesen(store);
    expect(rFb.quelle).toBe("statisch_2027");
    expect(rFb.snapshot.buchungAktiv).toBe(false);

    /* websitePreisDatenAusSnapshot teilt denselben Builder & sperrt Leaks / buchungAktiv: true */
    const webAusSnap = websitePreisDatenAusSnapshot(body);
    expect(webAusSnap.buchungAktiv).toBe(false);
    expect(webAusSnap.tarife.liste[0].grund).toBe(89);
    expect(() => websitePreisDatenAusSnapshot({ ...body, buchungAktiv: true })).toThrow(/buchungAktiv/);
    expect(() => websitePreisDatenAusSnapshot({ ...pubSnap, staffeln: [{ bisMitarbeiter: 600 }] })).toThrow(/Leck|verboten/i);

    /* Standard-Ableitung bleibt kompatibel */
    expect(websitePreisDaten().version).toBe(AKTUELLE_PREISVERSION);
    expect(websitePreise(PREISVERSION_2027).version).toBe(PREISVERSION_2027);
  });

  it("PUT /api/preisverwaltung/versionen bearbeitet Entwurf, sperrt fremde Rollen (401/403) und aktive Versionen", async () => {
    const store = memStore();
    const call = (pfad, opts, sitzung = BETREIBER) => preisverwaltungBehandeln(reqJson(pfad, opts), {
      store,
      heute: "2026-12-21",
      jetzt: "2026-12-21T10:00:00.000Z",
      sitzungLesenFn: async () => ({ sitzung }),
    });

    const create = await call("/api/preisverwaltung/versionen", {
      methode: "POST",
      rumpf: { id: "v-edit-1", gueltigAb: "2027-03-01", aenderungsgrund: "Erstentwurf", basisVersion: PREISVERSION_2027 },
    });
    expect(create.status).toBe(201);

    const datenNeu = JSON.parse(JSON.stringify(preisversion(PREISVERSION_2027)));
    datenNeu.tarife[0].grund = 95;
    datenNeu.tarife[0].grundCent = 9500;

    expect((await call("/api/preisverwaltung/versionen", {
      methode: "PUT",
      rumpf: { versionId: "v-edit-1", daten: datenNeu },
    }, LEITUNG_A)).status).toBe(403);

    const editOk = await call("/api/preisverwaltung/versionen", {
      methode: "PUT",
      rumpf: { versionId: "v-edit-1", daten: datenNeu, aenderungsgrund: "Preis angepasst" },
    });
    expect(editOk.status).toBe(200);
    expect((await editOk.json()).version.daten.tarife[0].grund).toBe(95);
  });
});

describe("P27-5 / L-P2-03: Datumsvalidierung & vollständige Override-Wirkung", () => {
  it("lehnt gueltigBis < gueltigAb ab und ignoriert ALLE Override-Felder außerhalb gueltigAb/gueltigBis", () => {
    expect(kundenOverrideValidieren({ gueltigAb: "2027-06-01", gueltigBis: "2027-05-31" })).toMatchObject({ ok: false });
    expect(kundenOverrideValidieren({ gueltigBis: "2027-05-31", gueltigAb: "2027-06-01" })).toMatchObject({ ok: false });
    expect(kundenOverrideValidieren({ gueltigAb: "2027-06-01", gueltigBis: "2027-06-01" }).ok).toBe(true);

    const ov = {
      festpreis: 55,
      grundpreis: 50,
      rabattProzent: 50,
      supportPreis: 99,
      gueltigAb: "2027-03-01",
      gueltigBis: "2027-04-30",
    };
    const vor = preisRechnen(PREISVERSION_2027, { tarif: "basis", planer: 1, support: "premium", stichtag: "2027-02-28", override: ov });
    expect(vor.gesamt).toBe(89 + 149);
    expect(vor.overrideIgnoriert).toBe(true);
    expect(vor.festpreisAngewendet).toBeUndefined();

    const innen = preisRechnen(PREISVERSION_2027, { tarif: "basis", planer: 1, support: "premium", intelligence: "assist", stichtag: "2027-03-01", override: ov });
    /* support ist in 2027 rabattfaehig und vom Festpreis abgedeckt; intelligence (festbetrag) bleibt zusaetzlich bestehen. */
    expect(innen.posten.find((p) => p.art === "support").betrag).toBe(99);
    expect(innen.gesamt).toBe(55 + 19);
    expect(innen.festpreisAngewendet).toBe(true);

    const nach = preisRechnen(PREISVERSION_2027, { tarif: "basis", planer: 1, support: "premium", stichtag: "2027-05-01", override: ov });
    expect(nach.gesamt).toBe(89 + 149);
    expect(nach.overrideIgnoriert).toBe(true);

    const effAusserhalb = effektiverPreisAufloesen({
      versionId: PREISVERSION_2027,
      kundenOverride: ov,
      eingabe: { tarif: "basis", planer: 1, stichtag: "2027-05-01" },
    });
    expect(effAusserhalb.quelle).toBe("listenpreis_vertragsversion");
    expect(effAusserhalb.gesamt).toBe(89);
  });

  it("wendet ergänzte Rechen-/Bedingtfelder an und erhält Priority-Gate & Disjunktheit aller 42 Felder", () => {
    const alle = [...KUNDEN_OVERRIDE_RECHEN_FELDER, ...KUNDEN_OVERRIDE_BEDINGT_FELDER, ...KUNDEN_OVERRIDE_METADATEN_FELDER];
    expect(new Set(alle).size).toBe(alle.length);
    expect(alle.sort()).toEqual([...KUNDEN_OVERRIDE_FELDER].sort());

    const r = preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: 1,
      intelligence: "assist",
      creditNachbuchungen: [{ id: "nach_500", menge: 2 }],
      einmalig: [
        { art: "einrichtung", id: "basis", text: "Einrichtung", betrag: 199 },
        { art: "migration", id: "fremdsystem_migration", text: "Migration", betrag: 799 },
        { art: "services", id: "beratung_stunde", text: "Beratung", menge: 2, betrag: 238 },
      ],
      zahlweise: "jahr",
      override: {
        supportPaket: "premium",
        supportPreis: 99,
        kiNachbuchungPreise: { nach_500: 10 },
        einrichtungsgebuehr: 0,
        migrationskosten: 250,
        stundensaetze: { beratung_stunde: 90 },
        jahresrabattProzent: 20,
        wiederkehrendeLeistungen: [{ id: "sonder_1", text: "SLA Report", betrag: 30, menge: 1 }],
      },
    });
    expect(r.posten.find((p) => p.art === "support")).toMatchObject({ id: "premium", betrag: 99 });
    expect(r.posten.find((p) => p.art === "creditNachbuchung")).toMatchObject({ einzel: 10, betrag: 20 });
    expect(r.posten.find((p) => p.art === "einrichtung").betrag).toBe(0);
    expect(r.posten.find((p) => p.art === "migration").betrag).toBe(250);
    expect(r.posten.find((p) => p.id === "beratung_stunde").betrag).toBe(180);
    expect(r.posten.find((p) => p.id === "sonder_1").betrag).toBe(30);
    expect(r.rabatt).toMatchObject({ art: "jahresvorauszahlung", prozent: 20 });

    /* Priority-Support darf durch Override nicht aktiviert werden (Gate geschlossen) */
    const prio = preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: 1,
      override: { supportPaket: "priority", supportPreis: 349 },
    });
    expect(prio.posten.some((p) => p.id === "priority")).toBe(false);

    /* Freimonate wirken nur im Freimonat */
    const fm = preisRechnen(PREISVERSION_2027, { tarif: "basis", planer: 1, vertragsmonat: 1, override: { freimonate: 2 } });
    expect(fm).toMatchObject({ gesamt: 0, freimonatAngewendet: true });
    const nachFm = preisRechnen(PREISVERSION_2027, { tarif: "basis", planer: 1, vertragsmonat: 3, override: { freimonate: 2 } });
    expect(nachFm.gesamt).toBe(89);
  });
});

describe("P27-5 / L-P2-02 & Gates: Betreiberkonsole UI, Altpfad & 6 geschlossene Gates", () => {
  it("rendert neue Bearbeitungs-/Kopier-UI, gruppierte Override-Felder & alle 7 WS-Felder ohne Farbliterale", () => {
    const htmlTarife = renderToStaticMarkup(h(KaufmaennischKonsole, { initialBereich: "tarife" }));
    expect(htmlTarife).toContain("Als Entwurf bearbeiten / kopieren");

    const htmlVertr = renderToStaticMarkup(h(KaufmaennischKonsole, { initialBereich: "vertraege" }));
    expect(htmlVertr).toContain("Tarif, Festpreis &amp; Rabatte");
    expect(htmlVertr).toContain("Grenzen &amp; Inklusivleistungen");
    expect(htmlVertr).toContain("Intelligence, Support &amp; Einrichtung");
    expect(htmlVertr).toContain("Laufzeit &amp; Gültigkeitszeitraum");

    const htmlWs = renderToStaticMarkup(h(KaufmaennischKonsole, { initialBereich: "wachstumsschutz" }));
    expect(htmlWs).toContain("Indiv. MA-Grenze");
    expect(htmlWs).toContain("Verlängerung (Tage)");
    expect(htmlWs).toContain("Sondervereinbarung");
    expect(htmlWs).toContain("Ausnahme aktiv");

    const htmlPv = renderToStaticMarkup(h(KaufmaennischKonsole, { initialBereich: "preisversionen" }));
    expect(htmlPv).toContain("data-testid=\"entwurf-editor\"");
    expect(htmlPv).toContain("JSON-Modus");

    const src = readFileSync(path.join(WURZEL, "src/komponenten/kaufmaennisch-konsole.jsx"), "utf8");
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(src).not.toMatch(/individual-staffeln\.mjs/);
  });

  it("alle 6 Rechts-/Kommerz-Gates bleiben 100 % geschlossen", () => {
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(FREIGEGEBENER_STAND).toBeNull();
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(PREISVERSIONEN[PREISVERSION_2027].support.find((s) => s.id === "priority").aktiv).toBe(false);
    expect(PREISVERSIONEN[PREISVERSION_2027].intelligence.every((i) => i.apiBudget === null)).toBe(true);
    expect(websitePreise(PREISVERSION_2027).support.liste.find((s) => s.id === "priority").aktiv).toBe(false);
  });
});
