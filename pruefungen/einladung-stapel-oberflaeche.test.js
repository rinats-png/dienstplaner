/* ==========================================================================
   STAPELEINLADUNG — Oberfläche
   Gerendert wird, was React ausgibt (renderToStaticMarkup), mit erfundenen Personen. Festgehalten: Fortschritt,
   Restzeit, Fehlerübersicht, Steuerknöpfe; die Karte bleibt ohne Server-Weg weg; keine Stilangaben in der Datei.
   ========================================================================== */
import { describe, it, expect, beforeAll } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFile } from "node:fs/promises";

let V;
beforeAll(async () => { V = await import("../src/ansichten/einladungen-stapel.jsx"); }, 60000);

const stapel = (extra = {}) => ({ id: "x", status: "laeuft", gesamt: 40, bearbeitet: 10, restSekunden: 3000,
  zaehler: { gesendet: 8, vorschau: 0, uebersprungen: 1, fehler: 1, wartet: 30, abgebrochen: 0 }, anhalt: null, modus: { art: "versand" },
  posten: [{ person: { id: "p1", name: "Test Eins" }, stand: "fehler", text: "Keine E-Mail-Adresse hinterlegt." }], ...extra });

describe("Stapeleinladung (Anzeige)", () => {
  it("zeigt x von y, Restzeit, Zähler und die Fehlerübersicht je Person", () => {
    const html = renderToStaticMarkup(h(V.StapelAnzeige, { stapel: stapel() }));
    expect(html).toContain("10 von 40 bearbeitet");
    expect(html).toContain("Noch etwa 50 Minuten");
    expect(html).toContain("8 gesendet");
    expect(html).toContain("1 mit Fehler");
    expect(html).toContain("Test Eins");
    expect(html).toContain("Keine E-Mail-Adresse hinterlegt.");
    expect(html).toContain("data-stapel-abbrechen");
    expect(html).toContain("data-stapel-wiederholen");
    expect(html).not.toContain("data-stapel-fortsetzen");
  });
  it("angehalten bietet Fortsetzen und nennt den Grund; fertig ohne Abbrechen", () => {
    const a = renderToStaticMarkup(h(V.StapelAnzeige, { stapel: stapel({ status: "angehalten", anhalt: { grund: "leitung-weg", text: "Die startende Person ist nicht mehr berechtigt." } }) }));
    expect(a).toContain("data-stapel-fortsetzen");
    expect(a).toContain("nicht mehr berechtigt");
    const f = renderToStaticMarkup(h(V.StapelAnzeige, { stapel: stapel({ status: "fertig", bearbeitet: 40, posten: [], zaehler: { gesendet: 40, vorschau: 0, uebersprungen: 0, fehler: 0, wartet: 0, abgebrochen: 0 } }) }));
    expect(f).not.toContain("data-stapel-abbrechen");
    expect(f).not.toContain("data-stapel-wiederholen");
    expect(f).toContain("40 von 40 bearbeitet");
  });
  it("Vorschau-Modus wird als solcher benannt", () => {
    const html = renderToStaticMarkup(h(V.StapelAnzeige, { stapel: stapel({ modus: { art: "vorschau", grund: "demo", text: "Demobetrieb: nur Vorschau." } }) }));
    expect(html).toContain("Demobetrieb: nur Vorschau.");
  });
  it("restText", () => {
    expect(V.restText(0)).toBe("gleich");
    expect(V.restText(60)).toBe("etwa 1 Minute");
    expect(V.restText(7800)).toBe("etwa 2 Stunden 10 Minuten");
  });
});

describe("Stapeleinladung (Auswahl)", () => {
  const vorschau = { vorschau: null, personen: [
    { id: "a", name: "Test A", rolle: "mitarbeiter", stand: "einladbar" },
    { id: "b", name: "Test B", rolle: "mitarbeiter", stand: "hat-zugang" },
    { id: "c", name: "Test C", rolle: "mitarbeiter", stand: "offene-einladung" },
    { id: "d", name: "Test D", rolle: "mitarbeiter", stand: "keine-adresse" }] };
  it("Personen mit Zugang oder offener Einladung sind nicht wählbar; Zähler stimmt", () => {
    const html = renderToStaticMarkup(h(V.StapelAuswahl, { vorschau, gewaehlt: new Set(["a"]), ersetzen: false }));
    expect(html).toContain("1 von 2 wählbaren Personen ausgewählt");
    expect(html).toContain("hat schon einen Zugang");
    expect(html).toContain("1 Person einladen");
    expect(html).not.toContain("@"); // kollision-ok: das Zeichen steht in keiner erfundenen Angabe
    expect(renderToStaticMarkup(h(V.StapelAuswahl, { vorschau, gewaehlt: new Set(["a"]), ersetzen: true }))).toContain("1 von 3 wählbaren");
  });
  it("Vorschau-Hinweis unterscheidet Demo- und sonstigen deaktivierten Mailversand ohne veralteten Einrichtungs-Text", () => {
    const demoHtml = renderToStaticMarkup(h(V.StapelAuswahl, { vorschau: { vorschau: "demo", personen: [] }, gewaehlt: new Set(), ersetzen: false }));
    expect(demoHtml).toContain("Demo- oder Testbetrieb: Es wird nur eine Vorschau erzeugt");
    const mailAusHtml = renderToStaticMarkup(h(V.StapelAuswahl, { vorschau: { vorschau: "mail", personen: [] }, gewaehlt: new Set(), ersetzen: false }));
    expect(mailAusHtml).toContain("Der Mailversand ist für diesen Ablauf derzeit deaktiviert oder nicht verfügbar");
    expect(mailAusHtml).not.toContain("noch nicht eingerichtet");
  });
  it("Startrumpf: einzeln, mit Ersetzen, oder „alle“ mit Ausnahmen bei sehr großer Auswahl", () => {
    expect(V.startRumpf(vorschau.personen, new Set(["a", "b", "c"]), false)).toEqual({ personIds: ["a"] });
    expect(V.startRumpf(vorschau.personen, new Set(["a", "c"]), true)).toEqual({ personIds: ["a", "c"], ersetzen: true });
    expect(V.startRumpf(vorschau.personen, new Set(), false)).toBeNull();
    const viele = Array.from({ length: 260 }, (_, i) => ({ id: `p${i}`, name: `T${i}`, rolle: "mitarbeiter", stand: "einladbar" }));
    const r = V.startRumpf(viele, new Set(viele.slice(0, 250).map((p) => p.id)), false);
    expect(r.alle).toBe(true);
    expect(r.ausgenommen).toHaveLength(10);
  });
});

describe("Stapeleinladung (Einbindung)", () => {
  it("ohne Weg im Speicher oder vor der ersten Antwort bleibt die Karte weg", () => {
    expect(renderToStaticMarkup(h(V.EinladungenStapel, { api: {} }))).toBe("");
    expect(renderToStaticMarkup(h(V.EinladungenStapel, { api: { einladungStapel: async () => ({ stapel: null }) } }))).toBe("");
  });
  it("eingehängt in die Einladungsmaske, ohne eigene Stilangaben, mit Weg im Speicher", async () => {
    const e = await readFile(new URL("../src/ansichten/einladungen.jsx", import.meta.url), "utf8");
    expect(e).toContain("{!einzeln && <EinladungenStapel api={api} />}");
    const t = await readFile(new URL("../src/ansichten/einladungen-stapel.jsx", import.meta.url), "utf8");
    expect(t).not.toMatch(/style=/);
    const s = await readFile(new URL("../src/speicher.js", import.meta.url), "utf8");
    expect(s).toContain('fetch("/api/einladung/stapel"');
  });
});
