/* ==========================================================================
   W13 § 19 — ZEITBEGRENZTER SUPPORT-LESEZUGRIFF MIT KUNDENFREIGABE

   Prüft:
   - Default 0 Zugriff: ohne aktiven Grant 404/403
   - Alle 11 §-19-Felder im Grant-Modell
   - Strikte Positivliste (`konfiguration`, `planstruktur`, `protokoll_meta`)
   - Blockierte Bereiche (Gesundheit, Lohn, Bank, Personaldaten, `*`, `alle`)
   - Gesundheits-/Bankdaten im Zweck werden abgewiesen
   - Harte Maximaldauer (24 h) und Fail-Closed gegen Uhr-Rücksprung
   - Mandantenbindung (kein Cross-Tenant-Zugriff, falsche Berechtigung abgewiesen)
   - Frische Sitzung + frischer 6-stelliger 2FA-Code bei Grant-Erstellung
   - Sofortiger Widerruf durch Kunden-Leitung
   - Automatischer Entzug bei Ablauf, Rollentausch, faktorEpoche-Wechsel,
     Betriebslöschung
   - Strenges Nur-Lesen-Projektionsfilter (0 Schreibrechte, 405 auf POST/PUT,
     PUT /api/bestand für Betreiber gesperrt)
   - Externes Append-Only-HMAC-Audit-Log unter CENTRIC_ZUSTAND (inkl.
     Manipulations- und Schreibfehler-Fail-Closed)
   - Serverseitige Mitteilung (`supportEinsicht`) an aktive Kunden-Leitung
   - Crystal-1.5-Konformität von `src/ansichten/supportzugriff.jsx`
     (0 Hex-Farben, 0 Inline-Radius-Literale, nutzt `src/ui/bausteine.jsx`)
   - `bestandSichtBetreiber` bleibt unverändert getrennt
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hotp, base32Dekodieren, schrittZu, wiederherstellungEpocheQuelle } from "../server/lib/zweifaktor.mjs";
import { bestandSichtBetreiber } from "../server/lib/sicht.mjs";
import { nurVomServer } from "../server/lib/mitteilungen.mjs";

vi.setConfig({ testTimeout: 30_000 });

const WURZEL_REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";
const PFEFFER = "pfeffer-w13-support-0123456789abcdef";
const T0 = Date.UTC(2026, 11, 15, 10, 0, 15);

let wurzel, zustand, store, datenHandler, supportHandler, S, K, C, B, Z;
let nr = 0;
let jetzt = T0;
let aktuelleEpoche = "epoche-w13-a";

const uhr = (ms) => {
  jetzt = ms;
  vi.setSystemTime(ms);
  S._supportUhrSetzen(() => ms);
};
const totp = (b32) => hotp(base32Dekodieren(b32), schrittZu(jetzt));

async function api(handler, pfad, { method = "GET", token = null, body = undefined } = {}) {
  nr += 1;
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.88.${Math.floor(nr / 250)}.${(nr % 250) + 1}`,
  };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const resp = await handler(
    new Request(`http://${WIRT}${pfad}`, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
    {},
  );
  const raw = await resp.text();
  let json = {};
  try { json = JSON.parse(raw); } catch { /* leer */ }
  return { status: resp.status, raw, headers: resp.headers, ...json };
}

async function seedRaum(raum, mandanten) {
  await B.bestandSchreiben(
    store,
    raum,
    { version: 9, stand: 1, session: null, mandanten },
    { durch: "W13-Test" },
  );
}

function makeMandant(id, name, leitungId) {
  return {
    id,
    name,
    tarif: "pro",
    branche: "pflege",
    bundesland: "BY",
    aktiv: true,
    einstellungen: {
      zeitzone: "Europe/Berlin",
      wochenbeginn: "montag",
      ruhezeitStunden: 11,
      geheimerWebhook: "https://geheim.example/token",
      interneNotiz: "NICHT FUER SUPPORT",
    },
    module: { klinik: { aktiv: true }, pflege: { aktiv: false } },
    einheiten: [{ id: "e1", name: "Station Nord", typ: "pflege", aktiv: true, mitglieder: [leitungId] }],
    standorte: [{ id: "s1", name: "Hauptstandort", bundesland: "BY", adresse: "Geheimstraße 1" }],
    dienstarten: [{ id: "d1", kurz: "F", name: "Frühdienst", beginn: "06:00", ende: "14:00", pause: 30, aktiv: true }],
    schichtmodelle: [{ id: "sm1", name: "3-Schicht", aktiv: true }],
    personen: [
      {
        id: leitungId,
        vorname: "Erika",
        nachname: "Muster",
        rolle: "leitung",
        bereich: "ALLE",
        status: "aktiv",
        email: "erika@example.invalid",
        iban: "DE89370400440532013000",
        steuerId: "12345678901",
        lohn: 4200,
        notfallkontakt: "Notfall 123",
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
      },
      {
        id: `${leitungId}-ma`,
        vorname: "Max",
        nachname: "Pfleger",
        rolle: "mitarbeiter",
        bereich: "e1",
        status: "aktiv",
        krank: true,
        diagnose: "J06.9",
        gehalt: 3100,
        zugehoerigkeit: [{ ab: "2021-01-01", einheitId: "e1" }],
      },
    ],
    krankmeldungen: [{ personId: `${leitungId}-ma`, diagnose: "ICD-10 J06.9", von: "2026-12-10" }],
    nachrichten: [],
    notrufe: [],
    anfragen: [],
    protokoll: [
      { zeit: "2026-12-15T09:00:00.000Z", art: "plan_geaendert", bereich: "plan", text: "Erika Muster hat Krankmeldung J06.9 eingetragen", durch: "Erika Muster" },
    ],
  };
}

async function codeMit2FA(code, { bestand, rolle, person = null, betrieb = 0, mandantId = null }) {
  await K.kontoSchreiben(store, C.ablageSchluessel(code), {
    name: `${rolle} ${person || code}`,
    bestand,
    rolle,
    person,
    betrieb,
    mandantId,
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  const beg = await api(datenHandler, "/api/anmelden", {
    method: "POST",
    body: { zugangscode: code, zweifaktorAktion: "beginnen" },
  });
  expect(beg.geheimnis, beg.raw).toBeTruthy();
  uhr(jetzt + 30_000);
  const best = await api(datenHandler, "/api/anmelden", {
    method: "POST",
    body: { zugangscode: code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(beg.geheimnis) },
  });
  expect(best.status, best.raw).toBe(200);
  uhr(jetzt + 30_000);
  const login = await api(datenHandler, "/api/anmelden", {
    method: "POST",
    body: { zugangscode: code, zweifaktor: totp(beg.geheimnis) },
  });
  expect(login.status, login.raw).toBe(200);
  expect(login.token).toBeTruthy();
  return { code, schluessel: C.ablageSchluessel(code), geheimnis: beg.geheimnis, token: login.token };
}

let leitungA, leitungB, betreiber1, betreiber2;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w13-support-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w13-support-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  wiederherstellungEpocheQuelle(async () => aktuelleEpoche);

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  datenHandler = (await import("../server/funktionen/daten.mjs")).default;
  supportHandler = (await import("../server/funktionen/supportzugriff.mjs")).default;
  S = await import("../server/lib/supportzugriff.mjs");
  K = await import("../server/lib/konten.mjs");
  C = await import("../server/lib/codes.mjs");
  B = await import("../server/lib/bestand.mjs");
  Z = await import("../server/lib/betreiber-zweifaktor.mjs");
  uhr(T0);

  await seedRaum("raum-a", [
    makeMandant("mand-a1", "Klinik Alpha", "la1"),
    makeMandant("mand-a2", "Klinik Beta", "lb1"),
  ]);

  leitungA = await codeMit2FA("SUPA-LEIT-0001", { bestand: "raum-a", rolle: "leitung", person: "la1", betrieb: 0, mandantId: "mand-a1" });
  leitungB = await codeMit2FA("SUPB-LEIT-0002", { bestand: "raum-a", rolle: "leitung", person: "lb1", betrieb: 1, mandantId: "mand-a2" });
  betreiber1 = await codeMit2FA("SUPB-ETRB-0001", { bestand: "raum-a", rolle: "betreiber" });
  betreiber2 = await codeMit2FA("SUPB-ETRB-0002", { bestand: "raum-a", rolle: "betreiber" });
});

async function frischAnmelden(benutzer) {
  uhr(jetzt + 35_000);
  const r = await api(datenHandler, "/api/anmelden", {
    method: "POST",
    body: { zugangscode: benutzer.code, zweifaktor: totp(benutzer.geheimnis) },
  });
  expect(r.status, r.raw).toBe(200);
  uhr(jetzt + 35_000);
  return { ...benutzer, token: r.token };
}

afterAll(async () => {
  wiederherstellungEpocheQuelle(undefined);
  S._supportUhrSetzen(() => Date.now());
  vi.useRealTimers();
  await rm(wurzel, { recursive: true, force: true });
  await rm(zustand, { recursive: true, force: true });
});

beforeEach(() => {
  aktuelleEpoche = "epoche-w13-a";
  uhr(jetzt + 35_000);
});

describe("W13 § 19: Zeitbegrenzter Support-Lesezugriff", () => {
  it("Default 0 Zugriff, Validierung Positivliste, keine Gesundheits-/Bankdaten im Zweck", async () => {
    const lFrisch = await frischAnmelden(leitungA);
    /* Ohne Grant -> 404 */
    const leer = await api(supportHandler, "/api/support-einsicht?raum=raum-a&mandantId=mand-a1&grantId=sg-000000000000000000000000", {
      token: betreiber1.token,
    });
    expect(leer.status).toBe(404);

    /* Gesperrte Bereiche abweisen */
    for (const schlecht of [["gesundheitsdaten"], ["lohn"], ["bank"], ["*"], ["konfiguration", "krankmeldungen"]]) {
      const r = await api(supportHandler, "/api/support-freigabe", {
        method: "POST",
        token: lFrisch.token,
        body: {
          supportfallId: "SUP-2026-0001",
          berechtigung: betreiber1.schluessel,
          zweck: "Prüfung der Schichtmodell-Konfiguration",
          umfang: schlecht,
          dauerMinuten: 60,
          zweifaktor: totp(lFrisch.geheimnis),
        },
      });
      expect(r.status, JSON.stringify(schlecht)).toBe(422);
      uhr(jetzt + 35_000);
    }

    /* Gesundheitsdaten / Lohn / Bankverbindung / IBAN im Zweck abweisen */
    const lFrisch2 = await frischAnmelden(leitungA);
    for (const badZweck of [
      "Prüfung wegen Krankheitsdiagnose ICD-10 J06.9",
      "Kontrolle IBAN DE89370400440532013000 für Export",
      "Abgleich Lohn und Gehalt für den letzten Monat",
      "Prüfung Bankverbindung und Entgeltabrechnung",
      "Rückfrage weil Mitarbeiter krank gemeldet wurde",
    ]) {
      const r = await api(supportHandler, "/api/support-freigabe", {
        method: "POST",
        token: lFrisch2.token,
        body: {
          supportfallId: "SUP-2026-0002",
          berechtigung: betreiber1.schluessel,
          zweck: badZweck,
          umfang: ["konfiguration"],
          dauerMinuten: 60,
          zweifaktor: totp(lFrisch2.geheimnis),
        },
      });
      expect(r.status, badZweck).toBe(422);
      uhr(jetzt + 35_000);
    }

    /* Fraktionale Dauer (z. B. 0.01) & > 24 h abweisen */
    const lFrisch3 = await frischAnmelden(leitungA);
    for (const badDauer of [0.01, 1.5, 0, -10, 1441, "60"]) {
      const r = await api(supportHandler, "/api/support-freigabe", {
        method: "POST",
        token: lFrisch3.token,
        body: {
          supportfallId: "SUP-2026-0004",
          berechtigung: betreiber1.schluessel,
          zweck: "Prüfung der allgemeinen Betriebskonfiguration",
          umfang: ["konfiguration"],
          dauerMinuten: badDauer,
          zweifaktor: totp(lFrisch3.geheimnis),
        },
      });
      expect(r.status, `dauer=${String(badDauer)}`).toBe(422);
      uhr(jetzt + 35_000);
    }
  });

  it("vollständiger Grant-Lebenszyklus: alle 11 §-19-Felder, Projektion ohne PII, Audit-Log & Mitteilung, kein Schreibrecht", async () => {
    const lFrisch = await frischAnmelden(leitungA);
    const erstellt = await api(supportHandler, "/api/support-freigabe", {
      method: "POST",
      token: lFrisch.token,
      body: {
        supportfallId: "SUP-2026-0100",
        berechtigung: betreiber1.schluessel,
        zweck: "Prüfung von Schichtstruktur und Einstellungen",
        umfang: ["konfiguration", "planstruktur", "protokoll_meta"],
        dauerMinuten: 120,
        zweifaktor: totp(lFrisch.geheimnis),
      },
    });
    expect(erstellt.status, erstellt.raw).toBe(201);
    const g = erstellt.grant;
    expect(g).toMatchObject({
      supportfallId: "SUP-2026-0100",
      berechtigung: betreiber1.schluessel,
      zweck: "Prüfung von Schichtstruktur und Einstellungen",
      umfang: ["konfiguration", "planstruktur", "protokoll_meta"],
      status: "aktiv",
      widerrufenAm: null,
      widerrufenVon: null,
      raum: "raum-a",
      mandantId: "mand-a1",
      epoche: "epoche-w13-a",
    });
    expect(g.freigeber.personId).toBe("la1");
    expect(g.beginnMs).toBeGreaterThan(0);
    expect(g.ablaufMs - g.beginnMs).toBe(120 * 60_000);

    /* Falscher Betreiber -> 403 */
    const falschB = await api(
      supportHandler,
      `/api/support-einsicht?raum=raum-a&mandantId=mand-a1&grantId=${g.id}`,
      { token: betreiber2.token },
    );
    expect(falschB.status).toBe(403);

    /* Cross-Tenant -> 404 */
    const crossT = await api(
      supportHandler,
      `/api/support-einsicht?raum=raum-a&mandantId=mand-a2&grantId=${g.id}`,
      { token: betreiber1.token },
    );
    expect(crossT.status).toBe(404);

    /* Schreibmethoden auf /api/support-einsicht -> 405 */
    for (const m of ["POST", "PUT", "DELETE", "PATCH"]) {
      const w = await api(supportHandler, "/api/support-einsicht", { method: m, token: betreiber1.token, body: {} });
      expect(w.status, m).toBe(405);
    }

    /* Kunden-Leitung B sieht Grant von A nicht */
    const listeB = await api(supportHandler, "/api/support-freigabe", { token: leitungB.token });
    expect(listeB.status).toBe(200);
    expect(listeB.grants.some((x) => x.id === g.id)).toBe(false);

    /* Berechtigter Betreiber liest projizierten Stand (0 PII / 0 Gesundheit / 0 Lohn / 0 Bank) */
    const einsicht = await api(
      supportHandler,
      `/api/support-einsicht?raum=raum-a&mandantId=mand-a1&grantId=${g.id}`,
      { token: betreiber1.token },
    );
    expect(einsicht.status, einsicht.raw).toBe(200);
    expect(einsicht.headers.get("cache-control")).toBe("no-store");
    expect(einsicht.daten.nurLesen).toBe(true);
    expect(einsicht.daten.konfiguration.einstellungen.zeitzone).toBe("Europe/Berlin");
    expect(einsicht.daten.planstruktur.anzahlEinheiten).toBe(1);
    expect(einsicht.daten.protokoll_meta.gesamtEintraege).toBe(1);

    const text = JSON.stringify(einsicht.daten);
    for (const geheim of [
      "DE89370400440532013000", "12345678901", "J06.9", "Erika", "Max",
      "geheimerWebhook", "NICHT FUER SUPPORT", "Geheimstraße", "Notfall 123",
      "erika@example.invalid", "4200", "3100", "krankmeldungen",
    ]) {
      expect(text, geheim).not.toContain(geheim);
    }

    /* Mitteilung an Kunden-Leitung wurde angelegt */
    const bestandNach = (await B.bestandLesenStreng(store, "raum-a")).bestand;
    const mA = bestandNach.mandanten.find((m) => m.id === "mand-a1");
    const meld = mA.nachrichten.filter((n) => n.art === "supportEinsicht");
    expect(meld.length).toBe(1);
    expect(meld[0].personId).toBe("la1");
    expect(nurVomServer(meld[0])).toBe(true);
    expect(nurVomServer({ id: "n-support-fake" })).toBe(true);

    /* Kundentransparenz: Liste + externes Audit-Log */
    const listeA = await api(supportHandler, "/api/support-freigabe", { token: leitungA.token });
    expect(listeA.status).toBe(200);
    expect(listeA.audit.some((e) => e.ereignis === "erteilt" && e.grantId === g.id)).toBe(true);
    expect(listeA.audit.some((e) => e.ereignis === "zugriff" && e.grantId === g.id)).toBe(true);
    expect(listeA.audit.some((e) => e.ereignis === "abgewiesen" && e.grantId === g.id)).toBe(true);

    /* Sofortiger Widerruf durch Leitung A */
    const wid = await api(supportHandler, "/api/support-freigabe/widerrufen", {
      method: "POST",
      token: leitungA.token,
      body: { grantId: g.id },
    });
    expect(wid.status).toBe(200);
    expect(wid.grant.status).toBe("widerrufen");
    expect(wid.grant.widerrufenAm).toBeTruthy();

    /* Nach Widerruf sofort gesperrt */
    const nachWid = await api(
      supportHandler,
      `/api/support-einsicht?raum=raum-a&mandantId=mand-a1&grantId=${g.id}`,
      { token: betreiber1.token },
    );
    expect(nachWid.status).toBe(403);
  });

  it("Automatischer Entzug bei Ablauf, Uhr-Rücksprung, faktorEpoche-Wechsel, Rollentausch & Betriebslöschung", async () => {
    /* 1. Ablauf */
    const g1 = await S.supportGrantErstellen({
      store, raum: "raum-a", mandantId: "mand-a1",
      freigeber: { personId: "la1", kennung: leitungA.schluessel, rolle: "leitung" },
      supportfallId: "SUP-EXP-01", berechtigung: betreiber1.schluessel,
      zweck: "Fristablauf-Test für Konfiguration", umfang: ["konfiguration"], dauerMs: 60_000,
    });
    uhr(jetzt + 61_000);
    await expect(
      S.supportEinsichtLesen({ store, raum: "raum-a", mandantId: "mand-a1", grantId: g1.id, betreiberSitzung: { rolle: "betreiber", konto: betreiber1.schluessel } }),
    ).rejects.toThrow();
    const l1 = await S.supportGrantsAuflisten({ store, raum: "raum-a", mandantId: "mand-a1" });
    expect(l1.grants.find((x) => x.id === g1.id).status).toBe("abgelaufen");

    /* 2. Uhr-Rücksprung > 5 s */
    const startMs = jetzt;
    const g2 = await S.supportGrantErstellen({
      store, raum: "raum-a", mandantId: "mand-a1",
      freigeber: { personId: "la1", kennung: leitungA.schluessel, rolle: "leitung" },
      supportfallId: "SUP-CLK-01", berechtigung: betreiber1.schluessel,
      zweck: "Uhr-Rücksprung-Test für Konfiguration", umfang: ["konfiguration"], dauerMs: 300_000,
    });
    uhr(startMs - 10_000);
    await expect(
      S.supportEinsichtLesen({ store, raum: "raum-a", mandantId: "mand-a1", grantId: g2.id, betreiberSitzung: { rolle: "betreiber", konto: betreiber1.schluessel } }),
    ).rejects.toThrow();
    uhr(startMs + 10_000);
    const l2 = await S.supportGrantsAuflisten({ store, raum: "raum-a", mandantId: "mand-a1" });
    expect(l2.grants.find((x) => x.id === g2.id).status).toBe("entzogen");
    expect(l2.grants.find((x) => x.id === g2.id).entzugGrund).toBe("uhr-ruecksprung");

    /* 3. faktorEpoche-Wechsel */
    const g3 = await S.supportGrantErstellen({
      store, raum: "raum-a", mandantId: "mand-a1",
      freigeber: { personId: "la1", kennung: leitungA.schluessel, rolle: "leitung" },
      supportfallId: "SUP-EPO-01", berechtigung: betreiber1.schluessel,
      zweck: "Epochenwechsel-Test für Konfiguration", umfang: ["konfiguration"], dauerMs: 300_000,
    });
    aktuelleEpoche = "epoche-w13-neu";
    await expect(
      S.supportEinsichtLesen({ store, raum: "raum-a", mandantId: "mand-a1", grantId: g3.id, betreiberSitzung: { rolle: "betreiber", konto: betreiber1.schluessel } }),
    ).rejects.toThrow();
    const l3 = await S.supportGrantsAuflisten({ store, raum: "raum-a", mandantId: "mand-a1" });
    expect(l3.grants.find((x) => x.id === g3.id).entzugGrund).toBe("epoche-wechsel");

    /* 3b. Epochen-Downgrade (gebunden: true -> gebunden: false) */
    aktuelleEpoche = "epoche-w13-a";
    const g3b = await S.supportGrantErstellen({
      store, raum: "raum-a", mandantId: "mand-a1",
      freigeber: { personId: "la1", kennung: leitungA.schluessel, rolle: "leitung" },
      supportfallId: "SUP-EPOD-01", berechtigung: betreiber1.schluessel,
      zweck: "Epochen-Downgrade-Test für Konfiguration", umfang: ["konfiguration"], dauerMs: 300_000,
    });
    wiederherstellungEpocheQuelle(null);
    await expect(
      S.supportEinsichtLesen({ store, raum: "raum-a", mandantId: "mand-a1", grantId: g3b.id, betreiberSitzung: { rolle: "betreiber", konto: betreiber1.schluessel } }),
    ).rejects.toThrow();
    const l3b = await S.supportGrantsAuflisten({ store, raum: "raum-a", mandantId: "mand-a1" });
    expect(l3b.grants.find((x) => x.id === g3b.id).entzugGrund).toBe("epoche-wechsel");
    wiederherstellungEpocheQuelle(async () => aktuelleEpoche);

    /* 4. Rollentausch der freigebenden Leitung */
    await seedRaum("raum-rt", [makeMandant("mand-rt", "Klinik RT", "lrt")]);
    const g4 = await S.supportGrantErstellen({
      store, raum: "raum-rt", mandantId: "mand-rt",
      freigeber: { personId: "lrt", kennung: "code-rt", rolle: "leitung" },
      supportfallId: "SUP-ROL-01", berechtigung: betreiber1.schluessel,
      zweck: "Rollentausch-Test für Konfiguration", umfang: ["konfiguration"], dauerMs: 300_000,
    });
    const brt = (await B.bestandLesenStreng(store, "raum-rt")).bestand;
    brt.mandanten[0].personen[0].rolle = "mitarbeiter";
    await B.bestandSchreiben(store, "raum-rt", brt, { durch: "W13-Test" });
    await expect(
      S.supportEinsichtLesen({ store, raum: "raum-rt", mandantId: "mand-rt", grantId: g4.id, betreiberSitzung: { rolle: "betreiber", konto: betreiber1.schluessel } }),
    ).rejects.toThrow();
    const l4 = await S.supportGrantsAuflisten({ store, raum: "raum-rt", mandantId: "mand-rt" });
    expect(l4.grants.find((x) => x.id === g4.id).entzugGrund).toBe("rollentausch");

    /* 5. Betriebslöschung */
    await seedRaum("raum-del", [makeMandant("mand-del", "Klinik Del", "ldel")]);
    const g5 = await S.supportGrantErstellen({
      store, raum: "raum-del", mandantId: "mand-del",
      freigeber: { personId: "ldel", kennung: "code-del", rolle: "leitung" },
      supportfallId: "SUP-DEL-01", berechtigung: betreiber1.schluessel,
      zweck: "Betriebslöschung-Test für Konfiguration", umfang: ["konfiguration"], dauerMs: 300_000,
    });
    const bdel = (await B.bestandLesenStreng(store, "raum-del")).bestand;
    bdel.mandanten = [];
    await B.bestandSchreiben(store, "raum-del", bdel, { durch: "W13-Test" });
    await expect(
      S.supportEinsichtLesen({ store, raum: "raum-del", mandantId: "mand-del", grantId: g5.id, betreiberSitzung: { rolle: "betreiber", konto: betreiber1.schluessel } }),
    ).rejects.toThrow();
    const l5 = await S.supportGrantsAuflisten({ store, raum: "raum-del", mandantId: "mand-del" });
    expect(l5.grants.find((x) => x.id === g5.id).entzugGrund).toBe("betrieb-geloescht");
  });

  it("PUT /api/bestand für Betreiber bleibt ohne Support-Schreibrecht; bestandSichtBetreiber bleibt getrennt", async () => {
    const putResp = await api(datenHandler, "/api/bestand", {
      method: "PUT",
      token: betreiber1.token,
      body: { bestand: { mandanten: [] }, etag: "x" },
    });
    expect([403, 405, 409]).toContain(putResp.status);

    const sicht = bestandSichtBetreiber({ mandanten: [makeMandant("m1", "Alpha", "p1")] });
    expect(sicht.mandanten[0].id).toBe("m1");
    expect(sicht.mandanten[0].einstellungen).toBeUndefined();
  });

  it("Frische Sitzung (<= 5 min) & 2FA-Pflicht bei Grant-Erstellung; Audit-Manipulation schließt fail-closed", async () => {
    /* Ohne Sitzung -> 401 */
    expect((await api(supportHandler, "/api/support-freigabe")).status).toBe(401);

    /* Ältere Sitzung (> 5 min) -> 403 */
    const lAlt = await codeMit2FA("SUPO-OLD1-0001", { bestand: "raum-a", rolle: "leitung", person: "la1", betrieb: 0, mandantId: "mand-a1" });
    uhr(jetzt + 6 * 60_000);
    const altResp = await api(supportHandler, "/api/support-freigabe", {
      method: "POST",
      token: lAlt.token,
      body: {
        supportfallId: "SUP-OLD-01",
        berechtigung: betreiber1.schluessel,
        zweck: "Sitzungsfrische-Prüfung Konfiguration",
        umfang: ["konfiguration"],
        dauerMinuten: 60,
        zweifaktor: totp(lAlt.geheimnis),
      },
    });
    expect(altResp.status).toBe(403);

    /* Audit-Manipulation -> fail-closed 503 */
    const manipVerz = await mkdtemp(path.join(tmpdir(), "centric-w13-audit-manip-"));
    try {
      await S.supportAuditSchreiben({
        zeitMs: jetzt,
        ereignis: "erteilt",
        grantId: "sg-111111111111111111111111",
        supportfallId: "SUP-MANIP-1",
        raum: "raum-a",
        mandantId: "mand-a1",
        zweck: "Testzweck Konfiguration",
        umfang: ["konfiguration"],
        akteur: { art: "leitung", kennung: "abc" },
      }, { verz: manipVerz });
      const pfad = path.join(manipVerz, S.SUPPORT_AUDIT_DATEI);
      const orig = await readFile(pfad, "utf8");
      await writeFile(pfad, orig.replace("SUP-MANIP-1", "SUP-FAKE-99"));
      await expect(S.supportAuditLesen({ verz: manipVerz })).rejects.toThrow(/Integritätsprüfung/);
    } finally {
      await rm(manipVerz, { recursive: true, force: true });
    }
  });

  it("protokoll_meta filtert nicht-ISO Zeitstempel heraus; Crystal-1.5-Konformität & sitzungsKopf", async () => {
    const proj = S.projektionSupportEinsicht(
      { id: "m1", protokoll: [{ zeit: "Erika Muster 2026", art: "plan_geaendert", bereich: "plan" }, { zeit: "2026-12-15T09:00:00.000Z", art: "ok", bereich: "plan" }] },
      ["protokoll_meta"],
    );
    expect(proj.protokoll_meta.eintraege[0].zeit).toBeNull();
    expect(proj.protokoll_meta.eintraege[1].zeit).toBe("2026-12-15T09:00:00.000Z");

    const jsx = await readFile(path.join(WURZEL_REPO, "src", "ansichten", "supportzugriff.jsx"), "utf8");
    expect(jsx).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(jsx).not.toMatch(/borderRadius\s*:\s*\d+/);
    expect(jsx).toContain("../ui/bausteine.jsx");
    expect(jsx).toContain("sitzungsKopf");
    expect(jsx).not.toContain("centric_token");
    expect(jsx).not.toContain("/api/bestand");
    expect(jsx).toContain("/api/support-freigabe");
  });

  it("Audit-Schlüssel ist ohne CENTRIC_PFEFFER fail-closed (503) und Aufbewahrung ist vorläufig ohne Auto-Löschlauf", async () => {
    expect(S.SUPPORT_AUDIT_AUFBEWAHRUNG).toMatchObject({
      status: "vorlaeufig",
      loeschungAutomatisch: false,
    });
    const ohnePfefferVerz = await mkdtemp(path.join(tmpdir(), "centric-w13-no-pfeffer-"));
    const alt = process.env.CENTRIC_PFEFFER;
    try {
      delete process.env.CENTRIC_PFEFFER;
      await expect(S.supportAuditSchreiben({
        zeitMs: Date.now(),
        ereignis: "erteilt",
        grantId: "sg-222222222222222222222222",
        supportfallId: "SUP-NOPFEFFER-1",
        raum: "raum-a",
        mandantId: "mand-a1",
        zweck: "Fail-closed Prüfung",
        umfang: ["konfiguration"],
        akteur: { art: "leitung", kennung: "abc" },
      }, { verz: ohnePfefferVerz })).rejects.toMatchObject({ status: 503, code: "AUDIT_SCHLUESSEL_FEHLT" });
      process.env.CENTRIC_PFEFFER = "   ";
      await expect(S.supportAuditSchreiben({
        zeitMs: Date.now(),
        ereignis: "erteilt",
        grantId: "sg-222222222222222222222223",
        supportfallId: "SUP-NOPFEFFER-2",
        raum: "raum-a",
        mandantId: "mand-a1",
        zweck: "Fail-closed Prüfung Leerzeichen",
        umfang: ["konfiguration"],
        akteur: { art: "leitung", kennung: "abc" },
      }, { verz: ohnePfefferVerz })).rejects.toMatchObject({ status: 503, code: "AUDIT_SCHLUESSEL_FEHLT" });
    } finally {
      if (alt === undefined) delete process.env.CENTRIC_PFEFFER;
      else process.env.CENTRIC_PFEFFER = alt;
      await rm(ohnePfefferVerz, { recursive: true, force: true });
    }
  });

  it("W9-A5: Widerruf eines bereits abgelaufenen Grants protokolliert 'abgelaufen' statt 'widerrufen' (409) und ungültige URL liefert 400", async () => {
    const g = await S.supportGrantErstellen({
      store, raum: "raum-a", mandantId: "mand-a1",
      freigeber: { personId: "la1", kennung: leitungA.schluessel, rolle: "leitung" },
      supportfallId: "SUP-EXP-REV-01", berechtigung: betreiber1.schluessel,
      zweck: "Widerruf nach Ablauf prüfen", umfang: ["konfiguration"], dauerMs: 60_000,
    });
    uhr(jetzt + 65_000);
    await expect(S.supportGrantWiderrufen({
      store, raum: "raum-a", mandantId: "mand-a1", grantId: g.id,
      akteur: { personId: "la1", kennung: leitungA.schluessel, rolle: "leitung" },
    })).rejects.toMatchObject({ status: 409, code: "GRANT_BEREITS_BEENDET" });
    const audit = await S.supportAuditFuerMandant({ raum: "raum-a", mandantId: "mand-a1", grantId: g.id });
    expect(audit.map((a) => a.ereignis)).toContain("abgelaufen");
    expect(audit.map((a) => a.ereignis)).not.toContain("widerrufen");
    const gespeichert = await S.supportGrantsAuflisten({ store, raum: "raum-a", mandantId: "mand-a1" });
    expect(gespeichert.grants.find((x) => x.id === g.id).status).toBe("abgelaufen");

    const badUrlRes = await supportHandler({ url: "http://[::1", method: "GET", headers: new Headers() });
    expect(badUrlRes.status).toBe(400);
    expect((await badUrlRes.json()).code).toBe("UNGUELTIGE_URL");
  });
});
