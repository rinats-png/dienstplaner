/* Rückfrage „Eingaben verwerfen?“ für die Mutterschutz-Einwilligungen der Personalakte und den Wachbucheintrag im
   Telefonblatt. Ohne DOM: die Regeln als Funktion, die Verdrahtung im Quelltext. */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { akteEntwurfOffen } from "../src/ansichten/personalakte.jsx";
import { Einwilligungen, einwilligungenOffen } from "../src/ansichten/einwilligungen.jsx";

const SRC = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const alt = { art: "nacht", ab: "2027-01-01", bis: "2027-03-31", geaendertVon: "p9", geaendertAm: "2026-12-01" };
const p = { id: "p1", mutterschutz: true, eintritt: null, zugehoerigkeit: [], mutterschutzEinwilligungen: [alt] };

describe("Einwilligungen (Mutterschutz): Entwurf in der Personalakte", () => {
  it("offen nur, solange der Entwurf vom gespeicherten Stand abweicht", () => {
    const gleich = [{ art: "nacht", ab: "2027-01-01", bis: "2027-03-31" }];
    expect(einwilligungenOffen(p, null)).toBe(false);
    expect(einwilligungenOffen(p, gleich)).toBe(false);
    expect(einwilligungenOffen(p, [{ ...gleich[0], genehmigung: true }])).toBe(true);
    expect(einwilligungenOffen(p, [{ ...gleich[0], bis: "2027-04-30" }])).toBe(true);
    expect(einwilligungenOffen(p, [])).toBe(true);
    expect(einwilligungenOffen({ id: "p2" }, [])).toBe(false);
    expect(einwilligungenOffen(p, [...gleich, { art: "sonntag", ab: "2027-01-01", bis: null }])).toBe(true);
  });

  it("die Akte fragt bei offenem Entwurf, nicht nach dem Speichern und nicht ohne Mutterschutz", () => {
    const d0 = "2026-12-12";
    const leer = { form: { art: "urlaub", von: d0, bis: d0 }, vers: { einheitId: "", ab: d0 }, eintrittRoh: "" };
    const offen = (einw, pp = p) => akteEntwurfOffen({ abwesenheiten: [] }, pp, { ...leer, einw }, d0);
    expect(offen(null)).toBe(false);
    expect(offen([])).toBe(true);
    expect(offen([], { ...p, mutterschutzEinwilligungen: [] })).toBe(false);
    /* Ausgeschalteter Mutterschutz blendet die Felder aus: nichts Sichtbares, keine Frage. */
    expect(offen([], { ...p, mutterschutz: false })).toBe(false);
  });

  it("Entwurfsbereich und die Knöpfe ohne Eingabe (Erfassen, Entfernen) sind markiert", () => {
    const markup = renderToStaticMarkup(h(Einwilligungen, { p, akt: {}, entwurf: null, setEntwurf() {} }));
    expect(markup.startsWith('<div data-entwurf=""')).toBe(true);
    expect(markup.match(/<button [^>]*data-aendert=""/g)).toHaveLength(2);
    expect(SRC("ui/leisten.jsx")).toContain('if (e.target.closest?.("[data-aendert]")) schutz.merke(e);');
    expect(SRC("ansichten/personalakte.jsx")).toContain("<Einwilligungen p={p} akt={akt} entwurf={einw} setEntwurf={setEinw} />");
  });
});

describe("Telefon: Wachbucheintrag im Blatt", () => {
  it("fragt nur, solange Text oder Begründung dasteht; die Tageswahl allein fragt nicht", () => {
    const mobil = SRC("ansichten/mobil.jsx");
    expect(mobil).toContain('onClose={() => setBlatt(null)} schutz="markiert" titel={modulArbeitBeschriftung(sitz).titel}>');
    expect(mobil).toContain('schutz === "markiert" && !blattRef.current?.querySelector("[data-ungespeichert]")');
    expect(SRC("module/wachbuch-eintrag.js")).toContain('"data-ungespeichert": text.trim() || begruendung.trim() ? "" : undefined');
  });
});
