/* ==========================================================================
   P28-C12 — Härtung 13.02/PB-37 (Entwurfsmodell & atomare Veröffentlichung)
   sowie 20.03 (Rechenkern-Gegenrechnung & Leitstand-Hinweise).

   Reine synthetische Testdaten, feste Uhr.
   Aufruf: npx vitest run pruefungen/p28-c12-entwurf-freigabe.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { entwurfZellenHash, aufgeloesterMonat, planInhaltHash } from "../server/lib/entwurfsmodell.mjs";
import { veroeffentlichenAktion, abbildSchluessel } from "../server/lib/plan-veroeffentlichen.mjs";
import { sofortAktion } from "../server/lib/plan-sofort.mjs";
import { fruehwarnungen, wochenbriefing } from "../server/lib/leitstand-hinweise.mjs";
import { leitstandFaktenquelle, leitstandKennzahlenGeprueft, leitstandMitDispatcher } from "../server/lib/intelligence/funktionen/leitstand-fakten.mjs";
import { personalansatzKennzahlenGeprueft } from "../server/lib/intelligence/funktionen/personalansatz-fakten.mjs";
import { rechenkernGegenrechnungErzeugen } from "../server/lib/intelligence/funktionen/rechenkern-gegenrechnung.mjs";

const YM = "2099-05";
const HEUTE = "2099-05-10";
const JETZT = new Date("2099-05-10T10:00:00Z");

let wurzel, laden, B, raumNr = 0;

const person = (id, rolle = "mitarbeiter", einheit = "e1", extra = {}) => ({
  id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: einheit,
  eintritt: "2020-01-01", status: "aktiv", qualifikationen: [], wochenstunden: 38,
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], ...extra,
});
const zelle = (wert, basis) => ({ wert, basis, herkunft: "mensch", am: "2099-05-01T08:00:00Z", von: "p1" });

function entwurfBetrieb({ zellen = {}, extra = {} } = {}) {
  const m = {
    id: "m1", name: "Haus Test", einheiten: [{ id: "e1", name: "Einheit 1" }, { id: "e2", name: "Einheit 2" }],
    dienstarten: [
      { id: "F", name: "Frueh", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      { id: "S", name: "Spaet", start: "10:00", ende: "18:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    ],
    zyklus: { tage: ["F", "F", "S", "-"] }, anker: "2099-05-01",
    personen: [person("a1"), person("b1", "mitarbeiter", "e2"), person("p1", "planer"), person("s1", "subplaner")],
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [], nachrichten: [],
    freigaben: { [YM]: { stand: 3, zeit: "2099-05-01T08:00:00.000Z", durch: null } },
    einstellungen: { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "p1" }, ruhezeit: 11, maxFolge: 6, maxUrlaubJeEinheit: 2 },
    entwurfAbweichungen: zellen,
    ...extra,
  };
  const inhalt = planInhaltHash(aufgeloesterMonat(m, YM));
  m.veroeffentlichung = {
    [YM]: {
      version: 3, inhalt, am: "2099-05-01T08:00:00Z", von: "p1", rolle: "planer", art: "veroeffentlichung",
      verlauf: [{ version: 3, art: "veroeffentlichung", am: "2099-05-01T08:00:00Z", von: "p1", inhalt, geaendert: 0 }],
    },
  };
  m.entwuerfe = Object.keys(zellen).length
    ? { [YM]: { status: "offen", basisVersion: 3, entwurf: entwurfZellenHash(m, YM), geaendertAm: "2099-05-01T09:00:00Z", zurPruefung: null } }
    : {};
  return m;
}

function leitstandBetrieb(extra = {}) {
  return {
    id: "m-ls", name: "Haus Leitstand",
    einheiten: [{ id: "e1", name: "Station Eins" }],
    qualifikationen: [],
    dienstarten: [{ id: "F", name: "Frueh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
    personen: [person("a1")],
    abweichungen: {}, abwesenheiten: [],
    anfragen: [{ id: "q1", personId: "a1", typ: "tausch", status: "offen", von: "2099-05-05" }],
    nachrichten: [],
    einstellungen: { ruhezeit: 11, maxFolge: 6, maxUrlaubJeEinheit: 2 },
    ...extra,
  };
}

const PL = (raum, extra = {}) => ({ rolle: "planer", person: "p1", bestand: raum, betrieb: 0, mandantId: "m1", ...extra });
const raum = async (mandanten) => {
  const r = `p28-c12-raum-${++raumNr}`;
  await B.bestandSchreiben(laden(), r, { version: 9, mandanten }, { durch: "Pruefung" });
  return r;
};
const lesen = (r) => B.bestandLesen(laden(), r);

const fehlerhaftMetadataStore = (basis) => new Proxy(basis, {
  get: (t, k) => {
    if (k === "getMetadata") return async () => { throw new Error("io-fehler"); };
    return typeof t[k] === "function" ? t[k].bind(t) : t[k];
  },
});

beforeAll(async () => {
  vi.useFakeTimers({ now: JETZT, toFake: ["Date"] });
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p28-c12-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = ["pfeffer", "nur", "fuer", "pruefung", "0123456789"].join("-");
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
}, 60000);

afterAll(async () => {
  vi.useRealTimers();
  await rm(wurzel, { recursive: true, force: true });
});

describe("13.02 / PB-37: Entwurfsmodell, Konfliktschutz und atomare Veröffentlichung", () => {
  it("veroeffentlichenAktion blockiert bei Konflikt auch mit wert:null (Folge) ohne Schreiben", async () => {
    // 2099-05-12 ist laut Zyklus frei ("-"); Entwurf will Abweichung entfernen (basis war "F"), veröffentlicht ist inzwischen "S".
    const m0 = entwurfBetrieb({
      zellen: { "a1|2099-05-12": zelle(null, "F") },
      extra: { abweichungen: { "a1|2099-05-12": "S" } },
    });
    const r = await raum([m0]);
    const vorher = await lesen(r);
    const e = await veroeffentlichenAktion({
      store: laden(),
      sitzung: PL(r),
      rumpf: { ym: YM, basisVersion: 3, entwurf: m0.entwuerfe[YM].entwurf, bestaetigt: true },
      jetzt: JETZT,
    }, true);
    expect(e).toMatchObject({ status: 409, daten: { ok: false, code: "entwurf-konflikt", konflikte: 1 } });
    expect((await lesen(r)).stand).toBe(vorher.stand);
    expect((await laden().list({ prefix: `veroeffentlicht:${r}:` })).blobs).toEqual([]);
  });

  it("veroeffentlichenAktion: getMetadata-Fehler schlägt fail-closed fehl und überschreibt/löscht kein Abbild", async () => {
    const m0 = entwurfBetrieb({ zellen: { "a1|2099-05-12": zelle("S", "-") } });
    const r = await raum([m0]);
    const zielPlan = aufgeloesterMonat({ ...m0, abweichungen: { "a1|2099-05-12": "S" } }, YM);
    const schluessel = abbildSchluessel(r, "m1", YM, planInhaltHash(zielPlan));
    const store = laden();
    await store.setJSON(schluessel, { mandantId: "m1", ym: YM, version: 4, inhalt: planInhaltHash(zielPlan), plan: zielPlan, marker: "behalten" });
    const vorher = await lesen(r);

    const e = await veroeffentlichenAktion({
      store: fehlerhaftMetadataStore(store),
      sitzung: PL(r),
      rumpf: { ym: YM, basisVersion: 3, entwurf: m0.entwuerfe[YM].entwurf, bestaetigt: true },
      jetzt: JETZT,
    }, true);

    expect(e).toMatchObject({ status: 503, daten: { ok: false, code: "schreiben-fehlgeschlagen" } });
    expect((await lesen(r)).stand).toBe(vorher.stand);
    expect(await store.get(schluessel, { type: "json" })).toMatchObject({ marker: "behalten" });
  });

  it("veroeffentlichenAktion: Platzhalter-Sitzung abgewiesen; Wiederholung nach Erfolg liefert bereits-veroeffentlicht", async () => {
    const m0 = entwurfBetrieb({ zellen: { "a1|2099-05-12": zelle("S", "-") } });
    const r = await raum([m0]);
    const platzhalter = await veroeffentlichenAktion({
      store: laden(),
      sitzung: PL(r, { platzhalter: true }),
      rumpf: { ym: YM, basisVersion: 3, entwurf: m0.entwuerfe[YM].entwurf, bestaetigt: true },
      jetzt: JETZT,
    }, true);
    expect(platzhalter).toMatchObject({ status: 409, daten: { ok: false, code: "benutzerkennung-fehlt" } });

    const ok = await veroeffentlichenAktion({
      store: laden(),
      sitzung: PL(r),
      rumpf: { ym: YM, basisVersion: 3, entwurf: m0.entwuerfe[YM].entwurf, bestaetigt: true },
      jetzt: JETZT,
    }, true);
    expect(ok.status).toBe(200);

    const wiederholung = await veroeffentlichenAktion({
      store: laden(),
      sitzung: PL(r),
      rumpf: { ym: YM, basisVersion: 3, entwurf: m0.entwuerfe[YM].entwurf, bestaetigt: true },
      jetzt: JETZT,
    }, true);
    expect(wiederholung).toMatchObject({ status: 409, daten: { ok: false, code: "bereits-veroeffentlicht", version: 4 } });
  });

  it("sofortAktion: kein Existenzorakel für Schichtverantwortung (unbekannt vs. fremde Einheit gleich 403)", async () => {
    const m0 = entwurfBetrieb();
    const r = await raum([m0]);
    const sv = PL(r, { rolle: "subplaner", person: "s1" });
    const fremd = await sofortAktion({
      store: laden(), sitzung: sv,
      rumpf: { ym: YM, basisVersion: 3, zellen: [{ person: "b1", tag: "2099-05-12", wert: "S" }] },
      jetzt: JETZT,
    }, true);
    const unbekannt = await sofortAktion({
      store: laden(), sitzung: sv,
      rumpf: { ym: YM, basisVersion: 3, zellen: [{ person: "gibt-es-nicht", tag: "2099-05-12", wert: "S" }] },
      jetzt: JETZT,
    }, true);
    expect(fremd).toMatchObject({ status: 403, daten: { ok: false, code: "keine-berechtigung" } });
    expect(unbekannt).toMatchObject({ status: 403, daten: { ok: false, code: "keine-berechtigung" } });
  });

  it("sofortAktion: getMetadata-Fehler schlägt fail-closed fehl und schützt bestehendes Abbild", async () => {
    const m0 = entwurfBetrieb();
    const r = await raum([m0]);
    const zielPlan = aufgeloesterMonat({ ...m0, abweichungen: { "a1|2099-05-12": "S" } }, YM);
    const schluessel = abbildSchluessel(r, "m1", YM, planInhaltHash(zielPlan));
    const store = laden();
    await store.setJSON(schluessel, { mandantId: "m1", ym: YM, version: 4, inhalt: planInhaltHash(zielPlan), plan: zielPlan, marker: "behalten" });
    const vorher = await lesen(r);

    const e = await sofortAktion({
      store: fehlerhaftMetadataStore(store),
      sitzung: PL(r),
      rumpf: { ym: YM, basisVersion: 3, zellen: [{ person: "a1", tag: "2099-05-12", wert: "S" }] },
      jetzt: JETZT,
    }, true);

    expect(e).toMatchObject({ status: 503, daten: { ok: false, code: "schreiben-fehlgeschlagen" } });
    expect((await lesen(r)).stand).toBe(vorher.stand);
    expect(await store.get(schluessel, { type: "json" })).toMatchObject({ marker: "behalten" });
  });
});

describe("20.03: Rechenkern-Gegenrechnung und Leitstand-Hinweise", () => {
  it("fruehwarnungen und wochenbriefing weisen ungültige Daten und Einstellungen fail-closed ab", () => {
    const m = leitstandBetrieb();
    for (const schlecht of ["", "2099-02-30", "invalid", null, undefined]) {
      expect(fruehwarnungen(m, /** @type {any} */ (schlecht))).toEqual({ ok: false, grund: "datum-ungueltig" });
      expect(wochenbriefing(m, /** @type {any} */ (schlecht))).toEqual({ ok: false, grund: "datum-ungueltig" });
    }
    expect(fruehwarnungen({ ...m, einstellungen: [] }, HEUTE)).toEqual({ ok: false, grund: "betrieb-ungueltig" });
    expect(wochenbriefing({ ...m, einstellungen: true }, HEUTE)).toEqual({ ok: false, grund: "betrieb-ungueltig" });
  });

  it("leitstandFaktenquelle und leitstandKennzahlenGeprueft unterscheiden Rechenfehler von 0 Ereignissen", () => {
    const m = leitstandBetrieb();
    const fq = leitstandFaktenquelle(() => HEUTE);
    expect(fq({ funktion: "F11", sicht: m, zeitraum: null })).toEqual([]);
    expect(fq({ funktion: "F11", sicht: m, zeitraum: { von: "2099-02-30", bis: "2099-03-02" } })).toEqual([]);
    expect(fq({ funktion: "F11", sicht: m, zeitraum: { von: "2099-05-20", bis: "2099-05-10" } })).toEqual([]);
    expect(leitstandKennzahlenGeprueft("F11", { ...m, einstellungen: null }, HEUTE, YM)).toBeNull();
    expect(leitstandKennzahlenGeprueft("F11", { ...m, dienstarten: [], anfragen: [] }, HEUTE, YM)).toEqual([]);
    expect(personalansatzKennzahlenGeprueft("F10", m, { von: HEUTE, bis: "2099-05-16" }, HEUTE, { imTarif: false })).toBeNull();
  });

  it("rechenkernGegenrechnungErzeugen schlägt fail-closed fehl bei Rechenfehler, fehlendem Tarif oder ungültiger Option", () => {
    const kaputt = leitstandBetrieb({ einstellungen: null });
    const f11Kaputt = rechenkernGegenrechnungErzeugen({ sichtFuer: () => kaputt, heute: HEUTE });
    expect(f11Kaputt({
      ausgabe: { text: "Keine Ereignisse." },
      paket: { funktion: "F11", zeitraum: { von: HEUTE, bis: "2099-05-31" }, fakten: [] },
    })).toEqual({ ok: false });

    const zuGross = leitstandBetrieb({ personen: Array.from({ length: 3000 }, (_, i) => person(`p${i}`)) });
    const f11Gross = rechenkernGegenrechnungErzeugen({ sichtFuer: () => zuGross, heute: HEUTE });
    expect(f11Gross({
      ausgabe: { text: "Keine Ereignisse." },
      paket: { funktion: "F11", zeitraum: { von: HEUTE, bis: "2099-05-31" }, fakten: [] },
    })).toEqual({ ok: false });

    const f10OhneTarif = rechenkernGegenrechnungErzeugen({ sichtFuer: () => leitstandBetrieb(), heute: HEUTE });
    expect(f10OhneTarif({
      ausgabe: { text: "Keine Werte." },
      paket: { funktion: "F10", zeitraum: { von: HEUTE, bis: "2099-05-16" }, fakten: [] },
    })).toEqual({ ok: false });

    const f10SchlechteOpt = rechenkernGegenrechnungErzeugen({
      sichtFuer: () => leitstandBetrieb(),
      heute: HEUTE,
      personalansatz: /** @type {any} */ ("ungueltig"),
    });
    expect(f10SchlechteOpt({
      ausgabe: { text: "Keine Werte." },
      paket: { funktion: "F10", zeitraum: { von: HEUTE, bis: "2099-05-16" }, fakten: [] },
    })).toEqual({ ok: false });
  });

  it("leitstandMitDispatcher validiert Datumsbereich und verwirft erfundene Zahlen im Entwurfstext", async () => {
    const m = leitstandBetrieb();
    const okDispatcher = (text) => ({
      status: () => ({ bereit: true }),
      ausfuehren: vi.fn(async () => ({
        ok: true,
        modus: "gemini_gateway",
        ergebnis: {
          status: "fertig",
          ergebnis: { text },
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
        },
      })),
    });

    const dUngueltig = okDispatcher("Lagehinweis.");
    const ungueltig = await leitstandMitDispatcher({
      dispatcher: dUngueltig, funktion: "F12", sicht: m,
      zeitraum: { von: "2099-05-20", bis: "2099-05-10" }, heute: HEUTE,
    });
    expect(ungueltig).toEqual({ ok: false, grund: "eingabe", zusammenfassung: null });
    expect(dUngueltig.ausfuehren).not.toHaveBeenCalled();

    const halluziniert = await leitstandMitDispatcher({
      dispatcher: okDispatcher("Es gibt 99 offene Tauschanfragen."),
      funktion: "F12", sicht: m,
      zeitraum: { von: "2099-05-01", bis: "2099-05-31" }, heute: HEUTE,
    });
    expect(halluziniert.ok).toBe(true);
    expect(halluziniert.zusammenfassung).toBeNull();

    const passend = await leitstandMitDispatcher({
      dispatcher: okDispatcher("Es gibt 1 offene Tauschanfrage."),
      funktion: "F12", sicht: m,
      zeitraum: { von: "2099-05-01", bis: "2099-05-31" }, heute: HEUTE,
    });
    expect(passend.ok).toBe(true);
    expect(passend.zusammenfassung).toMatchObject({
      verfuegbar: true,
      text: "Es gibt 1 offene Tauschanfrage.",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });
  });
});
