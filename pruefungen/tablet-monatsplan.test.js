/* ==========================================================================
   TABLET-05 + 06 — Unit-Tests für Tablet-Monatsplan & Touch-Planung
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ZOOM_MIN,
  ZOOM_MAX,
  DRAG_SCHWELLE_PX,
  zoomBegrenzen,
  zoomBerechnen,
  pointerAbstand,
  zeitraumNormalisieren,
  istDatumImZeitraum,
  zeigerZustandAnfang,
  zeigerUebergang,
  auswahlAnfang,
  auswahlReducer,
  auswahlAnzahl,
  verlaufAnfang,
  verlaufBuchen,
  verlaufUndo,
  verlaufRedo,
  tippAblegen,
} from "../src/tablet/useTouchPlanung.js";
import {
  TabletMonatsplanWerkzeugleiste,
  aktiveFilterAnzahl,
  DICHTE_OPTIONEN,
  LEGENDE_EINTRAEGE,
} from "../src/tablet/TabletMonatsplanWerkzeugleiste.jsx";
import {
  TabletDienstPanel,
  istZeitGueltig,
  dauerInStunden,
  stundenFormatieren,
} from "../src/tablet/TabletDienstPanel.jsx";

describe("useTouchPlanung — Zoom-Grenzen & Pinch", () => {
  it("klemmt Zoomfaktoren sauber auf [ZOOM_MIN, ZOOM_MAX]", () => {
    expect(zoomBegrenzen(0.1)).toBe(ZOOM_MIN);
    expect(zoomBegrenzen(4)).toBe(ZOOM_MAX);
    expect(zoomBegrenzen(1.234)).toBe(1.23);
    expect(zoomBegrenzen("ungueltig")).toBe(1);
  });

  it("berechnet Pinch-Zoom über Fingerabstand ohne Überschreitung der Grenzen", () => {
    expect(pointerAbstand({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
    expect(zoomBerechnen(1, 100, 125)).toBe(1.25);
    expect(zoomBerechnen(1, 100, 500)).toBe(ZOOM_MAX);
    expect(zoomBerechnen(1, 100, 10)).toBe(ZOOM_MIN);
    expect(zoomBerechnen(1.1, 0, 100)).toBe(1.1);
  });
});

describe("useTouchPlanung — Zeiger-Zustandsautomat", () => {
  const quelle = { id: "d-1", mitarbeiterId: "m-1", datum: "2026-12-10" };
  const ziel = { mitarbeiterId: "m-2", datum: "2026-12-11" };

  it("erkennt Tap bei kurzem Tippen unterhalb der Drag-Schwelle", () => {
    let s = zeigerZustandAnfang();
    ({ zustand: s } = zeigerUebergang(s, { typ: "POINTER_DOWN", zeigerId: 1, x: 100, y: 100, schluessel: "z1", nutzlast: quelle }));
    ({ zustand: s } = zeigerUebergang(s, { typ: "POINTER_MOVE", zeigerId: 1, x: 104, y: 103 }));
    const ende = zeigerUebergang(s, { typ: "POINTER_UP", zeigerId: 1 });
    expect(ende.aktion).toEqual({ typ: "tap", schluessel: "z1", nutzlast: quelle });
    expect(ende.zustand.phase).toBe("leer");
  });

  it("trennt Touch-Scrollen sauber vom Drag-and-Drop ohne Long-Press", () => {
    let s = zeigerZustandAnfang();
    ({ zustand: s } = zeigerUebergang(s, { typ: "POINTER_DOWN", zeigerId: 1, zeigerTyp: "touch", x: 100, y: 100, schluessel: "z1", nutzlast: quelle }));
    const move = zeigerUebergang(s, { typ: "POINTER_MOVE", zeigerId: 1, x: 100 + DRAG_SCHWELLE_PX + 2, y: 100 });
    expect(move.zustand.phase).toBe("scrollend");
    expect(move.zustand.dragAktiv).toBe(false);
    expect(move.aktion?.typ).toBe("abbruch");
    const ende = zeigerUebergang(move.zustand, { typ: "POINTER_UP", zeigerId: 1 });
    expect(ende.aktion).toBeNull();
  });

  it("führt Long-Press -> Ziehen -> Ablegen sauber aus", () => {
    let s = zeigerZustandAnfang();
    ({ zustand: s } = zeigerUebergang(s, { typ: "POINTER_DOWN", zeigerId: 1, zeigerTyp: "touch", x: 100, y: 100, schluessel: "z1", nutzlast: quelle }));
    const lp = zeigerUebergang(s, { typ: "LONG_PRESS_TIMER" });
    expect(lp.zustand.phase).toBe("langdruck");
    expect(lp.aktion?.typ).toBe("langdruck");
    const drag = zeigerUebergang(lp.zustand, { typ: "POINTER_MOVE", zeigerId: 1, x: 140, y: 110, ziel });
    expect(drag.zustand.phase).toBe("ziehen");
    expect(drag.zustand.dragAktiv).toBe(true);
    expect(drag.aktion?.typ).toBe("drag-start");
    const drop = zeigerUebergang(drag.zustand, { typ: "POINTER_UP", zeigerId: 1, ziel });
    expect(drop.aktion).toEqual({ typ: "ablegen", schluessel: "z1", nutzlast: quelle, ziel });
    expect(drop.zustand.phase).toBe("leer");
  });

  it("wechselt bei Zwei-Finger-Geste in pinch und liefert begrenzten Zoom", () => {
    let s = zeigerZustandAnfang();
    ({ zustand: s } = zeigerUebergang(s, { typ: "PINCH_START", p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, basisZoom: 1 }));
    expect(s.phase).toBe("pinch");
    const mv = zeigerUebergang(s, { typ: "PINCH_MOVE", p1: { x: 0, y: 0 }, p2: { x: 130, y: 0 } });
    expect(mv.aktion).toEqual({ typ: "zoom", zoom: 1.3 });
    const end = zeigerUebergang(mv.zustand, { typ: "PINCH_END" });
    expect(end.zustand.phase).toBe("leer");
  });
});

describe("useTouchPlanung — Mehrfachauswahl, Tippen-Alternative & Undo/Redo", () => {
  it("verwaltet Dienste, Mitarbeiter und normalisierte Zeiträume", () => {
    let a = auswahlAnfang();
    a = auswahlReducer(a, { typ: "dienst_umschalten", id: "d-1" });
    a = auswahlReducer(a, { typ: "dienst_umschalten", id: "d-2" });
    a = auswahlReducer(a, { typ: "dienst_umschalten", id: "d-1" });
    a = auswahlReducer(a, { typ: "mitarbeiter_umschalten", id: "m-1" });
    a = auswahlReducer(a, { typ: "zeitraum_waehlen", datum: "2026-12-15" });
    a = auswahlReducer(a, { typ: "zeitraum_waehlen", datum: "2026-12-10" });
    expect(a.dienste).toEqual(["d-2"]);
    expect(a.mitarbeiter).toEqual(["m-1"]);
    expect(a.zeitraum).toEqual({ von: "2026-12-10", bis: "2026-12-15" });
    expect(istDatumImZeitraum("2026-12-12", a.zeitraum)).toBe(true);
    expect(istDatumImZeitraum("2026-12-20", a.zeitraum)).toBe(false);
    expect(zeitraumNormalisieren("2026-12-20", "2026-12-05")).toEqual({ von: "2026-12-05", bis: "2026-12-20" });
    expect(auswahlAnzahl(a)).toBe(3);
    expect(auswahlAnzahl(auswahlReducer(a, { typ: "alle_loeschen" }))).toBe(0);
  });

  it("unterstützt gleichwertige reine Tippen-Alternative ohne Drag", () => {
    const q = { id: "d-1", mitarbeiterId: "m-1", datum: "2026-12-10" };
    expect(tippAblegen(q, { mitarbeiterId: "m-1", datum: "2026-12-10" })).toBeNull();
    expect(tippAblegen(q, { mitarbeiterId: "m-2", datum: "2026-12-12" })).toEqual({
      quelle: q,
      ziel: { mitarbeiterId: "m-2", datum: "2026-12-12" },
      modus: "tipp",
    });
  });

  it("führt begrenzten Undo/Redo-Stapel korrekt", () => {
    let v = verlaufAnfang(2);
    v = verlaufBuchen(v, { id: "1", beschreibung: "Eins" });
    v = verlaufBuchen(v, { id: "2", beschreibung: "Zwei" });
    v = verlaufBuchen(v, { id: "3", beschreibung: "Drei" });
    expect(v.rueckgaengig.map((e) => e.id)).toEqual(["2", "3"]);

    const u1 = verlaufUndo(v);
    expect(u1.eintrag?.id).toBe("3");
    const r1 = verlaufRedo(u1.verlauf);
    expect(r1.eintrag?.id).toBe("3");

    const neu = verlaufBuchen(u1.verlauf, { id: "4", beschreibung: "Vier" });
    expect(neu.wiederholen).toEqual([]);
  });
});

describe("TabletMonatsplanWerkzeugleiste", () => {
  it("zählt aktive Filter korrekt", () => {
    expect(aktiveFilterAnzahl({}, "")).toBe(0);
    expect(aktiveFilterAnzahl({ standort: "s1", team: "t1", nurLuecken: true }, "Anna")).toBe(4);
  });

  it("rendert Monatswechsel, Zoom, 3 Dichten, Filter, Legende, Undo/Redo und Freigabe", () => {
    const html = renderToStaticMarkup(
      h(TabletMonatsplanWerkzeugleiste, {
        monatLabel: "Dezember 2026",
        zoom: 1.15,
        dichte: "kompakt",
        filter: { standort: "Nord", nurLuecken: true },
        standorte: ["Nord", "Süd"],
        qualifikationen: ["PFK"],
        teams: ["Station A"],
        filterOffen: true,
        legendeOffen: true,
        unveroeffentlichteAnzahl: 4,
        kannUndo: true,
        kannRedo: false,
        undoTitel: "Frühschicht verschoben",
        auswahlAnzahl: 2,
        onAuswahlLeeren: () => {},
        onFilterZuruecksetzen: () => {},
      })
    );
    expect(html).toContain("Dezember 2026");
    expect(html).toContain("115 %");
    expect(DICHTE_OPTIONEN.map((d) => d.id)).toEqual(["komfortabel", "kompakt", "uebersicht"]);
    expect(html).toContain('aria-label="Dichte Komfortabel"');
    expect(html).toContain('aria-label="Dichte Kompakt"');
    expect(html).toContain('aria-label="Dichte Übersicht"');
    expect(html).toContain('data-testid="tablet-filter-ablage"');
    expect(html).toContain('data-testid="tablet-legende-ablage"');
    expect(html).toContain("Plan freigeben");
    expect(html).toContain("Rückgängig: Frühschicht verschoben");
    expect(html).toContain("2 gewählt");
    for (const eintrag of LEGENDE_EINTRAEGE) {
      expect(html).toContain(eintrag.label);
      expect(html).toContain(eintrag.symbol);
    }
  });
});

describe("TabletDienstPanel", () => {
  it("berechnet Zeitvalidierung und Übernachtschichtdauer korrekt", () => {
    expect(istZeitGueltig("06:30")).toBe(true);
    expect(istZeitGueltig("25:00")).toBe(false);
    expect(dauerInStunden("06:00", "14:30", 30)).toBe(8);
    expect(dauerInStunden("22:00", "06:00", 30)).toBe(7.5);
    expect(stundenFormatieren(8, { mitVorzeichen: true })).toBe("+8,0 h");
  });

  it("rendert nichts, wenn geschlossen", () => {
    expect(renderToStaticMarkup(h(TabletDienstPanel, { offen: false }))).toBe("");
  });

  it("rendert alle Planungs-, Prüf- und Ersatzkraft-Abschnitte", () => {
    const html = renderToStaticMarkup(
      h(TabletDienstPanel, {
        offen: true,
        eintrag: {
          id: "d-10",
          mitarbeiterId: "m-1",
          datum: "2026-12-14",
          beginn: "06:00",
          ende: "14:30",
          pauseMin: 30,
          dienstart: "frueh",
          standort: "s-1",
          einsatzbereich: "b-1",
          qualifikation: "q-1",
        },
        mitarbeiter: [{ id: "m-1", name: "Erika Beispiel" }],
        dienstarten: [{ id: "frueh", name: "Früh", beginn: "06:00", ende: "14:30", pauseMin: 30 }],
        standorte: [{ id: "s-1", name: "Haus Nord" }],
        einsatzbereiche: [{ id: "b-1", name: "Station 1" }],
        qualifikationen: [{ id: "q-1", name: "Exam. Pflegefachkraft" }],
        stundenkontoWirkung: { vorher: 12, differenz: 8, nachher: 20 },
        ruhezeit: { stunden: 10.5, minimum: 11, ok: false, hinweis: "Mindestruhezeit ArbZG beachten" },
        konflikte: [{ id: "k-1", schwere: "fehler", regel: "§ 5 ArbZG", meldung: "Ruhezeit unter 11 Stunden" }],
        alternativen: [{ id: "m-2", name: "Max Muster", qualifikation: "PFK", ruhezeitOk: true, stundenSaldo: -2 }],
        onVerschiebenStarten: () => {},
      })
    );
    expect(html).toContain("Dienst bearbeiten");
    expect(html).toContain("Erika Beispiel");
    expect(html).toContain("Stundenkonto-Wirkung");
    expect(html).toContain("+8,0 h");
    expect(html).toContain("Ruhezeit unterschritten");
    expect(html).toContain("§ 5 ArbZG");
    expect(html).toContain("Max Muster");
    expect(html).toContain("Verschieben…");
    expect(html).toContain("Speichern");
    expect(html).toContain("Abbrechen");
  });
});

describe("tablet-monatsplan.css — Strukturvertrag", () => {
  const css = readFileSync(resolve(process.cwd(), "src/tablet/tablet-monatsplan.css"), "utf8");

  it("definiert Dual-Axis Sticky, 3 Dichten, Schichtkategorien und beide Crystal-1.5-Themen", () => {
    expect(css).toContain("border-collapse: separate;");
    expect(css).toContain("position: sticky;");
    expect(css).toContain("top: 0;");
    expect(css).toContain("left: 0;");
    expect(css).toContain('touch-action: pan-x pan-y pinch-zoom;');
    for (const d of ["komfortabel", "kompakt", "uebersicht"]) {
      expect(css).toContain(`[data-dichte="${d}"]`);
    }
    for (const t of [".tmp-wochenende", ".tmp-feiertag", ".tmp-heute", ".tmp-unveroeffentlicht"]) {
      expect(css).toContain(t);
    }
    for (const s of [".tmp-dienst--frueh", ".tmp-dienst--spaet", ".tmp-dienst--nacht", ".tmp-dienst--frei"]) {
      expect(css).toContain(s);
    }
    for (const farbe of ["#f0ece5", "#fffbf5", "#97462f", "#060b13", "#101b2c", "#ffd88c"]) {
      expect(css.toLowerCase()).toContain(farbe);
    }
    expect(css).toContain("orientation: landscape");
    expect(css).toContain("orientation: portrait");
    expect(css).toContain("forced-colors: active");
    expect(css).toContain("prefers-contrast: more");
    expect(css).toContain("prefers-reduced-transparency: reduce");
  });
});
