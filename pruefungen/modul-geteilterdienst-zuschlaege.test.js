/* ==========================================================================
   E-6 / D-1b — Lohnzuschläge geteilter Dienste: der zweite Abschnitt zählt

   Befund (docs/acc45/E6-MODULSTAND.md, D-1b): zuschlagTagAddieren und
   tagesanteile (server/lib/isteinfrieren.mjs) rechneten Nacht-, Sonntags-,
   Feiertags- und Samstagsanteile nur über start–ende der Dienstart; der
   zweite Abschnitt eines geteilten Dienstes bekam keine Zuschläge.

   Soll: Mit dem heutigen Rechenstand zählen beide Abschnitte, jeder mit
   seiner eigenen Lage (der zweite ggf. am Folgetag). Abgeschlossene Monate
   bleiben unverändert: Schema 2 liest die eingefrorenen Zuschläge (z,
   src/lib/fachlogik.js zuschlagStunden), Altabschlüsse rechnen mit dem
   Rechenstand ihres Abschlusses (zuschlagStand) — dort kommt nichts dazu.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { zuschlagTagAddieren, RECHEN_STAND_WANDUHR } from "../server/lib/isteinfrieren.mjs";
import { RECHEN_STAND } from "../server/lib/lohnrechnung.mjs";

const m = { bundesland: "BB", einheiten: [], einstellungen: { nachtVon: "22:00", nachtBis: "06:00" } };
const leer = () => ({ nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 });
const addiere = (d, da, stand) => { const r = leer(); zuschlagTagAddieren(m, null, d, da, r, stand); return r; };

/* Samstag 07.11.2026: 14:00–18:00 und 21:00–01:00 (Sonntag). */
const SA = "2026-11-07";
const GET = { id: "G", start: "14:00", ende: "18:00", pause: 0, zweiterAbschnitt: { start: "21:00", ende: "01:00" } };

describe("D-1b: Zuschläge beider Abschnitte (heutiger Rechenstand)", () => {
  it("Nacht 22–01 = 3 h; Samstag 4 h + 3 h = 7 h; Sonntag 1 h", () => {
    expect(addiere(SA, GET)).toEqual({ nacht: 3, sonntag: 1, feiertag: 0, samstag: 7 });
    expect(addiere(SA, GET, RECHEN_STAND)).toEqual(addiere(SA, GET));
  });
  it("zweiter Abschnitt ganz am Folgetag (vor dem ersten Beginn): zählt für den Folgetag", () => {
    const spaet = { id: "S", start: "18:00", ende: "22:00", pause: 0, zweiterAbschnitt: { start: "02:00", ende: "05:00" } };
    expect(addiere(SA, spaet)).toEqual({ nacht: 3, sonntag: 3, feiertag: 0, samstag: 4 });
  });
  it("Feiertag im zweiten Abschnitt: 1. Weihnachtstag 25.12.2026 (Freitag) ab Mitternacht", () => {
    expect(addiere("2026-12-24", GET)).toEqual({ nacht: 3, sonntag: 0, feiertag: 1, samstag: 0 });
  });
  it("ohne zweiten Abschnitt unverändert", () => {
    const { zweiterAbschnitt: _z, ...ein } = GET; void _z;
    expect(addiere(SA, ein)).toEqual({ nacht: 0, sonntag: 0, feiertag: 0, samstag: 4 });
  });
});

describe("D-1b: abgeschlossene Altmonate rechnen mit ihrem Rechenstand — nichts kommt dazu", () => {
  it("Rechenstand der Wanduhr (Altabschluss ohne eingefrorene Zuschläge): nur der erste Abschnitt wie bisher", () => {
    expect(addiere(SA, GET, RECHEN_STAND_WANDUHR)).toEqual({ nacht: 0, sonntag: 0, feiertag: 0, samstag: 4 });
  });
});
