/* ==========================================================================
   P29-W11 (IDs 68, 69, 70, 72): Tiefenprüfung & Härtung
   1. WR-4 Vier-Augen-Kontowiederherstellung (Fail-Closed, Rollback, Epoche)
   2. 2FA-TOTP (Clock-Skew ±1, Replay-Sperre, Lockout, Recovery-Codes)
   3. Art. 15/16-DSGVO-Vollständigkeit & Härtung (Auskunft, Nachtrag, Proto)
   4. LOESCHWIRKUNG_FREIGEGEBEN=false-Fail-Closed-Invariante
   Vollständig isoliert, synthetisch, ohne Browser/Netz.
   ========================================================================== */
// zeit-ok: feste Zeitstempel übergeben bzw. fake timers (nur Date).

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as WR4 from "../server/lib/betreiber-wiederherstellung.mjs";
import * as ZF from "../server/lib/zweifaktor.mjs";
import * as BZ from "../server/lib/betreiber-zweifaktor.mjs";
import * as AUSK from "../server/lib/auskunft.mjs";
import * as MB from "../server/lib/modul-berichtigung.mjs";
import * as RR from "../server/lib/regelregister.mjs";
import * as L from "../server/lib/loeschregeln.mjs";
import { LOESCHUNG_DURCH_VERTRAGSENDE } from "../server/lib/vertragsstatus.mjs";
import { optInBereitschaft } from "../server/lib/schalter.mjs";
import { datenschutzModus } from "../server/lib/aufbewahrung.mjs";
import { einrichtungsAufbewahrungPruefen } from "../server/funktionen/einrichtungszugriff.mjs";

vi.setConfig({ testTimeout: 30_000 });

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PFEFFER = ["pfeffer", "p29", "w11", "synthetisch", "0123456789abcdef"].join("-");
const T0 = Date.UTC(2026, 11, 20, 12, 0, 15);
const HEUTE = "2026-12-20";
const AB = "2027-02-01";
const GRUND = "Synthetische Prüfung der Aufbewahrungsregel ohne Löschwirkung.";
const RECHT = {
  quelle: "Interne Prüfstelle (synthetisch)",
  fundstelle: "Prüfvermerk P29-W11",
  fassung: "1",
  geprueftAm: "2026-12-19",
};

let wurzel;
let zustand;
let store;
let K;
let C;
let schutz;
let aktuelleEpoche = "p29-w11-ep-1";
const envWr4An = () => ({ ...process.env, CENTRIC_BETREIBER_WR4_FREIGABE: "1" });
const envWr4Aus = () => ({ ...process.env, CENTRIC_BETREIBER_WR4_FREIGABE: "" });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p29-w11-d-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-p29-w11-z-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  ZF.wiederherstellungEpocheQuelle(async () => aktuelleEpoche);
  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  K = await import("../server/lib/konten.mjs");
  C = await import("../server/lib/codes.mjs");
  schutz = await import("../server/lib/schutz.mjs");
});

afterAll(async () => {
  ZF.wiederherstellungEpocheQuelle(undefined);
  await rm(wurzel, { recursive: true, force: true });
  await rm(zustand, { recursive: true, force: true });
});

beforeEach(() => {
  aktuelleEpoche = "p29-w11-ep-1";
  process.env.CENTRIC_PFEFFER = PFEFFER;
});

async function sepVerz() {
  return mkdtemp(path.join(tmpdir(), "centric-p29-w11-sep-"));
}

/* ==========================================================================
   1. WR-4 Vier-Augen-Kontowiederherstellung
   ========================================================================== */

describe("1. WR-4 Vier-Augen-Kontowiederherstellung: Härtung & Grenzfälle", () => {
  it("transiente Epochenstörung zerstört weder offenen noch freigegebenen Fall (non-destructive fail-closed)", async () => {
    const verz = await sepVerz();
    const sepDaten = await sepVerz();
    const prevDaten = process.env.CENTRIC_DATEN;
    process.env.CENTRIC_DATEN = sepDaten;
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const s = getStore({ name: "centric", consistency: "strong" });
      const traeger = { id: "t-ep-1", personId: "op-ep-1", zugangKennung: "op-ep-z1", faktorKennung: "op-ep-f1" };
      const vp = await WR4.wr4VertrauenspersonHinterlegen({
        store: s, personId: "vp-ep-1", zugangKennung: "vp-ep-z1", faktorId: "vp-ep-f1",
        verifikationsArt: "persoenlich", hinterlegtVon: "admin-1", traeger, ms: T0, env: envWr4An(), verz,
      });
      expect(vp.ok).toBe(true);

      const fall = await WR4.wr4FallEroeffnen({ store: s, traeger, ms: T0 + 10_000, env: envWr4An(), verz });
      expect(fall.ok).toBe(true);

      // Epoche vorübergehend nicht feststellbar (gebunden: true, epoche: null)
      ZF.wiederherstellungEpocheQuelle(async () => { throw new Error("epoche-lesefehler"); });
      const frFail = await WR4.wr4FallFreigeben({
        store: s, fallId: fall.fallId, vpId: vp.id,
        bestaetigung: { zugangKennung: "vp-ep-z1", faktorId: "vp-ep-f1", verfahren: "persoenlich", aktenzeichen: "AZ-EP-1" },
        ms: T0 + 15_000, env: envWr4An(), verz,
      });
      expect(frFail.ok).toBe(false);
      expect(frFail.grund).toContain("Schlüsselepoche");
      expect((await s.get(`betreiber-wr4:fall:${fall.fallId}`, { type: "json" })).stand).toBe("offen");
      expect((await WR4.wr4BuchLesen({ verz })).eintraege.some((e) => e.ereignis === "fall-abgelaufen")).toBe(false);

      // Epoche wieder da -> Freigabe gelingt
      ZF.wiederherstellungEpocheQuelle(async () => aktuelleEpoche);
      const frOk = await WR4.wr4FallFreigeben({
        store: s, fallId: fall.fallId, vpId: vp.id,
        bestaetigung: { zugangKennung: "vp-ep-z1", faktorId: "vp-ep-f1", verfahren: "persoenlich", aktenzeichen: "AZ-EP-1" },
        ms: T0 + 20_000, env: envWr4An(), verz,
      });
      expect(frOk.ok).toBe(true);

      // Epochenstörung beim Einlösen -> ebenfalls non-destructive fail-closed
      ZF.wiederherstellungEpocheQuelle(async () => { throw new Error("epoche-lesefehler"); });
      const einFail = await WR4.wr4FreigabePruefenUndVormerken({
        store: s, fallId: fall.fallId, token: frOk.token, traeger, ms: T0 + 25_000, env: envWr4An(), verz,
      });
      expect(einFail.ok).toBe(false);
      expect(einFail.grund).toContain("Schlüsselepoche");
      expect((await s.get(`betreiber-wr4:fall:${fall.fallId}`, { type: "json" })).stand).toBe("freigegeben");
      expect((await WR4.wr4BuchLesen({ verz })).eintraege.some((e) => e.ereignis === "fall-abgelaufen")).toBe(false);

      // Nach Behebung lässt sich der gültige Fall genau einmal einlösen
      ZF.wiederherstellungEpocheQuelle(async () => aktuelleEpoche);
      const einOk = await WR4.wr4FreigabePruefenUndVormerken({
        store: s, fallId: fall.fallId, token: frOk.token, traeger, ms: T0 + 30_000, env: envWr4An(), verz,
      });
      expect(einOk.ok).toBe(true);
    } finally {
      ZF.wiederherstellungEpocheQuelle(async () => aktuelleEpoche);
      process.env.CENTRIC_DATEN = prevDaten;
      await rm(verz, { recursive: true, force: true });
      await rm(sepDaten, { recursive: true, force: true });
    }
  });

  it("Backup-Rollback auf stand='offen', widerrufene VP im Buch, nur-eigene VP & rückdatierte wirksamAbMs werden blockiert", async () => {
    const verz = await sepVerz();
    const sepDaten = await sepVerz();
    const prevDaten = process.env.CENTRIC_DATEN;
    process.env.CENTRIC_DATEN = sepDaten;
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const s = getStore({ name: "centric", consistency: "strong" });
      const traeger = { id: "t-rb-1", personId: "op-rb-1", zugangKennung: "op-rb-z1", faktorKennung: "op-rb-f1" };

      // Register enthält ausschließlich den Träger selbst -> Eröffnung gesperrt
      const vpSelbst = await WR4.wr4VertrauenspersonHinterlegen({
        store: s, personId: traeger.personId, zugangKennung: "vp-rb-z0", faktorId: "vp-rb-f0",
        verifikationsArt: "persoenlich", hinterlegtVon: "admin-1", ms: T0, env: envWr4An(), verz,
      });
      expect(vpSelbst.ok).toBe(true);
      expect((await WR4.wr4FallEroeffnen({ store: s, traeger, ms: T0 + 5_000, env: envWr4An(), verz })).ok).toBe(false);

      // Unabhängige VP registrieren und Fall eröffnen + freigeben
      const vp = await WR4.wr4VertrauenspersonHinterlegen({
        store: s, personId: "vp-rb-1", zugangKennung: "vp-rb-z1", faktorId: "vp-rb-f1",
        verifikationsArt: "hardware_token", hinterlegtVon: "admin-1", traeger, ms: T0, env: envWr4An(), verz,
      });
      const fall = await WR4.wr4FallEroeffnen({ store: s, traeger, ms: T0 + 10_000, env: envWr4An(), verz });
      const snapOffen = await s.get(`betreiber-wr4:fall:${fall.fallId}`, { type: "json" });
      const fr = await WR4.wr4FallFreigeben({
        store: s, fallId: fall.fallId, vpId: vp.id,
        bestaetigung: { zugangKennung: "vp-rb-z1", faktorId: "vp-rb-f1", verfahren: "hardware_token", aktenzeichen: "AZ-RB-1" },
        ms: T0 + 15_000, env: envWr4An(), verz,
      });
      expect(fr.ok).toBe(true);

      // Store-Rollback des Falls zurück auf "offen" -> erneute Freigabe durch externes Buch blockiert
      await s.setJSON(`betreiber-wr4:fall:${fall.fallId}`, snapOffen);
      const frReplay = await WR4.wr4FallFreigeben({
        store: s, fallId: fall.fallId, vpId: vp.id,
        bestaetigung: { zugangKennung: "vp-rb-z1", faktorId: "vp-rb-f1", verfahren: "hardware_token", aktenzeichen: "AZ-RB-2" },
        ms: T0 + 18_000, env: envWr4An(), verz,
      });
      expect(frReplay.ok).toBe(false);

      // Aktenzeichen als Array / abweichende personId -> abgewiesen
      const fall2 = await WR4.wr4FallEroeffnen({ store: s, traeger, ms: T0 + 20_000, env: envWr4An(), verz });
      expect((await WR4.wr4FallFreigeben({
        store: s, fallId: fall2.fallId, vpId: vp.id,
        bestaetigung: { zugangKennung: "vp-rb-z1", faktorId: "vp-rb-f1", verfahren: "hardware_token", aktenzeichen: ["AZ-ARR"] },
        ms: T0 + 25_000, env: envWr4An(), verz,
      })).ok).toBe(false);
      expect((await WR4.wr4FallFreigeben({
        store: s, fallId: fall2.fallId, vpId: vp.id,
        bestaetigung: { personId: "andere-person", zugangKennung: "vp-rb-z1", faktorId: "vp-rb-f1", verfahren: "hardware_token", aktenzeichen: "AZ-PID-1" },
        ms: T0 + 25_000, env: envWr4An(), verz,
      })).ok).toBe(false);

      // Nach Eröffnung angelegte VP mit im Store rückdatiertem wirksamAbMs -> durch Buch-Zeitstempel blockiert
      const vpSpaet = await WR4.wr4VertrauenspersonHinterlegen({
        store: s, personId: "vp-rb-spaet", zugangKennung: "vp-rb-z2", faktorId: "vp-rb-f2",
        verifikationsArt: "persoenlich", hinterlegtVon: "admin-1", traeger, ms: T0 + 30_000, env: envWr4An(), verz,
      });
      const reg = await s.get("betreiber-wr4:register", { type: "json" });
      const regZurueck = {
        ...reg,
        eintraege: reg.eintraege.map((e) => (e.id === vpSpaet.id ? { ...e, wirksamAbMs: T0 } : e)),
      };
      await s.setJSON("betreiber-wr4:register", regZurueck);
      expect((await WR4.wr4FallFreigeben({
        store: s, fallId: fall2.fallId, vpId: vpSpaet.id,
        bestaetigung: { zugangKennung: "vp-rb-z2", faktorId: "vp-rb-f2", verfahren: "persoenlich", aktenzeichen: "AZ-BACKDATE" },
        ms: T0 + 35_000, env: envWr4An(), verz,
      })).ok).toBe(false);

      // Register-Rollback nach VP-Widerruf -> wr4FallEroeffnen erkennt Widerruf im Buch und sperrt
      const regSnap = await s.get("betreiber-wr4:register", { type: "json" });
      await WR4.wr4VertrauenspersonWiderrufen({ store: s, vpId: vp.id, widerrufenVon: "admin-1", grund: "test", ms: T0 + 40_000, verz });
      await WR4.wr4VertrauenspersonWiderrufen({ store: s, vpId: vpSpaet.id, widerrufenVon: "admin-1", grund: "test", ms: T0 + 40_000, verz });
      await s.setJSON("betreiber-wr4:register", regSnap);
      expect((await WR4.wr4FallEroeffnen({ store: s, traeger, ms: T0 + 45_000, env: envWr4An(), verz })).ok).toBe(false);

      // Schalter strikt nur "1"
      expect(WR4.wr4SchalterAn(envWr4Aus())).toBe(false);
      expect(WR4.wr4SchalterAn({ CENTRIC_BETREIBER_WR4_FREIGABE: "true" })).toBe(false);
      expect(WR4.wr4SchalterAn(envWr4An())).toBe(true);
    } finally {
      process.env.CENTRIC_DATEN = prevDaten;
      await rm(verz, { recursive: true, force: true });
      await rm(sepDaten, { recursive: true, force: true });
    }
  });

  it("betreiberZweifaktorZuruecksetzen lehnt ersetzte und abgelaufene Betreibercodes fail-closed ab", async () => {
    const verz = await sepVerz();
    try {
      for (const [code, extra] of [
        ["P29-ERSETZT-01", { ersetztDurch: "neuer-schluessel" }],
        ["P29-ABGEL-02", { laeuftAb: "2026-12-19" }],
        ["P29-ABGEL-03", { laeuftAb: "2026-12-20T11:59:59.000Z" }],
      ]) {
        const neuS = C.ablageSchluessel(code);
        await K.kontoSchreiben(store, neuS, {
          name: "Betreiber Synth", bestand: "p29-raum", rolle: "betreiber",
          person: null, betrieb: 0, mandantId: null, angelegt: "2026-01-01T00:00:00.000Z", ...extra,
        });
        const r = await BZ.betreiberZweifaktorZuruecksetzen({
          store, code, wiederherstellungFallId: "W-AAAAAAAAAAAAAAAA", wiederherstellungToken: "tok",
          jetztMs: T0, env: envWr4An(), verz,
        });
        expect(r.ok, code).toBe(false);
        expect(r.grund).toBe("Kein gültiger Betreibercode");
      }
    } finally {
      await rm(verz, { recursive: true, force: true });
    }
  });
});

/* ==========================================================================
   2. 2FA-TOTP (Clock-Skew ±1, Replay-Sperre, Lockout, Recovery-Codes)
   ========================================================================== */

describe("2. 2FA-TOTP: Clock-Skew ±1, Replay-Sperre, Lockout & Recovery-Codes", () => {
  it("Clock-Skew ±1 akzeptiert, ±2 abgewiesen; NaN/negatives ms und korrupter letzterSchritt fail-closed", () => {
    const secret = Buffer.from("01234567890123456789", "ascii");
    const step = ZF.schrittZu(T0);

    for (const d of [-1, 0, 1]) {
      const c = ZF.hotp(secret, step + d);
      expect(ZF.codePruefen(secret, c, T0, -1), `d=${d}`).toEqual({ ok: true, schritt: step + d });
    }
    for (const d of [-2, 2, -5, 5]) {
      expect(ZF.codePruefen(secret, ZF.hotp(secret, step + d), T0, -1).ok, `d=${d}`).toBe(false);
    }

    // Replay: gleicher Schritt & älterer Schritt abgewiesen
    const cNow = ZF.hotp(secret, step);
    const cPrev = ZF.hotp(secret, step - 1);
    const cNext = ZF.hotp(secret, step + 1);
    expect(ZF.codePruefen(secret, cNow, T0, step)).toEqual({ ok: false, wiederholt: true });
    expect(ZF.codePruefen(secret, cPrev, T0, step)).toEqual({ ok: false, wiederholt: true });
    expect(ZF.codePruefen(secret, cNext, T0, step)).toEqual({ ok: true, schritt: step + 1 });

    // Härtung: ungültige Zeit & korrupter letzterSchritt (früher RangeError bzw. fail-open!)
    expect(ZF.codePruefen(secret, cNow, NaN, -1)).toEqual({ ok: false });
    expect(ZF.codePruefen(secret, cNow, -1, -1)).toEqual({ ok: false });
    for (const korrupt of [NaN, "abc", null, -2, 1.5, {}]) {
      expect(ZF.codePruefen(secret, cNow, T0, /** @type {any} */ (korrupt)).ok, String(korrupt)).toBe(false);
    }
  });

  it("parallele TOTP-Einlösung: genau ein Gewinner; Recovery-Codes einmalig, generationen- & epochengebunden", async () => {
    const id = "p29-w11-zf-race-1";
    const beg = await ZF.zweifaktorBeginnen(store, id, "Test");
    expect(beg.geheimnis).toBeTruthy();
    const secret = ZF.base32Dekodieren(beg.geheimnis);
    const best = await ZF.zweifaktorBestaetigen(store, id, ZF.hotp(secret, ZF.schrittZu(T0)), T0);
    expect(best.ok).toBe(true);
    expect(best.wiederherstellung).toHaveLength(10);

    // Nächster Schritt: zwei gleichzeitige Prüfungen -> genau 1 Erfolg
    const t1 = T0 + 30_000;
    const c1 = ZF.hotp(secret, ZF.schrittZu(t1));
    const race = await Promise.all([
      ZF.zweifaktorPruefen(store, id, { code: c1, nachweisErlaubt: false, ms: t1 }),
      ZF.zweifaktorPruefen(store, id, { code: c1, nachweisErlaubt: false, ms: t1 }),
    ]);
    expect(race.filter((r) => r.ok).length).toBe(1);
    expect(race.find((r) => !r.ok)?.grund).toBe("wiederholt");

    // Recovery-Code: einmalig + whBuch-Sperre nach simuliertem Verbrauch
    const wh0 = best.wiederherstellung[0];
    const wh1 = best.wiederherstellung[1];
    expect((await ZF.zweifaktorPruefen(store, id, { code: wh0, nachweisErlaubt: false, ms: t1 })).ok).toBe(true);
    expect((await ZF.zweifaktorPruefen(store, id, { code: wh0, nachweisErlaubt: false, ms: t1 })).ok).toBe(false);
    expect((await ZF.zweifaktorPruefen(store, id, {
      code: wh1, nachweisErlaubt: false, ms: t1, whBuch: async () => true,
    })).ok).toBe(false);

    // Neugenerierung mit Recovery-Code abgewiesen; mit frischem TOTP erfolgreich -> alte Codes ungültig
    expect((await ZF.wiederherstellungNeu(store, id, wh1, t1 + 30_000)).ok).toBe(false);
    const t2 = t1 + 30_000;
    const neu = await ZF.wiederherstellungNeu(store, id, ZF.hotp(secret, ZF.schrittZu(t2)), t2);
    expect(neu.ok).toBe(true);
    expect((await ZF.zweifaktorPruefen(store, id, { code: wh1, nachweisErlaubt: false, ms: t2 })).ok).toBe(false);

    // Epochenwechsel macht den neuen Recovery-Code sofort ungültig
    aktuelleEpoche = "p29-w11-ep-2";
    expect((await ZF.zweifaktorPruefen(store, id, { code: neu.wiederherstellung[0], nachweisErlaubt: false, ms: t2 })).grund)
      .toBe("epoche-alt");
  });

  it("Lockout über betreiberZweifaktor: 5 Fehlversuche -> 429; Recovery-Code darf keine Neugenerierung auslösen", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const ms = T0 + 120_000;
      vi.setSystemTime(new Date(ms));
      const code = "P29-LOCK-0001";
      const schl = C.ablageSchluessel(code);
      const id = BZ.betreiberZweifaktorId(schl);
      const beg = await ZF.zweifaktorBeginnen(store, id, "LockTest");
      const secret = ZF.base32Dekodieren(beg.geheimnis);
      const best = await ZF.zweifaktorBestaetigen(store, id, ZF.hotp(secret, ZF.schrittZu(ms)), ms);
      expect(best.ok).toBe(true);

      // Neugenerierung mit Recovery-Code abgewiesen
      const regAttempt = await BZ.betreiberZweifaktor({
        store, k: "10.11.0.1", codeSchluessel: schl, name: "LockTest",
        rumpf: { zweifaktorAktion: "wiederherstellung-neu", zweifaktor: best.wiederherstellung[0] },
      });
      expect(regAttempt.antwort.status).toBe(401);

      // Lockout nach insgesamt 5 Versuchen (1 oben + 4 falsche TOTP) -> nächste Anfrage 429
      const staten = [];
      for (let i = 0; i < 6; i++) {
        const res = await BZ.betreiberZweifaktor({
          store, k: "10.11.0.1", codeSchluessel: schl, name: "LockTest",
          rumpf: { zweifaktor: "000000" },
        });
        staten.push(res.antwort.status);
      }
      expect(staten).toContain(429);
      expect(schutz.GRENZEN.zweifaktor.failClosed).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

/* ==========================================================================
   3. Art. 15/16-DSGVO-Vollständigkeit & Härtung
   ========================================================================== */

describe("3. Art. 15/16-DSGVO: Vollständigkeit, Drittdatenschutz & Prototype-Guards", () => {
  it("Art. 15 enthält alle 10 Branchenmodul-Personenfelder (Wachbuch ohne Text), entfernt Personengeheimnisse & sperrt leere IDs", async () => {
    const m = {
      id: "m1",
      name: "Musterbetrieb (synthetisch)",
      personen: [
        {
          id: "a1", vorname: "Alex", nachname: "Synthetisch", rolle: "mitarbeiter",
          kalenderGeheim: "geheim-kal", kalenderVerweis: "verweis-kal", kalenderStand: "1",
          pushSchluessel: "push-sec", zustellung: { token: "z-sec" },
        },
        { id: "b1", vorname: "Berta", nachname: "Drittperson", rolle: "mitarbeiter" },
      ],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
      objekte: [{ id: "ob1", name: "Werk", posten: [{ id: "po1", name: "Tor" }, { id: "po2", name: "Halle" }] }],
      branchenmodule: { posten: { an: false, eingeschaltetAm: "2026-10-01T08:00:00.000Z" } },
      abweichungen: { "a1|2026-12-20": "F", "|2026-12-20": "X" },
      einstempeln: { "a1|2026-12-19": { start: "06:00", ende: "14:00" }, "|2026-12-19": { start: "01:00" } },
      erfassung: { "a1|2026-12-19": { start: "06:00", ende: "14:00", bestaetigt: true } },
      postenPlan: { "a1|2026-12-19": "po1" },
      wachbuch: { w1: { id: "w1", datum: "2026-12-19", uhrzeit: "08:00", vonId: "a1", erfasst: "a1", text: "Vertraulich Dritter" } },
      bereichsPlan: { "a1|2026-12-19": "br1" },
      bereitschaft: { "a1|2026-12-19": { stufe: "S1" } },
      funktionsPlan: { "a1|2026-12-19": "fk1" },
      tourenPlan: { "a1|2026-12-19": "tr1" },
      wellenPlan: { "a1|2026-12-19": "wl1" },
      revierPlan: { "a1|2026-12-19": "rv1" },
      wechselPlan: { "a1|2026-12-19": "wg1" },
      rotationen: { r1: { id: "r1", personId: "a1", von: "2026-12-01" } },
      abwesenheiten: [],
      anfragen: [
        { id: "q-eigen", personId: "a1", typ: "urlaub", von: "2026-12-22", bis: "2026-12-23", status: "offen" },
        { id: "q-fremd", personId: "b1", partnerId: "a1", typ: "tausch", von: "2026-12-24", bis: "2026-12-24", status: "offen", text: "Privat" },
      ],
      aenderungen: [{ personId: "a1", datum: "2026-12-19", von: "-", nach: "F", uebernommenVon: "b1" }],
      nachrichten: [],
      bestaetigungen: [],
      protokoll: [],
      einstellungen: {},
    };

    const ausk = AUSK.auskunftBauen(m, m.personen[0], {
      raum: "r-p29", erstellt: "2026-12-20T12:00:00.000Z", umfang: "selbst", eigeneSicht: m,
    });
    expect(ausk.rechtsgrundlage).toBe("Art. 15 DSGVO");
    for (const pflicht of ["zwecke", "empfaenger", "herkunft", "aufbewahrung", "drittdaten", "hinweis"]) {
      expect(ausk[pflicht], pflicht).toBeTruthy();
    }
    for (const modFeld of [
      "postenzuordnungen", "wachbucheintraege", "bereichszuordnungen", "bereitschaftsdienste",
      "funktionszuordnungen", "tourenzuordnungen", "wellenzuordnungen", "revierzuordnungen",
      "wechselzuordnungen", "rotationen",
    ]) {
      expect(ausk[modFeld].length, modFeld).toBe(1);
    }
    const roh = JSON.stringify(ausk);
    for (const geheim of ["geheim-kal", "verweis-kal", "push-sec", "z-sec", "Vertraulich Dritter", "Privat", "uebernommenVon", "Drittperson"]) {
      expect(roh, geheim).not.toContain(geheim);
    }

    // Leere Personenkennung darf keine fehlerhaften "|..."-Einträge einsammeln
    const leer = AUSK.auskunftBauen(m, { id: "" }, { raum: "r-p29", erstellt: "2026-12-20T12:00:00.000Z", umfang: "selbst", eigeneSicht: m });
    expect(leer.planabweichungen).toEqual([]);
    expect(leer.stempel).toEqual([]);

    // protokollZurPerson: keine Suffix-Kollision ("p1" vs "p11") & Dritt-Auskunft minimal
    const spurEintraege = [
      ["2026-12-19/auskunft/1", { zeit: "2026-12-19T10:00:00Z", art: "auskunft", kennung: "R1", mandantId: "m1", person: "l1", rolle: "leitung", zusatz: "durch Leitung · Person p1" }],
      ["2026-12-19/auskunft/2", { zeit: "2026-12-19T11:00:00Z", art: "auskunft", kennung: "R1", mandantId: "m1", person: "l1", rolle: "leitung", zusatz: "durch Leitung · Person p11" }],
    ];
    const spur = {
      list: async ({ prefix }) => ({
        blobs: spurEintraege.filter(([k]) => k.startsWith(prefix)).map(([key]) => ({ key })),
      }),
      get: async (k) => (spurEintraege.find(([key]) => key === k) || [])[1] || null,
    };
    const p1Zeilen = await AUSK.protokollZurPerson(spur, {
      raumKennung: "R1", mandantId: "m1", personId: "p1", einBetrieb: true, jetzt: new Date(T0),
    });
    expect(p1Zeilen).toEqual([{ zeit: "2026-12-19T10:00:00Z", art: "auskunft", rolle: "leitung" }]);
  });

  it("Art. 16: Nachtrag hält Original byte-gleich, filtert Prototype-Pollution-Schlüssel & weist leere pid ab", () => {
    const m = {
      id: "m1",
      pakete: ["sicherheit"],
      personen: [{ id: "a1", vorname: "Alex", nachname: "Synthetisch", rolle: "mitarbeiter" }],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
      objekte: [{ id: "ob1", name: "Werk", posten: [{ id: "po1", name: "Tor", soll: { F: 1 } }, { id: "po2", name: "Halle", soll: { F: 1 } }] }],
      postenPlan: { "a1|2026-12-19": "po1" },
      einstellungen: {
        pakete: ["sicherheit"],
        branchenmodule: { posten: { an: false, eingeschaltetAm: "2026-10-01T08:00:00.000Z", geaendertAm: "2026-10-01T08:00:00.000Z", geaendertVon: "l1" } },
      },
    };
    const res = MB.berichtigungAnwenden(
      m,
      { modul: "posten", feld: "postenPlan", schluessel: "a1|2026-12-19", wert: "po2", grund: "art16", aktenzeichen: "DS-2026-1" },
      { id: "mb-p29", jetzt: "2026-12-20T12:00:00.000Z", von: "l1" },
    );
    expect(res.grund).toBeUndefined();
    expect(res.mandant.postenPlan["a1|2026-12-19"]).toBe("po1");
    expect(MB.berichtigungenWirken(res.mandant).postenPlan["a1|2026-12-19"]).toBe("po2");
    expect(MB.berichtigungenZurPerson(res.mandant, "a1")).toHaveLength(1);
    expect(MB.berichtigungenZurPerson(res.mandant, "")).toEqual([]);
    expect(MB.berichtigungenZurPerson(res.mandant, null)).toEqual([]);

    // Prototype-Pollution-Schlüssel werden strikt abgewiesen bzw. ignoriert
    for (const bad of ["__proto__", "constructor", "prototype"]) {
      expect(MB.berichtigungFormFehler({
        modul: "posten", feld: "postenPlan", schluessel: bad, wert: "po2", grund: "art16", aktenzeichen: "DS-2026-2",
      }), bad).toBeTruthy();
      const vergiftet = {
        ...res.mandant,
        modulBerichtigungen: [
          ...res.mandant.modulBerichtigungen,
          { id: "bad", modul: "posten", feld: bad, schluessel: "x", wert: { polluted: true }, originalPruef: MB.originalPruefwert(undefined) },
          { id: "bad2", modul: "posten", feld: "postenPlan", schluessel: bad, wert: { polluted: true }, originalPruef: MB.originalPruefwert(undefined) },
        ],
      };
      expect(MB.berichtigungenListe(vergiftet)).toHaveLength(1);
      const gewirkt = MB.berichtigungenWirken(vergiftet);
      expect(({}).polluted).toBeUndefined();
      expect(gewirkt.postenPlan["a1|2026-12-19"]).toBe("po2");
    }
  });
});

/* ==========================================================================
   4. LOESCHWIRKUNG_FREIGEGEBEN=false-Fail-Closed-Invariante
   ========================================================================== */

describe("4. LOESCHWIRKUNG_FREIGEGEBEN=false: Fail-Closed-Invariante", () => {
  it("Schalter & Konstanten bleiben strikt geschlossen; Default-Modus des Datenschutzlaufs ist 'vorschau'", async () => {
    expect(RR.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(RR.REGELREGISTER_WIRKSAM).toBe(false);
    expect(LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    expect(optInBereitschaft().externBlockiert).toContain("LOESCHWIRKUNG_FREIGEGEBEN");
    expect(datenschutzModus({})).toBe("vorschau");

    const dsSrc = await readFile(path.join(WURZEL, "src/ansichten/datenschutz.jsx"), "utf8");
    expect(dsSrc).toContain("export const ART17_VORZEITIG_FREIGEGEBEN = false;");

    for (const rel of ["server/lib/aufbewahrung.mjs", "server/lib/loeschregeln.mjs"]) {
      expect(await readFile(path.join(WURZEL, rel), "utf8"), rel).not.toMatch(/regelregister/);
    }
    for (const rel of ["server/lib/datenschutzlauf.mjs", "server/lib/sicherungen.mjs"]) {
      const src = await readFile(path.join(WURZEL, rel), "utf8");
      expect(src, rel).toMatch(/import \{ regelregisterWirksam, wirksameRegeln(?:, registerAnkerLesen)? \} from "\.\/regelregister\.mjs";/);
      expect(src, rel).toMatch(/wirksameRegeln\([^)]*wirksam:\s*(?:rrWirksam|regelregisterWirksam\(\))/);
    }
  });

  it("Regelregister wirkt selbst mit bestätigter Fassung nach Karenz nicht auf den Löschlauf; Manipulation an freigegeben fällt auf", () => {
    const antrag = RR.antragPruefen(
      { name: "uebergaben", status: "bestaetigt", monate: null, begruendung: GRUND, rechtsgrundlage: RECHT, gueltigAb: AB },
      { register: RR.registerLeer(), regeln: L.LOESCHREGELN, heute: HEUTE },
    );
    expect(antrag.ok).toBe(true);
    const vorschau = RR.auswirkungsvorschau([], antrag.antrag, { regeln: L.LOESCHREGELN, heute: HEUTE, sperren: new Set() });
    const angewandt = RR.aenderungAnwenden(RR.registerLeer(), antrag.antrag, vorschau, {
      regeln: L.LOESCHREGELN, heute: HEUTE, durch: "betreiber-test1",
    });
    expect(angewandt.ok).toBe(true);
    expect(angewandt.version.loeschwirkung).toEqual({ freigegeben: false });
    expect(RR.wirksameRegeln(L.LOESCHREGELN, angewandt.register, AB)).toBe(L.LOESCHREGELN);
    expect(RR.registerAnsicht(angewandt.register, L.LOESCHREGELN, AB).every((x) => x.wirktAufLoeschlauf === false)).toBe(true);

    const manipuliert = structuredClone(angewandt.register);
    manipuliert.regeln.uebergaben.versionen[0].loeschwirkung.freigegeben = true;
    expect(RR.registerPruefen(manipuliert).ok).toBe(false);
  });

  it("einrichtungsAufbewahrungPruefen bleibt mit überfälligem Vorgang strikt im Vorschaumodus (0 Löschungen)", async () => {
    const sepDaten = await sepVerz();
    const prevDaten = process.env.CENTRIC_DATEN;
    process.env.CENTRIC_DATEN = sepDaten;
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const s = getStore({ name: "centric", consistency: "strong" });
      const id = "ez-0123456789abcdef01234567";
      await s.setJSON("einrichtungszugriff:index", [id]);
      await s.setJSON(`einrichtungszugriff:${id}`, {
        id,
        status: "abgelehnt",
        zugriffAktiv: false,
        beendetAm: "2026-01-01T00:00:00.000Z",
        entwurfPersonal: [{ vorname: "Test", nachname: "Alt" }],
        piiBereinigtAm: null,
      });
      const res = await einrichtungsAufbewahrungPruefen(s, { ms: T0, fristTage: 30 });
      expect(res.modus).toBe("vorschau");
      expect(res.loeschwirkungFreigegeben).toBe(false);
      expect(res.geloescht).toBe(0);
      expect(res.kandidaten).toContain(id);
      const nachher = await s.get(`einrichtungszugriff:${id}`, { type: "json" });
      expect(nachher.piiBereinigtAm).toBeNull();
      expect(nachher.entwurfPersonal).toHaveLength(1);
    } finally {
      process.env.CENTRIC_DATEN = prevDaten;
      await rm(sepDaten, { recursive: true, force: true });
    }
  });
});
