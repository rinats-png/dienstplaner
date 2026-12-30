/* ==========================================================================
   W13-BL-BRANCHEN-FIXES — Regressionstest für alle 6 Audit-Befunde (3×P1, 3×P2):
     1. [P1] BranchenregelwerkeEditor: Neutraler ArbZG-Start außerhalb BDSW/AVR;
             § 34a-Felder und fremde Tabs außerhalb passender Branchengruppe ausblenden.
     2. [P1] BetriebUeberblick: Kompakte Tarifwerk-Zusammenfassung in .bt-rechts,
             voller Tarifwerk-Editor in voller Breite darunter (#betrieb-tarifwerk).
     3. [P1] Kompetenzen: § 4 PflBG / Pflegeplanung / MPBetreibV / Behandlungspflege /
             Beatmungsgerät nur für gruppe === "pflege".
     4. [P2] s34aNachweise / s34aFehlt: gleichUnterrichtung & gleichSachkunde zählen
             strikt nur mit nicht-leerer Fundstelle (`datei`).
     5. [P2] vorlagenFuer: Ohne branchenpassende Vorlage steht „gesetzlich“ vorn.
     6. [P2] s34aArten: fehlende `farbe` auf § 34a-Qualifikationen mit Palette belegt.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import React, { createElement as h, isValidElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { BranchenregelwerkeEditor } from "../src/ansichten/BranchenregelwerkeEditor.jsx";
import { BetriebUeberblick, betriebKennzahlen } from "../src/komponenten/betrieb-ueberblick.jsx";
import { Kompetenzen, kompetenzArtenFuer } from "../src/ansichten/kompetenzen.jsx";
import { Sheet } from "../src/ui/leisten.jsx";
import { s34aArten, s34aEinrichten, s34aFehlt, s34aNachweise } from "../server/lib/s34a.mjs";
import { validiereBranchenregelwerk, vorlageKlonen } from "../server/lib/branchenregelwerke.mjs";
import { vorlagenFuer, TARIFWERKE } from "../src/tarifwerke.js";
import { demoAnlage } from "../src/lib/fachlogik.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function sitzMit(branche, pakete = [], extraMandant = {}) {
  const m = {
    id: `m-test-${branche}`,
    name: `Testbetrieb ${branche}`,
    branche,
    bundesland: "HE",
    einheitLabel: "Team",
    pakete,
    standorte: [{ id: "st1", name: "Standort 1", bundesland: "HE" }],
    einheiten: [{ id: "e1", name: "Team 1", standortId: "st1" }],
    dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30 }],
    qualifikationen: [],
    kompetenzen: [],
    aufgaben: [],
    betriebsmittel: [],
    personen: [{ id: "l1", vorname: "Lea", nachname: "Leitung", rolle: "leitung", eintritt: "2025-01-01", status: "aktiv", zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }] }],
    einstellungen: { sollWochenstunden: 40, urlaubsanspruch: 24, nachtVon: "23:00", nachtBis: "06:00", ruhezeit: 11 },
    ...extraMandant,
  };
  return {
    rolle: "leitung",
    person: m.personen[0],
    mandant: m,
    db: { mandanten: [m] },
  };
}

describe("Fix 1 [P1]: BranchenregelwerkeEditor Branchenisolation", () => {
  it("startet für Gastronomie/Handel/Reinigung neutral (ArbZG) ohne BDSW/§ 34a/AVR", () => {
    for (const br of ["gastronomie", "handel", "reinigung"]) {
      const html = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
        sitz: sitzMit(br, []),
        eingebettet: true,
        stichtag: "2026-12-30",
      }));
      expect(html, `${br}: ArbZG-Grundgerüst`).toContain("ArbZG-Grundgerüst");
      expect(html, `${br}: kein BDSW-Tab`).not.toContain("BDSW Wach- und Sicherheitsgewerbe");
      expect(html, `${br}: kein AVR-Tab`).not.toContain("AVR Diakonie");
      expect(html, `${br}: kein § 34a`).not.toContain("§ 34a");
      expect(html, `${br}: kein § 113c`).not.toContain("§ 113c");
    }
  });

  it("blendet § 34a selbst bei übergebener BDSW-Vorlage außerhalb von sicherheit aus", () => {
    const bdsw = vorlageKlonen("bdsw-wach-sicherheit");
    const html = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      sitz: sitzMit("gastronomie", []),
      initialRegelwerk: bdsw,
      eingebettet: true,
      stichtag: "2026-12-30",
    }));
    expect(html).not.toContain("Qualifikationsverknüpfung (§ 34a GewO)");
    expect(html).not.toContain("Sachkundepflichtige Tätigkeiten");
  });

  it("behält § 34a für sicherheit und AVR/PeBeM für pflege und validiert neutrales ArbZG-Gerüst", () => {
    const siHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      sitz: sitzMit("sicherheit", ["sicherheit"]),
      eingebettet: true,
      stichtag: "2026-12-30",
    }));
    expect(siHtml).toContain("Qualifikationsverknüpfung (§ 34a GewO)");
    expect(siHtml).not.toContain("AVR Diakonie");
    expect(siHtml).not.toContain("Personalbemessung (§ 113c SGB XI)");

    const pfHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      sitz: sitzMit("pflege", ["pflege"]),
      eingebettet: true,
      stichtag: "2026-12-30",
    }));
    expect(pfHtml).toContain("AVR Diakonie");
    expect(pfHtml).toContain("Personalbemessung (§ 113c SGB XI)");
    expect(pfHtml).not.toContain("BDSW Wach- und Sicherheitsgewerbe");
    expect(pfHtml).not.toContain("§ 34a");

    expect(validiereBranchenregelwerk(vorlageKlonen("bdsw-wach-sicherheit")).ok).toBe(true);
  });
});

describe("Fix 2 [P1]: BetriebUeberblick Tarifwerk-Layout", () => {
  it("rendert kompakte Tarifwerk-Zusammenfassung in .bt-rechts und vollen Editor darunter", () => {
    const sitz = sitzMit("gastronomie", [], {
      tarifwerk: { id: "gesetzlich", name: "Nur gesetzliche Mindestwerte", stand: "2026-08" },
    });
    const k = betriebKennzahlen(sitz.mandant, "2026-12-30");
    expect(k.tarifName).toBe("Nur gesetzliche Mindestwerte");
    expect(k.tarifStand).toBe("2026-08");
    expect(k.nachtfenster).toBe("23:00–06:00");
    expect(k.urlaub).toBe(24);

    const html = renderToStaticMarkup(h(BetriebUeberblick, {
      m: sitz.mandant,
      tarifwerk: h("div", { id: "editor-voll" }, "Vollständiges Tarifwerk"),
    }));
    expect(html).toContain('class="st-k bt-tarif-kurz"');
    expect(html).toContain('href="#betrieb-tarifwerk"');
    expect(html).toContain("Nur gesetzliche Mindestwerte · Stand 2026-08");
    expect(html).toContain('<div id="betrieb-tarifwerk" class="bt-tarifwerk"><div id="editor-voll">Vollständiges Tarifwerk</div></div>');
    expect(html.indexOf('class="bt-rechts"')).toBeLessThan(html.indexOf('id="betrieb-tarifwerk"'));

    const css = readFileSync(path.join(WURZEL, "src/app/start-stil.js"), "utf8");
    expect(css).toContain(".bt-tarif-kurz");
    expect(css).toContain(".bt-tarifwerk");
    const m420 = css.match(/@media \(max-width: 420px\)\{\s*\.bt-tarif-kurz \.bt-werte\{grid-template-columns:minmax\(0,1fr\);\}[\s\S]*?\}\s*\}/);
    expect(m420, "420px-Regel für Tarifwerk-Zusammenfassung").not.toBeNull();
    expect(m420[0]).toContain(".bt-tarif-link{min-height:44px; display:inline-flex; align-items:center;}");
    expect(m420[0]).not.toMatch(/color-mix\(|#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/i);
  });
});

describe("Fix 3 [P1]: Kompetenzen ohne Pflege-Leck außerhalb von gruppe === pflege", () => {
  const aktStub = { legeAufgabenVor: () => {} };

  it("zeigt in Sicherheit/Produktion/Gastro/Logistik/Handel/Reinigung keine Pflege-Begriffe", () => {
    for (const br of ["sicherheit", "produktion", "gastronomie", "logistik", "handel", "reinigung", "werk_objektschutz", "leitstelle"]) {
      const artenText = kompetenzArtenFuer(br).map((a) => a[2]).join(" ");
      expect(artenText).not.toMatch(/MPBetreibV|Behandlungspflege/);
      const html = renderToStaticMarkup(h(Kompetenzen, { sitz: sitzMit(br), akt: aktStub }));
      expect(html, `${br}: kein § 4 PflBG`).not.toContain("§ 4 PflBG");
      expect(html, `${br}: keine Pflegeplanung`).not.toContain("Pflegeplanung");
      expect(html, `${br}: kein MPBetreibV`).not.toContain("MPBetreibV");
      expect(html, `${br}: keine Behandlungspflege`).not.toContain("Behandlungspflege");
      expect(html, `${br}: kein Beatmungsgerät`).not.toContain("Beatmungsgerät");
    }
  });

  it("behält § 4 PflBG und Pflege-Beispiele in Pflege/Klinik/Ambulanter Pflege", () => {
    for (const br of ["pflege", "klinik", "ambulante_pflege"]) {
      const html = renderToStaticMarkup(h(Kompetenzen, { sitz: sitzMit(br), akt: aktStub }));
      expect(html).toContain("Die drei aus § 4 PflBG anlegen");
      expect(html).toContain("Pflegeplanung");
      expect(html).toContain("MPBetreibV");
      expect(html).toContain("Behandlungspflege");
      expect(html).toContain("Beatmungsgerät");
    }
  });

  function renderKompetenzenSheet(branche, oeffne) {
    const interna = /** @type {any} */ (React).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
    const hooks = [];
    const depsGleich = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
    const durch = () => {
      let hi = 0;
      const vorher = interna.H;
      interna.H = {
        useState(init) {
          const i = hi++;
          if (!(i in hooks)) hooks[i] = typeof init === "function" ? init() : init;
          return [hooks[i], (w) => { hooks[i] = typeof w === "function" ? w(hooks[i]) : w; }];
        },
        useMemo(calc, deps) {
          const i = hi++;
          if (!hooks[i] || !depsGleich(hooks[i].deps, deps)) hooks[i] = { wert: calc(), deps };
          return hooks[i].wert;
        },
      };
      try { return Kompetenzen({ sitz: sitzMit(branche), akt: aktStub }); } finally { interna.H = vorher; }
    };
    const suche = (knoten, treffer) => {
      if (!knoten || typeof knoten !== "object") return null;
      if (Array.isArray(knoten)) {
        for (const k of knoten) { const f = suche(k, treffer); if (f) return f; }
        return null;
      }
      if (!isValidElement(knoten)) return null;
      if (treffer(knoten)) return knoten;
      const p = /** @type {any} */ (knoten.props);
      return suche(p.right, treffer) || suche(p.children, treffer);
    };
    const erster = durch();
    const knopf = suche(erster, oeffne);
    expect(knopf, `${branche}: Auslöser für Sheet gefunden`).toBeTruthy();
    /** @type {any} */ (knopf.props).onClick();
    const zweiter = durch();
    const sheet = suche(zweiter, (el) => el.type === Sheet && /** @type {any} */ (el.props).titel === "Kompetenz anlegen");
    expect(sheet, `${branche}: Sheet „Kompetenz anlegen“ geöffnet`).toBeTruthy();
    return renderToStaticMarkup(sheet);
  }

  it("im „Kompetenz anlegen“-Sheet nutzt Nicht-Pflege arten und branchenneutrale Platzhalter", () => {
    const mitArt = (name) => (el) => /** @type {any} */ (el.props)["aria-label"] === `Kompetenz der Art ${name} anlegen`;
    const hauptKnopf = (el) => /** @type {any} */ (el.props).children === "Kompetenz anlegen";
    for (const br of ["sicherheit", "produktion", "gastronomie", "logistik", "handel", "reinigung", "werk_objektschutz", "leitstelle"]) {
      const sheetHtml = renderKompetenzenSheet(br, hauptKnopf);
      expect(sheetHtml, `${br}: kein Beatmung`).not.toMatch(/Beatmung|Servo-u|MPBetreibV|Behandlungspflege|Medizintechnik/);
      expect(sheetHtml, `${br}: neutraler Bezeichnung-Hinweis`).toContain("Gabelstapler Halle 2");
      expect(sheetHtml, `${br}: neutrale freigebende Stelle`).toContain("Sicherheitsfachkraft, Anlagenbetreiber");
      expect(sheetHtml, `${br}: neutrale Grundlage`).toContain("§ 12 BetrSichV — Einweisung je Arbeitsmittel");
      for (const [, name, text] of kompetenzArtenFuer(br)) {
        const html = renderKompetenzenSheet(br, mitArt(name));
        expect(html, `${br}/${name}: Beschreibung aus arten`).toContain(text);
        expect(html, `${br}/${name}: kein Pflege-Leck`).not.toMatch(/Beatmung|Servo-u|MPBetreibV|Behandlungspflege|Medizintechnik/);
      }
    }
  });

  it("im „Kompetenz anlegen“-Sheet behält Pflege ihre Hinweise, Platzhalter und KOMPETENZ_ARTEN", () => {
    const mitArt = (name) => (el) => /** @type {any} */ (el.props)["aria-label"] === `Kompetenz der Art ${name} anlegen`;
    const hauptKnopf = (el) => /** @type {any} */ (el.props).children === "Kompetenz anlegen";
    for (const br of ["pflege", "klinik", "ambulante_pflege"]) {
      const sheetHtml = renderKompetenzenSheet(br, hauptKnopf);
      expect(sheetHtml, `${br}: Beatmung Servo-u`).toContain("Beatmung Servo-u");
      expect(sheetHtml, `${br}: Beatmungsgerät Servo-u`).toContain("Beatmungsgerät Servo-u");
      expect(sheetHtml, `${br}: Medizintechnik`).toContain("Medizintechnik, Anlagenbetreiber");
      expect(sheetHtml, `${br}: § 4 MPBetreibV`).toContain("§ 4 MPBetreibV — Einweisung je Gerät");
      for (const [, name, text] of kompetenzArtenFuer(br)) {
        const html = renderKompetenzenSheet(br, mitArt(name));
        expect(html, `${br}/${name}: Beschreibung aus KOMPETENZ_ARTEN`).toContain(text);
      }
    }
  });
});

describe("Fix 4 [P2]: § 34a Fundstelle-Pflicht bei gleichUnterrichtung/gleichSachkunde", () => {
  const m = s34aEinrichten({ branche: "sicherheit", einstellungen: {}, qualifikationen: [] }, { seit: "2026-12-30" });
  const zuv = m.qualifikationen.find((q) => q.s34a === "zuverlaessigkeit");
  const glu = m.qualifikationen.find((q) => q.s34a === "gleichUnterrichtung");
  const gls = m.qualifikationen.find((q) => q.s34a === "gleichSachkunde");

  it("weist vorhanden: true ohne nicht-leere Fundstelle (datei) strikt ab", () => {
    for (const datei of [null, undefined, "", "   "]) {
      const p = {
        id: "p1",
        qualifikationen: [zuv.id, glu.id, gls.id],
        qualNachweise: [
          { qualId: zuv.id, ablauf: null, datei: null, vorhanden: true },
          { qualId: glu.id, ablauf: null, datei, vorhanden: true },
          { qualId: gls.id, ablauf: null, datei, vorhanden: true },
        ],
      };
      const gueltig = (qid) => p.qualifikationen.includes(qid);
      const erg = s34aNachweise(m, p, gueltig);
      expect(erg.gleichUnterrichtung, `datei=${JSON.stringify(datei)}`).toBe(false);
      expect(erg.gleichSachkunde, `datei=${JSON.stringify(datei)}`).toBe(false);
      expect(s34aFehlt(m, p, { id: "PF", s34a: "bewachung" }, gueltig)).not.toBeNull();
      expect(s34aFehlt(m, p, { id: "CS", s34a: "sachkunde" }, gueltig)).not.toBeNull();
    }
  });

  it("akzeptiert gleichwertige Nachweise mit echter Fundstelle", () => {
    const p = {
      id: "p1",
      qualifikationen: [zuv.id, glu.id, gls.id],
      qualNachweise: [
        { qualId: zuv.id, ablauf: null, datei: null, vorhanden: true },
        { qualId: glu.id, ablauf: null, datei: "IHK-Bescheid Az. 123", vorhanden: false },
        { qualId: gls.id, ablauf: null, datei: "§ 5 BewachV Ausnahme", vorhanden: true },
      ],
    };
    const gueltig = (qid) => p.qualifikationen.includes(qid);
    const erg = s34aNachweise(m, p, gueltig);
    expect(erg.gleichUnterrichtung).toBe(true);
    expect(erg.gleichSachkunde).toBe(true);
    expect(s34aFehlt(m, p, { id: "PF", s34a: "bewachung" }, gueltig)).toBeNull();
    expect(s34aFehlt(m, p, { id: "CS", s34a: "sachkunde" }, gueltig)).toBeNull();
  });
});

describe("Fix 5 [P2]: vorlagenFuer priorisiert „gesetzlich“ ohne Branchen-Treffer", () => {
  it("stellt „gesetzlich“ bei Nicht-Pflege-Branchen an Stelle 0", () => {
    for (const br of ["sicherheit", "produktion", "gastronomie", "handel", "logistik", "reinigung"]) {
      const liste = vorlagenFuer(br);
      expect(liste.length).toBe(TARIFWERKE.length);
      expect(liste[0].id, `${br}`).toBe("gesetzlich");
    }
  });

  it("behält branchenpassende Vorlagen bei Pflege/Klinik/Rettung an Stelle 0", () => {
    for (const br of ["pflege", "klinik", "rettung"]) {
      expect(vorlagenFuer(br)[0].branchen).toContain(br);
    }
  });
});

describe("Fix 6 [P2]: s34aArten vergibt Standard-Palettenfarben", () => {
  it("belegt alle neu angelegten § 34a-Qualifikationen mit gültiger Hex-Farbe", () => {
    const leer = s34aArten({ qualifikationen: [] });
    for (const q of leer.qualifikationen.filter((x) => x.s34a)) {
      expect(q.farbe, `${q.s34a}`).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
    const demo = demoAnlage().mandanten[0];
    for (const q of demo.qualifikationen.filter((x) => x.s34a)) {
      expect(q.farbe, `demo ${q.s34a}`).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
  });
});
