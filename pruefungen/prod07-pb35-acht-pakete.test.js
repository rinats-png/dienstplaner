/* ==========================================================================
   PROD-07 — PB-35 Alle 8 aktiven Z5-Branchenpakete & Regelwerke

   Prüft end-to-end (Logik, HTTP, UI-SSR) ohne erfundene Tarifwerte:
     1. BDSW, AVR Diakonie & § 113c SGB XI über alle 8 Z5-Pakete
        (`grundgeruest: true`, `wert: null`, `REGELREGISTER_WIRKSAM === false`,
        FN-12-Trennung ambulant/vollstationär, § 43b-Ausschluss, `sperrt: false`).
     2. Import- & Schema-Validierung (Kopf-`version`/`gueltigAb`/`gueltigBis`,
        `vorgaengerId`, `branchen`-Duplikate, `exportiertAm` beim Import,
        Schad-JSON, ArbZG-Härte, fail-closed Herabstufung).
     3. Stichtags-Versionierung inkl. Jahreswechsel 2026 → 2027
        (`erzeugeBaukastenRegeln`, `pruefePlanMitBranchenregelwerk`,
        `regelwerkGeltungAmStichtag`, `waehleRegelwerkFuerStichtag`,
        `pruefeVersionsKette`, `tarifvorlagen.mjs` 2026→2027).
     4. Konflikterklärung zwischen Gesetz (ArbZG), Tarif und Betrieb
        (`erkenneRegelwerkKonflikte`, `erklaereRegelwerkKonflikte`,
        `konflikteGruppieren`).
     5. Mandanten- & Branchenisolation aller 8 Z5-Pakete im selben Raum über
        HTTP `/api/branchenregelwerke` (Null-Datenleck, Stichtagsabfrage 2026→2027).
     6. UI-Anzeige über alle 8 Branchenpakete (inkl. Mandanten-Autoauswahl)
        sowie streng personenfreie Betriebsrats-Ansicht (HTTP + SSR, Crystal 1.5).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  AKTIVE_Z5_BRANCHENPAKETE,
  ARBZG_HARTE_GRENZEN,
  BRANCHENREGELWERK_SCHEMA,
  BRANCHENREGELWERK_SCHEMA_VERSION,
  BRANCHENREGELWERK_VORLAGEN,
  QUELLE_BETRIEBLICH,
  QUELLE_GESETZ,
  REGELREGISTER_WIRKSAM_STANDARD,
  Z5_BRANCHENPAKET_PROFILE,
  berechneRegelwerkPruefsumme,
  bereinigeBranchenregelwerkFuerBetriebsrat,
  branchenregelwerkeSchluessel,
  erkenneRegelwerkKonflikte,
  erklaereRegelwerkKonflikte,
  erzeugeBaukastenRegeln,
  exportiereBranchenregelwerk,
  importiereBranchenregelwerk,
  istRegelwerkGrundgeruest,
  pruefePflegePersonalquoteS113c,
  pruefePlanMitBranchenregelwerk,
  pruefeVersionsKette,
  regelwerkGeltungAmStichtag,
  regelwerkWirkungStatus,
  validiereBranchenregelwerk,
  vorlageFuerBranchenpaket,
  vorlageKlonen,
  waehleRegelwerkFuerStichtag,
} from "../server/lib/branchenregelwerke.mjs";
import { REGELREGISTER_WIRKSAM } from "../server/lib/regelregister.mjs";
import {
  BRANCHEN_TARIFVORLAGEN_STATUS,
  TARIFVORLAGEN_GERUESTE,
  TARIFVORLAGEN_REGIONAL_ENTWUERFE,
  istGrundgeruest,
  pruefeTarifvorlage,
  tarifvorlageAnwendenVorschau,
  tarifvorlageHistorieAnhaengen,
  tarifvorlageNeueVersion,
} from "../server/lib/tarifvorlagen.mjs";
import { PEBEM_STANDARD_VERSIONEN } from "../server/lib/modul-pebem.mjs";
import { erstelleNachfolgefassung, konflikteGruppieren } from "../src/lib/branchenregelwerk-ui-hilfen.js";
import { betriebAnsichtErlaubt } from "../src/app/navigation.js";
import { BranchenregelwerkeEditor } from "../src/ansichten/BranchenregelwerkeEditor.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";

const ACHT_Z5 = Object.freeze([
  "industrie",
  "klinik",
  "pflege",
  "sicherheit",
  "ambulante_pflege",
  "logistik",
  "werk_objektschutz",
  "komplexe_wechselschicht",
]);

function regelwerkFuerJahr(paketId, jahr, extra = {}) {
  const rw = vorlageFuerBranchenpaket(paketId);
  rw.id = `paket-${paketId.replace(/_/g, "-")}-${jahr}`;
  rw.name = `${Z5_BRANCHENPAKET_PROFILE[paketId].label} ${jahr}`;
  rw.version = `${jahr}-entwurf-1`;
  rw.gueltigAb = `${jahr}-01-01`;
  rw.gueltigBis = `${jahr}-12-31`;
  return Object.assign(rw, extra);
}

describe("PROD-07 (1): BDSW, AVR Diakonie & § 113c SGB XI — ehrliches Grundgerüst für alle 8 Z5-Pakete", () => {
  it("hält alle 8 Z5-Pakete, Vorlagen-Gerüste und PeBeM strikt auf grundgeruest: true / wert: null (ohne D-05-PDFs)", () => {
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(REGELREGISTER_WIRKSAM_STANDARD).toBe(false);
    expect([...AKTIVE_Z5_BRANCHENPAKETE].sort()).toEqual([...ACHT_Z5].sort());
    expect(Object.keys(BRANCHEN_TARIFVORLAGEN_STATUS).sort()).toEqual([...ACHT_Z5].sort());

    for (const pid of ACHT_Z5) {
      const rw = vorlageFuerBranchenpaket(pid);
      expect(rw, pid).toBeTruthy();
      expect(rw.grundgeruest, pid).toBe(true);
      expect(rw.pruefstatus, pid).toBe("vorlaeufig");
      expect(istRegelwerkGrundgeruest(rw), pid).toBe(true);
      expect(validiereBranchenregelwerk(rw).ok, pid).toBe(true);
      expect(Object.values(rw.zuschlaege).every((z) => z.wert === null && z.quelle === QUELLE_BETRIEBLICH && z.aktiv === false), pid).toBe(true);
      expect(rw.pausenUndRuhezeit.ruhezeitMinStunden.wert, pid).toBe(ARBZG_HARTE_GRENZEN.ruhezeitMinStunden);
      expect(rw.pausenUndRuhezeit.ruhezeitMinStunden.quelle, pid).toBe(QUELLE_GESETZ);
      expect(BRANCHEN_TARIFVORLAGEN_STATUS[pid].grundgeruest, pid).toBe(true);
      expect(BRANCHEN_TARIFVORLAGEN_STATUS[pid].wertStatus, pid).toBe("unbestimmt_null");
    }

    for (const g of TARIFVORLAGEN_GERUESTE) {
      expect(g.grundgeruest, g.id).toBe(true);
      expect(g.pruefstatus, g.id).toBe("vorlaeufig");
      expect(istGrundgeruest(g, { heute: "2026-12-26" }), g.id).toBe(true);
      expect(g.zuschlagssaetze.every((z) => z.wert === null), g.id).toBe(true);
    }

    expect(PEBEM_STANDARD_VERSIONEN[0].anhaltswerte).toBeNull();
    expect(PEBEM_STANDARD_VERSIONEN[0].fachkraftAnteilZiel).toBeNull();
    expect(PEBEM_STANDARD_VERSIONEN[0].pruefstatus).toBe("vorlaeufig");

    const amb = vorlageFuerBranchenpaket("ambulante_pflege");
    const ambCheck = pruefePflegePersonalquoteS113c(amb, {
      heute: "2026-12-26",
      einheit: { fachkraefte: 3, pflegekraefte: 5 },
    });
    expect(ambCheck.zustand).toBe("nicht_anwendbar");
    expect(ambCheck.sperrt).toBe(false);
  });
});

describe("PROD-07 (2): Schema- & Import-Validierung inkl. Versionierungsmetadaten", () => {
  it("validiert Kopf-version, gueltigAb/gueltigVon/gueltigBis, vorgaengerId, branchen-Duplikate, stufe und Import-exportiertAm", () => {
    const okRw = regelwerkFuerJahr("sicherheit", 2026, { vorgaengerId: "paket-sicherheit-2025", vorgaengerVersion: "2025-1" });
    expect(validiereBranchenregelwerk(okRw).ok).toBe(true);

    const fehlerFaelle = [
      ["gueltigBis < gueltigAb", (r) => { r.gueltigAb = "2027-01-01"; r.gueltigBis = "2026-12-31"; }],
      ["ungültiges gueltigAb (30.02.)", (r) => { r.gueltigAb = "2027-02-30"; }],
      ["ungültiges gueltigBis", (r) => { r.gueltigBis = "2027-13-01"; }],
      ["Widerspruch gueltigAb vs gueltigVon", (r) => { r.gueltigAb = "2026-01-01"; r.gueltigVon = "2027-01-01"; }],
      ["version zu lang", (r) => { r.version = "v".repeat(65); }],
      ["version leer", (r) => { r.version = "   "; }],
      ["version Personenmerkmal", (r) => { r.version = "leistung-2026"; }],
      ["vorgaengerId ungültig", (r) => { r.vorgaengerId = "UNGUELTIG ID!"; }],
      ["vorgaengerVersion leer", (r) => { r.vorgaengerVersion = ""; }],
      ["branchen Duplikat", (r) => { r.branchen = ["sicherheit", "sicherheit"]; }],
      ["branchen Personenmerkmal", (r) => { r.branchen = ["krankheit"]; }],
    ];
    for (const [label, mut] of fehlerFaelle) {
      const rw = vorlageFuerBranchenpaket("sicherheit");
      mut(rw);
      expect(validiereBranchenregelwerk(rw).ok, label).toBe(false);
    }

    const avrBadStufe = vorlageKlonen("avr-diakonie-rahmen");
    avrBadStufe.bereitschaftsdienstStufen[0].stufe = "Leistungsstufe";
    expect(validiereBranchenregelwerk(avrBadStufe).ok).toBe(false);

    // Import lehnt manipulierte exportiertAm-Angabe ab (selbst bei gültiger Prüfsumme)
    const basis = vorlageFuerBranchenpaket("industrie");
    const badImport = {
      schema: BRANCHENREGELWERK_SCHEMA,
      schemaVersion: BRANCHENREGELWERK_SCHEMA_VERSION,
      exportiertAm: "kein-iso-zeitstempel",
      pruefsumme: berechneRegelwerkPruefsumme(basis),
      regelwerk: basis,
    };
    const impErg = importiereBranchenregelwerk(JSON.stringify(badImport));
    expect(impErg.ok).toBe(false);
    expect(impErg.code).toBe("ZEITSTEMPEL_UNGUELTIG");

    // Gültiger Roundtrip mit 2027-Geltungsdaten stuft fail-closed auf vorlaeufig herab
    const rw2027 = regelwerkFuerJahr("klinik", 2027);
    rw2027.pruefstatus = "geprueft";
    const exp = exportiereBranchenregelwerk(rw2027, { exportiertAm: "2026-12-26T18:00:00.000Z" });
    expect(exp.ok).toBe(true);
    const impOk = importiereBranchenregelwerk(exp.json);
    expect(impOk.ok).toBe(true);
    expect(impOk.regelwerk.gueltigAb).toBe("2027-01-01");
    expect(impOk.regelwerk.gueltigBis).toBe("2027-12-31");
    expect(impOk.regelwerk.pruefstatus).toBe("vorlaeufig");
    expect(impOk.regelwerk.grundgeruest).toBe(true);
  });
});

describe("PROD-07 (3): Stichtags-Versionierung & Jahreswechsel 2026 → 2027", () => {
  it("propagiert Geltungsdaten in erzeugeBaukastenRegeln nur auf betriebliche Regeln — ArbZG bleibt unbefristet zwingend", () => {
    const rw2026 = regelwerkFuerJahr("pflege", 2026);
    rw2026.pausenUndRuhezeit.betrieblicheRuhezeitStunden.wert = 12;
    rw2026.pausenUndRuhezeit.betrieblicheRuhezeitStunden.fundstelle = "BV Pflege 2026 § 4";
    rw2026.schichtKorridore.betrieblichMaxSchichtStunden.wert = 9;
    rw2026.schichtKorridore.betrieblichMaxSchichtStunden.gueltigAb = "2026-06-01";
    rw2026.schichtKorridore.betrieblichMaxSchichtStunden.gueltigBis = "2026-12-31";

    const regeln = erzeugeBaukastenRegeln(rw2026);
    for (const arbzg of regeln.filter((r) => r.id.includes("-ARBZG-"))) {
      expect(arbzg.gueltigAb, arbzg.id).toBeNull();
      expect(arbzg.gueltigBis, arbzg.id).toBeNull();
    }
    const betrRuhe = regeln.find((r) => r.id.endsWith("-BETRIEB-RUHEZEIT"));
    expect(betrRuhe).toMatchObject({ gueltigAb: "2026-01-01", gueltigBis: "2026-12-31" });
    const betrSchicht = regeln.find((r) => r.id.endsWith("-BETRIEB-SCHICHTDAUER"));
    expect(betrSchicht).toMatchObject({ gueltigAb: "2026-06-01", gueltigBis: "2026-12-31" });

    // Stichtag 2026-12-31: betriebliche Ruhezeit (12 h) wirkt hinweisgebend bei 11.5 h
    const ende2026 = pruefePlanMitBranchenregelwerk(rw2026, {
      ruhezeitStunden: 11.5,
      schichtStunden: 8,
      pausenMinuten: 30,
      stichtag: "2026-12-31",
    });
    expect(ende2026.geltungAmStichtag.status).toBe("aktiv");
    expect(ende2026.sperrt).toBe(false);
    expect(ende2026.befunde.some((b) => b.regelId.endsWith("-BETRIEB-RUHEZEIT") && b.stufe === "hinweis")).toBe(true);

    // Stichtag 2027-01-01: betriebliche 2026-Regel ist abgelaufen (nicht_anwendbar), aber ArbZG 11 h sperrt weiterhin!
    const start2027OkArbzg = pruefePlanMitBranchenregelwerk(rw2026, {
      ruhezeitStunden: 11.5,
      schichtStunden: 8,
      pausenMinuten: 30,
      stichtag: "2027-01-01",
    });
    expect(start2027OkArbzg.geltungAmStichtag.status).toBe("abgelaufen");
    expect(start2027OkArbzg.wirkung.geltungStatus).toBe("abgelaufen");
    expect(start2027OkArbzg.wirkung.darfProduktivAktivieren).toBe(false);
    expect(start2027OkArbzg.ergebnisse.find((e) => e.regelId.endsWith("-BETRIEB-RUHEZEIT"))?.status).toBe("nicht_anwendbar");
    expect(start2027OkArbzg.befunde).toEqual([]);

    const start2027ArbzgVerletzt = pruefePlanMitBranchenregelwerk(rw2026, {
      ruhezeitStunden: 10,
      schichtStunden: 8,
      pausenMinuten: 30,
      stichtag: "2027-01-01",
    });
    expect(start2027ArbzgVerletzt.sperrt).toBe(true);
    expect(start2027ArbzgVerletzt.befunde.some((b) => b.art === "arbzg" && b.sperrt === true)).toBe(true);

    // Ungültiger Stichtag wird fail-closed als Eingabefehler gemeldet
    const badTag = pruefePlanMitBranchenregelwerk(rw2026, {
      ruhezeitStunden: 11,
      schichtStunden: 8,
      pausenMinuten: 30,
      stichtag: "2027-02-30",
    });
    expect(badTag.ok).toBe(false);
    expect(badTag.befunde.some((b) => b.art === "eingabe")).toBe(true);
  });

  it("löst nahtlosen 2026 → 2027 Wechsel, Geltungslücken, Überlappungen und Ablauf über alle 8 Pakete deterministisch auf", () => {
    for (const pid of ACHT_Z5) {
      const f26 = regelwerkFuerJahr(pid, 2026);
      const f27 = regelwerkFuerJahr(pid, 2027);

      const kette = pruefeVersionsKette([f27, f26], { stichtag: "2027-01-01" });
      expect(kette.ok, pid).toBe(true);
      expect(kette.nahtlos, pid).toBe(true);
      expect(kette.ueberlappungen, pid).toEqual([]);
      expect(kette.luecken, pid).toEqual([]);

      const am31 = waehleRegelwerkFuerStichtag([f26, f27], "2026-12-31", { branche: pid });
      expect(am31.ok, pid).toBe(true);
      expect(am31.code, pid).toBe("AKTIV");
      expect(am31.aktiv.id, pid).toBe(f26.id);
      expect(am31.naechsteFassung.id, pid).toBe(f27.id);

      const am01 = waehleRegelwerkFuerStichtag([f26, f27], "2027-01-01", { branche: pid });
      expect(am01.ok, pid).toBe(true);
      expect(am01.code, pid).toBe("AKTIV");
      expect(am01.aktiv.id, pid).toBe(f27.id);
      expect(am01.vorherigeFassung.id, pid).toBe(f26.id);
    }

    // Lücke am 2027-01-01 (2026 endet 12-31, 2027 startet erst 01-02) -> gesetzlicher Rückfall
    const f26 = regelwerkFuerJahr("logistik", 2026);
    const f27Spaet = regelwerkFuerJahr("logistik", 2027, { gueltigAb: "2027-01-02" });
    const lueckenKette = pruefeVersionsKette([f26, f27Spaet]);
    expect(lueckenKette.ok).toBe(true);
    expect(lueckenKette.nahtlos).toBe(false);
    expect(lueckenKette.luecken).toHaveLength(1);
    expect(lueckenKette.luecken[0].lueckeVon).toBe("2027-01-01");
    const amLuecke = waehleRegelwerkFuerStichtag([f26, f27Spaet], "2027-01-01");
    expect(amLuecke.code).toBe("ABGELAUFEN");
    expect(amLuecke.aktiv).toBeNull();
    expect(amLuecke.gesetzlicherRueckfall).toBe(true);

    // Überlappung am 2027-01-01 -> fail-closed ohne stillschweigende Auswahl
    const f26Lang = regelwerkFuerJahr("sicherheit", 2026, { gueltigBis: "2027-01-15" });
    const f27Neu = regelwerkFuerJahr("sicherheit", 2027);
    const ueberlapp = waehleRegelwerkFuerStichtag([f26Lang, f27Neu], "2027-01-01");
    expect(ueberlapp.ok).toBe(false);
    expect(ueberlapp.code).toBe("UEBERLAPPUNG");
    expect(ueberlapp.aktiv).toBeNull();
    expect(ueberlapp.gesetzlicherRueckfall).toBe(true);
    expect(pruefeVersionsKette([f26Lang, f27Neu]).ok).toBe(false);

    // Abgelaufen ohne 2027-Nachfolger
    const nur26 = waehleRegelwerkFuerStichtag([f26], "2027-01-01");
    expect(nur26.code).toBe("ABGELAUFEN");
    expect(nur26.aktiv).toBeNull();
    expect(nur26.gesetzlicherRueckfall).toBe(true);
    expect(regelwerkGeltungAmStichtag(f26, "2027-01-01").status).toBe("abgelaufen");
    expect(regelwerkWirkungStatus(f26, { regelregisterWirksam: true, stichtag: "2027-01-01" }).darfProduktivAktivieren).toBe(false);
  });

  it("prüft 2026 → 2027 Übergang in tarifvorlagen.mjs (NRW/Bayern Ablauf zum 31.12.2026, BW aktiv in 2027, Neue Version)", () => {
    const nw = TARIFVORLAGEN_REGIONAL_ENTWUERFE.find((v) => v.id === "bdsw-nw-2025");
    const bw = TARIFVORLAGEN_REGIONAL_ENTWUERFE.find((v) => v.id === "bdsw-bw-2026");
    expect(nw && bw).toBeTruthy();

    const mBasis = { id: "m-t27", einstellungen: {}, zuschlaege: [], bereitschaftStufen: [], monatsabschluss: {} };
    const nw2026 = tarifvorlageAnwendenVorschau(mBasis, nw, { wirksamAb: "2026-12-31", heute: "2026-12-26" });
    expect(nw2026.ok).toBe(true);
    expect(nw2026.warnungen.some((w) => w.includes("außerhalb des Gültigkeitszeitraums"))).toBe(false);

    const nw2027 = tarifvorlageAnwendenVorschau(mBasis, nw, { wirksamAb: "2027-01-01", heute: "2027-01-01" });
    expect(nw2027.ok).toBe(true);
    expect(nw2027.anwendbar).toBe(false);
    expect(nw2027.warnungen.some((w) => w.includes("außerhalb des Gültigkeitszeitraums"))).toBe(true);

    // Auch pruefeTarifvorlage warnt ab 2027-01-01 vor abgelaufenen vorläufigen 2026-Entwürfen (ohne kanonischen Status zu fälschen)
    const by = TARIFVORLAGEN_REGIONAL_ENTWUERFE.find((v) => v.id === "bdsw-by-2025");
    expect(by).toBeTruthy();
    expect(pruefeTarifvorlage(nw, { heute: "2026-12-31" }).warnungen.some((w) => w.includes("Gültigkeitszeitraum abgelaufen"))).toBe(false);
    const nwPruef2027 = pruefeTarifvorlage(nw, { heute: "2027-01-01" });
    const byPruef2027 = pruefeTarifvorlage(by, { heute: "2027-01-01" });
    expect(nwPruef2027.pruefstatus).toBe("vorlaeufig");
    expect(nwPruef2027.warnungen.some((w) => w.includes("Gültigkeitszeitraum abgelaufen (gueltigBis: 2026-12-31)"))).toBe(true);
    expect(byPruef2027.warnungen.some((w) => w.includes("Gültigkeitszeitraum abgelaufen (gueltigBis: 2026-12-31)"))).toBe(true);
    expect(pruefeTarifvorlage(bw, { heute: "2027-01-01" }).warnungen.some((w) => w.includes("Gültigkeitszeitraum abgelaufen"))).toBe(false);

    const bw2027 = tarifvorlageAnwendenVorschau(mBasis, bw, { wirksamAb: "2027-01-01", heute: "2027-01-01" });
    expect(bw2027.ok).toBe(true);
    expect(bw2027.warnungen.some((w) => w.includes("außerhalb des Gültigkeitszeitraums"))).toBe(false);

    // Neue Fassung 2027-entwurf-1 setzt Prüfstatus fail-closed zurück und erweitert Historie
    const h0 = tarifvorlageHistorieAnhaengen([], {
      vorlage: bw,
      am: "2026-12-26T10:00:00.000Z",
      durch: "leitung-test",
      aktion: "entwurf-angelegt",
      heute: "2026-12-26",
    });
    expect(h0.ok).toBe(true);
    const v27 = tarifvorlageNeueVersion(bw, h0.historie, {
      version: "2027-entwurf-1",
      begruendung: "Jahreswechsel-Prüfung für die Tarifperiode 2027.",
      durch: "leitung-test",
      am: "2026-12-26T11:00:00.000Z",
    }, { heute: "2026-12-26" });
    expect(v27.ok).toBe(true);
    expect(v27.vorlage.version).toBe("2027-entwurf-1");
    expect(v27.vorlage.pruefstatus).toBe("vorlaeufig");
    expect(v27.vorlage.grundgeruest).toBe(true);
    expect(pruefeTarifvorlage(v27.vorlage, { heute: "2027-01-01" }).ok).toBe(true);
  });
});

describe("PROD-07 (4): Konflikterklärung zwischen Gesetz (ArbZG), Tarif und Betrieb", () => {
  it("erklärt Vorrang von ArbZG gegenüber Betrieb/Tarif sowie Günstigkeitsprinzip & Bestandsschutz bei Abweichungen", () => {
    const rw = regelwerkFuerJahr("klinik", 2026);
    rw.pausenUndRuhezeit.betrieblicheRuhezeitStunden.wert = 12;
    rw.schichtKorridore.betrieblichMaxSchichtStunden.wert = 9;
    rw.schichtKorridore.wochenstunden.wert = 38.5;
    rw.schichtKorridore.nachtfensterVon.wert = "21:00";
    rw.schichtKorridore.nachtfensterBis.wert = "06:00";
    rw.schichtKorridore.maxNachtschichtenFolge.wert = 3;
    rw.zuschlaege.nacht.gueltigAb = "2027-01-01"; // disjunkt zu 2026!

    const mandant = {
      id: "m-konflikt",
      pakete: ["sicherheit"], // bewusste Branchenabweichung zu klinik
      bereitschaftStufen: [{ id: "st1", name: "Stufe A", faktor: 0.25 }],
      einstellungen: {
        ruhezeit: 11,
        maxTagesstunden: 12, // verletzt § 3 ArbZG!
        ausgleichWochen: 30, // verletzt § 3 ArbZG!
        pausen: { ab6h: 20, ab9h: 30 }, // verletzt § 4 ArbZG!
        wochenstunden: 40,
        nachtVon: "23:00",
        nachtBis: "06:00",
        maxNachtFolge: 5,
      },
    };

    const konflikte = erkenneRegelwerkKonflikte(rw, mandant, { stichtag: "2027-01-01" });
    const codes = konflikte.map((k) => k.code);
    expect(codes).toEqual(expect.arrayContaining([
      "FELD_GELTUNG_AUSSERHALB_REGELWERK",
      "REGELWERK_STICHTAG_ABGELAUFEN",
      "MANDANT_MAX_TAG_UEBER_GESETZ",
      "MANDANT_PAUSE_6H_UNTER_GESETZ",
      "MANDANT_PAUSE_9H_UNTER_GESETZ",
      "MANDANT_AUSGLEICH_UEBER_GESETZ",
      "MANDANT_RUHEZEIT_ABWEICHUNG",
      "MANDANT_WOCHENSTUNDEN_ABWEICHUNG",
      "MANDANT_NACHTFENSTER_ABWEICHUNG",
      "MANDANT_NACHTFOLGE_ABWEICHUNG",
      "REGELWERK_BRANCHE_ABWEICHUNG",
      "MANDANT_BEREITSCHAFT_SCHABLONE",
    ]));

    for (const k of konflikte) {
      expect(Array.isArray(k.ebenen) && k.ebenen.length > 0, k.code).toBe(true);
      expect(typeof k.vorrang, k.code).toBe("string");
      expect(typeof k.erklaerung && k.erklaerung.length > 20, k.code).toBe(true);
    }

    const erklaerung = erklaereRegelwerkKonflikte(rw, mandant, { stichtag: "2027-01-01" });
    expect(erklaerung.rangfolge).toEqual(["gesetzlich", "tariflich", "betrieblich"]);
    expect(erklaerung.kritisch).toBeGreaterThanOrEqual(4);
    expect(erklaerung.nachVorrang.gesetzlich).toBeGreaterThanOrEqual(4);
    expect(erklaerung.zusammenfassung).toContain("ArbZG");

    // Auch in konflikteGruppieren bleiben ebenen/vorrang/rechtsgrundlage/erklaerung erhalten
    const gruppiert = konflikteGruppieren(erklaerung.konflikte);
    expect(gruppiert.gesamt).toBe(erklaerung.konflikte.length);
    const rechtGruppe = gruppiert.gruppen.find((g) => g.schluessel === "recht");
    expect(rechtGruppe).toBeTruthy();
    expect(rechtGruppe.eintraege.some((e) => e.vorrang === "gesetzlich" && e.erklaerung)).toBe(true);
  });
});

describe("PROD-07 (5): HTTP /api/branchenregelwerke — 8-Branchen-Mandantenisolation, 2026→2027 & BR-PII-Freiheit", () => {
  let wurzel;
  let zustand;
  let laden;
  let handler;
  let B;
  let G;
  let sitzungAnlegen;
  let seq = 0;

  const anfrage = async (pfad, { methode = "GET", rumpf, token } = {}) => {
    seq += 1;
    const headers = {
      host: WIRT,
      origin: `http://${WIRT}`,
      "x-forwarded-for": `10.97.${Math.floor(seq / 250) % 250}.${(seq % 250) + 1}`,
    };
    if (methode !== "GET") headers["content-type"] = "application/json";
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await handler(new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
    }), {});
    const text = await res.text();
    let daten = {};
    try { daten = JSON.parse(text); } catch { /* leer */ }
    return { status: res.status, text, daten };
  };

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-prod07-"));
    zustand = `${wurzel}-zustand`;
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ZUSTAND = zustand;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-prod07-pb35-nur-zum-testen-0123456789";

    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) {
      schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 200_000 };
    }
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    handler = (await import("../server/funktionen/branchenregelwerke.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    G = await import("../server/lib/gestalt.mjs");
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  }, 120_000);

  afterAll(async () => {
    for (const d of [wurzel, zustand]) if (d) await rm(d, { recursive: true, force: true });
    delete process.env.CENTRIC_ZUSTAND;
  });

  it("isoliert alle 8 Branchenpakete im SELBEN Raum (Null-Datenleck), löst ?stichtag 2026→2027 auf und filtert BR streng personenfrei", async () => {
    const mandanten = ACHT_Z5.map((pid, idx) => ({
      id: `m-${pid}`,
      name: `Betrieb ${pid}`,
      branche: pid,
      pakete: [pid],
      bundesland: "NW",
      status: "aktiv",
      einheiten: [{ id: `e-${idx}`, name: `Bereich ${pid}`, versatzTage: 0 }],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
      zyklus: ["F", "-"],
      anker: "2026-01-05",
      einstellungen: { ruhezeit: 11, maxFolge: 6 },
      qualifikationen: [{ id: "msg", name: "Masernschutz (§ 20 IfSG)", nurStatus: true }],
      personen: [
        {
          id: `l-${idx}`,
          rolle: "leitung",
          vorname: `GeheimLeitungVor${idx}`,
          nachname: `GeheimLeitungNach${idx}`,
          status: "aktiv",
          eintritt: "2020-01-01",
          austritt: null,
          personalnummer: `PN-SECRET-${idx}`,
          email: `geheim${idx}@example.test`,
          zugehoerigkeit: [{ ab: "2020-01-01", einheitId: `e-${idx}` }],
          qualifikationen: [],
        },
        {
          id: `br-${idx}`,
          rolle: "betriebsrat",
          vorname: `RatVor${idx}`,
          nachname: `RatNach${idx}`,
          status: "aktiv",
          eintritt: "2020-01-01",
          austritt: null,
          personalnummer: `PN-BR-${idx}`,
          zugehoerigkeit: [{ ab: "2020-01-01", einheitId: `e-${idx}` }],
          qualifikationen: [],
        },
      ],
      abweichungen: {},
      abwesenheiten: [],
      anfragen: [],
      erfassung: {},
      einstempeln: {},
      protokoll: [],
    }));

    const raum = "prod07-acht-branchen";
    await B.bestandSchreiben(
      laden(),
      raum,
      G.personenAngleichen(G.uebergabenAngleichen({ version: 9, mandanten })),
      { durch: "Prod07Test" },
    );

    const tokensLeitung = {};
    const tokensBr = {};
    for (let idx = 0; idx < ACHT_Z5.length; idx += 1) {
      const pid = ACHT_Z5[idx];
      tokensLeitung[pid] = (await sitzungAnlegen({
        bestand: raum,
        name: `Leitung ${pid}`,
        rolle: "leitung",
        person: `l-${idx}`,
        betrieb: idx,
        mandantId: `m-${pid}`,
      }, 3600 * 1000)).token;
      tokensBr[pid] = (await sitzungAnlegen({
        bestand: raum,
        name: `BR ${pid}`,
        rolle: "betriebsrat",
        person: `br-${idx}`,
        betrieb: idx,
        mandantId: `m-${pid}`,
      }, 3600 * 1000)).token;
    }

    // Jeder der 8 Mandanten speichert je eine 2026- und 2027-Fassung
    for (const pid of ACHT_Z5) {
      for (const jahr of [2026, 2027]) {
        const rw = regelwerkFuerJahr(pid, jahr);
        const sp = await anfrage("/api/branchenregelwerke", {
          methode: "POST",
          token: tokensLeitung[pid],
          rumpf: { aktion: "speichern", regelwerk: rw },
        });
        expect(sp.status, `${pid}-${jahr}`).toBe(200);
        expect(sp.daten.ok, `${pid}-${jahr}`).toBe(true);
        expect(sp.daten.eintrag.gueltigAb, `${pid}-${jahr}`).toBe(`${jahr}-01-01`);
        expect(sp.daten.eintrag.gueltigBis, `${pid}-${jahr}`).toBe(`${jahr}-12-31`);
        expect(sp.daten.konfliktErklaerung.rangfolge).toEqual(["gesetzlich", "tariflich", "betrieblich"]);
      }
    }

    // Strenge Cross-Branch-Isolation & 2026 -> 2027 Stichtagsauflösung je Mandant
    for (let idx = 0; idx < ACHT_Z5.length; idx += 1) {
      const pid = ACHT_Z5[idx];
      const fremdPid = ACHT_Z5[(idx + 1) % ACHT_Z5.length];

      // Fremder Mandant im selben Raum -> 404 (GET & POST)
      expect((await anfrage(`/api/branchenregelwerke?mandantId=m-${fremdPid}`, { token: tokensLeitung[pid] })).status, `${pid}→${fremdPid}`).toBe(404);
      expect((await anfrage("/api/branchenregelwerke", {
        methode: "POST",
        token: tokensLeitung[pid],
        rumpf: { aktion: "loeschen", mandantId: `m-${fremdPid}`, id: `paket-${fremdPid.replace(/_/g, "-")}-2026` },
      })).status, `post ${pid}→${fremdPid}`).toBe(404);

      // GET mit Stichtag 2026-12-31 vs 2027-01-01 liefert exakt nur eigene Fassungen (Null-Datenleck)
      const g26 = await anfrage("/api/branchenregelwerke?stichtag=2026-12-31", { token: tokensLeitung[pid] });
      expect(g26.status, pid).toBe(200);
      expect(g26.daten.regelwerke, pid).toHaveLength(2);
      expect(g26.daten.regelwerke.every((e) => e.id.startsWith(`paket-${pid.replace(/_/g, "-")}-`)), pid).toBe(true);
      expect(g26.daten.versionsKette.nahtlos, pid).toBe(true);
      expect(g26.daten.versionsAuswahl.aktiv.id, pid).toBe(`paket-${pid.replace(/_/g, "-")}-2026`);
      expect(g26.text, `kein fremd-leak ${pid}`).not.toContain(`paket-${fremdPid.replace(/_/g, "-")}-`);

      const g27 = await anfrage("/api/branchenregelwerke?stichtag=2027-01-01", { token: tokensLeitung[pid] });
      expect(g27.status, pid).toBe(200);
      expect(g27.daten.versionsAuswahl.aktiv.id, pid).toBe(`paket-${pid.replace(/_/g, "-")}-2027`);
    }

    // Ungültiger Stichtag -> 422 STICHTAG_UNGUELTIG
    const badStichtag = await anfrage("/api/branchenregelwerke?stichtag=2027-02-30", { token: tokensLeitung.pflege });
    expect([badStichtag.status, badStichtag.daten.code]).toEqual([422, "STICHTAG_UNGUELTIG"]);

    // BR PII-Freiheit: selbst bei künstlich eingeschleusten Fremdfeldern in der Ablage darf BR 0 PII erhalten
    const keyPflege = branchenregelwerkeSchluessel(raum, "m-pflege");
    const rohAbl = await laden().get(keyPflege, { type: "json" });
    rohAbl.regelwerke[0].geaendertVon = "l-2";
    rohAbl.regelwerke[0].personName = "GeheimLeitungVor2 GeheimLeitungNach2";
    rohAbl.regelwerke[0].personalnummer = "PN-SECRET-2";
    await laden().setJSON(keyPflege, rohAbl);

    const gBr = await anfrage("/api/branchenregelwerke?stichtag=2027-01-01", { token: tokensBr.pflege });
    expect(gBr.status).toBe(200);
    expect(gBr.daten.darfSchreiben).toBe(false);
    expect(gBr.daten.regelwerke).toHaveLength(2);
    expect(gBr.daten.regelwerke[0].gespeichertAm).toMatch(/^\d{4}-\d{2}$/);
    expect(gBr.daten.regelwerke[0].geaendertVon).toBeUndefined();
    expect(gBr.daten.regelwerke[0].personName).toBeUndefined();
    expect(gBr.daten.regelwerke[0].personalnummer).toBeUndefined();
    expect(gBr.text).not.toContain("GeheimLeitungVor");
    expect(gBr.text).not.toContain("GeheimLeitungNach");
    expect(gBr.text).not.toContain("PN-SECRET");
    expect(gBr.text).not.toContain("geheim2@example.test");
    expect(bereinigeBranchenregelwerkFuerBetriebsrat(null)).toBeNull();
  }, 60_000);
});

describe("PROD-07 (6): UI BranchenregelwerkeEditor — alle 8 Pakete, Konflikterklärung, 2026→2027 & BR PII-frei", () => {
  it("wählt je gebuchtem Z5-Branchenpaket automatisch das passende Grundgerüst (wie in App.jsx ohne initialVorlageId)", () => {
    for (const pid of ACHT_Z5) {
      const sitz = {
        rolle: "leitung",
        person: { id: "l1", rolle: "leitung", vorname: "GeheimVor", nachname: "GeheimNach" },
        mandant: {
          id: `m-${pid}`,
          branche: pid,
          pakete: [pid],
          einstellungen: { ruhezeit: 11 },
        },
      };
      const html = renderToStaticMarkup(h(BranchenregelwerkeEditor, { sitz, eingebettet: true }));
      expect(html, pid).toContain(Z5_BRANCHENPAKET_PROFILE[pid].label);
      expect(html, pid).toContain("Grundgerüst");
      expect(html, pid).toContain("noch zu pflegen");
      expect(html, pid).toContain("Gültig ab");
      expect(html, pid).toContain("Gültig bis");
      if (pid === "sicherheit" || pid === "werk_objektschutz") {
        expect(html, pid).toContain("§ 34a");
        expect(html, pid).not.toContain("Personalbemessung (§ 113c SGB XI)");
      } else if (pid === "pflege" || pid === "klinik" || pid === "ambulante_pflege") {
        expect(html, pid).toContain("Personalbemessung (§ 113c SGB XI)");
        expect(html, pid).toContain("Bereitschaftsdienststufen I bis III");
      } else {
        expect(html, pid).not.toContain("§ 34a");
        expect(html, pid).not.toContain("Bereitschaftsdienststufen I bis III");
      }
      expect(html, pid).not.toMatch(/\b(?:PB-35|W12|P31|Crystal\s+1\.\d|Version\s+\d|v\d+\.\d+)\b/i);
    }
  });

  it("rendert Konflikterklärung (Gesetz/Tarif/Betrieb), 2026→2027 Ablauf-Pille und streng personenfreie BR-Ansicht", async () => {
    const rw2026 = regelwerkFuerJahr("klinik", 2026);
    const sitzBr = {
      rolle: "betriebsrat",
      person: {
        id: "br1",
        rolle: "betriebsrat",
        vorname: "GeheimBrVorname",
        nachname: "GeheimBrNachname",
      },
      mandant: {
        id: "m-klinik-br",
        branche: "klinik",
        pakete: ["klinik"],
        einstellungen: { ruhezeit: 9, maxTagesstunden: 12 },
        personen: [
          {
            id: "p-secret",
            vorname: "ErikaGeheim99",
            nachname: "MustermannGeheim99",
            personalnummer: "PN-999999",
            email: "erika.geheim@example.test",
            iban: "DE00000000000000000000",
            mutterschutz: true,
          },
        ],
      },
    };

    const brHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      sitz: sitzBr,
      initialRegelwerk: rw2026,
      stichtag: "2027-01-01",
      eingebettet: true,
    }));

    expect(brHtml).toContain("Betriebsrat, ohne personenbezogene Daten");
    expect(brHtml).toContain("abgelaufen");
    expect(brHtml).toContain("Vorrang: Gesetz (ArbZG)");
    expect(brHtml).toContain("Gesetz");
    expect(brHtml).toContain("Betrieb");
    expect(brHtml).toContain("ArbZG § 5 Abs. 1");
    expect(brHtml).toContain("ArbZG § 3 Satz 2");

    // Null PII in BR SSR-Ausgabe
    for (const pii of [
      "GeheimBrVorname",
      "GeheimBrNachname",
      "ErikaGeheim99",
      "MustermannGeheim99",
      "PN-999999",
      "erika.geheim@example.test",
      "DE00000000000000000000",
      "mutterschutz",
    ]) {
      expect(brHtml, `PII ${pii}`).not.toContain(pii);
    }

    // Crystal 1.5 Guard: 0 Inline-Stile, 0 Farb-Literale, 0 window.confirm/prompt, 0 Versionslabels
    const quelle = await readFile(path.join(WURZEL, "src/ansichten/BranchenregelwerkeEditor.jsx"), "utf8");
    const ohneKommentar = quelle.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(ohneKommentar).not.toMatch(/style\s*=\s*\{\{/);
    expect(ohneKommentar).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(ohneKommentar).not.toMatch(/window\.(?:confirm|prompt)\s*\(/);
    expect(brHtml).not.toMatch(/\b(?:PB-35|W12|P31|Crystal\s+1\.\d|Version\s+\d|v\d+\.\d+)\b/i);
  });
});

describe("PROD-07 (7): P1-Regressionen (Multi-Branch, Stichtag-UI, Nachfolge/Löschen, BR-Zugang, Allowlist/PII)", () => {
  it("P1-1: pruefeVersionsKette und waehleRegelwerkFuerStichtag trennen unabhängige Branchenfamilien ohne falsche UEBERLAPPUNG", () => {
    const si26 = regelwerkFuerJahr("sicherheit", 2026);
    const pf26 = regelwerkFuerJahr("pflege", 2026);
    const kette = pruefeVersionsKette([si26, pf26], { stichtag: "2026-06-01" });
    expect(kette.ok).toBe(true);
    expect(kette.nahtlos).toBe(true);
    expect(kette.ueberlappungen).toEqual([]);
    expect(kette.luecken).toEqual([]);
    expect(kette.gruppen).toHaveLength(2);

    const auswahl = waehleRegelwerkFuerStichtag([si26, pf26], "2026-06-01");
    expect(auswahl.ok).toBe(true);
    expect(auswahl.code).toBe("MEHRERE_GRUPPEN");
    expect(auswahl.aktiv).toBeNull();
    expect(auswahl.gesetzlicherRueckfall).toBe(false);

    const gefiltert = waehleRegelwerkFuerStichtag([si26, pf26], "2026-06-01", { branche: "sicherheit", familie: "bdsw" });
    expect(gefiltert.ok).toBe(true);
    expect(gefiltert.code).toBe("AKTIV");
    expect(gefiltert.aktiv.id).toBe(si26.id);

    // Echte Überlappung innerhalb derselben Branche bleibt fail-closed
    const si26b = regelwerkFuerJahr("sicherheit", 2026, { id: "paket-sicherheit-2026-b" });
    const ueber = pruefeVersionsKette([si26, si26b], { stichtag: "2026-06-01" });
    expect(ueber.ok).toBe(false);
    expect(ueber.ueberlappungen).toHaveLength(1);
    const auswUeber = waehleRegelwerkFuerStichtag([si26, si26b], "2026-06-01");
    expect(auswUeber.ok).toBe(false);
    expect(auswUeber.code).toBe("UEBERLAPPUNG");
    expect(auswUeber.gesetzlicherRueckfall).toBe(true);

    // Auch bei gemischten Gruppen mit einer überlappenden Gruppe bleibt waehleRegelwerkFuerStichtag fail-closed
    const gemischtUeber = waehleRegelwerkFuerStichtag([si26, si26b, pf26], "2026-06-01");
    expect(gemischtUeber.ok).toBe(false);
    expect(gemischtUeber.code).toBe("UEBERLAPPUNG");
    expect(gemischtUeber.gesetzlicherRueckfall).toBe(true);
  });

  it("P1-1 (HTTP): GET /api/branchenregelwerke unterstützt ?branche=/?familie= und vermeidet Cross-Branch-Kollision", async () => {
    const wurzel = await mkdtemp(path.join(tmpdir(), "centric-pb35-p1-"));
    const zustand = `${wurzel}-zustand`;
    const altDaten = process.env.CENTRIC_DATEN;
    const altZustand = process.env.CENTRIC_ZUSTAND;
    const altAblage = process.env.CENTRIC_ABLAGE;
    const altPfeffer = process.env.CENTRIC_PFEFFER;
    try {
      process.env.CENTRIC_DATEN = wurzel;
      process.env.CENTRIC_ZUSTAND = zustand;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = "pfeffer-pb35-p1-regression-nur-test-0123456789";

      const { getStore } = await import("../server/lib/ablage.mjs");
      const handler = (await import("../server/funktionen/branchenregelwerke.mjs")).default;
      const B = await import("../server/lib/bestand.mjs");
      const G = await import("../server/lib/gestalt.mjs");
      const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");

      const raum = "pb35-p1-multi";
      const mandant = {
        id: "m-multi",
        name: "Multi-Branche GmbH",
        branche: "sicherheit",
        pakete: ["sicherheit", "pflege"],
        bundesland: "NW",
        status: "aktiv",
        einheiten: [{ id: "e1", name: "Einheit 1", versatzTage: 0 }],
        dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
        zyklus: ["F", "-"],
        anker: "2026-01-05",
        einstellungen: { ruhezeit: 11, maxFolge: 6 },
        qualifikationen: [],
        personen: [
          { id: "l1", rolle: "leitung", vorname: "Anna", nachname: "Leitung", status: "aktiv", eintritt: "2020-01-01", austritt: null, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] },
          { id: "br1", rolle: "betriebsrat", vorname: "Bert", nachname: "Rat", status: "aktiv", eintritt: "2020-01-01", austritt: null, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] },
        ],
        abweichungen: {},
        abwesenheiten: [],
        anfragen: [],
        erfassung: {},
        einstempeln: {},
        protokoll: [],
      };
      await B.bestandSchreiben(getStore({ name: "centric", consistency: "strong" }), raum, G.personenAngleichen(G.uebergabenAngleichen({ version: 9, mandanten: [mandant] })), { durch: "P1Test" });
      const tokenL = (await sitzungAnlegen({ bestand: raum, name: "L1", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m-multi" }, 3600 * 1000)).token;
      const tokenBr = (await sitzungAnlegen({ bestand: raum, name: "BR1", rolle: "betriebsrat", person: "br1", betrieb: 0, mandantId: "m-multi" }, 3600 * 1000)).token;

      const call = async (pfad, methode = "GET", rumpf = null, token = tokenL) => {
        const res = await handler(new Request(`http://${WIRT}${pfad}`, {
          method: methode,
          headers: {
            host: WIRT,
            origin: `http://${WIRT}`,
            authorization: `Bearer ${token}`,
            "x-forwarded-for": "10.99.1.1",
            ...(methode === "GET" ? {} : { "content-type": "application/json" }),
          },
          ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
        }), {});
        const text = await res.text();
        return { status: res.status, text, daten: JSON.parse(text) };
      };

      const si26 = regelwerkFuerJahr("sicherheit", 2026);
      const pf26 = regelwerkFuerJahr("pflege", 2026);
      expect((await call("/api/branchenregelwerke", "POST", { aktion: "speichern", regelwerk: si26 })).status).toBe(200);
      expect((await call("/api/branchenregelwerke", "POST", { aktion: "speichern", regelwerk: pf26 })).status).toBe(200);

      const ohneFilter = await call("/api/branchenregelwerke?stichtag=2026-06-01");
      expect(ohneFilter.status).toBe(200);
      expect(ohneFilter.daten.versionsKette.ok).toBe(true);
      expect(ohneFilter.daten.versionsKette.ueberlappungen).toEqual([]);
      expect(ohneFilter.daten.versionsAuswahl.code).toBe("MEHRERE_GRUPPEN");

      const mitFilter = await call("/api/branchenregelwerke?stichtag=2026-06-01&branche=sicherheit&familie=bdsw");
      expect(mitFilter.status).toBe(200);
      expect(mitFilter.daten.versionsAuswahl.code).toBe("AKTIV");
      expect(mitFilter.daten.versionsAuswahl.aktiv.id).toBe(si26.id);

      const badFam = await call("/api/branchenregelwerke?familie=ungueltig");
      expect([badFam.status, badFam.daten.code]).toEqual([422, "FAMILIE_UNGUELTIG"]);
      const badBr = await call("/api/branchenregelwerke?branche=../bad");
      expect([badBr.status, badBr.daten.code]).toEqual([422, "BRANCHE_UNGUELTIG"]);

      // P1-5 HTTP-Absicherung: künstlich manipulierte innere Fremdschlüssel/PII dürfen BR nicht erreichen
      const key = branchenregelwerkeSchluessel(raum, "m-multi");
      const store = getStore({ name: "centric", consistency: "strong" });
      const abl = await store.get(key, { type: "json" });
      abl.regelwerke[0].regelwerk.mitarbeiterNotiz = "GeheimPersonXYZ krank PN-77777";
      abl.regelwerke[0].regelwerk.hinweise.push("Diagnose: Burnout bei ErikaGeheim");
      abl.regelwerke[0].regelwerk.offeneFreigaben.push("Fehlzeiten prüfen");
      abl.regelwerke[0].regelwerk.zuschlaege.nacht.fundstelle = "Personalakte krank PN-77777";
      abl.regelwerke[0].regelwerk.zuschlaege.nacht.internNotiz = "VertraulichIntern99";
      await store.setJSON(key, abl);

      const brResp = await call("/api/branchenregelwerke?stichtag=2026-06-01", "GET", null, tokenBr);
      expect(brResp.status).toBe(200);
      for (const leck of ["mitarbeiterNotiz", "GeheimPersonXYZ", "PN-77777", "Diagnose", "ErikaGeheim", "Fehlzeiten", "internNotiz", "VertraulichIntern99"]) {
        expect(brResp.text, `BR HTTP-Leck ${leck}`).not.toContain(leck);
      }
    } finally {
      for (const d of [wurzel, zustand]) await rm(d, { recursive: true, force: true });
      if (altDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = altDaten;
      if (altZustand === undefined) delete process.env.CENTRIC_ZUSTAND; else process.env.CENTRIC_ZUSTAND = altZustand;
      if (altAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = altAblage;
      if (altPfeffer === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = altPfeffer;
    }
  }, 60_000);

  it("P1-2 & P1-4: App.jsx übergibt stichtag={heute()} und schaltet Read-only-Zugang für betriebsrat frei; Editor zeigt Versionskette & ArbZG-Grenzen", async () => {
    const appQuelle = await readFile(path.join(WURZEL, "src/App.jsx"), "utf8");
    const editorQuelle = await readFile(path.join(WURZEL, "src/ansichten/BranchenregelwerkeEditor.jsx"), "utf8");

    // Kein unparametrisierter Mount ohne stichtag in App.jsx
    const mounts = appQuelle.match(/<BranchenregelwerkeEditor\b[^>]*>/g) || [];
    expect(mounts.length).toBeGreaterThanOrEqual(3);
    for (const m of mounts) {
      expect(m, m).toContain("stichtag={heute()}");
    }

    // betriebsrat-Zweig liegt im !darf(sitz, "org.edit")-Pfad (nicht mehr nur im unerreichbaren org.edit-Pfad)
    const betriebIdx = appQuelle.indexOf("function Betrieb({ sitz, akt })");
    const orgEditEnde = appQuelle.indexOf("const p = preis(sitz.db, m);", betriebIdx);
    const nichtOrgEditBlock = appQuelle.slice(betriebIdx, orgEditEnde);
    expect(nichtOrgEditBlock).toContain('sitz.person?.rolle === "betriebsrat"');
    expect(nichtOrgEditBlock).toContain("BranchenregelwerkeEditor");

    const orgEditBlock = appQuelle.slice(orgEditEnde, orgEditEnde + 6000);
    expect(orgEditBlock).not.toContain('["leitung", "planer", "betriebsrat"]');

    // Editor holt stichtag vom Server und wertet die 5 Serverfelder aus
    expect(editorQuelle).toContain("?stichtag=");
    for (const feld of ["d.versionsKette", "d.versionsAuswahl", "d.pebem", "d.arbzgGrenzen", "d.paketProfile"]) {
      expect(editorQuelle, feld).toContain(feld);
    }

    // SSR: Lücke & Überlappung + ArbZG-Grenzen + Nachfolge/Löschen sichtbar
    const f26 = regelwerkFuerJahr("sicherheit", 2026);
    const f27Spaet = regelwerkFuerJahr("sicherheit", 2027, { gueltigAb: "2027-01-02" });
    const sitzLeitung = {
      rolle: "leitung",
      person: { id: "l1", rolle: "leitung" },
      mandant: { id: "m-si", branche: "sicherheit", pakete: ["sicherheit"], einstellungen: { ruhezeit: 11 } },
    };
    const lueckeHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      sitz: sitzLeitung,
      initialRegelwerk: f26,
      initialRegelwerke: [{ id: f26.id, name: f26.name, familie: f26.familie, gueltigAb: f26.gueltigAb, gueltigBis: f26.gueltigBis, regelwerk: f26 }, { id: f27Spaet.id, name: f27Spaet.name, familie: f27Spaet.familie, gueltigAb: f27Spaet.gueltigAb, gueltigBis: f27Spaet.gueltigBis, regelwerk: f27Spaet }],
      stichtag: "2027-01-01",
      eingebettet: true,
    }));
    expect(lueckeHtml).toContain("Stichtag: 01.01.2027");
    expect(lueckeHtml).toContain("Geltungslücke");
    expect(lueckeHtml).toContain("Gesetzliche ArbZG-Unter- und Obergrenzen");
    expect(lueckeHtml).toContain("Kennung (ID)");
    expect(lueckeHtml).toContain("Vorgänger-Kennung");
    expect(lueckeHtml).toContain("Nachfolgefassung anlegen");
    expect(lueckeHtml).toContain("Regelwerk löschen");

    const f26Lang = regelwerkFuerJahr("sicherheit", 2026, { gueltigBis: "2027-01-15" });
    const f27Neu = regelwerkFuerJahr("sicherheit", 2027);
    const ueberHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      sitz: sitzLeitung,
      initialRegelwerk: f26Lang,
      initialRegelwerke: [{ id: f26Lang.id, name: f26Lang.name, familie: f26Lang.familie, gueltigAb: f26Lang.gueltigAb, gueltigBis: f26Lang.gueltigBis, regelwerk: f26Lang }, { id: f27Neu.id, name: f27Neu.name, familie: f27Neu.familie, gueltigAb: f27Neu.gueltigAb, gueltigBis: f27Neu.gueltigBis, regelwerk: f27Neu }],
      stichtag: "2027-01-01",
      eingebettet: true,
    }));
    expect(ueberHtml).toContain("Überlappung");

    // Betriebsrat sieht keine Schreib-/Lösch-/Nachfolge-Knöpfe
    const brHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      sitz: { rolle: "betriebsrat", person: { id: "br1", rolle: "betriebsrat" }, mandant: { id: "m-si", branche: "sicherheit", pakete: ["sicherheit"], einstellungen: {} } },
      initialRegelwerk: f26,
      initialRegelwerke: [{ id: f26.id, name: f26.name, familie: f26.familie, gueltigAb: f26.gueltigAb, gueltigBis: f26.gueltigBis, regelwerk: f26 }],
      stichtag: "2027-01-01",
      eingebettet: true,
    }));
    expect(brHtml).not.toContain("Nachfolgefassung anlegen");
    expect(brHtml).not.toContain("Regelwerk löschen");
  });

  it("P1-3: erstelleNachfolgefassung klont auf neue ID, setzt Vorgängerbezug und stuft Prüfstatus fail-closed zurück", () => {
    const f26 = regelwerkFuerJahr("sicherheit", 2026);
    f26.pruefstatus = "geprueft";
    f26.grundgeruest = false;
    const f27 = erstelleNachfolgefassung(f26, [f26], "2026-12-26");
    expect(f27.id).toBe("paket-sicherheit-2027");
    expect(f27.id).not.toBe(f26.id);
    expect(f27.vorgaengerId).toBe(f26.id);
    expect(f27.vorgaengerVersion).toBe(f26.version);
    expect(f27.gueltigAb).toBe("2027-01-01");
    expect(f27.gueltigBis).toBe("2027-12-31");
    expect(f27.pruefstatus).toBe("vorlaeufig");
    expect(f27.grundgeruest).toBe(true);
    expect(f26.id).toBe("paket-sicherheit-2026"); // Original unverändert
    expect(validiereBranchenregelwerk(f27).ok).toBe(true);

    // Kollisionsfreie ID falls 2027 schon existiert
    const f27b = erstelleNachfolgefassung(f26, [f26, f27], "2026-12-26");
    expect(f27b.id).toBe("paket-sicherheit-2027-2");
    expect(validiereBranchenregelwerk(f27b).ok).toBe(true);
  });

  it("P1-5: validiereBranchenregelwerk und bereinigeBranchenregelwerkFuerBetriebsrat erzwingen strikte Allowlists und blocken Freitext-PII", () => {
    const base = regelwerkFuerJahr("sicherheit", 2026);
    const unbekanntTop = { ...base, mitarbeiterNotiz: "Max Mustermann krank PN-12345" };
    expect(validiereBranchenregelwerk(unbekanntTop).ok).toBe(false);

    const unbekanntGeltung = vorlageFuerBranchenpaket("sicherheit");
    unbekanntGeltung.geltung.internKommentar = "x";
    expect(validiereBranchenregelwerk(unbekanntGeltung).ok).toBe(false);

    const unbekanntZuschlag = vorlageFuerBranchenpaket("sicherheit");
    unbekanntZuschlag.zuschlaege.geheim_notiz = { ...unbekanntZuschlag.zuschlaege.nacht };
    expect(validiereBranchenregelwerk(unbekanntZuschlag).ok).toBe(false);

    const unbekanntFeld = vorlageFuerBranchenpaket("sicherheit");
    unbekanntFeld.zuschlaege.nacht.kommentar = "Geheim";
    expect(validiereBranchenregelwerk(unbekanntFeld).ok).toBe(false);

    const piiHinweis = vorlageFuerBranchenpaket("sicherheit");
    piiHinweis.hinweise.push("Diagnose: burn-out bei Erika");
    expect(validiereBranchenregelwerk(piiHinweis).ok).toBe(false);

    const piiFreigabe = vorlageFuerBranchenpaket("sicherheit");
    piiFreigabe.offeneFreigaben.push("Krankmeldungen einzeln prüfen");
    expect(validiereBranchenregelwerk(piiFreigabe).ok).toBe(false);

    const piiFundstelle = vorlageFuerBranchenpaket("sicherheit");
    piiFundstelle.zuschlaege.nacht.fundstelle = "Fehlzeitliste Erika";
    expect(validiereBranchenregelwerk(piiFundstelle).ok).toBe(false);

    // BR-Bereinigung entfernt unbekannte Schlüssel auch tief im inneren regelwerk-Objekt
    const boeserEintrag = {
      id: base.id,
      familie: base.familie,
      name: base.name,
      pruefsumme: "NICHT-HEX",
      geaendertDurchRolle: "MaxMustermann",
      personName: "Erika Geheim",
      regelwerk: {
        ...base,
        mitarbeiterNotiz: "Max Mustermann krank PN-12345",
        geltung: { ...base.geltung, internKommentar: "GeheimGeltung" },
        zuschlaege: {
          ...base.zuschlaege,
          nacht: { ...base.zuschlaege.nacht, fundstelle: "Fehlzeitliste Erika", kommentar: "GeheimKommentar" },
          geheim_zuschlag: { ...base.zuschlaege.nacht },
        },
        hinweise: ["OK Hinweis", "Diagnose: burn-out bei Erika"],
        offeneFreigaben: ["OK Freigabe", "Krankmeldungen einzeln prüfen"],
      },
    };
    const brClean = bereinigeBranchenregelwerkFuerBetriebsrat(boeserEintrag);
    expect(brClean.geaendertDurchRolle).toBeNull();
    expect(brClean.pruefsumme).toMatch(/^[0-9a-f]{64}$/);
    const json = JSON.stringify(brClean);
    for (const bad of ["mitarbeiterNotiz", "PN-12345", "internKommentar", "GeheimGeltung", "kommentar", "GeheimKommentar", "geheim_zuschlag", "Diagnose", "Fehlzeitliste", "Krankmeldungen", "MaxMustermann"]) {
      expect(json, `BR-Sanitize ${bad}`).not.toContain(bad);
    }
    expect(brClean.regelwerk.hinweise).toEqual(["OK Hinweis"]);
    expect(brClean.regelwerk.offeneFreigaben).toEqual(["OK Freigabe"]);
    expect(brClean.regelwerk.zuschlaege.nacht.fundstelle).toBeNull();
    expect(brClean.regelwerk.pruefstatus).toBe("vorlaeufig");
    expect(brClean.regelwerk.grundgeruest).toBe(true);
  });

  it("REV-14C P1-1: blockt und bereinigt alle verbleibenden PII-/Fremdschlüssel-Pfade (tarifvorlageRef, s34a, PeBeM, Feld-wert, äußere Metadaten & Prüfsumme)", () => {
    const bdsw = regelwerkFuerJahr("sicherheit", 2026);
    const avr = regelwerkFuerJahr("pflege", 2026);

    // Validator lehnt sämtliche REV-14C-Lecks ab (und lässt legitimes „Krankenhaus“ in AVR weiter durch)
    expect(validiereBranchenregelwerk(avr).ok).toBe(true);
    const mutBdsw = (fn) => {
      const k = JSON.parse(JSON.stringify(bdsw));
      fn(k);
      return validiereBranchenregelwerk(k).ok;
    };
    const mutAvr = (fn) => {
      const k = JSON.parse(JSON.stringify(avr));
      fn(k);
      return validiereBranchenregelwerk(k).ok;
    };
    expect(mutBdsw((r) => { r.tarifvorlageRef = { geheim: "PN-123" }; }), "tarifvorlageRef Objekt").toBe(false);
    expect(mutBdsw((r) => { r.tarifvorlageRef = "bdsw-krank-ref"; }), "tarifvorlageRef PII").toBe(false);
    expect(mutBdsw((r) => { r.vorgaengerVersion = "diagnose-2025"; }), "vorgaengerVersion PII").toBe(false);
    expect(mutBdsw((r) => { r.vorgaengerId = "krank-id"; }), "vorgaengerId PII").toBe(false);
    expect(mutBdsw((r) => { r.qualifikationS34a.arten.bewachung = { bad: 1 }; }), "s34a.arten Objekt").toBe(false);
    expect(mutBdsw((r) => { r.qualifikationS34a.arten.bewachung = "Max krank"; }), "s34a.arten PII").toBe(false);
    expect(mutBdsw((r) => { r.qualifikationS34a.sachkundeTaetigkeiten.push("Diagnose prüfen"); }), "s34a.sachkunde PII").toBe(false);
    expect(mutBdsw((r) => { r.qualifikationS34a.marken.push("krankheit"); }), "s34a.marken unzulässig").toBe(false);
    expect(mutBdsw((r) => { r.qualifikationS34a.zusatzQualifikationen.push("Fehlzeitenakte"); }), "s34a.zusatz PII").toBe(false);
    expect(mutBdsw((r) => { r.zuschlaege.nacht.hinweis = "Krankheitsbedingter Abzug"; }), "feld.hinweis PII").toBe(false);
    expect(mutBdsw((r) => { r.zuschlaege.nacht.quelle = "krank_quelle"; }), "feld.quelle PII").toBe(false);
    expect(mutBdsw((r) => { r.zuschlaege.nacht.quellenUrl = "https://example.test/diagnose"; }), "feld.quellenUrl PII").toBe(false);
    expect(mutBdsw((r) => { r.regionalStruktur[0].hinweis = "Diagnose im Tarif"; }), "regionalStruktur.hinweis PII").toBe(false);
    expect(mutBdsw((r) => { r.regionalStruktur[0].name = "Krankregion"; }), "regionalStruktur.name PII").toBe(false);
    expect(mutBdsw((r) => { r.regionalStruktur[0].quelle = "Fehlzeitquelle"; }), "regionalStruktur.quelle PII").toBe(false);
    expect(mutAvr((r) => { r.anlagenStruktur[0].hinweis = "Krankmeldung prüfen"; }), "anlagenStruktur.hinweis PII").toBe(false);
    expect(mutAvr((r) => { r.anlagenStruktur[0].quelle = "Diagnosequelle"; }), "anlagenStruktur.quelle PII").toBe(false);
    expect(mutAvr((r) => { r.bereitschaftsdienstStufen[0].hinweis = "Leistungsbewertung"; }), "bereitschaft.hinweis PII").toBe(false);
    expect(mutAvr((r) => { r.pflegePersonalbemessungS113c.anhaltswerte = { geheimPN12345: 1 }; }), "pebem.anhaltswerte Fremdschlüssel").toBe(false);
    expect(mutAvr((r) => { r.pflegePersonalbemessungS113c.fachkraftAnteilZiel = { bad: 1 }; }), "pebem.ziel Objekt").toBe(false);
    expect(mutAvr((r) => { r.pflegePersonalbemessungS113c.stand = "2026-02-30"; }), "pebem.stand ungültig").toBe(false);
    expect(mutAvr((r) => { r.pflegePersonalbemessungS113c.quelle = "Diagnosequelle"; }), "pebem.quelle PII").toBe(false);
    expect(mutAvr((r) => { r.pflegePersonalbemessungS113c.hinweis = "Krankheitsquote"; }), "pebem.hinweis PII").toBe(false);

    // BR-Bereinigung strips/nulls alle Felder & recomputes pruefsumme (auch bei gültig wirkendem 64-Hex-String)
    const fakeHex = "a".repeat(64);
    const boeserAvr = {
      id: "INVALID ID!",
      familie: "fremd-familie",
      name: "Pflege Diagnose Test",
      gespeichertAm: "2026-13-01",
      pruefsumme: fakeHex,
      geaendertDurchRolle: "leitung",
      regelwerk: {
        ...avr,
        schema: "fremd.schema",
        schemaVersion: 99,
        id: "Krank ID",
        familie: "unbekannt",
        tarifvorlageRef: { geheim: "LEAK_REF" },
        vorgaengerId: "LEAK ID",
        vorgaengerVersion: "Diagnose-v1",
        gueltigAb: "2026-02-30",
        gueltigVon: "kein-datum",
        gueltigBis: "2026-13-01",
        zuschlaege: {
          ...avr.zuschlaege,
          nacht: {
            ...avr.zuschlaege.nacht,
            wert: { geheimWert: "LEAK_WERT" },
            hinweis: "Krankheit Erika",
            quelle: "DiagnoseQuelle",
            quellenUrl: "https://example.test/krank",
            einheit: "invalid",
            bezeichnung: "Fehlzeit",
            fundstelle: "Diagnose 2026",
          },
        },
        bereitschaftsdienstStufen: [
          { ...avr.bereitschaftsdienstStufen[0], hinweis: "Leistungsprüfung" },
        ],
        pflegePersonalbemessungS113c: {
          ...avr.pflegePersonalbemessungS113c,
          anhaltswerte: { pg1: 0.2, geheimPN12345: 99 },
          fachkraftAnteilZiel: { leak: "LEAK_ZIEL" },
          stand: "bad-date",
          quelle: "DiagnoseQuelle",
          hinweis: "Krankheitsquote",
        },
      },
    };
    const brClean = bereinigeBranchenregelwerkFuerBetriebsrat(boeserAvr);
    expect(brClean.id).toBeNull();
    expect(brClean.familie).toBeNull();
    expect(brClean.name).toBeNull();
    expect(brClean.gespeichertAm).toBeNull();
    expect(brClean.pruefsumme).not.toBe(fakeHex);
    expect(brClean.pruefsumme).toBe(berechneRegelwerkPruefsumme(brClean.regelwerk));
    expect(brClean.regelwerk.schema).toBeNull();
    expect(brClean.regelwerk.schemaVersion).toBeNull();
    expect(brClean.regelwerk.tarifvorlageRef).toBeNull();
    expect(brClean.regelwerk.vorgaengerId).toBeNull();
    expect(brClean.regelwerk.vorgaengerVersion).toBeNull();
    expect(brClean.regelwerk.gueltigAb).toBeNull();
    expect(brClean.regelwerk.gueltigVon).toBeNull();
    expect(brClean.regelwerk.gueltigBis).toBeNull();
    expect(brClean.regelwerk.zuschlaege.nacht.wert).toBeNull();
    expect(brClean.regelwerk.zuschlaege.nacht.hinweis).toBeNull();
    expect(brClean.regelwerk.zuschlaege.nacht.quelle).toBeNull();
    expect(brClean.regelwerk.zuschlaege.nacht.quellenUrl).toBeNull();
    expect(brClean.regelwerk.zuschlaege.nacht.einheit).toBeNull();
    expect(brClean.regelwerk.pflegePersonalbemessungS113c.anhaltswerte).toEqual({ pg1: 0.2 });
    expect(brClean.regelwerk.pflegePersonalbemessungS113c.fachkraftAnteilZiel).toBeNull();
    expect(brClean.regelwerk.pflegePersonalbemessungS113c.stand).toBeNull();
    const outJson = JSON.stringify(brClean);
    for (const leak of ["LEAK_REF", "LEAK_WERT", "LEAK_ZIEL", "geheimPN12345", "Krankheit Erika", "DiagnoseQuelle", "Leistungsprüfung", "Krankheitsquote", fakeHex]) {
      expect(outJson, `BR-Leak ${leak}`).not.toContain(leak);
    }

    // Auch s34a.arten / marken / sachkundeTaetigkeiten werden in BR strikt gefiltert
    const brBdsw = bereinigeBranchenregelwerkFuerBetriebsrat({
      id: bdsw.id,
      familie: bdsw.familie,
      name: bdsw.name,
      gespeichertAm: "2026-12-26T12:00:00.000Z",
      regelwerk: {
        ...bdsw,
        qualifikationS34a: {
          ...bdsw.qualifikationS34a,
          arten: { keine: "OK", bewachung: "Diagnose LEAK_ART" },
          marken: ["unterrichtung", "LEAK_MARKE"],
          sachkundeTaetigkeiten: ["Objektschutz", "Krankmeldung LEAK_SACH"],
          zusatzQualifikationen: ["Erste Hilfe", "Fehlzeiten LEAK_ZUSATZ"],
        },
      },
    });
    expect(brBdsw.gespeichertAm).toBe("2026-12");
    expect(brBdsw.regelwerk.qualifikationS34a.arten.keine).toBe("OK");
    expect(brBdsw.regelwerk.qualifikationS34a.arten.bewachung).toBeNull();
    expect(brBdsw.regelwerk.qualifikationS34a.marken).toEqual(["unterrichtung"]);
    expect(brBdsw.regelwerk.qualifikationS34a.sachkundeTaetigkeiten).toEqual(["Objektschutz"]);
    expect(brBdsw.regelwerk.qualifikationS34a.zusatzQualifikationen).toEqual(["Erste Hilfe"]);
  });

  it("REV-14C P1-2 & P2-4/P2-5: BR-Navigation, keine Schreibkontrollen in BR-UI, doppelte Query-Parameter -> 422 und Editor-State-Reset", async () => {
    // P1-2: betriebAnsichtErlaubt erlaubt betriebsrat ausschließlich bei übereinstimmender Personen- und Zugangsrolle
    expect(betriebAnsichtErlaubt({ rolle: "kunde", zugangRolle: "betriebsrat", mandant: { personen: [] }, person: { id: "br1", rolle: "betriebsrat" } })).toBe(true);
    expect(betriebAnsichtErlaubt({ rolle: "kunde", zugangRolle: "planer", mandant: { personen: [] }, person: { id: "br1", rolle: "betriebsrat" } })).toBe(false);
    expect(betriebAnsichtErlaubt({ rolle: "kunde", zugangRolle: "betriebsrat", mandant: { personen: [] }, person: { id: "p1", rolle: "planer" } })).toBe(false);

    // BR-UI zeigt keinerlei Schreib-/Import-Kontrollen
    const f26 = regelwerkFuerJahr("sicherheit", 2026);
    const brHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      sitz: { rolle: "kunde", zugangRolle: "betriebsrat", person: { id: "br1", rolle: "betriebsrat" }, mandant: { id: "m-si", branche: "sicherheit", pakete: ["sicherheit"], einstellungen: {} } },
      initialRegelwerk: f26,
      initialRegelwerke: [{ id: f26.id, name: f26.name, familie: f26.familie, gueltigAb: f26.gueltigAb, gueltigBis: f26.gueltigBis, regelwerk: f26 }],
      stichtag: "2027-01-01",
      eingebettet: true,
    }));
    for (const verboten of ["Gegen Server prüfen", "Speichern", "Nachfolgefassung anlegen", "Regelwerk löschen", "Auf Grundgerüst zurücksetzen", "JSON-Text importieren", "JSON-Datei wählen"]) {
      expect(brHtml, `BR-UI button ${verboten}`).not.toMatch(new RegExp(`<button\\b[^>]*>[^<]*${verboten}[^<]*</button>`));
    }
    expect(brHtml, "BR-UI import textarea").not.toContain("JSON einfügen (Import)");

    // P2-5: Editor setzt versionsKetteServer/versionsAuswahlServer bei Stichtagwechsel & Fehler zurück und löscht funktional
    const editorQuelle = await readFile(path.join(WURZEL, "src/ansichten/BranchenregelwerkeEditor.jsx"), "utf8");
    expect(editorQuelle).toContain("setGespeicherte((prev) => prev.filter((e) => e && e.id !== geloeschtId))");
    expect(editorQuelle).toMatch(/setVersionsKetteServer\(null\);\s*setVersionsAuswahlServer\(null\);/);

    // P2-4: Doppelte Query-Parameter liefern 422 PARAMETER_DOPPELT
    const wurzel = await mkdtemp(path.join(tmpdir(), "centric-pb35-dup-"));
    const zustand = `${wurzel}-zustand`;
    const alt = [process.env.CENTRIC_DATEN, process.env.CENTRIC_ZUSTAND, process.env.CENTRIC_ABLAGE, process.env.CENTRIC_PFEFFER];
    try {
      process.env.CENTRIC_DATEN = wurzel;
      process.env.CENTRIC_ZUSTAND = zustand;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = "pfeffer-pb35-dup-nur-zum-testen-0123456789";
      const { getStore } = await import("../server/lib/ablage.mjs");
      const handler = (await import("../server/funktionen/branchenregelwerke.mjs")).default;
      const B = await import("../server/lib/bestand.mjs");
      const G = await import("../server/lib/gestalt.mjs");
      const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
      const raum = "pb35-dup";
      await B.bestandSchreiben(getStore({ name: "centric", consistency: "strong" }), raum, G.personenAngleichen(G.uebergabenAngleichen({
        version: 9,
        mandanten: [{
          id: "m-dup", name: "Dup", branche: "sicherheit", pakete: ["sicherheit"], bundesland: "NW", status: "aktiv",
          einheiten: [{ id: "e1", name: "E1", versatzTage: 0 }], dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
          zyklus: ["F", "-"], anker: "2026-01-05", einstellungen: { ruhezeit: 11 }, qualifikationen: [],
          personen: [{ id: "l1", rolle: "leitung", vorname: "A", nachname: "B", status: "aktiv", eintritt: "2020-01-01", austritt: null, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] }],
          abweichungen: {}, abwesenheiten: [], anfragen: [], erfassung: {}, einstempeln: {}, protokoll: [],
        }],
      })), { durch: "DupTest" });
      const token = (await sitzungAnlegen({ bestand: raum, name: "L", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m-dup" }, 3600 * 1000)).token;
      for (const q of [
        "stichtag=2026-06-01&stichtag=2027-01-01",
        "branche=sicherheit&branche=pflege",
        "familie=bdsw&familie=avr-diakonie",
        "mandantId=m-dup&mandantId=m-dup",
      ]) {
        const res = await handler(new Request(`http://${WIRT}/api/branchenregelwerke?${q}`, {
          method: "GET",
          headers: { host: WIRT, origin: `http://${WIRT}`, authorization: `Bearer ${token}`, "x-forwarded-for": "10.99.2.2" },
        }), {});
        const daten = await res.json();
        expect([res.status, daten.code], q).toEqual([422, "PARAMETER_DOPPELT"]);
      }
    } finally {
      for (const d of [wurzel, zustand]) await rm(d, { recursive: true, force: true });
      const keys = ["CENTRIC_DATEN", "CENTRIC_ZUSTAND", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER"];
      keys.forEach((k, i) => { if (alt[i] === undefined) delete process.env[k]; else process.env[k] = alt[i]; });
    }
  }, 60_000);
});
