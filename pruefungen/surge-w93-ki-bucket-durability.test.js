/* ==========================================================================
   SURGE-W93 — KI-GATEWAY MANDANTEN-BUCKET-KANONISIERUNG & FINALLY-DURABILITY
   Fixes für die beiden Budget-/Durability-Bugs aus W68 in
   `server/lib/intelligence/gateway/gateway.mjs`:
     - W68-1: Kanonische Normalisierung von `betriebKey` über
              `betriebIndexAusSitzung` in `ausfuehren` und `vorab`
              (`0`, `undefined`, `null`, `"0"`, `"00"`, `"000000"` → `${bestand}|0`;
              fail-closed `KI_NICHT_GEFUNDEN` bei ungültigem Index ohne Bucket-Leak).
     - W68-2: `await limits.dauerhaft(beleg, zeiten.zaehlerMs)` nach
              `limits.abschliessen(...)` im `finally`-Block (ausnahmesicher),
              sodass Istkosten-Delta- und Erstattungs-Writes dauerhaft
              persistiert sind, bevor `ausfuehren()` zurückkehrt.
   ========================================================================== */

import { describe, it, expect, vi } from "vitest";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
import { AnbieterFehler } from "../server/lib/intelligence/gateway/anbieter.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { Limits } from "../server/lib/intelligence/gateway/limits.mjs";
import { erzeugeZaehlerSpeicher } from "../server/lib/intelligence/gateway/zaehlerspeicher.mjs";
import {
  VERSIONEN,
  ZR,
  betrieb,
  bestand,
  sitzung,
  S,
  vollQuelle,
  schluesselbundTest,
  registryTest,
  KOSTEN_TEST,
  testLimits,
  NAMENSPOLITIK_TEST,
} from "./intelligence-gateway-fixture.mjs";

const AN = { prozess: () => "an", laufzeit: () => "an" };
const T0 = Date.UTC(2026, 10, 15, 10, 0, 0);
const fehlerCode = async (p) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e && e.code) || String(e);
  }
};

let lfdId = 0;
function baueGateway(o = {}) {
  const uhr = { t: T0 };
  const ereignisse = [];
  const tarifAufrufe = [];
  const limits = o.limits || testLimits({
    jetzt: () => uhr.t,
    tarifFuer: o.tarifFuer || ((b) => {
      tarifAufrufe.push(b);
      return "intelligence";
    }),
    gesamtTagesCredits: 10_000,
    gesamtHartTagesCredits: 20_000,
    tageslimitAnteil: 1,
    gleicheAnfrageJe10Min: 50,
    ...(o.limitKonfig || {}),
  });
  const anbieter = o.anbieter || erzeugeAttrappe({ modus: o.modus || "ok", skript: o.skript });
  const gw = erzeugeGateway({
    ...KOSTEN_TEST,
    anbieter,
    ladeBestand: o.ladeBestand || (() => bestand()),
    schluesselbund: schluesselbundTest(),
    registry: registryTest(),
    versionen: VERSIONEN,
    limits,
    audit: erzeugeAudit({ senke: (e) => ereignisse.push(e), jetzt: () => uhr.t }),
    schalter: o.schalter || AN,
    betriebAktiv: o.betriebAktiv || (() => true),
    funktionenFreigegeben: o.freigegeben || ["F1", "F2", "F3"],
    faktenquelle: vollQuelle,
    namenspolitik: NAMENSPOLITIK_TEST,
    zeiten: { stufeMs: 5_000, deadlineMs: 20_000, maxWiederholungen: 0, minRestMs: 0, ...(o.zeiten || {}) },
    schlafen: () => Promise.resolve(),
    zufallId: () => `W93Auftrag${String(++lfdId).padStart(6, "0")}`,
    ...(o.extra || {}),
  });
  return { gw, anbieter, limits, ereignisse, tarifAufrufe, uhr };
}

const anfrageF2 = (tag = "01", extra = {}) => ({
  funktion: "F2",
  eingabe: { zeitraum: { von: `2026-11-${tag}`, bis: ZR.bis } },
  ...extra,
});

describe("SURGE-W93 / W68-1: Kanonischer Mandanten-Limits-Schlüssel über betriebIndexAusSitzung", () => {
  it("bildet 0, undefined, null, '0', '00', '000000' in ausfuehren() und vorab() auf exakt 1 Bucket '${bestand}|0' ab", async () => {
    const t = baueGateway({
      limitKonfig: { betriebJeStundeCredits: 6 },
    });
    const varianten = [0, undefined, null, "0", "00", "000000"];

    for (let i = 0; i < varianten.length; i++) {
      const s = { ...S.leitung, betrieb: varianten[i] };
      const tag = String(i + 1).padStart(2, "0");
      const erg = await t.gw.ausfuehren(s, anfrageF2(tag));
      expect(erg.status, `Variante ${String(varianten[i])}`).toBe("fertig");
    }

    // Alle 6 Aufrufe müssen im selben kanonischen Bucket "raum-a|0" gelandet sein:
    expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(6);
    expect(t.limits.betrieb.size).toBe(1);
    expect(new Set(t.tarifAufrufe)).toEqual(new Set(["raum-a|0"]));

    // 7. Aufruf über "000" darf das erschöpfte Stundenkontingent (6 Cr) NICHT über einen Neben-Bucket umgehen:
    expect(await fehlerCode(t.gw.ausfuehren({ ...S.leitung, betrieb: "000" }, anfrageF2("07"))))
      .toBe("KI_KONTINGENT");

    // vorab() sieht über jede Schreibweise denselben verbleibenden Stand (1000 - 6 = 994) und moeglich: true:
    for (const v of varianten) {
      const vErg = await t.gw.vorab({ ...S.leitung, betrieb: v }, { funktion: "F2" });
      expect(vErg.rest, `vorab Variante ${String(v)}`).toBe(1000 - 6);
      expect(vErg.restNach, `vorab restNach ${String(v)}`).toBe(1000 - 7);
    }
    expect(t.limits.betrieb.size).toBe(1);
  });

  it("trennt Mehr-Mandanten-Räume sauber ('1', '01', '000001' → '${bestand}|1') und sperrt fehlenden Index fail-closed", async () => {
    const zweiMandanten = () => bestand(betrieb("m-eins", "Haus Eins"), betrieb("m-zwei", "Haus Zwei"));
    const t = baueGateway({ ladeBestand: zweiMandanten });

    for (const [i, b] of [[1, 1], [2, "1"], [3, "01"], [4, "000001"]]) {
      const erg = await t.gw.ausfuehren(sitzung("leitung", "l1", { betrieb: b }), anfrageF2(String(i).padStart(2, "0")));
      expect(erg.status).toBe("fertig");
    }
    expect(t.limits.stand("raum-a|1").credits.verbraucht).toBe(4);
    expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect((await t.gw.vorab(sitzung("leitung", "l1", { betrieb: "001" }), { funktion: "F2" })).rest).toBe(996);

    // Bei 2 Mandanten im Raum ist undefined/null mehrdeutig → fail-closed KI_NICHT_GEFUNDEN in ausfuehren & vorab:
    for (const leer of [undefined, null]) {
      expect(await fehlerCode(t.gw.ausfuehren({ ...S.leitung, betrieb: leer }, anfrageF2("10")))).toBe("KI_NICHT_GEFUNDEN");
      expect(await fehlerCode(t.gw.vorab({ ...S.leitung, betrieb: leer }, { funktion: "F2" }))).toBe("KI_NICHT_GEFUNDEN");
    }
    // Es wurde kein dritter Bucket (etwa "raum-a|") angelegt:
    expect(t.limits.betrieb.size).toBe(1);
  });

  it("lehnt ungültige Betriebsindizes in ausfuehren() und vorab() fail-closed mit KI_NICHT_GEFUNDEN ab, ohne Limits zu verschmutzen", async () => {
    const t = baueGateway();
    const ungueltig = [-1, 1, 99, 1.5, NaN, "", "x", "0000000", "-0", " 0", {}, [], true];

    for (const b of ungueltig) {
      const s = { ...S.leitung, betrieb: b };
      expect(await fehlerCode(t.gw.ausfuehren(s, anfrageF2("01"))), `ausfuehren(${String(b)})`).toBe("KI_NICHT_GEFUNDEN");
      expect(await fehlerCode(t.gw.vorab(s, { funktion: "F2" })), `vorab(${String(b)})`).toBe("KI_NICHT_GEFUNDEN");
    }

    expect(t.limits.betrieb.size).toBe(0);
    expect(t.limits.person.size).toBe(0);
    expect(t.limits.gleich.size).toBe(0);
    expect(t.anbieter.aufrufe).toHaveLength(0);
  });
});

describe("SURGE-W93 / W68-2: Dauerhafte Persistenz der finally-Writes (Delta & Erstattung) vor Rückkehr von ausfuehren()", () => {
  function verzoegerterZaehler(verzoegerungAbSchreibNr = 2, ms = 25) {
    const m = new Map();
    let schreibNr = 0;
    const store = {
      m,
      async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
      async setJSON(k, v) {
        schreibNr += 1;
        if (schreibNr >= verzoegerungAbSchreibNr) {
          await new Promise((r) => setTimeout(r, ms));
        }
        m.set(k, structuredClone(v));
      },
      async delete(k) { m.delete(k); },
      async list({ prefix = "" } = {}) {
        return {
          blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })),
          directories: [],
        };
      },
    };
    const ohneSperre = (_raum, arbeit) => Promise.resolve().then(arbeit);
    const zaehler = erzeugeZaehlerSpeicher({ store, unterSperre: ohneSperre });
    return { store, zaehler };
  }

  it("wartet bei Erfolg auf den asynchronen Istkosten-Delta-Write im finally, bevor ausfuehren() auflöst", async () => {
    const { store, zaehler } = verzoegerterZaehler(2, 30);
    const limits = new Limits({
      jetzt: () => T0,
      tarifFuer: () => "intelligence",
      gesamtTagesCredits: 10_000,
      gesamtHartTagesCredits: 20_000,
      tageslimitAnteil: 1,
      senke: zaehler.senke,
    });
    limits.ladeStand(await zaehler.laden());

    const t = baueGateway({
      limits,
      extra: {
        kostenMaxJeStufe: () => 500_000,
        kostenIst: () => 120_000,
      },
    });

    const erg = await t.gw.ausfuehren(S.leitung, anfrageF2("01"));
    expect(erg.status).toBe("fertig");

    // Unmittelbar nach Rückkehr von ausfuehren() müssen BEIDE Events (+500_000 und -380_000 Delta) im Store stehen:
    const evKeys = [...store.m.keys()].filter((k) => k.includes(":ev:"));
    expect(evKeys).toHaveLength(2);
    const stand = await zaehler.laden();
    const betriebe = Object.values(stand.betriebe);
    expect(betriebe).toHaveLength(1);
    expect(betriebe[0]).toMatchObject({ creditsMonat: 1, kostenMonat: 120_000 });
    expect(stand.gesamt).toMatchObject({ credits: 1, kostenTag: 120_000 });
  });

  it("wartet bei Anbieterfehler/Rückfall auf den asynchronen Credit-Erstattungs-Write im finally, bevor ausfuehren() auflöst", async () => {
    const { store, zaehler } = verzoegerterZaehler(2, 30);
    const limits = new Limits({
      jetzt: () => T0,
      tarifFuer: () => "intelligence",
      gesamtTagesCredits: 10_000,
      gesamtHartTagesCredits: 20_000,
      tageslimitAnteil: 1,
      senke: zaehler.senke,
    });
    limits.ladeStand(await zaehler.laden());

    const t = baueGateway({
      limits,
      modus: "skript",
      skript: () => { throw new AnbieterFehler("ungueltig", "400"); },
      extra: {
        kostenMaxJeStufe: () => 400_000,
        kostenIst: () => 100_000,
      },
    });

    const erg = await t.gw.ausfuehren(S.leitung, anfrageF2("02"));
    expect(erg.status).toBe("rueckfall");

    // Unmittelbar nach Rückkehr: Reservierung (+1 Cr, +400_000 µ€) UND Credit-Erstattung (-1 Cr, 0 µ€) dauerhaft gespeichert:
    const evKeys = [...store.m.keys()].filter((k) => k.includes(":ev:"));
    expect(evKeys).toHaveLength(2);
    const stand = await zaehler.laden();
    const betriebe = Object.values(stand.betriebe);
    expect(betriebe).toHaveLength(1);
    expect(betriebe[0]).toMatchObject({ creditsMonat: 0, kostenMonat: 400_000 });
    expect(stand.gesamt).toMatchObject({ credits: 0, kostenTag: 400_000 });
  });

  it("schluckt weder den primären Rückgabewert noch einen primären Fehler, falls limits.dauerhaft() im finally wirft", async () => {
    // (a) Erfolgsfall: dauerhaft() wirft beim 2. Aufruf (im finally) → Antwort "fertig" bleibt erhalten
    const limitsOk = testLimits({
      jetzt: () => T0,
      tarifFuer: () => "intelligence",
      gesamtTagesCredits: 10_000,
      gesamtHartTagesCredits: 20_000,
      tageslimitAnteil: 1,
    });
    const origOk = limitsOk.dauerhaft.bind(limitsOk);
    let aufrufOk = 0;
    vi.spyOn(limitsOk, "dauerhaft").mockImplementation(async (...args) => {
      aufrufOk += 1;
      if (aufrufOk >= 2) throw new Error("finally-dauerhaft-boom");
      return origOk(...args);
    });
    const tOk = baueGateway({ limits: limitsOk });
    const ergOk = await tOk.gw.ausfuehren(S.leitung, anfrageF2("03"));
    expect(ergOk.status).toBe("fertig");
    expect(aufrufOk).toBe(2);

    // (b) Fehlerfall (Pause während Lauf): dauerhaft() wirft beim 2. Aufruf (im finally) → primärer Fehler KI_PAUSIERT bleibt erhalten
    let aktiv = true;
    const limitsErr = testLimits({
      jetzt: () => T0,
      tarifFuer: () => "intelligence",
      gesamtTagesCredits: 10_000,
      gesamtHartTagesCredits: 20_000,
      tageslimitAnteil: 1,
    });
    const origErr = limitsErr.dauerhaft.bind(limitsErr);
    let aufrufErr = 0;
    vi.spyOn(limitsErr, "dauerhaft").mockImplementation(async (...args) => {
      aufrufErr += 1;
      if (aufrufErr >= 2) throw new Error("finally-dauerhaft-boom-2");
      return origErr(...args);
    });
    const tErr = baueGateway({
      limits: limitsErr,
      betriebAktiv: () => aktiv,
      modus: "skript",
      skript: () => {
        aktiv = false;
        return { text: "Es liegen keine Fakten vor." };
      },
    });
    await expect(tErr.gw.ausfuehren(S.leitung, anfrageF2("04"))).rejects.toMatchObject({ code: "KI_PAUSIERT" });
    expect(aufrufErr).toBe(2);
  });
});
