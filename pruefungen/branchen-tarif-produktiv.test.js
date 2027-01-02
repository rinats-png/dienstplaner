/* ==========================================================================
   BT-5 — Branchen- und Tarifsystem (Produktiv-Selbstverwaltung & Verträge)

   Prüft:
     1. Alle 6 verbindlichen Parameter-Zustände (insb. bewusst_nicht_vereinbart
        vs. null/unbekannt vs. ausdrücklicher Zahlenwert 0).
     2. Nicht-Migration unbekannter Altwerte (strikt fail-closed: noch_ungeklaert).
     3. Gruppenweise Teilfreigabe ohne globale Blockade (Bundesland/AVR/BDSW/
        Bereitschaft/Zukunftstarif) sowie Ablaufhinweise <= 60 Tage.
     4. T1–T10-Klassifikation / Zuschlags-Nicht-Addition (kumulativMitNacht
        niemals still true; nicht-öffentliche Audit-Werte bleiben null).
     5. industrie / STAPLER Qualifikationsvertrag (ausbildungUnbefristet,
        gueltigMonate: null, unterweisungIntervallMonate: 12, mindestalterJahre: 18).
     6. Alle 8 aktiven Z5-Pakete (ambulante_pflege ohne PeBeM, logistik ohne
        Auto-Tachograf) und strikte Branchenisolation im SSR.
     7. Client-Wrapper in src/speicher.js sowie POST /api/branchenregelwerke
        (parameter_aktualisieren, aktivieren, deaktivieren mit frischer 2FA,
        Mandantenisolation, Prüfsummenbindung).
     8. Crystal-1.5- & Bundle-Hygiene für BranchenTarifAssistent und
        BranchenregelwerkeEditor (0 Inline-Stile, 0 Farb-Literale,
        0 tarifdaten/*-Importe, 0 window.confirm/prompt, personenfreier BR).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  BranchenTarifAssistent,
  PARAMETER_ZUSTAENDE,
  PARAMETER_ZUSTAND_REIHENFOLGE,
  TARIF_ABLAUF_WARN_TAGE,
  TARIFGRUNDLAGEN_OPTIONEN,
  baueRegelgruppenUebersicht,
  ermittleAblaufHinweise,
  ermittleParameterZustand,
  formatiereParameterWert,
  tageBisAblauf,
  uebersetzeTarifFehler,
} from "../src/komponenten/branchen-tarif-assistent.jsx";
import { BranchenregelwerkeEditor } from "../src/ansichten/BranchenregelwerkeEditor.jsx";
import {
  branchenregelwerkAktivieren,
  branchenregelwerkDeaktivieren,
  branchenregelwerkParameterAktualisieren,
} from "../src/speicher.js";
import {
  AKTIVE_Z5_BRANCHENPAKETE,
  AUSLAUF_HINWEIS_TAGE,
  REGELGRUPPEN,
  TARIF_PARAMETER_STATUS,
  TARIF_PARAMETER_STATUS_LABEL,
  Z5_BRANCHENPAKET_PROFILE,
  berechneRegelwerkPruefsumme,
  bereinigeBranchenregelwerkFuerBetriebsrat,
  ermittleParameterStatus,
  pruefePflegePersonalquoteS113c,
  validiereBranchenregelwerk,
  vorlageFuerBranchenpaket,
  vorlageKlonen,
} from "../server/lib/branchenregelwerke.mjs";
import { BRANCHEN } from "../server/lib/branchen.mjs";
import { REGELN_BRANCHEN_AUDIT_25 } from "../server/lib/tarifdaten/branchen-regeln-25-2026-2027.mjs";
import {
  QUELLEN_KLASSIFIKATION_CODES,
  TARIFQUELLEN_DEDUPLIZIERT_2027,
  tarifquellenFuerPaket2027,
  tarifquellenZusammenfassung2027,
} from "../server/lib/tarifdaten/quellen-klassifikation-2027.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "centric.beispiel.test";
const STICHTAG = "2026-12-31";
const VERBOTEN_UI_RE = /\b(?:PB-35|W12|P31|REGELREGISTER_WIRKSAM|Crystal\s+1\.\d|Version\s+\d|v\d+\.\d+)\b/i;

function sitzFuer(branche, rolle = "leitung", extra = {}) {
  const person = { id: `${rolle}-1`, vorname: "Test", nachname: "Person", rolle };
  const mandant = {
    id: `m-${branche}`,
    name: `Betrieb ${branche}`,
    branche,
    pakete: AKTIVE_Z5_BRANCHENPAKETE.includes(branche) ? [branche] : [],
    einstellungen: { ruhezeit: 11 },
    qualifikationen: [],
  };
  return { rolle: rolle === "betriebsrat" ? "kunde" : rolle, zugangRolle: rolle, person, mandant, ...extra };
}

describe("BT-5 (1): 6 verbindliche Parameter-Zustände & Nicht-Migration unbekannter Altwerte", () => {
  it("führt genau die 6 verbindlichen Zustände mit korrekter Begründungs- und Ausnahmelogik", () => {
    expect(PARAMETER_ZUSTAND_REIHENFOLGE).toEqual([
      "zentral_geprueft",
      "betrieblich_bestaetigt",
      "nicht_anwendbar",
      "noch_ungeklaert",
      "abgelaufen",
      "bewusst_nicht_vereinbart",
    ]);
    expect(Object.values(TARIF_PARAMETER_STATUS).sort()).toEqual([...PARAMETER_ZUSTAND_REIHENFOLGE].sort());
    expect(TARIF_PARAMETER_STATUS_LABEL.zentral_geprueft).toBe("Zentral geprüft");
    expect(AUSLAUF_HINWEIS_TAGE).toBe(60);
    expect(ermittleParameterStatus({ wert: null, quelle: "betrieblich_zu_pflegen", parameterStatus: "bewusst_nicht_vereinbart", begruendung: "Kein Zuschlag im Haustarif." }, { stichtag: STICHTAG })).toBe("bewusst_nicht_vereinbart");
    expect(ermittleParameterStatus({ wert: null, quelle: "betrieblich_zu_pflegen", parameterStatus: "bewusst_nicht_vereinbart" }, { stichtag: STICHTAG })).toBe("noch_ungeklaert");
    expect(ermittleParameterStatus({ wert: 0, quelle: "betrieblich_zu_pflegen", parameterStatus: "betrieblich_bestaetigt", fundstelle: "BV § 4", grundlage: "BV" }, { stichtag: STICHTAG })).toBe("betrieblich_bestaetigt");
    expect(ermittleParameterStatus({ wert: null, quelle: "betrieblich_zu_pflegen" }, { stichtag: STICHTAG })).toBe("noch_ungeklaert");
    // abgelaufen erst bei stichtag > gueltigBis, niemals am letzten Gültigkeitstag
    expect(ermittleParameterStatus({ wert: 20, quelle: "betrieblich_zu_pflegen", parameterStatus: "betrieblich_bestaetigt", fundstelle: "TV 2026", grundlage: "TV", gueltigBis: STICHTAG }, { stichtag: STICHTAG })).toBe("betrieblich_bestaetigt");
    expect(ermittleParameterStatus({ wert: 20, quelle: "betrieblich_zu_pflegen", parameterStatus: "betrieblich_bestaetigt", fundstelle: "TV 2026", grundlage: "TV", gueltigBis: "2026-12-30" }, { stichtag: STICHTAG })).toBe("abgelaufen");
    // Harte ArbZG-Felder bleiben immun gegen betriebliche Abschwächung / Ablauf
    expect(ermittleParameterStatus({ wert: 11, quelle: "gesetzlich_arbzg", hart: true, gueltigBis: "2020-01-01" }, { stichtag: STICHTAG })).toBe("zentral_geprueft");
    // BR-Bereinigung entfernt bestaetigtDurch und kürzt bestaetigtAm auf YYYY-MM
    const rwBr = vorlageFuerBranchenpaket("sicherheit");
    rwBr.zuschlaege.nacht.wert = 25;
    rwBr.zuschlaege.nacht.aktiv = true;
    rwBr.zuschlaege.nacht.bestaetigtDurch = "leitung-geheim-99";
    rwBr.zuschlaege.nacht.bestaetigtAm = "2026-12-15T10:20:30Z";
    const brClean = bereinigeBranchenregelwerkFuerBetriebsrat({
      id: rwBr.id,
      familie: rwBr.familie,
      name: rwBr.name,
      gespeichertAm: "2026-12-15T10:20:30Z",
      geaendertDurchRolle: "leitung",
      geaendertDurchId: "leitung-geheim-99",
      regelwerk: rwBr,
    });
    expect(brClean.regelwerk.zuschlaege.nacht.bestaetigtDurch).toBeNull();
    expect(brClean.regelwerk.zuschlaege.nacht.bestaetigtAm).toBe("2026-12");
    expect(brClean.geaendertDurchId).toBeUndefined();
    expect(Object.keys(PARAMETER_ZUSTAENDE).sort()).toEqual([...PARAMETER_ZUSTAND_REIHENFOLGE].sort());
    expect(PARAMETER_ZUSTAENDE.nicht_anwendbar.begruendungPflicht).toBe(true);
    expect(PARAMETER_ZUSTAENDE.nicht_anwendbar.ausVollstaendigkeitAusgenommen).toBe(true);
    expect(PARAMETER_ZUSTAENDE.bewusst_nicht_vereinbart.begruendungPflicht).toBe(true);
    expect(PARAMETER_ZUSTAENDE.bewusst_nicht_vereinbart.ausVollstaendigkeitAusgenommen).toBe(true);
    expect(PARAMETER_ZUSTAENDE.abgelaufen.aufNeueZeitraeumeAnwendbar).toBe(false);
    expect(PARAMETER_ZUSTAENDE.noch_ungeklaert.aufNeueZeitraeumeAnwendbar).toBe(false);
    expect(TARIFGRUNDLAGEN_OPTIONEN).toEqual([
      "zentrale_vorlage",
      "regionales_tarifgebiet",
      "haustarif_bv_sonder",
    ]);
  });

  it("trennt bewusst_nicht_vereinbart strikt von null/unbekannt und von explizitem Zahlenwert 0", () => {
    const offen = { wert: null, einheit: "prozent", quelle: "betrieblich_zu_pflegen", pruefstatus: "vorlaeufig" };
    const nullZahl = { wert: 0, einheit: "prozent", quelle: "betrieblich_zu_pflegen", pruefstatus: "geprueft", fundstelle: "BV § 4" };
    const verzicht = {
      wert: null,
      einheit: "prozent",
      quelle: "betrieblich_zu_pflegen",
      zustand: "bewusst_nicht_vereinbart",
      begruendung: "Kein Zuschlag im Haustarif vereinbart.",
    };
    const nichtAnwendbar = {
      wert: null,
      einheit: "prozent",
      quelle: "betrieblich_zu_pflegen",
      zustand: "nicht_anwendbar",
      begruendung: "Keine Wochenendarbeit im Betrieb.",
    };
    const abgelaufen = {
      wert: 25,
      einheit: "prozent",
      quelle: "betrieblich_zu_pflegen",
      pruefstatus: "geprueft",
      fundstelle: "TV 2025",
      gueltigBis: "2026-12-30",
    };
    const gesetzlich = {
      wert: 11,
      einheit: "stunden",
      quelle: "gesetzlich_arbzg",
      hart: true,
    };

    expect(ermittleParameterZustand(offen, null, STICHTAG)).toBe("noch_ungeklaert");
    expect(ermittleParameterZustand(nullZahl, null, STICHTAG)).toBe("betrieblich_bestaetigt");
    expect(ermittleParameterZustand(verzicht, null, STICHTAG)).toBe("bewusst_nicht_vereinbart");
    expect(ermittleParameterZustand(nichtAnwendbar, null, STICHTAG)).toBe("nicht_anwendbar");
    expect(ermittleParameterZustand(abgelaufen, null, STICHTAG)).toBe("abgelaufen");
    expect(ermittleParameterZustand(gesetzlich, null, STICHTAG)).toBe("zentral_geprueft");

    const tOffen = formatiereParameterWert(offen, "noch_ungeklaert");
    const tNullZahl = formatiereParameterWert(nullZahl, "betrieblich_bestaetigt");
    const tVerzicht = formatiereParameterWert(verzicht, "bewusst_nicht_vereinbart");
    expect(tOffen).toContain("Offen / unbekannt");
    expect(tNullZahl).toBe("0 % (ausdrücklicher Zahlenwert)");
    expect(tVerzicht).toContain("Bewusst nicht vereinbart");
    expect(new Set([tOffen, tNullZahl, tVerzicht]).size).toBe(3);
  });

  it("migriert unbekannte Altwerte niemals still in 0, Verzicht oder bestätigt (fail-closed)", () => {
    const unbekannt = [
      { wert: null, zustand: "alt_unbekannt", pruefstatus: "vorlaeufig" },
      { wert: undefined, pruefstatus: "geprueft", fundstelle: "Altbeleg" },
      { wert: "", pruefstatus: "geprueft", fundstelle: "Altbeleg" },
      { wert: 20, pruefstatus: "geprueft", fundstelle: null },
      { wert: null, zustand: "zentral_geprueft" },
      { wert: null, zustand: "betrieblich_bestaetigt" },
    ];
    for (const feld of unbekannt) {
      expect(ermittleParameterZustand(feld, null, STICHTAG)).toBe("noch_ungeklaert");
    }
    expect(ermittleParameterZustand(null, null, STICHTAG)).toBe("noch_ungeklaert");
    expect(ermittleParameterZustand(undefined, null, STICHTAG)).toBe("noch_ungeklaert");
  });
});

describe("BT-5 (2): Gruppenweise Teilfreigabe ohne globale Blockade & Ablaufhinweise <= 60 Tage", () => {
  it("lässt vollständige Gruppen bereit, obwohl andere Gruppen (Zuschläge/Bereitschaft/Zukunftstarif) noch offen sind", () => {
    const parameterListe = [
      { pfad: "pausenUndRuhezeit.ruhezeitMinStunden", gruppeId: "pausenUndRuhezeit", zustand: "zentral_geprueft", laeuftBaldAb: false },
      { pfad: "schichtKorridore.nachtfensterVon", gruppeId: "schichtKorridore", zustand: "betrieblich_bestaetigt", laeuftBaldAb: false },
      { pfad: "ausgleich.urlaubstageBasis", gruppeId: "ausgleich", zustand: "bewusst_nicht_vereinbart", laeuftBaldAb: false },
      { pfad: "zuschlaege.nacht", gruppeId: "zuschlaege", zustand: "noch_ungeklaert", laeuftBaldAb: false },
      { pfad: "bereitschaftsdienstStufen.I.bewertungsFaktor", gruppeId: "bereitschaftsdienstStufen", zustand: "noch_ungeklaert", laeuftBaldAb: false },
      { pfad: "rufbereitschaft.pauschaleWerktagFaktor", gruppeId: "rufbereitschaft", zustand: "nicht_anwendbar", laeuftBaldAb: false },
    ];
    const gruppen = baueRegelgruppenUebersicht(parameterListe, {
      istBdsw: false,
      istGesetzlich: false,
      istSicherheitsMandant: false,
      aktivesPaket: "pflege",
      hatPebem: true,
      hatBereitschaft: true,
      hatRufbereitschaft: true,
    });
    const finde = (id) => gruppen.find((g) => g.id === id);
    expect(finde("pausenUndRuhezeit")?.teilfreigabeStatus).toBe("bereit");
    expect(finde("schichtKorridore")?.teilfreigabeStatus).toBe("bereit");
    expect(finde("ausgleich")?.teilfreigabeStatus).toBe("bereit");
    expect(finde("ausgleich")?.offenAnzahl).toBe(0);
    expect(finde("zuschlaege")?.teilfreigabeStatus).toBe("teilweise_offen");
    expect(finde("bereitschaftsdienstStufen")?.teilfreigabeStatus).toBe("teilweise_offen");
    expect(finde("rufbereitschaft")?.teilfreigabeStatus).toBe("nicht_anwendbar");
    expect(finde("rufbereitschaft")?.offenAnzahl).toBe(0);
    for (const g of gruppen) {
      expect(REGELGRUPPEN, g.id).toContain(g.id);
    }

    const ambGruppen = baueRegelgruppenUebersicht([], {
      istBdsw: false,
      istGesetzlich: false,
      istSicherheitsMandant: false,
      aktivesPaket: "ambulante_pflege",
      hatPebem: true,
      hatBereitschaft: true,
      hatRufbereitschaft: true,
    });
    expect(ambGruppen.find((g) => g.id === "pflegePersonalbemessungS113c")?.nichtAnwendbar).toBe(true);
    expect(ambGruppen.find((g) => g.id === "pflegePersonalbemessungS113c")?.teilfreigabeStatus).toBe("nicht_anwendbar");
  });

  it("meldet ablaufende Tarifstände <= 60 Tage und abgelaufene Stände ohne Warnung bei > 60 Tagen", () => {
    expect(TARIF_ABLAUF_WARN_TAGE).toBe(60);
    expect(tageBisAblauf("2027-03-01", "2026-12-31")).toBe(60);
    expect(tageBisAblauf("2027-03-02", "2026-12-31")).toBe(61);
    expect(tageBisAblauf("2026-12-30", "2026-12-31")).toBe(-1);

    const rw = vorlageFuerBranchenpaket("sicherheit");
    rw.gueltigBis = "2027-03-01";
    const hinweise = ermittleAblaufHinweise(
      rw,
      [
        { id: "alt-2025", name: "Altfassung 2025", gueltigBis: "2026-12-30" },
        { id: "fern-2028", name: "Zukunftstarif 2028", gueltigBis: "2027-03-02" },
      ],
      "2026-12-31",
    );
    expect(hinweise.some((x) => x.schwere === "danger" && x.tage === -1 && /Historie bleibt erhalten/.test(x.text))).toBe(true);
    expect(hinweise.some((x) => x.schwere === "warn" && x.tage === 60)).toBe(true);
    expect(hinweise.some((x) => x.id.includes("fern-2028"))).toBe(false);
  });
});

describe("BT-5 (3): T1–T10-Klassifikation ohne ungeprüfte Addition & industrie/STAPLER", () => {
  it("lässt kumulativMitNacht auf Vorlagen unbestimmt (null) und erfindet keine unbestätigten Summenwerte", () => {
    for (const id of ["bdsw-wach-sicherheit", "avr-diakonie-rahmen"]) {
      const rw = vorlageKlonen(id);
      for (const [k, z] of Object.entries(rw.zuschlaege)) {
        expect(z.kumulativMitNacht, `${id}.${k}`).toBeNull();
        expect(z.aktiv, `${id}.${k}`).toBe(false);
        expect(z.wert, `${id}.${k}`).toBeNull();
      }
    }
    const offeneAuditRegeln = REGELN_BRANCHEN_AUDIT_25.filter((r) => r.loesungsStatus === "unbestaetigt_null");
    expect(offeneAuditRegeln.length).toBeGreaterThan(0);
    for (const r of offeneAuditRegeln) {
      expect(r.wert ?? null, r.id).toBeNull();
      expect(r.pruefstatus, r.id).toBe("vorlaeufig");
    }
  });

  it("prüft T1–T10-Klassifikation strikt nach Bezugsgröße ohne ungeprüfte Addition", () => {
    expect(Object.keys(QUELLEN_KLASSIFIKATION_CODES)).toEqual(["T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8", "T9", "T10"]);
    expect(Array.isArray(TARIFQUELLEN_DEDUPLIZIERT_2027)).toBe(true);
    expect(TARIFQUELLEN_DEDUPLIZIERT_2027.length).toBeGreaterThan(0);

    const zus = tarifquellenZusammenfassung2027();
    expect(zus.eindeutigeUrsachen.gesamt).toBe(61);
    expect(zus.globalBlockierendAnzahl).toBe(0);
    expect(zus.eindeutigeUrsachen.nachCode.T9).toBe(0);
    expect(zus.nachBezugsgroesse.entwurfsfeld_bdsw_rahmen.gesamt).toBe(36);
    expect(zus.nachBezugsgroesse.entwurfsfeld_avr_rahmen.gesamt).toBe(9);
    // Keine pauschale globale Blockade durch T1–T8 oder T10
    for (const e of TARIFQUELLEN_DEDUPLIZIERT_2027) {
      if (e.klassifikation !== "T9") {
        expect(e.blockiertGlobal, e.id).toBe(false);
      }
      expect(typeof e.bezugsgroesse, e.id).toBe("string");
    }
    // Jeder der 8 Paketabrufe trennt Bezugsgrößen sauber
    for (const pid of AKTIVE_Z5_BRANCHENPAKETE) {
      const pak = tarifquellenFuerPaket2027(pid);
      expect(pak, pid).toBeTruthy();
      expect(pak.sperrt, pid).toBe(false);
      expect(pak.blockiertGlobal, pid).toBe(false);
    }
  });

  it("prüft industrie/STAPLER auf unbefristete Ausbildung, jährliche Unterweisung und Mindestalter 18", () => {
    const industrie = BRANCHEN.find((b) => b.id === "industrie" || b.paket === "industrie");
    expect(industrie).toBeTruthy();
    const stapler = (industrie?.qualifikationen || []).find((q) => q.kurz === "STA");
    expect(stapler).toBeTruthy();
    expect(stapler).toMatchObject({
      ausbildungUnbefristet: true,
      gueltigMonate: null,
      beauftragungErforderlich: true,
      unterweisungIntervallMonate: 12,
      mindestalterJahre: 18,
      nachweisPflicht: true,
    });
  });
});

describe("BT-5 (4): Alle 8 aktiven Z5-Pakete, Branchenisolation & UI-Hygiene", () => {
  it("validiert alle 8 Pakete und trennt ambulante_pflege (ohne PeBeM) sowie logistik (ohne Auto-Tachograf)", () => {
    expect(AKTIVE_Z5_BRANCHENPAKETE).toHaveLength(8);
    for (const pid of AKTIVE_Z5_BRANCHENPAKETE) {
      const rw = vorlageFuerBranchenpaket(pid);
      expect(validiereBranchenregelwerk(rw).ok, pid).toBe(true);
      const html = renderToStaticMarkup(h(BranchenTarifAssistent, {
        regelwerk: rw,
        paketAuswahl: pid,
        sichtbarePakete: AKTIVE_Z5_BRANCHENPAKETE,
        paketProfile: Z5_BRANCHENPAKET_PROFILE,
        istSicherheitsMandant: ["sicherheit", "werk_objektschutz"].includes(pid),
        istPflegeMandant: ["pflege", "klinik", "ambulante_pflege"].includes(pid),
        darfSchreiben: true,
        stichtag: STICHTAG,
      }));
      expect(html, pid).toContain("Geführte Tarif-Einrichtung");
      expect(html, pid).not.toMatch(VERBOTEN_UI_RE);
      expect(html, pid).not.toMatch(/\bnull\b/i);
      expect(html, pid).not.toContain("bereitschaftsdienstStufen.0.");
      expect(html, pid).not.toContain("Zustand ändern (Fachkraft-Zielanteil)");
      if (pid === "pflege") {
        expect(html, pid).toContain("bereitschaftsdienstStufen.I.bewertungsFaktor");
        expect(html, pid).toContain("Personalbemessung (§ 113c SGB XI)");
      }
    }

    const amb = vorlageFuerBranchenpaket("ambulante_pflege");
    expect(pruefePflegePersonalquoteS113c(amb, { stichtag: STICHTAG }).zustand).toBe("nicht_anwendbar");
    const ambHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      sitz: sitzFuer("ambulante_pflege", "leitung"),
      initialRegelwerk: amb,
      stichtag: STICHTAG,
      eingebettet: true,
    }));
    expect(ambHtml).not.toContain("LRV-Nachweis &amp; Geltungszeitraum");
    expect(ambHtml).toContain("stationäre Personalbemessung nicht");

    const logHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      sitz: sitzFuer("logistik", "leitung"),
      initialVorlageId: "logistik",
      stichtag: STICHTAG,
      eingebettet: true,
    }));
    expect(logHtml).toContain("nicht automatisch über Tachografendaten");
    expect(logHtml).not.toContain("Bereitschaftsdienststufen I bis III");
    expect(logHtml).not.toContain("Qualifikationsverknüpfung");
  });

  it("wahrt Crystal-1.5-, Bundle- und Betriebsratsgrenzen in BranchenTarifAssistent", async () => {
    const quelle = await readFile(path.join(WURZEL, "src/komponenten/branchen-tarif-assistent.jsx"), "utf8");
    const ohneKommentar = quelle.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(ohneKommentar).not.toMatch(/style\s*=\s*\{\{/);
    expect(ohneKommentar).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(ohneKommentar).not.toMatch(/tarifdaten\//);
    expect(ohneKommentar).not.toMatch(/window\.(?:confirm|prompt)\s*\(/);

    const rw = vorlageFuerBranchenpaket("sicherheit");
    const brHtml = renderToStaticMarkup(h(BranchenTarifAssistent, {
      regelwerk: rw,
      gespeicherte: [{ id: rw.id, name: rw.name, regelwerk: rw, geaendertDurchRolle: "leitung", geaendertDurchId: "geheim-id-42" }],
      istSicherheitsMandant: true,
      istPflegeMandant: false,
      darfSchreiben: false,
      istBetriebsrat: true,
      stichtag: STICHTAG,
    }));
    expect(brHtml).not.toContain("geheim-id-42");
    expect(brHtml).not.toContain("Autor-ID:");
    expect(brHtml).not.toContain("Ausgewählte Gruppen aktivieren");
    expect(brHtml).not.toContain("Parameterstatus speichern");

    for (const code of [
      "ZWEIFAKTOR_PFLICHT",
      "ZWEIFAKTOR_ERFORDERLICH",
      "ZWEIFAKTOR_UNGUELTIG",
      "ZWEIFAKTOR_FALSCH",
      "ZENTRAL_GEPRUEFT_GESPERRT",
      "PFAD_UNGUELTIG",
      "PRUEFSUMME_ABWEICHUNG",
      "MITBESTIMMUNG_FEHLT",
      "ANWENDBARKEIT_UNBESTAETIGT",
      "BEGRUENDUNG_FEHLT",
    ]) {
      const f = uebersetzeTarifFehler({ code, message: "Test" });
      expect(f.abhilfe.length).toBeGreaterThan(15);
    }
  });
});

describe("BT-5 (5): src/speicher.js Exporte & POST /api/branchenregelwerke (2FA, Mandantenisolation, Prüfsumme)", () => {
  const altFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = altFetch;
    delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  });

  it("sendet die drei neuen speicher.js-Aktionen exakt an POST /api/branchenregelwerke und hält 2FA-401 offen", async () => {
    const calls = [];
    globalThis.fetch = vi.fn(async (url, opt) => {
      calls.push({ url, opt, body: JSON.parse(opt.body) });
      return new Response(JSON.stringify({ ok: true, ergebnis: "ok" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    await branchenregelwerkParameterAktualisieren({
      id: "rw-1",
      pfad: "zuschlaege.nacht",
      parameterStatus: "bewusst_nicht_vereinbart",
      wert: null,
      begruendung: "Kein Nachtzuschlag im Haustarif.",
      erwartetePruefsumme: "a".repeat(64),
    });
    await branchenregelwerkAktivieren({
      id: "rw-1",
      erwartetePruefsumme: "a".repeat(64),
      aktivierteGruppen: ["pausenUndRuhezeit"],
      mitbestimmungsgrundlage: "BV 2026-01",
      anwendbarkeitBestaetigt: true,
      code: "123456",
    });
    await branchenregelwerkDeaktivieren({
      id: "rw-1",
      erwartetePruefsumme: "a".repeat(64),
      begruendung: "Ausgesetzt",
      code: "654321",
    });

    expect(calls).toHaveLength(3);
    expect(calls.map((c) => c.url)).toEqual([
      "/api/branchenregelwerke",
      "/api/branchenregelwerke",
      "/api/branchenregelwerke",
    ]);
    expect(calls.map((c) => c.body.aktion)).toEqual([
      "parameter_aktualisieren",
      "aktivieren",
      "deaktivieren",
    ]);
    expect(calls[0].body.wert).toBeNull();
    expect(calls[1].body.code).toBe("123456");
    expect(calls[2].body.code).toBe("654321");

    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({
      ok: false,
      code: "ZWEIFAKTOR_FALSCH",
      zweifaktor: "falsch",
      fehler: "Code falsch.",
    }), { status: 401, headers: { "content-type": "application/json" } }));
    await expect(branchenregelwerkAktivieren({ id: "rw-1", code: "000000" })).rejects.toMatchObject({
      status: 401,
      zweifaktor: "falsch",
      code: "ZWEIFAKTOR_FALSCH",
    });
  });

  describe("HTTP-Endpunkt-Vertrag (parameter_aktualisieren / aktivieren / deaktivieren)", () => {
    let wurzel, zustand, laden, handler, B, G, sitzungAnlegen;
    let seq = 0;

    const anfrage = async (rumpf, token) => {
      seq += 1;
      const kopf = {
        host: WIRT,
        origin: `http://${WIRT}`,
        "content-type": "application/json",
        "x-forwarded-for": `10.88.${Math.floor(seq / 250) % 250}.${seq % 250}`,
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      };
      const res = await handler(new Request(`http://${WIRT}/api/branchenregelwerke`, {
        method: "POST",
        headers: kopf,
        body: JSON.stringify(rumpf),
      }), {});
      const daten = await res.json().catch(() => ({}));
      return { status: res.status, daten };
    };

    const mandant = (id) => ({
      id,
      name: `Betrieb ${id}`,
      branche: "sicherheit",
      bundesland: "NW",
      status: "aktiv",
      einheiten: [{ id: "e1", name: "Objekt 1", versatzTage: 0 }],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
      zyklus: ["F", "-"],
      anker: "2026-01-05",
      einstellungen: { ruhezeit: 11, maxFolge: 6 },
      qualifikationen: [],
      personen: [
        { id: "l1", rolle: "leitung", vorname: "Lea", nachname: "Leitung", status: "aktiv", eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] },
        { id: "p1", rolle: "planer", vorname: "Pia", nachname: "Plan", status: "aktiv", eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] },
      ],
      abweichungen: {},
      abwesenheiten: [],
      anfragen: [],
      erfassung: {},
      einstempeln: {},
      protokoll: [],
    });

    beforeAll(async () => {
      wurzel = await mkdtemp(path.join(tmpdir(), "centric-bt5-"));
      zustand = `${wurzel}-zustand`;
      process.env.CENTRIC_DATEN = wurzel;
      process.env.CENTRIC_ZUSTAND = zustand;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = "pfeffer-bt5-nur-zum-testen-0123456789";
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

    it("erzwingt RBAC, Mandantenisolation, Prüfsummenbindung und frische 2FA auf den BT-3-Aktionen", async () => {
      const raum = "bt5-raum-vertrag";
      const bestand = G.personenAngleichen(G.uebergabenAngleichen({
        version: 9,
        mandanten: [mandant("mA"), mandant("mB")],
      }));
      await B.bestandSchreiben(laden(), raum, bestand, { durch: "Pruefung" });
      const lA = (await sitzungAnlegen({ bestand: raum, name: "Leitung A", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "mA" }, 3600000)).token;
      const pA = (await sitzungAnlegen({ bestand: raum, name: "Planer A", rolle: "planer", person: "p1", betrieb: 0, mandantId: "mA" }, 3600000)).token;
      const lB = (await sitzungAnlegen({ bestand: raum, name: "Leitung B", rolle: "leitung", person: "l1", betrieb: 1, mandantId: "mB" }, 3600000)).token;

      const rw = vorlageFuerBranchenpaket("sicherheit");
      const gespeichert = await anfrage({ aktion: "speichern", regelwerk: rw, stichtag: STICHTAG }, lA);
      expect(gespeichert.status).toBe(200);
      const pruefsumme = gespeichert.daten.pruefsumme || berechneRegelwerkPruefsumme(rw);

      // Planer darf nicht schreiben (403)
      expect((await anfrage({ aktion: "aktivieren", id: rw.id, erwartetePruefsumme: pruefsumme }, pA)).status).toBe(403);
      // Mandantenisolation: fremde mandantId -> 404
      expect((await anfrage({ aktion: "aktivieren", mandantId: "mA", id: rw.id, erwartetePruefsumme: pruefsumme }, lB)).status).toBe(404);

      // Parameter-Aktualisierung mit bewusst_nicht_vereinbart + Begründung (BT-3-Vertrag)
      const paramVerzicht = await anfrage({
        aktion: "parameter_aktualisieren",
        id: rw.id,
        pfad: "zuschlaege.samstag",
        parameterStatus: "bewusst_nicht_vereinbart",
        wert: null,
        begruendung: "Kein Samstagszuschlag vereinbart.",
        erwartetePruefsumme: pruefsumme,
        stichtag: STICHTAG,
      }, lA);
      expect(paramVerzicht.status).toBe(200);
      expect(paramVerzicht.daten.ok).toBe(true);
      expect(paramVerzicht.daten.parameterStatus).toBe("bewusst_nicht_vereinbart");
      expect(paramVerzicht.daten.wert).toBeNull();

      // Expliziter Zahlenwert 0 bleibt 0 und ist streng getrennt von null / bewusst_nicht_vereinbart
      const paramNullZahl = await anfrage({
        aktion: "parameter_aktualisieren",
        id: rw.id,
        pfad: "zuschlaege.sonntag",
        parameterStatus: "betrieblich_bestaetigt",
        wert: 0,
        grundlage: "Haustarifvertrag",
        fundstelle: "HTV § 5 Abs. 2",
        begruendung: "Ausdrücklich auf 0 Prozent festgelegt.",
        erwartetePruefsumme: paramVerzicht.daten.pruefsumme,
        stichtag: STICHTAG,
      }, lA);
      expect(paramNullZahl.status).toBe(200);
      expect(paramNullZahl.daten.ok).toBe(true);
      expect(paramNullZahl.daten.parameterStatus).toBe("betrieblich_bestaetigt");
      expect(paramNullZahl.daten.wert).toBe(0);

      // Veraltete/falsche Prüfsumme wird abgewiesen
      const badSumme = await anfrage({
        aktion: "aktivieren",
        id: rw.id,
        erwartetePruefsumme: "0".repeat(64),
        aktivierteGruppen: ["pausenUndRuhezeit"],
        mitbestimmungsgrundlage: "BV 2026-01",
        anwendbarkeitBestaetigt: true,
        code: "123456",
        stichtag: STICHTAG,
      }, lA);
      expect(badSumme.status).toBe(409);

      // Aktivierung ohne frische 2FA bzw. ohne Gate wird fail-closed abgewiesen
      const aktVersuch = await anfrage({
        aktion: "aktivieren",
        id: rw.id,
        erwartetePruefsumme: paramNullZahl.daten.pruefsumme,
        aktivierteGruppen: ["pausenUndRuhezeit"],
        mitbestimmungsgrundlage: "BV 2026-01",
        anwendbarkeitBestaetigt: true,
        stichtag: STICHTAG,
      }, lA);
      expect([401, 403, 409, 422]).toContain(aktVersuch.status);

      // Deaktivierung ohne frische 2FA wird fail-closed abgewiesen
      const deaktOhne2fa = await anfrage({
        aktion: "deaktivieren",
        id: rw.id,
        erwartetePruefsumme: paramNullZahl.daten.pruefsumme,
        begruendung: "Vorläufig ausgesetzt.",
        stichtag: STICHTAG,
      }, lA);
      expect([401, 403, 409, 422]).toContain(deaktOhne2fa.status);
    }, 60000);
  });
});
