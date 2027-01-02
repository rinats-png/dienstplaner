/* P28-C10: Härtung PB-32 (Überstunden, Mehrarbeit, Ausgleich, Lohnart 1200)
   und 08.04 (Einzelrecht Lohnfreigabe & Identitätsklärung: fail-closed, Demo/Platzhalter gesperrt).
   Ausschließlich synthetische Testdaten. */
import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import * as LA from "../server/lib/lohnarten.mjs";
import { LOHNARTEN_STD, anrechnungsfaktor, gewertet } from "../server/lib/lohnrechnung.mjs";
import { zuschlagsbasisFehler, zuschlagsbasisSetzen } from "../server/lib/zuschlagsbasis.mjs";
import { zuschlagsregelnFehler, zuschlagsregelnSetzen } from "../server/lib/zuschlagsregeln.mjs";
import { mehrarbeitGrenzen, mittlereDienstdauer } from "../server/lib/planer-mehrarbeit.mjs";
import { buchungFehler } from "../server/lib/stundenkonto-buchungen.mjs";
import {
  abschliessen,
  lohnexportFreigeben,
  lohnexportBestaetigen,
  korrekturBeginnen,
  korrekturFreigeben,
  exportZeilenFuer,
  datevZeilenAbdruck,
  ZWEITE_FREIGABE_SELBST,
} from "../server/lib/monatsabschluss.mjs";
import {
  widerrufeSetzen,
  einzelrechtStand,
  einzelrechtVergabeMs,
  lohnfreigabeAusGespeichert,
  personAktiv,
  tagGueltig,
  tagPlus,
  WARTEN_TAGE,
} from "../server/lib/lohnfreigabe-person.mjs";
import { einzelrechtAendern, betreiberFreigabeEntscheiden } from "../server/lib/lohnfreigabe-vergabe.mjs";
import {
  zugangPruefen,
  personHatAltenZugang,
  widerrufbuchLaden,
  widerrufbuchVergessen,
  widerrufen,
} from "../server/lib/lohnfreigabe-zugang.mjs";
import { eigenkontakte, leitungsAdressen } from "../server/lib/lohnfreigabe-eigenkontakt.mjs";
import { accountSchluessel, kontoIdSchluessel, mitgliedSchluessel, raummitgliedSchluessel } from "../server/lib/accounts.mjs";
import { wartendVerfallen } from "../server/lib/lohnfreigabe-verfall.mjs";
import {
  klaerungStand,
  klaerungBestaetigen,
  trennungStand,
  trennungBestaetigen,
} from "../server/lib/identitaetsklaerung.mjs";
import { vierAugenAendern, standardWiederherstellen, quittungAusstellen } from "../server/lib/lohn-standard.mjs";

const JETZT = new Date("2026-12-20T10:00:00.000Z");
const HEUTE = "2026-12-20";
const GEN = "g-1234567890abcdef";
const WER_LEIT = { personId: "l1", name: "Leitung Eins", rolle: "leitung" };
const vollLohnarten = (ueber = {}) => Object.fromEntries(
  Object.entries(LOHNARTEN_STD).map(([k, v]) => [k, { nr: v.nr, text: v.text, quelle: "Lohnartenschlüssel Testbetrieb", ...(ueber[k] || {}) }]),
);

function basisMandant(extra = {}) {
  return {
    id: "m-p28",
    name: "Testbetrieb P28",
    einstellungen: { sollWochenstunden: 40, kontobeginn: "2026-01-01" },
    dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:30", pause: 30, form: "regel" }],
    zyklus: { tage: ["F", "F", "F", "F", "F", "-", "-"] },
    personen: [
      { id: "l1", vorname: "Lea", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", status: "aktiv", personalnummer: "L-10", angelegtAm: "2026-01-01T00:00:00.000Z", eintritt: "2026-01-01" },
      { id: "p1", vorname: "Pia", nachname: "Plan", rolle: "planer", bereich: "ALLE", status: "aktiv", personalnummer: "P-10", angelegtAm: "2026-01-01T00:00:00.000Z", eintritt: "2026-01-01" },
      { id: "m1", vorname: "Max", nachname: "Muster", rolle: "mitarbeiter", bereich: "ALLE", status: "aktiv", personalnummer: "M-10", angelegtAm: "2026-01-01T00:00:00.000Z", eintritt: "2026-01-01" },
    ],
    abweichungen: {},
    einstempeln: {},
    anfragen: [],
    ...extra,
  };
}

function speicherAus(daten = {}) {
  const m = new Map(Object.entries(daten));
  return {
    async get(key, opt) {
      const v = m.get(key);
      if (v === undefined) return null;
      return opt && opt.type === "json" ? structuredClone(v) : v;
    },
    async setJSON(key, val) {
      m.set(key, structuredClone(val));
    },
    async list({ prefix = "" } = {}) {
      return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
    },
  };
}

const ALT_ZUSTAND = process.env.CENTRIC_ZUSTAND;
const ALT_PFEFFER = process.env.CENTRIC_PFEFFER;
const tempDirs = [];

function eigenerZustand() {
  const dir = mkdtempSync(path.join(tmpdir(), "p28-c10-"));
  tempDirs.push(dir);
  process.env.CENTRIC_ZUSTAND = dir;
  return dir;
}

afterEach(() => {
  widerrufeSetzen(null, null);
  widerrufbuchVergessen();
  if (ALT_ZUSTAND === undefined) delete process.env.CENTRIC_ZUSTAND; else process.env.CENTRIC_ZUSTAND = ALT_ZUSTAND;
  if (ALT_PFEFFER === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = ALT_PFEFFER;
  while (tempDirs.length) rmSync(tempDirs.pop(), { recursive: true, force: true });
});

describe("PB-32: Überstunden, Mehrarbeit, Ausgleich und Lohnart 1200", () => {
  it("kennzeichnet unbestätigte steuerliche/tarifliche Annahmen ausdrücklich und weist Steuerzeichen ab", () => {
    expect(LA.STARTWERT_TEXT).toMatch(/keine Vorgabe/i);
    expect(LA.MEHRARBEIT_ANNAHMEN_HINWEIS).toMatch(/Unbestätigte Annahme/);
    expect(LA.MEHRARBEIT_ANNAHMEN_HINWEIS).toMatch(/1200/);
    expect(LA.lohnartenFehler(vollLohnarten({ mehrarbeit: { text: "Mehrarbeit\nX" } }))).toMatch(/Steuerzeichen/);
    expect(LA.lohnartenFehler(vollLohnarten({ grund: { quelle: "Quelle\tTab" } }))).toMatch(/Steuerzeichen/);
  });

  it("härtet anrechnungsfaktor und gewertet gegen NaN, Infinity, negative und nicht-numerische Werte", () => {
    expect(anrechnungsfaktor({ form: "bereitschaft", faktor: NaN })).toBe(0.6);
    expect(anrechnungsfaktor({ form: "ruf", faktor: Infinity })).toBe(0.125);
    expect(anrechnungsfaktor({ form: "regel", faktor: -0.5 })).toBe(1);
    expect(anrechnungsfaktor({ form: "regel", faktor: "0.5" })).toBe(1);
    expect(anrechnungsfaktor({ form: "bereitschaft", faktor: 0, einsatzAnteil: 0.5 })).toBe(0);
    expect(gewertet({ form: "regel", faktor: 1 }, NaN)).toBe(0);
    expect(gewertet({ form: "regel", faktor: 1 }, Infinity)).toBe(0);
    expect(gewertet({ form: "bereitschaft", faktor: 0.6 }, 10)).toBe(6);
  });

  it("härtet zuschlagsbasisSetzen, zuschlagsregelnSetzen, mehrarbeitGrenzen und buchungFehler fail-closed", () => {
    expect(zuschlagsbasisFehler({ nacht: { basis: "tarif", rechnet: "arbeitszeit", quelle: "TV\nX", fundstelle: "§ 5 Abs. 1" } })).toMatch(/Steuerzeichen/);
    expect(zuschlagsbasisSetzen({}, { zuschlagsbasis: { nacht: { basis: "arbeitszeit" } } }, WER_LEIT, new Date("invalid")).status).toBe(400);

    expect(zuschlagsregelnFehler([{ id: "r1", art: "nacht", name: "Nacht\nX", prozent: 25, aktiv: true, quelle: "TV" }])).toMatch(/Steuerzeichen/);
    expect(zuschlagsregelnFehler([{ id: "r1", art: "nacht", name: "Nacht", prozent: 25, aktiv: true, quelle: "TV\r1" }])).toMatch(/Steuerzeichen/);
    expect(zuschlagsregelnSetzen({}, { zuschlaege: [{ id: "r1", art: "nacht", name: "Nacht", prozent: 25, aktiv: true, quelle: "TV" }] }, WER_LEIT, new Date("invalid")).status).toBe(400);

    const g = mehrarbeitGrenzen({
      einstellungen: { sollWochenstunden: true, ausgleichGrenze: true },
      dienstarten: [{ id: "F", start: "06:00", ende: "14:00", pause: 0 }],
    });
    expect(g.wochenstunden).toBe(40);
    expect(g.ausgleichGrenze).toBe(40);
    expect(mittlereDienstdauer({ dienstarten: [{ id: "X", start: "06:00", ende: "14:00", pause: 0 }] })).toBe(8);

    const m = basisMandant();
    const b = { id: "b1", datum: "2026-12-10", art: "auszahlung", stunden: -4, grund: "Auszahlung Dezember" };
    expect(buchungFehler(m, null, b, HEUTE)).toMatch(/Person/);
    expect(buchungFehler(m, m.personen[2], b, undefined)).toMatch(/Bezugsdatum/);
    expect(buchungFehler(m, m.personen[2], b, "2026-02-30")).toMatch(/Bezugsdatum/);
    expect(buchungFehler(m, m.personen[2], b, HEUTE)).toBeNull();
  });

  it("härtet lohn-standard gegen ungültiges Datum, ungültigen Zeitpunkt und fehlenden Pfeffer", () => {
    const m = basisMandant();
    expect(vierAugenAendern(m, { aktiv: true, wirksam: "monat", ab: "2027-03" }, { personId: "l1", name: "L1" }, new Date("invalid"), HEUTE, { verfuegbar: 2 }).status).toBe(400);
    expect(vierAugenAendern(m, { aktiv: true, wirksam: "monat", ab: "2027-03" }, { personId: "l1", name: "L1" }, JETZT, "2026-02-30", { verfuegbar: 2 }).status).toBe(400);
    delete process.env.CENTRIC_PFEFFER;
    expect(() => quittungAusstellen({ mandantId: "m-p28", raum: "r1", ab: "2027-03", eingefuehrtAm: JETZT.toISOString() })).toThrow(/CENTRIC_PFEFFER/);
    process.env.CENTRIC_PFEFFER = ["test", "pfeffer", "synthetisch", "0123456789"].join("-");
    const q = quittungAusstellen({ mandantId: "m-p28", raum: "r1", ab: "2027-03", eingefuehrtAm: JETZT.toISOString() });
    expect(standardWiederherstellen(m, { wiederherstellen: q }, "r1", new Date("invalid"), HEUTE).status).toBe(400);
    expect(standardWiederherstellen(m, { wiederherstellen: q }, "r1", JETZT, "2026-02-30").status).toBe(400);
  });

  it("sperrt Demo-, Platzhalter- und leere Personenkennungen in Lohnfreigabe- und Korrekturfreigabewegen", () => {
    const m0 = basisMandant({
      abweichungen: { "m1|2026-10-05": "F" },
    });
    const ab = abschliessen(m0, { monat: "2026-10", trotzPrueffaellen: true }, WER_LEIT, JETZT, "ev-1", HEUTE, { freigabeBerechtigte: ["l1", "p1"] });
    const basis = {
      monat: "2026-10",
      abdruck: ab.eintrag.abdruck,
      stand: ab.eintrag.stand,
      zeilen: datevZeilenAbdruck(exportZeilenFuer(ab.mandant, "2026-10").zeilen),
    };
    expect(lohnexportFreigeben(ab.mandant, basis, { personId: "   ", rolle: "leitung" }, JETZT, "fg-1").status).toBe(403);
    expect(lohnexportFreigeben(ab.mandant, basis, { personId: "p1", rolle: "planer", demo: true }, JETZT, "fg-2").status).toBe(403);
    expect(lohnexportFreigeben(ab.mandant, basis, { personId: "p1", rolle: "planer", platzhalter: true }, JETZT, "fg-3").status).toBe(403);

    const fg = lohnexportFreigeben(ab.mandant, basis, { personId: "l1", rolle: "leitung" }, JETZT, "fg-ok");
    expect("status" in fg).toBe(false);
    expect(lohnexportBestaetigen(fg.mandant, basis, { personId: "p1", rolle: "planer", demo: true }, JETZT, "ex-1", { zweiteFreigabe: true }).code).toBe(ZWEITE_FREIGABE_SELBST);
    expect(lohnexportBestaetigen(fg.mandant, basis, { personId: "p1", rolle: "planer", platzhalter: true }, JETZT, "ex-2", { zweiteFreigabe: true }).code).toBe(ZWEITE_FREIGABE_SELBST);
    expect(lohnexportBestaetigen(fg.mandant, basis, { personId: "  ", rolle: "leitung" }, JETZT, "ex-3", { zweiteFreigabe: true }).code).toBe(ZWEITE_FREIGABE_SELBST);

    const exBasis = { ...basis, trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Testbetrieb beginnt im Oktober" };
    const ex = lohnexportBestaetigen(fg.mandant, exBasis, { personId: "p1", rolle: "planer" }, JETZT, "ex-ok", { zweiteFreigabe: true });
    expect("status" in ex).toBe(false);
    expect(korrekturBeginnen(ex.mandant, { monat: "2026-10", grund: "Korrektur nach Prüfung", anlass: "nachtrag" }, { personId: "  ", rolle: "leitung" }, JETZT, "kb-0").status).toBe(403);
    expect(korrekturBeginnen(ex.mandant, { monat: "2026-10", grund: "Korrektur nach Prüfung", anlass: "nachtrag" }, { personId: "l1", rolle: "leitung", demo: true }, JETZT, "kb-d").status).toBe(403);
    expect(korrekturBeginnen(ex.mandant, { monat: "2026-10", grund: "Korrektur nach Prüfung", anlass: "nachtrag" }, { personId: "l1", rolle: "leitung", platzhalter: true }, JETZT, "kb-p").status).toBe(403);
    const kor = korrekturBeginnen(ex.mandant, { monat: "2026-10", grund: "Korrektur nach Prüfung", anlass: "nachtrag" }, WER_LEIT, JETZT, "kb-1");
    expect("status" in kor).toBe(false);
    // Initiator ohne erkennbare Personenkennung (Altbestand) -> Freigabe fail-closed gesperrt
    const korOhneBeginn = structuredClone(kor.mandant);
    korOhneBeginn.monatsabschluss["2026-10"].korrektur.wer = { personId: "   ", rolle: "leitung" };
    expect(korrekturFreigeben(korOhneBeginn, { monat: "2026-10", differenz: "0".repeat(64) }, { personId: "p1", rolle: "planer" }, JETZT, "kf-1", HEUTE).status).toBe(403);
    expect(korrekturFreigeben(kor.mandant, { monat: "2026-10", differenz: "0".repeat(64) }, { personId: "p1", rolle: "planer", demo: true }, JETZT, "kf-2", HEUTE).status).toBe(403);
  });
});

describe("08.04: Einzelrecht Lohnfreigabe & Identitätsklärung (fail-closed, Demo/Platzhalter gesperrt)", () => {
  it("härtet Datums-, Demo-, Platzhalter- und Widerruf-Prüfungen in lohnfreigabe-person/-vergabe/-verfall", () => {
    expect(tagGueltig("2026-02-30")).toBe(false);
    expect(tagPlus("1", WARTEN_TAGE)).toBeNull();
    expect(personAktiv({ id: "p1", demo: true }, HEUTE)).toBe(false);

    widerrufeSetzen(new Set(), "");
    expect(einzelrechtStand(basisMandant(), "p1", HEUTE)).toBe("fehlt");

    widerrufeSetzen(new Set(), GEN);
    const m = basisMandant();
    const kaputt = structuredClone(m);
    kaputt.personen[1].lohnfreigabe = { am: "1", von: "l1", rolle: "planer", kennung: `lf-${"a".repeat(24)}`, buch: GEN };
    expect(einzelrechtStand(kaputt, "p1", HEUTE)).toBe("fehlt");
    expect(einzelrechtVergabeMs({ personen: [{ id: "p1", lohnfreigabe: { am: ["2026-01-01"] } }] }, "p1")).toBeNull();
    expect(einzelrechtStand(m, "p1", "2026-02-30")).toBe("fehlt");
    expect(wartendVerfallen({ lohnfreigabe: { betreiberFreigabe: { status: "ausstehend", seit: "1" } } }, HEUTE)).toBe(true);

    // Demo-Betrieb und Demo-/Platzhalter-Sitzungen gesperrt
    const demoM = { ...m, demo: true };
    expect(einzelrechtAendern(demoM, { personId: "p1", erteilen: true }, WER_LEIT, JETZT, HEUTE).code).toBe("EINZELRECHT_DEMO");
    expect(einzelrechtAendern(m, { personId: "p1", erteilen: true }, { personId: "   " }, JETZT, HEUTE).status).toBe(403);
    expect(einzelrechtAendern(m, { personId: "p1", erteilen: true }, { personId: "l1", demo: true }, JETZT, HEUTE).status).toBe(403);
    expect(einzelrechtAendern(m, { personId: "p1", erteilen: true }, { personId: "l1", platzhalter: true }, JETZT, HEUTE).status).toBe(403);
    expect(einzelrechtAendern(m, { personId: "p1", erteilen: true }, WER_LEIT, new Date("invalid"), HEUTE).status).toBe(400);
    expect(einzelrechtAendern(m, { personId: "p1", erteilen: true }, WER_LEIT, JETZT, "2026-02-30").status).toBe(400);

    // Betreiberfreigabe prüft Zweitidentität und Mindestalter erneut
    const ert = einzelrechtAendern(m, { personId: "p1", erteilen: true }, WER_LEIT, JETZT, HEUTE);
    const kennung = ert.ereignis.kennung;
    const kontaktRef = `kw-${"b".repeat(24)}`;
    const nachweis = {
      art: "kontoadresse",
      bezug: "Telefonisch durch Betreiber geprueft am Montag",
      kontakt: kontaktRef,
      ausweis: { art: "ausweis", bezug: "Videoprüfung durch Betreiber ohne Nummer" },
    };
    expect(betreiberFreigabeEntscheiden({ ...ert.mandant, demo: true }, { kennung, entscheidung: "freigeben", nachweis }, JETZT, HEUTE, { kontakte: [kontaktRef] }).code).toBe("EINZELRECHT_DEMO");

    const nachtrZweit = structuredClone(ert.mandant);
    nachtrZweit.personen[0].personalnummer = "P-10";
    expect(betreiberFreigabeEntscheiden(nachtrZweit, { kennung, entscheidung: "freigeben", nachweis }, JETZT, HEUTE, { kontakte: [kontaktRef] }).code).toBe("EINZELRECHT_ZIEL");

    const nachtrJung = structuredClone(ert.mandant);
    nachtrJung.personen[1].angelegtAm = "2026-12-10T00:00:00.000Z";
    expect(betreiberFreigabeEntscheiden(nachtrJung, { kennung, entscheidung: "freigeben", nachweis }, JETZT, HEUTE, { kontakte: [kontaktRef] }).code).toBe("EINZELRECHT_ZU_FRUEH");

    // Ungültiges o.am in lohnfreigabeAusGespeichert wird nicht übernommen
    const mMitNeu = { ...m, personen: [...m.personen, { id: "p-neu", vorname: "Neu", nachname: "Test", rolle: "planer" }] };
    const gesp = lohnfreigabeAusGespeichert(m, mMitNeu, { am: "kaputt" });
    expect(Number.isFinite(Date.parse(gesp.personen.find((p) => p.id === "p-neu").angelegtAm))).toBe(true);
  });

  it("sperrt Demo-/Platzhalter-Zugänge, ungeladenes Widerrufbuch und falsche Fassung in lohnfreigabe-zugang", async () => {
    widerrufbuchVergessen();
    expect(widerrufen("irgendein-pruefwert")).toBe(true);

    const dir = eigenerZustand();
    writeFileSync(path.join(dir, "lohnfreigabe-widerruf.json"), JSON.stringify({ fassung: 99, generation: GEN, eintraege: [] }));
    await widerrufbuchLaden();
    expect(widerrufen("irgendein-pruefwert")).toBe(true);

    const m = basisMandant();
    const store = speicherAus({
      "kern:r1": { mandanten: [m] },
      "konto:demo": { bestand: "r1", mandantId: "m-p28", person: "p1", rolle: "planer", demo: true, angelegt: "2026-01-01T00:00:00.000Z" },
      "konto:platz": { bestand: "r1", mandantId: "m-p28", person: "p1", rolle: "planer", selbstAngelegt: true, angelegt: "2026-01-01T00:00:00.000Z" },
      "konto:betr": { bestand: "r1", mandantId: "m-p28", person: "p1", rolle: "betreiber", angelegt: "2026-01-01T00:00:00.000Z" },
    });
    expect(await zugangPruefen(store, { art: "code", roh: "demo" }, { raum: "r1", person: "p1", mandantId: "m-p28" })).toEqual({ gebundenMs: null, faktorMs: null });
    expect(await zugangPruefen(store, { art: "code", roh: "platz" }, { raum: "r1", person: "p1", mandantId: "m-p28" })).toEqual({ gebundenMs: null, faktorMs: null });
    expect(await zugangPruefen(store, { art: "code", roh: "betr" }, { raum: "r1", person: "p1", mandantId: "m-p28" })).toEqual({ gebundenMs: null, faktorMs: null });
    expect(await personHatAltenZugang(store, { raum: "r1", person: "p1", mandantId: "m-p28" }, JETZT.getTime())).toBe(false);
  });

  it("härtet Eigenkontakt-Abgleich (numerische mandantId, Demo-Betrieb) und Identitätsklärung (fail-closed, Demo gesperrt)", async () => {
    const email = "leitung@beispiel.example";
    const accKey = accountSchluessel(email);
    const store = speicherAus({
      [raummitgliedSchluessel("r1", "acc1")]: { accountId: "acc1", raum: "r1" },
      [mitgliedSchluessel("acc1", "r1")]: { accountId: "acc1", raum: "r1", mandantId: 42, betrieb: 0, rolle: "leitung", person: "l1", status: "aktiv" },
      [kontoIdSchluessel("acc1")]: { schluessel: accKey },
      [accKey]: { id: "acc1", email, status: "aktiv" },
    });
    const adr = await leitungsAdressen(store, { raum: "r1", mandantId: "42", betrieb: 0 }, new Set(["l1"]));
    expect(adr).toEqual(["leitung@beispiel.example"]);
    expect(await eigenkontakte(store, { raum: "r1", mandantId: "42", betrieb: 0, person: "p1", kennung: `lf-${"c".repeat(24)}`, m: { ...basisMandant(), demo: true }, jetzt: JETZT.getTime() })).toEqual([]);

    const m = basisMandant();
    const demoM = { ...m, demo: true };
    const idStore = speicherAus({
      "kern:r1": { mandanten: [m] },
      "konto:l1": { bestand: "r1", mandantId: "m-p28", person: "l1", rolle: "leitung" },
    });
    expect(await klaerungStand(idStore, { raum: "", bestand: { mandanten: [m] }, m, person: "l1" })).toMatchObject({ stand: "offen" });
    expect(await klaerungStand(idStore, { raum: "r1", bestand: { mandanten: [demoM] }, m: demoM, person: "l1" })).toMatchObject({ stand: "offen" });
    expect((await klaerungBestaetigen(idStore, { raum: "r1", bestand: { mandanten: [demoM] }, m: demoM, person: "l1", art: "ausweis-video", von: "b1", jetzt: () => JETZT.getTime() })).ok).toBe(false);
    expect(await trennungStand(idStore, { raum: "", bestand: { mandanten: [m] }, m, a: "l1", b: "p1" })).toMatchObject({ stand: "verknuepft" });
    expect((await trennungBestaetigen(idStore, { raum: "r1", bestand: { mandanten: [demoM] }, m: demoM, a: "l1", b: "p1", art: "ausweis-video", von: "b1", verknuepft: new Set(["p1"]), jetzt: () => JETZT.getTime() })).ok).toBe(false);
  });
});
