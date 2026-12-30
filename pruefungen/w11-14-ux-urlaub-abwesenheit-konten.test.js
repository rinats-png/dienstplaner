/* ==========================================================================
   W11-14 UX-Prüfungen: Urlaub, Abwesenheit, Arbeitszeitkonten & Planstand
   Rein deterministisch, synthetische Daten, kein Browser, kein Netz.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import * as React from "react";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { C } from "../src/farben.js";
import { AntraegeGeteilt } from "../src/ansichten/antraegegeteilt.jsx";
import { KontoVerlaufTabelle, ZeitkontenUebersicht } from "../src/komponenten/zeitkonten.jsx";
import { ZeitnachweisKarte } from "../src/komponenten/zeitnachweis.jsx";
import { Kontoblatt } from "../src/ansichten/kontoblatt.jsx";
import { Planstand } from "../src/ansichten/planstand.jsx";
import { MeineSchichten } from "../src/ansichten/meineschichten.jsx";
import { MAnliegen } from "../src/ansichten/mobil.jsx";
import { Urlaubsrunde } from "../src/ansichten/urlaubsrunde.jsx";
import { Krankmeldung } from "../src/ansichten/krankmeldung.jsx";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { heute } from "../src/lib/datum.js";
import { addDays } from "../src/regelwerk.js";

const akt = new Proxy({}, { get: () => () => {} });
const person = (id, nachname, rolle = "mitarbeiter", extra = {}) => ({
  id, vorname: "Test", nachname, status: "aktiv", eintritt: "2020-01-01", austritt: null,
  rolle, bereich: rolle === "leitung" || rolle === "planer" ? "ALLE" : "e1",
  qualifikationen: [], wochenstunden: 40, urlaubsanspruch: 30, urlaubsuebertrag: 0, stundenuebertrag: 0,
  imSchichtdienst: true, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra,
});
const basisBetrieb = (extra = {}) => ({
  id: "b1", name: "Testbetrieb", einheitLabel: "Bereich", bundesland: "BE",
  einheiten: [{ id: "e1", name: "Team A", versatzTage: 0 }],
  dienstarten: [
    { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, farbe: "#336699" },
    { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, farbe: "#996633" },
  ],
  zyklus: { tage: [] }, anker: "2026-01-05", qualifikationen: [],
  personen: [person("p1", "Ahorn"), person("p2", "Birke"), person("l1", "Leitung", "leitung")],
  abweichungen: {}, erfassung: {}, einstempeln: {}, abwesenheiten: [], wuensche: [],
  anfragen: [], nachrichten: [], freigaben: {}, planstaende: {}, bestaetigungen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6, bundesland: "BE" }, ...extra,
});

/** Minimaler Hook-Treiber (React 19) ohne jsdom für echte useState/useEffect/useMemo/useRef-Tests. */
function erstelleHookTreiber() {
  const interna = /** @type {any} */ (React).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  const hooks = [];
  const depsGleich = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  return function render(fn, props) {
    let baum;
    for (let r = 0; r < 5; r += 1) {
      let hi = 0;
      let schmutzig = false;
      const effekte = [];
      const vorher = interna.H;
      interna.H = {
        useState(init) {
          const i = hi++;
          if (!(i in hooks)) hooks[i] = typeof init === "function" ? init() : init;
          const setzen = (wert) => {
            const neu = typeof wert === "function" ? wert(hooks[i]) : wert;
            if (!Object.is(neu, hooks[i])) { hooks[i] = neu; schmutzig = true; }
          };
          return [hooks[i], setzen];
        },
        useRef(init) {
          const i = hi++;
          if (!(i in hooks)) hooks[i] = { current: init };
          return hooks[i];
        },
        useMemo(calc, deps) {
          const i = hi++;
          const alt = hooks[i];
          if (!alt || !depsGleich(alt.deps, deps)) hooks[i] = { wert: calc(), deps };
          return hooks[i].wert;
        },
        useEffect(eff, deps) {
          const i = hi++;
          const alt = hooks[i];
          if (!alt || !depsGleich(alt.deps, deps)) { hooks[i] = { deps }; effekte.push(eff); }
        },
      };
      try { baum = fn(props); } finally { interna.H = vorher; }
      for (const eff of effekte) eff();
      if (!schmutzig) break;
    }
    return baum;
  };
}

function findeElemente(knoten, test, out = []) {
  if (!knoten || typeof knoten !== "object") return out;
  if (Array.isArray(knoten)) { knoten.forEach((k) => findeElemente(k, test, out)); return out; }
  if (test(knoten)) out.push(knoten);
  if (knoten.props) {
    for (const key of ["children", "haupt", "seite", "right"]) {
      if (knoten.props[key]) findeElemente(knoten.props[key], test, out);
    }
  }
  return out;
}

describe("W11-14 AntraegeGeteilt: Tauschkonflikte & Sammelauswahl", () => {
  it("zeigt Tausch-Sperrhinweis bei hartem Schutzbefund und sperrt Genehmigen", () => {
    const tag = addDays(heute(), 10);
    const m = basisBetrieb({
      personen: [
        person("p1", "Ahorn", "mitarbeiter", { einschraenkungen: { keineNacht: true } }),
        person("p2", "Birke"),
        person("l1", "Leitung", "leitung"),
      ],
      dienstarten: [
        { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, farbe: "#336699" },
        { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 30, farbe: "#334477" },
      ],
      abweichungen: { [`p1|${tag}`]: "F", [`p2|${tag}`]: "N" },
      anfragen: [{
        id: "r1", typ: "tausch", personId: "p1", partnerId: "p2", partnerAntwort: "zugestimmt",
        status: "offen", von: tag, bis: tag, erstellt: "2026-12-01", text: "", antwort: "",
      }],
    });
    const sitz = { mandant: m, person: m.personen[2], rolle: "kunde", zugangRolle: "leitung" };
    const html = renderToStaticMarkup(h(AntraegeGeteilt, { sitz, akt }));
    expect(html).toContain("Der Tausch ist nicht möglich:");
    expect(html).toContain('role="alert"');
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Genehmigen/);
    expect(html).toContain("Ein harter Schutzbefund sperrt den Tausch");
  });

  it("zeigt in 'Alle' den genehmigten Antrag ohne Sammelauswahl-Checkbox (kein False-Green)", () => {
    const tag = addDays(heute(), 10);
    const m = basisBetrieb({
      anfragen: [{ id: "r1", typ: "abwesenheit", art: "urlaub", personId: "p1", status: "genehmigt", von: tag, bis: tag, erstellt: "2026-12-01" }],
    });
    const sitz = { mandant: m, person: m.personen[2], rolle: "kunde", zugangRolle: "leitung" };
    const html = renderToStaticMarkup(h(AntraegeGeteilt, { sitz, akt, startFilter: "alle" }));
    expect(html).toContain("Ahorn");
    expect(html).not.toContain('type="checkbox"');
  });

  it("gibt der Checkbox ein eindeutiges aria-label mit Art, Datum und Name", () => {
    const tag = addDays(heute(), 10);
    const m = basisBetrieb({
      anfragen: [{ id: "r1", typ: "abwesenheit", art: "urlaub", personId: "p1", status: "offen", von: tag, bis: tag, erstellt: "2026-12-01" }],
    });
    const sitz = { mandant: m, person: m.personen[2], rolle: "kunde", zugangRolle: "leitung" };
    const html = renderToStaticMarkup(h(AntraegeGeteilt, { sitz, akt }));
    const datum = `${tag.slice(8, 10)}.${tag.slice(5, 7)}.`;
    expect(html).toContain(`aria-label="Urlaub am ${datum} von Ahorn, Test für Sammelentscheidung auswählen"`);
  });
});

describe("W11-14 Zeitkonten & Kontoblatt: harte Grenze und fehlende Werte", () => {
  it("ZeitkontenUebersicht färbt 'über der harten Grenze' als Gefahr und schreibt nie '– h'", () => mitTagesdatum("2026-12-08", () => {
    const m = basisBetrieb({
      personen: [
        person("p1", "Ueber", "mitarbeiter", { eintritt: "2026-11-01", stundenuebertrag: 300 }),
        person("p2", "Neu", "mitarbeiter", { eintritt: "2026-12-01" }),
        person("l1", "Leitung", "leitung"),
      ],
      einstellungen: { ruhezeit: 11, maxFolge: 6, bundesland: "BE", ausgleichGrenze: 40, kontoGrenzeHart: 60 },
    });
    const sitz = { mandant: m, person: m.personen[2], rolle: "kunde", zugangRolle: "leitung" };
    const html = renderToStaticMarkup(h(ZeitkontenUebersicht, { sitz, ym: "2026-11", akt }));
    expect(html).toContain("über der harten Grenze");
    expect(html).not.toContain("– h"); // kollision-ok: Platzhalter "– h" fuer fehlende Stundenangabe
    expect(html).toMatch(/pill[^"]*danger[^>]*>über der harten Grenze/i);

    const verlauf = renderToStaticMarkup(h(KontoVerlaufTabelle, { sitz, m, p: m.personen[1], ym: "2026-12", akt, start: true }));
    expect(verlauf).not.toContain("– h"); // kollision-ok: Platzhalter "– h" fuer fehlende Stundenangabe
    expect(verlauf).toContain(">–</td>");
    expect(verlauf).toContain("harte Grenze 60,0 h");
  }));

  it("KontoVerlaufTabelle ergänzt Klartext-Status bei Überschreitung der harten Grenze (WCAG 1.4.1)", () => mitTagesdatum("2026-12-08", () => {
    const m = basisBetrieb({
      personen: [person("p1", "Ueber", "mitarbeiter", { eintritt: "2026-11-01", stundenuebertrag: 300 })],
      einstellungen: { ruhezeit: 11, maxFolge: 6, bundesland: "BE", ausgleichGrenze: 40, kontoGrenzeHart: 60 },
    });
    const sitz = { mandant: m, person: m.personen[0], rolle: "kunde", zugangRolle: "mitarbeiter" };
    const html = renderToStaticMarkup(h(KontoVerlaufTabelle, { sitz, m, p: m.personen[0], ym: "2026-11", akt, start: true }));
    expect(html).toContain("(über der harten Grenze)");
  }));

  it("Kontoblatt nutzt danger-Farbe und zeigt den Hinweis auch wenn hart < warn ist", () => {
    const m = { einstellungen: { ausgleichGrenze: 40, kontoGrenzeHart: 20 } };
    const html = renderToStaticMarkup(h(Kontoblatt, { m, verlauf: [{ kto: 10, label: "Okt" }, { kto: 25, label: "Nov" }] }));
    expect(html).toContain(`stroke="${C.danger}"`);
    expect(html).toContain(`border:2px solid ${C.danger}`);
    expect(html).toContain("Dein Konto liegt über der harten Grenze. Sprich mit der Planung über Freizeitausgleich.");
    const beide = renderToStaticMarkup(h(Kontoblatt, {
      m: { einstellungen: { ausgleichGrenze: 40, kontoGrenzeHart: 60 } },
      verlauf: [{ kto: 20, label: "Okt" }, { kto: 75, label: "Nov" }],
    }));
    expect(beide).toContain("Dein Konto liegt über der vereinbarten Grenze. Sprich mit der Planung über Freizeitausgleich. Es liegt außerdem über der harten Grenze.");
  });
});

describe("W11-14 ZeitnachweisKarte: Prop-Sync bei ym-/Personenwechsel", () => {
  it("synchronisiert den angezeigten Monat beim Wechsel von ym oder p.id", () => mitTagesdatum("2026-12-08", () => {
    const m = basisBetrieb();
    const sitz = { mandant: m, person: m.personen[2], rolle: "kunde", zugangRolle: "leitung" };
    const render = erstelleHookTreiber();
    let baum = render(ZeitnachweisKarte, { sitz, m, p: m.personen[0], ym: "2026-11", akt, start: true });
    expect(findeElemente(baum, (el) => el.props && el.props["aria-live"] === "polite")[0].props.children).toBe("November 2026");

    // Nutzerwahl Vormonat im selben Monat/derselben Person bleibt zunächst auf Oktober
    const vormonatKnopf = findeElemente(baum, (el) => el.props && typeof el.props.onClick === "function" && JSON.stringify(el.props.children).includes("Vormonat"))[0];
    vormonatKnopf.props.onClick();
    baum = render(ZeitnachweisKarte, { sitz, m, p: m.personen[0], ym: "2026-11", akt, start: true });
    expect(findeElemente(baum, (el) => el.props && el.props["aria-live"] === "polite")[0].props.children).toBe("Oktober 2026");

    // Wechsel von ym durch Elternansicht synchronisiert zurück auf Dezember
    baum = render(ZeitnachweisKarte, { sitz, m, p: m.personen[0], ym: "2026-12", akt, start: true });
    expect(findeElemente(baum, (el) => el.props && el.props["aria-live"] === "polite")[0].props.children).toBe("Dezember 2026");

    // Wechsel auf andere Person setzt erneut auf Prop ym zurück
    const vormonat2 = findeElemente(baum, (el) => el.props && typeof el.props.onClick === "function" && JSON.stringify(el.props.children).includes("Vormonat"))[0];
    vormonat2.props.onClick();
    baum = render(ZeitnachweisKarte, { sitz, m, p: m.personen[0], ym: "2026-12", akt, start: true });
    expect(findeElemente(baum, (el) => el.props && el.props["aria-live"] === "polite")[0].props.children).toBe("November 2026");
    baum = render(ZeitnachweisKarte, { sitz, m, p: m.personen[1], ym: "2026-12", akt, start: true });
    expect(findeElemente(baum, (el) => el.props && el.props["aria-live"] === "polite")[0].props.children).toBe("Dezember 2026");
  }));
});

describe("W11-14 Planstand: ISO-Zeitformat, Urheber & Kürzungshinweis", () => {
  it("formatiert ISO-Freigabezeit auf Deutsch, trimmt leeren Urheber und zeigt Kürzungshinweis", () => {
    const personen = Array.from({ length: 85 }, (_, i) => person(`p${i}`, `Name${i}`));
    const abw = Object.fromEntries(personen.map((p) => [`${p.id}|2026-12-02`, "F"]));
    const m = basisBetrieb({
      personen,
      abweichungen: abw,
      freigaben: { "2026-12": { stand: 2, zeit: "2026-12-01T14:30:00.000Z", durch: "   " } },
      planstaende: { "2026-12": {} },
    });
    const html = renderToStaticMarkup(h(Planstand, { sitz: { mandant: m, person: personen[0] }, ym: "2026-12", akt }));
    expect(html).not.toContain("2026-12-01T14:30:00.000Z");
    expect(html).toContain("1.12.2026, 15:30:00");
    expect(html).toContain("durch —");
    expect(html).toContain("Gezeigt werden die ersten 80 von 85 Änderungen.");
    expect(html).toContain("Alle 85 anzeigen");
  });

  it("setzt 'Alle anzeigen' beim Monatswechsel zurück", () => {
    const personen = Array.from({ length: 85 }, (_, i) => person(`p${i}`, `Name${i}`));
    const abw = Object.fromEntries(personen.flatMap((p) => [[`${p.id}|2026-11-02`, "F"], [`${p.id}|2026-12-02`, "F"]]));
    const m = basisBetrieb({
      personen,
      abweichungen: abw,
      freigaben: { "2026-11": { stand: 1, zeit: "x", durch: "A" }, "2026-12": { stand: 1, zeit: "x", durch: "A" } },
      planstaende: { "2026-11": {}, "2026-12": {} },
    });
    const sitz = { mandant: m, person: personen[0] };
    const render = erstelleHookTreiber();
    let baum = render(Planstand, { sitz, ym: "2026-11", akt });
    const knopf = findeElemente(baum, (el) => el.props && el.props.children === "Alle 85 anzeigen")[0];
    knopf.props.onClick();
    baum = render(Planstand, { sitz, ym: "2026-11", akt });
    expect(findeElemente(baum, (el) => el.props && el.props.children === "Weniger anzeigen")).toHaveLength(1);
    baum = render(Planstand, { sitz, ym: "2026-12", akt });
    expect(findeElemente(baum, (el) => el.props && el.props.children === "Alle 85 anzeigen")).toHaveLength(1);
  });
});

describe("W11-14 MeineSchichten & MAnliegen: Einsatzanfragen, Frist, Fehler-Reset & Kontoblatt", () => {
  it("trennt offene Einsatzanfragen, zeigt entschiedene als 'Einspringen' und formatiert Fristen korrekt", () => {
    const tag = addDays(heute(), 5);
    const m = basisBetrieb({
      anfragen: [
        { id: "e1", typ: "einsatz", dienstId: "F", personId: "p1", status: "offen", von: tag, bis: tag, fristBis: "2026-12-15", erstellt: "2026-12-01" },
        { id: "e2", typ: "einsatz", dienstId: "S", personId: "p1", status: "genehmigt", von: tag, bis: tag, antwort: "Danke", erstellt: "2026-11-30" },
        { id: "t1", typ: "tausch", partnerId: "p2", partnerAntwort: "offen", personId: "p1", status: "offen", von: tag, bis: tag, erstellt: "2026-12-02" },
      ],
    });
    const sitz = { mandant: m, person: m.personen[0], rolle: "kunde", zugangRolle: "mitarbeiter" };
    const html = renderToStaticMarkup(h(MeineSchichten, { sitz, akt, ym: heute().slice(0, 7) }));
    expect(html).toContain("wartet auf Zustimmung von Birke");
    expect(html).toContain("Einsatzanfragen");
    expect(html).toContain("Einspringen");
    expect(html).toContain("zugesagt");
    expect(html).toContain("Antwort: Danke");
    expect(html).toContain("Antwort bis 15.12.2026");
    expect(html).not.toContain("01:00 Uhr");
    expect(html).not.toContain("Sonstiges");
  });

  it("leert den Fehlertext beim Bearbeiten der Antragsfelder in MeineSchichten", async () => {
    const m = basisBetrieb();
    const sitz = { mandant: m, person: m.personen[0], rolle: "kunde", zugangRolle: "mitarbeiter" };
    const render = erstelleHookTreiber();
    let baum = render(MeineSchichten, { sitz, akt, ym: "2026-12" });
    findeElemente(baum, (el) => el.props && el.props.children === "Antrag stellen")[0].props.onClick();
    baum = render(MeineSchichten, { sitz, akt, ym: "2026-12" });
    // Bis < Von erzeugen, dann Absenden auslösen -> Fehlerband erscheint
    const datumFelder = findeElemente(baum, (el) => el.props && el.props.type === "date");
    datumFelder[0].props.onChange({ target: { value: "2026-12-20" } });
    datumFelder[1].props.onChange({ target: { value: "2026-12-10" } });
    baum = render(MeineSchichten, { sitz, akt, ym: "2026-12" });
    await findeElemente(baum, (el) => el.props && el.props.children === "Absenden")[0].props.onClick();
    baum = render(MeineSchichten, { sitz, akt, ym: "2026-12" });
    expect(findeElemente(baum, (el) => el.props && el.props.children === "Das Ende liegt vor dem Beginn.")).toHaveLength(1);
    // Datum ändern -> Fehler wird sofort zurückgesetzt
    findeElemente(baum, (el) => el.props && el.props.type === "date")[1].props.onChange({ target: { value: "2026-12-21" } });
    baum = render(MeineSchichten, { sitz, akt, ym: "2026-12" });
    expect(findeElemente(baum, (el) => el.props && el.props.children === "Das Ende liegt vor dem Beginn.")).toHaveLength(0);
  });

  it("MeineSchichten & MAnliegen zeigen Toggle ab 6 bzw. 8 Anträgen; MAnliegen übergibt p={ich} an Kontoblatt", () => mitTagesdatum("2026-12-08", () => {
    const m = basisBetrieb({
      personen: [person("p1", "Ahorn", "mitarbeiter", { eintritt: "2026-10-15" }), person("p2", "Birke"), person("l1", "Leitung", "leitung")],
      anfragen: Array.from({ length: 10 }, (_, i) => ({
        id: `a${i}`, typ: "abwesenheit", art: "urlaub", personId: "p1", status: "genehmigt",
        von: `2026-0${Math.min(9, i + 1)}-01`, bis: `2026-0${Math.min(9, i + 1)}-02`, erstellt: `2026-01-${String(i + 1).padStart(2, "0")}`,
      })),
    });
    const sitz = { mandant: m, person: m.personen[0], rolle: "kunde", zugangRolle: "mitarbeiter" };
    const desk = renderToStaticMarkup(h(MeineSchichten, { sitz, akt, ym: "2026-12" }));
    expect(desk).toContain("6 von 10 Anträgen angezeigt");
    expect(desk).toContain("Alle 10 anzeigen");
    const mob = renderToStaticMarkup(h(MAnliegen, { sitz, akt }));
    expect(mob).toContain("8 von 10 Anträgen angezeigt.");
    expect(mob).toContain("Alle 10 anzeigen");
    // Persönlicher Eintritt (15.10.2026) wird nur angezeigt, wenn p={ich} an Kontoblatt übergeben wird
    expect(mob).toContain("15.10.2026");
  }));
});

describe("W11-14 Urlaubsrunde & Krankmeldung", () => {
  it("Urlaubsrunde zeigt Leerzustand ohne Wünsche und Kürzungshinweis ab 30 Überschneidungstagen", () => {
    const leerM = basisBetrieb({ urlaubsrunde: { jahr: 2027, phase: "offen", wuensche: [] } });
    const sitzLeer = { mandant: leerM, person: leerM.personen[2], rolle: "kunde", zugangRolle: "leitung" };
    expect(renderToStaticMarkup(h(Urlaubsrunde, { sitz: sitzLeer, akt }))).toContain("Noch keine Wünsche");

    const konfliktM = basisBetrieb({
      urlaubsrunde: {
        jahr: 2027, phase: "offen", kontingent: { e1: 1 },
        wuensche: [
          { id: "w1", personId: "p1", von: "2027-07-01", bis: "2027-08-10", prio: 1, status: "offen" },
          { id: "w2", personId: "p2", von: "2027-07-01", bis: "2027-08-10", prio: 1, status: "offen" },
        ],
      },
    });
    const sitzKonflikt = { mandant: konfliktM, person: konfliktM.personen[2], rolle: "kunde", zugangRolle: "leitung" };
    const html = renderToStaticMarkup(h(Urlaubsrunde, { sitz: sitzKonflikt, akt }));
    expect(html).toContain("Gezeigt werden die ersten 30 von");
    expect(html).toContain("Überschneidungstagen.");
  });

  it("Krankmeldung setzt Fehlertext bei Datumsänderung zurück (aria-invalid bleibt an fehler gekoppelt per wcag-wp40)", async () => {
    const m = basisBetrieb();
    const sitz = { mandant: m, person: m.personen[2], rolle: "kunde", zugangRolle: "leitung" };
    const fehlAkt = { krankmelden: async () => false };
    const render = erstelleHookTreiber();
    let baum = render(Krankmeldung, { sitz, akt: fehlAkt, onClose: () => {}, vorauswahl: "p1" });

    // Fehler -> aria-invalid="true" (von pruefungen/wcag-wp40.test.js gepinnt)
    await findeElemente(baum, (el) => el.props && el.props.children === "Krank melden")[0].props.onClick();
    baum = render(Krankmeldung, { sitz, akt: fehlAkt, onClose: () => {}, vorauswahl: "p1" });
    expect(findeElemente(baum, (el) => el.props && el.props.id === "krank-fehler")).toHaveLength(1);
    const bis1 = findeElemente(baum, (el) => el.props && el.props.type === "date")[1];
    expect(bis1.props["aria-invalid"]).toBe("true");

    // Datumsänderung löscht Fehler und aria-invalid
    bis1.props.onChange({ target: { value: "2026-12-01" } });
    baum = render(Krankmeldung, { sitz, akt: fehlAkt, onClose: () => {}, vorauswahl: "p1" });
    expect(findeElemente(baum, (el) => el.props && el.props.id === "krank-fehler")).toHaveLength(0);
    expect(findeElemente(baum, (el) => el.props && el.props.type === "date")[1].props["aria-invalid"]).toBeUndefined();
  });
});
