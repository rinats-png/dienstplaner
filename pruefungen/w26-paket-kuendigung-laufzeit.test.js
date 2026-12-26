/* ==========================================================================
   W26-CANCEL — Saubere Monatsende-Kündigung für Branchenpakete

   Prüft:
   - Speicherung in m.preisgestaltung.paketKuendigungen (kein neues Top-Level-Feld)
   - aktion: "abbestellen" lässt m.pakete / m.paketZustimmungen / m.paketGrundlage
     im laufenden Monat aktiv und berechnet den laufenden Monat weiter
   - Folgemonat ab `zum` (monat >= zum): konsistent 0 € in monatsRechnung,
     mandantPaketkosten (nicht in ohneGrund!), abrechnungsGrund, baueRechnung
     und Abweisung (bezahlt & frei: true) in rechnungenPruefen
   - Doppelkündigung abgelehnt (VORGEMERKT / UNVERAENDERT)
   - aktion: "buchen" hebt Vormerkung auf (löscht Eintrag & leeres Objekt)
     ohne laufenden Monat zu verlieren und ohne rückwirkend Lücken zu öffnen
   - Enterprise-Inklusivpaket & KLINIK-enthält-PFLEGE Grenzfälle
   - Pilotverträge bleiben unberührt
   - PUT /api/bestand Validation + Prototyp-Pollution-Schutz + Leitungsschutz
   ========================================================================== */
// zeit-ok: Uhr fest (fake timers, nur Date) im Handler-Block.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import {
  PAKET_FREIGABEN, SELBSTSTART_BUCHT_PAKET, paketZustand, abrechnungsGrund,
  paketKuendigung, paketGekuendigtZum, paketKuendigungenFehler, paketKuendigungenNachServerregel,
  paketfelderGeprueft,
} from "../server/lib/paketstand.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN, selbstbuchungFreigegeben, monatsRechnung, buchungRechnen, buchungsAngebot } from "../server/lib/selbstbuchung.mjs";
import { rechnungenPruefen, RECHNUNG_CODE } from "../server/lib/rechnungsausgang.mjs";
import { AKTUELLE_PREISVERSION, PREISVERSION_1219, preisversion } from "../server/lib/preise.mjs";
import { mandantPaketkosten } from "../src/paketlogik.js";
import { baueRechnung, preis, BETREIBER_LEER } from "../src/lib/fachlogik.js";
import { VERSION } from "../src/migration.js";

const ABNAHME = { datum: "2026-12-01", nachweis: "docs/acc45/abnahme-test.md" };
const LISTE_Z5 = BRANCHENMODULE.map((m) => ({ ...m, status: "vorlaeufig", abnahme: ABNAHME, ausnahmeUi: true }));
const FREI_Z5 = Object.fromEntries(["klinik", "pflege", "sicherheit", "industrie"].map((id) => [id, {
  stufe: "buchbar", datum: "2026-12-19", von: "Betreiber", nachweis: "docs/acc45/freigabe-test.md",
}]));

const HEUTE = "2027-01-15";
const JETZT_ISO = "2027-01-15T09:00:00.000Z";
const P = (id) => preisversion(AKTUELLE_PREISVERSION).pakete[id];

const betreiber = {
  ...BETREIBER_LEER,
  firma: "Synth Betreiber GmbH",
  anschrift: "Musterstraße 1\n00000 Prüfstadt",
  ustId: "DE000000000",
  iban: "DE00000000000000000000",
  steuersatz: 19,
  zahlungsziel: 14,
};

const person = (id, rolle = "mitarbeiter", einheitId = "e1") => ({
  id, vorname: "V", nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  geburtstag: "1985-01-01", qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId }],
});

const mandant = (extra = {}) => ({
  id: "m1", name: "W26 Testbetrieb", branche: "industrie", status: "aktiv", seit: "2026-10-01",
  kontakt: "kontakt@example.invalid", anschrift: "Testweg 1\n00000 Prüfstadt",
  tarif: "basis", preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [], rabattGrund: 0,
  pakete: [], paketZustimmungen: [], paketGrundlage: [], preisgestaltung: {},
  standorte: [{ id: "s1", name: "Hauptsitz" }],
  einheiten: [{ id: "e1", name: "Bereich 1", standortId: "s1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
  qualifikationen: [], zyklus: { tage: ["F", "-", "-", "-", "-", "-", "-"] }, anker: "2026-01-05",
  einstellungen: { ruhezeit: 11, maxFolge: 6 },
  personen: [person("l1", "leitung"), person("pl1", "planer")],
  abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {},
  anfragen: [], nachrichten: [], bestaetigungen: [], protokoll: [],
  ...extra,
});

const zust = (paket, datum = "2026-12-10") => ({
  paket, datum, preis: P(paket), intervall: "monatlich", von: "Leitung Synth",
});
const dbMit = (m) => ({ version: VERSION, stand: 1, betreiber, tarife: [], protokoll: [], rechnungen: [], mandanten: [m] });
const kProd = (extra = {}) => ({ heute: HEUTE, von: "Lena Leitung", tarifwechsel: true, ...extra });
const kZ5 = (extra = {}) => kProd({ freigaben: FREI_Z5, registry: LISTE_Z5, ...extra });

describe("Schutzgrenzen bleiben unangetastet", () => {
  it("PAKET_FREIGABEN, SELBSTBUCHUNG_FREIGEGEBEN und SELBSTSTART_BUCHT_PAKET sind unverändert", () => {
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(selbstbuchungFreigegeben()).toBe(false);
    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
    expect(paketZustand("industrie")).toBe(5);
    expect(paketZustand("pflege")).toBe(5);
    expect(paketZustand("sicherheit")).toBe(5);
    expect(paketZustand("klinik")).toBe(5);
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual(["ambulante_pflege", "industrie", "klinik", "komplexe_wechselschicht", "logistik", "pflege", "sicherheit", "werk_objektschutz"]);
  });
});

describe("Monatsende-Kündigung über selbstbuchung.mjs, paketlogik.js und rechnungsausgang.mjs", () => {
  it("abbestellen hält m.pakete und m.paketZustimmungen im laufenden Monat aktiv und stoppt Abrechnung ab zum", () => {
    const m = mandant({
      pakete: ["industrie", "pflege"],
      paketZustimmungen: [zust("industrie"), zust("pflege")],
      paketGrundlage: [{ ...zust("industrie"), notiz: "Anhang I" }],
    });

    const r = buchungRechnen(m, { bereich: "paket", zu: "industrie", aktion: "abbestellen" }, kProd());
    expect(r.ok).toBe(true);
    expect(r).toMatchObject({ ab: "2027-02", von: "industrie", zu: null, preisAlt: 89 + 99 + 49, preisNeu: 89 + 49 });

    // Kein neues Top-Level-Feld; m.pakete, paketZustimmungen, paketGrundlage bleiben unangetastet!
    expect(Object.keys(r.felder)).toEqual(["preisgestaltung"]);
    const mNeu = { ...m, ...r.felder };
    expect(mNeu.pakete).toEqual(["industrie", "pflege"]);
    expect(mNeu.paketZustimmungen.map((e) => e.paket)).toEqual(["industrie", "pflege"]);
    expect(mNeu.paketGrundlage.map((e) => e.paket)).toEqual(["industrie"]);
    expect(mNeu.preisgestaltung.paketKuendigungen).toEqual({
      industrie: { bis: "2027-01", zum: "2027-02", von: "Lena Leitung", datum: HEUTE },
    });

    // Laufender Monat 2027-01: weiterhin aktiv & berechnet in allen Pfaden
    expect(paketGekuendigtZum(mNeu, "industrie", "2027-01-01")).toBe(false);
    expect(abrechnungsGrund(mNeu, "industrie", "2027-01-01", 99)).toBe("zustimmung");
    expect(monatsRechnung(mNeu, "2027-01", HEUTE).gesamt).toBe(237);
    expect(mandantPaketkosten(mNeu, 0, undefined, undefined, "2027-01-01").summe).toBe(148);
    expect(preis(dbMit(mNeu), mNeu, "2027-01").gesamt).toBe(237);
    const rgJan = baueRechnung(dbMit(mNeu), mNeu, "2027-01");
    expect(rgJan.netto).toBe(237);
    expect(rgJan.positionen.some((x) => x.paketId === "industrie")).toBe(true);
    const pruefJan = rechnungenPruefen([rgJan], [], { mandanten: [mNeu], heute: "2027-01-31", jetzt: JETZT_ISO });
    expect("fehler" in pruefJan ? pruefJan.fehler : "ok").toBe("ok");

    // Folgemonat 2027-02 (ab zum): überall 0 €, NICHT in ohneGrund, Rechnung mit industrie abgewiesen
    expect(paketGekuendigtZum(mNeu, "industrie", "2027-02-01")).toBe(true);
    expect(abrechnungsGrund(mNeu, "industrie", "2027-02-01", 99)).toBeNull();
    expect(monatsRechnung(mNeu, "2027-02", HEUTE).gesamt).toBe(138);
    const pkFeb = mandantPaketkosten(mNeu, 0, undefined, undefined, "2027-02-01");
    expect(pkFeb.summe).toBe(49);
    expect(pkFeb.gewaehlt.map((p) => p.id)).toEqual(["pflege"]);
    expect(pkFeb.ohneGrund).toEqual([]);
    expect(preis(dbMit(mNeu), mNeu, "2027-02").gesamt).toBe(138);

    const rgFeb = baueRechnung(dbMit(mNeu), mNeu, "2027-02");
    expect(rgFeb.netto).toBe(138);
    expect(rgFeb.positionen.some((x) => x.paketId === "industrie")).toBe(false);
    expect("fehler" in rechnungenPruefen([rgFeb], [], { mandanten: [mNeu], heute: "2027-02-28", jetzt: JETZT_ISO })).toBe(false);

    // Manipulierte Februar-Rechnung mit industrie (bezahlt oder frei: true) wird abgewiesen
    const rgFebBezahlt = {
      ...rgFeb,
      positionen: [...rgFeb.positionen, { text: "Branchenpaket Industrie", menge: "", einzel: "99,00 €", betrag: "99,00 €", paketId: "industrie" }],
      netto: 237, steuer: 45.03, brutto: 282.03,
    };
    expect(rechnungenPruefen([rgFebBezahlt], [], { mandanten: [mNeu], heute: "2027-02-28", jetzt: JETZT_ISO }).fehler?.code).toBe(RECHNUNG_CODE.PAKET);
    const rgFebFrei = {
      ...rgFeb,
      positionen: [...rgFeb.positionen, { text: "Branchenpaket Industrie", menge: "", einzel: "0,00 €", betrag: "0,00 €", paketId: "industrie", frei: true }],
    };
    expect(rechnungenPruefen([rgFebFrei], [], { mandanten: [mNeu], heute: "2027-02-28", jetzt: JETZT_ISO }).fehler?.code).toBe(RECHNUNG_CODE.PAKET);

    // Gespeicherte Januar-Rechnung bleibt nach Kündigung unverändert gültig
    const gespeicherteJan = [{ ...rgJan, lfd: 1, erstellt: "2027-01-31T23:00:00.000Z" }];
    const mitFeb = rechnungenPruefen([rgFeb, ...gespeicherteJan], gespeicherteJan, { mandanten: [mNeu], heute: "2027-02-28", jetzt: JETZT_ISO });
    expect("fehler" in mitFeb ? mitFeb.fehler : "ok").toBe("ok");
    expect(mitFeb.rechnungen[1].netto).toBe(237);
  });

  it("doppelte Kündigungsvormerkung wird abgelehnt (VORGEMERKT bzw. UNVERAENDERT)", () => {
    const m = mandant({ pakete: ["industrie"], paketZustimmungen: [zust("industrie")] });
    const r1 = buchungRechnen(m, { bereich: "paket", zu: "industrie", aktion: "abbestellen" }, kProd());
    expect(r1.ok).toBe(true);
    const mVorgemerkt = { ...m, ...r1.felder };

    // Im selben Monat (zum > jetzt): VORGEMERKT
    const r2 = buchungRechnen(mVorgemerkt, { bereich: "paket", zu: "industrie", aktion: "abbestellen" }, kProd({ heute: "2027-01-20" }));
    expect(r2.ok).toBe(false);
    expect(r2.code).toBe("VORGEMERKT");
    expect(r2.status).toBe(422);

    // Auch mit aktion: undefined auf gekündigtem Paket -> VORGEMERKT
    const r2b = buchungRechnen(mVorgemerkt, { bereich: "paket", zu: "industrie" }, kProd({ heute: "2027-01-20" }));
    expect(r2b.ok).toBe(false);
    expect(r2b.code).toBe("VORGEMERKT");

    // Im Folgemonat (zum <= jetzt): UNVERAENDERT
    const r3 = buchungRechnen(mVorgemerkt, { bereich: "paket", zu: "industrie", aktion: "abbestellen" }, kProd({ heute: "2027-02-05" }));
    expect(r3.ok).toBe(false);
    expect(r3.code).toBe("UNVERAENDERT");

    // Ohne `von`: ANGABEN
    const rOhneVon = buchungRechnen(m, { bereich: "paket", zu: "industrie", aktion: "abbestellen" }, kProd({ von: "   " }));
    expect(rOhneVon.code).toBe("ANGABEN");

    // Jahresvorauszahlung: BETREIBERFREIGABE
    const mJahr = { ...m, preisgestaltung: { jahresvorauszahlung: { ab: "2027-01-01" } } };
    expect(buchungRechnen(mJahr, { bereich: "paket", zu: "industrie", aktion: "abbestellen" }, kProd()).code).toBe("BETREIBERFREIGABE");
  });

  it("erneutes Buchen hebt Vormerkung auf, entfernt leeres paketKuendigungen und verhindert Rückwirkung", () => {
    const m = mandant({
      pakete: ["industrie", "pflege"],
      paketZustimmungen: [zust("industrie"), zust("pflege")],
      paketGrundlage: [{ ...zust("industrie"), notiz: "Anhang I" }],
      preisgestaltung: { pilotHistorie: [{ seit: "2026-10-01", bis: "2026-10-31", von: "B", grund: "Alt" }] },
    });

    // Beide Pakete kündigen
    const k1 = buchungRechnen(m, { bereich: "paket", zu: "industrie", aktion: "abbestellen" }, kProd());
    const k2 = buchungRechnen({ ...m, ...k1.felder }, { bereich: "paket", zu: "pflege", aktion: "abbestellen" }, kProd());
    const mBeide = { ...m, ...k2.felder };
    expect(Object.keys(mBeide.preisgestaltung.paketKuendigungen).sort()).toEqual(["industrie", "pflege"]);

    // buchungsAngebot zeigt gekündigte Pakete wieder als "buchen" und nicht doppelt als "abbestellen"
    const angebot = buchungsAngebot(mBeide, kProd());
    const pOpt = angebot.optionen.filter((o) => o.bereich === "paket");
    expect(pOpt.filter((o) => o.aktion === "buchen").map((o) => o.zu).sort()).toEqual(["ambulante_pflege", "industrie", "klinik", "komplexe_wechselschicht", "logistik", "pflege", "sicherheit", "werk_objektschutz"]);
    expect(pOpt.filter((o) => o.aktion === "abbestellen")).toEqual([]);
    expect(angebot.stand.paketKuendigungen).toEqual({
      industrie: { bis: "2027-01", zum: "2027-02", von: "Lena Leitung", datum: HEUTE },
      pflege: { bis: "2027-01", zum: "2027-02", von: "Lena Leitung", datum: HEUTE },
    });

    // Industrie am 2027-01-20 wieder buchen (noch vor zum): nur industrie wird entfernt, pflege bleibt gekündigt!
    const rb1 = buchungRechnen(mBeide, { bereich: "paket", zu: "industrie", aktion: "buchen" }, kProd({ heute: "2027-01-20" }));
    expect(rb1.ok).toBe(true);
    expect(rb1).toMatchObject({ ab: "2027-02", von: null, zu: "industrie", preisAlt: 89, preisNeu: 188 });
    const m1 = { ...mBeide, ...rb1.felder };
    expect(m1.preisgestaltung.paketKuendigungen).toEqual({
      pflege: { bis: "2027-01", zum: "2027-02", von: "Lena Leitung", datum: HEUTE },
    });
    expect(m1.preisgestaltung.pilotHistorie).toEqual(m.preisgestaltung.pilotHistorie);
    // Laufender Monat 2027-01 bleibt ununterbrochen aktiv und abrechenbar!
    expect(monatsRechnung(m1, "2027-01", "2027-01-20").gesamt).toBe(237);
    expect(monatsRechnung(m1, "2027-02", "2027-01-20").gesamt).toBe(188);

    // Pflege erst am 2027-02-05 wieder buchen (nach bereits wirksamem zum = 2027-02):
    // leeres paketKuendigungen wird entfernt UND keine Rückwirkung für 2027-02!
    const rb2 = buchungRechnen(m1, { bereich: "paket", zu: "pflege", aktion: "buchen" }, kProd({ heute: "2027-02-05" }));
    expect(rb2.ok).toBe(true);
    expect(rb2).toMatchObject({ ab: "2027-03", preisAlt: 188, preisNeu: 237 });
    const m2 = { ...m1, ...rb2.felder };
    expect(Object.hasOwn(m2.preisgestaltung, "paketKuendigungen")).toBe(false);
    expect(m2.paketZustimmungen.find((e) => e.paket === "pflege")?.datum).toBe("2027-02-05");
    expect(monatsRechnung(m2, "2027-02", "2027-02-05").gesamt).toBe(188);
    expect(monatsRechnung(m2, "2027-03", "2027-02-05").gesamt).toBe(237);

    // Erneutes Buchen eines ungekündigten Pakets bleibt UNVERAENDERT
    expect(buchungRechnen(m2, { bereich: "paket", zu: "pflege", aktion: "buchen" }, kProd({ heute: "2027-02-05" })).code).toBe("UNVERAENDERT");
  });

  it("Enterprise-Inklusivpaket: gekündigtes Paket verliert ab zum den Inklusivplatz an das verbleibende Paket", () => {
    const m = mandant({
      tarif: "enterprise",
      inklusivPaket: "industrie",
      pakete: ["sicherheit", "industrie", "pflege"],
      paketZustimmungen: [zust("sicherheit"), zust("industrie"), zust("pflege")],
    });
    const r = buchungRechnen(m, { bereich: "paket", zu: "industrie", aktion: "abbestellen" }, kProd());
    expect(r.ok).toBe(true);
    expect(r).toMatchObject({ ab: "2027-02", preisAlt: 648, preisNeu: 599 });
    const mNeu = { ...m, ...r.felder };

    // 2027-01: Industrie (99 €) + Sicherheit (99 €) frei, Pflege (49 €) berechnet -> 648 €
    expect(monatsRechnung(mNeu, "2027-01", HEUTE).gesamt).toBe(648);
    expect(mandantPaketkosten(mNeu, 2, undefined, undefined, "2027-01-01").frei.map((x) => x.id)).toEqual(["industrie", "sicherheit"]);
    expect(mandantPaketkosten(mNeu, 2, undefined, undefined, "2027-01-01").summe).toBe(49);
    const rgJan = baueRechnung(dbMit(mNeu), mNeu, "2027-01");
    expect(rgJan.netto).toBe(648);
    expect("fehler" in rechnungenPruefen([rgJan], [], { mandanten: [mNeu], heute: "2027-01-31", jetzt: JETZT_ISO })).toBe(false);

    // 2027-02: Industrie gekündigt, Pflege rückt als 2. Inklusivpaket nach -> 599 €
    expect(monatsRechnung(mNeu, "2027-02", HEUTE).gesamt).toBe(599);
    const pkFeb = mandantPaketkosten(mNeu, 2, undefined, undefined, "2027-02-01");
    expect(pkFeb.frei.map((x) => x.id)).toEqual(["sicherheit", "pflege"]);
    expect(pkFeb.summe).toBe(0);
    const rgFeb = baueRechnung(dbMit(mNeu), mNeu, "2027-02");
    expect(rgFeb.netto).toBe(599);
    expect(rgFeb.positionen.find((x) => x.paketId === "sicherheit")?.frei).toBe(true);
    expect(rgFeb.positionen.find((x) => x.paketId === "pflege")?.frei).toBe(true);
    expect(rgFeb.positionen.some((x) => x.paketId === "industrie")).toBe(false);
    expect("fehler" in rechnungenPruefen([rgFeb], [], { mandanten: [mNeu], heute: "2027-02-28", jetzt: JETZT_ISO })).toBe(false);

    // Manipulierte Februar-Rechnung mit industrie frei: true -> abgewiesen!
    const rgFebFalsch = {
      ...rgFeb,
      positionen: [
        { text: "Grundgebühr Enterprise", menge: "", einzel: "599,00 €", betrag: "599,00 €" },
        { text: "Branchenpaket Industrie (in der Stufe enthalten)", menge: "", einzel: "0,00 €", betrag: "0,00 €", paketId: "industrie", frei: true },
      ],
    };
    expect(rechnungenPruefen([rgFebFalsch], [], { mandanten: [mNeu], heute: "2027-02-28", jetzt: JETZT_ISO }).fehler?.code).toBe(RECHNUNG_CODE.PAKET);
  });

  it("KLINIK enthält PFLEGE: Kündigung von klinik aktiviert Abrechnung von pflege ab zum; umgekehrt kein Doppel- oder Nullfehler", () => {
    const m = mandant({
      tarif: "basis",
      pakete: ["klinik", "pflege"],
      paketZustimmungen: [zust("klinik"), zust("pflege")],
    });

    // Fall A: klinik wird zum 2027-02 gekündigt
    const rK = buchungRechnen(m, { bereich: "paket", zu: "klinik", aktion: "abbestellen" }, kZ5());
    expect(rK.ok).toBe(true);
    expect(rK).toMatchObject({ ab: "2027-02", preisAlt: 238, preisNeu: 138 });
    const mK = { ...m, ...rK.felder };

    // 2027-01: klinik aktiv -> pflege enthalten (0 €); Doppelberechnung von pflege abgewiesen
    expect(monatsRechnung(mK, "2027-01", HEUTE, { freigaben: FREI_Z5, registry: LISTE_Z5 }).gesamt).toBe(238);
    expect(mandantPaketkosten(mK, 0, LISTE_Z5, FREI_Z5, "2027-01-01").enthalten.map((x) => x.id)).toEqual(["pflege"]);
    const rgPflegeDoppeltJan = {
      nummer: "R-2027-01-D", monat: "2027-01", mandantId: "m1",
      positionen: [
        { text: "Grundgebühr Basis", menge: "", einzel: "89,00 €", betrag: "89,00 €" },
        { text: "Branchenpaket Pflege", menge: "", einzel: "49,00 €", betrag: "49,00 €", paketId: "pflege" },
      ],
      netto: 138, steuersatz: 19, steuer: 26.22, brutto: 164.22,
    };
    expect(rechnungenPruefen([rgPflegeDoppeltJan], [], {
      mandanten: [mK], heute: "2027-01-31", jetzt: JETZT_ISO, freigaben: FREI_Z5, liste: LISTE_Z5,
    }).fehler?.code).toBe(RECHNUNG_CODE.PAKET);

    // 2027-02: klinik gekündigt -> pflege wird regulär berechnet (49 €)
    expect(monatsRechnung(mK, "2027-02", HEUTE, { freigaben: FREI_Z5, registry: LISTE_Z5 }).gesamt).toBe(138);
    const pkFeb = mandantPaketkosten(mK, 0, LISTE_Z5, FREI_Z5, "2027-02-01");
    expect(pkFeb.enthalten).toEqual([]);
    expect(pkFeb.zahlend.map((x) => x.id)).toEqual(["pflege"]);
    expect(pkFeb.summe).toBe(49);
    const rgPflegeFeb = { ...rgPflegeDoppeltJan, nummer: "R-2027-02-P", monat: "2027-02" };
    expect("fehler" in rechnungenPruefen([rgPflegeFeb], [], {
      mandanten: [mK], heute: "2027-02-28", jetzt: JETZT_ISO, freigaben: FREI_Z5, liste: LISTE_Z5,
    })).toBe(false);
    const rgKlinikFeb = {
      nummer: "R-2027-02-K", monat: "2027-02", mandantId: "m1",
      positionen: [
        { text: "Grundgebühr Basis", menge: "", einzel: "89,00 €", betrag: "89,00 €" },
        { text: "Branchenpaket Klinik", menge: "", einzel: "149,00 €", betrag: "149,00 €", paketId: "klinik" },
      ],
      netto: 238, steuersatz: 19, steuer: 45.22, brutto: 283.22,
    };
    expect(rechnungenPruefen([rgKlinikFeb], [], {
      mandanten: [mK], heute: "2027-02-28", jetzt: JETZT_ISO, freigaben: FREI_Z5, liste: LISTE_Z5,
    }).fehler?.code).toBe(RECHNUNG_CODE.PAKET);

    // Fall B: pflege wird gekündigt, klinik bleibt aktiv -> 238 € vorher und nachher
    const rP = buchungRechnen(m, { bereich: "paket", zu: "pflege", aktion: "abbestellen" }, kZ5());
    expect(rP.ok).toBe(true);
    expect(rP).toMatchObject({ ab: "2027-02", preisAlt: 238, preisNeu: 238 });
    const mP = { ...m, ...rP.felder };
    expect(monatsRechnung(mP, "2027-01", HEUTE, { freigaben: FREI_Z5, registry: LISTE_Z5 }).gesamt).toBe(238);
    expect(monatsRechnung(mP, "2027-02", HEUTE, { freigaben: FREI_Z5, registry: LISTE_Z5 }).gesamt).toBe(238);
  });

  it("Pilotverträge bleiben unberührt; keine automatische Umwandlung in kostenpflichtig", () => {
    const mPilot = mandant({
      pakete: ["industrie"],
      paketZustimmungen: [zust("industrie")],
      preisgestaltung: { pilot: { seit: "2027-01-01", von: "Betreiber", grund: "Pilot" } },
    });
    expect(buchungRechnen(mPilot, { bereich: "paket", zu: "industrie", aktion: "abbestellen" }, kProd()).code).toBe("BETREIBERFREIGABE");
    expect(monatsRechnung(mPilot, "2027-01", HEUTE).gesamt).toBe(89);
    expect(monatsRechnung(mPilot, "2027-02", HEUTE).gesamt).toBe(89);
  });
});

describe("Direkter PUT / Prototyp-Pollution / Serverregel für paketKuendigungen", () => {
  const WIRT = "127.0.0.1:3000";
  const RAUM = "w26-put";
  let wurzel, laden, daten, B, TB, TL, nr = 0;

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w26-put-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-w26-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    daten = (await import("../server/funktionen/daten.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(JETZT_ISO));

    await B.bestandSchreiben(laden(), RAUM, dbMit(mandant({
      pakete: ["industrie"], paketZustimmungen: [zust("industrie")],
    })), { durch: "Pruefung" });

    const codeB = "W26B-0001-0001";
    await kontoSchreiben(laden(), ablageSchluessel(codeB), {
      name: "BE", bestand: RAUM, rolle: "betreiber", person: null, betrieb: 0, mandantId: null, angelegt: "2026-01-01T00:00:00.000Z",
    });
    const codeL = "W26L-0001-0001";
    await kontoSchreiben(laden(), ablageSchluessel(codeL), {
      name: "Leitung", bestand: RAUM, rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", angelegt: "2026-01-01T00:00:00.000Z",
    });
    TB = (await anfrage("/api/anmelden", { rumpf: { zugangscode: codeB } })).token;
    TL = (await anfrage("/api/anmelden", { rumpf: { zugangscode: codeL } })).token;
  }, 120000);

  afterAll(async () => {
    vi.useRealTimers();
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.88.1.${nr % 250}` };
    if (methode !== "GET") kopf["content-type"] = "application/json";
    if (token) kopf.authorization = `Bearer ${token}`;
    const res = await daten(new Request(`http://${WIRT}${pfad}`, {
      method: methode, headers: kopf, ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
    }), {});
    const roh = await res.text();
    let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
    return { status: res.status, roh, ...d };
  };
  const gespeichert = async () => (await B.bestandLesen(laden(), RAUM)).bestand.mandanten[0];
  const putAls = async (token, aendern) => {
    const g = await anfrage("/api/bestand", { methode: "GET", token });
    expect(g.status, g.roh).toBe(200);
    const b = JSON.parse(JSON.stringify(g.bestand));
    aendern(b.mandanten[0]);
    return anfrage("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
  };

  it("reine Prototyp-Pollution- und Formprüfungen", () => {
    const protoJson = JSON.parse('{"__proto__":{"bis":"2027-01","zum":"2027-02","von":"X","datum":"2027-01-15"}}');
    expect(paketKuendigungenFehler({ preisgestaltung: { paketKuendigungen: protoJson } }, null, HEUTE)).toMatch(/Unbekannte Paketkennung/);
    expect(paketKuendigung({ preisgestaltung: { paketKuendigungen: protoJson } }, "__proto__")).toBeNull();
    expect(paketKuendigungenNachServerregel({ paketKuendigungen: protoJson }, {}, ["industrie"], HEUTE)).toEqual({});
    const feldProto = JSON.parse('{"industrie":{"bis":"2027-01","zum":"2027-02","von":"X","datum":"2027-01-15","__proto__":{"x":1}}}');
    expect(paketKuendigungenFehler({ preisgestaltung: { paketKuendigungen: feldProto } }, null, HEUTE)).toMatch(/Jeder Eintrag/);
    expect(paketfelderGeprueft({ pakete: [], preisgestaltung: { paketKuendigungen: { industrie: { bis: "2027-01", zum: "2027-02", von: "X", datum: HEUTE } } } }, null, HEUTE).preisgestaltung).toEqual({});
  });

  it.each([
    ["Liste statt Objekt", []],
    ["unbekanntes Paket", { unbekannt: { bis: "2027-01", zum: "2027-02", von: "B", datum: HEUTE } }],
    ["kern", { kern: { bis: "2027-01", zum: "2027-02", von: "B", datum: HEUTE } }],
    ["zum <= bis", { industrie: { bis: "2027-02", zum: "2027-02", von: "B", datum: HEUTE } }],
    ["Monat ungültig", { industrie: { bis: "2027-13", zum: "2028-01", von: "B", datum: HEUTE } }],
    ["rückwirkend vor laufendem Monat", { industrie: { bis: "2026-12", zum: "2027-01", von: "B", datum: "2026-12-15" } }],
    ["datum nach bis", { industrie: { bis: "2027-01", zum: "2027-02", von: "B", datum: "2027-02-01" } }],
    ["von fehlt", { industrie: { bis: "2027-01", zum: "2027-02", von: "", datum: HEUTE } }],
    ["Extra-Feld", { industrie: { bis: "2027-01", zum: "2027-02", von: "B", datum: HEUTE, extra: 1 } }],
  ])("Betreiber-PUT weist ungültige paketKuendigungen ab (%s): 400 PREISGESTALTUNG_UNGUELTIG", async (_n, pk) => {
    const vorher = JSON.stringify((await gespeichert()).preisgestaltung);
    const res = await putAls(TB, (m) => { m.preisgestaltung = { ...(m.preisgestaltung || {}), paketKuendigungen: pk }; });
    expect(res.status, res.roh).toBe(400);
    expect(res.code).toBe("PREISGESTALTUNG_UNGUELTIG");
    expect(JSON.stringify((await gespeichert()).preisgestaltung)).toBe(vorher);
  });

  it("gültiger Betreiber-PUT speichert mit Servertag, Leitung kann nicht manipulieren, Paket-Entfernen bereinigt", async () => {
    const okPut = await putAls(TB, (m) => {
      m.preisgestaltung = { paketKuendigungen: { industrie: { bis: "2027-01", zum: "2027-02", von: "Betreiber", datum: "2027-01-01" } } };
    });
    expect(okPut.status, okPut.roh).toBe(200);
    expect((await gespeichert()).preisgestaltung.paketKuendigungen).toEqual({
      industrie: { bis: "2027-01", zum: "2027-02", von: "Betreiber", datum: HEUTE },
    });

    // Leitung darf preisgestaltung.paketKuendigungen nicht ändern
    const lPut = await putAls(TL, (m) => {
      m.preisgestaltung = {};
    });
    expect(lPut.status, lPut.roh).toBe(200);
    expect((await gespeichert()).preisgestaltung.paketKuendigungen).toEqual({
      industrie: { bis: "2027-01", zum: "2027-02", von: "Betreiber", datum: HEUTE },
    });

    // Entfernt Betreiber das Paket aus m.pakete, wird paketKuendigungen automatisch bereinigt
    const wegPut = await putAls(TB, (m) => { m.pakete = []; });
    expect(wegPut.status, wegPut.roh).toBe(200);
    expect(Object.hasOwn((await gespeichert()).preisgestaltung, "paketKuendigungen")).toBe(false);
  });
});
