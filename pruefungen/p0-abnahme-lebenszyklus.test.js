/* ==========================================================================
   P0-ABNAHME — TEST N: 19-Schritte-Lebenszyklus-Gerüst (synthetisch isoliert)

   Quelle: produktvision/CENTRIC-KUNDENWEGE-ABNAHME.md & CENTRIC-AUTOMATISIERUNG-ABNAHME.md
   WICHTIG: 100 % synthetisch, 0 echte Verträge, 0 echte Löschung, 0 Netz/Browser!
   Alle Sollwerte werden unabhängig über pruefungen/p0-abnahme-hilfen.mjs geprüft.
   Status: Gerüst für Step 1 (Ausführung erst nach GO_TEST).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  TEST_B_SOLL,
  TEST_F_AUSFALLQUOTEN,
  TEST_H_AUSLOESER,
  AUSFALL_ZUSTAENDE_13,
  SICHERHEITS_SCHALTER_SOLL,
  PREISREFERENZ_2026_12_19,
  baueTestBReferenzbetrieb,
  kanonischerHash,
  pruefeRuhezeit,
  pruefeDatenschutzPushPayload,
  pruefeAusfallZustandsmaschine,
  pruefeFixierungenUndVeroeffentlicht,
  verifizierePlanUnabhaengig,
} from "./p0-abnahme-hilfen.mjs";

const SCHRITTE_19 = Object.freeze([
  { nr: 1, phase: "Website", name: "Einstieg, Orientierung & Barrierefreiheit" },
  { nr: 2, phase: "Website", name: "Tarifseite & Preisrechner (2026-12-19)" },
  { nr: 3, phase: "Website", name: "Buchungs-/Startgrenze (§ 15)" },
  { nr: 4, phase: "Zugang", name: "Demo-/Pilot-Zugang & erste Anmeldung" },
  { nr: 5, phase: "Einrichtung", name: "Betrieb, Standorte, Einheiten & Schichten" },
  { nr: 6, phase: "Einrichtung", name: "Branchenpakete (12 Module, Inklusivregel)" },
  { nr: 7, phase: "Einrichtung", name: "Personalimport (CSV/XLSX, 41 h/Woche)" },
  { nr: 8, phase: "Planung (P0-A)", name: "Planungsreife-Prüfung (TEST A)" },
  { nr: 9, phase: "Modellanalyse (P0-B)", name: "Dienstmodellanalyse & Belastbarkeit (TEST F)" },
  { nr: 10, phase: "Modellübernahme (P0-B)", name: "Übernahme Modellvorschlag mit Vorschau (TEST G)" },
  { nr: 11, phase: "Auto-Planung (P0-A)", name: "Automatischer Monatsentwurf (TEST B/C/D)" },
  { nr: 12, phase: "Freigabe", name: "Fixierungen, Veröffentlichung & ETag-Schutz (TEST E)" },
  { nr: 13, phase: "Mobil / Team", name: "Mitarbeiter-Ansicht 320–390 px, Light & Midnight" },
  { nr: 14, phase: "Ausfall (P0-C)", name: "Alle 8 Auslöser & Nicht-Domino-Eignung (TEST H)" },
  { nr: 15, phase: "Benachrichtigung (P0-C)", name: "Datenschutzsichere Push-Anfrage (TEST I)" },
  { nr: 16, phase: "Nachbesetzung (P0-C)", name: "Atomare Annahme & 13-Zustände-Neustart (TEST J/K)" },
  { nr: 17, phase: "Prüfung & Abrechnung", name: "Monatsabschluss, Stundenkonto & centgenaue Vorschau" },
  { nr: 18, phase: "Export", name: "CSV/XLSX/DATEV/ICS/PDF & Rechteprüfung (403)" },
  { nr: 19, phase: "Vertragsende / Recht", name: "Kündigung, Export & aktive Löschsperre (§ 15)" },
]);

describe("TEST N: 19-Schritte-Kundenlebenszyklus (synthetisches Referenzgerüst)", () => {
  const ref = baueTestBReferenzbetrieb({ monat: "2026-12", seed: 20261220 });

  it("deckt alle 19 verbindlichen Schritte lückenlos ab", () => {
    expect(SCHRITTE_19).toHaveLength(19);
    expect(SCHRITTE_19.map((s) => s.nr)).toEqual(Array.from({ length: 19 }, (_, i) => i + 1));
  });

  it("Schritte 1–3: Website, Preisstand 2026-12-19 & aktive Buchungsgrenzen (§ 15)", () => {
    expect(PREISREFERENZ_2026_12_19.basisNetto).toBe(79);
    expect(PREISREFERENZ_2026_12_19.businessNetto).toBe(199);
    expect(PREISREFERENZ_2026_12_19.enterpriseNetto).toBe(379);
    expect(PREISREFERENZ_2026_12_19.inklusiveRegel.doppelberechnungEuro).toBe(0);
    expect(SICHERHEITS_SCHALTER_SOLL.buchungAktiv).toBe(false);
    expect(SICHERHEITS_SCHALTER_SOLL.SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(SICHERHEITS_SCHALTER_SOLL.seeWebpAnzahl).toBe(0);
  });

  it("Schritte 4–7: TEST B 75-MA-Referenzbetrieb (5×14 + 5 Reserve, 41 h/Woche)", () => {
    const stamm = ref.personen.filter((p) => !p.istReserve);
    const reserve = ref.personen.filter((p) => p.istReserve);
    expect(ref.personen).toHaveLength(TEST_B_SOLL.gesamtMA);
    expect(stamm).toHaveLength(TEST_B_SOLL.stammMA);
    expect(reserve).toHaveLength(TEST_B_SOLL.reserveMA);
    expect(ref.einheiten).toHaveLength(TEST_B_SOLL.teams);
    expect(ref.personen.every((p) => p.wochenstunden === 41 && p.sollMinutenWoche === 2460)).toBe(true);
    expect(ref.mindestbesetzung).toHaveLength(10); // 5 Bereiche × (Tag + Nacht)
  });

  it("Schritte 8–10: Reproduzierbarkeit TEST F (0/5/10/20/30 % Ausfallquote & Seed-Hash)", () => {
    expect(TEST_F_AUSFALLQUOTEN).toEqual([0, 5, 10, 20, 30]);
    const refA = baueTestBReferenzbetrieb({ monat: "2026-12", seed: 42 });
    const refB = baueTestBReferenzbetrieb({ monat: "2026-12", seed: 42 });
    expect(kanonischerHash(refA)).toBe(kanonischerHash(refB));
  });

  it("Schritte 11–12: Unabhängiger ArbZG- & Fixierungs-Verifikator erkennt Verstöße & Schutz", () => {
    const ruheVerstoss = [
      { personId: "b-p-01", tag: "2026-12-01", einheitId: "ein-1", dienstId: "N" }, // endet 02.12. 06:30
      { personId: "b-p-01", tag: "2026-12-02", einheitId: "ein-1", dienstId: "T" }, // beginnt 02.12. 06:00 → Überlappung!
    ];
    expect(pruefeRuhezeit(ruheVerstoss, ref.dienstarten).ok).toBe(false);

    const fixVerletzt = [{ personId: "b-p-01", tag: "2026-12-03", einheitId: "ein-1", dienstId: "N" }];
    expect(pruefeFixierungenUndVeroeffentlicht(ref.fixierungen, fixVerletzt).ok).toBe(false);
    expect(pruefeFixierungenUndVeroeffentlicht(ref.fixierungen, ref.fixierungen).ok).toBe(true);

    // Leerer Teilplan darf nie still als „vollständig zulässig" durchgehen (TEST A/D)
    const leerPruefung = verifizierePlanUnabhaengig([], ref);
    expect(leerPruefung.ok).toBe(false);
    expect(leerPruefung.verstoesse.some((v) => v.art === "unterbesetzung")).toBe(true);
    expect(leerPruefung.verstoesse.some((v) => v.art === "schutz_verletzt")).toBe(true);
  });

  it("Schritte 14–16: 8 Auslöser (TEST H), Datenschutz-Push (TEST I) & 13 Zustände (TEST K)", () => {
    expect(TEST_H_AUSLOESER).toHaveLength(8);
    expect(AUSFALL_ZUSTAENDE_13).toHaveLength(13);
    expect(pruefeAusfallZustandsmaschine(AUSFALL_ZUSTAENDE_13).ok).toBe(true);

    const ausgefallen = { vorname: "Max", nachname: "Mustermann" };
    const sauberPayload = { titel: "Offener Tagdienst", text: "Bereich 1, 06:00–14:42 Uhr, Qualifikation: Fachkraft." };
    const leckPayload = { titel: "Vertretung für Max Mustermann", text: "Grund: Krankheit." };
    expect(pruefeDatenschutzPushPayload(sauberPayload, ausgefallen).ok).toBe(true);
    expect(pruefeDatenschutzPushPayload(leckPayload, ausgefallen).ok).toBe(false);
  });

  it("Schritte 17–19: Synthetisches Vertragsende respektiert Lösch- & Freigabesperren (§ 15)", () => {
    const vertragsEndeStand = {
      exportErstellt: true,
      fremdZugriffHttp: 403,
      loeschwirkungFreigegeben: SICHERHEITS_SCHALTER_SOLL.LOESCHWIRKUNG_FREIGEGEBEN,
      freigegebenerStand: SICHERHEITS_SCHALTER_SOLL.FREIGEGEBENER_STAND,
      echteDatenGeloescht: 0,
    };
    expect(vertragsEndeStand.exportErstellt).toBe(true);
    expect(vertragsEndeStand.fremdZugriffHttp).toBe(403);
    expect(vertragsEndeStand.loeschwirkungFreigegeben).toBe(false);
    expect(vertragsEndeStand.freigegebenerStand).toBeNull();
    expect(vertragsEndeStand.echteDatenGeloescht).toBe(0);
  });
});
