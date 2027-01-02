/* ==========================================================================
   V12 (W12, W13, W15): Vertrags- und Abrechnungslogik mit synthetischen Daten, ohne Aktivierung.
   Geprüft werden Lücken neben den Modultests (w210, w215, rechnungsausgang-l4):
   der Abrechnungslauf der Oberfläche gegen die Serverregel, „enthaltene“ Paketpositionen, die vollständige
   Übergangsmatrix des Vertragsstatus und ein Vertragsdatensatz unter fremdem Schlüssel.
   Kein Versand, keine Zahlung, keine externen Dienste; nur Funktionen ohne Uhr und Ablage (Ablage als Attrappe).
   ========================================================================== */
// zeit-ok: Servertag und Stichtage werden übergeben; die Rechnungsmonate liegen in der Vergangenheit dieses Servertags.
import { describe, it, expect } from "vitest";
import { demobestand, baueRechnung } from "../src/lib/fachlogik.js";
import { rechnungenPruefen, RECHNUNG_CODE } from "../server/lib/rechnungsausgang.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { AKTUELLE_PREISVERSION, PREISVERSION_1219 } from "../server/lib/preise.mjs";
import { VERTRAG_STATUS, vertragAnlegen, statusWechseln, vertragPruefen } from "../server/lib/vertragsstatus.mjs";
import { vertragLesen, vertraegeAuflisten, vertragSchluessel } from "../server/lib/vertragsstatus-ablage.mjs";

const HEUTE = "2027-06-15";
const JETZT = "2027-06-15T10:00:00.000Z";
const roh = (x) => JSON.parse(JSON.stringify(x));   // wie über die Leitung
const code = (e) => ("fehler" in e ? e.fehler.code : "ok");

/* Woran man erkennt, dass die Vereinbarung in der Rechnung angekommen ist (sonst prüfte die Variante nichts). */
const MERKMAL = { jahresvorauszahlung: /Jahresvorauszahlung/, nachlass: /Vereinbarter Nachlass/, sonderpreis: /Rahmenvertrag/,
  zusatzleistungen: /Intelligence Plus[\s\S]*Zusatzcredits/, unterjaehrig: /Anteilig/ };

/* Synthetische Vereinbarungen je Betrieb des Demobestands. */
const ZU = { von: "Leitung (synthetisch)", datum: "2027-01-20" };
const VARIANTEN = {
  liste: {},
  jahresvorauszahlung: { preisversion: AKTUELLE_PREISVERSION, preisgestaltung: { jahresvorauszahlung: { ab: "2027-01-01" } } },
  nachlass: { rabattGrund: 0.123 },
  sonderpreis: { preisgestaltung: { sonderpreis: { betrag: 333.33, bezeichnung: "Rahmenvertrag (synthetisch)" } } },
  zusatzleistungen: { preisversion: PREISVERSION_1219, preisgestaltung: { intelligence: { tarif: "plus", ab: "2027-02", zustimmung: ZU,
    zusatzpakete: [{ monat: "2027-03", anzahl: 2, zustimmung: ZU }] } } },
  unterjaehrig: { seit: "2027-03-17", bis: "2027-04-09" },
  ohneAnschrift: { anschrift: undefined },
};

describe("V12 Abrechnungslauf: was die Oberfläche baut, nimmt die Serverregel an", () => {
  for (const [name, aenderung] of Object.entries(VARIANTEN)) {
    it(`${name}: Rechnungen für März und April, Serverfelder gesetzt, zweites Speichern unverändert, Storno möglich`, () => {
      const db = demobestand();
      db.mandanten = db.mandanten.map((m) => ({ ...m, ...aenderung }));
      const o = { mandanten: db.mandanten, heute: HEUTE, jetzt: JETZT };
      let gespeichert = [];
      for (const monat of ["2027-03", "2027-04"]) {
        const lauf = db.mandanten.map((m) => baueRechnung(db, m, monat));
        if (MERKMAL[name] && monat === "2027-03") expect(lauf[0].positionen.map((p) => p.text).join("\n")).toMatch(MERKMAL[name]);
        const e = rechnungenPruefen(roh([...lauf, ...gespeichert]), gespeichert, o);
        expect("fehler" in e ? e.fehler : "ok").toBe("ok");
        expect(e.neu).toBe(db.mandanten.length);
        gespeichert = e.rechnungen;
      }
      expect(gespeichert.map((r) => r.lfd).sort((a, b) => a - b)).toEqual(gespeichert.map((_, i) => i + 1));
      expect(new Set(gespeichert.map((r) => r.nummer)).size).toBe(gespeichert.length);
      expect(gespeichert.every((r) => r.datum === HEUTE && r.netto >= 0)).toBe(true);
      expect(rechnungenPruefen(roh(gespeichert), gespeichert, o)).toMatchObject({ neu: 0, geaendert: false });
      for (const r of gespeichert) {
        const { lfd: _l, erstellt: _e, ...ur } = r;
        const storno = { ...ur, nummer: `S-${r.lfd}`, art: "storno", bezug: r.nummer, netto: -r.netto, steuer: -r.steuer, brutto: -r.brutto };
        expect(code(rechnungenPruefen(roh([storno, ...gespeichert]), gespeichert, o)), r.nummer).toBe("ok");
      }
    });
  }
});

describe("V12 Paketposition „in der Stufe enthalten“ trägt keinen Betrag", () => {
  const liste = BRANCHENMODULE.map((m) => (m.pakete.includes("sicherheit")
    ? { ...m, status: "vorlaeufig", abnahme: { datum: "2026-12-01", nachweis: "synthetisch" }, ausnahmeUi: true } : m));
  const freigaben = { sicherheit: { stufe: "buchbar", datum: "2026-12-15", von: "Betreiber", nachweis: "synthetisch" } };
  /* Gebucht, aber ohne Zustimmung: es gibt keinen Abrechnungsgrund. */
  const betrieb = { id: "m1", name: "Testbetrieb (synthetisch)", status: "aktiv", pakete: ["sicherheit"] };
  const pruefe = (position) => code(rechnungenPruefen([{ nummer: "R-1", mandantId: "m1", monat: "2027-03",
    positionen: [{ text: "Branchenpaket Sicherheitsdienst", paketId: "sicherheit", frei: true, ...position }],
    netto: 79, steuersatz: 19, steuer: 15.01, brutto: 94.01 }], [], { mandanten: [betrieb], heute: HEUTE, jetzt: JETZT, liste, freigaben }));

  it("Nullbetrag in den üblichen Schreibweisen oder ohne Angabe: angenommen", () => {
    const eur = (0).toLocaleString("de-DE", { style: "currency", currency: "EUR" });
    for (const p of [{}, { einzel: "", betrag: "" }, { einzel: eur, betrag: eur }, { einzel: "0,00 €", betrag: "0" }])
      expect(pruefe(p), JSON.stringify(p)).toBe("ok");
  });
  it("Betrag an einer als enthalten markierten Position: abgewiesen (sonst Berechnung ohne Abrechnungsgrund)", () => {
    for (const p of [{ betrag: "79,00 €" }, { einzel: "79,00 €" }, { betrag: "0,50 €" }, { einzel: "0,00 €", betrag: "1.000,00 €" },
      { betrag: "siebzig Euro" }, { betrag: "７９ €" }])
      expect(pruefe(p), JSON.stringify(p)).toBe(RECHNUNG_CODE.PAKET);
  });
});

describe("V12 Vertragsstatus: vollständige Übergangsmatrix und Ablage", () => {
  const T = "2027-01-10";
  const schritt = (v, nach) => statusWechseln(v, { nach, am: T, heute: T, durch: "betreiber-synth",
    vertragsbeginn: "2027-01-01", vertragsendeAm: T, vermerk: "synthetische Prüfung" });
  const bis = (...weg) => weg.reduce((v, nach) => schritt(v, nach).vertrag,
    vertragAnlegen({ raum: "raum-synth", mandantId: "m1", heute: T, durch: "betreiber-synth" }).vertrag);
  const WEG = ["aktiv", "gekuendigt", "vertragsende", "abwicklung", "pruefung", "abgeschlossen"];
  const ERLAUBT = { testbetrieb: ["aktiv", "abwicklung"], aktiv: ["gekuendigt"], gekuendigt: ["aktiv", "vertragsende"],
    vertragsende: ["abwicklung"], abwicklung: ["pruefung"], pruefung: ["abgeschlossen"], abgeschlossen: [] };

  it("aus jedem Status gelingen genau die erlaubten Übergänge, jeder Folgestand ist unversehrt", () => {
    VERTRAG_STATUS.forEach((von, i) => {
      const v = bis(...WEG.slice(0, i));
      expect(v.status).toBe(von);
      const vorher = JSON.stringify(v);
      const gelungen = VERTRAG_STATUS.filter((nach) => {
        const r = schritt(v, nach);
        if (r.ok) expect(vertragPruefen(roh(r.vertrag))).toEqual({ ok: true });
        else expect(r.code).toBe("UEBERGANG");
        return r.ok;
      });
      expect([...gelungen].sort(), von).toEqual([...ERLAUBT[von]].sort());
      expect(JSON.stringify(v)).toBe(vorher);
    });
  });
  it("ein unversehrter Datensatz unter fremdem Schlüssel wird nicht als Vertrag dieses Betriebs gelesen", async () => {
    const fremd = bis("aktiv");
    const schluessel = vertragSchluessel("raum-synth", "m2");
    const store = { get: async () => roh(fremd), list: async () => ({ blobs: [{ key: schluessel }] }) };
    expect(await vertragLesen(store, "raum-synth", "m2")).toEqual({ ok: false, grund: "Kennung" });
    expect(await vertraegeAuflisten(store)).toEqual({ vertraege: [], unlesbar: 1 });
  });
});
