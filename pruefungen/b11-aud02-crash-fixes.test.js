/* ==========================================================================
   W-B11 (W-AUD-02 Crash & P1/P2 Fixes):
     1. 07.01 P1: personalakte.jsx nutzt akt.setzePerson(p.id, "notiz", ...)
        statt des nicht existierenden akt.setzePersonNotiz; Persistenz über
        server/lib/rechte.mjs (zusammenfuehren) und Rollenfilter (bestandSicht);
        || []-Schutz für m.abwesenheiten und p.zugehoerigkeit.
     2. 07.01/11.03 P2: App.jsx übergibt key={person} an <Personalakte>.
     3. 07.01 P2: personalakte.jsx nutzt Crystal-1.5-Inline-Steuerung statt
        window.prompt / window.confirm (inkl. Inline-Validierung).
     4. 09.04 P1: pflegequal-pflege.js bindet PebemHinweis an den echten
        Modulschlüssel "pflegequal" (modulAktiv) mit PEBEM_STANDARD_VERSIONEN[0]
        ohne erfundene LRV-Werte; fail-closed wenn Modul aus; explizites m.pebem
        bleibt respektiert (inkl. false / leere Versionen).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Personalakte } from "../src/ansichten/personalakte.jsx";
import { aktionenStammdaten } from "../src/app/aktionen/stammdaten.js";
import { demobestand } from "../src/lib/fachlogik.js";
import { zusammenfuehren } from "../server/lib/rechte.mjs";
import { bestandSicht, betriebSichtVoll } from "../server/lib/sicht.mjs";
import { PflegeQualErgaenzung } from "../src/module/pflegequal-pflege.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");

describe("W-B11: 07.01 Personalakte Notiz-Crash, Guards & Inline-Dialoge", () => {
  it("personalakte.jsx ruft nicht mehr akt.setzePersonNotiz auf und nutzt akt.setzePerson", () => {
    const q = lies("src/ansichten/personalakte.jsx");
    expect(q).not.toContain("setzePersonNotiz");
    expect(q).toContain('akt.setzePerson(p.id, "notiz", e.target.value)');
  });

  it("person.notiz speichert über aktionenStammdaten.setzePerson, übersteht zusammenfuehren und bleibt vor MA/BR verborgen", () => {
    const db0 = structuredClone(demobestand());
    const m0 = db0.mandanten[0];
    const leitung = m0.personen.find((p) => p.rolle === "leitung");
    const planer = m0.personen.find((p) => p.rolle === "planer");
    const ma = m0.personen.find((p) => p.rolle === "mitarbeiter" && !p.springer);
    expect(leitung && planer && ma).toBeTruthy();

    for (const akteur of [leitung, planer]) {
      let stand = structuredClone(m0);
      const akt = aktionenStammdaten({
        mUpd: (fn) => { stand = fn(stand); },
        melde: () => {},
        sitz: { person: akteur, mandant: stand },
      });
      const text = `Synthetische Notiz (${akteur.rolle})`;
      akt.setzePerson(ma.id, "notiz", text);
      expect(stand.personen.find((p) => p.id === ma.id).notiz).toBe(text);

      const sitzung = { rolle: akteur.rolle, person: akteur.id, mandant: m0.id };
      const r = zusammenfuehren({ mandanten: [m0] }, { mandanten: [stand] }, sitzung);
      expect(r.verweigert).toBeUndefined();
      expect(r.mandanten[0].personen.find((p) => p.id === ma.id).notiz).toBe(text);

      const sichtAk = betriebSichtVoll(r.mandanten[0], sitzung);
      expect(sichtAk.personen.find((p) => p.id === ma.id).notiz).toBe(text);

      const sichtMa = bestandSicht({ mandanten: r.mandanten }, { rolle: "mitarbeiter", person: ma.id, mandant: m0.id }, r.mandanten[0]);
      expect(sichtMa.mandanten[0].personen.find((p) => p.id === ma.id).notiz).toBeUndefined();

      const br = m0.personen.find((p) => p.rolle === "betriebsrat");
      if (br) {
        const sichtBr = bestandSicht({ mandanten: r.mandanten }, { rolle: "betriebsrat", person: br.id, mandant: m0.id }, r.mandanten[0]);
        expect(sichtBr.mandanten[0].personen.find((p) => p.id === ma.id).notiz).toBeUndefined();
      }
    }
  });

  it("Personalakte stürzt nicht ab, wenn m.abwesenheiten oder p.zugehoerigkeit fehlen", () => {
    const m = structuredClone(demobestand().mandanten[0]);
    const leitung = m.personen.find((p) => p.rolle === "leitung");
    const ziel = m.personen.find((p) => p.rolle === "mitarbeiter" && !p.springer);
    delete m.abwesenheiten;
    delete ziel.zugehoerigkeit;
    const html = renderToStaticMarkup(h(Personalakte, {
      sitz: {
        rolle: "kunde",
        zugangRolle: "leitung",
        mandant: m,
        person: leitung,
        db: { mandanten: [m], session: { mandantId: m.id, personId: leitung.id, rolle: "leitung" } },
      },
      personId: ziel.id,
      ym: "2026-11",
      onClose: () => {},
      akt: new Proxy({}, { get: () => () => {} }),
    }));
    expect(html).toContain("Keine Einträge.");
    expect(html).toContain("Notiz zur Planung");
  });

  it("App.jsx setzt key={person} auf <Personalakte>", () => {
    const app = lies("src/App.jsx");
    expect(app).toContain("<Personalakte key={person} sitz={sitz} personId={person} ym={ym}");
  });

  it("personalakte.jsx nutzt weder window.prompt noch window.confirm und enthält keine literalen ✓/✕", () => {
    const q = lies("src/ansichten/personalakte.jsx");
    expect(q).not.toContain("window.prompt");
    expect(q).not.toContain("window.confirm");
    expect(q).toContain("austrittWertFehler");
    expect(q).toContain("data-austritt-form");
    expect(q).toContain("Wiedereintritt bestätigen");
    for (const rel of ["src/ansichten/personalakte.jsx", "src/App.jsx", "src/module/pflegequal-pflege.js"]) {
      const s = lies(rel);
      expect(s, rel).not.toMatch(/✓/);
      expect(s, rel).not.toMatch(/✕/);
    }
  });
});

describe("W-B11: 09.04 PebemHinweis an echtem Modulschlüssel pflegequal", () => {
  const QUALS = [
    { id: "pfk", name: "Pflegefachkraft", fachkraft: true },
    { id: "bk", name: "Betreuungskraft § 43b", fachkraft: false },
  ];
  const PERSONEN = [{ id: "pers-1", qualifikationen: ["pfk"] }];
  const GUELTIG = () => true;
  const HEUTE = "2026-12-28";

  const basis = (aktiv, extra = {}) => ({
    id: "m-pf-b11",
    pakete: ["pflege"],
    qualifikationen: QUALS,
    pflegeNiveaus: [{ id: "n1", name: "FK", gruppe: "fachkraft", versorgung: "vollstationaer", qualifikationen: ["pfk"] }],
    einheiten: [
      { id: "e-voll", name: "WB Vollstationär", versorgungsform: "vollstationaer" },
      { id: "e-amb", name: "Tour Ambulant", versorgungsform: "ambulant" },
      { id: "e-leer", name: "Ohne Versorgungsform" },
    ],
    einstellungen: { branchenmodule: aktiv ? { pflegequal: { an: true } } : { pflegequal: { an: false } } },
    ...extra,
  });

  it("zeigt PebemHinweis ohne m.pebem wenn Modul pflegequal aktiv ist (ohne erfundene LRV-Werte, FN-12 getrennt)", () => {
    const m = basis(true);
    const htmlVoll = renderToStaticMarkup(h(PflegeQualErgaenzung, {
      k: { m, einheitId: "e-voll", personenImDienst: PERSONEN, qualGueltig: GUELTIG, heute: HEUTE },
      register: [],
    }));
    expect(htmlVoll).toContain('data-modul="pebem-113c"');
    expect(htmlVoll).toContain("113c-vorlaeufig-1");
    expect(htmlVoll).toContain("vorläufig");
    expect(htmlVoll).toContain("Keine Anhaltswerte hinterlegt (noch zu pflegen)");
    expect(htmlVoll).toContain("Kein Fachkraft-Zielanteil hinterlegt (noch zu pflegen)");
    expect(htmlVoll).toContain("rein hinweisgebend — keine gesetzliche Konformitätszusicherung");

    for (const eid of ["e-amb", "e-leer"]) {
      const html = renderToStaticMarkup(h(PflegeQualErgaenzung, {
        k: { m, einheitId: eid, personenImDienst: PERSONEN, qualGueltig: GUELTIG, heute: HEUTE },
        register: [],
      }));
      expect(html, eid).toContain('data-modul="pebem-113c"');
      expect(html, eid).toContain("Nicht anwendbar:");
      expect(html, eid).toContain("FN-12");
    }
  });

  it("bleibt fail-closed bei inaktivem Modul pflegequal sowie bei explizitem m.pebem: false oder leerer Versionsliste", () => {
    const inaktiv = renderToStaticMarkup(h(PflegeQualErgaenzung, {
      k: { m: basis(false), einheitId: "e-voll", personenImDienst: PERSONEN, qualGueltig: GUELTIG, heute: HEUTE },
      register: [],
    }));
    expect(inaktiv).not.toContain("pebem-113c");

    const deaktiviert = renderToStaticMarkup(h(PflegeQualErgaenzung, {
      k: { m: basis(true, { pebem: false }), einheitId: "e-voll", personenImDienst: PERSONEN, qualGueltig: GUELTIG, heute: HEUTE },
      register: [],
    }));
    expect(deaktiviert).not.toContain("pebem-113c");

    const leer = renderToStaticMarkup(h(PflegeQualErgaenzung, {
      k: { m: basis(true, { pebem: { versionen: [] } }), einheitId: "e-voll", personenImDienst: PERSONEN, qualGueltig: GUELTIG, heute: HEUTE },
      register: [],
    }));
    expect(leer).not.toContain("pebem-113c");
  });
});
