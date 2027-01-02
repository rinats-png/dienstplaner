/* ==========================================================================
   P0-B — Bewertung & Rangfolge von Dienstmodellen (§ 5.4)

   7 Kategorien mit transparenter Standardgewichtung (nutzerjustierbar).
   Fehlende Eingangsdaten (z. B. Kosten oder Mindestbesetzung) werden als
   "nicht_bewertbar" markiert und ihre Gewichte proportional auf die übrigen
   bewertbaren Kategorien renormiert (niemals 0 € oder 100 Punkte vortäuschen!).
   Harte Rechtsblocker verhindern die Einstufung als "empfohlen".
   Erklärsätze sind 100 % deterministisch aus den berechneten Kennzahlen.
   ========================================================================== */

export const STANDARD_GEWICHTE = Object.freeze({
  rechtskonformitaet: 25,
  besetzung: 20,
  belastbarkeit: 15,
  ergonomie: 15,
  fairness: 10,
  sollzeitpassung: 10,
  kostenindikation: 5,
});

const clamp100 = (x) => Math.max(0, Math.min(100, Math.round(x * 10) / 10));
const comma = (x) => String(x).replace(".", ",");

function normiereGewichte(wunsch) {
  const basis = {};
  for (const k of Object.keys(STANDARD_GEWICHTE)) {
    const v = wunsch && Number.isFinite(Number(wunsch[k])) ? Math.max(0, Number(wunsch[k])) : STANDARD_GEWICHTE[k];
    basis[k] = v;
  }
  return basis;
}

/** Deterministische deutsche Erklärsätze (100 % ohne KI / Halluzination). */
export function erklaerSaetze(sim, kategorien, referenz = null) {
  const saetze = [];
  if (sim.besetzung.status === "gemessen") {
    const refText = referenz && referenz.besetzung && referenz.besetzung.deckungsgradPct !== null
      ? ` (${sim.besetzung.deckungsgradPct - referenz.besetzung.deckungsgradPct >= 0 ? "+" : ""}${comma(Math.round((sim.besetzung.deckungsgradPct - referenz.besetzung.deckungsgradPct) * 10) / 10)} Prozentpunkte gegenüber Ist-Modell)`
      : "";
    saetze.push(`Deckungsgrad ${comma(sim.besetzung.deckungsgradPct)} %${refText}; ${sim.besetzung.unterdeckteSchichten} unterdeckte Schichten.`);
  } else {
    saetze.push(`Besetzung nicht bewertbar — ${sim.besetzung.grund}`);
  }
  const refRuhe = referenz && referenz.legalitaet ? ` (Ist: ${referenz.legalitaet.ruhezeitVerletzungen})` : "";
  const ruheGrenze = sim.legalitaet && Number.isFinite(sim.legalitaet.ruhezeitGrenzeH) ? sim.legalitaet.ruhezeitGrenzeH : 11;
  saetze.push(`${sim.legalitaet.ruhezeitVerletzungen} Wechsel unter ${comma(ruheGrenze)} h Ruhezeit${refRuhe}; längste Serie ${sim.ergonomie.maxSerie} Tage, max. ${sim.ergonomie.maxNacht} Nächte am Stück.`);
  if (sim.sollzeit && sim.sollzeit.freischichtenVorschlagJahr !== null && sim.sollzeit.freischichtenVorschlagJahr > 0) {
    saetze.push(`Wochenarbeitszeit ${comma(sim.sollzeit.modellWochenstunden)} h (Soll ${comma(sim.sollzeit.sollWochenstunden)} h); Vorschlag: ca. ${sim.sollzeit.freischichtenVorschlagJahr} Ausgleichstage/Jahr.`);
  } else if (sim.sollzeit && sim.sollzeit.status === "nicht_bewertbar") {
    saetze.push(`Sollzeitpassung nicht bewertbar — ${sim.sollzeit.grund}`);
  }
  const rv = sim.legalitaet.rechtlicheVoraussetzungen;
  if (rv && rv.schichtlaengeUeber10h) {
    saetze.push("Dienste über 10 h erfordern eine Regelung nach § 7 ArbZG.");
  } else if (rv && rv.schichtlaengeUeber8h) {
    saetze.push("Dienste über 8 h erfordern einen Ausgleichszeitraum nach § 3 ArbZG.");
  }
  if (kategorien.kostenindikation.status === "nicht_bewertbar") {
    saetze.push(`Kostenindikation nicht bewertbar — ${kategorien.kostenindikation.grund}`);
  }
  return saetze;
}

/** Bewertet ein einzelnes Simulationsergebnis über genau 7 Kategorien. */
export function bewerteKandidat(sim, gewichteWunsch = null, referenz = null) {
  const wunsch = normiereGewichte(gewichteWunsch);
  const leg = sim.legalitaet;
  const harteBlocker = [];
  if (leg.ruhezeitVerletzungen > 0) harteBlocker.push(`${leg.ruhezeitVerletzungen} Ruhezeitverletzung(en) unter Grenzwert (§ 5 ArbZG)`);
  if (leg.wochenstundenUeberschritten > 0) harteBlocker.push(`Wochenarbeitszeit ${comma(leg.wochenstunden)} h über 48 h`);
  const hatPara7 = leg.para7GrundlageVorhanden === true;
  if (leg.tageUeberZehnStunden > 0) {
    if (!hatPara7) {
      harteBlocker.push(`${leg.tageUeberZehnStunden} Dienst(e) über 10 h ohne hinterlegte Tarif-/Betriebsvereinbarungsgrundlage (§ 7 ArbZG)`);
    } else if (!(leg.rechtlicheVoraussetzungen && leg.rechtlicheVoraussetzungen.bereitschaftAnteilErforderlich)) {
      harteBlocker.push(`${leg.tageUeberZehnStunden} Dienst(e) über 10 h ohne Bereitschaftsanteil (§ 3/§ 7 ArbZG)`);
    }
  }
  if ((leg.nichtPruefbareDienste || 0) > 0) {
    harteBlocker.push(`${leg.nichtPruefbareDienste} nicht prüfbare(r) Dienst(e) ohne vollständige Zeiten`);
  }

  // 1. Rechtskonformität & Schutz
  const rechtScore = clamp100(100 - leg.ruhezeitVerletzungen * 35 - leg.wochenstundenUeberschritten * 40 - leg.tageUeberZehnStunden * 15 - leg.serieUeberschritten * 10);
  // 2. Besetzung & Deckungsgrad
  const besetzBew = sim.besetzung.status === "gemessen"
    ? {
        status: "gemessen",
        score: clamp100(sim.besetzung.deckungsgradPct - sim.besetzung.leereSchichten * 3 - ((sim.besetzung.qualifikationsLuecken || 0) * 1.5)),
        grund: null,
      }
    : { status: "nicht_bewertbar", score: null, grund: sim.besetzung.grund };

  // 3. Belastbarkeit & Ausfallreserve
  const stressRelevant = sim.stresstest.filter((x) => (x.modus === "gleichmaessig" || x.modus === "kritische_quals") && x.haltbar !== null);
  const haltbarAnteil = stressRelevant.length ? (stressRelevant.filter((x) => x.haltbar).length / stressRelevant.length) * 100 : null;
  const belastBew = sim.besetzung.status === "gemessen" && haltbarAnteil !== null
    ? { status: "gemessen", score: clamp100(haltbarAnteil), grund: null }
    : { status: "nicht_bewertbar", score: null, grund: sim.besetzung.grund || "Keine Stresstest-Basis." };

  // 4. Ergonomie & Belastung (Rückwärtswechsel & Einzeldienste auf 28-Tage-Referenz normiert, B-16)
  const zyklusNorm = 28 / Math.max(1, (sim.ergonomie && Number.isFinite(sim.ergonomie.zyklusLaenge) ? sim.ergonomie.zyklusLaenge : sim.tage) || 28);
  const ergoAbzug = Math.max(0, sim.ergonomie.maxSerie - 4) * 7
    + Math.max(0, sim.ergonomie.maxNacht - 3) * 10
    + sim.ergonomie.rueckwaertswechsel * zyklusNorm * 12
    + sim.ergonomie.einzeldienste * zyklusNorm * 6;
  const ergoScore = clamp100(100 - ergoAbzug);

  // 5. Fairness & Verteilung
  const fairAbzug = sim.fairness.stundenSpanne * 0.4 + sim.fairness.weNachtSpanne * 3 + sim.fairness.feiertagsSpanne * 2;
  const fairScore = clamp100(100 - fairAbzug);

  // 6. Vertrags-/Sollzeitpassung
  const sollBew = sim.sollzeit && sim.sollzeit.status !== "nicht_bewertbar" && sim.sollzeit.abweichungWochenstunden !== null
    ? { status: "gemessen", score: clamp100(100 - Math.abs(sim.sollzeit.abweichungWochenstunden) * 8), grund: null }
    : { status: "nicht_bewertbar", score: null, grund: (sim.sollzeit && sim.sollzeit.grund) || "Im Betrieb ist keine Soll-Wochenarbeitszeit hinterlegt." };

  // 7. Zuschlag-/Kostenindikation (strikt nicht_bewertbar ohne Kostendaten; auf 365 Tage normiert inkl. Sonntag, B-16!)
  const horizontNorm = 365 / Math.max(1, Number(sim.tage) || 365);
  const kostenBew = sim.kosten.status === "gemessen"
    ? {
        status: "gemessen",
        score: clamp100(100 - (
          (sim.kosten.nachtStunden || 0) * 0.05
          + (sim.kosten.sonntagsStunden || 0) * 0.03
          + (sim.kosten.feiertagsStunden || 0) * 0.1
        ) * horizontNorm),
        grund: null,
        details: sim.kosten,
      }
    : { status: "nicht_bewertbar", score: null, grund: sim.kosten.grund };

  const kategorien = {
    rechtskonformitaet: { status: "gemessen", score: rechtScore, grund: null, gewichtBasis: wunsch.rechtskonformitaet, gewichtWirksam: 0 },
    besetzung: { ...besetzBew, gewichtBasis: wunsch.besetzung, gewichtWirksam: 0 },
    belastbarkeit: { ...belastBew, gewichtBasis: wunsch.belastbarkeit, gewichtWirksam: 0 },
    ergonomie: { status: "gemessen", score: ergoScore, grund: null, gewichtBasis: wunsch.ergonomie, gewichtWirksam: 0 },
    fairness: { status: "gemessen", score: fairScore, grund: null, gewichtBasis: wunsch.fairness, gewichtWirksam: 0 },
    sollzeitpassung: { ...sollBew, gewichtBasis: wunsch.sollzeitpassung, gewichtWirksam: 0 },
    kostenindikation: { ...kostenBew, gewichtBasis: wunsch.kostenindikation, gewichtWirksam: 0 },
  };

  // Proportionale Renormierung über alle bewertbaren Kategorien auf genau 100 %
  const summeBewertbar = Object.values(kategorien)
    .filter((k) => k.status === "gemessen")
    .reduce((s, k) => s + k.gewichtBasis, 0);

  let gesamtScore = null;
  if (summeBewertbar > 0) {
    let gewichteteSumme = 0;
    for (const k of Object.values(kategorien)) {
      if (k.status === "gemessen") {
        k.gewichtWirksam = Math.round((k.gewichtBasis / summeBewertbar) * 1000) / 10;
        gewichteteSumme += (k.score * k.gewichtBasis) / summeBewertbar;
      } else {
        k.gewichtWirksam = 0;
      }
    }
    gesamtScore = clamp100(gewichteteSumme);
  }

  const kernBewertbar = kategorien.besetzung.status === "gemessen" && kategorien.belastbarkeit.status === "gemessen";
  const status = harteBlocker.length > 0
    ? "nicht_ohne_ausnahme_zulaessig"
    : gesamtScore === null || !kernBewertbar
      ? "nicht_bewertbar"
      : "empfohlen";
  return {
    modellId: sim.modellId,
    modellName: sim.modellName,
    gesamtScore,
    status,
    harteBlocker,
    kategorien,
    erklaerSaetze: erklaerSaetze(sim, kategorien, referenz),
    simulation: sim,
  };
}

/** Vergleicht mehrere Simulationsergebnisse und liefert eine deterministische Rangfolge. */
export function vergleicheKandidaten(simulationen, gewichteWunsch = null) {
  const referenz = simulationen.find((s) => s.modellId === "bestand") || null;
  const bewertet = simulationen.map((s) => bewerteKandidat(s, gewichteWunsch, referenz));
  bewertet.sort((a, b) => {
    const rangStatus = (s) => (s === "empfohlen" ? 0 : s === "nicht_bewertbar" ? 1 : 2);
    const aZu = rangStatus(a.status);
    const bZu = rangStatus(b.status);
    if (aZu !== bZu) return aZu - bZu;
    return (b.gesamtScore ?? -1) - (a.gesamtScore ?? -1) || a.modellId.localeCompare(b.modellId);
  });
  return bewertet.map((k, idx) => ({ rang: idx + 1, ...k }));
}
