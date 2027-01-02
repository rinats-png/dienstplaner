/* ==========================================================================
   MODUL LAGERWELLEN — Vollständige Positiv- und Negativprüfung (BE-12 § 9)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  LAGERWELLEN_MODUL_VERTRAG,
  LAGERWELLEN_REGELN,
  LAGERWELLEN_GRENZEN,
  bekannteWelle,
  bekannteWelleOderListe,
  pruefeLagerbereiche,
  pruefeWellenPlan,
  lagerwellenAktiv,
  lagerwellenZusammen,
  lagerwellenLage,
  lagerwellenBefunde,
} from "../server/lib/modul-lagerwellen.mjs";
import { lagerwellenBehandeln } from "../server/funktionen/lagerwellen.mjs";
import { BRANCHENMODULE, pruefeModulRegistry, pruefeModulStatus } from "../server/lib/branchenmodule.mjs";
import { paketBekannt } from "../server/lib/paketstand.mjs";
import { LagerwellenAnsicht } from "../src/module/LagerwellenAnsicht.jsx";

const HEUTE = "2026-12-24";
const ORIGIN = "https://app.example.test";
const WURZEL = path.resolve(import.meta.dirname, "..");

const BEREICHE = [
  {
    id: "wareneingang",
    name: "Wareneingang Nord",
    rampen: 2,
    nachweise: ["flurfoerderzeug"],
    wellen: [
      { id: "w-frueh", name: "Frühwelle", von: "06:00", bis: "10:00", soll: 2, qualifikationen: [], spitzenlast: false },
      { id: "w-spitze", name: "Spitzenwelle ADR", von: "10:00", bis: "14:00", soll: 2, qualifikationen: ["adr_gefahrgut"], spitzenlast: true },
    ],
  },
];

const PERSONEN = [
  { id: "person-lager-01", vorname: "Anna", nachname: "Stapler", status: "aktiv", qualifikationen: ["flurfoerderzeug", "adr_gefahrgut", "ladungssicherung"] },
  { id: "p2", vorname: "Beno", nachname: "Rampe", status: "aktiv", qualifikationen: ["flurfoerderzeug", { id: "adr_gefahrgut", gueltigBis: "2027-06-30" }] },
  { id: "p3", vorname: "Cem", nachname: "Ohneschein", status: "aktiv", qualifikationen: [] },
];

function mandant({ an = true, pakete = ["logistik"], bereiche = BEREICHE, plan = {}, personen = PERSONEN, kuendigungen = null } = {}) {
  return {
    id: "m-log-1",
    name: "Logistik Testbetrieb",
    pakete,
    einstellungen: {
      branchenmodule: an ? { lagerwellen: { an: true } } : {},
    },
    ...(kuendigungen ? { preisgestaltung: { paketKuendigungen: kuendigungen } } : {}),
    lagerbereiche: structuredClone(bereiche),
    wellenPlan: structuredClone(plan),
    personen: structuredClone(personen),
  };
}

function makeDeps({ bestand, sitzung, heute = HEUTE, module = [LAGERWELLEN_MODUL_VERTRAG] }) {
  let state = structuredClone(bestand);
  let writes = 0;
  let audits = [];
  return {
    getState: () => state,
    getWrites: () => writes,
    getAudits: () => audits,
    deps: {
      store: {},
      heute,
      module,
      sitzungLesenFn: async () => ({ sitzung }),
      bestandLesenFn: async () => ({ bestand: structuredClone(state), stand: `v${writes}` }),
      bestandSchreibenFn: async (_store, _raum, neu) => {
        state = structuredClone(neu);
        writes += 1;
        return { ok: true };
      },
      protokollFn: async (...args) => { audits.push(args); },
      bremseFn: async () => ({ frei: true }),
    },
  };
}

const jsonReq = (method, urlPath, body, { origin = ORIGIN } = {}) => new Request(`${ORIGIN}${urlPath}`, {
  method,
  headers: {
    host: new URL(ORIGIN).host,
    ...(origin !== null ? { origin } : {}),
    ...(body !== undefined ? { "content-type": "application/json" } : {}),
  },
  ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
});

describe("Vertrag & Registerregeln", () => {
  it("LAGERWELLEN_MODUL_VERTRAG erfüllt Registry- und Statusvertrag", () => {
    expect(LAGERWELLEN_MODUL_VERTRAG).toMatchObject({
      id: "lagerwellen",
      merkmal: "lagerwellen",
      pakete: ["logistik"],
      status: "vorlaeufig",
      datenfelder: ["lagerbereiche", "wellenPlan"],
      personenfelder: ["wellenPlan"],
      sachfelder: ["lagerbereiche"],
      regelIds: ["LAGER-BESETZUNG-01", "LAGER-QUAL-01", "LAGER-SPITZENLAST-01"],
      ausnahmeUi: true,
    });
    expect(typeof LAGERWELLEN_MODUL_VERTRAG.berichtigungsWerte.wellenPlan).toBe("function");
    expect(pruefeModulRegistry([LAGERWELLEN_MODUL_VERTRAG], { regelIds: LAGERWELLEN_REGELN.map((r) => r.id) })).toEqual([]);
    expect(pruefeModulStatus([LAGERWELLEN_MODUL_VERTRAG])).toEqual([]);
  });

  it("LAGERWELLEN_REGELN sind vorläufig, ebene betrieb, höchstens hinweis, scope logistik+produktion", () => {
    expect(LAGERWELLEN_REGELN.map((r) => r.id)).toEqual([
      "LAGER-BESETZUNG-01",
      "LAGER-QUAL-01",
      "LAGER-SPITZENLAST-01",
    ]);
    for (const r of LAGERWELLEN_REGELN) {
      expect(r).toMatchObject({
        modul: "lagerwellen",
        pruefstatus: "provisional",
        hoechsteStufe: "hinweis",
        ebene: "betrieb",
        regelstand: null,
        scope: { branche: ["logistik", "produktion"] },
      });
    }
  });
});

describe("Art.-16-Wertschema (bekannteWelle & bekannteWelleOderListe)", () => {
  const m = mandant();

  it("Positiv: bekannte Einzelwelle, nicht-überlappende und aneinandergrenzende Liste", () => {
    expect(bekannteWelle({ bereich: "wareneingang", welle: "w-frueh" }, m)).toBe(true);
    expect(bekannteWelleOderListe({ bereich: "wareneingang", welle: "w-spitze" }, m)).toBe(true);
    expect(bekannteWelleOderListe([
      { bereich: "wareneingang", welle: "w-frueh" },
      { bereich: "wareneingang", welle: "w-spitze" },
    ], m)).toBe(true);
  });

  it("Negativ: unbekannt, falsches Feld, leer, doppelt, Überlappung, Prototyp-Schlüssel", () => {
    expect(bekannteWelle({ bereich: "unbekannt", welle: "w-frueh" }, m)).toBe(false);
    expect(bekannteWelle({ bereich: "wareneingang", welle: "unbekannt" }, m)).toBe(false);
    expect(bekannteWelle({ bereich: "wareneingang", welle: "w-frueh", extra: 1 }, m)).toBe(false);
    expect(bekannteWelle("w-frueh", m)).toBe(false);
    expect(bekannteWelle(null, m)).toBe(false);
    expect(bekannteWelleOderListe([], m)).toBe(false);
    expect(bekannteWelleOderListe([
      { bereich: "wareneingang", welle: "w-frueh" },
      { bereich: "wareneingang", welle: "w-frueh" },
    ], m)).toBe(false);
    expect(bekannteWelleOderListe(JSON.parse('{"bereich":"wareneingang","welle":"w-frueh","__proto__":{}}'), m)).toBe(false);

    const ueberlappend = mandant({
      bereiche: [{
        id: "b1",
        name: "B1",
        rampen: 2,
        wellen: [
          { id: "a", name: "A", von: "08:00", bis: "12:00", soll: 1 },
          { id: "b", name: "B", von: "11:00", bis: "14:00", soll: 1 },
        ],
      }],
    });
    expect(bekannteWelleOderListe([
      { bereich: "b1", welle: "a" },
      { bereich: "b1", welle: "b" },
    ], ueberlappend)).toBe(false);
  });
});

describe("Validierung & Schreibweg (lagerwellenZusammen)", () => {
  it("Positiv: Bereich+Welle anlegen, Plan zuordnen, aneinandergrenzende Liste speichern", () => {
    const leer = mandant({ bereiche: [], plan: {} });
    const res1 = lagerwellenZusammen(leer, { lagerbereiche: BEREICHE }, { orgEdit: true }, { heute: HEUTE });
    expect(res1.grund).toBeUndefined();
    expect(res1.mandant.lagerbereiche).toEqual(BEREICHE);

    const res2 = lagerwellenZusammen(
      res1.mandant,
      {
        wellenPlan: {
          [`person-lager-01|${HEUTE}`]: [
            { bereich: "wareneingang", welle: "w-frueh" },
            { bereich: "wareneingang", welle: "w-spitze" },
          ],
        },
      },
      ["plan.edit"],
      { heute: HEUTE },
    );
    expect(res2.grund).toBeUndefined();
    expect(res2.mandant.wellenPlan[`person-lager-01|${HEUTE}`]).toHaveLength(2);
  });

  it("Negativ: fail-closed ohne org.edit/plan.edit; plan.edit darf lagerbereiche nicht ändern", () => {
    const m = mandant({ bereiche: [] });
    expect(lagerwellenZusammen(m, { lagerbereiche: BEREICHE }, null, { heute: HEUTE }).code).toBe("BERECHTIGUNG_FEHLT");
    expect(lagerwellenZusammen(m, { lagerbereiche: BEREICHE }, {}, { heute: HEUTE }).code).toBe("BERECHTIGUNG_FEHLT");
    expect(lagerwellenZusammen(m, { lagerbereiche: BEREICHE }, ["staff.view"], { heute: HEUTE }).code).toBe("BERECHTIGUNG_FEHLT");
    expect(lagerwellenZusammen(m, { lagerbereiche: BEREICHE }, { planEdit: true }, { heute: HEUTE }).code).toBe("BERECHTIGUNG_FEHLT");
    expect(lagerwellenZusammen(m, { wellenPlan: { [`person-lager-01|${HEUTE}`]: { bereich: "x", welle: "y" } } }, [], { heute: HEUTE }).code).toBe("BERECHTIGUNG_FEHLT");
  });

  it("Negativ: Waisenschutz verhindert Entfernen einer belegten Welle oder eines Bereichs", () => {
    const m = mandant({ plan: { [`person-lager-01|${HEUTE}`]: { bereich: "wareneingang", welle: "w-frueh" } } });
    const ohneFrueh = [{ ...BEREICHE[0], wellen: [BEREICHE[0].wellen[1]] }];
    const r1 = lagerwellenZusammen(m, { lagerbereiche: ohneFrueh }, { orgEdit: true }, { heute: HEUTE });
    expect(r1.code).toBe("WAISEN_VERWEIS");
    expect(r1.grund).not.toContain("Anna");
    expect(r1.grund).not.toContain("person-lager-01");

    const r2 = lagerwellenZusammen(m, { lagerbereiche: [] }, { orgEdit: true }, { heute: HEUTE });
    expect(r2.code).toBe("WAISEN_VERWEIS");
  });

  it("Negativ: pruefeModul lehnt inaktives Modul mit MODUL_INAKTIV ab", () => {
    const aus = mandant({ an: false, bereiche: [] });
    expect(lagerwellenZusammen(aus, { lagerbereiche: BEREICHE }, { orgEdit: true }, { heute: HEUTE, pruefeModul: true, module: [LAGERWELLEN_MODUL_VERTRAG] }).code).toBe("MODUL_INAKTIV");
    expect(lagerwellenZusammen(mandant({ bereiche: [] }), { lagerbereiche: BEREICHE }, { orgEdit: true }, { heute: HEUTE, module: [] }).code).toBe("MODUL_INAKTIV");
  });

  it("Negativ: ungültige Rampen, Sollwerte, Zeitfenster, doppelte IDs, unbekannte Felder, Prototyp-Schlüssel", () => {
    expect(pruefeLagerbereiche([{ id: "b1", name: "B1", rampen: -1 }])).toMatch(/Rampen/);
    expect(pruefeLagerbereiche([{ id: "b1", name: "B1", rampen: LAGERWELLEN_GRENZEN.rampenMax + 1 }])).toMatch(/Rampen/);
    expect(pruefeLagerbereiche([{ id: "b1", name: "B1", rampen: 1.5 }])).toMatch(/Rampen/);
    expect(pruefeLagerbereiche([{ id: "b1", name: "B1", rampen: 2, fremd: true }])).toMatch(/unbekannte/);
    expect(pruefeLagerbereiche([{ id: "b1", name: "B1", rampen: 2, wellen: [{ id: "w1", name: "W1", von: "14:00", bis: "10:00", soll: 1 }] }])).toMatch(/Zeitfenster/);
    expect(pruefeLagerbereiche([{ id: "b1", name: "B1", rampen: 2, wellen: [{ id: "w1", name: "W1", von: "10:00", bis: "10:00", soll: 1 }] }])).toMatch(/Zeitfenster/);
    expect(pruefeLagerbereiche([{ id: "b1", name: "B1", rampen: 2, wellen: [{ id: "w1", name: "W1", von: "25:00", bis: "26:00", soll: 1 }] }])).toMatch(/Zeitfenster/);
    expect(pruefeLagerbereiche([{ id: "b1", name: "B1", rampen: 2, wellen: [{ id: "w1", name: "W1", von: "06:00", bis: "10:00", soll: 0 }] }])).toMatch(/Sollbesetzung/);
    expect(pruefeLagerbereiche([{ id: "b1", name: "B1", rampen: 2, wellen: [{ id: "w1", name: "W1", von: "06:00", bis: "10:00", soll: 1, extra: 1 }] }])).toMatch(/unbekannte/);
    expect(pruefeLagerbereiche([{ id: "b1", name: "B1", rampen: 2 }, { id: "b1", name: "B2", rampen: 2 }])).toMatch(/doppelt/);
    expect(pruefeWellenPlan({ [`person-lager-01|${HEUTE}`]: { bereich: "wareneingang", welle: "w-frueh", x: 1 } }, {}, { lagerbereiche: BEREICHE, heute: HEUTE })).toMatch(/unbekannte/);
    expect(pruefeWellenPlan({ [`unbekannt|${HEUTE}`]: { bereich: "wareneingang", welle: "w-frueh" } }, {}, { lagerbereiche: BEREICHE, personen: PERSONEN, heute: HEUTE })).toMatch(/Person/);
    expect(lagerwellenZusammen(mandant(), JSON.parse('{"__proto__":{"polluted":true}}'), { orgEdit: true }, { heute: HEUTE }).code).toBe("UNBEKANNTES_FELD");
  });
});

describe("Befunde & Tageslage (nur vorläufige branche-Hinweise)", () => {
  it("Inaktives Modul, fremdes Paket, gekündigtes Paket oder leere Modulliste → []", () => {
    expect(lagerwellenAktiv(mandant({ an: false }), [LAGERWELLEN_MODUL_VERTRAG])).toBe(false);
    expect(lagerwellenAktiv(mandant({ pakete: ["sicherheit"] }), [LAGERWELLEN_MODUL_VERTRAG])).toBe(false);
    expect(lagerwellenAktiv(mandant(), [])).toBe(false);
    expect(lagerwellenAktiv(mandant({ pakete: [] }), BRANCHENMODULE)).toBe(false);
    expect(lagerwellenAktiv(mandant(), BRANCHENMODULE)).toBe(true);
    expect(lagerwellenBefunde(mandant({ an: false }), HEUTE, { module: [LAGERWELLEN_MODUL_VERTRAG] })).toEqual([]);
    const kuendigung = { bis: "2026-11", zum: "2026-12", von: "Leitung", datum: "2026-11-01" };
    if (paketBekannt("logistik")) {
      expect(lagerwellenBefunde(mandant({ kuendigungen: { logistik: kuendigung } }), HEUTE, { module: [LAGERWELLEN_MODUL_VERTRAG] })).toEqual([]);
    } else {
      /* Vor Bundle-S ist „logistik“ noch nicht in PAKET_MERKMALE; Kündigungslogik über bekanntes Paket verifizieren. */
      const testVertrag = { ...LAGERWELLEN_MODUL_VERTRAG, pakete: ["sicherheit"] };
      expect(lagerwellenBefunde(mandant({ pakete: ["sicherheit"], kuendigungen: { sicherheit: kuendigung } }), HEUTE, { module: [testVertrag] })).toEqual([]);
    }
  });

  it("Soll erfüllt + Staplerschein & ADR gültig → 0 Befunde", () => {
    const m = mandant({
      plan: {
        [`person-lager-01|${HEUTE}`]: [
          { bereich: "wareneingang", welle: "w-frueh" },
          { bereich: "wareneingang", welle: "w-spitze" },
        ],
        [`p2|${HEUTE}`]: [
          { bereich: "wareneingang", welle: "w-frueh" },
          { bereich: "wareneingang", welle: "w-spitze" },
        ],
      },
    });
    const b = lagerwellenBefunde(m, HEUTE, { module: [LAGERWELLEN_MODUL_VERTRAG] });
    expect(b).toEqual([]);
  });

  it("Soll unterdeckt + Spitzenlast-Hinweis + fehlender Staplerschein/ADR + abgelaufener Nachweis", () => {
    const m = mandant({
      personen: [
        ...PERSONEN,
        { id: "p4", vorname: "Dora", nachname: "Alt", status: "aktiv", qualifikationen: [{ id: "flurfoerderzeug", gueltigBis: "2026-12-01" }, { id: "adr_gefahrgut", gueltigBis: "2026-12-01" }] },
      ],
      plan: {
        [`p3|${HEUTE}`]: { bereich: "wareneingang", welle: "w-spitze" },
        [`p4|${HEUTE}`]: { bereich: "wareneingang", welle: "w-frueh" },
      },
    });
    const b = lagerwellenBefunde(m, HEUTE, { module: [LAGERWELLEN_MODUL_VERTRAG] });
    expect(b.some((x) => x.regelId === "LAGER-BESETZUNG-01" && /1 von 2/.test(x.text))).toBe(true);
    expect(b.some((x) => x.regelId === "LAGER-SPITZENLAST-01" && /Spitzenlast/.test(x.text))).toBe(true);
    expect(b.some((x) => x.regelId === "LAGER-QUAL-01" && /Flurförderzeug/.test(x.text))).toBe(true);
    expect(b.some((x) => x.regelId === "LAGER-QUAL-01" && /ADR Gefahrgut/.test(x.text))).toBe(true);
    for (const f of b) {
      expect(f.art).toBe("branche");
      expect(f.stufe).toBe("hinweis");
      expect(f.sperrt).toBe(false);
    }
  });

  it("Fehlende Nachweisdaten → offen: true (nicht bewertbar)", () => {
    const m = mandant({
      personen: [{ id: "p9", vorname: "Ohne", nachname: "Feld", status: "aktiv" }],
      plan: { [`p9|${HEUTE}`]: { bereich: "wareneingang", welle: "w-frueh" } },
    });
    const b = lagerwellenBefunde(m, HEUTE, { module: [LAGERWELLEN_MODUL_VERTRAG] });
    expect(b.some((x) => x.regelId === "LAGER-QUAL-01" && x.offen === true)).toBe(true);
  });

  it("Abgelaufene und fehlende qualNachweise (ablauf, vorhanden, nurStatus) werden nicht übersteuert", () => {
    const mOhneKat = mandant({
      personen: [
        {
          id: "p-abg",
          vorname: "Eva",
          nachname: "Ablauf",
          status: "aktiv",
          qualifikationen: ["flurfoerderzeug"],
          qualNachweise: [{ qualId: "flurfoerderzeug", ablauf: "2026-12-01" }],
        },
      ],
      plan: { [`p-abg|${HEUTE}`]: { bereich: "wareneingang", welle: "w-frueh" } },
    });
    expect(lagerwellenBefunde(mOhneKat, HEUTE, { module: [LAGERWELLEN_MODUL_VERTRAG] })
      .some((x) => x.regelId === "LAGER-QUAL-01" && /Flurförderzeug/.test(x.text))).toBe(true);

    const mMitKat = {
      ...mandant({
        personen: [
          {
            id: "p-nur",
            vorname: "Kai",
            nachname: "Status",
            status: "aktiv",
            qualifikationen: ["flurfoerderzeug"],
            qualNachweise: [{ qualId: "flurfoerderzeug", vorhanden: false }],
          },
        ],
        plan: { [`p-nur|${HEUTE}`]: { bereich: "wareneingang", welle: "w-frueh" } },
      }),
      qualifikationen: [{ id: "flurfoerderzeug", name: "Flurförderzeug", nurStatus: true }],
    };
    expect(lagerwellenBefunde(mMitKat, HEUTE, { module: [LAGERWELLEN_MODUL_VERTRAG] })
      .some((x) => x.regelId === "LAGER-QUAL-01" && /Flurförderzeug/.test(x.text))).toBe(true);

    mMitKat.personen[0].qualNachweise = [{ qualId: "flurfoerderzeug", vorhanden: true }];
    expect(lagerwellenBefunde(mMitKat, HEUTE, { module: [LAGERWELLEN_MODUL_VERTRAG] })
      .some((x) => x.regelId === "LAGER-QUAL-01")).toBe(false);
  });

  it("Rampen-Überbelegung (3 parallele Wellen bei 2 Rampen) & Doppelbuchung einer Person (PII-frei)", () => {
    const m = mandant({
      bereiche: [{
        id: "ausgang",
        name: "Warenausgang Süd",
        rampen: 2,
        wellen: [
          { id: "a", name: "Welle A", von: "08:00", bis: "12:00", soll: 1 },
          { id: "b", name: "Welle B", von: "09:00", bis: "13:00", soll: 1 },
          { id: "c", name: "Welle C", von: "10:00", bis: "14:00", soll: 1 },
        ],
      }],
      plan: {
        [`person-lager-01|${HEUTE}`]: [
          { bereich: "ausgang", welle: "a" },
          { bereich: "ausgang", welle: "b" },
        ],
        [`p2|${HEUTE}`]: { bereich: "ausgang", welle: "c" },
      },
    });
    const lage = lagerwellenLage(m, HEUTE, { module: [LAGERWELLEN_MODUL_VERTRAG] });
    expect(lage.bereiche[0].maxParalleleWellen).toBe(3);
    expect(lage.bereiche[0].rampenUeberbelegt).toBe(true);
    expect(lage.doppelbuchungen).toBe(1);
    expect(lage.befunde.some((x) => x.regelId === "LAGER-SPITZENLAST-01" && /Rampen-Überbelegung/.test(x.text))).toBe(true);
    const dopp = lage.befunde.find((x) => /Doppelbuchung/.test(x.text));
    expect(dopp).toBeTruthy();
    expect(dopp.text).not.toContain("Anna");
    expect(dopp.text).not.toContain("person-lager-01");
  });
});

describe("HTTP-Handler (/api/lagerwellen)", () => {
  const sLeitung = { rolle: "leitung", person: "person-lager-01", mandantId: "m-log-1", bestand: "raum-1" };
  const sPlaner = { rolle: "planer", person: "p2", mandantId: "m-log-1", bestand: "raum-1" };
  const sMitarbeiter = { rolle: "mitarbeiter", person: "p3", mandantId: "m-log-1", bestand: "raum-1" };
  const sBetriebsrat = { rolle: "betriebsrat", person: "p3", mandantId: "m-log-1", bestand: "raum-1" };
  const sDemo = { rolle: "leitung", person: "person-lager-01", mandantId: "m-log-1", bestand: "raum-1", demo: true };

  const basisBestand = () => ({ mandanten: [mandant({ bereiche: [], plan: {} })] });

  it("Positiv: POST anlegen + GET neuladen + planer schreibt wellenPlan + betriebsrat liest ohne wellenPlan", async () => {
    const ctx = makeDeps({ bestand: basisBestand(), sitzung: sLeitung });
    const post1 = await lagerwellenBehandeln(jsonReq("POST", "/api/lagerwellen", { tag: HEUTE, lagerbereiche: BEREICHE }), ctx.deps);
    expect(post1.status).toBe(200);
    expect(ctx.getWrites()).toBe(1);
    const d1 = await post1.json();
    expect(d1.lagerbereiche).toHaveLength(1);

    const get1 = await lagerwellenBehandeln(jsonReq("GET", `/api/lagerwellen?tag=${HEUTE}`), ctx.deps);
    expect(get1.status).toBe(200);
    const g1 = await get1.json();
    expect(g1.lagerbereiche).toHaveLength(1);
    expect(g1.lage.bereiche[0].rampen).toBe(2);

    const planerCtx = makeDeps({ bestand: ctx.getState(), sitzung: sPlaner });
    const post2 = await lagerwellenBehandeln(jsonReq("POST", "/api/lagerwellen", {
      tag: HEUTE,
      wellenPlan: { [`person-lager-01|${HEUTE}`]: { bereich: "wareneingang", welle: "w-frueh" } },
    }), planerCtx.deps);
    expect(post2.status).toBe(200);

    const brCtx = makeDeps({ bestand: planerCtx.getState(), sitzung: sBetriebsrat });
    const getBr = await lagerwellenBehandeln(jsonReq("GET", `/api/lagerwellen?tag=${HEUTE}`), brCtx.deps);
    expect(getBr.status).toBe(200);
    const gBr = await getBr.json();
    expect(gBr.lagerbereiche).toEqual([]);
    expect(gBr.wellenPlan).toBeUndefined();
    expect(gBr.lage.bereiche).toEqual([]);
    expect(gBr.lage.doppelbuchungen).toBeNull();
    expect(gBr.lage.unbekannteWellen).toBeNull();
    expect(gBr.befunde).toEqual([]);
  });

  it("P1-2 Rate-Limiting nutzt gültige Arten lesen/schreiben und liefert 429 bei Sperre", async () => {
    const aufrufe = [];
    const ctx = makeDeps({ bestand: basisBestand(), sitzung: sLeitung });
    ctx.deps.bremseFn = async (art, key) => {
      aufrufe.push([art, key]);
      return { frei: false, wartet: 30 };
    };
    const rGet = await lagerwellenBehandeln(jsonReq("GET", `/api/lagerwellen?tag=${HEUTE}`), ctx.deps);
    expect(rGet.status).toBe(429);
    const rPost = await lagerwellenBehandeln(jsonReq("POST", "/api/lagerwellen", { tag: HEUTE, lagerbereiche: BEREICHE }), ctx.deps);
    expect(rPost.status).toBe(429);
    expect(aufrufe.map((x) => x[0])).toEqual(["lesen", "schreiben"]);
    expect(ctx.getWrites()).toBe(0);
  });

  it("P2-2 & P2-4: HTTP nutzt qualGueltig (abgelaufene qualNachweise) und filtert wellenPlan nach tag", async () => {
    const andererTag = "2026-12-25";
    const m = {
      ...mandant({
        plan: {
          [`person-lager-01|${HEUTE}`]: { bereich: "wareneingang", welle: "w-frueh" },
          [`person-lager-01|${andererTag}`]: { bereich: "wareneingang", welle: "w-spitze" },
        },
        personen: [
          {
            id: "person-lager-01",
            vorname: "Anna",
            nachname: "Stapler",
            status: "aktiv",
            qualifikationen: ["flurfoerderzeug"],
            qualNachweise: [{ qualId: "flurfoerderzeug", ablauf: "2026-12-01" }],
          },
        ],
      }),
      qualifikationen: [{ id: "flurfoerderzeug", name: "Flurförderzeug", gueltigMonate: 24 }],
    };
    const ctx = makeDeps({ bestand: { mandanten: [m] }, sitzung: sLeitung });
    const res = await lagerwellenBehandeln(jsonReq("GET", `/api/lagerwellen?tag=${HEUTE}`), ctx.deps);
    expect(res.status).toBe(200);
    const daten = await res.json();
    expect(Object.keys(daten.wellenPlan)).toEqual([`person-lager-01|${HEUTE}`]);
    expect(daten.befunde.some((x) => x.regelId === "LAGER-QUAL-01" && /Flurförderzeug/.test(x.text))).toBe(true);

    m.personen[0].qualNachweise = [{ qualId: "flurfoerderzeug", ablauf: "2027-06-30" }];
    const ctxOk = makeDeps({ bestand: { mandanten: [m] }, sitzung: sLeitung });
    const resOk = await lagerwellenBehandeln(jsonReq("GET", `/api/lagerwellen?tag=${HEUTE}`), ctxOk.deps);
    const datenOk = await resOk.json();
    expect(datenOk.befunde.some((x) => x.regelId === "LAGER-QUAL-01")).toBe(false);
  });

  it("Negativ: 401 unauth, 403 falsche Rolle/Demo/Origin/Planer-Bereiche, 404 fremder Mandant/inaktives Modul, 405 Methode", async () => {
    const unauth = makeDeps({ bestand: basisBestand(), sitzung: null });
    expect((await lagerwellenBehandeln(jsonReq("GET", "/api/lagerwellen"), unauth.deps)).status).toBe(401);

    const ma = makeDeps({ bestand: basisBestand(), sitzung: sMitarbeiter });
    expect((await lagerwellenBehandeln(jsonReq("GET", "/api/lagerwellen"), ma.deps)).status).toBe(403);
    expect((await lagerwellenBehandeln(jsonReq("POST", "/api/lagerwellen", { lagerbereiche: BEREICHE }), ma.deps)).status).toBe(403);

    const br = makeDeps({ bestand: basisBestand(), sitzung: sBetriebsrat });
    expect((await lagerwellenBehandeln(jsonReq("POST", "/api/lagerwellen", { wellenPlan: {} }), br.deps)).status).toBe(403);

    const pl = makeDeps({ bestand: basisBestand(), sitzung: sPlaner });
    expect((await lagerwellenBehandeln(jsonReq("POST", "/api/lagerwellen", { lagerbereiche: BEREICHE }), pl.deps)).status).toBe(403);

    const demo = makeDeps({ bestand: basisBestand(), sitzung: sDemo });
    expect((await lagerwellenBehandeln(jsonReq("GET", "/api/lagerwellen"), demo.deps)).status).toBe(403);

    const leitung = makeDeps({ bestand: basisBestand(), sitzung: sLeitung });
    expect((await lagerwellenBehandeln(jsonReq("POST", "/api/lagerwellen", { lagerbereiche: BEREICHE }, { origin: "https://evil.example" }), leitung.deps)).status).toBe(403);
    expect((await lagerwellenBehandeln(jsonReq("GET", "/api/lagerwellen?mandantId=fremd"), leitung.deps)).status).toBe(404);
    expect((await lagerwellenBehandeln(jsonReq("POST", "/api/lagerwellen", { mandantId: "fremd", lagerbereiche: BEREICHE }), leitung.deps)).status).toBe(404);
    expect((await lagerwellenBehandeln(jsonReq("DELETE", "/api/lagerwellen"), leitung.deps)).status).toBe(405);
    expect((await lagerwellenBehandeln(jsonReq("GET", "/api/andere"), leitung.deps)).status).toBe(404);

    const aus = makeDeps({ bestand: { mandanten: [mandant({ an: false })] }, sitzung: sLeitung });
    expect((await lagerwellenBehandeln(jsonReq("GET", "/api/lagerwellen"), aus.deps)).status).toBe(404);
    expect((await lagerwellenBehandeln(jsonReq("POST", "/api/lagerwellen", { lagerbereiche: BEREICHE }), aus.deps)).status).toBe(404);
  });

  it("Negativ: 422 bei unbekannten Feldern, ungültigem Tag/Zeitfenster/Torezahl, Waisen-Welle und ohne Pfad-/PII-Lecks", async () => {
    const voll = makeDeps({
      bestand: { mandanten: [mandant({ plan: { [`person-lager-01|${HEUTE}`]: { bereich: "wareneingang", welle: "w-frueh" } } })] },
      sitzung: sLeitung,
    });
    const faelle = [
      jsonReq("GET", "/api/lagerwellen?tag=2026-02-30"),
      jsonReq("POST", "/api/lagerwellen", { unbekannt: 1 }),
      jsonReq("POST", "/api/lagerwellen", '{"__proto__":{"x":1}}'),
      jsonReq("POST", "/api/lagerwellen", { lagerbereiche: [{ id: "b1", name: "B", rampen: 999, wellen: [] }] }),
      jsonReq("POST", "/api/lagerwellen", { lagerbereiche: [{ id: "b1", name: "B", rampen: 1, wellen: [{ id: "w", name: "W", von: "15:00", bis: "09:00", soll: 1 }] }] }),
      jsonReq("POST", "/api/lagerwellen", { lagerbereiche: [] }),
    ];
    for (const req of faelle) {
      const res = await lagerwellenBehandeln(req, voll.deps);
      expect(res.status).toBe(422);
      const txt = await res.text();
      expect(txt).not.toMatch(/\/home\/|\/Users\/|\.mjs:|Anna|stack/i);
    }
    expect(voll.getWrites()).toBe(0);
  });
});

describe("Crystal-1.5-Oberfläche (LagerwellenAnsicht)", () => {
  it("0 Hex-Literale, 0 rgb()/hsl()-Literale, nutzt Crystal-1.5-Tokens", () => {
    const quelle = readFileSync(path.join(WURZEL, "src/module/LagerwellenAnsicht.jsx"), "utf8");
    expect(quelle).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(quelle).not.toMatch(/\b(?:rgb|rgba|hsl|hsla)\s*\(/i);
    expect(quelle).toMatch(/var\(--v4-/);
    expect(quelle).toMatch(/crystal15\/Glas\.jsx/);
  });

  it("rendert barrierefrei lesend ohne Formular und schreibend mit Formular", () => {
    const m = mandant({ plan: { [`p3|${HEUTE}`]: { bereich: "wareneingang", welle: "w-spitze" } } });
    const htmlLesen = renderToStaticMarkup(h(LagerwellenAnsicht, { m, tag: HEUTE, module: [LAGERWELLEN_MODUL_VERTRAG] }));
    expect(htmlLesen).toContain("Lager- und Verladewellen");
    expect(htmlLesen).toContain("Wareneingang Nord");
    expect(htmlLesen).toContain("Spitzenlast");
    expect(htmlLesen).toContain("LAGER-QUAL-01");
    expect(htmlLesen).not.toContain("<form");
    expect(htmlLesen).toContain('aria-label="Lager- und Verladewellen am 2026-12-24"');

    const htmlSchreiben = renderToStaticMarkup(h(LagerwellenAnsicht, {
      m,
      tag: HEUTE,
      darfBereiche: true,
      darfPlan: true,
      module: [LAGERWELLEN_MODUL_VERTRAG],
    }));
    expect(htmlSchreiben).toContain("<form");
    expect(htmlSchreiben).toContain("Lagerbereich speichern");
    expect(htmlSchreiben).toContain("Einteilung speichern");
    expect(htmlSchreiben).toContain("Flurförderzeug (Staplerschein)");
    expect(htmlSchreiben).toContain("ADR Gefahrgut");
  });
});
