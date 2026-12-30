/* ==========================================================================
   W12c Desktop UX Micro-Polish (F-01, F-03, F-06)
     - F-01: ZeitkontenUebersicht zeigt KontobeginnHinweis ohne kontobeginn und
             blendet ihn aus, sobald kontobeginn hinterlegt ist.
     - F-03: src/crystal15/crystal.css begrenzt #betrieb-qualifikationen .sel
             und sichert min-width für den Qualifikationsnamen.
     - F-06: rahmenStil() zentriert .m-schale (sowie .m-tabs / .m-blatt) erst ab
             @media (min-width: 1024px) auf 720 px — ohne Farb-/Schriftliterale.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { ZeitkontenUebersicht } from "../src/komponenten/zeitkonten.jsx";
import { rahmenStil } from "../src/app/rahmen-stil.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");
const ohneKommentare = (css) => css.replace(/\/\*[\s\S]*?\*\//g, " ");

const HEUTE = "2026-12-08";

const betrieb = (einst = {}) => ({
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
});

describe("W12c Desktop UX Micro-Polish", () => {
  it("F-01: ZeitkontenUebersicht zeigt data-vermerk=\"saldo-ohne-kontobeginn\" nur ohne hinterlegten Kontobeginn", () => {
    mitTagesdatum(HEUTE, () => {
      const bestandMit = (m) => ({ version: 9, stand: 1, session: null, mandanten: [m] });
      const mOhne = betrieb();
      const sOhne = bestandFuerRolle(bestandMit(mOhne), { rolle: "leitung", person: "l1", betrieb: 0 }).mandanten[0];
      const htmlOhne = renderToStaticMarkup(h(ZeitkontenUebersicht, {
        sitz: { rolle: "kunde", zugangRolle: "leitung", mandant: sOhne, person: sOhne.personen[0] },
        ym: "2026-11",
        akt: { exportZeitkonten: () => {}, mitteilungAnsehen: () => {} },
      }));
      expect(htmlOhne).toContain('data-vermerk="saldo-ohne-kontobeginn"');
      expect(htmlOhne).toContain("Kein Kontobeginn hinterlegt.");

      const mMit = betrieb({ kontobeginn: "2026-01-01" });
      const sMit = bestandFuerRolle(bestandMit(mMit), { rolle: "leitung", person: "l1", betrieb: 0 }).mandanten[0];
      const htmlMit = renderToStaticMarkup(h(ZeitkontenUebersicht, {
        sitz: { rolle: "kunde", zugangRolle: "leitung", mandant: sMit, person: sMit.personen[0] },
        ym: "2026-11",
        akt: { exportZeitkonten: () => {}, mitteilungAnsehen: () => {} },
      }));
      expect(htmlMit).not.toContain('data-vermerk="saldo-ohne-kontobeginn"');
    });
  });

  it("F-03: crystal.css begrenzt #betrieb-qualifikationen .sel und sichert min-width des Namensfelds", () => {
    const css = ohneKommentare(lies("src/crystal15/crystal.css"));
    const selRegel = /#betrieb-qualifikationen\s+\.sel\s*\{([^}]*)\}/.exec(css);
    expect(selRegel).toBeTruthy();
    expect(selRegel[1]).toMatch(/\bwidth\s*:\s*auto\b/);
    expect(selRegel[1]).toMatch(/\bflex\s*:\s*0\s+1\s+auto\b/);
    expect(selRegel[1]).toMatch(/\bmax-width\s*:\s*240px\b/);

    const inpRegel = /#betrieb-qualifikationen\s+\.inp\[aria-label="Name der Qualifikation"\]\s*\{([^}]*)\}/.exec(css);
    expect(inpRegel).toBeTruthy();
    expect(inpRegel[1]).toMatch(/\bmin-width\s*:\s*160px\b/);
  });

  it("F-06: rahmenStil() zentriert .m-schale, .m-tabs und .m-blatt ab min-width: 1024px ohne Farb-/Schriftliterale", () => {
    const css = ohneKommentare(rahmenStil());
    const desktopBlock = /@media \(min-width: 1024px\)\{([\s\S]*?)\n\}/.exec(css);
    expect(desktopBlock).toBeTruthy();
    const body = desktopBlock[1];

    expect(body).toMatch(/\.m-schale\{[^}]*max-width:720px;[^}]*margin-left:auto;[^}]*margin-right:auto;[^}]*\}/);
    expect(body).toMatch(/\.m-tabs\{[^}]*max-width:720px;[^}]*left:0;[^}]*right:0;[^}]*margin-left:auto;[^}]*margin-right:auto;[^}]*\}/);
    expect(body).toMatch(/\.m-blatt\{[^}]*max-width:720px;[^}]*left:0;[^}]*right:0;[^}]*margin-left:auto;[^}]*margin-right:auto;[^}]*\}/);
    expect(body).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|font-family/);
  });
});
