/* ==========================================================================
   BE-22 / BE-25 — Automatischer 60-Tage-Pilotstart & mehrattributige
   Dublettenprüfung (rein synthetische Daten, Wegwerfablage)
   ========================================================================== */
// zeit-ok: Uhr fest (Date.now / Fake Timers für TOTP & TTL).
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  DUBLETTEN_REGELN_VERSION,
  DUBLETTEN_AUFBEWAHRUNG_MONATE,
  MERKMAL_PRAEFIX,
  FALL_PRAEFIX,
  rechtsformAbspalten,
  nameNormalisieren,
  adresseNormalisieren,
  domainAusEmail,
  kennungenNormalisieren,
  unternehmensdatenBereinigen,
  dublettenPruefen,
  merkmaleSpeichern,
  fallSpeichern,
  faelleAuflisten,
  dublettenAufraeumen,
} from "../server/lib/dublettenpruefung.mjs";
import { TESTTAGE, PILOT_FREITAGE } from "../server/lib/testbetrieb.mjs";
import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";
import { FREIGEGEBENE_UNTERLAGEN } from "../server/lib/vertragsannahme.mjs";
import { SELBSTSTART_BUCHT_PAKET } from "../server/lib/paketstand.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { AKTUELLE_PREISVERSION } from "../server/lib/preise.mjs";
import { PilotDublettenKarte } from "../src/komponenten/pilot-dubletten-karte.jsx";

const WURZEL = path.resolve(import.meta.dirname, "..");
const WIRT = "127.0.0.1:3000";
const T0_ISO = "2027-01-15T10:00:00.000Z";
const T0_TAG = "2027-01-15";
const PFEFFER_TEST = "pfeffer-be22-be25-synthetisch-0123456789abcdef";

let wurzel;
let zustand;
let laden;
let daten;
let PROV;
let B;
let A;
let K;
let P;
let BZ;
let ZF;
let sitzungAnlegen;
let nr = 0;

const anfrage = async (pfad, { methode = "GET", rumpf, token } = {}) => {
  nr += 1;
  const kopf = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.225.${Math.floor(nr / 250) % 250}.${(nr % 250) + 1}`,
  };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const res = await daten(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
  }), {});
  const roh = await res.text();
  let d = {};
  try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: res.status, roh, ...d };
};

const betreiberMit2FA = async (raum = "r-be25-betreiber", extraSitzung = {}) => {
  nr += 1;
  const schluessel = `pruef-be25-bet-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, {
    bestand: raum,
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    mandantId: null,
    name: "Betreiber",
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  const id = BZ.betreiberZweifaktorId(schluessel);
  const ein = await ZF.zweifaktorBeginnen(laden(), id, { name: "Betreiber" });
  const geheim = ZF.base32Dekodieren(ein.geheimnis);
  let ms = Date.now();
  await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
  const code = () => {
    ms += 30_000;
    vi.setSystemTime(new Date(ms));
    return ZF.hotp(geheim, ZF.schrittZu(ms));
  };
  const token = (await sitzungAnlegen({
    bestand: raum,
    name: "Betreiber",
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    mandantId: null,
    einheit: null,
    konto: schluessel,
    zweifaktor: true,
    ...extraSitzung,
  }, 24 * 3600 * 1000)).token;
  return { token, code };
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-be22-be25-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-be22-be25-z-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER_TEST;

  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(T0_ISO));

  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  daten = (await import("../server/funktionen/daten.mjs")).default;
  PROV = await import("../server/lib/provisionierung.mjs");
  B = await import("../server/lib/bestand.mjs");
  A = await import("../server/lib/accounts.mjs");
  K = await import("../server/lib/konten.mjs");
  P = await import("../server/lib/passwoerter.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
}, 120000);

afterEach(async () => {
  process.env.CENTRIC_PFEFFER = PFEFFER_TEST;
  vi.setSystemTime(new Date(T0_ISO));
  for (const praefix of ["kern:", "bestand:", "dublette-merkmal:", "dublette-fall:", "account:", "testanspruch:", "testbetriebe-tag:"]) {
    for (const b of (await laden().list({ prefix: praefix })).blobs) {
      await laden().delete(b.key).catch(() => {});
    }
  }
});

afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

describe("BE-25: Reine Normalisierung, Freemail- & Platzhalterausschluss", () => {
  it("normalisiert Namen, Rechtsformen, Umlaute, ß und Anschriften", () => {
    expect(rechtsformAbspalten("Pflege-Zentrum Süd GmbH & Co. KG")).toEqual({
      kern: "pflege zentrum sued",
      rechtsform: "gmbh und co kg",
    });
    expect(nameNormalisieren("PFLEGE ZENTRUM SÜD GmbH")).toBe("pflege zentrum sued");
    expect(nameNormalisieren("Große Brücke UG (haftungsbeschränkt)")).toBe("grosse bruecke");
    expect(nameNormalisieren("Altenhilfe e. V.")).toBe("altenhilfe");

    const a1 = adresseNormalisieren("Hauptstraße 12 a\n10115 Berlin");
    const a2 = adresseNormalisieren({ strasse: "Hauptstr. 12a", plz: "10115", ort: "Berlin" });
    expect(a1).toEqual(a2);
    expect(a1).toMatchObject({ plz: "10115", strasse: "hauptstr 12a", ort: "berlin" });
  });

  it("schließt Freemail-Domains strikt aus und ignoriert Platzhalter-Steuerkennungen", () => {
    for (const mail of ["a@gmail.com", "b@googlemail.com", "c@web.de", "d@gmx.de", "e@outlook.com", "f@t-online.de", "g@proton.me"]) {
      expect(domainAusEmail(mail), mail).toBe("");
    }
    expect(domainAusEmail("Leitung@Pflege-Alpha.de")).toBe("pflege-alpha.de");

    expect(kennungenNormalisieren({
      ustId: "DE000000000",
      wirtschaftsIdNr: "DE000000000-00001",
      steuernummer: "11/222/33333",
      handelsregister: "HRB 00000",
    })).toEqual({ ustId: "", wirtschaftsId: "", steuernummer: "", handelsregister: "" });

    expect(kennungenNormalisieren({
      ustId: "de 123 456 789",
      wirtschaftsIdNr: "DE123456789-00002",
      steuernummer: "30 / 123 / 45678",
      handelsregister: "Amtsgericht München HRB 98765 b",
    })).toEqual({
      ustId: "DE123456789",
      wirtschaftsId: "DE123456789-00002",
      steuernummer: "30/123/45678",
      handelsregister: "HRB98765B",
    });

    expect(unternehmensdatenBereinigen({ ustId: "DE123456789", handelsregister: "HRB 12345" }).ok).toBe(true);
    expect(unternehmensdatenBereinigen({ ustId: "DE123\u0000456" }).ok).toBe(false);
    expect(unternehmensdatenBereinigen({ anschrift: "x".repeat(301) }).ok).toBe(false);
    expect(unternehmensdatenBereinigen({ rechtsform: 42 }).ok).toBe(false);
  });
});

describe("BE-25: Entscheidungsregeln & harte Invarianten", () => {
  it("Namensgleichheit allein (auch mit Freemail oder Vorpilot) sperrt oder lehnt niemals ab", () => {
    const erg = dublettenPruefen(
      { raum: "t-neu", mandantId: "m-neu", name: "Sonnenhof Pflege GmbH", email: "info@gmail.com", ustId: "DE000000000" },
      [{
        raum: "t-alt", mandantId: "m-alt", name: "Sonnenhof Pflege AG", email: "kontakt@web.de",
        ustId: "DE000000000", pilotStatus: "beendet", pilotSeit: "2026-06-01", pilotBis: "2026-08-01",
      }],
    );
    expect(erg).toMatchObject({
      verdacht: false,
      stufe: "hinweis",
      autoAblehnung: false,
      dubletteGeklaert: true,
      regelnVersion: DUBLETTEN_REGELN_VERSION,
    });
    expect(JSON.stringify(erg.treffer)).not.toContain("Sonnenhof");
    expect(JSON.stringify(erg.treffer)).not.toContain("gmail.com");
  });

  it("Rechtsform + PLZ + Ort allein ohne zweiten Beleg löst keinen Verdacht aus", () => {
    const erg = dublettenPruefen(
      { raum: "t-1", mandantId: "m-1", name: "Alpha GmbH", anschrift: "A-Weg 1, 10115 Berlin" },
      [{ raum: "t-2", mandantId: "m-2", name: "Beta GmbH", anschrift: "B-Weg 99, 10115 Berlin" }],
    );
    expect(erg).toMatchObject({ verdacht: false, stufe: "keiner", autoAblehnung: false, dubletteGeklaert: true });
  });

  it("starke Kennungen und >=2 unabhängige Merkmale erzeugen prüfpflichtigen Verdacht ohne Auto-Ablehnung", () => {
    // 1. Starke Kennung: USt-IdNr.
    expect(dublettenPruefen(
      { raum: "t-a", mandantId: "m-a", name: "Neu A", ustId: "DE123456789" },
      [{ raum: "t-b", mandantId: "m-b", name: "Ganz Anders", ustId: "de 123456789" }],
    )).toMatchObject({ verdacht: true, stufe: "pruefen", autoAblehnung: false, dubletteGeklaert: false });

    // 2. Starke Kennung: Handelsregister
    expect(dublettenPruefen(
      { raum: "t-a", mandantId: "m-a", name: "Neu A", handelsregister: "HRB 44556" },
      [{ raum: "t-b", mandantId: "m-b", name: "Alt B", handelsregister: "AG Frankfurt HRB44556" }],
    )).toMatchObject({ verdacht: true, stufe: "pruefen", autoAblehnung: false, dubletteGeklaert: false });

    // 3. Name + Nicht-Freemail-Domain
    expect(dublettenPruefen(
      { raum: "t-a", mandantId: "m-a", name: "Nord Pflege GmbH", email: "neu@nord-pflege.de" },
      [{ raum: "t-b", mandantId: "m-b", name: "Nord Pflege UG", email: "alt@nord-pflege.de" }],
    )).toMatchObject({ verdacht: true, stufe: "pruefen", autoAblehnung: false, dubletteGeklaert: false });

    // 4. Name + normierte Anschrift (PLZ+Straße)
    expect(dublettenPruefen(
      { raum: "t-a", mandantId: "m-a", name: "Süd Pflege GmbH", anschrift: "Talstraße 4, 80331 München" },
      [{ raum: "t-b", mandantId: "m-b", name: "Süd Pflege GmbH", anschrift: "Talstr. 4, 80331 München" }],
    )).toMatchObject({ verdacht: true, stufe: "pruefen", autoAblehnung: false, dubletteGeklaert: false });

    // 5. Name + Rechtsform + PLZ + Ort
    expect(dublettenPruefen(
      { raum: "t-a", mandantId: "m-a", name: "Ost Pflege GmbH", anschrift: "Weg 1, 04109 Leipzig" },
      [{ raum: "t-b", mandantId: "m-b", name: "Ost Pflege GmbH", anschrift: "Platz 8, 04109 Leipzig" }],
    )).toMatchObject({ verdacht: true, stufe: "pruefen", autoAblehnung: false, dubletteGeklaert: false });

    // 6. Nicht-Freemail-Domain + Anschrift
    expect(dublettenPruefen(
      { raum: "t-a", mandantId: "m-a", name: "Firma Eins", email: "a@gemeinsam.de", anschrift: "Ring 5, 50667 Köln" },
      [{ raum: "t-b", mandantId: "m-b", name: "Firma Zwei", email: "b@gemeinsam.de", anschrift: "Ring 5, 50667 Köln" }],
    )).toMatchObject({ verdacht: true, stufe: "pruefen", autoAblehnung: false, dubletteGeklaert: false });

    // 7. Vorpilot + Domain
    expect(dublettenPruefen(
      { raum: "t-a", mandantId: "m-a", name: "Anderer Name", email: "x@vorpilot-firma.de" },
      [{ raum: "t-b", mandantId: "m-b", name: "Altname", email: "y@vorpilot-firma.de", pilotStatus: "beendet", pilotSeit: "2026-05-01" }],
    )).toMatchObject({ verdacht: true, stufe: "pruefen", autoAblehnung: false, dubletteGeklaert: false });

    // 8. Selbsttreffer immer ignoriert
    expect(dublettenPruefen(
      { raum: "t-selbst", mandantId: "m-1", name: "Identisch", ustId: "DE123456789" },
      [{ raum: "t-selbst", mandantId: "m-1", name: "Identisch", ustId: "DE123456789" }],
    )).toMatchObject({ verdacht: false, stufe: "keiner", dubletteGeklaert: true });
  });
});

describe("BE-22 / BE-25: pilotStartNachPruefung, Fail-Closed & Betreiber-Endpunkte", () => {
  it("Demo abgelehnt, Einrichtungspflicht, sauberer 60-Tage-Start ohne PII im Hashindex, Idempotenz", async () => {
    expect((await PROV.pilotStartNachPruefung(laden(), {
      raum: "demo-test", mandantId: "m1", demo: true, einrichtungAbgeschlossen: true,
    })).grund).toBe("demo-kein-pilot");

    const angelegt = await PROV.testbetriebAnlegen(laden(), {
      name: "Pflege Sonnenschein GmbH", branche: "pflege", email: "kontakt@sonnenschein-pflege.de",
      land: "HE", raum: "t-be22-clean-1", durch: "Test", jetzt: () => Date.parse(T0_ISO),
    });
    expect(angelegt.ok).toBe(true);

    expect((await PROV.pilotStartNachPruefung(laden(), {
      raum: angelegt.raum, mandantId: angelegt.mandantId, einrichtungAbgeschlossen: false,
    })).grund).toBe("einrichtung-offen");

    const start = await PROV.pilotStartNachPruefung(laden(), {
      raum: angelegt.raum,
      mandantId: angelegt.mandantId,
      name: "Pflege Sonnenschein GmbH",
      email: "kontakt@sonnenschein-pflege.de",
      unternehmensdaten: { ustId: "DE222333444", anschrift: "Parkweg 7, 60311 Frankfurt" },
      einrichtungAbgeschlossen: true,
      jetzt: () => Date.parse(T0_ISO),
    });
    expect(start).toMatchObject({
      ok: true,
      gestartet: true,
      dubletteGeklaert: true,
      autoAblehnung: false,
      pilotTage: 60,
      zahlungsdatenPflicht: false,
      automatischeUmwandlung: false,
      doppelteRabattierung: false,
    });

    const m = (await B.bestandLesenStreng(laden(), angelegt.raum)).bestand.mandanten[0];
    expect(m.tarif).toBe("basis");
    expect(m.pakete || []).toEqual([]);
    expect(m.preisgestaltung.pilot.seit).toBe(T0_TAG);

    // Screening-Index enthält keinerlei Klarnamen, E-Mail oder Steuerkennung
    const merkmalRoh = JSON.stringify(await laden().get(`${MERKMAL_PRAEFIX}${angelegt.raum}`, { type: "json" }));
    expect(merkmalRoh).not.toContain("Sonnenschein");
    expect(merkmalRoh).not.toContain("sonnenschein-pflege.de");
    expect(merkmalRoh).not.toContain("DE222333444");
    expect(merkmalRoh).not.toContain("Parkweg");

    // Zweiter Aufruf ist idempotent
    const zweit = await PROV.pilotStartNachPruefung(laden(), {
      raum: angelegt.raum, mandantId: angelegt.mandantId, einrichtungAbgeschlossen: true,
      jetzt: () => Date.parse("2027-02-01T10:00:00.000Z"),
    });
    expect(zweit).toMatchObject({ ok: true, bereitsGestartet: true, gestartet: false, seit: T0_TAG });
  });

  it("unlesbare Ablage und fehlender Pfeffer schlagen fail-closed in offenen Prüffall um", async () => {
    const r = await PROV.testbetriebAnlegen(laden(), {
      name: "Sauberbetrieb GmbH", branche: "sicherheit", raum: "t-be25-failclosed",
      durch: "Test", jetzt: () => Date.parse(T0_ISO),
    });
    await laden().set("kern:t-kaputt-be25", "{kein-json");
    const fc = await PROV.pilotStartNachPruefung(laden(), {
      raum: r.raum, mandantId: r.mandantId, einrichtungAbgeschlossen: true,
      jetzt: () => Date.parse(T0_ISO),
    });
    expect(fc).toMatchObject({
      ok: true,
      gestartet: false,
      dubletteGeklaert: false,
      autoAblehnung: false,
      status: "pruefung_offen",
      grund: "pruefung-nicht-pruefbar",
    });
    expect(typeof fc.fallId).toBe("string");
    await laden().delete("kern:t-kaputt-be25");

    delete process.env.CENTRIC_PFEFFER;
    const ohnePfeffer = await PROV.pilotStartNachPruefung(laden(), {
      raum: r.raum, mandantId: r.mandantId, einrichtungAbgeschlossen: true,
      jetzt: () => Date.parse(T0_ISO),
    });
    expect(ohnePfeffer).toMatchObject({
      ok: true,
      gestartet: false,
      dubletteGeklaert: false,
      status: "pruefung_offen",
      grund: "pruefung-nicht-pruefbar",
    });
  });

  it("testbetriebFuerAccountAnlegen verschluckt pilotStart-Fehler niemals hinter ok: true", async () => {
    const alt = await PROV.testbetriebAnlegen(laden(), {
      name: "Alt Pilot", branche: "pflege", raum: "t-be22-nr1", durch: "Test",
      jetzt: () => Date.parse(T0_ISO),
    });
    const p1 = await PROV.pilotStartVerknuepfen(laden(), {
      raum: alt.raum, mandantId: alt.mandantId, seit: T0_TAG, von: "Betreiber", grund: "Pilot 1",
      dubletteGeklaert: true, einrichtungAbgeschlossen: true, pilotNummer: 2, versionId: AKTUELLE_PREISVERSION,
    });
    expect(p1.ok).toBe(true);

    const k = await A.accountAnlegen(laden(), {
      email: "be22-err@example.org", status: "eingeladen", selbstbedienung: true,
      profil: { vorname: "Erika", nachname: "Beispiel", betriebsname: "Neu Pilot GmbH" },
    });
    await A.emailBestaetigen(laden(), k.account.id);
    await A.passwortSetzen(laden(), k.account.id, await P.passwortAblegen("SehrSicheresPasswort!123"));
    await A.accountAendern(laden(), k.account.id, { status: "aktiv" });

    const erg = await PROV.testbetriebFuerAccountAnlegen(laden(), null, {
      accountId: k.account.id,
      jetzt: () => Date.parse(T0_ISO),
      pilotStart: {
        von: "Betreiber",
        grund: "Doppelnummer-Test",
        dubletteGeklaert: true,
        pilotNummer: 2,
      },
    });
    expect(erg.ok).toBe(false);
    expect(erg.grund).toBe("pilotStart:pilotnummer-doppelt");
  });

  it("Betreiber-Endpunkte: Rollen-/QA-/2FA-Sperren, PII-freie Liste, Genehmigen (pilotTage) & Ablehnen (Raum bleibt)", async () => {
    // Erstbetrieb anlegen & Pilot starten
    const r1 = await PROV.testbetriebAnlegen(laden(), {
      name: "Klinik Alpha GmbH", branche: "klinik", email: "info@klinik-alpha.de",
      raum: "t-be25-op-1", durch: "Test", jetzt: () => Date.parse(T0_ISO),
    });
    const s1 = await PROV.pilotStartNachPruefung(laden(), {
      raum: r1.raum, mandantId: r1.mandantId, email: "info@klinik-alpha.de",
      unternehmensdaten: { ustId: "DE999888777", anschrift: "Allee 1, 20095 Hamburg" },
      einrichtungAbgeschlossen: true, jetzt: () => Date.parse(T0_ISO),
    });
    expect(s1.gestartet).toBe(true);

    // Zweitbetrieb mit gleicher USt-IdNr. -> offener Prüffall
    const r2 = await PROV.testbetriebAnlegen(laden(), {
      name: "Klinik Beta GmbH", branche: "klinik", email: "hallo@klinik-beta.de",
      raum: "t-be25-op-2", durch: "Test", jetzt: () => Date.parse(T0_ISO),
      personenBauen: (m) => [{ id: "p1", vorname: "L", nachname: "Leitung", name: "L Leitung", rolle: "leitung", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: m.einheiten[0].id }] }],
    });
    const s2 = await PROV.pilotStartNachPruefung(laden(), {
      raum: r2.raum, mandantId: r2.mandantId, email: "hallo@klinik-beta.de",
      unternehmensdaten: { ustId: "DE999888777" },
      einrichtungAbgeschlossen: true, jetzt: () => Date.parse(T0_ISO),
    });
    expect(s2).toMatchObject({ ok: true, gestartet: false, dubletteGeklaert: false, status: "pruefung_offen" });

    // Drittbetrieb für Ablehnungsfall
    const r3 = await PROV.testbetriebAnlegen(laden(), {
      name: "Klinik Gamma GmbH", branche: "klinik", email: "mail@klinik-gamma.de",
      raum: "t-be25-op-3", durch: "Test", jetzt: () => Date.parse(T0_ISO),
    });
    const s3 = await PROV.pilotStartNachPruefung(laden(), {
      raum: r3.raum, mandantId: r3.mandantId, email: "mail@klinik-gamma.de",
      unternehmensdaten: { ustId: "DE999888777" },
      einrichtungAbgeschlossen: true, jetzt: () => Date.parse(T0_ISO),
    });
    expect(s3.status).toBe("pruefung_offen");

    // Nicht-Betreiber / Demo / ohne 2FA / QA-Betreiber -> 403
    const leitungTok = (await sitzungAnlegen({
      bestand: r2.raum, name: "L", rolle: "leitung", person: "p1", betrieb: 0, mandantId: r2.mandantId,
      einheit: null, konto: "k-leitung-be25", zweifaktor: true,
    }, 3600 * 1000)).token;
    expect((await anfrage("/api/pilot-dubletten", { token: leitungTok })).status).toBe(403);

    const demoBet = await betreiberMit2FA(r2.raum, { demo: true });
    expect((await anfrage("/api/pilot-dubletten", { token: demoBet.token })).status).toBe(403);

    const qaBet = await betreiberMit2FA(r2.raum);
    process.env.CENTRIC_QA_MODUS = "1";
    try {
      const qaRes = await anfrage("/api/pilot-dubletten", { token: qaBet.token });
      expect(qaRes.status).toBe(403);
      expect(qaRes.code).toBe("QA_RAUM_VERWEIGERT");
    } finally {
      delete process.env.CENTRIC_QA_MODUS;
    }

    const bet = await betreiberMit2FA("r-be25-op-main");
    const liste = await anfrage("/api/pilot-dubletten", { token: bet.token });
    expect(liste.status, liste.roh).toBe(200);
    expect(liste.faelle.length).toBe(2);
    expect(JSON.stringify(liste.faelle)).not.toContain("DE999888777");
    expect(JSON.stringify(liste.faelle)).not.toContain("klinik-beta.de");
    expect(JSON.stringify(liste.faelle)).not.toContain("Klinik Beta");

    // Öffnen mit frischem Code
    const offen = await anfrage("/api/pilot-dubletten-oeffnen", {
      methode: "POST", token: bet.token, rumpf: { fallId: s2.fallId, zweifaktor: bet.code() },
    });
    expect(offen.status, offen.roh).toBe(200);
    expect(offen.fall.merkmalKlassen).toContain("ustId");
    expect(offen.fall.kandidaten[0].pilotHistorie).toMatchObject({ status: "aktiv", seit: T0_TAG });
    expect(JSON.stringify(offen.fall)).not.toContain("DE999888777");
    expect(JSON.stringify(offen.fall)).not.toContain("klinik-beta.de");

    // Ablehnung: Begründung mit @ wird abgewiesen (400)
    const badGrund = await anfrage("/api/pilot-dubletten-entscheiden", {
      methode: "POST", token: bet.token,
      rumpf: { fallId: s2.fallId, entscheidung: "genehmigen", grund: "Kontakt person@firma.de", zweifaktor: bet.code() },
    });
    expect(badGrund.status).toBe(400);

    // Genehmigen mit individueller Pilotdauer (90 Tage) und Pilotnummer 4
    const gen = await anfrage("/api/pilot-dubletten-entscheiden", {
      methode: "POST", token: bet.token,
      rumpf: {
        fallId: s2.fallId,
        entscheidung: "genehmigen",
        grund: "Eigenstaendige Rechtsperson laut Nachweis",
        pilotTage: 90,
        pilotNummer: 4,
        zweifaktor: bet.code(),
      },
    });
    expect(gen.status, gen.roh).toBe(200);
    expect(gen.fall.status).toBe("genehmigt");
    expect(gen.fall.dubletteGeklaert).toBe(true);
    expect(gen.pilotStart).toMatchObject({ ok: true, pilotTage: 90, pilotNummer: 4, vertragsbeginn: "2027-04-15" });

    // Doppelentscheidung -> 409
    const doppelt = await anfrage("/api/pilot-dubletten-entscheiden", {
      methode: "POST", token: bet.token,
      rumpf: { fallId: s2.fallId, entscheidung: "ablehnen", grund: "Zweiter Versuch", zweifaktor: bet.code() },
    });
    expect(doppelt.status).toBe(409);

    // Ablehnen: dubletteGeklaert bleibt false, Raum bleibt bestehen
    const abg = await anfrage("/api/pilot-dubletten-entscheiden", {
      methode: "POST", token: bet.token,
      rumpf: { fallId: s3.fallId, entscheidung: "ablehnen", grund: "Doppelter Pilotantrag desselben Betriebs", zweifaktor: bet.code() },
    });
    expect(abg.status, abg.roh).toBe(200);
    expect(abg.fall.status).toBe("abgelehnt");
    expect(abg.fall.dubletteGeklaert).toBe(false);
    expect(abg.raumGeloescht).toBe(false);
    expect(await B.bestandLesen(laden(), r3.raum)).not.toBeNull();
  });

  it("TTL-Aufräumung entfernt Einträge ab 12 Monaten und erhält unlesbare/fehlende loeschbarAb fail-closed", async () => {
    expect(DUBLETTEN_AUFBEWAHRUNG_MONATE).toBe(12);
    const tAlt = Date.parse("2026-01-01T00:00:00.000Z");
    const tNeu = Date.parse("2027-01-01T00:00:00.000Z");
    await merkmaleSpeichern(laden(), {
      raum: "t-ttl-alt", mandantId: "m1", antrag: { name: "Alt GmbH" }, jetzt: () => tAlt,
    });
    await merkmaleSpeichern(laden(), {
      raum: "t-ttl-neu", mandantId: "m2", antrag: { name: "Neu GmbH" }, jetzt: () => tNeu,
    });
    await fallSpeichern(laden(), { fallId: "df-ttlalt01", raum: "t-ttl-alt", mandantId: "m1", jetzt: () => tAlt });
    await laden().setJSON(`${FALL_PRAEFIX}df-ohnettl1`, { fallId: "df-ohnettl1", raum: "t-x", mandantId: "m3", status: "offen" });

    const vor = await dublettenAufraeumen(laden(), Date.parse("2026-12-31T23:59:59.000Z"));
    expect(vor).toMatchObject({ merkmaleGeloescht: 0, faelleGeloescht: 0 });

    const nach = await dublettenAufraeumen(laden(), Date.parse("2027-01-02T00:00:00.000Z"));
    expect(nach).toMatchObject({ merkmaleGeloescht: 1, faelleGeloescht: 1 });
    expect(await laden().get(`${MERKMAL_PRAEFIX}t-ttl-alt`, { type: "json" })).toBeNull();
    expect(await laden().get(`${MERKMAL_PRAEFIX}t-ttl-neu`, { type: "json" })).not.toBeNull();
    expect(await laden().get(`${FALL_PRAEFIX}df-ttlalt01`, { type: "json" })).toBeNull();
    expect(await laden().get(`${FALL_PRAEFIX}df-ohnettl1`, { type: "json" })).not.toBeNull();
    expect((await faelleAuflisten(laden())).some((f) => f.fallId === "df-ohnettl1")).toBe(true);
  });

  it("Sperren, Konstanten und Betreiberkarte (SSR, 0 Inline-Stile) bleiben intakt", async () => {
    const recht = JSON.parse(await readFile(path.join(WURZEL, "src/lib/rechtstext-ausgabe.json"), "utf8"));
    expect(recht).toEqual({ stand: null, dateien: {}, agb: null, avv: null });
    expect(FREIGEGEBENER_STAND).toBeNull();
    expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(TESTTAGE).toBe(30);
    expect(PILOT_FREITAGE).toBe(60);

    expect(renderToStaticMarkup(h(PilotDublettenKarte, { sitz: { rolle: "leitung", zweifaktor: true }, vorgabeListe: [] }))).toBe("");
    const html = renderToStaticMarkup(h(PilotDublettenKarte, {
      sitz: { rolle: "betreiber", zweifaktor: true },
      vorgabeListe: [{ fallId: "df-ssr0001", raum: "t-ssr", mandantId: "m1", status: "offen", merkmalKlassen: ["ustId"], kandidatenAnzahl: 1, erstelltAm: T0_ISO }],
    }));
    expect(html).toContain("Pilot-Dublettenprüfung");
    expect(html).toContain("df-ssr0001");
    expect(html).toContain("USt-IdNr.");

    const jsx = await readFile(path.join(WURZEL, "src/komponenten/pilot-dubletten-karte.jsx"), "utf8");
    expect(jsx).not.toContain("style={{");
    expect(jsx).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|borderRadius/);
  });
});
