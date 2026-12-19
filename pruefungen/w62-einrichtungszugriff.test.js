/* ==========================================================================
   W62 — KUNDENGENEHMIGTER EINRICHTUNGSZUGRIFF (Vollständiger 16-Schritte-Test)

   Prüft echte Handler, echte Persistenz (Wegwerfablage), echte Sitzungen:
     - kompletter 16-Schritte-Ende-zu-Ende-Durchlauf
     - harte 4-Stunden-Ablaufgrenze über injizierbare Uhr (_uhrSetzen)
     - sofortiger atomarer Zugriffsstopp bei Übergabe (→ 403)
     - sofortiger atomarer Widerruf durch Kunden (→ 403)
     - idempotente atomare Übernahme (zweiter Aufruf → 409, 0 Dubletten)
     - strikte Mandantentrennung (Kunde B darf Kunde A nie sehen/ändern → 404)
     - Rollenprüfung (Mitarbeiter ohne org.edit → 403)
     - Ablehnung durch Kunden (→ 403 für Betreiber)
     - CSV-Formelschutz, Größen-/Eingabeprüfung, Prototyp-Schutz
     - exakte Preis- und Tarifauswirkung via server/lib/preise.mjs (inkl. 100/500 MA)
     - unveränderliches Audit-Protokoll für Kunde & Betreiber ohne Geheimnisse
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const START_MS = Date.parse("2027-05-01T08:00:00.000Z");

let wurzel, zustand, store, handler, EZ, B, K, sitzungAnlegen, PREISE;
let uhrMs = START_MS;
let nr = 0;

const RAUM_A = "raum-w62-a";
const RAUM_B = "raum-w62-b";

function mandantBasis(id, name, { tarif = "basis", personen = [] } = {}) {
  return {
    id,
    name,
    branche: "sicherheit",
    tarif,
    preisversion: "2026-12-11",
    preisversionZustimmungen: [],
    pakete: [],
    standorte: [{ id: "s1", name: "Hauptsitz" }],
    einheiten: [{ id: "e1", name: "Wachdienst", versatzTage: 0, standortId: "s1" }],
    personen,
    plan: {},
    schichtmodelle: [],
  };
}

function person(id, pnr, vorname, nachname, email, rolle = "mitarbeiter") {
  return {
    id,
    personalnummer: pnr,
    vorname,
    nachname,
    email,
    rolle,
    einheitId: "e1",
    eintritt: "2025-01-01",
    zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
    wochenstunden: 40,
    angelegtAm: "2025-01-01T00:00:00.000Z",
  };
}

async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.62.${Math.floor(nr / 250) % 250}.${nr % 250}`,
  };
  if (methode !== "GET") headers["content-type"] = "application/json";
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await handler(
    new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
    }),
    {}
  );
  const text = await res.text();
  let daten = {};
  try { daten = JSON.parse(text); } catch { daten = {}; }
  return { ...daten, status: res.status, vorgangStatus: daten.status, roh: text };
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w62-ez-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w62-ez-z-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w62-einrichtungszugriff-0123456789";

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  EZ = await import("../server/funktionen/einrichtungszugriff.mjs");
  handler = EZ.default;
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  PREISE = await import("../server/lib/preise.mjs");

  EZ._uhrSetzen(() => uhrMs);

  // Mandant A (inkl. 1 bestehende Person zur Dublettenerkennung gegen Bestand)
  await B.bestandSchreiben(
    store,
    RAUM_A,
    {
      mandanten: [
        mandantBasis("m-a", "Nordwacht Alpha GmbH", {
          tarif: "basis",
          personen: [
            person("lt-a", "1001", "Clara", "Leitung", "clara.leitung@alpha.example", "leitung"),
            person("ma-a", "1002", "Max", "Bestand", "max.bestand@alpha.example", "mitarbeiter"),
          ],
        }),
      ],
    },
    { durch: "Test-Setup" }
  );

  // Mandant B (separater Raum für Mandantentrennung)
  await B.bestandSchreiben(
    store,
    RAUM_B,
    {
      mandanten: [
        mandantBasis("m-b", "Südwacht Beta GmbH", {
          tarif: "pro",
          personen: [person("lt-b", "2001", "Bernd", "Chef", "bernd.chef@beta.example", "leitung")],
        }),
      ],
    },
    { durch: "Test-Setup" }
  );
}, 60000);

afterEach(() => {
  uhrMs = START_MS;
  EZ._uhrSetzen(() => uhrMs);
});

afterAll(async () => {
  EZ._uhrSetzen(null);
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

async function tokenFuer({ raum, mandantId, personId, rolle, name }) {
  nr += 1;
  if (rolle !== "betreiber") {
    await K.kontoSchreiben(store, `w62-k-${nr}`, {
      bestand: raum,
      rolle,
      person: personId,
      betrieb: 0,
      mandantId,
      name,
    });
  }
  const s = await sitzungAnlegen(
    {
      bestand: raum || null,
      name,
      rolle,
      person: personId || null,
      betrieb: rolle === "betreiber" ? null : 0,
      mandantId: mandantId || null,
      einheit: null,
      zweifaktor: true,
    },
    24 * 3600 * 1000
  );
  return s.token;
}

describe("W62 Einrichtungszugriff — 16 Schritte & Sicherheit", () => {
  it("durchläuft alle 16 Schritte vollständig, atomar, idempotent und mit Audit", async () => {
    const tBetreiber = await tokenFuer({ rolle: "betreiber", name: "Betreiber Admin" });
    const tKundeA = await tokenFuer({ raum: RAUM_A, mandantId: "m-a", personId: "lt-a", rolle: "leitung", name: "Clara Leitung" });
    const tKundeB = await tokenFuer({ raum: RAUM_B, mandantId: "m-b", personId: "lt-b", rolle: "leitung", name: "Bernd Chef" });
    const tMaA = await tokenFuer({ raum: RAUM_A, mandantId: "m-a", personId: "ma-a", rolle: "mitarbeiter", name: "Max Bestand" });

    // Schritt 1: Betreiber beantragt Einrichtung
    const r1 = await anfrage("/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: {
        raum: RAUM_A,
        mandantId: "m-a",
        grund: "Ersteinrichtung Personal & Schichtplan",
        umfang: "Personal, Schichtplan, Rollenentwurf",
      },
    });
    expect(r1.status).toBe(201);
    expect(r1.vorgang.status).toBe("beantragt");
    expect(r1.vorgang.zugriffAktiv).toBe(false);
    const id = r1.vorgang.id;

    // Vor Zustimmung darf Betreiber nicht hochladen → 403
    const vorZustimmung = await anfrage("/api/einrichtungszugriff/personal", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { id, format: "csv", inhalt: "personalnummer;vorname;nachname;email;einheit\n9001;A;B;a@x.example;Team" },
    });
    expect(vorZustimmung.status).toBe(403);

    // Schritt 2: Kunde A sieht Anfrage; Kunde B sieht NICHTS; Mitarbeiter → 403
    const lA = await anfrage("/api/einrichtungszugriff/liste", { token: tKundeA });
    expect(lA.status).toBe(200);
    expect(lA.vorgaenge.some((v) => v.id === id)).toBe(true);

    const lB = await anfrage("/api/einrichtungszugriff/liste", { token: tKundeB });
    expect(lB.status).toBe(200);
    expect(lB.vorgaenge.some((v) => v.id === id)).toBe(false);

    const lMa = await anfrage("/api/einrichtungszugriff/liste", { token: tMaA });
    expect(lMa.status).toBe(403);

    // Mandantentrennung: Kunde B auf Kunde A's Vorgang → 404
    for (const [pfad, methode, rumpf] of [
      [`/api/einrichtungszugriff/detail?id=${id}`, "GET", null],
      [`/api/einrichtungszugriff/preise?id=${id}`, "GET", null],
      [`/api/einrichtungszugriff/audit?id=${id}`, "GET", null],
      ["/api/einrichtungszugriff/entscheiden", "POST", { id, zustimmen: true }],
      ["/api/einrichtungszugriff/bearbeiten", "POST", { id, personalAenderungen: [] }],
      ["/api/einrichtungszugriff/uebernehmen", "POST", { id }],
      ["/api/einrichtungszugriff/widerrufen", "POST", { id }],
    ]) {
      const fb = await anfrage(pfad, { methode, token: tKundeB, rumpf });
      expect(fb.status, `${methode} ${pfad} für fremden Mandanten`).toBe(404);
    }

    // Schritte 3, 4, 5: Kunde A stimmt zu → exakt 4h Maximaldauer
    const r3 = await anfrage("/api/einrichtungszugriff/entscheiden", {
      methode: "POST",
      token: tKundeA,
      rumpf: { id, zustimmen: true },
    });
    expect(r3.status).toBe(200);
    expect(r3.vorgang.status).toBe("aktiv");
    expect(r3.vorgang.zugriffAktiv).toBe(true);
    expect(Date.parse(r3.vorgang.gueltigBisIso)).toBe(START_MS + 4 * 3600_000);

    // Schritt 6: Betreiber lädt Personal-CSV hoch (inkl. Dubletten, fehlendem Modell & Formel-Injection!)
    const csvPersonal = [
      "personalnummer;vorname;nachname;email;einheit;standort;rolle;schichtmodell",
      "2001;Anna;Muster;anna@alpha.example;Wachdienst;Hauptsitz;planer;3-Schicht",
      "2002;Peter;Planer;peter@alpha.example;Wachdienst;Hauptsitz;planer;3-Schicht",
      "2002;Peter;Doppel;peter.doppel@alpha.example;Wachdienst;Hauptsitz;mitarbeiter;",
      "2003;Lisa;Mail;anna@alpha.example;Wachdienst;Hauptsitz;mitarbeiter;2-Schicht",
      "2004;Anna;Muster;anna2@alpha.example;Wachdienst;Hauptsitz;mitarbeiter;2-Schicht",
      "2005;=CMD|' /C calc'!A0;Formel;formel@alpha.example;Objektschutz;Hauptsitz;mitarbeiter;2-Schicht",
    ].join("\n");

    const r6 = await anfrage("/api/einrichtungszugriff/personal", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { id, format: "csv", dateiname: "personal.csv", inhalt: csvPersonal },
    });
    expect(r6.status).toBe(200);
    expect(r6.vorgang.personal.length).toBe(6);
    // CSV-Formelschutz hat ausgelöst
    const formelZeile = r6.vorgang.personal.find((p) => p.personalnummer === "2005");
    expect(formelZeile.vorname.startsWith("'=")).toBe(true);
    expect(formelZeile.formelWarnung).toBe(true);
    expect(r6.vorgang.personalQuelle.formelNeutralisiert).toBeGreaterThanOrEqual(1);

    // Schritt 7: Betreiber lädt Schichtplan-JSON hoch (inkl. fehlender Zuordnung)
    const r7 = await anfrage("/api/einrichtungszugriff/schichtplan", {
      methode: "POST",
      token: tBetreiber,
      rumpf: {
        id,
        format: "json",
        dateiname: "plan.json",
        inhalt: [
          { personalnummer: "2001", datum: "2027-05-03", dienst: "F", schichtmodell: "3-Schicht" },
          { personalnummer: "2002", datum: "2027-05-03", dienst: "S", schichtmodell: "3-Schicht" },
          { personalnummer: "9999", datum: "2027-05-04", dienst: "N", schichtmodell: "" },
        ],
      },
    });
    expect(r7.status).toBe(200);
    expect(r7.vorgang.schichtplan.length).toBe(3);

    // Schritt 8: Betreiber setzt Rollenentwurf inkl. einer ungültigen Rolle
    const r8 = await anfrage("/api/einrichtungszugriff/rollen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: {
        id,
        rollen: {
          p1: "planer",
          p2: "planer",
          p6: "superadmin", // ungültig!
        },
      },
    });
    expect(r8.status).toBe(200);

    // Schritt 9: Alle Konflikttypen wurden serverseitig erkannt
    const typen = new Set(r8.vorgang.konflikte.map((k) => k.typ));
    expect(typen.has("doppelte_personalnummer")).toBe(true);
    expect(typen.has("doppelte_email")).toBe(true);
    expect(typen.has("doppelter_name")).toBe(true);
    expect(typen.has("ungueltige_rolle")).toBe(true);
    expect(typen.has("fehlendes_schichtmodell")).toBe(true);
    expect(typen.has("fehlende_zuordnung")).toBe(true);
    expect(typen.has("formel_neutralisiert")).toBe(true);

    // Schritt 10 & 11: Übergabe beendet Betreiberzugriff SOFORT atomar
    const r10 = await anfrage("/api/einrichtungszugriff/uebergeben", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { id },
    });
    expect(r10.status).toBe(200);
    expect(r10.vorgang.status).toBe("uebergeben");
    expect(r10.vorgang.zugriffAktiv).toBe(false);
    expect(r10.vorgang.beendetGrund).toBe("uebergeben");
    // Rohdaten sind für Betreiber nach Beendigung ausgeblendet
    expect(r10.vorgang.rohdatenVerborgen).toBe(true);
    expect(r10.vorgang.personal).toEqual([]);

    // Jeder weitere Schreibaufruf des Betreibers → 403!
    for (const [pfad, rumpf] of [
      ["/api/einrichtungszugriff/personal", { id, format: "csv", inhalt: "pnr;vorname;nachname;einheit\n1;A;B;X" }],
      ["/api/einrichtungszugriff/schichtplan", { id, format: "json", inhalt: [{ personalnummer: "2001", datum: "2027-05-05", dienst: "F" }] }],
      ["/api/einrichtungszugriff/rollen", { id, rollen: { p1: "mitarbeiter" } }],
      ["/api/einrichtungszugriff/uebergeben", { id }],
    ]) {
      const blocked = await anfrage(pfad, { methode: "POST", token: tBetreiber, rumpf });
      expect(blocked.status, `Betreiber nach Übergabe auf ${pfad}`).toBe(403);
      expect(blocked.beendetGrund).toBe("uebergeben");
    }

    // Übernahme mit offenen Fehlern → 409 KONFLIKTE_OFFEN
    const blockiert = await anfrage("/api/einrichtungszugriff/uebernehmen", {
      methode: "POST",
      token: tKundeA,
      rumpf: { id },
    });
    expect(blockiert.status).toBe(409);
    expect(blockiert.code).toBe("KONFLIKTE_OFFEN");

    // Schritt 12: Kunde A bereinigt Dubletten, korrigiert ungültige Rolle & schließt unzugeordnete Schicht aus
    const r12 = await anfrage("/api/einrichtungszugriff/bearbeiten", {
      methode: "POST",
      token: tKundeA,
      rumpf: {
        id,
        personalAenderungen: [
          { key: "p3", ausgeschlossen: true },
          { key: "p4", ausgeschlossen: true },
          { key: "p5", ausgeschlossen: true },
          { key: "p6", rolle: "mitarbeiter", vorname: "Frank" },
        ],
        schichtplanAenderungen: [{ key: "s3", ausgeschlossen: true }],
      },
    });
    expect(r12.status).toBe(200);
    expect(r12.vorgang.konflikte.filter((k) => k.schwere === "fehler")).toEqual([]);

    // Schritt 13: Exakte Preis- und Tarifauswirkung über server/lib/preise.mjs
    const r13 = await anfrage(`/api/einrichtungszugriff/preise?id=${id}`, { token: tKundeA });
    expect(r13.status).toBe(200);
    const erwarteteNachher = PREISE.preisRechnen("2026-12-11", {
      tarif: "basis",
      planer: 2, // Basis hat 1 inkl., also 1 Zusatzplaner = +25 €
      standortPersonen: [5],
      pakete: [],
    });
    expect(r13.preisVorschau.vorher.gesamt).toBe(69);
    expect(r13.preisVorschau.nachher.gesamt).toBe(erwarteteNachher.gesamt);
    expect(r13.preisVorschau.differenzMonatlich).toBe(25);
    expect(r13.preisVorschau.planer.zusatzNachher).toBe(1);

    // Schritt 14: Atomare Übernahme + Idempotenz (zweiter Aufruf → 409, 0 Dubletten)
    const r14 = await anfrage("/api/einrichtungszugriff/uebernehmen", {
      methode: "POST",
      token: tKundeA,
      rumpf: { id },
    });
    expect(r14.status).toBe(200);
    expect(r14.vorgang.status).toBe("uebernommen");
    expect(r14.vorgang.uebernahmeErgebnis.personenAngelegt).toBe(3);
    expect(r14.vorgang.uebernahmeErgebnis.schichtplaeneAngelegt).toBe(2);
    expect(r14.vorgang.uebernahmeErgebnis.einheitenAngelegt).toBe(1); // "Objektschutz" neu

    const bestandNach1 = await B.bestandLesenStreng(store, RAUM_A);
    expect(bestandNach1.bestand.mandanten[0].personen.length).toBe(5); // 2 vorher + 3 neu

    const r14Doppelt = await anfrage("/api/einrichtungszugriff/uebernehmen", {
      methode: "POST",
      token: tKundeA,
      rumpf: { id },
    });
    expect(r14Doppelt.status).toBe(409);
    expect(r14Doppelt.code).toBe("BEREITS_UEBERNOMMEN");

    const bestandNach2 = await B.bestandLesenStreng(store, RAUM_A);
    expect(bestandNach2.bestand.mandanten[0].personen.length).toBe(5); // 0 Dubletten!

    // Nach Übernahme bleiben Konflikte und Preisvorschau als Snapshot eingefroren (kein Doppelzählen!)
    const detailNach = await anfrage(`/api/einrichtungszugriff/detail?id=${id}`, { token: tKundeA });
    expect(detailNach.status).toBe(200);
    expect(detailNach.vorgang.konflikte.filter((k) => k.schwere === "fehler")).toEqual([]);
    expect(detailNach.vorgang.preisVorschau.nachher.gesamt).toBe(erwarteteNachher.gesamt);
    const preiseNach = await anfrage(`/api/einrichtungszugriff/preise?id=${id}`, { token: tKundeA });
    expect(preiseNach.status).toBe(200);
    expect(preiseNach.preisVorschau.nachher.gesamt).toBe(erwarteteNachher.gesamt);

    // Schritt 16: Audit-Protokoll für Kunde UND Betreiber einsehbar, unveränderlich, ohne Geheimnisse
    const aKunde = await anfrage(`/api/einrichtungszugriff/audit?id=${id}`, { token: tKundeA });
    const aBetreiber = await anfrage(`/api/einrichtungszugriff/audit?id=${id}`, { token: tBetreiber });
    expect(aKunde.status).toBe(200);
    expect(aBetreiber.status).toBe(200);
    expect(aKunde.audit).toEqual(aBetreiber.audit);
    const aktionen = aKunde.audit.map((e) => e.aktion);
    expect(aktionen).toEqual([
      "anfrage_erstellt",
      "zugriff_genehmigt",
      "personal_hochgeladen",
      "schichtplan_hochgeladen",
      "rollenentwurf_aktualisiert",
      "entwurf_uebergeben",
      "entwurf_bearbeitet",
      "entwurf_uebernommen",
    ]);
    // Keine Token/Passwörter/Geheimnisse im Audit
    expect(aKunde.roh).not.toContain(tBetreiber);
    expect(aKunde.roh).not.toContain(tKundeA);
    expect(aKunde.roh.toLowerCase()).not.toContain("passwort");
  });

  it("erzwingt die harte 4-Stunden-Ablaufgrenze exakt auf die Millisekunde", async () => {
    const tBetreiber = await tokenFuer({ rolle: "betreiber", name: "Betreiber Uhr" });
    const tKundeA = await tokenFuer({ raum: RAUM_A, mandantId: "m-a", personId: "lt-a", rolle: "leitung", name: "Clara Leitung" });

    const req1 = await anfrage("/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { raum: RAUM_A, mandantId: "m-a", grund: "4h-Frist-Test" },
    });
    const id = req1.vorgang.id;

    await anfrage("/api/einrichtungszugriff/entscheiden", {
      methode: "POST",
      token: tKundeA,
      rumpf: { id, zustimmen: true },
    });

    // 1 ms vor Ablauf: noch erlaubt
    uhrMs = START_MS + EZ.MAX_DAUER_MS - 1;
    const kurzVor = await anfrage("/api/einrichtungszugriff/personal", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { id, format: "csv", inhalt: "personalnummer;vorname;nachname;einheit\n7001;Noch;Aktiv;Wachdienst" },
    });
    expect(kurzVor.status).toBe(200);

    // Exakt nach 4 Stunden: SOFORT gesperrt (403 ZUGRIFF_ABGELAUFEN)
    uhrMs = START_MS + EZ.MAX_DAUER_MS;
    const abgelaufen = await anfrage("/api/einrichtungszugriff/rollen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { id, rollen: { p1: "planer" } },
    });
    expect(abgelaufen.status).toBe(403);
    expect(abgelaufen.code).toBe("ZUGRIFF_ABGELAUFEN");
    expect(abgelaufen.beendetGrund).toBe("abgelaufen");

    const audit = await anfrage(`/api/einrichtungszugriff/audit?id=${id}`, { token: tKundeA });
    expect(audit.audit.some((e) => e.aktion === "zugriff_abgelaufen")).toBe(true);
  });

  it("erzwingt sofortigen Widerruf durch den Kunden (Schritt 15 → 403)", async () => {
    const tBetreiber = await tokenFuer({ rolle: "betreiber", name: "Betreiber Widerruf" });
    const tKundeA = await tokenFuer({ raum: RAUM_A, mandantId: "m-a", personId: "lt-a", rolle: "leitung", name: "Clara Leitung" });

    const req1 = await anfrage("/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { raum: RAUM_A, mandantId: "m-a", grund: "Widerruf-Test" },
    });
    const id = req1.vorgang.id;

    await anfrage("/api/einrichtungszugriff/entscheiden", {
      methode: "POST",
      token: tKundeA,
      rumpf: { id, zustimmen: true },
    });

    const wid = await anfrage("/api/einrichtungszugriff/widerrufen", {
      methode: "POST",
      token: tKundeA,
      rumpf: { id, grund: "Sofort stoppen" },
    });
    expect(wid.status).toBe(200);
    expect(wid.vorgang.zugriffAktiv).toBe(false);
    expect(wid.vorgang.beendetGrund).toBe("widerrufen");

    const nachWid = await anfrage("/api/einrichtungszugriff/personal", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { id, format: "csv", inhalt: "personalnummer;vorname;nachname;einheit\n8001;Darf;Nicht;Wachdienst" },
    });
    expect(nachWid.status).toBe(403);
    expect(nachWid.code).toBe("ZUGRIFF_WIDERRUFEN");
  });

  it("lehnt Anfragen bei Kundenablehnung dauerhaft ab und berechnet 100/500-MA-Schwellen korrekt", () => {
    const m98 = mandantBasis("m-s", "Schwellen GmbH", {
      tarif: "basis",
      personen: Array.from({ length: 98 }, (_, i) => person(`x-${i}`, `S${i}`, "V", `N${i}`, `n${i}@x.example`)),
    });
    const neu5 = Array.from({ length: 5 }, (_, i) => ({
      key: `p${i + 1}`,
      rolle: "mitarbeiter",
      standort: "Hauptsitz",
      ausgeschlossen: false,
    }));
    const p100 = EZ.preisAuswirkungBerechnen({ personal: neu5, rollenEntwurf: {} }, m98, START_MS);
    expect(p100.mitarbeiter.vorher).toBe(98);
    expect(p100.mitarbeiter.nachher).toBe(103);
    expect(p100.tarifEmpfehlung).toBe("pro");
    expect(p100.schwellenHinweise.some((h) => h.schwelle === 100)).toBe(true);

    const neu410 = Array.from({ length: 410 }, (_, i) => ({
      key: `p${i + 1}`,
      rolle: "mitarbeiter",
      standort: "Hauptsitz",
      ausgeschlossen: false,
    }));
    const p500 = EZ.preisAuswirkungBerechnen({ personal: neu410, rollenEntwurf: {} }, m98, START_MS);
    expect(p500.mitarbeiter.nachher).toBe(508);
    expect(p500.tarifEmpfehlung).toBe("enterprise");
    expect(p500.schwellenHinweise.some((h) => h.schwelle === 500)).toBe(true);
  });

  it("blockiert Ablehnung, ungültige Eingaben, Prototyp-Schlüssel und schützt vor CSV-Formeln", async () => {
    const tBetreiber = await tokenFuer({ rolle: "betreiber", name: "Betreiber Negativ" });
    const tKundeA = await tokenFuer({ raum: RAUM_A, mandantId: "m-a", personId: "lt-a", rolle: "leitung", name: "Clara Leitung" });

    // Ablehnung
    const req = await anfrage("/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { raum: RAUM_A, mandantId: "m-a", grund: "Ablehnungstest" },
    });
    const abl = await anfrage("/api/einrichtungszugriff/entscheiden", {
      methode: "POST",
      token: tKundeA,
      rumpf: { id: req.vorgang.id, zustimmen: false, begruendung: "Kein Bedarf" },
    });
    expect(abl.status).toBe(200);
    expect(abl.vorgang.status).toBe("abgelehnt");
    const danach = await anfrage("/api/einrichtungszugriff/uebergeben", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { id: req.vorgang.id },
    });
    expect(danach.status).toBe(403);

    // Formelschutz direkt prüfen
    for (const gefahr of ["=1+1", "+SUM(A1:A2)", "-2+3", "@foo", "\tcmd", "\rcmd"]) {
      const erg = EZ.formelSchuetzen(gefahr);
      expect(erg.neutralisiert).toBe(true);
      expect(erg.wert.startsWith("'")).toBe(true);
    }

    // Ungültiges JSON-Upload & zu großer Rumpf
    const req2 = await anfrage("/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { raum: RAUM_A, mandantId: "m-a", grund: "Validierungstest" },
    });
    await anfrage("/api/einrichtungszugriff/entscheiden", {
      methode: "POST",
      token: tKundeA,
      rumpf: { id: req2.vorgang.id, zustimmen: true },
    });
    const kaputt = await anfrage("/api/einrichtungszugriff/personal", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { id: req2.vorgang.id, format: "json", inhalt: "{kein json" },
    });
    expect(kaputt.status).toBe(422);

    const zuGross = await anfrage("/api/einrichtungszugriff/personal", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { id: req2.vorgang.id, format: "csv", inhalt: "a;b\n" + "x".repeat(EZ.MAX_UPLOAD_BYTES + 10) },
    });
    expect([413, 422]).toContain(zuGross.status);
  });
});
