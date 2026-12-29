/* ==========================================================================
   WR-04 (W-R09 + W-R21) — Monatlicher Rechnungslauf-Planer & Ausnahme-Warteschlange
   ========================================================================== */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN,
  RECHNUNGSLAUF_TEST_KEY,
  RECHNUNGSLAUF_ZUSTAND_KEY,
  abrechnungstagPruefen,
  einzelKundeWiederholen,
  faelligerMonat,
  laufVorschau,
  rechnungslaufAusfuehren,
  verpassteMonateBerechnen,
} from "../server/lib/abrechnung/rechnungslauf-planer.mjs";
import {
  AUSNAHME_STATUS,
  AUSNAHME_WARTESCHLANGE_KEY,
  ausnahmeEintragen,
  ausnahmeErledigen,
  ausnahmeWiederholen,
  ausnahmeZurKlaerung,
  ausnahmenAuflisten,
  backoffBerechnen,
} from "../server/lib/abrechnung/ausnahme-warteschlange.mjs";

function memoryStore(initial = {}) {
  const map = new Map();
  let setCalls = 0;
  for (const [k, v] of Object.entries(initial)) {
    map.set(k, JSON.stringify(v));
  }
  return {
    map,
    get setCalls() { return setCalls; },
    async get(key, opts) {
      if (!map.has(key)) return null;
      const raw = map.get(key);
      return opts && opts.type === "json" ? JSON.parse(raw) : raw;
    },
    async setJSON(key, value) {
      setCalls += 1;
      map.set(key, JSON.stringify(value));
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-04-01T08:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("WR-04 / W-R09: Zeitzone Europe/Berlin, Abrechnungstag & Livesperre", () => {
  it("validiert Abrechnungstag strikt auf 1..28", () => {
    expect(abrechnungstagPruefen(1)).toEqual({ ok: true, tag: 1 });
    expect(abrechnungstagPruefen(28)).toEqual({ ok: true, tag: 28 });
    for (const bad of [0, -1, 29, 30, 31, 1.5, "1", null, undefined]) {
      expect(abrechnungstagPruefen(bad).ok).toBe(false);
    }
  });

  it("rechnet DST- und Monatsgrenzen sicher in Europe/Berlin", () => {
    /* Sommerzeitumstellung 28.03.2027: UTC noch 27. bzw. 28., Berlin Tag 28 */
    expect(faelligerMonat("2027-03-28T00:30:00.000Z", 28)).toMatchObject({ stichtag: "2027-03-28", monat: "2027-03" });
    expect(faelligerMonat("2027-03-28T01:30:00.000Z", 28)).toMatchObject({ stichtag: "2027-03-28", monat: "2027-03" });

    /* CEST-Monatsgrenze: 31.03. 22:30 UTC ist in Berlin bereits 01.04. 00:30 CEST -> April fällig! */
    expect(faelligerMonat("2027-03-31T22:30:00.000Z", 1)).toMatchObject({ stichtag: "2027-04-01", monat: "2027-04" });
    expect(faelligerMonat("2027-03-31T21:30:00.000Z", 1)).toMatchObject({ stichtag: "2027-03-31", monat: "2027-03" });

    /* CET-Monatsgrenze nach Herbstumstellung: 31.10. 23:30 UTC ist in Berlin bereits 01.11. 00:30 CET */
    expect(faelligerMonat("2027-10-31T23:30:00.000Z", 1)).toMatchObject({ stichtag: "2027-11-01", monat: "2027-11" });
    expect(faelligerMonat("2027-10-31T22:30:00.000Z", 1)).toMatchObject({ stichtag: "2027-10-31", monat: "2027-10" });

    /* Vor Abrechnungstag 15 -> Vormonat */
    expect(faelligerMonat("2027-04-14T12:00:00.000Z", 15)).toMatchObject({ stichtag: "2027-04-14", monat: "2027-03" });
    expect(faelligerMonat("2027-04-15T12:00:00.000Z", 15)).toMatchObject({ stichtag: "2027-04-15", monat: "2027-04" });
  });

  it("hält produktiven Rechnungslauf fail-closed gesperrt und lässt Vorschau ohne Live-Zähler laufen", async () => {
    expect(AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN).toBe(false);
    const store = memoryStore();
    const erstelleSpy = vi.fn(async () => ({ ok: true, rechnungsNr: "RE-1" }));

    const prod = await rechnungslaufAusfuehren(store, {
      modus: "produktiv",
      jetzt: "2027-04-01T08:00:00.000Z",
      kunden: [{ raum: "raum-a", mandantId: "m1" }],
      rechnungErstellenFn: erstelleSpy,
    });
    expect(prod).toMatchObject({ ok: false, status: 403, code: "LIVE_GESPERRT" });
    expect(erstelleSpy).not.toHaveBeenCalled();
    expect(store.setCalls).toBe(0);

    const einzelProd = await einzelKundeWiederholen(store, {
      modus: "produktiv",
      monat: "2027-04",
      kunde: { raum: "raum-a", mandantId: "m1" },
      rechnungErstellenFn: erstelleSpy,
    });
    expect(einzelProd).toMatchObject({ ok: false, status: 403, code: "LIVE_GESPERRT" });
    expect(erstelleSpy).not.toHaveBeenCalled();

    const vorschau = await laufVorschau(store, {
      jetzt: "2027-04-01T08:00:00.000Z",
      kunden: [{ raum: "raum-a", mandantId: "m1" }],
      rechnungErstellenFn: erstelleSpy,
    });
    expect(vorschau).toMatchObject({ ok: true, modus: "vorschau", zielMonat: "2027-04", liveZaehlerVerbraucht: false });
    expect(erstelleSpy).toHaveBeenCalledWith(
      expect.objectContaining({ mandantId: "m1" }),
      expect.objectContaining({ vorschau: true, modus: "vorschau" }),
    );
    expect(store.setCalls).toBe(0);
    expect(await store.get(RECHNUNGSLAUF_ZUSTAND_KEY, { type: "json" })).toBeNull();
  });
});

describe("WR-04 / W-R09: WAL-Wiederaufnahme, Nachholung, Fehlerisolation & Einzelretry", () => {
  it("setzt abgebrochenen Lauf ohne Doppelabrechnung fort und respektiert aktives Lease", async () => {
    const store = memoryStore({
      [RECHNUNGSLAUF_TEST_KEY]: {
        version: 1,
        letzterAbgeschlossenerMonat: "2027-02",
        laeufe: {
          "2027-03": {
            monat: "2027-03",
            modus: "test",
            ausfuehrungsId: "rl_alt",
            status: "in_arbeit",
            gestartetAm: "2027-03-01T08:00:00.000Z",
            abgeschlossenAm: null,
            lease: { ausfuehrungsId: "rl_alt", gehaltenSeit: "2027-04-01T07:58:00.000Z" },
            kunden: {
              "raum-a::m1": { raum: "raum-a", mandantId: "m1", status: "erstellt", rechnungsNr: "RE-2027-03-1", versuche: 1 },
              "raum-a::m2": { raum: "raum-a", mandantId: "m2", status: "in_arbeit", ausfuehrungsId: "rl_alt", versuche: 1 },
              "raum-a::m3": { raum: "raum-a", mandantId: "m3", status: "offen", versuche: 0 },
            },
          },
        },
      },
    });
    const aufrufe = [];
    const fn = async (kunde, ctx) => {
      aufrufe.push({ id: kunde.mandantId, wiederaufnahme: ctx.wiederaufnahme, ausfuehrungsId: ctx.ausfuehrungsId });
      return { ok: true, rechnungsNr: `RE-${ctx.monat}-${kunde.mandantId}` };
    };
    const kunden = [
      { raum: "raum-a", mandantId: "m1" },
      { raum: "raum-a", mandantId: "m2" },
      { raum: "raum-a", mandantId: "m3" },
    ];

    /* Aktives Lease blockiert parallelen Lauf */
    const blockiert = await rechnungslaufAusfuehren(store, {
      modus: "test",
      jetzt: "2027-04-01T08:00:00.000Z",
      monat: "2027-03",
      kunden,
      ausfuehrungsId: "rl_neu",
      rechnungErstellenFn: fn,
    });
    expect(blockiert).toMatchObject({ ok: false, status: 409, code: "LAUF_GESPERRT" });
    expect(aufrufe).toEqual([]);

    /* Nach Lease-Ablauf (oder expliziter Übernahme): m1 wird übersprungen, m2 bekommt wiederaufnahme=true & alte ausfuehrungsId, m3 läuft normal */
    const fortgesetzt = await rechnungslaufAusfuehren(store, {
      modus: "test",
      jetzt: "2027-04-01T08:20:00.000Z",
      monat: "2027-03",
      kunden,
      ausfuehrungsId: "rl_neu",
      rechnungErstellenFn: fn,
    });
    expect(fortgesetzt).toMatchObject({ ok: true, erstellt: 3, fehler: 0 });
    expect(aufrufe).toEqual([
      { id: "m2", wiederaufnahme: true, ausfuehrungsId: "rl_alt" },
      { id: "m3", wiederaufnahme: false, ausfuehrungsId: "rl_neu" },
    ]);
    expect(await store.get(RECHNUNGSLAUF_ZUSTAND_KEY, { type: "json" })).toBeNull();
  });

  it("holt verpasste Monate deterministisch und begrenzt nach, ohne abgeschlossene Monate doppelt abzurechnen", async () => {
    expect(verpassteMonateBerechnen("2026-10", "2027-04", 3)).toEqual({
      monate: ["2026-11", "2026-12", "2027-01"],
      begrenzt: true,
      verbleibend: 3,
    });

    const store = memoryStore({
      [RECHNUNGSLAUF_TEST_KEY]: {
        version: 1,
        letzterAbgeschlossenerMonat: "2027-01",
        laeufe: {},
      },
    });
    const abgerechnet = [];
    const kunden = [{ raum: "raum-a", mandantId: "m1" }];
    const fn = async (k, ctx) => {
      abgerechnet.push(`${ctx.monat}:${k.mandantId}`);
      return { ok: true, rechnungsNr: `RE-${ctx.monat}` };
    };

    const lauf1 = await rechnungslaufAusfuehren(store, {
      modus: "test",
      jetzt: "2027-04-01T08:00:00.000Z",
      kunden,
      maxNachholMonate: 2,
      rechnungErstellenFn: fn,
    });
    expect(lauf1.monate.map((m) => m.monat)).toEqual(["2027-02", "2027-03"]);
    expect(lauf1.begrenzt).toBe(true);
    expect(lauf1.verbleibend).toBe(1);

    const lauf2 = await rechnungslaufAusfuehren(store, {
      modus: "test",
      jetzt: "2027-04-01T09:00:00.000Z",
      kunden,
      maxNachholMonate: 2,
      rechnungErstellenFn: fn,
    });
    expect(lauf2.monate.map((m) => m.monat)).toEqual(["2027-04"]);
    expect(abgerechnet).toEqual(["2027-02:m1", "2027-03:m1", "2027-04:m1"]);

    /* Drittes Ausführen im selben Monat macht nichts doppelt */
    const lauf3 = await rechnungslaufAusfuehren(store, {
      modus: "test",
      jetzt: "2027-04-01T10:00:00.000Z",
      kunden,
      rechnungErstellenFn: fn,
    });
    expect(lauf3.monate).toEqual([]);
    expect(abgerechnet).toHaveLength(3);
  });

  it("isoliert 1 fehlerhaften Kunden bei 49 erfolgreichen und ermöglicht gezielten Einzelretry bis zum Monatsabschluss", async () => {
    const store = memoryStore();
    const kunden = Array.from({ length: 50 }, (_, i) => ({
      raum: "raum-a",
      mandantId: `m${String(i + 1).padStart(2, "0")}`,
    }));
    const sollFehler = new Set(["m17"]);
    const rechnungsAufrufe = [];
    const fn = async (k, ctx) => {
      rechnungsAufrufe.push(k.mandantId);
      if (sollFehler.has(k.mandantId)) {
        throw new Error("Vorübergehender Druckfehler für DE89 3704 0044 0532 0130 00");
      }
      return { ok: true, rechnungsNr: `RE-${ctx.monat}-${k.mandantId}` };
    };

    const lauf = await rechnungslaufAusfuehren(store, {
      modus: "test",
      jetzt: "2027-04-01T08:00:00.000Z",
      kunden,
      rechnungErstellenFn: fn,
    });
    expect(lauf).toMatchObject({ ok: true, erstellt: 49, fehler: 1 });
    expect((await store.get(RECHNUNGSLAUF_TEST_KEY, { type: "json" })).letzterAbgeschlossenerMonat).toBeNull();

    /* Ausnahme wurde redigiert eingetragen */
    const ausn = await ausnahmenAuflisten(store, { raum: "raum-a", mandantId: "m17" });
    expect(ausn.eintraege).toHaveLength(1);
    expect(ausn.eintraege[0].meldung).not.toContain("DE89 3704 0044 0532 0130 00");
    expect(ausn.eintraege[0].meldung).toContain("DE**...3000");

    /* Gezielter Einzelretry nur für m17 (andere 49 werden nicht angefasst) */
    sollFehler.clear();
    rechnungsAufrufe.length = 0;
    const retry = await einzelKundeWiederholen(store, {
      modus: "test",
      monat: "2027-04",
      kunde: { raum: "raum-a", mandantId: "m17" },
      jetzt: "2027-04-01T09:00:00.000Z",
      rechnungErstellenFn: fn,
    });
    expect(retry).toMatchObject({ ok: true, idempotent: false, status: "erstellt", rechnungsNr: "RE-2027-04-m17" });
    expect(rechnungsAufrufe).toEqual(["m17"]);
    expect((await store.get(RECHNUNGSLAUF_TEST_KEY, { type: "json" })).letzterAbgeschlossenerMonat).toBe("2027-04");

    /* Zweiter Einzelretry ist idempotent */
    const retry2 = await einzelKundeWiederholen(store, {
      modus: "test",
      monat: "2027-04",
      kunde: { raum: "raum-a", mandantId: "m17" },
      rechnungErstellenFn: fn,
    });
    expect(retry2).toMatchObject({ ok: true, idempotent: true, status: "erstellt", rechnungsNr: "RE-2027-04-m17" });
    expect(rechnungsAufrufe).toEqual(["m17"]);
  });

  it("leitet Zahlungs-Timeout aus Rechnungslauf als nicht wiederholbare Klärungsausnahme weiter", async () => {
    const store = memoryStore();
    await rechnungslaufAusfuehren(store, {
      modus: "test",
      jetzt: "2027-04-01T08:00:00.000Z",
      kunden: [{ raum: "raum-a", mandantId: "mT" }],
      rechnungErstellenFn: async () => ({ ok: false, code: "ZAHLUNG_TIMEOUT", fehler: "Gateway Timeout" }),
    });
    const liste = await ausnahmenAuflisten(store, { raum: "raum-a", mandantId: "mT" });
    expect(liste.eintraege).toHaveLength(1);
    expect(liste.eintraege[0]).toMatchObject({
      art: "zahlungs_timeout",
      status: AUSNAHME_STATUS.KLAERUNG_ERFORDERLICH,
      wiederholbar: false,
    });
  });
});

describe("WR-04 / W-R21: Ausnahme-Warteschlange (Backoff, Timeout-Sperre, Kapazität, Redaktion)", () => {
  it("erzwingt exponentiellen Backoff, Versuchsgrenze und blockiert unklare Zahlungen/Timeouts hart", async () => {
    expect(backoffBerechnen(1, { basisMs: 1000, maxMs: 10_000 })).toBe(1000);
    expect(backoffBerechnen(2, { basisMs: 1000, maxMs: 10_000 })).toBe(2000);
    expect(backoffBerechnen(3, { basisMs: 1000, maxMs: 10_000 })).toBe(4000);
    expect(backoffBerechnen(10, { basisMs: 1000, maxMs: 10_000 })).toBe(10_000);

    const store = memoryStore();
    const eing = await ausnahmeEintragen(store, {
      raum: "raum-a",
      mandantId: "m1",
      art: "versand",
      fehlerCode: "SMTP_TEMP",
      meldung: "Versandfehler mit secret token abcdef und IBAN DE89 3704 0044 0532 0130 00",
      details: { iban: "DE89 3704 0044 0532 0130 00", apiKey: "test-placeholder-key", grund: "timeout" },
      dedupKey: "versand:1",
      maxVersuche: 2,
    }, { jetzt: "2027-04-01T08:00:00.000Z", basisBackoffMs: 60_000 });
    expect(eing.ok).toBe(true);
    expect(eing.eintrag.details.iban).toBe("DE**...3000");
    expect(eing.eintrag.details.apiKey).toBe("[ENTFERNT]");
    expect(eing.eintrag.meldung).not.toContain("DE89 3704 0044 0532 0130 00");

    /* Dedup */
    const dup = await ausnahmeEintragen(store, {
      raum: "raum-a",
      mandantId: "m1",
      art: "versand",
      dedupKey: "versand:1",
    }, { jetzt: "2027-04-01T08:00:10.000Z" });
    expect(dup.idempotent).toBe(true);

    /* Vor Backoff-Ende blockiert (429) */
    const spy = vi.fn(async () => ({ ok: false, code: "SMTP_TEMP", fehler: "weiterhin down" }));
    const zuFrueh = await ausnahmeWiederholen(store, eing.eintrag.id, {
      jetzt: "2027-04-01T08:00:30.000Z",
      wiederholenFn: spy,
      basisBackoffMs: 60_000,
    });
    expect(zuFrueh).toMatchObject({ ok: false, status: 429, code: "BACKOFF_AKTIV" });
    expect(spy).not.toHaveBeenCalled();

    /* Versuch 1 schlägt fehl -> Backoff wächst (2 min) */
    const v1 = await ausnahmeWiederholen(store, eing.eintrag.id, {
      jetzt: "2027-04-01T08:01:00.000Z",
      wiederholenFn: spy,
      basisBackoffMs: 60_000,
    });
    expect(v1).toMatchObject({ ok: false, status: 502, code: "WIEDERHOLUNG_FEHLGESCHLAGEN" });
    expect(v1.eintrag.versuche).toBe(1);
    expect(v1.eintrag.naechsterVersuchAm).toBe("2027-04-01T08:03:00.000Z");

    /* Versuch 2 erreicht maxVersuche -> klaerung_erforderlich */
    const v2 = await ausnahmeWiederholen(store, eing.eintrag.id, {
      jetzt: "2027-04-01T08:03:00.000Z",
      wiederholenFn: spy,
      basisBackoffMs: 60_000,
    });
    expect(v2).toMatchObject({ ok: false, status: 409, code: "KLAERUNG_ERFORDERLICH" });
    expect(v2.eintrag.status).toBe(AUSNAHME_STATUS.KLAERUNG_ERFORDERLICH);
    expect(v2.eintrag.naechsterVersuchAm).toBeNull();

    /* Unklare Zahlung / Timeout darf NIEMALS wiederholt werden (auch nicht mit sofort: true) */
    const timeoutAusn = await ausnahmeEintragen(store, {
      raum: "raum-a",
      mandantId: "m1",
      art: "zahlungs_timeout",
      meldung: "SEPA-Antwort ausgeblieben",
    }, { jetzt: "2027-04-01T08:05:00.000Z" });
    expect(timeoutAusn.eintrag.status).toBe(AUSNAHME_STATUS.KLAERUNG_ERFORDERLICH);
    expect(timeoutAusn.eintrag.wiederholbar).toBe(false);

    const nieSpy = vi.fn(async () => ({ ok: true }));
    const blockTimeout = await ausnahmeWiederholen(store, timeoutAusn.eintrag.id, {
      jetzt: "2027-04-01T09:00:00.000Z",
      sofort: true,
      wiederholenFn: nieSpy,
    });
    expect(blockTimeout).toMatchObject({ ok: false, status: 409, code: "NICHT_WIEDERHOLBAR" });
    expect(nieSpy).not.toHaveBeenCalled();

    /* Mandantentrennung */
    expect((await ausnahmenAuflisten(store, { raum: "raum-b", mandantId: "m2" })).eintraege).toEqual([]);
    expect((await ausnahmeZurKlaerung(store, eing.eintrag.id, { raum: "raum-b", mandantId: "m2" })).status).toBe(404);
    expect((await ausnahmeErledigen(store, eing.eintrag.id, { raum: "raum-b", mandantId: "m2" })).status).toBe(404);
  });

  it("verwirft offene Ausnahmen bei Kapazitätsgrenze niemals still und verweigert beschädigten Zustand fail-closed", async () => {
    const store = memoryStore();
    const e1 = await ausnahmeEintragen(store, { raum: "raum-a", mandantId: "m1", art: "versand" }, { maxKapazitaet: 2 });
    const e2 = await ausnahmeEintragen(store, { raum: "raum-a", mandantId: "m2", art: "bankimport" }, { maxKapazitaet: 2 });
    expect(e1.ok && e2.ok).toBe(true);

    /* Beide offen -> 3. Eintrag MUSS mit 507 WARTESCHLANGE_VOLL abgewiesen werden */
    const voll = await ausnahmeEintragen(store, { raum: "raum-a", mandantId: "m3", art: "versand" }, { maxKapazitaet: 2 });
    expect(voll).toMatchObject({ ok: false, status: 507, code: "WARTESCHLANGE_VOLL" });
    expect((await ausnahmenAuflisten(store)).zusammenfassung.offen).toBe(2);

    /* Sobald e1 erledigt ist, wird nur e1 verdrängt — offene e2 bleibt erhalten */
    await ausnahmeErledigen(store, e1.eintrag.id, { notiz: "behoben", akteur: "betreiber" });
    const e3 = await ausnahmeEintragen(store, { raum: "raum-a", mandantId: "m3", art: "versand" }, { maxKapazitaet: 2 });
    expect(e3.ok).toBe(true);
    const nach = await ausnahmenAuflisten(store);
    expect(nach.eintraege.map((x) => x.mandantId)).toEqual(["m2", "m3"]);

    /* Beschädigter Zustand -> fail-closed ohne Überschreiben */
    const kaputt = memoryStore({ [AUSNAHME_WARTESCHLANGE_KEY]: { version: 1, eintraege: "kein-array" } });
    const err = await ausnahmeEintragen(kaputt, { raum: "raum-a", mandantId: "m1", art: "versand" });
    expect(err).toMatchObject({ ok: false, status: 500, code: "WARTESCHLANGE_BESCHAEDIGT" });
    expect(kaputt.setCalls).toBe(0);
  });

  it("Review-Runde-1 Regressionen: parallele Einzelretry-Sperre, ZAHLUNG_TIMEOUT-Wiederholsperre, defektes Lease, sonstige-Codes & Secret-Redaktion", async () => {
    /* 1. Inline-Secret-Redaktion (inkl. secret token, Bearer, api_key=/password:) */
    const secStore = memoryStore();
    const eing = await ausnahmeEintragen(secStore, {
      raum: "raum-a",
      mandantId: "m1",
      art: "versand",
      meldung: "Versandfehler mit secret token abcdef und Bearer eyJhbGciOiJIUzI1NiJ9 api_key=sk_test_12345 password:geheim!",
    }, { jetzt: "2027-04-01T08:00:00.000Z" });
    expect(eing.ok).toBe(true);
    expect(eing.eintrag.meldung).not.toContain("abcdef");
    expect(eing.eintrag.meldung).not.toContain("eyJhbGciOiJIUzI1NiJ9");
    expect(eing.eintrag.meldung).not.toContain("sk_test_12345");
    expect(eing.eintrag.meldung).not.toContain("geheim!");

    /* 1b. Freistehende Geheimnismuster (AIza, sk-[_-], ghp_, github_pat_, AKIA, PEM, Bearer) */
    const freistehend = [
      ["AIza", "SyFakeTestKey0123456789abcdef"].join(""),
      ["sk-proj", "-", "FakeKey0123456789abcdef"].join(""),
      ["sk-ant", "-", "FakeKey0123456789abcdef"].join(""),
      ["ghp", "_", "FakeToken0123456789abcdef"].join(""),
      ["github_pat", "_", "FakeToken0123456789abcdef"].join(""),
      ["AK", "IA", "0123456789ABCDEF"].join(""),
      ["Bearer", " ", "abc123def456ghi+/="].join(""),
    ];
    const pemBlock = ["-----BEGIN ", "PRIVATE KEY-----\nMIIFAKEBODY123456\n-----END ", "PRIVATE KEY-----"].join("");
    for (const s of [...freistehend, pemBlock]) {
      const e = await ausnahmeEintragen(secStore, {
        raum: "raum-a",
        mandantId: "m1",
        art: "versand",
        meldung: `Fehlerwert ${s} ref-42`,
      }, { jetzt: "2027-04-01T08:00:00.000Z" });
      expect(e.ok).toBe(true);
      expect(e.eintrag.meldung).not.toContain(s);
      expect(e.eintrag.meldung).not.toContain("MIIFAKEBODY123456");
      expect(e.eintrag.meldung).toContain("[ENTFERNT]");
      expect(e.eintrag.meldung).toContain("ref-42");
    }

    /* 2. NICHT_WIEDERHOLBARE_CODES greifen auch bei art: "sonstige" (Eintragen, Rückgabe, geworfene Exception) */
    const codeEing = await ausnahmeEintragen(secStore, {
      raum: "raum-a",
      mandantId: "m1",
      art: "sonstige",
      fehlerCode: "LASTSCHRIFT_TIMEOUT",
      meldung: "Unklarer Einzug",
    }, { jetzt: "2027-04-01T08:00:00.000Z" });
    expect(codeEing.eintrag).toMatchObject({ status: AUSNAHME_STATUS.KLAERUNG_ERFORDERLICH, wiederholbar: false });
    const nieFn = vi.fn(async () => ({ ok: true }));
    expect((await ausnahmeWiederholen(secStore, codeEing.eintrag.id, { sofort: true, wiederholenFn: nieFn })).code).toBe("NICHT_WIEDERHOLBAR");
    expect(nieFn).not.toHaveBeenCalled();

    const retCodeEing = await ausnahmeEintragen(secStore, {
      raum: "raum-a",
      mandantId: "m2",
      art: "sonstige",
      fehlerCode: "TEMP",
    }, { jetzt: "2027-04-01T08:00:00.000Z" });
    const retErg = await ausnahmeWiederholen(secStore, retCodeEing.eintrag.id, {
      sofort: true,
      wiederholenFn: async () => ({ ok: false, code: "ZAHLUNG_UNKLAR", fehler: "Antwort unklar" }),
    });
    expect(retErg).toMatchObject({ ok: false, status: 409, code: "KLAERUNG_ERFORDERLICH" });
    expect(retErg.eintrag.wiederholbar).toBe(false);

    const throwCodeEing = await ausnahmeEintragen(secStore, {
      raum: "raum-a",
      mandantId: "m3",
      art: "sonstige",
      fehlerCode: "TEMP",
    }, { jetzt: "2027-04-01T08:00:00.000Z" });
    const throwErg = await ausnahmeWiederholen(secStore, throwCodeEing.eintrag.id, {
      sofort: true,
      wiederholenFn: async () => {
        const e = /** @type {Error & { code?: string }} */ (new Error("Lastschrift timeout"));
        e.code = "LASTSCHRIFT_TIMEOUT";
        throw e;
      },
    });
    expect(throwErg).toMatchObject({ ok: false, status: 409, code: "KLAERUNG_ERFORDERLICH" });
    expect(throwErg.eintrag.wiederholbar).toBe(false);

    /* 3. Defektes/fehlendes gehaltenSeit -> fail-closed (LAUF_GESPERRT), nur mit uebernahme: true übernehmbar */
    const defektLeaseStore = memoryStore({
      [RECHNUNGSLAUF_TEST_KEY]: {
        version: 1,
        letzterAbgeschlossenerMonat: "2027-03",
        laeufe: {
          "2027-04": {
            monat: "2027-04",
            modus: "test",
            ausfuehrungsId: "rl_defekt",
            status: "in_arbeit",
            gestartetAm: "2027-04-01T08:00:00.000Z",
            lease: { ausfuehrungsId: "rl_defekt", gehaltenSeit: "kein-datum" },
            kunden: {
              "raum-a::m1": { raum: "raum-a", mandantId: "m1", status: "offen", versuche: 0 },
            },
          },
        },
      },
    });
    const runSpy = vi.fn(async () => ({ ok: true, rechnungsNr: "RE-1" }));
    expect(await rechnungslaufAusfuehren(defektLeaseStore, {
      modus: "test",
      jetzt: "2027-04-01T12:00:00.000Z",
      monat: "2027-04",
      kunden: [{ raum: "raum-a", mandantId: "m1" }],
      ausfuehrungsId: "rl_neu",
      rechnungErstellenFn: runSpy,
    })).toMatchObject({ ok: false, status: 409, code: "LAUF_GESPERRT" });
    expect(runSpy).not.toHaveBeenCalled();

    expect(await einzelKundeWiederholen(defektLeaseStore, {
      modus: "test",
      jetzt: "2027-04-01T12:00:00.000Z",
      monat: "2027-04",
      kunde: { raum: "raum-a", mandantId: "m1" },
      ausfuehrungsId: "rl_einzel",
      rechnungErstellenFn: runSpy,
    })).toMatchObject({ ok: false, status: 409, code: "LAUF_GESPERRT" });
    expect(runSpy).not.toHaveBeenCalled();

    /* Explizite Übernahme funktioniert */
    expect(await einzelKundeWiederholen(defektLeaseStore, {
      modus: "test",
      jetzt: "2027-04-01T12:00:00.000Z",
      monat: "2027-04",
      kunde: { raum: "raum-a", mandantId: "m1" },
      ausfuehrungsId: "rl_einzel",
      uebernahme: true,
      rechnungErstellenFn: runSpy,
    })).toMatchObject({ ok: true, status: "erstellt" });

    /* 4. Paralleler einzelKundeWiederholen-Aufruf wird mit 409 LAUF_GESPERRT abgewiesen */
    const raceStore = memoryStore();
    let releaseRace;
    const raceGate = new Promise((r) => { releaseRace = r; });
    const raceCalls = [];
    const raceFn = async () => {
      raceCalls.push("run");
      await raceGate;
      return { ok: true, rechnungsNr: "RE-RACE" };
    };
    const r1 = einzelKundeWiederholen(raceStore, {
      modus: "test",
      jetzt: "2027-04-01T08:00:00.000Z",
      monat: "2027-04",
      kunde: { raum: "raum-a", mandantId: "mRace" },
      ausfuehrungsId: "rl_race_1",
      rechnungErstellenFn: raceFn,
    });
    /* Warten bis r1 den WAL-Status/Lease gesetzt hat */
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    const r2 = await einzelKundeWiederholen(raceStore, {
      modus: "test",
      jetzt: "2027-04-01T08:00:05.000Z",
      monat: "2027-04",
      kunde: { raum: "raum-a", mandantId: "mRace" },
      ausfuehrungsId: "rl_race_2",
      rechnungErstellenFn: raceFn,
    });
    expect(r2).toMatchObject({ ok: false, status: 409, code: "LAUF_GESPERRT" });
    releaseRace();
    expect(await r1).toMatchObject({ ok: true, status: "erstellt", rechnungsNr: "RE-RACE" });
    expect(raceCalls).toHaveLength(1);

    /* 5. Nach ZAHLUNG_TIMEOUT sperren SOWOHL rechnungslaufAusfuehren ALS AUCH einzelKundeWiederholen jede Neuausführung */
    const toStore = memoryStore();
    const toSpy = vi.fn(async () => ({ ok: false, code: "ZAHLUNG_TIMEOUT", fehler: "Gateway Timeout" }));
    await rechnungslaufAusfuehren(toStore, {
      modus: "test",
      jetzt: "2027-04-01T08:00:00.000Z",
      monat: "2027-04",
      kunden: [{ raum: "raum-a", mandantId: "mTO" }],
      rechnungErstellenFn: toSpy,
    });
    expect(toSpy).toHaveBeenCalledTimes(1);
    const toStand = (await toStore.get(RECHNUNGSLAUF_TEST_KEY, { type: "json" })).laeufe["2027-04"].kunden["raum-a::mTO"];
    expect(toStand.wiederholbar).toBe(false);

    const erneutLauf = await rechnungslaufAusfuehren(toStore, {
      modus: "test",
      jetzt: "2027-04-01T09:00:00.000Z",
      monat: "2027-04",
      kunden: [{ raum: "raum-a", mandantId: "mTO" }],
      rechnungErstellenFn: toSpy,
    });
    expect(erneutLauf.monate[0].eintraege[0]).toMatchObject({
      status: "fehler",
      fehlerCode: "ZAHLUNG_TIMEOUT",
      nichtWiederholbar: true,
      klaerungErforderlich: true,
    });
    expect(toSpy).toHaveBeenCalledTimes(1);

    const erneutEinzel = await einzelKundeWiederholen(toStore, {
      modus: "test",
      jetzt: "2027-04-01T09:05:00.000Z",
      monat: "2027-04",
      kunde: { raum: "raum-a", mandantId: "mTO" },
      rechnungErstellenFn: toSpy,
    });
    expect(erneutEinzel).toMatchObject({ ok: false, status: 409, code: "NICHT_WIEDERHOLBAR" });
    expect(toSpy).toHaveBeenCalledTimes(1);
  });
});
