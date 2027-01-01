/* ==========================================================================
   P30-W09 — Härtung Lebenszyklus, Kündigung & Datenraum-Löschwächter (B-17, B-20)

   Prüft mit ausschließlich synthetischen Daten und fester Uhr:
   - B-20 Option B+: 30T Lese-/Exportzugriff, 60T Löschfrist, Schaltjahr-/NaN-Grenzen,
     keine stille destruktive Löschung durch Vertragsende oder Fristablauf
   - B-17 / N-07 a/c: LOESCHWIRKUNG_FREIGEGEBEN === false, REGELREGISTER_WIRKSAM === false,
     LOESCHUNG_DURCH_VERTRAGSENDE === false, FREIGEGEBENE_UNTERLAGEN === null,
     SELBSTBUCHUNG_FREIGEGEBEN === false
   - Vertragsstatus, Laufzeit & Ankündigung: Schaltjahr-Plausibilität (29.02.2028),
     Rücknahme vor Frist, Idempotenz, fehlender Vermerk/Grund, ungültige Daten (NaN/null)
   - Vertragsannahme & Kündigungsrücknahme: strikte Datum-/Zeitstempel-/Person-/Kettenprüfung
     gegen Fristumgehung bei NaN/leerem/ungültigem `heute` oder `am`
   - Datenraum- & Einrichtungs-Löschwächter: Fail-Closed bei NaN `ms`, negativer `fristTage` /
     `aufbewahrungTage`, ungültigem `jetzt`, fehlgeformter Raumkennung und Regelregister-`heute`
   ========================================================================== */
// zeit-ok: alle Stichtage und Zeitstempel sind fest übergeben; zusätzlich nutzt die Datei vi.useFakeTimers().
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  EXPORT_BIS_TAG,
  VERTRAGSENDE_TERMINE,
  FRISTEN_HINWEIS,
  vertragsendeFristen,
} from "../server/lib/vertragsfristen.mjs";
import {
  LOESCHUNG_DURCH_VERTRAGSENDE,
  vertragAnlegen,
  statusWechseln,
  vertragPruefen,
  folge,
} from "../server/lib/vertragsstatus.mjs";
import { laufzeitAm, kuendigungZum } from "../server/lib/vertragslaufzeit.mjs";
import {
  FREIGEGEBENE_UNTERLAGEN,
  annehmen,
  kuendigen,
  kuendigungZuruecknehmen,
  offeneKuendigung,
  kettePruefen,
  unterlagenFuerPruefungen,
} from "../server/lib/vertragsannahme.mjs";
import {
  preisankuendigungVorschau,
  unterauftragAnkuendigungen,
} from "../server/lib/vertragsankuendigung.mjs";
import {
  KARENZ_TAGE,
  LOESCHWIRKUNG_FREIGEGEBEN,
  REGELREGISTER_WIRKSAM,
  antragPruefen,
  registerLeer,
  wirksameRegeln,
} from "../server/lib/regelregister.mjs";
import { LOESCHREGELN } from "../server/lib/loeschregeln.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import {
  AUFBEWAHRUNG_TAGE,
  zuLoeschendeTestraeume,
  testbetriebeAufraeumen,
} from "../server/lib/aufraeumen.mjs";
import { raumLoeschen } from "../server/lib/raumloeschung.mjs";
import { loeschVorschau } from "../server/lib/loeschvorschau.mjs";

const START_ISO = "2028-02-29T09:00:00.000Z";
const SYNTH_FREI = {
  fassung: "SYNTH-B20-V1",
  dokumente: [
    { id: "agb", sha256: "a".repeat(64) },
    { id: "avv", sha256: "b".repeat(64) },
  ],
};

function speicherAttrappe() {
  const daten = new Map();
  let schreibvorgaenge = 0;
  let loeschvorgaenge = 0;
  return {
    daten,
    get schreibvorgaenge() { return schreibvorgaenge; },
    get loeschvorgaenge() { return loeschvorgaenge; },
    async get(k) { return daten.has(k) ? structuredClone(daten.get(k)) : null; },
    async getMetadata(k) { return daten.has(k) ? { etag: "synth-etag-1" } : null; },
    async setJSON(k, v) { schreibvorgaenge += 1; daten.set(k, structuredClone(v)); },
    async delete(k) { loeschvorgaenge += 1; daten.delete(k); },
    async list({ prefix = "" } = {}) {
      return {
        blobs: [...daten.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })),
      };
    },
  };
}

function aktiverVertrag(raum = "raum-p30-w09", mandantId = "m-w09", beginn = "2027-01-15", heute = "2028-02-29") {
  const v0 = vertragAnlegen({ raum, mandantId, heute: "2027-01-15", durch: "betreiber-w09" });
  expect(v0.ok).toBe(true);
  const v1 = statusWechseln(v0.vertrag, {
    nach: "aktiv",
    am: "2027-01-15",
    heute,
    durch: "betreiber-w09",
    vertragsbeginn: beginn,
  });
  expect(v1.ok).toBe(true);
  return v1.vertrag;
}

let EZ;
let tmpDaten;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(START_ISO));
  tmpDaten = await mkdtemp(path.join(tmpdir(), "centric-p30-w09-"));
  process.env.CENTRIC_DATEN = tmpDaten;
  process.env.CENTRIC_ABLAGE = "dateien";
  EZ = await import("../server/funktionen/einrichtungszugriff.mjs");
});

afterAll(async () => {
  unterlagenFuerPruefungen(null);
  vi.useRealTimers();
  if (tmpDaten) await rm(tmpDaten, { recursive: true, force: true });
});

describe("P30-W09: B-17/B-20 Schutzkonstanten bleiben strikt geschlossen", () => {
  it("alle Lösch- und Freigabeschranken stehen im Default auf aus/geschlossen", () => {
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(EXPORT_BIS_TAG).toBe(30);
    expect(KARENZ_TAGE).toBe(30);
    expect(AUFBEWAHRUNG_TAGE).toBe(90);
    expect(VERTRAGSENDE_TERMINE.map((t) => t.tag)).toEqual([0, 30, 60]);
    expect(FRISTEN_HINWEIS).toBe("Die Terminübersicht allein löst weder Sperren noch Löschung oder Versand aus.");
    expect(wirksameRegeln(LOESCHREGELN, registerLeer(), "2028-02-29")).toBe(LOESCHREGELN);
  });
});

describe("P30-W09: B-20 Fristen (30T Export, 60T Löschprüfung) und Schaltjahr-/NaN-Randfälle", () => {
  it("berechnet 30-Tage-Exportzugriff und 60-Tage-Löschprüfung exakt über den Schalttag 29.02.2028", () => {
    expect(vertragsendeFristen("2028-02-29", "2028-02-28")).toMatchObject({ tageSeitEnde: -1, lage: "vor_ende" });
    expect(vertragsendeFristen("2028-02-29", "2028-02-29")).toMatchObject({ tageSeitEnde: 0, lage: "export_vorgesehen" });
    expect(vertragsendeFristen("2028-02-29", "2028-03-29")).toMatchObject({ tageSeitEnde: 29, lage: "export_vorgesehen" });
    expect(vertragsendeFristen("2028-02-29", "2028-03-30")).toMatchObject({ tageSeitEnde: 30, lage: "export_vorgesehen" });
    expect(vertragsendeFristen("2028-02-29", "2028-03-31")).toMatchObject({ tageSeitEnde: 31, lage: "export_beendet" });
    expect(vertragsendeFristen("2028-02-29", "2028-04-28")).toMatchObject({ tageSeitEnde: 59, lage: "export_beendet" });
    const tag60 = vertragsendeFristen("2028-02-29", "2028-04-29");
    expect(tag60).toMatchObject({ tageSeitEnde: 60, lage: "loeschpruefung" });
    expect(tag60.termine.map((t) => [t.tag, t.datum, t.erreicht])).toEqual([
      [0, "2028-02-29", true],
      [30, "2028-03-30", true],
      [60, "2028-04-29", true],
    ]);
  });

  it("weist Nicht-Schalttag, NaN, null, undefined, Infinity und Jahresüberlauf 9999 sauber mit null ab", () => {
    for (const wert of ["2027-02-29", "2028-02-30", "", null, undefined, NaN, Infinity, "9999-12-31", 12345]) {
      expect(vertragsendeFristen(/** @type {any} */ (wert), "2028-03-01"), `ende=${String(wert)}`).toBeNull();
    }
    for (const heute of ["2027-02-29", "2028-02-30", "", null, undefined, NaN, Infinity, 12345]) {
      expect(vertragsendeFristen("2028-02-29", /** @type {any} */ (heute)), `heute=${String(heute)}`).toBeNull();
    }
  });
});

describe("P30-W09: Vertragsstatus, Schaltjahr-Plausibilität, Idempotenz & keine stille Löschung", () => {
  it("kappt Plausibilitätsgrenzen am Schalttag 29.02.2028 exakt auf den 28.02.2029 (+1J) bzw. 28.02.2030 (+2J)", () => {
    const v0 = vertragAnlegen({ raum: "r-schalt", mandantId: "m1", heute: "2028-02-29", durch: "betreiber-w09" }).vertrag;
    expect(statusWechseln(v0, {
      nach: "aktiv", am: "2028-02-29", heute: "2028-02-29", durch: "betreiber-w09", vertragsbeginn: "2029-02-28",
    }).ok).toBe(true);
    expect(statusWechseln(v0, {
      nach: "aktiv", am: "2028-02-29", heute: "2028-02-29", durch: "betreiber-w09", vertragsbeginn: "2029-03-01",
    })).toMatchObject({ ok: false, code: "DATUM_UNPLAUSIBEL", status: 422 });

    const aktiv = aktiverVertrag("r-schalt", "m1", "2028-01-01", "2028-02-29");
    expect(statusWechseln(aktiv, {
      nach: "gekuendigt", am: "2028-02-29", heute: "2028-02-29", durch: "betreiber-w09", vertragsendeAm: "2030-02-28",
    }).ok).toBe(true);
    expect(statusWechseln(aktiv, {
      nach: "gekuendigt", am: "2028-02-29", heute: "2028-02-29", durch: "betreiber-w09", vertragsendeAm: "2030-03-01",
    })).toMatchObject({ ok: false, code: "DATUM_UNPLAUSIBEL", status: 422 });
  });

  it("weist doppelte Übergänge, NaN-Daten, fehlenden Abschlussvermerk ab und löst beim Vertragsende nichts aus", () => {
    let v = aktiverVertrag();
    expect(statusWechseln(v, { nach: "aktiv", am: "2028-02-29", heute: "2028-02-29", durch: "betreiber-w09" }))
      .toMatchObject({ ok: false, code: "UEBERGANG", status: 409 });
    expect(statusWechseln(v, { nach: "gekuendigt", am: /** @type {any} */ (NaN), heute: "2028-02-29", durch: "betreiber-w09", vertragsendeAm: "2028-03-31" }))
      .toMatchObject({ ok: false, code: "DATUM", status: 422 });
    expect(statusWechseln(v, { nach: "gekuendigt", am: "2028-02-29", heute: "2028-02-29", durch: "betreiber-w09", vertragsendeAm: "2027-02-29" }))
      .toMatchObject({ ok: false, code: "ANGABEN", status: 422 });

    v = statusWechseln(v, { nach: "gekuendigt", am: "2028-02-29", heute: "2028-02-29", durch: "betreiber-w09", vertragsendeAm: "2028-03-31" }).vertrag;
    expect(statusWechseln(v, { nach: "gekuendigt", am: "2028-03-01", heute: "2028-03-01", durch: "betreiber-w09", vertragsendeAm: "2028-04-30" }))
      .toMatchObject({ ok: false, code: "UEBERGANG", status: 409 });
    expect(statusWechseln(v, { nach: "vertragsende", am: "2028-03-30", heute: "2028-03-30", durch: "betreiber-w09" }))
      .toMatchObject({ ok: false, code: "VERTRAGSENDE_NICHT_ERREICHT", status: 422 });

    v = statusWechseln(v, { nach: "vertragsende", am: "2028-03-31", heute: "2028-03-31", durch: "betreiber-w09" }).vertrag;
    v = statusWechseln(v, { nach: "abwicklung", am: "2028-04-01", heute: "2028-04-01", durch: "betreiber-w09" }).vertrag;
    v = statusWechseln(v, { nach: "pruefung", am: "2028-04-30", heute: "2028-04-30", durch: "betreiber-w09" }).vertrag;
    expect(statusWechseln(v, { nach: "abgeschlossen", am: "2028-05-30", heute: "2028-05-30", durch: "betreiber-w09", vermerk: "kurz" }))
      .toMatchObject({ ok: false, code: "VERMERK", status: 422 });
    const abgeschlossen = statusWechseln(v, {
      nach: "abgeschlossen", am: "2028-05-30", heute: "2028-05-30", durch: "betreiber-w09", vermerk: "Aufbewahrungs- und Löschprüfung erledigt",
    });
    expect(abgeschlossen.ok).toBe(true);
    expect(vertragPruefen(abgeschlossen.vertrag)).toEqual({ ok: true });
    expect(folge(abgeschlossen.vertrag).loeschung).toBe(false);
    expect(statusWechseln(abgeschlossen.vertrag, { nach: "aktiv", am: "2028-05-30", heute: "2028-05-30", durch: "betreiber-w09", vermerk: "Wiederaufnahme" }))
      .toMatchObject({ ok: false, code: "UEBERGANG", status: 409 });
  });

  it("vertragslaufzeit weist jahresAb vor Vertragsbeginn und ungültige Daten fail-closed ab", () => {
    expect(laufzeitAm({ vertragsbeginn: "2028-06-01", jahresAb: "2028-01-01" }, "2028-06-15")).toBeNull();
    expect(kuendigungZum({ vertragsbeginn: "2028-06-01", jahresAb: "2028-01-01" }, "2028-06-15"))
      .toMatchObject({ ok: false, code: "ANGABEN" });
    expect(kuendigungZum({ vertragsbeginn: "2028-02-29", jahresAb: "2028-02-29" }, "2028-02-29"))
      .toMatchObject({ ok: true, wirksamZum: "2029-02-27", restTage: 364 });
    expect(preisankuendigungVorschau({ heute: "2027-02-29" })).toBeNull();
    expect(preisankuendigungVorschau({ heute: /** @type {any} */ (NaN) })).toBeNull();
    expect(unterauftragAnkuendigungen([{ angekuendigtAm: "2028-01-01", geplantAm: "2028-02-01" }], "2028-01-10")[0].vollstaendig).toBe(false);
  });
});

describe("P30-W09: Vertragsannahme, Kündigung & Rücknahme vor Frist (Fail-Closed gegen NaN/Fehldaten)", () => {
  it("weist NaN, leere oder unmögliche Kalenderdaten bei Kündigung, Rücknahme und Annahme ab ohne die Kette zu beschädigen", () => {
    unterlagenFuerPruefungen(SYNTH_FREI);
    const v = aktiverVertrag("r-va", "m1", "2028-01-15", "2028-02-29");
    const k1 = kuendigen([], {
      person: "l1",
      am: "2028-02-29T09:00:00.000Z",
      heute: "2028-02-29",
      vertrag: v,
      jahresAb: null,
      vertretungsberechtigt: true,
    });
    expect(k1.ok).toBe(true);
    expect(k1.kette[0].wirksamZum).toBe("2028-03-14");
    expect(kettePruefen(k1.kette)).toBe(true);

    // Doppelkündigung bleibt idempotent abgewiesen
    expect(kuendigen(k1.kette, {
      person: "l1",
      am: "2028-02-29T10:00:00.000Z",
      heute: "2028-02-29",
      vertrag: v,
      jahresAb: null,
      vertretungsberechtigt: true,
    })).toMatchObject({ ok: false, code: "SCHON_GEKUENDIGT", status: 409 });

    // Rücknahme mit NaN / leerem / unmöglichem `heute` darf NICHT die Fristprüfung passieren
    for (const heute of [NaN, "", null, undefined, "2027-02-29", "2028-02-30"]) {
      expect(offeneKuendigung(k1.kette, v, /** @type {any} */ (heute)), `offeneKuendigung(${String(heute)})`).toBeNull();
      const r = kuendigungZuruecknehmen(k1.kette, {
        person: "l1",
        am: "2028-02-29T11:00:00.000Z",
        heute: /** @type {any} */ (heute),
        vertrag: v,
        vertretungsberechtigt: true,
      });
      expect(r.ok, `ruecknahme heute=${String(heute)}`).toBe(false);
    }

    // Ungültiger Zeitstempel `am` (inkl. unmöglichem Schalttag) und fehlende Person dürfen nicht in die Hashkette gelangen
    for (const am of ["", null, undefined, NaN, "2027-02-29T10:00:00.000Z", "2028-02-30T10:00:00.000Z"]) {
      expect(kuendigen([], {
        person: "l1", am: /** @type {any} */ (am), heute: "2028-02-29", vertrag: v, jahresAb: null, vertretungsberechtigt: true,
      }).ok, `kuendigen am=${String(am)}`).toBe(false);
      expect(annehmen([], {
        person: "l1", am: /** @type {any} */ (am), fassung: SYNTH_FREI.fassung, dokumente: SYNTH_FREI.dokumente, vertretungsberechtigt: true,
      }).ok, `annehmen am=${String(am)}`).toBe(false);
    }
    expect(kuendigen([], {
      person: "   ", am: "2028-02-29T10:00:00.000Z", heute: "2028-02-29", vertrag: v, jahresAb: null, vertretungsberechtigt: true,
    })).toMatchObject({ ok: false, code: "ANGABEN", status: 400 });

    // Rücknahme genau einen Tag vor Fristende ist erlaubt; am Stichtag (2028-03-14) gesperrt
    const vorFrist = kuendigungZuruecknehmen(k1.kette, {
      person: "l1", am: "2028-03-13T10:00:00.000Z", heute: "2028-03-13", vertrag: v, vertretungsberechtigt: true,
    });
    expect(vorFrist.ok).toBe(true);
    expect(kettePruefen(vorFrist.kette)).toBe(true);
    expect(kuendigungZuruecknehmen(k1.kette, {
      person: "l1", am: "2028-03-14T00:00:00.000Z", heute: "2028-03-14", vertrag: v, vertretungsberechtigt: true,
    })).toMatchObject({ ok: false, code: "STICHTAG_ERREICHT", status: 409 });

    // Manipulierte Kette wird auch direkt in den reinen Bibliotheksfunktionen abgewiesen
    const kaputt = structuredClone(k1.kette);
    kaputt[0].wirksamZum = "2027-02-29";
    expect(kettePruefen(kaputt)).toBe(false);
    expect(kuendigungZuruecknehmen(kaputt, {
      person: "l1", am: "2028-03-01T10:00:00.000Z", heute: "2028-03-01", vertrag: v, vertretungsberechtigt: true,
    })).toMatchObject({ ok: false, code: "VERTRAG_UNGUELTIG", status: 503 });
    unterlagenFuerPruefungen(null);
  });
});

describe("P30-W09: Datenraum-, Aufbewahrungs- & Regelregister-Wächter (keine stille destruktive Löschung)", () => {
  it("regelregister.antragPruefen weist NaN/ungültiges heute ohne RangeError ab und prüft geprueftAm fail-closed", () => {
    const antrag = {
      name: "plandaten",
      status: "bestaetigt",
      begruendung: "Synthetische Begründung mit mindestens zwanzig Zeichen.",
      rechtsgrundlage: {
        quelle: "Synthetische Quelle",
        fundstelle: "Abschnitt 1.2",
        fassung: "2028-01",
        geprueftAm: "2028-02-29",
      },
      gueltigAb: "2028-03-30",
    };
    for (const heute of [undefined, null, NaN, "", "2027-02-29"]) {
      const r = antragPruefen(antrag, { register: registerLeer(), regeln: LOESCHREGELN, heute: /** @type {any} */ (heute) });
      expect(r.ok, `antragPruefen heute=${String(heute)}`).toBe(false);
    }
    // 29.02.2028 + 30 Tage = 30.03.2028 (Schaltjahr!)
    expect(antragPruefen({ ...antrag, gueltigAb: "2028-03-29" }, { register: registerLeer(), regeln: LOESCHREGELN, heute: "2028-02-29" }))
      .toMatchObject({ ok: false, code: "KARENZ" });
    expect(antragPruefen({ ...antrag, gueltigAb: "2028-03-30" }, { register: registerLeer(), regeln: LOESCHREGELN, heute: "2028-02-29" }))
      .toMatchObject({ ok: false, code: "KEINE_AENDERUNG" });
  });

  it("einrichtungsAufbewahrungPruefen ist fail-closed bei NaN ms, negativer fristTage und LOESCHWIRKUNG_FREIGEGEBEN=false", async () => {
    const store = speicherAttrappe();
    const id = "ez-1111222233334444";
    await store.setJSON(`einrichtungszugriff:${id}`, {
      id,
      raum: "r-w09-ez",
      status: "uebernommen",
      zugriffAktiv: false,
      beendetAm: "2028-01-01T00:00:00.000Z",
      personal: [{ id: "p1", name: "Synth Person" }],
    });
    await store.setJSON("einrichtungszugriff:index", [id]);

    const nanErgebnis = await EZ.einrichtungsAufbewahrungPruefen(store, { ms: NaN, fristTage: 30 });
    expect(nanErgebnis).toMatchObject({
      modus: "vorschau",
      loeschwirkungFreigegeben: false,
      kandidaten: [],
      geloescht: 0,
    });

    const negFrist = await EZ.einrichtungsAufbewahrungPruefen(store, {
      ms: Date.parse("2028-01-05T00:00:00.000Z"),
      fristTage: -10,
    });
    expect(negFrist).toMatchObject({
      modus: "vorschau",
      loeschwirkungFreigegeben: false,
      fristTage: 30,
      kandidaten: [],
      geloescht: 0,
    });

    const nach31T = await EZ.einrichtungsAufbewahrungPruefen(store, {
      ms: Date.parse("2028-02-02T00:00:00.000Z"),
      fristTage: 30,
    });
    expect(nach31T).toMatchObject({
      modus: "vorschau",
      loeschwirkungFreigegeben: false,
      kandidaten: [id],
      geloescht: 0,
    });
    expect(store.loeschvorgaenge).toBe(0);
    expect((await store.get(`einrichtungszugriff:${id}`)).personal).toHaveLength(1);
  });

  it("aufraeumen und raumLoeschen weisen negative Fristen, NaN-Uhrzeit und ungültige Raumkennungen ohne Löschung ab", async () => {
    const ablauf = "2027-01-01T00:00:00.000Z";
    const ablaufMs = Date.parse(ablauf);
    const kerne = [{ raum: "t-w09-test", kern: { mandanten: [{ id: "m1", status: "test", selbstAngelegt: true, laeuftAb: ablauf }] } }];
    expect(zuLoeschendeTestraeume(kerne, ablaufMs, { aufbewahrungTage: -30, konten: [] })).toEqual([]);
    expect(zuLoeschendeTestraeume(kerne, ablaufMs + 200 * 86400_000, { aufbewahrungTage: NaN, konten: [] })).toEqual([]);
    expect(zuLoeschendeTestraeume(kerne, NaN, { aufbewahrungTage: 90, konten: [] })).toEqual([]);

    const store = speicherAttrappe();
    const sitzungen = speicherAttrappe();
    const nanLauf = await testbetriebeAufraeumen(store, sitzungen, { jetzt: NaN });
    expect(nanLauf).toMatchObject({ uebersprungen: true, geloescht: [] });
    expect(store.loeschvorgaenge).toBe(0);

    for (const schlecht of ["", "a:b", "a/b", "..", null, undefined]) {
      const r = await raumLoeschen(store, sitzungen, /** @type {any} */ (schlecht));
      expect(r.vollstaendig, `raum=${String(schlecht)}`).toBe(false);
    }
    expect(store.loeschvorgaenge).toBe(0);
    expect(store.schreibvorgaenge).toBe(0);

    // Kundenraum-Vorschau verlangt stets ausdrückliche Bestätigung „KUNDENRAUM <raum>“
    await store.setJSON("kern:kunde-w09", { version: 9, mandanten: [{ id: "m1", name: "Kunde W09", status: "aktiv", personen: [] }] });
    const vorschau = await loeschVorschau(store, "kunde-w09");
    expect(vorschau).toMatchObject({ art: "kunde", echterKundenraum: true, bestaetigung: "KUNDENRAUM kunde-w09" });
  });
});
