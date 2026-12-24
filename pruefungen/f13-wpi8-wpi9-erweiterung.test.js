/* ==========================================================================
   54-F13 (WP-I8 / W-OP-30 & WP-I9) — Erweiterungen Erfüllungsbericht & Plan verbessern
   - Einklappen langer Konfliktlisten (ab > 5 Einträgen, barrierefrei mit <details>/<summary>, Crystal-Klassen)
   - Erfüllung je Vorgabe/Monat (einzeln und über mehrere Monate; Kleingruppenschutz)
   - Variantenvergleich-Aufbereitung (nur Zählwerte, keine Prozente/Gesamtnote, „nicht bewertbar“ nie 0)
   - WP-I9: Ziel-Anzeige im Prüfschritt und Rücknahme-Ergebnis (fail closed) sowie präziser Blockregel-Hinweis
   Aufruf: TZ=UTC npx vitest run pruefungen/f13-wpi8-wpi9-erweiterung.test.js --maxWorkers=2
   ========================================================================== */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RT = vi.hoisted(() => ({ aktiv: false, i: 0, slots: [], wartend: [], dirty: false }));
vi.mock("react", async (original) => {
  const R = /** @type {any} */ (await original());
  const slot = (neu) => { const i = RT.i++; if (!(i in RT.slots)) RT.slots[i] = neu(); return RT.slots[i]; };
  const gleich = (a, b) => !!a && !!b && a.length === b.length && a.every((x, k) => Object.is(x, b[k]));
  const useState = (init) => {
    if (!RT.aktiv) return R.useState(init);
    const s = slot(() => ({ w: typeof init === "function" ? init() : init }));
    return [s.w, (x) => { s.w = typeof x === "function" ? x(s.w) : x; RT.dirty = true; }];
  };
  const useRef = (init) => (RT.aktiv ? slot(() => ({ current: init })) : R.useRef(init));
  const useMemo = (fn, deps) => {
    if (!RT.aktiv) return R.useMemo(fn, deps);
    const s = slot(() => ({ deps: null, w: undefined }));
    if (!gleich(s.deps, deps)) { s.w = fn(); s.deps = deps; }
    return s.w;
  };
  const useEffect = (fn, deps) => {
    if (!RT.aktiv) return R.useEffect(fn, deps);
    const s = slot(() => ({ deps: null }));
    if (!gleich(s.deps, deps)) { s.deps = deps; RT.wartend.push(fn); }
  };
  return { ...R, useState, useRef, useMemo, useEffect, default: { ...(R.default || R), useState, useRef, useMemo, useEffect } };
});
vi.mock("../src/speicher.js", () => ({ zugangsdaten: () => ({}) }));

import {
  BERICHT_TEXTE,
  KONFLIKTE_SICHTBAR_MAX,
  VARIANTEN_NAME,
  berichtAnzeige,
  konflikteAufteilen,
  weitereKonflikteTitel,
  vorgabeErfuellungJeMonat,
  vorgabeErfuellungUeberMonate,
  variantenVergleich,
} from "../src/lib/planer-bericht.js";
import { PlanerBerichtKonflikte, PlanerVorgabenMonat, PlanerVariantenVergleich } from "../src/komponenten/planer-bericht-helfer.js";
import { PlanerVorschlagAnsicht } from "../src/ansichten/planer-vorschlag.jsx";
import { PlanerVerbessern, PlanerVerbessernAnsicht, VERBESSERN_TEXTE, verbessernLeerText } from "../src/komponenten/planer-verbessern.jsx";
import { BERICHT_RANGFOLGE, AUSSAGE_VORSCHLAG } from "../server/lib/engine/erfuellungsbericht.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEZ = "2026-12", JAN = "2027-01";
const m = {
  id: "m-f13",
  einstellungen: { kiSteuerung: { betrieb: { an: true }, betriebsratFrage: { antwort: "nein" }, planerSchalter: { an: true } } },
  personen: [{ id: "p-1", vorname: "Mara", nachname: "Muster", rolle: "mitarbeiter" }],
  dienstarten: [{ id: "d-F", name: "Frühdienst" }, { id: "d-N", name: "Nachtdienst" }],
  qualifikationen: [{ id: "q-fk", name: "Fachkraft" }],
  vorgaben: [
    { id: "v-vt-1", name: "Nachtdienste fair" },
    { id: "v-wu-1", name: "Freie Wochenenden" },
    { id: "v-nip-1", name: "Sonderwunsch Büro" },
  ],
  abweichungen: {},
};
const sitz = { rolle: "kunde", zugangRolle: "leitung", mandant: m, person: { id: "l-1", rolle: "leitung", vorname: "L", nachname: "L" } };
const kat = (name, extra) => ({ kategorie: name, rang: BERICHT_RANGFOLGE.indexOf(name), ...extra });
const nachpruef = (name, status, extra = {}) => kat(name, { umfang: "vorschlag", bestandGeprueft: false, geprueft: 20, verletzt: 0, status, ...extra });
const konflikt = (tag, dienstId = "d-F", extra = {}) => ({
  datum: tag, dienstId, art: "besetzung", fehlt: 1, qualFehlt: false, fehlendeQualifikationen: [],
  ursache: "direktMoeglich", regeln: [], wegeStatus: "keine", wege: [], ...extra,
});
function baueBericht(o = {}) {
  const ym = o.ym || DEZ;
  const konflikte = o.konflikte || [];
  const kategorien = o.kategorien || [
    nachpruef("gesetz", "erfuellt", { aussage: AUSSAGE_VORSCHLAG }),
    kat("qualifikation", { stellen: 2, offen: 0, status: "erfuellt" }),
    kat("besetzung", { stellen: 20, voll: 20 - konflikte.length, offen: konflikte.length, bedarf: 20, fehlt: konflikte.length, bedarfOffen: 0, status: konflikte.length ? "offen" : "erfuellt" }),
    nachpruef("muss", "erfuellt", { vorgaben: 2, aussage: AUSSAGE_VORSCHLAG }),
    nachpruef("soll", "verletzt", { verletzt: 1, vorgaben: 1 }),
    kat("verteilung", {
      nachgelagert: true, status: "verletzt", erfuellt: 0, verletzt: 1, nichtBewertbar: 0,
      vorgaben: [{ vorgabeId: "v-vt-1", status: "verletzt", spannweite: 4, maxAbweichung: 2, personen: 6 }],
    }),
    kat("wunsch", {
      status: "verletzt",
      vorgaben: [{ vorgabeId: "v-wu-1", status: "verletzt", erfuellt: 5, nichtErfuellt: 2, unbekannt: 1, personen: 6 }],
    }),
  ];
  return {
    ok: true, ym, startwert: 1,
    massgeblich: o.massgeblich || { kategorie: konflikte.length ? "besetzung" : "soll", status: konflikte.length ? "offen" : "verletzt" },
    erstesProblem: o.erstesProblem === undefined ? { kategorie: konflikte.length ? "besetzung" : "soll", status: konflikte.length ? "offen" : "verletzt" } : o.erstesProblem,
    zusammenfassung: {
      konflikte: { gesamt: konflikte.length, gelistet: konflikte.length, abgeschnitten: false, mitWegen: 0, wegeUnvollstaendig: 0, ursacheUnvollstaendig: 0 },
      ...(o.vorgabenNichtImPlan ? { vorgabenNichtImPlan: o.vorgabenNichtImPlan } : {}),
    },
    kategorien, konflikte,
  };
}
const nachlauf = () => new Promise((r) => setTimeout(r, 0));
const SNAKE = /[A-Za-z]_[A-Za-z]/;

beforeEach(() => { RT.slots = []; RT.wartend = []; RT.i = 0; RT.dirty = false; RT.aktiv = false; });

describe("WP-I8 / W-OP-30: Einklappen langer Konfliktlisten (> 5)", () => {
  it("konflikteAufteilen teilt exakt ab > 5 Einträgen und behandelt Grenzfälle robust", () => {
    expect(KONFLIKTE_SICHTBAR_MAX).toBe(5);
    expect(konflikteAufteilen(null)).toEqual({ sichtbar: [], weitere: [], eingeklappt: false, gesamt: 0 });
    expect(konflikteAufteilen([1, 2, 3, 4, 5])).toEqual({ sichtbar: [1, 2, 3, 4, 5], weitere: [], eingeklappt: false, gesamt: 5 });
    expect(konflikteAufteilen([1, 2, 3, 4, 5, 6])).toEqual({ sichtbar: [1, 2, 3, 4, 5], weitere: [6], eingeklappt: true, gesamt: 6 });
    expect(konflikteAufteilen([1, 2, 3, 4, 5, 6], 0)).toEqual({ sichtbar: [1, 2, 3, 4, 5], weitere: [6], eingeklappt: true, gesamt: 6 });
    expect(weitereKonflikteTitel(1)).toBe("Weitere 1 offene Stelle anzeigen");
    expect(weitereKonflikteTitel(3)).toBe("Weitere 3 offene Stellen anzeigen");
  });

  it("bis 5 offene Stellen in PlanerVorschlagAnsicht: kein <details>, alle direkt sichtbar", () => {
    const k5 = [1, 2, 3, 4, 5].map((t) => konflikt(`2026-12-0${t}`));
    const html = renderToStaticMarkup(h(PlanerVorschlagAnsicht, { m, ym: DEZ, offen: true, bericht: berichtAnzeige(baueBericht({ konflikte: k5 }), null, m, DEZ) }));
    const block = html.slice(html.indexOf('data-testid="planer-bericht"'));
    expect(block).not.toContain("<details");
    expect(block).not.toContain("<summary");
    expect(block).toContain("Fr 04.12.");
    expect(block).toContain("Sa 05.12.");
  });

  it("ab 6 offenen Stellen: 5 direkt sichtbar, Rest barrierefrei in <details>/<summary> mit Crystal-Klassen", () => {
    const k8 = [1, 2, 3, 4, 5, 6, 7, 8].map((t) => konflikt(`2026-12-0${t}`, t % 2 === 0 ? "d-N" : "d-F"));
    const html = renderToStaticMarkup(h(PlanerVorschlagAnsicht, { m, ym: DEZ, offen: true, bericht: berichtAnzeige(baueBericht({ konflikte: k8 }), null, m, DEZ) }));
    const block = html.slice(html.indexOf('data-testid="planer-bericht"'), html.indexOf("</section>", html.indexOf('data-testid="planer-bericht"')));
    const split = block.indexOf("<details");
    expect(split).toBeGreaterThan(-1);
    const oben = block.slice(0, split);
    const unten = block.slice(split);
    expect(oben).toContain("Sa 05.12.");
    expect(oben).not.toContain("So 06.12.");
    expect(unten).toContain('class="c15-bericht-mehr"');
    expect(unten).toContain('data-testid="planer-bericht-konflikte-mehr"');
    expect(unten).toContain('<summary class="c15-bericht-mehr-summary">Weitere 3 offene Stellen anzeigen</summary>');
    expect(unten).toContain('class="c15-bericht-mehr-liste"');
    expect(unten).toContain("So 06.12.");
    expect(unten).toContain("Mo 07.12.");
    expect(unten).toContain("Di 08.12.");
    expect(block).not.toMatch(/ style=|#[0-9a-fA-F]{3,8}\b|Mara|Muster|p-1|d-F|d-N|%|Prozent/);
    expect(block).not.toMatch(SNAKE);
  });

  it("PlanerBerichtKonflikte und crystal.css sind frei von Inline-Stilen und Farbwerten", () => {
    const css = readFileSync(path.join(WURZEL, "src/crystal15/crystal.css"), "utf8");
    const aus = css.slice(css.indexOf(".c15-bericht-mehr"));
    expect(aus).toContain(".c15-bericht-mehr-summary");
    expect(aus).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    expect(renderToStaticMarkup(h(PlanerBerichtKonflikte, { konflikte: [] }))).toContain(BERICHT_TEXTE.keineKonflikte);
  });
});

describe("WP-I8: Erfüllung je Vorgabe und Monat", () => {
  it("einzelner Monat: Verteilung, Wunsch, nicht berücksichtigt, Muss/Soll-Kategoriesummen ohne Rohkennungen", () => {
    const b = baueBericht({ vorgabenNichtImPlan: [{ vorgabeId: "v-nip-1", regelart: "sonder", staerke: "soll", grund: "nicht_im_plan" }] });
    const mo = vorgabeErfuellungJeMonat(b, m, DEZ);
    expect(mo.verfuegbar).toBe(true);
    expect(mo.monatText).toBe("12/2026");
    expect(mo.zaehler).toEqual({ erfuellt: 0, verletzt: 2, nichtBewertbar: 1, nichtImPlan: 1 });
    expect(mo.eintraege.map((e) => [e.name, e.kategorie, e.statusText])).toEqual([
      ["Nachtdienste fair", "verteilung", "Verletzt"],
      ["Freie Wochenenden", "wunsch", "Verletzt"],
      ["Sonderwunsch Büro", "nicht-im-plan", "Nicht bewertbar"],
    ]);
    expect(mo.eintraege[0].detail).toBe("Spannweite 4, erlaubt höchstens 2.");
    expect(mo.eintraege[1].detail).toBe("5 Wunschtage erfüllt, 2 nicht erfüllt, 1 nicht bewertbar.");
    expect(mo.kategorieSummen.find((k) => k.kategorie === "muss")).toMatchObject({ status: "erfuellt_im_vorschlag", aktiveVorgaben: 2 });
    const json = JSON.stringify(mo);
    expect(json).not.toMatch(/v-vt-1|v-wu-1|v-nip-1|Mara|%|Prozent/);
    const html = renderToStaticMarkup(h(PlanerVorgabenMonat, { modell: mo }));
    expect(html).toContain('data-testid="planer-bericht-vorgaben"');
    expect(html).toContain("Erfüllung je Vorgabe und Monat (12/2026)");
    expect(html).not.toMatch(/ style=|v-vt-1|v-wu-1|v-nip-1/);
  });

  it("Kleingruppenschutz, unbekannte Kennungen und falscher/ungültiger Monat (fail closed)", () => {
    const klein = baueBericht({
      kategorien: [
        kat("verteilung", { status: "verletzt", erfuellt: 0, verletzt: 1, nichtBewertbar: 0, vorgaben: [{ vorgabeId: "v-geheim", status: "verletzt", kleineGruppe: true, spannweite: 9, maxAbweichung: 1 }] }),
        kat("wunsch", { status: "verletzt", vorgaben: [{ vorgabeId: "v-wu-x", status: "verletzt", kleineGruppe: true, erfuellt: 2, nichtErfuellt: 3, unbekannt: 0 }] }),
      ],
    });
    const mo = vorgabeErfuellungJeMonat(klein, m, DEZ);
    expect(mo.eintraege[0].name).toBe("Verteilungsvorgabe");
    expect(mo.eintraege[0].detail).toBe(BERICHT_TEXTE.kleineGruppe);
    expect(mo.eintraege[1].name).toBe("Wunschvorgabe");
    expect(mo.eintraege[1].detail).toBe(BERICHT_TEXTE.kleineGruppe);
    expect(JSON.stringify(mo)).not.toMatch(/v-geheim|v-wu-x|Spannweite|Wunschtage/);
    expect(vorgabeErfuellungJeMonat(klein, m, JAN).verfuegbar).toBe(false);
    expect(vorgabeErfuellungJeMonat({ ok: false }, m, DEZ).verfuegbar).toBe(false);
  });

  it("Aggregation über mehrere Monate sortiert aufsteigend und zählt ungültige ehrlich", () => {
    const agg = vorgabeErfuellungUeberMonate([baueBericht({ ym: JAN }), { ok: false }, baueBericht({ ym: DEZ })], m);
    expect(agg.monate.map((x) => x.ym)).toEqual([DEZ, JAN]);
    expect(agg.gesamt).toEqual({ monateVerfuegbar: 2, monateNichtVerfuegbar: 1, erfuellt: 0, verletzt: 4, nichtBewertbar: 0, nichtImPlan: 0 });
  });
});

describe("WP-I8: Variantenvergleich-Aufbereitung", () => {
  it("einzelne Variante ist ehrlich nicht vergleichbar (keine erfundenen Varianten)", () => {
    const v = variantenVergleich([{ schluessel: "ausgewogen", bericht: baueBericht() }], m, DEZ);
    expect(v).toMatchObject({ anzahl: 1, verfuegbarAnzahl: 1, vergleichbar: false, hinweis: BERICHT_TEXTE.variantenEineVariante });
    expect(v.spalten[0].name).toBe(VARIANTEN_NAME.ausgewogen);
  });

  it("mehrere Varianten: reine Zählwerte in Rangfolge; „nicht bewertbar“ wird nie als 0 verglichen; Kleingruppenschutz greift", () => {
    const vA = baueBericht({ konflikte: [konflikt("2026-12-01"), konflikt("2026-12-02")] });
    const vB = baueBericht({
      konflikte: [konflikt("2026-12-01")],
      kategorien: [
        nachpruef("gesetz", "erfuellt", { aussage: AUSSAGE_VORSCHLAG }),
        kat("qualifikation", { stellen: 2, offen: 0, status: "erfuellt" }),
        kat("besetzung", { stellen: 20, voll: 19, offen: 1, bedarf: 20, fehlt: 1, bedarfOffen: 0, status: "offen" }),
        nachpruef("muss", "erfuellt", { vorgaben: 2, aussage: AUSSAGE_VORSCHLAG }),
        nachpruef("soll", "nicht-bewertbar", { grund: "vorgaben_nicht_vollstaendig_geprueft" }),
        kat("verteilung", { nachgelagert: true, status: "erfuellt", erfuellt: 1, verletzt: 0, nichtBewertbar: 0, vorgaben: [] }),
        kat("wunsch", { status: "verletzt", vorgaben: [{ vorgabeId: "v-wu-1", status: "verletzt", kleineGruppe: true, erfuellt: 1, nichtErfuellt: 5 }] }),
      ],
    });
    const vg = variantenVergleich([
      { schluessel: "ausgewogen", bericht: vA },
      { schluessel: "stabil", bericht: vB },
      { schluessel: "unbekannt_roh", bericht: null, grund: "aufwand" },
    ], m, DEZ);
    expect(vg).toMatchObject({ anzahl: 3, verfuegbarAnzahl: 2, nichtVerfuegbarAnzahl: 1, vergleichbar: true });
    expect(vg.spalten[2]).toMatchObject({ name: "Variante nicht bezeichnet", verfuegbar: false });
    const bes = vg.unterschiede.find((u) => u.feld === "besetzungOffen");
    expect(bes).toMatchObject({ status: "unterschied", kleinsterWert: 1 });
    const soll = vg.unterschiede.find((u) => u.feld === "sollVerletzt");
    expect(soll).toMatchObject({ status: "nicht-vergleichbar", kleinsterWert: null });
    const wunsch = vg.unterschiede.find((u) => u.feld === "wunschNichtErfuellt");
    expect(wunsch).toMatchObject({ status: "nicht-vergleichbar", kleinsterWert: null });
    expect(wunsch.werte[1].text).toBe(BERICHT_TEXTE.kleineGruppe);
    const html = renderToStaticMarkup(h(PlanerVariantenVergleich, { vergleich: vg }));
    expect(html).toContain('data-testid="planer-bericht-varianten"');
    expect(html).toContain("Ausgewogen");
    expect(html).toContain("Möglichst stabil");
    expect(html).not.toMatch(/ style=|unbekannt_roh|v-wu-1|Mara|%/);
  });
});

describe("WP-I9: Ziel im Prüfschritt & Rücknahme-Ergebnis sowie Blockregel-Hinweis", () => {
  const PU = `pu-${"d".repeat(32)}`;
  const VV = `vv-${"e".repeat(32)}`;
  const WARNUNG = { befunde: { gesetz: 0, qualifikation: 0, muss: 0, sonstige: 0, nichtBewertbar: 0 }, unterbesetzt: [], vollstaendigBewertbar: false, nichtBewertet: ["wunsch"] };
  const EINTRAG = { uebernahme: PU, ym: DEZ, anzahl: 1, von: "2026-12-10", bis: "2026-12-10", rueckgaengigBis: "2027-01-07", gesperrt: null, ziel: "entwurf" };

  it("Prüfschritt zeigt effektives Ziel (Prüfantwort vor Listen-Ziel, fail closed bei unbekanntem Ziel)", () => {
    const liste = { zeilen: [], zaehler: "", grenze: false, ziel: "plan" };
    const e = renderToStaticMarkup(h(PlanerVerbessernAnsicht, { ym: DEZ, offen: true, liste, auswahl: [0], geprueft: { anzahl: 1, ziel: "entwurf", nichtBewertet: ["Wünsche"] } }));
    expect(e).toContain('data-testid="planer-verbessern-geprueft-ziel"');
    expect(e).toContain(VERBESSERN_TEXTE.geprueftZielEntwurf);
    const p = renderToStaticMarkup(h(PlanerVerbessernAnsicht, { ym: DEZ, offen: true, liste, auswahl: [0], geprueft: { anzahl: 1, ziel: "plan", nichtBewertet: ["Wünsche"] } }));
    expect(p).toContain(VERBESSERN_TEXTE.geprueftZielPlan);
    const u = renderToStaticMarkup(h(PlanerVerbessernAnsicht, { ym: DEZ, offen: true, liste: { ...liste, ziel: null }, auswahl: [0], geprueft: { anzahl: 1, ziel: null, nichtBewertet: ["Wünsche"] } }));
    expect(u).not.toContain('data-testid="planer-verbessern-geprueft-ziel"');
  });

  it("rücknahme-Ergebnis übernimmt ziel vom Server (entwurf vs plan vs unbekannt)", async () => {
    const laufen = async (rueckZiel) => {
      RT.slots = []; RT.wartend = []; RT.i = 0; RT.dirty = false;
      const akt = {
        planerVerbessernErzeugen: vi.fn(async () => ({ ok: true, daten: { ok: true, vorschlag: VV, aenderungen: [] } })),
        planerVerbessernRueckgaengigListe: vi.fn(async () => ({ ok: true, daten: { eintraege: [EINTRAG] } })),
        planerVerbessernRueckgaengigPruefen: vi.fn(async () => ({ ok: true, daten: { ok: true, geprueft: true, anzahl: 1, ziel: "entwurf", warnung: WARNUNG } })),
        planerVerbessernRueckgaengigAusfuehren: vi.fn(async () => ({ ok: true, daten: { ok: true, geschrieben: true, anzahl: 1, zeitraum: { von: "2026-12-10", bis: "2026-12-10" }, ...(rueckZiel === undefined ? {} : { ziel: rueckZiel }), warnung: WARNUNG } })),
      };
      let props = { m, ym: DEZ, sitz, akt, startOffen: true, freigegeben: true };
      const rendere = () => {
        let out = null;
        for (let n = 0; n < 12; n++) {
          RT.aktiv = true; RT.i = 0; RT.dirty = false;
          try { out = PlanerVerbessern(props).props; } finally { RT.aktiv = false; }
          RT.wartend.splice(0).forEach((f) => f());
          if (!RT.dirty) break;
        }
        return out;
      };
      rendere(); await nachlauf();
      let p = rendere();
      await p.onRueckPruefen(PU); await nachlauf();
      p = rendere();
      await p.onRueckBestaetigen(); await nachlauf();
      return rendere();
    };

    const ent = await laufen("entwurf");
    expect(ent.rueckErgebnis.ziel).toBe("entwurf");
    const entHtml = renderToStaticMarkup(h(PlanerVerbessernAnsicht, ent));
    expect(entHtml).toContain("Rücknahme im Entwurf gespeichert: 1 Änderung");
    expect(entHtml).toContain('data-testid="planer-verbessern-rueck-ziel"');
    expect(entHtml).toContain(VERBESSERN_TEXTE.rueckErgebnisEntwurfText);
    expect(entHtml).toMatch(/data-testid="planer-verbessern-ansage">[^<]*Der veröffentlichte Plan bleibt unverändert\./);

    const plan = await laufen("plan");
    expect(plan.rueckErgebnis.ziel).toBe("plan");
    const planHtml = renderToStaticMarkup(h(PlanerVerbessernAnsicht, plan));
    expect(planHtml).toContain("Rücknahme gespeichert: 1 Änderung");
    expect(planHtml).not.toContain('data-testid="planer-verbessern-rueck-ziel"');

    const unb = await laufen("veroeffentlicht");
    expect(unb.rueckErgebnis.ziel).toBeNull();
    expect(renderToStaticMarkup(h(PlanerVerbessernAnsicht, unb))).not.toContain('data-testid="planer-verbessern-rueck-ziel"');
  });

  it("Blockregel-Hinweis in verbessernLeerText unterscheidet präzise angeheftet vs Muss-Vorgabe", () => {
    expect(verbessernLeerText({ ergebnisArt: "blockiert", konflikte: 2, blockiert: 2, angeheftet: 2 })).toContain("(angeheftet)");
    expect(verbessernLeerText({ ergebnisArt: "blockiert", konflikte: 2, blockiert: 2, angeheftet: 0 })).toContain("Block-, Muster- oder Zählregel");
    expect(verbessernLeerText({ ergebnisArt: "blockiert", konflikte: 3, blockiert: 2, angeheftet: 1 })).toContain("angeheftet oder durch eine Muss-Vorgabe geschützt – etwa eine Block-, Muster- oder Zählregel");
  });
});
