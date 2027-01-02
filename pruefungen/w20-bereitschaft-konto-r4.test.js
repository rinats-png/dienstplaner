/* ==========================================================================
   W20-A2 — Bereitschaftsdienst: kontoModus (aus | arbeitszeit | faktor, E-3-Grundlage),
   Ist/Stundenkonto/Teilzeit-Soll/Monatsabschluss, R4 Ruhezeit nach Inanspruchnahme,
   Prüfansicht-Filter und saubere BranchenModule-Darstellung.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BRANCHENMODULE, pruefeModulEinstellung, modulParameter, betrieblicheGrenzeStand } from "../server/lib/branchenmodule.mjs";
import {
  bereitschaftKontoModus, bereitschaftKontoTage, bereitschaftTagesMinuten, bereitschaftRuheBefunde,
  bereitschaftPruefFilter, KONTO_MODI,
} from "../server/lib/modul-bereitschaftsdienst.mjs";
import { istStunden, istZeitraum, sollStunden, stundenkonto, kontoPrognose } from "../server/lib/engine/plan.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { istEinfrieren } from "../server/lib/isteinfrieren.mjs";
import { BranchenModule } from "../src/module/kern.jsx";
import { Pruefung } from "../src/ansichten/pruefung.jsx";
import { branchenbestand } from "./hilfen/branchenbetrieb.mjs";

const STUFEN = [
  { id: "B", name: "Stufe B", art: "bereitschaft", faktor: 0.25, quelle: "Tarif X" },
  { id: "R", name: "Ruf", art: "rufbereitschaft", faktor: 0.125, quelle: "Tarif X" },
  { id: "O", name: "ohne Tarifwert", art: "bereitschaft", faktor: null },
];
const DIENST = (extra = {}) => ({ stufe: "B", beginn: "16:00", ende: "08:00", ...extra });
const BV_KONTO = { art: "betriebsvereinbarung", bezeichnung: "BV Bereitschaftskonto", fundstelle: "Nr. 3.1", gueltigVon: "2026-01-01" };

function betrieb({ an = true, kontoModus = "aus", kontoGrundlage = BV_KONTO, ruhezeit = 0, bereitschaft = {}, stufen = STUFEN, personenMod = null } = {}) {
  const parameter = { kontoModus, ...(ruhezeit ? { ruhezeitNachEinsatzStunden: ruhezeit } : {}) };
  const grundlagen = kontoModus !== "aus" && kontoGrundlage ? { kontoModus: kontoGrundlage } : undefined;
  const modul = an ? { bereitschaftsdienst: { an: true, parameter, ...(grundlagen ? { grundlagen } : {}) } } : {};
  const m = branchenbestand({ pakete: ["klinik"], branchenmodule: modul }).mandanten[0];
  m.dienstarten = [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00" }];
  m.qualifikationen = [];
  m.personen = m.personen.map((p) => {
    const basis = { qualifikationen: [], ...p };
    return personenMod ? personenMod(basis) : basis;
  });
  m.bereitschaftStufen = stufen;
  m.bereitschaft = bereitschaft;
  m.einstellungen = { ...m.einstellungen, kontobeginn: "2026-11-01" };
  return m;
}
const a1 = (m) => m.personen.find((p) => p.id === "a1");

describe("Parameter kontoModus und E-3-Grundlagenpflicht", () => {
  it("Registry definiert kontoModus (Vorgabe aus, E-3-Grundlage) und ruhezeitNachEinsatzStunden (Vorgabe 0)", () => {
    const mod = BRANCHENMODULE.find((x) => x.id === "bereitschaftsdienst");
    expect(mod.parameter.kontoModus).toMatchObject({ typ: "auswahl", standard: "aus", werte: [...KONTO_MODI], vorlaeufig: true });
    expect(mod.parameter.kontoModus.grundlage).toMatchObject({ bezeichnung: expect.any(String) });
    expect(mod.parameter.ruhezeitNachEinsatzStunden).toMatchObject({ typ: "zahl", standard: 0, min: 0, max: 24, vorlaeufig: true });
    expect(modulParameter(betrieb(), "bereitschaftsdienst").kontoModus).toBe("aus");
  });

  it("Schreibprüfung: Abweichung von aus nur mit gültiger E-3-Grundlage", () => {
    expect(pruefeModulEinstellung("bereitschaftsdienst", { an: true, parameter: { kontoModus: "aus" } })).toBeNull();
    expect(pruefeModulEinstellung("bereitschaftsdienst", { an: true, parameter: { kontoModus: "arbeitszeit" } })).toMatch(/Grundlage/);
    expect(pruefeModulEinstellung("bereitschaftsdienst", { an: true, parameter: { kontoModus: "faktor" } })).toMatch(/Grundlage/);
    expect(pruefeModulEinstellung("bereitschaftsdienst", { an: true, parameter: { kontoModus: "arbeitszeit" }, grundlagen: { kontoModus: BV_KONTO } })).toBeNull();
    expect(pruefeModulEinstellung("bereitschaftsdienst", { an: true, parameter: { kontoModus: "unbekannt" }, grundlagen: { kontoModus: BV_KONTO } })).toMatch(/erlaubt/);
  });

  it("BranchenModule rendert kontoModus als E-3-Auswahlmaske statt als Stundenfeld (0 Inline-Stil-Literale, fail-closed)", () => {
    const m = betrieb({ kontoModus: "arbeitszeit" });
    const html = renderToStaticMarkup(h(BranchenModule, { sitz: { mandant: m, person: { id: "l1", rolle: "leitung" } }, akt: {}, darf: () => true }));
    expect(html).not.toContain("grenze-bereitschaftsdienst-kontoModus-wert");
    expect(html).toContain("auswahl-bereitschaftsdienst-kontoModus-wert");
    expect(html).toContain("Anrechnung der Bereitschaft im Stundenkonto");
    for (const v of ['value="aus"', 'value="arbeitszeit"', 'value="faktor"']) expect(html, v).toContain(v);
    for (const label of ["Art der Grundlage", "Bezeichnung", "Fundstelle", "Gültig ab", "Gültig bis", "Auswahl speichern"])
      expect(html, label).toContain(label);
    expect(html).toContain("BV Bereitschaftskonto");
    expect(html).toContain("Auf Vorgabe zurücksetzen");

    // Vorgabe „aus“: keine E-3-Grundlagenfelder eingeblendet
    const htmlAus = renderToStaticMarkup(h(BranchenModule, { sitz: { mandant: betrieb({ kontoModus: "aus" }), person: { id: "l1", rolle: "leitung" } }, akt: {}, darf: () => true }));
    const abschnittAus = htmlAus.slice(htmlAus.indexOf("Anrechnung der Bereitschaft im Stundenkonto"));
    const endeAus = abschnittAus.indexOf("</section>");
    expect(abschnittAus.slice(0, endeAus)).toContain("Vorgabe „aus“");
    expect(abschnittAus.slice(0, endeAus)).not.toContain("Art der Grundlage");

    // Ohne Grundlage: ehrlicher Hinweis „ohne gültige Grundlage“, Speichern gesperrt
    const htmlOhneG = renderToStaticMarkup(h(BranchenModule, { sitz: { mandant: betrieb({ kontoModus: "faktor", kontoGrundlage: null }), person: { id: "l1", rolle: "leitung" } }, akt: {}, darf: () => true }));
    const abschnittOhneG = htmlOhneG.slice(htmlOhneG.indexOf("Anrechnung der Bereitschaft im Stundenkonto"));
    expect(abschnittOhneG.slice(0, abschnittOhneG.indexOf("</section>"))).toContain("ohne gültige Grundlage");
    expect(abschnittOhneG.slice(0, abschnittOhneG.indexOf("</section>"))).toContain("disabled=\"\"");

    // Ohne org.edit (nur lesend): keine Auswahl- oder Grundlagenfelder
    const htmlLesen = renderToStaticMarkup(h(BranchenModule, { sitz: { mandant: m, person: { id: "p1", rolle: "planer" } }, akt: {}, darf: (r) => r !== "org.edit" }));
    const abschnittLesen = htmlLesen.slice(htmlLesen.indexOf("Anrechnung der Bereitschaft im Stundenkonto"));
    expect(abschnittLesen.slice(0, abschnittLesen.indexOf("</section>"))).toContain("BV Bereitschaftskonto");
    expect(abschnittLesen.slice(0, abschnittLesen.indexOf("</section>"))).not.toContain("auswahl-bereitschaftsdienst-kontoModus-wert");
  });
});

describe("bereitschaftTagesMinuten und bereitschaftKontoTage", () => {
  it("Mitternachtsteilung für arbeitszeit und faktor inkl. Inanspruchnahme", () => {
    const e = DIENST({ inanspruchnahmen: [{ von: "02:00", bis: "04:00" }] }); // 16:00–08:00, Einsatz 02:00–04:00
    const arb = bereitschaftTagesMinuten("2026-11-30", e, STUFEN[0], "arbeitszeit");
    expect(arb.get("2026-11-30")).toBe(480);
    expect(arb.get("2026-12-01")).toBe(480);

    const fak = bereitschaftTagesMinuten("2026-11-30", e, STUFEN[0], "faktor");
    // 30.11.: 8 h * 0.25 = 120 min; 01.12.: (2 h + 4 h) * 0.25 + 2 h * 1 = 90 + 120 = 210 min
    expect(fak.get("2026-11-30")).toBe(120);
    expect(fak.get("2026-12-01")).toBe(210);
  });

  it("Rufbereitschaft zählt unter arbeitszeit nur vereinigte Inanspruchnahmen", () => {
    const e = DIENST({ stufe: "R", inanspruchnahmen: [{ von: "23:00", bis: "01:00" }, { von: "00:00", bis: "02:00" }] });
    const arb = bereitschaftTagesMinuten("2026-11-07", e, STUFEN[1], "arbeitszeit");
    expect(arb.get("2026-11-07")).toBe(60);   // 23:00–24:00
    expect(arb.get("2026-11-08")).toBe(120);  // 00:00–02:00
  });

  it("ohne wirksame E-3-Grundlage wirkt kontoModus nicht (fail-closed, ohneGrundlage gezählt)", () => {
    const mOhne = betrieb({ kontoModus: "arbeitszeit", kontoGrundlage: null, bereitschaft: { "a1|2026-11-07": DIENST() } });
    expect(bereitschaftKontoModus(mOhne)).toBe("arbeitszeit");
    expect(betrieblicheGrenzeStand(mOhne, "bereitschaftsdienst", "kontoModus", "2026-11-07").zustand).toBe("ohneGrundlage");
    const r = bereitschaftKontoTage(mOhne, "a1", "2026-11-01", "2026-11-30");
    expect(r.tage).toEqual({});
    expect(r.ohneGrundlage).toBeGreaterThan(0);

    const mSpaeter = betrieb({ kontoModus: "arbeitszeit", kontoGrundlage: { ...BV_KONTO, gueltigVon: "2026-11-08" }, bereitschaft: { "a1|2026-11-07": DIENST() } });
    const r2 = bereitschaftKontoTage(mSpaeter, "a1", "2026-11-01", "2026-11-30");
    // 07.11. liegt vor gueltigVon (480 min nicht angerechnet), 08.11. (00:00–08:00) ist wirksam (480 min)
    expect(r2.tage).toEqual({ "2026-11-08": 480 });
    expect(r2.ohneGrundlage).toBe(1);
  });

  it("Stufe ohne Tarifwert unter faktor zählt 0 Minuten und markiert ungeklaert", () => {
    const m = betrieb({ kontoModus: "faktor", bereitschaft: { "a1|2026-11-07": DIENST({ stufe: "O" }) } });
    const r = bereitschaftKontoTage(m, "a1", "2026-11-01", "2026-11-30");
    expect(r.tage).toEqual({});
    expect(r.ungeklaert).toBe(1);
  });
});

describe("Ist, Stundenkonto, Teilzeit-Soll und Monatsabschluss", () => {
  it("kontoModus aus: byte-gleich wie ohne Bereitschaft", () => {
    mitTagesdatum("2026-11-30", () => {
      const leer = betrieb({ kontoModus: "aus", bereitschaft: {} });
      const mit = betrieb({ kontoModus: "aus", bereitschaft: { "a1|2026-11-07": DIENST() } });
      expect(istStunden(mit, a1(mit), "2026-11").gesamt).toBe(istStunden(leer, a1(leer), "2026-11").gesamt);
      expect(istStunden(mit, a1(mit), "2026-11")).not.toHaveProperty("bereitschaftKonto");
      expect(istZeitraum(mit, a1(mit), "2026-11-01", "2026-11-15")).toBe(istZeitraum(leer, a1(leer), "2026-11-01", "2026-11-15"));
      expect(stundenkonto(mit, a1(mit), "2026-11")).toBe(stundenkonto(leer, a1(leer), "2026-11"));
    });
  });

  it("kontoModus arbeitszeit und faktor fließen in istStunden, istZeitraum und stundenkonto (auch Teilzeit)", () => {
    mitTagesdatum("2026-11-30", () => {
      const tz = (p) => (p.id === "a1" ? { ...p, wochenstunden: 20 } : p);
      const basis = betrieb({ kontoModus: "aus", bereitschaft: {}, personenMod: tz });
      const bIst = istStunden(basis, a1(basis), "2026-11");
      const bSoll = sollStunden(basis, a1(basis), "2026-11");
      const bKto = stundenkonto(basis, a1(basis), "2026-11");

      const mArb = betrieb({ kontoModus: "arbeitszeit", bereitschaft: { "a1|2026-11-07": DIENST() }, personenMod: tz });
      expect(istStunden(mArb, a1(mArb), "2026-11")).toMatchObject({
        gesamt: bIst.gesamt + 16, geleistet: bIst.geleistet + 16, bereitschaftKonto: 16, bereitschaftKontoModus: "arbeitszeit",
      });
      expect(sollStunden(mArb, a1(mArb), "2026-11")).toBe(bSoll);   // Teilzeit-Soll bleibt unverändert
      expect(stundenkonto(mArb, a1(mArb), "2026-11")).toBe(Math.round((bKto + 16) * 10) / 10);
      expect(kontoPrognose(mArb, a1(mArb), "2026-11")).toBe(Math.round((bKto + 16) * 10) / 10);

      const mFak = betrieb({
        kontoModus: "faktor",
        bereitschaft: { "a1|2026-11-07": DIENST({ inanspruchnahmen: [{ von: "02:00", bis: "04:00" }] }) },
        personenMod: tz,
      });
      // 14 h * 0.25 + 2 h * 1 = 5.5 h
      expect(istStunden(mFak, a1(mFak), "2026-11")).toMatchObject({
        gesamt: Math.round((bIst.gesamt + 5.5) * 100) / 100, bereitschaftKonto: 5.5, bereitschaftKontoModus: "faktor",
      });
      expect(istZeitraum(mFak, a1(mFak), "2026-11-07", "2026-11-08"))
        .toBe(Math.round((istZeitraum(basis, a1(basis), "2026-11-07", "2026-11-08") + 5.5) * 100) / 100);
    });
  });

  it("Monatsabschluss friert Bereitschaftsminuten ein; spätere Modusänderung ändert den Abschluss nicht", () => {
    mitTagesdatum("2026-12-05", () => {
      const voll = (p) => ({ ...p, wochenstunden: 40 });
      const mAus = betrieb({ kontoModus: "aus", bereitschaft: {}, personenMod: voll });
      const fzAus = istEinfrieren(mAus, "2026-11");

      const mArb = betrieb({ kontoModus: "arbeitszeit", bereitschaft: { "a1|2026-11-07": DIENST() }, personenMod: voll });
      const fzArb = istEinfrieren(mArb, "2026-11");
      expect(fzArb["a1|2026-11"].g).toBe(Math.round((fzAus["a1|2026-11"].g + 16) * 100) / 100);
      expect(fzArb["a1|2026-11"].ig).toBe(Math.round((fzAus["a1|2026-11"].ig + 16) * 100) / 100);
      expect(fzArb["a1|2026-11"].k).toBe(Math.round((fzAus["a1|2026-11"].k + 16) * 10) / 10);

      // Nach Abschluss Modus auf „aus“ stellen — der abgeschlossene Monat behält die eingefrorenen 16 h
      const abgeschlossen = {
        ...mArb,
        einstellungen: { ...mArb.einstellungen, branchenmodule: { bereitschaftsdienst: { an: true, parameter: { kontoModus: "aus" } } } },
        monatsabschluss: { "2026-11": { abgeschlossen: true, am: "2026-12-01T10:00:00Z", wer: "l1", stand: "s1" } },
        istEingefroren: fzArb,
      };
      expect(istStunden(abgeschlossen, a1(abgeschlossen), "2026-11").gesamt).toBe(fzArb["a1|2026-11"].ig);
      expect(stundenkonto(abgeschlossen, a1(abgeschlossen), "2026-11")).toBe(fzArb["a1|2026-11"].k);
    });
  });
});

describe("R4 Ruhezeit nach Inanspruchnahme und Prüfansicht-Filter", () => {
  it("ruhezeitNachEinsatzStunden = 0 (Standard): keine Prüfung", () => {
    const m = betrieb({ ruhezeit: 0, bereitschaft: { "a1|2026-11-08": DIENST({ inanspruchnahmen: [{ von: "02:00", bis: "03:00" }] }) } });
    expect(pruefen(m, "2026-11-02", "2026-11-15").filter((b) => b.art === "bereitschaft")).toEqual([]);
  });

  it("11 h Ruhezeit unterschritten: Hinweis (info), nie Sperre (danger); genau 11 h: kein Befund", () => {
    // 08.11. (So) 16:00 → 09.11. (Mo) 08:00, Einsatz 02:00–03:00 am Mo; regulärer Früh-Dienst am Mo um 06:00 → nur 3 h Ruhezeit
    const m = betrieb({ ruhezeit: 11, bereitschaft: { "a1|2026-11-08": DIENST({ inanspruchnahmen: [{ von: "02:00", bis: "03:00" }] }) } });
    const b = pruefen(m, "2026-11-02", "2026-11-15").filter((x) => x.art === "bereitschaft");
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ schwere: "info", datum: "2026-11-09", personId: "a1", ebene: "betrieb" });
    expect(b[0].titel).toMatch(/Ruhezeit nach Inanspruchnahme/);
    expect(b[0].text).toMatch(/3 Stunden/);

    // Einsatz 18:00–19:00 am So → genau 11 h bis Mo 06:00: kein Befund
    const mOk = betrieb({ ruhezeit: 11, bereitschaft: { "a1|2026-11-08": DIENST({ inanspruchnahmen: [{ von: "18:00", bis: "19:00" }] }) } });
    expect(pruefen(mOk, "2026-11-02", "2026-11-15").filter((x) => x.art === "bereitschaft")).toEqual([]);

    // Direkter Test: Dienst während Inanspruchnahme wird gemeldet; ungültige Uhrzeit wird ignoriert
    const rDirekt = bereitschaftRuheBefunde(
      betrieb({ ruhezeit: 11, bereitschaft: { "a1|2026-11-08": DIENST({ inanspruchnahmen: [{ von: "05:00", bis: "07:00" }] }) } }),
      { personId: "a1", von: "2026-11-08", bis: "2026-11-10", dienstStart: (t) => (t === "2026-11-09" ? "06:00" : "kaputt") },
    );
    expect(rDirekt).toHaveLength(1);
    expect(rDirekt[0].text).toMatch(/während einer Inanspruchnahme/);
  });

  it("Prüfansicht-Filter „bereitschaft“ nur bei aktivem Modul und Berechtigung", () => {
    const aktiv = betrieb();
    const aus = betrieb({ an: false });
    expect(bereitschaftPruefFilter(aktiv, true)).toEqual([["bereitschaft", "Bereitschaft: Höchstarbeitszeit und Ruhezeit"]]);
    expect(bereitschaftPruefFilter(aktiv, false)).toEqual([]);
    expect(bereitschaftPruefFilter(aus, true)).toEqual([]);

    const sitz = { mandant: aktiv, person: { id: "l1", rolle: "leitung" } };
    const html = renderToStaticMarkup(h(Pruefung, { sitz, ym: "2026-11", setYm: () => {}, oeffneTag: () => {} }));
    expect(html).toContain("Bereitschaft: Höchstarbeitszeit und Ruhezeit");
  });
});
