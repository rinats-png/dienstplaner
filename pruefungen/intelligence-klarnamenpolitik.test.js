/* ==========================================================================
   M22 W9/W10 — DUALE KLARNAMEN-ID-POLITIK (`np-kn-1`), CREDITS-RE-EXPORT,
   ROUTER `F6`, LIVE-ANBIETER-KLARNAMENGATE & GATEWAY-PAUSE-GATE

   - Das bestehende `pseudonym`-Profil (`NAMENSPOLITIK_WERTE`) bleibt unverändert.
   - Das neue Profil `KLARNAMEN_ID_POLITIK_WERTE` (`np-kn-1`) erzwingt interne ID,
     reine ID-Auflösung bei identischen Namen, Mandantentrennung `(raum, betriebId)`,
     striktes Sperren von Gesundheits-/Diagnosedaten, Trainingsverbot und max.
     7 Tage Löschfrist (ZDR 0 bevorzugt).
   - `apiBudget` bleibt in `TARIFE_2027` strikt `null` (fail-closed).
   ========================================================================== */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  NAMENSPOLITIK_WERTE,
  namenspolitikPruefen,
  KLARNAMEN_ID_POLITIK_WERTE,
  GOOGLE_MISSBRAUCH_AUSNAHME,
  klarnamenPolitikPruefen,
  klarnamenUebermittlungPruefen,
  klarnamenZuordnungPruefen,
} from "../server/lib/intelligence/gateway/namenspolitik.mjs";
import {
  erzeugeLiveAnbieter,
  klarnamenLiveGate,
  LIVE_SCHALTER_NAME,
  LIVE_SCHLUESSEL_NAME,
} from "../server/lib/intelligence/gateway/anbieter-live.mjs";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import {
  TARIFE_2027,
  NACHBUCHUNGEN_2027,
  WARNSTUFEN_2027,
  VERBRAUCH_KALKULATION_2027,
  intelligenceMargeKalkulieren,
} from "../server/lib/intelligence/gateway/credits.mjs";
import { STARTSTUFE, startstufe, stufenKette } from "../server/lib/intelligence/gateway/router.mjs";
import {
  VERSIONEN,
  ZR,
  bestand,
  S,
  vollQuelle,
  schluesselbundTest,
  registryTest,
  KOSTEN_TEST,
  testLimits,
  NAMENSPOLITIK_TEST,
} from "./intelligence-gateway-fixture.mjs";

const KN_POLITIK = Object.freeze({
  version: "np-kn-1",
  modus: "klarnamen_mit_id",
  identitaet: "interne_id_pflicht",
  namensgleichheit: "nur_id_aufloesung",
  mandantentrennung: "raum_und_betrieb",
  gesundheit: "strikt_sperren",
  training: "verboten",
  loeschfristTageMax: 7,
});

const PSEUDO_POLITIK = Object.freeze({
  version: "np-1",
  sperrliste: "betrieb",
  kurznamen: "sperren",
  doppelgaenger: "sperren",
  fremdeSchrift: "sperren",
  freigabe: "produktverantwortung",
});

const AN = { prozess: () => "an", laufzeit: () => "an" };
const code = async (p) => { try { await p; return "ok"; } catch (e) { return e.code || String(e); } };
const codeSync = (f) => { try { f(); return "ok"; } catch (e) { return e.code || String(e); } };

describe("Duale Namenspolitik: `pseudonym` unverändert, `np-kn-1` fail-closed", () => {
  it("bestehendes pseudonym-Profil bleibt unverändert und lehnt np-kn-1 ab", () => {
    expect(NAMENSPOLITIK_WERTE).toEqual({
      sperrliste: "betrieb",
      kurznamen: "sperren",
      doppelgaenger: "sperren",
      fremdeSchrift: "sperren",
      freigabe: "produktverantwortung",
    });
    expect(namenspolitikPruefen({ ...PSEUDO_POLITIK })).toEqual(PSEUDO_POLITIK);
    expect(codeSync(() => namenspolitikPruefen({ ...KN_POLITIK }))).toBe("KI_INTERN");
  });

  it("KLARNAMEN_ID_POLITIK_WERTE entspricht exakt np-kn-1 und gibt eingefrorene Kopie zurück", () => {
    expect(KLARNAMEN_ID_POLITIK_WERTE).toEqual({
      modus: "klarnamen_mit_id",
      identitaet: "interne_id_pflicht",
      namensgleichheit: "nur_id_aufloesung",
      mandantentrennung: "raum_und_betrieb",
      gesundheit: "strikt_sperren",
      training: "verboten",
      loeschfristTageMax: 7,
    });
    expect(Object.isFrozen(KLARNAMEN_ID_POLITIK_WERTE)).toBe(true);
    const ein = { ...KN_POLITIK };
    const geprueft = klarnamenPolitikPruefen(ein);
    expect(geprueft).toEqual(KN_POLITIK);
    expect(Object.isFrozen(geprueft)).toBe(true);
    ein.training = "erlaubt";
    expect(geprueft.training).toBe("verboten");
  });

  it("ungültige np-kn-1-Politik wird abgelehnt (Version, Training, Frist > 7, Gesundheit, Zusatzfeld, Prototyp)", () => {
    const schlecht = [
      null,
      undefined,
      "np-kn-1",
      { ...PSEUDO_POLITIK },
      { ...KN_POLITIK, version: "np-1" },
      { ...KN_POLITIK, version: "" },
      { ...KN_POLITIK, modus: "pseudonym" },
      { ...KN_POLITIK, identitaet: "name" },
      { ...KN_POLITIK, namensgleichheit: "name_raten" },
      { ...KN_POLITIK, mandantentrennung: "raum" },
      { ...KN_POLITIK, gesundheit: "erlauben" },
      { ...KN_POLITIK, training: "opt_out" },
      { ...KN_POLITIK, loeschfristTageMax: 8 },
      { ...KN_POLITIK, loeschfristTageMax: 30 },
      { ...KN_POLITIK, extra: true },
      Object.create(KN_POLITIK),
    ];
    for (const p of schlecht) {
      expect(codeSync(() => klarnamenPolitikPruefen(p)), JSON.stringify(p)).toBe("KI_INTERN");
    }
  });
});

describe("klarnamenZuordnungPruefen — Identitäts-, Mandanten- und Gesundheitsschutz", () => {
  it("trennt identische Klarnamen ausschließlich über die interne id", () => {
    const pakete = [
      { id: "ma-001", raum: "raum-a", betriebId: "b1", klarname: "Anna Müller" },
      { id: "ma-002", raum: "raum-a", betriebId: "b1", klarname: "Anna Müller" },
    ];
    const r = klarnamenZuordnungPruefen(pakete, [
      { id: "ma-002", raum: "raum-a", betriebId: "b1", klarname: "Anna Müller" },
      { id: "ma-001", raum: "raum-a", betriebId: "b1" },
    ]);
    expect(r.ok).toBe(true);
    expect(r.zuordnungen.map((z) => z.id)).toEqual(["ma-002", "ma-001"]);
    expect(r.zuordnungen[0]).toEqual({ id: "ma-002", raum: "raum-a", betriebId: "b1", klarname: "Anna Müller" });
  });

  it("fehlende oder doppelte interne id → fail-closed", () => {
    const pakete = [{ id: "ma-001", raum: "raum-a", betriebId: "b1", klarname: "Anna Müller" }];
    expect(klarnamenZuordnungPruefen(pakete, [{ raum: "raum-a", betriebId: "b1", klarname: "Anna Müller" }]))
      .toMatchObject({ ok: false, grund: "id_pflicht" });
    expect(klarnamenZuordnungPruefen([{ raum: "raum-a", betriebId: "b1", klarname: "Anna Müller" }], []))
      .toMatchObject({ ok: false, grund: "id_pflicht" });
    expect(klarnamenZuordnungPruefen([...pakete, { ...pakete[0] }], []))
      .toMatchObject({ ok: false, grund: "id_doppelt" });
  });

  it("Mandantentrennung (raum, betriebId): Kreuz-Zuordnung und fehlender Mandant → fail-closed", () => {
    const pakete = [
      { id: "ma-001", raum: "raum-a", betriebId: "b1", klarname: "Erika Muster" },
      { id: "ma-002", raum: "raum-b", betriebId: "b1", klarname: "Max Beispiel" },
    ];
    expect(klarnamenZuordnungPruefen(pakete, [{ id: "ma-001", raum: "raum-b", betriebId: "b1" }]))
      .toMatchObject({ ok: false, grund: "zuordnung_unbekannt_oder_fremder_mandant" });
    expect(klarnamenZuordnungPruefen(pakete, [{ id: "ma-001", raum: "raum-a", betriebId: "b2" }]))
      .toMatchObject({ ok: false, grund: "zuordnung_unbekannt_oder_fremder_mandant" });
    expect(klarnamenZuordnungPruefen(pakete, [{ id: "ma-001", betriebId: "b1" }]))
      .toMatchObject({ ok: false, grund: "mandant_fehlt" });
    expect(klarnamenZuordnungPruefen(pakete, [{ id: "ma-001", raum: "raum-a" }]))
      .toMatchObject({ ok: false, grund: "mandant_fehlt" });
  });

  it("0 Diagnosen / Krankheitsgründe: Gesundheitsfelder und -begriffe → fail-closed", () => {
    const basis = { id: "ma-001", raum: "raum-a", betriebId: "b1", klarname: "Erika Muster" };
    for (const bad of [
      { ...basis, diagnose: "J11" },
      { ...basis, krankheitsgrund: "Grippe" },
      { ...basis, attest: "liegt vor" },
      { ...basis, mutterschutz: true },
      { ...basis, schwerbehindert: 50 },
      { ...basis, klarname: "Erika Muster Diagnose J10" },
      { ...basis, meta: { diagnose: "J11" } },
      { ...basis, notizen: ["krankgeschrieben"] },
      { ...basis, meta: { hinweis: "Schwangerschaft gemeldet" } },
      { ...basis, meta: { hinweis: "krank wegen Erkältung" } },
      { ...basis, meta: { liste: [{ text: "Fehlzeiten im März" }] } },
      { ...basis, meta: { hinweis: "schwerbehinderte Person" } },
      { ...basis, meta: { hinweis: "chronische Erkrankungen" } },
      { ...basis, meta: { hinweis: "krankheitsbedingt ausgefallen" } },
      { ...basis, [Symbol("meta")]: { diagnose: "J11" } },
    ]) {
      expect(klarnamenZuordnungPruefen([bad], []), JSON.stringify(bad))
        .toMatchObject({ ok: false, grund: "gesundheit_gesperrt" });
    }
    expect(klarnamenZuordnungPruefen([basis], [{ id: "ma-001", raum: "raum-a", betriebId: "b1", krankheit: "Erkältung" }]))
      .toMatchObject({ ok: false, grund: "gesundheit_gesperrt" });
  });
});

describe("Übermittlungsprüfung & Live-Anbieter klarnamenGate", () => {
  const ENV = () => ({
    [LIVE_SCHALTER_NAME]: "ja",
    [LIVE_SCHLUESSEL_NAME]: "platzhalter-schluessel-" + "z".repeat(24),
  });
  const KONF = () => ({ freigabe: true, monatsbudget: 50, avv: { status: "bestaetigt", datum: "2026-11-01" } });
  const EIN = {
    funktion: "F2",
    stufe: 1,
    schemaVersion: "1.0",
    paket: { fakten: [] },
    fremdtext: null,
    modellKennung: "platzhalter-stufe-1",
    maxAusgabeTokens: 800,
  };
  let netz;
  beforeEach(() => { netz = vi.fn(() => { throw new Error("kein Netz"); }); vi.stubGlobal("fetch", netz); });
  afterEach(() => { expect(netz).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });

  it("klarnamenUebermittlungPruefen: Training verboten, Frist 0..7 (ZDR 0 bevorzugt), > 7 abgelehnt", () => {
    expect(klarnamenUebermittlungPruefen({ politik: KN_POLITIK, zeroTraining: true, loeschfristTage: 0 })).toMatchObject({ ok: true });
    expect(klarnamenUebermittlungPruefen({ politik: KN_POLITIK, zeroTraining: true, loeschfristTage: 7 })).toMatchObject({ ok: true });
    expect(klarnamenUebermittlungPruefen({ politik: KN_POLITIK, zeroTraining: true, loeschfristTage: 8 })).toMatchObject({ ok: false, grund: "loeschfrist_ueberschritten" });
    expect(klarnamenUebermittlungPruefen({ politik: KN_POLITIK, zeroTraining: true, loeschfristTage: -1 })).toMatchObject({ ok: false, grund: "loeschfrist_ueberschritten" });
    expect(klarnamenUebermittlungPruefen({ politik: KN_POLITIK, zeroTraining: false, loeschfristTage: 0 })).toMatchObject({ ok: false, grund: "training_nicht_verboten" });
    expect(klarnamenUebermittlungPruefen({ politik: KN_POLITIK, zeroTraining: true, loeschfristTage: 0, gesundheitEnthalten: true })).toMatchObject({ ok: false, grund: "gesundheit_gesperrt" });
    expect(klarnamenUebermittlungPruefen({ politik: KN_POLITIK, zeroTraining: true, loeschfristTage: 0, gesundheitEnthalten: false })).toMatchObject({ ok: true });
    for (const bad of ["ja", 1, null, {}, []]) {
      expect(klarnamenUebermittlungPruefen({ politik: KN_POLITIK, zeroTraining: true, loeschfristTage: 0, gesundheitEnthalten: bad }), String(bad))
        .toMatchObject({ ok: false, grund: "eingabe_ungueltig" });
    }
  });

  it("erzeugeLiveAnbieter mit klarnamenGate: sperrt bei fehlendem zeroTraining, Frist > 7 oder pausierter Freigabe", async () => {
    expect(klarnamenLiveGate({ zeroTraining: true, loeschfristTage: 0 })).toEqual({ zeroTraining: true, loeschfristTage: 0, offen: true });
    expect(klarnamenLiveGate({ zeroTraining: true, loeschfristTage: 8 })).toEqual({ zeroTraining: true, loeschfristTage: null, offen: false });
    expect(klarnamenLiveGate({ zeroTraining: false, loeschfristTage: 7 })).toEqual({ zeroTraining: false, loeschfristTage: 7, offen: false });

    const tr = vi.fn(async () => ({ status: 200, daten: { ausgabe: { text: "ok" }, nutzung: { eingabeToken: 5, ausgabeToken: 5 } } }));
    const klasse = async (p) => { try { await p; return "ok"; } catch (e) { return e.klasse || String(e); } };

    const zuLang = erzeugeLiveAnbieter({ env: ENV(), konfig: KONF(), transport: tr, klarnamenGate: { zeroTraining: true, loeschfristTage: 8 } });
    expect(await klasse(zuLang.erzeuge(EIN))).toBe("nicht_freigegeben");

    const ohneZero = erzeugeLiveAnbieter({ env: ENV(), konfig: KONF(), transport: tr, klarnamenGate: { zeroTraining: false, loeschfristTage: 0 } });
    expect(await klasse(ohneZero.erzeuge(EIN))).toBe("nicht_freigegeben");

    const pausiert = erzeugeLiveAnbieter({
      env: ENV(),
      konfig: KONF(),
      transport: tr,
      klarnamenGate: { zeroTraining: true, loeschfristTage: 7, pruefeFreigabe: async () => ({ erlaubt: false }) },
    });
    expect(await klasse(pausiert.erzeuge(EIN))).toBe("nicht_freigegeben");
    expect(tr).not.toHaveBeenCalled();

    const offen = erzeugeLiveAnbieter({
      env: ENV(),
      konfig: KONF(),
      transport: tr,
      klarnamenGate: { zeroTraining: true, loeschfristTage: 0, pruefeFreigabe: async () => true },
    });
    expect(await klasse(offen.erzeuge(EIN))).toBe("ok");
    expect(tr).toHaveBeenCalledTimes(1);
    expect(tr.mock.calls[0][0]).toMatchObject({ zeroTraining: true, loeschfristTage: 0 });
  });

  it("§ 1.3 Enge 55-Tage-Ausnahme Google-Missbrauchsüberwachung in namenspolitik und klarnamenLiveGate (fail-closed)", async () => {
    expect(GOOGLE_MISSBRAUCH_AUSNAHME).toMatchObject({
      anbieter: "google_gemini",
      zweck: "missbrauchsueberwachung",
      maxTage: 55,
      optionaleFristTageMax: 7,
      optionaleLogsAusPflicht: true,
      zeroTrainingPflicht: true,
    });
    expect(Object.isFrozen(GOOGLE_MISSBRAUCH_AUSNAHME)).toBe(true);

    const gOk = {
      anbieter: "google_gemini",
      zeroTraining: true,
      loeschfristTage: 0,
      optionaleLogsAus: true,
      optionaleFristTage: 0,
      missbrauchsUeberwachungTage: 55,
      missbrauchsUeberwachungZweck: GOOGLE_MISSBRAUCH_AUSNAHME.zweck,
    };
    expect(klarnamenUebermittlungPruefen({ politik: KN_POLITIK, ...gOk }))
      .toMatchObject({ ok: true, missbrauchsAusnahmeAktiv: true, missbrauchsUeberwachungTage: 55 });
    expect(klarnamenLiveGate(gOk)).toEqual({
      zeroTraining: true,
      loeschfristTage: 0,
      offen: true,
      missbrauchsAusnahmeAktiv: true,
      missbrauchsUeberwachungTage: 55,
    });

    /* Alle übrigen Fälle bleiben strikt gesperrt (fail-closed <= 7 Tage). */
    const schlecht = [
      { ...gOk, anbieter: "anderer" },
      { ...gOk, anbieter: undefined },
      { ...gOk, zeroTraining: false },
      { ...gOk, optionaleLogsAus: false },
      { ...gOk, optionaleLogsAus: undefined },
      { ...gOk, optionaleFristTage: 8 },
      { ...gOk, optionaleFristTage: undefined },
      { ...gOk, loeschfristTage: 8 },
      { ...gOk, loeschfristTage: 55 },
      { ...gOk, missbrauchsUeberwachungTage: 56 },
      { ...gOk, missbrauchsUeberwachungTage: -1 },
      { ...gOk, missbrauchsUeberwachungZweck: "training" },
      { ...gOk, missbrauchsUeberwachungZweck: undefined },
    ];
    for (const bad of schlecht) {
      expect(klarnamenUebermittlungPruefen({ politik: KN_POLITIK, ...bad }).ok, JSON.stringify(bad)).toBe(false);
      expect(klarnamenLiveGate(bad).offen, JSON.stringify(bad)).toBe(false);
    }

    const tr = vi.fn(async () => ({ status: 200, daten: { ausgabe: { text: "ok" }, nutzung: { eingabeToken: 5, ausgabeToken: 5 } } }));
    const liveOk = erzeugeLiveAnbieter({ env: ENV(), konfig: KONF(), transport: tr, klarnamenGate: gOk });
    expect(await (async () => { try { await liveOk.erzeuge(EIN); return "ok"; } catch (e) { return e.klasse; } })()).toBe("ok");
    expect(tr.mock.calls[0][0]).toMatchObject({
      zeroTraining: true,
      loeschfristTage: 0,
      missbrauchsAusnahmeAktiv: true,
      missbrauchsUeberwachungTage: 55,
    });
  });
});

describe("Gateway opt-in Klarnamen-Pause-Gate, Credits-2027-Re-Export & Router F6", () => {
  let seq = 0;
  function bauen(extra = {}) {
    const anbieter = erzeugeAttrappe({ modus: "ok" });
    const limits = testLimits({ tarifFuer: () => "intelligence", gesamtTagesCredits: 1000, gesamtHartTagesCredits: 2000 });
    const ereignisse = [];
    const gw = erzeugeGateway({
      ...KOSTEN_TEST,
      anbieter,
      ladeBestand: () => bestand(),
      schluesselbund: schluesselbundTest(),
      registry: registryTest(),
      versionen: VERSIONEN,
      limits,
      audit: erzeugeAudit({ senke: (e) => ereignisse.push(e) }),
      schalter: AN,
      betriebAktiv: () => true,
      funktionenFreigegeben: ["F2", "F6"],
      faktenquelle: vollQuelle,
      namenspolitik: NAMENSPOLITIK_TEST,
      zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0 },
      schlafen: () => Promise.resolve(),
      zufallId: () => `KnTestAuftrag${String(++seq).padStart(5, "0")}`,
      ...extra,
    });
    return { gw, anbieter, ereignisse };
  }

  it("klarnamenGate ohne gültige klarnamenPolitik → Gateway startet nicht (KI_INTERN)", () => {
    expect(codeSync(() => bauen({ klarnamenGate: () => true }))).toBe("KI_INTERN");
    expect(codeSync(() => bauen({ klarnamenPolitik: { ...KN_POLITIK, loeschfristTageMax: 10 } }))).toBe("KI_INTERN");
  });

  it("pausiertes oder werfendes klarnamenGate blockiert mit KI_PAUSIERT ohne Anbieteraufruf", async () => {
    for (const gate of [() => false, async () => ({ erlaubt: false }), () => { throw new Error("Lesefehler"); }]) {
      const t = bauen({ klarnamenPolitik: KN_POLITIK, klarnamenGate: gate });
      expect(await code(t.gw.ausfuehren(S.leitung, { funktion: "F2", eingabe: { zeitraum: ZR } }))).toBe("KI_PAUSIERT");
      expect(t.anbieter.aufrufe).toHaveLength(0);
    }
    const frei = bauen({ klarnamenPolitik: KN_POLITIK, klarnamenGate: async () => ({ erlaubt: true }) });
    const r = await frei.gw.ausfuehren(S.leitung, { funktion: "F2", eingabe: { zeitraum: ZR } });
    expect(r.status).toBe("fertig");
    expect(frei.anbieter.aufrufe).toHaveLength(1);
  });

  it("credits.mjs re-exportiert 2027-Konstanten mit apiBudget strikt null (fail-closed) und Margenrechner", () => {
    expect(Object.keys(TARIFE_2027)).toEqual(["assist", "smart", "intel_pro", "advanced", "intel_enterprise"]);
    for (const t of Object.values(TARIFE_2027)) {
      expect(t.budgetMikroEuro).toBeNull();
    }
    expect(NACHBUCHUNGEN_2027).toHaveLength(5);
    expect(WARNSTUFEN_2027).toEqual([75, 90, 100]);
    expect(VERBRAUCH_KALKULATION_2027.regelbasierte_berechnung).toBe(0);
    expect(intelligenceMargeKalkulieren({ einheiten: 500, preisNettoEuro: 19 })).toMatchObject({ ok: false, grund: "kostendaten_fehlen" });
  });

  it("router.mjs ordnet F6 der Startstufe 1 zu", () => {
    expect(STARTSTUFE.F6).toBe(1);
    expect(startstufe("F6")).toBe(1);
    expect(stufenKette("F6")).toEqual([1, 2, 3]);
  });
});
