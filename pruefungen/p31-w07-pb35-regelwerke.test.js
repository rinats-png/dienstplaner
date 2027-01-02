/* ==========================================================================
   P31-W07 — PB-35 Branchenregelwerke, § 113c PeBeM & ehrliches Gating

   Abgrenzung zu Wave-25F (`p29-w02-pb35-regelwerke.test.js`):
   Prüft gezielt die verbleibenden technischen Lücken ohne Duplikation:
     1. Parität und fail-closed Gating von `REGELREGISTER_WIRKSAM_STANDARD`
        gegenüber `REGELREGISTER_WIRKSAM` (ohne node:*-Import im Client-Modul).
     2. Gesetzliche ArbZG-§ 11-Vollständigkeit für alle 3 `gesetzlich`-Pakete
        (`industrie`, `logistik`, `komplexe_wechselschicht`).
     3. Schließung von Schema- und ArbZG-Bypässen (`mindestSonntageFreiImJahr`,
        `hart`/`abschwaechbar`, strikte HTTPS-URLs, fehlende `einheit`,
        Strukturfelder, `hinweise`/`offeneFreigaben`) sowie keine stillen
        `NaN`/Eingabe-Fallbacks in `erzeugeBaukastenRegeln` und
        `pruefePlanMitBranchenregelwerk`.
     4. Vollständige § 113c SGB XI (PeBeM) Verdrahtung inkl. FN-12-Trennung
        für `ambulante_pflege`, § 43b-Abweisung und `sperrt: false`.
     5. SSR- und Quelltextprüfung von `BranchenregelwerkeEditor.jsx`:
        expliziter Warnhinweis für Grundgerüst/`wert: null`, `ohne Fundstelle`,
        § 113c-Prüfkarte nur für AVR/Pflege, keine Inline-Stile/Farbliterale.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  BRANCHENREGELWERK_VORLAGEN,
  QUELLE_BETRIEBLICH,
  QUELLE_GESETZ,
  REGELREGISTER_WIRKSAM_STANDARD,
  erzeugeBaukastenRegeln,
  istRegelwerkGrundgeruest,
  offenePflegefelderZaehlen,
  pruefePflegePersonalquoteS113c,
  pruefePlanMitBranchenregelwerk,
  regelwerkWirkungStatus,
  regelwerkZusammenfassung,
  validiereBranchenregelwerk,
  vorlageFuerBranchenpaket,
  vorlageKlonen,
} from "../server/lib/branchenregelwerke.mjs";
import { REGELREGISTER_WIRKSAM } from "../server/lib/regelregister.mjs";
import { PEBEM_STANDARD_VERSIONEN } from "../server/lib/modul-pebem.mjs";
import { BranchenregelwerkeEditor } from "../src/ansichten/BranchenregelwerkeEditor.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HEUTE = "2026-12-25";
const PEBEM_URL = "https://www.gesetze-im-internet.de/sgb_11/__113c.html";
const ARBZG_11_URL = "https://www.gesetze-im-internet.de/arbzg/__11.html";

describe("P31-W07 / PB-35: REGELREGISTER_WIRKSAM-Parität & ehrliches Gating", () => {
  it("spiegelt REGELREGISTER_WIRKSAM === false ohne node:*-Import und blockiert produktive Aktivierung fail-closed", () => {
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(REGELREGISTER_WIRKSAM_STANDARD).toBe(REGELREGISTER_WIRKSAM);

    for (const v of BRANCHENREGELWERK_VORLAGEN) {
      const rw = vorlageKlonen(v.id);
      const status = regelwerkWirkungStatus(rw);
      expect(status.regelregisterWirksam, v.id).toBe(false);
      expect(status.grundgeruest, v.id).toBe(true);
      expect(status.tarifWirkung, v.id).toBe("keine");
      expect(status.darfProduktivAktivieren, v.id).toBe(false);
      expect(status.grund.length, v.id).toBeGreaterThan(20);

      // Wahrheitswertiger Nicht-Boolean darf Gating niemals öffnen
      expect(regelwerkWirkungStatus(rw, { regelregisterWirksam: /** @type {any} */ ("true") }).regelregisterWirksam).toBe(false);
      // Auch mit Opt-in bleibt ein Grundgerüst mit wert: null unwirksam
      const mitOptIn = regelwerkWirkungStatus(rw, { regelregisterWirksam: true });
      expect(mitOptIn.regelregisterWirksam).toBe(true);
      expect(mitOptIn.tarifWirkung).toBe("keine");
      expect(mitOptIn.darfProduktivAktivieren).toBe(false);
    }

    const ungueltig = vorlageKlonen("bdsw-wach-sicherheit");
    ungueltig.pruefstatus = "freigegeben";
    const zus = regelwerkZusammenfassung(ungueltig);
    expect(zus.pruefstatus).toBe("vorlaeufig");
    expect(zus.regelregisterWirksam).toBe(false);
    expect(zus.tarifWirkung).toBe("keine");
    expect(zus.darfProduktivAktivieren).toBe(false);
  });
});

describe("P31-W07 / PB-35: ArbZG-§ 11-Parität & Schließung von Schema-/Fallback-Lücken", () => {
  it("ergänzt § 11 Abs. 1 (15 Sonntage/Jahr) und amtliche quellenUrl auf allen gesetzlichen Z5-Paketen", () => {
    for (const pid of ["industrie", "logistik", "komplexe_wechselschicht"]) {
      const rw = vorlageFuerBranchenpaket(pid);
      expect(rw.ausgleich.ersatzruhetagSonntagTage).toMatchObject({
        wert: 14,
        quelle: QUELLE_GESETZ,
        fundstelle: "ArbZG § 11 Abs. 3 Satz 1",
        quellenUrl: ARBZG_11_URL,
        hart: true,
        abschwaechbar: false,
      });
      expect(rw.ausgleich.ersatzruhetagFeiertagWochen).toMatchObject({
        wert: 8,
        quelle: QUELLE_GESETZ,
        fundstelle: "ArbZG § 11 Abs. 3 Satz 2",
        quellenUrl: ARBZG_11_URL,
        hart: true,
        abschwaechbar: false,
      });
      expect(rw.ausgleich.mindestSonntageFreiImJahr).toMatchObject({
        wert: 15,
        einheit: "tage",
        quelle: QUELLE_GESETZ,
        fundstelle: "ArbZG § 11 Abs. 1",
        quellenUrl: ARBZG_11_URL,
        hart: true,
        abschwaechbar: false,
      });
      expect(rw.pflegePersonalbemessungS113c).toBeNull();
      expect(validiereBranchenregelwerk(rw).ok).toBe(true);
    }
  });

  it("schließt mindestSonntageFreiImJahr-, hart/abschwaechbar-, URL-, einheit- und Strukturfeld-Bypässe", () => {
    const mutationen = [
      ["§ 11 Abs. 1 als boolean", (r) => { r.ausgleich.mindestSonntageFreiImJahr.einheit = "boolean"; r.ausgleich.mindestSonntageFreiImJahr.wert = true; }],
      ["§ 11 Abs. 1 quelle manipuliert", (r) => { r.ausgleich.mindestSonntageFreiImJahr.quelle = QUELLE_BETRIEBLICH; }],
      ["§ 11 Abs. 1 abschwaechbar", (r) => { r.ausgleich.mindestSonntageFreiImJahr.abschwaechbar = true; }],
      ["§ 11 Abs. 1 hart entfernt", (r) => { delete r.ausgleich.mindestSonntageFreiImJahr.hart; }],
      ["§ 11 Abs. 1 NaN", (r) => { r.ausgleich.mindestSonntageFreiImJahr.wert = Number.NaN; }],
      ["Ruhezeit hart entfernt", (r) => { delete r.pausenUndRuhezeit.ruhezeitMinStunden.hart; }],
      ["Ruhezeit abschwaechbar string", (r) => { r.pausenUndRuhezeit.ruhezeitMinStunden.abschwaechbar = "nein"; }],
      ["URL leerer Host", (r) => { r.pausenUndRuhezeit.ruhezeitMinStunden.quellenUrl = "https:///pfad"; }],
      ["URL mit Credentials", (r) => { r.pausenUndRuhezeit.ruhezeitMinStunden.quellenUrl = ["https://", "u", ":", "p", "@example.org/a"].join(""); }],
      ["URL nur Schema", (r) => { r.pausenUndRuhezeit.ruhezeitMinStunden.quellenUrl = "https://"; }],
      ["fehlende einheit", (r) => { delete r.zuschlaege.nacht.einheit; }],
      ["Personenmerkmal in Bezeichnung", (r) => { r.zuschlaege.nacht.bezeichnung = "Krankheitsbedingter Abschlag"; }],
      ["Personenmerkmal in regionalStruktur.tarifgebiet", (r) => { r.regionalStruktur[0].tarifgebiet = "Leistungszulage"; }],
      ["hinweise keine Liste", (r) => { r.hinweise = "nur text"; }],
      ["offeneFreigaben mit Zahl", (r) => { r.offeneFreigaben = [42]; }],
    ];

    for (const [titel, mut] of mutationen) {
      const rw = vorlageKlonen("bdsw-wach-sicherheit");
      mut(rw);
      const val = validiereBranchenregelwerk(rw);
      expect(val.ok, titel).toBe(false);
    }

    const avrMut = vorlageKlonen("avr-diakonie-rahmen");
    avrMut.anlagenStruktur[0].anlagenBezug = "Fehlzeiten-Anlage";
    expect(validiereBranchenregelwerk(avrMut).ok).toBe(false);

    const avrBdMut = vorlageKlonen("avr-diakonie-rahmen");
    avrBdMut.bereitschaftsdienstStufen[0].bezeichnung = "Verhaltensstufe I";
    expect(validiereBranchenregelwerk(avrBdMut).ok).toBe(false);
  });

  it("verhindert stille NaN-/Eingabe-Fallbacks in erzeugeBaukastenRegeln und pruefePlanMitBranchenregelwerk", () => {
    const mitNaN = vorlageFuerBranchenpaket("industrie");
    mitNaN.pausenUndRuhezeit.betrieblicheRuhezeitStunden.wert = Number.NaN;
    mitNaN.schichtKorridore.betrieblichMaxSchichtStunden.wert = Number.NaN;
    const regeln = erzeugeBaukastenRegeln(mitNaN);
    expect(Number.isFinite(regeln.find((r) => r.id.endsWith("ARBZG-RUHEZEIT")).parameter.mindestens)).toBe(true);
    expect(Number.isFinite(regeln.find((r) => r.id.endsWith("ARBZG-SCHICHTDAUER")).parameter.hoechstens)).toBe(true);

    const bdsw = vorlageKlonen("bdsw-wach-sicherheit");
    const badKontext = pruefePlanMitBranchenregelwerk(bdsw, {
      ruhezeitStunden: Number.POSITIVE_INFINITY,
      schichtStunden: Number.NaN,
      pausenMinuten: /** @type {any} */ ("30"),
    });
    expect(badKontext.ok).toBe(false);
    expect(badKontext.status).toBe("verletzt");
    expect(badKontext.befunde.some((b) => b.art === "eingabe" && b.sperrt === false)).toBe(true);
    expect(badKontext.wirkung.regelregisterWirksam).toBe(false);
    expect(badKontext.wirkung.tarifWirkung).toBe("keine");

    // Ungültiges Regelwerk darf niemals status: "erfuellt" melden
    const invalidRw = vorlageKlonen("bdsw-wach-sicherheit");
    invalidRw.name = "";
    const invErgebnis = pruefePlanMitBranchenregelwerk(invalidRw, {
      ruhezeitStunden: 11,
      schichtStunden: 8,
      pausenMinuten: 30,
    });
    expect(invErgebnis.ok).toBe(false);
    expect(invErgebnis.status).toBe("verletzt");
  });
});

describe("P31-W07 / PB-35: Vollständige § 113c SGB XI (PeBeM) Verdrahtung", () => {
  it("hält anhaltswerte und fachkraftAnteilZiel strikt null und trennt ambulante Pflege nach FN-12", () => {
    const avr = vorlageKlonen("avr-diakonie-rahmen");
    expect(avr.pflegePersonalbemessungS113c).toMatchObject({
      pebemVersion: PEBEM_STANDARD_VERSIONEN[0].version,
      versorgungsform: null,
      anwendbar: null,
      anhaltswerte: null,
      fachkraftAnteilZiel: null,
      quelle: QUELLE_BETRIEBLICH,
      quellenUrl: PEBEM_URL,
      pruefstatus: "vorlaeufig",
      sperrt: false,
    });
    expect(validiereBranchenregelwerk(avr).ok).toBe(true);
    expect(istRegelwerkGrundgeruest(avr)).toBe(true);
    expect(offenePflegefelderZaehlen(avr).felder.map((f) => f.pfad)).toEqual(expect.arrayContaining([
      "pflegePersonalbemessungS113c.anhaltswerte",
      "pflegePersonalbemessungS113c.fachkraftAnteilZiel",
    ]));

    const amb = vorlageFuerBranchenpaket("ambulante_pflege");
    expect(amb.pflegePersonalbemessungS113c.versorgungsform).toBe("ambulant");
    expect(amb.pflegePersonalbemessungS113c.anwendbar).toBe(false);
    expect(validiereBranchenregelwerk(amb).ok).toBe(true);
    expect(offenePflegefelderZaehlen(amb).felder.map((f) => f.pfad)).not.toContain("pflegePersonalbemessungS113c.anhaltswerte");

    const ungueltig = [
      (r) => { r.pflegePersonalbemessungS113c.sperrt = true; },
      (r) => { r.pflegePersonalbemessungS113c.versorgungsform = "gemischt"; },
      (r) => { r.pflegePersonalbemessungS113c.versorgungsform = "ambulant"; r.pflegePersonalbemessungS113c.anwendbar = true; },
      (r) => { r.pflegePersonalbemessungS113c.anhaltswerte = { pg1: -1 }; },
      (r) => { r.pflegePersonalbemessungS113c.fachkraftAnteilZiel = 1.2; },
      (r) => { r.pflegePersonalbemessungS113c.pruefstatus = "geprueft"; },
      (r) => { r.pflegePersonalbemessungS113c.quellenUrl = "http://www.gesetze-im-internet.de/sgb_11/__113c.html"; },
    ];
    for (const mut of ungueltig) {
      const klon = vorlageKlonen("avr-diakonie-rahmen");
      mut(klon);
      expect(validiereBranchenregelwerk(klon).ok).toBe(false);
    }
  });

  it("verdrahtet pruefePflegePersonalquoteS113c und pruefePlanMitBranchenregelwerk inkl. § 43b-Sperre und sperrt: false", () => {
    const pflege = vorlageFuerBranchenpaket("pflege");
    const voll = pruefePflegePersonalquoteS113c(pflege, {
      heute: HEUTE,
      einheit: {
        versorgungsform: "vollstationaer",
        bewohnerNachPflegegrad: { pg1: 2, pg2: 4, pg3: 6, pg4: 3, pg5: 1 },
        fachkraefte: 3,
        pflegekraefte: 6,
      },
    });
    expect(voll.ok).toBe(true);
    expect(voll.sperrt).toBe(false);
    expect(voll.zustand).toBe("vorlaeufig");
    expect(voll.quellenUrl).toBe(PEBEM_URL);
    expect(voll.kennzahlen.fachkraftAnteilIst).toBe(0.5);
    expect(voll.kennzahlen.fachkraftAnteilZiel).toBeNull();
    expect(voll.kennzahlen.zielErreicht).toBeNull();

    // Ambulante Pflege ohne explizite einheit.versorgungsform darf niemals still als vollstationär laufen
    const amb = vorlageFuerBranchenpaket("ambulante_pflege");
    const ambErg = pruefePflegePersonalquoteS113c(amb, {
      heute: HEUTE,
      einheit: { fachkraefte: 2, pflegekraefte: 4 },
    });
    expect(ambErg.ok).toBe(true);
    expect(ambErg.zustand).toBe("nicht_anwendbar");
    expect(ambErg.sperrt).toBe(false);

    // § 43b SGB XI Betreuungskraft darf nicht als Pflege-/Fachkraft gezählt werden (über pruefePlanMitBranchenregelwerk)
    const quals = [
      { id: "q-pfk", name: "Pflegefachkraft", fachkraft: true },
      { id: "q-43b", name: "Betreuungskraft § 43b SGB XI", fachkraft: false, grundlage: "§ 43b SGB XI" },
    ];
    const planMit43b = pruefePlanMitBranchenregelwerk(pflege, {
      ruhezeitStunden: 11,
      schichtStunden: 8,
      pausenMinuten: 30,
      stichtag: HEUTE,
      mandant: { qualifikationen: quals, pflegeNiveaus: [] },
      pebem: {
        versorgungsform: "vollstationaer",
        fachkraefte: 2,
        pflegekraefte: 4,
        qualifikationenInZaehlung: ["q-pfk", "q-43b"],
      },
    });
    expect(planMit43b.ok).toBe(false);
    expect(planMit43b.pebemPruefung.ok).toBe(false);
    expect(planMit43b.pebemPruefung.sperrt).toBe(false);
    expect(planMit43b.befunde.some((b) => b.art === "pebem_113c" && b.sperrt === false)).toBe(true);

    // Ohne pebem/pflegeEinheit bleiben bestehende Planprüfungen sauber ohne PeBeM-Befunde
    const ohnePebem = pruefePlanMitBranchenregelwerk(pflege, {
      ruhezeitStunden: 11,
      schichtStunden: 8,
      pausenMinuten: 30,
    });
    expect(ohnePebem.ok).toBe(true);
    expect(ohnePebem.status).toBe("erfuellt");
    expect(ohnePebem.pebemPruefung).toBeNull();
    expect(ohnePebem.befunde).toEqual([]);
  });
});

describe("P31-W07 / PB-35 UI: Warnbanner, Fundstellen-Hinweis & § 113c-Prüfkarte", () => {
  it("zeigt explizite Grundgerüst-/Inaktiv-Warnung, ohne-Fundstelle-Warnung und § 113c-Prüfkarte ohne Stil-/Textfehler", async () => {
    const avrHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialVorlageId: "avr-diakonie-rahmen",
      darfSchreibenOverride: true,
    }));
    expect(avrHtml).toContain("role=\"note\"");
    expect(avrHtml).toContain("nicht produktiv wirksam");
    expect(avrHtml).toContain("nur ArbZG-Grenzen aktiv");
    expect(avrHtml).toContain("§ 113c SGB XI");
    expect(avrHtml).toContain(PEBEM_URL);
    expect(avrHtml).toContain("nur Hinweis (keine Sperre)");
    expect(avrHtml).toContain("Richtwerte offen");
    expect(avrHtml).not.toMatch(/\b(?:PB-35|W12|P31|Crystal\s+1\.\d|Version\s+\d|v\d+\.\d+)\b/i);

    const ambHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialVorlageId: "ambulante_pflege",
      darfSchreibenOverride: false,
    }));
    expect(ambHtml).toContain("nicht anwendbar");
    expect(ambHtml).toContain("Landesrahmenvertrag");

    const bdswOhneFundstelle = vorlageKlonen("bdsw-wach-sicherheit");
    bdswOhneFundstelle.zuschlaege.nacht.wert = 20;
    bdswOhneFundstelle.zuschlaege.nacht.aktiv = true;
    bdswOhneFundstelle.zuschlaege.nacht.fundstelle = null;
    const bdswHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialRegelwerk: bdswOhneFundstelle,
      darfSchreibenOverride: true,
    }));
    expect(bdswHtml).toContain("ohne Fundstelle");
    expect(bdswHtml).not.toContain("Personalbemessung (§ 113c SGB XI)");

    const quelle = await readFile(path.join(WURZEL, "src/ansichten/BranchenregelwerkeEditor.jsx"), "utf8");
    const ohneKommentar = quelle.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(ohneKommentar).not.toMatch(/style\s*=\s*\{\{/);
    expect(ohneKommentar).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(ohneKommentar).not.toMatch(/window\.(?:confirm|prompt)\s*\(/);
    expect(ohneKommentar).toContain("pruefstatus = \"vorlaeufig\"");
  });
});
