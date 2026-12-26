/* ==========================================================================
   SURGE-W02 — PB-35 Branchenregelwerke & 25/25 REGELN_BRANCHEN (alle 8 Z5-Pakete)

   Prüft:
     1. Vollständigkeit, bidirektionale Verdrahtung & Auswertbarkeit aller 25/25
        Branchenregeln in REGELN_BRANCHEN über alle 8 aktiven Z5-Branchenpakete
        (inkl. Parität zu den Modul-Regelkonstanten, pruefeRegel-Auswertung für
        erfuellt/verletzt/offen, WECHSEL-ROTATION-01 S→F-Rückwärtswechsel,
        alsEinteilungsBefund, pruefeRegelwert/regelwertAnwenden und
        pruefeBranchenkatalog-Härtung).
     2. Verdrahtung in branchenBefunde: Weitergabe von `qualGueltig` und `heute`
        an `tourenplanBefunde` (TOUREN-QUAL-01) und `lagerwellenBefunde`
        (LAGER-QUAL-01).
     3. PB-35 branchenregelwerke.mjs über alle 8 Z5-Branchenpakete:
        - strikte Null-Defaults, Grundgerüst-Garantie & REGELREGISTER_WIRKSAM === false
        - Ganzzahlpflicht für maxNachtschichtenFolge & ganzzahlige ArbZG-Fristen
        - ArbZG-§ 3-Schranke für minSchichtStunden > 10 h auch bei offenem Maximum
        - Abweisung negativer Eingaben in pruefePlanMitBranchenregelwerk
        - offeneFreigaben halten istRegelwerkGrundgeruest fail-closed true
        - bereinigeBranchenregelwerkVorlaeufig + HTTP speichern→exportieren Roundtrip.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  AKTIVE_BRANCHEN_Z5,
  REGELN_BRANCHEN,
  alsEinteilungsBefund,
  branchenregel,
  pruefeBranchenkatalog,
  stufeFuerBranchenregel,
} from "../server/lib/branchenkatalog.mjs";
import {
  BRANCHENMODULE,
  modulVon,
  pruefeModulRegistry,
  pruefeRegelwert,
  regelwertAnwenden,
} from "../server/lib/branchenmodule.mjs";
import { branchenBefunde, hatVerbindlicheModulregeln } from "../server/lib/branchenbefunde.mjs";
import { PAKET_FREIGABEN, PAKET_MERKMALE, paketZustand } from "../server/lib/paketstand.mjs";
import { pruefeRegel } from "../server/lib/regelbaukasten-erweitert.mjs";
import { REGELN, pruefeRegister } from "../src/regelregister.js";
import { TOURENPLAN_REGELN } from "../server/lib/modul-tourenplan.mjs";
import { LAGERWELLEN_REGELN } from "../server/lib/modul-lagerwellen.mjs";
import { REVIERKONTROLLE_REGELN } from "../server/lib/modul-revierkontrolle.mjs";
import { WECHSELSCHICHT_REGELN } from "../server/lib/modul-wechselschicht.mjs";
import { REGELREGISTER_WIRKSAM } from "../server/lib/regelregister.mjs";
import {
  AKTIVE_Z5_BRANCHENPAKETE,
  QUELLE_BETRIEBLICH,
  QUELLE_GESETZ,
  REGELREGISTER_WIRKSAM_STANDARD,
  Z5_BRANCHENPAKET_PROFILE,
  bereinigeBranchenregelwerkVorlaeufig,
  erzeugeBaukastenRegeln,
  exportiereBranchenregelwerk,
  importiereBranchenregelwerk,
  istRegelwerkGrundgeruest,
  offenePflegefelderZaehlen,
  pruefePlanMitBranchenregelwerk,
  regelwerkWirkungStatus,
  validiereBranchenregelwerk,
  vorlageFuerBranchenpaket,
  vorlageKlonen,
} from "../server/lib/branchenregelwerke.mjs";

const TAG = "2026-06-15";
const Z5_ACHT = [
  "industrie",
  "klinik",
  "pflege",
  "sicherheit",
  "ambulante_pflege",
  "logistik",
  "werk_objektschutz",
  "komplexe_wechselschicht",
];

/** Erzeugt ein vollständig ausgefülltes, geprüftes Branchenregelwerk (synthetisch, alle Werte belegt). */
function vollAusgefuelltesRegelwerk(paketId = "industrie") {
  const rw = vorlageFuerBranchenpaket(paketId);
  const fuelleFeld = (f) => {
    if (!f || typeof f !== "object" || Array.isArray(f) || !("wert" in f) || f.quelle === QUELLE_GESETZ) return;
    if (f.wert === null) {
      if (f.einheit === "prozent") f.wert = 20;
      else if (f.einheit === "eur_je_stunde") f.wert = 18.5;
      else if (f.einheit === "stunden") f.wert = 8;
      else if (f.einheit === "minuten") f.wert = 45;
      else if (f.einheit === "tage") f.wert = 4;
      else if (f.einheit === "wochen") f.wert = 4;
      else if (f.einheit === "faktor") f.wert = 1;
      else if (f.einheit === "uhrzeit") f.wert = "22:00";
      else if (f.einheit === "boolean") f.wert = true;
    }
    f.fundstelle = "Synthetische Betriebsvereinbarung § 1";
    f.pruefstatus = "geprueft";
  };
  for (const gruppe of [rw.zuschlaege, rw.schichtKorridore, rw.pausenUndRuhezeit, rw.rufbereitschaft, rw.ausgleich]) {
    if (!gruppe || typeof gruppe !== "object") continue;
    for (const f of Object.values(gruppe)) fuelleFeld(f);
  }
  rw.schichtKorridore.minSchichtStunden.wert = 4;
  rw.schichtKorridore.betrieblichMaxSchichtStunden.wert = 10;
  rw.schichtKorridore.wochenstunden.wert = 40;
  rw.schichtKorridore.maxNachtschichtenFolge.wert = 3;
  rw.schichtKorridore.nachtfensterVon.wert = "22:00";
  rw.schichtKorridore.nachtfensterBis.wert = "06:00";
  rw.pausenUndRuhezeit.betrieblicheRuhezeitStunden.wert = 11;
  rw.pausenUndRuhezeit.betrieblichePauseAb6hMinuten.wert = 30;
  rw.pausenUndRuhezeit.betrieblichePauseAb9hMinuten.wert = 45;
  rw.offeneFreigaben = [];
  rw.pruefstatus = "geprueft";
  rw.grundgeruest = false;
  return rw;
}

describe("Surge-W02 (1): 25/25 REGELN_BRANCHEN — Vollständigkeit, Parität & Regelbaukasten-Auswertung", () => {
  it("hält alle 25/25 Regeln bidirektional deckungsgleich mit BRANCHENMODULE, REGELN und allen 8 Z5-Paketen", () => {
    expect(REGELN_BRANCHEN).toHaveLength(25);
    expect([...AKTIVE_BRANCHEN_Z5].sort()).toEqual([...Z5_ACHT].sort());
    expect([...AKTIVE_Z5_BRANCHENPAKETE].sort()).toEqual([...Z5_ACHT].sort());
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual([...Z5_ACHT].sort());
    expect(Object.keys(PAKET_MERKMALE).filter((k) => k !== "kern").sort()).toEqual([...Z5_ACHT].sort());

    expect(pruefeBranchenkatalog(REGELN_BRANCHEN, { pruefePaketAbdeckung: true })).toEqual([]);
    expect(pruefeModulRegistry(BRANCHENMODULE, { regelIds: REGELN_BRANCHEN.map((r) => r.id) })).toEqual([]);
    expect(pruefeRegister()).toEqual([]);

    const modIds = new Set(BRANCHENMODULE.flatMap((m) => m.regelIds));
    const katIds = new Set(REGELN_BRANCHEN.map((r) => r.id));
    expect(katIds.size).toBe(25);
    expect(modIds).toEqual(katIds);

    for (const r of REGELN_BRANCHEN) {
      expect(REGELN.some((x) => x.id === r.id), r.id).toBe(true);
      const mod = modulVon(r.modul, BRANCHENMODULE);
      expect(mod, r.id).toBeTruthy();
      expect(mod.regelIds, r.id).toContain(r.id);
      for (const p of mod.pakete) {
        expect(r.scope.branche, `${r.id} deckt ${p}`).toContain(p);
      }
      expect(r.pruefstatus, r.id).toBe("provisional");
      expect(r.hoechsteStufe, r.id).toBe("hinweis");
      expect(r.regelstand, r.id).toBeNull();
      expect(stufeFuerBranchenregel(r, "recht"), r.id).toBe("hinweis");
    }

    for (const pid of Z5_ACHT) {
      expect(paketZustand(pid), pid).toBe(5);
      const erwarteteModulRegeln = BRANCHENMODULE
        .filter((m) => Array.isArray(m.pakete) && m.pakete.includes(pid))
        .flatMap((m) => m.regelIds);
      expect(erwarteteModulRegeln.length, pid).toBeGreaterThanOrEqual(2);
      const regelnDesPakets = REGELN_BRANCHEN
        .filter((r) => Array.isArray(r.scope?.branche) && r.scope.branche.includes(pid))
        .map((r) => r.id);
      for (const rid of erwarteteModulRegeln) {
        expect(regelnDesPakets, `${pid} muss ${rid} abdecken`).toContain(rid);
      }
    }

    // Zero-Drift zwischen lokalen BE-12-Modulregeln und zentralem Katalog REGELN_BRANCHEN
    const lokal = [...TOURENPLAN_REGELN, ...LAGERWELLEN_REGELN, ...REVIERKONTROLLE_REGELN, ...WECHSELSCHICHT_REGELN];
    expect(lokal).toHaveLength(12);
    for (const lr of lokal) {
      const kr = REGELN_BRANCHEN.find((x) => x.id === lr.id);
      expect(kr, lr.id).toEqual(lr);
    }
  });

  it("wertet jede einzelne der 25/25 Regeln deterministisch über pruefeRegel (offen, verletzt, erfuellt) und regelwertAnwenden aus", () => {
    const gueltigerWert = {
      stufe: "achtung",
      quelle: "Betriebsvereinbarung",
      fundstelle: "BV § 4",
      version: "2026.1",
      gueltigAb: "2026-01-01",
      gueltigBis: "2027-12-31",
      pruefstatus: "geprueft",
      geprueftAm: "2026-01-01",
    };

    for (const r of REGELN_BRANCHEN) {
      // 1. Leerer Kontext ist niemals grün (immer offen)
      const leer = pruefeRegel(r.id, {});
      expect(leer.status, `${r.id} leer`).toBe("offen");
      expect(leer.befund?.stufe, `${r.id} leer stufe`).toBe("hinweis");

      // 2. Regelinstanz mit konkreter Grenze (wo grenzeAus gesetzt) -> verletzt & erfuellt prüfen
      let regelObj = r;
      let verletztKtx;
      let erfuelltKtx;
      if (r.typ === "besetzungsregel") {
        const anf = r.parameter.anforderungen[0];
        if (anf.art === "anzahl") {
          verletztKtx = { personen: [] };
          erfuelltKtx = { personen: [{ id: "p1", merkmale: [] }] };
        } else {
          verletztKtx = { personen: [{ id: "p1", merkmale: [] }] };
          erfuelltKtx = { personen: [{ id: "p1", merkmale: [anf.merkmal] }] };
        }
      } else if (r.typ === "grenzregel") {
        const hatGrenze = typeof r.parameter.mindestens === "number" || typeof r.parameter.hoechstens === "number";
        if (!hatGrenze) {
          regelObj = { ...r, parameter: { ...r.parameter, hoechstens: 48 } };
        }
        const min = regelObj.parameter.mindestens;
        const max = regelObj.parameter.hoechstens;
        verletztKtx = { wert: typeof min === "number" ? min - 1 : max + 1 };
        erfuelltKtx = { wert: typeof min === "number" ? min : max };
      } else if (r.typ === "musterregel") {
        verletztKtx = { tage: { "2026-06-15": "S", "2026-06-16": "F" }, von: "2026-06-15", bis: "2026-06-16" };
        erfuelltKtx = { tage: { "2026-06-15": "F", "2026-06-16": "S" }, von: "2026-06-15", bis: "2026-06-16" };
      }

      const vErg = pruefeRegel(regelObj, verletztKtx);
      expect(vErg.status, `${r.id} verletzt`).toBe("verletzt");
      expect(vErg.befund?.stufe, `${r.id} verletzt deckel`).toBe("hinweis");

      const eErg = pruefeRegel(regelObj, erfuelltKtx);
      expect(eErg.status, `${r.id} erfuellt`).toBe("erfuellt");
      expect(eErg.befund, `${r.id} erfuellt kein befund`).toBeNull();

      // 3. alsEinteilungsBefund + betrieblicher Regelwert (achtung erlaubt, recht verboten, offen bleibt hinweis)
      expect(pruefeRegelwert(r.id, gueltigerWert), r.id).toBeNull();
      expect(pruefeRegelwert(r.id, { ...gueltigerWert, stufe: "recht" }), r.id).toMatch(/recht/);
      const bef = alsEinteilungsBefund(r, vErg);
      expect(bef, r.id).toMatchObject({ regel: "branche", regelId: r.id, modul: r.modul, stufe: "hinweis", art: "branche" });
      const m = {
        pakete: [...Z5_ACHT],
        einstellungen: {
          branchenmodule: {
            anlagen: { an: true },
            [r.modul]: { an: true, mitbestimmung: { grundlage: "BV", bestaetigtAm: "2026-01-01", bestaetigtVon: "l1" } },
          },
          regelwerte: { [r.id]: gueltigerWert },
        },
      };
      expect(regelwertAnwenden(m, bef, TAG).stufe, r.id).toBe("achtung");
      expect(regelwertAnwenden(m, alsEinteilungsBefund(r, leer), TAG).stufe, r.id).toBe("hinweis");
      expect(hatVerbindlicheModulregeln(m, BRANCHENMODULE, TAG), r.id).toBe(true);
    }
  });

  it("wertet WECHSEL-ROTATION-01 über pruefeRegel für alle 3 Rückwärtswechsel (N→S, N→F, S→F) und weist fehlerhafte verboten-Paare ab", () => {
    for (const [a, b] of [["N", "S"], ["N", "F"], ["S", "F"]]) {
      const erg = pruefeRegel("WECHSEL-ROTATION-01", {
        tage: { "2026-06-15": a, "2026-06-16": b },
        von: "2026-06-15",
        bis: "2026-06-16",
      });
      expect(erg.status, `${a}→${b}`).toBe("verletzt");
      expect(erg.befund?.stufe, `${a}→${b}`).toBe("hinweis");
    }
    for (const [a, b] of [["F", "S"], ["S", "N"], ["F", "N"], ["N", "frei"], ["S", "frei"]]) {
      const erg = pruefeRegel("WECHSEL-ROTATION-01", {
        tage: { "2026-06-15": a, "2026-06-16": b },
        von: "2026-06-15",
        bis: "2026-06-16",
      });
      expect(erg.status, `${a}→${b}`).toBe("erfuellt");
    }

    const rKaputt = {
      ...REGELN_BRANCHEN.find((r) => r.id === "WECHSEL-ROTATION-01"),
      parameter: { art: "verbotenFolge", von: ["N"], dann: ["F"], verboten: [["S"]] },
    };
    expect(() => pruefeRegel(rKaputt, { tage: { "2026-06-15": "S", "2026-06-16": "F" }, von: "2026-06-15", bis: "2026-06-16" })).toThrow(/verboten/);
  });

  it("härtet pruefeBranchenkatalog fail-closed gegen Nicht-Listen, unbekannte typ/ebene und leere bezeichnung", () => {
    expect(pruefeBranchenkatalog(/** @type {any} */ (null))).not.toEqual([]);
    const basis = {
      id: "SURGE-TEST-01",
      modul: "posten",
      typ: "grenzregel",
      bezeichnung: "Test",
      ebene: "betrieb",
      scope: { branche: ["sicherheit"] },
      pruefhinweis: "Nur Test.",
    };
    const badTyp = pruefeBranchenkatalog([branchenregel({ ...basis, typ: "zauberregel" })]).join("\n");
    expect(badTyp).toContain("Regelart");
    const badEbene = pruefeBranchenkatalog([branchenregel({ ...basis, ebene: "eu" })]).join("\n");
    expect(badEbene).toContain("Ebene");
    const badBez = pruefeBranchenkatalog([branchenregel({ ...basis, bezeichnung: "   " })]).join("\n");
    expect(badBez).toContain("Bezeichnung");
  });
});

describe("Surge-W02 (2): branchenBefunde-Verdrahtung für BE-12 Z5-Module (qualGueltig & heute)", () => {
  const DA = { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30 };

  it("reicht qualGueltig und heute in branchenBefunde an tourenplanBefunde (TOUREN-QUAL-01) weiter", () => {
    const m = {
      id: "m-amb",
      pakete: ["ambulante_pflege"],
      personen: [{ id: "p1", vorname: "Alex", nachname: "Test", qualNachweise: [] }],
      qualifikationen: [{ id: "q-pfk", name: "Pflegefachkraft", gueltigMonate: 12 }],
      touren: [{
        id: "t1",
        name: "Tour Nord",
        versorgungsgebiet: "Nord",
        zeitfenster: { von: "07:00", bis: "11:00" },
        fahrzeitpufferMinuten: 10,
        sollbesetzung: 1,
        pflichtqualifikationen: ["q-pfk"],
      }],
      tourenPlan: { [`p1|${TAG}`]: "t1" },
      einstellungen: { branchenmodule: { tourenplan: { an: true } } },
    };

    const aufrufe = [];
    const customOk = (_m, _p, qid, stichtag) => { aufrufe.push({ qid, stichtag }); return true; };
    const ohneBefund = branchenBefunde(m, DA, TAG, {
      personenImDienst: () => m.personen,
      qualGueltig: customOk,
      heute: "2026-06-20",
    });
    expect(aufrufe).toEqual([{ qid: "q-pfk", stichtag: "2026-06-20" }]);
    expect(ohneBefund.filter((b) => b.regelId === "TOUREN-QUAL-01")).toEqual([]);

    const mitBefund = branchenBefunde(m, DA, TAG, {
      personenImDienst: () => m.personen,
      qualGueltig: () => false,
      heute: "2026-06-20",
    });
    expect(mitBefund.some((b) => b.regelId === "TOUREN-QUAL-01" && b.stufe === "hinweis" && b.art === "branche")).toBe(true);
  });

  it("reicht qualGueltig und heute in branchenBefunde an lagerwellenBefunde (LAGER-QUAL-01) weiter", () => {
    const m = {
      id: "m-log",
      pakete: ["logistik"],
      personen: [{ id: "p1", vorname: "Sam", nachname: "Test", qualNachweise: [] }],
      qualifikationen: [{ id: "q-stapler", name: "Staplerschein", gueltigMonate: 12 }],
      lagerbereiche: [{
        id: "lb1",
        name: "Tor Nord",
        rampen: 2,
        nachweise: [],
        wellen: [{
          id: "w1",
          name: "Frühwelle",
          von: "06:00",
          bis: "10:00",
          soll: 1,
          spitzenlast: false,
          qualifikationen: ["q-stapler"],
        }],
      }],
      wellenPlan: { [`p1|${TAG}`]: { bereich: "lb1", welle: "w1" } },
      einstellungen: { branchenmodule: { lagerwellen: { an: true } } },
    };

    const aufrufe = [];
    const customOk = (_m, _p, qid, stichtag) => { aufrufe.push({ qid, stichtag }); return true; };
    const ohneBefund = branchenBefunde(m, DA, TAG, {
      personenImDienst: () => m.personen,
      qualGueltig: customOk,
      heute: "2026-06-22",
    });
    expect(aufrufe).toEqual([{ qid: "q-stapler", stichtag: "2026-06-22" }]);
    expect(ohneBefund.filter((b) => b.regelId === "LAGER-QUAL-01")).toEqual([]);

    const mitBefund = branchenBefunde(m, DA, TAG, {
      personenImDienst: () => m.personen,
      qualGueltig: () => false,
      heute: "2026-06-22",
    });
    expect(mitBefund.some((b) => b.regelId === "LAGER-QUAL-01" && b.stufe === "hinweis" && b.art === "branche")).toBe(true);
  });
});

describe("Surge-W02 (3): PB-35 branchenregelwerke.mjs — 8 Pakete & geschlossene Validierungs-/ArbZG-Lücken", () => {
  it("prüft alle 8 Z5-Branchenpakete auf ehrliche Defaults, geschlossene Gates und Export/Import-Roundtrip", () => {
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(REGELREGISTER_WIRKSAM_STANDARD).toBe(false);
    expect(Object.keys(Z5_BRANCHENPAKET_PROFILE).sort()).toEqual([...Z5_ACHT].sort());

    for (const pid of Z5_ACHT) {
      const rw = vorlageFuerBranchenpaket(pid);
      expect(rw.grundgeruest, pid).toBe(true);
      expect(rw.pruefstatus, pid).toBe("vorlaeufig");
      expect(istRegelwerkGrundgeruest(rw), pid).toBe(true);
      expect(validiereBranchenregelwerk(rw).ok, pid).toBe(true);
      expect(offenePflegefelderZaehlen(rw).anzahl, pid).toBeGreaterThanOrEqual(19);

      const wirkung = regelwerkWirkungStatus(rw);
      expect(wirkung.regelregisterWirksam, pid).toBe(false);
      expect(wirkung.tarifWirkung, pid).toBe("keine");
      expect(wirkung.darfProduktivAktivieren, pid).toBe(false);

      const exp = exportiereBranchenregelwerk(rw, { exportiertAm: "2026-12-26T12:00:00.000Z" });
      expect(exp.ok, pid).toBe(true);
      const imp = importiereBranchenregelwerk(exp.json);
      expect(imp.ok, pid).toBe(true);
      expect(imp.regelwerk.pruefstatus, pid).toBe("vorlaeufig");
      expect(imp.regelwerk.grundgeruest, pid).toBe(true);
    }
  });

  it("schließt Ganzzahl-Lücke (maxNachtschichtenFolge), minSchichtStunden > 10 h, negative Planwerte und offeneFreigaben", () => {
    // 1. Nicht-ganzzahlige maxNachtschichtenFolge darf validiereBranchenregelwerk nicht passieren
    const bruchNacht = vorlageKlonen("bdsw-wach-sicherheit");
    bruchNacht.schichtKorridore.maxNachtschichtenFolge.wert = 3.5;
    expect(validiereBranchenregelwerk(bruchNacht).ok).toBe(false);
    const ganzNacht = vorlageKlonen("bdsw-wach-sicherheit");
    ganzNacht.schichtKorridore.maxNachtschichtenFolge.wert = 3;
    expect(validiereBranchenregelwerk(ganzNacht).ok).toBe(true);
    expect(erzeugeBaukastenRegeln(ganzNacht).some((r) => r.id.endsWith("-NACHTFOLGE"))).toBe(true);

    // 2. Nicht-ganzzahlige ArbZG-Fristen werden abgewiesen
    const bruchArbzg = vorlageFuerBranchenpaket("industrie");
    bruchArbzg.ausgleich.ersatzruhetagSonntagTage.wert = 13.5;
    expect(validiereBranchenregelwerk(bruchArbzg).ok).toBe(false);

    // 3. minSchichtStunden > 10 h verletzt § 3 Satz 2 ArbZG auch wenn betrieblichMaxSchichtStunden null ist
    const minUeber10 = vorlageFuerBranchenpaket("logistik");
    expect(minUeber10.schichtKorridore.betrieblichMaxSchichtStunden.wert).toBeNull();
    minUeber10.schichtKorridore.minSchichtStunden.wert = 12;
    const minVal = validiereBranchenregelwerk(minUeber10);
    expect(minVal.ok).toBe(false);
    expect(minVal.arbzgVerstoesse.some((v) => v.includes("§ 3 Satz 2"))).toBe(true);

    // 4. Negative Eingaben in pruefePlanMitBranchenregelwerk sind niemals erfuellt
    const ind = vorlageFuerBranchenpaket("industrie");
    for (const negKtx of [
      { ruhezeitStunden: 11, schichtStunden: -2, pausenMinuten: 30 },
      { ruhezeitStunden: -1, schichtStunden: 8, pausenMinuten: 30 },
      { ruhezeitStunden: 11, schichtStunden: 8, pausenMinuten: -15 },
    ]) {
      const res = pruefePlanMitBranchenregelwerk(ind, negKtx);
      expect(res.ok, JSON.stringify(negKtx)).toBe(false);
      expect(res.status, JSON.stringify(negKtx)).toBe("verletzt");
      expect(res.befunde.some((b) => b.art === "eingabe" && b.sperrt === false), JSON.stringify(negKtx)).toBe(true);
    }

    // 5. offeneFreigaben halten istRegelwerkGrundgeruest true und verbieten grundgeruest: false
    const voll = vollAusgefuelltesRegelwerk("industrie");
    expect(validiereBranchenregelwerk(voll).ok).toBe(true);
    expect(istRegelwerkGrundgeruest(voll)).toBe(false);

    const mitOffenerFreigabe = { ...voll, offeneFreigaben: ["Mitbestimmung noch offen"] };
    expect(istRegelwerkGrundgeruest(mitOffenerFreigabe)).toBe(true);
    expect(validiereBranchenregelwerk(mitOffenerFreigabe).ok).toBe(false);

    // 6. bereinigeBranchenregelwerkVorlaeufig stuft alles außer gesetzlich_arbzg fail-closed herab
    const bereinigt = bereinigeBranchenregelwerkVorlaeufig(voll);
    expect(bereinigt.pruefstatus).toBe("vorlaeufig");
    expect(bereinigt.grundgeruest).toBe(true);
    expect(bereinigt.zuschlaege.nacht.pruefstatus).toBe("vorlaeufig");
    expect(bereinigt.pausenUndRuhezeit.ruhezeitMinStunden.quelle).toBe(QUELLE_GESETZ);
    expect(bereinigt.pausenUndRuhezeit.ruhezeitMinStunden.pruefstatus).toBe("geprueft");
    expect(validiereBranchenregelwerk(bereinigt).ok).toBe(true);
  });
});

describe("Surge-W02 (4): HTTP /api/branchenregelwerke speichern → exportieren Konsistenz", () => {
  let wurzel;
  let zustand;
  let handler;
  let B;
  let G;
  let laden;
  let sitzungAnlegen;
  const WIRT = "127.0.0.1:3000";

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w02-pb35-"));
    zustand = `${wurzel}-zustand`;
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ZUSTAND = zustand;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-surge-w02-nur-zum-testen-0123456789";
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) {
      schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    }
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    handler = (await import("../server/funktionen/branchenregelwerke.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    G = await import("../server/lib/gestalt.mjs");
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  }, 120000);

  afterAll(async () => {
    for (const d of [wurzel, zustand]) if (d) await rm(d, { recursive: true, force: true });
    delete process.env.CENTRIC_ZUSTAND;
  });

  it("stuft beim Speichern grundgeruest & verschachtelte pruefstatus fail-closed herab, sodass Export anschließend gültig bleibt", async () => {
    const bestand = G.personenAngleichen(G.uebergabenAngleichen({
      version: 9,
      mandanten: [{
        id: "m-w02",
        name: "Industriebetrieb Test",
        branche: "industrie",
        bundesland: "NW",
        status: "aktiv",
        einheiten: [{ id: "e1", name: "Halle 1", versatzTage: 0 }],
        dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
        zyklus: ["F", "-"],
        anker: "2026-01-05",
        einstellungen: { ruhezeit: 11, maxFolge: 6 },
        qualifikationen: [],
        personen: [{
          id: "l1",
          rolle: "leitung",
          vorname: "Leitung",
          nachname: "Test",
          status: "aktiv",
          eintritt: "2020-01-01",
          austritt: null,
          personalnummer: "PN-1",
          zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
          qualifikationen: [],
        }],
        abweichungen: {},
        abwesenheiten: [],
        anfragen: [],
        erfassung: {},
        einstempeln: {},
        protokoll: [],
      }],
    }));
    await B.bestandSchreiben(laden(), "w02-pb35-save", bestand, { durch: "Pruefung" });
    const token = (await sitzungAnlegen({
      bestand: "w02-pb35-save",
      name: "Leitung",
      rolle: "leitung",
      person: "l1",
      betrieb: 0,
      mandantId: "m-w02",
    }, 3600 * 1000)).token;

    const post = async (rumpf) => {
      const res = await handler(new Request(`http://${WIRT}/api/branchenregelwerke`, {
        method: "POST",
        headers: {
          host: WIRT,
          origin: `http://${WIRT}`,
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
          "x-forwarded-for": "10.88.0.2",
        },
        body: JSON.stringify(rumpf),
      }), {});
      return { status: res.status, daten: await res.json() };
    };

    const voll = vollAusgefuelltesRegelwerk("industrie");
    const sp = await post({ aktion: "speichern", regelwerk: voll });
    expect(sp.status).toBe(200);
    expect(sp.daten.ok).toBe(true);
    expect(sp.daten.regelwerk.pruefstatus).toBe("vorlaeufig");
    expect(sp.daten.regelwerk.grundgeruest).toBe(true);
    expect(sp.daten.regelwerk.zuschlaege.nacht.pruefstatus).toBe("vorlaeufig");
    expect(sp.daten.regelwerk.pausenUndRuhezeit.ruhezeitMinStunden.pruefstatus).toBe("geprueft");

    // Gespeichertes Regelwerk muss direkt wieder exportierbar & re-importierbar sein (kein 422 SCHEMA_UNGUELTIG)
    const exp = await post({ aktion: "exportieren", id: voll.id });
    expect(exp.status).toBe(200);
    expect(exp.daten.ok).toBe(true);
    expect(exp.daten.pruefsumme).toMatch(/^[0-9a-f]{64}$/);
    expect(importiereBranchenregelwerk(exp.daten.json).ok).toBe(true);

    // Array als kontext bei aktion: "pruefen" darf keine Planprüfung mit korruptem Spread auslösen
    const pr = await post({ aktion: "pruefen", regelwerk: voll, kontext: ["ungueltig"] });
    expect(pr.status).toBe(200);
    expect(pr.daten.planpruefung).toBeNull();
  }, 60000);
});
