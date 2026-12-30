/* ==========================================================================
   TAUSCH AM TELEFON: REGELWERK-VORWARNUNG VOR DER ZUSAGE

   Am Telefon zeigte die Rückfrage vor „Anfrage senden“ und die Karte „Ich übernehme“ in der Tauschbörse nichts davon, was nach
   dem Tausch gegen den Dienst spricht (Ruhezeit, Arbeitszeitgrenzen, Qualifikation, Besetzung); am Rechner sieht die Planung es
   vor der Entscheidung. Jetzt zeigen beide Stellen dieselben Befunde (lib/tausch-konflikte.js), ohne etwas zu sperren: der Knopf
   bleibt frei, gesperrt wird serverseitig. Der Grund einer Abwesenheit der anderen Person bleibt verborgen.

   Aufruf: npx vitest run pruefungen/tausch-vorwarnung-telefon.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MAnliegen } from "../src/ansichten/mobil.jsx";
import { TauschFrageTelefon, TauschVorwarnung } from "../src/ansichten/tauschboerse.jsx";
import { tauschVorwarnung, fremderHinweisText } from "../src/lib/tausch-konflikte.js";
import { heute } from "../src/lib/datum.js";
import { addDays } from "../src/regelwerk.js";

const TAG = addDays(heute(), 10), VORTAG = addDays(TAG, -1);
const person = (id, nachname, extra = {}) => ({ id, vorname: "V", nachname, status: "aktiv", eintritt: "2020-01-01", rolle: "mitarbeiter", bereich: "e1",
  funktion: "Fachkraft", austritt: null, qualifikationen: [], wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const arten = [{ id: "F", name: "Frueh", kurz: "F", farbe: "#336699", pause: 30, start: "06:00", ende: "14:00" },
  { id: "S", name: "Spaet", kurz: "S", farbe: "#336699", pause: 30, start: "14:00", ende: "22:00" }];
/* p1 hat am TAG Früh, p2 Spät und am Vortag Spät: Übernähme p2 den Frühdienst, bliebe die Ruhezeit bei 8 Stunden. */
const betrieb = ({ anfragen = [], abwesenheiten = [], ruheKonflikt = true } = {}) => {
  const abw = { [`p1|${TAG}`]: "F", [`p2|${TAG}`]: "S", ...(ruheKonflikt ? { [`p2|${VORTAG}`]: "S" } : {}) };
  return { id: "b1", name: "Probehaus", bundesland: "BY", personen: [person("p1", "Ahorn"), person("p2", "Birke"), person("p3", "Cedern")],
    dienstarten: arten, abweichungen: abw, einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 }, erfassung: {}, abwesenheiten,
    zyklus: { tage: [] }, anker: TAG, qualifikationen: [], einheiten: [{ id: "e1", name: "E" }], nachrichten: [], selbstplanung: [], notrufe: [],
    wuensche: [], ausschreibungen: [], freigaben: { [TAG.slice(0, 7)]: { stand: 1, abweichungen: abw } }, anfragen };
};
const sitz = (m, id) => ({ mandant: m, person: m.personen.find((p) => p.id === id), rolle: "mitarbeiter" });
const gewaehlt = (zusatz = {}) => ({ datum: TAG, t: { dienstId: "F" }, frage: true, ...zusatz });
const frage = (m, id, g) => renderToStaticMarkup(h(TauschFrageTelefon, { sitz: sitz(m, id), akt: {}, gewaehlt: g, setGewaehlt: () => {}, abbrechenRef: null }));
const antrag = (partnerId, zusatz = {}) => ({ typ: "tausch", personId: "p1", partnerId, von: TAG, ...zusatz });

describe("tauschVorwarnung (Rechnung)", () => {
  it("Ruhezeit der Gegenseite: Hinweis der anderen Seite und neutralisierte Sperre für fremde Person", () => {
    const m = betrieb();
    const r = tauschVorwarnung(m, antrag("p2"), "p1");
    expect(r.sperre).toBe("Die Gegenseite darf diesen Dienst aus Schutz- oder Einsatzgründen nicht übernehmen");
    expect(r.sperre).not.toContain("V Birke");
    expect(r.hinweise).toHaveLength(1);
    expect(r.hinweise[0]).toMatchObject({ wer: "V Birke", dienst: "Frueh", eigen: false });
    expect(r.hinweise[0].texte.join(" ")).toMatch(/Ruhezeit/);
  });
  it("aus der Sicht der betroffenen Person selbst: „eigen“ und vollständiger eigener Sperrgrund", () => {
    const r = tauschVorwarnung(betrieb(), antrag("p2"), "p2");
    expect(r.hinweise[0].eigen).toBe(true);
    expect(r.sperre).toMatch(/^V Birke: /);
  });
  it("kein Befund, kein Tausch mit fester Gegenseite oder unbekannte Person: leer bzw. null", () => {
    expect(tauschVorwarnung(betrieb({ ruheKonflikt: false }), antrag("p2"), "p1")).toEqual({ hinweise: [], sperre: null });
    expect(tauschVorwarnung(betrieb(), antrag(null), "p1")).toBeNull();
    expect(tauschVorwarnung(betrieb(), antrag("p-fremd"), "p1")).toBeNull();
  });
  it("Datenschutz: der Grund einer Abwesenheit der anderen Person wird nicht genannt, der eigene schon", () => {
    const m = betrieb({ ruheKonflikt: false, abwesenheiten: [{ id: "a1", personId: "p2", art: "krank", von: TAG, bis: TAG }] });
    const fremd = tauschVorwarnung(m, antrag("p2"), "p1").hinweise.flatMap((x) => x.texte).join(" ");
    expect(fremd).toContain("an diesem Tag nicht verfügbar");
    expect(fremd).not.toMatch(/abwesend|krank/i);
    const eigen = tauschVorwarnung(m, antrag("p2"), "p2").hinweise.flatMap((x) => x.texte).join(" ");
    expect(eigen).toMatch(/abwesend/);
  });
  it("Datenschutz: Schutz-, Einsatz- und Qualifikationsgründe der anderen Person werden in sperre und hinweise neutralisiert", () => {
    const nachtDienst = { id: "N", name: "Nacht", kurz: "N", farbe: "#336699", pause: 30, start: "22:00", ende: "06:00" };
    const langDienst = { id: "L", name: "Lang", kurz: "L", farbe: "#336699", pause: 30, start: "08:00", ende: "18:00" };
    const faelle = [
      {
        label: "MuSchG / Nacht",
        p1Dienst: "N",
        p2Dienst: "F",
        p2Extra: { mutterschutz: true },
        verboten: /MuSchG|Mutterschutz|schwanger|Einwilligung|Nachteinsatz|keine Nacht|V Birke/i,
        erwartetSperre: true,
      },
      {
        label: "JArbSchG / Jugendlich",
        p1Dienst: "L",
        p2Dienst: "F",
        p2Extra: { geburtstag: addDays(TAG, -16 * 365) },
        verboten: /JArbSchG|Jugendlich|acht Stunden|V Birke/i,
        erwartetSperre: true,
      },
      {
        label: "SGB IX / Schwerbehindert (weich)",
        p1Dienst: "L",
        p2Dienst: "F",
        p2Extra: { schwerbehindert: true },
        verboten: /SGB\s*IX|Schwerbehind|Mehrarbeit|V Birke/i,
        erwartetSperre: false,
      },
      {
        label: "Einsatzeinschränkung (keineNacht)",
        p1Dienst: "N",
        p2Dienst: "F",
        p2Extra: { einschraenkungen: { keineNacht: true } },
        verboten: /Nachteinsatz|keine Nacht|Einsatzeinschränkung|V Birke/i,
        erwartetSperre: true,
      },
      {
        label: "Qualifikation gesetzlich",
        p1Dienst: "F",
        p2Dienst: "S",
        quals: [{ id: "q1", name: "Spezialnachweis", kurz: "SN", harteSperre: true, ebene: "bund" }],
        dienstartExtra: { F: { erforderlicheQual: ["q1"] } },
        p1Extra: { qualifikationen: ["q1"] },
        p2Extra: { qualifikationen: [] },
        verboten: /Spezialnachweis|Bundesrecht|fehlt oder ist abgelaufen|V Birke/i,
        erwartetSperre: true,
      },
    ];
    for (const f of faelle) {
      const m = betrieb({ ruheKonflikt: false });
      m.dienstarten = [...m.dienstarten, nachtDienst, langDienst].map((d) => (f.dienstartExtra && f.dienstartExtra[d.id] ? { ...d, ...f.dienstartExtra[d.id] } : d));
      if (f.quals) m.qualifikationen = f.quals;
      m.personen = m.personen.map((p) => (p.id === "p1" ? { ...p, ...(f.p1Extra || {}) } : p.id === "p2" ? { ...p, ...(f.p2Extra || {}) } : p));
      m.abweichungen = { [`p1|${TAG}`]: f.p1Dienst, [`p2|${TAG}`]: f.p2Dienst };
      const fremd = tauschVorwarnung(m, antrag("p2"), "p1");
      if (f.erwartetSperre) {
        expect(fremd.sperre, f.label).toBe("Die Gegenseite darf diesen Dienst aus Schutz- oder Einsatzgründen nicht übernehmen");
        expect(fremd.sperre, f.label).not.toMatch(f.verboten);
      } else {
        expect(fremd.sperre, f.label).toBeNull();
      }
      const fremdTexte = fremd.hinweise.flatMap((x) => x.texte).join(" ");
      expect(fremdTexte.length, f.label).toBeGreaterThan(0);
      expect(fremdTexte, f.label).not.toMatch(f.verboten);
      const html = frage(m, "p1", gewaehlt({ partnerId: "p2" }));
      expect(html, f.label).not.toMatch(f.verboten.source.replace("|V Birke", "") ? new RegExp(f.verboten.source.replace("|V Birke", ""), "i") : /$^/);
      const eigen = tauschVorwarnung(m, antrag("p2"), "p2");
      expect(eigen.hinweise[0].eigen, f.label).toBe(true);
      if (f.erwartetSperre) expect(eigen.sperre, f.label).toMatch(/^V Birke: /);
    }
  });
  it("Fail-Closed-Allowlist: teilzeit, verfuegbarkeit, vorgabeMuss-Freitext und unbekannte Regeln werden für Fremde neutralisiert", () => {
    const mitTz = betrieb({ ruheKonflikt: false });
    mitTz.personen = mitTz.personen.map((p) => (p.id === "p2" ? { ...p, teilzeit: { aktiv: true, modus: "wochentage", wochentage: [] } } : p));
    const tzFremd = tauschVorwarnung(mitTz, antrag("p2"), "p1").hinweise.flatMap((x) => x.texte);
    expect(tzFremd).toEqual(["an diesem Tag nicht verfügbar"]);
    const tzEigen = tauschVorwarnung(mitTz, antrag("p2"), "p2").hinweise.flatMap((x) => x.texte).join(" ");
    expect(tzEigen).toContain("Wochentag");

    const mitVf = betrieb({ ruheKonflikt: false });
    mitVf.personen = mitVf.personen.map((p) => (p.id === "p2" ? { ...p, verfuegbarkeit: { aktiv: true, raster: Array(21).fill(false) } } : p));
    const vfFremd = tauschVorwarnung(mitVf, antrag("p2"), "p1").hinweise.flatMap((x) => x.texte);
    expect(vfFremd).toEqual(["an diesem Tag nicht verfügbar"]);
    const vfEigen = tauschVorwarnung(mitVf, antrag("p2"), "p2").hinweise.flatMap((x) => x.texte).join(" ");
    expect(vfEigen).toContain("nicht verfügbar (");

    const mitVorgabe = betrieb({ ruheKonflikt: false });
    mitVorgabe.vorgaben = [{
      id: "v-sensibel",
      name: "Wegen Reha-Nachsorge kein Frueh",
      status: "aktiv",
      regelart: "zaehlregel",
      parameter: { ereignis: "F", fenster: { art: "kalendermonat" }, richtung: "hoechstens", grenze: 0 },
      geltung: { art: "betrieb" },
      staerke: "muss",
      prioritaet: 1,
      grundlage: { art: "hausregel" },
    }];
    const vgFremd = tauschVorwarnung(mitVorgabe, antrag("p2"), "p1").hinweise.flatMap((x) => x.texte);
    expect(vgFremd).toEqual(["Einsatzhindernis (nicht näher benannt)"]);
    expect(vgFremd.join(" ")).not.toMatch(/Reha|Nachsorge|Vorgabe/i);
    const vgEigen = tauschVorwarnung(mitVorgabe, antrag("p2"), "p2").hinweise.flatMap((x) => x.texte).join(" ");
    expect(vgEigen).toContain("Reha-Nachsorge");

    // Unbekannte künftige Regel + Groß-/Kleinschreibung bei abwesend + Defense-in-Depth
    expect(fremderHinweisText({ regel: "kuenftigeRegel", art: "sonst", text: "Sensibler Freitext" }))
      .toBe("Einsatzhindernis (nicht näher benannt)");
    expect(fremderHinweisText({ regel: "branche", art: "branche", text: "Branchen-Internum" }))
      .toBe("Einsatzhindernis (nicht näher benannt)");
    expect(fremderHinweisText({ regel: "x", text: "Abwesend (Krank)" }))
      .toBe("an diesem Tag nicht verfügbar");
    expect(fremderHinweisText({ regel: "ruhezeitGesetz", text: "Ruhezeit unter 11 Stunden" }))
      .toBe("Ruhezeit unter 11 Stunden");
    expect(fremderHinweisText({ regel: "ruhezeitGesetz", text: "Ruhezeit wg. Mutterschutz" }))
      .toBe("Einsatzhindernis (Schutz- oder Einsatzregel)");
  });
});

describe("Rückfrage vor „Anfrage senden“", () => {
  it("mit Gegenseite und Ruhezeit-Befund: Vorwarnung, Knopf bleibt frei", () => {
    const html = frage(betrieb(), "p1", gewaehlt({ partnerId: "p2" }));
    expect(html).toContain('aria-label="Vorwarnung zum Tausch"');
    expect(html).toContain("V Birke übernähme Frueh: ");
    expect(html).toContain("Ruhezeit");
    expect(html).toContain("Du kannst trotzdem anfragen; die Planung entscheidet.");
    expect(html).toContain("Anfrage senden");
    expect(html).not.toMatch(/<button[^>]*disabled/);
  });
  it("ohne Befund, ohne Gegenseite (offenes Gesuch) oder mit anderer Gegenseite ohne Befund: keine Vorwarnung", () => {
    expect(frage(betrieb({ ruheKonflikt: false }), "p1", gewaehlt({ partnerId: "p2" }))).not.toContain("Vorwarnung zum Tausch");
    expect(frage(betrieb(), "p1", gewaehlt())).not.toContain("Vorwarnung zum Tausch");
    expect(frage(betrieb(), "p1", gewaehlt({ partnerId: "p3" }))).not.toContain("Vorwarnung zum Tausch");
  });
  it("der Baustein allein: ohne Treffer nichts", () => {
    const m = betrieb({ ruheKonflikt: false });
    expect(renderToStaticMarkup(h(TauschVorwarnung, { m, ich: m.personen[0], a: antrag("p2") }))).toBe("");
  });
});

describe("Tauschbörse am Telefon: „Ich übernehme“", () => {
  const gesuch = { id: "g1", personId: "p2", typ: "tausch", status: "offen", partnerId: null, interessenten: [], von: TAG, bis: TAG, erstellt: "x", text: "", dienstId: "S" };
  const zeige = (m, id) => renderToStaticMarkup(h(MAnliegen, { sitz: sitz(m, id), akt: {}, oeffnen() {} }));
  it("die Karte warnt vor der Meldung, wenn der Tausch gegen Regeln spräche; der Knopf bleibt", () => {
    const html = zeige(betrieb({ anfragen: [gesuch] }), "p1");
    expect(html).toContain("Ich übernehme");
    expect(html).toContain('aria-label="Vorwarnung zum Tausch"');
    expect(html).toContain("V Birke übernähme Frueh: ");
  });
  it("ohne Befund keine Vorwarnung; das eigene Gesuch und eine schon abgegebene Meldung nicht", () => {
    expect(zeige(betrieb({ anfragen: [gesuch], ruheKonflikt: false }), "p1")).not.toContain("Vorwarnung zum Tausch");
    expect(zeige(betrieb({ anfragen: [{ ...gesuch, interessenten: ["p1"] }] }), "p1")).not.toContain("Vorwarnung zum Tausch");
    expect(zeige(betrieb({ anfragen: [gesuch] }), "p2")).not.toContain("Vorwarnung zum Tausch");
  });
});
