/* § 5 Abs. 2 ArbZG: Maske zur Hinterlegung in den Einstellungen (src/app/ruhezeit-abs2.jsx). */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { RuhezeitAbs2Karte } from "../src/app/ruhezeit-abs2.jsx";
import { aktionenStammdaten } from "../src/app/aktionen/stammdaten.js";
import { ABS2_BEREICHE, abs2Hinterlegung, ruhezeitAusnahmeZusammen } from "../server/lib/ruhezeit-ausnahme.mjs";
import { modulstandNachladen } from "../src/app/modulstand.js";

const betrieb = (einstellungen = {}) => ({ id: "m1", matrix: null, einstellungen,
  personen: [{ id: "p1", vorname: "Lea", nachname: "Leitung" }] });
const bild = (m, rolle = "leitung", extra = {}) => renderToStaticMarkup(h(RuhezeitAbs2Karte,
  { sitz: { rolle, person: { id: "p1", rolle, bereich: "ALLE" }, mandant: m, ...extra }, akt: {} }));
const eintrag = { bereich: "gaststaette", nachweis: "Hotel", am: "2026-12-12T10:00:00.000Z", von: "p1" };

describe("Maske § 5 Abs. 2 ArbZG", () => {
  it("nur mit org.edit sichtbar", () => {
    expect(bild(betrieb())).toContain("§ 5 Abs. 2 ArbZG");
    for (const rolle of ["planer", "subplaner", "mitarbeiter", "betriebsrat", "betreiber"])
      expect(bild(betrieb(), rolle), rolle).toBe("");
  });

  it("genau die Bereiche des Moduls; keine Fristwahl mehr (beide Zeiträume gelten)", () => {
    const werte = [...bild(betrieb()).matchAll(/<option value="([^"]*)"/g)].map((t) => t[1]);
    expect(werte).toEqual(["", ...Object.keys(ABS2_BEREICHE)]);
    expect(bild(betrieb())).not.toContain("Ausgleichsfrist");
  });

  it("nennt Voraussetzungen und Wirkung", () => {
    const html = bild(betrieb());
    for (const t of ["höchstens 1 Stunde", "mindestens 12 Stunden", "Kalendermonats", "vier Wochen", "28 Kalendertage",
      "jeder Ausgleich zählt nur einmal", "ersetzt keine gesetzliche Voraussetzung", "Ohne Ausgleich im Plan bleibt die Sperre.",
      "erfüllt, geplant, offen oder versäumt", "Die Selbstplanung kennt die Ausnahme nicht."])
      expect(html.replace(/<!-- -->/g, ""), t).toContain(t);
    expect(html).not.toContain("Zurücknehmen");
  });

  it("zeigt wer und wann und bietet das Zurücknehmen", () => {
    const html = bild(betrieb({ ruhezeitAusnahmeAbs2: eintrag })).replace(/<!-- -->/g, "");
    expect(html).toContain("von Lea Leitung");
    expect(html).toContain("12.2026");
    expect(html).toContain("Zurücknehmen");
  });

  it("vor der Antwort des Servers: keine erfundene Angabe zu wer und wann", () => {
    const { am, von, ...offen } = eintrag;
    const html = bild(betrieb({ ruhezeitAusnahmeAbs2: offen }));
    expect(html).toContain("Wird übernommen");
    expect(html).not.toContain("Eingetragen am");
  });

  it("Aktion und Server: eintragen mit Wer/Wann vom Server, zurücknehmen entfernt", () => {
    let m = betrieb();
    const akt = aktionenStammdaten({ mUpd: (fn) => { m = fn(m); } });
    const sitzung = { person: "p1" };
    const schreiben = (alt) => ruhezeitAusnahmeZusammen(alt, m, sitzung, () => true, "leitung", new Date(eintrag.am)).mandant;

    akt.setzeRuhezeitAbs2({ bereich: "gaststaette", frist: "vierWochen", nachweis: "Hotel" });
    const gespeichert = schreiben(betrieb());
    expect(gespeichert.einstellungen.ruhezeitAusnahmeAbs2).toEqual(eintrag);
    expect(abs2Hinterlegung(gespeichert.einstellungen).gueltig).toBe(true);

    m = gespeichert;
    akt.setzeRuhezeitAbs2(null);
    expect("ruhezeitAusnahmeAbs2" in schreiben(gespeichert).einstellungen).toBe(false);
  });

  it("lädt nach dem Speichern Wer/Wann nach, sonst bliebe die Planung gesperrt", () => {
    const stand = (a) => ({ mandanten: [betrieb(a === undefined ? {} : { ruhezeitAusnahmeAbs2: a })] });
    expect(modulstandNachladen(stand({ bereich: "gaststaette", nachweis: "Hotel" }))).toBe(true);
    expect(modulstandNachladen(stand(eintrag))).toBe(false);
    expect(modulstandNachladen(stand(null))).toBe(false);
    expect(modulstandNachladen(stand(undefined))).toBe(false);
  });

  it("hängt in den Einstellungen", () => {
    const q = readFileSync(new URL("../src/ansichten/einstellungen.jsx", import.meta.url), "utf8");
    expect(q).toContain("<RuhezeitAbs2Karte sitz={sitz} akt={akt} />");
  });
});
