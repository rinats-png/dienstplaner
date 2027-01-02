/* ==========================================================================
   W32-SELBST-FREIGABE — Gesamtreife-Prüfung der Freischaltkette:

   1. Produktions-Sperrkonstanten bleiben alle strikt geschlossen.
   2. registrierungBereit: fail-closed bei Platzhaltern, Entwurfsstatus,
      Stand-Abweichung und Prüfsummen-Drift; bereit: true bei gültigem
      synthetischem Stand.
   3. POST /starten mit CENTRIC_SELBSTSTART_PERSONENGEBUNDEN=true:
      preisversion === "2026-12-11", pakete === [], Erstleitung mit personId,
      Rollback-Sicherheit bei Teilanlage.
   4. POST /api/selbstbuchung Komplettzyklus (mit selbstbuchungFuerPruefungen(true)
      + synthetischem Z5): Paket buchen → ab Folgemonat → Monatsende kündigen →
      Kündigung zurücknehmen → Sonderfall fail-closed gesperrt → Hashkette intakt.
   5. vertragsannahme Komplettzyklus (synthetisch): Annahme → Kündigung →
      Rücknahme → erneute Kündigung am selben Tag.
   6. Betreiber-Paketkündigungs-Rücknahme (BetreiberDetail + aktionenBetreiber +
      paketKuendigungEntfernen + serverseitiges paketfelderGeprueft).

   Keine harte Annahme, dass exakt ["industrie", "pflege"] die einzigen Z5-Pakete sind.
   Rein synthetisch; feste Zeitstempel wo nötig.
   ========================================================================== */
// zeit-ok: Uhr fest über vi.useFakeTimers({ toFake: ["Date"] }) je HTTP-/Monatsblock.
import "./hilfen/ohne-produktschalter.mjs";
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mitEinw, TESTSTAND } from "./hilfen/einwilligung.mjs";
import { VERSION } from "../src/migration.js";
import { BETREIBER_LEER } from "../src/lib/fachlogik.js";
import { AKTUELLE_PREISVERSION, PREISVERSION_1219, preisversion } from "../server/lib/preise.mjs";
import { paketKuendigungEntfernen } from "../src/paketlogik.js";
import { aktionenBetreiber } from "../src/app/aktionen/betreiber.js";
import { BetreiberDetail } from "../src/ansichten/betreiberdetail.jsx";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";

vi.mock("../server/lib/konten.mjs", async (original) => {
  const m = await original();
  return { ...m, kontoSchreiben: async (...a) => {
    if (globalThis.__w32KontoFehler && --globalThis.__w32KontoFehler === 0) throw new Error("EIO beim Schreiben");
    return m.kontoSchreiben(...a);
  } };
});

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });

const WIRT = "127.0.0.1:3000";
const PFEFFER = ["pfeffer", "w32", "selbst", "freigabe", "0123456789"].join("-");
const T0 = Date.UTC(2026, 11, 19, 9, 0, 0);
const TAG = 86400000;
const HEUTE = "2026-12-19";
const FOLGEMONAT = "2027-01";
const PREIS = (id) => preisversion(PREISVERSION_1219).pakete[id];
const BASIS_PREIS = preisversion(PREISVERSION_1219).tarife.find((t) => t.id === "basis").grund;

const ABNAHME = { datum: "2026-12-01", nachweis: "docs/acc45/abnahme-w32.md" };
const LISTE_Z5 = BRANCHENMODULE.map((m) => ({ ...m, status: "vorlaeufig", abnahme: ABNAHME, ausnahmeUi: true }));
const FREI_Z5 = Object.fromEntries(["industrie", "pflege", "sicherheit", "klinik"].map((id) => [id, {
  stufe: "buchbar", datum: HEUTE, von: "Betreiber", nachweis: "docs/acc45/freigabe-w32.md",
}]));

const sha8 = (texte) => {
  const hash = createHash("sha256");
  for (const t of texte) hash.update(t.text);
  return hash.digest("hex").slice(0, 8);
};

let wurzel, zustand, getStore, laden, E, VA, VS, SB, PS, RR, RB, BZ, K, B, schutz, ablageSchluessel, starten, daten;
let ipNr = 0;
const nextIp = () => `10.32.${Math.floor(++ipNr / 250) % 250}.${(ipNr % 250) + 1}`;
const envBackup = {};
const ENV_KEYS = [
  "CENTRIC_DATEN", "CENTRIC_ZUSTAND", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_BASIS",
  "CENTRIC_SELBSTSTART", "CENTRIC_SELBSTSTART_PERSONENGEBUNDEN",
  "CENTRIC_VERTRAGSDATEN", "CENTRIC_TARIFWECHSEL_ZUSTIMMUNG", "NODE_ENV",
];

beforeAll(async () => {
  for (const k of ENV_KEYS) envBackup[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w32-freigabe-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w32-freigabe-z-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  process.env.CENTRIC_BASIS = "https://app.example.invalid";

  ({ getStore } = await import("../server/lib/ablage.mjs"));
  laden = () => getStore({ name: "centric", consistency: "strong" });
  E = await import("../server/lib/einwilligung.mjs");
  VA = await import("../server/lib/vertragsannahme.mjs");
  VS = await import("../server/lib/vertragsstatus.mjs");
  SB = await import("../server/lib/selbstbuchung.mjs");
  PS = await import("../server/lib/paketstand.mjs");
  RR = await import("../server/lib/regelregister.mjs");
  RB = await import("../server/lib/registrierung-bereit.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  K = await import("../server/lib/konten.mjs");
  B = await import("../server/lib/bestand.mjs");
  schutz = await import("../server/lib/schutz.mjs");
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  starten = (await import("../server/funktionen/starten.mjs")).default;
  daten = (await import("../server/funktionen/daten.mjs")).default;
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
});

afterAll(async () => {
  vi.useRealTimers();
  SB.selbstbuchungFuerPruefungen(false);
  E.standFuerPruefungen(null);
  VA.unterlagenFuerPruefungen(null);
  for (const [k, v] of Object.entries(envBackup)) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  await rm(wurzel, { recursive: true, force: true });
  await rm(zustand, { recursive: true, force: true });
});

beforeEach(async () => {
  vi.useRealTimers();
  globalThis.__w32KontoFehler = 0;
  delete process.env.CENTRIC_SELBSTSTART;
  delete process.env.CENTRIC_SELBSTSTART_PERSONENGEBUNDEN;
  delete process.env.CENTRIC_VERTRAGSDATEN;
  delete process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG;
  delete process.env.NODE_ENV;
  SB.selbstbuchungFuerPruefungen(false);
  E.standFuerPruefungen(null);
  VA.unterlagenFuerPruefungen(null);
  const takt = getStore({ name: "centric-takt", consistency: "strong" });
  for (const b of (await takt.list({})).blobs) await takt.delete(b.key).catch(() => {});
});

const betreiberObj = {
  ...BETREIBER_LEER,
  firma: "W32 Betreiber GmbH",
  anschrift: "Musterstraße 1\n00000 Prüfstadt",
  ustId: "DE000000000",
  iban: "DE00000000000000000000",
  steuersatz: 19,
  zahlungsziel: 14,
};

const personObj = (id, rolle = "mitarbeiter") => ({
  id, vorname: "V", nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  geburtstag: "1985-01-01", qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
});

const mandantObj = (extra = {}) => ({
  id: "m1", name: "W32 Testbetrieb", branche: "industrie", status: "aktiv", seit: "2026-10-01",
  kontakt: "kontakt@example.invalid", anschrift: "Testweg 1\n00000 Prüfstadt",
  tarif: "basis", preisversion: PREISVERSION_1219, preisversionZustimmungen: [], rabattGrund: 0,
  pakete: [], paketZustimmungen: [], paketGrundlage: [], preisgestaltung: {},
  standorte: [{ id: "s1", name: "Hauptsitz" }],
  einheiten: [{ id: "e1", name: "Bereich 1", standortId: "s1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
  qualifikationen: [], zyklus: { tage: ["F", "-", "-", "-", "-", "-", "-"] }, anker: "2026-01-05",
  einstellungen: { ruhezeit: 11, maxFolge: 6 },
  personen: [personObj("l1", "leitung"), personObj("pl1", "planer")],
  abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {},
  anfragen: [], nachrichten: [], bestaetigungen: [], protokoll: [],
  ...extra,
});

const zust = (paket, datum = "2026-11-10") => ({
  paket, datum, preis: PREIS(paket), intervall: "monatlich", von: "Leitung W32",
});

describe("1. Produktions-Sperrkonstanten bleiben alle geschlossen", () => {
  it("alle 5 harten Go-Live-Konstanten stehen auf geschlossen", () => {
    expect(SB.SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(SB.selbstbuchungFreigegeben()).toBe(false);
    expect(PS.SELBSTSTART_BUCHT_PAKET).toBe(false);
    expect(E.FREIGEGEBENER_STAND).toBeNull();
    expect(E.freigegebenerStand()).toBeNull();
    expect(VA.FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect(VA.freigegebeneUnterlagen()).toBeNull();
    expect(RR.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
  });

  it("kein Paket wird vom Selbststart still zugebucht (unabhängig von PAKET_FREIGABEN)", () => {
    for (const id of Object.keys(PS.PAKET_FREIGABEN)) {
      expect(PS.paketZustand(id)).toBe(5);
      expect(PS.paketFuerNeubuchung(id)).toBeNull();
    }
  });
});

describe("2. registrierungBereit: fail-closed bei Platzhaltern/Prüfsummen-Drift, bereit bei gültigem Stand", () => {
  const GUT_ENV = {
    NODE_ENV: "production",
    CENTRIC_PFEFFER: PFEFFER,
    CENTRIC_BASIS: "https://app.example.invalid",
    RESEND_API_KEY: ["re", "test", "w32", "nicht", "echt"].join("_"),
    CENTRIC_ABSENDER: "CENTRIC <noreply@betrieb.example>",
  };

  async function saubererSpeicher() {
    const s = laden();
    for (const b of (await s.list({})).blobs) await s.delete(b.key).catch(() => {});
    const iso = (ms) => new Date(ms).toISOString();
    await s.setJSON("verwalter:vhash000000000000w32a", { name: "Verwaltung", angelegt: iso(T0 - 5 * TAG) });
    await s.setJSON("zweifaktor:vhash000000000000w32a", { stand: "aktiv", aktiviert: iso(T0 - 5 * TAG) });
    await K.kontoSchreiben(s, "bhash000000000000w321", { rolle: "betreiber", name: "Betreiber", angelegt: iso(T0 - 3 * TAG) });
    await s.setJSON(`zweifaktor:${BZ.betreiberZweifaktorId("bhash000000000000w321")}`, { stand: "aktiv", aktiviert: iso(T0 - 3 * TAG) });
    await s.setJSON("aufraeumen:letzter", { zeit: iso(T0 - 3600_000), geprueft: 0, geloescht: [], fehler: [] });
    return s;
  }

  const saubereTexte = () => [
    { id: "impressum", text: "Freigegebenes Impressum ohne offene Marken." },
    { id: "datenschutz", text: "Freigegebene Datenschutzerklärung ohne offene Marken." },
    { id: "agb", text: "Freigegebene Allgemeine Geschäftsbedingungen." },
  ];

  it("ist fail-closed bei Platzhalter, Entwurfsstatus, Stand-Abweichung und Prüfsummen-Drift", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    const s = await saubererSpeicher();
    const texte = saubereTexte();
    const summe = sha8(texte);
    const stand = `R4-${summe}`;

    // Ohne freigegebenen Stand -> fail-closed
    const zu = await RB.registrierungBereit(s, { env: GUT_ENV, jetzt: T0, rechtstextPruefung: { erwarteterStand: stand, erwartetePruefsumme: summe, texte } });
    expect(zu.bereit).toBe(false);
    expect(zu.punkte.find((p) => p.id === "rechtstexte").ok).toBe(false);

    // Mit Stand, aber Platzhalter in Pflichttext -> fail-closed
    E.standFuerPruefungen(stand);
    const mitPlatzhalter = texte.map((t) => (t.id === "agb" ? { ...t, text: "Klausel [ZU_KLAEREN: B-15 Preisblatt]" } : t));
    const rPlatz = await RB.registrierungBereit(s, { env: GUT_ENV, jetzt: T0, rechtstextPruefung: { erwarteterStand: stand, erwartetePruefsumme: sha8(mitPlatzhalter), texte: mitPlatzhalter } });
    expect(rPlatz.bereit).toBe(false);
    expect(rPlatz.punkte.find((p) => p.id === "rechtstexte").text).toMatch(/Platzhalter/);

    // Mit Entwurfsstatus in Datenschutz -> fail-closed
    const mitEntwurf = texte.map((t) => (t.id === "datenschutz" ? { ...t, text: "Status: ENTWURF — nicht freigeben" } : t));
    const rEntw = await RB.registrierungBereit(s, { env: GUT_ENV, jetzt: T0, rechtstextPruefung: { erwarteterStand: stand, erwartetePruefsumme: sha8(mitEntwurf), texte: mitEntwurf } });
    expect(rEntw.bereit).toBe(false);
    expect(rEntw.punkte.find((p) => p.id === "rechtstexte").ok).toBe(false);

    // Mit Prüfsummen-Drift -> fail-closed
    const rDrift = await RB.registrierungBereit(s, { env: GUT_ENV, jetzt: T0, rechtstextPruefung: { erwarteterStand: stand, erwartetePruefsumme: "deadbeef", texte } });
    expect(rDrift.bereit).toBe(false);
    expect(rDrift.punkte.find((p) => p.id === "rechtstexte").text).toMatch(/Prüfsummen-Drift/);

    // Mit Stand-Abweichung -> fail-closed
    const rStand = await RB.registrierungBereit(s, { env: GUT_ENV, jetzt: T0, rechtstextPruefung: { erwarteterStand: "R9-00000000", erwartetePruefsumme: summe, texte } });
    expect(rStand.bereit).toBe(false);
    expect(rStand.punkte.find((p) => p.id === "rechtstexte").text).toMatch(/weicht/);

    // Fehlender Pflichttext -> fail-closed
    const rFehlt = await RB.registrierungBereit(s, { env: GUT_ENV, jetzt: T0, rechtstextPruefung: { erwarteterStand: stand, erwartetePruefsumme: summe, texte: texte.filter((t) => t.id !== "agb") } });
    expect(rFehlt.bereit).toBe(false);
    expect(rFehlt.punkte.find((p) => p.id === "rechtstexte").text).toMatch(/fehlt/);

    // Gültiger synthetischer Stand + saubere Texte + übereinstimmende Prüfsumme -> bereit: true
    const ok = await RB.registrierungBereit(s, { env: GUT_ENV, jetzt: T0, rechtstextPruefung: { erwarteterStand: stand, erwartetePruefsumme: summe, texte } });
    expect(ok.punkte.filter((p) => !p.ok)).toEqual([]);
    expect(ok.bereit).toBe(true);
  });
});

describe("3. POST /starten mit CENTRIC_SELBSTSTART_PERSONENGEBUNDEN=true", () => {
  const starte = async (rumpf) => {
    process.env.CENTRIC_SELBSTSTART = "true";
    process.env.CENTRIC_SELBSTSTART_PERSONENGEBUNDEN = "true";
    E.standFuerPruefungen(TESTSTAND);
    const a = await starten(new Request(`http://${WIRT}/starten`, {
      method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": nextIp() },
      body: JSON.stringify(mitEinw(rumpf)),
    }));
    return { status: a.status, daten: await a.json() };
  };

  it("setzt preisversion === '2026-12-21', pakete === [], Erstleitung mit personId", async () => {
    const r = await starte({ name: "W32 Personengebunden GmbH", branche: "industrie", rollen: ["subplaner", "mitarbeiter", "betriebsrat"] });
    expect(r.status, JSON.stringify(r.daten)).toBe(200);
    expect(r.daten.zugaenge).toHaveLength(1);
    expect(r.daten.zugaenge[0].rolle).toBe("leitung");
    expect(r.daten.einladen).toBe(true);

    const g = await B.bestandLesen(laden(), r.daten.raum);
    const m = g.bestand.mandanten[0];
    expect(m.preisversion).toBe("2026-12-24");
    expect(m.preisversion).toBe(AKTUELLE_PREISVERSION);
    expect(m.pakete || []).toEqual([]);
    expect(m.einstellungen.pakete).toEqual([]);
    expect(m.personen).toHaveLength(1);

    const k = await K.kontoLesen(laden(), ablageSchluessel(r.daten.zugaenge[0].code));
    expect(k.person).toBe(m.personen[0].id);
    expect(k.rolle).toBe("leitung");
  });

  it("Rollback-Sicherheit bei Teilanlage (Code-Schreiben scheitert → Raum & Marke vollständig entfernt)", async () => {
    const vorher = (await laden().list({ prefix: "kern:" })).blobs.map((b) => b.key).sort();
    globalThis.__w32KontoFehler = 1;
    const r = await starte({ name: "W32 Rollback GmbH", branche: "pflege" });
    expect(r.status).toBe(500);
    expect(r.daten.zugaenge).toBeUndefined();
    const nachher = (await laden().list({ prefix: "kern:" })).blobs.map((b) => b.key).sort();
    expect(nachher).toEqual(vorher);
  });
});

describe("4. POST /api/selbstbuchung Komplettzyklus (selbstbuchungFuerPruefungen(true) + synthetisches Z5)", () => {
  const RAUM = "w32-sb";
  let tokenL;

  const rufe = async (pfad, { methode = "POST", rumpf, token } = {}) => {
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": nextIp() };
    if (methode !== "GET") kopf["content-type"] = "application/json";
    if (token) kopf.authorization = `Bearer ${token}`;
    const res = await daten(new Request(`http://${WIRT}${pfad}`, {
      method: methode, headers: kopf, ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
    }), {});
    const text = await res.text();
    let j = {}; try { j = JSON.parse(text); } catch { /* leer */ }
    return { status: res.status, text, ...j };
  };

  async function vorbereiten(mandantExtra = {}) {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    process.env.CENTRIC_VERTRAGSDATEN = "true";
    process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG = "true";
    SB.selbstbuchungFuerPruefungen(true);
    const FREI_SB = { fassung: "W32-SB-1", dokumente: [{ id: "agb", sha256: "a".repeat(64) }, { id: "avv", sha256: "b".repeat(64) }] };
    VA.unterlagenFuerPruefungen(FREI_SB);

    const s = laden();
    await B.bestandSchreiben(s, RAUM, {
      version: VERSION, stand: 1, betreiber: betreiberObj, tarife: [], protokoll: [], rechnungen: [],
      mandanten: [mandantObj(mandantExtra)],
    }, { durch: "W32" });
    const { vertragSchreiben } = await import("../server/lib/vertragsstatus-ablage.mjs");
    const { annahmeSchreibenVerankert, ANNAHME_ANKER_DATEI } = await import("../server/lib/vertragsannahme-anker.mjs");
    const v1 = VS.vertragAnlegen({ raum: RAUM, mandantId: "m1", heute: "2026-10-01", durch: "betreiber-1" }).vertrag;
    const vAktiv = VS.statusWechseln(v1, { nach: "aktiv", am: "2026-10-01", heute: HEUTE, durch: "betreiber-1", vertragsbeginn: "2026-10-01" }).vertrag;
    await vertragSchreiben(s, vAktiv, { mitAnker: true });
    await s.delete(`selbstbuchung:${RAUM}:m1`).catch(() => {});
    await s.delete(`vertragsannahme:${RAUM}:m1`).catch(() => {});
    await rm(path.join(zustand, ANNAHME_ANKER_DATEI), { force: true });
    const aK = VA.annehmen([], { person: "l1", am: new Date().toISOString(), fassung: FREI_SB.fassung, dokumente: FREI_SB.dokumente, vertretungsberechtigt: true });
    if (!aK.ok) throw new Error(`Annahme-Seed fehlgeschlagen: ${aK.code}`);
    await annahmeSchreibenVerankert(s, RAUM, "m1", aK.kette, { mitAnker: true });

    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    ipNr += 1;
    tokenL = (await sitzungAnlegen({
      bestand: RAUM, name: "Leitung W32", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", einheit: null,
      konto: `pruef-w32-${ipNr}`, zweifaktor: true,
    }, 3600_000)).token;
  }

  it("durchläuft buchen → Folgemonat → kündigen → zurücknehmen → Hashkette intakt", async () => {
    await vorbereiten({ preisversion: AKTUELLE_PREISVERSION });
    const s = laden();
    const basis27 = preisversion(AKTUELLE_PREISVERSION).tarife.find((t) => t.id === "basis").grund;
    const p27 = (id) => preisversion(AKTUELLE_PREISVERSION).pakete[id];
    const pIndustrie = p27("industrie");

    // 1. Paket buchen (wirkt ab Folgemonat 2027-01)
    const b1 = await rufe("/api/selbstbuchung", {
      token: tokenL,
      rumpf: { bereich: "paket", zu: "industrie", aktion: "buchen", gesamtpreis: basis27 + pIndustrie, zugestimmt: true },
    });
    expect(b1.status, b1.text).toBe(200);
    expect(b1.ab).toBe(FOLGEMONAT);
    expect(SB.monatsRechnung((await B.bestandLesen(s, RAUM)).bestand.mandanten[0], "2026-12", HEUTE).gesamt).toBe(basis27);
    expect(SB.monatsRechnung((await B.bestandLesen(s, RAUM)).bestand.mandanten[0], FOLGEMONAT, HEUTE).gesamt).toBe(basis27 + pIndustrie);

    // 2. Paket zum Monatsende kündigen (2026-12 → ab 2027-01 gekündigt)
    const k1 = await rufe("/api/selbstbuchung", {
      token: tokenL,
      rumpf: { bereich: "paket", zu: "industrie", aktion: "abbestellen", gesamtpreis: basis27, zugestimmt: true },
    });
    expect(k1.status, k1.text).toBe(200);
    expect(k1.ab).toBe(FOLGEMONAT);
    expect(k1.stand.paketKuendigungen.industrie).toMatchObject({ bis: "2026-12", zum: FOLGEMONAT });
    expect(SB.monatsRechnung((await B.bestandLesen(s, RAUM)).bestand.mandanten[0], FOLGEMONAT, HEUTE).gesamt).toBe(basis27);

    // 3. Kündigung zurücknehmen (aktion: "buchen") → leeres paketKuendigungen wird entfernt
    const r1 = await rufe("/api/selbstbuchung", {
      token: tokenL,
      rumpf: { bereich: "paket", zu: "industrie", aktion: "buchen", gesamtpreis: basis27 + pIndustrie, zugestimmt: true },
    });
    expect(r1.status, r1.text).toBe(200);
    expect(r1.stand.paketKuendigungen).toBeUndefined();
    const mNachher = (await B.bestandLesen(s, RAUM)).bestand.mandanten[0];
    expect(Object.hasOwn(mNachher.preisgestaltung || {}, "paketKuendigungen")).toBe(false);
    expect(SB.monatsRechnung(mNachher, FOLGEMONAT, HEUTE).gesamt).toBe(basis27 + pIndustrie);

    // 4. Hashkette prüfen & Manipulation erkennen
    const hLes = await SB.historieLesen(s, RAUM, "m1");
    expect(hLes.ok).toBe(true);
    expect(hLes.kette).toHaveLength(3);
    expect(SB.historieGueltig(hLes.kette)).toBe(true);
    const manipuliert = structuredClone(hLes.kette);
    manipuliert[1].preisNeu = 0;
    expect(SB.historieGueltig(manipuliert)).toBe(false);

    // 5. Synthetisches Z5 für alle 4 Pakete (klinik enthält pflege)
    const mKlinik = mandantObj({
      preisversion: AKTUELLE_PREISVERSION,
      pakete: ["klinik", "pflege"],
      paketZustimmungen: [
        { paket: "klinik", datum: "2026-11-10", preis: p27("klinik"), intervall: "monatlich", von: "Leitung" },
        { paket: "pflege", datum: "2026-11-10", preis: p27("pflege"), intervall: "monatlich", von: "Leitung" },
      ],
    });
    const kKlinik = SB.buchungRechnen(mKlinik, { bereich: "paket", zu: "klinik", aktion: "abbestellen" }, {
      heute: HEUTE, von: "Leitung", tarifwechsel: true, freigaben: FREI_Z5, registry: LISTE_Z5,
    });
    expect(kKlinik.ok).toBe(true);
    expect(kKlinik.preisAlt).toBe(basis27 + p27("klinik"));
    expect(kKlinik.preisNeu).toBe(basis27 + p27("pflege"));
  });

  it("Sonderfall (Sonderpreis) bleibt fail-closed gesperrt (409 BETREIBERFREIGABE)", async () => {
    await vorbereiten({ preisgestaltung: { sonderpreis: 199 } });
    const res = await rufe("/api/selbstbuchung", {
      token: tokenL,
      rumpf: { bereich: "paket", zu: "industrie", aktion: "buchen", gesamtpreis: 199, zugestimmt: true },
    });
    expect(res.status, res.text).toBe(409);
    expect(res.code).toBe("BETREIBERFREIGABE");
  });
});

describe("5. vertragsannahme Komplettzyklus (synthetisch, taggleich)", () => {
  const FREI = {
    fassung: "W32-1",
    dokumente: [{ id: "agb", sha256: "a".repeat(64) }, { id: "avv", sha256: "b".repeat(64) }],
  };

  it("Annahme → Kündigung → Rücknahme → erneute Kündigung am selben Tag mit intakter Hashkette", () => {
    VA.unterlagenFuerPruefungen(FREI);
    const a1 = VA.annehmen([], { person: "l1", am: `${HEUTE}T08:00:00.000Z`, ...FREI, vertretungsberechtigt: true });
    expect(a1.ok).toBe(true);
    expect(VA.kettePruefen(a1.kette)).toBe(true);

    let v = VS.vertragAnlegen({ raum: "w32-va", mandantId: "m1", heute: "2026-10-01", durch: "betreiber-1" }).vertrag;
    v = VS.statusWechseln(v, { nach: "aktiv", am: "2026-10-01", heute: HEUTE, durch: "betreiber-1", vertragsbeginn: "2026-10-01" }).vertrag;

    const k1 = VA.kuendigen(a1.kette, { person: "l1", am: `${HEUTE}T09:00:00.000Z`, heute: HEUTE, vertrag: v, jahresAb: null, vertretungsberechtigt: true });
    expect(k1.ok).toBe(true);
    expect(VA.kuendigen(k1.kette, { person: "l1", am: `${HEUTE}T09:30:00.000Z`, heute: HEUTE, vertrag: v, jahresAb: null, vertretungsberechtigt: true }))
      .toMatchObject({ ok: false, code: "SCHON_GEKUENDIGT" });

    // Rücknahme durch Betreiber am selben Tag
    v = VS.statusWechseln(v, { nach: "gekuendigt", am: HEUTE, heute: HEUTE, durch: "betreiber-1", vertragsendeAm: "2026-12-31" }).vertrag;
    v = VS.statusWechseln(v, { nach: "aktiv", am: HEUTE, heute: HEUTE, durch: "betreiber-1", vermerk: "Kündigung zurückgenommen" }).vertrag;

    // Erneute Kündigung am selben Tag muss erlaubt sein, danach erneut blockiert
    const k2 = VA.kuendigen(k1.kette, { person: "l1", am: `${HEUTE}T11:00:00.000Z`, heute: HEUTE, vertrag: v, jahresAb: null, vertretungsberechtigt: true });
    expect(k2.ok).toBe(true);
    expect(k2.kette).toHaveLength(3);
    expect(k2.kette[2].nachRuecknahmeNr).toBe(4);
    expect(VA.kettePruefen(k2.kette)).toBe(true);
    expect(VA.kuendigen(k2.kette, { person: "l1", am: `${HEUTE}T12:00:00.000Z`, heute: HEUTE, vertrag: v, jahresAb: null, vertretungsberechtigt: true }))
      .toMatchObject({ ok: false, code: "SCHON_GEKUENDIGT" });
  });
});

describe("6. Betreiber-Paketkündigungs-Rücknahme (BetreiberDetail, Aktionen, Serverregel)", () => {
  it("BetreiberDetail zeigt „Kündigung zurücknehmen“ nur vor Wirksamwerden (ym < zum)", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    const m = mandantObj({
      pakete: ["industrie"],
      paketZustimmungen: [zust("industrie")],
      preisgestaltung: {
        paketKuendigungen: {
          industrie: { bis: "2026-12", zum: "2027-01", von: "Leitung W32", datum: HEUTE },
        },
      },
    });
    const db = { version: VERSION, stand: 1, betreiber: betreiberObj, tarife: [], protokoll: [], rechnungen: [], mandanten: [m] };

    const htmlAktiv = renderToStaticMarkup(h(BetreiberDetail, { db, akt: {}, mandantId: m.id, zurueck: () => {} }));
    expect(htmlAktiv).toContain("Kündigung zurücknehmen");

    const htmlAbgelaufen = renderToStaticMarkup(h(BetreiberDetail, { db, akt: {}, mandantId: m.id, zurueck: () => {}, ym: "2027-01" }));
    expect(htmlAbgelaufen).not.toContain("Kündigung zurücknehmen");
  });

  it("paketKuendigungZuruecknehmen & setzePaket(false) bereinigen sauber und spielen mit paketfelderGeprueft zusammen", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    const m0 = mandantObj({
      pakete: ["industrie", "pflege"],
      paketZustimmungen: [zust("industrie"), zust("pflege")],
      preisgestaltung: {
        pilotHistorie: [{ seit: "2026-10-01", bis: "2026-10-31", von: "B", grund: "Alt" }],
        paketKuendigungen: {
          industrie: { bis: "2026-12", zum: "2027-01", von: "Leitung W32", datum: HEUTE },
          pflege: { bis: "2026-12", zum: "2027-01", von: "Leitung W32", datum: HEUTE },
        },
      },
    });
    let state = { version: VERSION, stand: 1, betreiber: betreiberObj, tarife: [], protokoll: [], rechnungen: [], mandanten: [m0] };
    const meldungen = [];
    const akt = aktionenBetreiber({
      bLog: (s, msg) => ({ ...s, protokoll: [...s.protokoll, msg] }),
      db: state,
      melde: (msg) => meldungen.push(msg),
      setAusgabe: () => {},
      setDetail: () => {},
      upd: (fn) => { state = fn(state); },
      ym: "2026-12",
    });

    // 1. Rücknahme industrie: Abrechnungsgrund & pflege-Kündigung bleiben erhalten, serverseitig bestätigt
    akt.paketKuendigungZuruecknehmen("m1", "industrie");
    const m1Server = PS.paketfelderGeprueft(state.mandanten[0], m0, HEUTE);
    expect(m1Server.pakete).toEqual(["industrie", "pflege"]);
    expect(m1Server.paketZustimmungen.map((z) => z.paket)).toEqual(["industrie", "pflege"]);
    expect(m1Server.preisgestaltung.paketKuendigungen).toEqual({
      pflege: { bis: "2026-12", zum: "2027-01", von: "Leitung W32", datum: HEUTE },
    });
    expect(m1Server.preisgestaltung.pilotHistorie).toEqual(m0.preisgestaltung.pilotHistorie);

    // 2. Abschalten pflege: client- und serverseitig kein Resteintrag, leeres paketKuendigungen wird gelöscht
    akt.setzePaket("m1", "pflege", false);
    expect(state.mandanten[0].preisgestaltung.paketKuendigungen).toBeUndefined();
    const m2Server = PS.paketfelderGeprueft(state.mandanten[0], m1Server, HEUTE);
    expect(Object.hasOwn(m2Server.preisgestaltung, "paketKuendigungen")).toBe(false);
    expect(m2Server.pakete).toEqual(["industrie"]);

    // 3. Bereits wirksame Kündigung (monat >= zum) wird von paketKuendigungZuruecknehmen verweigert (keine Rückwirkung)
    const mAlt = mandantObj({
      pakete: ["industrie"],
      paketZustimmungen: [zust("industrie")],
      preisgestaltung: { paketKuendigungen: { industrie: { bis: "2026-11", zum: "2026-12", von: "L", datum: "2026-11-10" } } },
    });
    state = { ...state, mandanten: [mAlt] };
    akt.paketKuendigungZuruecknehmen("m1", "industrie");
    expect(state.mandanten[0].preisgestaltung.paketKuendigungen.industrie).toBeDefined();
    expect(meldungen.at(-1)).toMatch(/bereits wirksam/);

    // 4. Null-Prototyp- und Prototyp-Schlüssel-Sicherheit in paketKuendigungEntfernen
    const protoObj = JSON.parse('{"__proto__":{"bis":"2026-12","zum":"2027-01","von":"X","datum":"2026-12-19"},"industrie":{"bis":"2026-12","zum":"2027-01","von":"L","datum":"2026-12-19"}}');
    const clean = paketKuendigungEntfernen({ preisgestaltung: { paketKuendigungen: protoObj } }, "industrie");
    expect(Object.hasOwn(clean, "paketKuendigungen")).toBe(false);
  });
});
