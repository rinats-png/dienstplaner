/* ==========================================================================
   P38-W01 — RO-1 / RO-2 (§ 99 BetrVG Versetzung bei Rotationen)

   Prüft:
     1. Exakte Monatsgrenze nach BGB §§ 187 Abs. 2 S. 1, 188 Abs. 2–3
        (§ 95 Abs. 3 S. 1 BetrVG): Monatsanfang, Monatsmitte, Jahreswechsel,
        Monatsende inkl. Februar (28 Tage), Schaltjahr 2028 (29 Tage),
        Jahr 0000/0099-0100 (kein Date.UTC-2-Stellen-Sprung) und ungültige
        oder fehlende Eingaben.
     2. `rotationVersetzungPruefen` für `zugehoerigkeit` (offen, befristet,
        ungültiges/invertiertes `bis`), `einsatz` (<= / > 1 Mon.), `ziel`
        und ungültige / umgekehrte Daten.
     3. `rotationVersetzungen`: deterministische Sortierung (von, id) und
        Ausschluss fehlgeformter Einträge ohne gültige IDs.
     4. `rotationMitbestimmungVorlage`: PII-Freiheit, sichere Behandlung von
        `null`-Optionen / ungültigen `einheitId` (`"ALLE"`, `":"`) / `bis: ""` /
        langem `einheitName` (>80 Zeichen) und direkte Kompatibilität mit
        `vorgangErstellen` (`mitbestimmung-workflow.mjs`).
     5. SSR-Ausgabe von `RotationPflege`: § 99 BetrVG-Statushinweis sowohl
        für befristeten Einsatz > 1 Monat als auch für Wechsel der Zugehörigkeit.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  einsatzUeberschreitetEinenMonat,
  rotationMitbestimmungVorlage,
  rotationVersetzungPruefen,
  rotationVersetzungen,
} from "../server/lib/modul-rotation.mjs";
import { vorgangErstellen, pruefeWorkflowVerlauf } from "../server/lib/mitbestimmung-workflow.mjs";
import { RotationPflege } from "../src/module/rotation-pflege.js";

describe("P38-W01: RO-1 / RO-2 (§ 99 BetrVG Versetzung bei Rotationen)", () => {
  it("berechnet die Einmonatsgrenze exakt nach BGB §§ 187 Abs. 2, 188 Abs. 2–3", () => {
    // Monatsanfang (d === 1): letzter Tag desselben Monats
    expect(einsatzUeberschreitetEinenMonat("2026-03-01", "2026-03-31")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat("2026-03-01", "2026-04-01")).toBe(true);
    expect(einsatzUeberschreitetEinenMonat("2026-02-01", "2026-02-28")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat("2026-02-01", "2026-03-01")).toBe(true);
    expect(einsatzUeberschreitetEinenMonat("2028-02-01", "2028-02-29")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat("2028-02-01", "2028-03-01")).toBe(true);

    // Monatsmitte (d > 1, d <= tageImZielMonat): (ny, nm, d - 1)
    expect(einsatzUeberschreitetEinenMonat("2026-03-15", "2026-04-14")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat("2026-03-15", "2026-04-15")).toBe(true);
    expect(einsatzUeberschreitetEinenMonat("2026-03-15", "2026-03-15")).toBe(false);

    // Jahreswechsel
    expect(einsatzUeberschreitetEinenMonat("2026-12-15", "2027-01-14")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat("2026-12-15", "2027-01-15")).toBe(true);
    expect(einsatzUeberschreitetEinenMonat("2026-12-01", "2026-12-31")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat("2026-12-01", "2027-01-01")).toBe(true);
    expect(einsatzUeberschreitetEinenMonat("2026-12-31", "2027-01-30")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat("2026-12-31", "2027-01-31")).toBe(true);

    // § 188 Abs. 3 BGB: fehlender Kalendertag im Folgemonat & Grenzdaten
    expect(einsatzUeberschreitetEinenMonat("2026-01-31", "2026-02-28")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat("2026-01-31", "2026-03-01")).toBe(true);
    expect(einsatzUeberschreitetEinenMonat("2026-01-30", "2026-02-28")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat("2026-01-30", "2026-03-01")).toBe(true);
    expect(einsatzUeberschreitetEinenMonat("2026-01-29", "2026-02-28")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat("2026-01-29", "2026-03-01")).toBe(true);
    expect(einsatzUeberschreitetEinenMonat("2026-01-28", "2026-02-27")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat("2026-01-28", "2026-02-28")).toBe(true);
    expect(einsatzUeberschreitetEinenMonat("2028-01-31", "2028-02-29")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat("2028-01-31", "2028-03-01")).toBe(true);
    expect(einsatzUeberschreitetEinenMonat("2028-01-30", "2028-02-29")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat("2028-01-30", "2028-03-01")).toBe(true);
    expect(einsatzUeberschreitetEinenMonat("2028-01-29", "2028-02-28")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat("2028-01-29", "2028-03-01")).toBe(true);
    expect(einsatzUeberschreitetEinenMonat("2026-02-28", "2026-03-27")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat("2026-02-28", "2026-03-28")).toBe(true);
    expect(einsatzUeberschreitetEinenMonat("2028-02-29", "2028-03-28")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat("2028-02-29", "2028-03-29")).toBe(true);
    expect(einsatzUeberschreitetEinenMonat("2026-03-31", "2026-04-30")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat("2026-03-31", "2026-05-01")).toBe(true);
    expect(einsatzUeberschreitetEinenMonat("2026-07-31", "2026-08-30")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat("2026-07-31", "2026-08-31")).toBe(true);

    // Jahre 0000..0099 (kein Date.UTC-Mapping auf 1900..1999)
    expect(einsatzUeberschreitetEinenMonat("0000-02-01", "0000-02-29")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat("0000-02-01", "0000-03-01")).toBe(true);

    // Ungültige, umgekehrte oder fehlende Daten: fail-safe false
    expect(einsatzUeberschreitetEinenMonat("2026-04-15", "2026-03-15")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat("2026-02-30", "2026-04-01")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat("", "2026-04-01")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat(/** @type {any} */ (null), "2026-04-01")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat("2026-04-01", /** @type {any} */ (undefined))).toBe(false);
    expect(einsatzUeberschreitetEinenMonat(/** @type {any} */ (12345), "2026-04-01")).toBe(false);
  });

  it("bewertet zugehoerigkeit (offen/befristet/ungültig), einsatz, ziel und Grenzjahre korrekt", () => {
    const dauerhaft = rotationVersetzungPruefen({ id: "r1", personId: "p1", art: "zugehoerigkeit", einheitId: "e2", von: "2027-01-01" });
    expect(dauerhaft.versetzungRelevant).toBe(true);
    expect(dauerhaft.grund).toBe("dauerhafter_wechsel");
    expect(dauerhaft.paragraph).toBe("§ 99 BetrVG");
    expect(dauerhaft.dauerTage).toBeNull();
    expect(dauerhaft.hinweis).toContain("Dauerhafter Wechsel");
    expect(Object.isFrozen(dauerhaft)).toBe(true);

    const zugBefristet = rotationVersetzungPruefen({ id: "r1b", personId: "p1", art: "zugehoerigkeit", einheitId: "e2", von: "2027-01-01", bis: "2027-01-05" });
    expect(zugBefristet.versetzungRelevant).toBe(true);
    expect(zugBefristet.dauerTage).toBe(5);
    expect(zugBefristet.hinweis).toContain("befristet");
    expect(zugBefristet.hinweis).not.toContain("Dauerhafter");

    expect(rotationVersetzungPruefen({ art: "zugehoerigkeit", von: "2026-05-01", bis: "2026-04-01" }).versetzungRelevant).toBe(false);
    expect(rotationVersetzungPruefen({ art: "zugehoerigkeit", von: "2026-05-01", bis: "ungueltig" }).versetzungRelevant).toBe(false);
    expect(rotationVersetzungPruefen({ art: "zugehoerigkeit", von: "2026-05-01", bis: {} }).versetzungRelevant).toBe(false);
    expect(rotationVersetzungPruefen({ art: "zugehoerigkeit", von: "2026-05-01", bis: "" }).versetzungRelevant).toBe(true);

    const jahrSprung = rotationVersetzungPruefen({ art: "einsatz", von: "0099-12-31", bis: "0100-01-01" });
    expect(jahrSprung.dauerTage).toBe(2);
    expect(jahrSprung.versetzungRelevant).toBe(false);

    const kurz = rotationVersetzungPruefen({ id: "r2", personId: "p1", art: "einsatz", einheitId: "e2", von: "2026-03-15", bis: "2026-04-14" });
    expect(kurz.versetzungRelevant).toBe(false);
    expect(kurz.grund).toBeNull();
    expect(kurz.paragraph).toBeNull();
    expect(kurz.dauerTage).toBe(31);
    expect(kurz.hinweis).toBeNull();

    const lang = rotationVersetzungPruefen({ id: "r3", personId: "p1", art: "einsatz", einheitId: "e2", von: "2026-03-15", bis: "2026-04-15" });
    expect(lang.versetzungRelevant).toBe(true);
    expect(lang.grund).toBe("dauer_ueber_ein_monat");
    expect(lang.paragraph).toBe("§ 99 BetrVG");
    expect(lang.dauerTage).toBe(32);
    expect(lang.hinweis).toContain("§ 99 BetrVG");

    const ziel = rotationVersetzungPruefen({ id: "r4", personId: "p1", art: "ziel", einheitId: "e2", von: "2026-01-01", pflicht: true });
    expect(ziel.versetzungRelevant).toBe(false);
    expect(ziel.dauerTage).toBeNull();

    expect(rotationVersetzungPruefen(null).versetzungRelevant).toBe(false);
    expect(rotationVersetzungPruefen({ art: "einsatz", von: "2026-05-01", bis: "2026-04-01" }).versetzungRelevant).toBe(false);
    expect(rotationVersetzungPruefen({ art: "zugehoerigkeit", von: "ungueltig" }).versetzungRelevant).toBe(false);
  });

  it("sortiert rotationVersetzungen deterministisch und filtert fehlgeformte Einträge", () => {
    const w = {
      "rot-b|2027-02-01": { id: "rot-b", personId: "p1", art: "zugehoerigkeit", einheitId: "e2", von: "2027-02-01" },
      "rot-kurz|2026-12-01": { id: "rot-kurz", personId: "p1", art: "einsatz", einheitId: "e2", von: "2026-12-01", bis: "2026-12-31" },
      "rot-c|2026-12-15": { id: "rot-c", personId: "p2", art: "einsatz", einheitId: "e3", von: "2026-12-15", bis: "2027-01-15" },
      "rot-a|2026-12-15": { id: "rot-a", personId: "p3", art: "zugehoerigkeit", einheitId: "e2", von: "2026-12-15", bis: "" },
      "rot-ziel|2026-11-01": { id: "rot-ziel", personId: "p1", art: "ziel", einheitId: "e2", von: "2026-11-01", pflicht: true },
      "rot-kaputt-1|2026-12-01": { art: "zugehoerigkeit", von: "2026-12-01" },
      "rot-kaputt-2|2026-12-01": { id: "k2", personId: "", art: "zugehoerigkeit", einheitId: "e2", von: "2026-12-01" },
      "rot-kaputt-3|2026-12-01": { id: {}, personId: "p1", art: "zugehoerigkeit", einheitId: "e2", von: "2026-12-01" },
    };
    const liste = rotationVersetzungen(w);
    expect(liste.map((x) => x.id)).toEqual(["rot-a", "rot-c", "rot-b"]);
    expect(liste[0].bis).toBeNull();
    expect(liste.every((x) => Object.isFrozen(x) && x.pruefung.versetzungRelevant)).toBe(true);
  });

  it("erzeugt eine PII-freie Vorlage kompatibel mit mitbestimmung-workflow.mjs", () => {
    const kurz = { id: "r-kurz", personId: "GEHEIM_PERSON_ID_99", art: "einsatz", einheitId: "e-intensiv", von: "2026-03-01", bis: "2026-03-31" };
    expect(rotationMitbestimmungVorlage(kurz, { einheitName: "Intensiv" })).toBeNull();

    // Ungültige einheitId für Geltungsbereich-Vertrag
    expect(rotationMitbestimmungVorlage({ id: "r1", personId: "p1", art: "zugehoerigkeit", einheitId: "ALLE", von: "2027-01-01" })).toBeNull();
    expect(rotationMitbestimmungVorlage({ id: "r1", personId: "p1", art: "zugehoerigkeit", einheitId: "a:b", von: "2027-01-01" })).toBeNull();
    expect(rotationMitbestimmungVorlage({ id: "r1", personId: "p1", art: "zugehoerigkeit", einheitId: "e1", von: "2027-01-01", bis: "2026-12-01" })).toBeNull();

    // null-Optionen, leeres bis, fehlender/langer einheitName
    const offenLeer = rotationMitbestimmungVorlage(
      { id: "r-offen", personId: "p1", art: "zugehoerigkeit", einheitId: " e-op ", von: "2027-01-01", bis: "" },
      null,
    );
    expect(offenLeer).not.toBeNull();
    expect(offenLeer.geltung).toBe("einheit:e-op");
    expect(offenLeer.bis).toBeNull();
    expect(offenLeer.beschreibung).toContain("ab 2027-01-01 (offen)");

    const langerName = "X".repeat(120);
    const gekuerzt = rotationMitbestimmungVorlage(
      { id: "r-langname", personId: "p1", art: "zugehoerigkeit", einheitId: "e-op", von: "2027-01-01", bis: "2027-01-10" },
      { einheitName: langerName },
    );
    expect(gekuerzt.titel).toContain("Befristeter Wechsel der Zugehörigkeit");
    expect(gekuerzt.titel).toContain(`${"X".repeat(80)} (e-op)`);
    expect(gekuerzt.titel).not.toContain("X".repeat(81));

    const eintrag = {
      id: "r-lang",
      personId: "GEHEIM_PERSON_ID_99",
      vorname: "Erika",
      nachname: "Mustermann",
      email: "erika@klinik.invalid",
      art: "einsatz",
      einheitId: "e-intensiv",
      von: "2026-12-15",
      bis: "2027-01-15",
    };
    const vorlage = rotationMitbestimmungVorlage(eintrag, { einheitName: "Station Intensiv" });
    expect(vorlage).not.toBeNull();
    expect(Object.isFrozen(vorlage)).toBe(true);
    expect(vorlage.gegenstand).toBe("vereinbarung");
    expect(vorlage.rechtsgrundlage).toBe("§ 99 BetrVG");
    expect(vorlage.geltung).toBe("einheit:e-intensiv");
    expect(vorlage.genehmigtDurchZeitablauf).toBe(false);
    expect(vorlage.rotationId).toBe("r-lang");

    const serial = JSON.stringify(vorlage);
    expect(serial).not.toMatch(/GEHEIM_PERSON_ID_99|Erika|Mustermann|erika@klinik\.invalid/i);

    const erg = vorgangErstellen(
      {
        id: "mb-rot-1",
        gegenstand: vorlage.gegenstand,
        titel: vorlage.titel,
        geltungsbereich: vorlage.geltung,
        snapshot: vorlage,
        am: "2026-12-26",
        fristBis: "2027-01-05",
        akteur: { rolle: "leitung", person: "lt-1", einheit: "ALLE" },
      },
      { aktiviert: true },
    );
    expect(erg.ok, JSON.stringify(erg)).toBe(true);
    expect(erg.vorgang.status).toBe("entwurf");
    expect(pruefeWorkflowVerlauf(erg.vorgang)).toEqual({ ok: true });
  });

  it("rendert § 99 BetrVG-Statushinweis in RotationPflege für Einsatz > 1 Monat und Zugehörigkeitswechsel", () => {
    const m = {
      einheiten: [
        { id: "e1", name: "Station A" },
        { id: "e2", name: "Station B" },
      ],
      personen: [
        { id: "p1", vorname: "Test", nachname: "Kraft", status: "aktiv" },
      ],
      rotationen: {
        "r-lang|2026-12-15": {
          id: "r-lang",
          personId: "p1",
          art: "einsatz",
          einheitId: "e2",
          von: "2026-12-15",
          bis: "2027-01-15",
        },
        "r-kurz|2026-12-01": {
          id: "r-kurz",
          personId: "p1",
          art: "einsatz",
          einheitId: "e2",
          von: "2026-12-01",
          bis: "2026-12-31",
        },
        "r-zug|2027-01-01": {
          id: "r-zug",
          personId: "p1",
          art: "zugehoerigkeit",
          einheitId: "e2",
          von: "2027-01-01",
        },
      },
    };
    const html = renderToStaticMarkup(h(RotationPflege, { m, heute: "2026-12-26", schreibe: () => {} }));
    expect(html).toContain("Einsatz überschreitet die Dauer von einem Monat — Versetzung nach § 99 BetrVG prüfen (Beteiligung des Betriebsrats).");
    expect((html.match(/Einsatz überschreitet die Dauer von einem Monat/g) || []).length).toBe(1);
    expect(html).toContain("Dauerhafter Wechsel der Zugehörigkeit — Versetzung nach § 99 BetrVG prüfen (Beteiligung des Betriebsrats).");
    expect((html.match(/Dauerhafter Wechsel der Zugehörigkeit/g) || []).length).toBe(1);
    expect(html).toContain("Rotation eintragen");
  });
});
