/* ==========================================================================
   W07 — Branchenregelwerke & Qualifikationen (PB-35, 09.04, 10.02)

   Prüft:
     1. PB-35: Bundesgesetzlich eindeutige ArbZG-Untergrenzen inkl. § 11 Abs. 1
        (15 beschäftigungsfreie Sonntage/Jahr) und amtlicher quellenUrl in
        branchenregelwerke.mjs, tarifvorlagen.mjs (ARBZG_UNTERGRENZE_QUELLEN)
        und branchenkatalog.mjs (GETEILT-RUHE-01) bei strikt wert: null für
        alle nicht-gesetzlichen Tarifwerte und REGELREGISTER_WIRKSAM === false.
     2. 09.04: § 113c SGB XI (PeBeM) quellenUrl-Durchreichung ohne erfundene
        Werte, strikte Trennung vollstationär/ambulant und § 43b-Abweisung,
        UI-Verdrahtung über PflegeQualErgaenzung / PebemHinweis.
     3. 10.02: dienstarten.s34a Server-Validierung (dienstartenFehler),
        Rechteprüfung (s34aZusammen) und UI-Verdrahtung in dienstarten.jsx.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  ARBZG_HARTE_GRENZEN,
  BRANCHENREGELWERK_VORLAGEN,
  QUELLE_BETRIEBLICH,
  QUELLE_GESETZ,
  validiereBranchenregelwerk,
  vorlageKlonen,
} from "../server/lib/branchenregelwerke.mjs";
import {
  ARBZG_UNTERGRENZE,
  ARBZG_UNTERGRENZE_QUELLEN,
  TARIFVORLAGEN_GERUESTE,
  istGrundgeruest,
} from "../server/lib/tarifvorlagen.mjs";
import {
  PEBEM_STANDARD_VERSIONEN,
  bewertePebemEinheit,
  pruefePebemFassung,
} from "../server/lib/modul-pebem.mjs";
import { pflegeZusammen } from "../server/lib/modul-pflegequal.mjs";
import { REGELN_BRANCHEN, pruefeBranchenkatalog } from "../server/lib/branchenkatalog.mjs";
import { REGELREGISTER_WIRKSAM } from "../server/lib/regelregister.mjs";
import { dienstartenFehler } from "../server/lib/gestalt.mjs";
import { S34A_ARTEN, s34aEinrichten } from "../server/lib/s34a.mjs";
import { s34aZusammen } from "../server/lib/s34a-rechte.mjs";
import { BranchenregelwerkeEditor } from "../src/ansichten/BranchenregelwerkeEditor.jsx";
import { Dienstarten } from "../src/ansichten/dienstarten.jsx";
import { PflegeQualErgaenzung } from "../src/module/pflegequal-pflege.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HEUTE = "2026-12-25";

function sammleFelder(rw) {
  const felder = [];
  for (const gruppe of [rw.zuschlaege, rw.schichtKorridore, rw.pausenUndRuhezeit, rw.rufbereitschaft, rw.ausgleich]) {
    if (!gruppe || typeof gruppe !== "object") continue;
    for (const [k, v] of Object.entries(gruppe)) {
      if (v && typeof v === "object" && !Array.isArray(v) && "wert" in v && "quelle" in v) {
        felder.push({ key: k, feld: v });
      }
    }
  }
  return felder;
}

describe("W07 / PB-35: Bundesgesetzliche Untergrenzen, Quellen & Null-Disziplin", () => {
  it("hält ArbZG § 11 Abs. 1 (15 Sonntage/Jahr) und amtliche quellenUrl auf allen gesetzlichen Feldern ohne Tarifwert-Erfindung", () => {
    expect(ARBZG_HARTE_GRENZEN.mindestSonntageFreiImJahr).toBe(15);
    expect(REGELREGISTER_WIRKSAM).toBe(false);

    for (const v of BRANCHENREGELWERK_VORLAGEN) {
      const rw = vorlageKlonen(v.id);
      expect(rw.ausgleich.mindestSonntageFreiImJahr).toMatchObject({
        wert: 15,
        einheit: "tage",
        quelle: QUELLE_GESETZ,
        fundstelle: "ArbZG § 11 Abs. 1",
        quellenUrl: "https://www.gesetze-im-internet.de/arbzg/__11.html",
        hart: true,
        abschwaechbar: false,
      });
      expect(rw.ausgleich.ersatzruhetagSonntagTage.fundstelle).toBe("ArbZG § 11 Abs. 3 Satz 1");
      expect(rw.ausgleich.ersatzruhetagFeiertagWochen.fundstelle).toBe("ArbZG § 11 Abs. 3 Satz 2");

      for (const { key, feld } of sammleFelder(rw)) {
        if (feld.quelle === QUELLE_GESETZ) {
          expect(feld.quellenUrl, `${v.id}.${key}`).toMatch(/^https:\/\/www\.gesetze-im-internet\.de\/arbzg\/__\d+\.html$/);
          expect(feld.hart, `${v.id}.${key}`).toBe(true);
          expect(feld.abschwaechbar, `${v.id}.${key}`).toBe(false);
        } else {
          expect(feld.wert, `${v.id}.${key}`).toBeNull();
          expect(feld.quelle, `${v.id}.${key}`).toBe(QUELLE_BETRIEBLICH);
        }
      }
      expect(validiereBranchenregelwerk(rw).ok).toBe(true);
    }

    const unterlauf = vorlageKlonen("bdsw-wach-sicherheit");
    unterlauf.ausgleich.mindestSonntageFreiImJahr.wert = 14;
    const ergUnterlauf = validiereBranchenregelwerk(unterlauf);
    expect(ergUnterlauf.ok).toBe(false);
    expect(ergUnterlauf.arbzgVerstoesse.some((t) => t.includes("§ 11 Abs. 1"))).toBe(true);

    const nullWert = vorlageKlonen("avr-diakonie-rahmen");
    nullWert.ausgleich.mindestSonntageFreiImJahr.wert = null;
    expect(validiereBranchenregelwerk(nullWert).ok).toBe(false);

    const legacy = vorlageKlonen("bdsw-wach-sicherheit");
    delete legacy.ausgleich.mindestSonntageFreiImJahr;
    expect(validiereBranchenregelwerk(legacy).ok).toBe(true);

    for (const badUrl of ["http://www.gesetze-im-internet.de/arbzg/__5.html", "javascript:alert(1)"]) {
      const rwBad = vorlageKlonen("bdsw-wach-sicherheit");
      rwBad.pausenUndRuhezeit.ruhezeitMinStunden.quellenUrl = badUrl;
      expect(validiereBranchenregelwerk(rwBad).ok, badUrl).toBe(false);
    }

    const html = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialVorlageId: "bdsw-wach-sicherheit",
      darfSchreibenOverride: false,
    }));
    expect(html).toContain("Beschäftigungsfreie Sonntage je Jahr");
    expect(html).toContain("https://www.gesetze-im-internet.de/arbzg/__11.html");
    expect(html).toContain("Gesetzliche Quelle");
  });

  it("hält ARBZG_UNTERGRENZE_QUELLEN konsistent und belässt TARIFVORLAGEN_GERUESTE sowie REGELN_BRANCHEN fail-closed", () => {
    expect(Object.isFrozen(ARBZG_UNTERGRENZE_QUELLEN)).toBe(true);
    expect(Object.keys(ARBZG_UNTERGRENZE_QUELLEN).sort()).toEqual(Object.keys(ARBZG_UNTERGRENZE).sort());
    for (const [k, wert] of Object.entries(ARBZG_UNTERGRENZE)) {
      const q = ARBZG_UNTERGRENZE_QUELLEN[k];
      expect(Object.isFrozen(q), k).toBe(true);
      expect(q.wert, k).toBe(wert);
      expect(q.fundstelle, k).toMatch(/^ArbZG § /);
      expect(q.quellenUrl, k).toMatch(/^https:\/\/www\.gesetze-im-internet\.de\/arbzg\/__\d+\.html$/);
    }

    for (const v of TARIFVORLAGEN_GERUESTE) {
      expect(v.pruefstatus).toBe("vorlaeufig");
      expect(v.grundgeruest).toBe(true);
      expect(istGrundgeruest(v, { heute: HEUTE })).toBe(true);
      expect(v.quellenUrl).toBeNull();
      expect(v.zuschlagssaetze.every((z) => z.wert === null)).toBe(true);
    }

    expect(REGELN_BRANCHEN).toHaveLength(25);
    expect(pruefeBranchenkatalog()).toEqual([]);
    const geteilt = REGELN_BRANCHEN.find((r) => r.id === "GETEILT-RUHE-01");
    expect(geteilt).toMatchObject({
      ebene: "bund",
      quelle: "ArbZG",
      fundstelle: "§ 5 Abs. 1",
      quellenURL: "https://www.gesetze-im-internet.de/arbzg/__5.html",
      pruefstatus: "provisional",
      hoechsteStufe: "hinweis",
    });
  });
});

describe("W07 / 09.04: § 43b / § 113c Trennung & PeBeM-Verdrahtung", () => {
  it("liefert § 113c-quellenUrl ohne erfundene Richtwerte, trennt Versorgungsformen und blockiert § 43b-Vermischung", () => {
    const std = PEBEM_STANDARD_VERSIONEN[0];
    expect(std.quellenUrl).toBe("https://www.gesetze-im-internet.de/sgb_11/__113c.html");
    expect(std.anhaltswerte).toBeNull();
    expect(std.fachkraftAnteilZiel).toBeNull();
    expect(pruefePebemFassung(std, { heute: HEUTE }).pruefstatus).toBe("vorlaeufig");

    const quals = [
      { id: "q-pfk", name: "Pflegefachkraft", fachkraft: true },
      { id: "q-bk", name: "Betreuungskraft § 43b SGB XI", fachkraft: false, grundlage: "§ 43b SGB XI" },
    ];
    const m = {
      id: "m-pf-w07",
      qualifikationen: quals,
      einheiten: [
        { id: "e-voll", name: "WB Vollstationär", versorgungsform: "vollstationaer" },
        { id: "e-amb", name: "Tour Ambulant", versorgungsform: "ambulant" },
      ],
      pflegeNiveaus: [
        { id: "n-fk", name: "Fachkräfte", gruppe: "fachkraft", versorgung: "vollstationaer", qualifikationen: ["q-pfk"] },
        { id: "n-bk", name: "Betreuung", gruppe: "betreuung", versorgung: "vollstationaer", qualifikationen: ["q-bk"] },
      ],
      pebem: { versionen: [std] },
    };

    const voll = bewertePebemEinheit({ versorgungsform: "vollstationaer", fachkraefte: 2, pflegekraefte: 4 }, { qualifikationen: quals, heute: HEUTE });
    expect(voll.ok).toBe(true);
    expect(voll.sperrt).toBe(false);
    expect(voll.quellenUrl).toBe("https://www.gesetze-im-internet.de/sgb_11/__113c.html");

    const badUrl = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", fachkraefte: 2, pflegekraefte: 4 },
      { fassung: { ...std, quellenUrl: "http://unsicher.example" }, heute: HEUTE },
    );
    expect(badUrl.ok).toBe(false);
    expect(badUrl.quellenUrl).toBeNull();

    const amb = bewertePebemEinheit({ versorgungsform: "ambulant", fachkraefte: 2, pflegekraefte: 4 }, { heute: HEUTE });
    expect(amb.zustand).toBe("nicht_anwendbar");
    expect(amb.quellenUrl).toBe("https://www.gesetze-im-internet.de/sgb_11/__113c.html");

    expect(pflegeZusammen({ ...m, pflegeNiveaus: [{ id: "n-bad", name: "Mix", gruppe: "assistenz", versorgung: "vollstationaer", qualifikationen: ["q-bk"] }] }, m).grund).toMatch(/43b SGB XI/);
    expect(pflegeZusammen(m, m).grund).toBeUndefined();

    const htmlVoll = renderToStaticMarkup(h(PflegeQualErgaenzung, {
      k: { m, einheitId: "e-voll", personenImDienst: [], qualGueltig: () => true, heute: HEUTE },
      register: [],
    }));
    expect(htmlVoll).toContain('data-modul="pebem-113c"');
    expect(htmlVoll).toContain("rein hinweisgebend");

    const htmlAmb = renderToStaticMarkup(h(PflegeQualErgaenzung, {
      k: { m, einheitId: "e-amb", personenImDienst: [], qualGueltig: () => true, heute: HEUTE },
      register: [],
    }));
    expect(htmlAmb).toContain("Nicht anwendbar:");
  });
});

describe("W07 / 10.02: dienstarten.s34a Server-Validierung & UI-Verdrahtung", () => {
  const mindest = { mo_do: 1, fr: 1, sa: 0, so: 0 };
  const basisDa = (extra = {}) => ({ id: "d1", name: "Dienst", kurz: "D", start: "06:00", ende: "14:00", pause: 30, mindest, ...extra });

  it("weist ungültige dienstarten.s34a-Werte ab und erlaubt gültige S34A_ARTEN sowie Altbestand unverändert", () => {
    for (const okWert of [...Object.keys(S34A_ARTEN), "", null, undefined]) {
      expect(dienstartenFehler({ mandanten: [{ id: "m1", dienstarten: [basisDa({ s34a: okWert })] }] }), String(okWert)).toBeNull();
    }
    for (const badWert of ["sachkund", "toString", "__proto__", "sachkunde ", 123, true]) {
      const f = dienstartenFehler({ mandanten: [{ id: "m1", dienstarten: [basisDa({ s34a: badWert })] }] });
      expect(f, String(badWert)).not.toBeNull();
      expect(f.feld).toBe("mandanten[0].dienstarten[0].s34a");
    }

    const alt = { mandanten: [{ id: "m1", dienstarten: [basisDa({ s34a: "alt-wert" })] }] };
    expect(dienstartenFehler(alt, alt)).toBeNull();

    const m = s34aEinrichten({
      id: "m-sich",
      branche: "sicherheit",
      dienstarten: [basisDa({ s34a: "bewachung" })],
      qualifikationen: [],
      personen: [],
      einstellungen: {},
    }, { seit: HEUTE, von: "l1" });
    expect(s34aZusammen(
      m,
      { ...m, dienstarten: [basisDa({ s34a: "keine" })] },
      { darfOrgEdit: false, person: "p1", heute: HEUTE },
    ).grund).toBeTruthy();
    expect(s34aZusammen(
      m,
      { ...m, dienstarten: [basisDa({ s34a: "keine" })] },
      { darfOrgEdit: true, person: "l1", heute: HEUTE },
    ).grund).toBeUndefined();
  });

  it("verdrahtet § 34a-Anzeige und Einordnungs-Auswahl in src/ansichten/dienstarten.jsx nur für Sicherheitsbetriebe", () => {
    const akt = {
      neueDienstart() {},
      aendereDienstart() {},
      archiviereDienstart() {},
      loescheDienstart() {},
      setzeEinheitBedarf() {},
      setzeQual() {},
    };
    const mSich = s34aEinrichten({
      id: "m-sich",
      name: "Objektschutz",
      branche: "sicherheit",
      einheiten: [],
      qualifikationen: [],
      zyklus: { tage: [] },
      abweichungen: {},
      dienstarten: [
        basisDa({ id: "d-sk", name: "Kontrollgang", kurz: "K", s34a: "sachkunde" }),
        basisDa({ id: "d-bw", name: "Pforte", kurz: "P", s34a: "bewachung" }),
        basisDa({ id: "d-ke", name: "Verwaltung", kurz: "V", s34a: "keine" }),
        basisDa({ id: "d-of", name: "Offen", kurz: "O" }),
        basisDa({ id: "d-rf", name: "Ruf", kurz: "R", form: "ruf" }),
      ],
      einstellungen: {},
    }, { seit: HEUTE, von: "l1" });

    const htmlSich = renderToStaticMarkup(h(Dienstarten, { sitz: { rolle: "leitung", mandant: mSich, person: { id: "l1", rolle: "leitung" } }, akt }));
    expect(htmlSich).toContain('data-befund="dienstart-s34a"');
    expect(htmlSich).toContain("§ 34a: Sachkunde");
    expect(htmlSich).toContain("§ 34a: Unterrichtung");
    expect(htmlSich).toContain("§ 34a: keine Bewachung");
    expect(htmlSich).toContain("§ 34a: Einordnung offen");
    expect(htmlSich).toContain("§ 34a: keine (Rufbereitschaft)");

    const mPflege = { ...mSich, id: "m-pf", branche: "pflege", einstellungen: {} };
    const htmlPflege = renderToStaticMarkup(h(Dienstarten, { sitz: { rolle: "leitung", mandant: mPflege, person: { id: "l1", rolle: "leitung" } }, akt }));
    expect(htmlPflege).not.toContain('data-befund="dienstart-s34a"');

    const quelle = readFileSync(path.join(WURZEL, "src/ansichten/dienstarten.jsx"), "utf8");
    expect(quelle).toContain("Einordnung nach § 34a GewO");
    expect(quelle).toContain("Object.entries(S34A_ARTEN)");
    expect(quelle).toContain("disabled={!kannS34a}");
    expect(quelle).toContain("if (!g.s34a) delete g.s34a;");
  });
});
