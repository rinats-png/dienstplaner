/* W4-VIS-POLISH Regressionstests: B3-F04/B3-F10, B4 mob-*, FB7-19, W3B-E2E-1 (AenderungenKarte in MHeute), design.json-Hinweis. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MHeute, MobilSchale } from "../src/ansichten/mobil.jsx";
import { demobestand } from "../src/lib/fachlogik.js";
import { startStil } from "../src/app/start-stil.js";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const akt = new Proxy({}, { get: () => () => {} });

function sitzVon(rolle) {
  const db = demobestand();
  const m = { ...db.mandanten[0] };
  const p0 = (m.personen || []).find((x) => x.rolle === rolle) || m.personen[0];
  const p = { ...p0, rolle, imSchichtdienst: true };
  return {
    rolle: "kunde",
    zugangRolle: rolle,
    db,
    mandant: {
      ...m,
      nachrichten: [
        { id: "n-iso", personId: p.id, gelesen: false, titel: "Dienst geändert", text: "Hinweis", zeit: "2026-12-20T18:25:04.832Z", art: "warn" },
        { id: "n-kurz", personId: p.id, gelesen: true, titel: "Älter", text: "Alt", zeit: "10:00", art: "info" },
      ],
      aushang: [
        { id: "a1", titel: "Ohne Datum", text: "Test", von: "Leitung", zeit: "" },
        { id: "a2", titel: "Mit Datum", text: "Test", von: "Sicherheit", zeit: "20.12.2026" },
      ],
      anfragen: [
        { id: "t1", typ: "tausch", status: "offen", personId: (m.personen.find((x) => x.id !== p.id) || p).id, von: "2099-12-29", text: "Tauschtext" },
      ],
    },
    person: p,
  };
}

describe("W4-VIS-POLISH: B3-F04 / B3-F10 in App.jsx und crystal.css", () => {
  it("Betrieb nutzt 2-Spalten-Crystal-Raster und title={q.name}; Selbsttest ist gegen Überlauf abgesichert", () => {
    const app = lies("src/App.jsx");
    expect(app).toContain('className="c15-betrieb-raster"');
    expect(app).toContain('className="c15-betrieb-links"');
    expect(app).toContain("title={q.name}");
    expect(app).toContain('className="c15-selbsttest-liste"');
    expect(app).toContain('className="c15-selbsttest-zeile"');
    const css = lies("src/crystal15/crystal.css").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css).toContain(".c15-betrieb-raster");
    expect(css).toContain(".c15-selbsttest-liste");
    expect(css).toContain(".c15-selbsttest-zeile");
    expect(css).toContain("overflow-wrap: anywhere");
    expect(css.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? []).toEqual([]);
  });
});

describe("W4-VIS-POLISH: B4 mob-* Befunde in mobil.jsx und start-stil.js", () => {
  it("mob-plan: Kopfzeile stapelt über dem Seg-Umschalter gegen verwaiste '1'", () => {
    const css = startStil();
    expect(css).toContain('html[data-v4-app] .m-schale div:has(> .seg):has(> div > h1){flex-direction:column; align-items:flex-start;}');
    expect(css).toContain('html[data-v4-app] .m-schale div:has(> .seg) > div:has(> h1){width:100%;}');
  });

  it("mob-anliegen & mob-blatt-wuensche: typografische deutsche Anführungszeichen", () => {
    const mob = lies("src/ansichten/mobil.jsx");
    expect(mob).toContain("„{a.text}“");
    expect(mob).toContain("„würde gern“, „lieber nicht“");
    expect(mob).not.toContain('„{a.text}"');
    expect(mob).not.toContain('„würde gern", „lieber nicht"');
  });

  it("mob-blatt-post: Ungelesen-Punkt ohne gebogenes borderLeft und formatierte ISO-Zeit", () => {
    const mob = lies("src/ansichten/mobil.jsx");
    expect(mob).not.toContain("borderLeft:");
    expect(mob).toContain("zeitpunktText(n.zeit)");
    expect(mob).toContain('className="nurLeser">Ungelesen: </span>');
    const css = startStil();
    expect(css).toContain(".m-ungelesen-punkt{");
    expect(css).toContain(".m-ungelesen-punkt.warn{");
  });

  it("mob-blatt-melden: Toggle-Chips richten Haken und Beschriftung mittig aus", () => {
    const mob = lies("src/ansichten/mobil.jsx");
    expect(mob).toContain('display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6');
  });

  it("mob-blatt-aushang: kein verwaistes ' · ' ohne Datum", () => {
    const mob = lies("src/ansichten/mobil.jsx");
    expect(mob).toContain('{[x.von, x.zeit].filter(Boolean).join(" · ")}');
    expect(mob).not.toContain("{x.von} · {x.zeit}");
  });
});

describe("W4-VIS-POLISH: W3B-E2E-1 (AenderungenKarte in MHeute für mitarbeiter)", () => {
  it("hängt AenderungenKarte ausschließlich für mitarbeiter ein und zeigt vor Serverantwort keinen Platzhalter", () => {
    const mob = lies("src/ansichten/mobil.jsx");
    expect(mob).toContain('import { AenderungenKarte } from "./intelligence/Aenderungsuebersicht.jsx";');
    expect(mob).toContain('{p && p.rolle === "mitarbeiter" && <AenderungenKarte rolle={p.rolle} />}');
    const htmlMa = renderToStaticMarkup(h(MHeute, { sitz: sitzVon("mitarbeiter"), akt, setTab: () => {}, oeffnen: () => {} }));
    expect(htmlMa).not.toContain("Was sich an meinen Diensten geändert hat");
    expect(htmlMa).not.toContain("Fremde Person");
    const htmlSp = renderToStaticMarkup(h(MobilSchale, { sitz: sitzVon("subplaner"), akt, dialoge: null, aufRechner: () => {}, startTab: "heute" }));
    expect(htmlSp).not.toContain("Was sich an meinen Diensten geändert hat");
  });
});

describe("W4-VIS-POLISH: FB7-19 Website Viewport & design.json Hinweis", () => {
  it("website/build.py ergänzt interactive-widget=resizes-content in beiden Viewport-Meta-Tags", () => {
    const py = lies("website/build.py");
    const treffer = py.match(/<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">/g) || [];
    expect(treffer).toHaveLength(2);
  });

  it("docs/kennzahlen/design.json markiert historischen Vor-Crystal-1.5-Stand ohne Pins zu verändern", () => {
    const dj = JSON.parse(lies("docs/kennzahlen/design.json"));
    expect(dj.stand.datum).toBe("2026-12-03");
    expect(dj.stand.crystal15Hinweis).toMatch(/Crystal-1\.5|Crystal 1\.5/);
    expect(dj.ansichten).toHaveLength(47);
  });
});
