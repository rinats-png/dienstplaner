/* ==========================================================================
   W21-I — Kontimodelle: Gruppen den Personen zuordnen (zweiter Schritt nach „Schichtmodell anlegen“)

   kontiGruppenZuordnen (src/module/kontimodelle-uebernehmen.js) überführt Schichtgruppen mit Stufenversatz in die
   reguläre Schichtmodell-Zuordnung: je Person eine Zuordnung mit dem Versatz ihrer Gruppe, nie rückwirkend, ohne stille
   Auflösung von Überschneidungen; geprüft wie am Server (entwurfPruefen). Die Tage rechnen am Ende wie kontiSchichtfolge.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { kontiGruppenZuordnen, kontiAlsSchichtmodell, gruppenVersatz, KontiGruppenZuordnung } from "../src/module/kontimodelle-uebernehmen.js";
import { kontiSchichtfolge } from "../server/lib/modul-kontimodelle.mjs";
import { ZUORDNUNG_FELD, MODELLE_FELD, BETRIEB_MODELL } from "../server/lib/schichtzuordnung.mjs";
import { branchenbestand, schalterAn } from "./hilfen/branchenbetrieb.mjs";

const HEUTE = "2026-12-01";
const VOLL = { tage: ["F", "F", "-", "-"], gruppen: 2, versatzTage: 2 };
const betrieb = () => {
  const g = branchenbestand({ pakete: ["industrie"], branchenmodule: schalterAn("kontimodelle") });
  const m = g.mandanten[0];
  const r = kontiAlsSchichtmodell(m, VOLL, "Kontischicht Test", HEUTE, () => 0.5);
  return { m: { ...m, [MODELLE_FELD]: r.liste }, modell: r.neu };
};

describe("Gruppen den Personen zuordnen", () => {
  it("setzt je Person den Versatz ihrer Gruppe, gültig ab dem gewählten Tag, mit Fortsetzung des Betriebsmodells davor", () => {
    const { m, modell } = betrieb();
    const [a, b] = m.personen.map((p) => p.id);
    const r = kontiGruppenZuordnen(m, modell, VOLL, [[a], [b]], "2026-12-07", HEUTE, () => 0.3);
    expect("fehler" in r).toBe(false);
    expect(r.zahl).toBe(2);
    const v = gruppenVersatz(VOLL);
    for (const [i, pid] of [a, b].entries()) {
      const liste = r.aenderungen.find((x) => x.pid === pid).liste;
      expect(liste[0]).toMatchObject({ modellId: BETRIEB_MODELL, gueltigAb: null, gueltigBis: "2026-12-06" });
      expect(liste[1]).toMatchObject({ modellId: modell.id, gueltigAb: "2026-12-07", gueltigBis: null, versatz: v[i] });
    }
    expect(m.personen[0][ZUORDNUNG_FELD]).toBeUndefined();   // der Eingang bleibt unverändert
  });

  it("Gruppe 2 liegt am ersten Tag dort, wo kontiSchichtfolge sie rechnet", () => {
    const folge = kontiSchichtfolge(VOLL, 1);
    const v = gruppenVersatz(VOLL);
    folge.forEach((f, g) => expect(f[0]).toBe(VOLL.tage[v[g]]));
  });

  it("nie rückwirkend: Beginn heute oder früher, ungültiges Datum → Absage, nichts geändert", () => {
    const { m, modell } = betrieb();
    const a = m.personen[0].id;
    for (const ab of [HEUTE, "2026-11-30", "", "2026-13-40x", undefined])
      expect(kontiGruppenZuordnen(m, modell, VOLL, [[a], []], ab, HEUTE)).toEqual({ fehler: expect.stringMatching(/frühestens morgen/) });
    expect("fehler" in kontiGruppenZuordnen(m, modell, VOLL, [[a], []], "2026-12-02", HEUTE)).toBe(false);
  });

  it("eine Person nur in einer Gruppe, unbekannte Person, leere Auswahl, unbekanntes Modell", () => {
    const { m, modell } = betrieb();
    const a = m.personen[0].id;
    expect(kontiGruppenZuordnen(m, modell, VOLL, [[a], [a]], "2026-12-07", HEUTE).fehler).toMatch(/nur in einer Gruppe/);
    expect(kontiGruppenZuordnen(m, modell, VOLL, [["gibt-es-nicht"], []], "2026-12-07", HEUTE).fehler).toMatch(/gibt es nicht/);
    expect(kontiGruppenZuordnen(m, modell, VOLL, [[], []], "2026-12-07", HEUTE).fehler).toMatch(/mindestens eine Person/);
    expect(kontiGruppenZuordnen(m, { id: "sm-fehlt" }, VOLL, [[a], []], "2026-12-07", HEUTE).fehler).toMatch(/nicht gespeichert/);
  });

  it("Überschneidung mit einer bestehenden offenen Zuordnung wird nicht still aufgelöst, sondern abgewiesen", () => {
    const { m, modell } = betrieb();
    const a = m.personen[0].id;
    const mit = { ...m, personen: m.personen.map((p) => (p.id === a ? { ...p, [ZUORDNUNG_FELD]:
      [{ id: "sz-alt", modellId: modell.id, gueltigAb: "2026-11-01", gueltigBis: null, versatz: 0 }] } : p)) };
    const r = kontiGruppenZuordnen(mit, modell, VOLL, [[a], []], "2026-12-07", HEUTE);
    expect(r.fehler).toMatch(/Es wurde nichts geändert/);
  });

  it("Oberfläche: je Gruppe eine Auswahl, Beginn frühestens morgen, ohne Farb- und Formliterale", () => {
    const { m } = betrieb();
    const html = renderToStaticMarkup(h(KontiGruppenZuordnung, { k: { m: { ...m }, heute: HEUTE, akt: {} },
      angelegt: { id: "sm-x", gruppen: 2, versatzTage: 2 }, onFertig: () => {} }));
    expect(html).toContain("Gruppe 1");
    expect(html).toContain("Gruppe 2");
    expect(html).toContain('min="2026-12-02"');
    expect(html).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|border-radius:\s*\d/i);
  });
});
