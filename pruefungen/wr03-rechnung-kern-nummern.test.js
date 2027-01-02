import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  AKTUELLE_PREISVERSION,
  preisversion,
  preisRechnen,
  zuCent,
} from "../server/lib/preise.mjs";
import {
  ABRECHNUNG_PREIS_FEHLERCODES,
  anteilHalfUpCent,
  berechnungErstellen,
  berechnungSiegelPruefen,
  bigIntCentZuEuroText,
  kalenderTagInZeitzone,
  prozentRabattHalfUpCent,
  rabatteAnwenden,
  sha256Kanonisch,
  sichereCentZahl,
  tageImMonat,
} from "../server/lib/abrechnung/preis-rabatt-berechnung.mjs";
import {
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN,
  RECHNUNG_ERSTELLUNG_FEHLERCODES,
  rechnungErstellen,
  rechnungLesen,
  rechnungSiegelPruefen,
  rechnungSpeichernUnveraenderlich,
  ustBetraegeBerechnen,
  zaehlerStandLesen,
} from "../server/lib/abrechnung/rechnung-erstellung.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WURZEL = path.resolve(__dirname, "..");

/** Erstellt einen asynchronen In-Memory-Store mit echtem atomarem `setJSONWennNeu` und Zugriffsprotokoll. */
function erstelleSpeicher({ verzoegeMs = 0 } = {}) {
  const daten = new Map();
  const leseLog = [];
  const schreibLog = [];
  const pause = async () => {
    if (verzoegeMs > 0) {
      await Promise.resolve();
    }
  };
  return {
    daten,
    leseLog,
    schreibLog,
    async get(schluessel, opts) {
      leseLog.push(schluessel);
      await pause();
      if (!daten.has(schluessel)) return null;
      const roh = daten.get(schluessel);
      return opts && opts.type === "json" ? JSON.parse(roh) : roh;
    },
    async setJSON(schluessel, wert) {
      schreibLog.push(schluessel);
      await pause();
      daten.set(schluessel, JSON.stringify(wert));
    },
    async setJSONWennNeu(schluessel, wert) {
      schreibLog.push(schluessel);
      await pause();
      if (daten.has(schluessel)) return false;
      daten.set(schluessel, JSON.stringify(wert));
      return true;
    },
    /** Test-Hilfsmethode für gezielte Manipulationssimulation im Speicher. */
    _rohUeberschreiben(schluessel, wert) {
      daten.set(schluessel, JSON.stringify(wert));
    },
  };
}

const BASIS_BETREIBER = Object.freeze({
  firma: "CENTRIC Musterbetrieb GmbH",
  anschrift: "Musterstrasse 10, 10115 Berlin",
  ustId: "DE298765432",
  kleinunternehmer: false,
});

describe("WR-03: Preis- und Rabattberechnung (W-R04 + W-R05)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T10:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("rechnet BigInt-HALF-UP exakt für gerade/ungerade Nenner und erkennt Überläufe", () => {
    expect(anteilHalfUpCent(1n, 1n, 2n)).toBe(1n);
    expect(anteilHalfUpCent(1n, 15n, 31n)).toBe(0n);
    expect(anteilHalfUpCent(1n, 16n, 31n)).toBe(1n);
    expect(anteilHalfUpCent(-1n, 1n, 2n)).toBe(-1n);
    expect(anteilHalfUpCent(9999n, 16n, 31n)).toBe(5161n);
    expect(prozentRabattHalfUpCent(10001n, 10)).toBe(1000n);
    expect(prozentRabattHalfUpCent(10005n, 10)).toBe(1001n);
    expect(bigIntCentZuEuroText(123456n)).toBe("1234.56");
    expect(bigIntCentZuEuroText(-5n)).toBe("-0.05");

    const zuGross = BigInt(Number.MAX_SAFE_INTEGER) + 1n;
    expect(() => sichereCentZahl(zuGross, "test")).toThrowError(
      expect.objectContaining({ code: ABRECHNUNG_PREIS_FEHLERCODES.BETRAG_UEBERLAUF }),
    );
    expect(() => sichereCentZahl(-zuGross, "test")).toThrowError(
      expect.objectContaining({ code: ABRECHNUNG_PREIS_FEHLERCODES.BETRAG_UEBERLAUF }),
    );
  });

  it("behandelt Schaltjahre und Europe/Berlin-Zeitstempel exakt (Sommer-/Winterzeit)", () => {
    expect(tageImMonat("2024-02")).toBe(29);
    expect(tageImMonat("2026-02")).toBe(28);
    expect(tageImMonat("2028-02")).toBe(29);
    expect(kalenderTagInZeitzone("2026-10-31T23:30:00.000Z", "Europe/Berlin")).toBe("2026-11-01");
    expect(kalenderTagInZeitzone("2026-10-31T23:30:00.000Z", "UTC")).toBe("2026-10-31");
    expect(kalenderTagInZeitzone("2026-06-14T22:15:00.000Z", "Europe/Berlin")).toBe("2026-06-15");
  });

  it("berechnet untermonatige Tarif- und Mengenwechsel exakt anteilig ohne Rundungsdrift", () => {
    const v = preisversion(AKTUELLE_PREISVERSION);
    const basisRef = preisRechnen(AKTUELLE_PREISVERSION, { tarif: "basis", planer: 1 });
    const proRef = preisRechnen(AKTUELLE_PREISVERSION, { tarif: "pro", planer: 3 });

    const snap = berechnungErstellen({
      abrechnungsMonat: "2026-12",
      stichtag: "2026-12-15",
      preisversion: AKTUELLE_PREISVERSION,
      segmente: [
        { von: "2026-12-01", bis: "2026-12-14", tarif: "basis", planer: 1, beschreibung: "Basis vor Wechsel" },
        { von: "2026-12-15", bis: "2026-12-31", tarif: "pro", planer: 3, beschreibung: "Pro nach Wechsel" },
      ],
      einmalPositionen: [
        { text: "Einmalige Datenuebernahme", einzelCent: 25000, menge: 1, art: "migration" },
      ],
    });

    const erwartetSeg1 = basisRef.posten.reduce((s, p) => s + Number(anteilHalfUpCent(zuCent(p.betrag), 14, 31)), 0);
    const erwartetSeg2 = proRef.posten.reduce((s, p) => s + Number(anteilHalfUpCent(zuCent(p.betrag), 17, 31)), 0);
    expect(snap.tageImMonat).toBe(31);
    expect(snap.segmente.map((s) => s.aktiveTage)).toEqual([14, 17]);
    expect(snap.nettoCent).toBe(erwartetSeg1 + erwartetSeg2 + 25000);
    // Einmalpositionen dürfen niemals pro-rata gekürzt werden.
    const migrationPos = snap.positionen.find((p) => p.art === "migration");
    expect(migrationPos.einmalig).toBe(true);
    expect(migrationPos.betragCent).toBe(25000);
    expect(migrationPos.anteilZaehler).toBe(31);
    expect(migrationPos.anteilNenner).toBe(31);
    // Katalog-Check: Rabattfähigkeit stammt aus preise.mjs
    expect(v.rabatte.gilt).toContain("grund");
    expect(berechnungSiegelPruefen(snap).gueltig).toBe(true);
    expect(Object.isFrozen(snap)).toBe(true);
    expect(Object.isFrozen(snap.positionen)).toBe(true);
    expect(Object.isFrozen(snap.rabattHistorie)).toBe(true);
  });

  it("weist überlappende untermonatige Segmente fail-closed ab", () => {
    expect(() => berechnungErstellen({
      abrechnungsMonat: "2026-12",
      preisversion: AKTUELLE_PREISVERSION,
      segmente: [
        { von: "2026-12-01", bis: "2026-12-15", tarif: "basis", planer: 1 },
        { von: "2026-12-15", bis: "2026-12-31", tarif: "pro", planer: 2 },
      ],
    })).toThrowError(expect.objectContaining({ code: ABRECHNUNG_PREIS_FEHLERCODES.SEGMENT_KONFLIKT }));
  });

  it("erzwingt Rabattreihenfolge, keine Standard-Kumulation, KI-/Einmal-Ausschluss, Ablauf und 0-Cent-Untergrenze", () => {
    const erg = rabatteAnwenden({
      rabattfaehigBasisCent: 10000,
      nichtRabattfaehigBasisCent: 5000,
      stichtag: "2026-12-15",
      verwendeteEinmalRabatte: ["einmal-alt"],
      rabatte: [
        { id: "std-jahr", grund: "Jahresvorauszahlung", art: "prozent", kategorie: "standard", prozent: 10 },
        { id: "std-pilot", grund: "Pilotfolge", art: "prozent", kategorie: "standard", prozent: 20, dauer: "befristet", gueltigBis: "2027-06-30" },
        { id: "ind-proz", grund: "Sondervereinbarung 10%", art: "prozent", kategorie: "individuell", prozent: 10, dauer: "dauerhaft" },
        { id: "ind-abgelaufen", grund: "Alte Aktion", art: "prozent", kategorie: "individuell", prozent: 50, dauer: "befristet", gueltigBis: "2026-11-30" },
        { id: "einmal-alt", grund: "Schon verbraucht", art: "festbetrag_cent", betragCent: 999, dauer: "einmalig" },
        { id: "einmal-neu", grund: "Startgutschrift", art: "festbetrag_cent", betragCent: 1200, dauer: "einmalig" },
      ],
    });

    // Standard: nur 20 % (10000 -> 8000; 10 % verdrängt)
    // Individuell %: 10 % auf 8000 -> 7200
    // Festbetrag: 1200 -> 6000
    // Nicht-rabattfähig (KI/Einmal): 5000 unverändert -> Gesamt 11000
    expect(erg.rabattfaehigRestCent).toBe(6000);
    expect(erg.nichtRabattfaehigRestCent).toBe(5000);
    expect(erg.rabattAbzugCent).toBe(4000);
    expect(erg.nettoCent).toBe(11000);
    expect(erg.rabattHistorie.find((h) => h.id === "std-pilot").status).toBe("angewendet");
    expect(erg.rabattHistorie.find((h) => h.id === "std-jahr").status).toBe("verdraengt_durch_hoeheren_standardrabatt");
    expect(erg.rabattHistorie.find((h) => h.id === "ind-abgelaufen").status).toBe("abgelaufen");
    expect(erg.rabattHistorie.find((h) => h.id === "einmal-alt").status).toBe("bereits_verwendet");
    expect(erg.rabattHistorie.find((h) => h.id === "einmal-neu").abzugCent).toBe(1200);

    // Untergrenze 0 Cent: Standard-Festbetrag schützt KI-Basis, ziel: "gesamt" deckelt sauber bei 0.
    const floorSchutz = rabatteAnwenden({
      rabattfaehigBasisCent: 2000,
      nichtRabattfaehigBasisCent: 5000,
      stichtag: "2026-12-15",
      rabatte: [{ id: "gross-fix", art: "festbetrag_cent", betragCent: 9000, dauer: "dauerhaft" }],
    });
    expect(floorSchutz.rabattfaehigRestCent).toBe(0);
    expect(floorSchutz.nichtRabattfaehigRestCent).toBe(5000);
    expect(floorSchutz.nettoCent).toBe(5000);

    const floorGesamt = rabatteAnwenden({
      rabattfaehigBasisCent: 2000,
      nichtRabattfaehigBasisCent: 5000,
      stichtag: "2026-12-15",
      rabatte: [{ id: "gutschein-gesamt", art: "festbetrag_cent", betragCent: 9000, dauer: "dauerhaft", ziel: "gesamt" }],
    });
    expect(floorGesamt.nettoCent).toBe(0);
    expect(floorGesamt.rabattAbzugCent).toBe(7000);

    // Ohne Stichtag werden befristete Rabatte fail-closed nicht angewendet.
    const ohneStichtag = rabatteAnwenden({
      rabattfaehigBasisCent: 10000,
      rabatte: [{ id: "befristet", art: "prozent", prozent: 15, dauer: "befristet", gueltigBis: "2027-01-31" }],
    });
    expect(ohneStichtag.nettoCent).toBe(10000);
    expect(ohneStichtag.rabattHistorie[0].status).toBe("stichtag_fehlt");
  });

  it("lässt KI- und Einmalposten bei integrierter Berechnung mit Jahres- vs. Pilotrabatt unangetastet", () => {
    const snap = berechnungErstellen({
      abrechnungsMonat: "2026-12",
      stichtag: "2026-12-15",
      preisversion: AKTUELLE_PREISVERSION,
      tarif: "pro",
      planer: 2,
      intelligence: "intelligence",
      creditPakete: 1,
      einmalig: [{ art: "einrichtung", text: "Persoenliche Einrichtung", betrag: 199 }],
      zahlweise: "jahr",
      pilotrabatt: { seit: "2026-12-01", nummer: 3 },
      rabatte: [{ id: "treue", grund: "Zusatz 5%", art: "prozent", prozent: 5, dauer: "befristet", gueltigBis: "2026-12-31" }],
    });

    const kiUndEinmal = snap.positionen.filter((p) => !p.rabattfaehig);
    const kiUndEinmalCent = kiUndEinmal.reduce((s, p) => s + p.betragCent, 0);
    expect(snap.nichtRabattfaehigBasisCent).toBe(kiUndEinmalCent);
    expect(kiUndEinmal.some((p) => p.art === "intelligence")).toBe(true);
    expect(kiUndEinmal.some((p) => p.art === "creditZusatzpaket")).toBe(true);
    expect(kiUndEinmal.some((p) => p.art === "einrichtung")).toBe(true);

    const pilotHist = snap.rabattHistorie.find((h) => h.id === "preismodell:pilot");
    const jahrHist = snap.rabattHistorie.find((h) => h.id === "preismodell:jahresvorauszahlung");
    expect(pilotHist.status).toBe("angewendet");
    expect(jahrHist.status).toBe("verdraengt_durch_hoeheren_standardrabatt");

    // Nur die rabattfähige Basis erhält -20 % (Pilot) und dann -5 % (Zusatz); KI & Einrichtung bleiben 100 % unverändert.
    const erwartetRabattBasis = snap.rabattfaehigBasisCent;
    const nachPilot = erwartetRabattBasis - Number(prozentRabattHalfUpCent(erwartetRabattBasis, 20));
    const nachTreue = nachPilot - Number(prozentRabattHalfUpCent(nachPilot, 5));
    expect(snap.nettoCent).toBe(nachTreue + kiUndEinmalCent);

    // Am Folgetag nach Ablauf von `treue` gilt nur noch Pilot (20 %).
    const nachAblauf = berechnungErstellen({
      abrechnungsMonat: "2026-12",
      stichtag: "2027-01-01",
      preisversion: AKTUELLE_PREISVERSION,
      tarif: "pro",
      planer: 2,
      intelligence: "intelligence",
      creditPakete: 1,
      einmalig: [{ art: "einrichtung", text: "Persoenliche Einrichtung", betrag: 199 }],
      zahlweise: "jahr",
      pilotrabatt: { seit: "2026-12-01", nummer: 3 },
      rabatte: [{ id: "treue", grund: "Zusatz 5%", art: "prozent", prozent: 5, dauer: "befristet", gueltigBis: "2026-12-31" }],
    });
    expect(nachAblauf.rabattHistorie.find((h) => h.id === "treue").status).toBe("abgelaufen");
    expect(nachAblauf.nettoCent).toBe(nachPilot + kiUndEinmalCent);

    // Pilot-Ablaufgrenze exakt inklusiv (Start 2026-12-01, 12 Monate -> 2027-11-30 aktiv, 2027-12-01 abgelaufen -> Jahresrabatt 10 % greift).
    const pilotLetzterTag = berechnungErstellen({
      abrechnungsMonat: "2027-11",
      stichtag: "2027-11-30",
      preisversion: AKTUELLE_PREISVERSION,
      tarif: "pro",
      planer: 2,
      zahlweise: "jahr",
      pilotrabatt: { seit: "2026-12-01", nummer: 3 },
    });
    expect(pilotLetzterTag.rabattHistorie.find((h) => h.id === "preismodell:pilot").gueltigBis).toBe("2027-11-30");
    expect(pilotLetzterTag.rabattHistorie.find((h) => h.id === "preismodell:pilot").status).toBe("angewendet");

    const pilotAbgelaufen = berechnungErstellen({
      abrechnungsMonat: "2027-12",
      stichtag: "2027-12-01",
      preisversion: AKTUELLE_PREISVERSION,
      tarif: "pro",
      planer: 2,
      zahlweise: "jahr",
      pilotrabatt: { seit: "2026-12-01", nummer: 3 },
    });
    expect(pilotAbgelaufen.rabattHistorie.find((h) => h.id === "preismodell:pilot")).toBeUndefined();
    expect(pilotAbgelaufen.rabattHistorie.find((h) => h.id === "preismodell:jahresvorauszahlung").status).toBe("angewendet");
  });

  it("bewahrt historische Preisversionen und Sonderpreise unveränderlich gegen spätere Änderungen", () => {
    const altEingabe = {
      abrechnungsMonat: "2026-12",
      stichtag: "2026-12-11",
      preisversion: "2026-12-11",
      tarif: "enterprise",
      planer: 5,
      pakete: ["pflege", "sicherheit"],
    };
    const altSnap = berechnungErstellen(altEingabe);
    const neuSnap = berechnungErstellen({
      ...altEingabe,
      preisversion: AKTUELLE_PREISVERSION,
      stichtag: "2026-12-24",
    });

    // Enterprise 2026-12-11 hat 1 Inklusivpaket, 2026-12-19/24 hat 2 Inklusivpakete -> historische Berechnung bleibt eigenständig.
    expect(altSnap.preisversionen).toEqual(["2026-12-11"]);
    expect(altSnap.nettoCent).toBeGreaterThan(0);
    expect(neuSnap.nettoCent).not.toBe(altSnap.nettoCent);

    const vorherJson = JSON.stringify(altSnap);
    altEingabe.pakete.push("klinik");
    altEingabe.preisversion = AKTUELLE_PREISVERSION;
    expect(JSON.stringify(altSnap)).toBe(vorherJson);
    expect(berechnungSiegelPruefen(altSnap).gueltig).toBe(true);

    // Sonderpreis ersetzt Grundtarif anteilig, erhält KI-Paket vollständig.
    const sonder = berechnungErstellen({
      abrechnungsMonat: "2026-12",
      stichtag: "2026-12-15",
      preisversion: AKTUELLE_PREISVERSION,
      segmente: [{
        von: "2026-12-01",
        bis: "2026-12-15",
        tarif: "pro",
        intelligence: "intelligence",
        sonderpreis: { bezeichnung: "Vereinbarter Sonderpreis", monatsBetragCent: 40000 },
      }],
    });
    const kiCent = sonder.positionen.filter((p) => p.art === "intelligence").reduce((s, p) => s + p.betragCent, 0);
    expect(sonder.nettoCent).toBe(Number(anteilHalfUpCent(40000, 15, 31)) + kiCent);
  });
});

describe("WR-03: Rechnungserstellung, Nummernkreise, Idempotenz & Unveränderlichkeit (W-R07 + W-R08)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T10:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("hält AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN geschlossen und trennt TEST-/ENTWURF- strikt von RE-", async () => {
    expect(AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN).toBe(false);
    const store = erstelleSpeicher();

    const liveVersuch = await rechnungErstellen(store, {
      modus: "produktiv",
      liveFreigabe: true, // darf harte Sperre niemals öffnen
      art: "monatlich",
      mandantId: "mandant-1",
      vertragId: "vertrag-1",
      abrechnungsMonat: "2026-12",
      ausstellungsDatum: "2026-12-15",
      ustSatz: 19,
      betreiber: BASIS_BETREIBER,
      mandantName: "Beispiel Pflege GmbH",
      mandantAnschrift: "Beispielweg 2, 20095 Hamburg",
      positionen: [{ text: "Monatsabo", einzelCent: 10000, mengeZahl: 1 }],
    });
    expect(liveVersuch.ok).toBe(false);
    expect(liveVersuch.code).toBe(RECHNUNG_ERSTELLUNG_FEHLERCODES.LIVE_GESPERRT);
    expect(store.leseLog).toHaveLength(0);
    expect(store.schreibLog).toHaveLength(0);

    const entwurf = await rechnungErstellen(store, {
      modus: "entwurf",
      art: "monatlich",
      mandantId: "mandant-1",
      vertragId: "vertrag-1",
      abrechnungsMonat: "2026-12",
      ausstellungsDatum: "2026-12-15",
      ustSatz: 19,
      betreiber: BASIS_BETREIBER,
      mandantName: "Beispiel Pflege GmbH",
      mandantAnschrift: "Beispielweg 2, 20095 Hamburg",
      positionen: [{ text: "Monatsabo", einzelCent: 10000, mengeZahl: 1 }],
    });
    const testRechnung = await rechnungErstellen(store, {
      modus: "test",
      art: "monatlich",
      mandantId: "mandant-1",
      vertragId: "vertrag-1",
      abrechnungsMonat: "2026-12",
      ausstellungsDatum: "2026-12-15",
      ustSatz: 19,
      betreiber: BASIS_BETREIBER,
      mandantName: "Beispiel Pflege GmbH",
      mandantAnschrift: "Beispielweg 2, 20095 Hamburg",
      positionen: [{ text: "Monatsabo", einzelCent: 10000, mengeZahl: 1 }],
    });

    expect(entwurf.ok).toBe(true);
    expect(entwurf.rechnung.nummer).toBe("ENTWURF-2026-000001");
    expect(testRechnung.ok).toBe(true);
    expect(testRechnung.rechnung.nummer).toBe("TEST-2026-000001");
    // Vor dem expliziten Lesetest darf kein RE-Zähler jemals gelesen oder geschrieben worden sein.
    expect(store.schreibLog.some((k) => k.includes(":RE:"))).toBe(false);
    expect(store.leseLog.some((k) => k.includes(":RE:"))).toBe(false);
    expect((await zaehlerStandLesen(store, { modus: "produktiv", jahr: 2026 })).lfd).toBe(0);
    expect(entwurf.ustgPruefung.ok).toBe(true);
    expect(testRechnung.ustgPruefung.ok).toBe(true);
  });

  it("berechnet Umsatzsteuer 19 %, 7 % und 0 % exakt (inkl. Kleinunternehmer § 19 & Überlaufschutz)", async () => {
    const store = erstelleSpeicher();

    const r19 = await rechnungErstellen(store, {
      modus: "test",
      art: "einmalig",
      mandantId: "m-ust",
      vertragId: "v-19",
      abrechnungsMonat: "2026-12",
      schluessel: "ust-19",
      ausstellungsDatum: "2026-12-15",
      ustSatz: 19,
      betreiber: BASIS_BETREIBER,
      mandantName: "Kunde A GmbH",
      mandantAnschrift: "Weg 1, 10115 Berlin",
      positionen: [{ text: "Einrichtung", einzelCent: 10005, mengeZahl: 1 }],
    });
    expect(r19.rechnung.steuerCent).toBe(1901);
    expect(r19.rechnung.bruttoCent).toBe(11906);
    expect(r19.ustgPruefung.ok).toBe(true);

    const r7 = await rechnungErstellen(store, {
      modus: "test",
      art: "einmalig",
      mandantId: "m-ust",
      vertragId: "v-7",
      abrechnungsMonat: "2026-12",
      schluessel: "ust-7",
      ausstellungsDatum: "2026-12-15",
      ustSatz: 7,
      betreiber: BASIS_BETREIBER,
      mandantName: "Kunde B GmbH",
      mandantAnschrift: "Weg 2, 10115 Berlin",
      positionen: [{ text: "Fachbuch", einzelCent: 10005, mengeZahl: 1 }],
    });
    expect(r7.rechnung.steuerCent).toBe(700);
    expect(r7.rechnung.bruttoCent).toBe(10705);
    expect(r7.ustgPruefung.ok).toBe(true);

    const r0 = await rechnungErstellen(store, {
      modus: "test",
      art: "einmalig",
      mandantId: "m-ust",
      vertragId: "v-0",
      abrechnungsMonat: "2026-12",
      schluessel: "ust-0",
      ausstellungsDatum: "2026-12-15",
      ustSatz: 0,
      betreiber: { ...BASIS_BETREIBER, kleinunternehmer: true },
      mandantName: "Kunde C GmbH",
      mandantAnschrift: "Weg 3, 10115 Berlin",
      positionen: [{ text: "Beratung", einzelCent: 10000, mengeZahl: 1 }],
    });
    expect(r0.rechnung.steuerCent).toBe(0);
    expect(r0.rechnung.bruttoCent).toBe(10000);
    expect(r0.rechnung.hinweise.some((h) => h.includes("§ 19 UStG"))).toBe(true);

    const rKleinFehler = await rechnungErstellen(store, {
      modus: "test",
      art: "einmalig",
      mandantId: "m-ust",
      vertragId: "v-0b",
      abrechnungsMonat: "2026-12",
      ausstellungsDatum: "2026-12-15",
      ustSatz: 19,
      betreiber: { ...BASIS_BETREIBER, kleinunternehmer: true },
      positionen: [{ text: "Beratung", einzelCent: 10000, mengeZahl: 1 }],
    });
    expect(rKleinFehler.ok).toBe(false);
    expect(rKleinFehler.code).toBe(RECHNUNG_ERSTELLUNG_FEHLERCODES.UST_SATZ_UNGUELTIG);

    const rSatzFehler = await rechnungErstellen(store, {
      modus: "test",
      art: "einmalig",
      mandantId: "m-ust",
      vertragId: "v-bad",
      abrechnungsMonat: "2026-12",
      ausstellungsDatum: "2026-12-15",
      ustSatz: 16,
      positionen: [{ text: "Test", einzelCent: 10000, mengeZahl: 1 }],
    });
    expect(rSatzFehler.ok).toBe(false);
    expect(rSatzFehler.code).toBe(RECHNUNG_ERSTELLUNG_FEHLERCODES.UST_SATZ_UNGUELTIG);

    expect(() => ustBetraegeBerechnen(BigInt(Number.MAX_SAFE_INTEGER), 19)).toThrowError(
      expect.objectContaining({ code: RECHNUNG_ERSTELLUNG_FEHLERCODES.BETRAG_UEBERLAUF }),
    );
  });

  it("nummeriert 25 gleichzeitige Aufrufe atomar ohne Lücken und ohne Duplikate", async () => {
    const store = erstelleSpeicher({ verzoegeMs: 1 });
    const ergebnisse = await Promise.all(
      Array.from({ length: 25 }, (_, i) => rechnungErstellen(store, {
        modus: "test",
        art: "monatlich",
        mandantId: `mandant-${i + 1}`,
        vertragId: `vertrag-${i + 1}`,
        abrechnungsMonat: "2026-12",
        ausstellungsDatum: "2026-12-15",
        zahlungszielTage: 14,
        ustSatz: 19,
        betreiber: BASIS_BETREIBER,
        mandantName: `Kunde ${i + 1}`,
        mandantAnschrift: "Strasse 1, 10115 Berlin",
        positionen: [{ text: "Monatsabo", einzelCent: 10000 + i, mengeZahl: 1 }],
      })),
    );

    expect(ergebnisse.every((e) => e.ok && !e.idempotent)).toBe(true);
    const nummern = ergebnisse.map((e) => e.rechnung.nummer).sort();
    const erwartet = Array.from({ length: 25 }, (_, i) => `TEST-2026-${String(i + 1).padStart(6, "0")}`);
    expect(nummern).toEqual(erwartet);
    expect(new Set(nummern).size).toBe(25);
    expect((await zaehlerStandLesen(store, { modus: "test", jahr: 2026 })).lfd).toBe(25);
    expect(ergebnisse[0].rechnung.faellig).toBe("2026-12-29");
  });

  it("schützt idempotent vor Doppelabrechnung (sequenziell, parallel & Konfliktfall) ohne Nummernverlust", async () => {
    const store = erstelleSpeicher({ verzoegeMs: 1 });
    const basisAuftrag = {
      modus: "test",
      art: "monatlich",
      mandantId: "mandant-dup",
      vertragId: "vertrag-dup",
      abrechnungsMonat: "2026-12",
      schluessel: "lauf-1",
      ausstellungsDatum: "2026-12-15",
      ustSatz: 19,
      betreiber: BASIS_BETREIBER,
      mandantName: "Duplikat GmbH",
      mandantAnschrift: "Platz 5, 10115 Berlin",
      positionen: [{ text: "Abo", einzelCent: 29900, mengeZahl: 1 }],
    };

    const parallel = await Promise.all(Array.from({ length: 8 }, () => rechnungErstellen(store, basisAuftrag)));
    expect(parallel.every((r) => r.ok)).toBe(true);
    expect(parallel.filter((r) => !r.idempotent)).toHaveLength(1);
    expect(parallel.filter((r) => r.idempotent)).toHaveLength(7);
    expect(new Set(parallel.map((r) => r.rechnung.nummer)).size).toBe(1);
    expect((await zaehlerStandLesen(store, { modus: "test", jahr: 2026 })).lfd).toBe(1);

    const konflikt = await rechnungErstellen(store, {
      ...basisAuftrag,
      positionen: [{ text: "Abo", einzelCent: 39900, mengeZahl: 1 }],
    });
    expect(konflikt.ok).toBe(false);
    expect(konflikt.code).toBe(RECHNUNG_ERSTELLUNG_FEHLERCODES.IDEMPOTENZ_KONFLIKT);
    expect((await zaehlerStandLesen(store, { modus: "test", jahr: 2026 })).lfd).toBe(1);

    const naechsterMonat = await rechnungErstellen(store, {
      ...basisAuftrag,
      abrechnungsMonat: "2027-01",
      ausstellungsDatum: "2027-01-01",
    });
    expect(naechsterMonat.ok).toBe(true);
    expect(naechsterMonat.idempotent).toBe(false);
    expect(naechsterMonat.rechnung.nummer).toBe("TEST-2027-000001");
  });

  it("erkennt Mutationen, Überschreibversuche, manipulierte Siegel und fehlendes setJSONWennNeu", async () => {
    const store = erstelleSpeicher();
    const preisSnap = berechnungErstellen({
      abrechnungsMonat: "2026-12",
      stichtag: "2026-12-15",
      preisversion: AKTUELLE_PREISVERSION,
      tarif: "pro",
      planer: 2,
      zahlweise: "jahr",
    });
    const erstellt = await rechnungErstellen(store, {
      modus: "test",
      art: "anteilig",
      mandantId: "m-siegel",
      vertragId: "v-siegel",
      abrechnungsMonat: "2026-12",
      ausstellungsDatum: "2026-12-15",
      ustSatz: 19,
      betreiber: BASIS_BETREIBER,
      mandantName: "Siegel GmbH",
      mandantAnschrift: "Allee 7, 10115 Berlin",
      preisBerechnung: preisSnap,
    });
    expect(erstellt.ok).toBe(true);
    expect(erstellt.ustgPruefung.ok).toBe(true);
    expect(rechnungSiegelPruefen(erstellt.rechnung).gueltig).toBe(true);

    // Tief eingefroren
    expect(() => {
      erstellt.rechnung.bruttoCent = 0;
    }).toThrow(TypeError);

    // Überschreiben im Store verboten
    const ueberschreib = await rechnungSpeichernUnveraenderlich(store, erstellt.rechnung);
    expect(ueberschreib.ok).toBe(false);
    expect(ueberschreib.code).toBe(RECHNUNG_ERSTELLUNG_FEHLERCODES.RECHNUNG_UNVERAENDERLICH);

    // Manipulation im Speicher fällt sofort über SHA-256-Siegel auf
    const gefaelscht = JSON.parse(JSON.stringify(erstellt.rechnung));
    gefaelscht.nettoCent = 1;
    store._rohUeberschreiben(`abrechnung:rechnung:${erstellt.rechnung.nummer}`, gefaelscht);
    const gelesen = await rechnungLesen(store, erstellt.rechnung.nummer);
    expect(gelesen.ok).toBe(false);
    expect(gelesen.code).toBe(RECHNUNG_ERSTELLUNG_FEHLERCODES.SIEGEL_UNGUELTIG);

    // Manipulierter Preisberechnungs-Snapshot wird vor Rechnungserstellung abgelehnt
    const manipSnap = JSON.parse(JSON.stringify(preisSnap));
    manipSnap.nettoCent = 1;
    const manipRechnung = await rechnungErstellen(store, {
      modus: "test",
      art: "monatlich",
      mandantId: "m-manip",
      vertragId: "v-manip",
      abrechnungsMonat: "2026-12",
      ausstellungsDatum: "2026-12-15",
      ustSatz: 19,
      preisBerechnung: manipSnap,
    });
    expect(manipRechnung.ok).toBe(false);
    expect(manipRechnung.code).toBe(RECHNUNG_ERSTELLUNG_FEHLERCODES.SIEGEL_UNGUELTIG);

    // Store ohne setJSONWennNeu -> fail-closed
    const kaputterStore = { async get() { return null; }, async setJSON() {} };
    const ohneCas = await rechnungErstellen(kaputterStore, {
      modus: "test",
      art: "monatlich",
      mandantId: "m-x",
      vertragId: "v-x",
      abrechnungsMonat: "2026-12",
      ausstellungsDatum: "2026-12-15",
      ustSatz: 19,
      positionen: [{ text: "Test", einzelCent: 100, mengeZahl: 1 }],
    });
    expect(ohneCas.ok).toBe(false);
    expect(ohneCas.code).toBe(RECHNUNG_ERSTELLUNG_FEHLERCODES.SPEICHER_UNGUELTIG);
  });

  it("erkennt abweichendes ausstellungsDatum als IDEMPOTENZ_KONFLIKT und lehnt negative Snapshot-Werte ab (P2-3)", async () => {
    const store = erstelleSpeicher();
    const auftrag = {
      modus: "test",
      art: "monatlich",
      mandantId: "m-datum",
      vertragId: "v-datum",
      abrechnungsMonat: "2026-12",
      schluessel: "datum-check",
      ausstellungsDatum: "2026-12-15",
      ustSatz: 19,
      positionen: [{ text: "Monatsabo", einzelCent: 10000, mengeZahl: 1 }],
    };
    const erst = await rechnungErstellen(store, auftrag);
    expect(erst.ok).toBe(true);
    const konfliktDatum = await rechnungErstellen(store, { ...auftrag, ausstellungsDatum: "2026-12-16" });
    expect(konfliktDatum.ok).toBe(false);
    expect(konfliktDatum.code).toBe(RECHNUNG_ERSTELLUNG_FEHLERCODES.IDEMPOTENZ_KONFLIKT);
    expect((await zaehlerStandLesen(store, { modus: "test", jahr: 2026 })).lfd).toBe(1);

    const basisSnap = berechnungErstellen({
      abrechnungsMonat: "2026-12",
      stichtag: "2026-12-15",
      preisversion: AKTUELLE_PREISVERSION,
      tarif: "basis",
      planer: 1,
    });
    const negPosOhneSiegel = JSON.parse(JSON.stringify(basisSnap));
    delete negPosOhneSiegel.snapshotSiegel;
    negPosOhneSiegel.positionen[0].betragCent = -100;
    negPosOhneSiegel.nettoCent = -100;
    const negPosSnap = { ...negPosOhneSiegel, snapshotSiegel: sha256Kanonisch(negPosOhneSiegel) };
    const negPosRes = await rechnungErstellen(store, {
      modus: "test",
      art: "monatlich",
      mandantId: "m-neg",
      vertragId: "v-neg-1",
      abrechnungsMonat: "2026-12",
      ausstellungsDatum: "2026-12-15",
      ustSatz: 19,
      preisBerechnung: negPosSnap,
    });
    expect(negPosRes.ok).toBe(false);
    expect(negPosRes.code).toBe(RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG);

    const negRabattOhneSiegel = JSON.parse(JSON.stringify(basisSnap));
    delete negRabattOhneSiegel.snapshotSiegel;
    negRabattOhneSiegel.rabattAbzugCent = -50;
    const negRabattSnap = { ...negRabattOhneSiegel, snapshotSiegel: sha256Kanonisch(negRabattOhneSiegel) };
    const negRabattRes = await rechnungErstellen(store, {
      modus: "test",
      art: "monatlich",
      mandantId: "m-neg",
      vertragId: "v-neg-2",
      abrechnungsMonat: "2026-12",
      ausstellungsDatum: "2026-12-15",
      ustSatz: 19,
      preisBerechnung: negRabattSnap,
    });
    expect(negRabattRes.ok).toBe(false);
    expect(negRabattRes.code).toBe(RECHNUNG_ERSTELLUNG_FEHLERCODES.EINGABE_UNGUELTIG);
    expect((await zaehlerStandLesen(store, { modus: "test", jahr: 2026 })).lfd).toBe(1);
  });

  it("unterdrückt Sonderpreis-Grundtarif bei aktiver oder nicht umgewandelter Testphase (P2-1)", () => {
    const aktivTest = berechnungErstellen({
      abrechnungsMonat: "2026-12",
      stichtag: "2026-12-10",
      preisversion: AKTUELLE_PREISVERSION,
      segmente: [{
        von: "2026-12-01",
        bis: "2026-12-31",
        tarif: "pro",
        intelligence: "intelligence",
        testphase: { modus: "regulaer", startDatum: "2026-12-01", stichtag: "2026-12-10" },
        sonderpreis: { bezeichnung: "Sonderpreis", monatsBetragCent: 40000 },
      }],
    });
    expect(aktivTest.positionen.some((p) => p.art === "grund")).toBe(false);
    expect(aktivTest.segmente[0].testphaseBlockiertGrund).toBe(true);
    const kiRef = preisRechnen(AKTUELLE_PREISVERSION, { tarif: "pro", intelligence: "intelligence" });
    const kiCent = zuCent(kiRef.posten.find((p) => p.art === "intelligence").betrag);
    expect(aktivTest.nettoCent).toBe(kiCent);

    const abgelaufenOhneUmwandlung = berechnungErstellen({
      abrechnungsMonat: "2026-12",
      stichtag: "2026-12-15",
      preisversion: AKTUELLE_PREISVERSION,
      segmente: [{
        von: "2026-12-01",
        bis: "2026-12-31",
        tarif: "pro",
        testphase: { modus: "regulaer", tagNr: 31, ausdruecklicheUmwandlung: false },
        sonderpreis: { bezeichnung: "Sonderpreis", monatsBetragCent: 40000 },
      }],
    });
    expect(abgelaufenOhneUmwandlung.positionen.some((p) => p.art === "grund")).toBe(false);
    expect(abgelaufenOhneUmwandlung.nettoCent).toBe(0);
    expect(abgelaufenOhneUmwandlung.segmente[0].testphaseBlockiertGrund).toBe(true);
  });

  it("begrenzt Standardrabatte strikt je Segment ohne Überschwappen bei untermonatigem Wechsel (P2-2)", () => {
    const proRef = preisRechnen(AKTUELLE_PREISVERSION, { tarif: "pro", planer: 2 });
    const seg1Basis = proRef.posten.reduce((s, p) => s + Number(anteilHalfUpCent(zuCent(p.betrag), 14, 31)), 0);
    const seg2Basis = proRef.posten.reduce((s, p) => s + Number(anteilHalfUpCent(zuCent(p.betrag), 17, 31)), 0);

    // Segment 1: Jahresvorauszahlung (10 %) -> nur Segment 1; Segment 2: monatlich -> 0 % Standardrabatt.
    const wechselJahrAufMonat = berechnungErstellen({
      abrechnungsMonat: "2026-12",
      stichtag: "2026-12-15",
      preisversion: AKTUELLE_PREISVERSION,
      segmente: [
        { von: "2026-12-01", bis: "2026-12-14", tarif: "pro", planer: 2, zahlweise: "jahr" },
        { von: "2026-12-15", bis: "2026-12-31", tarif: "pro", planer: 2, zahlweise: "monat" },
      ],
    });
    const seg1Abzug = Number(prozentRabattHalfUpCent(seg1Basis, 10));
    expect(wechselJahrAufMonat.zwischensummeCent).toBe(seg1Basis + seg2Basis);
    expect(wechselJahrAufMonat.rabattAbzugCent).toBe(seg1Abzug);
    expect(wechselJahrAufMonat.nettoCent).toBe((seg1Basis - seg1Abzug) + seg2Basis);
    expect(wechselJahrAufMonat.rabattHistorie).toHaveLength(1);
    expect(wechselJahrAufMonat.rabattHistorie[0].zeitraumVon).toBe("2026-12-01");
    expect(wechselJahrAufMonat.rabattHistorie[0].zeitraumBis).toBe("2026-12-14");

    // Segment 1: Pilot (20 %); Segment 2: Jahresvorauszahlung (10 %); danach Zusatz 5 % auf den kombinierten Rest.
    const wechselPilotAufJahr = berechnungErstellen({
      abrechnungsMonat: "2026-12",
      stichtag: "2026-12-15",
      preisversion: AKTUELLE_PREISVERSION,
      segmente: [
        { von: "2026-12-01", bis: "2026-12-14", tarif: "pro", planer: 2, zahlweise: "monat", pilotrabatt: { seit: "2026-12-01", nummer: 1 } },
        { von: "2026-12-15", bis: "2026-12-31", tarif: "pro", planer: 2, zahlweise: "jahr", pilotrabatt: null },
      ],
      rabatte: [{ id: "zusatz-5", art: "prozent", prozent: 5, dauer: "dauerhaft" }],
    });
    const pilotRest = seg1Basis - Number(prozentRabattHalfUpCent(seg1Basis, 20));
    const jahrRest = seg2Basis - Number(prozentRabattHalfUpCent(seg2Basis, 10));
    const kombiRest = pilotRest + jahrRest;
    const zusatzAbzug = Number(prozentRabattHalfUpCent(kombiRest, 5));
    expect(wechselPilotAufJahr.nettoCent).toBe(kombiRest - zusatzAbzug);
    expect(wechselPilotAufJahr.rabattHistorie.some((h) => h.id === "preismodell:pilot" && h.zeitraumBis === "2026-12-14")).toBe(true);
    expect(wechselPilotAufJahr.rabattHistorie.some((h) => h.id === "preismodell:jahresvorauszahlung" && h.zeitraumVon === "2026-12-15")).toBe(true);
  });

  it("bindet keine verbotene Zahlungsverzugs-Datei ein", () => {
    const verboten = ["zahlungs", "verzug.mjs"].join("");
    for (const rel of [
      "server/lib/abrechnung/preis-rabatt-berechnung.mjs",
      "server/lib/abrechnung/rechnung-erstellung.mjs",
    ]) {
      const inhalt = readFileSync(path.join(WURZEL, rel), "utf8");
      expect(inhalt.includes(verboten)).toBe(false);
    }
  });

  it("respektiert verwendeteEinmalRabatte auch für explizite Standardrabatte, rechnet Schaltjahr-Pro-rata (29 Tage) und trennt Jahreskreise 2026/2027", async () => {
    const erst = berechnungErstellen({
      abrechnungsMonat: "2028-02",
      stichtag: "2028-02-15",
      preisversion: AKTUELLE_PREISVERSION,
      segmente: [{ von: "2028-02-01", bis: "2028-02-15", tarif: "pro", planer: 2 }],
      rabatte: [{ id: "std-einmal-10", art: "prozent", kategorie: "standard", prozent: 10, dauer: "einmalig" }],
    });
    expect(erst.tageImMonat).toBe(29);
    expect(erst.rabattHistorie.find((h) => h.id === "std-einmal-10").status).toBe("angewendet");

    const erneut = berechnungErstellen({
      abrechnungsMonat: "2028-02",
      stichtag: "2028-02-15",
      preisversion: AKTUELLE_PREISVERSION,
      segmente: [{ von: "2028-02-01", bis: "2028-02-15", tarif: "pro", planer: 2 }],
      rabatte: [{ id: "std-einmal-10", art: "prozent", kategorie: "standard", prozent: 10, dauer: "einmalig" }],
      verwendeteEinmalRabatte: ["std-einmal-10"],
    });
    expect(erneut.rabattHistorie.find((h) => h.id === "std-einmal-10").status).toBe("bereits_verwendet");
    expect(erneut.rabattAbzugCent).toBe(0);

    const store = erstelleSpeicher();
    const r2026 = await rechnungErstellen(store, {
      modus: "test", art: "monatlich", mandantId: "m-j", vertragId: "v-j",
      abrechnungsMonat: "2026-12", ausstellungsDatum: "2026-12-31", ustSatz: 19,
      betreiber: BASIS_BETREIBER, mandantName: "Jahreswechsel GmbH", mandantAnschrift: "Weg 1, 10115 Berlin",
      positionen: [{ text: "Abo", einzelCent: 10000, mengeZahl: 1 }],
    });
    const r2027 = await rechnungErstellen(store, {
      modus: "test", art: "monatlich", mandantId: "m-j", vertragId: "v-j",
      abrechnungsMonat: "2027-01", ausstellungsDatum: "2027-01-01", ustSatz: 19,
      betreiber: BASIS_BETREIBER, mandantName: "Jahreswechsel GmbH", mandantAnschrift: "Weg 1, 10115 Berlin",
      positionen: [{ text: "Abo", einzelCent: 10000, mengeZahl: 1 }],
    });
    expect(r2026.rechnung.nummer).toBe("TEST-2026-000001");
    expect(r2027.rechnung.nummer).toBe("TEST-2027-000001");
    expect((await zaehlerStandLesen(store, { modus: "produktiv", jahr: 2026 })).lfd).toBe(0);
    expect((await zaehlerStandLesen(store, { modus: "produktiv", jahr: 2027 })).lfd).toBe(0);
  });
});
