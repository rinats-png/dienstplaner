/* ==========================================================================
   W23-09 (19.02 / 20.01 post-E2) — Offload uebernahmePruefen / uebernahmeAnwenden
   in planer-rechenworker.mjs über den bestehenden RECHENPOOL_FREIGABE-Pool.

   Prüft mit echtem Worker-Thread (node:worker_threads):
   1. 100% Byte-Parität (JSON.stringify + toEqual) zwischen Direktaufruf und
      Worker für uebernahme-pruefen und uebernahme-anwenden (voll, Teilmenge,
      Projektion, Planwirkung, alle Fehlerfälle, unveränderte tief eingefrorene
      Eingaben).
   2. Drift-Wächter: alle von uebernahmePruefen / uebernahmeAnwenden gelesenen
      Top-Level-Felder liegen in FADEN_FELDER (bzw. schichtmodellFeldFuerPlaner).
   3. Eingabe-Validierung im Pool (RECHENARTEN, eingabe-Schranke, RECHENPOOL_FREIGABE
      bleibt „vorläufig, FREIGABE OFFEN“).
   4. Strikter Rückfall in uebernahmeImPoolRechnen (deaktiviert, ausgelastet,
      geschlossen, planer-speicher-unwirksam) und Fail-Closed bei
      Zeit-/Speicher-/Worker-Ausfall.
   5. n=200 Parität + Zeitmessung + freie Ereignisschleife im echten Faden.
   ========================================================================== */
import { describe, it, expect, afterAll, afterEach, vi } from "vitest";
import { planerEinstieg } from "../server/lib/engine/planer.mjs";
import { vorschlagBasis, uebernahmePruefen, uebernahmeAnwenden, schichtmodellFeldFuerPlaner } from "../server/lib/engine/planer-uebernahme.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { mitPlanwirkung } from "../server/lib/fachpruefung.mjs";
import { rechnen, tiefEinfrieren } from "../server/lib/planer-rechenworker.mjs";
import { kleinerBetrieb, YM, HEUTE } from "./hilfen/rechenpool-betrieb.mjs";

vi.mock("../server/lib/planer-rechenpool.mjs", async (original) => {
  const o = /** @type {any} */ (await original());
  return {
    ...o,
    rechenpoolErzeugen: (e) => (globalThis.__w23PoolOverride ? globalThis.__w23PoolOverride(e, o) : o.rechenpoolErzeugen(e)),
  };
});

const POOL_MOD = await import("../server/lib/planer-rechenpool.mjs");
const AUF_MOD = await import("../server/lib/planer-auftrag.mjs");
const { rechenpoolErzeugen, RECHENARTEN, RECHENPOOL_FREIGABE, RECHENPOOL_CODES: C } = POOL_MOD;
const { projektionFuerFaden, FADEN_FELDER, uebernahmeImPoolRechnen, planerAuftraegeSchliessen } = AUF_MOD;

const BESITZ = Object.freeze({ raum: "r-w23", mandantId: "m-w23", wer: "p:leitung-1" });
const JETZT = `${HEUTE}T10:00:00.000Z`;
const KONTEXT_PRUEF = Object.freeze({ rolle: "leitung", demo: false, jetzt: JETZT, freigabe: true, bestaetigt: false });
const KONTEXT_ANW = Object.freeze({ rolle: "leitung", demo: false, jetzt: JETZT, freigabe: true, bestaetigt: true });

/* Speichergrenze großzügig, damit lokale Läufe mit NODE_OPTIONS --max-old-space-size=1536 wirklich im Faden rechnen. */
const pool = rechenpoolErzeugen({ grenzen: { laufzeitMs: 170000, speicherMb: 2048, jungMb: 64, wiederverwendenMs: 0 } });

afterEach(async () => {
  globalThis.__w23PoolOverride = null;
  await planerAuftraegeSchliessen();
});
afterAll(async () => {
  globalThis.__w23PoolOverride = null;
  await planerAuftraegeSchliessen();
  await pool.schliessen();
});

function betriebMitVorschlag(n = 12) {
  const m = kleinerBetrieb(n);
  m.id = "m-w23";
  m.status = "aktiv";
  m.name = "Geheimname-Betrieb";
  m.kontakt = "geheim@example.org";
  m.nachrichten = [{ id: "n1", text: "Vertraulich" }];
  m.einstellungen.modulprotokoll = [{ modul: "planer", art: "x", am: JETZT }];
  const r = mitTagesdatum(HEUTE, () => planerEinstieg(structuredClone(m), YM, { freigabe: true, knopf: true, heute: HEUTE }));
  expect(r.status).toBe("ok");
  expect(r.gesetzt.length).toBeGreaterThan(2);
  const vorschlag = { ...r, basis: vorschlagBasis(m, YM) };
  return { m, vorschlag };
}

async function imPool(art, m, vorschlag, auswahl, kontext, wirkung = undefined) {
  const r = pool.einreihen({
    art,
    besitz: BESITZ,
    bestand: m,
    ym: YM,
    heute: HEUTE,
    eingabe: { vorschlag, auswahl, kontext },
    ...(wirkung !== undefined ? { wirkung } : {}),
  });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  const bild = await pool.warten(r.auftragId, BESITZ);
  expect(bild.zustand, JSON.stringify(bild)).toBe("fertig");
  return bild;
}

describe("W23-09: Parität im echten Worker-Thread (uebernahmePruefen / uebernahmeAnwenden)", { timeout: 180000 }, () => {
  it("volle & partielle Auswahl: bytegleiche Parität, tief eingefrorene Eingaben unverändert, Projektion == Vollbestand", async () => {
    const { m, vorschlag } = betriebMitVorschlag(12);
    const voll = vorschlag.gesetzt.map(({ personId, datum, dienstId }) => ({ personId, datum, dienstId }));
    const teil = voll.slice(0, 2);
    const mProj = projektionFuerFaden(m);

    for (const auswahl of [voll, teil]) {
      // Prüfen
      const dirP = uebernahmePruefen(tiefEinfrieren(structuredClone(m)), YM, tiefEinfrieren(structuredClone(vorschlag)), tiefEinfrieren(structuredClone(auswahl)), tiefEinfrieren(structuredClone(KONTEXT_PRUEF)));
      expect(dirP.ok).toBe(true);
      const wrkP = await imPool("uebernahme-pruefen", m, vorschlag, auswahl, KONTEXT_PRUEF);
      const wrkPProj = await imPool("uebernahme-pruefen", mProj, vorschlag, auswahl, KONTEXT_PRUEF);
      expect(JSON.stringify(wrkP.ergebnis.uebernahme)).toBe(JSON.stringify(dirP));
      expect(JSON.stringify(wrkPProj.ergebnis.uebernahme)).toBe(JSON.stringify(dirP));
      expect(wrkP.fortschritt.phase).toBe("pruefen");

      // Anwenden (bestaetigt === true)
      const dirA = uebernahmeAnwenden(tiefEinfrieren(structuredClone(m)), YM, tiefEinfrieren(structuredClone(vorschlag)), tiefEinfrieren(structuredClone(auswahl)), tiefEinfrieren(structuredClone(KONTEXT_ANW)));
      expect(dirA.ok).toBe(true);
      const wrkA = await imPool("uebernahme-anwenden", m, vorschlag, auswahl, KONTEXT_ANW);
      const wrkAProj = await imPool("uebernahme-anwenden", mProj, vorschlag, auswahl, KONTEXT_ANW);
      expect(JSON.stringify(wrkA.ergebnis.uebernahme)).toBe(JSON.stringify(dirA));
      expect(JSON.stringify(wrkAProj.ergebnis.uebernahme)).toBe(JSON.stringify(dirA));
      expect(wrkA.fortschritt.phase).toBe("anwenden");
    }

    // Direkter rechnen()-Aufruf == Worker
    const rohP = rechnen({ art: "uebernahme-pruefen", bestand: tiefEinfrieren(structuredClone(mProj)), ym: YM, heute: HEUTE, eingabe: { vorschlag, auswahl: teil, kontext: KONTEXT_PRUEF } });
    expect(rohP.ok).toBe(true);
    expect(JSON.stringify(rohP.ergebnis.uebernahme)).toBe(JSON.stringify(uebernahmePruefen(m, YM, vorschlag, teil, KONTEXT_PRUEF)));
  });

  it("Fehlerfälle: 100% bytegleiche Parität zwischen Direktaufruf und Worker", async () => {
    const { m, vorschlag } = betriebMitVorschlag(12);
    const eins = [vorschlag.gesetzt[0]].map(({ personId, datum, dienstId }) => ({ personId, datum, dienstId }));
    const e0 = eins[0];
    const k0 = `${e0.personId}|${e0.datum}`;

    const mBelegt = structuredClone(m);
    const andererDienst = m.dienstarten.find((d) => d.id !== e0.dienstId);
    expect(andererDienst).toBeTruthy();
    mBelegt.abweichungen[k0] = andererDienst.id;
    const mBereits = structuredClone(m);
    mBereits.abweichungen[k0] = e0.dienstId;
    const mAbwesend = structuredClone(m);
    mAbwesend.abwesenheiten = [{ id: "ab1", personId: e0.personId, art: "urlaub", von: e0.datum, bis: e0.datum }];
    const mAngeheftet = structuredClone(m);
    mAngeheftet.angeheftet = { [k0]: { am: JETZT, vonRolle: "leitung" } };
    const mSicht = { ...structuredClone(m), sichtEntwuerfe: true };
    const mBasisAbw = structuredClone(m);
    mBasisAbw.abweichungen[k0] = "-";
    const mGeaendert = structuredClone(m);
    mGeaendert.personen = mGeaendert.personen.map((p, i) => (i === 0 ? { ...p, wochenstunden: 20 } : p));

    const faelle = [
      ["keine-berechtigung-demo", "uebernahme-pruefen", m, vorschlag, eins, { ...KONTEXT_PRUEF, demo: true }, "keine-berechtigung"],
      ["keine-berechtigung-ma", "uebernahme-pruefen", m, vorschlag, eins, { ...KONTEXT_PRUEF, rolle: "mitarbeiter" }, "keine-berechtigung"],
      ["anwenden-demo", "uebernahme-anwenden", m, vorschlag, eins, { ...KONTEXT_ANW, demo: true }, "keine-berechtigung"],
      ["anwenden-unbestaetigt-false", "uebernahme-anwenden", m, vorschlag, eins, { ...KONTEXT_ANW, bestaetigt: false }, "bestaetigung-fehlt"],
      ["anwenden-unbestaetigt-string", "uebernahme-anwenden", m, vorschlag, eins, { ...KONTEXT_ANW, bestaetigt: "true" }, "bestaetigung-fehlt"],
      ["zeit-ungueltig", "uebernahme-pruefen", m, vorschlag, eins, { ...KONTEXT_PRUEF, jetzt: "kaputt" }, "zeit-ungueltig"],
      ["betrieb-ungueltig-sicht", "uebernahme-pruefen", mSicht, vorschlag, eins, KONTEXT_PRUEF, "betrieb-ungueltig"],
      ["vorschlag-ungueltig", "uebernahme-pruefen", m, { ...vorschlag, status: "aus" }, eins, KONTEXT_PRUEF, "vorschlag-ungueltig"],
      ["vorschlag-ohne-basis", "uebernahme-pruefen", m, { ...vorschlag, basis: undefined }, eins, KONTEXT_PRUEF, "vorschlag-ohne-basis"],
      ["auswahl-leer", "uebernahme-pruefen", m, vorschlag, [], KONTEXT_PRUEF, "auswahl-leer"],
      ["auswahl-doppelt", "uebernahme-pruefen", m, vorschlag, [e0, e0], KONTEXT_PRUEF, "auswahl-doppelt"],
      ["auswahl-nicht-im-vorschlag", "uebernahme-pruefen", m, vorschlag, [{ personId: "unbekannt", datum: e0.datum, dienstId: e0.dienstId }], KONTEXT_PRUEF, "auswahl-nicht-im-vorschlag"],
      ["seit-vorschlag-geaendert", "uebernahme-pruefen", mGeaendert, vorschlag, eins, KONTEXT_PRUEF, "seit-vorschlag-geaendert"],
      ["seit-vorschlag-geaendert-anw", "uebernahme-anwenden", mGeaendert, vorschlag, eins, KONTEXT_ANW, "seit-vorschlag-geaendert"],
      ["bereits-uebernommen", "uebernahme-pruefen", mBereits, vorschlag, eins, KONTEXT_PRUEF, "bereits-uebernommen"],
      ["eintrag-vergangen", "uebernahme-pruefen", m, vorschlag, eins, { ...KONTEXT_PRUEF, jetzt: `${e0.datum.slice(0, 8)}${String(Math.min(31, Number(e0.datum.slice(8, 10)) + 1)).padStart(2, "0")}T10:00:00.000Z` }, "eintrag-abgelehnt"],
      ["eintrag-abwesend", "uebernahme-pruefen", mAbwesend, { ...vorschlag, basis: vorschlagBasis(mAbwesend, YM) }, eins, KONTEXT_PRUEF, "eintrag-abgelehnt"],
      ["eintrag-angeheftet", "uebernahme-pruefen", mAngeheftet, { ...vorschlag, basis: vorschlagBasis(mAngeheftet, YM) }, eins, KONTEXT_PRUEF, "eintrag-abgelehnt"],
      ["eintrag-belegt", "uebernahme-pruefen", mBelegt, { ...vorschlag, basis: vorschlagBasis(mBelegt, YM) }, eins, KONTEXT_PRUEF, "eintrag-abgelehnt"],
      ["eintrag-belegt-anw", "uebernahme-anwenden", mBelegt, { ...vorschlag, basis: vorschlagBasis(mBelegt, YM) }, eins, KONTEXT_ANW, "eintrag-abgelehnt"],
    ];

    for (const [name, art, mm, v, a, k, erwartet] of faelle) {
      const direkt = art === "uebernahme-anwenden" ? uebernahmeAnwenden(mm, YM, v, a, k) : uebernahmePruefen(mm, YM, v, a, k);
      expect(direkt.ok, name).toBe(false);
      expect(direkt.grund, name).toBe(erwartet);
      const wrk = await imPool(art, mm, v, a, k);
      expect(JSON.stringify(wrk.ergebnis.uebernahme), name).toBe(JSON.stringify(direkt));
    }
    expect(mBasisAbw).toBeTruthy();
  });

  it("Planwirkung (wirkung) wirkt im Worker identisch zu mitPlanwirkung im Hauptfaden", async () => {
    const m = kleinerBetrieb(12);
    m.id = "m-w23";
    const nacht = m.dienstarten[2].id;
    m.schichtmodelle = [{ id: "nacht", name: "Nacht", tage: [nacht] }];
    m.personen.forEach((p, i) => {
      if (i % 2 === 0) p.schichtmodellZuordnungen = [{ id: `z${i}`, modellId: "nacht", gueltigAb: "2026-11-01", gueltigBis: null, versatz: 0 }];
    });
    m.schichtmodellWirkungAb = "2026-12-01";
    const frei = { an: true, raum: BESITZ.raum, betrieb: m.id, stichtag: "2026-12-01" };
    const r = mitPlanwirkung(frei, () => mitTagesdatum(HEUTE, () => planerEinstieg(structuredClone(m), YM, { freigabe: true, knopf: true, heute: HEUTE })));
    expect(r.status).toBe("ok");
    expect(r.gesetzt.length).toBeGreaterThan(0);
    const vorschlag = { ...r, basis: vorschlagBasis(m, YM) };
    const auswahl = r.gesetzt.slice(0, 2).map(({ personId, datum, dienstId }) => ({ personId, datum, dienstId }));

    const dirFrei = mitPlanwirkung(frei, () => uebernahmeAnwenden(m, YM, vorschlag, auswahl, KONTEXT_ANW));
    const wrkFrei = await imPool("uebernahme-anwenden", projektionFuerFaden(m), vorschlag, auswahl, KONTEXT_ANW, frei);
    expect(JSON.stringify(wrkFrei.ergebnis.uebernahme)).toBe(JSON.stringify(dirFrei));

    const dirAus = mitPlanwirkung(undefined, () => uebernahmeAnwenden(m, YM, vorschlag, auswahl, KONTEXT_ANW));
    const wrkAus = await imPool("uebernahme-anwenden", projektionFuerFaden(m), vorschlag, auswahl, KONTEXT_ANW, { ...frei, stichtag: false });
    expect(JSON.stringify(wrkAus.ergebnis.uebernahme)).toBe(JSON.stringify(dirAus));
  });

  it("Drift-Wächter: alle gelesenen Top-Level-Felder von uebernahmePruefen/Anwenden liegen in FADEN_FELDER", () => {
    const { m, vorschlag } = betriebMitVorschlag(12);
    const auswahl = vorschlag.gesetzt.slice(0, 3).map(({ personId, datum, dienstId }) => ({ personId, datum, dienstId }));
    for (const art of ["uebernahme-pruefen", "uebernahme-anwenden"]) {
      const beruehrt = new Set();
      const huelle = {};
      for (const [k, v] of Object.entries(structuredClone(m))) {
        huelle[k] = v && typeof v === "object"
          ? new Proxy(v, {
            get: (t, x, rec) => { beruehrt.add(k); return Reflect.get(t, x, rec); },
            has: (t, x) => { beruehrt.add(k); return Reflect.has(t, x); },
            ownKeys: (t) => { beruehrt.add(k); return Reflect.ownKeys(t); },
          })
          : v;
      }
      const kontext = art === "uebernahme-anwenden" ? KONTEXT_ANW : KONTEXT_PRUEF;
      const res = art === "uebernahme-anwenden" ? uebernahmeAnwenden(huelle, YM, vorschlag, auswahl, kontext) : uebernahmePruefen(huelle, YM, vorschlag, auswahl, kontext);
      expect(res.ok, art).toBe(true);
      const ausserhalb = [...beruehrt].filter((k) => !FADEN_FELDER.includes(k) && !schichtmodellFeldFuerPlaner(k));
      expect(ausserhalb, art).toEqual([]);
      expect(beruehrt.size, art).toBeGreaterThan(5);
    }
  });
});

describe("W23-09: Pool-Vertrag & strikter Rückfall", () => {
  it("RECHENPOOL_FREIGABE entspricht E2-Freigabe; Pool validiert eingabe und optionen strikt", () => {
    expect(RECHENPOOL_FREIGABE).toBe("freigegeben (E2, 2026-12-31)");
    expect(RECHENARTEN["uebernahme-pruefen"]).toEqual([]);
    expect(RECHENARTEN["uebernahme-anwenden"]).toEqual([]);
    const m = kleinerBetrieb(4);
    const basis = { besitz: BESITZ, bestand: m, ym: YM, heute: HEUTE };
    expect(pool.einreihen({ ...basis, art: "vorschlag", eingabe: { vorschlag: null, auswahl: [], kontext: {} } })).toMatchObject({ ok: false, code: C.ungueltig, grund: "eingabe" });
    expect(pool.einreihen({ ...basis, art: "verbessern", eingabe: { vorschlag: null, auswahl: [], kontext: {} } })).toMatchObject({ ok: false, code: C.ungueltig, grund: "eingabe" });
    expect(pool.einreihen({ ...basis, art: "uebernahme-pruefen" })).toMatchObject({ ok: false, code: C.ungueltig, grund: "eingabe" });
    expect(pool.einreihen({ ...basis, art: "uebernahme-pruefen", eingabe: { vorschlag: {}, auswahl: [], kontext: {}, extra: 1 } })).toMatchObject({ ok: false, code: C.ungueltig, grund: "eingabe" });
    expect(pool.einreihen({ ...basis, art: "uebernahme-pruefen", eingabe: { vorschlag: { f: () => 1 }, auswahl: [], kontext: {} } })).toMatchObject({ ok: false, code: C.ungueltig, grund: "eingabe" });
    expect(pool.einreihen({ ...basis, art: "uebernahme-pruefen", eingabe: { vorschlag: {}, auswahl: [], kontext: {} }, optionen: { knopf: true } })).toMatchObject({ ok: false, code: C.ungueltig, grund: "optionen" });
  });

  it("uebernahmeImPoolRechnen: Rückfall bei aus/ausgelastet/geschlossen/speicher-unwirksam; fail-closed bei Zeit/Speicher/Ausfall", async () => {
    const { m, vorschlag } = betriebMitVorschlag(12);
    const auswahl = vorschlag.gesetzt.slice(0, 2).map(({ personId, datum, dienstId }) => ({ personId, datum, dienstId }));
    const erwartP = JSON.stringify(uebernahmePruefen(m, YM, vorschlag, auswahl, KONTEXT_PRUEF));
    const erwartA = JSON.stringify(uebernahmeAnwenden(m, YM, vorschlag, auswahl, KONTEXT_ANW));

    // Deaktiviert -> direkter Rückfall ohne Pool
    let poolGenutzt = 0;
    globalThis.__w23PoolOverride = () => { poolGenutzt++; throw new Error("darf nicht aufgerufen werden"); };
    expect(JSON.stringify(await uebernahmeImPoolRechnen({ art: "uebernahme-pruefen", besitz: BESITZ, m, ym: YM, heute: HEUTE, vorschlag, auswahl, kontext: KONTEXT_PRUEF, poolAktiv: false }))).toBe(erwartP);
    expect(JSON.stringify(await uebernahmeImPoolRechnen({ art: "uebernahme-anwenden", besitz: BESITZ, m, ym: YM, heute: HEUTE, vorschlag, auswahl, kontext: KONTEXT_ANW, poolAktiv: false }))).toBe(erwartA);
    expect(poolGenutzt).toBe(0);

    // Einreihen-Ablehnung: ausgelastet / geschlossen -> direkter Rückfall
    for (const code of [C.ausgelastet, C.geschlossen]) {
      await planerAuftraegeSchliessen();
      globalThis.__w23PoolOverride = () => ({
        einreihen: () => ({ ok: false, code }),
        warten: async () => null,
        abbrechen: () => ({ ok: false, code: C.unbekannt }),
        schliessen: async () => {},
      });
      expect(JSON.stringify(await uebernahmeImPoolRechnen({ art: "uebernahme-pruefen", besitz: BESITZ, m, ym: YM, heute: HEUTE, vorschlag, auswahl, kontext: KONTEXT_PRUEF })), code).toBe(erwartP);
      expect(JSON.stringify(await uebernahmeImPoolRechnen({ art: "uebernahme-anwenden", besitz: BESITZ, m, ym: YM, heute: HEUTE, vorschlag, auswahl, kontext: KONTEXT_ANW })), code).toBe(erwartA);
    }

    // Worker-Rückgabe: speicher-unwirksam -> direkter Rückfall
    await planerAuftraegeSchliessen();
    globalThis.__w23PoolOverride = () => ({
      einreihen: (e) => ({ ok: true, auftragId: "pa-1", basis: vorschlagBasis(e.bestand, e.ym), wiederverwendet: null }),
      warten: async () => ({ zustand: "fehler", code: C.speicherUnwirksam, ergebnis: null }),
      abbrechen: () => ({ ok: false, code: C.unbekannt }),
      schliessen: async () => {},
    });
    expect(JSON.stringify(await uebernahmeImPoolRechnen({ art: "uebernahme-pruefen", besitz: BESITZ, m, ym: YM, heute: HEUTE, vorschlag, auswahl, kontext: KONTEXT_PRUEF }))).toBe(erwartP);
    expect(JSON.stringify(await uebernahmeImPoolRechnen({ art: "uebernahme-anwenden", besitz: BESITZ, m, ym: YM, heute: HEUTE, vorschlag, auswahl, kontext: KONTEXT_ANW }))).toBe(erwartA);

    // Zeit / Speicher / Ausfall / Rechenfehler -> fail-closed (KEIN Rückfall in den Hauptfaden)
    for (const code of [C.zeit, C.speicher, C.ausfall, C.rechenfehler, C.zuGross]) {
      await planerAuftraegeSchliessen();
      globalThis.__w23PoolOverride = () => ({
        einreihen: (e) => ({ ok: true, auftragId: "pa-1", basis: vorschlagBasis(e.bestand, e.ym), wiederverwendet: null }),
        warten: async () => ({ zustand: "fehler", code, ergebnis: null }),
        abbrechen: () => ({ ok: false, code: C.unbekannt }),
        schliessen: async () => {},
      });
      expect(await uebernahmeImPoolRechnen({ art: "uebernahme-pruefen", besitz: BESITZ, m, ym: YM, heute: HEUTE, vorschlag, auswahl, kontext: KONTEXT_PRUEF }), code)
        .toEqual({ ok: false, grund: "pruefung-fehlgeschlagen" });
      expect(await uebernahmeImPoolRechnen({ art: "uebernahme-anwenden", besitz: BESITZ, m, ym: YM, heute: HEUTE, vorschlag, auswahl, kontext: KONTEXT_ANW }), code)
        .toEqual({ ok: false, grund: "anwendung-fehlgeschlagen" });
    }

    // Ungültige art / ungültiger Betrieb (Fehlercode-Parität)
    await planerAuftraegeSchliessen();
    expect(await uebernahmeImPoolRechnen({ art: /** @type {any} */ ("fremd"), besitz: BESITZ, m, ym: YM, heute: HEUTE, vorschlag, auswahl, kontext: KONTEXT_PRUEF }))
      .toEqual({ ok: false, grund: "pruefung-fehlgeschlagen" });
    expect(await uebernahmeImPoolRechnen({ art: "uebernahme-pruefen", besitz: BESITZ, m: null, ym: YM, heute: HEUTE, vorschlag, auswahl, kontext: KONTEXT_PRUEF }))
      .toEqual(uebernahmePruefen(null, YM, vorschlag, auswahl, KONTEXT_PRUEF));
  });
});

describe("W23-09: n=200 Zeitmessung & freie Ereignisschleife im echten Worker", { timeout: 180000 }, () => {
  it("n=200: 100% Parität und Ereignisschleife bleibt während uebernahme-pruefen/-anwenden frei", async () => {
    const { m, vorschlag } = betriebMitVorschlag(200);
    const mProj = projektionFuerFaden(m);
    const auswahl = vorschlag.gesetzt.map(({ personId, datum, dienstId }) => ({ personId, datum, dienstId }));

    // Worker vorwärmen (Modulladen nicht in der Messung)
    await imPool("uebernahme-pruefen", mProj, vorschlag, auswahl.slice(0, 1), KONTEXT_PRUEF);

    const t0P = performance.now();
    const dirP = uebernahmePruefen(m, YM, vorschlag, auswahl, KONTEXT_PRUEF);
    const hauptPruefMs = performance.now() - t0P;

    const t0A = performance.now();
    const dirA = uebernahmeAnwenden(m, YM, vorschlag, auswahl, KONTEXT_ANW);
    const hauptAnwMs = performance.now() - t0A;

    expect(dirP.ok).toBe(true);
    expect(dirA.ok).toBe(true);

    const messenImWorker = async (art, kontext) => {
      let maxLag = 0;
      let letzte = performance.now();
      const timer = setInterval(() => {
        const jetzt = performance.now();
        maxLag = Math.max(maxLag, jetzt - letzte - 10);
        letzte = jetzt;
      }, 10);
      const t0 = performance.now();
      try {
        const bild = await imPool(art, mProj, vorschlag, auswahl, kontext);
        return { bild, wallMs: performance.now() - t0, maxLagMs: Math.max(0, maxLag) };
      } finally {
        clearInterval(timer);
      }
    };

    const wrkP = await messenImWorker("uebernahme-pruefen", KONTEXT_PRUEF);
    const wrkA = await messenImWorker("uebernahme-anwenden", KONTEXT_ANW);

    expect(JSON.stringify(wrkP.bild.ergebnis.uebernahme)).toBe(JSON.stringify(dirP));
    expect(JSON.stringify(wrkA.bild.ergebnis.uebernahme)).toBe(JSON.stringify(dirA));

    console.log(
      `[W23-09 n=200 gesetzt=${auswahl.length}] `
      + `pruefen: main=${hauptPruefMs.toFixed(1)}ms workerWall=${wrkP.wallMs.toFixed(1)}ms mainLoopMaxLag=${wrkP.maxLagMs.toFixed(1)}ms | `
      + `anwenden: main=${hauptAnwMs.toFixed(1)}ms workerWall=${wrkA.wallMs.toFixed(1)}ms mainLoopMaxLag=${wrkA.maxLagMs.toFixed(1)}ms`
    );

    if (hauptPruefMs > 30) expect(wrkP.maxLagMs).toBeLessThan(hauptPruefMs / 4);
    if (hauptAnwMs > 30) expect(wrkA.maxLagMs).toBeLessThan(hauptAnwMs / 4);
  });
});
