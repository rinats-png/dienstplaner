/* ==========================================================================
   SURGE-W05 — IDs 68/69: TOTP-2FA, zweifaktorBereitschaft,
   CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT & WR-3 / WR-4 Wiederherstellung
   // zeit-ok: alle Zeitstempel sind deterministische Konstanten (kein Date.now()).

   Prüft:
   1. TOTP-2FA (RFC 6238 ±1 Uhrtoleranz, strenger Replay-Schutz über
      monotonen Zeitschritt, deterministischer aktiviert-Zeitstempel aus ms,
      Einmaligkeit & Gleichzeitigkeitsschutz der Wiederherstellungscodes,
      unterbrechungsfreier Gerätewechsel ohne Aussperrung).
   2. CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT bleibt standardmäßig AUS
      (nicht erzwungen); zweifaktorBereitschaft erkennt Rücksprungsperren
      (BE-2 A1 sperrFaktor), gesperrte Leitungskonten und entwertete
      Leitungscodes lückenlos als Aussperrrisiko (einschaltbar: false).
   3. WR-3 Verlustweg: Vier-Augen-Freigabe unabhängiger Leitungen, H1
      Faktor-vor-Eröffnung, 5-s-Uhr-Rücksprungsgrenze, Einmal-Token,
      Epochenwechsel- UND Epochen-Downgrade-Schutz, kein Lockout durch
      Einzelablehnung.
   4. WR-4 Betreiber-Zweitfreigabe: Vier-Augen-Durchsetzung auch gegen
      Klartext-Betreibercode vs. ablageSchluessel/altHash sowie gegen
      traeger.id (betreiberZweifaktorId), Buch-Gegenprüfung gegen
      unprotokollierte/manipulierte Registereinträge in CENTRIC_DATEN und
      Ablehnung abgelaufener/ersetzter Betreibercodes in betreiber-wr4.mjs.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { spawnSync } from "node:child_process";
import { chmod, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as ZF from "../server/lib/zweifaktor.mjs";
import * as KF from "../server/lib/kontofaktor.mjs";
import * as BZ from "../server/lib/betreiber-zweifaktor.mjs";
import * as ZB from "../server/lib/zweifaktor-bereitschaft.mjs";
import * as KW from "../server/lib/kontowiederherstellung.mjs";
import * as WR4 from "../server/lib/betreiber-wiederherstellung.mjs";
import { alsText as bereitschaftAlsText } from "../werkzeug/zweifaktor-bereitschaft.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WR4_CLI = path.join(WURZEL, "werkzeug", "betreiber-wr4.mjs");
const synth = (...teile) => teile.join("-");
const PFEFFER = synth("pfeffer", "surge", "w05", "0123456789abcdef");
const T0 = Date.UTC(2026, 11, 20, 12, 0, 15); // exakt Mitte eines 30-s-Slots

let datenWurzel = "";
let zustandWurzel = "";
let vorherEnv = {};
let getStore;
let B;
let K;
let C;
let A;
let ZE;
let KB;
let aktuelleEpoche = "w05-epoche-1";
let laufNr = 0;

function naechsterStore(praefix = "w05") {
  laufNr += 1;
  return getStore({ name: `centric-${praefix}-${laufNr}`, consistency: "strong" });
}

beforeAll(async () => {
  for (const k of [
    "CENTRIC_DATEN",
    "CENTRIC_ZUSTAND",
    "CENTRIC_ABLAGE",
    "CENTRIC_PFEFFER",
    "CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT",
    "CENTRIC_BETREIBER_WR4_FREIGABE",
  ]) {
    vorherEnv[k] = process.env[k];
  }
  datenWurzel = await mkdtemp(path.join(tmpdir(), "centric-surge-w05-daten-"));
  zustandWurzel = await mkdtemp(path.join(tmpdir(), "centric-surge-w05-zustand-"));
  await chmod(datenWurzel, 0o700);
  await chmod(zustandWurzel, 0o700);

  process.env.CENTRIC_DATEN = datenWurzel;
  process.env.CENTRIC_ZUSTAND = zustandWurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_BETREIBER_WR4_FREIGABE;

  ({ getStore } = await import("../server/lib/ablage.mjs"));
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  C = await import("../server/lib/codes.mjs");
  A = await import("../server/lib/accounts.mjs");
  ZE = await import("../server/lib/zugangscode-ersteinrichtung.mjs");
  KB = await import("../server/lib/kontowiderrufbuch.mjs");
});

beforeEach(() => {
  aktuelleEpoche = "w05-epoche-1";
  ZF.wiederherstellungEpocheQuelle(async () => aktuelleEpoche);
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_BETREIBER_WR4_FREIGABE;
});

afterAll(async () => {
  ZF.wiederherstellungEpocheQuelle(undefined);
  for (const [k, v] of Object.entries(vorherEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  if (datenWurzel) await rm(datenWurzel, { recursive: true, force: true });
  if (zustandWurzel) await rm(zustandWurzel, { recursive: true, force: true });
});

describe("68 — TOTP-2FA Uhrtoleranz, Replay-Schutz & Wiederherstellungscodes", () => {
  it("erlaubt RFC-6238-±1-Fenster, blockiert ±2 sowie jeden Rückwärts-/Replay-Schritt und speichert aktiviert aus ms", async () => {
    const store = naechsterStore("totp");
    const id = "w05-totp-id-1";
    const beg = await ZF.zweifaktorBeginnen(store, id, "W05-Probe");
    expect(beg.geheimnis).toBeTruthy();
    const roh = ZF.base32Dekodieren(beg.geheimnis);
    const s0 = ZF.schrittZu(T0);

    // Außerhalb ±1 (-2 und +2 Schritte) -> abgelehnt
    expect(ZF.codePruefen(roh, ZF.hotp(roh, s0 - 2), T0, -1).ok).toBe(false);
    expect(ZF.codePruefen(roh, ZF.hotp(roh, s0 + 2), T0, -1).ok).toBe(false);

    // Bestätigung mit explizitem Zeitstempel ms = T0 (Schritt s0 - 1 innerhalb ±1)
    const best = await ZF.zweifaktorBestaetigen(store, id, ZF.hotp(roh, s0 - 1), T0);
    expect(best.ok).toBe(true);
    expect(best.wiederherstellung).toHaveLength(10);

    const stand = await ZF.zweifaktorStand(store, id, T0);
    expect(stand.aktiv).toBe(true);
    expect(stand.aktiviertMs).toBe(T0);

    // Replay desselben Schritts (s0 - 1) wird als wiederholt abgewiesen
    const rep = await ZF.zweifaktorPruefen(store, id, { code: ZF.hotp(roh, s0 - 1), ms: T0 });
    expect(rep).toEqual({ ok: false, grund: "wiederholt" });

    // Annahme von s0 + 1 (Uhr leicht vor) sperrt anschließend auch den älteren Schritt s0!
    const vor = await ZF.zweifaktorPruefen(store, id, { code: ZF.hotp(roh, s0 + 1), ms: T0 });
    expect(vor).toEqual({ ok: true, art: "totp" });
    const aelter = await ZF.zweifaktorPruefen(store, id, { code: ZF.hotp(roh, s0), ms: T0 });
    expect(aelter).toEqual({ ok: false, grund: "wiederholt" });
  });

  it("erzwingt strikte Einmaligkeit der Wiederherstellungscodes inkl. Parallelzugriff, Neugenerierung und Epochenbindung", async () => {
    const store = naechsterStore("wh");
    const id = "w05-wh-id-1";
    const beg = await ZF.zweifaktorBeginnen(store, id, "W05-WH");
    const roh = ZF.base32Dekodieren(beg.geheimnis);
    const s0 = ZF.schrittZu(T0);
    const best = await ZF.zweifaktorBestaetigen(store, id, ZF.hotp(roh, s0), T0);
    expect(best.ok).toBe(true);
    const [c0, c1, c2] = best.wiederherstellung;

    // Paralleles Einlösen desselben Codes: exakt 1 Erfolg, 1 Ablehnung
    const parallel = await Promise.all([
      ZF.zweifaktorPruefen(store, id, { code: c0, nachweisErlaubt: false, ms: T0 + 1_000 }),
      ZF.zweifaktorPruefen(store, id, { code: c0, nachweisErlaubt: false, ms: T0 + 1_000 }),
    ]);
    expect(parallel.filter((x) => x.ok).length).toBe(1);
    expect((await ZF.zweifaktorStand(store, id, T0 + 1_000)).wiederherstellungUebrig).toBe(9);

    // Wiederherstellungscode darf weder wiederherstellungNeu noch zweifaktorWechselBeginnen auslösen
    expect((await ZF.wiederherstellungNeu(store, id, c1, T0 + 2_000)).ok).toBe(false);
    expect((await ZF.zweifaktorWechselBeginnen(store, id, "W05-WH", c1, T0 + 2_000)).ok).toBe(false);
    // c1 wurde durch diese Fehlversuche NICHT verbraucht
    expect((await ZF.zweifaktorStand(store, id, T0 + 2_000)).wiederherstellungUebrig).toBe(9);

    // Neugenerierung mit frischem TOTP entwertet alle bisherigen Codes sofort
    const neu = await ZF.wiederherstellungNeu(store, id, ZF.hotp(roh, s0 + 1), T0 + 30_000);
    expect(neu.ok).toBe(true);
    expect(neu.wiederherstellung).toHaveLength(10);
    expect((await ZF.zweifaktorPruefen(store, id, { code: c1, nachweisErlaubt: false, ms: T0 + 31_000 })).ok).toBe(false);
    expect((await ZF.zweifaktorPruefen(store, id, { code: neu.wiederherstellung[0], nachweisErlaubt: false, ms: T0 + 31_000 })).ok).toBe(true);

    // Epochenwechsel (Backup-Rollback) entwertet verbleibende Codes des alten Satzes
    aktuelleEpoche = "w05-epoche-2";
    const nachEpoche = await ZF.zweifaktorPruefen(store, id, {
      code: neu.wiederherstellung[1],
      nachweisErlaubt: false,
      ms: T0 + 32_000,
    });
    expect(nachEpoche).toEqual({ ok: false, grund: "epoche-alt" });

    // Abgebrochener Gerätewechsel sperrt das alte Gerät nicht aus
    aktuelleEpoche = "w05-epoche-2";
    const wechsel = await ZF.zweifaktorWechselBeginnen(store, id, "W05-WH", ZF.hotp(roh, s0 + 2), T0 + 60_000);
    expect(wechsel.ok).toBe(true);
    expect((await ZF.zweifaktorPruefen(store, id, { code: ZF.hotp(roh, s0 + 3), ms: T0 + 90_000 })).ok).toBe(true);
    expect(c2).toBeTruthy();
  });
});

describe("69 — CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT & zweifaktorBereitschaft Lockout-Safety", () => {
  it("lässt CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT standardmäßig AUS (nicht erzwungen) und prüft strikt auf '1'", async () => {
    expect(process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT).toBeUndefined();
    expect(BZ.rollenPflicht()).toBe(false);
    expect(BZ.rollenPflicht({})).toBe(false);
    expect(BZ.rollenPflicht({ CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: "1" })).toBe(true);
    expect(BZ.rollenPflicht({ CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: "true" })).toBe(false);
    expect(BZ.rollenPflichtUnerwartet({ CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: "true" })).toBe(true);

    const schalterJson = JSON.parse(await readFile(path.join(WURZEL, "docs/acc45/RELEASE-SCHALTER.json"), "utf8"));
    expect(schalterJson.variablen.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT.produktionsStand).toBe("nicht-gesetzt");
    expect(schalterJson.variablen.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT.effektivOhneEnv).toBe("aus");
  });

  async function betriebsBasis(store, raum, mandantId, zusatzBestand = {}) {
    await B.bestandSchreiben(store, raum, {
      version: 9,
      stand: 1,
      mandanten: [{
        id: mandantId,
        name: "Surge W05 Haus",
        einheiten: [{ id: "e1", name: "Station 1" }],
        dienstarten: [{ id: "F", name: "Früh" }],
        personen: [
          { id: "p_l", vorname: "Lea", nachname: "Leit", rolle: "leitung", bereich: "ALLE", status: "aktiv" },
          { id: "p_p", vorname: "Pia", nachname: "Plan", rolle: "planer", bereich: "ALLE", status: "aktiv" },
        ],
      }],
      ...zusatzBestand,
    }, { durch: "surge-w05" });
  }

  it("erkennt BE-2-A1-Rücksprungsperre (sperrFaktor) bei Leitung ODER Planung als hartes Aussperrrisiko (einschaltbar: false)", async () => {
    // Fall A: Einzige Leitung im Betrieb trägt sperrFaktor (ruecksprungSperre: true) -> darf NICHT einschaltbar sein!
    const sLeitung = naechsterStore("zb-sperre-l");
    const raumL = "w05-raum-sl";
    const mandantL = "m-w05-sl";
    await betriebsBasis(sLeitung, raumL, mandantL);
    const leadId = "a_w05_sperr_lead1";
    await sLeitung.setJSON(`mitglied:${leadId}:${raumL}`, {
      accountId: leadId, raum: raumL, mandantId: mandantL, status: "aktiv", person: "p_l", rolle: "leitung",
    });
    await sLeitung.setJSON(`zweifaktor:${KF.kontoFaktorId(leadId)}`, KB.sperrFaktor(new Date(T0).toISOString()));

    const ergL = await ZB.zweifaktorBereitschaft(sLeitung, { jetzt: T0 });
    expect(ergL.konten.mitFaktor.leitung).toBe(0);
    expect(ergL.konten.ohneFaktor.leitung).toBe(1);
    expect(ergL.konten.ohneWeg.ruecksprungSperre).toBe(1);
    expect(ergL.einschaltbar).toBe(false);
    expect(bereitschaftAlsText(ergL)).toContain("Rücksprungsperre");

    // Fall B: Leitung hat echten Faktor, aber Planer trägt sperrFaktor (+ sogar offenen Ersteinrichtungscode) -> trotzdem einschaltbar: false!
    const sPlaner = naechsterStore("zb-sperre-p");
    const raumP = "w05-raum-sp";
    const mandantP = "m-w05-sp";
    await betriebsBasis(sPlaner, raumP, mandantP);
    const okLeadId = "a_w05_ok_lead001";
    const sperrPlanId = "a_w05_sperr_plan1";
    await sPlaner.setJSON(`mitglied:${okLeadId}:${raumP}`, {
      accountId: okLeadId, raum: raumP, mandantId: mandantP, status: "aktiv", person: "p_l", rolle: "leitung",
    });
    const begL = await ZF.zweifaktorBeginnen(sPlaner, KF.kontoFaktorId(okLeadId), "Konto");
    const rohL = ZF.base32Dekodieren(begL.geheimnis);
    expect((await ZF.zweifaktorBestaetigen(sPlaner, KF.kontoFaktorId(okLeadId), ZF.hotp(rohL, ZF.schrittZu(T0)), T0)).ok).toBe(true);

    await sPlaner.setJSON(`mitglied:${sperrPlanId}:${raumP}`, {
      accountId: sperrPlanId, raum: raumP, mandantId: mandantP, status: "aktiv", person: "p_p", rolle: "planer",
    });
    await K.kontoSchreiben(sPlaner, "ec-sperr-plan", {
      accountId: sperrPlanId,
      bestand: raumP,
      mandantId: mandantP,
      person: "p_p",
      rolle: "planer",
      ersteinrichtung: { bis: new Date(T0 + 3_600_000).toISOString(), pruefwert: "e1:1234" },
    });
    await sPlaner.setJSON(`zweifaktor:${KF.kontoFaktorId(sperrPlanId)}`, KB.sperrFaktor(new Date(T0).toISOString()));

    const ergP = await ZB.zweifaktorBereitschaft(sPlaner, { jetzt: T0 });
    expect(ergP.konten.mitFaktor.planer).toBe(0);
    expect(ergP.konten.wegOffenerCode).toBe(0);
    expect(ergP.konten.wegDurchLeitung).toBe(0);
    expect(ergP.konten.ohneWeg.ruecksprungSperre).toBe(1);
    expect(ergP.einschaltbar).toBe(false);
  });

  it("zählt weder gesperrte Leitungskonten noch entwertete personenlose Leitungscodes als leitungMitFaktor", async () => {
    // 1. Gesperrtes Leitungskonto trotz aktivem Faktor -> kann sich nicht anmelden, darf Planer keinen Weg geben
    const sGesp = naechsterStore("zb-gesperrt-konto");
    const raumG = "w05-raum-gk";
    const mandantG = "m-w05-gk";
    await betriebsBasis(sGesp, raumG, mandantG);
    const accL = (await A.accountAnlegen(sGesp, { email: "w05-gesp-lead@example.org" })).account;
    await A.accountAendern(sGesp, accL.id, { status: "gesperrt" });
    await sGesp.setJSON(`mitglied:${accL.id}:${raumG}`, {
      accountId: accL.id, raum: raumG, mandantId: mandantG, status: "aktiv", person: "p_l", rolle: "leitung",
    });
    const begL = await ZF.zweifaktorBeginnen(sGesp, KF.kontoFaktorId(accL.id), "Konto");
    expect((await ZF.zweifaktorBestaetigen(sGesp, KF.kontoFaktorId(accL.id), ZF.hotp(ZF.base32Dekodieren(begL.geheimnis), ZF.schrittZu(T0)), T0)).ok).toBe(true);
    await sGesp.setJSON(`mitglied:a_w05_plan_gk001:${raumG}`, {
      accountId: "a_w05_plan_gk001", raum: raumG, mandantId: mandantG, status: "aktiv", person: "p_p", rolle: "planer",
    });

    const ergG = await ZB.zweifaktorBereitschaft(sGesp, { jetzt: T0 });
    expect(ergG.konten.wegDurchLeitung).toBe(0);
    expect(ergG.konten.ohneWeg.ohneLeitungMitFaktor).toBe(1);
    expect(ergG.einschaltbar).toBe(false);

    // 2. Personenloser Leitungscode mit nicht existierendem mandantId -> codeBindung schlägt fehl, kein leitungMitFaktor
    const sCode = naechsterStore("zb-toter-code");
    const raumC = "w05-raum-tc";
    const mandantC = "m-w05-tc";
    await betriebsBasis(sCode, raumC, mandantC);
    await K.kontoSchreiben(sCode, "toter-leitungscode", {
      name: "Alt-Leitung",
      bestand: raumC,
      mandantId: "m-existiert-nicht",
      betrieb: 0,
      rolle: "leitung",
      person: null,
    });
    await sCode.setJSON(`zweifaktor:${BZ.rollenZweifaktorId("toter-leitungscode")}`, {
      stand: "aktiv",
      aktiviert: new Date(T0 - 60_000).toISOString(),
      wiederherstellung: { v: 2, generation: 1, eintraege: [] },
    });
    await sCode.setJSON(`mitglied:a_w05_plan_tc001:${raumC}`, {
      accountId: "a_w05_plan_tc001", raum: raumC, mandantId: mandantC, status: "aktiv", person: "p_p", rolle: "planer",
    });

    const ergC = await ZB.zweifaktorBereitschaft(sCode, { jetzt: T0 });
    expect(ergC.konten.wegDurchLeitung).toBe(0);
    expect(ergC.einschaltbar).toBe(false);

    // 3. Zugangscode mit ruecksprungSperre: true -> erhöht unklar, zählt nicht als leitungMitFaktor, sperrt Einschalten
    const sCodeSperr = naechsterStore("zb-sperre-code");
    await betriebsBasis(sCodeSperr, "w05-raum-sc", "m-w05-sc");
    await K.kontoSchreiben(sCodeSperr, "sperr-leitungscode", {
      name: "Sperr-Leitung",
      bestand: "w05-raum-sc",
      mandantId: "m-w05-sc",
      betrieb: 0,
      rolle: "leitung",
      person: "p_l",
    });
    await sCodeSperr.setJSON(`zweifaktor:${BZ.rollenZweifaktorId("sperr-leitungscode")}`, {
      stand: "aktiv",
      ruecksprungSperre: true,
    });
    const ergCS = await ZB.zweifaktorBereitschaft(sCodeSperr, { jetzt: T0 });
    expect(ergCS.zugangscodes.mitFaktor.leitung).toBe(0);
    expect(ergCS.unklar).toBe(1);
    expect(ergCS.einschaltbar).toBe(false);
  });
});

describe("68 — WR-3 Verlustweg: Vier-Augen, Uhrsprung, Einmal-Token & Epochen-Downgrade", () => {
  const TRAEGER = {
    id: "w05-wr3-traeger-1",
    kennung: "code-t1",
    schluessel: "schl-t1",
    person: "p-traeger",
    raum: "raum-wr3",
    mandantId: "m-wr3",
    betrieb: 0,
    rolle: "planer",
  };
  const leitung = (nr, einheit = `e-${nr}`, aktiviertMs = T0 - 60_000) => ({
    kennung: `code-l${nr}`,
    schluessel: `schl-l${nr}`,
    person: `p-l${nr}`,
    raum: "raum-wr3",
    mandantId: "m-wr3",
    betrieb: 0,
    rolle: "leitung",
    einheiten: [einheit],
    faktorAktiviertMs: aktiviertMs,
  });

  it("durchläuft WR-3 Ende-zu-Ende, schützt gegen Uhr-Rücksprung > 5s, Einzelablehnungs-Lockout, Replay & Epochen-Downgrade", async () => {
    const store = naechsterStore("wr3");
    const beg = await ZF.zweifaktorBeginnen(store, TRAEGER.id, "WR3-Traeger");
    const rohAlt = ZF.base32Dekodieren(beg.geheimnis);
    const s0 = ZF.schrittZu(T0 - 120_000);
    const bestAlt = await ZF.zweifaktorBestaetigen(store, TRAEGER.id, ZF.hotp(rohAlt, s0), T0 - 120_000);
    expect(bestAlt.ok).toBe(true);
    const stAlt = await ZF.zweifaktorStand(store, TRAEGER.id, T0);

    // 1. Einzelne Ablehnung sperrt den Träger NICHT dauerhaft aus (erst 2 verschiedene Personen sperren 24h)
    const fAb1 = await KW.fallEroeffnen(store, { traeger: TRAEGER, faktorKennung: stAlt.faktorKennung, ms: T0 });
    expect(fAb1.ok).toBe(true);
    expect((await KW.fallAblehnen(store, {
      fall: fAb1.fall,
      freigebender: leitung(1),
      grund: "nicht-veranlasst",
      ms: T0 + 1_000,
      identitaetPassend: async () => true,
    })).ok).toBe(true);

    // Sofortiger Neuantrag nach nur 1 Ablehnung gelingt (Zero-Lockout gegen einzelne feindliche/irrende Leitung)
    const fClock = await KW.fallEroeffnen(store, { traeger: TRAEGER, faktorKennung: stAlt.faktorKennung, ms: T0 + 2_000 });
    expect(fClock.ok).toBe(true);

    // Uhr-Rücksprung > 5 s -> fail-closed abgewiesen und als abgelaufen geschlossen
    expect((await KW.fallFreigeben(store, {
      fall: fClock.fall,
      freigebender: leitung(1),
      verfahren: "persoenlich",
      ms: T0 + 2_000 - KW.UHR_TOLERANZ_MS - 1,
      nochGueltig: async () => true,
      identitaetPassend: async () => true,
    })).ok).toBe(false);

    const fOk = await KW.fallEroeffnen(store, { traeger: TRAEGER, faktorKennung: stAlt.faktorKennung, ms: T0 + 3_000 });
    expect(fOk.ok).toBe(true);

    // Selbstfreigabe & Faktor-nach-Eröffnung (H1) -> abgewiesen
    expect((await KW.fallFreigeben(store, {
      fall: fOk.fall,
      freigebender: { ...leitung(9), person: TRAEGER.person },
      verfahren: "persoenlich",
      ms: T0 + 5_000,
      nochGueltig: async () => true,
      identitaetPassend: async () => true,
    })).ok).toBe(false);
    expect((await KW.fallFreigeben(store, {
      fall: fOk.fall,
      freigebender: leitung(9, "e-9", T0 + 4_000),
      verfahren: "persoenlich",
      ms: T0 + 5_000,
      nochGueltig: async () => true,
      identitaetPassend: async () => true,
    })).ok).toBe(false);

    // 1. Freigabe + Versuch aus gleicher Einheit -> abgewiesen; 2. unabhängige Leitung -> Token
    const fr1 = await KW.fallFreigeben(store, {
      fall: fOk.fall,
      freigebender: leitung(1, "station-a"),
      verfahren: "persoenlich",
      ms: T0 + 10_000,
      nochGueltig: async () => ({ einheiten: ["station-a"], faktorAktiviertMs: T0 - 60_000 }),
      identitaetPassend: async () => true,
    });
    expect(fr1.ok && fr1.stand === "teilfreigegeben").toBe(true);

    expect((await KW.fallFreigeben(store, {
      fall: fOk.fall,
      freigebender: leitung(2, "station-a"),
      verfahren: "persoenlich",
      ms: T0 + 12_000,
      nochGueltig: async () => ({ einheiten: ["station-a"], faktorAktiviertMs: T0 - 60_000 }),
      identitaetPassend: async () => true,
    })).ok).toBe(false);

    const fr2 = await KW.fallFreigeben(store, {
      fall: fOk.fall,
      freigebender: leitung(2, "station-b"),
      verfahren: "rueckruf",
      aktenzeichen: "AZ-WR3-01",
      ms: T0 + 15_000,
      nochGueltig: async () => ({ einheiten: ["station-a"], faktorAktiviertMs: T0 - 60_000 }),
      identitaetPassend: async () => true,
    });
    expect(fr2.ok && fr2.stand === "freigegeben").toBe(true);

    // Epochen-Downgrade (gebunden: true -> gebunden: false) darf epochengebundenen Fall NICHT durchlassen!
    ZF.wiederherstellungEpocheQuelle(null);
    const down = await KW.fallEinloesen(store, {
      traegerId: TRAEGER.id,
      token: fr2.token,
      faktorKennung: stAlt.faktorKennung,
      ms: T0 + 20_000,
      wirkung: async (fall) => ZF.zweifaktorNachVerlustNeu(store, TRAEGER.id, "WR3-Traeger", { erwartet: stAlt.faktorKennung, fall }),
    });
    expect(down.ok).toBe(false);

    // Mit aktiver Epoche: neuen Fall eröffnen, freigeben und exakt einmal einlösen (Parallel-Replay blockiert)
    ZF.wiederherstellungEpocheQuelle(async () => aktuelleEpoche);
    const fNeu = await KW.fallEroeffnen(store, { traeger: TRAEGER, faktorKennung: stAlt.faktorKennung, ms: T0 + 25_000 });
    expect(fNeu.ok).toBe(true);
    await KW.fallFreigeben(store, {
      fall: fNeu.fall,
      freigebender: leitung(1, "station-a"),
      verfahren: "persoenlich",
      ms: T0 + 30_000,
      nochGueltig: async () => ({ einheiten: ["station-a"], faktorAktiviertMs: T0 - 60_000 }),
      identitaetPassend: async () => true,
    });
    const frNeu2 = await KW.fallFreigeben(store, {
      fall: fNeu.fall,
      freigebender: leitung(2, "station-b"),
      verfahren: "persoenlich",
      ms: T0 + 35_000,
      nochGueltig: async () => ({ einheiten: ["station-a"], faktorAktiviertMs: T0 - 60_000 }),
      identitaetPassend: async () => true,
    });
    expect(frNeu2.ok && frNeu2.stand === "freigegeben").toBe(true);

    const einl = await Promise.all([
      KW.fallEinloesen(store, {
        traegerId: TRAEGER.id,
        token: frNeu2.token,
        faktorKennung: stAlt.faktorKennung,
        ms: T0 + 40_000,
        wirkung: async (fall) => ZF.zweifaktorNachVerlustNeu(store, TRAEGER.id, "WR3-Traeger", { erwartet: stAlt.faktorKennung, fall }),
      }),
      KW.fallEinloesen(store, {
        traegerId: TRAEGER.id,
        token: frNeu2.token,
        faktorKennung: stAlt.faktorKennung,
        ms: T0 + 40_000,
        wirkung: async (fall) => ZF.zweifaktorNachVerlustNeu(store, TRAEGER.id, "WR3-Traeger", { erwartet: stAlt.faktorKennung, fall }),
      }),
    ]);
    const gewinner = einl.filter((x) => x.ok);
    expect(gewinner).toHaveLength(1);
    const geheimnisNeu = gewinner[0].ergebnis.geheimnis;
    expect(geheimnisNeu).toBeTruthy();

    // Neue Einrichtung bestätigen -> alter Faktor & alte Wiederherstellungscodes sind tot
    const rohNeu = ZF.base32Dekodieren(geheimnisNeu);
    const sNeu = ZF.schrittZu(T0 + 60_000);
    expect((await ZF.zweifaktorBestaetigen(store, TRAEGER.id, ZF.hotp(rohNeu, sNeu), T0 + 60_000)).ok).toBe(true);
    expect((await ZF.zweifaktorPruefen(store, TRAEGER.id, { code: bestAlt.wiederherstellung[0], ms: T0 + 90_000 })).ok).toBe(false);
    expect((await ZF.zweifaktorPruefen(store, TRAEGER.id, { code: ZF.hotp(rohNeu, sNeu + 1), ms: T0 + 90_000 })).ok).toBe(true);
  });
});

describe("68 — WR-4 Betreiber-Zweitfreigabe: Vier-Augen-Härtung, Buch-Bindung & CLI-Gültigkeit", () => {
  const envWr4An = () => ({ ...process.env, CENTRIC_BETREIBER_WR4_FREIGABE: "1" });

  it("verhindert Vier-Augen-Umgehung mit Klartext-Betreibercode vs. ablageSchluessel/altHash sowie traeger.id === vp.faktorId", async () => {
    const store = naechsterStore("wr4-4augen");
    const verz = await mkdtemp(path.join(tmpdir(), "centric-w05-wr4-4a-"));
    try {
      const betrCode = synth("W05", "BETR", "SELF", "0001");
      const neuS = C.ablageSchluessel(betrCode);
      const altS = C.altHash(betrCode);
      await K.kontoSchreiben(store, neuS, {
        name: "Betreiber W05",
        bestand: "w05-betreiber",
        rolle: "betreiber",
        person: null,
        betrieb: 0,
        mandantId: null,
        angelegt: "2026-12-01T00:00:00.000Z",
      });
      const zfId = BZ.betreiberZweifaktorId(neuS);
      const beg = await ZF.zweifaktorBeginnen(store, zfId, "Betreiber W05");
      const roh = ZF.base32Dekodieren(beg.geheimnis);
      expect((await ZF.zweifaktorBestaetigen(store, zfId, ZF.hotp(roh, ZF.schrittZu(T0 - 60_000)), T0 - 60_000)).ok).toBe(true);
      const st = await ZF.zweifaktorStand(store, zfId, T0);

      const traeger = {
        id: zfId,
        personId: `betreiber:${neuS}`,
        zugangKennung: neuS,
        altZugangKennung: altS,
        faktorKennung: st.faktorKennung,
      };

      // 1. Mit traeger: Hinterlegen mit eigenem Klartext-Betreibercode, altHash oder eigener betreiberZweifaktorId (traeger.id) scheitert sofort
      for (const [label, zK, fId, pId] of [
        ["klartext-betreibercode", betrCode, "fremder-faktor-1", "vp-schein-1"],
        ["althash-betreibercode", altS, "fremder-faktor-2", "vp-schein-2"],
        ["eigene-betreiberZweifaktorId", "fremder-zugang-3", zfId, "vp-schein-3"],
        ["abgeleitete-personId-klartext", "fremder-zugang-4", "fremder-faktor-4", `betreiber:${betrCode}`],
      ]) {
        const r = await WR4.wr4VertrauenspersonHinterlegen({
          store,
          personId: pId,
          zugangKennung: zK,
          faktorId: fId,
          verifikationsArt: "persoenlich",
          hinterlegtVon: "setup-admin",
          traeger,
          ms: T0,
          env: envWr4An(),
          verz,
        });
        expect(r.ok, label).toBe(false);
      }

      // 2. OHNE traeger beim Hinterlegen (wie im CLI vertrauensperson-setzen ohne --traeger-*):
      //    VP wurde mit dem eigenen Klartext-Betreibercode & eigener zfId hinterlegt ->
      //    MUSS spätestens bei wr4FallEroeffnen / wr4FallFreigeben / betreiberZweifaktorZuruecksetzen am Vier-Augen-Prinzip scheitern!
      const vpOhneTraeger = await WR4.wr4VertrauenspersonHinterlegen({
        store,
        personId: "vp-eigen-code",
        zugangKennung: betrCode,
        faktorId: zfId,
        verifikationsArt: "persoenlich",
        hinterlegtVon: "setup-admin",
        ms: T0,
        env: envWr4An(),
        verz,
      });
      expect(vpOhneTraeger.ok).toBe(true);

      const fallEigen = await WR4.wr4FallEroeffnen({
        store,
        traeger,
        ms: T0 + 10_000,
        env: envWr4An(),
        verz,
      });
      expect(fallEigen.ok).toBe(false);

      // Auch wenn eine echte unabhängige VP existiert (damit ein Fall eröffnet werden kann), darf vpOhneTraeger ihn NICHT freigeben!
      const vpEcht = await WR4.wr4VertrauenspersonHinterlegen({
        store,
        personId: "vp-echte-zweitperson",
        zugangKennung: synth("echter", "zweit", "zugang"),
        faktorId: synth("echter", "zweit", "faktor"),
        verifikationsArt: "hardware_token",
        hinterlegtVon: "setup-admin",
        traeger,
        ms: T0 + 5_000,
        env: envWr4An(),
        verz,
      });
      expect(vpEcht.ok).toBe(true);

      const fallOk = await WR4.wr4FallEroeffnen({
        store,
        traeger,
        ms: T0 + 20_000,
        env: envWr4An(),
        verz,
      });
      expect(fallOk.ok).toBe(true);

      const freigabeEigen = await WR4.wr4FallFreigeben({
        store,
        fallId: fallOk.fallId,
        vpId: vpOhneTraeger.id,
        bestaetigung: {
          zugangKennung: betrCode,
          faktorId: zfId,
          verfahren: "persoenlich",
          aktenzeichen: "AZ-SELF-BYPASS",
        },
        ms: T0 + 25_000,
        env: envWr4An(),
        verz,
      });
      expect(freigabeEigen.ok).toBe(false);

      // Mit der echten Zweitperson gelingt Freigabe + einmaliger Reset
      const freigabeEcht = await WR4.wr4FallFreigeben({
        store,
        fallId: fallOk.fallId,
        vpId: vpEcht.id,
        bestaetigung: {
          zugangKennung: synth("echter", "zweit", "zugang"),
          faktorId: synth("echter", "zweit", "faktor"),
          verfahren: "hardware_token",
          aktenzeichen: "AZ-ECHT-01",
        },
        ms: T0 + 30_000,
        env: envWr4An(),
        verz,
      });
      expect(freigabeEcht.ok).toBe(true);

      const reset = await BZ.betreiberZweifaktorZuruecksetzen({
        store,
        code: betrCode,
        wiederherstellungFallId: fallOk.fallId,
        wiederherstellungToken: freigabeEcht.token,
        jetztMs: T0 + 35_000,
        env: envWr4An(),
        verz,
      });
      expect(reset.ok).toBe(true);
    } finally {
      await rm(verz, { recursive: true, force: true });
    }
  });

  it("lehnt direkt in CENTRIC_DATEN injizierte VPs ohne HMAC-Bucheintrag sowie manipulierte Verfahren/Selbstbenennungen ab", async () => {
    const store = naechsterStore("wr4-inject");
    const verz = await mkdtemp(path.join(tmpdir(), "centric-w05-wr4-inj-"));
    try {
      const traeger = { id: "t-inj-1", personId: "op-inj-1", zugangKennung: "z-inj-1", faktorKennung: "f-inj-1" };

      // 1. In CENTRIC_DATEN eingeschleuste VP ohne vp-hinterlegt im externen Vorgangsbuch -> darf keinen Fall öffnen!
      const fakeVpId = "vp-deadbeefcafebabe";
      await store.setJSON("betreiber-wr4:register", {
        v: 1,
        eintraege: [{
          id: fakeVpId,
          personId: "vp-injected",
          zugangKennung: "vp-inj-z",
          faktorId: "vp-inj-f",
          verifikationsArt: "persoenlich",
          hinterlegtVon: "angreifer",
          hinterlegtAm: new Date(T0).toISOString(),
          wirksamAbMs: T0,
          status: "aktiv",
        }],
      });
      expect((await WR4.wr4FallEroeffnen({ store, traeger, ms: T0 + 10_000, env: envWr4An(), verz })).ok).toBe(false);

      // 2. Echte VP anlegen, dann in CENTRIC_DATEN a) verifikationsArt von hardware_token -> rueckruf ändern, b) hinterlegtVon = personId setzen
      await store.setJSON("betreiber-wr4:register", { v: 1, eintraege: [] });
      const echt = await WR4.wr4VertrauenspersonHinterlegen({
        store,
        personId: "vp-echt-buch",
        zugangKennung: "vp-echt-z",
        faktorId: "vp-echt-f",
        verifikationsArt: "hardware_token",
        hinterlegtVon: "admin-buch",
        traeger,
        ms: T0,
        env: envWr4An(),
        verz,
      });
      expect(echt.ok).toBe(true);
      const fall = await WR4.wr4FallEroeffnen({ store, traeger, ms: T0 + 10_000, env: envWr4An(), verz });
      expect(fall.ok).toBe(true);

      const regOrig = await store.get("betreiber-wr4:register", { type: "json" });

      // a) Verfahren im Store auf anderes gültiges Verfahren umgebogen (widerspricht vp-hinterlegt im HMAC-Buch!)
      await store.setJSON("betreiber-wr4:register", {
        v: 1,
        eintraege: regOrig.eintraege.map((e) => ({ ...e, verifikationsArt: "rueckruf" })),
      });
      expect((await WR4.wr4FallFreigeben({
        store,
        fallId: fall.fallId,
        vpId: echt.id,
        bestaetigung: { zugangKennung: "vp-echt-z", faktorId: "vp-echt-f", verfahren: "rueckruf", aktenzeichen: "AZ-DOWN" },
        ms: T0 + 15_000,
        env: envWr4An(),
        verz,
      })).ok).toBe(false);

      // b) hinterlegtVon im Store auf personId manipuliert (Selbstbenennung)
      await store.setJSON("betreiber-wr4:register", {
        v: 1,
        eintraege: regOrig.eintraege.map((e) => ({ ...e, hinterlegtVon: e.personId })),
      });
      expect((await WR4.wr4FallFreigeben({
        store,
        fallId: fall.fallId,
        vpId: echt.id,
        bestaetigung: { zugangKennung: "vp-echt-z", faktorId: "vp-echt-f", verfahren: "hardware_token", aktenzeichen: "AZ-SELF" },
        ms: T0 + 15_000,
        env: envWr4An(),
        verz,
      })).ok).toBe(false);
    } finally {
      await rm(verz, { recursive: true, force: true });
    }
  });

  it("betreiber-wr4.mjs fall-eroeffnen lehnt ersetzte und abgelaufene Betreibercodes fail-closed ohne Bucheintrag ab", async () => {
    const cliDaten = await mkdtemp(path.join(tmpdir(), "centric-w05-cli-daten-"));
    const cliZustand = await mkdtemp(path.join(tmpdir(), "centric-w05-cli-zustand-"));
    await chmod(cliDaten, 0o700);
    await chmod(cliZustand, 0o700);
    const prevDaten = process.env.CENTRIC_DATEN;
    const prevZustand = process.env.CENTRIC_ZUSTAND;
    try {
      process.env.CENTRIC_DATEN = cliDaten;
      process.env.CENTRIC_ZUSTAND = cliZustand;
      const cliStore = getStore({ name: "centric", consistency: "strong" });

      const codeErsetzt = synth("W05", "CLI", "ERSETZT", "01");
      const codeAbgel = synth("W05", "CLI", "ABGEL", "02");
      await K.kontoSchreiben(cliStore, C.ablageSchluessel(codeErsetzt), {
        name: "Betreiber Ersetzt",
        bestand: "raum-cli",
        rolle: "betreiber",
        ersetztDurch: "neuer-schluessel",
        person: null,
        betrieb: 0,
        mandantId: null,
        angelegt: "2026-01-01T00:00:00.000Z",
      });
      await K.kontoSchreiben(cliStore, C.ablageSchluessel(codeAbgel), {
        name: "Betreiber Abgelaufen",
        bestand: "raum-cli",
        rolle: "betreiber",
        laeuftAb: "2020-01-01",
        person: null,
        betrieb: 0,
        mandantId: null,
        angelegt: "2019-01-01T00:00:00.000Z",
      });
      await WR4.wr4VertrauenspersonHinterlegen({
        store: cliStore,
        personId: "vp-cli-aktiv",
        zugangKennung: synth("vp", "cli", "z"),
        faktorId: synth("vp", "cli", "f"),
        verifikationsArt: "persoenlich",
        hinterlegtVon: "admin-cli",
        ms: T0,
        env: envWr4An(),
        verz: cliZustand,
      });

      const buchVor = await WR4.wr4BuchLesen({ verz: cliZustand });
      expect(buchVor.ok).toBe(true);

      for (const badCode of [codeErsetzt, codeAbgel]) {
        const res = spawnSync(process.execPath, [WR4_CLI, "fall-eroeffnen", "--stdin"], {
          cwd: WURZEL,
          input: `${badCode}\n`,
          encoding: "utf8",
          env: {
            PATH: process.env.PATH,
            NODE_ENV: "test",
            CENTRIC_DATEN: cliDaten,
            CENTRIC_ZUSTAND: cliZustand,
            CENTRIC_ABLAGE: "dateien",
            CENTRIC_PFEFFER: PFEFFER,
            CENTRIC_BETREIBER_WR4_FREIGABE: "1",
          },
        });
        expect(res.status, badCode).toBe(1);
        expect(res.stderr).toContain("Kein gültiger Betreibercode");
        expect(res.stderr).not.toContain(badCode);
      }

      const buchNach = await WR4.wr4BuchLesen({ verz: cliZustand });
      expect(buchNach.ok).toBe(true);
      expect(buchNach.eintraege).toHaveLength(buchVor.eintraege.length);

      // Auch im CLI --dry-run wird Klartext-Betreibercode gegen seinen ablageSchluessel als Vier-Augen-Verstoß erkannt
      const rawSelfCode = synth("W05", "CLI", "DRY", "SELF");
      const drySelf = spawnSync(process.execPath, [
        WR4_CLI,
        "vertrauensperson-setzen",
        "--dry-run",
        "--stdin",
        "--person", "vp-dry-self",
        "--verfahren", "persoenlich",
        "--hinterlegt-von", "admin-cli",
        "--traeger-person", "op-dry-self",
        "--traeger-zugang", C.ablageSchluessel(rawSelfCode),
      ], {
        cwd: WURZEL,
        input: `${rawSelfCode}\n${synth("vp", "dry", "fak")}\n`,
        encoding: "utf8",
        env: {
          PATH: process.env.PATH,
          NODE_ENV: "test",
          CENTRIC_DATEN: cliDaten,
          CENTRIC_ZUSTAND: cliZustand,
          CENTRIC_ABLAGE: "dateien",
          CENTRIC_PFEFFER: PFEFFER,
          CENTRIC_BETREIBER_WR4_FREIGABE: "1",
        },
      });
      expect(drySelf.status).toBe(1);
      expect(drySelf.stderr).toContain("Vier-Augen-Verstoß");
      expect(drySelf.stderr).not.toContain(rawSelfCode);
    } finally {
      process.env.CENTRIC_DATEN = prevDaten;
      process.env.CENTRIC_ZUSTAND = prevZustand;
      await rm(cliDaten, { recursive: true, force: true });
      await rm(cliZustand, { recursive: true, force: true });
    }
  });
});
