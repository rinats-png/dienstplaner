/* ==========================================================================
   M22 W2-Core — Intelligente Tarifempfehlung (§ 9 + § 10 + § 11 D-07)

   Prüft:
   - Pflichtfall 45 MA / 2 Standorte / 2 Planer → Basis + Zusatzstandort (138 €) schlägt Business (249 €)
   - Planer-Zählung inkl. 1. Betriebsleitung kostenlos (15+1 = Standard, >=16 = Individual)
   - Enterprise (2 inkl.) & Corporate (3 inkl.) Inklusivverrechnung ohne Doppelberechnung
   - Branchenzuordnung (inkl. ambulante_pflege im 49-€-Segment mit Status „geplant“)
   - § 11 D-07: Pilot 60 Tage frei vs. regulär 30 Tage nur Grundtarif frei
   - Nicht kumulierbare Rabatte (10 % Jahr vs. 20 % Pilot), Individual ohne Rabattzeile
   - > 500 MA → Individual ab 1.299 € ohne geheime Staffeln
   - Override-Wirkung & Sicherheits-/Mandantengrenzen (keineAutoBuchung: true, buchungAktiv: false)
   - SSR-Render-Smoke & Crystal-1.5-Wächter (0 Hex-Farbliterale, 0 Inline-borderRadius-Literale)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  PLANER_SCHWELLE_INDIVIDUAL,
  TESTPHASE_PILOT_TAGE,
  TESTPHASE_REGULAER_TAGE,
  brancheZuPaket,
  tarifEmpfehlen,
} from "../server/lib/tarifempfehlung.mjs";
import { TarifempfehlungKarte } from "../src/komponenten/tarifempfehlung-karte.jsx";
import { AKTUELLE_PREISVERSION, PREISVERSION_2027 } from "../server/lib/preise.mjs";

const WURZEL = resolve(import.meta.dirname, "..");

describe("M22 W2-Core Tarifempfehlung — Engine", () => {
  it("Pflichtfall 45 MA / 2 Standorte / 2 Planer: Basis + 1 Zusatzstandort (138 €) schlägt Business (249 €)", () => {
    const res = tarifEmpfehlen({
      mitarbeiter: 45,
      standorte: 2,
      planer: 2,
    });
    expect(res.preisversion).toBe(PREISVERSION_2027);
    expect(res.preisversion).toBe(AKTUELLE_PREISVERSION);
    expect(res.keineAutoBuchung).toBe(true);
    expect(res.buchungAktiv).toBe(false);
    expect(res.autoTarifumstellung).toBe(false);
    expect(res.empfehlung.grundtarif).toBe("basis");
    expect(res.empfehlung.monatNetto).toBe(138);
    expect(res.empfehlung.kontaktEmpfohlen).toBe(false);
    expect(res.empfehlung.erforderlicheZusatzleistungen).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ art: "standort", menge: 1, einzel: 49, betrag: 49 }),
      ]),
    );
    const proAlt = res.alternativen.find((a) => a.grundtarif === "pro");
    expect(proAlt).toBeDefined();
    expect(proAlt.monatNetto).toBe(249);
    expect(proAlt.ersparnisMonatNetto).toBe(111);
    expect(res.empfehlung.begruendung).toMatch(/Basis/i);
    expect(res.empfehlung.begruendung).toMatch(/138/);
    expect(res.empfehlung.begruendung).toMatch(/249/);
  });

  it("45 MA / 2 Standorte / 2 Planer mit Business-Funktion (belastungsanalyse) wählt Business (249 €)", () => {
    const res = tarifEmpfehlen({
      mitarbeiter: 45,
      standorte: 2,
      planer: 2,
      gewuenschteFunktionen: ["belastungsanalyse"],
    });
    expect(res.empfehlung.grundtarif).toBe("pro");
    expect(res.empfehlung.monatNetto).toBe(249);
    const basisAlt = res.alternativen.find((a) => a.grundtarif === "basis");
    expect(basisAlt.zulaessig).toBe(false);
  });

  it("15 Planer + 1. BL bleibt Standard; 16 gezählte Planer → Individual-Empfehlung", () => {
    const ok15 = tarifEmpfehlen({
      mitarbeiter: 100,
      standorte: 2,
      planer: 15,
      betriebsleitungen: 1,
    });
    expect(PLANER_SCHWELLE_INDIVIDUAL).toBe(16);
    expect(ok15.empfehlung.kennzahlen.gezaehltePlaner).toBe(15);
    expect(ok15.empfehlung.kontaktEmpfohlen).toBe(false);
    expect(ok15.empfehlung.grundtarif).not.toBe("individual");

    const ind16a = tarifEmpfehlen({
      mitarbeiter: 100,
      standorte: 2,
      planer: 16,
      betriebsleitungen: 1,
    });
    expect(ind16a.empfehlung.kennzahlen.gezaehltePlaner).toBe(16);
    expect(ind16a.empfehlung.grundtarif).toBe("individual");
    expect(ind16a.empfehlung.kontaktEmpfohlen).toBe(true);
    expect(ind16a.empfehlung.monatNetto).toBe(1299);
    expect(ind16a.empfehlung.abPreis).toBe(true);
    expect(ind16a.empfehlung.rabattJahr).toBe(0);
    expect(ind16a.empfehlung.jahrNetto).toBeNull();

    const ind16b = tarifEmpfehlen({
      mitarbeiter: 100,
      standorte: 2,
      planer: 15,
      betriebsleitungen: 2,
    });
    expect(ind16b.empfehlung.kennzahlen.zusatzBetriebsleitungen).toBe(1);
    expect(ind16b.empfehlung.kennzahlen.gezaehltePlaner).toBe(16);
    expect(ind16b.empfehlung.grundtarif).toBe("individual");
    expect(ind16b.empfehlung.kontaktEmpfohlen).toBe(true);
  });

  it("Enterprise (2 inkl.) & Corporate (3 inkl.): teuerste Pakete automatisch inklusiv, keine Doppelberechnung", () => {
    const ent = tarifEmpfehlen({
      mitarbeiter: 220,
      standorte: 4,
      planer: 6,
      branchenpakete: ["krankenhaus", "pflegeeinrichtungen", "pflege", "industrie"],
    });
    expect(ent.empfehlung.grundtarif).toBe("enterprise");
    const pflegeEintrag = ent.empfehlung.inklusivPakete.find((p) => p.id === "pflegeeinrichtungen");
    expect(pflegeEintrag.restbetrag).toBe(0);
    expect(pflegeEintrag.status).toMatch(/enthalten/i);
    expect(ent.empfehlung.inklusivPakete.filter((p) => p.id === "pflege")).toHaveLength(0);
    const klinikEintrag = ent.empfehlung.inklusivPakete.find((p) => p.id === "krankenhaus");
    expect(klinikEintrag).toMatchObject({ status: "angerechnet", anrechnung: 99, restbetrag: 50 });
    const indEintrag = ent.empfehlung.inklusivPakete.find((p) => p.id === "industrie");
    expect(indEintrag).toMatchObject({ status: "inklusive", anrechnung: 99, restbetrag: 0 });
    expect(ent.empfehlung.monatNetto).toBe(599 + 50);

    const corp = tarifEmpfehlen({
      mitarbeiter: 420,
      standorte: 6,
      planer: 10,
      branchenpakete: ["krankenhaus", "sicherheit", "industrie", "gastronomie"],
    });
    expect(corp.empfehlung.grundtarif).toBe("corporate");
    const inklAnzahl = corp.empfehlung.inklusivPakete.filter((p) => p.status === "inklusive" || p.status === "angerechnet").length;
    expect(inklAnzahl).toBe(3);
    /* krankenhaus: 149-99=50, industrie: 0, sicherheit: 0, gastronomie: 49 */
    expect(corp.empfehlung.monatNetto).toBe(999 + 50 + 49);
  });

  it("Branchenzuordnung & §-13-Schutz: ambulante Pflege 49 € (geplant), Pflegepaket deckt Fachkraftquote ab", () => {
    expect(brancheZuPaket("Pflegebetrieb")).toBe("pflegeeinrichtungen");
    expect(brancheZuPaket("Ambulanter Pflegedienst")).toBe("ambulante_pflege");
    expect(brancheZuPaket("Sicherheitsunternehmen")).toBe("sicherheit");
    expect(brancheZuPaket("Krankenhaus")).toBe("krankenhaus");
    expect(brancheZuPaket("Klinik")).toBe("krankenhaus");
    expect(brancheZuPaket("Industrie")).toBe("industrie");

    const amb = tarifEmpfehlen({ branche: "Ambulanter Pflegedienst", mitarbeiter: 30, standorte: 1, planer: 2 });
    const ambPaket = amb.empfehlung.inklusivPakete.find((p) => p.id === "ambulante_pflege");
    expect(ambPaket).toMatchObject({ listenPreis: 49, restbetrag: 49, buchbar: false, stufe: "technisch verfügbar" });
    expect(amb.empfehlung.hinweise.join(" ")).toMatch(/technisch verfügbar/i);
    const z1 = tarifEmpfehlen({ mitarbeiter: 30, standorte: 1, planer: 2, branchenpakete: ["gastronomie"] });
    const gastroPaket = z1.empfehlung.inklusivPakete.find((p) => p.id === "gastronomie");
    expect(gastroPaket).toMatchObject({ buchbar: false, stufe: "geplant" });

    /* § 13: Fachkraftquote mit Pflegepaket zwingt NICHT pauschal Business */
    const pflegeQual = tarifEmpfehlen({
      branche: "Pflegebetrieb",
      mitarbeiter: 30,
      standorte: 1,
      planer: 2,
      qualifikationsbedarf: "fachkraftquote",
    });
    expect(pflegeQual.empfehlung.grundtarif).toBe("basis");
    expect(pflegeQual.empfehlung.monatNetto).toBe(89 + 49);

    /* Ohne Pflege-/Klinikpaket erfordert Fachkraftquote Business */
    const ohnePaketQual = tarifEmpfehlen({
      branche: "Industrie",
      mitarbeiter: 30,
      standorte: 1,
      planer: 2,
      qualifikationsbedarf: "fachkraftquote",
    });
    expect(ohnePaketQual.empfehlung.grundtarif).toBe("pro");
  });

  it("§ 11 D-07: Pilot 60 Tage frei (Grundtarif + Pakete + KI) vs. regulär 30 Tage nur Grundtarif frei", () => {
    const basisEingabe = {
      branche: "Pflegebetrieb",
      mitarbeiter: 30,
      standorte: 1,
      planer: 1,
      kiStufe: "assist",
      einrichtung: "basis",
    };

    const pilot = tarifEmpfehlen({ ...basisEingabe, istPilot: true });
    expect(TESTPHASE_PILOT_TAGE).toBe(60);
    expect(pilot.empfehlung.testphaseTage).toBe(60);
    expect(pilot.empfehlung.preisWaehrendTestphase).toBe(0);
    expect(pilot.empfehlung.preisNachTestphase).toBe(89 + 49 + 19);
    expect(pilot.empfehlung.einmalKosten).toBe(199);
    expect(pilot.empfehlung.testphaseDetails.kostenlosEnthalten).toHaveLength(3);
    expect(pilot.empfehlung.testphaseDetails.separatBestellteZusatzleistungen).toEqual(
      expect.arrayContaining([expect.objectContaining({ art: "einrichtung", betrag: 199, einmalig: true })]),
    );

    const regulaer = tarifEmpfehlen({ ...basisEingabe, istPilot: false });
    expect(TESTPHASE_REGULAER_TAGE).toBe(30);
    expect(regulaer.empfehlung.testphaseTage).toBe(30);
    expect(regulaer.empfehlung.preisWaehrendTestphase).toBe(49 + 19);
    expect(regulaer.empfehlung.preisNachTestphase).toBe(89 + 49 + 19);
    expect(regulaer.empfehlung.einmalKosten).toBe(199);
  });

  it("Rabatte nicht kumulativ (10 % Jahr vs. 20 % Pilot), Intelligence nicht rabattfähig", () => {
    const jahr = tarifEmpfehlen({
      mitarbeiter: 30,
      standorte: 1,
      planer: 1,
      kiStufe: "assist",
      zahlweise: "jahr",
      istPilot: false,
    });
    expect(jahr.empfehlung.rabattArt).toBe("jahresvorauszahlung");
    expect(jahr.empfehlung.rabattProzent).toBe(10);
    /* 10 % nur auf 89 € Grundtarif (106,80 €/Jahr), NICHT auf 19 € Intelligence */
    expect(jahr.empfehlung.rabattJahr).toBe(106.8);
    expect(jahr.empfehlung.jahrNetto).toBe(12 * 89 - 106.8 + 12 * 19);

    const kombi = tarifEmpfehlen({
      mitarbeiter: 30,
      standorte: 1,
      planer: 1,
      kiStufe: "assist",
      zahlweise: "jahr",
      istPilot: true,
      pilotRabatt: true,
    });
    expect(kombi.empfehlung.rabattArt).toBe("pilot");
    expect(kombi.empfehlung.rabattProzent).toBe(20);
    /* 20 % nur auf 89 € (213,60 €/Jahr), niemals 30 % / 28 % */
    expect(kombi.empfehlung.rabattJahr).toBe(213.6);
    expect(kombi.empfehlung.rabattHinweis).toMatch(/nicht kumuliert/i);

    const pilotVoll = tarifEmpfehlen({
      mitarbeiter: 30,
      standorte: 1,
      planer: 1,
      zahlweise: "jahr",
      istPilot: true,
      pilotRabatt: { nummer: 11, seit: "2027-01-01" },
    });
    expect(pilotVoll.empfehlung.rabattArt).toBe("jahresvorauszahlung");
    expect(pilotVoll.empfehlung.rabattProzent).toBe(10);
  });

  it("> 500 MA → Individual ab 1.299 €, ohne geheime Staffeln und ohne Rabattzeile", () => {
    const r501 = tarifEmpfehlen({ mitarbeiter: 501, standorte: 6, planer: 10, zahlweise: "jahr", istPilot: true, pilotRabatt: true });
    const r1500 = tarifEmpfehlen({ mitarbeiter: 1500, standorte: 12, planer: 12 });
    for (const r of [r501, r1500]) {
      expect(r.empfehlung.grundtarif).toBe("individual");
      expect(r.empfehlung.monatNetto).toBe(1299);
      expect(r.empfehlung.abPreis).toBe(true);
      expect(r.empfehlung.kontaktEmpfohlen).toBe(true);
      expect(r.empfehlung.rabattJahr).toBe(0);
      expect(r.empfehlung.rabattProzent).toBe(0);
      expect(r.empfehlung.rabattArt).toBeNull();
      expect(r.empfehlung.jahrNetto).toBeNull();
    }
    const quelle = readFileSync(resolve(WURZEL, "server/lib/tarifempfehlung.mjs"), "utf8");
    expect(quelle).not.toMatch(/individual-staffeln|bisMitarbeiter|from\s+["']node:/i);
  });

  it("Priority-Support wird niemals bepreist (fail-closed)", () => {
    const res = tarifEmpfehlen({
      mitarbeiter: 30,
      standorte: 1,
      planer: 1,
      supportStufe: "priority",
    });
    expect(res.empfehlung.monatNetto).toBe(89);
    expect(res.empfehlung.kontaktEmpfohlen).toBe(true);
    expect(res.empfehlung.hinweise.join(" ")).toMatch(/Priority-Support/i);
  });

  it("Override wirkt auf Preis/Rabatt, darf Sicherheitsgrenzen (buchungAktiv: false) niemals umgehen", () => {
    const res = tarifEmpfehlen({
      mitarbeiter: 30,
      standorte: 1,
      planer: 1,
      einrichtung: "basis",
      override: {
        grundpreis: 79,
        einrichtungsgebuehr: 0,
        begruendung: "Sonderkondition Muster",
        buchungAktiv: true,
        keineAutoBuchung: false,
        autoTarifumstellung: true,
        mandantenBypass: true,
        sperreGesetz: false,
      },
    });
    expect(res.empfehlung.overrideAktiv).toBe(true);
    expect(res.empfehlung.monatNetto).toBe(79);
    expect(res.empfehlung.einmalKosten).toBe(0);
    expect(res.keineAutoBuchung).toBe(true);
    expect(res.buchungAktiv).toBe(false);
    expect(res.autoTarifumstellung).toBe(false);
    expect(res.empfehlung.hinweise.join(" ")).toMatch(/Unzulässige Override-Felder/i);

    const abgelaufen = tarifEmpfehlen({
      mitarbeiter: 30,
      standorte: 1,
      planer: 1,
      stichtag: "2027-06-01",
      override: {
        grundpreis: 1,
        gueltigAb: "2027-01-01",
        gueltigBis: "2027-03-31",
      },
    });
    expect(abgelaufen.empfehlung.overrideIgnoriert).toBe(true);
    expect(abgelaufen.empfehlung.monatNetto).toBe(89);
  });

  it("Review-Regressionen: ungültiger Stichtag fail-closed, Pakettext non-empty, kontaktEmpfohlen konsistent, Override-Sonderfälle", () => {
    /* 1. Explizit übergebener ungültiger Stichtag darf nicht auf v.gueltigAb zurückfallen */
    const badDate = tarifEmpfehlen({
      mitarbeiter: 30,
      standorte: 1,
      planer: 1,
      stichtag: "2027-02-30",
      pilotRabatt: true,
      override: { grundpreis: 10 },
    });
    expect(badDate.empfehlung.overrideAktiv).toBe(false);
    expect(badDate.empfehlung.overrideIgnoriert).toBe(true);
    expect(badDate.empfehlung.rabattArt).toBeNull();
    expect(badDate.empfehlung.monatNetto).toBe(89);
    expect(badDate.empfehlung.hinweise.join(" ")).toMatch(/Ungültiger Stichtag/i);

    /* 2. Branchenpaket in separatBestellteZusatzleistungen besitzt immer einen lesbaren Text (nie undefined) */
    const regPaket = tarifEmpfehlen({
      branche: "Pflegebetrieb",
      mitarbeiter: 30,
      standorte: 1,
      planer: 1,
      istPilot: false,
    });
    const paketSep = regPaket.empfehlung.testphaseDetails.separatBestellteZusatzleistungen.find((p) => p.art === "paket");
    expect(paketSep).toBeDefined();
    expect(paketSep.text).toBe("Branchenpaket Pflegeeinrichtungen");
    expect(paketSep.text).not.toMatch(/undefined/);

    /* 3. Äußeres kontaktEmpfohlen (priority / dediziert / intel_enterprise) hält Rabatt-/Jahresfelder konsistent */
    for (const extra of [{ supportStufe: "priority" }, { addons: ["dediziert"] }, { kiStufe: "intel_enterprise" }]) {
      const r = tarifEmpfehlen({ mitarbeiter: 30, standorte: 1, planer: 1, zahlweise: "jahr", ...extra });
      expect(r.empfehlung.kontaktEmpfohlen).toBe(true);
      expect(r.empfehlung.rabattArt).toBeNull();
      expect(r.empfehlung.rabattProzent).toBe(0);
      expect(r.empfehlung.rabattJahr).toBe(0);
      expect(r.empfehlung.jahrNetto).toBeNull();
      expect(r.empfehlung.jahresVergleich).toBeNull();
      expect(r.empfehlung.monatNetto).toBe(r.empfehlung.monatNettoOhneRabatt);
    }

    /* 4. override.supportPaket === "priority" UND supportStufe === "priority" + override.supportPreis werden nie bepreist */
    const ovPrio = tarifEmpfehlen({
      mitarbeiter: 30,
      standorte: 1,
      planer: 1,
      override: { supportPaket: "priority", supportPreis: 349 },
    });
    expect(ovPrio.empfehlung.kontaktEmpfohlen).toBe(true);
    expect(ovPrio.empfehlung.monatNetto).toBe(89);
    expect(ovPrio.empfehlung.hinweise.join(" ")).toMatch(/Priority-Support/i);

    const prioMitOvPreis = tarifEmpfehlen({
      mitarbeiter: 30,
      standorte: 1,
      planer: 1,
      supportStufe: "priority",
      override: { supportPreis: 349 },
    });
    expect(prioMitOvPreis.empfehlung.kontaktEmpfohlen).toBe(true);
    expect(prioMitOvPreis.empfehlung.monatNetto).toBe(89);
    expect(prioMitOvPreis.empfehlung.posten.some((p) => p.art === "support")).toBe(false);

    /* 4b. Äußeres kontaktEmpfohlen bei 45/2/2 + zahlweise: "jahr" lässt auch begruendung & alternativen unrabattiert */
    const kontakt45 = tarifEmpfehlen({
      mitarbeiter: 45,
      standorte: 2,
      planer: 2,
      zahlweise: "jahr",
      supportStufe: "priority",
    });
    expect(kontakt45.empfehlung.kontaktEmpfohlen).toBe(true);
    expect(kontakt45.empfehlung.monatNetto).toBe(138);
    expect(kontakt45.empfehlung.begruendung).toContain("138");
    expect(kontakt45.empfehlung.begruendung).toContain("249");
    expect(kontakt45.empfehlung.begruendung).toContain("111");
    const proAltKontakt = kontakt45.alternativen.find((a) => a.grundtarif === "pro");
    expect(proAltKontakt.monatNetto).toBe(249);
    expect(proAltKontakt.jahrNetto).toBeNull();
    expect(proAltKontakt.ersparnisMonatNetto).toBe(111);

    /* 5. override.maxMitarbeiter beschneidet höhere Standardtarife nicht pauschal */
    const ovMax = tarifEmpfehlen({
      mitarbeiter: 120,
      standorte: 2,
      planer: 2,
      override: { maxMitarbeiter: 80 },
    });
    expect(ovMax.empfehlung.grundtarif).toBe("pro");
    expect(ovMax.empfehlung.monatNetto).toBe(249);

    /* 6. Ungültige pilotRabatt.nummer (1.5, NaN, null, "1") fail-closed */
    for (const badNr of [1.5, Number.NaN, null, "1"]) {
      const rBad = tarifEmpfehlen({
        mitarbeiter: 30,
        standorte: 1,
        planer: 1,
        pilotRabatt: { nummer: badNr, seit: "2027-01-01" },
      });
      expect(rBad.empfehlung.rabattArt, String(badNr)).toBeNull();
      expect(rBad.empfehlung.rabattProzent, String(badNr)).toBe(0);
    }

    /* 7. Low-Konsistenzpunkte: betriebsleiterInklusive=0, constructor-Einrichtung, unbekannte/Proto-Funktionen, festpreis jahresVergleich, Pilot-Zusatzstandort */
    const bl0 = tarifEmpfehlen({ mitarbeiter: 30, standorte: 1, planer: 1, betriebsleitungen: 1, override: { betriebsleiterInklusive: 0 } });
    expect(bl0.empfehlung.kennzahlen.kostenloseBetriebsleitungen).toBe(0);
    expect(bl0.empfehlung.hinweise.join(" ")).not.toMatch(/1\. Betriebsleitung kostenlos/i);
    expect(bl0.empfehlung.enthalteneLeistungen.join(" ")).not.toMatch(/1\. Betriebsleitung kostenlos/i);

    const ctorEinr = tarifEmpfehlen({ mitarbeiter: 30, standorte: 1, planer: 1, einrichtung: "constructor" });
    expect(ctorEinr.empfehlung.einmalKosten).toBe(0);
    expect(ctorEinr.empfehlung.einmalPosten).toEqual([]);

    const protoFn = tarifEmpfehlen({ mitarbeiter: 30, standorte: 1, planer: 1, gewuenschteFunktionen: ["__proto__", "toString", "belastungsanalyse"] });
    expect(protoFn.empfehlung.grundtarif).toBe("pro");
    expect(protoFn.empfehlung.begruendung).not.toMatch(/__proto__|toString/i);

    const fest = tarifEmpfehlen({ mitarbeiter: 30, standorte: 1, planer: 1, override: { festpreis: 55 } });
    expect(fest.empfehlung.monatNetto).toBe(55);
    expect(fest.empfehlung.jahresVergleich).toBeNull();

    const pilotExtra = tarifEmpfehlen({ branche: "Pflegebetrieb", mitarbeiter: 45, standorte: 2, planer: 2, kiStufe: "assist", istPilot: true });
    expect(pilotExtra.empfehlung.testphaseTage).toBe(60);
    expect(pilotExtra.empfehlung.preisWaehrendTestphase).toBe(49);
    expect(pilotExtra.empfehlung.testphaseDetails.sofortKostenpflichtigMonatNetto).toBe(49);
    expect(pilotExtra.empfehlung.testphaseDetails.separatBestellteZusatzleistungen).toEqual([
      expect.objectContaining({ art: "standort", betrag: 49, einmalig: false }),
    ]);
  });

  it("Determinismus und Fail-Closed-Eingabeprüfung", () => {
    const e = { mitarbeiter: 45, standorte: 2, planer: 2, branche: "pflege", zahlweise: "jahr", istPilot: true };
    expect(JSON.stringify(tarifEmpfehlen(e))).toBe(JSON.stringify(tarifEmpfehlen(e)));
    expect(() => tarifEmpfehlen({ mitarbeiter: -5 })).toThrow();
    expect(() => tarifEmpfehlen({ mitarbeiter: Number.NaN })).toThrow();
  });
});

describe("M22 W2-Core TarifempfehlungKarte — SSR & Crystal 1.5", () => {
  it("rendert alle 12 §-9-Darstellungspunkte, role=status und Hinweis ohne automatische Buchung", () => {
    const html = renderToStaticMarkup(h(TarifempfehlungKarte, {
      eingabe: {
        branche: "Pflegebetrieb",
        mitarbeiter: 45,
        standorte: 2,
        planer: 2,
        kiStufe: "assist",
        einrichtung: "basis",
        zahlweise: "jahr",
        istPilot: false,
      },
    }));
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("Unverbindliche Empfehlung — keine automatische Buchung");
    for (const nr of [
      "1. Empfohlener Grundtarif",
      "2. Begründung:",
      "3. Enthaltene Leistungen",
      "4. Inklusiv-",
      "5. Erforderliche Zusatzleistungen",
      "6. Optionale Zusatzleistungen",
      "7. Monatlich netto",
      "8. Jährlich netto",
      "9. Einmalige Kosten",
      "10. Testphase (30 Tage)",
      "11. Preis nach Testphase",
      "12. Alternativen",
    ]) {
      expect(html, nr).toContain(nr);
    }
    expect(html).toContain('data-testid="rabatt-zeile"');
    expect(html).toContain("Business");
  });

  it("Individual / kontaktEmpfohlen blendet Rabattzeile vollständig aus", () => {
    const html = renderToStaticMarkup(h(TarifempfehlungKarte, {
      eingabe: {
        mitarbeiter: 600,
        standorte: 6,
        planer: 10,
        zahlweise: "jahr",
        istPilot: true,
        pilotRabatt: true,
      },
    }));
    expect(html).toContain("Individual");
    expect(html).toContain("1.299");
    expect(html).not.toContain('data-testid="rabatt-zeile"');
    expect(html).toContain("Auf Anfrage — kein Standardrabatt.");
  });

  it("Crystal-1.5-Hygiene: 0 Hex-Farbliterale, 0 Inline-borderRadius-Literale, Token-Klassen aktiv", () => {
    const quelle = readFileSync(resolve(WURZEL, "src/komponenten/tarifempfehlung-karte.jsx"), "utf8");
    expect(quelle).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(quelle).not.toMatch(/borderRadius\s*:/);
    expect(quelle).toContain("src/ui/bausteine.jsx".replace("src/", "../"));
    expect(quelle).toContain("../gestalt/icons.jsx");
    expect(quelle).toContain("../crystal15/kaufmaennisch.css");
    expect(quelle).not.toMatch(/individual-staffeln|bisMitarbeiter/i);
  });
});
