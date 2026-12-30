/* ==========================================================================
   PB-35 — Fail-safe Hardening für null-/Leer-Pfade &
   regionale Konfigurierbarkeit (AVR Diakonie / PeBeM / Abrechnungsdaten)
   ========================================================================== */
import { describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  REGELREGISTER_WIRKSAM_STANDARD,
  istRegelwerkGrundgeruest,
  offenePflegefelderZaehlen,
  pruefePflegePersonalquoteS113c,
  validiereBranchenregelwerk,
  vorlageFuerBranchenpaket,
} from "../server/lib/branchenregelwerke.mjs";
import { REGELREGISTER_WIRKSAM } from "../server/lib/regelregister.mjs";
import {
  PEBEM_BUNDESLAENDER_LRV_STATUS,
  PEBEM_STANDARD_VERSIONEN,
  berechnePebemObergrenzenS113c,
  pruefePebemFassung,
} from "../server/lib/modul-pebem.mjs";
import { Abrechnungsdaten } from "../src/ansichten/abrechnungsdaten.jsx";
import { BranchenregelwerkeEditor } from "../src/ansichten/BranchenregelwerkeEditor.jsx";
import { UNBESTIMMT_WERT_LABEL } from "../server/lib/tarifvorlagen.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HEUTE = "2026-12-29";

describe("PB-35: Fail-safe-Absicherung gegen stille null-/0-Umwandlung", () => {
  it("lässt REGELREGISTER_WIRKSAM und REGELREGISTER_WIRKSAM_STANDARD strikt false", () => {
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(REGELREGISTER_WIRKSAM_STANDARD).toBe(false);
  });

  it("weist in berechnePebemObergrenzenS113c leere {} und explizite null-Pflegegrade fail-closed ab", () => {
    for (const bad of [{}, { pg1: null }, { pg1: 10, pg2: null }]) {
      const res = berechnePebemObergrenzenS113c(bad, { stichtag: HEUTE, bundesland: "NW" });
      expect(res.ok, JSON.stringify(bad)).toBe(false);
      expect(res.sperrt, JSON.stringify(bad)).toBe(false);
      expect(res.obergrenzen, JSON.stringify(bad)).toBeNull();
      expect(res.fehler.length, JSON.stringify(bad)).toBeGreaterThan(0);
    }

    const teil = berechnePebemObergrenzenS113c({ pg1: 10 }, { stichtag: HEUTE, bundesland: "NW" });
    expect(teil.ok).toBe(true);
    expect(teil.sperrt).toBe(false);
    expect(teil.fehlendeGrade).toEqual(["pg2", "pg3", "pg4", "pg5"]);
    expect(teil.obergrenzen.bewohnerGesamt).toBe(10);
  });

  it("behandelt anhaltswerte: {} in branchenregelwerke.mjs fail-closed wie null", () => {
    const rw = vorlageFuerBranchenpaket("pflege");
    rw.pflegePersonalbemessungS113c.anhaltswerte = {};
    expect(offenePflegefelderZaehlen(rw).felder.map((f) => f.pfad)).toContain("pflegePersonalbemessungS113c.anhaltswerte");
    expect(istRegelwerkGrundgeruest(rw)).toBe(true);

    const geprueft = structuredClone(rw);
    geprueft.pflegePersonalbemessungS113c.fachkraftAnteilZiel = 0.5;
    geprueft.pflegePersonalbemessungS113c.pruefstatus = "geprueft";
    geprueft.pflegePersonalbemessungS113c.geprueftAm = HEUTE;
    const val = validiereBranchenregelwerk(geprueft);
    expect(val.ok).toBe(false);
    expect(val.fehler.some((f) => /anhaltswerte.*null oder leer/.test(f))).toBe(true);
  });

  it("summiert in Abrechnungsdaten fehlende Zuschlagsstunden (null) nicht still als 0,0 h", () => {
    const p1 = {
      id: "p1",
      vorname: "Anna",
      nachname: "Test",
      rolle: "mitarbeiter",
      status: "aktiv",
      wochenstunden: 39,
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
      qualifikationen: [],
    };
    const m = {
      id: "m-pb35-null",
      name: "Testbetrieb PB-35",
      branche: "pflege",
      personen: [p1],
      einheiten: [{ id: "e1", name: "Bereich 1" }],
      zyklus: [],
      anker: "2026-01-05",
      dienstarten: [{ id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 0 }],
      abweichungen: { "p1|2027-01-03": "N" },
      erfassung: {},
      einstempeln: {},
      abwesenheiten: [],
      einstellungen: {
        wochenstunden: 40,
        urlaubsanspruch: 24,
        ruhezeit: 11,
        maxTagesstunden: 10,
        ausgleichWochen: 24,
        pausen: { ab6h: 30, ab9h: 45 },
        nachtVon: "23:00",
        nachtBis: "06:00",
      },
      zuschlaege: [{ id: "nacht", name: "Nacht", art: "nacht", prozent: 25, aktiv: true }],
      monatsabschluss: {},
      sichtIstDaten: { umfang: "personen", personen: [] },
    };
    const sitz = { rolle: "kunde", mandant: m, person: p1 };
    const html = renderToStaticMarkup(h(Abrechnungsdaten, { sitz, ym: "2027-01", setYm: () => {}, akt: {} }));
    expect(html).not.toContain(">– h<"); // kollision-ok: fester Einheitstext nach fehlendem Stundenwert
    expect(html).not.toContain("NaN"); // kollision-ok: prüft Abwesenheit von NaN im gerenderten HTML
    expect(html).toContain(">–<");
    expect(html).not.toMatch(/Nachtstunden.*?0,0/);
    expect(html).not.toContain(UNBESTIMMT_WERT_LABEL);
  });

  it("bietet Bundesland-Auswahl und AVR-Regionenregister-Vorschläge für AVR/Pflege ohne Client-Bundle-Leak", async () => {
    const rw = vorlageFuerBranchenpaket("pflege");
    const html = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      sitz: {
        rolle: "leitung",
        person: { id: "l1", rolle: "leitung" },
        mandant: { id: "m-pf", branche: "pflege", pakete: ["pflege"], einstellungen: { ruhezeit: 11 } },
      },
      initialRegelwerk: rw,
      initialRegelwerke: [],
      stichtag: HEUTE,
      eingebettet: true,
    }));
    expect(html).toContain('aria-label="Bundesland"');
    expect(html).toContain('value="NW"');
    expect(html).toContain("Regionalverband / Kommission");

    const quelle = await readFile(path.join(WURZEL, "src/ansichten/BranchenregelwerkeEditor.jsx"), "utf8");
    expect(quelle).not.toContain("tarifdaten/");
    expect(quelle).toContain("AVR-Regionenregister:");
    expect(quelle).toContain("tarifdatenKatalogServer.bdsw.offeneEintraegeGesamt");
    expect(quelle).toContain("${uid}-avr-regionen");
    expect(quelle).toContain("tarifdatenKatalogServer.avr.regionen");
  });

  it("weist unbekannte Bundesländer in pruefePebemFassung ab und liefert LRV-Status in pruefePflegePersonalquoteS113c", () => {
    for (const bad of ["XX", "ZZ", "DE", "", "B W", 42]) {
      const pr = pruefePebemFassung({ ...PEBEM_STANDARD_VERSIONEN[0], bundesland: bad }, { heute: HEUTE });
      expect(pr.ok, String(bad)).toBe(false);
    }
    expect(pruefePebemFassung({ ...PEBEM_STANDARD_VERSIONEN[0], bundesland: "nw" }, { heute: HEUTE }).ok).toBe(true);
    expect(pruefePebemFassung({ ...PEBEM_STANDARD_VERSIONEN[0], bundesland: null }, { heute: HEUTE }).ok).toBe(true);

    const pflege = vorlageFuerBranchenpaket("pflege");
    pflege.geltung.bundesland = "nw";
    const erg = pruefePflegePersonalquoteS113c(pflege, {
      einheit: { versorgungsform: "vollstationaer", fachkraefte: 2, pflegekraefte: 4 },
      stichtag: HEUTE,
    });
    expect(erg.ok).toBe(true);
    expect(erg.sperrt).toBe(false);
    expect(erg.bundesland).toBe("NW");
    expect(erg.landesrahmenvertrag).toBe(PEBEM_BUNDESLAENDER_LRV_STATUS.NW);
    expect(erg.landesrahmenvertrag.mindestPersonalausstattung).toBeNull();
    expect(erg.landesrahmenvertrag.fachkraftAnteilZiel).toBeNull();

    const ambulant = vorlageFuerBranchenpaket("ambulante_pflege");
    ambulant.geltung.bundesland = "NW";
    const ergAmb = pruefePflegePersonalquoteS113c(ambulant, { stichtag: HEUTE });
    expect(ergAmb.zustand).toBe("nicht_anwendbar");
    expect(ergAmb.bundesland).toBe("NW");
    expect(ergAmb.landesrahmenvertrag).toBeNull();

    const ungueltig = vorlageFuerBranchenpaket("pflege");
    ungueltig.geltung.bundesland = "XX";
    const ergBad = pruefePflegePersonalquoteS113c(ungueltig, {
      einheit: { versorgungsform: "vollstationaer", fachkraefte: 2, pflegekraefte: 4 },
      stichtag: HEUTE,
    });
    expect(ergBad.ok).toBe(false);
    expect(ergBad.sperrt).toBe(false);
    expect(ergBad.bundesland).toBeNull();
    expect(ergBad.landesrahmenvertrag).toBeNull();
  });

  it("W11-19: Editor schützt Bestätigungsfokus/-scroll, Speichern/Export bei ungültiger Roheingabe, Tab-Fokus & paketAuswahl-Sync", async () => {
    const quelle = await readFile(path.join(WURZEL, "src/ansichten/BranchenregelwerkeEditor.jsx"), "utf8");
    expect(quelle).toContain("const bestaetigungRef = useRef(null);");
    expect(quelle).toContain('ref={bestaetigungRef} tabIndex={-1} role="region" aria-label="Aktion bestätigen"');
    expect(quelle).toContain("bestaetigungRef.current.focus({ preventScroll: true });");
    expect(quelle).toContain('bestaetigungRef.current.scrollIntoView({ behavior: "auto", block: "center" });');
    expect(quelle).toContain("disabled={laeuft || !darfSchreiben || !validierung.ok || hatUngueltigeRoheingabe}");
    expect(quelle.match(/disabled=\{laeuft \|\| !validierung\.ok \|\| hatUngueltigeRoheingabe\}/g) || []).toHaveLength(2);
    expect(quelle).toContain("if (!istGeaendert) {");
    expect(quelle).toContain("setPaketAuswahl(klon.branchen[0]);");

    const regeln = await readFile(path.join(WURZEL, "server/lib/tarifdaten/branchen-regeln-25-2026-2027.mjs"), "utf8");
    expect(regeln).toContain("BMG nicht beanstandet am 22.12.2026");
    expect(regeln).toContain("EJ 2027 V01 (30.09.2026)");
    expect(regeln).toContain("aG-DRG-System 2026");
  });
});
