/* ==========================================================================
   FC-P2-FB312 — Regressionstest für src/module/kern.jsx und aktionen/betrieb.js

   Prüft:
     1. setzeEinstellung("regelwerte", ...) lädt nach dem Speichern den
        Serverstand nach (wie branchenmoduleSetzen), damit geprueftAm in
        RegelwertZeile erscheint; andere Einstellungen laden nicht nach;
        ohne geprueftAm bleibt RegelwertZeile fail-closed („ungeprüft“).
     2. GrenzeEinstellung.entfernen schickt beim Entfernen der letzten Grenze
        ausdrücklich leere Objekte ({}), sodass branchenmoduleZusammen sie
        tatsächlich löscht (und nicht den alten Serverstand behält).
     3. GrenzeEinstellung und AuswahlGrenzeEinstellung verwerfen keinen
        ungespeicherten Eingabestand bei gleichbleibender Quelle, aktualisieren
        aber ihren Formularstand, sobald sich gespeicherter Parameter oder
        Grundlage ändern (z. B. nach Entfernen, Server-Nachladen oder Ablehnung),
        und leaken das interne Feld _quelle nie in gespeicherte Objekte.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const hook = vi.hoisted(() => ({ aktiv: false, zustand: undefined, setCalls: 0 }));
vi.mock("react", async (orig) => {
  const actual = await orig();
  return {
    ...actual,
    useState: (init) => {
      if (!hook.aktiv) return actual.useState(init);
      if (hook.zustand === undefined) hook.zustand = typeof init === "function" ? init() : init;
      const set = (v) => {
        hook.setCalls += 1;
        hook.zustand = typeof v === "function" ? v(hook.zustand) : v;
      };
      return [hook.zustand, set];
    },
  };
});

import { BranchenModule, GrenzeEinstellung, AuswahlGrenzeEinstellung } from "../src/module/kern.jsx";
import { aktionenBetrieb } from "../src/app/aktionen/betrieb.js";
import { BRANCHENMODULE, branchenmoduleZusammen } from "../server/lib/branchenmodule.mjs";
import { branchenbestand } from "./hilfen/branchenbetrieb.mjs";

const BEREIT_MOD = BRANCHENMODULE.find((x) => x.id === "bereitschaftsdienst");
const TV = { art: "tarifvertrag", bezeichnung: "TV Klinik", fundstelle: "§ 7 Abs. 1", gueltigVon: "2026-01-01" };
const BV = { art: "betriebsvereinbarung", bezeichnung: "BV Konto", fundstelle: "Nr. 3.1", gueltigVon: "2026-01-01" };

function sammle(node, out = []) {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) { for (const x of node) sammle(x, out); return out; }
  out.push(node);
  const c = node.props && node.props.children;
  if (c !== undefined) sammle(c, out);
  return out;
}

function rendereMitHook(fn, props, neuMontieren = false) {
  hook.aktiv = true;
  if (neuMontieren) hook.zustand = undefined;
  hook.setCalls = 0;
  try {
    const baum = fn(props);
    return { baum, zustand: hook.zustand, setCalls: hook.setCalls };
  } finally {
    hook.aktiv = false;
  }
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T10:00:00.000Z"));
});
afterAll(() => {
  vi.useRealTimers();
});

describe("FB3-12: setzeRegelwert lädt Serverstand nach; RegelwertZeile bleibt fail-closed", () => {
  it("setzeEinstellung('regelwerte', ...) schreibt lokal und lädt erst danach den Serverstand; andere Schlüssel laden nicht nach", async () => {
    const ablauf = [];
    let m = { id: "m1", einstellungen: { ruhezeit: 11 } };
    const mUpd = (fn) => { m = fn(m); ablauf.push("lokal"); };
    let nachladenFertig;
    const fertig = new Promise((r) => { nachladenFertig = r; });
    const serverstandNachladen = async (spiegeln) => {
      ablauf.push("nachladen");
      expect(spiegeln({ ok: 1 })).toEqual({ ok: 1 });
      nachladenFertig();
    };
    const akt = aktionenBetrieb({ mUpd, melde: () => {}, ref: {}, sitz: null, serverstandNachladen });

    akt.setzeEinstellung("ruhezeit", 10);
    expect(ablauf).toEqual(["lokal"]);
    expect(m.einstellungen.ruhezeit).toBe(10);

    const wert = {
      "POSTEN-QUAL-01": {
        pruefstatus: "geprueft",
        stufe: "achtung",
        quelle: "Tarif",
        fundstelle: "§ 2",
        version: "2026",
        gueltigAb: "2026-01-01",
      },
    };
    akt.setzeEinstellung("regelwerte", wert);
    expect(m.einstellungen.regelwerte).toEqual(wert);
    await fertig;
    expect(ablauf).toEqual(["lokal", "lokal", "nachladen"]);
  }, 10000);

  it("ohne serverstandNachladen schreibt setzeEinstellung('regelwerte', ...) weiter lokal ohne Fehler", () => {
    let m = { einstellungen: {} };
    const akt = aktionenBetrieb({ mUpd: (fn) => { m = fn(m); }, melde: () => {}, ref: {}, sitz: null });
    expect(() => akt.setzeEinstellung("regelwerte", { "POSTEN-QUAL-01": null })).not.toThrow();
    expect(m.einstellungen.regelwerte).toEqual({ "POSTEN-QUAL-01": null });
  });

  it("RegelwertZeile: ohne geprueftAm ungeprüft (fail-closed), mit Server-geprueftAm geprüft", () => {
    const basisRw = {
      pruefstatus: "geprueft",
      stufe: "achtung",
      quelle: "Tarifvertrag",
      fundstelle: "§ 5 Abs. 2",
      version: "2026.1",
      gueltigAb: "2026-01-01",
    };
    const render = (rw) => {
      const m = branchenbestand({ pakete: ["sicherheit"] }).mandanten[0];
      m.einstellungen = { ...m.einstellungen, regelwerte: { "POSTEN-QUAL-01": rw } };
      return renderToStaticMarkup(h(BranchenModule, {
        sitz: { mandant: m, person: m.personen[0], rolle: "leitung" },
        akt: { setzeEinstellung: () => {} },
        darf: () => true,
      }));
    };
    const ohneServerzeit = render(basisRw);
    expect(ohneServerzeit).toContain("Betrieblicher Wert ungeprüft — kein geltendes Recht");
    expect(ohneServerzeit).not.toContain("Geprüft am ");

    const mitServerzeit = render({ ...basisRw, geprueftAm: "2026-12-15T09:30:00.000Z" });
    expect(mitServerzeit).toContain("Geprüft am 15.12.2026: Tarifvertrag § 5 Abs. 2, Fassung 2026.1");
    expect(mitServerzeit).toContain("Stufe Achtung");
  });
});

describe("FB3-12: GrenzeEinstellung — Entfernen der letzten Grenze und kein stale useState", () => {
  const betrieb = (e) => branchenbestand({ pakete: ["klinik"], branchenmodule: { bereitschaftsdienst: e } }).mandanten[0];

  it("entfernen() schickt leere Objekte ({}) für parameter und grundlagen, sodass branchenmoduleZusammen sie wirklich löscht", () => {
    const e = { an: true, parameter: { hoechstArbeitszeitStunden: 40 }, grundlagen: { hoechstArbeitszeitStunden: TV } };
    const m = betrieb(e);
    let gesendet = null;
    const { baum } = rendereMitHook(GrenzeEinstellung, {
      m, mod: BEREIT_MOD, k: "hoechstArbeitszeitStunden", schema: BEREIT_MOD.parameter.hoechstArbeitszeitStunden,
      e, liste: BRANCHENMODULE, darfAendern: true, setze: (_id, wert) => { gesendet = wert; },
    }, true);
    const entfernenKnopf = sammle(baum).find((x) => x.type === "button" && x.props.children === "Grenze entfernen");
    expect(entfernenKnopf).toBeDefined();
    entfernenKnopf.props.onClick();

    expect(gesendet).toEqual({ an: true, parameter: {}, grundlagen: {} });
    const neuM = { ...m, einstellungen: { ...m.einstellungen, branchenmodule: { bereitschaftsdienst: gesendet } } };
    const erg = branchenmoduleZusammen(m, neuM, { rolle: "leitung", person: "l1" }, true);
    expect(erg.grund).toBeUndefined();
    expect(erg.mandant.einstellungen.branchenmodule.bereitschaftsdienst.parameter).toBeUndefined();
    expect(erg.mandant.einstellungen.branchenmodule.bereitschaftsdienst.grundlagen).toBeUndefined();
  });

  it("behält ungespeicherte Eingaben bei gleicher Quelle, aktualisiert aber nach Entfernen/Serverstand und leakt _quelle nicht", () => {
    const e1 = { an: true, parameter: { hoechstArbeitszeitStunden: 40 }, grundlagen: { hoechstArbeitszeitStunden: TV } };
    let gesendet = null;
    const props1 = {
      m: betrieb(e1), mod: BEREIT_MOD, k: "hoechstArbeitszeitStunden", schema: BEREIT_MOD.parameter.hoechstArbeitszeitStunden,
      e: e1, liste: BRANCHENMODULE, darfAendern: true, setze: (_id, wert) => { gesendet = wert; },
    };
    const r1 = rendereMitHook(GrenzeEinstellung, props1, true);
    expect(r1.zustand.wert).toBe("40");
    expect(r1.setCalls).toBe(0);

    const input1 = sammle(r1.baum).find((x) => x.type === "input" && x.props.id === "grenze-bereitschaftsdienst-hoechstArbeitszeitStunden-wert");
    input1.props.onChange({ target: { value: "36" } });

    const r2 = rendereMitHook(GrenzeEinstellung, props1, false);
    expect(r2.zustand.wert).toBe("36");
    expect(r2.setCalls).toBe(0);

    const speichern = sammle(r2.baum).find((x) => x.type === "button" && x.props.children === "Grenze speichern");
    speichern.props.onClick();
    expect(gesendet.parameter.hoechstArbeitszeitStunden).toBe(36);
    expect(JSON.stringify(gesendet)).not.toContain("_quelle");

    const eLeer = { an: true };
    const r3 = rendereMitHook(GrenzeEinstellung, { ...props1, m: betrieb(eLeer), e: eLeer }, false);
    expect(r3.setCalls).toBe(1);
    expect(r3.zustand.wert).toBe("");
    expect(r3.zustand.bezeichnung).toBe("");
    const input3 = sammle(r3.baum).find((x) => x.type === "input" && x.props.id === "grenze-bereitschaftsdienst-hoechstArbeitszeitStunden-wert");
    expect(input3.props.value).toBe("");
  });
});

describe("FB3-12: AuswahlGrenzeEinstellung — kein stale useState", () => {
  const betrieb = (e) => branchenbestand({ pakete: ["klinik"], branchenmodule: { bereitschaftsdienst: e } }).mandanten[0];

  it("behält ungespeicherte Auswahl bei gleicher Quelle, aktualisiert nach Reset/Serverstand und leakt _quelle nicht", () => {
    const e1 = { an: true, parameter: { kontoModus: "arbeitszeit" }, grundlagen: { kontoModus: BV } };
    let gesendet = null;
    const props1 = {
      m: betrieb(e1), mod: BEREIT_MOD, k: "kontoModus", schema: BEREIT_MOD.parameter.kontoModus,
      e: e1, liste: BRANCHENMODULE, darfAendern: true, setze: (_id, wert) => { gesendet = wert; },
    };
    const r1 = rendereMitHook(AuswahlGrenzeEinstellung, props1, true);
    expect(r1.zustand.wert).toBe("arbeitszeit");
    expect(r1.setCalls).toBe(0);

    const select1 = sammle(r1.baum).find((x) => x.type === "select" && x.props.id === "auswahl-bereitschaftsdienst-kontoModus-wert");
    select1.props.onChange({ target: { value: "faktor" } });

    const r2 = rendereMitHook(AuswahlGrenzeEinstellung, props1, false);
    expect(r2.zustand.wert).toBe("faktor");
    expect(r2.setCalls).toBe(0);

    const speichern = sammle(r2.baum).find((x) => x.type === "button" && x.props.children === "Auswahl speichern");
    speichern.props.onClick();
    expect(gesendet.parameter.kontoModus).toBe("faktor");
    expect(JSON.stringify(gesendet)).not.toContain("_quelle");

    const eReset = { an: true };
    const r3 = rendereMitHook(AuswahlGrenzeEinstellung, { ...props1, m: betrieb(eReset), e: eReset }, false);
    expect(r3.setCalls).toBe(1);
    expect(r3.zustand.wert).toBe("aus");
    expect(r3.zustand.bezeichnung).toBe("");
    const select3 = sammle(r3.baum).find((x) => x.type === "select" && x.props.id === "auswahl-bereitschaftsdienst-kontoModus-wert");
    expect(select3.props.value).toBe("aus");
  });
});
