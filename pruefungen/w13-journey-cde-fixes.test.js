/* ==========================================================================
   Wave 13B — Journey C/D/E P2 Fixes

   1. server/lib/planer-auftrag.mjs: `auftragAbrufen` liefert für terminale
      Validierungs-/Zustandsfehler (`nicht-planungsreif`, `planer-im-betrieb-aus`)
      fachlich korrekte deutsche Meldungen statt des generischen Retry-Hinweises
      („Bitte später neu starten“); echte Worker-Fehler behalten den allgemeinen Text.
   2. server/lib/ki-steuerung.mjs + src/ansichten/ki-steuerung.jsx:
      `kiSteuerungSicht` lässt unkonfigurierte Betriebe unverändert (Golden-Hash);
      die Oberfläche erklärt dem Betriebsrat in diesem Zustand klar, dass
      Intelligence noch nicht eingerichtet und ausgeschaltet ist. Sobald die
      Leitung die Steuerung speichert, wirkt `brPauseWirkt` wie in schalter.mjs
      (Vorgabe an; nur genau „aus“ schaltet ab).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { kleinerBetrieb } from "./hilfen/rechenpool-betrieb.mjs";
import { vorschlagBasis } from "../server/lib/engine/planer-uebernahme.mjs";
import { kiSteuerungSicht } from "../server/lib/ki-steuerung.mjs";
import { KiSteuerung, KI_STEUERUNG_TEXTE as T } from "../src/ansichten/ki-steuerung.jsx";

const YM = "2027-01";
const RAUM = "w13b-fixes";
const SITZ_LEIT = { bestand: RAUM, rolle: "leitung", person: "p-l1", betrieb: 0, mandantId: "m1" };
const AKT = { setzeKiSteuerung: () => {}, setzeKiPause: () => {}, verlangeKiPause: () => {} };
const knoepfe = (html) => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => m[1].replace(/<[^>]+>/g, "").trim());
const uiSitz = (einstellungen) => ({
  rolle: "betriebsrat",
  person: { id: "p-br", rolle: "betriebsrat", vorname: "Berta", nachname: "Rat" },
  mandant: { id: "m1", einstellungen, personen: [] },
});
const rendereBR = (einstellungen) => renderToStaticMarkup(h(KiSteuerung, { sitz: uiSitz(einstellungen), akt: AKT, prozess: "an" }));

let tmpDir, store, B, AUF;

async function warteEnde(id) {
  for (let i = 0; i < 400; i++) {
    const r = await AUF.auftragAbrufen(id, SITZ_LEIT, store);
    if (r.daten?.zustand === "fehlgeschlagen" || r.daten?.zustand === "fertig" || r.daten?.zustand === "veraltet") {
      return r.daten;
    }
    await new Promise((res) => setTimeout(res, 25));
  }
  throw new Error(`Auftrag ${id} wurde nicht rechtzeitig fertig.`);
}

beforeAll(async () => {
  tmpDir = await mkdtemp(path.join(tmpdir(), "centric-w13b-"));
  process.env.CENTRIC_DATEN = tmpDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "w13b-pfeffer-nur-fuer-pruefung-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  B = await import("../server/lib/bestand.mjs");
  AUF = await import("../server/lib/planer-auftrag.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  const basis = kleinerBetrieb(6);
  basis.id = "m1";
  await B.bestandSchreiben(store, RAUM, { version: 9, mandanten: [basis] }, { durch: "w13b-test" });
}, 60000);

afterEach(async () => {
  await AUF.planerAuftraegeSchliessen();
});

afterAll(async () => {
  if (AUF) await AUF.planerAuftraegeSchliessen();
  if (tmpDir) await rm(tmpDir, { recursive: true, force: true });
});

describe("Wave 13B — planer-auftrag Fehlermeldungen nach Code", () => {
  it("liefert für nicht-planungsreif und planer-im-betrieb-aus spezifische Texte statt 'Bitte später neu starten'", async () => {
    const m = kleinerBetrieb(6);
    m.id = "m1";
    const basis = vorschlagBasis(m, YM);
    for (const [code, erwartet, nichtErwartet] of [
      ["nicht-planungsreif", "noch nicht planungsreif", "Bitte später neu starten"],
      ["planer-im-betrieb-aus", "ausgeschaltet", "Bitte später neu starten"],
      ["planer-worker-ausfall", "Bitte später neu starten", "noch nicht planungsreif"],
    ]) {
      const start = AUF.auftragStarten({
        art: "vorschlag",
        besitz: AUF.auftragBesitz(SITZ_LEIT, "m1"),
        m,
        ym: YM,
        heute: "2026-12-30",
        basis,
        abschluss: async () => ({
          zustand: "fehlgeschlagen",
          code,
          status: code === "nicht-planungsreif" ? 422 : code === "planer-im-betrieb-aus" ? 409 : 500,
          daten: { ok: false, code, fehler: code },
        }),
      });
      expect(start.ok, code).toBe(true);
      const erg = await warteEnde(start.auftragId);
      expect(erg.zustand, code).toBe("fehlgeschlagen");
      expect(erg.code, code).toBe(code);
      expect(erg.fehler, code).toContain(erwartet);
      expect(erg.fehler, code).not.toContain(nichtErwartet);
      await AUF.planerAuftraegeSchliessen();
    }
  });
});

describe("Wave 13B — kiSteuerungSicht & BR-Hinweis bei unkonfiguriertem Betrieb", () => {
  it("bewahrt den Golden-Hash ohne kiSteuerung und liefert brPauseWirkt mit gespeicherter Steuerung", () => {
    const ohne = { ruhezeit: 11 };
    expect(kiSteuerungSicht(ohne, "betriebsrat", { brPauseWirkt: true })).toBe(ohne);
    const mit = { kiSteuerung: { betrieb: { an: true, am: "2026-12-01T10:00:00.000Z", vonRolle: "leitung" } } };
    expect(kiSteuerungSicht(mit, "betriebsrat", { brPauseWirkt: true }).kiSteuerung.brPauseWirkt).toBe(true);
    expect(kiSteuerungSicht(mit, "betriebsrat", { brPauseWirkt: false }).kiSteuerung.brPauseWirkt).toBe(false);
    expect(Object.hasOwn(kiSteuerungSicht(mit, "leitung", { brPauseWirkt: true }) || {}, "kiSteuerung")).toBe(false);
  });

  it("zeigt dem Betriebsrat bei fehlendem kiSteuerung-Objekt den klaren Unkonfiguriert-Hinweis statt verlangenNurLeitung", () => {
    const leer = rendereBR({});
    expect(leer).toContain(T.brUnkonfiguriertHinweis);
    expect(leer).not.toContain(T.verlangenNurLeitung);
    expect(knoepfe(leer)).toEqual([T.verlangen]);

    const konfigAus = rendereBR({ kiSteuerung: { betrieb: { an: true, am: "2026-12-01T10:00:00.000Z", vonRolle: "leitung" }, brPauseWirkt: false } });
    expect(konfigAus).toContain(T.verlangenNurLeitung);
    expect(konfigAus).not.toContain(T.brUnkonfiguriertHinweis);
    expect(knoepfe(konfigAus)).toEqual([T.verlangen]);

    const konfigAn = rendereBR({ kiSteuerung: { betrieb: { an: true, am: "2026-12-01T10:00:00.000Z", vonRolle: "leitung" }, brPauseWirkt: true } });
    expect(konfigAn).toContain(T.pauseHinweisBetriebsrat);
    expect(konfigAn).not.toContain(T.brUnkonfiguriertHinweis);
    expect(knoepfe(konfigAn)).toEqual([T.pauseSetzen, T.verlangen]);

    for (const defekt of [{ kiSteuerung: null }, "kaputt"]) {
      const html = rendereBR(defekt);
      expect(html).not.toContain(T.brUnkonfiguriertHinweis);
      expect(html).toContain(T.systemSperre);
      expect(html).toContain(T.verlangenGesperrtHinweis);
      expect(html).toContain(T.verlangenNurLeitung);
      expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Pausierung bei der Leitung verlangen<\/button>/);
    }
  });
});
