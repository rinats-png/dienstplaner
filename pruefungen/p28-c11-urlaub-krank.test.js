/* ==========================================================================
   P28-C11 — Härtung 24.04 (Resturlaub/Verfall/Jahreswechsel) sowie PB-26 &
   25.01 (Krankmeldung, Abwesenheiten, DST/Monatsgrenzen, Doppelmeldungen,
   Versandweg-Guard).

   Feste Uhr (vi.useFakeTimers / vi.setSystemTime), rein synthetische Daten,
   kein Netz.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { urlaubsBerechnung, urlaubsfelderWertFehler, SBV_FELD } from "../server/lib/urlaubsanspruch.mjs";
import { urlaubshinweiseSchuetzen, resturlaubHinweisNieHinaus } from "../server/lib/resturlaub-hinweise.mjs";
import { tagVon, urlaubsfristenRechnen, verfallPruefen } from "../server/lib/urlaubsfristen.mjs";
import { urlaubskontoAktion } from "../server/lib/urlaubskonto.mjs";
import { krankmeldungMelden, krankmeldungSchritt, krankmeldungMitteilungen, krankEmpfaenger, KRANK_STATUS, KRANK_ART } from "../server/lib/krankmeldung.mjs";
import { zusammenfuehren, darf } from "../server/lib/rechte.mjs";
import { kalendertagFehler } from "../server/lib/gestalt.mjs";
import { UNGUELTIGER_KALENDERTAG } from "../server/lib/betriebszeit.mjs";
import { zustellKonfiguration, zustellen, statusSchluessel } from "../server/lib/versand.mjs";
import { getStore } from "../server/lib/ablage.mjs";
import { urlaubsfristen, halbtagLage } from "../src/lib/fachlogik.js";

const FEST = new Date("2027-01-01T10:00:00.000Z");

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(FEST);
});
afterAll(() => {
  vi.useRealTimers();
});

const person = (id, rolle, einheit = "e1", extra = {}) => ({
  id, vorname: `Vor${id}`, nachname: `Nach${id}`, rolle, bereich: einheit, status: "aktiv",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }],
  urlaubsanspruch: 30, urlaubsuebertrag: 0, ...extra,
});

const basisBetrieb = (extra = {}) => ({
  id: "m1", name: "Haus Test",
  einheiten: [{ id: "e1", name: "Bereich 1" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
  personen: [person("l1", "leitung", "ALLE"), person("p1", "planer", "ALLE"), person("s1", "subplaner", "e1"), person("a1", "mitarbeiter", "e1"), person("a2", "mitarbeiter", "e1")],
  abweichungen: {}, abwesenheiten: [], krankmeldungen: [], anfragen: [], nachrichten: [], einstellungen: {},
  ...extra,
});

describe("24.04 urlaubsanspruch: echte Kalendertage", () => {
  it("weist unmögliche Daten ab und akzeptiert Schaltjahr sowie Geburtsdatum vor 2000", () => {
    for (const datum of ["2026-02-30", "2027-02-29", "2026-04-31"]) {
      const r = urlaubsBerechnung({ jahr: 2026, eintritt: datum, arbeitstage: 5, referenz: 30 });
      expect(r.fehlt?.length, datum).toBeGreaterThan(0);
      const b = { mandanten: [basisBetrieb({ personen: [person("a1", "mitarbeiter", "e1", { [SBV_FELD]: { ab: datum } })] })] };
      expect(urlaubsfelderWertFehler(null, b), datum).toBeTruthy();
    }
    const ok = urlaubsBerechnung({ jahr: 2026, eintritt: "2024-02-29", geburtstag: "1985-05-10", arbeitstage: 5, referenz: 30 });
    expect(ok.fehlt).toBeNull();
    expect(ok.mindest).toBe(20);
  });
});

describe("24.04 resturlaub-hinweise: Jahreswechsel, Manipulation & Testraumschutz", () => {
  it("Jahreswechsel (Berlin): 2026-12-31T23:30Z zählt als 2027 und verwirft fremdes 2026-erstellt", () => {
    const jetzt = new Date("2026-12-31T23:30:00.000Z");
    const alt = basisBetrieb({ einstellungen: { resturlaubHinweise: "automatisch" } });
    const neu = {
      ...alt,
      nachrichten: [{ id: "n-1", personId: "a1", art: "urlaubVerfaellt", titel: "Hinweis", text: "Test", erstellt: "2026-12-31T22:59:59.000Z" }],
      personen: alt.personen.map((p) => (p.id === "a1" ? { ...p, urlaubshinweis: "2026-02-30" } : p)),
    };
    const r = urlaubshinweiseSchuetzen(alt, neu, "2027-01-01", { voll: true, jetzt });
    expect(r.nachrichten[0].hinweisJahr).toBe("2027");
    expect(r.nachrichten[0].erstellt).toBe(jetzt.toISOString());
    expect(r.personen.find((p) => p.id === "a1").urlaubshinweis).toBe("2027-01-01");
  });

  it("ungültige personId wird verworfen; Umadressieren bestehender urlaubVerfaellt-Mitteilungen bleibt wirkungslos", () => {
    const alt = basisBetrieb({
      einstellungen: { resturlaubHinweise: "automatisch" },
      nachrichten: [{ id: "n-alt", personId: "a1", art: "urlaubVerfaellt", titel: "Hinweis", text: "Alt", hinweisJahr: "2027", erstellt: "2027-01-01T08:00:00.000Z" }],
    });
    const neu = {
      ...alt,
      nachrichten: [
        { ...alt.nachrichten[0], personId: "a2", art: "info" },
        { id: "n-ohne", personId: "", art: "urlaubVerfaellt", titel: "Leer", text: "Test" },
        { id: "n-a1-dup", personId: "a1", art: "urlaubVerfaellt", titel: "Doppelt", text: "Test" },
        { id: "n-a2", personId: "a2", art: "urlaubVerfaellt", titel: "Neu", text: "Test" },
      ],
    };
    const r = urlaubshinweiseSchuetzen(alt, neu, "ungueltig", { voll: true, jetzt: FEST });
    expect(r.nachrichten.find((n) => n.id === "n-alt")).toMatchObject({ personId: "a1", art: "urlaubVerfaellt", hinweisJahr: "2027" });
    expect(r.nachrichten.some((n) => n.id === "n-ohne")).toBe(false);
    expect(r.nachrichten.some((n) => n.id === "n-a1-dup")).toBe(false);
    expect(r.nachrichten.find((n) => n.id === "n-a2")).toMatchObject({ personId: "a2", hinweisJahr: "2027" });
  });

  it("resturlaubHinweisNieHinaus sperrt auch quelle.art === 'urlaubshinweis' in Test-/Demoräumen", () => {
    const m = basisBetrieb();
    expect(resturlaubHinweisNieHinaus("demo-1", m, { art: "info", quelle: { art: "urlaubshinweis", hinweis: "h1" } })).toBe(true);
    expect(resturlaubHinweisNieHinaus("prod-1", m, { art: "info", quelle: { art: "urlaubshinweis", hinweis: "h1" } })).toBe(false);
  });
});

describe("24.04 urlaubsfristen & urlaubskonto: Berliner Tag, DST, Jahreswechsel & korrupte Einstellung", () => {
  it("tagVon rechnet ISO-Zeitstempel in Europe/Berlin über Jahreswechsel, DST und Monatsgrenzen", () => {
    expect(tagVon("2027-12-31T23:30:00.000Z")).toBe("2028-01-01");
    expect(tagVon("2027-03-27T23:30:00.000Z")).toBe("2027-03-28");
    expect(tagVon("2027-10-30T22:30:00.000Z")).toBe("2027-10-31");
    expect(tagVon("2027-02-28T23:30:00.000Z")).toBe("2027-03-01");
    expect(tagVon("2027-12-31")).toBe("2027-12-31");
    expect(tagVon("2027-02-30T10:00:00.000Z")).toBeNull();
  });

  it("Hinweis am 2027-12-31T23:30Z (Berlin 01.01.2028) zählt nicht mehr für Frist 31.12.2027", () => {
    const r = urlaubsfristenRechnen({
      einstellung: { ab: 2027, tilgung: "gesetzlichZuerst", hinweisVorlaufTage: 92, regeln: {} },
      stichtag: "2028-01-10", bisJahr: 2028, eintritt: "2020-01-01",
      ansprueche: { 2027: 20, 2028: 20 }, arbeitstage: { 2027: 5, 2028: 5 },
      ereignisse: [
        { id: "a1", typ: "aufteilung", am: "2027-01-02T09:00:00.000Z", jahr: 2027, tage: { mindest: 20 } },
        { id: "h1", typ: "hinweis", am: "2027-12-31T23:30:00.000Z", posten: [{ jahr: 2027, art: "mindest", tage: 20, fristEnde: "2027-12-31" }], aufforderung: true, belehrung: true, kanal: "app" },
        { id: "k1", typ: "kenntnisnahme", am: "2028-01-01T09:00:00.000Z", hinweisId: "h1", weg: "app", datum: "2028-01-01" },
      ],
    });
    const posten = r.posten.find((x) => x.jahr === 2027 && x.art === "mindest");
    expect(posten.verfallReif).toEqual([]);
    expect(verfallPruefen(r, { jahr: 2027, art: "mindest", fristEnde: "2027-12-31", tage: 1 }, "ungueltig")).toMatch(/ungültig/);
    expect(verfallPruefen(r, { jahr: 2027, art: "mindest", fristEnde: "2027-12-31", tage: Number.NaN }, "2028-01-10")).toBeTruthy();
  });

  it("urlaubskontoAktion: korrupte Einstellung → 409; Kenntnisnahme vor Berliner Hinweistag → 422; Halbtag in Lücke → 422", () => {
    const korrupt = basisBetrieb({ einstellungen: { urlaubsfristen: { ab: 1999 } } });
    expect(urlaubskontoAktion(korrupt, { aktion: "jahreswechsel" }, { personId: "l1", name: "L", rolle: "leitung" }, (r) => darf("leitung", r), { jetzt: FEST, heute: "2027-01-01", fristen: urlaubsfristen, arbeitstag: halbtagLage })).toMatchObject({ status: 409 });

    const mitHinweis = basisBetrieb({
      einstellungen: { urlaubsfristen: { ab: 2027, halbeTage: { grundlage: "TV § 3" } } },
      personen: [
        person("l1", "leitung", "ALLE"),
        person("a1", "mitarbeiter", "e1", {
          unterbrechungen: [{ von: "2027-03-01", ab: "2027-04-01" }],
          arbeitszeitverteilung: [{ ab: "2020-01-01", tage: [0, 1, 2, 3, 4] }],
        }),
      ],
      urlaubskonten: {
        a1: {
          ereignisse: [
            { id: "h-silvester", typ: "hinweis", am: "2026-12-31T23:30:00.000Z", posten: [{ jahr: 2027, art: null, tage: 30, fristEnde: "2027-12-31" }], aufforderung: true, belehrung: true, kanal: "app" },
          ],
        },
      },
    });
    const kVor = urlaubskontoAktion(mitHinweis,
      { aktion: "ereignis", personId: "a1", ereignis: { typ: "kenntnisnahme", hinweisId: "h-silvester", weg: "unterschrift", nachweis: "Papier", datum: "2026-12-31" } },
      { personId: "l1", name: "L", rolle: "leitung" }, (r) => darf("leitung", r),
      { jetzt: new Date("2027-01-02T10:00:00.000Z"), heute: "2027-01-02", fristen: urlaubsfristen, arbeitstag: halbtagLage });
    expect(kVor).toMatchObject({ status: 422 });

    const hLuecke = urlaubskontoAktion(mitHinweis,
      { aktion: "ereignis", personId: "a1", ereignis: { typ: "halbtag", datum: "2027-03-10" } },
      { personId: "l1", name: "L", rolle: "leitung" }, (r) => darf("leitung", r),
      { jetzt: FEST, heute: "2027-01-01", fristen: urlaubsfristen, arbeitstag: () => "arbeit" });
    expect(hLuecke).toMatchObject({ status: 422 });

    const protoCheck = urlaubskontoAktion(mitHinweis,
      { aktion: "ereignis", personId: "toString", ereignis: { typ: "pruefvermerk", text: "Test" } },
      { personId: "l1", name: "L", rolle: "leitung" }, (r) => darf("leitung", r),
      { jetzt: FEST, heute: "2027-01-01", fristen: urlaubsfristen, arbeitstag: halbtagLage });
    expect(protoCheck).toMatchObject({ status: 404 });
  });
});

describe("PB-26 & 25.01 krankmeldung, rechte & versand: Anonymisierung, Doppel-IDs, DST/Monatsgrenzen & Versandweg-Guard", () => {
  it("anonymisierte Person: weder Meldung noch endgültige Bestätigung möglich", () => {
    const m = basisBetrieb({ personen: [person("l1", "leitung", "ALLE"), person("a1", "mitarbeiter", "e1", { anonym: true })] });
    expect(krankmeldungMelden(m, { personId: "l1", rolle: "leitung" }, { personId: "a1", von: "2027-02-01", bis: "2027-02-02" }, FEST, "km-anon")).toMatchObject({ status: 404 });
    const mitFall = { ...m, krankmeldungen: [{ id: "km-alt", personId: "a1", von: "2027-02-01", bis: "2027-02-02", status: KRANK_STATUS.EINGEGANGEN, verlauf: [] }] };
    expect(krankmeldungSchritt(mitFall, { personId: "l1", rolle: "leitung" }, "endgueltig", { id: "km-alt" }, FEST)).toMatchObject({ status: 404 });
  });

  it("vorbestehende Abwesenheit mit ID a-<fallId>: identisch → zusammengefuehrt, abweichend → 409", () => {
    const fall = { id: "km-dup", personId: "a1", von: "2027-02-01", bis: "2027-02-02", status: KRANK_STATUS.EINGEGANGEN, verlauf: [] };
    const mGleich = basisBetrieb({
      krankmeldungen: [fall],
      abwesenheiten: [{ id: "a-km-dup", personId: "a1", art: "krank", von: "2027-02-01", bis: "2027-02-02", notiz: "" }],
    });
    const rGleich = krankmeldungSchritt(mGleich, { personId: "l1", rolle: "leitung" }, "endgueltig", { id: "km-dup" }, FEST);
    expect(rGleich.zusammengefuehrt).toBe(true);
    expect(rGleich.mandant.abwesenheiten).toHaveLength(1);

    const mAnders = basisBetrieb({
      krankmeldungen: [fall],
      abwesenheiten: [{ id: "a-km-dup", personId: "a2", art: "urlaub", von: "2027-02-05", bis: "2027-02-06", notiz: "" }],
    });
    expect(krankmeldungSchritt(mAnders, { personId: "l1", rolle: "leitung" }, "endgueltig", { id: "km-dup" }, FEST)).toMatchObject({ status: 409, code: "UEBERSCHNEIDUNG" });
  });

  it("DST- und Monatsgrenzen: Schichtverantwortung wird ohne Doppelmeldung genau einmal informiert", () => {
    const m = basisBetrieb({
      abweichungen: { "a1|2027-03-28": "F", "a1|2027-10-31": "F", "a1|2027-02-01": "F" },
    });
    const faelle = [
      { id: "km-dst1", personId: "a1", von: "2027-03-27", bis: "2027-03-29", status: KRANK_STATUS.EINGEGANGEN, verlauf: [{ schritt: "eingegangen", von: "a1", rolle: "mitarbeiter" }] },
      { id: "km-dst2", personId: "a1", von: "2027-10-30", bis: "2027-11-01", status: KRANK_STATUS.EINGEGANGEN, verlauf: [{ schritt: "eingegangen", von: "a1", rolle: "mitarbeiter" }] },
      { id: "km-mon", personId: "a1", von: "2027-01-31", bis: "2027-02-02", status: KRANK_STATUS.EINGEGANGEN, verlauf: [{ schritt: "eingegangen", von: "a1", rolle: "mitarbeiter" }] },
    ];
    for (const f of faelle) {
      expect(krankEmpfaenger(m, f, "2027-01-01").sv.map((p) => p.id), f.id).toEqual(["s1"]);
    }
    const eins = krankmeldungMitteilungen(m, { ...m, krankmeldungen: faelle }, "a1", "2027-01-01");
    const zwei = krankmeldungMitteilungen(m, eins, "a1", "2027-01-01");
    const krankNs = zwei.nachrichten.filter((n) => n.art === KRANK_ART);
    expect(krankNs).toHaveLength(9); // 3 Fälle × (l1, p1, s1)
    expect(new Set(krankNs.map((n) => n.id)).size).toBe(9);
  });

  it("rechte.mjs (PUT-Weg): weist unmögliches Kalenderdatum in Legacy-Krankmeldung per UNGUELTIGER_KALENDERTAG (422) ab", () => {
    const alt = { version: 9, stand: 1, mandanten: [basisBetrieb()] };
    const neuMa = structuredClone(alt);
    neuMa.mandanten[0].abwesenheiten.push({ id: "k-bad", personId: "a1", art: "krank", von: "2026-02-30", bis: "2026-02-30" });
    const eMa = zusammenfuehren(alt, neuMa, { rolle: "mitarbeiter", person: "a1", betrieb: 0, mandantId: "m1" });
    const kalFehler = kalendertagFehler(eMa, alt);
    expect(kalFehler).toMatchObject({ code: UNGUELTIGER_KALENDERTAG, feld: "mandanten[0].krankmeldungen[0].von" });

    const neuSv = structuredClone(alt);
    neuSv.mandanten[0].abwesenheiten.push({ id: "k-bad-sv", personId: "a1", art: "krank", von: "2026-02-30", bis: "2026-02-30" });
    const eSv = zusammenfuehren(alt, neuSv, { rolle: "subplaner", person: "s1", betrieb: 0, mandantId: "m1" });
    expect(eSv.verweigert).toBeTruthy();
  });

  it("versand.mjs: zustellKonfiguration meldet mail:false bei SMTP/Resend-Konflikt; fehlender Versandweg → keinWeg, fehlender Anbieter → trocken", async () => {
    const keys = ["CENTRIC_MAIL_WEG", "RESEND_API_KEY", "CENTRIC_ABSENDER", "VAPID_PUBLIC", "VAPID_PRIVATE", "CENTRIC_DATEN", "CENTRIC_ABLAGE"];
    const backup = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    const wurzel = await mkdtemp(path.join(tmpdir(), "centric-p28c11-"));
    try {
      for (const k of keys) delete process.env[k];
      process.env.CENTRIC_DATEN = wurzel;
      process.env.CENTRIC_ABLAGE = "dateien";

      process.env.RESEND_API_KEY = ["test", "resend", "platzhalter"].join("-");
      process.env.CENTRIC_ABSENDER = "CENTRIC <noreply@beispiel.invalid>";
      expect(zustellKonfiguration().mail).toBe(true);
      process.env.CENTRIC_MAIL_WEG = "smtp";
      expect(zustellKonfiguration().mail).toBe(false);
      process.env.CENTRIC_MAIL_WEG = "ungueltig";
      expect(zustellKonfiguration().mail).toBe(false);

      delete process.env.CENTRIC_MAIL_WEG;
      delete process.env.RESEND_API_KEY;
      delete process.env.CENTRIC_ABSENDER;
      expect(zustellKonfiguration()).toEqual({ mail: false, push: false });

      const m = basisBetrieb({
        personen: [
          person("l1", "leitung", "ALLE"),
          person("p1", "planer", "ALLE", { email: "planer@beispiel.invalid" }),
        ],
        nachrichten: [
          { id: "n-krank-1-l1", personId: "l1", art: KRANK_ART, titel: "Neue Meldung zur Abwesenheit", text: "Bitte prüfen.", ziel: "lage", erstellt: FEST.toISOString(), quelle: { art: "krankmeldung", id: "km-1" } },
          { id: "n-krank-1-p1", personId: "p1", art: KRANK_ART, titel: "Neue Meldung zur Abwesenheit", text: "Bitte prüfen.", ziel: "lage", erstellt: FEST.toISOString(), quelle: { art: "krankmeldung", id: "km-1" } },
        ],
      });
      const store = getStore({ name: "centric", consistency: "strong" });
      const fetchVorher = globalThis.fetch;
      const netz = vi.fn(async () => { throw new Error("kein Netz erwartet"); });
      globalThis.fetch = netz;
      try {
        await zustellen(store, { raum: "p28c11", bestand: { version: 9, stand: 1, mandanten: [m] }, m, ids: ["n-krank-1-l1", "n-krank-1-p1"], jetzt: FEST.getTime() });
        expect(netz).not.toHaveBeenCalled();
        expect(await store.get(statusSchluessel("p28c11", "m1", "n-krank-1-l1", "mail"), { type: "json" })).toMatchObject({ status: "uebersprungen", grund: "keinWeg" });
        expect(await store.get(statusSchluessel("p28c11", "m1", "n-krank-1-l1", "push"), { type: "json" })).toMatchObject({ status: "uebersprungen", grund: "keinWeg" });
        expect(await store.get(statusSchluessel("p28c11", "m1", "n-krank-1-p1", "mail"), { type: "json" })).toMatchObject({ status: "gesendet", trocken: true });
      } finally {
        globalThis.fetch = fetchVorher;
      }
    } finally {
      for (const k of keys) {
        if (backup[k] === undefined) delete process.env[k];
        else process.env[k] = backup[k];
      }
      await rm(wurzel, { recursive: true, force: true });
    }
  });
});
