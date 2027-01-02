import { describe, it, expect } from "vitest";
import { PREISVERSIONEN, PREISVERSION_2027 } from "../server/lib/preise.mjs";
import {
  STANDARD_SHADOW_MINDESTTAGE,
  tarifAbgleichBericht,
  shadowModusBereitschaft,
} from "../werkzeug/tarif-abgleich-diagnose.mjs";

const GUELTIGE_SHADOW_STATS = Object.freeze({
  beobachtungsTage: 14,
  waereBlockiert: 0,
  offenePilotFlags: [],
  betreiberFreigabe: true,
});

describe("P27-W10: tarifAbgleichBericht (nur lesend, keine Wertänderung)", () => {
  it("vergleicht PREISVERSION_2027 und BE-02 ohne Mutation und markiert Abweichungen als klaerungsbeduerftig", () => {
    const vorher = JSON.stringify(PREISVERSIONEN[PREISVERSION_2027]);
    const bericht = tarifAbgleichBericht();

    expect(bericht.schema).toBe("tarif-abgleich-diagnose/v1");
    expect(bericht.nurLesend).toBe(true);
    expect(bericht.preisversion).toBe(PREISVERSION_2027);
    expect(bericht.klaerungsbeduerftig).toBe(true);
    expect(bericht.abgleichVollstaendig).toBe(false);
    expect(bericht.uebersteuerungErfolgt).toBe(false);
    expect(Object.isFrozen(bericht)).toBe(true);
    expect(Object.isFrozen(bericht.abweichungen)).toBe(true);
    expect(Object.isFrozen(bericht.tarifePreisversion2027)).toBe(true);
    expect(Object.isFrozen(bericht.tarifeBe02)).toBe(true);
    expect(JSON.stringify(PREISVERSIONEN[PREISVERSION_2027])).toBe(vorher);
  });

  it("meldet alle disjunkten Tarif-IDs zwischen 2026-12-21 und BE-02", () => {
    const b = tarifAbgleichBericht();

    expect(b.idAbgleich.klaerungsbeduerftig).toBe(true);
    expect(b.idAbgleich.gemeinsam).toEqual([]);
    expect(b.idAbgleich.nurInPreisversion2027).toEqual([
      "assist",
      "smart",
      "intel_pro",
      "advanced",
      "intel_enterprise",
    ]);
    expect(b.idAbgleich.nurInBe02).toEqual(["intelligence", "plus", "max"]);
    expect(b.idAbgleich.anzahlPreisversion2027).toBe(5);
    expect(b.idAbgleich.anzahlBe02).toBe(3);

    for (const t of b.tarifePreisversion2027) {
      expect(t.inBe02Vorhanden).toBe(false);
      expect(t.klaerungsbeduerftig).toBe(true);
      expect(t.befunde).toContain("ID_NICHT_IN_BE02");
      expect(t.befunde).toContain("API_BUDGET_FEHLT");
    }
    for (const t of b.tarifeBe02) {
      expect(t.inPreisversion2027Vorhanden).toBe(false);
      expect(t.klaerungsbeduerftig).toBe(true);
      expect(t.befunde).toContain("ID_NICHT_IN_PREISVERSION_2027");
    }
  });

  it("weist Preis-, Credit- und API-Budget-Unterschiede sowie bloße Zahlengleichheiten ohne Deckung aus", () => {
    const b = tarifAbgleichBericht();

    expect(b.preisAbgleich.preisePreisversion2027).toEqual([19, 49, 99, 199, 399]);
    expect(b.preisAbgleich.preiseBe02).toEqual([19, 39, 89]);
    expect(b.preisAbgleich.nurInPreisversion2027).toEqual([49, 99, 199, 399]);
    expect(b.preisAbgleich.nurInBe02).toEqual([39, 89]);
    expect(b.preisAbgleich.gemeinsameWerteOhneDeckung).toEqual([19]);
    expect(b.preisAbgleich.identischePaare).toEqual([]);
    expect(b.preisAbgleich.klaerungsbeduerftig).toBe(true);

    expect(b.creditAbgleich.creditsPreisversion2027).toEqual([500, 2000, 5000, 12000, null]);
    expect(b.creditAbgleich.creditsBe02).toEqual([1000, 2500, 5000]);
    expect(b.creditAbgleich.nurInPreisversion2027).toEqual([500, 2000, 12000, null]);
    expect(b.creditAbgleich.nurInBe02).toEqual([1000, 2500]);
    expect(b.creditAbgleich.gemeinsameWerteOhneDeckung).toEqual([5000]);
    expect(b.creditAbgleich.identischePaare).toEqual([]);
    expect(b.creditAbgleich.klaerungsbeduerftig).toBe(true);

    expect(b.apiBudgetAbgleich.alle2027BudgetsNull).toBe(true);
    expect(b.apiBudgetAbgleich.tarife2027OhneBudget).toEqual([
      "assist",
      "smart",
      "intel_pro",
      "advanced",
      "intel_enterprise",
    ]);
    expect(b.apiBudgetAbgleich.be02BudgetsEuro).toEqual({
      intelligence: 8,
      plus: 20,
      max: 35,
    });
    expect(b.apiBudgetAbgleich.klaerungsbeduerftig).toBe(true);
  });

  it("prüft Zusatzpaket (15 €/500 Cr./null vs. 4 €), Nachbuchungen, Warnstufen und interne Konsistenz", () => {
    const b = tarifAbgleichBericht();

    expect(b.zusatzpaket.preisGleich).toBe(true);
    expect(b.zusatzpaket.creditsGleich).toBe(true);
    expect(b.zusatzpaket.apiBudgetGleich).toBe(false);
    expect(b.zusatzpaket.preisversion2027).toEqual({
      einheiten: 500,
      credits: 500,
      preisNettoEuro: 15,
      apiBudgetErhoehungEuro: null,
    });
    expect(b.zusatzpaket.be02).toMatchObject({
      credits: 500,
      preisNettoEuro: 15,
      apiBudgetErhoehungEuro: 4,
      budgetErhoehungMikroEuro: 4_000_000,
      status: "vorbereitet",
      buchbar: false,
      budgetErhoehungBestaetigt: true,
    });
    expect(b.zusatzpaket.klaerungsbeduerftig).toBe(true);
    expect(b.zusatzpaket.befunde).toEqual(["ZUSATZPAKET_API_BUDGET_ABWEICHUNG"]);

    expect(b.nachbuchungen.inBe02Vorhanden).toBe(false);
    expect(b.nachbuchungen.preisversion2027Ids).toEqual([
      "nach_500",
      "nach_1000",
      "nach_2500",
      "nach_5000",
      "nach_10000",
    ]);
    expect(b.nachbuchungen.ohneApiBudgetErhoehung).toEqual(b.nachbuchungen.preisversion2027Ids);
    expect(b.nachbuchungen.klaerungsbeduerftig).toBe(true);

    expect(b.warnstufenAbgleich).toEqual({
      preisversion2027: [75, 90, 100],
      be02Alt: [70, 90, 100],
      gleich: false,
      klaerungsbeduerftig: true,
    });

    expect(b.interneKonsistenz).toEqual({
      creditsVorgaben2027GleichPreise2027: true,
      creditsVorgabenBe02GleichGeminiDeckel: true,
      nachbuchungen2027GleichPreise2027: true,
      zusatzpaketBe02GleichGeminiDeckel: true,
    });
  });

  it("liefert deterministische, voneinander unabhängige Berichtsinstanzen", () => {
    const b1 = tarifAbgleichBericht();
    const b2 = tarifAbgleichBericht();
    expect(b1).toEqual(b2);
    expect(b1).not.toBe(b2);
  });
});

describe("P27-W10: shadowModusBereitschaft (fail-closed)", () => {
  it("gibt bereit: true nur bei protokoll-Modus, >= 14 Tagen, 0 waereBlockiert, 0 Pilot-Flags und Betreiberfreigabe", () => {
    expect(STANDARD_SHADOW_MINDESTTAGE).toBe(14);
    const erg = shadowModusBereitschaft(
      { CENTRIC_TARIFDURCHSETZUNG: "protokoll" },
      GUELTIGE_SHADOW_STATS,
    );
    expect(erg.bereit).toBe(true);
    expect(erg.aktuellerModus).toBe("protokoll");
    expect(erg.zielModus).toBe("strikt");
    expect(erg.beobachtungsTage).toBe(14);
    expect(erg.mindestTage).toBe(14);
    expect(erg.waereBlockiert).toBe(0);
    expect(erg.offenePilotFlagsAnzahl).toBe(0);
    expect(erg.offenePilotFlags).toEqual([]);
    expect(erg.betreiberFreigabe).toBe(true);
    expect(erg.fehlend).toEqual([]);
    expect(Object.isFrozen(erg)).toBe(true);
    expect(Object.isFrozen(erg.pruefungen)).toBe(true);
    expect(Object.isFrozen(erg.fehlend)).toBe(true);
  });

  it("akzeptiert fehlende CENTRIC_TARIFDURCHSETZUNG als Standard protokoll und unterstützt strengere mindestTage", () => {
    const erg = shadowModusBereitschaft({}, {
      ...GUELTIGE_SHADOW_STATS,
      beobachtungsTage: 21,
      mindestTage: 21,
      prozessBefunde: 0,
      stichprobeVollstaendig: true,
    });
    expect(erg.aktuellerModus).toBe("protokoll");
    expect(erg.mindestTage).toBe(21);
    expect(erg.prozessBefunde).toBe(0);
    expect(erg.bereit).toBe(true);
  });

  it("sperrt bei zu kurzer Beobachtungsdauer, offenen waereBlockiert-Treffern, Prozessbefunden oder offenen Pilot-Flags", () => {
    const kurz = shadowModusBereitschaft({}, { ...GUELTIGE_SHADOW_STATS, beobachtungsTage: 13.9 });
    expect(kurz.bereit).toBe(false);
    expect(kurz.beobachtungsTage).toBe(13);
    expect(kurz.fehlend).toContain("BEOBACHTUNGSZEITRAUM_ZU_KURZ");

    const block = shadowModusBereitschaft({}, { ...GUELTIGE_SHADOW_STATS, waereBlockiert: 3 });
    expect(block.bereit).toBe(false);
    expect(block.waereBlockiert).toBe(3);
    expect(block.fehlend).toContain("WAERE_BLOCKIERT_OFFEN");

    const prozess = shadowModusBereitschaft({}, { ...GUELTIGE_SHADOW_STATS, prozessBefunde: 1 });
    expect(prozess.bereit).toBe(false);
    expect(prozess.fehlend).toContain("PROZESS_BEFUNDE_OFFEN");

    const flags = shadowModusBereitschaft({}, {
      ...GUELTIGE_SHADOW_STATS,
      offenePilotFlags: ["pilot-tarif-a", "unbekannt mit leerzeichen", 123, null],
    });
    expect(flags.bereit).toBe(false);
    expect(flags.offenePilotFlagsAnzahl).toBe(4);
    expect(flags.offenePilotFlags).toEqual([
      "pilot-tarif-a",
      "UNGUELTIGER_FLAG_EINTRAG",
      "UNGUELTIGER_FLAG_EINTRAG",
      "UNGUELTIGER_FLAG_EINTRAG",
    ]);
    expect(flags.fehlend).toContain("OFFENE_PILOT_FLAGS");
    expect(flags.fehlend).toContain("PILOT_FLAGS_UNGUELTIG");
    expect(JSON.stringify(flags)).not.toContain("unbekannt mit leerzeichen");

    const ohneFreigabe = shadowModusBereitschaft({}, { ...GUELTIGE_SHADOW_STATS, betreiberFreigabe: false });
    expect(ohneFreigabe.bereit).toBe(false);
    expect(ohneFreigabe.fehlend).toContain("BETREIBERFREIGABE_FEHLT");

    const unvollstaendig = shadowModusBereitschaft({}, { ...GUELTIGE_SHADOW_STATS, stichprobeVollstaendig: false });
    expect(unvollstaendig.bereit).toBe(false);
    expect(unvollstaendig.fehlend).toContain("STICHPROBE_UNVOLLSTAENDIG");
  });

  it("verweigert fail-closed bei fehlenden, null oder fehlerhaften Modus- und Statistik-Eingaben", () => {
    const leer = shadowModusBereitschaft(undefined, undefined);
    expect(leer.bereit).toBe(false);
    expect(leer.aktuellerModus).toBe("protokoll");
    expect(leer.fehlend).toEqual(["SHADOW_STATS_FEHLEN"]);

    const nullEingaben = shadowModusBereitschaft(null, null);
    expect(nullEingaben.bereit).toBe(false);
    expect(nullEingaben.fehlend).toEqual(["SHADOW_STATS_FEHLEN"]);

    const arrayStats = shadowModusBereitschaft("invalid", []);
    expect(arrayStats.bereit).toBe(false);
    expect(arrayStats.fehlend).toEqual(["SHADOW_STATS_FEHLEN"]);

    const ausModus = shadowModusBereitschaft({ CENTRIC_TARIFDURCHSETZUNG: "aus" }, GUELTIGE_SHADOW_STATS);
    expect(ausModus.bereit).toBe(false);
    expect(ausModus.fehlend).toContain("MODUS_AUS");

    const striktModus = shadowModusBereitschaft({ CENTRIC_TARIFDURCHSETZUNG: "strikt" }, GUELTIGE_SHADOW_STATS);
    expect(striktModus.bereit).toBe(false);
    expect(striktModus.fehlend).toContain("MODUS_BEREITS_STRIKT");

    const ungueltigModus = shadowModusBereitschaft({ CENTRIC_TARIFDURCHSETZUNG: "falsch" }, GUELTIGE_SHADOW_STATS);
    expect(ungueltigModus.bereit).toBe(false);
    expect(ungueltigModus.fehlend).toContain("MODUS_UNGUELTIG");

    const kaputteWerte = shadowModusBereitschaft({}, {
      beobachtungsTage: Number.NaN,
      mindestTage: 3,
      waereBlockiert: 1.5,
      prozessBefunde: -1,
      offenePilotFlags: "keine",
      betreiberFreigabe: "ja",
      stichprobeVollstaendig: "ja",
    });
    expect(kaputteWerte.bereit).toBe(false);
    expect(kaputteWerte.beobachtungsTage).toBeNull();
    expect(kaputteWerte.mindestTage).toBe(14);
    expect(kaputteWerte.waereBlockiert).toBeNull();
    expect(kaputteWerte.prozessBefunde).toBeNull();
    expect(kaputteWerte.offenePilotFlags).toBeNull();
    expect(kaputteWerte.betreiberFreigabe).toBe(false);
    expect(kaputteWerte.fehlend).toEqual([
      "MINDESTDAUER_UNGUELTIG",
      "BEOBACHTUNGSDAUER_FEHLT_ODER_UNGUELTIG",
      "WAERE_BLOCKIERT_FEHLT_ODER_UNGUELTIG",
      "PROZESS_BEFUNDE_UNGUELTIG",
      "STICHPROBE_UNVOLLSTAENDIG",
      "PILOT_FLAGS_FEHLEN_ODER_UNGUELTIG",
      "BETREIBERFREIGABE_FEHLT",
    ]);
  });

  it("gibt keine fremden Umgebungswerte preis und behandelt Object.create(null) sicher", () => {
    const nullProtoEnv = Object.create(null);
    nullProtoEnv.CENTRIC_TARIFDURCHSETZUNG = " PROTOKOLl ";
    nullProtoEnv.SYNTH_VERDECKT = "darf-nicht-erscheinen";

    const nullProtoStats = Object.create(null);
    nullProtoStats.beobachtungsTage = 15;
    nullProtoStats.waereBlockiert = 0;
    nullProtoStats.offenePilotFlags = [];
    nullProtoStats.betreiberFreigabe = true;

    const erg = shadowModusBereitschaft(nullProtoEnv, nullProtoStats);
    expect(erg.bereit).toBe(true);
    expect(erg.aktuellerModus).toBe("protokoll");
    expect(JSON.stringify(erg)).not.toContain("darf-nicht-erscheinen");
    expect(JSON.stringify(erg)).not.toContain("SYNTH_VERDECKT");
  });
});
