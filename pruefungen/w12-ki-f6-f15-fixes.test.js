/* ==========================================================================
   W12-KI-F6-F15 — Gezielte Regressionsprüfungen für die behobenen Bugs:
   - Support-Guard-Parität (F4, F8, F10, F11, F12, F14, F15, Modellvergleich)
   - F15 Platzhalter-Rückfall ({P_99}) & UI Ladezustand / Zeiten / Prototyp-Guard
   - F6 ehrliche Statusmeldungen (403/404/503), qualifikation_ablauf Stand, Satzzeichen-Namen
   - F4/F11/F12 LeitstandHinweise Null-Guard
   - F16/F17 regelUebersetzenVomServer Strukturprüfung & Null-Guard für sitz
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { FragenAntwort, FRAGEN_TEXTE, fragenAusfuehren } from "../src/ansichten/intelligence/FragenAnDaten.jsx";
import { Aenderungsuebersicht, MeineAenderungen, AENDERUNG_TEXTE } from "../src/ansichten/intelligence/Aenderungsuebersicht.jsx";
import { LeitstandHinweise } from "../src/komponenten/leitstand-hinweise.jsx";
import { auswertungSchalterSetzen } from "../src/lib/auswertung-schalter.js";
import { RegelSatz, RegelKonflikte, REGEL_SERVER_TEXTE, regelUebersetzenVomServer } from "../src/komponenten/vorgaben-hilfen.jsx";
import { Modellvergleich } from "../src/ansichten/automatisierung/Modellvergleich.jsx";

import { aenderungsuebersicht, F15_ZUSAMMENFASSUNG_TEXT } from "../server/lib/intelligence/funktionen/aenderungsuebersicht.mjs";
import { leitstandMitDispatcher } from "../server/lib/intelligence/funktionen/leitstand-fakten.mjs";
import { schichtmodellErklaeren } from "../server/lib/intelligence/funktionen/schichtmodell-fakten.mjs";
import { personalansatzMitDispatcher } from "../server/lib/intelligence/funktionen/personalansatz-fakten.mjs";
import { frageAnDaten } from "../server/lib/intelligence/funktionen/fragen-an-daten.mjs";
import { offenePersonenAm } from "../server/lib/klaerung.mjs";
import { betrieb, bestand, S } from "./intelligence-gateway-fixture.mjs";

const AN = { prozess: () => "an", laufzeit: () => "an" };
const HEUTE = "2026-11-02";
const ZR = { von: "2026-11-01", bis: "2026-11-30" };
const KENN = { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true };

const fakeDispatcher = (text = "Sauberer Entwurf.") => ({
  status: () => ({ bereit: true }),
  ausfuehren: vi.fn(async () => ({
    ok: true,
    modus: "gemini_gateway",
    ergebnis: { status: "fertig", ergebnis: { text }, kennzeichnung: KENN },
  })),
});

afterEach(() => { auswertungSchalterSetzen(null); });

describe("W12 UI-Guards (F6, F15, F4/F11/F12, F16/F17, F8)", () => {
  it("FragenAnDaten: ehrliche Meldungen für 403/404/503 und leerer Stand bei unbekanntem qualifikation_ablauf-Stand", () => {
    return (async () => {
      expect(await fragenAusfuehren({ frage: "Wer ist frei?" }, async () => ({ status: 403 }))).toEqual({ ergebnis: null, meldung: FRAGEN_TEXTE.nichtBerechtigt });
      expect(await fragenAusfuehren({ frage: "Wer ist frei?" }, async () => ({ status: 404 }))).toEqual({ ergebnis: null, meldung: FRAGEN_TEXTE.nichtFreigeschaltet });
      expect(await fragenAusfuehren({ frage: "Wer ist frei?" }, async () => ({ status: 503 }))).toEqual({ ergebnis: null, meldung: FRAGEN_TEXTE.geradeNichtVerfuegbar });
      const html = renderToStaticMarkup(h(FragenAntwort, {
        rolle: "leitung",
        ergebnis: {
          status: "ok",
          abfrage: { id: "qualifikation_ablauf", titel: "Nachweise" },
          antwort: { eintraege: [{ name: "Test Person", qualifikation: "PFK", ablauf: "2026-12-01", stand: "unbekannt" }] },
        },
      }));
      expect(html).not.toContain(FRAGEN_TEXTE.laeuftAb);
      expect(html).not.toContain(FRAGEN_TEXTE.abgelaufen);
    })();
  });

  it("Aenderungsuebersicht & MeineAenderungen: Ladezustand, Prototyp-sichere Art und unvollständige Zeiten", () => {
    expect(renderToStaticMarkup(h(Aenderungsuebersicht, { rolle: "leitung", uebersicht: null, laedt: true }))).toContain(AENDERUNG_TEXTE.laedt);
    expect(renderToStaticMarkup(h(Aenderungsuebersicht, { rolle: "leitung", uebersicht: null, laedt: true }))).not.toContain(AENDERUNG_TEXTE.fehler);
    expect(renderToStaticMarkup(h(MeineAenderungen, { rolle: "mitarbeiter", uebersicht: null, laedt: true }))).toContain(AENDERUNG_TEXTE.laedt);

    const html = renderToStaticMarkup(h(Aenderungsuebersicht, {
      rolle: "leitung",
      uebersicht: {
        status: "ok",
        ereignisse: [{ personId: "p1", name: "Anna Muster", datum: "2026-11-03", art: "toString", von: { kurz: "F" }, nach: { kurz: "F" }, zeiten: { vorher: null, nachher: null } }],
      },
    }));
    expect(html).not.toContain("native code");
    expect(html).not.toContain(",  → ");
    expect(html).not.toContain(", </span>");
  });

  it("LeitstandHinweise: ungültiges Ergebnis stürzt nicht ab und zeigt ehrlichen Alert", () => {
    auswertungSchalterSetzen({ leitstandHinweise: true });
    const html = renderToStaticMarkup(h(LeitstandHinweise, {
      sitz: { person: { id: "l1", rolle: "leitung" } },
      start: { art: "unbekannt" },
    }));
    expect(html).toContain('role="alert"');
    expect(html).toContain("Die Hinweise sind gerade nicht verfügbar.");
  });

  it("vorgaben-hilfen: verwirft unvollständige F16-Serverantworten und verträgt sitz=null", async () => {
    expect(await regelUebersetzenVomServer("Nach N kein F", "vg-1", async () => ({ status: 200, daten: { ok: true, status: "rueckfrage" } }))).toEqual({ ergebnis: null, meldung: REGEL_SERVER_TEXTE.fehler });
    expect(await regelUebersetzenVomServer("Nach N kein F", "vg-1", async () => ({ status: 200, daten: { ok: true, status: "vorschlag", vorgabe: null, test: null } }))).toEqual({ ergebnis: null, meldung: REGEL_SERVER_TEXTE.fehler });
    expect(await regelUebersetzenVomServer("Nach N kein F", "vg-1", async () => ({ status: 200, daten: { ok: true, status: "vorschlag", vorgabe: [], test: {} } }))).toEqual({ ergebnis: null, meldung: REGEL_SERVER_TEXTE.fehler });
    expect(await regelUebersetzenVomServer("Nach N kein F", "vg-1", async () => ({ status: 200, daten: { ok: true, status: "vorschlag", vorgabe: {}, test: [] } }))).toEqual({ ergebnis: null, meldung: REGEL_SERVER_TEXTE.fehler });
    expect(renderToStaticMarkup(h(RegelSatz, { sitz: null, neueId: () => "vg-1", onUebernehmen() {} }))).toBe("");
    expect(renderToStaticMarkup(h(RegelKonflikte, { sitz: null }))).toBe("");
  });

  it("Modellvergleich: sperrt Support-Sitzungen vom Vergleich und Bearbeiten", () => {
    const html = renderToStaticMarkup(h(Modellvergleich, {
      sitz: { mandant: { id: "m1", einheiten: [] }, support: true, person: { id: "s1", rolle: "leitung" } },
      akt: {},
      initialRangfolge: [{ modellId: "m-2", modellName: "Zwei-Schicht", status: "empfohlen", rang: 1, simulation: { abbildung: { aufBetriebAbbildbar: true } } }],
    }));
    expect(html).not.toContain("Auswirkung prüfen");
  });
});

describe("W12 Server-Guards (Support, Platzhalter, Rollen, Satzzeichen)", () => {
  it("aenderungsuebersicht: blockiert Support-Sitzung (KI_ROLLE) und verwirft unaufgelöste Platzhalter", async () => {
    const bAlt = betrieb();
    const bNeu = betrieb();
    bNeu.abweichungen = { ...bNeu.abweichungen, "a1|2026-11-03": "S" };
    await expect(aenderungsuebersicht({
      sitzung: { ...S.leitung, support: true },
      anfrage: { zeitraum: ZR },
      heute: HEUTE,
      ladeBestand: async () => bestand(bNeu),
      ladeVergleich: async () => bestand(bAlt),
      schalter: AN,
      funktionenFreigegeben: ["F15"],
    })).rejects.toMatchObject({ code: "KI_ROLLE" });

    const r = await aenderungsuebersicht({
      sitzung: S.leitung,
      anfrage: { zeitraum: ZR },
      heute: HEUTE,
      ladeBestand: async () => bestand(bNeu),
      ladeVergleich: async () => bestand(bAlt),
      schalter: AN,
      funktionenFreigegeben: ["F15"],
      gateway: { ausfuehren: async () => ({ status: "fertig", ergebnis: { text: "Änderung für {P_99}." }, kennzeichnung: KENN }) },
    });
    expect(r.zusammenfassung).toEqual({ verfuegbar: false, text: F15_ZUSAMMENFASSUNG_TEXT });
  });

  it("leitstandMitDispatcher, schichtmodellErklaeren und personalansatzMitDispatcher blockieren Support / falsche Rolle", async () => {
    const b = betrieb();
    b.tarif = "enterprise";
    b.einstellungen = { ...b.einstellungen, ki: { aktiv: true, pause: false, mitbestimmung: "geklaert", funktionen: { F4: true, F8: true, F10: true, F11: true, F12: true, F14: true } } };
    const d = fakeDispatcher();

    const ls = await leitstandMitDispatcher({
      dispatcher: d,
      sitzung: { ...S.leitung, support: true },
      funktion: "F11",
      sicht: b,
      zeitraum: ZR,
      heute: HEUTE,
    });
    expect(ls.zusammenfassung).toBeNull();

    const sm = await schichtmodellErklaeren({
      sitzung: { ...S.leitung, support: true },
      m: b,
      stichtag: HEUTE,
      dispatcher: d,
      schalter: AN,
      funktionenFreigegeben: ["F8"],
    });
    expect(sm).toEqual({ ok: false, grund: "keine-berechtigung" });

    for (const sitzung of [{ ...S.leitung, support: true }, { ...S.planer }]) {
      const pa = await personalansatzMitDispatcher({
        dispatcher: d,
        sitzung,
        funktion: "F10",
        sicht: b,
        zeitraum: { von: HEUTE, bis: "2026-11-22" },
        heute: HEUTE,
        imTarif: true,
      });
      expect(pa.ok).toBe(true);
      expect(pa.zusammenfassung).toBeNull();
    }
    expect(d.ausfuehren).not.toHaveBeenCalled();
  });

  it("fragen-an-daten: Qualifikation/Dienstart aus Satzzeichen ('..', '--') matcht nie, gültige Namen mit '-' / '.' ('P-FK', 'Erste-Hilfe', 'St. 1') matchen weiter", async () => {
    const b = betrieb();
    b.qualifikationen = [
      ...b.qualifikationen,
      { id: "dots", name: "..", kurz: "--" },
      { id: "pfk-sep", name: "P-FK", kurz: "P-FK" },
      { id: "eh-sep", name: "Erste-Hilfe", kurz: "E-H" },
    ];
    b.dienstarten = [
      ...b.dienstarten,
      { id: "dx", name: "..", kurz: "--" },
      { id: "st1", name: "St. 1", kurz: "St. 1", start: "07:00", ende: "15:00" },
    ];
    const r = await frageAnDaten({
      sitzung: S.leitung,
      frage: "Wer ist am Montag frei?",
      heute: HEUTE,
      ladeBestand: async () => bestand(b),
      schalter: AN,
      funktionenFreigegeben: ["F6"],
      ausgeschlossenAm: offenePersonenAm,
    });
    expect(r.status).toBe("ok");
    expect(r.parameter.qualifikation).toBeNull();

    const rPfk = await frageAnDaten({
      sitzung: S.leitung,
      frage: "Wer ist am Montag frei mit P-FK?",
      heute: HEUTE,
      ladeBestand: async () => bestand(b),
      schalter: AN,
      funktionenFreigegeben: ["F6"],
      ausgeschlossenAm: offenePersonenAm,
    });
    expect(rPfk.status).toBe("ok");
    expect(rPfk.parameter.qualifikation).toEqual({ id: "pfk-sep", name: "P-FK" });

    const rEh = await frageAnDaten({
      sitzung: S.leitung,
      frage: "Wer ist am Montag frei mit Erste-Hilfe?",
      heute: HEUTE,
      ladeBestand: async () => bestand(b),
      schalter: AN,
      funktionenFreigegeben: ["F6"],
      ausgeschlossenAm: offenePersonenAm,
    });
    expect(rEh.status).toBe("ok");
    expect(rEh.parameter.qualifikation).toEqual({ id: "eh-sep", name: "Erste-Hilfe" });

    const rSt = await frageAnDaten({
      sitzung: S.leitung,
      frage: "Wie ist die Besetzung am Montag für St. 1?",
      heute: HEUTE,
      ladeBestand: async () => bestand(b),
      schalter: AN,
      funktionenFreigegeben: ["F6"],
      ausgeschlossenAm: offenePersonenAm,
    });
    expect(rSt.status).toBe("ok");
    expect(rSt.parameter.dienstId).toBe("st1");
  });
});
