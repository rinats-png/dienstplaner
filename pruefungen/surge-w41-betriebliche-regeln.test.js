/* ==========================================================================
   SURGE-W41 — W09-Bugfix: Betriebliche Overrides vs. gesetzliche ArbZG-Sperren
   in server/lib/branchenregelwerke.mjs

   Prüft beide Richtungen deterministisch und fail-closed:
     1. Betriebliche Abweichungen/Overrides (QUELLE_BETRIEBLICH: strengere
        betriebliche Ruhezeit > 11 h, kürzere betriebliche Höchstschicht < 10 h,
        längere betriebliche Pausen > 30 min / > 45 min, Nachtfolge, § 34a)
        dürfen NIEMALS als gesetzliche ArbZG-Verletzung mit `sperrt: true`,
        `art: "arbzg"` oder `stufe: "recht"` maskiert werden.
     2. Echte gesetzliche ArbZG-Unter-/Überschreitungen (< 11 h Ruhezeit nach
        § 5 Abs. 1, > 10 h Schichtdauer nach § 3, < 30 min Pause ab > 6 h bzw.
        < 45 min Pause ab > 9 h nach § 4 Satz 1) sperren weiterhin zwingend
        und unumgänglich mit `sperrt: true`, `art: "arbzg"`, `stufe: "recht"`.
     3. Fail-closed Härtung gegen Quellen-Spoofing (`QUELLE_GESETZ` / `"ArbZG"`
        auf betrieblichen Feldern), ID-Kollisionen (`id` mit `"arbzg"`),
        Manipulationsversuche an ArbZG-Schutzgrenzen sowie unveränderte Gates
        (`REGELREGISTER_WIRKSAM === false`).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { REGELREGISTER_WIRKSAM } from "../server/lib/regelregister.mjs";
import { TARIF_DURCHSETZUNG_MODI, tarifDurchsetzungModus } from "../server/lib/tarifzugriff.mjs";
import {
  AKTIVE_Z5_BRANCHENPAKETE,
  ARBZG_HARTE_GRENZEN,
  QUELLE_BETRIEBLICH,
  QUELLE_GESETZ,
  REGELREGISTER_WIRKSAM_STANDARD,
  erzeugeBaukastenRegeln,
  pruefePlanMitBranchenregelwerk,
  validiereBranchenregelwerk,
  vorlageFuerBranchenpaket,
  vorlageKlonen,
} from "../server/lib/branchenregelwerke.mjs";

const STICHTAG = "2026-06-15";

describe("SURGE-W41 (1): Betriebliche Overrides (QUELLE_BETRIEBLICH) sperren NICHT als ArbZG", () => {
  it("hält gesetzliche -ARBZG-*-Regeln exakt auf ArbZG-Grenzen und legt strengere Betriebswerte als eigene vorläufige Hinweisregeln an", () => {
    const rw = vorlageKlonen("avr-diakonie-rahmen");
    rw.pausenUndRuhezeit.betrieblicheRuhezeitStunden.wert = 12;
    rw.pausenUndRuhezeit.betrieblicheRuhezeitStunden.fundstelle = "Dienstvereinbarung § 4";
    rw.schichtKorridore.betrieblichMaxSchichtStunden.wert = 8.5;
    rw.schichtKorridore.betrieblichMaxSchichtStunden.fundstelle = "Dienstvereinbarung § 3";
    rw.pausenUndRuhezeit.betrieblichePauseAb6hMinuten.wert = 45;
    rw.pausenUndRuhezeit.betrieblichePauseAb9hMinuten.wert = 60;

    expect(validiereBranchenregelwerk(rw).ok).toBe(true);

    const regeln = erzeugeBaukastenRegeln(rw);
    const arbzgRuhe = regeln.find((r) => r.id === "AVR-DIAKONIE-RAHMEN-ARBZG-RUHEZEIT");
    const arbzgSchicht = regeln.find((r) => r.id === "AVR-DIAKONIE-RAHMEN-ARBZG-SCHICHTDAUER");
    const arbzgPause6 = regeln.find((r) => r.id === "AVR-DIAKONIE-RAHMEN-ARBZG-PAUSE-6H");
    const arbzgPause9 = regeln.find((r) => r.id === "AVR-DIAKONIE-RAHMEN-ARBZG-PAUSE-9H");

    // Gesetzliche Regeln dürfen durch betriebliche Overrides nicht aufgebläht/verengt werden
    expect(arbzgRuhe?.parameter.mindestens).toBe(11);
    expect(arbzgSchicht?.parameter.hoechstens).toBe(10);
    expect(arbzgPause6?.parameter.mindestens).toBe(30);
    expect(arbzgPause9?.parameter.mindestens).toBe(45);

    // Betriebliche Zusatzregeln sind eigenständig, vorläufig, Ebene betrieb, höchstens Hinweis
    const betrRuhe = regeln.find((r) => r.id === "AVR-DIAKONIE-RAHMEN-BETRIEB-RUHEZEIT");
    const betrSchicht = regeln.find((r) => r.id === "AVR-DIAKONIE-RAHMEN-BETRIEB-SCHICHTDAUER");
    const betrPause6 = regeln.find((r) => r.id === "AVR-DIAKONIE-RAHMEN-BETRIEB-PAUSE-6H");
    const betrPause9 = regeln.find((r) => r.id === "AVR-DIAKONIE-RAHMEN-BETRIEB-PAUSE-9H");

    for (const [regel, erwartet] of [
      [betrRuhe, { mindestens: 12 }],
      [betrSchicht, { hoechstens: 8.5 }],
      [betrPause6, { mindestens: 45 }],
      [betrPause9, { mindestens: 60 }],
    ]) {
      expect(regel).toBeTruthy();
      expect(regel).toMatchObject({
        typ: "grenzregel",
        ebene: "betrieb",
        quelle: QUELLE_BETRIEBLICH,
        pruefstatus: "provisional",
        hoechsteStufe: "hinweis",
        folge: "keine",
      });
      expect(regel.parameter).toMatchObject(erwartet);
    }
  });

  it("meldet bei Verletzung ausschließlich betrieblicher Ruhezeit (11,5 h bei 12 h Betriebsvorgabe) sperrt: false und art: branche", () => {
    for (const pid of AKTIVE_Z5_BRANCHENPAKETE) {
      const rw = vorlageFuerBranchenpaket(pid);
      rw.pausenUndRuhezeit.betrieblicheRuhezeitStunden.wert = 12;
      rw.pausenUndRuhezeit.betrieblicheRuhezeitStunden.fundstelle = "BV Ruhezeit § 2";

      const erg = pruefePlanMitBranchenregelwerk(rw, {
        ruhezeitStunden: 11.5,
        schichtStunden: 8,
        pausenMinuten: 30,
        stichtag: STICHTAG,
      });

      expect(erg.sperrt, pid).toBe(false);
      expect(erg.befunde.length, pid).toBe(1);
      expect(erg.befunde[0], pid).toMatchObject({
        stufe: "hinweis",
        art: "branche",
        regel: "branche",
        sperrt: false,
        offen: false,
        ebene: "betrieb",
        pruefstatus: "provisional",
        folge: "keine",
      });
      expect(erg.befunde.some((b) => b.art === "arbzg" || b.sperrt === true), pid).toBe(false);
    }
  });

  it("meldet bei Verletzung ausschließlich betrieblicher Höchstschichtdauer (9 h bei 8 h Betriebsvorgabe) sperrt: false und art: branche", () => {
    const rw = vorlageKlonen("bdsw-wach-sicherheit");
    rw.schichtKorridore.betrieblichMaxSchichtStunden.wert = 8;
    rw.schichtKorridore.betrieblichMaxSchichtStunden.fundstelle = "BV Schichtlänge § 5";

    const erg = pruefePlanMitBranchenregelwerk(rw, {
      ruhezeitStunden: 12,
      schichtStunden: 9,
      pausenMinuten: 30,
      stichtag: STICHTAG,
    });

    expect(erg.sperrt).toBe(false);
    expect(erg.befunde).toHaveLength(1);
    expect(erg.befunde[0]).toMatchObject({
      regelId: "BDSW-WACH-SICHERHEIT-BETRIEB-SCHICHTDAUER",
      stufe: "hinweis",
      art: "branche",
      sperrt: false,
      ebene: "betrieb",
      pruefstatus: "provisional",
      folge: "keine",
    });
    expect(erg.ergebnisse.find((e) => e.regelId === "BDSW-WACH-SICHERHEIT-ARBZG-SCHICHTDAUER")?.status).toBe("erfuellt");
  });

  it("meldet bei Verletzung ausschließlich betrieblicher Pausen (35 min ab 6 h / 50 min ab 9 h) sperrt: false und keinen ArbZG-Befund", () => {
    const rw = vorlageFuerBranchenpaket("industrie");
    rw.pausenUndRuhezeit.betrieblichePauseAb6hMinuten.wert = 45;
    rw.pausenUndRuhezeit.betrieblichePauseAb9hMinuten.wert = 60;

    // 7,5-h-Schicht mit 35 min Pause: ArbZG (30 min) erfüllt, Betrieb (45 min) verletzt
    const erg6 = pruefePlanMitBranchenregelwerk(rw, {
      ruhezeitStunden: 11,
      schichtStunden: 7.5,
      pausenMinuten: 35,
      stichtag: STICHTAG,
    });
    expect(erg6.sperrt).toBe(false);
    expect(erg6.befunde).toHaveLength(1);
    expect(erg6.befunde[0]).toMatchObject({
      regelId: "PAKET-INDUSTRIE-BETRIEB-PAUSE-6H",
      stufe: "hinweis",
      art: "branche",
      sperrt: false,
    });

    // 9,5-h-Schicht mit 50 min Pause: ArbZG (45 min) und Betrieb-6h (45 min) erfüllt, Betrieb-9h (60 min) verletzt
    const erg9 = pruefePlanMitBranchenregelwerk(rw, {
      ruhezeitStunden: 11,
      schichtStunden: 9.5,
      pausenMinuten: 50,
      stichtag: STICHTAG,
    });
    expect(erg9.sperrt).toBe(false);
    expect(erg9.befunde).toHaveLength(1);
    expect(erg9.befunde[0]).toMatchObject({
      regelId: "PAKET-INDUSTRIE-BETRIEB-PAUSE-9H",
      stufe: "hinweis",
      art: "branche",
      sperrt: false,
    });

    // <= 6-h-Schicht ohne Pause bleibt vollständig erfüllt
    const kurz = pruefePlanMitBranchenregelwerk(rw, {
      ruhezeitStunden: 11,
      schichtStunden: 6,
      pausenMinuten: 0,
      stichtag: STICHTAG,
    });
    expect(kurz.ok).toBe(true);
    expect(kurz.status).toBe("erfuellt");
    expect(kurz.sperrt).toBe(false);
    expect(kurz.befunde).toEqual([]);
  });
});

describe("SURGE-W41 (2): Gesetzliche ArbZG-Schutzgrenzen sperren weiterhin unumgänglich (sperrt: true)", () => {
  it("erzwingt sperrt: true, art: arbzg und stufe: recht bei jeder echten ArbZG-Unter-/Überschreitung (mit und ohne betriebliche Overrides)", () => {
    const ohneOverride = vorlageFuerBranchenpaket("klinik");
    const mitOverride = vorlageFuerBranchenpaket("klinik");
    mitOverride.pausenUndRuhezeit.betrieblicheRuhezeitStunden.wert = 12;
    mitOverride.schichtKorridore.betrieblichMaxSchichtStunden.wert = 8;
    mitOverride.pausenUndRuhezeit.betrieblichePauseAb6hMinuten.wert = 45;
    mitOverride.pausenUndRuhezeit.betrieblichePauseAb9hMinuten.wert = 60;

    for (const rw of [ohneOverride, mitOverride]) {
      // 1. Ruhezeit < 11 h (§ 5 Abs. 1 ArbZG)
      const rVerstoss = pruefePlanMitBranchenregelwerk(rw, {
        ruhezeitStunden: 10.5,
        schichtStunden: 8,
        pausenMinuten: 45,
        stichtag: STICHTAG,
      });
      expect(rVerstoss.ok).toBe(false);
      expect(rVerstoss.status).toBe("verletzt");
      expect(rVerstoss.sperrt).toBe(true);
      const arbzgRuhe = rVerstoss.befunde.find((b) => b.regelId === "PAKET-KLINIK-ARBZG-RUHEZEIT");
      expect(arbzgRuhe).toMatchObject({
        stufe: "recht",
        art: "arbzg",
        sperrt: true,
        ebene: "bund",
        fundstelle: "§ 5 Abs. 1",
      });

      // 2. Schichtdauer > 10 h (§ 3 ArbZG)
      const sVerstoss = pruefePlanMitBranchenregelwerk(rw, {
        ruhezeitStunden: 12,
        schichtStunden: 10.25,
        pausenMinuten: 60,
        stichtag: STICHTAG,
      });
      expect(sVerstoss.ok).toBe(false);
      expect(sVerstoss.sperrt).toBe(true);
      const arbzgSchicht = sVerstoss.befunde.find((b) => b.regelId === "PAKET-KLINIK-ARBZG-SCHICHTDAUER");
      expect(arbzgSchicht).toMatchObject({
        stufe: "recht",
        art: "arbzg",
        sperrt: true,
        ebene: "bund",
        fundstelle: "§ 3",
      });

      // 3. Pause ab > 6 h unter 30 min (§ 4 Satz 1 ArbZG)
      const p6Verstoss = pruefePlanMitBranchenregelwerk(rw, {
        ruhezeitStunden: 12,
        schichtStunden: 7,
        pausenMinuten: 25,
        stichtag: STICHTAG,
      });
      expect(p6Verstoss.ok).toBe(false);
      expect(p6Verstoss.sperrt).toBe(true);
      const arbzgP6 = p6Verstoss.befunde.find((b) => b.regelId === "PAKET-KLINIK-ARBZG-PAUSE-6H");
      expect(arbzgP6).toMatchObject({
        stufe: "recht",
        art: "arbzg",
        sperrt: true,
        ebene: "bund",
        fundstelle: "§ 4 Satz 1",
      });

      // 4. Pause ab > 9 h unter 45 min (§ 4 Satz 1 ArbZG)
      const p9Verstoss = pruefePlanMitBranchenregelwerk(rw, {
        ruhezeitStunden: 12,
        schichtStunden: 9.5,
        pausenMinuten: 40,
        stichtag: STICHTAG,
      });
      expect(p9Verstoss.ok).toBe(false);
      expect(p9Verstoss.sperrt).toBe(true);
      const arbzgP9 = p9Verstoss.befunde.find((b) => b.regelId === "PAKET-KLINIK-ARBZG-PAUSE-9H");
      expect(arbzgP9).toMatchObject({
        stufe: "recht",
        art: "arbzg",
        sperrt: true,
        ebene: "bund",
        fundstelle: "§ 4 Satz 1",
      });
    }
  });

  it("verhindert jede Abschwächung der ArbZG-Grenzen selbst bei direkt manipulierten Regelwerksobjekten", () => {
    expect(ARBZG_HARTE_GRENZEN).toMatchObject({
      ruhezeitMinStunden: 11,
      maxWerktagOhneAusgleichStunden: 8,
      maxWerktagMitAusgleichStunden: 10,
      ausgleichWochenMax: 24,
      pauseAb6hMinMinuten: 30,
      pauseAb9hMinMinuten: 45,
      ersatzruhetagSonntagTage: 14,
      ersatzruhetagFeiertagWochen: 8,
      mindestSonntageFreiImJahr: 15,
    });

    const manipuliert = vorlageFuerBranchenpaket("sicherheit");
    manipuliert.pausenUndRuhezeit.ruhezeitMinStunden.wert = 8;
    manipuliert.pausenUndRuhezeit.betrieblicheRuhezeitStunden.wert = 8;
    manipuliert.schichtKorridore.gesetzlichMaxTagMitAusgleichStunden.wert = 14;
    manipuliert.schichtKorridore.betrieblichMaxSchichtStunden.wert = 14;
    manipuliert.pausenUndRuhezeit.pauseAb6hMinuten.wert = 10;
    manipuliert.pausenUndRuhezeit.betrieblichePauseAb6hMinuten.wert = 10;
    manipuliert.pausenUndRuhezeit.pauseAb9hMinuten.wert = 15;
    manipuliert.pausenUndRuhezeit.betrieblichePauseAb9hMinuten.wert = 15;

    const val = validiereBranchenregelwerk(manipuliert);
    expect(val.ok).toBe(false);
    expect(val.arbzgVerstoesse.length).toBeGreaterThanOrEqual(4);

    const erg = pruefePlanMitBranchenregelwerk(manipuliert, {
      ruhezeitStunden: 10,
      schichtStunden: 10.5,
      pausenMinuten: 20,
      stichtag: STICHTAG,
    });
    expect(erg.ok).toBe(false);
    expect(erg.sperrt).toBe(true);
    expect(erg.befunde.filter((b) => b.art === "arbzg" && b.sperrt === true)).toHaveLength(4);
  });
});

describe("SURGE-W41 (3): Fail-closed Quellen-Trennung, ID-Kollisionsschutz & System-Gates", () => {
  it("weist QUELLE_GESETZ auf betrieblichen Feldern ab und lässt weder Quellen-Spoofing noch arbzg-IDs als ArbZG-Sperre durch", () => {
    for (const mutieren of [
      (r) => { r.pausenUndRuhezeit.betrieblicheRuhezeitStunden.wert = 12; r.pausenUndRuhezeit.betrieblicheRuhezeitStunden.quelle = QUELLE_GESETZ; },
      (r) => { r.schichtKorridore.betrieblichMaxSchichtStunden.wert = 8; r.schichtKorridore.betrieblichMaxSchichtStunden.quelle = QUELLE_GESETZ; },
      (r) => { r.pausenUndRuhezeit.betrieblichePauseAb6hMinuten.wert = 45; r.pausenUndRuhezeit.betrieblichePauseAb6hMinuten.quelle = QUELLE_GESETZ; },
      (r) => { r.pausenUndRuhezeit.betrieblichePauseAb9hMinuten.wert = 60; r.pausenUndRuhezeit.betrieblichePauseAb9hMinuten.quelle = QUELLE_GESETZ; },
      (r) => { r.schichtKorridore.maxNachtschichtenFolge.wert = 3; r.schichtKorridore.maxNachtschichtenFolge.quelle = QUELLE_GESETZ; },
    ]) {
      const rw = vorlageKlonen("bdsw-wach-sicherheit");
      mutieren(rw);
      expect(validiereBranchenregelwerk(rw).ok).toBe(false);
    }

    // Selbst mit id="betrieb-arbzg-profil" und quelle="ArbZG" auf einem betrieblichen Feld darf niemals art:"arbzg" / sperrt:true entstehen
    const spoof = vorlageFuerBranchenpaket("logistik");
    spoof.id = "betrieb-arbzg-profil";
    spoof.pausenUndRuhezeit.betrieblicheRuhezeitStunden.wert = 12;
    spoof.pausenUndRuhezeit.betrieblicheRuhezeitStunden.quelle = "ArbZG";
    spoof.schichtKorridore.maxNachtschichtenFolge.wert = 2;
    spoof.schichtKorridore.maxNachtschichtenFolge.quelle = "ArbZG";

    const regeln = erzeugeBaukastenRegeln(spoof);
    const betrRuhe = regeln.find((r) => r.id === "BETRIEB-ARBZG-PROFIL-BETRIEB-RUHEZEIT");
    const nacht = regeln.find((r) => r.id === "BETRIEB-ARBZG-PROFIL-NACHTFOLGE");
    expect(betrRuhe?.quelle).toBe(QUELLE_BETRIEBLICH);
    expect(nacht?.quelle).toBe(QUELLE_BETRIEBLICH);

    const lauf = pruefePlanMitBranchenregelwerk(spoof, {
      ruhezeitStunden: 11.5,
      schichtStunden: 8,
      pausenMinuten: 30,
      tage: { "2026-06-15": "N", "2026-06-16": "N", "2026-06-17": "N", "2026-06-18": "frei" },
      von: "2026-06-15",
      bis: "2026-06-18",
      stichtag: STICHTAG,
    });
    expect(lauf.sperrt).toBe(false);
    expect(lauf.befunde.length).toBe(2);
    expect(lauf.befunde.every((b) => b.art === "branche" && b.sperrt === false && b.stufe === "hinweis")).toBe(true);
  });

  it("bewahrt REGELREGISTER_WIRKSAM === false und CENTRIC_TARIFDURCHSETZUNG === protokoll unverändert", () => {
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(REGELREGISTER_WIRKSAM_STANDARD).toBe(false);
    expect(TARIF_DURCHSETZUNG_MODI).toContain("protokoll");
    expect(tarifDurchsetzungModus({})).toBe("protokoll");
  });
});
