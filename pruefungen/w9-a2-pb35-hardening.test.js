/* ==========================================================================
   WAVE 9 / W9-A2 (PB-35) — Fail-safe Hardening für null-/Leer-Pfade &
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
  validiereBranchenregelwerk,
  vorlageFuerBranchenpaket,
} from "../server/lib/branchenregelwerke.mjs";
import { REGELREGISTER_WIRKSAM } from "../server/lib/regelregister.mjs";
import { berechnePebemObergrenzenS113c } from "../server/lib/modul-pebem.mjs";
import { Abrechnungsdaten } from "../src/ansichten/abrechnungsdaten.jsx";
import { BranchenregelwerkeEditor } from "../src/ansichten/BranchenregelwerkeEditor.jsx";
import { UNBESTIMMT_WERT_LABEL } from "../server/lib/tarifvorlagen.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HEUTE = "2026-12-29";

describe("W9-A2 PB-35: Fail-safe-Absicherung gegen stille null-/0-Umwandlung", () => {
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
      id: "m-w9-a2",
      name: "Testbetrieb W9-A2",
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
    expect(html).not.toContain("– h");
    expect(html).not.toContain("NaN");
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
});
