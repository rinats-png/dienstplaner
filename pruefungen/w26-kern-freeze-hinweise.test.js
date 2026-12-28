/* ==========================================================================
   W26-KERN — E-3-Grenzenmaske ohne „undefined“, sauberer kontoModus-Reset
   sowie eingefrorene Bereitschafts-Begleitfelder (Schema 3) und
   nicht-blockierende datevHinweise.

   Deckt ab:
     A.1  GrenzeEinstellung für ausgleichsWochen (ohne gesetzMax):
          Fallback auf schema.max (26) und gs.einheit ("Wochen"), kein
          „undefined“, kein fehlerhafter gesetzText-Satz. Bestehende
          Stunden-Masken mit gesetzMax bleiben unverändert.
     A.2  AuswahlGrenzeEinstellung: Reset von kontoModus auf „aus“ (Speichern
          wie auch „Auf Vorgabe zurücksetzen“) bereinigt grundlagen.kontoModus
          sauber über branchenmoduleZusammen (andere Grundlagen bleiben).
     B.1  Schema-3-Freeze friert bereitschaftArbeitszeit, bereitschaftKonto,
          bereitschaftKontoModus, bereitschaftUngeklaert und
          bereitschaftOhneGrundlage mit ein; Monate ohne Bereitschaft bleiben
          ohne Zusatzfelder (rückwärtskompatibel).
     B.2  istStunden liest in abgeschlossenen Schema-3-Monaten die eingefrorenen
          Begleitfelder (statt des aktuellen kontoModus); alte Schema-3-Freezes
          ohne Begleitfelder leaken den heutigen kontoModus ebenfalls nicht.
     B.3  datevHinweise meldet bereitschaftKontoOhneGrundlage und
          bereitschaftUngeklaert als nicht-blockierende Warnungen, ohne das
          8-spaltige DATEV-CSV-Format zu verändern.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const hook = vi.hoisted(() => ({ aktiv: false, zustand: undefined, set: null }));
vi.mock("react", async (orig) => {
  const actual = await orig();
  return {
    ...actual,
    useState: (init) => {
      if (!hook.aktiv) return actual.useState(init);
      if (hook.zustand === undefined) hook.zustand = typeof init === "function" ? init() : init;
      hook.set = (v) => { hook.zustand = typeof v === "function" ? v(hook.zustand) : v; };
      return [hook.zustand, hook.set];
    },
  };
});

import { BranchenModule, GrenzeEinstellung, AuswahlGrenzeEinstellung } from "../src/module/kern.jsx";
import { BRANCHENMODULE, AUSGLEICHS_RECHTSGRUNDLAGEN, branchenmoduleZusammen } from "../server/lib/branchenmodule.mjs";
import { istEinfrieren, datevAusFreeze, datevHinweise } from "../server/lib/isteinfrieren.mjs";
import { istStunden } from "../server/lib/engine/plan.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { datevCSV } from "../src/lib/fachlogik.js";
import { branchenbestand } from "./hilfen/branchenbetrieb.mjs";

const STUFEN = [
  { id: "B", name: "Stufe B", art: "bereitschaft", faktor: 0.25, quelle: "Tarif X" },
  { id: "O", name: "ohne Tarifwert", art: "bereitschaft", faktor: null },
];
const DIENST = (extra = {}) => ({ stufe: "B", beginn: "16:00", ende: "08:00", ...extra });
const GRUNDLAGE_HOECHST = { art: "tarifvertrag", bezeichnung: "TV Klinik", fundstelle: "§ 7 Abs. 1", gueltigVon: "2026-01-01" };
const GRUNDLAGE_AUSGLEICH = { art: "betriebsvereinbarung", bezeichnung: "BV Ausgleich", fundstelle: "Nr. 4.2", gueltigVon: "2026-01-01" };
const GRUNDLAGE_KONTO = { art: "betriebsvereinbarung", bezeichnung: "BV Konto", fundstelle: "Nr. 3.1", gueltigVon: "2026-01-01" };

const BEREIT_MOD = BRANCHENMODULE.find((x) => x.id === "bereitschaftsdienst");

function betrieb({
  grenze = 0,
  ausgleichsWochen = undefined,
  ausgleichGrundlage = GRUNDLAGE_AUSGLEICH,
  kontoModus = "aus",
  kontoGrundlage = GRUNDLAGE_KONTO,
  bereitschaft = {},
  stufen = STUFEN,
} = {}) {
  const parameter = {
    ...(grenze ? { hoechstArbeitszeitStunden: grenze } : {}),
    ...(ausgleichsWochen !== undefined ? { ausgleichsWochen } : {}),
    kontoModus,
  };
  const grundlagen = {
    ...(grenze ? { hoechstArbeitszeitStunden: GRUNDLAGE_HOECHST } : {}),
    ...(ausgleichsWochen !== undefined && ausgleichsWochen !== 1 && ausgleichGrundlage ? { ausgleichsWochen: ausgleichGrundlage } : {}),
    ...(kontoModus !== "aus" && kontoGrundlage ? { kontoModus: kontoGrundlage } : {}),
  };
  const m = branchenbestand({
    pakete: ["klinik"],
    branchenmodule: {
      bereitschaftsdienst: {
        an: true,
        parameter,
        ...(Object.keys(grundlagen).length ? { grundlagen } : {}),
      },
    },
  }).mandanten[0];
  m.dienstarten = [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00" }];
  m.qualifikationen = [];
  m.personen = m.personen.map((p) => ({ qualifikationen: [], personalnummer: p.id, ...p, wochenstunden: 40 }));
  m.bereitschaftStufen = stufen;
  m.bereitschaft = bereitschaft;
  m.einstellungen = { ...m.einstellungen, kontobeginn: "2026-11-01" };
  return m;
}

const a1 = (m) => m.personen.find((p) => p.id === "a1");

/** Sammelt Rekursiv alle React-Elemente eines Baums. */
function sammle(node, out = []) {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) { for (const x of node) sammle(x, out); return out; }
  out.push(node);
  const c = node.props && node.props.children;
  if (c !== undefined) sammle(c, out);
  return out;
}

function rendereAuswahl(m, setze, alterStand) {
  const e = m.einstellungen.branchenmodule.bereitschaftsdienst;
  hook.aktiv = true;
  if (alterStand !== undefined) hook.zustand = alterStand;
  else hook.zustand = undefined;
  try {
    const baum = AuswahlGrenzeEinstellung({
      m, mod: BEREIT_MOD, k: "kontoModus", schema: BEREIT_MOD.parameter.kontoModus,
      e, liste: BRANCHENMODULE, darfAendern: true, setze,
    });
    return { baum, zustand: hook.zustand };
  } finally {
    hook.aktiv = false;
  }
}

describe("A.1 — GrenzeEinstellung ohne gesetzMax (ausgleichsWochen)", () => {
  it("rendert schema.max (26) und Einheit „Wochen“ ohne „undefined“ oder defekten gesetzText", () => {
    const m = betrieb({ grenze: 48, ausgleichsWochen: 4 });
    const html = renderToStaticMarkup(h(GrenzeEinstellung, {
      m, mod: BEREIT_MOD, k: "ausgleichsWochen", schema: BEREIT_MOD.parameter.ausgleichsWochen,
      e: m.einstellungen.branchenmodule.bereitschaftsdienst, liste: BRANCHENMODULE, darfAendern: true, setze: () => {},
    }));
    const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(text).not.toContain("undefined");
    expect(text).not.toContain(": ."); // kollision-ok: festes Satzzeichen-Muster gegen fehlenden Wert, keine Zufalls-ID
    expect(text).toContain("Wert in Wochen (höchstens 26)");
    expect(text).toContain("4 Wochen · betriebliche Grenze nach Betriebsvereinbarung „BV Ausgleich“ (Nr. 4.2)");
    expect(text).not.toMatch(/gesetzliche[rs]? Schutzniveau/i);
  });

  it("Vorgabewert (keine Abweichung) und abgelaufene Grundlage zeigen ebenfalls kein „undefined“", () => {
    const mVorgabe = betrieb({ grenze: 48 });
    const htmlVorgabe = renderToStaticMarkup(h(GrenzeEinstellung, {
      m: mVorgabe, mod: BEREIT_MOD, k: "ausgleichsWochen", schema: BEREIT_MOD.parameter.ausgleichsWochen,
      e: mVorgabe.einstellungen.branchenmodule.bereitschaftsdienst, liste: BRANCHENMODULE, darfAendern: true, setze: () => {},
    }));
    expect(htmlVorgabe).not.toContain("undefined");
    expect(htmlVorgabe).toContain("Keine Abweichung eingetragen (Vorgabe: 1).");

    const mAusserhalb = betrieb({
      grenze: 48, ausgleichsWochen: 4,
      ausgleichGrundlage: { ...GRUNDLAGE_AUSGLEICH, gueltigVon: "2020-01-01", gueltigBis: "2020-12-31" },
    });
    const htmlAusserhalb = renderToStaticMarkup(h(GrenzeEinstellung, {
      m: mAusserhalb, mod: BEREIT_MOD, k: "ausgleichsWochen", schema: BEREIT_MOD.parameter.ausgleichsWochen,
      e: mAusserhalb.einstellungen.branchenmodule.bereitschaftsdienst, liste: BRANCHENMODULE, darfAendern: true, setze: () => {},
    }));
    expect(htmlAusserhalb).not.toContain("undefined");
    expect(htmlAusserhalb).toContain("4 Wochen · betriebliche Grenze nach Betriebsvereinbarung");
    expect(htmlAusserhalb).toContain("gilt heute nicht, nicht geprüft.");
  });

  it("GrenzeEinstellung mit gesetzMax (hoechstSpanneStunden) behält bestehenden Wortlaut", () => {
    const m = branchenbestand({
      pakete: ["klinik"],
      branchenmodule: { geteilterdienst: { an: true, parameter: { hoechstSpanneStunden: 12 }, grundlagen: { hoechstSpanneStunden: GRUNDLAGE_HOECHST } } },
    }).mandanten[0];
    const html = renderToStaticMarkup(h(BranchenModule, {
      sitz: { mandant: m, person: m.personen[0], rolle: "leitung" },
      akt: new Proxy({}, { get: () => () => undefined }), darf: () => true,
    }));
    expect(html).toContain("Grenze in Stunden (höchstens 13)");
    expect(html).toContain("12 h · betriebliche Grenze nach Tarifvertrag");
    expect(html).toContain("Ohne Grundlage gilt keine betriebliche Grenze.");
  });
});

describe("A.2 — AuswahlGrenzeEinstellung bereinigt grundlagen.kontoModus beim Reset", () => {
  it("Speichern von „aus“ nach „arbeitszeit“ löscht grundlagen.kontoModus vollständig im Serverbestand", () => {
    const m = betrieb({ kontoModus: "arbeitszeit" });
    let gesendet = null;
    const setze = (_id, wert) => { gesendet = wert; };
    const { baum, zustand } = rendereAuswahl(m, setze);
    const select = sammle(baum).find((x) => x.type === "select" && x.props.id === "auswahl-bereitschaftsdienst-kontoModus-wert");
    expect(select).toBeDefined();
    select.props.onChange({ target: { value: "aus" } });

    const { baum: baum2 } = rendereAuswahl(m, setze, { ...zustand, wert: "aus" });
    const speichern = sammle(baum2).find((x) => x.type === "button" && x.props.children === "Auswahl speichern");
    expect(speichern.props.disabled).toBe(false);
    speichern.props.onClick();

    expect(gesendet.parameter.kontoModus).toBe("aus");
    expect(gesendet.grundlagen).toEqual({});

    const neuM = { ...m, einstellungen: { ...m.einstellungen, branchenmodule: { ...m.einstellungen.branchenmodule, bereitschaftsdienst: gesendet } } };
    const res = branchenmoduleZusammen(m, neuM, { rolle: "leitung", person: "l1" }, true);
    expect(res.grund).toBeUndefined();
    const nachher = res.mandant.einstellungen.branchenmodule.bereitschaftsdienst;
    expect(nachher.parameter.kontoModus).toBe("aus");
    expect(nachher.grundlagen).toBeUndefined();
  });

  it("„Auf Vorgabe zurücksetzen“ löscht parameter.kontoModus und grundlagen.kontoModus, behält aber andere Parameter/Grundlagen", () => {
    const m = betrieb({ grenze: 48, kontoModus: "faktor" });
    let gesendet = null;
    const { baum } = rendereAuswahl(m, (_id, wert) => { gesendet = wert; });
    const reset = sammle(baum).find((x) => x.type === "button" && x.props.children === "Auf Vorgabe zurücksetzen");
    reset.props.onClick();

    const neuM = { ...m, einstellungen: { ...m.einstellungen, branchenmodule: { ...m.einstellungen.branchenmodule, bereitschaftsdienst: gesendet } } };
    const res = branchenmoduleZusammen(m, neuM, { rolle: "leitung", person: "l1" }, true);
    expect(res.grund).toBeUndefined();
    const nachher = res.mandant.einstellungen.branchenmodule.bereitschaftsdienst;
    expect(nachher.parameter).toEqual({ hoechstArbeitszeitStunden: 48 });
    expect(nachher.grundlagen).toEqual({ hoechstArbeitszeitStunden: GRUNDLAGE_HOECHST });
  });
});

describe("B — Schema-3-Freeze, eingefrorener kontoModus & nicht-blockierende datevHinweise", () => {
  it("friert alle 5 Bereitschafts-Begleitfelder ein und gibt sie in istStunden trotz späterer Umstellung zurück", () => {
    mitTagesdatum("2026-12-05", () => {
      const mFak = betrieb({
        kontoModus: "faktor",
        bereitschaft: {
          "a1|2026-11-07": DIENST({ inanspruchnahmen: [{ von: "02:00", bis: "04:00" }] }), // 16 h Arb, 5,5 h Konto
          "a1|2026-11-14": { stufe: "O", beginn: "16:00", ende: "20:00" }, // 4 h Arb, Faktor null → ungeklaert
        },
      });
      const fz = istEinfrieren(mFak, "2026-11");
      const fm = fz["a1|2026-11"];
      expect(fm.bereitschaftArbeitszeit).toBe(20);
      expect(fm.bereitschaftKonto).toBe(5.5);
      expect(fm.bereitschaftKontoModus).toBe("faktor");
      expect(fm.bereitschaftUngeklaert).toBe(1);
      expect(fm.bereitschaftOhneGrundlage).toBeUndefined();

      // Abschluss mit Schema 3, danach kontoModus auf „aus“ ändern
      const mAbgGeaendert = {
        ...mFak,
        einstellungen: { ...mFak.einstellungen, branchenmodule: { bereitschaftsdienst: { an: true, parameter: { kontoModus: "aus" } } } },
        monatsabschluss: { "2026-11": { abgeschlossen: true, am: "2026-12-01T10:00:00Z", wer: "l1", stand: "s1", schema: 3 } },
        istEingefroren: fz,
      };
      const ist = istStunden(mAbgGeaendert, a1(mAbgGeaendert), "2026-11");
      expect(ist.bereitschaftArbeitszeit).toBe(20);
      expect(ist.bereitschaftKonto).toBe(5.5);
      expect(ist.bereitschaftKontoModus).toBe("faktor");
      expect(ist.bereitschaftUngeklaert).toBe(1);
      expect(ist.geleistet).toBe(fm.g);
      expect(ist.gesamt).toBe(fm.ig);

      // datevHinweise: bereitschaftUngeklaert als Warnung, kein bereitschaftKontoOhneGrundlage
      const h = datevHinweise(mAbgGeaendert, "2026-11");
      expect(h.bereitschaftUngeklaert).toEqual([expect.objectContaining({ personId: "a1", anzahl: 1 })]);
      expect(h.bereitschaftKontoOhneGrundlage).toBeUndefined();

      // DATEV-CSV bleibt 8-spaltig
      const csv = datevCSV(mAbgGeaendert, "2026-11").replace(/^\uFEFF/, "");
      const zeilen = csv.trimEnd().split("\r\n");
      for (const z of zeilen) expect(z.split(";")).toHaveLength(8);
    });
  });

  it("ohne gültige E-3-Grundlage: friert bereitschaftOhneGrundlage ein und meldet Warnung in datevHinweise", () => {
    mitTagesdatum("2026-12-05", () => {
      const mOhne = betrieb({
        kontoModus: "arbeitszeit",
        kontoGrundlage: null,
        bereitschaft: { "a1|2026-11-07": DIENST() }, // 2 Tage (07.11. + 08.11.) ohne Grundlage
      });
      const fz = istEinfrieren(mOhne, "2026-11");
      const fm = fz["a1|2026-11"];
      expect(fm.bereitschaftArbeitszeit).toBe(16);
      expect(fm.bereitschaftKonto).toBe(0);
      expect(fm.bereitschaftKontoModus).toBe("arbeitszeit");
      expect(fm.bereitschaftOhneGrundlage).toBe(2);

      const mAbg = {
        ...mOhne,
        einstellungen: { ...mOhne.einstellungen, branchenmodule: { bereitschaftsdienst: { an: true, parameter: { kontoModus: "aus" } } } },
        monatsabschluss: { "2026-11": { abgeschlossen: true, am: "2026-12-01T10:00:00Z", wer: "l1", stand: "s1", schema: 3 } },
        istEingefroren: fz,
      };
      const ist = istStunden(mAbg, a1(mAbg), "2026-11");
      expect(ist.bereitschaftKontoModus).toBe("arbeitszeit");
      expect(ist.bereitschaftKonto).toBe(0);
      expect(ist.bereitschaftKontoOhneGrundlage).toBe(2);

      const h = datevHinweise(mAbg, "2026-11");
      expect(h.bereitschaftKontoOhneGrundlage).toEqual([expect.objectContaining({ personId: "a1", anzahl: 2 })]);
      expect(datevAusFreeze(mAbg, "2026-11")).not.toBeNull(); // nicht blockierend
    });
  });

  it("rückwärtskompatibel: alte Schema-3-Einfrierungen ohne Begleitfelder leaken keinen aktuellen kontoModus", () => {
    mitTagesdatum("2026-12-05", () => {
      const mLeer = betrieb({ kontoModus: "aus", bereitschaft: {} });
      const fz = istEinfrieren(mLeer, "2026-11");
      for (const feld of ["bereitschaftArbeitszeit", "bereitschaftKonto", "bereitschaftKontoModus", "bereitschaftUngeklaert", "bereitschaftOhneGrundlage"])
        expect(fz["a1|2026-11"]).not.toHaveProperty(feld);

      // Später wird kontoModus auf arbeitszeit aktiviert und Bereitschaft nachgetragen
      const mSpaeter = {
        ...betrieb({ kontoModus: "arbeitszeit", bereitschaft: { "a1|2026-11-07": DIENST() } }),
        monatsabschluss: { "2026-11": { abgeschlossen: true, am: "2026-12-01T10:00:00Z", wer: "l1", stand: "s1", schema: 3 } },
        istEingefroren: fz,
      };
      const ist = istStunden(mSpaeter, a1(mSpaeter), "2026-11");
      expect(ist.bereitschaftKontoModus).toBeUndefined();
      expect(ist.bereitschaftKonto).toBeUndefined();
      expect(ist.bereitschaftArbeitszeit).toBeUndefined();
      const h = datevHinweise(mSpaeter, "2026-11");
      expect(h.bereitschaftKontoOhneGrundlage).toBeUndefined();
      expect(h.bereitschaftUngeklaert).toBeUndefined();
    });
  });
});

describe("PB-36-06 — GrenzeEinstellung Rechtsgrundlage-Auswahl für ausgleichsKalendermonate", () => {
  function rendereGrenze(m, k, setze, alterStand) {
    const e = m.einstellungen.branchenmodule.bereitschaftsdienst;
    hook.aktiv = true;
    hook.zustand = alterStand;
    try {
      const baum = GrenzeEinstellung({
        m, mod: BEREIT_MOD, k, schema: BEREIT_MOD.parameter[k],
        e, liste: BRANCHENMODULE, darfAendern: true, setze,
      });
      return { baum, zustand: hook.zustand };
    } finally {
      hook.aktiv = false;
    }
  }

  it("zeigt exakt alle Backend-Enumwerte für ausgleichsKalendermonate und nicht für ausgleichsWochen", () => {
    const m = betrieb({ grenze: 48 });
    const htmlKm = renderToStaticMarkup(h(GrenzeEinstellung, {
      m, mod: BEREIT_MOD, k: "ausgleichsKalendermonate", schema: BEREIT_MOD.parameter.ausgleichsKalendermonate,
      e: m.einstellungen.branchenmodule.bereitschaftsdienst, liste: BRANCHENMODULE, darfAendern: true, setze: () => {},
    }));
    expect(htmlKm).toContain('id="grenze-bereitschaftsdienst-ausgleichsKalendermonate-rechtsgrundlage"');
    for (const rg of AUSGLEICHS_RECHTSGRUNDLAGEN) expect(htmlKm).toContain(`value="${rg}"`);

    const htmlW = renderToStaticMarkup(h(GrenzeEinstellung, {
      m, mod: BEREIT_MOD, k: "ausgleichsWochen", schema: BEREIT_MOD.parameter.ausgleichsWochen,
      e: m.einstellungen.branchenmodule.bereitschaftsdienst, liste: BRANCHENMODULE, darfAendern: true, setze: () => {},
    }));
    expect(htmlW).not.toContain("rechtsgrundlage");
  });

  it("abs5 kappt UI-Obergrenze auf 6 und sperrt Speichern bei 7; abs8 erlaubt 12 und speichert den Enum-Wert", () => {
    const m = betrieb({ grenze: 48 });
    const basisStand = {
      wert: "7", art: "tarifvertrag", bezeichnung: "TV Klinik", fundstelle: "§ 7 ArbZG",
      gueltigVon: "2026-01-01", gueltigBis: "", rechtsgrundlage: "abs5",
      _quelle: JSON.stringify(["bereitschaftsdienst", "ausgleichsKalendermonate", null, null]),
    };
    const { baum: baum7 } = rendereGrenze(m, "ausgleichsKalendermonate", () => {}, basisStand);
    const knoten7 = sammle(baum7);
    const alert7 = knoten7.find((x) => x.type === "p" && x.props.role === "alert");
    expect(String(alert7 && alert7.props.children)).toMatch(/Abs\. 5|höchstens 6/);
    const speichern7 = knoten7.find((x) => x.type === "button" && x.props.children === "Grenze speichern");
    expect(speichern7.props.disabled).toBe(true);
    const label7 = knoten7.find((x) => x.type === "label" && Array.isArray(x.props.children) && x.props.children.some((c) => String(c).includes("höchstens 6")));
    expect(label7).toBeDefined();

    let gesendet = null;
    const { baum: baum12 } = rendereGrenze(m, "ausgleichsKalendermonate", (_id, w) => { gesendet = w; }, {
      ...basisStand, wert: "12", rechtsgrundlage: "abs8",
    });
    const speichern12 = sammle(baum12).find((x) => x.type === "button" && x.props.children === "Grenze speichern");
    expect(speichern12.props.disabled).toBe(false);
    speichern12.props.onClick();
    expect(gesendet.grundlagen.ausgleichsKalendermonate.rechtsgrundlage).toBe("abs8");

    const mSaved = { ...m, einstellungen: { ...m.einstellungen, branchenmodule: { ...m.einstellungen.branchenmodule, bereitschaftsdienst: gesendet } } };
    const htmlSaved = renderToStaticMarkup(h(GrenzeEinstellung, {
      m: mSaved, mod: BEREIT_MOD, k: "ausgleichsKalendermonate", schema: BEREIT_MOD.parameter.ausgleichsKalendermonate,
      e: gesendet, liste: BRANCHENMODULE, darfAendern: true, setze: () => {},
    }));
    expect(htmlSaved).toContain("§ 7 Abs. 8 ArbZG");
  });

  it("lässt rechtsgrundlage bei leerer Auswahl weg (kein ungültiger Leerstring im Serverbestand)", () => {
    const m = betrieb({ grenze: 48 });
    let gesendet = null;
    const { baum } = rendereGrenze(m, "ausgleichsKalendermonate", (_id, w) => { gesendet = w; }, {
      wert: "6", art: "tarifvertrag", bezeichnung: "TV Klinik", fundstelle: "§ 7 Abs. 5 ArbZG",
      gueltigVon: "2026-01-01", gueltigBis: "", rechtsgrundlage: "",
      _quelle: JSON.stringify(["bereitschaftsdienst", "ausgleichsKalendermonate", null, null]),
    });
    const speichern = sammle(baum).find((x) => x.type === "button" && x.props.children === "Grenze speichern");
    expect(speichern.props.disabled).toBe(false);
    speichern.props.onClick();
    expect(gesendet.grundlagen.ausgleichsKalendermonate).not.toHaveProperty("rechtsgrundlage");
    const neuM = { ...m, einstellungen: { ...m.einstellungen, branchenmodule: { ...m.einstellungen.branchenmodule, bereitschaftsdienst: gesendet } } };
    expect(branchenmoduleZusammen(m, neuM, { rolle: "leitung", person: "l1" }, true).grund).toBeUndefined();
  });

  it("Kommentar in bereitschaft-pflege.js entspricht dem umgesetzten Stand (R3/R4 im Server)", () => {
    const src = readFileSync(new URL("../src/module/bereitschaft-pflege.js", import.meta.url), "utf8");
    expect(src).not.toContain("Offen (fachlich, nicht Teil dieser Maske): Opt-out (R3), Ruhezeit (R4).");
    expect(src).toContain("pruefeBereitschaftOptOut");
    expect(src).toContain("ruhezeitNachEinsatzStunden");
  });
});
