/* ==========================================================================
   P0-A & P0-C Regressionstests:
   - P0-A.1: Demo-Erkennung über `zugangsdaten()?.demo === true` (strict read-only + Hinweis)
   - P0-A.2: Verständlicher Blocker-Hinweis bei sperrender `kiSteuerung` (`Wirksam jetzt: AUS`)
   - P0-A.3: `Seg` und `Schalter` reichen echtes DOM-`disabled` durch (lesender Planer & Demo)
   - P0-C: Explizites `leitung`-Opt-in `ausfallkette.an` mit Pflichtfeld `freigabeRef`
     (fail-closed ohne Referenz / nur Leerzeichen, an mit Referenz, aus jederzeit ohne Referenz,
      `notfallParallel` bleibt unabhängig, `AUSFALLKETTE_AN` bleibt Standard `false`)
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const SPM = vi.hoisted(() => ({ zugang: () => ({}) }));

vi.mock("../src/speicher.js", async (importOriginal) => {
  const orig = await importOriginal();
  return {
    ...orig,
    zugangsdaten: () => SPM.zugang(),
  };
});

import { AutomatikEinstellungen } from "../src/ansichten/automatisierung/AutomatikEinstellungen.jsx";
import { Seg, Schalter } from "../src/ui/bausteine.jsx";
import { aktionenEinstellungen } from "../src/app/aktionen/einstellungen.js";
import { AUSFALLKETTE_AN } from "../server/lib/ausfallkette.mjs";

function basisMandant(einst = {}) {
  return {
    id: "m-p0",
    name: "P0 Testbetrieb",
    einheitLabel: "Bereich",
    einheiten: [{ id: "e1", name: "Station A" }],
    personen: [
      {
        id: "p1",
        vorname: "Lea",
        nachname: "Leitung",
        rolle: "leitung",
        status: "aktiv",
        eintritt: "2024-01-01",
        wochenstunden: 40,
        zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }],
        qualifikationen: ["q1"],
      },
      {
        id: "p2",
        vorname: "Paul",
        nachname: "Planer",
        rolle: "planer",
        status: "aktiv",
        eintritt: "2024-01-01",
        wochenstunden: 38.5,
        zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }],
        qualifikationen: ["q1"],
      },
    ],
    qualifikationen: [{ id: "q1", name: "Fachkraft" }],
    dienstarten: [{
      id: "F",
      name: "Früh",
      start: "06:00",
      ende: "14:00",
      pause: 30,
      mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 },
      mindestQual: { q1: 1 },
    }],
    abwesenheiten: [],
    freigaben: {},
    vorgaben: [{ id: "v1", regelart: "blockregel", status: "aktiv", parameter: { wochentage: [5, 6] } }],
    einstellungen: {
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      ...einst,
    },
  };
}

function sitz(m, rolle = "leitung", extra = {}) {
  const person = m.personen.find((p) => p.rolle === rolle) || { id: "x", rolle };
  return { rolle: "kunde", zugangRolle: rolle, mandant: m, person, demo: false, ...extra };
}

beforeEach(() => {
  SPM.zugang = () => ({});
});

afterEach(() => {
  SPM.zugang = () => ({});
});

describe("P0-A.3: Seg & Schalter reichen DOM disabled durch", () => {
  it("setzt disabled auf allen Seg-Buttons und am Schalter", () => {
    const segAus = renderToStaticMarkup(h(Seg, {
      value: "deaktiviert",
      options: [{ id: "deaktiviert", label: "Aus" }, { id: "automatisch", label: "Auto" }],
      onChange: () => {},
      disabled: true,
    }));
    expect((segAus.match(/disabled=""/g) || []).length).toBe(2);

    const schalterAus = renderToStaticMarkup(h(Schalter, {
      an: false,
      label: "Testschalter",
      onChange: () => {},
      disabled: true,
    }));
    expect(schalterAus).toContain('disabled=""');

    const segAn = renderToStaticMarkup(h(Seg, {
      value: "deaktiviert",
      options: [{ id: "deaktiviert", label: "Aus" }],
      onChange: () => {},
    }));
    expect(segAn).not.toContain("disabled");
  });
});

describe("P0-A.1–3 & P0-C: AutomatikEinstellungen UI", () => {
  it("Demo über zugangsdaten().demo === true sperrt Bearbeitung mit klarem Read-Only-Hinweis", () => {
    SPM.zugang = () => ({ demo: true });
    const m = basisMandant({
      kiSteuerung: {
        betrieb: { an: true, am: "2026-12-20T08:00:00.000Z" },
        betriebsratFrage: { antwort: "nein", am: "2026-12-20T08:00:00.000Z" },
      },
    });
    const html = renderToStaticMarkup(h(AutomatikEinstellungen, {
      sitz: sitz(m, "leitung", { demo: false }),
      akt: {},
    }));
    expect(html).toContain('data-testid="automatik-demo-hinweis"');
    expect(html).toContain("Nur Lesen (Demo)");
    expect(html).toContain("Im Demo-Modus sind alle Automatisierungseinstellungen gesperrt");
    expect((html.match(/role="tab"[^>]*disabled=""/g) || []).length).toBe(3);
    expect((html.match(/disabled=""[^>]*role="switch"/g) || []).length).toBe(3);
    expect(html).toMatch(/id="ausfallkette-freigabe-ref"[^>]*disabled=""/);
    expect(html).toMatch(/id="ausfallkette-zp-am"[^>]*disabled=""/);
    expect(html).toMatch(/id="ausfallkette-zp-ref"[^>]*disabled=""/);
  });

  it("lesender Planer bekommt alle Seg-Buttons, alle Schalter und die Referenzfelder echt disabled", () => {
    const m = basisMandant({
      kiSteuerung: {
        betrieb: { an: true, am: "2026-12-20T08:00:00.000Z" },
        betriebsratFrage: { antwort: "nein", am: "2026-12-20T08:00:00.000Z" },
      },
    });
    const html = renderToStaticMarkup(h(AutomatikEinstellungen, {
      sitz: sitz(m, "planer"),
      akt: {},
    }));
    expect(html).toContain("Nur die Leitung darf diesen Modus ändern.");
    expect((html.match(/role="tab"[^>]*disabled=""/g) || []).length).toBe(3);
    expect((html.match(/disabled=""[^>]*role="switch"/g) || []).length).toBe(3);
    expect(html).toMatch(/id="ausfallkette-freigabe-ref"[^>]*disabled=""/);
    expect(html).toMatch(/id="ausfallkette-zp-am"[^>]*disabled=""/);
    expect(html).toMatch(/id="ausfallkette-zp-ref"[^>]*disabled=""/);
  });

  it("zeigt verständlichen Blocker-Hinweis (Wirksam jetzt: AUS), wenn betrieb.an !== true oder betriebsratFrage offen ist", () => {
    const m = basisMandant({
      kiSteuerung: {
        betrieb: { an: false, am: "2026-12-20T08:00:00.000Z" },
        planerSchalter: { an: true, am: "2026-12-20T08:00:00.000Z" },
        planerModus: { modus: "automatisch", am: "2026-12-20T08:00:00.000Z" },
      },
    });
    const html = renderToStaticMarkup(h(AutomatikEinstellungen, {
      sitz: sitz(m, "leitung"),
      akt: {},
    }));
    expect(html).toContain('data-testid="automatik-ki-blocker"');
    expect(html).toContain("Wirksam jetzt: AUS");
    expect(html).toContain("Hauptschalter der Intelligence-Steuerung ist aus");
    expect(html).toContain("Frage nach Betriebsrat, Personalrat oder Mitarbeitervertretung ist noch offen");
    expect(html).toContain("Vorgemerkt (AUS)");
  });

  it("blendet den Blocker-Hinweis aus, wenn kiSteuerung vollständig freigegeben ist", () => {
    const m = basisMandant({
      kiSteuerung: {
        betrieb: { an: true, am: "2026-12-20T08:00:00.000Z" },
        betriebsratFrage: { antwort: "nein", am: "2026-12-20T08:00:00.000Z" },
        planerSchalter: { an: true, am: "2026-12-20T08:00:00.000Z" },
        planerModus: { modus: "automatisch", am: "2026-12-20T08:00:00.000Z" },
      },
      ausfallkette: {
        an: true,
        freigabeRef: "BR-2026-101",
        zustellpruefungOk: true,
        zustellpruefungAm: "2026-12-20T09:00:00.000Z",
        zustellpruefungRef: "ZP-2026-101",
        notfallParallel: false,
      },
    });
    const html = renderToStaticMarkup(h(AutomatikEinstellungen, {
      sitz: sitz(m, "leitung"),
      akt: {},
    }));
    expect(html).not.toContain('data-testid="automatik-ki-blocker"');
    expect(html).toContain("Betriebs-Opt-in: aktiv");
    expect(html).toContain("CENTRIC_AUSFALLKETTE_AN");
    expect(html).toContain('value="BR-2026-101"');
    expect(html).not.toContain("disabled");
  });

  it("meldet ehrlich 'aus (Freigabereferenz fehlt)', wenn ausfallkette.an true ohne freigabeRef ist", () => {
    const m = basisMandant({
      ausfallkette: { an: true, freigabeRef: "   " },
    });
    const html = renderToStaticMarkup(h(AutomatikEinstellungen, {
      sitz: sitz(m, "leitung"),
      akt: {},
    }));
    expect(html).toContain("Betriebs-Opt-in: aus (Freigabereferenz fehlt)");
    expect(html).toMatch(/role="switch"[^>]*aria-checked="false"[^>]*aria-label="Automatische Ausfallkette für diesen Betrieb aktivieren"/);
  });
});

describe("P0-C: setzeAutomatisierung Opt-in / freigabeRef (fail-closed) & Master-Schalter", () => {
  it("AUSFALLKETTE_AN bleibt ohne Env zwingend false", () => {
    expect(AUSFALLKETTE_AN).toBe(false);
  });

  function setup(initialAk = {}) {
    let mandant = basisMandant({ ausfallkette: initialAk });
    const mUpd = vi.fn((fn) => { mandant = fn(mandant); });
    const melde = vi.fn();
    const ref = { current: { mandanten: [mandant] } };
    const akt = aktionenEinstellungen({ mUpd, melde, ref, sitz: sitz(mandant, "leitung") });
    return { akt, mUpd, getMandant: () => mandant };
  }

  it("lehnt Einschalten ohne freigabeRef oder mit Leerzeichen fail-closed ab", async () => {
    const { akt, mUpd, getMandant } = setup({ an: false });
    const r1 = await akt.setzeAutomatisierung({ ausfallketteAn: true });
    expect(r1.ok).toBe(false);
    expect(r1.text).toContain("freigabeRef");
    expect(mUpd).not.toHaveBeenCalled();

    const r2 = await akt.setzeAutomatisierung({ ausfallketteAn: true, freigabeRef: "   " });
    expect(r2.ok).toBe(false);
    expect(mUpd).not.toHaveBeenCalled();
    expect(getMandant().einstellungen.ausfallkette.an).toBe(false);
  });

  it("erlaubt Einschalten mit getrimmtem freigabeRef + dokumentierter Zustellprüfung und lässt notfallParallel unabhängig", async () => {
    const { akt, getMandant } = setup({ an: false, notfallParallel: true });
    const resOhneZp = await akt.setzeAutomatisierung({ ausfallketteAn: true, freigabeRef: "BR-2026-42" });
    expect(resOhneZp.ok).toBe(false);
    expect(resOhneZp.text).toMatch(/Zustellprüfung/);
    expect(getMandant().einstellungen.ausfallkette.an).toBe(false);

    const res = await akt.setzeAutomatisierung({
      ausfallketteAn: true,
      freigabeRef: "  BR-2026-42  ",
      zustellpruefungOk: true,
      zustellpruefungAm: "2026-12-20T09:00:00.000Z",
      zustellpruefungRef: "  ZP-2026-42  ",
    });
    expect(res.ok).toBe(true);
    expect(getMandant().einstellungen.ausfallkette).toMatchObject({
      an: true,
      freigabeRef: "BR-2026-42",
      zustellpruefungOk: true,
      zustellpruefungAm: "2026-12-20T09:00:00.000Z",
      zustellpruefungRef: "ZP-2026-42",
      notfallParallel: true,
    });

    const resNotfall = await akt.setzeAutomatisierung({ notfallParallel: false });
    expect(resNotfall.ok).toBe(true);
    expect(getMandant().einstellungen.ausfallkette).toMatchObject({
      an: true,
      freigabeRef: "BR-2026-42",
      zustellpruefungOk: true,
      notfallParallel: false,
    });
  });

  it("erlaubt Ausschalten jederzeit sofort ohne freigabeRef", async () => {
    const { akt, getMandant } = setup({
      an: true,
      freigabeRef: "BR-2026-42",
      zustellpruefungOk: true,
      zustellpruefungAm: "2026-12-20T09:00:00.000Z",
      zustellpruefungRef: "ZP-2026-42",
      notfallParallel: true,
    });
    const res = await akt.setzeAutomatisierung({ ausfallketteAn: false });
    expect(res.ok).toBe(true);
    expect(getMandant().einstellungen.ausfallkette.an).toBe(false);
    expect(getMandant().einstellungen.ausfallkette.notfallParallel).toBe(true);
  });

  it("blockiert setzeAutomatisierung im Demo-Modus über zugangsdaten().demo === true", async () => {
    SPM.zugang = () => ({ demo: true });
    const { akt, mUpd } = setup({ an: false });
    const res = await akt.setzeAutomatisierung({ ausfallketteAn: true, freigabeRef: "BR-2026-99" });
    expect(res.ok).toBe(false);
    expect(mUpd).not.toHaveBeenCalled();
  });

  it("weist nicht-string freigabeRef fail-closed ab", async () => {
    const { akt, mUpd } = setup({ an: false });
    const res = await akt.setzeAutomatisierung({ ausfallketteAn: true, freigabeRef: 12345 });
    expect(res.ok).toBe(false);
    expect(mUpd).not.toHaveBeenCalled();
  });
});
