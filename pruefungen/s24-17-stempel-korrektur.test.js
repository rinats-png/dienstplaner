/* ==========================================================================
   S24-17: Stempelpuffer & Korrekturworkflow (Verhaltenstests)
   Prüft:
   1. Offline-Replay (Reihenfolge, Backoff/Last, Konflikt, Halt, Aufraeumen, vorläufige Anzeige)
   2. Doppelstempel-Idempotenz (stempelEreignis, ereignisFinden, POST /api/stempeln)
   3. GENEHMIGT_DURCH_ZEITABLAUF === false & Klärungsbericht (Hash, Vollständigkeit, Datensparsamkeit)
   4. Klärungsfrist (Fristende nach 3 Abschlüssen, keine stille Genehmigung, Notweg nur Vermerk)
   5. Rollen- & Cross-Tenant-Schutz (/api/rueckmeldungen inkl. S-4 raumFreigabe, Puffer-Inhaber, Antrag-Zurückziehen)
   Nur synthetische Daten, feste Uhr, Wegwerfablage im Temp-Verzeichnis.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  speicherFluechtig, erfassen, ereignisseVon, abarbeiten, abmeldenAufraeumen,
  erneutSenden, verwerfen, rumpfFuer, antwortArt, LAST_WARTEN_MAX_MS,
} from "../src/stempelpuffer.js";
import { mitVorlaeufigen, stempelVorgang, stempelSchluessel } from "../src/stempelvorgang.js";
import { stempelEreignis, ereignisFinden, UHR_TOLERANZ_MS, OFFLINE_MAX_ALTER_MS } from "../server/lib/zeiterfassung.mjs";
import { GENEHMIGT_DURCH_ZEITABLAUF, klaerungsbericht, berichtPasst } from "../server/lib/klaerungsbericht.mjs";
import {
  KLAERUNGSFRIST_ABSCHLUESSE, klaerungFristMonat, abschluesseSeit, klaerungsfristStand,
  klaerungenImMonat, datenrettungAuftragSetzen, datenrettungVermerken,
  DATENRETTUNG_EIGENER_FALL, NOTWEG_OHNE_KRITERIUM, NOTWEG_SCHON_VERMERKT,
} from "../server/lib/korrektur-klaerungsfrist.mjs";
import { antragStellen, antragEntscheiden } from "../server/lib/korrekturworkflow.mjs";

const WIRT = "127.0.0.1:3000";
const T0 = Date.parse("2026-12-13T10:00:00.000Z");
const ID_1 = "11111111-1111-4111-8111-111111111111";
const ID_2 = "22222222-2222-4222-8222-222222222222";
const ID_3 = "33333333-3333-4333-8333-333333333333";

let wurzel, laden, daten, rueckmeldung, B, sitzungAnlegen, nr = 0;

const kopf = (token, extra = {}) => {
  nr += 1;
  return {
    host: WIRT, origin: `http://${WIRT}`,
    "x-forwarded-for": `10.94.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
};
const lese = async (res) => {
  let d = {};
  try { d = await res.json(); } catch { /* leer */ }
  return { http: res.status, ...d };
};
const apiDaten = async (pfad, token, rumpf) => lese(await daten(
  new Request(`http://${WIRT}/api/${pfad}`, {
    method: rumpf ? "POST" : "GET",
    headers: kopf(token, rumpf ? { "content-type": "application/json" } : {}),
    ...(rumpf ? { body: JSON.stringify(rumpf) } : {}),
  }), {},
));
const apiRm = async (token, rumpf, extra = {}) => lese(await rueckmeldung(
  new Request(`http://${WIRT}/api/rueckmeldungen`, {
    method: rumpf ? "POST" : "GET",
    headers: kopf(token, { ...(rumpf ? { "content-type": "application/json" } : {}), ...extra }),
    ...(rumpf ? { body: JSON.stringify(rumpf) } : {}),
  }), {},
));

const person = (id, rolle = "mitarbeiter", extra = {}) => ({
  id, vorname: "Test", nachname: `Person-${id}`, rolle, bereich: "e1", status: "aktiv",
  eintritt: "2020-01-01", wochenstunden: 38.5, urlaubsanspruch: 30, qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra,
});
const betrieb = (id, personen, extra = {}) => ({
  id, name: `Betrieb ${id}`, status: "aktiv",
  einheiten: [{ id: "e1", name: "Bereich 1", versatz: 0 }],
  standorte: [], zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
  dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
  qualifikationen: [], einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 },
  personen, abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {},
  anfragen: [], nachrichten: [], bestaetigungen: [], ...extra,
});

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-s24-17-"));
  Object.assign(process.env, {
    CENTRIC_DATEN: wurzel, CENTRIC_ABLAGE: "dateien", CENTRIC_ZUSTAND: `${wurzel}-zustand`,
    CENTRIC_PFEFFER: "s24-17-test-pfeffer-0123456789abcdef",
  });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(T0));
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  rueckmeldung = (await import("../server/funktionen/rueckmeldung.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
});

afterAll(async () => {
  delete process.env.CENTRIC_LOESCHBUCH;
  vi.useRealTimers();
  if (wurzel) for (const d of [wurzel, `${wurzel}-zustand`]) await rm(d, { recursive: true, force: true });
});

describe("1. Offline-Replay (stempelpuffer.js & stempelvorgang.js)", () => {
  it("sendet streng in FIFO-Reihenfolge, hält bei vorübergehendem Fehler an und behält die ID", async () => {
    const sp = speicherFluechtig();
    let jetzt = T0;
    const s1 = await erfassen(sp, {
      art: "start", inhaber: "inh-a", jetzt: new Date(jetzt), kennung: () => ID_1,
      koord: { lat: 52.52, lon: 13.4, accuracy: 15 },
      kontakt: { letzterKontaktAm: new Date(jetzt - 1000).toISOString(), monotonMs: 100 },
    });
    const s2 = await erfassen(sp, {
      art: "ende", datum: "2026-12-13", inhaber: "inh-a", jetzt: new Date(jetzt + 60_000),
      kennung: () => ID_2, pause: 30,
    });

    // Erst echte Netzstörung (0) -> hält Reihe an, offline wird true
    const gesendet = [];
    const r1 = await abarbeiten(sp, "inh-a", async (ev) => {
      gesendet.push(ev.id);
      return { status: 0, daten: null };
    }, { jetzt: () => jetzt, zufall: () => 0 });
    expect(gesendet).toEqual([s1.id]);
    expect(r1.angehalten).toBe("voruebergehend");
    expect((await ereignisseVon(sp, "inh-a"))[0].offline).toBe(true);

    // 409 STEMPEL_KONFLIKT ist vorübergehend, 429/503 SPEICHERN_BELEGT kappt auf LAST_WARTEN_MAX_MS
    expect(antwortArt(409, { code: "STEMPEL_KONFLIKT" })).toBe("voruebergehend");
    expect(antwortArt(409, { code: "MONAT_ABGESCHLOSSEN" })).toBe("endgueltig");
    jetzt += 10_000;
    await abarbeiten(sp, "inh-a", async () => ({ status: 503, daten: { code: "SPEICHERN_BELEGT" }, warteMs: 500 }),
      { jetzt: () => jetzt, zufall: () => 0 });
    const nachLast = (await ereignisseVon(sp, "inh-a"))[0];
    expect(nachLast.naechsterVersuchAm - jetzt).toBeLessThanOrEqual(LAST_WARTEN_MAX_MS);

    // Replay nach Ablauf der Wartezeit: identische ID, beide nacheinander quittiert, Koordinate & Hinweise gelöscht
    jetzt += LAST_WARTEN_MAX_MS + 1;
    const koerper = [];
    const r2 = await abarbeiten(sp, "inh-a", async (ev) => {
      koerper.push(rumpfFuer(ev, new Date(jetzt)));
      return { status: 200, daten: { ok: true, datum: "2026-12-13", zeit: ev.art === "start" ? "11:00" : "11:01", offline: true } };
    }, { jetzt: () => jetzt });
    expect(r2.angehalten).toBeNull();
    expect(koerper.map((k) => k.clientEventId)).toEqual([ID_1, ID_2]);
    expect(koerper[0].offline).toBe(true);
    expect(koerper[1].pause).toBe(30);
    for (const ev of await ereignisseVon(sp, "inh-a")) {
      expect(ev.zustand).toBe("bestaetigt");
      expect(ev.koord).toBeNull();
      expect(ev.letzterKontaktAm).toBeUndefined();
    }
  });

  it("endgültige Absage blockiert nachfolgendes Ende nicht; 401/STEMPEL_FREMDE_SITZUNG zählt keinen Fehlversuch", async () => {
    const sp = speicherFluechtig();
    await erfassen(sp, { art: "start", inhaber: "inh-b", jetzt: new Date(T0), kennung: () => ID_1 });
    await erfassen(sp, { art: "ende", datum: "2026-12-13", inhaber: "inh-b", jetzt: new Date(T0 + 60_000), kennung: () => ID_2 });

    const halt = await abarbeiten(sp, "inh-b", async () => ({ status: 409, daten: { code: "STEMPEL_FREMDE_SITZUNG" } }), { jetzt: () => T0 });
    expect(halt.angehalten).toBe("fremde-sitzung");
    expect((await ereignisseVon(sp, "inh-b"))[0].versuche).toBe(0);

    const erg = await abarbeiten(sp, "inh-b", async (ev) => (ev.id === ID_1
      ? { status: 409, daten: { code: "MONAT_ABGESCHLOSSEN", text: "Monat zu." } }
      : { status: 200, daten: { ok: true, datum: "2026-12-13", zeit: "11:01" } }), { jetzt: () => T0 });
    expect(erg.ergebnisse[ID_1].art).toBe("abgelehnt");
    expect(erg.ergebnisse[ID_2].art).toBe("ok");
  });

  it("mitVorlaeufigen/stempelVorgang/stempelSchluessel mutieren den Bestand nicht; abmeldenAufraeumen schützt Wartende", async () => {
    const basis = { "p1|2026-12-12": { start: "22:00", startAm: "2026-12-12T21:00:00.000Z" } };
    const vor = mitVorlaeufigen(basis, "p1", [
      { id: ID_1, art: "ende", datum: "2026-12-12", zustand: "wartet", erfasstAm: "2026-12-13T05:00:00.000Z" },
    ]);
    expect(basis["p1|2026-12-12"].ende).toBeUndefined();
    expect(vor["p1|2026-12-12"].vorlaeufig).toBe(true);
    expect(vor["p1|2026-12-12"].ende).toBe("06:00");
    expect(stempelSchluessel("p1", { datum: "2026-12-12" }, "2026-12-13")).toBe("p1|2026-12-12");

    const v = stempelVorgang({ einstempeln: {}, dienstarten: [], abweichungen: {}, abwesenheiten: [] },
      { id: "p1" }, "2026-12-13", new Date(T0),
      [{ id: ID_2, art: "start", zustand: "wartet", erfasstAm: new Date(T0).toISOString() }]);
    expect(v.offen).toBe(true);

    const sp = speicherFluechtig();
    await erfassen(sp, { art: "start", inhaber: "inh-1", jetzt: new Date(T0), kennung: () => ID_1 });
    await erfassen(sp, { art: "ende", inhaber: "inh-1", jetzt: new Date(T0 + 1000), kennung: () => ID_2 });
    await erfassen(sp, { art: "start", inhaber: "inh-2", jetzt: new Date(T0), kennung: () => ID_3 });
    await abarbeiten(sp, "inh-1", async (ev) => (ev.id === ID_1
      ? { status: 200, daten: { ok: true, datum: "2026-12-13", zeit: "11:00" } }
      : { status: 0, daten: null }), { jetzt: () => T0 });
    expect(await abmeldenAufraeumen(sp, "inh-1")).toBe(1);
    expect((await ereignisseVon(sp, "inh-1")).map((e) => e.id)).toEqual([ID_2]);
    expect((await ereignisseVon(sp, "inh-2")).map((e) => e.id)).toEqual([ID_3]);
  });
});

describe("2. Doppelstempel-Idempotenz (zeiterfassung.mjs & POST /api/stempeln)", () => {
  it("stempelEreignis normalisiert Kennung, klemmt Zukunftszeiten und markiert alte/abweichende Offline-Stempel", () => {
    const ein = new Date(T0);
    const bad = stempelEreignis({ clientEventId: "keine-uuid" }, ein);
    expect(bad.fehler).toBeTruthy();

    const zukunft = stempelEreignis({
      clientEventId: ID_1.toUpperCase(),
      offline: true,
      erfasstAm: new Date(T0 + UHR_TOLERANZ_MS + 60_000).toISOString(),
      gesendetAm: new Date(T0).toISOString(),
    }, ein);
    expect(zukunft.id).toBe(ID_1);
    expect(zukunft.zeitpunkt.getTime()).toBe(T0);
    expect(zukunft.markierungen).toContain("GERAETEZEIT_ABWEICHEND");

    const alt = stempelEreignis({
      clientEventId: ID_2,
      offline: true,
      erfasstAm: new Date(T0 - OFFLINE_MAX_ALTER_MS - 60_000).toISOString(),
      gesendetAm: new Date(T0).toISOString(),
    }, ein);
    expect(alt.markierungen).toContain("OFFLINE_ALT");
  });

  it("ereignisFinden erkennt Duplikate auch am zweiten Abschnitt und trennt nach Person", () => {
    const m = {
      einstempeln: {
        "p1|2026-12-12": { start: "06:00", ende: "10:00", ereignisStart: ID_1, abschnitt2: { start: "14:00", ereignisStart: ID_2 } },
      },
    };
    expect(ereignisFinden(m, "p1", ID_1, "2026-12-13")).toMatchObject({ art: "start", datum: "2026-12-12" });
    expect(ereignisFinden(m, "p1", ID_2, "2026-12-13")).toMatchObject({ art: "start", abschnitt: 2 });
    expect(ereignisFinden(m, "p2", ID_1, "2026-12-13")).toBeNull();
  });

  it("POST /api/stempeln: Wiederholung idempotent, Art-Widerspruch 422, Doppelstart 409, fremder Inhaber 409", async () => {
    const raum = "s24-17-stempeln";
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [betrieb("m1", [person("p1"), person("p2")])] }, { durch: "Test" });
    const t1 = (await sitzungAnlegen({ bestand: raum, name: "P1", rolle: "mitarbeiter", person: "p1", betrieb: 0, mandantId: "m1" }, 3600_000)).token;
    const t2 = (await sitzungAnlegen({ bestand: raum, name: "P2", rolle: "mitarbeiter", person: "p2", betrieb: 0, mandantId: "m1" }, 3600_000)).token;

    const erst = await apiDaten("stempeln", t1, { art: "start", clientEventId: ID_1 });
    expect(erst.http).toBe(200);
    expect(erst.ok).toBe(true);
    expect(erst.wiederholt).toBeUndefined();

    // Wiederholung derselben clientEventId: kein zweiter Stempel
    const wieder = await apiDaten("stempeln", t1, { art: "start", clientEventId: ID_1 });
    expect(wieder.http).toBe(200);
    expect(wieder.wiederholt).toBe(true);
    expect(wieder.zeit).toBe(erst.zeit);

    // Dieselbe Kennung für "ende": Widerspruch 422
    const wid = await apiDaten("stempeln", t1, { art: "ende", clientEventId: ID_1 });
    expect(wid.http).toBe(422);
    expect(wid.code).toBe("STEMPEL_EREIGNIS_WIDERSPRUCH");

    // Zweiter Start mit neuer ID: 409 STEMPEL_SCHON_EINGESTEMPELT
    const doppelt = await apiDaten("stempeln", t1, { art: "start", clientEventId: ID_2 });
    expect(doppelt.http).toBe(409);
    expect(doppelt.code).toBe("STEMPEL_SCHON_EINGESTEMPELT");

    // Warteschlange eines anderen Inhabers unter fremder Sitzung: 409 STEMPEL_FREMDE_SITZUNG
    const fremd = await apiDaten("stempeln", t2, { art: "start", clientEventId: ID_3, inhaber: erst.inhaber });
    expect(fremd.http).toBe(409);
    expect(fremd.code).toBe("STEMPEL_FREMDE_SITZUNG");
  });
});

describe("3. GENEHMIGT_DURCH_ZEITABLAUF=false & Klärungsbericht", () => {
  it("GENEHMIGT_DURCH_ZEITABLAUF ist strikt false; Bericht ist datensparsam, hash-gesichert und meldet fehlende Vollständigkeit", () => {
    expect(GENEHMIGT_DURCH_ZEITABLAUF).toBe(false);
    const m = betrieb("m1", [person("l1", "leitung", { personalnummer: "1001" })], {
      einstempeln: {
        "l1|2026-10-05": {
          start: "06:00", ende: "14:00",
          antraege: [{
            id: "ka-1", status: "offen", selbstKlaerung: true,
            vorschlag: { start: "06:00", ende: "15:00" }, grund: "Geheimer Freitext",
          }],
        },
      },
      monatsabschluss: {
        "2026-10": { abgeschlossen: true, revision: 1, abdruck: "deadbeef", stand: "2026-11-01T00:00:00.000Z" },
        "2026-11": { abgeschlossen: true },
        "2026-12": { abgeschlossen: true },
      },
    });

    const unvollst = klaerungsbericht(m, "2026-10");
    expect(unvollst.vollstaendig).toBe(false);
    expect(unvollst.unvollstaendigGrund).toBeTruthy();

    const bericht = klaerungsbericht(m, "2026-10", { klaerungsfrist: true });
    expect(bericht.vollstaendig).toBe(true);
    expect(bericht.summe).toEqual({ offen: 1, abgelaufen: 1 });
    expect(bericht.faelle[0]).toMatchObject({ art: "korrektur", tag: "2026-10-05", stand: "offen", person: { personalnummer: "1001" } });
    expect(JSON.stringify(bericht)).not.toContain("Geheimer Freitext");
    expect(JSON.stringify(bericht)).not.toContain("15:00");
    expect(JSON.stringify(bericht)).not.toContain("Person-l1");
    expect(berichtPasst(bericht)).toBe(true);
    expect(berichtPasst({ ...bericht, summe: { offen: 0, abgelaufen: 0 } })).toBe(false);
  });
});

describe("4. Klärungsfrist & Korrekturworkflow", () => {
  it("Frist endet nach 3 abgeschlossenen Monaten ab Antragsmonat, genehmigt aber nie durch Zeitablauf", () => {
    expect(KLAERUNGSFRIST_ABSCHLUESSE).toBe(3);
    expect(klaerungFristMonat("2026-10-15")).toBe("2026-12");

    const m = betrieb("m1", [person("l1", "leitung"), person("l2", "leitung")], {
      einstempeln: {
        "l1|2026-10-15": {
          start: "06:00", ende: "14:00",
          antraege: [{
            id: "ka-1", von: { personId: "l1", name: "L1", rolle: "leitung" },
            gestellt: "2026-10-16T08:00:00.000Z", vorschlag: { start: "06:00", ende: "15:00" },
            original: { start: "06:00", ende: "14:00" }, ist: { start: "06:00", ende: "14:00", bestaetigt: true },
            grund: "Übergabe dauerte eine Stunde länger als geplant.", status: "offen", selbstKlaerung: true,
            klaerungBis: "2026-12",
          }],
        },
      },
      erfassung: {
        "l1|2026-10-15": { start: "06:00", ende: "14:00", bestaetigt: true },
      },
      monatsabschluss: {
        "2026-09": { abgeschlossen: true },
        "2026-10": { abgeschlossen: false, verlauf: [{ art: "abschluss" }] },
        "2026-11": { abgeschlossen: true },
      },
    });
    expect(abschluesseSeit(m, "2026-10")).toBe(2);
    expect(klaerungsfristStand(m, m.einstempeln["l1|2026-10-15"].antraege[0], "2026-10-15")).toEqual({ bis: "2026-12", abschluesse: 2, abgelaufen: false });

    const nach3 = { ...m, monatsabschluss: { ...m.monatsabschluss, "2026-12": { abgeschlossen: true } } };
    expect(klaerungsfristStand(nach3, nach3.einstempeln["l1|2026-10-15"].antraege[0], "2026-10-15")).toEqual({ bis: "2026-12", abschluesse: 3, abgelaufen: true });
    expect(klaerungenImMonat(nach3, "2026-10", { nurMitFrist: true })).toEqual({ offen: 1, abgelaufen: 1 });
    expect(nach3.einstempeln["l1|2026-10-15"].antraege[0].status).toBe("offen");

    // Notweg ohne Kriterium -> 409; Auftrag durch Betroffene -> 403; durch andere Leitung -> danach Vermerk ohne Genehmigung
    const grundLang = "Datenrettungsauftrag nach dokumentiertem Ausfall des Stempelgeräts vor Ort.";
    expect(datenrettungVermerken(nach3, { art: "antrag", personId: "l1", datum: "2026-10-15", antragId: "ka-1" }, grundLang, new Date(T0)).code)
      .toBe(NOTWEG_OHNE_KRITERIUM);
    expect(datenrettungAuftragSetzen(nach3, { art: "antrag", personId: "l1", datum: "2026-10-15", antragId: "ka-1", grund: grundLang },
      { personId: "l1", rolle: "leitung" }, new Date(T0)).code).toBe(DATENRETTUNG_EIGENER_FALL);
    const mitAuftrag = datenrettungAuftragSetzen(nach3, { art: "antrag", personId: "l1", datum: "2026-10-15", antragId: "ka-1", grund: grundLang },
      { personId: "l2", rolle: "leitung" }, new Date(T0));
    expect("status" in mitAuftrag).toBe(false);
    const vermerkt = datenrettungVermerken(mitAuftrag.mandant, { art: "antrag", personId: "l1", datum: "2026-10-15", antragId: "ka-1" }, grundLang, new Date(T0));
    expect(vermerkt.antrag.status).toBe("offen");
    expect(vermerkt.mandant.erfassung["l1|2026-10-15"].ende).toBe("14:00");
    expect(datenrettungVermerken(vermerkt.mandant, { art: "antrag", personId: "l1", datum: "2026-10-15", antragId: "ka-1" }, grundLang, new Date(T0)).code)
      .toBe(NOTWEG_SCHON_VERMERKT);
  });

  it("antragEntscheiden: Zurückziehen nur durch antragstellende Person (403)", () => {
    const m = betrieb("m1", [person("p1"), person("p2", "leitung")], {
      einstempeln: { "p1|2026-12-12": { start: "06:00", startAm: "2026-12-12T05:00:00.000Z", ende: "14:00", endeAm: "2026-12-12T13:00:00.000Z" } },
      erfassung: { "p1|2026-12-12": { start: "06:00", ende: "14:00", bestaetigt: true } },
    });
    const gestellt = antragStellen(m, { personId: "p1", rolle: "mitarbeiter" },
      { datum: "2026-12-12", start: "06:00", ende: "14:30", grund: "Übergabe hat dreißig Minuten länger gedauert." },
      new Date(T0), "ka-99", "2026-12-13");
    expect("status" in gestellt).toBe(false);
    const fremd = antragEntscheiden(gestellt.mandant, { personId: "p1", datum: "2026-12-12", antragId: "ka-99", entscheidung: "zurueckgezogen" },
      { personId: "p2", rolle: "leitung" }, new Date(T0), "k-1");
    expect(fremd.status).toBe(403);
    const eigen = antragEntscheiden(gestellt.mandant, { personId: "p1", datum: "2026-12-12", antragId: "ka-99", entscheidung: "zurueckgezogen" },
      { personId: "p1", rolle: "mitarbeiter" }, new Date(T0), "k-1");
    expect(eigen.antrag.status).toBe("zurueckgezogen");
  });
});

describe("5. Rollen- und Cross-Tenant-Schutz (rueckmeldung.mjs & stempelpuffer.js)", () => {
  it("stempelpuffer.js trennt erneutSenden/verwerfen strikt nach Inhaber", async () => {
    const sp = speicherFluechtig();
    await erfassen(sp, { art: "start", inhaber: "inh-a", jetzt: new Date(T0), kennung: () => ID_1 });
    await abarbeiten(sp, "inh-a", async () => ({ status: 400, daten: { text: "Abgelehnt." } }), { jetzt: () => T0 });
    expect(await erneutSenden(sp, ID_1, "inh-b")).toBe(false);
    expect(await verwerfen(sp, ID_1, "inh-b")).toBe(false);
    expect(await erneutSenden(sp, ID_1, "inh-a")).toBe(true);
    expect(await verwerfen(sp, ID_1, "inh-a")).toBe(false); // wartend nie verwerfbar
  });

  it("rueckmeldung.mjs: Cross-Tenant- und Rollenschutz + S-4 raumFreigabe auch bei bearbeiten()", async () => {
    const raum = "s24-17-rm";
    const pilot = { preisgestaltung: { pilot: { seit: "2026-12-01", von: "betreiber", grund: "Test" } } };
    await B.bestandSchreiben(laden(), raum, {
      version: 9,
      mandanten: [
        betrieb("m1", [person("l1", "leitung"), person("a1", "mitarbeiter")], pilot),
        betrieb("m2", [person("l2", "leitung")], pilot),
      ],
    }, { durch: "Test" });
    const tL1 = (await sitzungAnlegen({ bestand: raum, name: "L1", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" }, 3600_000)).token;
    const tA1 = (await sitzungAnlegen({ bestand: raum, name: "A1", rolle: "mitarbeiter", person: "a1", betrieb: 0, mandantId: "m1" }, 3600_000)).token;
    const tL2 = (await sitzungAnlegen({ bestand: raum, name: "L2", rolle: "leitung", person: "l2", betrieb: 1, mandantId: "m2" }, 3600_000)).token;
    const K = await import("../server/lib/konten.mjs");
    const ZF = await import("../server/lib/zweifaktor.mjs");
    const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
    const btSchluessel = "pruef-s24-17-bt";
    await K.kontoSchreiben(laden(), btSchluessel, {
      bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const btFid = BZ.betreiberZweifaktorId(btSchluessel);
    const btEin = await ZF.zweifaktorBeginnen(laden(), btFid, { name: "Betreiber" });
    const btGeheim = ZF.base32Dekodieren(btEin.geheimnis);
    const vorMs = Date.now() - 60_000;
    let btSchritt = ZF.schrittZu(vorMs);
    await ZF.zweifaktorBestaetigen(laden(), btFid, ZF.hotp(btGeheim, btSchritt), vorMs);
    const btCode = () => {
      const minSchritt = ZF.schrittZu(Date.now()) - 1;
      btSchritt = Math.max(btSchritt + 1, minSchritt);
      return ZF.hotp(btGeheim, btSchritt);
    };
    const tBetr = (await sitzungAnlegen({ bestand: raum, name: "Betreiber", rolle: "betreiber", konto: btSchluessel, zweifaktor: true }, 3600_000)).token;
    const tL1Ohne2FA = (await sitzungAnlegen({ bestand: raum, name: "L1", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", zweifaktor: false }, 3600_000)).token;

    const erstellt = await apiRm(tA1, { aktion: "melden", art: "fehler", text: "Prüfe Isolation." });
    expect(erstellt.http).toBe(201);
    const eintragId = erstellt.eintrag.id;

    // Leitung im selben Betrieb & Leitung im anderen Betrieb sehen/löschen fremde Meldung nicht
    expect((await apiRm(tL1)).eintraege).toEqual([]);
    expect((await apiRm(tL1, { aktion: "loeschen", id: eintragId })).http).toBe(404);
    expect((await apiRm(tL2)).eintraege).toEqual([]);
    expect((await apiRm(tL2, { aktion: "loeschen", id: eintragId })).http).toBe(404);
    // Kunde darf nicht bearbeiten
    expect((await apiRm(tL1, { aktion: "bearbeiten", raum, mandantId: "m1", id: eintragId, status: "erledigt" })).http).toBe(400);
    // Rollenpflicht 2FA: Leitung ohne zweiten Faktor -> 401
    process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
    try {
      expect((await apiRm(tL1Ohne2FA)).http).toBe(401);
    } finally {
      delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
    }

    // S-4: bei nicht freigegebenem Raum darf auch bearbeiten() nicht schreiben (503 statt 200)
    const LB = await import("../server/lib/loeschbuch.mjs");
    await laden().setJSON(LB.LOESCHBUCH_ANKER, { ungueltig: true });
    LB.loeschbuchVergessen();
    process.env.CENTRIC_LOESCHBUCH = "true";
    try {
      expect((await apiRm(tBetr)).betriebe).toEqual([]);
      const gesperrt = await apiRm(tBetr, { aktion: "bearbeiten", raum, mandantId: "m1", id: eintragId, status: "erledigt", zweifaktor: btCode() });
      expect(gesperrt.http).toBe(503);
      expect(gesperrt.code).toBe("VORUEBERGEHEND");
    } finally {
      delete process.env.CENTRIC_LOESCHBUCH;
      await laden().delete(LB.LOESCHBUCH_ANKER);
      LB.loeschbuchVergessen();
    }

    // Nach Freigabe darf Betreiber mit 2FA bearbeiten
    const ok = await apiRm(tBetr, { aktion: "bearbeiten", raum, mandantId: "m1", id: eintragId, status: "in_arbeit", antwort: "In Prüfung.", zweifaktor: btCode() });
    expect(ok.http).toBe(200);
    expect((await apiRm(tA1)).eintraege[0]).toMatchObject({ id: eintragId, status: "in_arbeit", antwort: "In Prüfung." });
  });
});
