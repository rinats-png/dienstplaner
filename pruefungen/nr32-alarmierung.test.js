/* Nr. 32/33/50: Ereignishistorie (Entprellung, Bündelung, Quittung), Eskalation, Tagesübersicht, Datenschutzvorfall,
   Kanäle, Kapazitätsschwellen und der Weg POST /lage. Feste Uhr, kein Netz. */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { historieNormal, historieFuehrer, eskalationen, tagesuebersicht, quittieren, vorfallAnlegen, vorfallStand,
  SCHLUESSEL, AUFBEWAHRUNG_MS } from "../server/lib/alarm-historie.mjs";
import { kanaeleSender, meldungsText, alarmMailAdresse } from "../server/lib/alarm-kanaele.mjs";
import { historienTakt } from "../server/lib/gesund.mjs";
import { kapazitaetBewerten, containerGrenze, BESTAND_WARNUNG_BYTES, BESTAND_KRITISCH_BYTES } from "../server/lib/kapazitaet.mjs";
import { MeldungenInhalt, meldungName } from "../src/ansichten/betreibermeldungen.jsx";
import { pruefName } from "../src/komponenten/betreiber-lage.jsx";
import { baueKostenTrennung, pilotSchwellenAlarmSenden } from "../server/funktionen/ki-kosten.mjs";

const T0 = Date.parse("2026-12-14T03:00:00Z"), MIN = 60000, STD = 60 * MIN;
const schlecht = (stufe = "kritisch", ursachen) => ({ stufe, pruefungen: { ablage: { stufe, ...(ursachen ? { ursachen } : {}) }, platz: { stufe: "ok" } } });
const gut = { stufe: "ok", pruefungen: { ablage: { stufe: "ok" } } };
const speicher = () => {
  const d = new Map();
  return { d, get: async (k) => (d.has(k) ? JSON.parse(d.get(k)) : null), setJSON: async (k, v) => { d.set(k, JSON.stringify(v)); } };
};
const offen = (h, takt, jetzt = T0) => { takt(h, schlecht(), jetzt); takt(h, schlecht(), jetzt + 2 * MIN); };

describe("Ereignishistorie", () => {
  it("entsteht erst nach der Entprellung, endet entprellt und bündelt die Wiederkehr", () => {
    const h = historieNormal(null), takt = historieFuehrer({ entprellungMs: 2 * MIN });
    takt(h, schlecht(), T0);
    expect(h.ereignisse).toEqual([]);
    takt(h, schlecht(), T0 + 2 * MIN);
    expect(h.ereignisse).toHaveLength(1);
    expect(h.ereignisse[0]).toMatchObject({ kennung: "ablage", stufe: "kritisch", anzahl: 1, ende: null, quittiert: null });
    takt(h, gut, T0 + 3 * MIN);
    expect(h.ereignisse[0].ende).toBeNull();
    takt(h, gut, T0 + 5 * MIN);
    expect(h.ereignisse[0].ende).not.toBeNull();
    offen(h, takt, T0 + STD);
    expect(h.ereignisse).toHaveLength(1);
    expect(h.ereignisse[0]).toMatchObject({ anzahl: 2, ende: null });
  });
  it("Verschärfung hebt die Quittung auf; Ursachen zählen getrennt; Erledigtes fällt nach der Frist weg", () => {
    const h = historieNormal(null), takt = historieFuehrer({ entprellungMs: 0 });
    takt(h, schlecht("warnung", ["5xx"]), T0);
    expect(h.ereignisse[0].kennung).toBe("ablage:5xx");
    expect(quittieren(h, h.ereignisse[0].id, T0 + MIN)).toBe(true);
    expect(quittieren(h, "fremd", T0)).toBe(false);
    takt(h, schlecht("kritisch", ["5xx"]), T0 + 2 * MIN);
    expect(h.ereignisse[0]).toMatchObject({ stufe: "kritisch", quittiert: null });
    takt(h, gut, T0 + 3 * MIN);
    takt(h, gut, T0 + 3 * MIN + AUFBEWAHRUNG_MS);
    expect(h.ereignisse).toEqual([]);
  });
});

describe("Eskalation und Tagesübersicht", () => {
  it("eskaliert nur unbestätigte kritische Ereignisse, höchstens dreimal", () => {
    const h = historieNormal(null);
    offen(h, historieFuehrer({ entprellungMs: MIN }));
    const bei = (min) => eskalationen(h, T0 + min * MIN, { nachMs: 30 * MIN });
    expect(bei(20)).toEqual([]);
    expect(bei(32)).toMatchObject([{ art: "eskalation", stufe: "kritisch", betroffen: ["ablage"] }]);
    expect(bei(40)).toEqual([]);
    expect(bei(62)).toHaveLength(1);
    expect(bei(92)).toHaveLength(1);
    expect(bei(200)).toEqual([]);
    h.ereignisse[0].eskaliert = 0;
    quittieren(h, h.ereignisse[0].id, T0 + 201 * MIN);
    expect(bei(300)).toEqual([]);
  });
  it("Übersicht einmal je Tag ab 7 Uhr Berlin und nur, wenn etwas vorliegt", () => {
    const h = historieNormal(null);
    expect(tagesuebersicht(h, T0 + 4 * STD)).toBeNull();          // nichts vorhanden
    offen(h, historieFuehrer({ entprellungMs: MIN }), T0 + 24 * STD);
    expect(tagesuebersicht(h, T0 + 26 * STD)).toBeNull();         // 06:00 Berlin
    expect(tagesuebersicht(h, T0 + 27 * STD + 5 * MIN)).toMatchObject({ art: "tagesuebersicht", stufe: "kritisch",
      zahlen: { offen: 1, unbestaetigt: 1, neu: 1, datenschutzvorfaelle: 0 } });
    expect(tagesuebersicht(h, T0 + 28 * STD)).toBeNull();
  });
});

describe("Datenschutzvorfall", () => {
  it("hat eigene Schritte und erinnert 24 h vor Fristende und bei Ablauf je einmal", () => {
    const h = historieNormal(null);
    expect(vorfallAnlegen(h, "morgen", T0)).toHaveProperty("fehler");
    expect(vorfallAnlegen(h, new Date(T0 + STD).toISOString(), T0)).toHaveProperty("fehler");
    const { id } = /** @type {{id: string}} */ (vorfallAnlegen(h, undefined, T0));
    const bei = (std) => eskalationen(h, T0 + std * STD, { nachMs: STD }).map((n) => n.art);
    expect(bei(1)).toEqual([]);
    expect(bei(49)).toEqual(["datenschutz-frist"]);
    expect(bei(50)).toEqual([]);
    expect(bei(73)).toEqual(["datenschutz-frist-abgelaufen"]);
    expect(vorfallStand(h, id, "abgeschlossen", T0)).toBe(false);
    for (const s of ["bewertet", "gemeldet", "abgeschlossen"]) expect(vorfallStand(h, id, s, T0)).toBe(true);
    expect(bei(100)).toEqual([]);
  });
});

describe("Kanäle und Takt", () => {
  const n = { dienst: "CENTRIC", art: "alarm", stufe: "kritisch", betroffen: ["ablage"], zeit: new Date(T0).toISOString() };
  afterEach(() => { vi.restoreAllMocks(); });
  it("Mail nur mit Adresse; Push nur an angemeldete Geräte; erloschene fallen weg; ein Kanalfehler stört nicht", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const store = speicher();
    await store.setJSON(SCHLUESSEL, { push: [{ endpoint: "a" }, { endpoint: "b" }] });
    const mail = vi.fn(async () => ({ ok: true }));
    const push = vi.fn(async (g) => (g.endpoint === "a" ? { ok: false, erloschen: true } : { ok: true }));
    await kanaeleSender({ store, mail, push })(n);
    expect(mail).not.toHaveBeenCalled();
    expect((await store.get(SCHLUESSEL)).push).toEqual([{ endpoint: "b" }]);
    expect(alarmMailAdresse("a@b.de, c@d.de")).toBe("");
    await store.setJSON(SCHLUESSEL, { push: [{ endpoint: "b" }], mail: "betrieb@example.invalid" });
    await kanaeleSender({ store, mail, push, webhook: async () => { throw new Error("weg"); } })(n);
    expect(mail).toHaveBeenCalledWith(
      "betrieb@example.invalid",
      "CENTRIC Sicherheitsalarm (Kritisch): alarm",
      expect.stringContaining("Betroffen: ablage"),
      expect.objectContaining({
        html: expect.stringContaining('data-vorlage="sicherheit_alarm"'),
        inlineBilder: expect.any(Array),
        dringend: true,
      }),
    );
    expect(meldungsText({ ...n, zahlen: { offen: 1, unbestaetigt: 2, neu: 3, datenschutzvorfaelle: 0 } }).text).toContain("Offen: 1");
  });
  it("ki_kostenwarnung blockt unallowlistetes stand.mail fail-closed (0 Mails) und erlaubt nur CENTRIC_ALARM_EMPFAENGER", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const altEnv = process.env.CENTRIC_ALARM_EMPFAENGER;
    const altBetreiber = process.env.CENTRIC_BETREIBER_MAIL;
    const altAlarm = process.env.CENTRIC_ALARM_MAIL;
    try {
      delete process.env.CENTRIC_ALARM_EMPFAENGER;
      delete process.env.CENTRIC_BETREIBER_MAIL;
      delete process.env.CENTRIC_ALARM_MAIL;
      const store = speicher();
      await store.setJSON(SCHLUESSEL, { mail: "nicht-erlaubt@example.invalid" });
      const mail = vi.fn(async () => ({ ok: true }));
      const kiMeldung = {
        dienst: "CENTRIC",
        art: "ki-kosten-alarm",
        stufe: "kritisch",
        betroffen: ["ki-budget:PROJEKTBUDGET_UNZUREICHEND"],
        zeit: new Date(T0).toISOString(),
      };
      await kanaeleSender({ store, mail })(kiMeldung);
      expect(mail).toHaveBeenCalledTimes(0);

      process.env.CENTRIC_ALARM_EMPFAENGER = "ops@example.invalid";
      await kanaeleSender({ store, mail })(kiMeldung);
      expect(mail).toHaveBeenCalledTimes(0);

      await store.setJSON(SCHLUESSEL, { mail: "ops@example.invalid" });
      await kanaeleSender({ store, mail })(kiMeldung);
      expect(mail).toHaveBeenCalledTimes(1);
    } finally {
      if (altEnv === undefined) delete process.env.CENTRIC_ALARM_EMPFAENGER;
      else process.env.CENTRIC_ALARM_EMPFAENGER = altEnv;
      if (altBetreiber === undefined) delete process.env.CENTRIC_BETREIBER_MAIL;
      else process.env.CENTRIC_BETREIBER_MAIL = altBetreiber;
      if (altAlarm === undefined) delete process.env.CENTRIC_ALARM_MAIL;
      else process.env.CENTRIC_ALARM_MAIL = altAlarm;
    }
  });
  it("der Takt schreibt die Historie und sendet die Eskalation", async () => {
    const store = speicher(), senden = vi.fn(async () => {});
    const takt = historienTakt({ store, fuehren: historieFuehrer({ entprellungMs: MIN }), senden, eskalationMs: 30 * MIN });
    await takt(schlecht(), T0);
    await takt(schlecht(), T0 + MIN);
    await takt(schlecht(), T0 + 40 * MIN);
    expect((await store.get(SCHLUESSEL)).ereignisse).toHaveLength(1);
    expect(senden.mock.calls.map((c) => c[0].art)).toContain("eskalation");
  });
});

describe("Kapazität", () => {
  it("Schwellen für Bestand, Heap und Containerspeicher", () => {
    expect(kapazitaetBewerten({ groesstesByte: 0 })).toMatchObject({ stufe: "ok", ursachen: [], heapProzent: null, speicherProzent: null });
    expect(kapazitaetBewerten({ groesstesByte: BESTAND_WARNUNG_BYTES })).toMatchObject({ stufe: "warnung", ursachen: ["bestand"] });
    expect(kapazitaetBewerten({ groesstesByte: BESTAND_KRITISCH_BYTES }).stufe).toBe("kritisch");
    expect(kapazitaetBewerten({ groesstesByte: 0, heapBelegt: 80, heapGrenze: 100, rss: 81, grenze: 100 }))
      .toMatchObject({ stufe: "warnung", ursachen: ["heap", "speicher"], heapProzent: 80, speicherProzent: 81 });
    expect(containerGrenze(() => "max\n")).toBeNull();
    expect(containerGrenze(() => "536870912\n")).toBe(536870912);
  });
});

describe("Konsole", () => {
  beforeEach(() => vi.useRealTimers());
  it("zeigt Quittung nur bei Unbestätigtem, Vorfallschritte und Kanäle", () => {
    const h = historieNormal(null);
    offen(h, historieFuehrer({ entprellungMs: MIN }));
    vorfallAnlegen(h, undefined, T0);
    const bild = renderToStaticMarkup(React.createElement(MeldungenInhalt, { handeln: () => {}, pushAn: () => {}, laeuft: false,
      m: { ...h, kapazitaet: kapazitaetBewerten({ groesstesByte: 17 * 1048576 }), kanaele: { mail: null, webhook: false, pushGeraete: 0, vapid: null } } }));
    expect(bild).toContain("Bestätigen");
    expect(bild).toContain("Als bewertet vermerken");
    expect(bild).toContain("17 MB");
    expect(bild).not.toContain("Push auf diesem Gerät");
    expect(meldungName("fehler:5xx")).toBe("Fehlerhäufung (5xx)");
    expect(meldungName("loeschbuch")).toBe("Löschbuch");
    expect(meldungName("loeschbuch:nachtrag")).toBe("Löschbuch (nachtrag)");
    expect(meldungName("zugangseintraege")).toBe("Zugangseinträge");
    expect(meldungName("zugangseintraege:fehler")).toBe("Zugangseinträge (fehler)");
    const bildZugang = renderToStaticMarkup(React.createElement(MeldungenInhalt, { handeln: () => {}, pushAn: () => {}, laeuft: false,
      m: { ereignisse: [{ id: "e-z", kennung: "zugangseintraege", stufe: "warnung", beginn: new Date(T0).toISOString(), ende: null, quittiert: null, anzahl: 1 }],
        vorfaelle: [], kapazitaet: null, kanaele: { mail: null, webhook: false, pushGeraete: 0, vapid: null } } }));
    expect(bildZugang).toContain("Zugangseinträge");
    expect(bildZugang).not.toContain("zugangseintraege");
    const bildAllowlistAn = renderToStaticMarkup(React.createElement(MeldungenInhalt, { handeln: () => {}, pushAn: () => {}, laeuft: false,
      m: { ereignisse: [], vorfaelle: [], kapazitaet: null, kanaele: { mail: null, webhook: false, pushGeraete: 0, vapid: null, allowlistAktiv: true, nurAndroidPush: true } } }));
    expect(bildAllowlistAn).toContain("Betreiber-Allowlist: aktiv");
    expect(bildAllowlistAn).toContain("Push-Ziel: nur Android-Push");
    const bildAllowlistAus = renderToStaticMarkup(React.createElement(MeldungenInhalt, { handeln: () => {}, pushAn: () => {}, laeuft: false,
      m: { ereignisse: [], vorfaelle: [], kapazitaet: null, kanaele: { mail: null, webhook: false, pushGeraete: 0, vapid: null, allowlistAktiv: false, nurAndroidPush: false } } }));
    expect(bildAllowlistAus).toContain("Betreiber-Allowlist: nicht aktiv");
    expect(bildAllowlistAus).toContain("Push-Ziel: nicht auf Android beschränkt");
  });

  it("OP-09 und BE-24 § 10: Kennungen, getrennte Kanalannahme vs. Quittung, Betreiber-only-Push, Einzel-Takt & Kostentrennung", async () => {
    expect(meldungName("op09zustellung")).toBe("OP-09 · Zustellreferenz und Versandstatus prüfen");
    expect(pruefName("op09zustellung")).toBe("OP-09 · Zustellreferenz und Versandstatus prüfen");
    expect(meldungName("ki-pilotbudget:betrieb:100")).toBe("KI-Pilotbudget (betrieb · 100 %)");
    expect(pruefName("ki-pilotbudget")).toBe("KI-Pilotbudget");

    const bildKanal = renderToStaticMarkup(React.createElement(MeldungenInhalt, { handeln: () => {}, pushAn: () => {}, laeuft: false,
      m: {
        ereignisse: [{
          id: "e-pb",
          kennung: "ki-pilotbudget:global-monat:100",
          stufe: "kritisch",
          beginn: new Date(T0).toISOString(),
          ende: null,
          quittiert: null,
          anzahl: 1,
          kanalAnnahme: { mail: "angenommen", push: "unklar" },
          persoenlicherEmpfang: false,
        }],
        vorfaelle: [],
        kapazitaet: null,
        kanaele: { mail: null, webhook: false, pushGeraete: 0, vapid: null },
      } }));
    expect(bildKanal).toContain("Kanalannahme: E-Mail angenommen, Android-Push ungeklärt (kein automatischer Zweitversand)");
    expect(bildKanal).toContain("Persönlicher Empfang: offen");

    const altEnv = process.env.CENTRIC_ALARM_EMPFAENGER;
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      process.env.CENTRIC_ALARM_EMPFAENGER = "ops@example.invalid";
      const store = speicher();
      await store.setJSON(SCHLUESSEL, {
        mail: "ops@example.invalid",
        push: [
          { endpoint: "https://web.push.apple.com/synth" },
          { endpoint: "https://fcm.googleapis.com/fcm/send/synth-1" },
          { endpoint: "https://fcm.googleapis.com/fcm/send/synth-2" },
        ],
      });
      const webhook = vi.fn(async () => ({ ok: true }));
      const mail = vi.fn(async () => ({ ok: true, trocken: true }));
      const pushBatch = vi.fn(async (geraete) => ({ ok: true, anzahl: geraete.length }));
      const erg = await kanaeleSender({ store, webhook, mail, pushBatch })({
        dienst: "CENTRIC",
        art: "ki-pilot-budget-100",
        stufe: "kritisch",
        betroffen: ["ki-pilotbudget:betrieb:100"],
        zeit: new Date(T0).toISOString(),
      });
      expect(webhook).not.toHaveBeenCalled();
      expect(pushBatch).toHaveBeenCalledTimes(1);
      expect(pushBatch.mock.calls[0][0]).toHaveLength(2);
      expect(erg).toMatchObject({
        kanalAnnahme: { webhook: "abgelehnt", mail: "trocken", push: "angenommen" },
        persoenlicherEmpfang: false,
      });
    } finally {
      errSpy.mockRestore();
      if (altEnv === undefined) delete process.env.CENTRIC_ALARM_EMPFAENGER;
      else process.env.CENTRIC_ALARM_EMPFAENGER = altEnv;
    }

    const del = await pilotSchwellenAlarmSenden(speicher(), [{ bereich: "betrieb", stufe: 90 }], { protokollFn: async () => {} });
    expect(del).toEqual({ gesendet: 0, delegiertAnTakt: true, grund: "einzel_ueberwachungstakt" });

    const trennung = baueKostenTrennung({
      pilotUebersicht: { gesamtBetriebsLimitMikroEuro: 400_000_000, globalesMonatsLimitMikroEuro: 100_000_000 },
      verbrauch: {},
      kunden: {},
    });
    expect(trennung.allgemeineBetriebskosten).toMatchObject({ erfasst: false, status: "nicht_gemessen", betragMikroEuro: null });
    expect(trennung.tarifkosten.status).toBe("getrennt_von_api_kosten");
    expect(trennung.gesamtdeckelVollstaendigUeberwacht).toBe(false);
    expect(trennung.gesamtdeckelHinweis).toContain("400-€-Gesamtgrenze");
  });
});
