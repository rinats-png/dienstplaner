/* ==========================================================================
   W12c Desktop UX Micro-Polish (F-01, F-03, F-06)
     - F-01: ZeitkontenUebersicht zeigt KontobeginnHinweis ohne kontobeginn,
             blendet ihn mit kontobeginn oder bei !z.begonnen aus und schützt
             den optionalen CTA über akt.mitteilungAnsehen.
     - F-03: src/crystal15/crystal.css begrenzt #betrieb-qualifikationen .sel
             und sichert min-width für den Qualifikationsnamen nur ab
             @media (min-width: 600px).
     - F-06: rahmenStil() zentriert .m-schale, .m-tabs (left/right: 0) und
             .m-blatt (ohne left/right) erst ab @media (min-width: 1024px) auf
             720 px — ohne Farb-/Schriftliterale.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { kontoZeitraum } from "../server/lib/engine/plan.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { ZeitkontenUebersicht } from "../src/komponenten/zeitkonten.jsx";
import { rahmenStil } from "../src/app/rahmen-stil.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");
const ohneKommentare = (css) => css.replace(/\/\*[\s\S]*?\*\//g, " ");

/** Sammelt alle Top-Level-Inhalte für ein exaktes @media-Prädikat (klammergenau). */
function mediaBloecke(css, praedikat) {
  const ergebnis = [];
  const muster = new RegExp(`@media\\s*${praedikat}\\s*\\{`, "g");
  let treffer;
  while ((treffer = muster.exec(css)) !== null) {
    let tiefe = 1;
    let i = treffer.index + treffer[0].length;
    const start = i;
    while (i < css.length && tiefe > 0) {
      if (css[i] === "{") tiefe += 1;
      else if (css[i] === "}") tiefe -= 1;
      i += 1;
    }
    if (tiefe === 0) ergebnis.push(css.slice(start, i - 1));
  }
  return ergebnis;
}

const HEUTE = "2026-12-08";

const betrieb = (einst = {}, extra = {}) => ({
  id: "m1",
  name: "Haus",
  einheitLabel: "Team",
  branche: "pflege",
  bundesland: "BE",
  status: "aktiv",
  einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
  qualifikationen: [],
  dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30 }],
  zyklus: ["-"],
  anker: "2026-01-05",
  zyklusLaenge: 1,
  gruppen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6, bundesland: "BE", ...einst },
  personen: [{
    id: "l1",
    vorname: "Lea",
    nachname: "Leitung",
    rolle: "leitung",
    bereich: "e1",
    status: "aktiv",
    eintritt: "2020-01-01",
    austritt: null,
    wochenstunden: 40,
    stundenuebertrag: 0,
    qualifikationen: [],
    personalnummer: "PN-l1",
    imSchichtdienst: true,
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  }],
  abweichungen: { "l1|2026-11-02": "F" },
  erfassung: {},
  einstempeln: {},
  wuensche: [],
  anfragen: [],
  nachrichten: [],
  abwesenheiten: [],
  freigaben: {},
  bestaetigungen: [],
  protokoll: [],
  zuschlaege: [],
  ...extra,
});

describe("W12c Desktop UX Micro-Polish", () => {
  it("F-01: ZeitkontenUebersicht zeigt Hinweis nur ohne Kontobeginn/wenn begonnen und schützt fehlendes akt.mitteilungAnsehen", () => {
    mitTagesdatum(HEUTE, () => {
      const bestandMit = (m) => ({ version: 9, stand: 1, session: null, mandanten: [m] });
      const mOhne = betrieb();
      const sOhne = bestandFuerRolle(bestandMit(mOhne), { rolle: "leitung", person: "l1", betrieb: 0 }).mandanten[0];
      const sitzOhne = { rolle: "kunde", zugangRolle: "leitung", mandant: sOhne, person: sOhne.personen[0] };
      const htmlOhne = renderToStaticMarkup(h(ZeitkontenUebersicht, {
        sitz: sitzOhne,
        ym: "2026-11",
        akt: { exportZeitkonten: () => {}, mitteilungAnsehen: () => {} },
      }));
      expect(htmlOhne).toContain('data-vermerk="saldo-ohne-kontobeginn"');
      expect(htmlOhne).toContain("Kein Kontobeginn hinterlegt.");
      expect(htmlOhne).toContain("Kontobeginn festlegen");

      // Partielles akt ohne mitteilungAnsehen blendet CTA aus (kein TypeError)
      const htmlTeilAkt = renderToStaticMarkup(h(ZeitkontenUebersicht, {
        sitz: sitzOhne,
        ym: "2026-11",
        akt: { exportZeitkonten: () => {} },
      }));
      expect(htmlTeilAkt).toContain('data-vermerk="saldo-ohne-kontobeginn"');
      expect(htmlTeilAkt).not.toContain("Kontobeginn festlegen");

      // Gesetzter Kontobeginn blendet den gesamten Hinweis aus
      const mMit = betrieb({ kontobeginn: "2026-01-01" });
      const sMit = bestandFuerRolle(bestandMit(mMit), { rolle: "leitung", person: "l1", betrieb: 0 }).mandanten[0];
      const htmlMit = renderToStaticMarkup(h(ZeitkontenUebersicht, {
        sitz: { rolle: "kunde", zugangRolle: "leitung", mandant: sMit, person: sMit.personen[0] },
        ym: "2026-11",
        akt: { exportZeitkonten: () => {}, mitteilungAnsehen: () => {} },
      }));
      expect(htmlMit).not.toContain('data-vermerk="saldo-ohne-kontobeginn"');

      // !z.begonnen (ohne einstellungen.kontobeginn: Monat mit späterer Abschluss-Kontobasis) blendet den Hinweis aus
      const mVorBeginn = betrieb({}, { monatsabschluss: { "2026-11": { abgeschlossen: true, kb: "2026-12-01" } } });
      const sVorBeginn = bestandFuerRolle(bestandMit(mVorBeginn), { rolle: "leitung", person: "l1", betrieb: 0 }).mandanten[0];
      const zVorBeginn = kontoZeitraum(sVorBeginn, null, "2026-11");
      expect(zVorBeginn.kontobeginn).toBeNull();
      expect(zVorBeginn.begonnen).toBe(false);
      const htmlVorBeginn = renderToStaticMarkup(h(ZeitkontenUebersicht, {
        sitz: { rolle: "kunde", zugangRolle: "leitung", mandant: sVorBeginn, person: sVorBeginn.personen[0] },
        ym: "2026-11",
        akt: { exportZeitkonten: () => {}, mitteilungAnsehen: () => {} },
      }));
      expect(htmlVorBeginn).not.toContain('data-vermerk="saldo-ohne-kontobeginn"');
    });
  });

  it("F-03: crystal.css begrenzt #betrieb-qualifikationen .sel und Namensfeld-min-width nur ab min-width: 600px", () => {
    const css = ohneKommentare(lies("src/crystal15/crystal.css"));
    const bloecke = mediaBloecke(css, "\\(min-width:\\s*600px\\)");
    expect(bloecke.length).toBeGreaterThan(0);
    const zusammen = bloecke.join("\n");

    const selRegel = /#betrieb-qualifikationen\s+\.sel\s*\{([^}]*)\}/.exec(zusammen);
    expect(selRegel).toBeTruthy();
    expect(selRegel[1]).toMatch(/\bwidth\s*:\s*auto\b/);
    expect(selRegel[1]).toMatch(/\bflex\s*:\s*0\s+1\s+auto\b/);
    expect(selRegel[1]).toMatch(/\bmax-width\s*:\s*240px\b/);

    const inpRegel = /#betrieb-qualifikationen\s+\.inp\[aria-label="Name der Qualifikation"\]\s*\{([^}]*)\}/.exec(zusammen);
    expect(inpRegel).toBeTruthy();
    expect(inpRegel[1]).toMatch(/\bmin-width\s*:\s*160px\b/);

    // Nicht außerhalb von @media (min-width: 600px) definiert
    const ohne600 = css.replace(/@media\s*\(min-width:\s*600px\)\s*\{[\s\S]*?\n\}/g, "");
    expect(ohne600).not.toMatch(/#betrieb-qualifikationen\s+\.sel\b/);
    expect(ohne600).not.toMatch(/#betrieb-qualifikationen\s+\.inp\[aria-label="Name der Qualifikation"\]/);
  });

  it("F-06: rahmenStil() zentriert .m-schale, .m-tabs und .m-blatt ab min-width: 1024px ohne Farb-/Schriftliterale", () => {
    const css = ohneKommentare(rahmenStil());
    const desktopBloecke = mediaBloecke(css, "\\(min-width:\\s*1024px\\)");
    expect(desktopBloecke.length).toBeGreaterThan(0);
    const zusammen = desktopBloecke.join("\n");

    expect(zusammen).toMatch(/\.m-schale\{[^}]*max-width:720px;[^}]*margin-left:auto;[^}]*margin-right:auto;[^}]*\}/);
    expect(zusammen).toMatch(/\.m-tabs\{[^}]*max-width:720px;[^}]*left:0;[^}]*right:0;[^}]*margin-left:auto;[^}]*margin-right:auto;[^}]*\}/);

    const blattRegel = /\.m-blatt\{([^}]*)\}/.exec(zusammen);
    expect(blattRegel).toBeTruthy();
    expect(blattRegel[1]).toContain("max-width:720px;");
    expect(blattRegel[1]).toContain("margin-left:auto;");
    expect(blattRegel[1]).toContain("margin-right:auto;");
    expect(blattRegel[1]).not.toMatch(/(?:^|[;\s])(left|right)\s*:/);

    expect(zusammen).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|font-family/);
  });
});
